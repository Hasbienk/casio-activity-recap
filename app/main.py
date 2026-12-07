"""Titik masuk aplikasi: uvicorn app.main:app"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db
from .api import router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
STATIC = Path(__file__).parent / "static"


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate()
    if config.EMBEDDED_WORKER:
        from .worker import runner
        runner.start_embedded()
    yield
    if config.EMBEDDED_WORKER:
        from .worker import runner
        runner.stop_embedded()
    db.close_pool()


app = FastAPI(
    title="CASIO Activity Recap API",
    description="Back end portofolio kegiatan CASIO dengan parallel & distributed computing.",
    version="1.0.0",
    lifespan=lifespan,
)
app.include_router(router)

for _d in ("thumbs", "videos"):
    (config.MEDIA_ROOT / _d).mkdir(parents=True, exist_ok=True)
app.mount("/files/thumbs", StaticFiles(directory=config.MEDIA_ROOT / "thumbs"), name="thumbs")
app.mount("/files/videos", StaticFiles(directory=config.MEDIA_ROOT / "videos"), name="videos")
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/", include_in_schema=False)
@app.get("/verify/{code}", include_in_schema=False)
def index(code: str | None = None):
    return FileResponse(STATIC / "index.html")
