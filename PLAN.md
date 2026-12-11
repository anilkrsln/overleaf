# Yol haritası

Hedef: Overleaf'in tek kişilik, yerel kullanım için anlamlı olan özelliklerini sunan bir LaTeX editörü.
Kullanıcılar: iki kişi; herkes repoyu klonlayıp **kendi bilgisayarında** çalıştırır.

**Kapsam dışı (bilinçli karar):** hesaplar/giriş, paylaşım, gerçek zamanlı ortak çalışma (Yjs), yorumlar/izlenen
değişiklikler (çok kullanıcılı hâli), faturalama, SSO, bulut entegrasyonları (Dropbox/Drive/Mendeley), AI asistanı,
TeX Live sürüm seçimi. Birlikte çalışmak gerekirse projeyi git ile paylaşırız (bkz. Aşama 2: Git).

Durum işaretleri: `[x]` bitti, `[ ]` yapılacak.

## Aşama 0: Temel (bitti)
- [x] CodeMirror editör, latexmk derleme, PDF.js önizleme, hata paneli, çok dosyalı projeler, ZIP/PDF indirme

## Aşama 1: Güvenlik, hatalar, hızlı kazanımlar
- [x] **Güvenlik:** Host/Origin kontrolü, değiştiren isteklerde özel başlık (CSRF/DNS rebinding), CSP, `latexmk -norc`,
      `.latexmkrc`/`.yerel.json` dosyalarına API erişimi yok
- [x] **Hatalar:** alt klasördeki ana dosyanın PDF yolu, klasör yeniden adlandırınca açık dosya yolu, yükleme ve
      yeniden adlandırmada üzerine yazma onayı, dosya geçişinde yarış durumu, dosya başına geri al geçmişi, PDF belge sızıntısı
- [x] **Proje ayarları** (`.yerel.json`): ana dosya, motor, zaman aşımı, ilk hatada dur, taslak mod
- [x] **Derleme:** durdur, önbelleği temizle, otomatik derle, ayarlar penceresi
- [x] **Editör:** derleme hatalarını kenarda/altı çizili göster, biçimlendirme araç çubuğu, Ctrl+B / Ctrl+I
- [x] **Görsel iş akışı:** editöre görsel yapıştır/sürükle (images/ klasörüne yükle + `\includegraphics` ekle),
      görsel/PDF önizleme, SVG→PDF dönüşümü (`rsvg-convert`)
- [x] Kelime sayısı (`texcount`), ayarlar (tema, yazı boyutu, Vim/Emacs), panel yeniden boyutlandırma
- [x] Proje yeniden adlandırma ve kopyalama
- [x] **Taşınabilirlik:** README'de Linux/macOS/Windows kurulumu, `npm run setup` ile bağımlılık kontrolü

## Aşama 2: Orta ölçekli işler
- [x] **SyncTeX** (PDF↔kaynak, çift tıkla git)
- [x] **Git tabanlı sürüm geçmişi:** otomatik commit, etiket, diff (`@codemirror/merge`), geri yükleme, silineni kurtarma.
      Aynı zamanda iki kişinin proje paylaşma yolu (özel repo + push/pull)
- [x] **Görsel ekleme sihirbazı:** bilgisayardan / projeden / URL'den; başlık, etiket, genişlik, klasör; `graphicx` kontrolü
- [x] **PDF görüntüleyici yenileme:** `PDFViewer` (arama, metin seçimi, bağlantılar, sayfa gezinme, sığdırma, tam ekran)
- [x] LaTeX dil desteği: katlama, `\end` otomatik kapatma, snippet'ler, outline paneli
      (AGPL olan `codemirror-lang-latex` yerine kendi yazdığımız hafif çözüm ya da lisansı kabul edilebilirse o)
- [x] `\ref` / `\cite` / dosya yolu / `\includegraphics` tamamlama
- [x] Tablo ekleme (ızgara + TSV yapıştırma), TikZ/pgfplots snippet galerisi + anlık önizleme
- [x] Proje genelinde arama, komut paleti (Ctrl+P)
- [x] Gelişmiş log: dizgi uyarıları, biber/bibtex, dosya eşleme, Türkçe hata açıklamaları, üretilen dosyaları indirme
- [x] Şablon galerisi, ZIP'ten proje oluşturma
- [x] chktex lint, KaTeX matematik önizleme, sembol paleti
- [x] Diskte dışarıdan değişiklik algılama (VS Code vb. ile aynı anda düzenleme)

## Aşama 3: Büyük işler (isteğe bağlı)
- [x] Yazım denetimi (nspell + Türkçe/İngilizce sözlük, LaTeX farkında, kişisel sözlük)
- [x] Zengin önizleme (görsel mod: KaTeX, başlık, kalın/italik, görsel önizleme)
- [x] Görsel oluşturma: yerleşik çizim aracı (Excalidraw yerine hafif canvas), kırpma/döndürme/küçültme (`magick`), CSV→pgfplots sihirbazı
- [x] Proje paneli: etiketler, arşiv, çöp kutusu; GitHub push/pull arayüzü. **Yapılmadı:** Zotero/Better BibTeX (DOI’den kaynak ekleme var)
- [x] `bwrap` derleme sandbox'ı (yabancı ZIP'ler için)

## Mimari / teknik borç
- `src/app.js` büyüyor: editör, ağaç, derleme, ayarlar, araç çubuğu modüllerine bölünecek
- Sunucu `lib/` altında modüllere bölünecek (yol güvenliği, log ayrıştırma, derleme)
- Testler: `parseLog`, yol güvenliği (`node --test`), API için entegrasyon testi
- `prompt`/`confirm` yerine ortak modal bileşeni
