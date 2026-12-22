from contextlib import asynccontextmanager
from pathlib import Path
import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from database import init_db, async_session
from services.scheduler import start_scheduler, scheduler
from services.utils import close_http_client
from services.auth import AuthMiddleware
from routers.sources import _ensure_default_sources
from routers.topics import _ensure_default_topics
from routers import topics, llm_config, news, fetch, tag_prefs, sources, settings, topic_groups


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    async with async_session() as db:
        await _ensure_default_sources(db)
        await _ensure_default_topics(db)
    await start_scheduler(async_session)
    try:
        yield
    finally:
        if scheduler.running:
            scheduler.shutdown(wait=False)
        await close_http_client()


app = FastAPI(title="NewsCompacter", lifespan=lifespan)

_default_origins = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://localhost:8000")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_default_origins.split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if os.environ.get("NC_API_KEY"):
    app.add_middleware(AuthMiddleware)

app.include_router(topics.router)
app.include_router(llm_config.router)
app.include_router(news.router)
app.include_router(fetch.router)
app.include_router(tag_prefs.router)
app.include_router(sources.router)
app.include_router(settings.router)
app.include_router(topic_groups.router)


frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    assets_dir = frontend_dist / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (frontend_dist / full_path).resolve()
        if full_path and candidate.is_file() and frontend_dist.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(frontend_dist / "index.html"))
