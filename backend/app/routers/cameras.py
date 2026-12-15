import asyncio
import json
import logging
import os
import time
import urllib.request
from typing import AsyncIterator, Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.cameras import FPS, Camera, cameras

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/cameras", tags=["cameras"])

MEDIAMTX_API_URL = os.getenv("MEDIAMTX_API_URL", "http://localhost:9997").rstrip("/")
REMOTE_PREFIX = "cam/"  # path prefix used by people sending their camera

BOUNDARY = "frame"
FIRST_FRAME_TIMEOUT = 5  # seconds to wait for a camera to produce its first frame


class CameraResponse(BaseModel):
    id: str
    name: str
    # server: webcam connected to this machine, served as MJPEG by this API.
    # remote: camera sent by a person from the browser, received by MediaMTX.
    kind: Literal["server", "remote"]
    online: bool
    # server: number for /cameras/{n}/stream. remote: MediaMTX path to watch over WHEP.
    source: str


def _remote_name(path: str) -> str:
    """cam/ana-lopez-x7k2 -> Ana Lopez"""
    slug = path.removeprefix(REMOTE_PREFIX)
    name, _, _suffix = slug.rpartition("-")
    return (name or slug).replace("-", " ").strip().title() or "Cámara"


def _remote_cameras() -> list[CameraResponse]:
    """Cameras currently being sent to MediaMTX."""
    try:
        with urllib.request.urlopen(f"{MEDIAMTX_API_URL}/v3/paths/list", timeout=2) as response:
            items = json.load(response).get("items", [])
    except (OSError, ValueError) as error:
        logger.warning("Could not reach MediaMTX: %s", error)
        return []
    return [
        CameraResponse(
            id=item["name"],
            name=_remote_name(item["name"]),
            kind="remote",
            online=True,
            source=item["name"],
        )
        for item in sorted(items, key=lambda item: item["name"])
        if item.get("ready") and item["name"].startswith(REMOTE_PREFIX)
    ]


def _get_camera(camera_id: int) -> Camera:
    camera = cameras.get(camera_id)
    if camera is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Camera not found")
    return camera


async def _wait_for_frame(camera: Camera, after: int, timeout: float) -> tuple[int, bytes | None]:
    """Wait until the camera has a frame newer than `after`."""
    deadline = time.monotonic() + timeout
    while True:
        number, frame = camera.latest()
        if frame is not None and number > after:
            return number, frame
        if time.monotonic() >= deadline:
            return number, None
        await asyncio.sleep(1 / (FPS * 2))


@router.get("/", response_model=list[CameraResponse])
def list_cameras():
    # The device or URL of server cameras is not returned: an IP camera URL may carry a password.
    server = [
        CameraResponse(
            id=f"server-{camera.id}",
            name=f"Servidor {camera.id}",
            kind="server",
            online=camera.online,
            source=str(camera.id),
        )
        for camera in cameras.values()
    ]
    return server + _remote_cameras()


@router.get("/{camera_id}/stream")
async def stream_camera(camera_id: int, request: Request):
    """Live MJPEG stream: usable directly as the src of an <img>."""
    camera = _get_camera(camera_id)
    camera.add_viewer()

    number, first = await _wait_for_frame(camera, 0, FIRST_FRAME_TIMEOUT)
    if first is None:
        camera.remove_viewer()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Camera is not available",
        )

    async def frames() -> AsyncIterator[bytes]:
        nonlocal number
        frame: bytes | None = first
        try:
            while True:
                if frame is not None:
                    yield (
                        f"--{BOUNDARY}\r\n"
                        f"Content-Type: image/jpeg\r\n"
                        f"Content-Length: {len(frame)}\r\n\r\n"
                    ).encode() + frame + b"\r\n"
                if await request.is_disconnected():
                    break
                number, frame = await _wait_for_frame(camera, number, FIRST_FRAME_TIMEOUT)
                if frame is None and not camera.online:
                    break  # camera went away; the browser will show the error state
        finally:
            camera.remove_viewer()

    return StreamingResponse(
        frames(),
        media_type=f"multipart/x-mixed-replace; boundary={BOUNDARY}",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/{camera_id}/snapshot")
async def camera_snapshot(camera_id: int):
    """A single JPEG of the current image."""
    camera = _get_camera(camera_id)
    camera.touch()
    _, frame = await _wait_for_frame(camera, 0, FIRST_FRAME_TIMEOUT)
    if frame is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Camera is not available",
        )
    return Response(content=frame, media_type="image/jpeg", headers={"Cache-Control": "no-store"})
