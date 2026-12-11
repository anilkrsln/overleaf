import { S } from '../state.js';
import { modal } from '../dialogs.js';

const score = (q, s) => { // ardışık olmayan eşleşme puanı (-1: yok)
  q = q.toLowerCase(); s = s.toLowerCase();
  let i = 0, sc = 0, last = -2;
  for (const ch of q) { const j = s.indexOf(ch, i); if (j < 0) return -1; sc += j === last + 1 ? 3 : 1; last = j; i = j + 1; }
  return sc - s.length * 0.01;
};

// items: [{label, hint?, run}]
export function openPalette(items) {
  const wrap = document.createElement('div'); wrap.id = 'palette';
  const q = Object.assign(document.createElement('input'), { placeholder: 'Dosya adı ya da komut yazın…' });
  const list = document.createElement('div'); list.className = 'list';
  wrap.append(q, list);
  let shown = [], idx = 0;
  const paint = () => {
    shown = (q.value ? items.map((it) => ({ it, s: score(q.value, it.label) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.it) : items).slice(0, 60);
    idx = Math.min(idx, Math.max(0, shown.length - 1));
    list.replaceChildren();
    shown.forEach((it, i) => {
      const d = document.createElement('div'); d.className = i === idx ? 'sel' : ''; d.textContent = it.label;
      if (it.hint) { const s = document.createElement('small'); s.textContent = it.hint; d.append(s); }
      d.onclick = () => { m.close(); it.run(); };
      list.append(d);
    });
  };
  q.oninput = () => { idx = 0; paint(); };
  q.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { idx = Math.min(shown.length - 1, idx + 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && shown[idx]) { e.preventDefault(); m.close(); shown[idx].run(); }
  };
  const m = modal({ content: wrap, buttons: [] });
  paint(); q.focus();
}
