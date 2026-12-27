const quoteWin = (s) => {
    const v = String(s);
    if (!/[\s"&()<>^|]/.test(v)) return v;
    const escaped = v.replace(/"/g, '""');
    return '"' + escaped + '"';
};

console.log('hello:', quoteWin('hello'));
console.log('hello world:', quoteWin('hello world'));
console.log('hello"world:', quoteWin('hello"world'));
console.log('npx:', quoteWin('npx'));
console.log('a&b:', quoteWin('a&b'));
