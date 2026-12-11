const test = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3900 + Math.floor(Math.random() * 90);
const B = `http://127.0.0.1:${PORT}`;
const hasLatex = spawnSync('latexmk', ['-v']).status === 0;
let proc, tmp;

const H = { 'x-yerel': '1', 'content-type': 'application/json' };
const call = async (method, url, body, headers = H) => {
  const r = await fetch(B + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
const put = (p, path_, content, q = '') => call('PUT', `/api/projects/${encodeURIComponent(p)}/file?path=${encodeURIComponent(path_)}${q}`, { content });

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-test-'));
  proc = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, PROJECTS_DIR: tmp }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('sunucu başlamadı');
});
test.after(() => { proc.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('güvenlik: özel başlık olmadan yazma reddedilir', async () => {
  assert.strictEqual((await call('POST', '/api/projects', { name: 'x' }, { 'content-type': 'text/plain' })).status, 403);
});
test('güvenlik: yabancı Origin reddedilir', async () => {
  assert.strictEqual((await call('POST', '/api/projects', { name: 'x' }, { ...H, origin: 'https://evil.example' })).status, 403);
});
test('güvenlik: yabancı Host (DNS rebinding) reddedilir', async () => {
  const r = await new Promise((resolve) => {
    require('http').get({ host: '127.0.0.1', port: PORT, path: '/api/projects', headers: { host: 'evil.example' } }, (res) => resolve(res.statusCode));
  });
  assert.strictEqual(r, 403);
});
test('güvenlik: CSP başlığı var', async () => {
  const r = await fetch(B + '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
});

test('proje oluştur/listele, çift oluşturma 409', async () => {
  assert.strictEqual((await call('POST', '/api/projects', { name: 'Tez Çalışması' })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/projects')).body, ['Tez Çalışması']);
  assert.strictEqual((await call('POST', '/api/projects', { name: 'Tez Çalışması' })).status, 409);
  assert.strictEqual((await call('POST', '/api/projects', { name: '../kacis' })).status, 400);
});

test('dosya yolu saldırıları ve yasaklı dosyalar', async () => {
  const p = 'Tez Çalışması';
  assert.strictEqual((await put(p, '../../x.txt', 'a')).status, 400);
  assert.strictEqual((await put(p, '.latexmkrc', 'system("id");')).status, 400);
  assert.strictEqual((await put(p, 'latexmkrc', 'x')).status, 400);
  assert.strictEqual((await call('GET', `/api/projects/${encodeURIComponent(p)}/file?path=.yerel.json`)).status, 400);
});

test('üzerine yazma koruması: oluşturma, yükleme, yeniden adlandırma', async () => {
  const p = encodeURIComponent('Tez Çalışması');
  assert.strictEqual((await put('Tez Çalışması', 'a.tex', '1', '&create=1')).status, 200);
  assert.strictEqual((await put('Tez Çalışması', 'a.tex', '2', '&create=1')).status, 409);
  const up = (q) => fetch(`${B}/api/projects/${p}/upload?path=a.tex${q}`, { method: 'POST', headers: { 'x-yerel': '1' }, body: 'yeni' }).then((r) => r.status);
  assert.strictEqual(await up(''), 409);
  assert.strictEqual(await up('&overwrite=1'), 200);
  await put('Tez Çalışması', 'b.tex', 'b');
  assert.strictEqual((await call('POST', `/api/projects/${p}/rename`, { from: 'a.tex', to: 'b.tex' })).status, 409);
  assert.strictEqual((await call('POST', `/api/projects/${p}/rename`, { from: 'a.tex', to: 'k/c.tex' })).status, 200);
});

test('ayarlar: kaydet, doğrula, ağaçta gizli, ZIP içinde yok', async () => {
  const p = encodeURIComponent('Tez Çalışması');
  const r = await call('PUT', `/api/projects/${p}/settings`, { engine: 'xelatex', timeout: 30, draft: true });
  assert.strictEqual(r.body.engine, 'xelatex');
  assert.strictEqual((await call('GET', `/api/projects/${p}/settings`)).body.timeout, 30);
  assert.strictEqual((await call('PUT', `/api/projects/${p}/settings`, { main: '-shell-escape x.tex' })).status, 400);
  assert.strictEqual((await call('PUT', `/api/projects/${p}/settings`, { engine: 'rm' })).status, 400);
  assert.strictEqual((await call('PUT', `/api/projects/${p}/settings`, { timeout: 1 })).status, 400);
  const names = JSON.stringify((await call('GET', `/api/projects/${p}/tree`)).body);
  assert.ok(!names.includes('.yerel.json'));
  await call('PUT', `/api/projects/${p}/settings`, { engine: 'pdflatex', draft: false, timeout: 120 });
});

const doc = (body) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('derleme: başarılı, hatalı, tekrar hatalı, PDF servis', { skip: !hasLatex }, async () => {
  await call('POST', '/api/projects', { name: 'D1' });
  await put('D1', 'main.tex', doc('Merhaba $x^2$'));
  let r = await call('POST', '/api/projects/D1/compile', {});
  assert.strictEqual(r.body.ok, true, r.body.log);
  const pdf = await fetch(B + r.body.pdf);
  assert.strictEqual(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /pdf/);

  await put('D1', 'main.tex', doc('\\undefinedcmd'));
  for (let i = 0; i < 2; i++) { // aynı hatalı belge iki kez de hata göstermeli
    r = await call('POST', '/api/projects/D1/compile', {});
    assert.strictEqual(r.body.ok, false);
    assert.ok(r.body.issues.some((x) => x.type === 'error' && x.line === 3), JSON.stringify(r.body.issues));
  }
});

test('derleme: alt klasördeki ana dosya', { skip: !hasLatex }, async () => {
  await put('D1', 'sub/tez.tex', doc('alt klasör'));
  const r = await call('POST', '/api/projects/D1/compile', { main: 'sub/tez.tex' });
  assert.strictEqual(r.body.ok, true, r.body.log);
  assert.strictEqual((await fetch(B + r.body.pdf)).status, 200);
});

test('derleme: taslak mod ve ilk hatada dur seçenekleri çalışır', { skip: !hasLatex }, async () => {
  await put('D1', 'main.tex', doc('ok'));
  assert.strictEqual((await call('POST', '/api/projects/D1/compile', { draft: true })).body.ok, true);
  await put('D1', 'main.tex', doc('\\undefa \\undefb \\undefc'));
  const r = await call('POST', '/api/projects/D1/compile', { haltOnError: true });
  assert.strictEqual(r.body.issues.filter((x) => x.type === 'error').length, 1, JSON.stringify(r.body.issues));
});

test('derleme: durdur ve zaman aşımı', { skip: !hasLatex }, async () => {
  await put('D1', 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\repeat\n\\end{document}\n'.replace('\\loop\\iftrue\\repeat', '\\def\\x{\\x}\\x'));
  const t0 = Date.now();
  const running = call('POST', '/api/projects/D1/compile', {});
  await new Promise((r) => setTimeout(r, 1500));
  const stop = await call('POST', '/api/projects/D1/compile/stop');
  assert.strictEqual(stop.body.wasRunning, true);
  const r = await running;
  assert.strictEqual(r.body.stopped, true);
  assert.ok(Date.now() - t0 < 10000);
  await call('PUT', '/api/projects/D1/settings', { timeout: 10 });
  const t1 = Date.now();
  const to = await call('POST', '/api/projects/D1/compile', {});
  assert.match(to.body.issues[0]?.message || '', /zaman aşımı/i);
  assert.ok(Date.now() - t1 < 20000);
});

test('latexmkrc derlemede çalıştırılmaz (-norc)', { skip: !hasLatex }, async () => {
  await call('POST', '/api/projects', { name: 'RC' });
  await put('RC', 'main.tex', doc('x'));
  const dir = path.join(tmp, 'RC');
  fs.writeFileSync(path.join(dir, '.latexmkrc'), `open(F,">","${path.join(tmp, 'PWNED')}"); close(F);`);
  await call('POST', '/api/projects/RC/compile', {});
  assert.ok(!fs.existsSync(path.join(tmp, 'PWNED')));
});

test('temizle ve proje sil', async () => {
  assert.strictEqual((await call('POST', '/api/projects/D1/clean')).status, 200);
  assert.ok(!fs.existsSync(path.join(tmp, 'D1', '.build')));
  assert.strictEqual((await call('DELETE', '/api/projects/D1')).status, 200);
});
