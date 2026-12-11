import { S } from './state.js';
import { api } from './api.js';
import { askConfirm } from './dialogs.js';

// Yükleme. Çakışmada: 'ask' (üzerine yazmak için sor) | 'rename' (-1, -2 ... ekle). Dönüş: son yol ya da null.
export async function uploadFile(path, file, { onConflict = 'ask', forget = () => {} } = {}) {
  const send = (p, extra = '') => api(`${S.P()}/upload?path=${encodeURIComponent(p)}${extra}`, {
    // MIME türü bilinmeyen dosyalarda (.bib, .sty ...) tarayıcı başlık göndermez; sunucu gövdeyi okuyabilsin diye açıkça belirt
    method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' },
  });
  try { await send(path); return path; } catch (e) {
    if (e.status !== 409) throw e;
    if (onConflict === 'rename') {
      const dot = path.lastIndexOf('.');
      for (let i = 1; i < 100; i++) {
        const alt = dot > 0 ? `${path.slice(0, dot)}-${i}${path.slice(dot)}` : `${path}-${i}`;
        try { await send(alt); return alt; } catch (e2) { if (e2.status !== 409) throw e2; }
      }
      throw new Error('Uygun dosya adı bulunamadı');
    }
    if (!(await askConfirm(`"${path}" zaten var. Üzerine yazılsın mı?`, { ok: 'Üzerine yaz', danger: true }))) return null;
    await send(path, '&overwrite=1');
    forget(path);
    return path;
  }
}
