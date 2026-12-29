const { estTokens } = require('./util');

function textFromResult(result) {
  if (!result || !Array.isArray(result.content)) return '';
  return result.content.map(c => (typeof c.text === 'string' ? c.text : '')).join('');
}

function hasNonText(result) {
  return !!(result && Array.isArray(result.content) && result.content.some(c => !c || c.type !== 'text' || typeof c.text !== 'string'));
}

// Unicode-safe head/tail slicing
function safeHead(s, n) {
  const i = Math.max(0, Math.min(s.length, n));
  if (i > 0 && i < s.length && s.charCodeAt(i - 1) >= 0xD800 && s.charCodeAt(i - 1) <= 0xDBFF) return s.slice(0, i - 1);
  return s.slice(0, i);
}

function safeTail(s, n) {
  let i = Math.max(0, s.length - n);
  if (i > 0 && i < s.length && s.charCodeAt(i) >= 0xDC00 && s.charCodeAt(i) <= 0xDFFF) i++;
  return s.slice(i);
}

// Detect simple content type hints
function detectType(text) {
  const t = String(text || '');
  if (t.startsWith('{')) return 'json';
  if (/^\d{4}-\d{2}-\d{2}T/.test(t)) return 'log';
  if (/function\s+\w/.test(t)) return 'code';
  // majority vote: prose has occasional comma lines, csv has them on most lines
  const lines = t.split('\n').filter(l => l.trim());
  const wide = lines.filter(l => l.includes(',') && l.split(',').length > 2).length;
  if (lines.length >= 2 && wide / lines.length >= 0.7) return 'csv';
  return 'text';
}

// Content-type-aware preview selection
function pickPreview(text, maxChars) {
  const total = text.length;
  if (total <= maxChars) return { preview: text, mode: 'full' };

  const type = detectType(text);

  // JSON: try head+tail with ellipsis, avoid cutting in middle of key
  if (type === 'json') {
    const tailBudget = Math.min(400, Math.floor(maxChars / 4));
    const headBudget = Math.max(1, maxChars - tailBudget);
    const head = safeHead(text, headBudget);
    const tail = tailBudget > 0 ? safeTail(text, tailBudget) : '';
    const preview = tailBudget > 0 ? head + '\n\n[token-diet] ... middle omitted ...\n\n' + tail : head;
    return { preview, mode: tailBudget > 0 ? 'head+tail' : 'head' };
  }

  // Logs: preserve head + tail with error markers
  if (type === 'log') {
    const tailBudget = Math.min(600, Math.floor(maxChars / 3));
    const headBudget = Math.max(1, maxChars - tailBudget);
    const head = safeHead(text, headBudget);
    const tail = tailBudget > 0 ? safeTail(text, tailBudget) : '';
    const hasError = /ERROR|error|warning|WARN/i.test(head + tail);
    const preview = hasError
      ? head + '\n\n[token-diet] ... (errors preserved above) ...\n\n' + tail
      : head + '\n\n[token-diet] ... middle omitted ...\n\n' + tail;
    return { preview, mode: 'head+tail' };
  }

  // Code: head+tail preservation
  if (type === 'code') {
    const tailBudget = Math.min(500, Math.floor(maxChars / 3));
    const headBudget = Math.max(1, maxChars - tailBudget);
    const head = safeHead(text, headBudget);
    const tail = tailBudget > 0 ? safeTail(text, tailBudget) : '';
    const preview = tailBudget > 0 ? head + '\n\n[token-diet] ... middle omitted ...\n\n' + tail : head;
    return { preview, mode: tailBudget > 0 ? 'head+tail' : 'head' };
  }

  // CSV: preserve header + first/last rows
  if (type === 'csv') {
    const lines = text.split('\n');
    if (lines.length <= 2) return { preview: text, mode: 'full' };
    const tailBudget = Math.min(400, Math.floor(maxChars / 3));
    const headBudget = Math.max(1, maxChars - tailBudget);
    const headLines = [lines[0]]; // header
    if (lines.length > 1) headLines.push(lines[1]); // first data row
    const lastLine = lines[lines.length - 1];
    const tailLines = [lastLine];
    if (lines.length > 2) tailLines.unshift(lines[lines.length - 2]); // second-to-last
    const head = headLines.join('\n');
    const tail = tailLines.join('\n');
    const preview = head + '\n\n[token-diet] ... middle rows omitted ...\n\n' + tail;
    return { preview, mode: 'csv_head+lastrows' };
  }

  // Fallback: head+tail for plain text
  const tailBudget = Math.min(800, Math.floor(maxChars / 4));
  const headBudget = Math.max(1, maxChars - tailBudget);
  const head = safeHead(text, headBudget);
  const tail = tailBudget > 0 ? safeTail(text, tailBudget) : '';
  const preview = tailBudget > 0 ? head + '\n\n[token-diet] ... middle omitted ...\n\n' + tail : head;
  return { preview, mode: tailBudget > 0 ? 'head+tail' : 'head' };
}

// slimResult: lossless truncation with fetch_more storage
function slimResult(result, store, maxChars) {
  const text = textFromResult(result);
  if (!text) return { result, inChars: 0, outChars: 0, savedChars: 0, slimmed: false };
  if (hasNonText(result)) return { result, inChars: text.length, outChars: text.length, savedChars: 0, slimmed: false };
  if (text.length <= maxChars) return { result, inChars: text.length, outChars: text.length, savedChars: 0, slimmed: false };

  const id = store.put(text);
  const { preview, mode } = pickPreview(text, maxChars);
  const note = `\n\n[token-diet] truncated output (${mode}). saved=${id} total_chars=${text.length} shown_chars=${preview.length} est_tokens_saved=${estTokens(text.length - preview.length)}. Full original stored locally. Use fetch_more {"result_id":"${id}","offset":0,"limit":4000} to read any part.`;
  const slimmed = { ...result, content: [{ type: 'text', text: preview + note }], _tokenDiet: { result_id: id, total_chars: text.length } };
  // Strip structuredContent to prevent leaking full original data through the proxy
  // (the full original is stored in the store; fetch_more can retrieve it later)
  if ('structuredContent' in slimmed) delete slimmed.structuredContent;
  const outChars = (preview + note).length;
  return { result: slimmed, inChars: text.length, outChars, savedChars: Math.max(0, text.length - outChars), slimmed: true, resultId: id };
}

// Exports - legacy compatible
module.exports = { slimResult, textFromResult, hasNonText, pickPreview, detectType, safeHead, safeTail };