const PRIVATE_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (PRIVATE_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(host)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(host)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(host)) return true;
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true;
  return false;
}

export function classifyUrl(raw: string): {
  ok: boolean;
  kind: 'http' | 'https' | 'file' | 'internal' | 'mailto' | 'external' | 'invalid';
  url?: URL;
} {
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:') return { ok: true, kind: 'http', url };
    if (url.protocol === 'https:') return { ok: true, kind: 'https', url };
    if (url.protocol === 'file:') return { ok: true, kind: 'file', url };
    if (url.protocol === 'cordoval:') return { ok: true, kind: 'internal', url };
    if (url.protocol === 'mailto:') return { ok: true, kind: 'mailto', url };
    return { ok: true, kind: 'external', url };
  } catch {
    return { ok: false, kind: 'invalid' };
  }
}

export function assistantMayOpen(raw: string, userOpened: Set<string>): { allowed: boolean; reason: string } {
  const classified = classifyUrl(raw);
  if (!classified.ok || !classified.url) {
    return { allowed: false, reason: 'That address is not valid.' };
  }
  if (classified.kind === 'file' || classified.kind === 'internal') {
    if (userOpened.has(raw) || userOpened.has(classified.url.href)) {
      return { allowed: true, reason: '' };
    }
    return { allowed: false, reason: 'The assistant cannot open local or internal pages unless you opened them yourself.' };
  }
  if (classified.kind === 'http' || classified.kind === 'https') {
    if (isPrivateHost(classified.url.hostname)) {
      const origin = classified.url.origin;
      const opened = [...userOpened].some((item) => {
        try {
          return new URL(item).origin === origin;
        } catch {
          return false;
        }
      });
      if (!opened) {
        return { allowed: false, reason: 'The assistant cannot open local or private network addresses unless you opened that site yourself.' };
      }
    }
    return { allowed: true, reason: '' };
  }
  return { allowed: false, reason: 'The assistant cannot open that kind of address.' };
}

export function looksLikeUrl(input: string): boolean {
  const text = input.trim();
  if (!text) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return true;
  if (text.includes(' ') || text.includes('\n')) return false;
  return text.includes('.') || text.startsWith('localhost');
}

export function normaliseAddress(input: string, searchEngine: 'duckduckgo' | 'bing'): string {
  const text = input.trim();
  if (!text) return 'cordoval://newtab/';
  if (looksLikeUrl(text)) {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return text;
    return `https://${text}`;
  }
  const q = encodeURIComponent(text);
  if (searchEngine === 'bing') return `https://www.bing.com/search?q=${q}`;
  return `https://duckduckgo.com/?q=${q}`;
}

export const SIGN_IN_BLOCK_PATTERNS = [
  /this browser or app may not be secure/i,
  /couldn.?t sign you in/i,
  /browser or app may not be secure/i,
  /signin.?rejected/i,
  /this browser is not secure/i,
  /unsupported browser/i,
  /browser is no longer supported/i,
];

export function pageLooksBlocked(text: string): boolean {
  return SIGN_IN_BLOCK_PATTERNS.some((pattern) => pattern.test(text));
}
