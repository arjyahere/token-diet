# token-diet — Complete Product (design)

**Date:** 2026-12-24 · **Status:** final draft for approval · **Approach:** sequenced guardrails → harness → gated tuning → complete product · **Builder check:** done (6 questions resolved below)

## Intent / why

token-diet works end-to-end (validated: 66.9% initial savings, net 50,022 chars in a real OpenCode session). But DESIGN.md's core promise — "Reduce MCP token waste **without hurting task success**" — is unmeasured, and two incidents proved capability can silently erode:

1. README.md collapsed to a 355-char preview (CSV misdetection in `detectType`) — agent nearly blind; fixed, but nothing prevents recurrence.
2. Small-output server ran **net negative** (156 in → 495 out) — dedupe notices cost more than they saved.

**User goal (verbatim):** *no compromise in output or agent capabilities, but should reduce consumption of token wherever possible.*

**Production requirement (verbatim):** *this mcp going to be in production, need to be independent so that anyone can install it from GitHub or something and use it normally.* → strictest bar: the proxy sits in a client config as a single point of trust; regressions reach every user's sessions.

**Setup rule (verbatim):** *user can setup by their choice, and after setup everything like flags/commands should be accessible from OpenCode or whatever CLI it's using that terminal.* → all configuration flows through the MCP client's own config (command-array flags) or the CLI (`--config`, `report`); no hidden steps.

**Scope addition (verbatim):** *add that too — make complete product.* → tuning features are **in** this plan, and the plan ends with a releasable product: tuned defaults, all transports, published install.

## Goals

1. Three invariants enforced by tests: **lossless**, **never-blind**, **never-negative**.
2. Fill `taskSuccessRate` + `latencyOverheadMs` via an A/B harness writing a single gate artifact.
3. **Tuning features built and gated:** preview budgets, schema-diet profiles, prune suggestions, description-stripping decisions — defaults may rise only with a green gate.
4. Security posture for production: threat-model draft + focused guidance review.
5. **Distribution:** git repo → GitHub → installable via npm/GitHub, configured from any MCP client's config.
6. **Transport completeness:** stdio (core, existing) **+ HTTP/SSE remote servers** so the product works with the wider MCP ecosystem.
7. Release as **v1.0.0** with reconciled changelog and verified install path.

## Non-goals

- Fuzzy / near-duplicate caching — violates the exact-`(server,tool,args)` safety rule.
- Auto-enabling schema/description stripping **without gate proof** — opt-in first; default promotion only via a green gate run.
- Auto-passthrough mode for small-output tools — **considered and dropped**: the per-call notice guard already reaches net-zero on small outputs.
- Changing the MCP protocol surface beyond injected `fetch_more` (no custom endpoints).

## Anti-goals (failure even if it "works")

- Shipping higher savings numbers while `taskSuccessRate` stays unfilled.
- A guardrail that passes tests but still leaves the agent blind (proxy metric with no spot-check).
- Breaking the report JSON shape or the existing tests.
- Requiring any setup step that isn't expressible in a standard MCP client config or the CLI.
- A tuning feature whose default changed without a recorded green gate run.

## Constraints

- Node 18+; **no new runtime dependencies** for the stdio core (zero-dep); HTTP/SSE phase may add a client dependency only if Node's built-ins can't carry it (justified in-plan if needed).
- Windows spawn quirks (`npx` shims) must keep working.
- Report JSON stays backward compatible; config keeps live-reload behavior.
- High blast radius: production distribution means every bug reaches every user's sessions.

## Approaches considered

| # | Approach | Trade |
|---|---|---|
| 1 | Prove first (A/B harness, then tune) | Real numbers, but nothing prevents the next README-class bug while waiting |
| 2 | Guardrails as code (tests encode invariants, then tune) | Fast, permanently catches preview bugs — but size floor is only a proxy for task success |
| **3** | **Sequenced: guardrails → harness → gated tuning → complete product** | Only path where "no compromise" is both **enforced and provable**; slower first savings |

Picked **3** (user: "go"; scope later expanded by user: "add that too — make complete product").

## The design

### Phase 1 — Guardrails (invariants as tests + minimal fixes)

**Never-negative = per-call notice guard** (one principle, two small guards; builder-check clarification):
- *Dedupe path* (`src/proxy.js`): attach the `[token-diet] deduped…` notice only when `notice.length < cachedPayload.length`. Small cached payloads return content byte-identical to a direct call → net-zero on small-output servers instead of net-negative. The notice is **owner observability, not agent input** (decided) — the report already counts `deduped`; the agent loses nothing because content is identical.
- *Slim path* (`src/slim.js`): when `preview + note ≥ original`, pass the original through unslimmed — slimming must never make a call bigger than passthrough.
- `fetch_more` is agent-initiated retrieval: counted honestly (can push session totals toward zero); stays a documented known limit, not a guard.
- Unit of the invariant: **per call** — "no proxy-injected notice may make a single call bigger than passthrough would have been."

**Never-blind rule** (`src/slim.js`):
- Preview floor: a slimmed preview must be ≥ `maxChars / 4`; smaller originals are not slimmed (already true). Every supported content type must land above the floor.
- Regression suite over content types — README-style markdown, JSON, log, code, real CSV, plain text — asserting `pickPreview` mode **and** floor for each.

**Lossless rule**:
- Round-trip test per content type: `slimResult` → chunk-walked `fetch_more` → **text equality** with the trailer stripped (decided; matches existing lifecycle-test pattern). Multi-block results are joined by `slimResult` today — joined-text fidelity is the bar; structural multi-block fidelity is explicitly not required.

### Phase 2 — A/B harness (fills the promised report fields)

`scripts/benchmark-gate.js` → **`benchmark-gate.json`** (harness-owned, single file, both arms; `src/report.js` shape untouched — decided):

- Runs on **fixtures** (decided): deterministic, offline, Windows-safe, usable as a committed gate artifact. Fixture workload mirrors real usage shapes (decided default: **heavy file reads + big scrape/JSON blobs + repeated calls**).
- Fixed task list; each task = scripted tool-call workload **with a checkable end-state assertion** (e.g. "content X recoverable after reads/fetch_more").
- Two arms, same tasks/data: **direct** (no proxy) and **proxied**.
- Writes both arms' `taskSuccessRate` (passed/total) and `latencyOverheadMs` (proxied − direct wall time) into `benchmark-gate.json`.

**Paired manual session (real-agent arm)** — critical path, user-run (decided):
- I deliver: exact task checklist + recording format (small table → README).
- User runs: Session A (proxy off) / Session B (proxy on), same prompt, ~15 min; notes completion, fetch_more usage, anything stuck; pastes results.
- Why the user: flipping the proxy means editing the **global** client config, and "did the agent feel hampered" is a human judgment. Once now, once per major release. Scripted workload ≠ real agent behavior — **both** are reported, neither silently trusted.

### Phase 3 — Tuning features (in scope per user; every default change gated)

Ship order (cheapest/least-risk first). All features ship **opt-in first**; any *default* change requires a recorded green gate run with no `taskSuccessRate` regression.

- **3a. Prune suggestions** *(advisory, zero behavior change)* — report gains a "suggested flags" section computed from session data, e.g. `deny-tools "x" would have saved 12345 chars (34% of session)`. Validated for accuracy against the harness; no gate needed (nothing changes at runtime).
- **3b. Preview budgets + `--max-output-chars` default review** *(constants)* — re-tune head/tail budgets per content type against gate runs; decide the 4000 default with data instead of vibes.
- **3c. Schema-diet profiles** *(new opt-in feature)* — `--profile <name>` (e.g. `lean`, `minimal`): named, documented sets of tool/description reductions built from what 3a's reports show. Default = off (current behavior). Each profile ships with its own recorded gate run.
- **3d. Description-stripping promotion** *(default decision)* — `--strip-tool-descriptions` already exists; use gate evidence to decide whether any profile makes it default-on.

**Gate rule:** a change may raise *defaults* only if `benchmark-gate.json` passes with no `taskSuccessRate` regression; otherwise opt-in or not at all.

### Phase 4 — Security (parallel, guidance-only)

- Draft `THREAT-MODEL.md` at repo root (security-audit skill, threat-model-draft workflow: one file, read-only pass, statements marked assumed).
- Focused guidance review of proxy trust surfaces: spawn/arg construction, env passthrough (API keys flow through), report file contents, store eviction, stdout purity, **HTTP client surface (Phase 6)**.
- **No full audit** in this plan; production bar means it stays an explicit future option the user requests by name.

### Phase 5 — Distribution (production packaging & release)

- **Git:** initialize the repo, structured commits, tag the release. *(Currently not a git repo — required for any GitHub install.)*
- Install paths: npm (`npx token-diet`) **and** GitHub (`npm i github:<owner>/token-diet`), verified from a clean checkout.
- Per-client setup examples: OpenCode, Claude Desktop, Cursor (extend existing `examples/`); every flag reachable from the client's command array.
- CLI completeness: `--config`, `report`, `--doctor` documented as the terminal path (setup rule).
- Version hygiene: reconcile CHANGELOG (stops at 0.1.1) with package.json (0.2.0); release as **v1.0.0** *(call — vetoable)*.
- README rewritten around "any client, any terminal" + install section.

### Phase 6 — HTTP/SSE adapter (transport completeness; last phase; vetoable)

- token-diet keeps its stdio face toward the agent, but can now dial **out** to remote streamable-HTTP/SSE MCP servers: `agent ←stdio→ token-diet ←HTTP→ remote server`.
- All guardrails (slim/cache/loop/report/`fetch_more`) apply identically on the remote path.
- Testing: local fixture HTTP server in tests + one manual smoke against a public remote server.
- Placed last so the product ships even if descoped; stdio remains the core. *(Call — say if stdio-only is enough for "complete".)*

## Known limits (documented, not fixed here)

- Savings assume the agent reads previews + partial `fetch_more`; an agent that re-reads everything can approach net-zero (the lossless guarantee working as intended).
- Dedupe/loop mechanics unchanged: exact-match only.
- `fetch_more` retrievals count as cost in session totals (agent-initiated by design).

## Verification (definition of done)

1. `node --test test/*.test.js` green (existing + new guardrail tests).
2. New tests: per-call never-negative guards (dedupe + slim), per-type preview floor, per-type text round-trip.
3. `benchmark-gate.json` exists with `taskSuccessRate` and `latencyOverheadMs` populated for both arms.
4. Paired manual session: checklist delivered, user ran it, results recorded in README.
5. `THREAT-MODEL.md` written, statements marked assumed.
6. Each Phase 3 feature has a recorded gate run; any default change cites a green run.
7. Install-from-GitHub path verified from a clean checkout; per-client examples work as written.
8. HTTP/SSE: fixture test green + one manual remote smoke *(if Phase 6 not vetoed)*.
9. v1.0.0 tagged; CHANGELOG reconciled; README install section live.

## Decisions log (user answers + calls made during builder check)

| # | Question | Decision | Who |
|---|---|---|---|
| 1 | Production/independent? | Yes — strictest bar, Distribution phase | user |
| 2 | Setup surface | All flags/commands via client config or CLI, no hidden steps | user |
| 3 | Phase 3 scope | ~~A — gate only~~ → **full tuning features in-plan** | user ("add that too — make complete product") |
| 4 | Real workload | Default: heavy file reads + big blobs + repeats; revisit when real usage differs | call (user declined to specify) |
| 5 | Dedupe notice purpose | Owner observability; suppress from payload when it doesn't pay | call (user declined to specify) |
| 6 | Never-negative granularity | Per-call notice guard (dedupe + slim), fetch_more exempt as agent-initiated | call (builder-check Q2) |
| 7 | Harness target | Fixtures; real servers covered by the manual paired session | call (builder-check Q4) |
| 8 | Metric fields location | Harness-owned `benchmark-gate.json`; `src/report.js` untouched | call (builder-check Q5) |
| 9 | Round-trip bar | Joined-text equality, trailer stripped, chunk-walked | call (builder-check Q6) |
| 10 | Paired session owner | User runs with my checklist; critical path | call (builder-check Q3) |
| 11 | HTTP/SSE | Included as final, vetoable phase | call (reads "complete product") |
| 12 | Release version | 1.0.0 with reconciled changelog | call (vetoable) |

## What's left to the builder

- Concrete floor constant (`maxChars / 4` starting proposal; keep ≥ 25%).
- Harness assertion format and fixture layout (mirror the workload shapes above).
- Exact notice-suppression threshold (proposal: suppress when payload < 2 × notice length).
- Phase 3 feature specs: profile file format, prune-suggestion computation, budget table.
- Phase 6 transport choice (Node built-in `fetch` + minimal SSE parsing vs one small dependency — justify in-plan).
- Implementation order within phases (phases themselves are ordered).
- Existing tests asserting intentionally-changed behavior follow the new behavior; suite must stay green.
