# Profile Design Brainstorm: token-diet Profiles (LOW/Medium/High/Custom)

## Goal
Add `--profile` flag with 4 preset configurations (LOW, Medium, High, Custom) so users can pick a token-saving vs. output-quality tradeoff with one flag instead of 7+ individual flags.

## What We Know

### Current Flags (7+ user-set values)
| Flag | Default | Range | Purpose |
|---|---|---|---|
| `--max-output-chars` | 4000 | 256 - 2M | Truncation limit |
| `--cache-ttl-ms` | 600000 (10 min) | 0 - 86400000 (1 day) | Dedupe cache TTL; 0 = session |
| `--loop-limit` | 3 | 1 - 1000 | Identical-call block limit |
| `--max-store-entries` | 500 | 10 - 100K | Full-result storage capacity |
| `--max-store-bytes` | 20MB | 1KB - 512MB | Full-result byte storage cap |
| `--store-ttl-ms` | 1800000 (30 min) | 0 - 1 day | Stored-result TTL; 0 = session |
| `--cache-mode` | balanced | off/safe/balanced | Which tools to cache |

### User Personas & Tradeoffs

| Persona | Priority | What They Care About |
|---|---|---|
| **Budget-constrained** | Max token savings | Every token counts; willing to accept truncated output |
| **Default/General** | Balanced quality/savings | Want good enough; don't want to think about config |
| **Quality-focused** | Preserve full output | Token cost less important; want complete results |
| **Developer/Debugging** | See full tool output | Need complete results for troubleshooting |

## Approaches to Profile Design

### Approach A: Flag Override (Simplest)
Each profile sets a subset of flags; others keep defaults.

```
LOW:    --max-output-chars 1000 --cache-ttl-ms 120000 --loop-limit 1
Medium: --max-output-chars 4000 --cache-ttl-ms 600000 --loop-limit 3 (current)
High:   --max-output-chars 8000 --cache-ttl-ms 1800000 --loop-limit 5
Custom: --profile followed by user-specified values
```

**Pros**: Simple, predictable, easy to implement  
**Cons**: Users can't mix-and-match individual flags within a profile

### Approach B: Bucket + Override
Define 3 buckets, users can override any individual flag within a profile.

```
LOW bucket:    maxOutputChars=1000, cacheTtlMs=120000, loopLimit=1
Medium bucket: maxOutputChars=4000, cacheTtlMs=600000, loopLimit=3 (default)
High bucket:   maxOutputChars=8000, cacheTtlMs=1800000, loopLimit=5

Then: --profile LOW --max-output-chars 2000 (override specific flag)
```

**Pros**: Users can tweak within profile; backward compatible  
**Cons**: More complex implementation, need to track which flags are "set by profile"

### Approach C: JSON Config Profiles
Store profile definitions as JSON and load them.

```
--profile low          # loads {"maxOutputChars":1000,"cacheTtlMs":120000,...}
--profile medium       # loads defaults
--profile high         # loads {"maxOutputChars":8000,"cacheTtlMs":1800000,...}
--profile custom       # reads --config file
```

**Pros**: Clean separation, easy to extend, profiles can be shipped with package  
**Cons**: Requires JSON parsing at startup; slightly more complex

### Approach D: Hybrid (Recommended)
Primary approach: A/B with JSON fallback. Define profiles as named flag sets; also allow `--config` to load custom profiles.

**Pros**: Best of both worlds; simple to implement; extensible  
**Cons**: Need to decide which approach the user wants

## Recommended: Approach A (Flag Override) + `--list-profiles` Help

Define 3 profiles as named flag sets. Add `--list-profiles` to show available profiles.

```
npx token-diet --profile low    # aggressive token saving
npx token-diet --profile medium # balanced (current defaults)
npx token-diet --profile high   # conservative, preserve output
npx token-diet --profile list   # show all profile definitions
npx token-diet --profile custom # use --config for full control
```

Profile definitions hardcoded in CLI code; no external files needed.

## Profile Definition Details

### LOW Profile (Aggressive Token Savings)
| Flag | Value | Rationale |
|---|---|---|
| `--max-output-chars` | 1000 | Aggressive truncation; users fetch more via `fetch_more` |
| `--cache-ttl-ms` | 120000 (2 min) | Short TTL; cache entries expire quickly, forcing fresh calls (or cache hits on repeats) |
| `--loop-limit` | 1 | Block after just 1 identical uncached call; forces agent to vary approach quickly |
| `--store-ttl-ms` | 600000 (10 min) | Short stored-result TTL |
| `--cache-mode` | off | Conservative caching; only cache read-like tools |

**Expected**: Maximum token savings; user sees most truncation; best for budget-constrained sessions.

### Medium Profile (Balanced) — Current Defaults
| Flag | Value | Rationale |
|---|---|---|
| `--max-output-chars` | 4000 | Current default; good balance |
| `--cache-ttl-ms` | 600000 (10 min) | Current default |
| `--loop-limit` | 3 | Current default |
| `--store-ttl-ms` | 1800000 (30 min) | Current default |
| `--cache-mode` | balanced | Current default |

**Expected**: Same as today; users familiar with v0.2 stay at Medium.

### HIGH Profile (Conservative / Quality-Focused)
| Flag | Value | Rationale |
|---|---|---|
| `--max-output-chars` | 8000 | Less truncation; more full output sent |
| `--cache-ttl-ms` | 1800000 (30 min) | Longer TTL; cache entries persist longer |
| `--loop-limit` | 5 | Allow 5 identical calls before block; more patience |
| `--store-ttl-ms` | 14400000 (4 hours) | Store results longer; avoid re-fetching |
| `--cache-mode` | safe | Cache read-like tools only; safer for mixed mutating/read workloads |

**Expected**: Maximum output preservation; fewer truncations; better for quality-focused sessions; slightly less token savings.

### CUSTOM Profile
| Flag | Value | Rationale |
|---|---|---|
| All flags user-specified via `--flag value` pairs | User chooses | Full control; for power users who want specific tradeoffs |

## User Flow

### New Users
1. `npx token-diet --profile medium` — immediate, no config needed
2. If savings too aggressive: `npx token-diet --profile high`
3. If savings too mild: `npx token-diet --profile low`

### Experienced Users
1. `npx token-diet --profile medium --max-output-chars 2000` — override specific flag within profile
2. `npx token-diet --profile custom --config /path/to/my-config.json` — full control

### Power Users
1. `npx token-diet --profile list` — see all profile definitions
2. `npx token-diet --profile low --max-output-chars 1500` — tweak within profile

## Implementation Plan

### Task 1: Add `--profile` Flag to CLI
- Modify `src/cli.js`: add `--profile` flag parsing
- Define profile constants (LOW, Medium, HIGH) as JavaScript objects
- Add logic: when `--profile` is set, apply profile values to corresponding flags
- Add `--list-profiles` help output

### Task 2: Update Help Text
- Document profiles in `help()` function output
- Add `--profile` to flags table
- Add profile descriptions

### Task 3: Test Profile Behavior
- Run existing test suite to ensure no regressions
- Verify each profile applies correct flag values
- Test `--profile low`, `--profile medium`, `--profile high`

### Task 4: Update Documentation
- Update README.md with profile section
- Add profile examples to MCP config examples
- Document `--list-profiles` behavior

### Task 5: Commit and Push
- Commit profile change
- Push to GitHub

## Risk Assessment

| Risk | Mitigation |
|---|---|
| Profile values override user flags incorrectly | Ensure `--profile` sets values only when flag NOT already provided on command line |
| Breaking change for existing users | Medium profile = current defaults; LOW/high are opt-in; users explicitly add `--profile` |
| Profile interaction with `--config` | `--profile` takes precedence; `--config` can override after `--profile` if needed |
| Test coverage | All 56 existing tests must pass unchanged |

## Success Metrics

- [ ] `--profile low` reduces maxOutputChars to ~1000
- [ ] `--profile medium` keeps defaults (4000, 600000, 3)
- [ ] `--profile high` increases maxOutputChars to ~8000
- [ ] `--profile list` shows all profile definitions
- [ ] All 56 tests pass
- [ ] Help text documents profiles clearly

---