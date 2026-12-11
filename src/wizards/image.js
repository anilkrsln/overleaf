import { S } from '../state.js';
import { api, jpost } from '../api.js';
import { modal, toast, tell } from '../dialogs.js';
import { figureCode } from '../codegen.js';
import { uploadFile } from '../upload.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const RASTER_OR_VEC = /\.(png|jpe?g|gif|webp|svg|pdf)$/i;
const slug = (n) => n.replace(/[^\w.\-]+/g, '_');

// Görsel ekleme sihirbazı: bilgisayardan / projeden / URL'den
export async function openImageWizard(initialFile = null) {
  let tab = initialFile ? 'upload' : 'upload';
  let source = initialFile ? { kind: 'file', file: initialFile } : null;
  const symbols = await api(`${S.P()}/symbols`).catch(() => ({ images: [] }));
  const wrap = el('div');
  const tabs = el('div', { className: 'tabs' });
  const pane = el('div');
  const f = {
    name: el('input', { placeholder: 'dosya-adi.png' }), folder: el('input', { value: 'images' }),
    width: el('input', { type: 'range', min: 10, max: 100, value: 80 }), wlab: el('span', { textContent: '80%' }),
    caption: el('input', { placeholder: 'Şekil başlığı (isteğe bağlı)' }), label: el('input', { placeholder: 'fig:etiket' }),
    pos: el('select'), graphicx: el('input', { type: 'checkbox', checked: true }),
  };
  for (const [v, t] of [['htbp', 'Otomatik (htbp)'], ['H', 'Tam burada (H)'], ['t', 'Sayfa üstü (t)'], ['b', 'Sayfa altı (b)'], ['h', 'Mümkünse burada (h)']]) f.pos.add(new Option(t, v));
  f.width.oninput = () => { f.wlab.textContent = f.width.value + '%'; };
  f.name.oninput = () => { if (!f.label.dataset.touched) f.label.value = 'fig:' + slug(f.name.value).replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_'); };
  f.label.oninput = () => { f.label.dataset.touched = '1'; };
  const row = (label, ...c) => el('label', {}, label, el('span', { style: 'display:flex;gap:8px;align-items:center' }, ...c));
  const preview = el('div', { style: 'min-height:90px;display:flex;align-items:center;justify-content:center;border:1px dashed var(--line2);border-radius:6px;margin:8px 0;padding:6px' });

  const setSource = (s) => {
    source = s;
    preview.replaceChildren();
    if (!s) { preview.textContent = 'Henüz görsel seçilmedi'; return; }
    if (s.kind === 'url') { preview.textContent = s.url; if (!f.name.value) f.name.value = slug(decodeURIComponent(s.url.split('?')[0].split('/').pop() || 'gorsel.png')); return; }
    const src = s.kind === 'file' ? URL.createObjectURL(s.file) : `${S.P()}/raw?path=${encodeURIComponent(s.path)}`;
    if (/\.pdf$/i.test(s.kind === 'file' ? s.file.name : s.path)) preview.textContent = '(PDF görseli)'; else preview.append(el('img', { src, style: 'max-width:100%;max-height:140px' }));
    if (s.kind === 'file') f.name.value = slug(s.file.name || 'gorsel.png');
    if (s.kind === 'project') f.name.value = s.path.split('/').pop();
    f.name.dispatchEvent(new Event('input'));
  };

  const paintTab = () => {
    tabs.replaceChildren();
    for (const [id, t] of [['upload', 'Bilgisayardan'], ['project', 'Projeden'], ['url', 'URL’den']]) {
      const b = el('button', { type: 'button', textContent: t, className: tab === id ? 'on' : '' }); b.onclick = () => { tab = id; paintTab(); }; tabs.append(b);
    }
    pane.replaceChildren();
    if (tab === 'upload') {
      const inp = el('input', { type: 'file', accept: 'image/*,.pdf,.svg', id: 'iwFile' });
      inp.onchange = () => inp.files[0] && setSource({ kind: 'file', file: inp.files[0] });
      pane.append(inp, el('div', { textContent: 'İpucu: görseli doğrudan editöre yapıştırabilir ya da sürükleyebilirsiniz.', style: 'color:var(--muted);font-size:12px;margin-top:4px' }));
    } else if (tab === 'project') {
      const g = el('div', { className: 'grid', style: 'max-height:200px;overflow:auto' });
      const imgs = symbols.images.filter((p) => RASTER_OR_VEC.test(p));
      if (!imgs.length) g.append(el('div', { textContent: 'Projede görsel yok.' }));
      for (const p of imgs) {
        const c = el('div', { className: 'cell' + (source?.path === p ? ' sel' : '') }); c.dataset.path = p;
        if (/\.(png|jpe?g|gif|webp|svg)$/i.test(p)) c.append(el('img', { src: `${S.P()}/raw?path=${encodeURIComponent(p)}` }));
        c.append(p.split('/').pop());
        c.onclick = () => { setSource({ kind: 'project', path: p }); g.querySelectorAll('.cell').forEach((x) => x.classList.toggle('sel', x === c)); };
        g.append(c);
      }
      pane.append(g);
    } else {
      const u = el('input', { placeholder: 'https://…/gorsel.png', style: 'width:100%', id: 'iwUrl' });
      u.oninput = () => u.value.trim() && setSource({ kind: 'url', url: u.value.trim() });
      pane.append(u, el('div', { textContent: 'Görsel sunucu tarafında indirilip projeye kaydedilir (png/jpg/gif/webp/svg/pdf, en çok 30 MB).', style: 'color:var(--muted);font-size:12px;margin-top:4px' }));
    }
    if (tab !== 'project') { /* kaynak korunur */ }
  };

  const opts = el('fieldset');
  opts.append(el('legend', { textContent: 'Ekleme seçenekleri' }),
    row('Dosya adı', f.name), row('Klasör', f.folder), row('Genişlik', f.width, f.wlab),
    row('Başlık', f.caption), row('Etiket', f.label), row('Konum', f.pos),
    el('label', { className: 'chk' }, f.graphicx, 'graphicx paketi yoksa önsöze ekle'));
  wrap.append(tabs, pane, preview, opts);
  paintTab(); setSource(source);

  modal({ title: 'Görsel ekle', content: wrap, wide: true, buttons: [{ label: 'İptal' }, { label: 'Ekle', id: 'ok', primary: true, onClick: async () => {
    if (!source) { toast('Önce bir görsel seçin'); return false; }
    const name = slug(f.name.value || '');
    if (!name) { toast('Dosya adı boş'); return false; }
    const folder = f.folder.value.trim().replace(/^\/+|\/+$/g, '');
    let path = source.kind === 'project' ? source.path : (folder ? folder + '/' : '') + name;
    try {
      if (source.kind === 'file') path = await uploadFile(path, source.file, { onConflict: 'rename' });
      else if (source.kind === 'url') {
        for (let i = 0; ; i++) {
          const p = i ? path.replace(/(\.[^.]+)?$/, `-${i}$1`) : path;
          try { await jpost(`${S.P()}/fetch-url`, { url: source.url, path: p }); path = p; break; } catch (e) { if (e.status !== 409 || i > 20) throw e; }
        }
      }
      if (/\.svg$/i.test(path)) {
        try { path = (await jpost(`${S.P()}/convert-svg`, { path })).path; toast('SVG, PDF’e dönüştürüldü'); }
        catch (e) { await tell('SVG dosyası LaTeX’te doğrudan kullanılamaz ve dönüştürülemedi: ' + e.message, 'Uyarı'); }
      }
      if (f.graphicx.checked) await S.ensurePackages([{ name: 'graphicx' }]);
      S.insertCode(figureCode(path, { width: (f.width.value / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, ''), caption: f.caption.value, label: f.label.value || undefined, position: f.pos.value }) + '\n');
      S.loadTree(); S.invalidateSymbols?.();
    } catch (e) { tell(e.message, 'Görsel eklenemedi'); return false; }
  } }] });
}
