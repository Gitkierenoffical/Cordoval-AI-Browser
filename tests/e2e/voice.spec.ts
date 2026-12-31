import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { launch, openPage } from './helpers';

test('silence does not invent words', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/silence.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(1200);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#assistant-error')).toContainText('Nothing was heard', { timeout: 20000 });
  await expect(win.locator('#prompt')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('stop cancels transcription', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/long-speech.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(2500);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  await win.locator('#btn-stop').dispatchEvent('click');
  await win.waitForTimeout(1500);
  await expect(win.locator('#prompt')).toHaveValue('');
  await expect(win.locator('#steps')).not.toContainText('Reading the page');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('built-in transcription works with the network off', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/read-title.wav');
  const { app, win, mock, pages } = await launch({ CORDOVAL_OPENROUTER_BASE: 'http://127.0.0.1:9' }, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(4200);
  await talk.dispatchEvent('mouseup');
  await expect.poll(async () => {
    return win.evaluate(async () => {
      const snapshot = await (window as any).cordoval.invoke('state:get');
      return snapshot.currentJob?.prompt || snapshot.jobs?.[0]?.prompt || '';
    });
  }, { timeout: 30000 }).toMatch(/read the page title/i);
  await expect(win.locator('#prompt')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('hands-free speech starts and completes a job', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/hands-free-read-title.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await win.locator('#btn-hands-free').dispatchEvent('click');
  await expect(win.locator('#btn-hands-free')).toHaveAttribute('aria-pressed', 'true');
  await expect(win.locator('#steps')).toContainText('The page title was read', { timeout: 30000 });
  await expect(win.locator('#assistant-error')).toBeHidden();
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('hold-to-talk captures the full phrase and starts the job', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/read-title.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(4200);
  await talk.dispatchEvent('mouseup');
  await expect.poll(async () => {
    return win.evaluate(async () => {
      const snapshot = await (window as any).cordoval.invoke('state:get');
      return snapshot.currentJob?.prompt || snapshot.jobs?.[0]?.prompt || '';
    });
  }, { timeout: 30000 }).toMatch(/read the page title/i);
  await expect(win.locator('#prompt')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});
