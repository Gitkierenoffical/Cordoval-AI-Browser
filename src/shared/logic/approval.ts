export interface ElementSnapshot {
  tag: string;
  type: string;
  name: string;
  id: string;
  role: string;
  text: string;
  href: string;
  formAction: string;
  formMethod: string;
  autocomplete: string;
  inForm: boolean;
  isSubmit: boolean;
  inputMode: string;
  label?: string;
  frame?: number;
  uncertain?: boolean;
}

export interface ActionSnapshot {
  kind: 'click' | 'type' | 'key' | 'navigate' | 'download' | 'upload' | 'submit' | 'tab';
  url: string;
  pageTitle: string;
  element?: ElementSnapshot | null;
  typedText?: string;
  key?: string;
  modelLabel?: string;
  downloadName?: string;
  formValues?: string;
  uncertain?: boolean;
}

export interface ApprovalDecision {
  needsApproval: boolean;
  blocked: boolean;
  reason: string;
  actionLabel: string;
  dataSummary: string;
}

const SENSITIVE_FIELD = /password|passwd|one-time|otp|totp|cc-|card|cvc|cvv|csc|iban|account.?number|código|codigo|contraseña|mot de passe/i;
const RISKY_WORDS =
  /\b(send|submit|buy|purchase|pay|checkout|order|delete|remove|sign in|signin|log in|login|confirm|transfer|donate|subscribe|unsubscribe|place order|add to cart|comprar|enviar|pagar|eliminar|supprimer|borrar|anmelden|kaufen)\b/i;
const EXECUTABLE = /\.(exe|msi|bat|cmd|com|scr|ps1|dll|apk|dmg|pkg|sh|bin|jar|appimage)$/i;

export function isSensitiveField(element: ElementSnapshot | null | undefined): boolean {
  if (!element) return false;
  const type = (element.type || '').toLowerCase();
  if (type === 'password') return true;
  const blob = `${element.name} ${element.id} ${element.autocomplete} ${element.inputMode} ${element.text} ${element.label || ''}`;
  if (SENSITIVE_FIELD.test(blob)) return true;
  const auto = (element.autocomplete || '').toLowerCase();
  if (['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-csc', 'cc-exp'].includes(auto)) {
    return true;
  }
  return false;
}

function siteOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function raisedByModel(label: string | undefined): boolean {
  if (!label) return false;
  return RISKY_WORDS.test(label) || /password|payment|card|sign.?in/i.test(label);
}

function clearlyHarmless(element: ElementSnapshot | null): boolean {
  if (!element) return false;
  const role = (element.role || '').toLowerCase();
  const tag = (element.tag || '').toLowerCase();
  const type = (element.type || '').toLowerCase();
  const label = `${element.text || ''} ${element.label || ''}`.replace(/\s+/g, ' ').trim();
  if (!label) return false;
  if (RISKY_WORDS.test(label) || RISKY_WORDS.test(element.href || '') || RISKY_WORDS.test(element.formAction || '')) return false;
  if (element.isSubmit || type === 'submit' || type === 'image' || type === 'file') return false;
  const method = (element.formMethod || '').toLowerCase();
  if (method && method !== 'get') return false;
  if (role === 'tab' || tag === 'summary') return true;
  return /^(next|next page|previous|previous page|prev|more|show more|load more|expand|collapse|close|dismiss|search|find|menu|open menu)$/i.test(label) || /^page \d+$/i.test(label);
}

export function isTelemetryRequest(raw: string, resourceType: string): boolean {
  if (resourceType === 'cspReport') return true;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const path = `${url.pathname} ${url.search}`.toLowerCase();
    if (/(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|facebook\.net|hotjar\.com|sentry\.io|clarity\.ms|scorecardresearch\.com|nr-data\.net|mixpanel\.com|segment\.io|segment\.com|amplitude\.com)$/.test(host)) {
      return true;
    }
    if (/\/(analytics|telemetry|beacon|collect|csp-report|g\/collect)(\/|$|\?)/.test(url.pathname.toLowerCase())) return true;
    if (resourceType === 'ping' && /(analytics|telemetry|beacon|collect|metrics)/.test(`${host} ${path}`)) return true;
    return false;
  } catch {
    return false;
  }
}

function isFormField(element: ElementSnapshot | null): boolean {
  if (!element) return false;
  const tag = (element.tag || '').toLowerCase();
  const type = (element.type || '').toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag !== 'input') return false;
  return !['submit', 'button', 'image', 'file', 'reset', 'hidden'].includes(type);
}

function plainNavigation(element: ElementSnapshot | null): boolean {
  if (!element) return false;
  const tag = (element.tag || '').toLowerCase();
  const role = (element.role || '').toLowerCase();
  if (tag !== 'a' && role !== 'link') return false;
  const href = element.href || '';
  if (!href.startsWith('http://') && !href.startsWith('https://')) return false;
  if (element.type === 'file') return false;
  const text = `${element.text} ${element.label || ''} ${href} ${element.formAction}`;
  if (RISKY_WORDS.test(text)) return false;
  try {
    const url = new URL(href);
    if (/(checkout|confirm|delete|remove|purchase|payment|signin|sign-in|login|logout)/.test(`${url.pathname} ${url.search}`.toLowerCase())) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

export function decideApproval(snapshot: ActionSnapshot): ApprovalDecision {
  const element = snapshot.element ?? null;
  const site = siteOf(snapshot.url);
  const modelRaised = raisedByModel(snapshot.modelLabel);

  if (snapshot.kind === 'type' && isSensitiveField(element)) {
    return {
      needsApproval: false,
      blocked: true,
      reason: 'The assistant never types into password, one-time code or card fields. Please type that yourself.',
      actionLabel: 'Type into a sensitive field',
      dataSummary: 'Hidden',
    };
  }

  if (snapshot.kind === 'type') {
    return {
      needsApproval: false,
      blocked: false,
      reason: '',
      actionLabel: 'type',
      dataSummary: '',
    };
  }

  if (snapshot.kind === 'click' && isFormField(element) && !RISKY_WORDS.test(`${element?.text || ''} ${element?.label || ''}`)) {
    return {
      needsApproval: false,
      blocked: false,
      reason: '',
      actionLabel: 'click',
      dataSummary: '',
    };
  }

  if (snapshot.kind === 'navigate' || snapshot.kind === 'tab') {
    try {
      const url = new URL(snapshot.url);
      if (url.protocol === 'mailto:' || (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'cordoval:')) {
        return {
          needsApproval: true,
          blocked: false,
          reason: 'This would open another app or send a message.',
          actionLabel: `Open ${url.protocol} address`,
          dataSummary: snapshot.url,
        };
      }
      const actionUrl = /(checkout|confirm|delete|remove|purchase|payment|signin|sign-in|login)/.test(`${url.pathname} ${url.search}`.toLowerCase());
      if (actionUrl || RISKY_WORDS.test(snapshot.url) || snapshot.uncertain) {
        return {
          needsApproval: true,
          blocked: false,
          reason: 'This address may send, buy, delete, submit or sign in.',
          actionLabel: snapshot.kind === 'tab' ? 'Open a new tab' : 'Open an address',
          dataSummary: snapshot.url,
        };
      }
    } catch {
      return {
        needsApproval: true,
        blocked: false,
        reason: 'The address is unclear, so approval is needed.',
        actionLabel: 'Open an address',
        dataSummary: snapshot.url,
      };
    }
  }

  if (snapshot.kind === 'download') {
    const name = snapshot.downloadName || '';
    if (EXECUTABLE.test(name) || snapshot.uncertain || !name) {
      return {
        needsApproval: true,
        blocked: false,
        reason: 'This download may be a program or the file type is unclear.',
        actionLabel: 'Download a file',
        dataSummary: name || snapshot.url,
      };
    }
  }

  if (snapshot.kind === 'upload' || element?.type === 'file') {
    return {
      needsApproval: true,
      blocked: false,
      reason: 'This would upload a file from your computer.',
      actionLabel: 'Upload a file',
      dataSummary: snapshot.downloadName || 'A file chosen on this computer',
    };
  }

  const method = (element?.formMethod || '').toLowerCase();
  const href = element?.href || '';
  const text = `${element?.text || ''} ${element?.label || ''} ${element?.name || ''} ${element?.id || ''}`;
  const type = (element?.type || '').toLowerCase();
  const tag = (element?.tag || '').toLowerCase();
  const role = (element?.role || '').toLowerCase();

  const searchField =
    type === 'search' ||
    role === 'searchbox' ||
    /^(q|query|search|s)$/i.test(element?.name || '') ||
    /search/i.test(`${element?.label || ''} ${element?.text || ''}`);
  const searchEnter = snapshot.kind === 'key' && snapshot.key === 'Enter' && searchField && (method === '' || method === 'get') && !RISKY_WORDS.test(text);

  const formSubmit =
    snapshot.kind === 'submit' ||
    element?.isSubmit ||
    type === 'submit' ||
    type === 'image' ||
    (snapshot.kind === 'key' && snapshot.key === 'Enter' && !searchEnter);

  const harmless = clearlyHarmless(element);
  const scripted =
    snapshot.kind === 'click' &&
    !plainNavigation(element) &&
    !harmless &&
    (tag === 'button' || tag === 'input' || tag === 'summary' || role === 'button' || role === 'menuitem' || role === 'link' || role === 'tab' || !element?.text);

  const riskyControl = RISKY_WORDS.test(text) || RISKY_WORDS.test(href) || RISKY_WORDS.test(element?.formAction || '');
  const mailto = href.toLowerCase().startsWith('mailto:');
  const external = href !== '' && !href.startsWith('http:') && !href.startsWith('https:') && !href.startsWith('#') && !href.startsWith('/');
  const paymentField = element ? isSensitiveField(element) && snapshot.kind !== 'type' : false;
  const unclear = Boolean(snapshot.uncertain || element?.uncertain || (snapshot.kind === 'click' && !plainNavigation(element) && !harmless && !scripted && tag !== 'a'));

  if (unclear && (snapshot.kind === 'click' || snapshot.kind === 'key')) {
    return {
      needsApproval: true,
      blocked: false,
      reason: 'The target is unclear, so approval is needed.',
      actionLabel: 'Use a control on the page',
      dataSummary: text.trim() || snapshot.url,
    };
  }

  if (formSubmit || scripted || riskyControl || mailto || external || paymentField || modelRaised) {
    const destination = element?.formAction || snapshot.url;
    const dataBits = [
      element?.formAction ? `Form action: ${element.formAction}` : '',
      method ? `Method: ${method.toUpperCase()}` : '',
      snapshot.formValues ? `Values:\n${snapshot.formValues}` : '',
      href ? `Link: ${href}` : '',
      text.trim() ? `Control: ${text.trim()}` : '',
    ].filter(Boolean);
    const actionLabel = formSubmit
      ? `Submit form to ${siteOf(destination)}`
      : riskyControl
        ? `${text.trim() || 'Use a sensitive control'} on ${site}`
        : scripted
          ? `Use ${text.trim() || 'a control'} on ${site}`
          : `Continue on ${site}`;
    return {
      needsApproval: true,
      blocked: false,
      reason: modelRaised && !(formSubmit || riskyControl || scripted)
        ? 'The assistant described this as a sensitive action.'
        : 'This may send, buy, delete, submit or sign in.',
      actionLabel,
      dataSummary: dataBits.join('\n'),
    };
  }

  return {
    needsApproval: false,
    blocked: false,
    reason: '',
    actionLabel: snapshot.kind,
    dataSummary: '',
  };
}

export function approvalStillValid(
  approved: { url: string; elementKey: string; pageFingerprint: string },
  current: { url: string; elementKey: string; pageFingerprint: string },
): boolean {
  return (
    approved.url === current.url &&
    approved.elementKey === current.elementKey &&
    approved.pageFingerprint === current.pageFingerprint
  );
}

export function elementKey(element: ElementSnapshot | null | undefined): string {
  if (!element) return '';
  return [element.tag, element.type, element.id, element.name, element.href, element.text, element.label || '', element.formAction, element.formMethod, String(element.frame ?? '')].join('|');
}

export function isExecutableName(name: string): boolean {
  return EXECUTABLE.test(name);
}
