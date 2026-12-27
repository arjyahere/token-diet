# Changelog

## Unreleased
- **Project renamed to `token-diet`** (npm name `mcp-diet` belongs to an unrelated tool). CLI, bin, notices (`[token-diet]`), report header, `_tokenDiet` response marker, report filenames and examples all renamed; directory is `token-diet`.
- Real-client benchmark (OpenCode + filesystem server): 81382 -> 31360 chars, 66.88% saved, net 50022 incl. fetch_more.
- CSV detection fix: prose/markdown with commas no longer misclassified as CSV (previews collapsed to 2 head/tail lines).

## 0.1.1
- Stale-cache fix: mutating tool calls clear/skip dedupe cache.
- `--no-cache` and `--version` flags.
- Head+tail truncation preview (unicode-safe boundaries), result TTL/expiry, better report (cache hit rate, fetch_more count, net savings).
- More tests: passthrough, protocol, advanced pagination/report, flags (25 total).
- Safer process handling: spawn/stdio errors handled, no proxy crash on child start failure.

## 0.1.0
- Initial release.
- Stdio MCP proxy with lossless output truncation (`fetch_more`).
- Exact dedupe cache, loop guard, JSON/MD savings report.
- Opt-in tool allow/deny filter.
- Opt-in schema-diet (`--strip-tool-descriptions`).
- Windows shim spawn fix for `npx`/`npm`/`pnpm`/`yarn`.
- Real MCP smoke (memory/filesystem) + MCP Inspector CLI check.
- Local simulated benchmark script.
