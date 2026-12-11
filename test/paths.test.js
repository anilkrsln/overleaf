const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { safePath, projectDir, MAIN_RE } = require('../lib/paths');

const base = path.resolve('/tmp/proj/p1');

test('safePath: normal yollar çözülür', () => {
  assert.strictEqual(safePath(base, 'main.tex'), path.join(base, 'main.tex'));
  assert.strictEqual(safePath(base, 'bolum/a.tex'), path.join(base, 'bolum/a.tex'));
  assert.strictEqual(safePath(base, ''), base);
});

test('safePath: dışarı çıkış reddedilir', () => {
  for (const bad of ['../x', '../../etc/passwd', '/etc/passwd', 'a/../../x', 'a\0b'])
    assert.throws(() => safePath(base, bad), /Geçersiz/, bad);
});

test('safePath: yasaklı adlar reddedilir', () => {
  for (const bad of ['.build/x.pdf', '.yerel.json', 'latexmkrc', '.latexmkrc', 'a/.latexmkrc', '.git/config', 'LatexMkRC'])
    assert.throws(() => safePath(base, bad), /Geçersiz/, bad);
});

test('safePath: sayı/nesne girdisi reddedilir', () => {
  assert.throws(() => safePath(base, { a: 1 }), /Geçersiz/);
  assert.throws(() => safePath(base, ['a']), /Geçersiz/);
});

test('projectDir: ad doğrulaması', () => {
  assert.ok(projectDir('/r', 'Tez Çalışması ığ'));
  for (const bad of ['', '..', 'a/b', '.gizli', 'x'.repeat(61), undefined, null, {}])
    assert.throws(() => projectDir('/r', bad), /Geçersiz/, String(bad));
});

test('MAIN_RE', () => {
  assert.ok(MAIN_RE.test('main.tex'));
  assert.ok(MAIN_RE.test('sub/tez.TEX'));
  assert.ok(!MAIN_RE.test('-shell-escape x.tex'));
  assert.ok(!MAIN_RE.test('main.txt'));
});
