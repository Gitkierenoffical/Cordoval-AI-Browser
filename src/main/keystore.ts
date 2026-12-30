import { safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { dataFile } from './paths';

let memoryKey: string | null = null;
let storageMode: 'encrypted' | 'memory' | 'none' = 'none';

function keyPath(): string {
  return dataFile('openrouter-key.bin');
}

export function keyStorageMode(): 'encrypted' | 'memory' | 'none' {
  return storageMode;
}

export function hasStoredKey(): boolean {
  if (memoryKey) return true;
  return encryptionAvailable() && existsSync(keyPath());
}

export function encryptionAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

export function loadKey(): string | null {
  if (memoryKey) return memoryKey;
  const path = keyPath();
  if (!existsSync(path)) {
    storageMode = 'none';
    return null;
  }
  try {
    if (!encryptionAvailable()) {
      storageMode = 'memory';
      return null;
    }
    const buf = readFileSync(path);
    memoryKey = safeStorage.decryptString(buf);
    storageMode = 'encrypted';
    return memoryKey;
  } catch {
    storageMode = 'none';
    return null;
  }
}

export function saveKey(key: string): { ok: boolean; mode: 'encrypted' | 'memory'; message: string } {
  const trimmed = key.trim();
  memoryKey = trimmed;
  if (!encryptionAvailable()) {
    storageMode = 'memory';
    return {
      ok: true,
      mode: 'memory',
      message:
        'Secure encryption is not available on this computer, so the key is kept in memory for this session only.',
    };
  }
  const path = keyPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, safeStorage.encryptString(trimmed));
  storageMode = 'encrypted';
  return { ok: true, mode: 'encrypted', message: 'The key is saved on this computer.' };
}

export function clearKey(): void {
  memoryKey = null;
  storageMode = 'none';
  const path = keyPath();
  if (existsSync(path)) unlinkSync(path);
}

export function getKeyForMainProcess(): string | null {
  return memoryKey ?? loadKey();
}
