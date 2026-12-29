# token-diet

[![tests](https://img.shields.io/badge/tests-56-passing-green)](./)
[![version](https://img.shields.io/badge/version-0.2.1-blue)](.)
[![license](https://img.shields.io/badge/license-MIT-yellowgreen)](./)

A local MCP proxy that reduces token waste in agentic coding sessions.

Token-diet sits between your AI agent (OpenCode/Claude Code/Cursor) and an MCP server, applying output slimming, deduplication, loop breaking, and tool filtering to cut token consumption. It writes a savings report after each session.

## Quick start

```bash
# run as stdio wrapper around any MCP server
npx token-diet --max-output-chars 4000 --report ./token-diet-report.json -- <your-mcp-server-command>

# print a saved report
npx token-diet report ./token-diet-report.json
```

## What it does

| Feature | Description |
|---|---|
| **Output slim** | Large tool text results are truncated to a snippet + `result_id`. The agent can call injected `fetch_more(result_id, offset, limit)` to read the rest. No silent drop. |
| **Dedupe / cache** | Identical `(server, tool, args)` calls return a cached result (exact match only). TTL configurable; `0` means never expire (session-level). |
| **Loop breaker** | After N identical uncached calls, the proxy returns an explicit error telling the agent to change approach. Default limit: 3. |
| **Tool filter** | `--allow-tools` / `--deny-tools` to hide noisy tools (schema-diet opt-in). |
| **Report** | After the session ends, writes JSON + Markdown report with: calls, cache hit rate, chars in/out, est. tokens saved, top wasters, dedupe/loop counts. |

## Install

Requires [Node.js](https://nodejs.org/) 18+.

```bash
# as a development dependency
npm i token-diet --save-dev

# or globally
npm i -g token-diet
```

## Configuration

Run token-diet with flags, or use a JSON config file (`--config path/to/config.json`). Any flag can be set in the config; command-line flags override config values.

```json
{
  "maxOutputChars": 4000,
  "cacheTtlMs": 600000,
  "loopLimit": 3,
  "maxStoreEntries": 500,
  "maxStoreBytes": 20971520,
  "storeTtlMs": 1800000,
  "allowTools": [],
  "denyTools": [],
  "stripToolDescriptions": false,
  "noCache": false,
  "cacheMode": "balanced",
  "reportFile": "./token-diet-report.json",
  "verbose": false,
  "doctor": false
}
```

### Command-line flags

| Flag | Default | Meaning |
|---|---:|---|
| `--max-output-chars` | `4000` | Truncate text tool output above this many chars |
| `--cache-ttl-ms` | `600000` (10 min) | Dedupe cache TTL in ms. `0` = session (never expire) |
| `--loop-limit` | `3` | Block after N identical uncached calls |
| `--max-store-entries` | `500` | Max stored full results |
| `--max-store-bytes` | `20MB` | Max stored bytes for full results |
| `--store-ttl-ms` | `1800000` (30 min) | Stored full-result TTL in ms. `0` = session (never expire) |
| `--allow-tools` | `(all)` | Only expose these tools (plus `fetch_more`) |
| `--deny-tools` | `(none)` | Hide these tools |
| `--strip-tool-descriptions` | `false` | Strip tool descriptions from `tools/list` (schema-diet opt-in) |
| `--no-cache` | `false` | Disable dedupe cache (safest for mutating/stateful servers) |
| `--cache-mode` | `balanced` | `balanced` (default, cache read-write), `safe` (cache read-like only), `off` |
| `--report` | `./token-diet-report.json` | Write JSON report to this path (also writes `.md`) |
| `--config` | `-` | Load configuration from this JSON file |
| `--verbose` | `false` | Log to stderr (never stdout) |
| `--version` | - | Print version and exit |
| `--doctor` | - | Run basic health check and exit |
| `--help` | - | Show this help |

## MCP config examples

### OpenCode (`opencode.jsonc`)

```jsonc
{
  "mcp": {
    "filesystem": {
      "type": "local",
      "command": ["npx","-y","token-diet","--","npx","-y","@modelcontextprotocol/server-filesystem","."]
    }
  }
}
```

### Claude Desktop / Cursor (`mcpServers` JSON)

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y","token-diet","--","npx","-y","@modelcontextprotocol/server-filesystem","."]
    }
  }
}
```

## Benchmark (simulated local)

`scripts/benchmark.js` runs a 10-task bloated workload (big reads + repeats) direct vs proxied:

| metric | direct | proxied |
|---|---:|---:|
| tool result chars | 100540 | 13134 |
| saved | - | 86.94% |

Simulated fixture benchmark, not a real-client claim. Run your own:

```bash
node scripts/benchmark.js
npx token-diet report ./benchmark-report.json
```

### Real-client (OpenCode session example)

Same proxy wrapped around `@modelcontextprotocol/server-filesystem` in a live OpenCode session (10 file reads across 5 files incl. 4 repeats + 1 `fetch_more` = 11 calls, report from `benchmark-report.json`):

| metric | value |
|---|---:|
| tool result chars | 81382 -> 31360 |
| saved (initial) | 66.88% |
| net saved incl. fetch_more | 50022 chars (~12500 est tokens) |
| calls (deduped) | 11 (4) |

Workload-specific real numbers from one session on this repo — not a general claim.

## Development

```bash
# run the test suite
node --test test/*.test.js

# run the benchmark
node scripts/benchmark.js
```

CI workflow: `.github/workflows/ci.yml` runs `npm ci` then `npm test` on ubuntu-latest/windows-latest with Node 18/20. All 56 tests must pass.
```

## Real smoke (local)

```bash
node scripts/smoke-real.js -- npx -y @modelcontextprotocol/server-memory
```

MCP Inspector (CLI) also works through the proxy:

```bash
npx -y @modelcontextprotocol/inspector --cli cmd /c "node src/cli.js -- node test/fixtures/big-server.js" --method tools/list
```

Verified locally: proxy forwarded initialize/tools/list/tools/call, injected `fetch_more`, and passed MCP Inspector tool listing.

## Limits

- **stdio MCP servers only** (no HTTP/SSE adapter yet).
- **Text truncation only**; mixed/image content passes through unchanged.
- **Tool filtering** is opt-in manual allow/deny (no auto profiles yet).
- **Run one real OpenCode/Claude/Cursor session** in your environment before relying on savings numbers.
- Dedupe is exact `(server, tool, args)` and skips likely mutating tools (`create/add/delete/update/...`); use `--no-cache` for fully stateful servers.
- **`structuredContent` stripping**: when tool output is truncated, the full original is stored in the local store; `fetch_more` can retrieve any part. The proxy strips `structuredContent` from slimmed results to prevent leaking full data through the proxy.**

## License

MIT

## Version history

| Version | Date | Notes |
|---|---|---|
| `0.1` | — | Initial release (was named `mcp-diet`; npm name taken) |
| `0.2` | 2026-12-25 | Renamed to `token-diet`; fixed `_mcpDiet` → `_tokenDiet`; 7 code fixes; all 56 tests passing |
| `0.2.1` | 2026-12-29 | `structuredContent` stripping in `src/slim.js`; CI workflow fix (`npm ci` + `npm test`); version tags `v0.2.0`/`v0.2.1` removed. |

---

## 🎯 Quick Commands for Users

Install (from GitHub, no npm needed):
```bash
npm i -g https://github.com/arjyahere/token-diet/tarball/main
```

Or via npx (no install):
```powershell
npx token-diet --profile medium -- \
  npx -y @modelcontextprotocol/server-filesystem .
```

View the readable report after session:
```bash
npx token-diet report ./token-diet-report.json
```

---

*Built with ❤️ for the agentic coding community. Reduce token waste, save money, and keep your sessions productive.*