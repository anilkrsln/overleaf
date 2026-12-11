// Düzyazı olmayan kısımları boşlukla maskeler (indeksler korunur)
export function maskNonProse(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  let t = text.replace(/(^|[^\\])%.*$/, (m, p) => p + blank(m.slice(p.length)));
  t = t.replace(/\$\$[^$]*\$\$|\$[^$]*\$|\\\([^)]*\\\)|\\\[[^\]]*\\\]/g, blank);
  t = t.replace(/\\verb(.)(.*?)\1/g, blank);
  t = t.replace(/\\(?:cite[a-zA-Z]*|ref|eqref|pageref|autoref|cref|Cref|label|usepackage|documentclass|input|include|includegraphics|bibliography|bibliographystyle|addbibresource|begin|end|url|href|hypersetup|setlength|newcommand|renewcommand|usetikzlibrary|geometry)\*?(?:\[[^\]]*\])*\{[^}]*\}/g, blank);
  t = t.replace(/\\[a-zA-Z@]+\*?/g, blank);
  return t;
}
export function proseWords(text) {
  const out = [], t = maskNonProse(text);
  for (const m of t.matchAll(/\p{L}[\p{L}'’]*/gu)) {
    const w = m[0].replace(/['’]+$/, '');
    if (w.length < 3 || /^\p{Lu}+$/u.test(w) || /\p{Ll}\p{Lu}/u.test(w)) continue;
    out.push({ word: w, index: m.index });
  }
  return out;
}

