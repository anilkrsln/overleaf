import { S } from '../state.js';
import { jpost } from '../api.js';
import { modal, toast } from '../dialogs.js';
import { TIKZ_SNIPPETS } from '../codegen.js';
import { renderFirstPage } from '../pdfview.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export function openTikzGallery() {
  let cur = TIKZ_SNIPPETS[0];
  const wrap = el('div', { className: 'split2' });
  const list = el('div', { className: 'list' });
  const right = el('div');
  const code = el('textarea', { style: 'height:210px', id: 'tikzCode' });
  const canvas = el('canvas', { style: 'max-width:100%;background:#fff;border-radius:4px;margin-top:6px' });
  const msg = el('div', { style: 'font-size:12px;color:var(--muted);min-height:18px;margin-top:4px;white-space:pre-wrap' });
  const wrapFig = el('input', { type: 'checkbox', checked: true });
  right.append(code, el('div', { style: 'margin-top:6px;display:flex;gap:10px;align-items:center' }, (() => { const b = el('button', { textContent: '▶ Önizle', id: 'tikzPreview' }); b.onclick = preview; return b; })(), el('label', { className: 'chk' }, wrapFig, 'figure ortamına sar')), msg, canvas);
  wrap.append(list, right);

  const pick = (s) => { cur = s; code.value = s.code; [...list.children].forEach((d) => d.classList.toggle('sel', d.dataset.id === s.id)); canvas.width = canvas.height = 0; msg.textContent = `Gerekli paketler: ${[...s.packages, ...(s.libs.length ? ['tikz kütüphaneleri: ' + s.libs.join(', ')] : [])].join(', ')}`; };
  for (const s of TIKZ_SNIPPETS) { const d = el('div', { textContent: s.name }); d.dataset.id = s.id; d.onclick = () => pick(s); list.append(d); }
  pick(cur);

  async function preview() {
    msg.textContent = 'Derleniyor…';
    try {
      const r = await jpost(`${S.P()}/snippet-preview`, { code: code.value, packages: cur.packages, libs: cur.libs, pre: cur.pre || [] });
      if (!r.ok) { msg.textContent = 'Derleme hatası:\n' + (r.issues.map((i) => i.message).join('\n') || r.log.slice(-400)); canvas.width = canvas.height = 0; return; }
      msg.textContent = 'Önizleme hazır.';
      await renderFirstPage(r.pdf, canvas);
    } catch (e) { msg.textContent = e.message; }
  }

  modal({ title: 'TikZ / pgfplots galerisi', content: wrap, wide: true, buttons: [{ label: 'İptal' }, { label: 'Belgeye ekle', id: 'ok', primary: true, onClick: async () => {
    const need = cur.packages.map((name) => ({ name }));
    if (cur.libs.length) need.push({ name: 'tikzlib', line: `\\usetikzlibrary{${cur.libs.join(',')}}`, test: new RegExp(`\\\\usetikzlibrary\\{[^}]*${cur.libs[0].replace('.', '\\.')}`) });
    for (const l of cur.pre || []) need.push({ name: 'pre-' + l, line: l, test: new RegExp(l.replace(/[\\{}.()*+?^$|[\]]/g, '\\$&')) });
    await S.ensurePackages(need);
    const body = wrapFig.checked ? `\\begin{figure}[htbp]\n  \\centering\n${code.value.split('\n').map((l) => '  ' + l).join('\n')}\n  \\caption{}\n  \\label{fig:${cur.id}}\n\\end{figure}` : code.value;
    S.insertCode(body + '\n');
    toast('Eklendi');
  } }] });
}
