import { S } from '../state.js';
import { api, jpost } from '../api.js';
import { modal, askConfirm, toast } from '../dialogs.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export function openSearch(initial = '') {
  const wrap = el('div');
  const q = el('input', { placeholder: 'Projede ara…', value: initial, style: 'width:100%' });
  const opts = el('div', { style: 'display:flex;gap:14px;margin:8px 0' });
  const rx = el('input', { type: 'checkbox' }), cs = el('input', { type: 'checkbox' });
  opts.append(el('label', { className: 'chk' }, rx, 'Düzenli ifade'), el('label', { className: 'chk' }, cs, 'Büyük/küçük harf'));
  const info = el('div', { style: 'color:var(--muted);font-size:12px;margin-bottom:6px' });
  const list = el('div', { className: 'list', style: 'max-height:50vh' });
  wrap.append(q, opts, info, list);
  let timer;
  const run = async () => {
    if (!q.value) { list.replaceChildren(); info.textContent = ''; return; }
    try {
      const r = await jpost(`${S.P()}/search`, { query: q.value, regex: rx.checked, caseSensitive: cs.checked });
      info.textContent = r.length >= 500 ? '500+ sonuç (ilk 500 gösteriliyor)' : `${r.length} sonuç`;
      list.replaceChildren();
      let lastFile = null;
      for (const h of r) {
        if (h.file !== lastFile) { list.append(el('div', { textContent: h.file, style: 'font-weight:600;background:var(--bg3);cursor:default' })); lastFile = h.file; }
        const d = el('div'); d.append(el('span', { textContent: h.line + '  ', style: 'color:var(--muted)' }), h.text.trim());
        d.onclick = async () => { m.close(); await S.openFile(h.file); S.gotoLine(h.line, h.col); };
        list.append(d);
      }
    } catch (e) { info.textContent = e.message; list.replaceChildren(); }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 200); };
  q.oninput = later; rx.onchange = run; cs.onchange = run;
  const m = modal({ title: 'Projede ara', content: wrap, wide: true });
  q.focus(); q.select(); if (initial) run();
}
