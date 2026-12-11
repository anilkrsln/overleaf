export const HEAD = /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\{/;
export const LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };

export function computeOutline(text) {
  const out = [];
  text.split('\n').forEach((l, i) => {
    const m = l.match(/^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\{(.*)\}/);
    if (m) out.push({ level: LEVEL[m[1]], title: m[2].replace(/\\[a-zA-Z]+\*?\s*/g, '').replace(/[{}]/g, ''), line: i + 1 });
  });
  return out;
}

