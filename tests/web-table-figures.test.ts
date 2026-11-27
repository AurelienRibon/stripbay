import { describe, expect, test } from 'bun:test';
import MarkdownIt from '../web/node_modules/markdown-it'; // a dependency of the UI only
import { tableFigures } from '../web/src/lib/table-figures';

const md = new MarkdownIt();
md.core.ruler.push('table-figures', tableFigures);

function cells(markdown: string): string[] {
  return [...md.render(markdown).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((match) => match[1] ?? '');
}

describe('figures in a table', () => {
  test('digits take tabular figures, the punctuation around them keeps its own width', () => {
    expect(cells('| a | b |\n|---|--:|\n| Terminal, Agents | 1,234.5 ms |')).toEqual([
      'Terminal, Agents',
      '<span class="num">1</span>,<span class="num">234</span>.<span class="num">5</span> ms',
    ]);
  });

  test('digits in a link or in emphasis, not in code', () => {
    expect(cells('| a |\n|---|\n| **12** [v3](https://x.io) `404` |')).toEqual([
      '<strong><span class="num">12</span></strong> <a href="https://x.io">v<span class="num">3</span></a> <code>404</code>',
    ]);
  });

  test('headers and prose outside tables are left as they are', () => {
    expect(md.render('| 2026 |\n|---|\n| x |')).toContain('<th>2026</th>');
    expect(md.render('In 2026, 3 tickets.')).toBe('<p>In 2026, 3 tickets.</p>\n');
  });
});
