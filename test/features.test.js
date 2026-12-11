const test = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const PORT = 4000 + Math.floor(Math.random() * 900);
const B = `http://127.0.0.1:${PORT}`;
const have = (c, a = ['--version']) => spawnSync(c, a).status !== null && !spawnSync(c, a).error;
const hasLatex = have('latexmk', ['-v']), hasGit = have('git'), hasTexcount = have('texcount', ['-version']);
const hasRsvg = have('rsvg-convert'), hasChktex = have('chktex'), hasSynctex = have('synctex', ['help']);
let proc, tmp;

const H = { 'x-yerel': '1', 'content-type': 'application/json' };
const call = async (method, url, body, headers = H) => {
  const r = await fetch(B + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : await r.text() };
};
const enc = encodeURIComponent;
const put = (p, f, content) => call('PUT', `/api/projects/${enc(p)}/file?path=${enc(f)}`, { content });
const mk = (name, template) => call('POST', '/api/projects', { name, template });

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-feat-'));
  proc = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, PROJECTS_DIR: tmp, AUTO_SNAPSHOT_MS: '400' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('sunucu başlamadı');
});
test.after(() => { proc.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

// ---- Şablonlar ----
test('şablon listesi ve geçersiz şablon', async () => {
  const r = await call('GET', '/api/templates');
  assert.ok(r.body.length >= 7, JSON.stringify(r.body.map((t) => t.id)));
  assert.ok(r.body.every((t) => t.id && t.name));
  assert.strictEqual((await mk('X1', '../etc')).status, 400);
  assert.strictEqual((await mk('X2', 'yok-boyle-bir-sablon')).status, 404);
  assert.ok(!fs.existsSync(path.join(tmp, 'X2')), 'başarısız şablon klasör bırakmamalı');
  assert.strictEqual((await mk('Bos', 'bos')).status, 200);
});

test('her şablon derlenir', { skip: !hasLatex }, async () => {
  const list = (await call('GET', '/api/templates')).body;
  for (const t of list) {
    const name = 'T-' + t.id;
    assert.strictEqual((await mk(name, t.id)).status, 200, t.id);
    assert.ok(!fs.existsSync(path.join(tmp, name, 'template.json')));
    const r = await call('POST', `/api/projects/${enc(name)}/compile`, {});
    assert.strictEqual(r.body.ok, true, `${t.id}: ${JSON.stringify(r.body.issues)}`);
  }
});

// ---- Proje yeniden adlandırma / kopyalama ----
test('proje yeniden adlandırma ve kopyalama', async () => {
  await mk('Asil', 'makale-en');
  assert.strictEqual((await call('POST', '/api/projects/Asil/duplicate', { name: 'Kopya' })).status, 200);
  assert.strictEqual((await call('POST', '/api/projects/Asil/duplicate', { name: 'Kopya' })).status, 409);
  assert.ok(fs.existsSync(path.join(tmp, 'Kopya', 'main.tex')));
  assert.strictEqual((await call('POST', '/api/projects/Kopya/rename-project', { name: 'Yeni Ad' })).status, 200);
  assert.ok(fs.existsSync(path.join(tmp, 'Yeni Ad', 'main.tex')) && !fs.existsSync(path.join(tmp, 'Kopya')));
  assert.strictEqual((await call('POST', '/api/projects/Yeni Ad/rename-project', { name: '../kacis' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Yeni Ad/rename-project', { name: 'Asil' })).status, 409);
});

test('çöp kutusu: silinen proje geri yüklenir, kalıcı silinir; arşiv ayarı', async () => {
  await mk('Cop', 'makale-en');
  await call('PUT', '/api/projects/Cop/settings', { archived: true, spell: 'tr' });
  const d = (await call('GET', '/api/projects?details=1')).body.find((p) => p.name === 'Cop');
  assert.strictEqual(d.archived, true);
  assert.strictEqual((await call('PUT', '/api/projects/Cop/settings', { spell: 'xx' })).status, 400);
  assert.strictEqual((await call('DELETE', '/api/projects/Cop')).status, 200);
  assert.ok(!(await call('GET', '/api/projects')).body.includes('Cop'));
  const tr = (await call('GET', '/api/trash')).body;
  const item = tr.find((x) => x.name === 'Cop');
  assert.ok(item);
  assert.strictEqual((await call('POST', `/api/trash/${enc('../x__1')}/restore`, {})).status, 400);
  assert.strictEqual((await call('POST', `/api/trash/${enc(item.id)}/restore`, {})).status, 200);
  assert.ok(fs.existsSync(path.join(tmp, 'Cop', 'main.tex')));
  assert.strictEqual((await call('POST', `/api/trash/${enc(item.id)}/restore`, {})).status, 404);
  await call('DELETE', '/api/projects/Cop');
  const id2 = (await call('GET', '/api/trash')).body.find((x) => x.name === 'Cop').id;
  assert.strictEqual((await call('DELETE', `/api/trash/${enc(id2)}`)).status, 200);
  assert.ok(!(await call('GET', '/api/trash')).body.some((x) => x.id === id2));
  // aynı adlı proje varken geri yükleme çakışır
  await mk('Cop2', 'bos'); await call('DELETE', '/api/projects/Cop2'); await mk('Cop2', 'bos');
  const id3 = (await call('GET', '/api/trash')).body.find((x) => x.name === 'Cop2').id;
  assert.strictEqual((await call('POST', `/api/trash/${enc(id3)}/restore`, {})).status, 409);
  assert.strictEqual((await call('DELETE', '/api/trash')).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/trash')).body, []);
});

// ---- ZIP içe aktarma ----
const importZip = (name, buf) => fetch(`${B}/api/import?name=${enc(name)}`, { method: 'POST', headers: { 'x-yerel': '1', 'content-type': 'application/zip' }, body: buf }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('ZIP içe aktarma: kök klasörü soyar, zararlı girdileri atlar, ana dosyayı bulur', async () => {
  const z = new AdmZip();
  z.addFile('tez/tez.tex', Buffer.from('\\documentclass{article}\\begin{document}x\\end{document}'));
  z.addFile('tez/bolum/a.tex', Buffer.from('a'));
  z.addFile('tez/.latexmkrc', Buffer.from('system("touch PWNED");'));
  z.addFile('__MACOSX/tez/._tez.tex', Buffer.from('x'));
  const r = await importZip('Ice', z.toBuffer());
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const d = path.join(tmp, 'Ice');
  assert.ok(fs.existsSync(path.join(d, 'tez.tex')) && fs.existsSync(path.join(d, 'bolum', 'a.tex')));
  assert.ok(!fs.existsSync(path.join(d, '.latexmkrc')), 'latexmkrc atlanmalı');
  assert.strictEqual((await call('GET', '/api/projects/Ice/settings')).body.main, 'tez.tex');
  assert.strictEqual((await importZip('Ice', z.toBuffer())).status, 409);
  assert.strictEqual((await importZip('Bozuk', Buffer.from('zip degil'))).status, 400);
  assert.ok(!fs.existsSync(path.join(tmp, 'Bozuk')));
});

test('ZIP içe aktarma: gerçek zip-slip (../) girdisi dışarı yazamaz', async () => {
  const z = new AdmZip();
  z.addFile('zz/zz/evil.txt', Buffer.from('evil'));
  z.addFile('main.tex', Buffer.from('ok'));
  // adm-zip yazarken ../ temizlediği için dosya adı baytlarını eşit uzunlukta yamıyoruz
  const buf = z.toBuffer();
  const patched = Buffer.from(buf.toString('latin1').split('zz/zz/evil.txt').join('../../evil.txt'), 'latin1');
  assert.ok(new AdmZip(patched).getEntries().some((e) => e.entryName.startsWith('../')), 'test ZIP gerçekten ../ içermeli');
  const r = await importZip('Slip', patched);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(!fs.existsSync(path.join(tmp, 'evil.txt')) && !fs.existsSync(path.join(tmp, '..', 'evil.txt')), 'dışarı yazıldı!');
  assert.ok(!fs.existsSync(path.join(tmp, 'Slip', 'evil.txt')));
  assert.ok(fs.existsSync(path.join(tmp, 'Slip', 'main.tex')));
});

test('gövdesiz/başlıksız yükleme temiz hata verir (500 değil)', async () => {
  await mk('Yuk', 'bos');
  const r = await fetch(`${B}/api/projects/Yuk/upload?path=a.bib`, { method: 'POST', headers: { 'x-yerel': '1' }, body: new Blob(['x']) });
  assert.strictEqual(r.status, 400);
  const ok = await fetch(`${B}/api/projects/Yuk/upload?path=a.bib`, { method: 'POST', headers: { 'x-yerel': '1', 'content-type': 'application/octet-stream' }, body: '@book{a,}' });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual((await fetch(`${B}/api/import?name=Z`, { method: 'POST', headers: { 'x-yerel': '1' } })).status, 400);
});

// ---- Arama ve semboller ----
test('arama: düz, regex, büyük/küçük harf, hatalı regex', async () => {
  await mk('Ara', 'bos');
  await put('Ara', 'main.tex', 'Merhaba Dünya\nmerhaba tekrar\nx');
  await put('Ara', 'sub/b.tex', 'merhaba üçüncü');
  const s = (b) => call('POST', '/api/projects/Ara/search', b);
  assert.strictEqual((await s({ query: 'merhaba' })).body.length, 3);
  assert.strictEqual((await s({ query: 'merhaba', caseSensitive: true })).body.length, 2);
  assert.strictEqual((await s({ query: '^m.rhaba', regex: true })).body.length, 3);
  assert.strictEqual((await s({ query: '(', regex: true })).status, 400);
  assert.strictEqual((await s({ query: 'a.b' })).body.length, 0, 'düz aramada nokta joker olmamalı');
  const hit = (await s({ query: 'üçüncü' })).body[0];
  assert.deepStrictEqual([hit.file, hit.line], ['sub/b.tex', 1]);
});

test('semboller: label, bib girdileri, bibitem, görseller', async () => {
  await mk('Sem', 'bos');
  await put('Sem', 'main.tex', '\\section{A}\\label{sec:a}\n\\begin{thebibliography}{9}\n\\bibitem{kitap1} Yazar\n\\end{thebibliography}');
  await put('Sem', 'refs.bib', '@article{makale1,\n  title = {Bir Başlık},\n  author = {Ali Veli},\n  year = {2020}\n}\n@comment{atla}\n@book{kitap2, title={İkinci}, year=1999}\n');
  await put('Sem', 'img/x.png', 'png');
  const s = (await call('GET', '/api/projects/Sem/symbols')).body;
  assert.deepStrictEqual(s.labels.map((l) => l.key), ['sec:a']);
  assert.deepStrictEqual(s.cites.map((c) => c.key).sort(), ['kitap1', 'kitap2', 'makale1']);
  const m = s.cites.find((c) => c.key === 'makale1');
  assert.deepStrictEqual([m.title, m.author, m.year], ['Bir Başlık', 'Ali Veli', '2020']);
  assert.ok(s.images.includes('img/x.png') && s.files.includes('refs.bib'));
});

// ---- Git geçmişi ----
test('geçmiş: anlık görüntü, log, dosya, geri yükleme, etiket, ZIP', { skip: !hasGit }, async () => {
  await mk('Gec', 'bos');
  await put('Gec', 'main.tex', 'v1');
  const snap = async (m) => (await call('POST', '/api/projects/Gec/history/snapshot', { message: m })).body;
  const s1 = await snap('birinci');
  assert.strictEqual(s1.committed, true);
  assert.strictEqual((await snap('değişiklik yok')).committed, false);
  await put('Gec', 'main.tex', 'v2'); await put('Gec', 'ek.tex', 'ek');
  const s2 = await snap('ikinci');
  const log = (await call('GET', '/api/projects/Gec/history')).body;
  assert.deepStrictEqual(log.map((c) => c.message).slice(0, 2), ['ikinci', 'birinci']);
  assert.strictEqual(log[0].parent, log[1].hash);
  assert.strictEqual(log[1].parent, null);
  const files = (await call('GET', `/api/projects/Gec/history/commit?hash=${s2.hash}`)).body;
  assert.ok(files.every((f) => !f.path.startsWith('.yerel')), 'iç ayar dosyası listelenmemeli');
  assert.deepStrictEqual(files.map((f) => f.path).sort(), ['ek.tex', 'main.tex']);
  assert.strictEqual((await call('GET', `/api/projects/Gec/history/file?hash=${s1.hash}&path=main.tex`)).body.content, 'v1');
  assert.strictEqual((await call('GET', `/api/projects/Gec/history/file?hash=${s1.hash}&path=ek.tex`)).body.missing, true);
  assert.strictEqual((await call('GET', '/api/projects/Gec/history/file?hash=zzz&path=main.tex')).status, 500 - 100 || 400);
  // tek dosya geri yükle
  assert.strictEqual((await call('POST', '/api/projects/Gec/history/restore', { hash: s1.hash, path: 'main.tex' })).status, 200);
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'Gec', 'main.tex'), 'utf8'), 'v1');
  // proje geri yükle: sonradan eklenen dosya silinir
  await put('Gec', 'main.tex', 'v3');
  assert.strictEqual((await call('POST', '/api/projects/Gec/history/restore', { hash: s1.hash })).status, 200);
  assert.ok(!fs.existsSync(path.join(tmp, 'Gec', 'ek.tex')));
  assert.strictEqual(fs.readFileSync(path.join(tmp, 'Gec', 'main.tex'), 'utf8'), 'v1');
  // geri yükleme geri alınabilir: v3 bir commit'te duruyor
  const after = (await call('GET', '/api/projects/Gec/history')).body;
  const v3 = after.find((c) => /geri yüklemeden önce/i.test(c.message));
  assert.ok(v3, 'geri yüklemeden önce otomatik kayıt olmalı');
  assert.strictEqual((await call('GET', `/api/projects/Gec/history/file?hash=${v3.hash}&path=main.tex`)).body.content, 'v3');
  // etiket
  assert.strictEqual((await call('POST', '/api/projects/Gec/history/tag', { name: 'Birinci Taslak', message: 'x' })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/projects/Gec/history')).body[0].tags, ['Birinci_Taslak']);
  assert.strictEqual((await call('POST', '/api/projects/Gec/history/tag', { name: '../x' })).status, 400);
  // eski sürümü ZIP indir
  const z = await fetch(`${B}/api/projects/Gec/history/zip?hash=${s2.hash}`);
  assert.strictEqual(z.status, 200);
  const names = new AdmZip(Buffer.from(await z.arrayBuffer())).getEntries().map((e) => e.entryName).sort();
  assert.ok(names.includes('ek.tex') && names.includes('main.tex'), names.join());
  // .git API ile erişilemez
  assert.strictEqual((await call('GET', '/api/projects/Gec/file?path=.git/config')).status, 400);
});

test('geçmiş: yazma işlemlerinden sonra otomatik anlık görüntü', { skip: !hasGit }, async () => {
  await mk('Oto', 'bos');
  await put('Oto', 'main.tex', 'a');
  await new Promise((r) => setTimeout(r, 1500));
  const log = (await call('GET', '/api/projects/Oto/history')).body;
  assert.ok(log.length >= 1 && /otomatik/i.test(log[0].message), JSON.stringify(log));
});

// ---- Kelime sayısı, SVG, derleme dosyaları, SyncTeX, lint, değişiklik algılama ----
test('kelime sayısı', { skip: !hasTexcount }, async () => {
  await mk('Kel', 'bos');
  await put('Kel', 'main.tex', '\\documentclass{article}\n\\begin{document}\nbir iki üç dört beş\n\\end{document}\n');
  const r = (await call('GET', '/api/projects/Kel/wordcount')).body;
  assert.strictEqual(r.total, 5);
  assert.match(r.text, /Words in text: 5/);
});

test('SVG → PDF dönüşümü', { skip: !hasRsvg }, async () => {
  await mk('Svg', 'bos');
  await put('Svg', 'a.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>');
  const r = await call('POST', '/api/projects/Svg/convert-svg', { path: 'a.svg' });
  assert.deepStrictEqual(r.body, { ok: true, path: 'a.pdf' });
  assert.ok(fs.readFileSync(path.join(tmp, 'Svg', 'a.pdf')).slice(0, 4).toString() === '%PDF');
  assert.strictEqual((await call('POST', '/api/projects/Svg/convert-svg', { path: 'main.tex' })).status, 400);
  assert.strictEqual((await call('POST', '/api/projects/Svg/convert-svg', { path: '../x.svg' })).status, 400);
});

test('derleme dosyaları listelenir/indirilir, SyncTeX çalışır, dış değişiklik algılanır', { skip: !hasLatex }, async () => {
  await mk('Der', 'bos');
  await put('Der', 'main.tex', '\\documentclass{article}\n\\begin{document}\nMerhaba dünya\n\n\\input{alt/a}\n\\end{document}\n');
  await put('Der', 'alt/a.tex', 'Alt dosya metni\n');
  const c = await call('POST', '/api/projects/Der/compile', {});
  assert.strictEqual(c.body.ok, true, c.body.log);
  const bf = (await call('GET', '/api/projects/Der/buildfiles')).body.map((f) => f.name);
  assert.ok(bf.includes('main.pdf') && bf.includes('main.log'), bf.join());
  assert.strictEqual((await call('GET', '/api/projects/Der/buildfile?name=main.log')).status, 200);
  assert.strictEqual((await call('GET', '/api/projects/Der/buildfile?name=../main.tex')).status, 400);
  assert.strictEqual((await call('GET', '/api/projects/Der/buildfile?name=x.sh')).status, 400);
  if (hasSynctex) {
    const v = (await call('GET', '/api/projects/Der/synctex/view?file=alt/a.tex&line=1&col=1')).body;
    assert.strictEqual(v.found, true); assert.strictEqual(v.page, 1);
    const e = (await call('GET', `/api/projects/Der/synctex/edit?page=${v.page}&x=${v.x + 2}&y=${v.y}`)).body;
    assert.strictEqual(e.found, true);
    assert.strictEqual(e.file, 'alt/a.tex'); assert.strictEqual(e.line, 1);
    assert.strictEqual((await call('GET', '/api/projects/Der/synctex/view?file=main.tex&line=abc')).status, 500 - 100 || 400);
  }
  const s1 = (await call('GET', '/api/projects/Der/sync?path=main.tex')).body;
  await new Promise((r) => setTimeout(r, 30));
  fs.writeFileSync(path.join(tmp, 'Der', 'main.tex'), 'degisti');
  const s2 = (await call('GET', '/api/projects/Der/sync?path=main.tex')).body;
  assert.ok(s2.mtime > s1.mtime && s2.tree !== s1.tree);
  fs.writeFileSync(path.join(tmp, 'Der', 'yeni.tex'), 'x');
  assert.notStrictEqual((await call('GET', '/api/projects/Der/sync?path=main.tex')).body.tree, s2.tree);
  assert.strictEqual((await call('GET', '/api/projects/Der/sync?path=yok.tex')).body.mtime, null);
});

test('chktex lint', { skip: !hasChktex }, async () => {
  await mk('Lnt', 'bos');
  await put('Lnt', 'main.tex', '\\documentclass{article}\n\\begin{document}\nHello  world.. \\begin{itemize}\n\\end{document}\n');
  const r = (await call('GET', '/api/projects/Lnt/lint?path=main.tex')).body;
  assert.ok(r.issues.length >= 1, JSON.stringify(r));
  assert.ok(r.issues.every((i) => i.line >= 1 && i.message));
  assert.deepStrictEqual((await call('GET', '/api/projects/Lnt/lint?path=a.txt')).body, []);
});

test('log: uyarılar doğru dosyaya ve Türkçe ipucuyla gelir', { skip: !hasLatex }, async () => {
  await mk('Log', 'bos');
  await put('Log', 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\input{alt}\n\\end{document}\n');
  await put('Log', 'alt.tex', 'Metin \\ref{yok} ve \\undefinedx burada\n');
  const r = (await call('POST', '/api/projects/Log/compile', {})).body;
  const err = r.issues.find((i) => i.type === 'error');
  assert.deepStrictEqual([err.file, err.line], ['alt.tex', 1]);
  assert.match(err.hint, /Tanımsız komut/);
  const warn = r.issues.find((i) => i.type === 'warning' && /Reference/.test(i.message));
  assert.ok(warn, JSON.stringify(r.issues));
  assert.match(warn.hint, /Referans/);
});
