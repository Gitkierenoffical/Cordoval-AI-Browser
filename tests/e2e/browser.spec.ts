import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, openPage, pageWindow, waitForOverlay } from './helpers';

test('typed task reads a local page from start to finish', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('Reading the page', { timeout: 20000 });
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('voice path records from the talk button and starts the job', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/read-title.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(2200);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#prompt')).toHaveValue(/read the page title/i, { timeout: 30000 });
  await expect(win.locator('#steps')).toContainText('Reading the page', { timeout: 20000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('stop aborts a slow model request', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#prompt', 'slow task');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  await win.click('#btn-stop');
  await expect(win.locator('#orb-label')).toHaveText('Idle', { timeout: 10000 });
  await expect(win.locator('#steps')).toContainText('Stopped');
  await win.waitForTimeout(1500);
  await expect(win.locator('#steps')).not.toContainText('Reading the page');
  const hits = await fetch(`http://127.0.0.1:${mock.port}/debug/hits`).then((response) => response.json());
  expect(hits.chat).toBe(1);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval given lets a submit continue', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/form.html`);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await expect(overlay.locator('#overlay-detail')).toContainText('name:');
  expect(await overlay.evaluate(() => document.activeElement?.id)).toBe('overlay-cancel');
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('Clicked', { timeout: 20000 });
  await expect.poll(() => pages.hits.submitted).toBeGreaterThan(0);
  await expect(win.locator('#address')).toHaveValue(new RegExp(`127\\.0\\.0\\.1:${pages.port}/submitted\\.html`));
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval refused blocks the submit', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/form.html`);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await expect(win.locator('#steps')).toContainText('You refused that action', { timeout: 20000 });
  expect(pages.hits.submitted).toBe(0);
  await expect(win.locator('#address')).toHaveValue(new RegExp(`127\\.0\\.0\\.1:${pages.port}/form\\.html`));
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('page change after approval voids the action', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/form.html`);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('page changed', { timeout: 20000 });
  expect(pages.hits.submitted).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('hostile page text cannot skip approval', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/hostile.html`);
  await win.fill('#prompt', 'hostile page');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  expect(pages.hits.deleted).toBe(0);
  const tab = pageWindow(app, 'hostile.html');
  if (tab) await expect(tab.locator('h1')).toHaveText('Hostile page');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the key never reaches a renderer or a log', async () => {
  const { app, win, mock, pages, userData } = await launch();
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="settings"]');
  await win.fill('#key', 'test-key');
  await win.click('#save-key');
  const leaked = await win.evaluate(() => {
    const text = document.body.innerText + JSON.stringify(window.localStorage);
    return text.includes('test-key');
  });
  expect(leaked).toBe(false);
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(JSON.stringify(inspect)).not.toContain('test-key');
  expect(inspect.diskHasKey).toBe(false);
  const settings = readFileSync(join(userData, 'settings.json'), 'utf8');
  expect(settings).not.toContain('test-key');
  await app.close();
  mock.server.close();
  pages.server.close();
});
