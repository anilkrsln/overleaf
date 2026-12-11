import { S } from '../state.js';
import { jpost } from '../api.js';
import { toast, tell } from '../dialogs.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const RASTER = /\.(png|jpe?g|gif|webp)$/i;

// Görsel önizlemesinin altına döndür/küçült/kırp/dönüştür araçları ekler
export function mountImageTools(box, stage, img, path) {
  if (!RASTER.test(path)) return;
  const tools = el('div', { className: 'tools' });
  const ow = el('input', { type: 'checkbox' });
  let crop = null, cropBtn;
  const run = async (body) => {
    try { const r = await jpost(`${S.P()}/image-op`, { path, overwrite: ow.checked, ...body }); toast(`Kaydedildi: ${r.path}`); await S.loadTree(); S.openFile(r.path); }
    catch (e) { tell(e.message, 'İşlem başarısız'); }
  };
  const b = (t, fn, title) => { const x = el('button', { type: 'button', textContent: t, title }); x.onclick = fn; tools.append(x); return x; };
  b('⟲ Sola', () => run({ op: 'rotate', degrees: -90 })); b('⟳ Sağa', () => run({ op: 'rotate', degrees: 90 }));
  b('Küçült…', () => { const w = prompt('Yeni genişlik (piksel):', Math.min(1200, img.naturalWidth)); if (w) run({ op: 'resize', width: +w }); });
  cropBtn = b('✂ Kırp', () => { crop = { on: true }; stage.style.cursor = 'crosshair'; toast('Görsel üzerinde sürükleyerek alan seçin'); });
  b('→ PNG', () => run({ op: 'convert', format: 'png' })); b('→ JPG', () => run({ op: 'convert', format: 'jpg' }));
  tools.append(el('label', { className: 'chk' }, ow, 'Üzerine yaz'));
  const apply = el('button', { type: 'button', textContent: 'Seçimi kırp ✓', hidden: true, className: 'primary' }); tools.append(apply);
  box.append(tools);

  const rect = el('div', { id: 'cropBox', hidden: true }); stage.append(rect);
  let start = null, sel = null;
  stage.onpointerdown = (e) => { if (!crop?.on) return; const r = img.getBoundingClientRect(); start = [e.clientX - r.left, e.clientY - r.top]; stage.setPointerCapture(e.pointerId); rect.hidden = false; };
  stage.onpointermove = (e) => {
    if (!start) return; const r = img.getBoundingClientRect();
    const x2 = Math.max(0, Math.min(r.width, e.clientX - r.left)), y2 = Math.max(0, Math.min(r.height, e.clientY - r.top));
    sel = [Math.min(start[0], x2), Math.min(start[1], y2), Math.abs(x2 - start[0]), Math.abs(y2 - start[1])];
    Object.assign(rect.style, { left: sel[0] + 'px', top: sel[1] + 'px', width: sel[2] + 'px', height: sel[3] + 'px' });
  };
  stage.onpointerup = () => { start = null; if (sel && sel[2] > 4 && sel[3] > 4) apply.hidden = false; };
  apply.onclick = () => {
    const k = img.naturalWidth / img.clientWidth;
    run({ op: 'crop', x: sel[0] * k, y: sel[1] * k, w: sel[2] * k, h: sel[3] * k });
  };
}
