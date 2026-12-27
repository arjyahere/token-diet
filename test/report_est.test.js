const { Report } = require('../src/report');

const r = new Report();
r.record({ name: 'test', inChars: 1000, outChars: 600, savedChars: 400 });
const s = r.summary();

console.log('summary.estNetTokensSaved:', s.estNetTokensSaved);
console.log('metricBreakdown.estNetTokensSaved:', s.metricBreakdown.estNetTokensSaved);
console.log('netCharsSaved:', s.netCharsSaved);

// The bug: metricBreakdown.estNetTokensSaved should be estTokens(netSaved), not raw netSaved
const netSaved = s.netCharsSaved; // or s.netSaved?
const expectedTokenEst = Math.ceil(Math.abs(netSaved) / 4);
console.log('expected token est (abs/4):', expectedTokenEst);

if (s.metricBreakdown.estNetTokensSaved !== expectedTokenEst) {
  console.log('BUG: metricBreakdown.estNetTokensSaved is', s.metricBreakdown.estNetTokensSaved, 'but should be', expectedTokenEst);
  process.exit(1);
} else {
  console.log('OK: metricBreakdown.estNetTokensSaved matches estTokens(netSaved)');
  process.exit(0);
}
