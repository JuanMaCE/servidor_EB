from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from app import models
from app.cameras import stop_all as stop_cameras
from app.routers import artists, cameras, files, songArtists, songs

Path("storage/sequences").mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    stop_cameras()


app = FastAPI(lifespan=lifespan)

app.include_router(songs.router)
app.include_router(artists.router)
app.include_router(songArtists.router)
app.include_router(files.router)
app.include_router(cameras.router)
