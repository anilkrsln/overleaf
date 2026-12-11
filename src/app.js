import { EditorView, basicSetup } from 'codemirror';
import { EditorState, Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { oneDark } from '@codemirror/theme-one-dark';
import { createPdfView } from './pdfview.js';

const $ = (id) => document.getElementById(id);
const api = (url, opts = {}) =>
  fetch(url, opts).then(async (r) => {
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
    if (!r.ok) throw new Error(j?.error || r.statusText);
    return j;
  });
const jpost = (url, body, method = 'POST') =>
  api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const TEXT_EXT = /\.(tex|bib|sty|cls|bst|txt|md|csv|cfg|def|ltx|bbx|cbx|dtx|ins|log|json)$/i;
const IMG_EXT = /\.(png|jpe?g|gif|svg|webp|pdf)$/i;

let project = localStorage.getItem('project') || '';
let currentFile = null;
let saveTimer = null;
let dirty = false;
let lastLog = { issues: [], log: '' };
let logTab = 'issues';
let view;
const pdfView = createPdfView($('pdf'));

const P = () => `/api/projects/${encodeURIComponent(project)}`;
const setStatus = (t, err) => { $('status').textContent = t; $('status').classList.toggle('err', !!err); };

// ---------- Editör ----------
function makeEditor(doc, readOnly = false) {
  if (view) view.destroy();
  view = new EditorView({
    parent: $('editor'),
    state: EditorState.create({
      doc,
      extensions: [
        Prec.highest(keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => { compile(); return true; } },
          { key: 'Mod-Enter', preventDefault: true, run: () => { compile(); return true; } },
        ])),
        basicSetup, oneDark, StreamLanguage.define(stex), EditorView.lineWrapping,
        keymap.of([indentWithTab]),
        EditorState.readOnly.of(readOnly),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !readOnly) { dirty = true; setStatus('Kaydedilmemiş…'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 1000); }
        }),
      ],
    }),
  });
}

async function saveNow() {
  clearTimeout(saveTimer);
  if (!dirty || !currentFile) return;
  dirty = false;
  try {
    await jpost(`${P()}/file?path=${encodeURIComponent(currentFile)}`, { content: view.state.doc.toString() }, 'PUT');
    setStatus('Kaydedildi');
  } catch (e) { dirty = true; setStatus('Kayıt hatası: ' + e.message, true); }
}

async function openFile(path) {
  await saveNow();
  currentFile = path;
  renderTree();
  if (IMG_EXT.test(path)) {
    makeEditor(`% "${path}" bir görsel/PDF dosyasıdır; LaTeX içinde \\includegraphics{${path}} ile kullanın.`, true);
    return;
  }
  const f = await api(`${P()}/file?path=${encodeURIComponent(path)}`);
  if (f.binary) { makeEditor('% İkili dosya, düzenlenemez.', true); return; }
  dirty = false;
  makeEditor(f.content);
}

// ---------- Dosya ağacı ----------
let treeData = [];
async function loadTree() { treeData = await api(`${P()}/tree`); renderTree(); }

function renderTree() {
  const box = $('tree'); box.innerHTML = '';
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      const el = document.createElement('div');
      el.className = 'node' + (n.path === currentFile ? ' active' : '');
      el.style.paddingLeft = 8 + depth * 14 + 'px';
      el.innerHTML = `<span>${n.dir ? '📁' : TEXT_EXT.test(n.name) ? '📄' : IMG_EXT.test(n.name) ? '🖼' : '📎'}</span><span></span><span class="x" title="Sil">✕</span>`;
      el.children[1].textContent = n.name;
      el.onclick = (e) => {
        if (e.target.classList.contains('x')) return delPath(n);
        if (!n.dir) openFile(n.path);
      };
      el.ondblclick = () => renamePath(n);
      box.appendChild(el);
      if (n.dir) walk(n.children, depth + 1);
    }
  };
  walk(treeData, 0);
}

async function delPath(n) {
  if (!confirm(`"${n.path}" silinsin mi?`)) return;
  await api(`${P()}/file?path=${encodeURIComponent(n.path)}`, { method: 'DELETE' });
  if (currentFile && (currentFile === n.path || currentFile.startsWith(n.path + '/'))) { currentFile = null; makeEditor(''); }
  loadTree();
}
async function renamePath(n) {
  const to = prompt('Yeni ad / yol:', n.path);
  if (!to || to === n.path) return;
  await saveNow();
  try { await jpost(`${P()}/rename`, { from: n.path, to }); } catch (e) { return alert(e.message); }
  if (currentFile === n.path) currentFile = to;
  loadTree();
}

$('newFile').onclick = async () => {
  const p = prompt('Dosya yolu (örn. bolum/giris.tex):'); if (!p) return;
  await jpost(`${P()}/file?path=${encodeURIComponent(p)}`, { content: '' }, 'PUT');
  await loadTree(); openFile(p);
};
$('newDir').onclick = async () => {
  const p = prompt('Klasör adı:'); if (!p) return;
  await jpost(`${P()}/mkdir`, { path: p }); loadTree();
};
$('upload').onclick = () => $('fileInput').click();
$('fileInput').onchange = async (e) => {
  for (const f of e.target.files) {
    await api(`${P()}/upload?path=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
  }
  e.target.value = ''; loadTree();
};
// Sürükle-bırak yükleme
addEventListener('dragover', (e) => e.preventDefault(), true);
addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault(); e.stopPropagation();
  for (const f of e.dataTransfer.files) await api(`${P()}/upload?path=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
  loadTree();
}, true);

// ---------- Derleme ----------
async function compile() {
  if (!project) return;
  await saveNow();
  setStatus('Derleniyor…'); $('compile').disabled = true;
  try {
    const r = await jpost(`${P()}/compile`, { main: $('mainFile').value || 'main.tex', engine: $('engine').value });
    lastLog = r; renderLog();
    if (r.pdf) pdfView.show(r.pdf);
    const errs = r.issues.filter((i) => i.type === 'error').length;
    setStatus(r.ok ? 'Derlendi ✔' : `Derleme başarısız (${errs} hata)`, !r.ok);
  } catch (e) { setStatus(e.message, true); }
  $('compile').disabled = false;
}

function renderLog() {
  const box = $('log'); box.innerHTML = '';
  if (logTab === 'raw') { box.textContent = lastLog.log || ''; return; }
  if (!lastLog.issues.length) { box.textContent = lastLog.ok ? 'Sorun yok.' : (lastLog.log || 'Henüz derlenmedi.'); return; }
  for (const i of lastLog.issues) {
    const el = document.createElement('div');
    el.className = 'issue ' + i.type;
    el.textContent = `${i.type === 'error' ? '✖' : '⚠'} ${i.file ? i.file + ':' : ''}${i.line ?? ''} ${i.message}`;
    el.onclick = async () => {
      if (i.file && i.file !== currentFile) await openFile(i.file);
      if (i.line && view && i.line <= view.state.doc.lines) {
        const pos = view.state.doc.line(i.line).from;
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: true }); view.focus();
      }
    };
    box.appendChild(el);
  }
}
document.querySelectorAll('#logTabs .tab').forEach((t) => (t.onclick = () => {
  document.querySelectorAll('#logTabs .tab').forEach((x) => x.classList.toggle('on', x === t));
  logTab = t.dataset.t; renderLog();
}));

$('compile').onclick = compile;
$('zoomIn').onclick = () => pdfView.zoom(1.2);
$('zoomOut').onclick = () => pdfView.zoom(1 / 1.2);
$('dlPdf').onclick = () => { location.href = `${P()}/pdf?main=${encodeURIComponent($('mainFile').value)}&download=1`; };
$('dlZip').onclick = () => { location.href = `${P()}/zip`; };

// ---------- Projeler ----------
async function loadProjects(select) {
  await saveNow();
  const list = await api('/api/projects');
  const sel = $('projects'); sel.innerHTML = '';
  for (const p of list) sel.add(new Option(p, p));
  project = select && list.includes(select) ? select : list.includes(project) ? project : list[0] || '';
  sel.value = project;
  await switchProject();
}

async function switchProject() {
  localStorage.setItem('project', project);
  currentFile = null; lastLog = { issues: [], log: '' }; renderLog(); pdfView.clear();
  if (!project) { treeData = []; renderTree(); makeEditor('% Önce bir proje oluşturun.', true); return; }
  await loadTree();
  const main = $('mainFile').value || 'main.tex';
  const has = (n, f) => n.some((x) => x.path === f);
  const first = has(treeData, main) ? main : treeData.find((n) => !n.dir)?.path;
  first ? openFile(first) : makeEditor('');
}

$('projects').onchange = async (e) => { const next = e.target.value; await saveNow(); project = next; switchProject(); };
$('newProject').onclick = async () => {
  const name = prompt('Proje adı:'); if (!name) return;
  await saveNow();
  try { await jpost('/api/projects', { name }); await loadProjects(name); } catch (e) { alert(e.message); }
};
$('delProject').onclick = async () => {
  if (!project || !confirm(`"${project}" projesi ve tüm dosyaları silinsin mi?`)) return;
  await api(`/api/projects/${encodeURIComponent(project)}`, { method: 'DELETE' });
  project = ''; dirty = false; loadProjects();
};

addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

(async () => {
  let list = await api('/api/projects');
  if (!list.length) await jpost('/api/projects', { name: 'Ilk Proje' });
  loadProjects();
})();
