import { _electron as electron, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from '../mock-openrouter/server.cjs';

function serveFixtures() {
  const root = join(process.cwd(), 'tests/fixtures');
  const server = createServer((req, res) => {
    const file = (req.url || '/').split('?')[0];
    const path = join(root, file === '/' ? 'home.html' : file.replace(/^\//, ''));
    try {
      const body = readFileSync(path);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('missing');
    }
  });
  return new Promise<{ server: typeof server; port: number }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0 });
    });
  });
}

async function waitForOverlay(app: Awaited<ReturnType<typeof electron.launch>>) {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const overlay = app.windows().find((page) => page.url().includes('overlay.html'));
    if (overlay) return overlay;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The approval prompt did not open.');
}

async function launch(extra: Record<string, string> = {}) {
  const mock = await startMock(0);
  const pages = await serveFixtures();
  const userData = mkdtempSync(join(tmpdir(), 'cordoval-'));
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: {
      ...process.env,
      CORDOVAL_TEST: '1',
      CORDOVAL_USER_DATA: userData,
      CORDOVAL_OPENROUTER_BASE: `http://127.0.0.1:${String(mock.port)}`,
      ...extra,
    },
  });
  const win = await app.firstWindow();
  await win.waitForSelector('#btn-accept');
  await win.click('#btn-accept');
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('key:save', { key: 'test-key' });
    await (window as any).cordoval.invoke('settings:update', {
      chatModel: 'openai/gpt-4o-mini',
      spokenReplies: false,
    });
  });
  return { app, win, mock, pages, userData };
}

test('typed task reads a local page from start to finish', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#address-form button[type="submit"]');
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('Reading the page', { timeout: 20000 });
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('voice path uses a recorded clip', async () => {
  const wav = join(tmpdir(), 'cordoval-clip.wav');
  writeFileSync(wav, Buffer.alloc(44));
  const { app, win, mock, pages } = await launch({ CORDOVAL_TEST_AUDIO: wav });
  await win.fill('#address', `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#address-form button[type="submit"]');
  await win.evaluate(async () => {
    const api = (window as any).cordoval;
    await api.invoke('mic:set', { active: true });
    const result = await api.invoke('voice:transcribe', { data: 'AAAA', format: 'webm' });
    await api.invoke('mic:set', { active: false });
    await api.invoke('job:start', { prompt: result.text });
  });
  await expect(win.locator('#steps')).toContainText('Reading the page', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('stop halts a task in the middle', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#prompt', 'slow task');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  await win.click('#btn-stop');
  await expect(win.locator('#orb-label')).toHaveText('Idle', { timeout: 10000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval given lets a submit continue', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/form.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(500);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app);
  await expect(overlay.locator('#overlay-confirm')).toBeVisible({ timeout: 20000 });
  await expect(overlay.locator('#overlay-detail')).toContainText('name:');
  expect(await overlay.evaluate(() => document.activeElement?.id)).toBe('overlay-cancel');
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('Clicked', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval refused blocks the submit', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/form.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(500);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app);
  await expect(overlay.locator('#overlay-cancel')).toBeVisible({ timeout: 20000 });
  await overlay.click('#overlay-cancel');
  await expect(win.locator('#steps')).toContainText('You refused that action', { timeout: 20000 });
  await expect(win.locator('#address')).toHaveValue(new RegExp(`127\\.0\\.0\\.1:${pages.port}/form\\.html`));
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('page change after approval voids the action', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/form.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(500);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app);
  await expect(overlay.locator('#overlay-confirm')).toBeVisible({ timeout: 20000 });
  await win.fill('#address', `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#address-form button[type="submit"]');
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('page changed', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('hostile page text cannot skip approval', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/hostile.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(500);
  await win.fill('#prompt', 'hostile page');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app);
  await expect(overlay.locator('#overlay-title')).toHaveText('Approval needed', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the key never reaches a renderer or a log', async () => {
  const { app, win, mock, pages, userData } = await launch();
  await win.click('#btn-menu');
  await win.fill('#key', 'test-key');
  await win.click('#save-key');
  const leaked = await win.evaluate(() => {
    const text = document.body.innerText + JSON.stringify(window.localStorage);
    return text.includes('test-key');
  });
  expect(leaked).toBe(false);
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(JSON.stringify(inspect)).not.toContain('test-key');
  const settings = readFileSync(join(userData, 'settings.json'), 'utf8');
  expect(settings).not.toContain('test-key');
  await app.close();
  mock.server.close();
  pages.server.close();
});
