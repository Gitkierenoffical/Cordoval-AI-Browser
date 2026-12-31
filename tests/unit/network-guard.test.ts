import { describe, expect, it } from 'vitest';
import {
  NetworkGuard,
  describeResourceType,
  formatBackgroundDetail,
  shouldHoldBackgroundRequest,
  stripAppCredentialHeaders,
  type BackgroundRequestBatch,
} from '../../src/shared/logic/network-guard';

describe('background network guard', () => {
  it('groups multiple beacons and posts from one action into a single batch and prompt', () => {
    const changes: { created: boolean; batch: BackgroundRequestBatch }[] = [];
    const guard = new NetworkGuard({
      onChange: (batch, created) => changes.push({ created, batch }),
    });
    const answers: boolean[] = [];
    expect(
      guard.request(
        'action-1',
        { method: 'POST', resourceType: 'ping', url: 'https://example.test/beacon-one' },
        (allow) => answers.push(allow),
      ),
    ).toBe('pending');
    expect(
      guard.request(
        'action-1',
        { method: 'POST', resourceType: 'fetch', url: 'https://example.test/collect' },
        (allow) => answers.push(allow),
      ),
    ).toBe('pending');
    expect(
      guard.request(
        'action-1',
        { method: 'PUT', resourceType: 'xhr', url: 'https://example.test/profile' },
        (allow) => answers.push(allow),
      ),
    ).toBe('pending');

    expect(changes.filter((item) => item.created)).toHaveLength(1);
    expect(changes[changes.length - 1].batch.requests).toHaveLength(3);
    expect(new Set(changes.map((item) => item.batch.id)).size).toBe(1);
    const detail = formatBackgroundDetail(changes[changes.length - 1].batch.requests);
    expect(detail).toContain('POST beacon https://example.test/beacon-one');
    expect(detail).toContain('POST fetch https://example.test/collect');
    expect(detail).toContain('PUT XHR https://example.test/profile');
    expect(answers).toEqual([]);
  });

  it('does not hold GET or HEAD requests, CSP reports or requests outside the action window', () => {
    const active = { actionId: 'action-1', actionUntil: 5000, now: 1000 };
    expect(shouldHoldBackgroundRequest('GET', 'fetch', active)).toBe(false);
    expect(shouldHoldBackgroundRequest('HEAD', 'xhr', active)).toBe(false);
    expect(shouldHoldBackgroundRequest('POST', 'cspReport', active)).toBe(false);
    expect(shouldHoldBackgroundRequest('POST', 'fetch', { ...active, now: 6000 })).toBe(false);
    expect(shouldHoldBackgroundRequest('POST', 'fetch', { ...active, actionId: null })).toBe(false);
    expect(shouldHoldBackgroundRequest('POST', 'fetch', active)).toBe(true);
    expect(shouldHoldBackgroundRequest('POST', 'ping', active)).toBe(true);
    expect(describeResourceType('ping')).toBe('beacon');
    expect(describeResourceType('xhr')).toBe('XHR');
    expect(describeResourceType('fetch')).toBe('fetch');
  });

  it('blocking cancels all grouped callbacks and allowing resolves all grouped callbacks', () => {
    const blockedGuard = new NetworkGuard();
    const blocked: boolean[] = [];
    blockedGuard.request('action-2', { method: 'POST', resourceType: 'ping', url: 'https://example.test/a' }, (allow) => blocked.push(allow));
    blockedGuard.request('action-2', { method: 'POST', resourceType: 'fetch', url: 'https://example.test/b' }, (allow) => blocked.push(allow));
    expect(blockedGuard.resolve('action-2', false)).toBe(true);
    expect(blocked).toEqual([false, false]);

    const allowedGuard = new NetworkGuard();
    const allowed: boolean[] = [];
    allowedGuard.request('action-3', { method: 'POST', resourceType: 'ping', url: 'https://example.test/c' }, (allow) => allowed.push(allow));
    allowedGuard.request('action-3', { method: 'POST', resourceType: 'xhr', url: 'https://example.test/d' }, (allow) => allowed.push(allow));
    expect(allowedGuard.resolve('action-3', true)).toBe(true);
    expect(allowed).toEqual([true, true]);
  });

  it('blocks later beacons in an already-blocked action without another prompt', () => {
    let createdCount = 0;
    const guard = new NetworkGuard({
      onChange: (_batch, created) => {
        if (created) createdCount += 1;
      },
    });
    const answers: boolean[] = [];
    guard.request('action-4', { method: 'POST', resourceType: 'ping', url: 'https://example.test/one' }, (allow) => answers.push(allow));
    guard.resolve('action-4', false);
    expect(createdCount).toBe(1);
    expect(
      guard.request('action-4', { method: 'POST', resourceType: 'ping', url: 'https://example.test/two' }, (allow) => answers.push(allow)),
    ).toBe('blocked');
    expect(answers).toEqual([false, false]);
    expect(createdCount).toBe(1);
    expect(guard.decisionFor('action-4')).toBe('blocked');
  });

  it('cancels all held requests when stopped', () => {
    const guard = new NetworkGuard();
    const answers: boolean[] = [];
    guard.request('action-5', { method: 'POST', resourceType: 'ping', url: 'https://example.test/one' }, (allow) => answers.push(allow));
    guard.request('action-5', { method: 'POST', resourceType: 'fetch', url: 'https://example.test/two' }, (allow) => answers.push(allow));
    expect(guard.hasPending()).toBe(true);
    guard.cancelAll();
    expect(answers).toEqual([false, false]);
    expect(guard.hasPending()).toBe(false);
    expect(guard.resolve('action-5', true)).toBe(false);
  });
});

describe('app credential header isolation', () => {
  const secret = 'sk-or-v1-secret-123456';

  it('leaves normal headers and unrelated Authorization headers intact', () => {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: 'Basic dXNlcjpwYXNz',
      'X-Other': 'Bearer other-token',
    };
    const result = stripAppCredentialHeaders(headers, secret);
    expect(result.stripped).toEqual([]);
    expect(result.headers).toEqual(headers);
    expect(result.headers).not.toBe(headers);
  });

  it('strips Authorization regardless of header casing', () => {
    for (const name of ['authorization', 'Authorization', 'AUTHORIZATION']) {
      const result = stripAppCredentialHeaders(
        { [name]: `Bearer ${secret}`, Accept: 'text/html' },
        secret,
      );
      expect(result.stripped).toEqual([name]);
      expect(result.headers).toEqual({ Accept: 'text/html' });
      expect(Object.keys(result.headers)).not.toContain(name);
    }
  });

  it('strips any other header containing the secret', () => {
    const result = stripAppCredentialHeaders(
      { 'X-Custom': `prefix ${secret} suffix`, 'X-Safe': 'plain' },
      secret,
    );
    expect(result.stripped).toEqual(['X-Custom']);
    expect(result.headers).toEqual({ 'X-Safe': 'plain' });
  });

  it('does not mutate the input headers object', () => {
    const headers = { authorization: `Bearer ${secret}`, Accept: 'text/html' };
    const snapshot = { ...headers };
    stripAppCredentialHeaders(headers, secret);
    expect(headers).toEqual(snapshot);
  });

  it('handles a missing or empty secret safely', () => {
    const headers = { authorization: `Bearer ${secret}` };
    for (const value of [null, undefined, '', '   ']) {
      const result = stripAppCredentialHeaders(headers, value);
      expect(result.stripped).toEqual([]);
      expect(result.headers).toEqual(headers);
      expect(result.headers).not.toBe(headers);
    }
  });

  it('trims the secret before matching', () => {
    const result = stripAppCredentialHeaders({ authorization: `Bearer ${secret}` }, `  ${secret}  `);
    expect(result.stripped).toEqual(['authorization']);
    expect(result.headers).toEqual({});
  });

  it('strips empty/whitespace only when secret is present', () => {
    const result = stripAppCredentialHeaders({ 'X-Empty': '' }, secret);
    expect(result.stripped).toEqual([]);
    expect(result.headers).toEqual({ 'X-Empty': '' });
  });
});
