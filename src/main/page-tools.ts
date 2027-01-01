import { scriptData, validControlId } from '../shared/logic/ids';

const FINDER = `
  const findControl = (id) => {
    const roots = [document];
    const walk = (root) => {
      const found = root.querySelector('[data-cordoval-id="' + CSS.escape(id) + '"]');
      if (found) return found;
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.shadowRoot) {
          const inner = walk(el.shadowRoot);
          if (inner) return inner;
        }
      }
      return null;
    };
    for (const root of roots) {
      const found = walk(root);
      if (found) return found;
    }
    return null;
  };
`;

const LABELLER = `
  const cleanText = (value) => String(value || '')
    .replace(/[\uE000-\uF8FF]/g, ' ')
    .replace(/[\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
  const nodeText = (node) => {
    if (!node) return '';
    if (node.nodeType === 3) return cleanText(node.nodeValue || '');
    if (node.nodeType !== 1) return '';
    if (node.getAttribute('aria-hidden') === 'true' || node.hidden) return '';
    const tag = node.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'SVG' || tag === 'svg') return '';
    const cls = node.getAttribute && (node.getAttribute('class') || '');
    if (/material-icons|material-symbols|iconfont/i.test(cls)) return '';
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';
    let out = '';
    for (const child of Array.from(node.childNodes)) out += nodeText(child) + ' ';
    return out;
  };
  const labelFor = (el) => {
    const bits = [];
    const root = el.getRootNode ? el.getRootNode() : document;
    const scope = root.querySelector ? root : document;
    if (el.id) {
      const label = scope.querySelector('label[for="' + CSS.escape(el.id) + '"]')
        || document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (label) bits.push(nodeText(label));
    }
    const parent = el.closest('label');
    if (parent) bits.push(nodeText(parent));
    const labelled = el.getAttribute('aria-labelledby');
    if (labelled) {
      for (const id of labelled.split(/\\s+/)) {
        const node = scope.getElementById ? scope.getElementById(id) : document.getElementById(id);
        if (node) bits.push(nodeText(node));
      }
    }
    bits.push(cleanText(el.getAttribute('aria-label') || ''));
    return cleanText(bits.join(' ')).slice(0, 160);
  };
`;

const FORM_PRINT = `
  const formPrint = () => Array.from(document.forms).map((form) => {
    const values = Array.from(form.elements).map((field) => {
      const type = ((field.getAttribute && field.getAttribute('type')) || '').toLowerCase();
      const name = (field.getAttribute && (field.getAttribute('name') || field.id)) || '';
      const value = field.value == null ? '' : String(field.value);
      return type + ':' + name + '=' + value;
    }).join('&');
    return (form.action || '') + ' ' + (form.method || 'get') + ' ' + values;
  }).join('|');
`;

function guarded(id: string, body: string): string {
  if (!validControlId(id)) {
    return `(() => ({ ok: false, reason: 'bad-id' }))()`;
  }
  return `(() => { const data = ${scriptData({ id })}; ${FINDER} ${body} })()`;
}

export function snapshotScript(frameIndex: number): string {
  const frame = Math.max(0, Math.min(8, Number(frameIndex) || 0));
  return `(() => {
    const frame = ${frame};
    const base = frame * 1000;
    const ceiling = base + 999;
    const visible = (el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
    };
    ${LABELLER}
    ${FORM_PRINT}
    if (!window.__cordovalSeq || window.__cordovalSeq < base) window.__cordovalSeq = base;
    const items = [];
    const visit = (root) => {
      const nodes = Array.from(root.querySelectorAll('a, button, input, textarea, select, summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [contenteditable="true"], [onclick]'));
      for (const el of nodes) {
        if (!visible(el)) continue;
        const existing = el.getAttribute('data-cordoval-id') || '';
        let id = /^c[1-9]\\d{0,3}$/.test(existing) ? existing : '';
        if (!id) {
          window.__cordovalSeq += 1;
          if (window.__cordovalSeq > ceiling) continue;
          id = 'c' + window.__cordovalSeq;
          el.setAttribute('data-cordoval-id', id);
        }
        const tag = el.tagName.toLowerCase();
        const type = (el.getAttribute('type') || '').toLowerCase();
        const label = labelFor(el);
        const text = cleanText(nodeText(el) || el.value || label || el.getAttribute('placeholder') || '').slice(0, 120);
        items.push({
          id, tag, type,
          name: el.getAttribute('name') || '',
          htmlId: el.id || '',
          role: el.getAttribute('role') || '',
          text, label,
          href: el.href || el.getAttribute('href') || '',
          formAction: el.form ? (el.form.action || '') : '',
          formMethod: el.form ? ((el.form.method || 'get') + '') : '',
          autocomplete: el.getAttribute('autocomplete') || '',
          inForm: !!el.form,
          isSubmit: type === 'submit' || type === 'image' || (tag === 'button' && (!type || type === 'submit')),
          inputMode: el.getAttribute('inputmode') || '',
        });
        if (items.length >= 80) return;
      }
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.shadowRoot) visit(el.shadowRoot);
        if (items.length >= 80) return;
      }
    };
    visit(document);
    const bodyText = document.body ? cleanText(nodeText(document.body)).slice(0, 8000) : '';
    return {
      title: document.title || '',
      url: location.href,
      text: bodyText,
      fingerprint: location.href + '|' + document.title + '|' + bodyText + '|' + formPrint(),
      elements: items,
      next: window.__cordovalSeq,
    };
  })()`;
}

export function highlightScript(id: string): string {
  return guarded(id, `
    const el = findControl(data.id);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const old = document.getElementById('cordoval-highlight');
    if (old) old.remove();
    const rect = el.getBoundingClientRect();
    const box = document.createElement('div');
    box.id = 'cordoval-highlight';
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #0A5CFF;border-radius:10px;left:' + (rect.left - 4) + 'px;top:' + (rect.top - 4) + 'px;width:' + (rect.width + 8) + 'px;height:' + (rect.height + 8) + 'px;';
    document.documentElement.appendChild(box);
    return true;
  `);
}

export function clearHighlightScript(): string {
  return `(() => { const old = document.getElementById('cordoval-highlight'); if (old) old.remove(); return true; })()`;
}

export function clickScript(id: string): string {
  return guarded(id, `
    const el = findControl(data.id);
    if (!el) return { ok: false, reason: 'missing' };
    el.click();
    return { ok: true };
  `);
}

export function inspectScript(id: string): string {
  return guarded(id, `
    const el = findControl(data.id);
    if (!el) return null;
    ${LABELLER}
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const label = labelFor(el);
    return {
      tag, type,
      name: el.getAttribute('name') || '',
      id: el.id || '',
      role: el.getAttribute('role') || '',
      text: cleanText(nodeText(el) || el.value || label || el.getAttribute('placeholder') || '').slice(0, 160),
      label,
      href: el.href || el.getAttribute('href') || '',
      formAction: el.form ? (el.form.action || '') : '',
      formMethod: el.form ? ((el.form.method || 'get') + '') : '',
      autocomplete: el.getAttribute('autocomplete') || '',
      inForm: !!el.form,
      isSubmit: type === 'submit' || type === 'image' || (tag === 'button' && (!type || type === 'submit')),
      inputMode: el.getAttribute('inputmode') || '',
    };
  `);
}

export function typeScript(id: string, text: string): string {
  if (!validControlId(id)) return `(() => ({ ok: false, reason: 'bad-id' }))()`;
  return `(() => {
    const data = ${scriptData({ id, text })};
    ${FINDER}
    const el = findControl(data.id);
    if (!el) return { ok: false, reason: 'missing' };
    el.focus();
    if (el.isContentEditable) el.textContent = data.text;
    else {
      el.value = data.text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: true };
  })()`;
}

export function enterScript(id: string): string {
  return guarded(id, `
    const el = findControl(data.id);
    if (!el) return false;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    if (el.form && el.form.requestSubmit) el.form.requestSubmit();
    return true;
  `);
}

export function scrollScript(direction: string): string {
  const amount = direction === 'up' ? -600 : 600;
  return `(() => { window.scrollBy({ top: ${amount}, left: 0, behavior: 'instant' }); return { ok: true, y: window.scrollY }; })()`;
}

export function formValuesScript(id: string): string {
  return guarded(id, `
    const el = findControl(data.id);
    const form = el && el.form;
    if (!form) return '';
    const lines = [];
    for (const field of Array.from(form.elements)) {
      const type = ((field.getAttribute && field.getAttribute('type')) || '').toLowerCase();
      const name = field.getAttribute && (field.getAttribute('name') || field.id || field.getAttribute('aria-label') || '');
      if (!name || type === 'submit' || type === 'button' || type === 'image' || type === 'reset') continue;
      let label = '';
      if (field.id) {
        const node = document.querySelector('label[for="' + CSS.escape(field.id) + '"]');
        if (node) label = node.innerText || '';
      }
      const labelled = field.getAttribute && field.getAttribute('aria-labelledby');
      if (labelled) {
        for (const id of labelled.split(/\\s+/)) {
          const node = document.getElementById(id);
          if (node) label += ' ' + (node.innerText || '');
        }
      }
      if (type === 'password' || type === 'hidden' || /password|one-time|otp|card|cvc|cvv/i.test(name + ' ' + label + ' ' + (field.getAttribute('autocomplete') || ''))) {
        lines.push(name + ': hidden');
        continue;
      }
      if ((type === 'checkbox' || type === 'radio') && !field.checked) continue;
      const value = field.value == null ? '' : String(field.value);
      lines.push(name + ': ' + (value || '(empty)'));
    }
    return lines.join('\\n');
  `);
}

export const PAGE_SNAPSHOT_SCRIPT = snapshotScript(0);

export function fingerprintScript(): string {
  return `(() => {
    ${FORM_PRINT}
    const text = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\\s+/g, ' ').trim();
    return location.href + '|' + document.title + '|' + text + '|' + formPrint();
  })()`;
}
