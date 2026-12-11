const ENV = /^\\begin\{(equation|align|gather|multline|eqnarray|displaymath|flalign|math)(\*?)\}/;

// İmlecin içinde bulunduğu matematik bölgesini bulur: {src, display}
export function findMath(state, head) {
  const doc = state.doc;
  const line = doc.lineAt(head), off = head - line.from, text = line.text;
  // $...$ / $$...$$ / \(..\) / \[..\] (tek satır)
  const toks = [...text.matchAll(/(?<!\\)\$\$|(?<!\\)\$/g)].map((m) => ({ i: m.index, len: m[0].length }));
  for (let k = 0; k + 1 < toks.length; k += 2) {
    const a = toks[k], b = toks[k + 1];
    if (off > a.i && off < b.i + b.len) return { src: text.slice(a.i + a.len, b.i), display: a.len === 2 };
  }
  for (const m of text.matchAll(/\\\((.+?)\\\)|\\\[(.+?)\\\]/g)) {
    if (off > m.index && off < m.index + m[0].length) return { src: m[1] ?? m[2], display: m[2] != null };
  }
  // Çok satırlı ortamlar
  for (let n = line.number; n >= Math.max(1, line.number - 60); n--) {
    const m = doc.line(n).text.match(ENV);
    if (!m) continue;
    const endRe = new RegExp(`\\\\end\\{${m[1]}\\*?\\}`);
    for (let e = n; e <= Math.min(doc.lines, n + 80); e++) {
      if (endRe.test(doc.line(e).text)) {
        if (e < line.number) return null;
        const inner = doc.sliceString(doc.line(n).to + 1, doc.line(e).from).replace(/\\label\{[^}]*\}/g, '');
        const env = { align: 'aligned', flalign: 'aligned', eqnarray: 'aligned', gather: 'gathered', multline: 'gathered' }[m[1]];
        return { src: env ? `\\begin{${env}}${inner}\\end{${env}}` : inner, display: true };
      }
    }
    return null;
  }
  return null;
}

