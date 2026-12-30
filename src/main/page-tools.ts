export const PAGE_SNAPSHOT_SCRIPT = `(() => {
  const visible = (el) => {
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
  };
  const nodes = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [contenteditable="true"]'));
  const items = [];
  let n = 0;
  for (const el of nodes) {
    if (!visible(el)) continue;
    n += 1;
    const id = 'c' + n;
    el.setAttribute('data-cordoval-id', id);
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const text = ((el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') + '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    items.push({
      id,
      tag,
      type,
      name: el.getAttribute('name') || '',
      htmlId: el.id || '',
      role: el.getAttribute('role') || '',
      text,
      href: el.href || el.getAttribute('href') || '',
      formAction: el.form ? (el.form.action || '') : '',
      formMethod: el.form ? ((el.form.method || 'get') + '') : '',
      autocomplete: el.getAttribute('autocomplete') || '',
      inForm: !!el.form,
      isSubmit: type === 'submit' || type === 'image' || (tag === 'button' && (!type || type === 'submit')),
      inputMode: el.getAttribute('inputmode') || '',
    });
    if (items.length >= 80) break;
  }
  const bodyText = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 8000);
  return {
    title: document.title || '',
    url: location.href,
    text: bodyText,
    fingerprint: location.href + '|' + document.title + '|' + bodyText.slice(0, 400),
    elements: items,
  };
})()`;

export function highlightScript(id: string): string {
  return `(() => {
    const el = document.querySelector('[data-cordoval-id="${id}"]');
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const old = document.getElementById('cordoval-highlight');
    if (old) old.remove();
    const rect = el.getBoundingClientRect();
    const box = document.createElement('div');
    box.id = 'cordoval-highlight';
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #0A5CFF;border-radius:10px;box-shadow:0 0 0 4px rgba(10,92,255,0.25);left:' + (rect.left - 4) + 'px;top:' + (rect.top - 4) + 'px;width:' + (rect.width + 8) + 'px;height:' + (rect.height + 8) + 'px;';
    document.documentElement.appendChild(box);
    return true;
  })()`;
}

export function clearHighlightScript(): string {
  return `(() => { const old = document.getElementById('cordoval-highlight'); if (old) old.remove(); return true; })()`;
}

export function clickScript(id: string): string {
  return `(() => {
    const el = document.querySelector('[data-cordoval-id="${id}"]');
    if (!el) return { ok: false, reason: 'missing' };
    el.click();
    return { ok: true };
  })()`;
}

export function inspectScript(id: string): string {
  return `(() => {
    const el = document.querySelector('[data-cordoval-id="${id}"]');
    if (!el) return null;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    return {
      tag,
      type,
      name: el.getAttribute('name') || '',
      id: el.id || '',
      role: el.getAttribute('role') || '',
      text: ((el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') + '').replace(/\\s+/g, ' ').trim().slice(0, 160),
      href: el.href || el.getAttribute('href') || '',
      formAction: el.form ? (el.form.action || '') : '',
      formMethod: el.form ? ((el.form.method || 'get') + '') : '',
      autocomplete: el.getAttribute('autocomplete') || '',
      inForm: !!el.form,
      isSubmit: type === 'submit' || type === 'image' || (tag === 'button' && (!type || type === 'submit')),
      inputMode: el.getAttribute('inputmode') || '',
    };
  })()`;
}

export function typeScript(id: string, text: string): string {
  const payload = JSON.stringify(text);
  return `(() => {
    const el = document.querySelector('[data-cordoval-id="${id}"]');
    if (!el) return { ok: false, reason: 'missing' };
    el.focus();
    if (el.isContentEditable) {
      el.textContent = ${payload};
    } else {
      el.value = ${payload};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: true };
  })()`;
}

export function scrollScript(direction: string): string {
  const amount = direction === 'up' ? -600 : 600;
  return `(() => { window.scrollBy({ top: ${amount}, left: 0, behavior: 'instant' }); return { ok: true, y: window.scrollY }; })()`;
}

export function formValuesScript(id: string): string {
  return `(() => {
    const el = document.querySelector('[data-cordoval-id="${id}"]');
    const form = el && el.form;
    if (!form) return '';
    const lines = [];
    for (const field of Array.from(form.elements)) {
      const type = ((field.getAttribute && field.getAttribute('type')) || '').toLowerCase();
      const name = field.getAttribute && (field.getAttribute('name') || field.id || field.getAttribute('aria-label') || '');
      if (!name || type === 'submit' || type === 'button' || type === 'image' || type === 'hidden' || type === 'reset') continue;
      if (type === 'password' || /password|one-time|otp|card|cvc|cvv/i.test(name + ' ' + (field.getAttribute('autocomplete') || ''))) {
        lines.push(name + ': hidden');
        continue;
      }
      if ((type === 'checkbox' || type === 'radio') && !field.checked) continue;
      const value = field.value == null ? '' : String(field.value);
      lines.push(name + ': ' + (value || '(empty)'));
    }
    return lines.join('\\n');
  })()`;
}

export function fingerprintScript(): string {
  return `(() => {
    const text = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 400);
    return location.href + '|' + document.title + '|' + text;
  })()`;
}
