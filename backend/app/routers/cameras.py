import json
import logging
import os
import urllib.request

from fastapi import APIRouter
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/cameras", tags=["cameras"])

# The cameras are sent by people from their browsers to MediaMTX; this API only lists them.
MEDIAMTX_API_URL = os.getenv("MEDIAMTX_API_URL", "http://localhost:9997").rstrip("/")
CAMERA_PREFIX = "cam/"  # MediaMTX path prefix used by /transmit


class CameraResponse(BaseModel):
    id: str
    name: str
    # MediaMTX path to watch the camera over WebRTC (WHEP), e.g. cam/ana-x7k2
    path: str


def _camera_name(path: str) -> str:
    """cam/ana-lopez-x7k2 -> Ana Lopez"""
    slug = path.removeprefix(CAMERA_PREFIX)
    name, _, _suffix = slug.rpartition("-")
    return (name or slug).replace("-", " ").strip().title() or "Cámara"


@router.get("/", response_model=list[CameraResponse])
def list_cameras():
    """Cameras that are being sent right now."""
    try:
        with urllib.request.urlopen(f"{MEDIAMTX_API_URL}/v3/paths/list", timeout=2) as response:
            items = json.load(response).get("items", [])
    except (OSError, ValueError) as error:
        logger.warning("Could not reach MediaMTX: %s", error)
        return []
    return [
        CameraResponse(id=item["name"], name=_camera_name(item["name"]), path=item["name"])
        for item in sorted(items, key=lambda item: item["name"])
        if item.get("ready") and item["name"].startswith(CAMERA_PREFIX)
    ]
