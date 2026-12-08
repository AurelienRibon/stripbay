import { describe, expect, test } from 'bun:test';
import MarkdownIt from '../web/node_modules/markdown-it'; // a dependency of the UI only
import { blockCode, codeBlocks } from '../web/src/lib/code-blocks';

const md = new MarkdownIt().use(codeBlocks);

describe('code blocks', () => {
  test('come in a box, fenced or indented', () => {
    expect(md.render('```yaml\nname: STOIC\n```')).toBe(
      '<div class="code-block"><pre><code class="language-yaml">name: STOIC\n</code></pre></div>\n',
    );
    expect(md.render('    stripbay list')).toBe(
      '<div class="code-block"><pre><code>stripbay list\n</code></pre></div>\n',
    );
  });

  test('copy as written, without the line break that ends them', () => {
    expect(blockCode('a:\n  b: c\n')).toBe('a:\n  b: c');
    expect(blockCode('line\n\n')).toBe('line\n');
  });
});
