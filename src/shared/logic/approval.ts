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
}

export interface ActionSnapshot {
  kind: 'click' | 'type' | 'key' | 'navigate' | 'download' | 'upload' | 'submit';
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

const SENSITIVE_FIELD = /password|passwd|one-time|otp|totp|cc-|card|cvc|cvv|csc|iban|account.?number/i;
const RISKY_WORDS =
  /\b(send|submit|buy|purchase|pay|checkout|order|delete|remove|sign in|signin|log in|login|confirm|transfer|donate|subscribe|unsubscribe|place order|add to cart)\b/i;
const EXECUTABLE = /\.(exe|msi|bat|cmd|com|scr|ps1|dll|apk|dmg|pkg|sh|bin|jar|appimage)$/i;

export function isSensitiveField(element: ElementSnapshot | null | undefined): boolean {
  if (!element) return false;
  const type = (element.type || '').toLowerCase();
  if (type === 'password') return true;
  const blob = `${element.name} ${element.id} ${element.autocomplete} ${element.inputMode} ${element.text}`;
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

  if (snapshot.kind === 'navigate') {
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
    if (EXECUTABLE.test(name) || snapshot.uncertain) {
      return {
        needsApproval: true,
        blocked: false,
        reason: 'This download may be a program or the file type is unclear.',
        actionLabel: 'Download a file',
        dataSummary: name || snapshot.url,
      };
    }
  }

  if (snapshot.kind === 'upload') {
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
  const text = `${element?.text || ''} ${element?.name || ''} ${element?.id || ''}`;
  const type = (element?.type || '').toLowerCase();
  const tag = (element?.tag || '').toLowerCase();

  const formSubmit =
    snapshot.kind === 'submit' ||
    element?.isSubmit ||
    type === 'submit' ||
    type === 'image' ||
    (snapshot.kind === 'key' && snapshot.key === 'Enter' && !!element?.inForm) ||
    (snapshot.kind === 'click' && element?.inForm && (tag === 'button' && type !== 'button'));

  const riskyControl = RISKY_WORDS.test(text) || RISKY_WORDS.test(href) || RISKY_WORDS.test(element?.formAction || '');
  const mailto = href.toLowerCase().startsWith('mailto:');
  const external = href !== '' && !href.startsWith('http:') && !href.startsWith('https:') && !href.startsWith('#') && !href.startsWith('/');
  const paymentField = element ? isSensitiveField(element) && snapshot.kind !== 'type' : false;
  const nonGet = method !== '' && method !== 'get';

  if (snapshot.uncertain && (snapshot.kind === 'click' || snapshot.kind === 'key')) {
    return {
      needsApproval: true,
      blocked: false,
      reason: 'The target is unclear, so approval is needed.',
      actionLabel: 'Use a control on the page',
      dataSummary: text.trim() || snapshot.url,
    };
  }

  if (formSubmit || riskyControl || mailto || external || paymentField || nonGet || modelRaised) {
    const dataBits = [
      element?.formAction ? `Form action: ${element.formAction}` : '',
      method ? `Method: ${method.toUpperCase()}` : '',
      snapshot.typedText ? `Text: ${snapshot.typedText}` : '',
      snapshot.formValues ? `Values:\n${snapshot.formValues}` : '',
      href ? `Link: ${href}` : '',
      text.trim() ? `Control: ${text.trim()}` : '',
    ].filter(Boolean);
    return {
      needsApproval: true,
      blocked: false,
      reason: modelRaised && !(formSubmit || riskyControl)
        ? 'The assistant described this as a sensitive action.'
        : 'This may send, buy, delete, submit or sign in.',
      actionLabel: formSubmit ? 'Submit a form' : riskyControl ? 'Use a sensitive control' : 'Continue with a sensitive action',
      dataSummary: dataBits.join('\n') || snapshot.url,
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
  return [element.tag, element.type, element.id, element.name, element.href, element.text].join('|');
}
