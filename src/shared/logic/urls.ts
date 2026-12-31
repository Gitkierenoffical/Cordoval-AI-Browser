const PRIVATE_HOSTS = new Set(['localhost', '::1', '0.0.0.0']);

function ipv4Parts(host: string): number[] | null {
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    const value = host.startsWith('0x') || host.startsWith('0X') ? parseInt(host, 16) : Number(host);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) return null;
    return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  }
  const chunks = host.split('.');
  if (chunks.length < 1 || chunks.length > 4) return null;
  if (!chunks.every((chunk) => /^\d+$/.test(chunk) || /^0x[0-9a-f]+$/i.test(chunk) || /^0[0-7]+$/.test(chunk))) return null;
  const numbers = chunks.map((chunk) => {
    if (chunk.startsWith('0x') || chunk.startsWith('0X')) return parseInt(chunk, 16);
    if (/^0[0-7]+$/.test(chunk)) return parseInt(chunk, 8);
    return Number(chunk);
  });
  if (numbers.some((value) => !Number.isInteger(value) || value < 0)) return null;
  if (chunks.length === 4) {
    if (numbers.some((value) => value > 255)) return null;
    return numbers;
  }
  if (chunks.length === 1) return null;
  const last = numbers[numbers.length - 1];
  const head = numbers.slice(0, -1);
  if (head.some((value) => value > 255)) return null;
  const restBits = (4 - head.length) * 8;
  if (last >= 2 ** restBits) return null;
  const bytes = [...head];
  for (let shift = restBits - 8; shift >= 0; shift -= 8) bytes.push((last >>> shift) & 255);
  return bytes;
}

function privateIpv4(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function mappedIpv4(host: string): number[] | null {
  const dotted = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) return ipv4Parts(dotted[1]);
  const hex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hex) return null;
  const high = parseInt(hex[1], 16);
  const low = parseInt(hex[2], 16);
  return [(high >>> 8) & 255, high & 255, (low >>> 8) & 255, low & 255];
}

export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === '::' || host === '::1') return true;
  const mapped = mappedIpv4(host);
  if (mapped) return privateIpv4(mapped);
  const v4 = ipv4Parts(host);
  if (v4 && (host.includes('.') || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host))) return privateIpv4(v4);
  if (host.includes(':')) {
    const first = host.split(':')[0];
    if (first === 'fc' || first === 'fd' || host.startsWith('fc') || host.startsWith('fd')) {
      const nibble = parseInt(host.slice(0, 2), 16);
      if (nibble >= 0xfc && nibble <= 0xfd) return true;
    }
    if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) return true;
  }
  return false;
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) return false;
  if (PRIVATE_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host.includes(':') || /^\d/.test(host) || host.startsWith('0x')) return isPrivateAddress(host);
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

export function looksLikeActionUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const blob = `${url.pathname} ${url.search}`.toLowerCase();
    return /(checkout|confirm|delete|remove|purchase|payment|signin|sign-in|login|logout|unsubscribe|transfer|donate)/.test(blob);
  } catch {
    return true;
  }
}
