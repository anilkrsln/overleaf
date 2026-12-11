import { S, $ } from '../state.js';
import { api, jpost } from '../api.js';
import { modal, askText, askConfirm, tell, toast } from '../dialogs.js';

const enc = encodeURIComponent;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export async function openWordCount() {
  await S.saveNow();
  let r;
  try { r = await api(`${S.P()}/wordcount`); } catch (e) { return tell(e.message, 'Kelime sayısı'); }
  const wrap = el('div');
  wrap.append(el('h2', { textContent: r.total == null ? '—' : `${r.total} kelime`, style: 'margin:4px 0 10px' }), el('pre', { textContent: r.text }));
  modal({ title: 'Kelime sayısı (texcount)', content: wrap, wide: true });
}

export async function openTrash() {
  const wrap = el('div');
  const list = el('div', { className: 'list' }); wrap.append(list);
  const paint = async () => {
    const items = await api('/api/trash');
    list.replaceChildren();
    if (!items.length) list.append(el('div', { textContent: 'Çöp kutusu boş.' }));
    for (const it of items) {
      const row = el('div');
      row.append(el('b', { textContent: it.name }), el('small', { textContent: new Date(it.time).toLocaleString('tr') }));
      const b1 = el('button', { textContent: 'Geri yükle' }); b1.style.marginRight = '6px';
      b1.onclick = async () => {
        try { const r = await jpost(`/api/trash/${enc(it.id)}/restore`, {}); toast('Geri yüklendi'); await S.refreshProjects(r.name); paint(); }
        catch (e) { if (e.status === 409) { const n = await askText('İsim çakışması', 'Başka bir ad verin', it.name + ' (geri yüklenen)'); if (n) { try { const r = await jpost(`/api/trash/${enc(it.id)}/restore`, { name: n }); await S.refreshProjects(r.name); paint(); } catch (e2) { tell(e2.message); } } } else tell(e.message); }
      };
      const b2 = el('button', { textContent: 'Kalıcı sil', className: 'danger' });
      b2.onclick = async () => { if (await askConfirm(`"${it.name}" kalıcı olarak silinsin mi?`, { danger: true, ok: 'Kalıcı sil' })) { await api(`/api/trash/${enc(it.id)}`, { method: 'DELETE' }); paint(); } };
      row.append(el('div', { style: 'margin-top:4px' }, b1, b2)); list.append(row);
    }
  };
  await paint();
  modal({ title: 'Çöp kutusu', content: wrap, buttons: [{ label: 'Çöpü boşalt', danger: true, onClick: async () => { if (!(await askConfirm('Çöp kutusundaki her şey kalıcı silinsin mi?', { danger: true, ok: 'Boşalt' }))) return false; await api('/api/trash', { method: 'DELETE' }); return false; } }, { label: 'Kapat' }] });
}

export async function openGit() {
  let remote = (await api(`${S.P()}/git/remote`)).url || '';
  const wrap = el('div');
  const inp = el('input', { value: remote, placeholder: 'git@github.com:kullanici/depo.git veya https://…', style: 'width:100%' });
  const out = el('pre', { textContent: 'Gönderim/çekme için sistemdeki git kimlik bilgileri (SSH anahtarı ya da kimlik yardımcısı) kullanılır.' });
  wrap.append(el('label', { style: 'flex-direction:column;align-items:stretch' }, 'Uzak depo adresi (origin)', inp), out);
  const run = async (what) => {
    out.textContent = (what === 'push' ? 'Gönderiliyor…' : 'Çekiliyor…');
    try {
      if (inp.value.trim() !== remote) { await jpost(`${S.P()}/git/remote`, { url: inp.value.trim() }); remote = inp.value.trim(); }
      const r = await jpost(`${S.P()}/git/${what}`, {});
      out.textContent = r.output || 'Tamam.';
      if (what === 'pull') { await S.loadTree(); await S.reloadCurrent(); }
    } catch (e) { out.textContent = 'Hata: ' + e.message; }
  };
  modal({ title: 'GitHub / uzak depo', content: wrap, wide: true, buttons: [
    { label: 'Adresi kaydet', onClick: async () => { try { await jpost(`${S.P()}/git/remote`, { url: inp.value.trim() }); remote = inp.value.trim(); out.textContent = 'Kaydedildi.'; } catch (e) { out.textContent = 'Hata: ' + e.message; } return false; } },
    { label: '⬇ Çek (pull)', onClick: async () => { await run('pull'); return false; } },
    { label: '⬆ Gönder (push)', primary: true, onClick: async () => { await run('push'); return false; } },
    { label: 'Kapat' },
  ] });
}

export async function openDoi() {
  const doi = await askText('DOI’den kaynak ekle', 'DOI (örn. 10.1038/nature14539)', '', { ok: 'Ekle' });
  if (!doi) return;
  const symbols = await api(`${S.P()}/symbols`);
  const bib = symbols.files.find((f) => /\.bib$/i.test(f)) || 'kaynaklar.bib';
  try {
    const r = await jpost(`${S.P()}/doi`, { doi, file: bib });
    toast(`${bib} dosyasına eklendi: ${r.key}`); S.loadTree(); S.invalidateSymbols?.();
    return r.key;
  } catch (e) { tell(e.message, 'DOI eklenemedi'); }
}

// ---------- Sembol paleti ----------
export async function openSymbols(onPick) {
  const { SYMBOLS } = await import('../codegen.js');
  const katex = (await import('katex')).default;
  const wrap = el('div');
  const q = el('input', { placeholder: 'Ara (örn. alpha, ok, ≤)…', style: 'width:100%;margin-bottom:8px' });
  const box = el('div'); wrap.append(q, box);
  const paint = () => {
    box.replaceChildren();
    const f = q.value.trim().toLowerCase();
    for (const [cat, list] of SYMBOLS) {
      const items = list.filter(([c, ch]) => !f || c.toLowerCase().includes(f) || ch.includes(f) || cat.toLowerCase().includes(f));
      if (!items.length) continue;
      box.append(el('h4', { textContent: cat, style: 'margin:10px 0 4px' }));
      const g = el('div', { className: 'symgrid' });
      for (const [c] of items) {
        const k = el('div', { className: 'k' });
        try { k.innerHTML = katex.renderToString(c, { throwOnError: false }); } catch { k.textContent = c; }
        const d = el('div', { title: c }, k, el('span', { textContent: c }));
        d.onclick = () => { m.close(); onPick(c); };
        g.append(d);
      }
      box.append(g);
    }
  };
  q.oninput = paint; paint();
  const m = modal({ title: 'Semboller', content: wrap, wide: true });
  q.focus();
}
