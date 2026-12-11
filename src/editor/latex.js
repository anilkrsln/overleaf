import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { foldService } from '@codemirror/language';
import { snippetCompletion } from '@codemirror/autocomplete';
import { SYMBOLS } from '../codegen.js';
import { HEAD, LEVEL } from './outline.js';

// [ad, şablon, açıklama]
const CMD = [
  ['documentclass', '\\documentclass[${12pt}]{${article}}'], ['usepackage', '\\usepackage{${paket}}'], ['title', '\\title{${}}'], ['author', '\\author{${}}'], ['date', '\\date{${\\today}}'],
  ['maketitle', '\\maketitle'], ['tableofcontents', '\\tableofcontents'], ['part', '\\part{${}}'], ['chapter', '\\chapter{${}}'], ['section', '\\section{${}}'], ['subsection', '\\subsection{${}}'],
  ['subsubsection', '\\subsubsection{${}}'], ['paragraph', '\\paragraph{${}}'], ['textbf', '\\textbf{${}}'], ['textit', '\\textit{${}}'], ['emph', '\\emph{${}}'], ['underline', '\\underline{${}}'],
  ['texttt', '\\texttt{${}}'], ['textsc', '\\textsc{${}}'], ['textrm', '\\textrm{${}}'], ['textsf', '\\textsf{${}}'], ['text', '\\text{${}}'], ['mathbb', '\\mathbb{${}}'], ['mathcal', '\\mathcal{${}}'],
  ['mathbf', '\\mathbf{${}}'], ['mathrm', '\\mathrm{${}}'], ['label', '\\label{${anahtar}}'], ['ref', '\\ref{${anahtar}}'], ['eqref', '\\eqref{${anahtar}}'], ['pageref', '\\pageref{${anahtar}}'],
  ['autoref', '\\autoref{${anahtar}}'], ['cite', '\\cite{${anahtar}}'], ['footnote', '\\footnote{${}}'], ['caption', '\\caption{${}}'], ['includegraphics', '\\includegraphics[width=${0.8}\\linewidth]{${dosya}}'],
  ['begin', '\\begin{${ortam}}\n\t${}\n\\end{${ortam}}'], ['end', '\\end{${ortam}}'], ['item', '\\item ${}'], ['frac', '\\frac{${}}{${}}'], ['sqrt', '\\sqrt{${}}'], ['sum', '\\sum_{${i=1}}^{${n}}'],
  ['prod', '\\prod_{${i=1}}^{${n}}'], ['int', '\\int_{${a}}^{${b}}'], ['lim', '\\lim_{${x \\to \\infty}}'], ['left', '\\left${(} ${} \\right${)}'], ['right', '\\right'], ['overline', '\\overline{${}}'],
  ['hat', '\\hat{${}}'], ['vec', '\\vec{${}}'], ['bar', '\\bar{${}}'], ['dot', '\\dot{${}}'], ['tilde', '\\tilde{${}}'], ['binom', '\\binom{${}}{${}}'], ['newcommand', '\\newcommand{\\${ad}}[${1}]{${}}'],
  ['renewcommand', '\\renewcommand{\\${ad}}{${}}'], ['input', '\\input{${dosya}}'], ['include', '\\include{${dosya}}'], ['bibliography', '\\bibliography{${dosya}}'], ['bibliographystyle', '\\bibliographystyle{${plain}}'],
  ['addbibresource', '\\addbibresource{${kaynaklar.bib}}'], ['printbibliography', '\\printbibliography'], ['url', '\\url{${}}'], ['href', '\\href{${url}}{${metin}}'], ['vspace', '\\vspace{${1em}}'],
  ['hspace', '\\hspace{${1em}}'], ['newpage', '\\newpage'], ['clearpage', '\\clearpage'], ['pagebreak', '\\pagebreak'], ['noindent', '\\noindent'], ['centering', '\\centering'], ['hline', '\\hline'],
  ['toprule', '\\toprule'], ['midrule', '\\midrule'], ['bottomrule', '\\bottomrule'], ['multicolumn', '\\multicolumn{${2}}{${c}}{${}}'], ['today', '\\today'], ['linewidth', '\\linewidth'], ['textwidth', '\\textwidth'],
  ['tiny', '\\tiny'], ['small', '\\small'], ['large', '\\large'], ['Large', '\\Large'], ['LARGE', '\\LARGE'], ['huge', '\\huge'], ['footnotesize', '\\footnotesize'], ['normalsize', '\\normalsize'],
  ['setlength', '\\setlength{\\${uzunluk}}{${}}'], ['newtheorem', '\\newtheorem{${teorem}}{${Teorem}}'], ['tikzset', '\\tikzset{${}}'], ['usetikzlibrary', '\\usetikzlibrary{${}}'], ['draw', '\\draw ${} ;'],
  ['node', '\\node at (${0},${0}) {${}};'], ['addplot', '\\addplot ${};'], ['pgfplotsset', '\\pgfplotsset{compat=${1.18}}'], ['hypersetup', '\\hypersetup{${}}'], ['geometry', '\\geometry{${}}'],
  ['phantom', '\\phantom{${}}'], ['quad', '\\quad'], ['qquad', '\\qquad'], ['textcolor', '\\textcolor{${red}}{${}}'], ['color', '\\color{${red}}'], ['xspace', '\\xspace'],
];
const CMD_NAMES = new Set(CMD.map((c) => c[0]));

const ENVS = ['document', 'itemize', 'enumerate', 'description', 'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'split', 'cases', 'figure', 'figure*', 'table', 'table*', 'tabular',
  'center', 'flushleft', 'flushright', 'quote', 'quotation', 'verbatim', 'abstract', 'tikzpicture', 'axis', 'minipage', 'array', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'theorem', 'lemma', 'proof',
  'definition', 'corollary', 'remark', 'example', 'frame', 'columns', 'column', 'lstlisting', 'thebibliography', 'subequations', 'wrapfigure', 'sidewaystable', 'tikzcd', 'filecontents', 'appendix'];

const PKGS = ['amsmath', 'amssymb', 'amsthm', 'graphicx', 'hyperref', 'geometry', 'babel', 'inputenc', 'fontenc', 'booktabs', 'tikz', 'pgfplots', 'xcolor', 'listings', 'biblatex', 'natbib', 'cleveref', 'siunitx',
  'caption', 'subcaption', 'float', 'enumitem', 'fancyhdr', 'setspace', 'microtype', 'lmodern', 'csquotes', 'multirow', 'array', 'longtable', 'algorithm', 'algpseudocode', 'mathtools', 'bm', 'url', 'titlesec', 'tikz-cd',
  'fontspec', 'unicode-math', 'beamer', 'standalone', 'pdfpages', 'xspace', 'verbatim', 'lipsum', 'todonotes', 'tcolorbox', 'wrapfig', 'adjustbox', 'physics', 'chemfig', 'mhchem', 'textcomp', 'upquote'];

const symCmds = SYMBOLS.flatMap(([, l]) => l).filter(([c]) => /^\\[a-zA-Z]+$/.test(c)).map(([c, ch]) => ({ label: c, type: 'constant', detail: ch, boost: -1 }));
const cmdCompletions = [
  ...CMD.map(([n, tpl]) => snippetCompletion(tpl, { label: '\\' + n, type: 'function' })),
  ...symCmds.filter((s) => !CMD_NAMES.has(s.label.slice(1))),
];

function envCompletion(name, withEnd) {
  return {
    label: name, type: 'class',
    apply(view, completion, from, to) {
      const next = view.state.sliceDoc(to, to + 1) === '}' ? to + 1 : to;
      if (!withEnd) { view.dispatch({ changes: { from, to: next, insert: name + '}' }, selection: { anchor: from + name.length + 1 } }); return; }
      const indent = view.state.doc.lineAt(from).text.match(/^\s*/)[0];
      const insert = `${name}}\n${indent}\t\n${indent}\\end{${name}}`;
      view.dispatch({ changes: { from, to: next, insert }, selection: { anchor: from + name.length + 1 + 1 + indent.length + 1 } });
    },
  };
}

// getSymbols(): Promise<{labels, cites, files, images}>
export function latexCompletionSource(getSymbols) {
  return async (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    let m;
    const fromLast = (tok) => ctx.pos - tok.length;

    if ((m = before.match(/\\(?:eq|auto|c|C|page|name|v)?ref\*?\{([^}]*)$/))) {
      const s = await getSymbols();
      return { from: fromLast(m[1].split(',').pop()), options: s.labels.map((l) => ({ label: l.key, type: 'variable', detail: l.file + ':' + l.line, info: l.context })), validFor: /^[^},]*$/ };
    }
    if ((m = before.match(/\\(?:[pPtT]?(?:auto|paren|text|foot)?cite[a-zA-Z]*|nocite)\*?(?:\[[^\]]*\]){0,2}\{([^}]*)$/))) {
      const s = await getSymbols();
      const tok = m[1].split(',').pop().replace(/^\s+/, '');
      return { from: fromLast(tok), options: s.cites.map((c) => ({ label: c.key, type: 'text', detail: [c.author, c.year].filter(Boolean).join(' '), info: c.title })), validFor: /^[^},]*$/ };
    }
    if ((m = before.match(/\\(input|include|includegraphics|includesvg|bibliography|addbibresource|lstinputlisting)\*?(?:\[[^\]]*\])?\{([^}]*)$/))) {
      const s = await getSymbols();
      const cmd = m[1];
      let opts = [];
      if (cmd === 'includegraphics' || cmd === 'includesvg') opts = s.images;
      else if (cmd === 'bibliography') opts = s.files.filter((f) => /\.bib$/i.test(f)).map((f) => f.replace(/\.bib$/i, ''));
      else if (cmd === 'addbibresource') opts = s.files.filter((f) => /\.bib$/i.test(f));
      else if (cmd === 'lstinputlisting') opts = s.files;
      else opts = s.files.filter((f) => /\.tex$/i.test(f)).map((f) => f.replace(/\.tex$/i, ''));
      return { from: fromLast(m[2]), options: opts.map((f) => ({ label: f, type: 'file' })), validFor: /^[^}]*$/ };
    }
    if ((m = before.match(/\\(begin|end)\{([^}]*)$/))) {
      return { from: fromLast(m[2]), options: ENVS.map((e) => envCompletion(e, m[1] === 'begin')), validFor: /^[^}]*$/ };
    }
    if ((m = before.match(/\\usepackage(?:\[[^\]]*\])?\{([^}]*)$/))) {
      const tok = m[1].split(',').pop();
      return { from: fromLast(tok), options: PKGS.map((p) => ({ label: p, type: 'namespace' })), validFor: /^[^},]*$/ };
    }
    if ((m = before.match(/\\[a-zA-Z]*$/))) {
      if (m[0].length < 2 && !ctx.explicit) return null;
      return { from: ctx.pos - m[0].length, options: cmdCompletions, validFor: /^\\[a-zA-Z]*$/ };
    }
    return null;
  };
}

// Elle yazılan \begin{x} satırından sonra \end{x} ekler
const endInput = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '}' || from !== to) return false;
  const line = view.state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  const m = before.match(/\\begin\{([^{}]*)$/);
  if (!m) return false;
  const name = m[1];
  const nextCh = view.state.sliceDoc(from, from + 1);
  const restStart = nextCh === '}' ? from + 1 : from;
  if (view.state.sliceDoc(restStart, line.to).trim()) return false;
  const lookahead = view.state.doc.sliceString(line.to, Math.min(view.state.doc.length, line.to + 200));
  if (new RegExp(`^\\s*\\\\end\\{${name.replace(/[*]/g, '\\*')}\\}`).test(lookahead.replace(/^\n/, ''))) return false;
  const indent = line.text.match(/^\s*/)[0];
  const insert = `}\n${indent}\t\n${indent}\\end{${name}}`;
  view.dispatch({ changes: { from, to: restStart, insert }, selection: { anchor: from + 1 + 1 + indent.length + 1 }, userEvent: 'input' });
  return true;
});

// ---------- Katlama ----------

const fold = foldService.of((state, lineStart, lineEnd) => {
  const doc = state.doc;
  const line = doc.lineAt(lineStart);
  let m = line.text.match(/^\s*\\begin\{([^}]+)\}/);
  if (m) {
    const name = m[1];
    let depth = 0;
    for (let n = line.number; n <= doc.lines; n++) {
      const t = doc.line(n).text;
      for (const x of t.matchAll(/\\(begin|end)\{([^}]+)\}/g)) if (x[2] === name) depth += x[1] === 'begin' ? 1 : -1;
      if (depth === 0 && n > line.number) return doc.line(n - 1).to > lineEnd ? { from: lineEnd, to: doc.line(n - 1).to } : null;
      if (depth === 0) return null;
    }
    return null;
  }
  if ((m = line.text.match(HEAD))) {
    const lvl = LEVEL[m[1]];
    let last = line.number;
    for (let n = line.number + 1; n <= doc.lines; n++) {
      const t = doc.line(n).text;
      const h = t.match(HEAD);
      if ((h && LEVEL[h[1]] <= lvl) || /^\s*\\end\{document\}/.test(t) || /^\s*\\(?:bibliography|printbibliography|appendix)\b/.test(t)) break;
      if (t.trim()) last = n;
    }
    return last > line.number ? { from: lineEnd, to: doc.line(last).to } : null;
  }
  return null;
});

export function latexExtensions(getSymbols) {
  return [EditorState.languageData.of(() => [{ autocomplete: latexCompletionSource(getSymbols) }]), fold, endInput];
}
