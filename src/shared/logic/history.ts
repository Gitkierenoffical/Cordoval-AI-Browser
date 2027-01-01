export interface HistoryLike {
  title: string;
  url: string;
}

function normaliseHost(hostname: string): string {
  let host = hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'bbc.com') host = 'bbc.co.uk';
  else if (host.endsWith('.bbc.com')) host = `${host.slice(0, -'.bbc.com'.length)}.bbc.co.uk`;
  return host;
}

function parse(raw: string): URL | null {
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

export function historyUrlKey(raw: string): string {
  const url = parse(raw);
  if (!url) return raw.trim().toLowerCase();
  const host = normaliseHost(url.hostname);
  const port = url.port && !((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) ? `:${url.port}` : '';
  let path = url.pathname || '/';
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return `${host}${port}${path}${url.search}`;
}

export function historyPath(raw: string): string {
  const url = parse(raw);
  if (!url) return raw.trim().toLowerCase();
  let path = url.pathname || '/';
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path;
}

function bareUrlForm(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

export function isBareUrlTitle(title: string, url: string): boolean {
  const clean = title.trim();
  if (!clean) return false;
  return bareUrlForm(clean) === bareUrlForm(url);
}

export function isConsecutiveHistoryDuplicate(a: HistoryLike, b: HistoryLike): boolean {
  if (historyUrlKey(a.url) === historyUrlKey(b.url)) return true;
  const titleA = isBareUrlTitle(a.title, a.url) ? '' : a.title.trim().toLowerCase();
  const titleB = isBareUrlTitle(b.title, b.url) ? '' : b.title.trim().toLowerCase();
  return Boolean(titleA && titleB && titleA === titleB && historyPath(a.url) === historyPath(b.url));
}

export function prependHistory<T extends HistoryLike>(history: T[], entry: T, limit = 2000): T[] {
  if (history.length && isConsecutiveHistoryDuplicate(history[0], entry)) {
    return [entry, ...history.slice(1)].slice(0, limit);
  }
  return [entry, ...history].slice(0, limit);
}

export function dedupeHistory<T extends HistoryLike>(history: T[]): T[] {
  const output: T[] = [];
  for (const entry of history) {
    const previous = output[output.length - 1];
    if (previous && isConsecutiveHistoryDuplicate(previous, entry)) continue;
    output.push(entry);
  }
  return output;
}

export function historyDisplay(item: HistoryLike): { title: string; url: string; showUrl: boolean } {
  const url = String(item.url || '');
  const rawTitle = String(item.title || '').trim();
  if (!rawTitle || isBareUrlTitle(rawTitle, url)) {
    const parsed = parse(url);
    if (parsed) {
      const host = parsed.hostname.replace(/^www\./i, '');
      let path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
      if (parsed.search) path += parsed.search;
      if (parsed.hash && !parsed.search) path += parsed.hash;
      if (host && host !== url) {
        return { title: `${host}${path}`, url, showUrl: true };
      }
    }
    return { title: url, url, showUrl: false };
  }
  return { title: rawTitle, url, showUrl: rawTitle !== url };
}
