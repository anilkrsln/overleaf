import { S } from '../state.js';
import { jpost } from '../api.js';
import { modal, tell } from '../dialogs.js';
import { parseTable, pgfplotsCode } from '../codegen.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// CSV/TSV verisinden pgfplots grafiği: veriyi data/ klasörüne kaydeder, kodu ekler
export function openCsvPlot() {
  const wrap = el('div');
  const file = el('input', { type: 'file', accept: '.csv,.tsv,.txt' });
  const data = el('textarea', { placeholder: 'CSV/TSV verisini yapıştırın (ilk satır sütun adları)…', id: 'csvData' });
  const xsel = el('select'), ykids = el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' });
  const kind = el('select'); for (const [v, t] of [['line', 'Çizgi'], ['scatter', 'Nokta'], ['bar', 'Çubuk']]) kind.add(new Option(t, v));
  const xl = el('input'), yl = el('input'), title = el('input'), name = el('input', { value: 'veri', style: 'width:120px' });
  const info = el('div', { style: 'color:var(--muted);font-size:12px;margin:4px 0' });
  const row = (l, ...c) => el('label', {}, l, el('span', {}, ...c));
  let delim = ',';
  const rows = () => parseTable(data.value);
  const refresh = () => {
    const r = rows(); xsel.replaceChildren(); ykids.replaceChildren();
    if (r.length < 2) { info.textContent = 'En az bir başlık ve bir veri satırı gerekli.'; return; }
    delim = data.value.split('\n')[0].includes('\t') ? '\t' : (data.value.split('\n')[0].split(';').length > data.value.split('\n')[0].split(',').length ? ';' : ',');
    r[0].forEach((h, i) => { xsel.add(new Option(h, h)); if (i > 0) ykids.append(el('label', { className: 'chk' }, Object.assign(el('input', { type: 'checkbox', checked: i === 1 }), { value: h }), h)); });
    info.textContent = `${r.length - 1} satır, ${r[0].length} sütun`;
  };
  file.onchange = async () => { if (file.files[0]) { data.value = await file.files[0].text(); name.value = file.files[0].name.replace(/\.\w+$/, '').replace(/[^\w-]/g, '_'); refresh(); } };
  data.oninput = refresh;
  wrap.append(file, data, info, row('X sütunu', xsel), el('div', {}, 'Y sütunları:', ykids), row('Grafik türü', kind), row('X etiketi', xl), row('Y etiketi', yl), row('Başlık', title), row('Veri dosya adı', name));
  modal({ title: 'CSV’den grafik (pgfplots)', content: wrap, wide: true, buttons: [{ label: 'İptal' }, { label: 'Ekle', id: 'ok', primary: true, onClick: async () => {
    const r = rows(); const ys = [...ykids.querySelectorAll('input:checked')].map((i) => i.value);
    if (r.length < 2 || !xsel.value || !ys.length) { await tell('Veri, X sütunu ve en az bir Y sütunu gerekli.'); return false; }
    const path = `data/${(name.value || 'veri').replace(/[^\w-]/g, '_')}.csv`;
    try {
      await jpost(`${S.P()}/file?path=${encodeURIComponent(path)}`, { content: data.value.trim() + '\n' }, 'PUT');
      await S.ensurePackages([{ name: 'pgfplots' }, { name: 'pgfplotscompat', line: '\\pgfplotsset{compat=1.18}', test: /\\pgfplotsset\{[^}]*compat/ }]);
      S.insertCode(pgfplotsCode({ file: path, x: xsel.value, ys, kind: kind.value, xlabel: xl.value, ylabel: yl.value, title: title.value, delim, columns: r[0] }) + '\n');
      S.loadTree();
    } catch (e) { await tell(e.message, 'Eklenemedi'); return false; }
  } }] });
}
