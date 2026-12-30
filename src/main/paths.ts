import { app } from 'electron';
import { join } from 'node:path';

export function userDataDir(): string {
  if (process.env.CORDOVAL_USER_DATA) return process.env.CORDOVAL_USER_DATA;
  return app.getPath('userData');
}

export function dataFile(name: string): string {
  return join(userDataDir(), name);
}

export function rendererDir(): string {
  return join(__dirname, '..', 'renderer');
}

export function assetsDir(): string {
  return join(__dirname, '..', 'assets');
}

export function openRouterBase(): string {
  if (isTestMode() && process.env.CORDOVAL_OPENROUTER_BASE) {
    try {
      const url = new URL(process.env.CORDOVAL_OPENROUTER_BASE);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
    } catch {
      // A bad test override falls back to OpenRouter.
    }
  }
  return 'https://openrouter.ai';
}

export function isTestMode(): boolean {
  return process.env.CORDOVAL_TEST === '1';
}
