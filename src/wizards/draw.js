import { S } from '../state.js';
import { modal, tell } from '../dialogs.js';
import { uploadFile } from '../upload.js';
import { figureCode } from '../codegen.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// Basit çizim aracı: kalem, çizgi, ok, dikdörtgen, elips, metin → PNG olarak projeye kaydedilir
export function openDrawing() {
  const W = 860, H = 460;
  const canvas = el('canvas', { id: 'drawCanvas', width: W, height: H });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  let tool = 'pen', color = '#1d4ed8', size = 3, fill = false;
  const undo = []; let snap = null, start = null;
  const save = () => { undo.push(ctx.getImageData(0, 0, W, H)); if (undo.length > 40) undo.shift(); };
  const bar = el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px' });
  const toolBtns = {};
  for (const [id, t] of [['pen', '✎ Kalem'], ['line', '╱ Çizgi'], ['arrow', '➜ Ok'], ['rect', '▭ Dikdörtgen'], ['ellipse', '◯ Elips'], ['text', 'T Metin'], ['eraser', '⌫ Silgi']]) {
    const b = el('button', { type: 'button', textContent: t }); b.dataset.tool = id; b.onclick = () => { tool = id; Object.values(toolBtns).forEach((x) => x.classList.toggle('on', x === b)); }; toolBtns[id] = b; bar.append(b);
  }
  toolBtns.pen.classList.add('on');
  const col = el('input', { type: 'color', value: color, style: 'padding:0;width:34px;height:28px' }); col.oninput = () => { color = col.value; };
  const sz = el('input', { type: 'range', min: 1, max: 24, value: size }); sz.oninput = () => { size = +sz.value; };
  const fl = el('input', { type: 'checkbox' }); fl.onchange = () => { fill = fl.checked; };
  const un = el('button', { type: 'button', textContent: '↶ Geri al' }); un.onclick = () => { const s = undo.pop(); if (s) ctx.putImageData(s, 0, 0); };
  const cl = el('button', { type: 'button', textContent: 'Temizle' }); cl.onclick = () => { save(); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); };
  bar.append(col, sz, el('label', { className: 'chk' }, fl, 'Dolgu'), un, cl);

  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  const stroke = (a, b, kind) => {
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = size; ctx.lineCap = ctx.lineJoin = 'round';
    if (kind === 'line' || kind === 'arrow') {
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
      if (kind === 'arrow') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 10 + size * 2; ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(b[0] - L * Math.cos(ang - 0.4), b[1] - L * Math.sin(ang - 0.4)); ctx.lineTo(b[0] - L * Math.cos(ang + 0.4), b[1] - L * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill(); }
    } else if (kind === 'rect') { fill ? ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]) : ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
    else if (kind === 'ellipse') { ctx.beginPath(); ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2); fill ? ctx.fill() : ctx.stroke(); }
  };
  canvas.onpointerdown = (e) => {
    const p = pos(e);
    if (tool === 'text') { const t = prompt('Metin:'); if (t) { save(); ctx.fillStyle = color; ctx.font = `${12 + size * 3}px sans-serif`; ctx.fillText(t, ...p); } return; }
    canvas.setPointerCapture(e.pointerId); save(); start = p; snap = ctx.getImageData(0, 0, W, H);
    if (tool === 'pen' || tool === 'eraser') { ctx.beginPath(); ctx.moveTo(...p); }
  };
  canvas.onpointermove = (e) => {
    if (!start) return; const p = pos(e);
    if (tool === 'pen' || tool === 'eraser') { ctx.strokeStyle = tool === 'eraser' ? '#fff' : color; ctx.lineWidth = tool === 'eraser' ? size * 3 : size; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineTo(...p); ctx.stroke(); }
    else { ctx.putImageData(snap, 0, 0); stroke(start, p, tool); }
  };
  canvas.onpointerup = () => { start = null; };
  const caption = el('input', { placeholder: 'Şekil başlığı (isteğe bağlı)', style: 'width:100%;margin-top:8px' });

  modal({ title: 'Çizim', content: el('div', {}, bar, canvas, caption), wide: true, buttons: [{ label: 'İptal' }, { label: 'Projeye kaydet ve ekle', id: 'ok', primary: true, onClick: async () => {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    try {
      const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const path = await uploadFile(`images/cizim-${stamp}.png`, blob, { onConflict: 'rename' });
      await S.ensurePackages([{ name: 'graphicx' }]);
      S.insertCode(figureCode(path, { caption: caption.value }) + '\n'); S.loadTree();
    } catch (e) { await tell(e.message, 'Kaydedilemedi'); return false; }
  } }] });
}
