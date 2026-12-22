"""Cross-file DB and router integrity tests using stdlib unittest.

Runs directly with:
    cd backend && python3 -m unittest tests/test_db_integrity.py
and is also discovered by pytest.
"""

import datetime
from datetime import timezone
import os
import sys
import tempfile
import unittest
from pathlib import Path

from sqlalchemy import select, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

_TMP_DIR = tempfile.TemporaryDirectory()
_TMP_DB = Path(_TMP_DIR.name) / "test_integrity.db"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TMP_DB}"

import database  # noqa: E402
from models import News, NewsFingerprintAlias, NewsTag, Topic, TopicGroup  # noqa: E402
from routers.llm_config import _is_safe_provider_url  # noqa: E402
from routers.news import SaveUpdate, update_news  # noqa: E402
from routers.topic_groups import delete_group  # noqa: E402
from routers.topics import delete_topic  # noqa: E402
from services.news_fetcher import RETENTION_DAYS, cleanup_old_news  # noqa: E402


class TestDatabaseIntegrity(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await database.init_db()
        async with database.async_session() as db:
            for model in (NewsTag, NewsFingerprintAlias, News, Topic, TopicGroup):
                await db.execute(model.__table__.delete())
            await db.commit()

    async def test_foreign_keys_enabled(self):
        async with database.engine.connect() as conn:
            val = (await conn.execute(text("PRAGMA foreign_keys"))).scalar()
        self.assertEqual(val, 1)

    async def test_cleanup_old_news_deletes_tags_and_aliases_with_fk_on(self):
        old_date = datetime.datetime.now(timezone.utc) - datetime.timedelta(days=RETENTION_DAYS + 2)
        fresh_date = datetime.datetime.now(timezone.utc)

        async with database.async_session() as db:
            expired = News(
                title="Alt",
                source="BBC",
                source_url="https://example.com/old",
                fingerprint="fp-old",
                published_at=old_date,
                fetched_at=old_date,
                is_saved=False,
            )
            saved_old = News(
                title="Gespeichert",
                source="BBC",
                source_url="https://example.com/saved",
                fingerprint="fp-saved",
                published_at=old_date,
                fetched_at=old_date,
                is_saved=True,
            )
            fresh = News(
                title="Neu",
                source="BBC",
                source_url="https://example.com/fresh",
                fingerprint="fp-fresh",
                published_at=fresh_date,
                fetched_at=fresh_date,
                is_saved=False,
            )
            db.add_all([expired, saved_old, fresh])
            await db.flush()

            db.add(NewsTag(news_id=expired.id, tag_name="Politik"))
            db.add(NewsFingerprintAlias(fingerprint="fp-old-alias", news_id=expired.id))
            db.add(NewsTag(news_id=saved_old.id, tag_name="Wichtig"))
            await db.commit()

            await cleanup_old_news(db)

            remaining_fps = {
                row[0] for row in (await db.execute(select(News.fingerprint))).all()
            }
            remaining_tags = {
                row[0] for row in (await db.execute(select(NewsTag.tag_name))).all()
            }
            remaining_aliases = (
                await db.execute(select(NewsFingerprintAlias.fingerprint))
            ).all()

        self.assertEqual(remaining_fps, {"fp-saved", "fp-fresh"})
        self.assertEqual(remaining_tags, {"Wichtig"})
        self.assertEqual(remaining_aliases, [])

    async def test_patch_news_serializes_tags_and_topic_async(self):
        async with database.async_session() as db:
            topic = Topic(name="KI", is_important=True)
            db.add(topic)
            await db.flush()

            item = News(
                title="Testartikel",
                source="Heise",
                source_url="https://example.com/ai",
                fingerprint="fp-ai",
                topic_id=topic.id,
                is_saved=False,
            )
            db.add(item)
            await db.flush()
            db.add(NewsTag(news_id=item.id, tag_name="LLM"))
            await db.commit()

            response = await update_news(item.id, SaveUpdate(is_saved=True), db)

        self.assertTrue(response["is_saved"])
        self.assertEqual(response["topic_name"], "KI")
        self.assertEqual(response["tags"], ["LLM"])

    async def test_delete_topic_and_group_respect_foreign_keys(self):
        async with database.async_session() as db:
            group = TopicGroup(name="Tech", display_order=0)
            db.add(group)
            await db.flush()

            topic = Topic(name="Software", is_important=True, group_id=group.id)
            db.add(topic)
            await db.flush()

            item = News(
                title="Release",
                source="Heise",
                source_url="https://example.com/rel",
                fingerprint="fp-rel",
                topic_id=topic.id,
            )
            db.add(item)
            await db.commit()

            await delete_group(group.id, db)
            await delete_topic(topic.id, db)

            updated_item = await db.get(News, item.id)

        self.assertIsNotNone(updated_item)
        self.assertIsNone(updated_item.topic_id)

    def test_is_safe_provider_url(self):
        self.assertFalse(_is_safe_provider_url("http://127.0.0.1:8000/v1"))
        self.assertFalse(_is_safe_provider_url("http://169.254.169.254/latest/meta-data"))
        self.assertFalse(_is_safe_provider_url("file:///etc/passwd"))
        self.assertTrue(
            _is_safe_provider_url(
                "http://127.0.0.1:11434/v1",
                saved_base_url="http://127.0.0.1:11434/v1",
            )
        )


if __name__ == "__main__":
    unittest.main()
