const test = require('node:test');
const assert = require('node:assert');
const { parseLog } = require('../lib/logparse');

test('dosya:satır hatası ve uyarı', () => {
  const log = [
    './main.tex:12: Undefined control sequence.',
    "LaTeX Warning: Reference `x' on page 1 undefined on input line 7.",
    'Package hyperref Warning: Token not allowed on input line 3.',
  ].join('\n');
  const r = parseLog(log);
  assert.deepStrictEqual({ ...r[0], hint: undefined }, { type: 'error', file: 'main.tex', line: 12, message: 'Undefined control sequence.', hint: undefined });
  assert.strictEqual(r[1].type, 'warning');
  assert.strictEqual(r[1].line, 7);
  assert.strictEqual(r[2].line, 3);
});

test('yinelenenler ve sahte Fatal error satırı elenir', () => {
  const l = 'main.tex:3: Missing $ inserted.';
  const r = parseLog([l, l, '! ==> Fatal error occurred, no output PDF file produced!'].join('\n'));
  assert.strictEqual(r.length, 1);
});

test('dosya:satır biçimindeki sahte Fatal error satırı elenir', () => {
  const r = parseLog('main.tex:3: Undefined control sequence.\nmain.tex:3:  ==> Fatal error occurred, no output PDF file produced!');
  assert.strictEqual(r.length, 1);
});

test('boş log', () => assert.deepStrictEqual(parseLog(''), []));

test('uyarı, bulunduğu dosyayla eşleşir (dosya yığını)', () => {
  const log = [
    '(./main.tex',
    '(./bolum/a.tex',
    "LaTeX Warning: Reference `x' on page 1 undefined on input line 4.",
    ')',
    "LaTeX Warning: Citation `y' on page 1 undefined on input line 9.",
    ')',
  ].join('\n');
  const r = parseLog(log);
  assert.strictEqual(r[0].file, 'bolum/a.tex');
  assert.strictEqual(r[0].line, 4);
  assert.strictEqual(r[1].file, 'main.tex');
});

test('sistem dosyaları uyarıya dosya olarak atanmaz', () => {
  const log = '(/usr/share/texmf-dist/tex/latex/base/article.cls\nPackage foo Warning: dikkat on input line 3.\n)';
  assert.strictEqual(parseLog(log)[0].file, undefined);
});

test('Overfull/Underfull kutu uyarıları', () => {
  const r = parseLog('(./main.tex\nOverfull \\hbox (12.5pt too wide) in paragraph at lines 10--12\n)');
  assert.deepStrictEqual(r[0], { type: 'typeset', file: 'main.tex', line: 10, message: 'Overfull \\hbox (12.5pt too wide)', hint: r[0].hint });
  assert.ok(r[0].hint);
});

test('biber ve bibtex uyarıları', () => {
  const r = parseLog('WARN - Entry x ignored\nERROR - bad\nWarning--I didn\'t find a database entry for "k"');
  assert.deepStrictEqual(r.map((i) => i.type), ['warning', 'error', 'warning']);
});

test('Türkçe ipuçları', () => {
  const r = parseLog('main.tex:3: Undefined control sequence.\nmain.tex:5: Missing $ inserted.');
  assert.match(r[0].hint, /Tanımsız komut/);
  assert.match(r[1].hint, /Matematik/);
});

test('biblatex/biber uyumsuzluğu için ipucu', () => {
  const r = parseLog('main.tex:22: Package keyval Error: hash=ec08 undefined.');
  assert.match(r[0].hint, /biber sürümleri uyumsuz/);
});
