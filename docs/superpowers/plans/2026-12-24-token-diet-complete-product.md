# token-diet Complete Product Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship token-diet v1.0.0 as a production-ready, zero-compromise MCP token firewall: enforced lossless/never-blind/never-negative invariants, an A/B gate harness with task-success metrics, gated tuning features (prune suggestions, budgets, profiles), threat model + focused security review, and GitHub/npm distribution.

**Architecture:** Sequenced phases over the existing zero-dep Node stdio proxy: first two per-call guards in `proxy.js`/`slim.js` plus a per-type preview floor (tests encode the invariants), then a fixture-driven A/B harness that writes `benchmark-gate.json` (the gate every default change must pass), then additive tuning features (report suggestions, profile presets), then docs/security/distribution. Phase 6 (HTTP/SSE) is explicitly **not** in this plan — it gets its own follow-up plan (independent subsystem, spec places it last, user may veto).

**Tech Stack:** Node.js 18+, CommonJS, `node:test` + `node:assert/strict`, zero runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-token-diet-no-compromise-savings-design.md`

## Global Constraints

- Node 18+; **zero new runtime dependencies** (this plan covers Phases 1–5 only).
- Windows spawn quirks must keep working: never touch the `winShims`/`quoteWin`/`shell:true` path in `src/proxy.js:54-63` except to leave it alone; repo path contains spaces (`D:\GitHub Projects\MCP\token-diet`) and must keep working everywhere.
- Report JSON stays backward compatible: **additive keys only**, never rename/remove existing keys; existing tests stay green (tests asserting intentionally-changed behavior follow the new behavior).
- All configuration reachable from an MCP client's command array or the CLI (`--config`, `report`); no hidden setup steps.
- Invariants (spec): **lossless** (fetch_more round-trips text), **never-blind** (slimmed preview ≥ `maxChars / 4`), **never-negative** (no proxy-injected notice may make a single call bigger than passthrough would have been; `fetch_more` is exempt as agent-initiated).
- Any *default* change requires a recorded green gate run with no `taskSuccessRate` regression (spec gate rule).
- The dedupe notice is owner observability, not agent input: it may be suppressed; the report must still count `deduped`.

## Review Focus

Spec-implied failure modes no single task's happy-path test covers; each line's test lives in the named task.

1. **Boundary equality in both never-negative guards** — when note+payload exactly equals passthrough cost, a reasonable person expects suppression (never bigger), not off-by-one overhead. → equality-case tests in Task 2 (dedupe) and Task 3 (slim).
2. **Mutating-tool cache semantics must survive notice suppression** — `create_*` etc. still bypass/clear cache exactly as before (`src/proxy.js:37-46,102-103,133`). → Task 2 keeps `test/cache-invalidation.test.js` green and adds a mutating-tool assertion.
3. **Gate must not flake on latency** — a noisy machine must not fail the gate; only `taskSuccessRate` decides pass/fail, latency is informational. → Task 6 unit-tests `gateVerdict` with equal rates and absurd latency → pass.
4. **Windows spaces-in-path spawning** — the harness spawns `node src/cli.js` with the real repo path (spaces) on every run; any quoting regression breaks it immediately. → Task 6 `test/gate.test.js` runs the full harness in-repo (this is the pin; do not change spawn code in any task).
5. **Report JSON backward compatibility** — Task 8 adds `suggestedFlags`; a consumer reading only pre-change keys must see identical data. → Task 8 test asserts every pre-change `summary` key still present with unchanged semantics on the existing savings test.

---

### Task 1: Repo bootstrap (git init + baseline)

**Files:**
- Modify: none (creates `.git/`)
- Test: entire suite as baseline

**Interfaces:**
- Consumes: nothing
- Produces: a git repo where every later task commits; baseline test count (51 passing) recorded

- [ ] **Step 1: Initialize repo and commit current state**

Stray test artifacts exist (`test/tmp-report.md`, `test/tmp-in.txt` — `.gitignore` only covers `tmp-*.js`). Add `test/tmp-*` to `.gitignore` first so they are not committed as baseline.

```bash
git init
git add -A
git commit -m "token-diet v0.2.0 baseline before v1.0.0 work"
```

- [ ] **Step 2: Run full suite to record baseline**

Run: `node --test test/*.test.js`
Expected: PASS, 51 tests (record actual count in commit message of Step 3 if different)

- [ ] **Step 3: Verify doctor + help work from repo**

Run: `node src/cli.js --doctor && node src/cli.js --help`
Expected: all `OK` lines; help prints options table; exit 0

---

### Task 2: Never-negative guard — dedupe notice

**Files:**
- Modify: `src/proxy.js` (cache-hit path, lines 145-156)
- Test: `test/dedupe.test.js` (extend; follow its existing spawn/call helper)

**Interfaces:**
- Consumes: `cache.get()` returns `{ content, originalInChars, outChars, isError }` (existing)
- Produces: cache-hit response rule — the `[token-diet] deduped…` note block is included **iff** `JSON.stringify([note, ...base]).length < inChars`, where `base = Array.isArray(cached.content) ? cached.content : []` and `inChars = Number(cached.originalInChars || outChars)`; `_tokenDiet: { deduped: true }` and `report.record({..., deduped: true})` always fire regardless

- [ ] **Step 1: Write the failing tests**

Add to `test/dedupe.test.js` (adapt the `runProxy` helper already used in this file — note it **deletes the report file on close** (line 41), so for the report assertion either read the report before `close` or extend the helper to return its contents):

```js
test('dedupe notice suppressed when it would not pay for itself', async () => {
  // small payload, no slimming (payload < maxOutputChars)
  const a = await callIdentical(); // first call
  const b = await callIdentical(); // cache hit
  assert.equal(b.content.length, 1);                 // no note block
  assert.equal(b.content[0].text, a.content[0].text); // byte-identical to fresh result
  assert.ok(JSON.stringify(b).length <= JSON.stringify(a).length); // never bigger than fresh (equality boundary)
});

test('dedupe notice kept when payload is large (slimmed)', async () => {
  const b = await callIdenticalBig(); // big tool output, cache hit
  assert.ok(b.content.some(c => c.text.includes('[token-diet] deduped')));
});

test('suppressed notice still counted in report', async () => {
  // after two identical small calls + proxy exit: report summary.deduped === 1
  assert.equal(reportSummary.deduped, 1);
});
```

Also extend the mutating-tools assertion: an identical pair of `create_*`-style calls (or whatever mutating tool the fixture exposes) must show **no** cache hit on the second call (fresh content both times) — pins Review Focus 2.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/dedupe.test.js`
Expected: FAIL — note block still present on small payloads

- [ ] **Step 3: Implement the condition in `src/proxy.js` cache-hit path**

Replace the unconditional note (line 149-150) with: build `base`, compute `withNote = JSON.stringify([note, ...base]).length`, use `[note, ...base]` only when `withNote < inChars`, else serve `base` (wrapped as content array). Keep `_tokenDiet` and `report.record` unchanged. One comment line: why (note must cost less than the passthrough it annotates).

- [ ] **Step 4: Run full suite**

Run: `node --test test/*.test.js`
Expected: PASS (update any pre-existing assertion that expected the note on small payloads to expect byte-identical content instead — that behavior change is the point)

- [ ] **Step 5: Commit**

```bash
git add src/proxy.js test/dedupe.test.js
git commit -m "never-negative: suppress dedupe notice when it would enlarge the response"
```

---

### Task 3: Never-negative guard — slim pass-through

**Files:**
- Modify: `src/slim.js` (`slimResult`, lines 114-126)
- Test: `test/core.test.js` (extend)

**Interfaces:**
- Consumes: `pickPreview(text, maxChars) -> {preview, mode}`; `store.put(text) -> id` (existing)
- Produces: `slimResult` returns the exact small-payload shape `{ result, inChars: text.length, outChars: text.length, savedChars: 0, slimmed: false }` (pass-through) whenever `preview.length + note.length >= text.length`

- [ ] **Step 1: Write the failing test**

```js
test('slimResult passes through when preview+note would not shrink the response', () => {
  const store = new Store();
  const text = 'x'.repeat(4100);           // just over default cap 4000
  const r = slimResult({ content: [{ type: 'text', text }] }, store, 4000);
  assert.equal(r.slimmed, false);
  assert.equal(r.result.content[0].text, text);   // full original, agent gets everything
  assert.equal(r.outChars, 4100);
});

test('slimResult still slims when savings exceed the note', () => {
  const store = new Store();
  const r = slimResult({ content: [{ type: 'text', text: 'y'.repeat(14000) }] }, store, 4000);
  assert.equal(r.slimmed, true);
  assert.ok(r.savedChars > 0);
});

test('never-negative across the boundary sweep (equality included)', () => {
  for (let L = 3990; L <= 4300; L++) {       // crosses preview+note === text.length exactly
    const store = new Store();
    const r = slimResult({ content: [{ type: 'text', text: 'x'.repeat(L) }] }, store, 4000);
    assert.ok(r.outChars <= r.inChars, `L=${L}: out ${r.outChars} > in ${r.inChars}`);
  }
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test test/core.test.js`
Expected: FAIL on the first test (4100-char input currently slims to ~4200 with note — bigger than input)

- [ ] **Step 3: Implement the guard in `slimResult`**

Order: `store.put` → `pickPreview` → build `note` → **if `preview.length + note.length >= text.length`, return the pass-through shape above** (leave the stored entry; it is bounded by existing store caps/TTL — do not add Store API) → else proceed as today. Update the existing "truncates large text" test only if its fixture now trips the guard (it uses 500 chars vs cap 100 — savings still exceed note, so it should not).

- [ ] **Step 4: Run full suite**

Run: `node --test test/*.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/slim.js test/core.test.js
git commit -m "never-negative: pass original through when slimming would not shrink it"
```

---

### Task 4: Never-blind — preview floor + per-type detection regression

**Files:**
- Modify: `src/slim.js` (`pickPreview`, lines 48-111)
- Test: `test/core.test.js` (extend)

**Interfaces:**
- Consumes: `pickPreview(text, maxChars)` existing modes: `full | head+tail | head | csv_head+lastrows`
- Produces: guarantee — for any `text.length > maxChars`, returned `preview.length >= Math.floor(maxChars / 4)`; type-specific previews that miss the floor fall back to generic head+tail with `tailBudget = Math.min(800, Math.floor(maxChars / 4))`, `headBudget = maxChars - tailBudget`

- [ ] **Step 1: Write the failing tests**

```js
test('pickPreview honors the floor for every content type', () => {
  const maxChars = 4000, floor = maxChars / 4;
  const cases = {
    markdown: '# Title\n' + 'prose line, with, some, commas, here\n'.repeat(200),
    json: JSON.stringify({ rows: Array.from({ length: 500 }, (_, i) => ({ i, v: 'value' + i })) }),
    log: Array.from({ length: 500 }, (_, i) => `2026-12-24T00:00:${String(i % 60).padStart(2, '0')}Z event ${i}`).join('\n'),
    code: Array.from({ length: 500 }, (_, i) => `function f${i}() { return ${i}; }`).join('\n'),
    csv: 'a,b,c\n' + Array.from({ length: 4 }, () => 'tiny,short,row').join('\n') + '\n' + 'H'.repeat(6000) + '\n' + 'x,y,z\n',
    plain: 'z'.repeat(9000),
  };
  for (const [name, text] of Object.entries(cases)) {
    const { preview } = pickPreview(text, maxChars);
    assert.ok(preview.length >= floor, `${name}: ${preview.length} < ${floor}`);
  }
});

test('markdown is detected as text, wide even csv stays csv', () => {
  assert.equal(detectType(README_LIKE_MD), 'text');
  assert.equal(detectType('name,age,city\nalice,30,paris\nbob,25,rome\n'), 'csv');
});
```

(The CSV case is the known violator: tiny header/last rows around one huge middle row → old preview ≈ 250 chars < floor.)

- [ ] **Step 2: Run to verify failure**

Run: `node --test test/core.test.js`
Expected: FAIL with `csv: 250-ish < 1000`

- [ ] **Step 3: Add the floor fallback at the end of `pickPreview`**

Before returning any non-`full` preview: `if (preview.length < Math.floor(maxChars / 4))` recompute with the generic head+tail formula in Interfaces (this also future-proofs new type branches). Keep existing branches untouched otherwise.

- [ ] **Step 4: Run full suite + the live README check**

Run: `node --test test/*.test.js` then `node -e "const {pickPreview}=require('./src/slim');const fs=require('fs');const r=pickPreview(fs.readFileSync('README.md','utf8'),4000);console.log(r.mode,r.preview.length)"`
Expected: PASS; `head+tail` and length ≥ 1000 (README regression from the incident)

- [ ] **Step 5: Commit**

```bash
git add src/slim.js test/core.test.js
git commit -m "never-blind: enforce preview floor with head+tail fallback per content type"
```

---

### Task 5: Lossless — per-type round-trip tests

**Files:**
- Modify: `test/fetch-more-lifecycle.test.js` (extend; follow its existing trailer-strip + chunk-walk pattern)
- Modify: none in `src/` (tests only — if a test fails, the bug fix becomes an appended mini-step with its own commit)

**Interfaces:**
- Consumes: `Store.put(text) -> id`, `store.fetch(id, offset, limit) -> { text, has_more, ... }` (existing)
- Produces: per-type proof that stored text round-trips byte-equal

- [ ] **Step 1: Write the failing/companion tests**

For each type fixture from Task 4 (`markdown, json, log, code, csv, plain`), all `> maxChars`:

```js
test('round-trip: <type> stored original equals chunk-walked fetch', () => {
  const store = new Store();
  const r = slimResult({ content: [{ type: 'text', text }] }, store, 4000);
  assert.equal(r.slimmed, true);
  let out = '', offset = 0, guard = 0;
  for (;;) {
    const c = store.fetch(r.resultId, offset, 1000);
    out += c.text; offset += c.text.length;
    if (!c.has_more || ++guard > 100) break;
  }
  assert.equal(out, text);            // byte-equal joined text, no trailer inside store
});
```

- [ ] **Step 2: Run to verify**

Run: `node --test test/fetch-more-lifecycle.test.js`
Expected: PASS for all six types (if any fails: fix `slimResult`/`Store.put` minimally — e.g. storing preview instead of original — in a separate commit `fix: store original text for lossless round-trip`)

- [ ] **Step 3: Run full suite**

Run: `node --test test/*.test.js`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add test/fetch-more-lifecycle.test.js
git commit -m "lossless: per-type round-trip byte-equality tests"
```

---

### Task 6: A/B gate harness

**Files:**
- Create: `scripts/benchmark-gate.js`
- Create: `test/gate.test.js`
- Modify: `.gitignore` (ensure `benchmark-gate.json` is NOT ignored — current pattern `benchmark-report.*` does not match it; verify)

**Interfaces:**
- Consumes: fixture server `test/fixtures/big-server.js`; proxy via `node src/cli.js -- <server>`; workload pattern from `scripts/benchmark-gate.js`'s sibling `scripts/benchmark.js` (same fixture, same task shapes)
- Produces:
  - CLI: `node scripts/benchmark-gate.js [--quick] [--out <file>] [--diet-args "<flags>"]` (default out: `benchmark-gate.json`; `--diet-args` is split and appended to the proxied arm's `src/cli.js` invocation — used by Task 9 to gate non-default flags)
  - `module.exports = { gateVerdict }` for testing; `if (require.main === module)` runs
  - `gateVerdict({ directRate, proxiedRate }) -> { pass: boolean, reason: string }` — `pass = proxiedRate >= directRate`; latency never consulted
  - Output file shape (exact keys): `{ generatedAt, tasks: [{ name, direct: { pass, ms }, proxied: { pass, ms } }], taskSuccessRate: { direct, proxied }, latencyOverheadMs, savings: { charsIn, charsOut, savedPct, netCharsSaved } }`
  - Exit code: 0 iff `gateVerdict().pass`, else 1

- [ ] **Step 1: Write the failing test**

```js
test('gateVerdict: success parity passes regardless of latency', () => {
  assert.equal(gateVerdict({ directRate: 100, proxiedRate: 100 }).pass, true);
  assert.equal(gateVerdict({ directRate: 100, proxiedRate: 80 }).pass, false);
});

test('harness runs and writes both arms (--quick)', async () => {
  const out = path.join(os.tmpdir(), 'gate-test.json');
  const { status } = spawnSync('node', ['scripts/benchmark-gate.js', '--quick', '--out', out], { cwd: repoRoot });
  const g = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(status, 0);
  assert.ok(g.taskSuccessRate.direct !== undefined && g.taskSuccessRate.proxied !== undefined);
  assert.equal(typeof g.latencyOverheadMs, 'number');
  assert.ok(g.savings.charsIn > 0);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test test/gate.test.js`
Expected: FAIL — script does not exist

- [ ] **Step 3: Implement `scripts/benchmark-gate.js`**

Structure: task list (≥6 tasks mirroring `scripts/benchmark.js` shapes: big read, repeated big read, small read, multi-read, big read with partial re-read, mixed) where **each task asserts an end state** (expected sentinel string present in final accumulated content; for slimmed results, sentinel recoverable via `fetch_more`). Two arms run the identical task list: **direct** = spawn `node test/fixtures/big-server.js` raw; **proxied** = spawn `node src/cli.js <diet-args…> --report <tmp> -- node test/fixtures/big-server.js` where `diet-args` comes from `--diet-args` (default none). Measure per-task wall ms; total wall for `latencyOverheadMs = proxiedTotal − directTotal`. Read the temp report for `savings` — **only after the proxy child has exited**: the report flushes on child exit (`src/proxy.js:189-191`), so close stdin/await exit first or the file is missing. `--quick` runs only task 1. Write JSON to `--out`. Exit via `gateVerdict`. Comment the latency-never-gates rule (Review Focus 3).

- [ ] **Step 4: Run the harness for real**

Run: `node scripts/benchmark-gate.js`
Expected: exit 0, `benchmark-gate.json` written with all six tasks, both arms at 100% (or a real regression surfaced — stop and investigate, do not weaken assertions)

- [ ] **Step 5: Run full suite + commit**

Run: `node --test test/*.test.js` → PASS

```bash
git add scripts/benchmark-gate.js test/gate.test.js .gitignore
git commit -m "gate: fixture A/B harness writing benchmark-gate.json (taskSuccessRate + latency)"
```

---

### Task 7: Paired manual session deliverable (user-run critical path)

**Files:**
- Create: `docs/paired-session-checklist.md`
- Modify: `README.md` (link + empty results table)

**Interfaces:**
- Consumes: `benchmark-gate.json` format (Task 6) for context rows
- Produces: checklist the user executes; README section `## Real-client paired session` with table columns: `date | task | direct result | proxied result | notes`, first row `awaiting first run`

- [ ] **Step 1: Write the checklist**

`docs/paired-session-checklist.md` must contain, verbatim-ready: (1) Session A steps — remove the `token-diet` block from the client config, `/reload`, run the fixed task prompt ("List this directory, read README.md and DESIGN.md fully, summarize both and state which files you read"); (2) Session B steps — restore the block (copy from `examples/opencode.jsonc`), same prompt; (3) what to note per session: finished? needed `fetch_more`? anything stuck? wall time; (4) results table to paste back; (5) the gate rule: any direct-pass/proxy-fail pair blocks default promotion (spec).

- [ ] **Step 2: Verify every command referenced in the checklist exists**

Run: `node src/cli.js --help` and `node src/cli.js --doctor`
Expected: both work; fix any command in the checklist that does not

- [ ] **Step 3: Link from README + commit**

```bash
git add docs/paired-session-checklist.md README.md
git commit -m "docs: paired manual session checklist (real-agent A/B)"
```

---

### Task 8: Prune suggestions (tuning 3a, advisory)

**Files:**
- Modify: `src/report.js` (`summary()` + `toMarkdown()`)
- Test: `test/core.test.js` (report section)

**Interfaces:**
- Consumes: existing `this.byTool` aggregates, `this.totalOut`
- Produces: `summary.suggestedFlags: Array<{ flag: string, wouldSaveChars: number, pctOfSessionOut: number }>` — top 3 tools whose `outChars / totalOut >= 0.10`, each as `flag: '--deny-tools "<name>"'`, sorted by `wouldSaveChars` desc; empty array when none qualify; markdown gains `## Suggested flags` section (skipped when empty). **No existing key changes** (Review Focus 5).

- [ ] **Step 1: Write the failing test**

```js
test('suggestedFlags: advisory deny-tools suggestions above 10% share', () => {
  const rep = new Report();
  rep.record({ name: 'noisy', inChars: 60000, outChars: 60000, savedChars: 0 });
  rep.record({ name: 'small', inChars: 500, outChars: 500, savedChars: 0 });
  const s = rep.summary();
  assert.deepEqual(s.suggestedFlags, [
    { flag: '--deny-tools "noisy"', wouldSaveChars: 60000, pctOfSessionOut: 99.17 }
  ]);
  // Review Focus 5: every pre-change key still present
  for (const k of ['calls','deduped','charsIn','charsOut','charsSaved','netCharsSaved','savedPct','topWasters','metricBreakdown'])
    assert.ok(k in s, k);
});
```

(Adjust `pctOfSessionOut` rounding to the test's exact total — pin `+((out/totalOut)*100).toFixed(2)`.)

- [ ] **Step 2: Run to verify failure**

Run: `node --test test/core.test.js`
Expected: FAIL — `suggestedFlags` undefined

- [ ] **Step 3: Implement in `summary()` + `toMarkdown()`**

Compute from `byTool` after the existing sort; filter `totalOut > 0 && outChars/totalOut >= 0.10`; map to the exact shape; `slice(0, 3)`. Markdown section: one line per suggestion: `- ${flag} — would have saved ~${wouldSaveChars} chars (${pctOfSessionOut}% of session out)` with a header noting it is advisory (denying a tool changes agent behavior; verify it is not needed).

- [ ] **Step 4: Run full suite**

Run: `node --test test/*.test.js`
Expected: PASS (old report consumers unaffected — additive only)

- [ ] **Step 5: Commit**

```bash
git add src/report.js test/core.test.js
git commit -m "report: advisory suggestedFlags from per-tool session share (>=10%)"
```

---

### Task 9: Preview budgets + default review (tuning 3b, data-driven)

**Files:**
- Create: `docs/gate-runs.md`
- Modify: `src/cli.js` / `src/proxy.js` / `README.md` options table — **only if** data says change the default
- Test: `test/flags.test.js` (only if default changes)

**Interfaces:**
- Consumes: `scripts/benchmark-gate.js` (Task 6)
- Produces: `docs/gate-runs.md` with one dated row per run: `date | change | taskSuccessRate direct/proxied | savings (charsIn→charsOut, net) | verdict`; plus a `## Decisions` line for `--max-output-chars` default

- [ ] **Step 1: Record baseline + two candidate budgets**

Run three gate runs, appending a row each time:

```bash
node scripts/benchmark-gate.js --out benchmark-gate.json                              # default 4000
node scripts/benchmark-gate.js --diet-args "--max-output-chars 2000" --out gate-2000.json
node scripts/benchmark-gate.js --diet-args "--max-output-chars 8000" --out gate-8000.json
```

(`--diet-args` comes from Task 6's CLI; each recorded row must state the exact command used. No temp edits — the harness passes flags through.)

- [ ] **Step 2: Make the decision**

Rule (spec): keep 4000 unless another budget keeps `taskSuccessRate` parity **and** improves net savings. Write the `## Decisions` line either way. If changing: flip the default in `src/cli.js` (line 72), `help()` text, `src/proxy.js` clamp default (line 22), README options table — all four, consistently — and update any test asserting 4000.

- [ ] **Step 3: Run full suite**

Run: `node --test test/*.test.js`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add docs/gate-runs.md benchmark-gate.json gate-2000.json gate-8000.json
git add -u src/ README.md test/
git commit -m "tuning: recorded gate runs for max-output-chars budget decision"
```

---

### Task 10: Schema-diet profiles (tuning 3c, opt-in)

**Files:**
- Create: `src/profiles.js`
- Create: `test/profile.test.js`
- Modify: `src/cli.js` (flag + merge order), `src/proxy.js` (`opts.denyToolPatterns` → `toolAllowed`), `README.md` (options table + profile docs), `examples/opencode.jsonc` (one commented `--profile` line)

**Interfaces:**
- Consumes: `getFlag`/`cfg` merge in `src/cli.js:62-85`; `toolAllowed` in `src/proxy.js:47-52`
- Produces:
  - `src/profiles.js`: `const PROFILES = { lean: {...}, minimal: {...} }` where each entry is `{ description: string, stripToolDescriptions: boolean, maxOutputChars: number | null, denyToolPatterns: string[] }`; `module.exports = { PROFILES, resolveProfile }` with `resolveProfile(name) -> entry | null` (null for undefined/empty; **throws for unknown names** — cli turns that into exit 2 with the valid list)
  - Presets (pinned starting values, documented as tunable): `lean = { description: 'strip descriptions, 2000-char budget', stripToolDescriptions: true, maxOutputChars: 2000, denyToolPatterns: [] }`; `minimal = { description: 'strip descriptions, 1000-char budget, deny download/export noise', stripToolDescriptions: true, maxOutputChars: 1000, denyToolPatterns: ['download', 'export'] }`
  - Precedence (pinned): **explicit CLI flag > config file value > profile > built-in default**
  - `src/proxy.js`: new `opts.denyToolPatterns: string[]` (default `[]`); `toolAllowed` additionally rejects when `denyToolPatterns.some(p => String(name).toLowerCase().includes(p))`; `fetch_more` still always allowed
  - CLI: `--profile <name>`; help line: `--profile <lean|minimal>  preset reductions (explicit flags override)`

- [ ] **Step 1: Write the failing tests**

```js
test('resolveProfile returns presets and rejects unknown', () => {
  assert.equal(resolveProfile('lean').maxOutputChars, 2000);
  assert.equal(resolveProfile('minimal').denyToolPatterns.includes('export'), true);
  assert.equal(resolveProfile(undefined), null);
  assert.throws(() => resolveProfile('nope'), /unknown profile/i);
});
test('explicit flag beats profile (integration via cli spawn)', () => {
  // spawn cli with --profile lean --max-output-chars 4000 → proxy clamps to 4000, not 2000
});
test('denyToolPatterns hides matching tools but never fetch_more', () => {
  // toolAllowed('download_file') false with patterns ['download']; 'fetch_more' true
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test test/profile.test.js`
Expected: FAIL — module missing

- [ ] **Step 3: Implement profiles + precedence + pattern deny**

In `cli.js` merge: `const profile = resolveProfile(getFlag('--profile', cfg.profile))` wrapped in try/catch → `console.error` + exit 2; then `maxOutputChars = clampInt(getFlag('--max-output-chars', cfg.maxOutputChars ?? profile?.maxOutputChars), 4000, ...)`; `stripToolDescriptions = flags.includes('--strip-tool-descriptions') ? true : (cfg.stripToolDescriptions !== undefined ? !!cfg.stripToolDescriptions : !!profile?.stripToolDescriptions)` — presence-flag ternary, not an OR-chain (an OR-chain would let a profile override an explicit config-file `false`); pass `denyToolPatterns: profile?.denyToolPatterns || []` into `start()`. Add the `toolAllowed` pattern check in `proxy.js`.

- [ ] **Step 4: Record gate runs for both profiles (spec: each profile ships with a recorded run)**

Run gate with `--profile lean` and `--profile minimal`; append both rows to `docs/gate-runs.md`. Both must show `taskSuccessRate` parity (else fix the preset, do not delete the row).

- [ ] **Step 5: Run full suite + commit**

Run: `node --test test/*.test.js` → PASS

```bash
git add src/profiles.js src/cli.js src/proxy.js test/profile.test.js README.md examples/opencode.jsonc docs/gate-runs.md
git commit -m "tuning: --profile lean/minimal presets with explicit-flag precedence"
```

---

### Task 11: Description-stripping default decision (tuning 3d)

**Files:**
- Modify: `docs/gate-runs.md` (decision line)
- Modify: `src/cli.js`/`README.md` — **only if** the decision flips the default
- Test: `test/flags.test.js` (only if flipped)

**Interfaces:**
- Consumes: gate harness (Task 6), checklist status (Task 7)
- Produces: `## Decisions` line: `--strip-tool-descriptions default: <kept opt-in | flipped> — gate: <run row>, paired session: <green | awaiting>`

- [ ] **Step 1: Record a strip-on gate run**

Run: gate with `--strip-tool-descriptions` in the proxied arm; append row.

- [ ] **Step 2: Apply the pinned decision rule (spec)**

Default flips **only if** strip-on gate shows parity **AND** Task 7's paired session row is green. If the paired session has not run yet, the decision is `kept opt-in pending paired session` — record exactly that. Do not flip on gate evidence alone.

- [ ] **Step 3: Run full suite + commit**

Run: `node --test test/*.test.js` → PASS

```bash
git add docs/gate-runs.md
git commit -m "tuning: recorded strip-descriptions default decision per gate rule"
```

---

### Task 12: Security — threat model + focused guidance review

**Files:**
- Create: `THREAT-MODEL.md` (repo root)
- Create: `docs/security-review-2026-12.md`
- Modify: none expected (confirmed findings become appended fix tasks — do not fix inline)

**Interfaces:**
- Consumes: security-audit skill (threat-model-draft workflow: one bounded read-only pass, one new file, statements marked *assumed*); surfaces from spec Phase 4: spawn/arg construction (`src/proxy.js:54-63`), env passthrough to child (API keys flow through), report file contents/permissions (`flushReport`), store eviction/TTL (`src/store.js`), stdout purity (all writes), profile pattern matching (input from config)
- Produces: threat model (attacker/deployment assumed, properties wanted, `Wanted`/`Not wanted` entries) + review doc listing findings with `confirmed | needs-validation` labels and smallest source fix each (fixes scheduled after, per spec)

- [ ] **Step 1: Run the threat-model-draft workflow**

Load the security-audit skill; one bounded read-only pass over the surfaces above; write `THREAT-MODEL.md` with every deployment-dependent statement marked *assumed*.

- [ ] **Step 2: Run the focused guidance review (guidance mode only — no audit artifacts)**

Per surface: concrete boundary + principal + result or it is not a finding (skill's finding contract). Write `docs/security-review-2026-12.md`.

- [ ] **Step 3: If any finding is confirmed, append fix tasks**

Each fix = its own TDD task appended to this plan (files + test named in the finding's fix column). No inline fixes.

- [ ] **Step 4: Commit**

```bash
git add THREAT-MODEL.md docs/security-review-2026-12.md
git commit -m "security: threat model draft + focused guidance review of proxy trust surfaces"
```

---

### Task 13: Distribution docs (any client, any terminal)

**Files:**
- Modify: `README.md` (install section rewrite), `examples/opencode.jsonc`, `examples/claude-desktop.json`, `examples/cursor.json`
- Test: none new — verification commands below

**Interfaces:**
- Consumes: all flags as of Tasks 8-10
- Produces: README `## Install` covering (a) `npx token-diet` (npm), (b) `npm i github:<owner>/token-diet` then `npx token-diet` (GitHub), (c) Node 18+ prerequisite; every example parses and matches current flags (includes `--report` absolute-path guidance)

- [ ] **Step 1: Rewrite install + verify examples**

Examples must be valid: `.json` files parse (`node -e "JSON.parse(fs.readFileSync('examples/claude-desktop.json'))"`, same for cursor), `.jsonc` parses after stripping `//` lines. Commands in README must exist: `node src/cli.js --help`, `--doctor`, `report`. README must retain a **Known limits** section carrying the spec's documented limits (savings assume previews + partial fetch_more; exact-match dedupe only; fetch_more retrievals count as cost).

- [ ] **Step 2: Verify clean-checkout path (the GitHub-install stand-in)**

```bash
git clone . "$TEMP/token-diet-clone" && cd "$TEMP/token-diet-clone" && node src/cli.js --version && node --test test/*.test.js
```
Expected: version prints, suite green from the clone (real GitHub push happens in Task 14 as a user step)

- [ ] **Step 3: Commit**

```bash
git add README.md examples/
git commit -m "docs: install from npm or GitHub, per-client setup examples verified"
```

---

### Task 14: Release v1.0.0

**Files:**
- Modify: `package.json` (version), `CHANGELOG.md`
- Test: full suite as release gate

**Interfaces:**
- Consumes: Tasks 1-13 green; `docs/gate-runs.md`, `benchmark-gate.json`, checklist status
- Produces: tagged `v1.0.0`; CHANGELOG sections `## 1.0.0` (this plan's deliverables: guardrails, gate harness + metrics, suggestions, profiles, threat model, docs — **including the existing `## Unreleased` entries merged in**, no duplicate section left above) and `## 0.2.0` (backfilled from README options table — only features README already documents; no invented history)

- [ ] **Step 1: Version + changelog**

Set `"version": "1.0.0"`; merge the existing `## Unreleased` entries into `## 1.0.0` (delete the Unreleased header); write both CHANGELOG sections; note in 1.0.0: `strip-tool-descriptions default: opt-in (pending paired session)` and gate results pointer (`docs/gate-runs.md`).

- [ ] **Step 2: Release gate**

Run: `node --test test/*.test.js && node scripts/benchmark-gate.js && npm pack --dry-run`
Expected: suite PASS; gate exit 0; pack lists exactly `src/ examples/ README.md LICENSE DESIGN.md CHANGELOG.md` (per `files` field) — adjust `files` if `docs/` is intentionally excluded (it is: keep excluded, README links the checklist as repo files)

- [ ] **Step 3: Tag + record user steps**

```bash
git add package.json CHANGELOG.md
git commit -m "release: v1.0.0"
git tag v1.0.0
```

Then hand the user the two account-bound steps (cannot be automated): `git remote add origin <github-url> && git push -u origin main --tags`, and `npm publish` if npm distribution is wanted.

- [ ] **Step 4: Final verification**

Run: `git clone . "$TEMP/token-diet-final" && cd "$TEMP/token-diet-final" && node src/cli.js --version`
Expected: `1.0.0`
