# Yerel Overleaf

Overleaf benzeri, kendi bilgisayarında çalışan çevrimiçi LaTeX editörü.

## Özellikler
- CodeMirror 6 editör (LaTeX renklendirme, otomatik kayıt)
- `latexmk` ile derleme (pdfLaTeX / XeLaTeX / LuaLaTeX), PDF.js ile canlı önizleme
- Hata/uyarı paneli (tıklayınca ilgili satıra gider)
- Çok dosyalı projeler, klasörler, dosya/resim yükleme (sürükle-bırak dahil)
- PDF ve ZIP indirme

## Kurulum (Arch / CachyOS)
```bash
sudo pacman -S texlive-meta texlive-langeuropean biber
npm install
npm start
```
Sonra `http://localhost:3000` adresini aç. Port için: `PORT=3001 npm start`.

Sunucu yalnızca `127.0.0.1` üzerinde dinler; projeler `projects/` klasöründe tutulur.

## Yol haritası
Canlı ortak çalışma (Yjs), sürüm geçmişi (git), şablon galerisi, otomatik tamamlama.
