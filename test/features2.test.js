const test = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const PORT = 5000 + Math.floor(Math.random() * 900);
const B = `http://127.0.0.1:${PORT}`;
const have = (c, a = ['--version']) => !spawnSync(c, a).error;
const hasLatex = have('latexmk', ['-v']), hasGit = have('git'), hasMagick = have('magick') || have('convert'), hasBwrap = have('bwrap');
let proc, tmp, mock, mockPort, proc2, tmp2;
const H = { 'x-yerel': '1', 'content-type': 'application/json' };
const mkCall = (base) => async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
const call = mkCall(B);
const enc = encodeURIComponent;
const put = (p, f, content) => call('PUT', `/api/projects/${enc(p)}/file?path=${enc(f)}`, { content });
const mk = (name, template = 'bos') => call('POST', '/api/projects', { name, template });
const waitUp = async (base) => { for (let i = 0; i < 50; i++) { try { await fetch(base + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } } throw new Error('sunucu başlamadı'); };

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-f2-'));
  tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-f2b-'));
  mock = http.createServer((req, res) => {
    if (req.url === '/pic.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); }
    else if (req.url === '/page.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>'); }
    else if (req.url === '/redir') { res.writeHead(302, { location: '/pic.png' }); res.end(); }
    else if (req.url.startsWith('/10.1234/ok')) { res.writeHead(200, { 'content-type': 'application/x-bibtex' }); res.end('@article{Smith_2020,\n title={Deneme},\n author={Smith, J.},\n year={2020}\n}\n'); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mockPort = mock.address().port;
  proc = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, PROJECTS_DIR: tmp, FETCH_ALLOW_PRIVATE: '1', DOI_BASE: `http://127.0.0.1:${mockPort}/` }, stdio: 'ignore' });
  proc2 = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: PORT + 1, PROJECTS_DIR: tmp2 }, stdio: 'ignore' });
  await waitUp(B); await waitUp(`http://127.0.0.1:${PORT + 1}`);
});
test.after(() => { proc.kill(); proc2.kill(); mock.close(); fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(tmp2, { recursive: true, force: true }); });

test('sözlükler sunulur', async () => {
  for (const f of ['tr.aff', 'tr.dic', 'en.aff', 'en.dic']) {
    const r = await fetch(`${B}/api/dict/${f}`);
    assert.strictEqual(r.status, 200, f);
    assert.ok((await r.text()).length > 1000, f);
  }
  assert.strictEqual((await fetch(`${B}/api/dict/../../package.json`)).status, 404);
  assert.strictEqual((await fetch(`${B}/api/dict/fr.aff`)).status, 404);
});

test('URL’den görsel indirme: başarılı, yönlendirme, tür/çakışma/yol kontrolleri', async () => {
  await mk('Url');
  const f = (url, p) => call('POST', '/api/projects/Url/fetch-url', { url, path: p });
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/pic.png`, 'images/a.png')).status, 200);
  assert.deepStrictEqual(fs.readFileSync(path.join(tmp, 'Url', 'images', 'a.png')), PNG);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/pic.png`, 'images/a.png')).status, 409);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/redir`, 'images/b.png')).status, 200);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/page.html`, 'images/c.png')).status, 400);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/yok`, 'images/d.png')).status, 400);
  assert.strictEqual((await f('file:///etc/passwd', 'images/e.png')).status, 400);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/pic.png`, '../x.png')).status, 400);
  assert.strictEqual((await f(`http://127.0.0.1:${mockPort}/pic.png`, '.latexmkrc')).status, 400);
});

test('URL’den indirme: yerel adresler varsayılan olarak engellenir (SSRF)', async () => {
  const c2 = mkCall(`http://127.0.0.1:${PORT + 1}`);
  await c2('POST', '/api/projects', { name: 'S', template: 'bos' });
  for (const url of [`http://127.0.0.1:${mockPort}/pic.png`, 'http://localhost/x.png', 'http://169.254.169.254/latest', 'http://[::1]/x.png']) {
    const r = await c2('POST', '/api/projects/S/fetch-url', { url, path: 'x.png' });
    assert.strictEqual(r.status, 400, url);
    assert.match(r.body.error, /engellendi|çözülemedi/, url);
  }
});

test('TikZ önizleme', { skip: !hasLatex }, async () => {
  await mk('Tk');
  const ok = await call('POST', '/api/projects/Tk/snippet-preview', { code: '\\begin{tikzpicture}\\draw (0,0) circle (1);\\end{tikzpicture}', packages: ['tikz'], libs: ['arrows.meta'] });
  assert.strictEqual(ok.body.ok, true, ok.body.log);
  const pdf = await fetch(B + ok.body.pdf);
  assert.strictEqual(pdf.status, 200);
  assert.strictEqual((await pdf.text()).slice(0, 4), '%PDF');
  const bad = await call('POST', '/api/projects/Tk/snippet-preview', { code: '\\begin{tikzpicture}\\undefinedtikz\\end{tikzpicture}', packages: ['tikz'] });
  assert.strictEqual(bad.body.ok, false);
  assert.ok(bad.body.issues.length >= 1);
  assert.strictEqual((await call('POST', '/api/projects/Tk/snippet-preview', { code: 'x', packages: ['a}\\input{/etc/passwd'] })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Tk/snippet-preview', { code: 5 })).status, 400);
});

test('görsel işlemleri: döndür, küçült, kırp, dönüştür', { skip: !hasMagick }, async () => {
  await mk('Im');
  const big = spawnSync(have('magick') ? 'magick' : 'convert', ['-size', '40x20', 'xc:red', 'PNG:-']).stdout;
  fs.mkdirSync(path.join(tmp, 'Im', 'images'));
  fs.writeFileSync(path.join(tmp, 'Im', 'images', 'k.png'), big);
  const dims = (f) => spawnSync(have('magick') ? 'magick' : 'identify', have('magick') ? ['identify', '-format', '%wx%h', path.join(tmp, 'Im', f)] : ['-format', '%wx%h', path.join(tmp, 'Im', f)]).stdout.toString();
  const op = (b) => call('POST', '/api/projects/Im/image-op', { path: 'images/k.png', ...b });
  let r = await op({ op: 'rotate', degrees: 90 });
  assert.deepStrictEqual([r.status, r.body.path], [200, 'images/k-duzenlendi.png']);
  assert.strictEqual(dims(r.body.path), '20x40');
  r = await op({ op: 'rotate', degrees: 90 });
  assert.strictEqual(r.body.path, 'images/k-duzenlendi-2.png', 'var olan çıktı ezilmemeli');
  r = await op({ op: 'resize', width: 20, overwrite: true });
  assert.strictEqual(r.body.path, 'images/k.png'); assert.strictEqual(dims('images/k.png'), '20x10');
  r = await op({ op: 'crop', x: 0, y: 0, w: 10, h: 5, overwrite: true });
  assert.strictEqual(dims('images/k.png'), '10x5');
  r = await op({ op: 'convert', format: 'jpg' });
  assert.strictEqual(r.body.path, 'images/k-duzenlendi.jpg');
  assert.strictEqual((await op({ op: 'rotate', degrees: 'x' })).status, 500 - 100 || 400);
  assert.strictEqual((await op({ op: 'sil' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Im/image-op', { path: 'a.svg', op: 'rotate', degrees: 90 })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Im/image-op', { path: '../k.png', op: 'rotate', degrees: 90 })).status, 400);
});

test('DOI → BibTeX', async () => {
  await mk('Doi');
  let r = await call('POST', '/api/projects/Doi/doi', { doi: 'https://doi.org/10.1234/ok1' });
  assert.deepStrictEqual([r.status, r.body.key], [200, 'Smith_2020']);
  assert.match(fs.readFileSync(path.join(tmp, 'Doi', 'kaynaklar.bib'), 'utf8'), /@article\{Smith_2020,/);
  assert.strictEqual((await call('POST', '/api/projects/Doi/doi', { doi: '10.1234/ok1' })).status, 409);
  assert.strictEqual((await call('POST', '/api/projects/Doi/doi', { doi: '10.1234/yok' })).status, 404);
  assert.strictEqual((await call('POST', '/api/projects/Doi/doi', { doi: 'bu bir doi degil' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Doi/doi', { doi: '10.1234/ok2', file: 'x.txt' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Doi/doi', { doi: '10.1234/ok2', file: '../x.bib' })).status, 400);
});

test('git uzak depo: ayarla, gönder, çek', { skip: !hasGit }, async () => {
  const bare = path.join(tmp, '..', 'bare-' + path.basename(tmp) + '.git');
  spawnSync('git', ['init', '--bare', '-q', '-b', 'main', bare]);
  await mk('Gh'); await put('Gh', 'main.tex', 'v1');
  assert.strictEqual((await call('GET', '/api/projects/Gh/git/remote')).body.url, null);
  assert.strictEqual((await call('POST', '/api/projects/Gh/git/remote', { url: 'ext::sh -c "touch /tmp/pwned"' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Gh/git/remote', { url: '--upload-pack=x' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Gh/git/remote', { url: bare })).status, 200);
  assert.strictEqual((await call('GET', '/api/projects/Gh/git/remote')).body.url, bare);
  const push = await call('POST', '/api/projects/Gh/git/push', {});
  assert.strictEqual(push.status, 200, JSON.stringify(push.body));
  // İkinci bilgisayarı taklit et: bare depodan klonla, değiştir, gönder
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-clone-'));
  const g = (...a) => spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { cwd: other });
  g('clone', '-q', bare, '.'); fs.writeFileSync(path.join(other, 'main.tex'), 'v2-diger'); g('commit', '-qam', 'diger'); g('push', '-q', 'origin', 'HEAD');
  const pull = await call('POST', '/api/projects/Gh/git/pull', {});
  assert.strictEqual(pull.status, 200, JSON.stringify(pull.body));
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'Gh', 'main.tex'), 'utf8'), 'v2-diger');
  assert.strictEqual((await call('POST', '/api/projects/Gh/git/remote', { url: '' })).status, 200);
  assert.strictEqual((await call('GET', '/api/projects/Gh/git/remote')).body.url, null);
  assert.strictEqual((await call('POST', '/api/projects/Gh/git/push', {})).status, 500, 'uzak depo yokken gönderim hata vermeli');
  fs.rmSync(other, { recursive: true, force: true }); fs.rmSync(bare, { recursive: true, force: true });
});

test('güvenli mod (bwrap): normal derleme çalışır, proje dışı dosya okunamaz', { skip: !hasLatex || !hasBwrap }, async () => {
  await mk('Sb');
  await put('Sb', 'main.tex', '\\documentclass{article}\n\\begin{document}\nMerhaba\n\\end{document}\n');
  await call('PUT', '/api/projects/Sb/settings', { sandbox: true });
  const ok = await call('POST', '/api/projects/Sb/compile', {});
  assert.strictEqual(ok.body.ok, true, ok.body.log);
  const secretDir = fs.mkdtempSync('/var/tmp/yerel-secret-');
  fs.writeFileSync(path.join(secretDir, 'gizli.txt'), 'SIR');
  const doc = `\\documentclass{article}\n\\begin{document}\n\\input{${path.join(secretDir, 'gizli.txt')}}\n\\end{document}\n`;
  await put('Sb', 'main.tex', doc);
  const r = await call('POST', '/api/projects/Sb/compile', {});
  assert.strictEqual(r.body.ok, false, 'güvenli modda proje dışı dosya okunmamalı');
  await call('PUT', '/api/projects/Sb/settings', { sandbox: false });
  assert.strictEqual((await call('POST', '/api/projects/Sb/compile', {})).body.ok, true, 'güvenli mod kapalıyken okunabilir (karşılaştırma)');
  fs.rmSync(secretDir, { recursive: true, force: true });
});

test('ZIP içe aktarma: bwrap varsa güvenli mod açılır', { skip: !hasBwrap }, async () => {
  const z = new AdmZip(); z.addFile('main.tex', Buffer.from('\\documentclass{article}\\begin{document}x\\end{document}'));
  const r = await fetch(`${B}/api/import?name=Imp`, { method: 'POST', headers: { 'x-yerel': '1', 'content-type': 'application/zip' }, body: z.toBuffer() });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await call('GET', '/api/projects/Imp/settings')).body.sandbox, true);
});
