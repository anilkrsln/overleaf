// Basit modal yardımcıları (prompt/confirm yerine).
export function modal({ title, content, buttons = [{ label: 'Kapat' }], wide = false, onClose }) {
  const dlg = document.createElement('dialog');
  if (wide) dlg.className = 'wide';
  if (title) { const h = document.createElement('h3'); h.textContent = title; dlg.append(h); }
  const body = document.createElement('div'); body.className = 'body';
  if (typeof content === 'string') body.textContent = content; else if (content) body.append(content);
  dlg.append(body);
  const row = document.createElement('div'); row.className = 'row';
  const api = { el: dlg, body, close: (v) => dlg.close(v) };
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.textContent = b.label; if (b.primary) btn.className = 'primary'; if (b.danger) btn.className = 'danger';
    btn.dataset.act = b.id || b.label;
    btn.onclick = async () => { if (b.onClick) { const keep = await b.onClick(api); if (keep === false) return; } dlg.close(b.id || b.label); };
    row.append(btn);
  }
  if (buttons.length) dlg.append(row);
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(dlg.returnValue); });
  document.body.append(dlg);
  dlg.showModal();
  return api;
}

export const askText = (title, label, value = '', { multiline = false, ok = 'Tamam' } = {}) => new Promise((resolve) => {
  const wrap = document.createElement('div');
  const l = document.createElement('label'); l.style.flexDirection = 'column'; l.style.alignItems = 'stretch';
  l.append(label);
  const inp = document.createElement(multiline ? 'textarea' : 'input'); inp.value = value; inp.id = 'askInput';
  l.append(inp); wrap.append(l);
  let result = null;
  const m = modal({ title, content: wrap, buttons: [{ label: 'İptal', id: 'cancel' }, { label: ok, id: 'ok', primary: true, onClick: () => { result = inp.value; } }], onClose: () => resolve(result) });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); result = inp.value; m.close('ok'); } });
  inp.focus(); inp.select?.();
});

export const askConfirm = (message, { ok = 'Evet', danger = false, title = 'Onay' } = {}) => new Promise((resolve) => {
  let result = false;
  modal({ title, content: message, buttons: [{ label: 'Vazgeç', id: 'cancel' }, { label: ok, id: 'ok', primary: !danger, danger, onClick: () => { result = true; } }], onClose: () => resolve(result) });
});

export const tell = (message, title = 'Bilgi') => new Promise((resolve) => modal({ title, content: message, buttons: [{ label: 'Tamam', primary: true }], onClose: () => resolve() }));

let toastTimer;
export function toast(msg, ms = 2500) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// Açılır menü: düğmeye bağlı, dışarı tıklayınca kapanır. items: [{label, onClick, checked?} | '-' | {html: Node}]
export function bindMenu(btn, menu, build) {
  const close = () => { menu.hidden = true; };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menu.hidden) return close();
    document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
    menu.replaceChildren();
    for (const it of build()) {
      if (it === '-') { menu.append(document.createElement('hr')); continue; }
      if (it.node) { menu.append(it.node); continue; }
      const b = document.createElement('button');
      b.textContent = (it.checked === undefined ? '' : it.checked ? '☑ ' : '☐ ') + it.label;
      b.onclick = (ev) => { ev.stopPropagation(); if (!it.keepOpen) close(); it.onClick(); };
      menu.append(b);
    }
    menu.hidden = false;
  });
  document.addEventListener('click', close);
}
