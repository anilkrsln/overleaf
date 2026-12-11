import { S } from '../state.js';
import { modal } from '../dialogs.js';
import { parseTable, tableCode } from '../codegen.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export function openTableDialog(initialText = '') {
  const wrap = el('div');
  const grid = el('div', { id: 'tableGrid' });
  const gridLabel = el('div', { textContent: 'Boyut seçin ya da aşağıya tablo yapıştırın', style: 'margin:4px 0;color:var(--muted);font-size:12px' });
  const cells = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 10; c++) { const s = el('span'); s.dataset.r = r + 1; s.dataset.c = c + 1; cells.push(s); grid.append(s); }
  const data = el('textarea', { value: initialText, placeholder: 'Excel/LibreOffice’ten kopyalanan hücreleri ya da CSV’yi buraya yapıştırın…', id: 'tblData' });
  const o = {
    header: el('input', { type: 'checkbox', checked: true }), booktabs: el('input', { type: 'checkbox', checked: true }), float: el('input', { type: 'checkbox', checked: true }),
    escape: el('input', { type: 'checkbox', checked: true }), align: el('select'), caption: el('input'), label: el('input', { placeholder: 'tab:etiket' }),
  };
  for (const [v, t] of [['l', 'Sola'], ['c', 'Ortaya'], ['r', 'Sağa']]) o.align.add(new Option(t, v));
  const code = el('pre', { id: 'tblCode' });
  const build = () => {
    const rows = parseTable(data.value);
    if (!rows.length) { code.textContent = '(tablo boş)'; return null; }
    const c = tableCode(rows, { header: o.header.checked, booktabs: o.booktabs.checked, floatEnv: o.float.checked, escape: o.escape.checked, align: o.align.value, caption: o.caption.value, label: o.label.value });
    code.textContent = c; return c;
  };
  const paintGrid = (r, c) => cells.forEach((s) => s.classList.toggle('on', +s.dataset.r <= r && +s.dataset.c <= c));
  grid.onmouseover = (e) => { if (e.target.dataset.r) { paintGrid(+e.target.dataset.r, +e.target.dataset.c); gridLabel.textContent = `${e.target.dataset.r} satır × ${e.target.dataset.c} sütun`; } };
  grid.onclick = (e) => {
    if (!e.target.dataset.r) return;
    const r = +e.target.dataset.r, c = +e.target.dataset.c;
    data.value = Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => (i === 0 ? `Başlık ${j + 1}` : '')).join('\t')).join('\n');
    build();
  };
  data.oninput = build; Object.values(o).forEach((i) => { i.oninput = build; i.onchange = build; });
  const chk = (t, i) => el('label', { className: 'chk' }, i, t);
  const opts = el('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;margin:8px 0' }, chk('İlk satır başlık', o.header), chk('booktabs çizgileri', o.booktabs), chk('table ortamı (başlık/etiket)', o.float), chk('Özel karakterleri kaçır (% & _ …)', o.escape),
    el('label', {}, 'Hizalama', o.align), el('label', {}, 'Başlık', o.caption), el('label', {}, 'Etiket', o.label));
  wrap.append(grid, gridLabel, data, opts, code);
  build();
  modal({ title: 'Tablo ekle', content: wrap, wide: true, buttons: [{ label: 'İptal' }, { label: 'Ekle', id: 'ok', primary: true, onClick: async () => {
    const c = build(); if (!c) return false;
    if (o.booktabs.checked) await S.ensurePackages([{ name: 'booktabs' }]);
    S.insertCode(c + '\n');
  } }] });
}
