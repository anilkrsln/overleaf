// Ek sunucu özellikleri: git geçmişi, SyncTeX, arama, semboller, kelime sayısı, SVG, derleme dosyaları, lint, değişiklik algılama.
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const dns = require('dns/promises');
const { BUILD, META } = require('./paths');
const { isPrivateIp } = require('./netguard');
const { parseLog } = require('./logparse');

const run = (cmd, args, opts = {}) => new Promise((resolve) => {
  execFile(cmd, args, { maxBuffer: 50 * 1024 * 1024, timeout: 60000, encoding: 'utf8', ...opts }, (error, stdout, stderr) =>
    resolve({ error, stdout: stdout || '', stderr: stderr || '', code: error ? (error.code ?? 1) : 0 }));
});
const exists = (p) => fs.stat(p).then(() => true, () => false);

// Projedeki dosyaları (nokta ile başlayanlar ve .build hariç) dolaşır
async function* walk(dir, rel = '') {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === BUILD) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(path.join(dir, e.name), p);
    else yield p;
  }
}
const TEXTY = /\.(tex|bib|sty|cls|bst|txt|md|csv|cfg|def|ltx|bbx|cbx|dtx|ins|lbx|json|tikz)$/i;
const IMAGE = /\.(png|jpe?g|gif|svg|webp|pdf|eps)$/i;

module.exports = function install(app, { ROOT, wrap, fail, readSettings, withLock }) {
  // ======== Git geçmişi ========
  const git = (dir, args, opts) => run('git', ['-c', 'user.name=Yerel Overleaf', '-c', 'user.email=yerel@localhost',
    '-c', 'core.quotepath=off', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, ...opts });

  async function ensureRepo(dir) {
    if (await exists(path.join(dir, '.git'))) return;
    const r = await git(dir, ['init', '-q', '-b', 'main']);
    if (r.error) throw Object.assign(new Error(r.error.code === 'ENOENT' ? 'git bulunamadı' : r.stderr), { code: r.error.code });
    await fs.writeFile(path.join(dir, '.gitignore'), '.build/\n');
  }
  async function snapshot(dir, message) {
    await ensureRepo(dir);
    await git(dir, ['add', '-A']);
    if (!(await git(dir, ['status', '--porcelain'])).stdout.trim()) return null;
    const c = await git(dir, ['commit', '-q', '-m', message, '--no-gpg-sign']);
    if (c.error) throw new Error(c.stderr || c.error.message);
    return (await git(dir, ['rev-parse', '--short', 'HEAD'])).stdout.trim();
  }
  const HASH = /^[0-9a-f]{7,40}$/;
  const checkHash = (h) => { if (!HASH.test(String(h))) throw new Error('Geçersiz sürüm'); return h; };

  // Otomatik anlık görüntü: yazma işlemlerinden 45 sn sonra (derleme/geçmiş istekleri hariç)
  const timers = new Map();
  const AUTO_MS = Number(process.env.AUTO_SNAPSHOT_MS) || 45000;
  app.use('/api/projects/:p', (req, res, next) => {
    const writes = ['PUT', 'POST', 'DELETE'].includes(req.method);
    const skip = /^\/(compile|clean|history|settings|convert-svg|duplicate|rename-project)/.test(req.path) || (req.method === 'DELETE' && req.path === '/');
    if (writes && !skip) {
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        clearTimeout(timers.get(req.dir));
        const t = setTimeout(() => withLock('git:' + req.dir, () => snapshot(req.dir, 'Otomatik kayıt')).catch(() => {}), AUTO_MS);
        t.unref(); timers.set(req.dir, t);
      });
    }
    next();
  });

  app.post('/api/projects/:p/history/snapshot', wrap(async (req, res) => {
    const h = await withLock('git:' + req.dir, () => snapshot(req.dir, String(req.body?.message || 'Elle kaydedilen sürüm').slice(0, 200)));
    res.json({ ok: true, committed: !!h, hash: h });
  }));

  app.get('/api/projects/:p/history', wrap(async (req, res) => {
    if (!(await exists(path.join(req.dir, '.git')))) return res.json([]);
    const r = await git(req.dir, ['log', '-n', '300', '--pretty=format:%h%x1f%ct%x1f%s%x1f%D%x1f%p%x1e']);
    const list = r.stdout.split('\x1e').map((s) => s.trim()).filter(Boolean).map((s) => {
      const [hash, ct, message, refs, parents] = s.split('\x1f');
      return { hash, parent: (parents || '').split(' ')[0] || null, time: +ct * 1000, message, tags: (refs || '').split(', ').filter((x) => x.startsWith('tag: ')).map((x) => x.slice(5)) };
    });
    res.json(list);
  }));

  app.get('/api/projects/:p/history/commit', wrap(async (req, res) => {
    const h = checkHash(req.query.hash);
    const r = await git(req.dir, ['show', '--name-status', '--format=', '-M', h]);
    const visible = (p) => { try { req.safe(p); return true; } catch { return false; } };   // .yerel.json gibi iç dosyalar listelenmez
    res.json(r.stdout.split('\n').filter(Boolean).map((l) => { const [status, ...p] = l.split('\t'); return { status: status[0], path: p[p.length - 1], from: p.length > 1 ? p[0] : undefined }; }).filter((f) => visible(f.path)));
  }));

  app.get('/api/projects/:p/history/files', wrap(async (req, res) => {
    const r = await git(req.dir, ['ls-tree', '-r', '--name-only', checkHash(req.query.hash)]);
    res.json(r.stdout.split('\n').filter(Boolean));
  }));

  app.get('/api/projects/:p/history/file', wrap(async (req, res) => {
    req.safe(req.query.path);
    const r = await git(req.dir, ['show', `${checkHash(req.query.hash)}:${req.query.path}`], { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024 });
    if (r.error) return res.json({ missing: true });
    if (r.stdout.includes(0)) return res.json({ binary: true });
    res.json({ content: r.stdout.toString('utf8') });
  }));

  app.post('/api/projects/:p/history/restore', wrap(async (req, res) => {
    const h = checkHash(req.body?.hash);
    await withLock('git:' + req.dir, async () => {
      await snapshot(req.dir, 'Geri yüklemeden önce otomatik kayıt');
      if (req.body.path) {
        const target = req.safe(req.body.path);
        const r = await git(req.dir, ['show', `${h}:${req.body.path}`], { encoding: 'buffer', maxBuffer: 100 * 1024 * 1024 });
        if (r.error) throw new Error('Dosya bu sürümde yok');
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, r.stdout);
        await snapshot(req.dir, `${req.body.path} dosyası ${h} sürümünden geri yüklendi`);
      } else {
        const keep = new Set((await git(req.dir, ['ls-tree', '-r', '--name-only', h])).stdout.split('\n').filter(Boolean));
        for (const f of (await git(req.dir, ['ls-files'])).stdout.split('\n').filter(Boolean)) if (!keep.has(f)) await fs.rm(path.join(req.dir, f), { force: true });
        const c = await git(req.dir, ['checkout', h, '--', '.']);
        if (c.error) throw new Error(c.stderr);
        await snapshot(req.dir, `Proje ${h} sürümüne geri yüklendi`);
      }
    });
    res.json({ ok: true });
  }));

  app.post('/api/projects/:p/history/tag', wrap(async (req, res) => {
    const name = String(req.body?.name || '').trim().replace(/\s+/g, '_');
    if (!/^[\p{L}\p{N}_\-.]{1,60}$/u.test(name)) return fail(res, 400, 'Geçersiz etiket adı');
    await withLock('git:' + req.dir, async () => {
      await snapshot(req.dir, `Etiket: ${name}`);
      const r = await git(req.dir, ['tag', '-f', '-a', '-m', String(req.body?.message || name).slice(0, 200), name, 'HEAD']);
      if (r.error) throw new Error(r.stderr);
    });
    res.json({ ok: true });
  }));

  app.get('/api/projects/:p/history/zip', wrap(async (req, res) => {
    const h = checkHash(req.query.hash);
    res.attachment(`${req.params.p}-${h}.zip`);
    const child = spawn('git', ['archive', '--format=zip', h], { cwd: req.dir });
    child.stdout.pipe(res);
    child.on('error', () => res.end());
  }));

  // ======== Arama ========
  app.post('/api/projects/:p/search', wrap(async (req, res) => {
    const { query, regex, caseSensitive } = req.body ?? {};
    if (typeof query !== 'string' || !query) return res.json([]);
    let re;
    try { re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? '' : 'i'); }
    catch { return fail(res, 400, 'Geçersiz düzenli ifade'); }
    const out = [];
    for await (const rel of walk(req.dir)) {
      if (!TEXTY.test(rel)) continue;
      const st = await fs.stat(path.join(req.dir, rel));
      if (st.size > 2e6) continue;
      const lines = (await fs.readFile(path.join(req.dir, rel), 'utf8')).split('\n');
      for (let i = 0; i < lines.length && out.length < 500; i++) {
        const m = re.exec(lines[i]);
        if (m) out.push({ file: rel, line: i + 1, col: m.index, text: lines[i].slice(0, 300) });
      }
      if (out.length >= 500) break;
    }
    res.json(out);
  }));

  // ======== Semboller (tamamlama için) ========
  app.get('/api/projects/:p/symbols', wrap(async (req, res) => {
    const labels = [], cites = [], files = [], images = [];
    for await (const rel of walk(req.dir)) {
      files.push(rel);
      if (IMAGE.test(rel)) images.push(rel);
      if (/\.tex$/i.test(rel)) {
        (await fs.readFile(path.join(req.dir, rel), 'utf8')).split('\n').forEach((l, i) => {
          for (const m of l.matchAll(/\\label\{([^}]+)\}/g)) labels.push({ key: m[1], file: rel, line: i + 1, context: l.trim().slice(0, 80) });
          for (const m of l.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g)) cites.push({ key: m[1], title: l.trim().slice(0, 80), file: rel, line: i + 1 });
        });
      } else if (/\.bib$/i.test(rel)) {
        const txt = await fs.readFile(path.join(req.dir, rel), 'utf8');
        for (const block of txt.split(/^(?=@)/m)) {
          const m = block.match(/^@(\w+)\s*\{\s*([^,\s]+)\s*,/);
          if (!m || /^(comment|string|preamble)$/i.test(m[1])) continue;
          const f = (k) => block.match(new RegExp(`\\b${k}\\s*=\\s*[{"]+(.+?)[}"]+\\s*,?\\s*$`, 'mi'))?.[1] ?? '';
          cites.push({ key: m[2], type: m[1], title: f('title'), author: f('author'), year: f('year'), file: rel });
        }
      }
    }
    res.json({ labels, cites, files, images });
  }));

  // ======== Kelime sayısı (texcount) ========
  app.get('/api/projects/:p/wordcount', wrap(async (req, res) => {
    const { main } = await readSettings(req.dir);
    const base = ['-merge', '-utf8', '-inc'];
    const [detail, brief] = await Promise.all([
      run('texcount', [...base, main], { cwd: req.dir }),
      run('texcount', [...base, '-sum', '-brief', main], { cwd: req.dir }),
    ]);
    if (detail.error?.code === 'ENOENT') return fail(res, 501, 'texcount kurulu değil (TeX Live ile gelir: texlive-binextra)');
    const total = +(brief.stdout.match(/^(\d+)/m)?.[1] ?? NaN);
    res.json({ total: Number.isNaN(total) ? null : total, text: detail.stdout.trim() });
  }));

  // ======== SVG → PDF (LaTeX svg dosyasını doğrudan alamaz) ========
  app.post('/api/projects/:p/convert-svg', wrap(async (req, res) => {
    const src = req.safe(req.body?.path);
    if (!/\.svg$/i.test(src)) return fail(res, 400, 'Yalnızca .svg dosyaları dönüştürülür');
    const out = src.replace(/\.svg$/i, '.pdf');
    const r = await run('rsvg-convert', ['-f', 'pdf', '-o', out, src]);
    if (r.error?.code === 'ENOENT') return fail(res, 501, 'rsvg-convert kurulu değil (Arch: librsvg)');
    if (r.error) return fail(res, 500, r.stderr || 'Dönüştürme başarısız');
    res.json({ ok: true, path: path.relative(req.dir, out).split(path.sep).join('/') });
  }));

  // ======== Derleme dosyaları ========
  const BUILD_OK = /\.(pdf|log|aux|bbl|blg|bcf|toc|out|lof|lot|fls|fdb_latexmk|synctex\.gz|run\.xml)$/i;
  app.get('/api/projects/:p/buildfiles', wrap(async (req, res) => {
    const dir = path.join(req.dir, BUILD);
    if (!(await exists(dir))) return res.json([]);
    const list = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.isFile() && BUILD_OK.test(e.name)) list.push({ name: e.name, size: (await fs.stat(path.join(dir, e.name))).size });
    }
    res.json(list.sort((a, b) => a.name.localeCompare(b.name)));
  }));
  app.get('/api/projects/:p/buildfile', wrap(async (req, res) => {
    const name = String(req.query.name || '');
    if (name !== path.basename(name) || !BUILD_OK.test(name)) return fail(res, 400, 'Geçersiz dosya');
    res.attachment(name);
    res.sendFile(path.join(req.dir, BUILD, name), { dotfiles: 'allow' });
  }));

  // ======== SyncTeX ========
  const pdfFor = async (dir) => `${BUILD}/${path.basename((await readSettings(dir)).main).replace(/\.tex$/i, '')}.pdf`;
  const num = (v) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('Geçersiz sayı'); return n; };
  const parseSynctex = (out) => {
    const rec = {};
    for (const l of out.split('\n')) { const m = l.match(/^(\w+):(.*)$/); if (m && !(m[1] in rec)) rec[m[1]] = m[2]; }
    return rec;
  };
  app.get('/api/projects/:p/synctex/view', wrap(async (req, res) => {
    req.safe(req.query.file);
    const r = await run('synctex', ['view', '-i', `${num(req.query.line)}:${num(req.query.col ?? 1)}:${req.query.file}`, '-o', await pdfFor(req.dir)], { cwd: req.dir });
    if (r.error?.code === 'ENOENT') return fail(res, 501, 'synctex kurulu değil');
    const o = parseSynctex(r.stdout);
    if (!o.Page) return res.json({ found: false });
    res.json({ found: true, page: +o.Page, x: +o.x, y: +o.y, h: +o.h, v: +o.v, w: +o.W, hgt: +o.H });
  }));
  app.get('/api/projects/:p/synctex/edit', wrap(async (req, res) => {
    const r = await run('synctex', ['edit', '-o', `${num(req.query.page)}:${num(req.query.x)}:${num(req.query.y)}:${await pdfFor(req.dir)}`], { cwd: req.dir });
    if (r.error?.code === 'ENOENT') return fail(res, 501, 'synctex kurulu değil');
    const o = parseSynctex(r.stdout);
    if (!o.Input) return res.json({ found: false });
    const rel = path.relative(req.dir, path.resolve(req.dir, o.Input)).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return res.json({ found: false });
    res.json({ found: true, file: rel, line: +o.Line, column: +o.Column });
  }));

  // ======== chktex (Code Check) ========
  app.get('/api/projects/:p/lint', wrap(async (req, res) => {
    req.safe(req.query.path);
    if (!/\.tex$/i.test(req.query.path)) return res.json([]);
    const r = await run('chktex', ['-q', '-v0', '-I0', '-f', '%l:%c:%d:%k:%n:%m\n', req.query.path], { cwd: req.dir });
    if (r.error?.code === 'ENOENT') return res.json({ unavailable: true, issues: [] });
    const issues = r.stdout.split('\n').filter(Boolean).map((l) => {
      const m = l.match(/^(\d+):(\d+):(\d+):(\w+):(\d+):(.*)$/);
      return m && { line: +m[1], col: +m[2], len: +m[3], kind: m[4], num: +m[5], message: m[6] };
    }).filter(Boolean);
    res.json({ issues });
  }));

  // ======== Dış değişiklik algılama ========
  app.get('/api/projects/:p/sync', wrap(async (req, res) => {
    let mtime = null;
    if (req.query.path) { try { mtime = (await fs.stat(req.safe(req.query.path))).mtimeMs; } catch { mtime = null; } }
    const h = crypto.createHash('sha1');
    for await (const rel of walk(req.dir)) { try { h.update(rel + ':' + (await fs.stat(path.join(req.dir, rel))).mtimeMs + ';'); } catch { /* silindi */ } }
    res.json({ mtime, tree: h.digest('hex') });
  }));

  // ======== Yazım denetimi sözlükleri ========
  const DICTS = { 'tr.aff': 'dictionary-tr/index.aff', 'tr.dic': 'dictionary-tr/index.dic', 'en.aff': 'dictionary-en/index.aff', 'en.dic': 'dictionary-en/index.dic' };
  app.get('/api/dict/:file', (req, res) => {
    const rel = DICTS[req.params.file];
    if (!rel) return fail(res, 404, 'Sözlük yok');
    res.sendFile(path.join(__dirname, '..', 'node_modules', rel), { headers: { 'Cache-Control': 'public, max-age=86400' } });
  });

  // ======== URL'den görsel/PDF indirme (SSRF korumalı) ========
  async function guardedFetch(url, depth = 0, extra = {}) {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Yalnızca http/https adresleri desteklenir');
    if (!process.env.FETCH_ALLOW_PRIVATE) {
      const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => { throw new Error('Adres çözülemedi'); });
      if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Yerel/özel adreslere erişim engellendi');
    }
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'yerel-overleaf', ...extra } });
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      if (depth >= 3) throw new Error('Çok fazla yönlendirme');
      return guardedFetch(new URL(r.headers.get('location'), u).href, depth + 1, extra);
    }
    return r;
  }
  const IMG_TYPES = /^(image\/(png|jpeg|gif|webp|svg\+xml)|application\/pdf)/;
  app.post('/api/projects/:p/fetch-url', wrap(async (req, res) => {
    let r;
    try { r = await guardedFetch(String(req.body?.url || '')); } catch (e) { return fail(res, 400, e.message); }
    if (!r.ok) return fail(res, 400, `Sunucu ${r.status} döndürdü`);
    if (!IMG_TYPES.test(r.headers.get('content-type') || '')) return fail(res, 400, 'Adres bir görsel/PDF değil');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 30e6) return fail(res, 400, 'Dosya 30 MB sınırını aşıyor');
    const target = req.safe(req.body?.path);
    if (await exists(target)) return fail(res, 409, 'Bu dosya zaten var', { exists: true });
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buf);
    res.json({ ok: true, size: buf.length });
  }));

  // ======== TikZ/pgfplots parça önizleme ========
  app.post('/api/projects/:p/snippet-preview', wrap(async (req, res) => {
    const { code, packages = [], libs = [], pre = [] } = req.body ?? {};
    if (typeof code !== 'string' || code.length > 50000) return fail(res, 400, 'Geçersiz kod');
    if (![...packages, ...libs].every((x) => /^[\w.,-]+$/.test(x)) || !pre.every((x) => typeof x === 'string' && x.length < 500)) return fail(res, 400, 'Geçersiz paket');
    const tex = ['\\documentclass[border=6pt]{standalone}', ...packages.map((p) => `\\usepackage{${p}}`), libs.length ? `\\usetikzlibrary{${libs.join(',')}}` : '', ...pre,
      '\\begin{document}', code, '\\end{document}', ''].filter((x) => x !== '').join('\n');
    await fs.mkdir(path.join(req.dir, BUILD), { recursive: true });
    await fs.writeFile(path.join(req.dir, BUILD, 'snippet.tex'), tex);
    await fs.rm(path.join(req.dir, BUILD, 'snippet.pdf'), { force: true });
    const r = await withLock('snip:' + req.dir, () => run('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-no-shell-escape', `-output-directory=${BUILD}`, `${BUILD}/snippet.tex`], { cwd: req.dir, timeout: 30000, killSignal: 'SIGKILL' }));
    if (r.error?.code === 'ENOENT') return fail(res, 501, 'pdflatex bulunamadı');
    const ok = await exists(path.join(req.dir, BUILD, 'snippet.pdf'));
    res.json({ ok, log: r.stdout, issues: parseLog(r.stdout).filter((i) => i.type === 'error'), pdf: ok ? `/api/projects/${encodeURIComponent(req.params.p)}/buildfile?name=snippet.pdf&t=${Date.now()}` : null });
  }));

  // ======== Görsel işlemleri (ImageMagick) ========
  const RASTER = /\.(png|jpe?g|gif|webp)$/i;
  app.post('/api/projects/:p/image-op', wrap(async (req, res) => {
    const { path: rel, op, overwrite } = req.body ?? {};
    const src = req.safe(rel);
    if (!RASTER.test(rel)) return fail(res, 400, 'Yalnızca png/jpg/gif/webp görselleri işlenebilir');
    const int = (v, min, max) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new Error('Geçersiz değer'); return n; };
    const ops = [];
    let ext = path.extname(rel).slice(1).toLowerCase();
    if (op === 'rotate') ops.push('-rotate', String(int(req.body.degrees, -360, 360)));
    else if (op === 'resize') ops.push('-resize', `${int(req.body.width, 16, 10000)}x>`);
    else if (op === 'crop') ops.push('-crop', `${int(req.body.w, 1, 20000)}x${int(req.body.h, 1, 20000)}+${int(req.body.x, 0, 20000)}+${int(req.body.y, 0, 20000)}`, '+repage');
    else if (op === 'convert') { ext = { png: 'png', jpg: 'jpg', webp: 'webp' }[req.body.format]; if (!ext) throw new Error('Geçersiz biçim'); }
    else return fail(res, 400, 'Geçersiz işlem');
    const stem = rel.replace(/\.[^.]+$/, '');
    let outRel = overwrite && op !== 'convert' ? rel : `${stem}${overwrite ? '' : '-duzenlendi'}.${ext}`;
    if (!overwrite) for (let i = 2; await exists(req.safe(outRel)); i++) outRel = `${stem}-duzenlendi-${i}.${ext}`;
    const out = req.safe(outRel);
    const input = `${src}[0]`; // animasyonlu gif/webp için ilk kare
    let r = await run('magick', [input, ...ops, out]);
    if (r.error?.code === 'ENOENT') r = await run('convert', [input, ...ops, out]);
    if (r.error?.code === 'ENOENT') return fail(res, 501, 'ImageMagick kurulu değil (magick/convert)');
    if (r.error) return fail(res, 500, r.stderr.trim() || 'İşlem başarısız');
    res.json({ ok: true, path: outRel });
  }));

  // ======== DOI → BibTeX ========
  app.post('/api/projects/:p/doi', wrap(async (req, res) => {
    const doi = String(req.body?.doi || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    if (!/^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/.test(doi)) return fail(res, 400, 'Geçersiz DOI');
    const file = req.body?.file || 'kaynaklar.bib';
    if (!/\.bib$/i.test(file)) return fail(res, 400, 'Hedef bir .bib dosyası olmalı');
    const target = req.safe(file);
    let r;
    try { r = await guardedFetch((process.env.DOI_BASE || 'https://doi.org/') + doi, 0, { accept: 'application/x-bibtex' }); } catch (e) { return fail(res, 502, 'DOI servisine ulaşılamadı: ' + e.message); }
    if (!r.ok) return fail(res, 404, 'DOI bulunamadı');
    const bib = (await r.text()).trim();
    const key = bib.match(/^@\w+\s*\{\s*([^,\s]+)\s*,/)?.[1];
    if (!key) return fail(res, 502, 'Beklenmeyen yanıt');
    const cur = (await fs.readFile(target, 'utf8').catch(() => ''));
    if (cur.includes(`{${key},`)) return fail(res, 409, `"${key}" zaten ${file} içinde var`, { exists: true, key });
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, (cur && !cur.endsWith('\n') ? cur + '\n' : cur) + (cur ? '\n' : '') + bib + '\n');
    res.json({ ok: true, key, bibtex: bib });
  }));

  // ======== Git uzak depo (GitHub vb.) ========
  const REMOTE_OK = /^(https:\/\/|http:\/\/|git@[\w.-]+:|ssh:\/\/|file:\/\/|\/)[^\s]+$/;
  const gitNet = (dir, args) => git(dir, ['-c', 'protocol.ext.allow=never', ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes' }, timeout: 120000 });
  app.get('/api/projects/:p/git/remote', wrap(async (req, res) => {
    if (!(await exists(path.join(req.dir, '.git')))) return res.json({ url: null });
    const r = await git(req.dir, ['remote', 'get-url', 'origin']);
    res.json({ url: r.error ? null : r.stdout.trim() });
  }));
  app.post('/api/projects/:p/git/remote', wrap(async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (url && !REMOTE_OK.test(url)) return fail(res, 400, 'Geçersiz depo adresi (https://, git@, ssh:// veya yerel yol)');
    await ensureRepo(req.dir);
    const has = !(await git(req.dir, ['remote', 'get-url', 'origin'])).error;
    const r = url ? await git(req.dir, ['remote', has ? 'set-url' : 'add', 'origin', url]) : await git(req.dir, ['remote', 'remove', 'origin']);
    if (r.error && has !== !url) return fail(res, 500, r.stderr);
    res.json({ ok: true });
  }));
  app.post('/api/projects/:p/git/push', wrap(async (req, res) => {
    const out = await withLock('git:' + req.dir, async () => {
      await snapshot(req.dir, 'Gönderim öncesi otomatik kayıt');
      return gitNet(req.dir, ['push', '-u', 'origin', 'HEAD']);
    });
    if (out.error) return fail(res, 500, (out.stderr || out.error.message).trim());
    res.json({ ok: true, output: (out.stderr + out.stdout).trim() });
  }));
  app.post('/api/projects/:p/git/pull', wrap(async (req, res) => {
    const out = await withLock('git:' + req.dir, async () => {
      await snapshot(req.dir, 'Çekme öncesi otomatik kayıt');
      const branch = (await git(req.dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
      return gitNet(req.dir, ['pull', '--no-rebase', '--no-edit', 'origin', branch]);
    });
    if (out.error) return fail(res, 500, (out.stderr || out.stdout || out.error.message).trim());
    res.json({ ok: true, output: out.stdout.trim() });
  }));
};
