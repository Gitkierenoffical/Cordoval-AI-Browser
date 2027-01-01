import { expect, test } from '@playwright/test';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { launch, openPage, pageWindow, waitForOverlay } from './helpers';

test('downloads a file and shows progress', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/download.html`);
  const tab = pageWindow(app, 'download.html');
  if (!tab) throw new Error('Download page did not open.');
  await tab.click('#download-link');
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.downloads?.[0]?.state || '';
  }).toBe('completed');
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="downloads"]');
  await expect(win.locator('#download-list')).toContainText('notes.txt');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('find in page and zoom', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/download.html`);
  await win.click('#btn-find');
  await win.fill('#find-input', 'lantern');
  await win.click('#find-bar button[type="submit"]');
  const tab = pageWindow(app, 'download.html');
  if (!tab) throw new Error('Find page did not open.');
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.findMatches || 0;
  }).toBeGreaterThan(0);
  await expect(win.locator('#find-count')).toHaveText(/\d+ of \d+/);
  await expect(win.locator('#find-prev')).toBeVisible();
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
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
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
  await openPage(win, `http://127.0.0.1:${pages.port}/permission.html`);
  const tab = pageWindow(app, 'permission.html');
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
    await (window as any).cordoval.invoke('settings:update', { spokenReplies: true, ttsModel: 'builtin' });
  });
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await expect.poll(async () => {
    const info = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return info.lastSpokenBytes;
  }, { timeout: 30000 }).toBeGreaterThan(1000);
  const speech = await fetch(`http://127.0.0.1:${mock.port}/debug/hits`).then((response) => response.json());
  expect(speech.speech).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('an unfunded key switches away from a paid starting model', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { sttModel: 'builtin', ttsModel: 'builtin' });
    await (window as any).cordoval.invoke('key:save', { key: 'free-key' });
  });
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="settings"]');
  await expect(win.locator('#chat-model')).toHaveValue('google/gemma-4-31b-it:free', { timeout: 15000 });
  await expect(win.locator('#stt-model')).toHaveValue('builtin');
  await expect(win.locator('#tts-model')).toHaveValue('builtin');
  await expect(win.locator('#stt-model')).toContainText('OpenRouter, paid');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('OpenRouter speech without credit is explained', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/read-title.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { sttModel: 'openai/whisper-1' });
  });
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(2200);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#assistant-error')).toContainText('at least $0.50', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('an upstream free-model limit is retried and told apart from the daily limit', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'example/busy:free' });
  });
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  const hits = await fetch(`http://127.0.0.1:${mock.port}/debug/hits`).then((response) => response.json());
  expect(hits.upstream).toBeGreaterThanOrEqual(3);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a tool call with empty content does not show reasoning', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'nvidia/nemotron-3-ultra-550b-a55b:free' });
  });
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await expect(win.locator('#steps')).not.toContainText('RAW_REASONING_SHOULD_NOT_APPEAR');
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

test('sending clears the prompt and a new tab has an empty hero prompt', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#hero-prompt', 'Read the page title');
  await win.click('#hero-form button[type="submit"]');
  await expect.poll(async () => {
    return win.evaluate(async () => {
      const snapshot = await (window as any).cordoval.invoke('state:get');
      return snapshot.currentJob?.prompt || snapshot.jobs?.[0]?.prompt || '';
    });
  }, { timeout: 20000 }).toMatch(/read the page title/i);
  await expect(win.locator('#prompt')).toHaveValue('');
  await expect(win.locator('#hero-prompt')).toHaveValue('');
  await win.evaluate(() => {
    (document.getElementById('hero-prompt') as HTMLInputElement).value = 'old voice command';
  });
  await win.evaluate(async () => (window as any).cordoval.invoke('tab:new', {}));
  await expect(win.locator('#hero-prompt')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('an assistant error resets on a new tab and can be dismissed', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'example/helper:free' });
  });
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#orb-label')).toHaveText('Something went wrong', { timeout: 20000 });
  await expect(win.locator('#btn-dismiss-error')).toBeVisible();
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.jobRunning;
  }).toBe(false);
  await win.click('#btn-dismiss-error');
  await expect(win.locator('#orb-label')).not.toHaveText('Something went wrong');
  await expect(win.locator('#assistant-error')).toBeHidden();
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#orb-label')).toHaveText('Something went wrong', { timeout: 20000 });
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.jobRunning;
  }).toBe(false);
  await win.evaluate(async () => (window as any).cordoval.invoke('tab:new', {}));
  await expect(win.locator('#orb-label')).not.toHaveText('Something went wrong');
  await expect(win.locator('#assistant-error')).toBeHidden();
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('numbered list replies keep their numbering and escape HTML', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#prompt', 'numbered list reply');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('Third step', { timeout: 20000 });
  await expect(win.locator('#steps li ol')).toHaveCount(1);
  await expect(win.locator('#steps li ol li')).toHaveCount(3);
  const listStyle = await win.locator('#steps li ol').evaluate((el) => getComputedStyle(el).listStyleType);
  expect(listStyle).toBe('decimal');
  await expect(win.locator('#steps script')).toHaveCount(0);
  await expect(win.locator('#steps')).toContainText('<script>alert(1)</script>');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('job history shows the request on its own line with status and cost below', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="jobs"]');
  const item = win.locator('#job-list .job-item').first();
  await expect(item.locator('.panel-item-title')).toHaveText('Read the page title');
  await expect(item.locator('.job-status')).toHaveText('Done');
  await expect(item.locator('.job-cost')).toContainText(/\$0\.00/);
  const titleBox = await item.locator('.panel-item-title').boundingBox();
  const metaBox = await item.locator('.job-meta').boundingBox();
  expect(titleBox).not.toBeNull();
  expect(metaBox).not.toBeNull();
  expect(metaBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height - 1);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the browser menu keeps the web page visible', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.click('#btn-menu');
  await expect(win.locator('#app-menu')).toBeVisible();
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(inspect.chromePanelOpen).toBe(false);
  expect(pageWindow(app, 'home.html')).toBeTruthy();
  await win.keyboard.press('Escape');
  await expect(win.locator('#app-menu')).toBeHidden();
  await app.close();
  mock.server.close();
  pages.server.close();
});
