import { RangeSetBuilder, StateField, Compartment } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import katex from 'katex';

class MathW extends WidgetType {
  constructor(src) { super(); this.src = src; }
  eq(o) { return o.src === this.src; }
  toDOM() { const s = document.createElement('span'); try { s.innerHTML = katex.renderToString(this.src, { throwOnError: false }); } catch { s.textContent = this.src; } return s; }
}
class ImgW extends WidgetType {
  constructor(url) { super(); this.url = url; }
  eq(o) { return o.url === this.url; }
  toDOM() { const i = document.createElement('img'); i.src = this.url; i.className = 'cm-v-img'; i.onerror = () => i.remove(); return i; }
}

const hide = Decoration.replace({});
const HEADINGS = { part: 'cm-v-h1', chapter: 'cm-v-h1', section: 'cm-v-h1', subsection: 'cm-v-h2', subsubsection: 'cm-v-h3', paragraph: 'cm-v-h3' };
const INLINE = { textbf: 'cm-v-bold', textit: 'cm-v-ital', emph: 'cm-v-ital', underline: 'cm-v-under', texttt: 'cm-v-tt' };

// getUrl(path) -> proje içi dosya URL'si
function build(state, getUrl) {
  const doc = state.doc;
  if (doc.lines > 4000) return Decoration.none;
  const sels = state.selection.ranges;
  const touches = (a, b) => sels.some((r) => r.from <= b && r.to >= a);
  const items = [];
  const add = (from, to, deco) => items.push({ from, to, deco });
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n), t = line.text;
    if (/^\s*%/.test(t)) { add(line.from, line.from, Decoration.line({ class: 'cm-v-comment' })); continue; }
    const h = t.match(/^(\s*)\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\{(.*)\}\s*$/);
    if (h) {
      add(line.from, line.from, Decoration.line({ class: HEADINGS[h[2]] }));
      if (!touches(line.from, line.to)) {
        const open = t.indexOf('{') + 1;
        add(line.from, line.from + open, hide);
        add(line.to - (t.length - t.lastIndexOf('}')), line.to, hide);
      }
    }
    for (const m of t.matchAll(/\\(textbf|textit|emph|underline|texttt)\{([^{}]*)\}/g)) {
      const a = line.from + m.index, b = a + m[0].length;
      const open = a + m[0].indexOf('{') + 1;
      add(open, b - 1, Decoration.mark({ class: INLINE[m[1]] }));
      if (!touches(a, b)) { add(a, open, hide); add(b - 1, b, hide); }
    }
    for (const m of t.matchAll(/(?<![\\$])\$([^$]+)\$(?!\$)/g)) {
      const a = line.from + m.index, b = a + m[0].length;
      if (!touches(a, b)) add(a, b, Decoration.replace({ widget: new MathW(m[1]) }));
    }
    const g = t.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);
    if (g && /\.(png|jpe?g|gif|webp|svg)$/i.test(g[1])) add(line.to, line.to, Decoration.widget({ widget: new ImgW(getUrl(g[1])), block: true, side: 1 }));
  }
  items.sort((x, y) => x.from - y.from || (x.deco.startSide - y.deco.startSide));
  const b = new RangeSetBuilder();
  for (const it of items) b.add(it.from, it.to, it.deco);
  return b.finish();
}

export function visualExtension(getUrl) {
  const field = StateField.define({
    create: (s) => build(s, getUrl),
    update: (v, tr) => (tr.docChanged || tr.selection ? build(tr.state, getUrl) : v),
    provide: (f) => EditorView.decorations.from(f),
  });
  return field;
}
export const visualCompartment = new Compartment();
