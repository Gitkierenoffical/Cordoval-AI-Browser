export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function inlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

export function renderMarkdown(raw: string): string {
  const lines = escapeHtml(raw).split(/\n/);
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const close = () => {
    if (!list) return;
    out.push(`</${list}>`);
    list = null;
  };
  const listKind = (line: string): 'ul' | 'ol' | null => {
    if (/^\s*[-*]\s+/.test(line)) return 'ul';
    if (/^\s*\d+\.\s+/.test(line)) return 'ol';
    return null;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (bullet || numbered) {
      const kind: 'ul' | 'ol' = bullet ? 'ul' : 'ol';
      if (list !== kind) {
        close();
        if (numbered) {
          const start = Number.parseInt(numbered[1], 10);
          out.push(start > 1 ? `<ol start="${start}">` : '<ol>');
        } else {
          out.push('<ul>');
        }
        list = kind;
      }
      const itemText = bullet ? bullet[1] : numbered?.[2] || '';
      out.push(`<li>${inlineMarkdown(itemText)}</li>`);
      continue;
    }
    if (!line.trim()) {
      if (list) {
        let nextKind: 'ul' | 'ol' | null = null;
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim()) {
            nextKind = listKind(lines[j]);
            break;
          }
        }
        if (nextKind === list) continue;
      }
      close();
      continue;
    }
    close();
    out.push(`<p>${inlineMarkdown(line)}</p>`);
  }
  close();
  return out.join('') || `<p>${inlineMarkdown(escapeHtml(raw))}</p>`;
}
