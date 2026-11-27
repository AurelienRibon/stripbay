import type { StateCore, Token } from 'markdown-it';

// markdown-it core rule: in a table cell, each run of digits takes tabular figures (`.num`), so numbers line up.
// Not the whole cell: the font's tabular feature also widens , . : ; # % to the width of a digit.
export function tableFigures(state: StateCore): void {
  const { tokens } = state;
  for (let i = 1; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline?.type !== 'inline' || !inline.children || tokens[i - 1]?.type !== 'td_open') continue;
    inline.children = inline.children.flatMap((child) =>
      child.type === 'text' ? figureTokens(state, child.content) : [child],
    );
  }
}

// "1,234 ms" gives a span on 1, ",", a span on 234, " ms".
function figureTokens(state: StateCore, content: string): Token[] {
  return content.split(/(\d+)/).flatMap((piece, index) => {
    if (!piece) return [];
    const text = new state.Token('text', '', 0);
    text.content = piece;
    if (index % 2 === 0) return [text];
    const open = new state.Token('figures_open', 'span', 1);
    open.attrs = [['class', 'num']];
    return [open, text, new state.Token('figures_close', 'span', -1)];
  });
}
