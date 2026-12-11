import * as pdfjs from 'pdfjs-dist/build/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.js';

// Kaydırma konumunu koruyan basit PDF görüntüleyici
export function createPdfView(container) {
  let scale = 1, fit = true, url = null, token = 0;
  const render = async () => {
    if (!url) return;
    const my = ++token;
    const doc = await pdfjs.getDocument({ url }).promise;
    if (my !== token) return;
    const frag = document.createDocumentFragment();
    const dpr = window.devicePixelRatio || 1;
    const canvases = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (my !== token) return;
      if (fit && n === 1) scale = Math.max(0.4, (container.clientWidth - 24) / page.getViewport({ scale: 1 }).width);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = vp.width * dpr; c.height = vp.height * dpr;
      c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
      canvases.push([c, page, vp]);
      frag.appendChild(c);
    }
    const top = container.scrollTop, left = container.scrollLeft;
    container.replaceChildren(frag);   // eski sayfalar yerine yenileri tek hamlede
    container.scrollTop = top; container.scrollLeft = left;
    for (const [c, page, vp] of canvases) {
      if (my !== token) return;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
    }
  };
  return {
    show(u) { url = u; return render().catch((e) => { container.textContent = 'PDF gösterilemedi: ' + e.message; }); },
    zoom(f) { fit = false; scale = Math.min(4, Math.max(0.4, scale * f)); return render(); },
    clear() { url = null; token++; container.replaceChildren(); },
  };
}
