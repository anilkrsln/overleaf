import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { MergeView } from '@codemirror/merge';
import { oneDark } from '@codemirror/theme-one-dark';
import { S } from '../state.js';
import { api, jpost } from '../api.js';
import { modal, askText, askConfirm, tell, toast } from '../dialogs.js';

const enc = encodeURIComponent;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const STATUS = { A: 'eklendi', M: 'değişti', D: 'silindi', R: 'taşındı' };

export async function openHistory() {
  await S.saveNow();
  const wrap = el('div', { className: 'split2' });
  const left = el('div', { className: 'list' });
  const right = el('div');
  wrap.append(left, right);
  let commits = [], sel = null, merge = null, compareCurrent = false;

  const fileAt = async (hash, p) => (hash ? (await api(`${S.P()}/history/file?hash=${hash}&path=${enc(p)}`)) : { missing: true });
  const text = (r) => (r.missing || r.binary ? '' : r.content);

  async function showDiff(c, f, box) {
    merge?.destroy(); box.replaceChildren();
    try { await renderDiff(c, f, box); } catch (e) { box.textContent = 'Fark gösterilemedi: ' + e.message; }
  }
  async function renderDiff(c, f, box) {
    const after = compareCurrent
      ? await api(`${S.P()}/file?path=${enc(f.path)}`).then((r) => (r.binary ? '' : r.content), () => '')
      : text(await fileAt(c.hash, f.path));
    const base = compareCurrent ? text(await fileAt(c.hash, f.path)) : text(await fileAt(c.parent, f.status === 'R' ? f.from : f.path));
    const ext = [oneDark, EditorView.editable.of(false), EditorState.readOnly.of(true), EditorView.lineWrapping];
    merge = new MergeView({ a: { doc: base, extensions: ext }, b: { doc: after, extensions: ext }, parent: box, highlightChanges: true, gutter: true });
  }

  async function select(c) {
    sel = c;
    [...left.children].forEach((x) => x.classList.toggle('sel', x.dataset.h === c.hash));
    right.replaceChildren(el('div', { textContent: 'Yükleniyor…' }));
    const files = await api(`${S.P()}/history/commit?hash=${c.hash}`);
    const head = el('div', { style: 'margin-bottom:8px' });
    head.append(el('b', { textContent: c.message }), el('div', { textContent: new Date(c.time).toLocaleString('tr') + ' · ' + c.hash, style: 'color:var(--muted);font-size:12px' }));
    const cmp = el('label', { className: 'chk', style: 'margin:6px 0' }); const cb = el('input', { type: 'checkbox', checked: compareCurrent }); cmp.append(cb, 'Şimdiki hâlle karşılaştır');
    const fl = el('div', { className: 'list', style: 'max-height:140px;margin-bottom:8px' });
    const box = el('div', { className: 'mergeBox' });
    const acts = el('div', { className: 'row', style: 'justify-content:flex-start;flex-wrap:wrap' });
    let curFile = null;
    const pick = (f, node) => { curFile = f; [...fl.children].forEach((x) => x.classList.remove('sel')); node.classList.add('sel'); showDiff(c, f, box); restoreBtn.disabled = false; };
    for (const f of files) {
      const row = el('div'); row.append(el('span', { className: `st-${f.status}`, textContent: `${STATUS[f.status] || f.status} ` }), f.path);
      row.onclick = () => pick(f, row); fl.append(row);
    }
    if (!files.length) fl.append(el('div', { textContent: 'Bu sürümde dosya değişikliği yok.' }));
    cb.onchange = () => { compareCurrent = cb.checked; if (curFile) showDiff(c, curFile, box); };
    const restoreBtn = el('button', { textContent: 'Seçili dosyayı bu sürümden geri yükle', disabled: true });
    restoreBtn.onclick = async () => {
      if (!curFile || !(await askConfirm(`"${curFile.path}" bu sürümdeki hâline döndürülsün mü? (Mevcut hâli önce otomatik kaydedilir.)`))) return;
      try { await jpost(`${S.P()}/history/restore`, { hash: c.hash, path: curFile.path }); toast('Dosya geri yüklendi'); await S.loadTree(); await S.reloadCurrent(); load(); } catch (e) { tell(e.message, 'Hata'); }
    };
    const restoreAll = el('button', { textContent: 'Tüm projeyi bu sürüme döndür' });
    restoreAll.onclick = async () => {
      if (!(await askConfirm('Proje bu sürüme döndürülsün mü? Sonradan eklenen dosyalar kaldırılır; mevcut hâl önce otomatik kaydedilir, yani geri alınabilir.', { danger: true, ok: 'Geri yükle' }))) return;
      try { await jpost(`${S.P()}/history/restore`, { hash: c.hash }); toast('Proje geri yüklendi'); await S.loadTree(); await S.reloadCurrent(); load(); } catch (e) { tell(e.message, 'Hata'); }
    };
    const zip = el('button', { textContent: 'Bu sürümü ZIP indir' }); zip.onclick = () => { location.href = `${S.P()}/history/zip?hash=${c.hash}`; };
    const tag = el('button', { textContent: 'Etiketle…' });
    tag.onclick = async () => { const n = await askText('Sürümü etiketle', 'Etiket adı (örn. Birinci Taslak)'); if (!n) return; try { await jpost(`${S.P()}/history/tag`, { name: n }); toast('Etiketlendi (mevcut hâl)'); load(); } catch (e) { tell(e.message); } };
    acts.append(restoreBtn, restoreAll, zip, tag);
    right.replaceChildren(head, cmp, fl, box, acts);
    if (files.length) pick(files[0], fl.children[0]);
  }

  async function load() {
    commits = await api(`${S.P()}/history`);
    left.replaceChildren();
    if (!commits.length) left.append(el('div', { textContent: 'Henüz sürüm yok. “Şimdi sürüm kaydet” ile başlayın; ayrıca düzenlemelerden ~45 sn sonra otomatik kaydedilir.' }));
    for (const c of commits) {
      const d = el('div'); d.dataset.h = c.hash;
      d.append(c.message, ...c.tags.map((t) => el('span', { className: 'tag', textContent: t })), el('small', { textContent: new Date(c.time).toLocaleString('tr') }));
      d.onclick = () => select(c); left.append(d);
    }
    if (commits.length) select(sel && commits.find((x) => x.hash === sel.hash) || commits[0]);
  }
  await load();
  modal({ title: 'Sürüm geçmişi', content: wrap, wide: true, onClose: () => merge?.destroy(), buttons: [
    { label: 'Şimdi sürüm kaydet', primary: true, onClick: async () => { const m = await askText('Sürüm kaydet', 'Açıklama (isteğe bağlı)', ''); if (m === null) return false; const r = await jpost(`${S.P()}/history/snapshot`, { message: m || 'Elle kaydedilen sürüm' }); toast(r.committed ? 'Sürüm kaydedildi' : 'Değişiklik yok'); await load(); return false; } },
    { label: 'Kapat' },
  ] });
}
