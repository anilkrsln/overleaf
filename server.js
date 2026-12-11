const express = require('express');
const { ZipArchive } = require('archiver');
const fs = require('fs/promises');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const HAS_BWRAP = !spawnSync('bwrap', ['--version']).error;
const { parseLog } = require('./lib/logparse');
const { BUILD, META, MAIN_RE, projectDir, safePath } = require('./lib/paths');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = process.env.PROJECTS_DIR || path.join(__dirname, 'projects');

const app = express();
app.disable('x-powered-by');

const fail = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => fail(res, /Geçersiz/.test(e.message) ? 400 : e.code === 'ENOENT' ? 404 : 500, e.message));
const exists = (p) => fs.stat(p).then(() => true, () => false);

// ---------- Güvenlik ----------
// Yalnızca yerel adresten gelen isteklere izin ver (DNS rebinding koruması). HOST değiştirilirse atlanır.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean)]);
app.use((req, res, next) => {
  const hostname = (req.headers.host || '').replace(/:\d+$/, '');
  if (['127.0.0.1', 'localhost', '::1'].includes(HOST) && !LOCAL_HOSTS.has(hostname)) return fail(res, 403, 'Geçersiz Host başlığı');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    // CSRF: başka bir sitenin formu/fetch'i buraya yazamaz. Özel başlık ön kontrol (preflight) zorunlu kılar, CORS izni yok.
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return fail(res, 403, 'Geçersiz Origin');
    if (req.headers['x-yerel'] !== '1') return fail(res, 403, 'Eksik istek başlığı');
  }
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Proje yardımcıları ----------
const DEFAULT_SETTINGS = { main: 'main.tex', engine: 'pdflatex', timeout: 120, haltOnError: false, draft: false, archived: false, spell: 'off', sandbox: false };
const ENGINES = { pdflatex: '-pdf', xelatex: '-xelatex', lualatex: '-lualatex' };

async function readSettings(dir) {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(await fs.readFile(path.join(dir, META), 'utf8')) }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}
function cleanSettings(s) {
  const out = {};
  if (s.main !== undefined) { if (typeof s.main !== 'string' || !MAIN_RE.test(s.main)) throw new Error('Geçersiz ana dosya'); out.main = s.main; }
  if (s.engine !== undefined) { if (!ENGINES[s.engine]) throw new Error('Geçersiz derleyici'); out.engine = s.engine; }
  if (s.timeout !== undefined) { const t = Number(s.timeout); if (!(t >= 10 && t <= 900)) throw new Error('Geçersiz zaman aşımı (10-900 sn)'); out.timeout = t; }
  if (s.haltOnError !== undefined) out.haltOnError = !!s.haltOnError;
  if (s.draft !== undefined) out.draft = !!s.draft;
  if (s.archived !== undefined) out.archived = !!s.archived;
  if (s.sandbox !== undefined) out.sandbox = !!s.sandbox;
  if (s.spell !== undefined) { if (!['off', 'tr', 'en'].includes(s.spell)) throw new Error('Geçersiz yazım denetimi dili'); out.spell = s.spell; }
  return out;
}

async function tree(dir, rel = '') {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
  for (const e of entries) {
    if (e.name === BUILD || e.name.startsWith('.')) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push({ name: e.name, path: p, dir: true, children: await tree(path.join(dir, e.name), p) });
    else out.push({ name: e.name, path: p, dir: false });
  }
  return out;
}

const TEMPLATE = `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[turkish]{babel}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}

\\title{Başlık}
\\author{Yazar}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Giriş}
Merhaba dünya! Denklem: $E = mc^2$

\\begin{equation}
  \\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}

\\end{document}
`;

const locks = new Map();
const withLock = (key, fn) => {
  const run = (locks.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  locks.set(key, run);
  run.finally(() => { if (locks.get(key) === run) locks.delete(key); }).catch(() => {});
  return run;
};

// /api/projects/:p/... isteklerinde proje klasörünü çöz
app.use('/api/projects/:p', (req, res, next) => {
  try { req.dir = projectDir(ROOT, req.params.p); } catch (e) { return fail(res, 400, e.message); }
  req.safe = (rel) => safePath(req.dir, rel);
  next();
});

require('./lib/features')(app, { ROOT, wrap, fail, readSettings, withLock });

// ---------- Projeler ----------
app.get('/api/projects', wrap(async (req, res) => {
  const list = (await fs.readdir(ROOT, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'tr'));
  if (req.query.details !== '1') return res.json(list);
  res.json(await Promise.all(list.map(async (name) => ({
    name, archived: (await readSettings(path.join(ROOT, name))).archived,
    mtime: (await fs.stat(path.join(ROOT, name))).mtimeMs,
  }))));
}));

const TPL_DIR = path.join(__dirname, 'templates');
app.get('/api/templates', wrap(async (req, res) => {
  const out = [];
  for (const e of await fs.readdir(TPL_DIR, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    try { out.push({ id: e.name, ...JSON.parse(await fs.readFile(path.join(TPL_DIR, e.name, 'template.json'), 'utf8')) }); } catch { /* bozuk şablon */ }
  }
  res.json(out.sort((a, b) => a.name.localeCompare(b.name, 'tr')));
}));

app.post('/api/projects', wrap(async (req, res) => {
  const dir = projectDir(ROOT, req.body?.name);
  const tpl = req.body?.template;
  if (tpl !== undefined && !/^[a-z0-9-]+$/.test(tpl)) return fail(res, 400, 'Geçersiz şablon');
  try { await fs.mkdir(dir); } catch { return fail(res, 409, 'Bu isimde proje var'); }
  if (tpl && tpl !== 'bos') {
    const src = path.join(TPL_DIR, tpl);
    if (!(await exists(src))) { await fs.rm(dir, { recursive: true }); return fail(res, 404, 'Şablon bulunamadı'); }
    await fs.cp(src, dir, { recursive: true, filter: (f) => path.basename(f) !== 'template.json' });
  } else await fs.writeFile(path.join(dir, 'main.tex'), tpl === 'bos' ? '' : TEMPLATE);
  res.json({ ok: true });
}));

// Yeniden adlandır / kopyala
app.post('/api/projects/:p/rename-project', wrap(async (req, res) => {
  const to = projectDir(ROOT, req.body?.name);
  if (await exists(to)) return fail(res, 409, 'Bu isimde proje var');
  await fs.rename(req.dir, to);
  res.json({ ok: true });
}));
app.post('/api/projects/:p/duplicate', wrap(async (req, res) => {
  const to = projectDir(ROOT, req.body?.name);
  if (await exists(to)) return fail(res, 409, 'Bu isimde proje var');
  await fs.cp(req.dir, to, { recursive: true, filter: (f) => path.basename(f) !== BUILD });
  res.json({ ok: true });
}));

// ZIP'ten proje oluştur (zip-slip, simge bağlantı ve boyut sınırları uygulanır)
app.post('/api/import', express.raw({ type: '*/*', limit: '200mb' }), wrap(async (req, res) => {
  const AdmZip = require('adm-zip');
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'ZIP gövdesi eksik');
  const dir = projectDir(ROOT, String(req.query.name || ''));
  if (await exists(dir)) return fail(res, 409, 'Bu isimde proje var');
  let zip;
  try { zip = new AdmZip(req.body); } catch { return fail(res, 400, 'Geçerli bir ZIP dosyası değil'); }
  const entries = zip.getEntries().filter((e) => !e.isDirectory && !/(^|\/)(__MACOSX|\.DS_Store|\.git|\.build)(\/|$)/.test(e.entryName));
  if (entries.length > 10000 || entries.reduce((n, e) => n + e.header.size, 0) > 500e6) return fail(res, 400, 'ZIP çok büyük');
  const names = entries.map((e) => e.entryName.replace(/\\/g, '/'));
  const top = names[0]?.split('/')[0];
  const strip = names.length > 0 && names.every((n) => n.includes('/') && n.split('/')[0] === top) ? top + '/' : '';
  await fs.mkdir(dir);
  let wrote = 0;
  try {
    for (const [i, e] of entries.entries()) {
      const rel = names[i].slice(strip.length);
      let target;
      try { target = safePath(dir, rel); } catch { continue; }   // ../, latexmkrc vb. sessizce atlanır
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, e.getData());
      wrote++;
    }
    if (!wrote) throw new Error('ZIP içinde kullanılabilir dosya yok');
    // Ana dosyayı bul: main.tex yoksa \documentclass içeren ilk .tex
    if (!(await exists(path.join(dir, 'main.tex')))) {
      for await (const f of (async function* w(d, rel = '') { for (const e of await fs.readdir(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const p = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) yield* w(path.join(d, e.name), p); else if (/\.tex$/i.test(e.name)) yield p; } })(dir)) {
        if ((await fs.readFile(path.join(dir, f), 'utf8')).includes('\\documentclass')) { await fs.writeFile(path.join(dir, META), JSON.stringify({ main: f }, null, 2)); break; }
      }
    }
    // Yabancı ZIP'ler: bubblewrap varsa güvenli modda derle
    if (HAS_BWRAP) await fs.writeFile(path.join(dir, META), JSON.stringify({ ...(await readSettings(dir)), sandbox: true }, null, 2));
  } catch (e) { await fs.rm(dir, { recursive: true, force: true }); throw e; }
  res.json({ ok: true, files: wrote });
}));

// Silinen projeler .cop klasörüne taşınır ve geri alınabilir
const TRASH = path.join(ROOT, '.cop');
const TRASH_ID = /^[^/\\]+__\d+$/;
app.delete('/api/projects/:p', wrap(async (req, res) => {
  await fs.mkdir(TRASH, { recursive: true });
  await fs.rename(req.dir, path.join(TRASH, `${req.params.p}__${Date.now()}`));
  res.json({ ok: true });
}));
app.get('/api/trash', wrap(async (req, res) => {
  const list = (await fs.readdir(TRASH, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && TRASH_ID.test(e.name))
    .map((e) => { const i = e.name.lastIndexOf('__'); return { id: e.name, name: e.name.slice(0, i), time: +e.name.slice(i + 2) }; });
  res.json(list.sort((a, b) => b.time - a.time));
}));
app.post('/api/trash/:id/restore', wrap(async (req, res) => {
  if (!TRASH_ID.test(req.params.id) || req.params.id.includes('..')) return fail(res, 400, 'Geçersiz kayıt');
  const base = req.params.id.slice(0, req.params.id.lastIndexOf('__'));
  const from = path.join(TRASH, req.params.id);
  if (!(await exists(from))) return fail(res, 404, 'Kayıt bulunamadı');
  const to = projectDir(ROOT, req.body?.name || base);
  if (await exists(to)) return fail(res, 409, 'Bu isimde proje var');
  await fs.rename(from, to);
  res.json({ ok: true, name: path.basename(to) });
}));
app.delete('/api/trash/:id', wrap(async (req, res) => {
  if (!TRASH_ID.test(req.params.id) || req.params.id.includes('..')) return fail(res, 400, 'Geçersiz kayıt');
  await fs.rm(path.join(TRASH, req.params.id), { recursive: true, force: true });
  res.json({ ok: true });
}));
app.delete('/api/trash', wrap(async (req, res) => {
  await fs.rm(TRASH, { recursive: true, force: true });
  res.json({ ok: true });
}));

app.get('/api/projects/:p/settings', wrap(async (req, res) => res.json(await readSettings(req.dir))));
app.put('/api/projects/:p/settings', wrap(async (req, res) => {
  const next = { ...(await readSettings(req.dir)), ...cleanSettings(req.body ?? {}) };
  await fs.writeFile(path.join(req.dir, META), JSON.stringify(next, null, 2));
  res.json(next);
}));

// ---------- Dosyalar ----------
app.get('/api/projects/:p/tree', wrap(async (req, res) => res.json(await tree(req.dir))));

app.get('/api/projects/:p/file', wrap(async (req, res) => {
  const buf = await fs.readFile(req.safe(req.query.path));
  if (buf.includes(0)) return res.json({ binary: true });
  res.json({ content: buf.toString('utf8') });
}));

app.get('/api/projects/:p/raw', wrap(async (req, res) => res.sendFile(req.safe(req.query.path))));

app.put('/api/projects/:p/file', wrap(async (req, res) => {
  const f = req.safe(req.query.path);
  if (req.query.create === '1' && await exists(f)) return fail(res, 409, 'Bu dosya zaten var', { exists: true });
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, req.body?.content ?? '');
  res.json({ ok: true, mtime: (await fs.stat(f)).mtimeMs });
}));

// İkili dosya yükleme (resim vb.). Var olan dosyanın üzerine yazmak için ?overwrite=1 gerekir.
app.post('/api/projects/:p/upload', express.raw({ type: '*/*', limit: '100mb' }), wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) return fail(res, 400, 'Dosya gövdesi eksik');
  const f = req.safe(req.query.path);
  if (req.query.overwrite !== '1' && await exists(f)) return fail(res, 409, 'Bu dosya zaten var', { exists: true });
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, req.body);
  res.json({ ok: true });
}));

app.post('/api/projects/:p/mkdir', wrap(async (req, res) => {
  await fs.mkdir(req.safe(req.body?.path), { recursive: true });
  res.json({ ok: true });
}));

app.post('/api/projects/:p/rename', wrap(async (req, res) => {
  const from = req.safe(req.body?.from), to = req.safe(req.body?.to);
  if (await exists(to)) return fail(res, 409, 'Hedef zaten var', { exists: true });
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(from, to);
  res.json({ ok: true });
}));

app.delete('/api/projects/:p/file', wrap(async (req, res) => {
  await fs.rm(req.safe(req.query.path), { recursive: true, force: true });
  res.json({ ok: true });
}));

// ---------- Derleme ----------
// \include{bolum/x} gibi alt klasörlerdeki .aux dosyaları için .build altında aynı klasör yapısı gerekir
async function mirrorDirs(src, out, rel = '') {
  for (const e of await fs.readdir(path.join(src, rel), { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    await fs.mkdir(path.join(out, r), { recursive: true });
    await mirrorDirs(src, out, r);
  }
}

const running = new Map(); // proje -> çalışan derleme
function killTree(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* bitmiş */ } }
}

// Güvenli mod: bubblewrap ile ağ yok, dosya sistemi salt okunur, yalnızca proje klasörü yazılabilir
const sandboxArgs = (dir) => [
  // Yalnızca sistem dizinleri salt okunur bağlanır; ev dizini, diğer projeler ve kişisel dosyalar görünmez
  ...['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/opt', '/var/lib/texmf', '/var/lib/fonts', '/var/cache/fontconfig'].flatMap((d) => ['--ro-bind-try', d, d]),
  '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--bind', dir, dir,
  '--unshare-net', '--unshare-pid', '--unshare-ipc', '--die-with-parent', '--chdir', dir,
  '--setenv', 'HOME', '/tmp', '--setenv', 'openout_any', 'p',
];

function runLatexmk(key, dir, args, timeoutMs, sandbox = false) {
  return new Promise((resolve) => {
    let out = '', done = false, timedOut = false, stopped = false;
    const env = { ...process.env, max_print_line: '10000', error_line: '254', half_error_line: '238' };
    const child = sandbox
      ? spawn('bwrap', [...sandboxArgs(dir), 'latexmk', ...args], { cwd: dir, detached: true, env })
      : spawn('latexmk', args, { cwd: dir, detached: process.platform !== 'win32', env });
    running.set(key, { child, stop() { stopped = true; killTree(child); } });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    const add = (d) => { if (out.length < 20e6) out += d; };
    const finish = (err) => {
      if (done) return; done = true; clearTimeout(timer);
      if (running.get(key)?.child === child) running.delete(key);
      resolve({ err, log: out, timedOut, stopped });
    };
    child.stdout.on('data', add); child.stderr.on('data', add);
    child.on('error', (e) => finish(e));
    child.on('close', (code) => finish(code === 0 ? null : Object.assign(new Error('çıkış kodu ' + code), { code })));
  });
}

app.post('/api/projects/:p/compile', wrap(async (req, res) => {
  const cfg = { ...(await readSettings(req.dir)), ...cleanSettings(req.body ?? {}) };
  const { main } = cfg;
  const mainFile = req.safe(main);
  if (!(await fs.stat(mainFile).then((s) => s.isFile(), () => false))) return fail(res, 404, `Ana dosya bulunamadı: ${main}`);
  await fs.mkdir(path.join(req.dir, BUILD), { recursive: true });
  await mirrorDirs(req.dir, path.join(req.dir, BUILD));
  const args = [ENGINES[cfg.engine], '-norc', '-f', '-interaction=nonstopmode', '-file-line-error', '-no-shell-escape', '-synctex=1'];
  if (cfg.haltOnError) args.push('-halt-on-error');
  if (cfg.draft) args.push('-usepretex=\\PassOptionsToPackage{draft}{graphicx}');
  args.push(`-outdir=${BUILD}`, main);

  const { err, log, timedOut, stopped } = await withLock(req.params.p, () => runLatexmk(req.params.p, req.dir, args, cfg.timeout * 1000, cfg.sandbox));
  if (err && err.code === 'ENOENT' && cfg.sandbox) return res.json({ ok: false, log: 'Güvenli mod için bubblewrap (bwrap) gerekli, kurulu değil. Ayarlardan güvenli modu kapatın ya da bubblewrap kurun.', issues: [] });
  if (err && err.code === 'ENOENT') return res.json({ ok: false, log: 'latexmk bulunamadı. LaTeX kurulu değil. Arch için: sudo pacman -S texlive-meta texlive-langeuropean biber', issues: [] });
  if (stopped) return res.json({ ok: false, stopped: true, log, issues: [] });
  if (timedOut) return res.json({ ok: false, log: `${log}\n\nZaman aşımı: derleme ${cfg.timeout} sn içinde bitmedi.`, issues: [{ type: 'error', message: `Derleme zaman aşımına uğradı (${cfg.timeout} sn)` }] });
  const base = path.basename(main).replace(/\.tex$/i, '');
  // Başarısız derlemede latexmk durumunu sil: kaynak değişmese de sonraki derleme logu yeniden üretsin
  if (err) await fs.rm(path.join(req.dir, BUILD, base + '.fdb_latexmk'), { force: true });
  const hasPdf = await exists(path.join(req.dir, BUILD, base + '.pdf'));
  res.json({
    ok: !err && hasPdf, log, issues: parseLog(log),
    pdf: hasPdf ? `/api/projects/${encodeURIComponent(req.params.p)}/pdf?main=${encodeURIComponent(main)}&t=${Date.now()}` : null,
  });
}));

app.post('/api/projects/:p/compile/stop', wrap(async (req, res) => {
  const r = running.get(req.params.p);
  if (r) r.stop();
  res.json({ ok: true, wasRunning: !!r });
}));

app.post('/api/projects/:p/clean', wrap(async (req, res) => {
  await withLock(req.params.p, () => fs.rm(path.join(req.dir, BUILD), { recursive: true, force: true }));
  res.json({ ok: true });
}));

app.get('/api/projects/:p/pdf', wrap(async (req, res) => {
  const base = path.basename(String(req.query.main || 'main.tex')).replace(/\.tex$/i, '');
  if (req.query.download) res.attachment(base + '.pdf');
  res.sendFile(path.join(req.dir, BUILD, base + '.pdf'), { dotfiles: 'allow' });
}));

app.get('/api/projects/:p/zip', wrap(async (req, res) => {
  res.attachment(`${req.params.p}.zip`);
  const zip = new ZipArchive();
  zip.pipe(res);
  zip.glob('**/*', { cwd: req.dir, ignore: [`${BUILD}/**`, META] });
  await zip.finalize();
}));

fs.mkdir(ROOT, { recursive: true }).then(() =>
  app.listen(PORT, HOST, () => console.log(`Yerel Overleaf: http://localhost:${PORT}`)));
