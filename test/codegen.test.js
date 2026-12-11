const test = require('node:test');
const assert = require('node:assert');

let g;
test.before(async () => { g = await import('../src/codegen.js'); });

test('texEscape özel karakterleri kaçırır', () => {
  assert.strictEqual(g.texEscape('50% & $5 #1 a_b {x}'), '50\\% \\& \\$5 \\#1 a\\_b \\{x\\}');
  assert.strictEqual(g.texEscape('a\\b'), 'a\\textbackslash{}b');
  assert.strictEqual(g.texEscape('x^2~y'), 'x\\textasciicircum{}2\\textasciitilde{}y');
});

test('figureCode', () => {
  const c = g.figureCode('images/my pic.png', { width: '0.5', caption: 'Başlık', position: 'H' });
  assert.match(c, /\\begin\{figure\}\[H\]/);
  assert.match(c, /width=0\.5\\linewidth\]\{images\/my pic\.png\}/);
  assert.match(c, /\\label\{fig:my_pic\}/);
});

test('parseTable: TSV, noktalı virgül, tırnaklı CSV', () => {
  assert.deepStrictEqual(g.parseTable('a\tb\nc\td'), [['a', 'b'], ['c', 'd']]);
  assert.deepStrictEqual(g.parseTable('a;b;c\n1;2;3\n'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.deepStrictEqual(g.parseTable('x,"y,z",w\n"a ""q""",b,c'), [['x', 'y,z', 'w'], ['a "q"', 'b', 'c']]);
  assert.deepStrictEqual(g.parseTable(''), []);
});

test('tableCode: sütun sayısı, başlık çizgisi, kaçırma', () => {
  const c = g.tableCode([['Ad', '%'], ['x', 'a_b']], { caption: 'T', label: 'tab:t' });
  assert.match(c, /\\begin\{tabular\}\{ll\}/);
  assert.match(c, /\\toprule[\s\S]*Ad & \\% \\\\[\s\S]*\\midrule[\s\S]*x & a\\_b \\\\[\s\S]*\\bottomrule/);
  assert.match(c, /\\caption\{T\}/);
  const plain = g.tableCode([['a', 'b']], { booktabs: false, floatEnv: false });
  assert.match(plain, /\{\|l\|l\|\}/);
  assert.ok(!plain.includes('\\begin{table}'));
});

test('missingPackages / preambleInsert', () => {
  const doc = '\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amsmath,graphicx}\n\\begin{document}\n';
  assert.deepStrictEqual(g.missingPackages(doc, [{ name: 'graphicx' }, { name: 'booktabs' }]), ['\\usepackage{booktabs}']);
  const ins = g.preambleInsert(doc, ['\\usepackage{booktabs}']);
  assert.strictEqual(doc.slice(0, ins.from), '\\documentclass{article}\n');
  assert.strictEqual(g.preambleInsert('yok', ['x']), null);
  assert.strictEqual(g.preambleInsert(doc, []), null);
});

test('missingPackages: özel test deseni (tikz kütüphaneleri)', () => {
  const doc = '\\documentclass{article}\n\\usetikzlibrary{arrows.meta}\n';
  const lib = { name: 'tikzlib', line: '\\usetikzlibrary{arrows.meta}', test: /\\usetikzlibrary\{[^}]*arrows\.meta/ };
  assert.deepStrictEqual(g.missingPackages(doc, [lib]), []);
  assert.deepStrictEqual(g.missingPackages('\\documentclass{article}\n', [lib]), ['\\usetikzlibrary{arrows.meta}']);
});

test('pgfplotsCode', () => {
  const c = g.pgfplotsCode({ file: 'data/x.csv', x: 'zaman', ys: ['a', 'b'], xlabel: 'X', ylabel: 'Y', caption: 'Cap', label: 'fig:x' });
  assert.match(c, /\\addplot\[mark=none\] table\[x=\{zaman\}, y=\{a\}, col sep=comma\] \{data\/x\.csv\};/);
  assert.match(c, /\\addlegendentry\{b\}/);
  assert.match(c, /legend pos=north west/);
});

test('tikz parçaları ve semboller tam', () => {
  assert.ok(g.TIKZ_SNIPPETS.length >= 8 && g.TIKZ_SNIPPETS.every((s) => s.id && s.name && s.code && s.packages));
  assert.ok(g.SYMBOLS.flatMap(([, l]) => l).length > 100);
});
