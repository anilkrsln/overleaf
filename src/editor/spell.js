import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import nspell from 'nspell';
import { proseWords } from './prose.js';

let checker = null, lang = 'off';
const personal = new Set(JSON.parse(localStorage.getItem('spellDict') || '[]'));
const ignored = new Set();
const dictCache = {};
const refresh = StateEffect.define();

const isOk = (w) => !checker || checker.correct(w) || checker.correct(w.toLowerCase()) || personal.has(w.toLowerCase()) || ignored.has(w.toLowerCase());

export async function setSpellLang(l, view) {
  lang = l;
  if (l === 'off') checker = null;
  else {
    try {
      dictCache[l] ||= Promise.all([fetch(`/api/dict/${l}.aff`).then((r) => r.text()), fetch(`/api/dict/${l}.dic`).then((r) => r.text())]).then(([a, d]) => nspell(a, d));
      checker = await dictCache[l];
    } catch { checker = null; }
  }
  view?.dispatch({ effects: refresh.of(null) });
}

const mark = Decoration.mark({ class: 'cm-misspelled' });
const plugin = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = this.build(view); }
  update(u) { if (u.docChanged || u.viewportChanged || u.transactions.some((t) => t.effects.some((e) => e.is(refresh)))) this.decorations = this.build(u.view); }
  build(view) {
    if (!checker) return Decoration.none;
    const ranges = [];
    for (const { from, to } of view.visibleRanges) {
      let pos = from;
      while (pos <= to) {
        const line = view.state.doc.lineAt(pos);
        for (const { word, index } of proseWords(line.text)) if (!isOk(word)) ranges.push(mark.range(line.from + index, line.from + index + word.length));
        pos = line.to + 1;
      }
    }
    return Decoration.set(ranges, true);
  }
}, { decorations: (v) => v.decorations });

function ctxMenu(x, y, items) {
  document.getElementById('ctxmenu')?.remove();
  const m = document.createElement('div'); m.id = 'ctxmenu'; m.style.left = x + 'px'; m.style.top = y + 'px';
  for (const [label, fn] of items) { const d = document.createElement('div'); d.textContent = label; d.onclick = () => { m.remove(); fn(); }; m.append(d); }
  document.body.append(m);
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}

const menuHandler = EditorView.domEventHandlers({
  contextmenu(e, view) {
    if (!checker || !e.target.closest?.('.cm-misspelled')) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null) return false;
    const line = view.state.doc.lineAt(pos);
    const hit = proseWords(line.text).find((w) => line.from + w.index <= pos && pos <= line.from + w.index + w.word.length);
    if (!hit || isOk(hit.word)) return false;
    e.preventDefault();
    const from = line.from + hit.index, to = from + hit.word.length;
    const sugg = checker.suggest(hit.word).slice(0, 6);
    const items = sugg.map((s) => [s, () => view.dispatch({ changes: { from, to, insert: s } })]);
    if (!items.length) items.push(['(öneri yok)', () => {}]);
    items.push(['➕ Sözlüğe ekle', () => { personal.add(hit.word.toLowerCase()); localStorage.setItem('spellDict', JSON.stringify([...personal])); view.dispatch({ effects: refresh.of(null) }); }]);
    items.push(['Bu oturumda yoksay', () => { ignored.add(hit.word.toLowerCase()); view.dispatch({ effects: refresh.of(null) }); }]);
    ctxMenu(e.clientX, e.clientY, items);
    return true;
  },
});

export const spellExtension = [plugin, menuHandler];
export const spellLang = () => lang;
