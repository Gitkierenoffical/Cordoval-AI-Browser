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
  await win.waitForTimeout(2200);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#prompt')).toHaveValue(/read the page title/i, { timeout: 30000 });
  await app.close();
  mock.server.close();
  pages.server.close();
});
