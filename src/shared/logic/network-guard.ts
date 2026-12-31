export interface BackgroundRequestInfo {
  method: string;
  resourceType: string;
  url: string;
}

export interface HeldBackgroundRequest extends BackgroundRequestInfo {
  callback: (allow: boolean) => void;
}

export interface BackgroundRequestBatch {
  id: string;
  actionId: string;
  requests: HeldBackgroundRequest[];
  settled: boolean;
}

export interface NetworkGuardHooks {
  onChange?: (batch: BackgroundRequestBatch, created: boolean) => void;
  onSettled?: (batch: BackgroundRequestBatch, allowed: boolean) => void;
}

export type NetworkGuardResult = 'pending' | 'allowed' | 'blocked';

export interface ActionWindow {
  actionId: string | null;
  actionUntil: number;
  now: number;
}

export function stripAppCredentialHeaders(
  headers: Record<string, string>,
  secret: string | null | undefined,
): { headers: Record<string, string>; stripped: string[] } {
  const trimmed = (secret ?? '').trim();
  if (!trimmed) return { headers: { ...headers }, stripped: [] };
  const next: Record<string, string> = {};
  const stripped: string[] = [];
  for (const [name, value] of Object.entries(headers)) {
    if (String(value).includes(trimmed)) {
      stripped.push(name);
    } else {
      next[name] = value;
    }
  }
  return { headers: next, stripped };
}

export function shouldHoldBackgroundRequest(
  method: string,
  resourceType: string,
  windowState: ActionWindow,
): boolean {
  const normalised = (method || 'GET').toUpperCase();
  if (normalised === 'GET' || normalised === 'HEAD') return false;
  if ((resourceType || '').toLowerCase() === 'cspreport') return false;
  if (!windowState.actionId) return false;
  if (windowState.now > windowState.actionUntil) return false;
  return true;
}

export function describeResourceType(resourceType: string): string {
  const type = (resourceType || '').toLowerCase();
  if (type === 'ping' || type === 'other') return 'beacon';
  if (type === 'xhr') return 'XHR';
  if (type === 'fetch') return 'fetch';
  if (type === 'mainframe' || type === 'subframe') return 'form';
  return type || 'request';
}

export function formatBackgroundRequest(request: BackgroundRequestInfo): string {
  return `${request.method.toUpperCase()} ${describeResourceType(request.resourceType)} ${request.url}`;
}

export function formatBackgroundDetail(requests: BackgroundRequestInfo[]): string {
  return requests.map((request) => formatBackgroundRequest(request)).join('\n');
}

export class NetworkGuard {
  private batches = new Map<string, BackgroundRequestBatch>();
  private decisions = new Map<string, boolean>();
  private counter = 0;
  private hooks: NetworkGuardHooks;
  private makeId: () => string;

  constructor(hooks: NetworkGuardHooks = {}, makeId?: () => string) {
    this.hooks = hooks;
    this.makeId = makeId || (() => `background-${++this.counter}`);
  }

  request(
    actionId: string,
    info: BackgroundRequestInfo,
    callback: (allow: boolean) => void,
  ): NetworkGuardResult {
    if (this.decisions.has(actionId)) {
      const allow = Boolean(this.decisions.get(actionId));
      this.settleCallback(callback, allow);
      return allow ? 'allowed' : 'blocked';
    }

    let batch = this.batches.get(actionId);
    const created = !batch;
    if (!batch) {
      batch = {
        id: this.makeId(),
        actionId,
        requests: [],
        settled: false,
      };
      this.batches.set(actionId, batch);
    }
    batch.requests.push({ ...info, callback });
    this.hooks.onChange?.(batch, created);
    return 'pending';
  }

  resolve(actionId: string, allow: boolean): boolean {
    const batch = this.batches.get(actionId);
    if (!batch || batch.settled) return false;
    batch.settled = true;
    this.batches.delete(actionId);
    this.decisions.set(actionId, allow);
    for (const item of batch.requests) this.settleCallback(item.callback, allow);
    this.hooks.onSettled?.(batch, allow);
    return true;
  }

  cancelAll(): void {
    const pending = [...this.batches.values()];
    if (!pending.length) return;
    this.batches.clear();
    this.decisions.clear();
    for (const batch of pending) {
      batch.settled = true;
      for (const item of batch.requests) this.settleCallback(item.callback, false);
      this.hooks.onSettled?.(batch, false);
    }
  }

  pendingIds(): string[] {
    return [...this.batches.values()].map((batch) => batch.id);
  }

  hasPending(): boolean {
    return this.batches.size > 0;
  }

  decisionFor(actionId: string): 'allowed' | 'blocked' | 'pending' | null {
    if (this.decisions.has(actionId)) return this.decisions.get(actionId) ? 'allowed' : 'blocked';
    if (this.batches.has(actionId)) return 'pending';
    return null;
  }

  private settleCallback(callback: (allow: boolean) => void, allow: boolean): void {
    try {
      callback(allow);
    } catch {
      // A callback may belong to a view that has already closed.
    }
  }
}
