const path = require('path');

const BUILD = '.build';
const META = '.yerel.json';
const NAME_RE = /^[\p{L}\p{N}_\- ]{1,60}$/u;
// API üzerinden okunmaması/yazılmaması gereken dosya adları (latexmkrc Perl kodu çalıştırır)
const FORBIDDEN = (seg) => seg === BUILD || seg === META || seg === '.git' || /^\.?latexmkrc$/i.test(seg);

function projectDir(root, name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('Geçersiz proje adı');
  return path.join(root, name);
}

// Proje içindeki göreli yolu çözer; dışarı çıkışı ve yasaklı adları reddeder.
function safePath(base, rel) {
  if (rel != null && typeof rel !== 'string') throw new Error('Geçersiz yol');
  if (rel && rel.includes('\0')) throw new Error('Geçersiz yol');
  const full = path.resolve(base, rel || '.');
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('Geçersiz yol');
  if (rel && rel.split(/[\\/]/).some(FORBIDDEN)) throw new Error('Geçersiz yol');
  return full;
}

const MAIN_RE = /^[^-\0][^\0]*\.tex$/i;
module.exports = { BUILD, META, NAME_RE, projectDir, safePath, MAIN_RE };
