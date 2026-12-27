const { estTokens } = require('./util');

class Report {
  constructor() {
    this.totalIn = 0; this.totalOut = 0; this.saved = 0; this.calls = 0; this.deduped = 0; this.loops = 0; this.fetchMore = 0;
    this.byTool = new Map();
    this.biggest = null; // {name, inChars}
  }
  _tool(name) {
    if (!this.byTool.has(name)) this.byTool.set(name, { name, calls: 0, inChars: 0, outChars: 0, savedChars: 0, deduped: 0, looped: 0 });
    return this.byTool.get(name);
  }
  record({ name, inChars, outChars, savedChars = 0, deduped = false, looped = false, fetchMore = false }) {
    this.calls++; this.totalIn += inChars; this.totalOut += outChars; this.saved += savedChars;
    if (deduped) this.deduped++; if (looped) this.loops++; if (fetchMore) this.fetchMore++;
    if (!looped && inChars > 0 && (!this.biggest || inChars > this.biggest.inChars)) this.biggest = { name, inChars };
    const t = this._tool(name);
    t.calls++; t.inChars += inChars; t.outChars += outChars; t.savedChars += savedChars;
    if (deduped) t.deduped++; if (looped) t.looped++;
  }
  summary() {
    const tools = [...this.byTool.values()].sort((a, b) => b.savedChars - a.savedChars).map(t => ({
      ...t, estTokensIn: estTokens(t.inChars), estTokensOut: estTokens(t.outChars), estTokensSaved: estTokens(t.savedChars)
    }));
    const netSaved = this.totalIn - this.totalOut;
    return {
      calls: this.calls,
      deduped: this.deduped,
      loopsBlocked: this.loops,
      fetchMore: this.fetchMore,
      cacheHitRatePct: this.calls ? +((this.deduped / this.calls) * 100).toFixed(2) : 0,
      charsIn: this.totalIn,
      charsOut: this.totalOut,
      charsSaved: this.saved,
      netCharsSaved: netSaved,
      estTokensIn: estTokens(this.totalIn),
      estTokensOut: estTokens(this.totalOut),
      estTokensSaved: estTokens(this.saved),
      estNetTokensSaved: estTokens(netSaved),
      savedPct: this.totalIn ? +((this.saved / this.totalIn) * 100).toFixed(2) : 0,
      biggestResponse: this.biggest,
      topWasters: tools.slice(0, 5),
      // Explicitly separate metrics - do NOT equate chars with tokens as hard conversion
      metricBreakdown: {
        netCharsSaved: netSaved,
        estNetTokensSaved: estTokens(netSaved), // approximate only; actual depends on model tokenizer
        savedPctInitial: this.totalIn ? +((this.saved / this.totalIn) * 100).toFixed(2) : 0,
        // Note: savedPct measures initial-response reduction only.
        // Net savings account for any fetch_more retrievals needed.
        taskSuccessRate: this.calls > 0 ? undefined : undefined, // set per-benchmark
        latencyOverheadMs: undefined // set per-benchmark
      }
    };
  }
  toMarkdown() {
    const s = this.summary();
    const lines = [
      '# token-diet report', '',
      `- Calls: ${s.calls} (deduped: ${s.deduped}, loops blocked: ${s.loopsBlocked}, fetch_more: ${s.fetchMore})`,
      `- Cache hit rate: ${s.cacheHitRatePct}%`,
      `- Chars: ${s.charsIn} in -> ${s.charsOut} out (saved ${s.charsSaved}, ${s.savedPct}%; net ${s.netCharsSaved})`,
      `- Est tokens: ${s.estTokensIn} in -> ${s.estTokensOut} out (saved ${s.estTokensSaved}, net ${s.estNetTokensSaved})`,
      `- Biggest response: ${s.biggestResponse ? `${s.biggestResponse.name} (${s.biggestResponse.inChars} chars)` : 'n/a'}`,
      '',
      '## Metrics breakdown (important: read before relying on percentages)',
      `- savedPct: Initial-response chars reduction only (${s.savedPct}%). Does NOT account for fetch_more retrievals.`,
      `- netCharsSaved: InChars - OutChars after all retrievals (positive = net savings)`,
      `- estNetTokensSaved: Approximate token savings (chars ÷ ~4 per token). Actual depends on model tokenizer.`,
      `- taskSuccessRate: Set per-benchmark; measures task completion with vs without token-diet.`,
      `- latencyOverheadMs: Set per-benchmark; extra processing time introduced by proxy.`,
      '',
      '## Top wasters', '',
      '| tool | calls | chars in | chars out | chars saved | deduped | looped |',
      '|---|---:|---:|---:|---:|---:|---:|',
      ...s.topWasters.map(t => `| ${t.name} | ${t.calls} | ${t.inChars} | ${t.outChars} | ${t.savedChars} | ${t.deduped} | ${t.looped} |`),
      ''
    ];
    return lines.join('\n');
  }
}
module.exports = { Report };
