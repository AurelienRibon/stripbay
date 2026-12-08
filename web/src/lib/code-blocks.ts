import type { MarkdownIt } from 'markdown-it';

// markdown-it plugin: each code block, fenced or indented, comes in a `.code-block` box, for its copy button to sit
// at its top right (composables/codeCopy.ts) and stay there while the code scrolls sideways.
export function codeBlocks(md: MarkdownIt): void {
  for (const rule of ['fence', 'code_block'] as const) {
    const render = md.renderer.rules[rule];
    if (!render) continue;
    md.renderer.rules[rule] = (...args) => `<div class="code-block">${render(...args).trimEnd()}</div>\n`;
  }
}

// The code of a block as written: the text of its <pre>, without the line break markdown-it ends it with.
export function blockCode(text: string): string {
  return text.replace(/\n$/, '');
}
