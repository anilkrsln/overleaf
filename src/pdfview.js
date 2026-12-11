import * as pdfjs from 'pdfjs-dist/build/pdf.min.mjs';
import { PDFViewer, EventBus, PDFLinkService, PDFFindController } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.js';

// PDF.js PDFViewer tabanlı görüntüleyici: tembel çizim, metin seçimi, arama, bağlantılar, sayfa gezinme, SyncTeX.
export function createPdfView(container, { onPages, onDblClick } = {}) {
  const viewer = container.querySelector('.pdfViewer');
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus });
  const findController = new PDFFindController({ linkService, eventBus });
  const pdfViewer = new PDFViewer({ container, viewer, eventBus, linkService, findController });
  linkService.setViewer(pdfViewer);
  let doc = null, docTask = null, mode = 'page-width', pendingScroll = null, loadToken = 0;

  eventBus.on('pagesinit', () => {
    pdfViewer.currentScaleValue = mode;
    if (pendingScroll) { const p = pendingScroll; pendingScroll = null; requestAnimationFrame(() => { container.scrollTop = p.top; container.scrollLeft = p.left; }); }
    onPages?.(pdfViewer.currentPageNumber, pdfViewer.pagesCount);
  });
  eventBus.on('pagechanging', (e) => onPages?.(e.pageNumber, pdfViewer.pagesCount));
  eventBus.on('scalechanging', () => onPages?.(pdfViewer.currentPageNumber, pdfViewer.pagesCount));

  container.addEventListener('dblclick', (e) => {
    const pageEl = e.target.closest?.('.page');
    if (!pageEl || !onDblClick) return;
    const n = +pageEl.dataset.pageNumber;
    const pv = pdfViewer.getPageView(n - 1);
    if (!pv?.viewport) return;
    const r = pageEl.getBoundingClientRect();
    onDblClick(n, (e.clientX - r.left) / pv.viewport.scale, (e.clientY - r.top) / pv.viewport.scale);
  });

  const api = {
    async show(url) {
      const my = ++loadToken;
      pendingScroll = { top: container.scrollTop, left: container.scrollLeft };
      const task = pdfjs.getDocument({ url });
      let next;
      try { next = await task.promise; } catch (e) { task.destroy?.(); throw e; }
      if (my !== loadToken) { task.destroy?.(); return; }
      const prevTask = docTask; doc = next; docTask = task;
      pdfViewer.setDocument(next); linkService.setDocument(next, null);
      prevTask?.destroy?.();
    },
    clear() { loadToken++; pdfViewer.setDocument(null); docTask?.destroy?.(); doc = docTask = null; onPages?.(0, 0); },
    get hasDoc() { return !!doc; },
    setFit(v) { mode = v; if (doc) pdfViewer.currentScaleValue = v; },
    zoom(f) { mode = String((pdfViewer.currentScale || 1) * f); if (doc) pdfViewer.currentScale = (pdfViewer.currentScale || 1) * f; },
    goto(n) { if (doc && n >= 1 && n <= pdfViewer.pagesCount) pdfViewer.currentPageNumber = n; },
    next() { pdfViewer.nextPage(); }, prev() { pdfViewer.previousPage(); },
    find(query, { again = false, back = false } = {}) {
      if (!doc) return;
      eventBus.dispatch('find', { source: api, type: again ? 'again' : '', query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
    },
    // SyncTeX noktasına kaydır ve vurgula (x, y: sayfa sol-üstünden pt)
    scrollToPoint(page, x, y, w = 60, h = 12) {
      if (!doc) return;
      const pv = pdfViewer.getPageView(page - 1);
      if (!pv?.div || !pv.viewport) return;
      const s = pv.viewport.scale;
      const top = pv.div.offsetTop + Math.max(0, y * s - container.clientHeight / 3);
      container.scrollTo({ top, behavior: 'smooth' });
      const hit = document.createElement('div');
      hit.className = 'syncHit';
      Object.assign(hit.style, { left: `${Math.max(0, x * s - 4)}px`, top: `${Math.max(0, (y - h) * s)}px`, width: `${Math.max(w, 24) * s}px`, height: `${Math.max(h, 8) * s * 1.4}px` });
      pv.div.append(hit);
      setTimeout(() => hit.remove(), 2600);
    },
    get page() { return pdfViewer.currentPageNumber; },
    get pages() { return pdfViewer.pagesCount; },
  };
  return api;
}

// Küçük, tek sayfalık canvas çizimi (TikZ önizlemesi vb. için)
export async function renderFirstPage(url, canvas, scale = 1.6) {
  const task = pdfjs.getDocument({ url });
  const d = await task.promise;
  const page = await d.getPage(1);
  const vp = page.getViewport({ scale });
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  await task.destroy();
}
