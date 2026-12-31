import { describe, expect, it } from 'vitest';
import { createKeyStore, KEY_MESSAGES, type KeyStoreDeps } from '../../src/shared/logic/keystore';

function makeHarness(options: { encrypted?: boolean } = {}) {
  const files = new Map<string, Buffer>();
  let encrypted = options.encrypted !== false;
  const deps: KeyStoreDeps = {
    encryptionAvailable: () => encrypted,
    encryptString: (value) => Buffer.from(`enc:${Buffer.from(value, 'utf8').toString('base64')}`),
    decryptString: (value) => {
      const text = value.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('not encrypted');
      return Buffer.from(text.slice(4), 'base64').toString('utf8');
    },
    keyPath: () => '/data/openrouter-key.bin',
    dirname: () => '/data',
    fileExists: (path) => files.has(path),
    readFile: (path) => Buffer.from(files.get(path) || Buffer.alloc(0)),
    writeFile: (path, data) => {
      files.set(path, Buffer.from(data));
    },
    deleteFile: (path) => {
      files.delete(path);
    },
    ensureDir: () => {},
  };
  const store = createKeyStore(deps);
  return {
    store,
    files,
    setEncrypted(value: boolean) {
      encrypted = value;
    },
  };
}

describe('keystore', () => {
  it('writes encrypted bytes and decrypts them on reload', () => {
    const first = makeHarness({ encrypted: true });
    const result = first.store.saveKey('  test-key  ', true);
    expect(result).toEqual({ ok: true, mode: 'encrypted', message: KEY_MESSAGES.encrypted });
    expect(first.store.keyStorageMode()).toBe('encrypted');
    const saved = first.files.get('/data/openrouter-key.bin');
    expect(saved).toBeTruthy();
    expect(saved?.includes(Buffer.from('test-key'))).toBe(false);

    const second = makeHarness({ encrypted: true });
    second.files.set('/data/openrouter-key.bin', saved as Buffer);
    expect(second.store.loadKey()).toBe('test-key');
    expect(second.store.keyStorageMode()).toBe('encrypted');
  });

  it('keeps the key in memory only and deletes an existing saved file when remember is false', () => {
    const harness = makeHarness({ encrypted: true });
    harness.store.saveKey('test-key', true);
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(true);

    const result = harness.store.saveKey('test-key', false);
    expect(result).toEqual({ ok: true, mode: 'memory', message: KEY_MESSAGES.memory });
    expect(harness.store.keyStorageMode()).toBe('memory');
    expect(harness.store.loadKey()).toBe('test-key');
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(false);
  });

  it('toggles remember on and off with the loaded key', () => {
    const harness = makeHarness({ encrypted: true });
    harness.store.saveKey('test-key', false);
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(false);

    const on = harness.store.setKeyRemembered(true);
    expect(on.mode).toBe('encrypted');
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(true);

    const off = harness.store.setKeyRemembered(false);
    expect(off.mode).toBe('memory');
    expect(off.message).toBe(KEY_MESSAGES.memory);
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(false);
    expect(harness.store.loadKey()).toBe('test-key');
  });

  it('falls back to memory only and writes nothing when safe storage is unavailable', () => {
    const harness = makeHarness({ encrypted: false });
    const result = harness.store.saveKey('test-key', true);
    expect(result).toEqual({ ok: true, mode: 'memory', message: KEY_MESSAGES.memoryFallback });
    expect(harness.store.keyStorageMode()).toBe('memory');
    expect(harness.files.size).toBe(0);
    expect(harness.store.hasStoredKey()).toBe(true);
    expect(harness.store.loadKey()).toBe('test-key');
  });

  it('removes a stale file when safe storage becomes unavailable', () => {
    const harness = makeHarness({ encrypted: true });
    harness.store.saveKey('old-key', true);
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(true);

    const fresh = makeHarness({ encrypted: false });
    fresh.files.set('/data/openrouter-key.bin', Buffer.from('stale'));
    const result = fresh.store.saveKey('new-key', true);
    expect(result.message).toBe(KEY_MESSAGES.memoryFallback);
    expect(fresh.files.has('/data/openrouter-key.bin')).toBe(false);
  });

  it('clearKey wipes both memory and disk', () => {
    const harness = makeHarness({ encrypted: true });
    harness.store.saveKey('test-key', true);
    harness.store.clearKey();
    expect(harness.store.keyStorageMode()).toBe('none');
    expect(harness.store.hasStoredKey()).toBe(false);
    expect(harness.store.loadKey()).toBeNull();
    expect(harness.files.has('/data/openrouter-key.bin')).toBe(false);
  });
});
