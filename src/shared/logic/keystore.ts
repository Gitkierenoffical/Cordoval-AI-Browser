export type KeyStorageMode = 'encrypted' | 'memory' | 'none';

export interface KeyStoreResult {
  ok: boolean;
  mode: KeyStorageMode;
  message: string;
}

export const KEY_MESSAGES = {
  encrypted: 'The key is saved and encrypted on this computer.',
  memory: 'The key is kept in memory for this session only.',
  memoryFallback:
    'Secure storage is not available on this computer, so the key is kept for this session only.',
  noKey: 'No key is set.',
} as const;

export interface KeyStoreDeps {
  encryptionAvailable: () => boolean;
  encryptString: (value: string) => Buffer;
  decryptString: (value: Buffer) => string;
  keyPath: () => string;
  dirname: (path: string) => string;
  fileExists: (path: string) => boolean;
  readFile: (path: string) => Buffer;
  writeFile: (path: string, data: Buffer) => void;
  deleteFile: (path: string) => void;
  ensureDir: (path: string) => void;
}

export interface KeyStore {
  keyStorageMode: () => KeyStorageMode;
  hasStoredKey: () => boolean;
  encryptionAvailable: () => boolean;
  loadKey: () => string | null;
  saveKey: (key: string, remember?: boolean) => KeyStoreResult;
  setKeyRemembered: (remember: boolean) => KeyStoreResult;
  clearKey: () => void;
  getKeyForMainProcess: () => string | null;
}

export function createKeyStore(deps: KeyStoreDeps): KeyStore {
  let memoryKey: string | null = null;
  let storageMode: KeyStorageMode = 'none';

  function removeStoredFile(): void {
    const path = deps.keyPath();
    try {
      if (deps.fileExists(path)) deps.deleteFile(path);
    } catch {
      // A missing or locked key file is left for the next save.
    }
  }

  function writeEncrypted(key: string): void {
    const path = deps.keyPath();
    deps.ensureDir(deps.dirname(path));
    deps.writeFile(path, deps.encryptString(key));
  }

  function keyStorageMode(): KeyStorageMode {
    return storageMode;
  }

  function encryptionAvailable(): boolean {
    return deps.encryptionAvailable();
  }

  function hasStoredKey(): boolean {
    if (memoryKey) return true;
    return encryptionAvailable() && deps.fileExists(deps.keyPath());
  }

  function loadKey(): string | null {
    if (memoryKey) return memoryKey;
    const path = deps.keyPath();
    if (!deps.fileExists(path)) {
      storageMode = 'none';
      return null;
    }
    try {
      if (!encryptionAvailable()) {
        storageMode = 'none';
        return null;
      }
      const buf = deps.readFile(path);
      memoryKey = deps.decryptString(buf);
      storageMode = 'encrypted';
      return memoryKey;
    } catch {
      storageMode = 'none';
      return null;
    }
  }

  function saveKey(key: string, remember = true): KeyStoreResult {
    const trimmed = key.trim();
    memoryKey = trimmed;
    if (!remember) {
      removeStoredFile();
      storageMode = 'memory';
      return { ok: true, mode: 'memory', message: KEY_MESSAGES.memory };
    }
    if (!encryptionAvailable()) {
      removeStoredFile();
      storageMode = 'memory';
      return { ok: true, mode: 'memory', message: KEY_MESSAGES.memoryFallback };
    }
    writeEncrypted(trimmed);
    storageMode = 'encrypted';
    return { ok: true, mode: 'encrypted', message: KEY_MESSAGES.encrypted };
  }

  function setKeyRemembered(remember: boolean): KeyStoreResult {
    const key = memoryKey ?? loadKey();
    if (!remember) {
      removeStoredFile();
      if (!key) {
        memoryKey = null;
        storageMode = 'none';
        return { ok: true, mode: 'none', message: KEY_MESSAGES.noKey };
      }
      memoryKey = key;
      storageMode = 'memory';
      return { ok: true, mode: 'memory', message: KEY_MESSAGES.memory };
    }
    if (!key) {
      removeStoredFile();
      storageMode = 'none';
      return { ok: true, mode: 'none', message: KEY_MESSAGES.noKey };
    }
    if (!encryptionAvailable()) {
      removeStoredFile();
      memoryKey = key;
      storageMode = 'memory';
      return { ok: true, mode: 'memory', message: KEY_MESSAGES.memoryFallback };
    }
    writeEncrypted(key);
    memoryKey = key;
    storageMode = 'encrypted';
    return { ok: true, mode: 'encrypted', message: KEY_MESSAGES.encrypted };
  }

  function clearKey(): void {
    memoryKey = null;
    storageMode = 'none';
    removeStoredFile();
  }

  function getKeyForMainProcess(): string | null {
    return memoryKey ?? loadKey();
  }

  return {
    keyStorageMode,
    hasStoredKey,
    encryptionAvailable,
    loadKey,
    saveKey,
    setKeyRemembered,
    clearKey,
    getKeyForMainProcess,
  };
}
