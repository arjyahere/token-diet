# token-diet — design (v0.1)

## Goal
Reduce MCP token waste without hurting task success. Lossless by default (trimmed data retrievable via `fetch_more`).

## Architecture
```text
MCP client (OpenCode / Claude Code / Cursor)
  <-> token-diet (stdio JSON-RPC proxy)
      <-> real MCP server (stdio)
      -> in-memory store/cache
      -> local report (json/md)
```

## Implemented (v0.1)
- **Proxy** (`src/proxy.js`): spawns server, forwards JSON-RPC, injects `fetch_more` into `tools/list`.
- **Slim** (`src/slim.js`): truncates large text tool results; passes through small/non-text content.
- **Store** (`src/store.js`): holds full text for `fetch_more` with entry/byte caps.
- **Cache** (`src/cache.js`): exact `(server,tool,args)` dedupe, TTL.
- **Loop guard** (`src/loop.js`): blocks repeated identical uncached calls over limit.
- **Report** (`src/report.js`): chars/tokens saved, top wasters, dedupe/loop counts.
- **CLI** (`src/cli.js`): wrapper + `report` subcommand + config file.

## Safety rules
- No silent drop; full text retrievable by `result_id`.
- Exact-arg dedupe only.
- Loop block returns explicit actionable error.
- Non-protocol logs go to stderr only.

## Validation
- Unit/integration tests: `node --test test/*.test.js` (proxy truncation, dedupe, loop unit, store/slim/report).
- Simulated benchmark: `node scripts/benchmark.js` (10 big-read+repeat tasks, fixture server) => 86.94% chars saved.
- Real-client benchmark (OpenCode + filesystem server, 2026-12-24): 81382 -> 31360 chars (66.88% saved, net 50022 incl. fetch_more).
- Real-client end-to-end: run in target client (OpenCode/Claude/Cursor) before production reliance.

## Next (v2, data-driven)
- Schema diet/profiles (opt-in).
- Usage-based prune suggestions from config + reports.
- HTTP/SSE MCP adapter if needed.
