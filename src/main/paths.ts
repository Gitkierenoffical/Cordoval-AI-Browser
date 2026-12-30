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
  return (process.env.CORDOVAL_OPENROUTER_BASE || 'https://openrouter.ai').replace(/\/$/, '');
}

export function isTestMode(): boolean {
  return process.env.CORDOVAL_TEST === '1';
}
