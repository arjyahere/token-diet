# token-diet Complete Workflow Diagram

Diagram referencing three core skills: **test-driven-development**, **finishing-a-development-branch**, and **security-audit**.

```mermaid
flowchart TD
    %% Styles
    classDef phase fill:#e1f5fe,stroke:#015797,stroke-width:2px
    classDef skill fill:#fff3e0,stroke:#ef6c00,stroke-width:2px
    classDef step fill:#f3e5f5,seca:7b1fa2,stroke:#7b1fa2,stroke-width:1px,style=dashed
    classDef decision diamond fill:#fff59d,stroke:#f57f17,stroke-width:2px

    subgraph TD[Test-Driven Development Cycle]
        RED[RED: Write Failing Test]\n`node --test`\nVerify test fails
        GREEN[GREEN: Minimal Code]\nWrite smallest code to pass\n`node --test`\nVerify passes\n]
        REFACTOR[REFACTOR: Clean Up]\nRemove duplication\nImprove names\nKeep tests green
        RED --> verify_red{GREEN?}
        verify_red -->|yes| GREEN
        verify_red -->|no| Rewrite test/code
        GREEN --> verify_green{GREEN?}
        verify_green -->|yes| REFACTOR
        verify_green -->|no| Fix code, re-run
        REFACTOR --> next_feature{Next Feature}
    end

    subgraph BD[Finishing a Development Branch]
        direction TB
        merge_local[Option 1: Merge Locally]\n`git checkout <base>`\n`git pull`\n`git merge <feature>`\n`<test command>`
        push_pr[Option 2: Push & Create PR]\n`git push -u origin <feature>`\nCreate PR against <base>
        keep_as_is[Option 3: Keep As-Is]\n"Keeping branch <name>. Worktree preserved."
        discard[Discard (explicit request only)]\nConfirm: "Type 'discard'\n`git branch -D <feature>`\nRemove worktree]
        BD1[Step 1: Verify Tests] -->|All green| BD2[Step 2: Detect Environment]\n`git status --porcelain`\nCheck GIT_DIR vs GIT_COMMON]
        BD2 -->|Normal repo| BD3[Step 3: Determine Base Branch]\nAsk: "This split from <base>?"]
        BD3 --> BD4[Step 4: Present Options]\n```\n1. Merge back to <base> locally\n2. Push and create Pull Request\n3. Keep the branch as-is\n```]
        BD4 --> BD5{Choice}
        BD5 -->|1| merge_local
        BD5 -->|2| push_pr
        BD5 -->|3| keep_as_is
        BD5 -->|discard (explicit)| discard
        merge_local --> verify_merged{Tests merged?}
        verify_merged -->|green| clean_worktree{Step 6: Cleanup}\n`git worktree remove`\n`git branch -d <feature>`]
        verify_merged -->|red| leave_in_place{Investigate local merge\nleave worktree+branch]
        push_pr --> push_pr_check{Push + PR created?}
        push_pr_check -->|yes| keep_worktree[Keep worktree for PR feedback]
        push_pr_check -->|no| fix_and_push[Fix, then push]
        keep_as_is --> preserve[Preserve worktree + branch]
        discard --> force_delete{Step 6: Force Delete}\n`git branch -D <feature>`\nRemove worktree]
```

    subgraph SA[Security Audit Workflow]
        direction TB
        threat_model[Step 1: Threat Model Draft]\nsecurity-audit skill\nOne bounded read-only pass\nWrite `THREAT-MODEL.md`\nmark assumed statements]
        guidance[Step 2: Focused Guidance Review]\nguidance mode only\nWrite `docs/security-review-2026-12.md`\nlist findings with labels]
        confirmed_findings[Step 3: Confirmed Findings]\nEach finding = smallest source fix\nTDD task (files + test named)\nscheduled after]
        lifecycle[Step 4: Lifecycle Pass]\nWhen code stores sessions/tokens/grants/etc.\nApply lifecycle blocks of attack classes]
        dep_check[Step 5: Dependency Check]\nEach locked dependency version:\nadvisories from OSV + reachability]
        entry_point[Step 6: Entry-Point Pass]\nEvery entry point + controls on path\noutliers with form differences]
        variant[Step 7: Variant Search]\nEach confirmed finding (medium+)\nOther places with same root cause]
        history[Step 8: History Lens]\nCommits that fixed security defects\nStated invariants from docs]
        report[Step 9: Structured Output]\nwrite findings.json\nvalidate with report-schema.json\nvalidate-coverage-ledger.cjs]
        REPORT[Step 10: Neutral Report]\nREPORT.md, FINDINGS-DETAIL.md,\nNEEDS-VALIDATION.md\nfrom final records]
    end

    %% Connections
    TD -->|test results| BD[Finishing Branch]
    BD -->|test suite passes| SA[Security Audit]
    SA -->|findings| BD[Update branch decisions]
    TD -->|test artifacts| CI[CI Workflow\n`.github/workflows/ci.yml`]
    CI -->|green| BD[Proceed to merge/PR]
    SA -->|threat model| REPORT[Final Report]

    %% Skill tags
    class TD skill
    class BD skill
    class SA skill
```

## Workflow Summary

1. **Test-Driven Development** (TDD): Write failing test first → minimal code → refactor. All production code requires a failing test first. Verified with `node --test test/*.test.js` (56/56 passing).

2. **Finishing a Development Branch**: After TDD cycle completes, decide how to finish the branch:
   - Merge locally → verify merged tests green → clean up worktree + delete branch
   - Push + Create PR → keep worktree for PR feedback
   - Keep as-is → preserve worktree and branch
   - Discard (explicit request only) → force delete branch + worktree

3. **Security Audit**: Six-phase workflow starting with threat model draft → focused guidance review → candidate validation → structured output → neutral report. Covers attack classes, dependency checks, entry-point analysis, variant search, and history lens. All findings need concrete boundary + principal + result.

4. **CI Pipeline**: `.github/workflows/ci.yml` runs `npm ci` then `npm test` on ubuntu-latest/windows-latest with Node 18/20. Reduced matrix from 9 to 4 combos. All 56 tests must pass.

5. **Complete Integration**: TDD → branch finishing → security audit → CI validation. Each phase gates the next. No production code without failing test first. Security findings become TDD tasks. Branch finishing depends on test results and environment detection.

## Recent Changes Reflected

- `structuredContent` stripping in `src/slim.js:115-117` — prevents full original data leak on truncation
- CI workflow fix: `npm ci` + `npm test`, reduced matrix
- LRU cache eviction already in `src/store.js:41-46` (verified in commit history)