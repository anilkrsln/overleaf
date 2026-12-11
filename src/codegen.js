// Saf kod üreticiler (arayüzden bağımsız; birim testleri var).

export const texEscape = (s) => String(s).replace(/[\\{}$&#^_%~]/g, (c) => ({ '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' }[c] || '\\' + c));

export function figureCode(path, { width = '0.8', caption = '', label, position = 'htbp' } = {}) {
  const base = path.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_');
  return [
    `\\begin{figure}[${position}]`,
    '  \\centering',
    `  \\includegraphics[width=${width}\\linewidth]{${path}}`,
    `  \\caption{${caption}}`,
    `  \\label{${label || 'fig:' + base}}`,
    '\\end{figure}',
  ].join('\n');
}

// Panodan gelen TSV/CSV metnini satır/sütun matrisine çevirir
export function parseTable(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (!lines.length) return [];
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].split(';').length > lines[0].split(',').length ? ';' : ',');
  return lines.map((l) => {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === delim && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  });
}

export function tableCode(rows, { header = true, booktabs = true, caption = '', label = '', floatEnv = true, align = 'l', escape = true } = {}) {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const cell = (c) => (escape ? texEscape(c ?? '').trim() : String(c ?? '').trim());
  const line = (r) => '    ' + Array.from({ length: cols }, (_, i) => cell(r[i])).join(' & ') + ' \\\\';
  const top = booktabs ? '\\toprule' : '\\hline', mid = booktabs ? '\\midrule' : '\\hline', bot = booktabs ? '\\bottomrule' : '\\hline';
  const spec = booktabs ? align.repeat(cols) : '|' + Array(cols).fill(align).join('|') + '|';
  const body = [`  \\begin{tabular}{${spec}}`, '    ' + top];
  rows.forEach((r, i) => { body.push(line(r)); if (i === 0 && header && rows.length > 1) body.push('    ' + mid); });
  body.push('    ' + bot, '  \\end{tabular}');
  if (!floatEnv) return body.map((l) => l.replace(/^ {2}/, '')).join('\n');
  return ['\\begin{table}[htbp]', '  \\centering', ...body, caption || label ? `  \\caption{${caption}}` : null, label ? `  \\label{${label}}` : null, '\\end{table}'].filter(Boolean).join('\n');
}

// CSV verisinden pgfplots kodu
export function pgfplotsCode({ file, columns, x, ys, kind = 'line', xlabel = '', ylabel = '', title = '', delim = ',', caption = '', label = '' }) {
  const colSep = delim === '\t' ? 'tab' : delim === ';' ? 'semicolon' : 'comma';
  const opts = [xlabel && `xlabel={${xlabel}}`, ylabel && `ylabel={${ylabel}}`, title && `title={${title}}`, ys.length > 1 && 'legend pos=north west', 'grid=major', kind === 'bar' && 'ybar', kind === 'bar' && 'symbolic x coords={}'].filter(Boolean);
  if (kind === 'bar') { opts.pop(); opts.pop(); opts.push('ybar'); }
  const style = { line: 'mark=none', scatter: 'only marks', bar: '' }[kind] ?? '';
  const lines = ['\\begin{figure}[htbp]', '  \\centering', '  \\begin{tikzpicture}', `    \\begin{axis}[${opts.join(', ')}]`];
  for (const y of ys) {
    lines.push(`      \\addplot${style ? `[${style}]` : ''} table[x={${x}}, y={${y}}, col sep=${colSep}] {${file}};`);
    if (ys.length > 1) lines.push(`      \\addlegendentry{${y}}`);
  }
  lines.push('    \\end{axis}', '  \\end{tikzpicture}');
  if (caption || label) lines.push(`  \\caption{${caption}}`);
  if (label) lines.push(`  \\label{${label}}`);
  lines.push('\\end{figure}');
  return lines.join('\n');
}

// Önsöze eklenmesi gereken paketler (zaten varsa eklenmez). Dönüş: eklenecek satırlar.
export function missingPackages(doc, pkgs) {
  const have = (p) => p.test ? p.test.test(doc) : new RegExp(`\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b${p.name}\\b[^}]*\\}`).test(doc);
  return pkgs.filter((p) => !have(p)).map((p) => p.line || `\\usepackage{${p.name}}`);
}

// \documentclass satırından sonrasına paket satırları ekleyecek değişiklik üretir
export function preambleInsert(doc, lines) {
  if (!lines.length) return null;
  const m = doc.match(/\\documentclass(?:\[[^\]]*\])?\{[^}]*\}[^\n]*\n/);
  if (!m) return null;
  return { from: m.index + m[0].length, insert: lines.join('\n') + '\n' };
}

export const TIKZ_SNIPPETS = [
  { id: 'kutular', name: 'Akış şeması', packages: ['tikz'], libs: ['shapes.geometric', 'arrows.meta', 'positioning'], code:
`\\begin{tikzpicture}[node distance=1.6cm, >=Stealth, every node/.style={font=\\small}]
  \\node[draw, rounded corners, fill=blue!10] (a) {Başla};
  \\node[draw, diamond, aspect=2, below=of a, fill=yellow!20] (b) {Koşul?};
  \\node[draw, rectangle, below left=of b, fill=green!15] (c) {Evet};
  \\node[draw, rectangle, below right=of b, fill=red!15] (d) {Hayır};
  \\draw[->] (a) -- (b);
  \\draw[->] (b) -| (c) node[pos=.25, above] {e};
  \\draw[->] (b) -| (d) node[pos=.25, above] {h};
\\end{tikzpicture}` },
  { id: 'graf', name: 'Düğüm ve kenarlar (graf)', packages: ['tikz'], libs: [], code:
`\\begin{tikzpicture}[every node/.style={circle, draw, minimum size=7mm}]
  \\node (1) at (0,0) {1};
  \\node (2) at (2,1) {2};
  \\node (3) at (2,-1) {3};
  \\node (4) at (4,0) {4};
  \\draw (1) -- (2) -- (4) -- (3) -- (1);
  \\draw (2) -- (3);
\\end{tikzpicture}` },
  { id: 'fonksiyon', name: 'Fonksiyon grafiği (pgfplots)', packages: ['pgfplots'], libs: [], pre: ['\\pgfplotsset{compat=1.18}'], code:
`\\begin{tikzpicture}
  \\begin{axis}[xlabel=$x$, ylabel=$f(x)$, domain=-3:3, samples=100, grid=major, legend pos=north west]
    \\addplot[blue, thick] {x^2};
    \\addlegendentry{$x^2$}
    \\addplot[red, thick, dashed] {2*x + 1};
    \\addlegendentry{$2x+1$}
  \\end{axis}
\\end{tikzpicture}` },
  { id: 'cubuk', name: 'Çubuk grafik', packages: ['pgfplots'], libs: [], pre: ['\\pgfplotsset{compat=1.18}'], code:
`\\begin{tikzpicture}
  \\begin{axis}[ybar, symbolic x coords={A,B,C,D}, xtick=data, ylabel={Değer}, nodes near coords, ymin=0]
    \\addplot coordinates {(A,12) (B,19) (C,7) (D,15)};
  \\end{axis}
\\end{tikzpicture}` },
  { id: 'dairesel', name: 'Venn şeması', packages: ['tikz'], libs: [], code:
`\\begin{tikzpicture}
  \\begin{scope}[blend group=multiply]
    \\fill[red!40] (0,0) circle (1.2);
    \\fill[blue!40] (1.4,0) circle (1.2);
  \\end{scope}
  \\node at (-0.5,0) {A};
  \\node at (1.9,0) {B};
  \\node at (0.7,0) {$A\\cap B$};
\\end{tikzpicture}` },
  { id: 'zaman', name: 'Zaman çizelgesi', packages: ['tikz'], libs: [], code:
`\\begin{tikzpicture}
  \\draw[thick, ->] (0,0) -- (10,0);
  \\foreach \\x/\\t in {1/2020, 3/2021, 5/2022, 7/2023, 9/2024} {
    \\draw (\\x,0.1) -- (\\x,-0.1) node[below] {\\t};
  }
  \\node[above] at (3,0.2) {Başlangıç};
  \\node[above] at (7,0.2) {Yayın};
\\end{tikzpicture}` },
  { id: 'cd', name: 'Değişmeli diyagram (tikz-cd)', packages: ['tikz-cd'], libs: [], code:
`\\begin{tikzcd}
  A \\arrow[r, "f"] \\arrow[d, "g"'] & B \\arrow[d, "h"] \\\\
  C \\arrow[r, "k"'] & D
\\end{tikzcd}` },
  { id: 'agac', name: 'Ağaç yapısı', packages: ['tikz'], libs: [], code:
`\\begin{tikzpicture}[level distance=1.2cm, sibling distance=2.2cm, every node/.style={draw, rounded corners}]
  \\node {Kök}
    child { node {Sol}
      child { node {A} }
      child { node {B} } }
    child { node {Sağ} };
\\end{tikzpicture}` },
];

export const SYMBOLS = [
  ['Yunan', [['\\alpha', 'α'], ['\\beta', 'β'], ['\\gamma', 'γ'], ['\\delta', 'δ'], ['\\epsilon', 'ϵ'], ['\\varepsilon', 'ε'], ['\\zeta', 'ζ'], ['\\eta', 'η'], ['\\theta', 'θ'], ['\\iota', 'ι'], ['\\kappa', 'κ'], ['\\lambda', 'λ'], ['\\mu', 'μ'], ['\\nu', 'ν'], ['\\xi', 'ξ'], ['\\pi', 'π'], ['\\rho', 'ρ'], ['\\sigma', 'σ'], ['\\tau', 'τ'], ['\\upsilon', 'υ'], ['\\phi', 'ϕ'], ['\\varphi', 'φ'], ['\\chi', 'χ'], ['\\psi', 'ψ'], ['\\omega', 'ω'], ['\\Gamma', 'Γ'], ['\\Delta', 'Δ'], ['\\Theta', 'Θ'], ['\\Lambda', 'Λ'], ['\\Xi', 'Ξ'], ['\\Pi', 'Π'], ['\\Sigma', 'Σ'], ['\\Phi', 'Φ'], ['\\Psi', 'Ψ'], ['\\Omega', 'Ω']]],
  ['Operatörler', [['\\pm', '±'], ['\\mp', '∓'], ['\\times', '×'], ['\\div', '÷'], ['\\cdot', '·'], ['\\ast', '∗'], ['\\star', '⋆'], ['\\circ', '∘'], ['\\bullet', '•'], ['\\cap', '∩'], ['\\cup', '∪'], ['\\setminus', '∖'], ['\\oplus', '⊕'], ['\\otimes', '⊗'], ['\\wedge', '∧'], ['\\vee', '∨'], ['\\neg', '¬'], ['\\sum', '∑'], ['\\prod', '∏'], ['\\int', '∫'], ['\\oint', '∮'], ['\\partial', '∂'], ['\\nabla', '∇'], ['\\sqrt{x}', '√'], ['\\frac{a}{b}', 'a/b'], ['\\infty', '∞']]],
  ['İlişkiler', [['\\leq', '≤'], ['\\geq', '≥'], ['\\neq', '≠'], ['\\approx', '≈'], ['\\equiv', '≡'], ['\\sim', '∼'], ['\\simeq', '≃'], ['\\cong', '≅'], ['\\propto', '∝'], ['\\ll', '≪'], ['\\gg', '≫'], ['\\subset', '⊂'], ['\\subseteq', '⊆'], ['\\supset', '⊃'], ['\\supseteq', '⊇'], ['\\in', '∈'], ['\\notin', '∉'], ['\\ni', '∋'], ['\\perp', '⊥'], ['\\parallel', '∥']]],
  ['Oklar', [['\\leftarrow', '←'], ['\\rightarrow', '→'], ['\\leftrightarrow', '↔'], ['\\Leftarrow', '⇐'], ['\\Rightarrow', '⇒'], ['\\Leftrightarrow', '⇔'], ['\\uparrow', '↑'], ['\\downarrow', '↓'], ['\\mapsto', '↦'], ['\\longrightarrow', '⟶'], ['\\hookrightarrow', '↪'], ['\\to', '→']]],
  ['Diğer', [['\\forall', '∀'], ['\\exists', '∃'], ['\\emptyset', '∅'], ['\\mathbb{R}', 'ℝ'], ['\\mathbb{N}', 'ℕ'], ['\\mathbb{Z}', 'ℤ'], ['\\mathbb{Q}', 'ℚ'], ['\\mathbb{C}', 'ℂ'], ['\\ell', 'ℓ'], ['\\hbar', 'ℏ'], ['\\angle', '∠'], ['\\triangle', '△'], ['\\ldots', '…'], ['\\cdots', '⋯'], ['\\vdots', '⋮'], ['\\ddots', '⋱'], ['\\hat{x}', 'x̂'], ['\\bar{x}', 'x̄'], ['\\vec{x}', 'x⃗'], ['\\dot{x}', 'ẋ'], ['\\tilde{x}', 'x̃'], ['\\overline{x}', 'x̅'], ['\\degree', '°']]],
];
