# token-diet report

- Calls: 0 (deduped: 0, loops blocked: 0, fetch_more: 0)
- Cache hit rate: 0%
- Chars: 0 in -> 0 out (saved 0, 0%; net 0)
- Est tokens: 0 in -> 0 out (saved 0, net 0)
- Biggest response: n/a

## Metrics breakdown (important: read before relying on percentages)
- savedPct: Initial-response chars reduction only (0%). Does NOT account for fetch_more retrievals.
- netCharsSaved: InChars - OutChars after all retrievals (positive = net savings)
- estNetTokensSaved: Approximate token savings (chars ÷ ~4 per token). Actual depends on model tokenizer.
- taskSuccessRate: Set per-benchmark; measures task completion with vs without token-diet.
- latencyOverheadMs: Set per-benchmark; extra processing time introduced by proxy.

## Top wasters

| tool | calls | chars in | chars out | chars saved | deduped | looped |
|---|---:|---:|---:|---:|---:|---:|
