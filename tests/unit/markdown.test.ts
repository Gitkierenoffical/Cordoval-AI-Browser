import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/shared/logic/markdown';

describe('assistant Markdown rendering', () => {
  it('renders a contiguous ordered list with its numbers intact', () => {
    const html = renderMarkdown('1. First step\n2. Second step\n3. Third step');
    expect(html).toBe('<ol><li>First step</li><li>Second step</li><li>Third step</li></ol>');
  });

  it('keeps one ordered list when items are separated by blank lines', () => {
    const html = renderMarkdown('1. First step\n\n2. Second step\n\n3. Third step');
    expect(html).toBe('<ol><li>First step</li><li>Second step</li><li>Third step</li></ol>');
    expect(html.match(/<ol/g)).toHaveLength(1);
  });

  it('emits a start number when an ordered list does not begin at one', () => {
    const html = renderMarkdown('3. Third step\n4. Fourth step');
    expect(html).toBe('<ol start="3"><li>Third step</li><li>Fourth step</li></ol>');
  });

  it('continues numbering after an interrupting paragraph', () => {
    const html = renderMarkdown('1. First step\n\nSome notes.\n\n3. Third step');
    expect(html).toBe('<ol><li>First step</li></ol><p>Some notes.</p><ol start="3"><li>Third step</li></ol>');
  });

  it('escapes raw HTML and special characters', () => {
    const html = renderMarkdown('<script>alert("x")</script> & more <b>bold</b>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; more &lt;b&gt;bold&lt;/b&gt;');
  });
});
