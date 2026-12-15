"""Cameras connected to the server, read with OpenCV.

Each camera is read by its own background thread, which keeps only the
latest frame encoded as JPEG. Every viewer gets that same frame, so the
device is opened once no matter how many people are watching. The thread
starts with the first viewer and stops a few seconds after the last one
leaves, so the camera is not kept on when nobody is looking.

Sources come from the CAMERAS variable in .env, comma-separated:
    CAMERAS=0,1                                  # local devices (/dev/video0, /dev/video1)
    CAMERAS=0,rtsp://user:pass@192.168.1.20/live # a local one and an IP camera
"""

import logging
import os
import threading
import time

import cv2

logger = logging.getLogger(__name__)

FPS = int(os.getenv("CAMERA_FPS", "30"))
JPEG_QUALITY = int(os.getenv("CAMERA_JPEG_QUALITY", "75"))
IDLE_SECONDS = 5  # keep the device open this long after the last viewer leaves
RETRY_SECONDS = 2  # wait before reopening a camera that failed


class Camera:
    def __init__(self, camera_id: int, source: int | str):
        self.id = camera_id
        self.source = source
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._viewers = 0
        self._last_seen = 0.0
        self._frame: bytes | None = None
        self._frame_number = 0
        self.online = False

    def touch(self) -> None:
        """Mark the camera as in use and start reading it if needed."""
        with self._lock:
            self._last_seen = time.monotonic()
            if self._thread is None or not self._thread.is_alive():
                self._stop.clear()
                self._thread = threading.Thread(
                    target=self._run, name=f"camera-{self.id}", daemon=True
                )
                self._thread.start()

    def add_viewer(self) -> None:
        with self._lock:
            self._viewers += 1
        self.touch()

    def remove_viewer(self) -> None:
        with self._lock:
            self._viewers = max(0, self._viewers - 1)
            self._last_seen = time.monotonic()

    def latest(self) -> tuple[int, bytes | None]:
        with self._lock:
            return self._frame_number, self._frame

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=3)

    def _in_use(self) -> bool:
        with self._lock:
            idle = time.monotonic() - self._last_seen
            return self._viewers > 0 or idle < IDLE_SECONDS

    def _run(self) -> None:
        capture = None
        encode_params = [int(cv2.IMWRITE_JPEG_QUALITY), JPEG_QUALITY]
        interval = 1 / FPS
        try:
            while not self._stop.is_set() and self._in_use():
                if capture is None:
                    capture = cv2.VideoCapture(self.source)
                    if isinstance(self.source, int):
                        capture.set(cv2.CAP_PROP_FPS, FPS)
                    if not capture.isOpened():
                        logger.warning("Camera %s could not be opened", self.id)
                        capture.release()
                        capture = None
                        self.online = False
                        self._stop.wait(RETRY_SECONDS)
                        continue

                started = time.monotonic()
                ok, image = capture.read()
                if not ok:
                    logger.warning("Camera %s stopped sending frames, reconnecting", self.id)
                    capture.release()
                    capture = None
                    self.online = False
                    self._stop.wait(RETRY_SECONDS)
                    continue

                ok, jpeg = cv2.imencode(".jpg", image, encode_params)
                if ok:
                    with self._lock:
                        self._frame = jpeg.tobytes()
                        self._frame_number += 1
                    self.online = True

                self._stop.wait(max(0.0, interval - (time.monotonic() - started)))
        finally:
            if capture is not None:
                capture.release()
            self.online = False
            with self._lock:
                self._frame = None


def _parse_sources(value: str) -> list[int | str]:
    sources: list[int | str] = []
    for item in value.split(","):
        item = item.strip()
        if item:
            sources.append(int(item) if item.isdigit() else item)
    return sources


cameras: dict[int, Camera] = {
    index: Camera(index, source)
    for index, source in enumerate(_parse_sources(os.getenv("CAMERAS", "0")), start=1)
}


def stop_all() -> None:
    for camera in cameras.values():
        camera.stop()
