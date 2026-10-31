import asyncio
import logging
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from services.news_fetcher import fetch_all_news, cleanup_old_news
from services.llm_service import MIN_TAGS_PER_ARTICLE, enrich_news_with_llm
from services.scheduler import update_interval
from services.utils import get_settings
from models import News, NewsSource, NewsTag
import status

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/fetch", tags=["fetch"])

_last_fetch: float = 0.0
_fetch_lock = asyncio.Lock()
FETCH_COOLDOWN = 60


class IntervalUpdate(BaseModel):
    minutes: int | None


@router.post("/now")
async def fetch_now(db: AsyncSession = Depends(get_db)):
    global _last_fetch
    if _fetch_lock.locked():
        raise HTTPException(409, "Ein Nachrichtenabruf läuft bereits")

    async with _fetch_lock:
        now = time.monotonic()
        remaining = FETCH_COOLDOWN - (now - _last_fetch)
        if remaining > 0:
            raise HTTPException(429, f"Bitte {max(1, int(remaining + 0.999))}s warten bis zum nächsten Fetch")

        is_fetching = False
        try:
            result = await db.execute(select(NewsSource).where(NewsSource.enabled == True))
            sources = [s.to_dict() for s in result.scalars().all()]
            if not sources:
                raise HTTPException(400, "Keine aktiven Nachrichtenquellen konfiguriert")

            await status.set_fetching(True)
            is_fetching = True
            news = await fetch_all_news(db, sources=sources)
            await cleanup_old_news(db)
            fetched = len(news)
        except HTTPException:
            raise
        except Exception as e:
            logger.exception("Fetch failed")
            raise HTTPException(502, "Der Nachrichtenabruf ist fehlgeschlagen") from e
        finally:
            if is_fetching:
                await status.set_fetching(False)

        # Only successful fetch attempts start the cooldown.
        _last_fetch = time.monotonic()

    enriched = 0
    if news:
        await status.set_enriching(True)
        try:
            enriched = await enrich_news_with_llm(db, news)
        except Exception as e:
            logger.error("Enrichment failed: %s", e)
        finally:
            await status.set_enriching(False)

    return {"fetched": fetched, "enriched": enriched}


@router.post("/enrich")
async def enrich_untagged(db: AsyncSession = Depends(get_db)):
    sufficiently_tagged = (
        select(NewsTag.news_id)
        .group_by(NewsTag.news_id)
        .having(func.count(func.distinct(func.lower(NewsTag.tag_name))) >= MIN_TAGS_PER_ARTICLE)
    )
    result = await db.execute(
        select(News).where(News.id.not_in(sufficiently_tagged))
    )
    needs_tags = result.scalars().all()
    if not needs_tags:
        return {"enriched": 0, "attempted": 0}
    await status.set_enriching(True)
    try:
        enriched = await enrich_news_with_llm(db, needs_tags)
        return {"enriched": enriched, "attempted": len(needs_tags)}
    except Exception as e:
        logger.exception("Tag enrichment failed")
        raise HTTPException(502, "Die Tag-Analyse ist fehlgeschlagen") from e
    finally:
        await status.set_enriching(False)


@router.get("/interval")
async def get_interval(db: AsyncSession = Depends(get_db)):
    config = await get_settings(db)
    return {"minutes": config.fetch_interval_minutes}


@router.get("/enrich-status")
async def enrich_status():
    return {"enriching": status.enriching, "fetching": status.fetching}


@router.post("/interval")
async def set_interval(body: IntervalUpdate, db: AsyncSession = Depends(get_db)):
    await update_interval(db, body.minutes)
    return {"minutes": body.minutes}
