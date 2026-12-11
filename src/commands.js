import { EditorSelection } from '@codemirror/state';

// Seçimi before/after ile sarar; zaten sarılıysa sarmalayıcıyı kaldırır.
export function wrapSel(view, before, after, placeholder = '') {
  const { state } = view;
  view.dispatch(state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    if (state.sliceDoc(range.from - before.length, range.from) === before && state.sliceDoc(range.to, range.to + after.length) === after && range.from >= before.length) {
      return {
        changes: [{ from: range.from - before.length, to: range.from }, { from: range.to, to: range.to + after.length }],
        range: EditorSelection.range(range.from - before.length, range.to - before.length),
      };
    }
    if (text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after)) {
      const inner = text.slice(before.length, text.length - after.length);
      return { changes: { from: range.from, to: range.to, insert: inner }, range: EditorSelection.range(range.from, range.from + inner.length) };
    }
    const body = text || placeholder;
    return {
      changes: { from: range.from, to: range.to, insert: before + body + after },
      range: EditorSelection.range(range.from + before.length, range.from + before.length + body.length),
    };
  }));
  view.focus();
}

// Liste ortamı: seçili satırlar madde olur; seçim yoksa tek maddelik iskelet eklenir.
export function listEnv(view, name) {
  const { state } = view;
  const r = state.selection.main;
  const from = state.doc.lineAt(r.from).from;
  const to = state.doc.lineAt(r.to).to;
  const lines = state.sliceDoc(from, to).split('\n').map((l) => l.trim()).filter(Boolean);
  const items = (lines.length ? lines : ['']).map((l) => `  \\item ${l}`).join('\n');
  const insert = `\\begin{${name}}\n${items}\n\\end{${name}}`;
  const caret = lines.length ? from + insert.length : from + `\\begin{${name}}\n  \\item `.length;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: caret } });
  view.focus();
}

// Geçerli satırı \section{...} gibi bir başlık komutuna çevirir (varsa komutu değiştirir).
export function heading(view, cmd) {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.from);
  const m = line.text.trim().match(/^\\(?:part|chapter|section|subsection|subsubsection|paragraph)\*?\{(.*)\}$/);
  const text = m ? m[1] : line.text.trim();
  const insert = `\\${cmd}{${text}}`;
  view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + cmd.length + 2 + (text ? text.length : 0) } });
  view.focus();
}

export function figureCode(path, { width = '0.8', caption = '', label } = {}) {
  const base = path.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_');
  return [
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics[width=${width}\\linewidth]{${path}}`,
    `  \\caption{${caption}}`,
    `  \\label{${label || 'fig:' + base}}`,
    '\\end{figure}',
  ].join('\n');
}

export function insertText(view, pos, text) {
  view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length } });
  view.focus();
}
