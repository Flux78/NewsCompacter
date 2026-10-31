# Changelog

## [0.4] - 2026-10-31

### Added
- Persist alternate article fingerprints after semantic merges to avoid re-importing the same RSS story and repeating LLM work.
- Show tag-analysis attempt and success counts in the dashboard.
- Add focused tests for tag parsing, duplicate-group parsing, and tag merging.

### Changed
- Improve cross-language duplicate detection with article excerpts, source names, and publication dates; consolidate summaries using content from all merged sources.
- In `ORIG` mode, preserve the primary article's language in summaries.
- Accept fenced JSON and `{ "tags": [...] }` LLM responses, normalize duplicate tags, and log unusable responses.
- Retry incomplete tag sets (fewer than three distinct tags), persist results per article, and transfer tags when duplicate records are merged.
- Refresh the dashboard styling with a restrained light/dark palette and clearer card/source treatments.
- Report fetch and loading errors clearly; only start the manual-fetch cooldown after a successful fetch.

### Fixed
- Prevent empty API responses from being presented as a genuinely empty news list.
- Preserve article fingerprints across semantic deduplication so recurring feed entries do not repeatedly trigger LLM calls.
- Stop `start.sh` from deleting the SQLite database at startup.
