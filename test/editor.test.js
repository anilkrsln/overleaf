const test = require('node:test');
const assert = require('node:assert');

let prose, outline, mf, EditorState;
test.before(async () => {
  prose = await import('../src/editor/prose.js');
  outline = await import('../src/editor/outline.js');
  mf = await import('../src/editor/mathfind.js');
  ({ EditorState } = await import('@codemirror/state'));
});

test('proseWords: komut, matematik, yorum ve atıf argümanları atlanır', () => {
  const w = (s) => prose.proseWords(s).map((x) => x.word);
  assert.deepStrictEqual(w('Merhaba dünya'), ['Merhaba', 'dünya']);
  assert.deepStrictEqual(w('\\textbf{kalın} metin $x^2 + abc$ sonra'), ['kalın', 'metin', 'sonra']);
  assert.deepStrictEqual(w('metin % yorum satırı burada'), ['metin']);
  assert.deepStrictEqual(w('bkz \\cite{yazar2020} ve \\ref{sec:giris}'), ['bkz']);
  assert.deepStrictEqual(w('\\usepackage[utf8]{inputenc} \\begin{itemize}'), []);
  assert.deepStrictEqual(w('NASA ve HTML veya iPhone'), ['veya']);
  assert.deepStrictEqual(w('yüzde 50\\% kadar'), ['yüzde', 'kadar']);
});

test('proseWords: indeksler korunur', () => {
  const r = prose.proseWords('\\textbf{ab} xyzzy');
  assert.deepStrictEqual(r.map((x) => [x.word, x.index]), [['xyzzy', 12]]);
});

test('computeOutline', () => {
  const o = outline.computeOutline('\\section{Giriş}\ntext\n\\subsection*{Alt \\textbf{x}}\n%\\section{yok}\n  \\chapter{Bir}');
  assert.deepStrictEqual(o.map((x) => [x.level, x.title, x.line]), [[2, 'Giriş', 1], [3, 'Alt x', 3], [1, 'Bir', 5]]);
});

const st = (doc) => EditorState.create({ doc });
test('findMath: satır içi, display, kaçırılmış dolar, ortam', () => {
  const a = 'Metin $x^2$ son';
  assert.deepStrictEqual(mf.findMath(st(a), a.indexOf('x') + 1), { src: 'x^2', display: false });
  assert.strictEqual(mf.findMath(st(a), 2), null);
  assert.strictEqual(mf.findMath(st('fiyat \\$5 ve \\$6'), 8), null);
  const d = 'a $$y=1$$ b';
  assert.deepStrictEqual(mf.findMath(st(d), 5), { src: 'y=1', display: true });
  const env = '\\begin{align}\na &= b \\label{x}\\\\\nc &= d\n\\end{align}';
  const r = mf.findMath(st(env), env.indexOf('c &'));
  assert.ok(r.display && r.src.startsWith('\\begin{aligned}') && !r.src.includes('\\label'), r && r.src);
  assert.strictEqual(mf.findMath(st(env + '\nmetin'), env.length + 3), null);
  assert.deepStrictEqual(mf.findMath(st('\\(a+b\\)'), 4), { src: 'a+b', display: false });
});
