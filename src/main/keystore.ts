import { safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createKeyStore } from '../shared/logic/keystore';
import { dataFile } from './paths';

function osEncryptionAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

const store = createKeyStore({
  encryptionAvailable: osEncryptionAvailable,
  encryptString: (value) => safeStorage.encryptString(value),
  decryptString: (value) => safeStorage.decryptString(value),
  keyPath: () => dataFile('openrouter-key.bin'),
  dirname,
  fileExists: existsSync,
  readFile: readFileSync,
  writeFile: (path, data) => writeFileSync(path, data),
  deleteFile: (path) => unlinkSync(path),
  ensureDir: (path) => mkdirSync(path, { recursive: true }),
});

export const keyStorageMode = store.keyStorageMode;
export const hasStoredKey = store.hasStoredKey;
export const encryptionAvailable = store.encryptionAvailable;
export const loadKey = store.loadKey;
export const saveKey = store.saveKey;
export const setKeyRemembered = store.setKeyRemembered;
export const clearKey = store.clearKey;
export const getKeyForMainProcess = store.getKeyForMainProcess;
