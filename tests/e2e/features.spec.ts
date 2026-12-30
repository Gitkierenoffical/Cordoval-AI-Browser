import { _electron as electron, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { startMock } from '../mock-openrouter/server.cjs';

function serveFixtures() {
  const root = join(process.cwd(), 'tests/fixtures');
  const server = createServer((req, res) => {
    const file = (req.url || '/').split('?')[0];
    const path = join(root, file === '/' ? 'home.html' : file.replace(/^\//, ''));
    try {
      const body = readFileSync(path);
      const type = path.endsWith('.txt') ? 'text/plain' : 'text/html';
      const headers: Record<string, string> = { 'Content-Type': type };
      if (path.endsWith('.txt')) headers['Content-Disposition'] = 'attachment; filename="notes.txt"';
      res.writeHead(200, headers);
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

async function waitForOverlay(app: Awaited<ReturnType<typeof electron.launch>>, title: string) {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const overlay = app.windows().find((page) => page.url().includes('overlay.html'));
    if (overlay && (await overlay.locator('#overlay-title').innerText().catch(() => '')) === title) return overlay;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The ${title} prompt did not open.`);
}

async function launch(extra: Record<string, string> = {}) {
  const mock = await startMock(0);
  const pages = await serveFixtures();
  const userData = mkdtempSync(join(tmpdir(), 'cordoval-feat-'));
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
      ttsModel: 'mistralai/voxtral-mini-tts-2603',
      ttsVoice: 'en_paul_neutral',
    });
  });
  return { app, win, mock, pages, userData };
}

test('downloads a file and shows progress', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/download.html`);
  await win.click('#address-form button[type="submit"]');
  const page = await app.waitForEvent('window').catch(() => null);
  void page;
  const tab = app.windows().find((item) => item.url().includes('download.html'));
  if (!tab) throw new Error('Download page did not open.');
  await tab.click('#download-link');
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.downloads?.[0]?.state || '';
  }).toBe('completed');
  await win.keyboard.press('Control+J');
  await expect(win.locator('#download-list')).toContainText('notes.txt');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('find in page and zoom', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/download.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(400);
  await win.click('#btn-find');
  await win.fill('#find-input', 'lantern');
  await win.click('#find-bar button[type="submit"]');
  const tab = app.windows().find((item) => item.url().includes('download.html'));
  if (!tab) throw new Error('Find page did not open.');
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.findMatches || 0;
  }).toBeGreaterThan(0);
  await win.evaluate(async () => (window as any).cordoval.invoke('zoom:set', { zoom: 1.4 }));
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(inspect.zoom).toBeCloseTo(1.4);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('backup and load replace local data after confirmation', async () => {
  const { app, win, mock, pages, userData } = await launch();
  const backupPath = join(userData, 'backup.json');
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('bookmark:toggle');
  });
  await win.fill('#address', `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(300);
  await win.click('#btn-bookmark');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, backupPath);
  await win.evaluate(async () => (window as any).cordoval.invoke('backup:save'));
  const saved = readFileSync(backupPath, 'utf8');
  expect(saved).toContain('cordoval-ai-browser-backup');
  expect(saved).not.toContain('test-key');
  await win.evaluate(async () => (window as any).cordoval.invoke('history:clear'));
  const load = win.evaluate(async () => (window as any).cordoval.invoke('backup:load'));
  const overlay = await waitForOverlay(app, 'Replace local data?');
  await overlay.click('#overlay-confirm');
  await expect(load).resolves.toBe('Backup loaded.');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('permission prompt can be blocked', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `http://127.0.0.1:${pages.port}/permission.html`);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(400);
  const tab = app.windows().find((item) => item.url().includes('permission.html'));
  if (!tab) throw new Error('Permission page did not open.');
  await tab.click('#ask');
  const overlay = await waitForOverlay(app, 'Permission request');
  await expect(overlay.locator('#overlay-body')).toContainText('geolocation');
  await overlay.click('#overlay-cancel');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('certificate errors are not accepted silently', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cordoval-cert-'));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execSync(`openssl req -x509 -newkey rsa:2048 -keyout ${key} -out ${cert} -days 1 -nodes -subj /CN=localhost`, { stdio: 'ignore' });
  const server = createHttpsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<h1>Secret page</h1>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const { app, win, mock, pages } = await launch();
  await win.fill('#address', `https://127.0.0.1:${port}/`);
  await win.click('#address-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Certificate problem');
  await expect(overlay.locator('#overlay-body')).toContainText('will not accept it silently');
  const tab = app.windows().find((item) => item.url().startsWith('https://127.0.0.1'));
  if (tab) {
    const text = await tab.locator('body').innerText().catch(() => '');
    expect(text).not.toContain('Secret page');
  }
  await overlay.click('#overlay-confirm');
  await app.close();
  mock.server.close();
  pages.server.close();
  server.close();
});

test('spoken replies call the speech endpoint', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { spokenReplies: true });
  });
  await win.fill('#address', `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#address-form button[type="submit"]');
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await expect.poll(async () => {
    const response = await fetch(`http://127.0.0.1:${mock.port}/debug/hits`);
    const hits = await response.json();
    return hits.speech;
  }).toBeGreaterThan(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a free model daily limit is explained', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'example/helper:free' });
  });
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('daily limit', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});
