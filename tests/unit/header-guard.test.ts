import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.alloc(0),
    decryptString: () => '',
  },
}));

import { buildOpenRouterHeaders, OpenRouterError } from '../../src/main/openrouter';

describe('buildOpenRouterHeaders', () => {
  it('returns a fresh object each call with no shared mutation', () => {
    const first = buildOpenRouterHeaders(false, null);
    const second = buildOpenRouterHeaders(false, null);
    expect(first).not.toBe(second);
    first.Authorization = 'Bearer mutated';
    expect(second.Authorization).toBeUndefined();
    expect(buildOpenRouterHeaders(false, null).Authorization).toBeUndefined();
  });

  it('omits Authorization when withAuth is false', () => {
    const headers = buildOpenRouterHeaders(false, 'sk-or-v1-key');
    expect(headers.Authorization).toBeUndefined();
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['HTTP-Referer']).toBe('https://cordoval.co.uk');
    expect(headers['X-OpenRouter-Title']).toBe('Cordoval AI Browser');
    expect(headers['X-OpenRouter-App-Visibility']).toBe('hidden');
  });

  it('attaches Authorization when withAuth is true', () => {
    const headers = buildOpenRouterHeaders(true, 'sk-or-v1-key');
    expect(headers.Authorization).toBe('Bearer sk-or-v1-key');
  });

  it('throws OpenRouterError with code no-key when withAuth is true and key is missing', () => {
    for (const key of [null, '']) {
      try {
        buildOpenRouterHeaders(true, key);
        throw new Error('Expected buildOpenRouterHeaders to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(OpenRouterError);
        expect((error as OpenRouterError).code).toBe('no-key');
      }
    }
  });
});
