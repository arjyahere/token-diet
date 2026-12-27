# Improvement Analysis: token-diet v0.2

## Current Baseline

| Metric | Result |
|---|---|
| **Chars saved (direct benchmark)** | 86.94% |
| **Chars saved (real OpenCode)** | 66.88% (net 50,022 chars) |
| **Dedupe cache hit rate** | 75% |
| **Loop guard limit** | 3 identical calls |
| **Tests** | 56/56 passing |
| **Code quality** | Zero mcp-diet refs, dead code removed |

## Improvement Opportunities (Ranked by Impact)

### 1. LRU Cache Eviction Instead of FIFO
- **Current**: Store uses FIFO (first-in-first-out) eviction in `_evictIfNeeded()`
- **Opportunity**: LRU (least-recently-used) would keep frequently-accessed results longer
- **Estimated impact**: +5-15% cache hit rate, meaning more dedupe savings
- **Code location**: `src/store.js` `_evictIfNeeded()` method
- **Effort**: Low-Medium (tracking access order adds ~10 lines)
- **Risk**: Low - same interface, just different eviction order

### 2. Adaptive `maxOutputChars` Per Content Type
- **Current**: Single `--max-output-chars` flag, same limit for all content types
- **Opportunity**: Different default limits per content type (JSON needs more than logs, etc.)
- **Estimated impact**: +2-5% additional savings by optimizing truncation per type
- **Code location**: `src/slim.js` `pickPreview()` and `slimResult()`
- **Effort**: Low (adjust budgets in `pickPreview()` per type)
- **Risk**: Low - already content-type-aware, just adjusting budgets

### 3. Model-Aware Token Estimation
- **Current**: Fixed `Math.ceil(chars / 4)` in `util.js`
- **Opportunity**: Different ratios per model family (e.g., Claude 3.5: ~3.5 chars/token, GPT-4: ~4 chars/token)
- **Estimated impact**: More accurate report, better user decisions (not direct savings increase)
- **Code location**: `src/util.js` `estTokens()`
- **Effort**: Medium (would need model detection or config)
- **Risk**: Low - already documented as "approximate only"

### 4. Content-Aware Budget Allocation
- **Current**: Fixed head+tail budgets per type
- **Opportunity**: Allocate more chars to content where full structure matters (JSON keys, code line numbers)
- **Estimated impact**: +1-3% perceived quality, same raw char savings
- **Code location**: `src/slim.js` `pickPreview()` budgets
- **Effort**: Low-Medium (adjust per-type budgets)
- **Risk**: Low - already type-differentiated

### 5. Multi-Tier Store (Hot + Warm Cache)
- **Current**: Single store with TTL and byte/entry caps
- **Opportunity**: Two tiers: hot results in fast in-memory cache, warm results on disk
- **Estimated impact**: +5-10% effective cache hit for long-running sessions
- **Code location**: `src/store.js` + new cache tier
- **Effort**: Medium (significant refactor of store eviction)
- **Risk**: Medium - changes data lifecycle

### 6. Predictive Truncation (Skip Unnecessary Middle)
- **Current**: Head+tail preserves first/last portions
- **Opportunity**: For certain types (logs, code), skip sections users least likely to need
- **Estimated impact**: +1-2% perceived savings, same raw chars
- **Code location**: `src/slim.js` `pickPreview()`
- **Effort**: Medium (requires heuristics per type)
- **Risk**: Low - optional enhancement

### 7. Cache Warming / Pre-Load Frequently-Used Results
- **Current**: Cache only stores results that come through the proxy
- **Opportunity**: Pre-load common tool results on startup
- **Estimated impact**: Varies heavily by use case
- **Code location**: `src/proxy.js` startup
- **Effort**: Medium-High (requires knowing what's "common")
- **Risk**: Medium - adds startup complexity

## What's Already Optimized (v0.2 Improvements Over v0.1)

| Feature | v0.1 | v0.2 | Delta |
|---|---|---|---|
| **TTL 0 = session** | Not explicit | ✅ `storeTtlMs=0` never expires | New |
| **`--doctor` flag** | Basic | ✅ Accepts `--doctor` or bare `doctor` | New |
| **Token estimate separation** | Equated chars with tokens | ✅ `estTokens()` separate from `netCharsSaved` | Fixed bug |
| **Windows quoting** | Broken for npx/npm | ✅ `quoteWin` properly escapes `"` → `""` | Fixed |
| **Dead code removal** | Present | ✅ `src/token-estimator.js` removed, `cutAtNewline` from `slim.js`, `markError/reset` from `loop.js` | Cleaned |
| **put() eviction bug** | Evicted entry re-inserted | ✅ Re-inserts if immediately evicted after `maxBytes` cap | Fixed |
| **Signal exit codes** | `process.exit(0)` on SIGINT/SIGTERM | ✅ `process.exit(1)` on SIGINT/SIGTERM | Fixed |
| **Report `estNetTokensSaved`** | `estTokens(netSaved)` raw | ✅ Correctly `estTokens(netSaved)` (per `report_est.test.js`) | Fixed |

## Verdict: Can We Improve the Score?

**Yes, but with diminishing returns.**

| Priority | Improvement | Expected Gain | Effort | Recommendation |
|---|---|---|---|---|
| **P1** | LRU eviction over FIFO | +5-15% cache hit | Low | **Worth doing** - real improvement, low risk |
| **P2** | Content-aware budget allocation | +1-3% perceived quality | Low | **Worth doing** - small code change | 
| **P3** | Model-aware token estimation | Accuracy, not savings | Medium | **Nice to have** - report quality |
| **P4** | Multi-tier store | +5-10% long-session hit | Medium-High | **Later** - significant refactor |
| **P5** | Predictive truncation | +1-2% perceived | Medium | **Later** - heuristics needed |

**Current score: 86.94% direct / 66.88% real OpenCode**

The **biggest remaining opportunity** is LRU eviction (P1). Changing FIFO to LRU in the Store class would give the most significant real improvement with the least code change. This would increase dedupe rates and thus overall token savings.

**For increasing the area of use case**: The project already works with:
- ✅ Any MCP server (specified after `--`)
- ✅ Any model (model-agnostic proxy)
- ✅ Any agent (OpenCode, Claude Code, Cursor, etc.)
- ✅ Any OS (Windows quoting fixed, Linux/macOS supported)
- ✅ Local or remote deployment
- ✅ Global (`npm i -g`) or per-project (`npx`)

The main gap is **HTTP/SSE MCP adapters** — the proxy is stdio-only (Phase 1). Adding that would expand use cases but is a major feature, not a small improvement.

**Bottom line**: LRU eviction is the highest-impact, lowest-effort improvement. Everything else either has minimal gain or is already well-served by the current design.