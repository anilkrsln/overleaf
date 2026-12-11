const express = require('express');
const { ZipArchive } = require('archiver');
const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'projects');
const BUILD = '.build';
const NAME_RE = /^[\p{L}\p{N}_\- ]{1,60}$/u;

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const fail = (res, code, msg) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => fail(res, 500, e.message));

// Proje klasörünü doğrular
function projDir(name) {
  if (!NAME_RE.test(name || '')) throw new Error('Geçersiz proje adı');
  return path.join(ROOT, name);
}
// Proje içindeki göreli yolu güvenli biçimde çözer (dışarı çıkışı engeller)
function safe(name, rel) {
  const base = projDir(name);
  const full = path.resolve(base, rel || '.');
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('Geçersiz yol');
  if (rel && rel.split('/').includes(BUILD)) throw new Error('Geçersiz yol');
  return full;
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

// ---- Projeler ----
app.get('/api/projects', wrap(async (req, res) => {
  const list = (await fs.readdir(ROOT, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  res.json(list);
}));

app.post('/api/projects', wrap(async (req, res) => {
  const dir = projDir(req.body.name);
  try { await fs.mkdir(dir); } catch { return fail(res, 409, 'Bu isimde proje var'); }
  await fs.writeFile(path.join(dir, 'main.tex'), TEMPLATE);
  res.json({ ok: true });
}));

app.delete('/api/projects/:p', wrap(async (req, res) => {
  await fs.rm(projDir(req.params.p), { recursive: true, force: true });
  res.json({ ok: true });
}));

// ---- Dosyalar ----
app.get('/api/projects/:p/tree', wrap(async (req, res) => res.json(await tree(projDir(req.params.p)))));

app.get('/api/projects/:p/file', wrap(async (req, res) => {
  const f = safe(req.params.p, req.query.path);
  const buf = await fs.readFile(f);
  if (buf.includes(0)) return res.json({ binary: true });
  res.json({ content: buf.toString('utf8') });
}));

app.get('/api/projects/:p/raw', wrap(async (req, res) => res.sendFile(safe(req.params.p, req.query.path))));

app.put('/api/projects/:p/file', wrap(async (req, res) => {
  const f = safe(req.params.p, req.query.path);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, req.body.content ?? '');
  res.json({ ok: true });
}));

// İkili dosya yükleme (resim vb.)
app.post('/api/projects/:p/upload', express.raw({ type: '*/*', limit: '100mb' }), wrap(async (req, res) => {
  const f = safe(req.params.p, req.query.path);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, req.body);
  res.json({ ok: true });
}));

app.post('/api/projects/:p/mkdir', wrap(async (req, res) => {
  await fs.mkdir(safe(req.params.p, req.body.path), { recursive: true });
  res.json({ ok: true });
}));

app.post('/api/projects/:p/rename', wrap(async (req, res) => {
  await fs.rename(safe(req.params.p, req.body.from), safe(req.params.p, req.body.to));
  res.json({ ok: true });
}));

app.delete('/api/projects/:p/file', wrap(async (req, res) => {
  await fs.rm(safe(req.params.p, req.query.path), { recursive: true, force: true });
  res.json({ ok: true });
}));

// ---- Derleme ----
const ENGINES = { pdflatex: '-pdf', xelatex: '-xelatex', lualatex: '-lualatex' };

function parseLog(log) {
  const issues = [];
  const lines = log.split('\n');
  for (let i = 0; i < lines.length; i++) {
    let m = lines[i].match(/^(.+?):(\d+): (.*)$/);
    if (m) { issues.push({ type: 'error', file: m[1].replace(/^\.\//, ''), line: +m[2], message: m[3] }); continue; }
    m = lines[i].match(/^! (.*)$/);
    if (m && !/^==> Fatal error/.test(m[1])) issues.push({ type: 'error', message: m[1] });
    m = lines[i].match(/^(?:LaTeX|Package \S+) Warning: (.*?)(?: on input line (\d+))?\.?$/);
    if (m) issues.push({ type: 'warning', line: m[2] ? +m[2] : undefined, message: m[1] });
  }
  const seen = new Set();
  return issues.filter((i) => { const k = JSON.stringify(i); return seen.has(k) ? false : (seen.add(k), true); });
}

const locks = new Map();
const withLock = (key, fn) => {
  const run = (locks.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  locks.set(key, run);
  run.finally(() => { if (locks.get(key) === run) locks.delete(key); }).catch(() => {});
  return run;
};

app.post('/api/projects/:p/compile', wrap(async (req, res) => {
  const dir = projDir(req.params.p);
  const main = req.body.main || 'main.tex';
  const engine = ENGINES[req.body.engine] || '-pdf';
  if (!/^[^-\0][^\0]*\.tex$/i.test(main)) return fail(res, 400, 'Ana dosya geçerli bir .tex yolu olmalı');
  safe(req.params.p, main);
  if (!(await fs.stat(safe(req.params.p, main)).then((s) => s.isFile(), () => false))) return fail(res, 404, `Ana dosya bulunamadı: ${main}`);
  await fs.mkdir(path.join(dir, BUILD), { recursive: true });
  const args = [engine, '-f', '-interaction=nonstopmode', '-file-line-error', '-no-shell-escape',
    `-outdir=${BUILD}`, main];
  const { err, log } = await withLock(req.params.p, () => new Promise((resolve) =>
    execFile('latexmk', args, { cwd: dir, timeout: 120000, killSignal: 'SIGKILL', maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, max_print_line: '10000', error_line: '254', half_error_line: '238' } },
      (err, stdout, stderr) => resolve({ err, log: stdout + stderr }))));
  {
    if (err && err.code === 'ENOENT') return res.json({ ok: false, log: 'latexmk bulunamadı. LaTeX kurulu değil: sudo pacman -S texlive-meta texlive-langeuropean biber', issues: [] });
    if (err && err.killed) return res.json({ ok: false, log: log + '\n\nZaman aşımı: derleme 120 sn içinde bitmedi.', issues: [{ type: 'error', message: 'Derleme zaman aşımına uğradı (120 sn)' }] });
    // Başarısız derlemede latexmk durumunu sil: kaynak değişmese de sonraki derleme logu yeniden üretsin
    if (err) await fs.rm(path.join(dir, BUILD, path.basename(main).replace(/\.tex$/i, '') + '.fdb_latexmk'), { force: true });
    const pdf = path.join(dir, BUILD, main.replace(/\.tex$/i, '') + '.pdf');
    const exists = await fs.stat(pdf).then(() => true, () => false);
    res.json({ ok: !err && exists, log, issues: parseLog(log), pdf: exists ? `/api/projects/${encodeURIComponent(req.params.p)}/pdf?main=${encodeURIComponent(main)}&t=${Date.now()}` : null });
  }
}));

app.get('/api/projects/:p/pdf', wrap(async (req, res) => {
  const main = (req.query.main || 'main.tex').replace(/\.tex$/i, '');
  const f = path.join(projDir(req.params.p), BUILD, path.basename(main) + '.pdf');
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${path.basename(main)}.pdf"`);
  res.sendFile(f, { dotfiles: 'allow' });
}));

app.get('/api/projects/:p/zip', wrap(async (req, res) => {
  const dir = projDir(req.params.p);
  res.attachment(`${req.params.p}.zip`);
  const zip = new ZipArchive();
  zip.pipe(res);
  zip.glob('**/*', { cwd: dir, ignore: [`${BUILD}/**`] });
  await zip.finalize();
}));

fs.mkdir(ROOT, { recursive: true }).then(() =>
  app.listen(PORT, '127.0.0.1', () => console.log(`Yerel Overleaf: http://localhost:${PORT}`)));
