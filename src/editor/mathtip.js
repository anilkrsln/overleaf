import { StateField } from '@codemirror/state';
import { showTooltip } from '@codemirror/view';
import katex from 'katex';
import { findMath } from './mathfind.js';
import 'katex/dist/katex.min.css';

export const mathTooltip = StateField.define({
  create: () => null,
  update(v, tr) {
    if (!tr.docChanged && !tr.selection) return v;
    const sel = tr.state.selection.main;
    if (!sel.empty) return null;
    const m = findMath(tr.state, sel.head);
    if (!m || !m.src.trim()) return null;
    return { pos: sel.head, above: true, strictSide: false, arrow: false, create() {
      const dom = document.createElement('div'); dom.className = 'cm-math';
      try { dom.innerHTML = katex.renderToString(m.src, { throwOnError: false, displayMode: m.display, output: 'html' }); }
      catch { dom.textContent = m.src; }
      return { dom };
    } };
  },
  provide: (f) => showTooltip.from(f),
});
