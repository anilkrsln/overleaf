// LaTeX/latexmk çıktısından hata ve uyarıları çıkarır.

// Sık görülen hatalar için Türkçe açıklamalar
const HINTS = [
  [/Undefined control sequence/i, 'Tanımsız komut. Komut adını yanlış yazmış olabilirsiniz ya da gerekli paketi \\usepackage{...} ile eklememişsinizdir.'],
  [/Missing \$ inserted/i, 'Matematik simgesi (^, _, \\alpha, ...) matematik modu dışında kullanıldı. İfadeyi $...$ içine alın ya da simgeyi \\_ \\^ gibi kaçırın.'],
  [/File `([^']+)' not found/i, 'Dosya bulunamadı. Dosya adını, klasör yolunu ve uzantıyı kontrol edin; dosya projede yoksa yükleyin. Paket adıysa TeX Live paketi eksik olabilir.'],
  [/Unknown option .(\w+). /i, 'Paket seçeneği tanınmadı. Dil seçeneğiyse ilgili TeX Live dil paketi kurulu olmayabilir (Arch: texlive-langeuropean).'],
  [/Environment (\S+) undefined/i, 'Bu ortam tanımlı değil. İlgili paketi \\usepackage ile ekleyin ya da adı yanlış yazılmıştır.'],
  [/\\begin\{[^}]*\} on input line \d+ ended by \\end/i, '\\begin ve \\end ortamları eşleşmiyor. Ortam adlarını ve iç içe geçmeyi kontrol edin.'],
  [/Paragraph ended before/i, 'Bir komutun argümanında boş satır var ya da süslü parantez kapatılmamış.'],
  [/Runaway argument/i, 'Bir argüman kapatılmadı. Eksik } olabilir.'],
  [/Extra \}, or forgotten/i, 'Fazladan } var ya da bir $ unutulmuş.'],
  [/Missing \} inserted/i, 'Süslü parantez eksik. { ve } sayılarını kontrol edin.'],
  [/Too many \}'s/i, 'Fazladan } var.'],
  [/Misplaced alignment tab character &/i, '& karakteri tablo dışında kullanıldı. Metin içindeki & işaretini \\& ile yazın.'],
  [/Unicode character/i, 'Bu karakter seçili derleyicide desteklenmiyor. XeLaTeX ya da LuaLaTeX seçmeyi deneyin (Ayarlar).'],
  [/Missing number, treated as zero/i, 'Bir sayı bekleniyordu. Genellikle boyut/sayaç komutunda ya da \\\\ sonrasındaki [ ile ilgilidir.'],
  [/Emergency stop/i, 'Derleme önceki bir hata yüzünden durdu. Listedeki ilk hatayı düzeltmeyi deneyin.'],
  [/Reference `([^']*)' on page \d+ undefined/i, 'Referans bulunamadı: \\label adı yanlış olabilir ya da belgeyi bir kez daha derlemeniz gerekir.'],
  [/Citation `([^']*)' on page \d+ undefined/i, 'Kaynak bulunamadı: .bib dosyasındaki anahtarı ve \\bibliography/\\addbibresource satırını kontrol edin; sonra tekrar derleyin.'],
  [/Package keyval Error: (hash|family|given|given[i]?|familyi)=/i, 'biblatex ile biber sürümleri uyumsuz görünüyor (sistem paketlerinin güncel olması gerekir). Geçici çözüm: kaynakçayı klasik BibTeX ile üretin (\\bibliographystyle + \\bibliography) ya da biblatex için backend=bibtex yerine sistemi güncelleyin.'],
  [/Overfull \\hbox/i, 'Satır sayfa kenarına taşıyor. Uzun bir kelimeyi bölün (\\-) ya da cümleyi yeniden yazın.'],
  [/did not find a database entry/i, 'Kaynakça girdisi .bib dosyasında bulunamadı.'],
];
const hintFor = (msg) => HINTS.find(([re]) => re.test(msg))?.[1];

const FILE_TOKEN = /^\.?\/?[^\s()]+\.(?:tex|sty|cls|bib|def|cfg|clo|fd|aux|bbl|ldf|lbx|cbx|bbx|tikz|ltx|dtx|out|toc|lof|lot)$/i;

function parseLog(log) {
  const issues = [];
  const stack = [];
  const currentFile = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]) return stack[i];
    return undefined;
  };
  const projectFile = (f) => (f && !f.startsWith('/') && /\.tex$/i.test(f) ? f.replace(/^\.\//, '') : undefined);
  const push = (i) => { const h = hintFor(i.message); if (h) i.hint = h; issues.push(i); };

  for (const line of log.split('\n')) {
    let m = line.match(/^(.+?):(\d+): (.*)$/);
    if (m) {
      if (!/^\s*==> Fatal error/.test(m[3])) push({ type: 'error', file: m[1].replace(/^\.\//, ''), line: +m[2], message: m[3] });
    } else if ((m = line.match(/^! (.*)$/))) {
      if (!/^==> Fatal error/.test(m[1])) push({ type: 'error', message: m[1] });
    } else if ((m = line.match(/^(?:LaTeX|Package \S+|Class \S+) Warning: (.*?)(?: on input line (\d+))?\.?$/))) {
      push({ type: 'warning', file: projectFile(currentFile()), line: m[2] ? +m[2] : undefined, message: m[1] });
    } else if ((m = line.match(/^(Overfull|Underfull) \\[hv]box \((.*?)\).*? at lines? (\d+)(?:--(\d+))?/))) {
      push({ type: 'typeset', file: projectFile(currentFile()), line: +m[3], message: `${m[1]} \\hbox (${m[2]})` });
    } else if ((m = line.match(/^(?:WARN|ERROR) - (.*)$/))) {
      push({ type: /^ERROR/.test(line) ? 'error' : 'warning', message: 'biber: ' + m[1] });
    } else if ((m = line.match(/^Warning--(.*)$/))) {
      push({ type: 'warning', message: 'bibtex: ' + m[1] });
    }
    // Dosya yığını: "(./dosya.tex ... )" parantezlerini izle
    for (const t of line.matchAll(/\(([^()\s]+)?|\)/g)) {
      if (t[0] === ')') stack.pop();
      else stack.push(t[1] && FILE_TOKEN.test(t[1]) ? t[1] : null);
    }
  }
  const seen = new Set();
  return issues.filter((i) => { const k = JSON.stringify(i); return seen.has(k) ? false : (seen.add(k), true); });
}
module.exports = { parseLog, hintFor };
