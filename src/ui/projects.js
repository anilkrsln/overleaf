import { S, $ } from '../state.js';
import { api, jpost } from '../api.js';
import { modal, askText, askConfirm, tell, bindMenu, toast } from '../dialogs.js';
import { openHistory } from './history.js';
import { openGit, openDoi, openWordCount, openTrash } from './misc.js';

const enc = encodeURIComponent;
export let showArchived = localStorage.getItem('showArchived') === '1';

export async function newProjectDialog() {
  const templates = [{ id: 'bos', name: 'Boş proje', description: 'Boş bir main.tex.' }, ...(await api('/api/templates'))];
  let chosen = templates.find((t) => t.id === 'makale-tr') ? 'makale-tr' : templates[0].id;
  const wrap = document.createElement('div');
  const lbl = document.createElement('label'); lbl.style.flexDirection = 'column'; lbl.style.alignItems = 'stretch'; lbl.append('Proje adı');
  const name = document.createElement('input'); name.id = 'npName'; lbl.append(name); wrap.append(lbl);
  const grid = document.createElement('div'); grid.className = 'grid'; grid.style.marginTop = '10px'; grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(150px, 1fr))';
  const desc = document.createElement('div'); desc.style.cssText = 'margin-top:8px;color:var(--muted);font-size:12px;min-height:32px';
  const paint = () => {
    grid.replaceChildren();
    for (const t of templates) {
      const c = document.createElement('div'); c.className = 'cell' + (t.id === chosen ? ' sel' : ''); c.dataset.id = t.id; c.textContent = t.name; c.style.padding = '10px';
      c.onclick = () => { chosen = t.id; paint(); };
      grid.append(c);
    }
    desc.textContent = templates.find((t) => t.id === chosen)?.description || '';
  };
  paint(); wrap.append(grid, desc);
  const m = modal({ title: 'Yeni proje', content: wrap, buttons: [{ label: 'İptal' }, { label: 'Oluştur', id: 'ok', primary: true, onClick: async () => {
    const n = name.value.trim(); if (!n) { name.focus(); return false; }
    try { await jpost('/api/projects', { name: n, template: chosen }); await S.refreshProjects(n); } catch (e) { toast(e.message); return false; }
  } }] });
  name.focus();
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.el.querySelector('[data-act=ok]').click(); });
}

async function renameProject() {
  const n = await askText('Projeyi yeniden adlandır', 'Yeni ad', S.project); if (!n || n === S.project) return;
  await S.saveNow();
  try { await jpost(`${S.P()}/rename-project`, { name: n }); await S.refreshProjects(n); } catch (e) { tell(e.message, 'Hata'); }
}
async function duplicateProject() {
  const n = await askText('Projeyi kopyala', 'Kopyanın adı', S.project + ' kopya'); if (!n) return;
  await S.saveNow();
  try { await jpost(`${S.P()}/duplicate`, { name: n }); await S.refreshProjects(n); } catch (e) { tell(e.message, 'Hata'); }
}
async function toggleArchive() {
  await S.saveNow();
  S.settings = await jpost(`${S.P()}/settings`, { archived: !S.settings.archived }, 'PUT');
  const hide = S.settings.archived && !showArchived;
  toast(S.settings.archived ? 'Arşivlendi' : 'Arşivden çıkarıldı');
  if (hide) S.project = '';
  await S.refreshProjects(hide ? undefined : S.project);
}
async function deleteProject() {
  if (!(await askConfirm(`"${S.project}" projesi çöp kutusuna taşınsın mı? Çöp kutusundan geri alabilirsiniz.`, { ok: 'Çöp kutusuna taşı', danger: true, title: 'Projeyi sil' }))) return;
  await api(S.P(), { method: 'DELETE' });
  S.project = ''; await S.refreshProjects();
}
async function importZip() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.zip,application/zip';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const n = await askText('ZIP içe aktar', 'Proje adı', f.name.replace(/\.zip$/i, '')); if (!n) return;
    try {
      const r = await api(`/api/import?name=${enc(n)}`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: f });
      toast(`${r.files} dosya içe aktarıldı`); await S.refreshProjects(n);
    } catch (e) { tell(e.message, 'İçe aktarma başarısız'); }
  };
  inp.click();
}

export function setupProjectMenu() {
  bindMenu($('projMenuBtn'), $('projMenu'), () => [
    { label: 'Yeniden adlandır…', onClick: renameProject },
    { label: 'Kopyala…', onClick: duplicateProject },
    { label: S.settings.archived ? 'Arşivden çıkar' : 'Arşivle', onClick: toggleArchive },
    '-',
    { label: 'ZIP’ten proje içe aktar…', onClick: importZip },
    { label: 'Sürüm geçmişi…', onClick: openHistory },
    { label: 'Kelime sayısı', onClick: openWordCount },
    { label: 'GitHub / uzak depo…', onClick: openGit },
    { label: 'DOI’den kaynak ekle…', onClick: openDoi },
    '-',
    { label: 'Arşivlenenleri göster', checked: showArchived, keepOpen: true, onClick: () => { showArchived = !showArchived; localStorage.setItem('showArchived', showArchived ? '1' : '0'); S.refreshProjects(S.project); } },
    { label: 'Çöp kutusu…', onClick: openTrash },
    '-',
    { label: 'Projeyi sil…', onClick: deleteProject },
  ]);
}
