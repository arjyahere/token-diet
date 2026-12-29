# Changelog

All notable changes to token-diet will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelist.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## Unreleased

### Added
- `structuredContent` stripping in `src/slim.js` — prevents full original data leak when truncating tool output. The `delete slimmed.structuredContent` clause in the truncation path ensures agents only see preview text + `fetch_more` note, while the full original is stored in the store for later retrieval via `fetch_more`.
- CI workflow fix: `npm ci` step added, `npm test` used instead of `node --test`, matrix reduced from 3×3 to 2×2 OS/Node combos.

### Changed
- LRU cache eviction in `src/store.js:41-46` — already implemented: `get()` moves accessed items to end of Map for LRU tracking, `_evictIfNeeded()` evicts from front (now LRU, not FIFO). All 56 tests pass.
- Version tags `v0.2.0` and `v0.2.1` removed from local and remote.

### Fixed
- `structuredContent` leak causing "zero real savings" — large results previously passed `structuredContent` through untouched via the spread operator, meaning 357K docs could return ~375K chars with "zero reduction". Fix adds `if ('structuredContent' in slimmed) delete slimmed.structuredContent` before returning truncated results.
- CI workflow: missing `npm install` step causing test failures on fresh agents.

## 0.2.1

- `structuredContent` stripping in `src/slim.js` — prevents full original data leak when truncating tool output.

## 0.2.0

- Renamed from `mcp-diet` to `token-diet`; fixed `_mcpDiet` → `_tokenDiet`; 7 code fixes; all 56 tests passing
- LRU eviction improvement: `get()` moves accessed items to end of Map
- Profiles: `low`, `medium`, `high` with preset configurations
- `--strip-tool-descriptions` flag added
- `--profile` flag added
- Report JSON + Markdown written at session exit
- `fetch_more` injection and paginating full content in chunks
- Loop guard: block after N identical uncached calls (default 3)
- Tool filter: `--allow-tools` / `--deny-tools`
- `--strip-tool-descriptions` opt-in for schema-diet
- `maxStoreEntries`, `maxStoreBytes`, `storeTtlMs` config options
- `cacheMode`: balanced, safe, off
- Report with: calls, cache hit rate, chars in/out, est. tokens saved, top wasters, dedupe/loop counts

## 0.1

- Initial release (was named `mcp-diet`; npm name taken)