# NewsCompacter – Projektregeln & Prüf-Checkliste

Diese Datei enthält zentrale Invarianten, damit dateiübergreifende Inkonsistenzen (z. B. zwischen `database.py`, `models.py`, `services/` und `routers/`) nicht unbemerkt bleiben.

## Wichtige Invarianten

1. **SQLite Foreign Keys (`PRAGMA foreign_keys=ON`)**
   - In `backend/database.py` ist `PRAGMA foreign_keys=ON` aktiv.
   - SQLAlchemy-ORM-`cascade="all, delete-orphan"` greift **nicht** bei Bulk-Statements wie `await db.execute(delete(Model).where(...))`.
   - Bei jedem SQL-`DELETE` auf eine Eltern-Tabelle müssen vorher alle abhängigen Kind-Tabellen bereinigt oder entkoppelt werden:
     - `news` ← `news_tags`, `news_fingerprint_aliases`
     - `topics` ← `news.topic_id` (auf `NULL` setzen)
     - `topic_groups` ← `topics.group_id` (auf `NULL` setzen)

2. **Async SQLAlchemy & Lazy Loading**
   - Nach `db.get(News, id)` sind Relationen (`tags`, `topic`) im Async-Kontext nicht geladen.
   - Vor jedem `_serialize(item)` Relationen explizit per `selectinload(News.tags), selectinload(News.topic)` laden.

3. **Schema-Migrationen**
   - Jede neue Tabelle/Spalte in `backend/models.py` muss mit einer passenden Migration in `backend/database.py` (`MIGRATIONS` + `SCHEMA_VERSION`) synchron gehalten werden.
   - Niemals `newscompacter.db` in Start-/Deploy-Skripten löschen.

4. **Shared Locks & Nebenläufigkeit**
   - Manueller Abruf (`backend/routers/fetch.py`) und automatischer Scheduler (`backend/services/scheduler.py`) müssen denselben `status.fetch_lock` nutzen und `status.set_fetching()` setzen.

5. **Sicherheit & API-Verträge**
   - Gespeicherte LLM-API-Keys niemals an eine andere `base_url` als die konfigurierte senden.
   - Externe RSS-Links im Frontend auf `http:`/`https:` validieren.
   - Auth-Token-Vergleiche immer mit `hmac.compare_digest`.
   - LLM-Inputs immer über `_sanitize()` begrenzen (`MAX_PROMPT_CONTENT = 3000`, `MAX_TITLE_LENGTH = 300`); bei Sprache `ORIG` nicht übersetzen.

6. **Domänen- & Datenverträge (Frontend ↔ Backend)**
   - **Tags ≠ Themengebiete**: LLM-Tags und `+`/`−`-Bewertungen gehören in `tag_preferences`; sie dürfen niemals automatisch Einträge in `topics` erzeugen.
   - **Dubletten-Trennzeichen**: Backend (`merge_sources` / `merge_urls` in `backend/services/utils.py`) und Frontend (`frontend/src/components/NewsCard.tsx`) müssen synchron bleiben (`" + "` für Quellen-Namen, `" | "` für URLs).
   - **Fingerprint**: SHA-256 über normalisierten Titel (source-agnostisch); nach semantischen Merges werden alte Fingerprints in `news_fingerprint_aliases` behalten.
   - **Datenaufbewahrung**: Ungespeicherte Nachrichten älter als `RETENTION_DAYS = 8` werden bereinigt; gespeicherte (`is_saved = True`) dürfen niemals automatisch gelöscht werden.
   - **Topic-Matching**: Alle 4 Felder (Tags, Titel, Summary, Content) einheitlich mit Unicode-Wortgrenzen (`(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])`, nicht `\b`) prüfen, damit deutsche Umlaute (`ä`, `ö`, `ü`, `ß`) korrekt matchen.

7. **Release / Versionierung**
   - Bei Änderungen, die neu deployed werden, prüfen, ob `APP_VERSION` in `frontend/src/App.tsx` erhöht und `frontend/dist/` neu gebaut wurde.

## Pflicht-Prüfungen vor Abschluss einer Änderung

```bash
# 1. Backend Syntax-Check
cd backend && python3 -m py_compile main.py database.py models.py status.py routers/*.py services/*.py

# 2. Dateiübergreifende Integritäts-Tests (ohne pytest-Abhängigkeit, mit echtem SQLite + FK-Prüfung)
cd backend && python3 -m unittest tests/test_db_integrity.py

# 3. Frontend TypeScript-Check & Production-Build
cd frontend && npx tsc --noEmit && npm run build
```

Wenn `pytest` in der Zielumgebung installiert ist, zusätzlich:

```bash
cd backend && pytest tests
```
