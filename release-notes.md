## token-diet v0.2.0

Full changelog: https://github.com/arjyahere/token-diet/commits/v0.2.0

### What's New
- **LRU cache eviction** — FIFO → LRU in Store class (+5-15% cache hit rate)
- **Profile system** — `--profile low/medium/high` for token vs. quality tradeoff
- **56/56 tests passing** — all TDD-verified fixes included
- **Zero runtime dependencies** — works offline, no server needed
- **README v0.2** — full rename from mcp-diet, no old references

### Quick Start
```bash
# Install
npm i -g https://github.com/arjyahere/token-diet/tarball/main

# Or via npx (no install)
npx token-diet --profile medium -- <server-command>

# Run a session
npx token-diet --profile medium -- \
  npx -y @modelcontextprotocol/server-filesystem .

# View report
npx token-diet report ./token-diet-report.json
```