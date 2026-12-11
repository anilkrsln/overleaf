# Yerel Overleaf

Overleaf benzeri, **kendi bilgisayarında çalışan** ücretsiz LaTeX editörü. Hesap, bulut ya da ortak çalışma yok:
depoyu klonla, çalıştır, kendi projelerinde kullan. Arayüz Türkçedir.

## Özellikler
- **Editör:** CodeMirror 6, LaTeX renklendirme, otomatik tamamlama (`\ref`, `\cite`, dosya yolları, ortamlar), katlama, anahat paneli,
  biçimlendirme araç çubuğu, KaTeX matematik önizleme, sembol paleti, Vim/Emacs tuş takımı, açık/koyu tema, görsel mod
- **Derleme:** `latexmk` ile pdfLaTeX / XeLaTeX / LuaLaTeX, durdurma, otomatik derleme, taslak mod, zaman aşımı, “güvenli mod” (bubblewrap)
- **PDF:** PDF.js ile arama, yakınlaştırma, sayfa gezinme, tam ekran, **SyncTeX** (PDF’e çift tıkla → kaynağa git, kaynaktan PDF’e git)
- **Hatalar:** hata/uyarı/dizgi sekmeleri, Türkçe açıklamalar, editörde satır işaretleri, chktex denetimi, ham log, derleme dosyaları
- **Görsel iş akışı:** yapıştır / sürükle-bırak, görsel ekleme sihirbazı (bilgisayar / proje / URL, başlık, etiket, genişlik), SVG→PDF,
  döndürme / kırpma / küçültme / dönüştürme, yerleşik çizim aracı, tablo sihirbazı (ızgara + Excel yapıştırma), CSV→pgfplots, TikZ galerisi (önizlemeli)
- **Projeler:** şablon galerisi (makale, rapor, sunum, CV, mektup, tez), kopyalama, yeniden adlandırma, arşiv, çöp kutusu, ZIP içe/dışa aktarma
- **Sürüm geçmişi:** git tabanlı otomatik kayıt, fark görünümü, dosya/proje geri yükleme, etiket, ZIP indirme, GitHub push/pull
- **Diğer:** projede arama (Ctrl+Shift+F), komut paleti (Ctrl+P), yazım denetimi (Türkçe/İngilizce), kelime sayısı, DOI’den kaynak ekleme,
  dışarıdan (VS Code vb.) yapılan değişiklikleri algılama

## Kurulum
Gerekenler: **Node.js 20+** ve **TeX Live** (ya da MiKTeX) — `latexmk` PATH’te olmalı.

| Sistem | LaTeX kurulumu |
|---|---|
| Arch / CachyOS | `sudo pacman -S texlive-meta texlive-langeuropean biber chktex git librsvg imagemagick bubblewrap` |
| Debian / Ubuntu | `sudo apt install texlive-full latexmk chktex git librsvg2-bin imagemagick bubblewrap` |
| macOS | `brew install --cask mactex-no-gui` ardından `brew install chktex librsvg imagemagick` |
| Windows | WSL2 içinde Linux talimatlarını izlemeniz önerilir (MiKTeX de olur; Perl gerekir) |

```bash
git clone https://github.com/anilkrsln/overleaf.git
cd overleaf
npm install
npm run doctor     # eksik araçları listeler
npm start          # arayüzü derler ve sunucuyu başlatır
```
Sonra tarayıcıda `http://localhost:3000` adresini aç. Farklı port: `PORT=3001 npm start`.

Zorunlu olan yalnızca Node ve `latexmk`; `chktex`, `synctex`, `texcount`, `git`, `rsvg-convert`, ImageMagick ve `bwrap` isteğe bağlıdır,
eksikse yalnızca ilgili özellik çalışmaz. Türkçe şablonlar için `turkish.ldf` (Arch’ta `texlive-langeuropean`) gerekir.

## Notlar
- **Güvenlik:** sunucu yalnızca `127.0.0.1` üzerinde dinler; Host/Origin denetimi, CSRF başlığı, CSP, `-no-shell-escape` ve `latexmk -norc` açıktır.
  Başkasından aldığınız ZIP’leri açtıysanız Ayarlar’dan **güvenli mod**u açın (derleme ağsız ve proje dışına erişimsiz çalışır; Linux + bubblewrap).
- **Kaynakça:** `biblatex` + `biber` sürümleri uyuşmazsa (TeX Live’da olabilir) derleme hata verir; şablonlar bu yüzden BibTeX kullanır.
- **Veri:** projeler `projects/` klasöründe, düz dosyalar olarak durur (git’e girmez). Silinenler `projects/.cop` çöp kutusuna taşınır.

## Geliştirme
```bash
npm test          # birim + API testleri (node --test)
npm run build     # arayüz paketi (esbuild)
```
Yapılacaklar ve kapsam dışı bırakılanlar için `PLAN.md`’ye bakın.
