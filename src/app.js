import { EditorView, basicSetup } from 'codemirror';
import { EditorState, Prec, Compartment } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { oneDark } from '@codemirror/theme-one-dark';
import { setDiagnostics, lintGutter } from '@codemirror/lint';
import { vim } from '@replit/codemirror-vim';
import { emacs } from '@replit/codemirror-emacs';
import { S, $ } from './state.js';
import { api, jpost } from './api.js';
import { modal, askText, askConfirm, tell, toast, bindMenu } from './dialogs.js';
import { createPdfView } from './pdfview.js';
import { wrapSel, listEnv, heading } from './commands.js';
import { figureCode, missingPackages, preambleInsert, parseTable } from './codegen.js';
import { uploadFile } from './upload.js';
import { latexExtensions } from './editor/latex.js';
import { computeOutline } from './editor/outline.js';
import { proseWords } from './editor/prose.js';
import { spellExtension, setSpellLang } from './editor/spell.js';
import { mathTooltip } from './editor/mathtip.js';
import { visualExtension } from './editor/visual.js';
import { newProjectDialog, setupProjectMenu, showArchived } from './ui/projects.js';
import { openSearch } from './ui/search.js';
import { openPalette } from './ui/palette.js';
import { openSymbols } from './ui/misc.js';
import { openImageWizard } from './wizards/image.js';
import { openTableDialog } from './wizards/table.js';
import { openTikzGallery } from './wizards/tikz.js';
import { openDrawing } from './wizards/draw.js';
import { openCsvPlot } from './wizards/csvplot.js';
import { openDoi } from './ui/misc.js';
import { mountImageTools } from './wizards/imagetools.js';

const TEXT_EXT = /\.(tex|bib|sty|cls|bst|txt|md|csv|tsv|cfg|def|ltx|bbx|cbx|dtx|ins|log|json|tikz)$/i;
const IMG_EXT = /\.(png|jpe?g|gif|svg|webp)$/i;
const PDF_EXT = /\.pdf$/i;
const enc = encodeURIComponent;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// ---------- Durum ----------
S.project = localStorage.getItem('project') || '';
S.settings = { main: 'main.tex', engine: 'pdflatex', timeout: 120, haltOnError: false, draft: false, spell: 'off', sandbox: false, archived: false };
S.prefs = { font: 14, auto: false, theme: 'dark', keymap: 'default', lint: false, visual: false, layout: 'split', ...JSON.parse(localStorage.getItem('prefs') || '{}') };
let saveTimer = null, autoTimer = null, lintTimer = null, outlineTimer = null;
let dirty = false, compiling = false, openSeq = 0, knownMtime = null, conflictWarned = false, treeSig = null;
let logTab = 'issues', lastPdfUrl = null;
let lintDiags = [];
let symCache = null, symAt = 0;
const states = new Map();          // dosya yolu -> EditorState (dosya başına geri al geçmişi)
const collapsed = new Set();
let treeData = [];

S.P = () => `/api/projects/${enc(S.project)}`;
S.setStatus = (t, err) => { $('status').textContent = t; $('status').classList.toggle('err', !!err); };
const savePrefs = () => localStorage.setItem('prefs', JSON.stringify(S.prefs));
const forgetStates = (prefix) => { for (const k of [...states.keys()]) if (k === prefix || k.startsWith(prefix + '/')) states.delete(k); };

// ---------- Tema / yerleşim ----------
function applyPrefs() {
  document.documentElement.style.setProperty('--editor-font', S.prefs.font + 'px');
  document.documentElement.dataset.theme = S.prefs.theme;
  $('main').dataset.layout = S.prefs.layout;
  for (const [k, v] of [['--side-w', S.prefs.sideW], ['--right-w', S.prefs.rightW]]) if (v) document.documentElement.style.setProperty(k, v + 'px');
  $('visualBtn').classList.toggle('on', !!S.prefs.visual);
}
$('layoutBtn').onclick = () => { S.prefs.layout = { split: 'editor', editor: 'pdf', pdf: 'split' }[S.prefs.layout] || 'split'; savePrefs(); applyPrefs(); toast({ split: 'Yan yana', editor: 'Yalnızca editör', pdf: 'Yalnızca PDF' }[S.prefs.layout]); };
for (const [id, key, min, max, fromRight] of [['split1', 'sideW', 140, 520, false], ['split2', 'rightW', 260, 1400, true]]) {
  $(id).addEventListener('pointerdown', (e) => {
    const sp = $(id); sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
    const mv = (ev) => {
      const r = $('main').getBoundingClientRect();
      const w = fromRight ? r.right - ev.clientX : ev.clientX - r.left;
      S.prefs[key] = Math.round(Math.min(max, Math.max(min, fromRight ? Math.min(w, r.width - 340) : w))); applyPrefs();
    };
    const up = () => { sp.classList.remove('drag'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); savePrefs(); };
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up);
  });
}

// ---------- Editör ----------
const kmComp = new Compartment(), themeComp = new Compartment(), visComp = new Compartment();
const kmExt = () => ({ vim: [Prec.high(vim())], emacs: [Prec.high(emacs())], default: [] }[S.prefs.keymap] || []);
const themeExt = () => (S.prefs.theme === 'dark' ? oneDark : []);
const visExt = () => (S.prefs.visual ? visualExtension((p) => `${S.P()}/raw?path=${enc(p)}`) : []);

async function getSymbols() {
  if (!symCache || Date.now() - symAt > 3000) { symCache = api(`${S.P()}/symbols`).catch(() => ({ labels: [], cites: [], files: [], images: [] })); symAt = Date.now(); }
  return symCache;
}
S.invalidateSymbols = () => { symCache = null; };

function createState(doc, readOnly) {
  return EditorState.create({
    doc,
    extensions: [
      Prec.highest(keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => { compile(); return true; } },
        { key: 'Mod-Enter', preventDefault: true, run: () => { compile(); return true; } },
        { key: 'Mod-b', preventDefault: true, run: (v) => { wrapSel(v, '\\textbf{', '}', 'metin'); return true; } },
        { key: 'Mod-i', preventDefault: true, run: (v) => { wrapSel(v, '\\textit{', '}', 'metin'); return true; } },
        { key: 'Mod-Alt-j', preventDefault: true, run: () => { syncToPdf(); return true; } },
      ])),
      kmComp.of(kmExt()), themeComp.of(themeExt()), visComp.of(visExt()),
      basicSetup, StreamLanguage.define(stex), EditorView.lineWrapping, lintGutter(),
      latexExtensions(getSymbols), spellExtension, mathTooltip,
      keymap.of([indentWithTab]),
      EditorState.readOnly.of(readOnly),
      EditorView.domEventHandlers({
        paste(e, v) {
          if (S.viewReadOnly) return false;
          const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
          if (files.length) { e.preventDefault(); insertImages(files, v.state.selection.main.head); return true; }
          const text = e.clipboardData?.getData('text/plain') || '';
          if (text.includes('\t') && text.trim().split('\n').length >= 2 && parseTable(text)[0]?.length >= 2) { e.preventDefault(); openTableDialog(text); return true; }
          return false;
        },
      }),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged) {
          const h = u.state.selection.main.head, l = u.state.doc.lineAt(h);
          $('pos').textContent = `Sat ${l.number}, Süt ${h - l.from + 1}`;
        }
        if (!u.docChanged || readOnly) return;
        dirty = true; S.setStatus('Kaydedilmemiş…');
        clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 1000);
        clearTimeout(autoTimer);
        if (S.prefs.auto) autoTimer = setTimeout(() => { if (!compiling) compile(); }, 2500);
        clearTimeout(outlineTimer); outlineTimer = setTimeout(updateOutline, 400);
      }),
    ],
  });
}

function setEditorState(st, readOnly) {
  $('preview').hidden = true;
  S.viewReadOnly = readOnly;
  if (!S.view) S.view = new EditorView({ parent: $('editor'), state: st }); else S.view.setState(st);
  // Saklı durumlarda ayarlar eski kalmış olabilir
  S.view.dispatch({ effects: [kmComp.reconfigure(kmExt()), themeComp.reconfigure(themeExt()), visComp.reconfigure(visExt())] });
  applyDiagnostics(); updateOutline(); updateWords();
}
function showEditor(doc, readOnly = false, state = null) { setEditorState(state || createState(doc, readOnly), readOnly); }

function applyDiagnostics() {
  const v = S.view;
  if (!v || S.viewReadOnly) return;
  const doc = v.state.doc, diags = [];
  const sev = { error: 'error', warning: 'warning', typeset: 'info' };
  for (const i of S.lastLog.issues) {
    if (!i.line || i.file !== S.currentFile || i.line > doc.lines) continue;
    const l = doc.line(i.line);
    diags.push({ from: l.from, to: l.to, severity: sev[i.type] || 'warning', message: i.message + (i.hint ? '\n' + i.hint : ''), source: 'LaTeX' });
  }
  for (const d of lintDiags) {
    if (d.line > doc.lines) continue;
    const l = doc.line(d.line); const from = Math.min(l.to, l.from + Math.max(0, d.col - 1));
    diags.push({ from, to: Math.min(l.to, from + Math.max(1, d.len)), severity: d.kind === 'Error' ? 'error' : 'info', message: d.message, source: 'chktex' });
  }
  v.dispatch(setDiagnostics(v.state, diags));
}

function scheduleLint() {
  clearTimeout(lintTimer);
  if (!S.prefs.lint || !S.currentFile || S.viewReadOnly || !/\.tex$/i.test(S.currentFile)) { if (lintDiags.length) { lintDiags = []; applyDiagnostics(); } return; }
  const file = S.currentFile;
  lintTimer = setTimeout(async () => {
    try {
      const r = await api(`${S.P()}/lint?path=${enc(file)}`);
      if (file !== S.currentFile) return;
      lintDiags = r.issues || []; applyDiagnostics();
    } catch { /* chktex yoksa sessiz */ }
  }, 800);
}

function updateOutline() {
  const box = $('outline'); box.replaceChildren();
  if (!S.view || S.viewReadOnly || !/\.tex$/i.test(S.currentFile || '')) return;
  for (const o of computeOutline(S.view.state.doc.toString())) {
    const d = el('div', { textContent: o.title || '(başlıksız)', title: `Satır ${o.line}` });
    d.style.paddingLeft = 8 + o.level * 10 + 'px';
    d.onclick = () => S.gotoLine(o.line);
    box.append(d);
  }
}
let wordsTimer;
function updateWords() {
  clearTimeout(wordsTimer);
  wordsTimer = setTimeout(() => {
    if (!S.view || S.viewReadOnly) { $('words').textContent = ''; return; }
    const doc = S.view.state.doc; let n = 0;
    for (let i = 1; i <= Math.min(doc.lines, 20000); i++) n += proseWords(doc.line(i).text).length;
    $('words').textContent = `~${n} kelime`;
  }, 600);
}
$('outlineHead').onclick = () => { const h = $('outline').hidden = !$('outline').hidden; $('outlineHead').textContent = (h ? '▸' : '▾') + ' Anahat'; };

S.gotoLine = (line, col = 0) => {
  const v = S.view; if (!v || S.viewReadOnly) return;
  const l = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
  v.dispatch({ selection: { anchor: Math.min(l.to, l.from + col) }, scrollIntoView: true }); v.focus();
};
S.insertCode = (text) => {
  const v = S.view; if (!v || S.viewReadOnly) { toast('Önce bir .tex dosyası açın'); return; }
  const r = v.state.selection.main;
  v.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length }, scrollIntoView: true }); v.focus();
};
// Eksik paketleri önsöze ekler (açık dosyada \documentclass varsa orada, yoksa ana dosyada)
S.ensurePackages = async (pkgs) => {
  const v = S.view; if (!v || S.viewReadOnly) return;
  const cur = v.state.doc.toString();
  if (/\\documentclass/.test(cur)) {
    const ins = preambleInsert(cur, missingPackages(cur, pkgs));
    if (ins) { v.dispatch({ changes: { from: ins.from, insert: ins.insert } }); toast('Gerekli paketler önsöze eklendi'); }
    return;
  }
  const main = S.settings.main;
  try {
    const f = await api(`${S.P()}/file?path=${enc(main)}`);
    const ins = preambleInsert(f.content, missingPackages(f.content, pkgs));
    if (!ins) return;
    const next = f.content.slice(0, ins.from) + ins.insert + f.content.slice(ins.from);
    await jpost(`${S.P()}/file?path=${enc(main)}`, { content: next }, 'PUT');
    states.delete(main); toast(`Gerekli paketler ${main} önsözüne eklendi`);
  } catch { toast(`Gerekli paketleri ${main} önsözüne elle ekleyin`); }
};

async function saveNow() {
  clearTimeout(saveTimer);
  if (!dirty || !S.currentFile || S.viewReadOnly) return;
  dirty = false;
  try {
    const r = await jpost(`${S.P()}/file?path=${enc(S.currentFile)}`, { content: S.view.state.doc.toString() }, 'PUT');
    knownMtime = r.mtime; conflictWarned = false;
    S.setStatus('Kaydedildi'); S.invalidateSymbols(); scheduleLint();
  } catch (e) { dirty = true; S.setStatus('Kayıt hatası: ' + e.message, true); }
}
S.saveNow = saveNow;

async function openFile(path) {
  await saveNow();
  if (S.view && S.currentFile && !S.viewReadOnly) states.set(S.currentFile, S.view.state);
  const seq = ++openSeq;
  S.currentFile = path; lintDiags = [];
  renderTree();
  if (IMG_EXT.test(path) || PDF_EXT.test(path)) { showPreview(path); return; }
  if (states.has(path)) { showEditor('', false, states.get(path)); scheduleLint(); return; }
  const f = await api(`${S.P()}/file?path=${enc(path)}`);
  if (seq !== openSeq) return;          // bu arada başka dosya açıldı
  if (f.binary) { showEditor('% İkili dosya, düzenlenemez.', true); return; }
  dirty = false;
  showEditor(f.content);
  api(`${S.P()}/sync?path=${enc(path)}`).then((r) => { if (seq === openSeq) knownMtime = r.mtime; }).catch(() => {});
  scheduleLint();
}
S.openFile = openFile;

S.reloadCurrent = async () => {
  const path = S.currentFile; if (!path || IMG_EXT.test(path) || PDF_EXT.test(path)) return;
  forgetStates(path); dirty = false;
  const f = await api(`${S.P()}/file?path=${enc(path)}`).catch(() => null);
  if (!f) { S.currentFile = null; showEditor('', true); return; }
  const sel = S.view?.state.selection.main.head ?? 0;
  showEditor(f.binary ? '% İkili dosya, düzenlenemez.' : f.content, !!f.binary);
  if (S.view && sel <= S.view.state.doc.length) S.view.dispatch({ selection: { anchor: sel } });
  api(`${S.P()}/sync?path=${enc(path)}`).then((r) => { knownMtime = r.mtime; }).catch(() => {});
};

function showPreview(path) {
  S.viewReadOnly = true;
  const box = $('preview'); box.hidden = false; box.replaceChildren();
  const url = `${S.P()}/raw?path=${enc(path)}`;
  if (PDF_EXT.test(path)) { box.append(el('iframe', { src: url })); return; }
  const stage = el('div', { className: 'stage' });
  const img = el('img', { src: url });
  const info = el('div', { className: 'info' });
  img.onload = () => { info.textContent = `${path} · ${img.naturalWidth}×${img.naturalHeight} px · \\includegraphics{${path}}`; };
  stage.append(img); box.append(stage, info);
  mountImageTools(box, stage, img, path);
}

// ---------- Dosya ağacı ----------
async function loadTree() { treeData = await api(`${S.P()}/tree`); renderTree(); }
S.loadTree = loadTree;

function moveTarget(fromPath, folder) {
  const base = fromPath.split('/').pop();
  return folder ? `${folder}/${base}` : base;
}
async function moveNode(from, folder) {
  const to = moveTarget(from, folder);
  if (to === from || (folder + '/').startsWith(from + '/')) return;
  await renameTo(from, to);
}

function renderTree() {
  const box = $('tree'); box.innerHTML = '';
  box.ondragover = (e) => { if (e.dataTransfer.types.includes('text/x-path')) e.preventDefault(); };
  box.ondrop = (e) => { const p = e.dataTransfer.getData('text/x-path'); if (p && e.target === box) { e.preventDefault(); moveNode(p, ''); } };
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      const el_ = el('div', { className: 'node' + (n.path === S.currentFile ? ' active' : ''), draggable: true });
      el_.dataset.path = n.path;
      el_.style.paddingLeft = 8 + depth * 14 + 'px';
      const icon = n.dir ? (collapsed.has(n.path) ? '📁' : '📂') : TEXT_EXT.test(n.name) ? '📄' : IMG_EXT.test(n.name) ? '🖼' : PDF_EXT.test(n.name) ? '📕' : '📎';
      el_.innerHTML = `<span>${icon}</span><span></span><span class="x" title="Sil">✕</span>`;
      el_.children[1].textContent = n.name + (n.path === S.settings.main ? '  ★' : '');
      el_.onclick = (e) => {
        if (e.target.classList.contains('x')) return delPath(n);
        if (n.dir) { collapsed.has(n.path) ? collapsed.delete(n.path) : collapsed.add(n.path); renderTree(); } else openFile(n.path);
      };
      el_.ondblclick = (e) => { if (!n.dir) { e.preventDefault(); } renamePath(n); };
      el_.oncontextmenu = (e) => { e.preventDefault(); nodeMenu(e, n); };
      el_.ondragstart = (e) => { e.dataTransfer.setData('text/x-path', n.path); e.dataTransfer.effectAllowed = 'move'; };
      if (n.dir) {
        el_.ondragover = (e) => { if (e.dataTransfer.types.includes('text/x-path')) { e.preventDefault(); el_.classList.add('drop'); } };
        el_.ondragleave = () => el_.classList.remove('drop');
        el_.ondrop = (e) => { el_.classList.remove('drop'); const p = e.dataTransfer.getData('text/x-path'); if (p) { e.preventDefault(); e.stopPropagation(); moveNode(p, n.path); } };
      }
      box.appendChild(el_);
      if (n.dir && !collapsed.has(n.path)) walk(n.children, depth + 1);
    }
  };
  walk(treeData, 0);
}

function ctxMenu(x, y, items) {
  document.getElementById('ctxmenu')?.remove();
  const m = el('div', { id: 'ctxmenu' }); m.style.left = x + 'px'; m.style.top = y + 'px';
  for (const [label, fn] of items) m.append(el('div', { textContent: label, onclick: () => { m.remove(); fn(); } }));
  document.body.append(m);
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}
function nodeMenu(e, n) {
  const items = [];
  if (!n.dir) items.push(['Aç', () => openFile(n.path)]);
  if (!n.dir && /\.tex$/i.test(n.name)) items.push(['★ Ana dosya yap', async () => { S.settings = await jpost(`${S.P()}/settings`, { main: n.path }, 'PUT'); renderTree(); toast('Ana dosya: ' + n.path); }]);
  if (n.dir) items.push(['Bu klasörde yeni dosya…', async () => { const nm = await askText('Yeni dosya', 'Dosya adı', ''); if (nm) newFileAt(`${n.path}/${nm}`); }]);
  items.push(['Yeniden adlandır / taşı…', () => renamePath(n)], ['Sil', () => delPath(n)]);
  ctxMenu(e.clientX, e.clientY, items);
}

async function delPath(n) {
  if (!(await askConfirm(`"${n.path}" silinsin mi?`, { danger: true, ok: 'Sil' }))) return;
  await api(`${S.P()}/file?path=${enc(n.path)}`, { method: 'DELETE' });
  forgetStates(n.path);
  if (S.currentFile && (S.currentFile === n.path || S.currentFile.startsWith(n.path + '/'))) { S.currentFile = null; showEditor('', true); }
  loadTree();
}
async function renameTo(from, to) {
  await saveNow();
  try { await jpost(`${S.P()}/rename`, { from, to }); }
  catch (e) { return tell(e.status === 409 ? `"${to}" zaten var.` : e.message, 'Taşınamadı'); }
  // Açık dosya (ya da klasörü) taşındıysa yolu güncelle; yoksa otomatik kayıt eski klasörü yeniden yaratır
  if (S.currentFile === from) S.currentFile = to;
  else if (S.currentFile?.startsWith(from + '/')) S.currentFile = to + S.currentFile.slice(from.length);
  forgetStates(from);
  if (S.settings.main === from) { S.settings.main = to; jpost(`${S.P()}/settings`, { main: to }, 'PUT').catch(() => {}); }
  loadTree();
}
async function renamePath(n) {
  const to = await askText('Yeniden adlandır / taşı', 'Yeni ad ya da yol', n.path);
  if (to && to !== n.path) renameTo(n.path, to);
}
async function newFileAt(p) {
  try { await jpost(`${S.P()}/file?path=${enc(p)}&create=1`, { content: '' }, 'PUT'); }
  catch (e) { return tell(e.status === 409 ? `"${p}" zaten var.` : e.message, 'Oluşturulamadı'); }
  await loadTree(); openFile(p);
}
$('newFile').onclick = async () => { const p = await askText('Yeni dosya', 'Dosya yolu (örn. bolum/giris.tex)'); if (p) newFileAt(p); };
$('newDir').onclick = async () => {
  const p = await askText('Yeni klasör', 'Klasör adı'); if (!p) return;
  try { await jpost(`${S.P()}/mkdir`, { path: p }); loadTree(); } catch (e) { tell(e.message, 'Hata'); }
};
$('upload').onclick = () => $('fileInput').click();
$('fileInput').onchange = async (e) => {
  for (const f of e.target.files) { try { await uploadFile(f.name, f, { forget: forgetStates }); } catch (err) { tell(err.message, 'Yüklenemedi'); } }
  e.target.value = ''; loadTree();
};

// ---------- Görseller ----------
const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);
async function insertImages(files, pos) {
  for (const f of files) {
    const ext = (f.name.match(/\.\w+$/)?.[0] || '.' + (f.type.split('/')[1] || 'png')).toLowerCase();
    const base = f.name && f.name !== 'image.png' ? f.name.replace(/[^\w.\-]+/g, '_') : `yapistirilan-${stamp()}${ext}`;
    try {
      const path = await uploadFile('images/' + base, f, { onConflict: 'rename' });
      if (path && S.view && !S.viewReadOnly) {
        await S.ensurePackages([{ name: 'graphicx' }]);
        const code = figureCode(path) + '\n';
        const at = Math.min(pos, S.view.state.doc.length);
        S.view.dispatch({ changes: { from: at, insert: code }, selection: { anchor: at + code.length } });
        pos = at + code.length;
      }
    } catch (err) { S.setStatus('Görsel yüklenemedi: ' + err.message, true); }
  }
  S.invalidateSymbols(); loadTree();
}

// Sürükle-bırak (editöre bırakılan görsel kod olarak eklenir, diğer dosyalar projeye yüklenir)
addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }, true);
addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault(); e.stopPropagation();
  const files = [...e.dataTransfer.files];
  if (e.target.closest?.('#editor') && !S.viewReadOnly) {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    const pos = S.view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? S.view.state.selection.main.head;
    if (imgs.length) await insertImages(imgs, pos);
    for (const f of files.filter((x) => !imgs.includes(x))) { try { await uploadFile(f.name, f, { forget: forgetStates }); } catch (err) { tell(err.message); } }
    loadTree(); return;
  }
  for (const f of files) { try { await uploadFile(f.name, f, { forget: forgetStates }); } catch (err) { tell(err.message, 'Yüklenemedi'); } }
  loadTree();
}, true);

// ---------- Araç çubuğu ----------
const CMDS = {
  bold: (v) => wrapSel(v, '\\textbf{', '}', 'metin'), italic: (v) => wrapSel(v, '\\textit{', '}', 'metin'), underline: (v) => wrapSel(v, '\\underline{', '}', 'metin'),
  itemize: (v) => listEnv(v, 'itemize'), enumerate: (v) => listEnv(v, 'enumerate'),
  math: (v) => wrapSel(v, '$', '$', 'x'), displaymath: (v) => wrapSel(v, '\\begin{equation}\n  ', '\n\\end{equation}', 'x'),
  ref: (v) => wrapSel(v, '\\ref{', '}', 'etiket'), cite: (v) => wrapSel(v, '\\cite{', '}', 'anahtar'), footnote: (v) => wrapSel(v, '\\footnote{', '}', 'not'),
  symbols: () => openSymbols((c) => S.insertCode(c)),
};
document.querySelectorAll('#toolbar button[data-cmd]').forEach((b) => (b.onclick = () => { if (S.viewReadOnly && b.dataset.cmd !== 'symbols') return; CMDS[b.dataset.cmd](S.view); }));
$('heading').onchange = (e) => { if (e.target.value && !S.viewReadOnly) heading(S.view, e.target.value); e.target.value = ''; };
bindMenu($('insertBtn'), $('insertMenu'), () => [
  { label: '🖼 Görsel…', onClick: () => openImageWizard() },
  { label: '▦ Tablo…', onClick: () => openTableDialog() },
  { label: '✎ Çizim…', onClick: () => openDrawing() },
  { label: '📈 CSV’den grafik…', onClick: () => openCsvPlot() },
  { label: '◇ TikZ / pgfplots galerisi…', onClick: () => openTikzGallery() },
  { label: '📚 DOI’den kaynak…', onClick: async () => { const k = await openDoi(); if (k) S.insertCode(`\\cite{${k}}`); } },
  { label: 'Ω Sembol paleti…', onClick: () => openSymbols((c) => S.insertCode(c)) },
]);
$('visualBtn').onclick = () => { S.prefs.visual = !S.prefs.visual; savePrefs(); applyPrefs(); S.view?.dispatch({ effects: visComp.reconfigure(visExt()) }); };

// ---------- SyncTeX ----------
async function syncToPdf() {
  if (!S.view || S.viewReadOnly || !S.currentFile) return;
  if (!S.pdfView.hasDoc) return toast('Önce belgeyi derleyin');
  const h = S.view.state.selection.main.head, l = S.view.state.doc.lineAt(h);
  try {
    const r = await api(`${S.P()}/synctex/view?file=${enc(S.currentFile)}&line=${l.number}&col=${h - l.from + 1}`);
    if (!r.found) return toast('PDF’te bu konumun karşılığı bulunamadı');
    if (S.prefs.layout === 'editor') { S.prefs.layout = 'split'; applyPrefs(); }
    S.pdfView.scrollToPoint(r.page, r.x, r.y, r.w, r.hgt);
  } catch (e) { toast(e.message); }
}
$('syncBtn').onclick = syncToPdf;
async function syncToSource(page, x, y) {
  try {
    const r = await api(`${S.P()}/synctex/edit?page=${page}&x=${x.toFixed(2)}&y=${y.toFixed(2)}`);
    if (!r.found) return toast('Kaynakta karşılığı bulunamadı');
    if (S.prefs.layout === 'pdf') { S.prefs.layout = 'split'; applyPrefs(); }
    if (r.file !== S.currentFile) await openFile(r.file);
    S.gotoLine(r.line, Math.max(0, r.column));
  } catch (e) { toast(e.message); }
}

// ---------- PDF ----------
S.pdfView = createPdfView($('pdf'), {
  onPages: (n, total) => { $('pgNum').value = n || ''; $('pgTotal').textContent = '/ ' + (total || '–'); $('pgNum').max = total || 1; },
  onDblClick: syncToSource,
});
$('zoomIn').onclick = () => S.pdfView.zoom(1.2); $('zoomOut').onclick = () => S.pdfView.zoom(1 / 1.2);
$('fitSel').onchange = (e) => S.pdfView.setFit(e.target.value);
$('pgPrev').onclick = () => S.pdfView.prev(); $('pgNext').onclick = () => S.pdfView.next();
$('pgNum').onchange = (e) => S.pdfView.goto(+e.target.value);
$('findInput').onkeydown = (e) => { if (e.key === 'Enter') S.pdfView.find(e.target.value, { again: true, back: e.shiftKey }); };
$('findInput').oninput = (e) => S.pdfView.find(e.target.value);
$('findNext').onclick = () => S.pdfView.find($('findInput').value, { again: true });
$('findPrev').onclick = () => S.pdfView.find($('findInput').value, { again: true, back: true });
$('pdfFull').onclick = () => { const w = $('right'); document.fullscreenElement ? document.exitFullscreen() : w.requestFullscreen?.(); };
$('pdfTab').onclick = () => { if (lastPdfUrl) window.open(lastPdfUrl, '_blank'); else toast('Önce belgeyi derleyin'); };

// ---------- Derleme ----------
function setCompiling(on) { compiling = on; $('compile').hidden = on; $('stop').hidden = !on; }

async function compile() {
  if (!S.project || compiling) return;
  clearTimeout(autoTimer);
  await saveNow();
  S.setStatus('Derleniyor…'); setCompiling(true);
  try {
    const r = await jpost(`${S.P()}/compile`, {});
    S.lastLog = r; renderLog(); applyDiagnostics();
    if (r.pdf) { lastPdfUrl = r.pdf; await S.pdfView.show(r.pdf); }
    const errs = r.issues.filter((i) => i.type === 'error').length;
    S.setStatus(r.stopped ? 'Durduruldu' : r.ok ? 'Derlendi ✔' : `Derleme başarısız (${errs} hata)`, !r.ok && !r.stopped);
  } catch (e) { S.setStatus(e.message, true); }
  setCompiling(false);
}
S.compile = compile;

async function renderLog() {
  const box = $('log'); box.innerHTML = '';
  const log = S.lastLog;
  if (logTab === 'raw') { box.textContent = log.log || ''; return; }
  if (logTab === 'files') {
    const files = await api(`${S.P()}/buildfiles`).catch(() => []);
    if (!files.length) { box.textContent = 'Henüz derleme çıktısı yok.'; return; }
    for (const f of files) box.append(el('div', { className: 'bfile' }, el('a', { href: `${S.P()}/buildfile?name=${enc(f.name)}`, textContent: f.name }), el('span', { textContent: `${(f.size / 1024).toFixed(1)} KB`, style: 'color:var(--muted)' })));
    return;
  }
  const want = logTab === 'typeset' ? (i) => i.type === 'typeset' : (i) => i.type !== 'typeset';
  const list = log.issues.filter(want);
  if (!list.length) { box.textContent = logTab === 'typeset' ? 'Dizgi uyarısı yok.' : log.ok ? 'Sorun yok.' : (log.log || 'Henüz derlenmedi.'); return; }
  for (const i of list) {
    const d = el('div', { className: 'issue ' + i.type });
    d.append(`${i.type === 'error' ? '✖' : i.type === 'typeset' ? '▭' : '⚠'} ${i.file ? i.file + ':' : ''}${i.line ?? ''} ${i.message}`);
    if (i.hint) d.append(el('div', { className: 'hint', textContent: '💡 ' + i.hint }));
    d.onclick = async () => {
      if (i.file && i.file !== S.currentFile) await openFile(i.file);
      if (i.line) S.gotoLine(i.line);
    };
    box.append(d);
  }
}
document.querySelectorAll('#logTabs .tab').forEach((t) => (t.onclick = () => {
  document.querySelectorAll('#logTabs .tab').forEach((x) => x.classList.toggle('on', x === t));
  logTab = t.dataset.t; renderLog();
}));
$('compile').onclick = compile;
$('stop').onclick = () => jpost(`${S.P()}/compile/stop`, {}).catch(() => {});
bindMenu($('dlMenuBtn'), $('dlMenu'), () => [
  { label: 'PDF indir', onClick: () => { location.href = `${S.P()}/pdf?main=${enc(S.settings.main)}&download=1`; } },
  { label: 'Proje ZIP olarak indir', onClick: () => { location.href = `${S.P()}/zip`; } },
]);

// ---------- Ayarlar ----------
$('settingsBtn').onclick = () => {
  if (!S.project) return;
  const s = S.settings, p = S.prefs;
  $('setMain').value = s.main; $('setEngine').value = s.engine; $('setTimeout').value = s.timeout; $('setSpell').value = s.spell || 'off';
  $('setHalt').checked = s.haltOnError; $('setDraft').checked = s.draft; $('setSandbox').checked = !!s.sandbox;
  $('setTheme').value = p.theme; $('setKeymap').value = p.keymap; $('setFont').value = p.font; $('setAuto').checked = p.auto; $('setLint').checked = p.lint;
  $('settingsDlg').showModal();
};
$('cleanBtn').onclick = async () => { await jpost(`${S.P()}/clean`, {}); S.setStatus('Derleme dosyaları temizlendi'); };
$('settingsDlg').addEventListener('close', async () => {
  if ($('settingsDlg').returnValue !== 'ok') return;
  Object.assign(S.prefs, { font: Math.min(28, Math.max(10, +$('setFont').value || 14)), auto: $('setAuto').checked, theme: $('setTheme').value, keymap: $('setKeymap').value, lint: $('setLint').checked });
  savePrefs(); applyPrefs();
  S.view?.dispatch({ effects: [kmComp.reconfigure(kmExt()), themeComp.reconfigure(themeExt())] });
  scheduleLint();
  try {
    S.settings = await jpost(`${S.P()}/settings`, {
      main: $('setMain').value.trim() || 'main.tex', engine: $('setEngine').value, timeout: +$('setTimeout').value || 120,
      haltOnError: $('setHalt').checked, draft: $('setDraft').checked, sandbox: $('setSandbox').checked, spell: $('setSpell').value,
    }, 'PUT');
    applySpell(); renderTree();
    S.setStatus('Ayarlar kaydedildi');
  } catch (e) { tell(e.message, 'Ayarlar kaydedilemedi'); }
});
function applySpell() { setSpellLang(S.settings.spell || 'off', S.view); $('spellInfo').textContent = S.settings.spell && S.settings.spell !== 'off' ? `Yazım denetimi: ${S.settings.spell === 'tr' ? 'Türkçe' : 'İngilizce'}` : ''; }

// ---------- Projeler ----------
async function loadProjects(select) {
  await saveNow();
  const list = await api('/api/projects?details=1');
  const visible = list.filter((p) => showArchived || !p.archived || p.name === select || p.name === S.project);
  const sel = $('projects'); sel.innerHTML = '';
  for (const p of visible) sel.add(new Option((p.archived ? '📦 ' : '') + p.name, p.name));
  const names = visible.map((p) => p.name);
  S.project = select && names.includes(select) ? select : names.includes(S.project) ? S.project : names[0] || '';
  sel.value = S.project;
  await switchProject();
}
S.refreshProjects = loadProjects;

async function switchProject() {
  localStorage.setItem('project', S.project);
  states.clear(); collapsed.clear(); S.currentFile = null; openSeq++; dirty = false; knownMtime = null; treeSig = null; lintDiags = []; symCache = null;
  S.lastLog = { issues: [], log: '' }; renderLog(); S.pdfView.clear(); lastPdfUrl = null;
  if (!S.project) { treeData = []; renderTree(); showEditor('% Önce bir proje oluşturun.', true); return; }
  S.settings = await api(`${S.P()}/settings`);
  applySpell();
  await loadTree();
  const has = (n, f) => n.some((x) => x.path === f);
  const first = has(treeData, S.settings.main) ? S.settings.main : treeData.find((n) => !n.dir && TEXT_EXT.test(n.name))?.path;
  first ? openFile(first) : showEditor('', true);
}
$('projects').onchange = async (e) => { const next = e.target.value; await saveNow(); S.project = next; switchProject(); };
$('newProject').onclick = () => newProjectDialog();
setupProjectMenu();

// ---------- Dışarıdan değişiklik algılama ----------
setInterval(async () => {
  if (!S.project || document.hidden || compiling) return;
  try {
    const isText = S.currentFile && !S.viewReadOnly;
    const r = await api(`${S.P()}/sync${isText ? '?path=' + enc(S.currentFile) : ''}`);
    if (treeSig !== null && r.tree !== treeSig) loadTree();
    treeSig = r.tree;
    if (isText && knownMtime != null && r.mtime != null && r.mtime > knownMtime + 1) {
      if (!dirty) { knownMtime = r.mtime; await S.reloadCurrent(); toast('Dosya dışarıda değiştirildi, yeniden yüklendi'); }
      else if (!conflictWarned) { conflictWarned = true; toast('Dosya diskte de değişti; kaydederseniz üzerine yazılır', 5000); }
    }
  } catch { /* sunucu kapanmış olabilir */ }
}, 2500);

// ---------- Kısayollar ve komut paleti ----------
function paletteItems() {
  const files = []; const walk = (ns) => ns.forEach((n) => (n.dir ? walk(n.children) : files.push(n.path))); walk(treeData);
  const cmds = [
    ['▶ Derle', compile], ['Projede ara…', () => openSearch()], ['Görsel ekle…', () => openImageWizard()], ['Tablo ekle…', () => openTableDialog()], ['TikZ galerisi…', () => openTikzGallery()],
    ['Çizim…', () => openDrawing()], ['CSV’den grafik…', () => openCsvPlot()], ['Sembol paleti…', () => openSymbols((c) => S.insertCode(c))], ['Ayarlar', () => $('settingsBtn').click()],
    ['Düzeni değiştir (editör / yan yana / PDF)', () => $('layoutBtn').click()], ['PDF’de göster (SyncTeX)', syncToPdf], ['Görsel modu aç/kapat', () => $('visualBtn').click()],
    ['Sürüm geçmişi', () => $('projMenuBtn').click()], ['Yeni proje…', newProjectDialog],
  ].map(([label, run]) => ({ label: '› ' + label, hint: 'komut', run }));
  return [...files.map((f) => ({ label: f, hint: 'dosya', run: () => openFile(f) })), ...cmds];
}
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); const sel = S.view && !S.viewReadOnly ? S.view.state.sliceDoc(S.view.state.selection.main.from, S.view.state.selection.main.to) : ''; openSearch(sel.includes('\n') ? '' : sel); }
  else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette(paletteItems()); }
}, true);
$('searchBtn').onclick = () => openSearch();

// Pencere kapanınca tarayıcı odağı açan düğmeye geri verir; kısayolların (Ctrl+Enter vb.) çalışması için editöre döndür
document.addEventListener('close', (e) => {
  if (e.target.tagName !== 'DIALOG') return;
  setTimeout(() => { if (!document.querySelector('dialog[open]') && S.view && !S.viewReadOnly && !document.activeElement?.matches?.('input, textarea, select')) S.view.focus(); }, 0);
}, true);

addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

(async () => {
  applyPrefs();
  showEditor('', true);
  const list = await api('/api/projects');
  if (!list.length) await jpost('/api/projects', { name: 'Ilk Proje' });
  loadProjects();
})();
