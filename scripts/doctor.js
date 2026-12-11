#!/usr/bin/env node
// Kurulum kontrolü: gerekli ve isteğe bağlı araçları arar, eksikler için işletim sistemine göre öneri verir.
const { spawnSync } = require('child_process');
const os = require('os');

const has = (cmd, args = ['--version']) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return !r.error && r.status !== null; };
const tex = (file) => { const r = spawnSync('kpsewhich', [file], { encoding: 'utf8' }); return !r.error && r.stdout.trim().length > 0; };

const checks = [
  { name: 'Node.js ≥ 20', required: true, ok: Number(process.versions.node.split('.')[0]) >= 20 },
  { name: 'latexmk', required: true, ok: has('latexmk', ['-v']) },
  { name: 'pdflatex', required: true, ok: has('pdflatex') },
  { name: 'xelatex', required: false, ok: has('xelatex'), why: 'XeLaTeX motoru' },
  { name: 'lualatex', required: false, ok: has('lualatex'), why: 'LuaLaTeX motoru' },
  { name: 'Türkçe dil paketi (turkish.ldf)', required: false, ok: tex('turkish.ldf'), why: 'Türkçe şablonlar' },
  { name: 'synctex', required: false, ok: has('synctex', ['help']), why: 'kaynak ↔ PDF gezinme' },
  { name: 'chktex', required: false, ok: has('chktex'), why: 'kod denetimi (lint)' },
  { name: 'texcount', required: false, ok: has('texcount', ['-h']), why: 'kelime sayısı' },
  { name: 'git', required: false, ok: has('git'), why: 'sürüm geçmişi, GitHub senkronu' },
  { name: 'rsvg-convert', required: false, ok: has('rsvg-convert'), why: 'SVG görselleri PDF’e çevirme' },
  { name: 'ImageMagick (magick/convert)', required: false, ok: has('magick') || has('convert'), why: 'görsel döndürme/kırpma/dönüştürme' },
  { name: 'bwrap (bubblewrap)', required: false, ok: has('bwrap'), why: '“güvenli mod” derleme (yalnızca Linux)' },
];

const plat = os.platform();
const hints = {
  linux: 'Arch/CachyOS: sudo pacman -S texlive-meta texlive-langeuropean biber chktex git librsvg imagemagick bubblewrap\n  Debian/Ubuntu: sudo apt install texlive-full latexmk chktex git librsvg2-bin imagemagick bubblewrap',
  darwin: 'macOS: brew install --cask mactex-no-gui && brew install chktex librsvg imagemagick git',
  win32: 'Windows: MiKTeX ya da TeX Live kurun ve latexmk’in PATH’te olduğundan emin olun (Perl gerekir). WSL2 içinde Linux talimatlarını izlemeniz önerilir.',
};

let missingRequired = 0;
for (const c of checks) {
  console.log(`${c.ok ? '✔' : c.required ? '✖' : '–'} ${c.name}${!c.ok && c.why ? `  (yoksa: ${c.why} çalışmaz)` : ''}`);
  if (!c.ok && c.required) missingRequired++;
}
if (checks.some((c) => !c.ok)) console.log('\nKurulum önerisi:\n  ' + (hints[plat] || hints.linux));
console.log(missingRequired ? '\nZorunlu araçlar eksik; uygulama LaTeX derleyemez.' : '\nZorunlu her şey tamam. Başlatmak için: npm start');
process.exit(missingRequired ? 1 : 0);
