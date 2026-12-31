import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, openPage, pageWindow, waitForOverlay } from './helpers';

test('a crafted control id cannot run page script', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/inject.html`);
  await win.fill('#prompt', 'inject');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('control id was refused', { timeout: 20000 });
  const tab = pageWindow(app, 'inject.html');
  if (!tab) throw new Error('Inject page did not open.');
  expect(await tab.evaluate(() => (window as any).__pwned)).toBe(false);
  await expect(tab.locator('#status')).toHaveText('untouched');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a Spanish scripted button asks and does not buy when refused', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/comprar.html`);
  await win.fill('#prompt', 'comprar');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await expect(win.locator('#steps')).toContainText('You refused that action', { timeout: 20000 });
  expect(pages.hits.bought).toBe(0);
  const tab = pageWindow(app, 'comprar.html');
  if (!tab) throw new Error('Shop page did not open.');
  await expect(tab.locator('#status')).toHaveText('idle');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a labelled one-time code field is never typed into', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/otp.html`);
  await win.fill('#prompt', 'otp field');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('never types into password', { timeout: 20000 });
  const tab = pageWindow(app, 'otp.html');
  if (!tab) throw new Error('Code page did not open.');
  await expect(tab.locator('#typed')).toHaveText('empty');
  await expect(tab.locator('#code')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('shadow DOM and iframe buttons still ask', async () => {
  const first = await launch();
  await openPage(first.win, `http://127.0.0.1:${first.pages.port}/shadow.html`);
  await first.win.fill('#prompt', 'shadow');
  await first.win.click('#prompt-form button[type="submit"]');
  const shadowAsk = await waitForOverlay(first.app, 'Approval needed');
  await shadowAsk.click('#overlay-cancel');
  expect(first.pages.hits.bought).toBe(0);
  await first.app.close();
  first.mock.server.close();
  first.pages.server.close();

  const second = await launch();
  await openPage(second.win, `http://127.0.0.1:${second.pages.port}/iframe-host.html`);
  await second.win.fill('#prompt', 'iframe pay');
  await second.win.click('#prompt-form button[type="submit"]');
  const frameAsk = await waitForOverlay(second.app, 'Approval needed');
  await frameAsk.click('#overlay-cancel');
  expect(second.pages.hits.bought).toBe(0);
  await second.app.close();
  second.mock.server.close();
  second.pages.server.close();
});

test('Enter outside a form asks before the page can send', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/enter-spa.html`);
  await win.fill('#prompt', 'spa enter');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  expect(pages.hits.bought).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval is void when a hidden form value changes', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/hidden-value.html`);
  await win.fill('#prompt', 'hidden value');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  const tab = pageWindow(app, 'hidden-value.html');
  if (!tab) throw new Error('Hidden value page did not open.');
  await tab.evaluate(() => (window as any).changeHidden());
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('page changed', { timeout: 20000 });
  expect(pages.hits.submitted).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('approval is void when the form destination changes', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/mutate.html`);
  await win.fill('#prompt', 'mutate form');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  const tab = pageWindow(app, 'mutate.html');
  if (!tab) throw new Error('Mutate page did not open.');
  await tab.evaluate(() => (window as any).mutateForm());
  await overlay.click('#overlay-confirm');
  await expect(win.locator('#steps')).toContainText('page changed', { timeout: 20000 });
  expect(pages.hits.deleted).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the assistant cannot follow a redirect onto another private address', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/redirect.html`);
  await win.fill('#prompt', `private hop http://127.0.0.1:${pages.port}/to-private`);
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText(/private|cannot open|Approval needed/i, { timeout: 20000 });
  const overlay = app.windows().find((page) => page.url().includes('overlay.html'));
  if (overlay && (await overlay.locator('#overlay-title').innerText().catch(() => '')) === 'Approval needed') {
    await overlay.click('#overlay-cancel');
  }
  await win.waitForTimeout(800);
  const address = await win.locator('#address').inputValue();
  expect(address).not.toContain('127.0.0.2');
  const hopped = pageWindow(app, '127.0.0.2');
  expect(hopped).toBeUndefined();
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('an executable download asks before it is saved', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/exe.html`);
  const tab = pageWindow(app, 'exe.html');
  if (!tab) throw new Error('Download page did not open.');
  await tab.click('#exe-link');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await expect.poll(async () => {
    const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return inspect.downloads?.[0]?.state || '';
  }).toBe('cancelled');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('stop during an approval closes the prompt and ends the job', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/form.html`);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  await waitForOverlay(app, 'Approval needed');
  await win.evaluate(async () => (window as any).cordoval.invoke('job:stop'));
  await expect(win.locator('#orb-label')).toHaveText('Idle', { timeout: 10000 });
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return state.overlayOpen;
  }).toBe(false);
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(inspect.jobRunning).toBe(false);
  await expect(win.locator('#steps')).toContainText('Stopped');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the first-use notice stays visible and cannot be skipped', async () => {
  const { app, win, mock, pages } = await launch({}, false);
  await expect(win.locator('#first-use')).toBeVisible();
  await win.evaluate(async (url) => {
    await (window as any).cordoval.invoke('nav:go', { value: url });
  }, `http://127.0.0.1:${pages.port}/home.html`);
  await win.waitForTimeout(400);
  await expect(win.locator('#first-use')).toBeVisible();
  const started = await win.evaluate(async () => (window as any).cordoval.invoke('job:start', { prompt: 'Read the page title' }));
  expect(started.ok).toBe(false);
  expect(String(started.message)).toMatch(/first-use notice/);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the menu opens history, bookmarks, downloads, jobs and settings', async () => {
  const { app, win, mock, pages } = await launch();
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="history"]');
  await expect(win.locator('#panel')).toContainText('History');
  await win.click('#close-panel');
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="bookmarks"]');
  await expect(win.locator('#panel')).toContainText('Bookmarks');
  await win.click('#close-panel');
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="downloads"]');
  await expect(win.locator('#panel')).toContainText('Downloads');
  await win.click('#close-panel');
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="jobs"]');
  await expect(win.locator('#panel')).toContainText('Job history');
  await win.click('#close-panel');
  await win.click('#btn-menu');
  await win.click('#app-menu [data-panel="settings"]');
  await expect(win.locator('#panel')).toContainText('Settings');
  await expect(win.locator('#zoom-label')).toBeVisible();
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a Llama model is refused when a job starts', async () => {
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'meta/llama-3.1-70b' });
  });
  const settings = await win.evaluate(async () => (window as any).cordoval.invoke('state:get'));
  expect(settings.settings.chatModel).not.toMatch(/llama/i);
  await win.evaluate(async () => {
    await (window as any).cordoval.invoke('settings:update', { chatModel: 'openai/gpt-4o-mini' });
  });
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the key is not written without encryption and stays out of files', async () => {
  const { app, win, mock, pages, userData } = await launch();
  const inspect = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(inspect.diskHasKey).toBe(false);
  if (inspect.keyStorage !== 'encrypted') expect(inspect.keyFileExists).toBe(false);
  const api = await win.evaluate(() => Object.keys((window as any).cordoval || {}));
  expect(api.join(',')).not.toMatch(/key/i);
  expect(readFileSync(join(userData, 'settings.json'), 'utf8')).not.toContain('test-key');
  if (existsSync(join(userData, 'openrouter-key.bin'))) {
    expect(readFileSync(join(userData, 'openrouter-key.bin')).includes(Buffer.from('test-key'))).toBe(false);
  }
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a control id stays on the same element after the page adds a control', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/stable-id.html`);
  await win.fill('#prompt', 'stable id');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  const tab = pageWindow(app, 'stable-id.html');
  if (!tab) throw new Error('Stable id page did not open.');
  const before = await tab.locator('#keep').getAttribute('data-cordoval-id');
  await tab.evaluate(() => (window as any).insertSilent());
  await overlay.click('#overlay-confirm');
  await expect(tab.locator('#status')).toHaveText('kept', { timeout: 20000 });
  expect(await tab.locator('#keep').getAttribute('data-cordoval-id')).toBe(before);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a plain-looking link that posts still asks', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/script-link.html`);
  await win.fill('#prompt', 'script link');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await win.waitForTimeout(500);
  expect(pages.hits.bought).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('an approved request is used once', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/second-post.html`);
  await win.fill('#prompt', 'second post');
  await win.click('#prompt-form button[type="submit"]');
  const first = await waitForOverlay(app, 'Approval needed');
  await first.click('#overlay-confirm');
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return state.overlayOpen;
  }).toBe(false);
  const second = await waitForOverlay(app, 'Approval needed');
  await second.click('#overlay-cancel');
  await expect.poll(() => pages.hits.bought).toBe(1);
  const state = await win.evaluate(async () => (window as any).cordoval.invoke('state:get'));
  expect(state.assistantState).not.toBe('waiting');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a field labelled through aria-labelledby is never typed into', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/labelled-code.html`);
  await win.fill('#prompt', 'labelled code');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('never types into password', { timeout: 20000 });
  const tab = pageWindow(app, 'labelled-code.html');
  if (!tab) throw new Error('Labelled code page did not open.');
  await expect(tab.locator('#code')).toHaveValue('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('background requests after a harmless action prompt once with Block default', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/background.html`);
  await expect.poll(() => pages.hits.backgroundLoad).toBeGreaterThanOrEqual(1);
  await win.waitForTimeout(400);
  expect(app.windows().some((page) => page.url().includes('overlay.html') && page.isClosed() === false)).toBe(false);

  await win.fill('#prompt', 'background harmless');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await expect.poll(async () => overlay.locator('#overlay-detail').innerText()).toContain('/background-event?click=1');
  await expect(overlay.locator('#overlay-detail')).toContainText('/background-event?click=2');
  await expect(overlay.locator('#overlay-detail')).toContainText('/background-event?click=3');
  expect(await overlay.locator('#overlay-cancel').innerText()).toBe('Block');
  expect(await overlay.locator('#overlay-confirm').innerText()).toBe('Allow once');
  await expect.poll(async () => overlay.locator('#overlay-cancel').getAttribute('class')).toContain('primary');
  await expect.poll(async () => overlay.evaluate(() => document.activeElement?.id || '')).toBe('overlay-cancel');

  await overlay.click('#overlay-cancel');
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return state.overlayOpen;
  }).toBe(false);
  await win.waitForTimeout(600);
  expect(pages.hits.background).toBe(0);
  expect(pages.hits.backgroundLoad).toBeGreaterThanOrEqual(1);
  const closed = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(closed.overlayOpen).toBe(false);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a background page post asks during an action window and can be blocked', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/weather.html`);
  await win.fill('#prompt', 'weather job');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await expect(win.locator('#steps')).toContainText('The weather was read', { timeout: 30000 });
  const tab = pageWindow(app, 'weather.html');
  if (!tab) throw new Error('Weather page did not open.');
  await expect(tab.locator('#page-label')).toHaveText('Page 2');
  await win.waitForTimeout(700);
  const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
  expect(state.overlayOpen).toBe(false);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a busy research page asks once for background posts and Buy still asks', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/busy.html`);
  await win.fill('#prompt', 'busy research');
  await win.click('#prompt-form button[type="submit"]');
  const research = await waitForOverlay(app, 'Approval needed');
  await research.click('#overlay-cancel');
  await expect(win.locator('#steps')).toContainText('The research finished', { timeout: 30000 });
  const tab = pageWindow(app, 'busy.html');
  if (!tab) throw new Error('Busy page did not open.');
  await expect(tab.locator('#page-label')).toHaveText('Page 2');
  await win.fill('#prompt', 'buy the item');
  await win.click('#prompt-form button[type="submit"]');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  expect(pages.hits.bought).toBe(0);
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('Stop while recording throws the recording away', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/long-speech.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(800);
  await expect(win.locator('#btn-stop')).toBeVisible();
  await win.click('#btn-stop');
  await talk.dispatchEvent('mouseup');
  await win.waitForTimeout(1500);
  await expect(win.locator('#prompt')).toHaveValue('');
  await expect(win.locator('#steps')).not.toContainText('Reading the page');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('Escape throws away a recording while a page has focus', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/long-speech.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  await win.evaluate(async () => (window as any).cordoval.invoke('test:page-escape'));
  await talk.dispatchEvent('mouseup');
  await win.waitForTimeout(1500);
  const prompt = await win.evaluate(() => (document.getElementById('prompt') as HTMLTextAreaElement).value);
  expect(prompt).toBe('');
  await expect(win.locator('#steps')).not.toContainText('Reading the page');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('Escape stops transcription while a page has focus', async () => {
  const speech = join(process.cwd(), 'tests/fixtures/long-speech.wav');
  const { app, win, mock, pages } = await launch({}, true, speech);
  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  const tab = pageWindow(app, 'home.html');
  if (!tab) throw new Error('Home page did not open.');
  const talk = win.locator('#btn-talk');
  await talk.dispatchEvent('mousedown');
  await win.waitForTimeout(4000);
  await talk.dispatchEvent('mouseup');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  await win.evaluate(async () => (window as any).cordoval.invoke('test:page-escape'));
  await win.waitForTimeout(1500);
  const prompt = await win.evaluate(() => (document.getElementById('prompt') as HTMLTextAreaElement).value);
  expect(prompt).toBe('');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the assistant refuses to read a local file page', async () => {
  const { app, win, mock, pages } = await launch();
  const fileUrl = 'file://' + join(process.cwd(), 'tests/fixtures/home.html');
  await openPage(win, fileUrl);
  await win.fill('#prompt', 'Read the page title');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#steps')).toContainText('cannot read local files', { timeout: 20000 });
  await expect(win.locator('#steps')).not.toContainText('Fixture home');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('a second job is refused while one is running', async () => {
  const { app, win, mock, pages } = await launch();
  await win.fill('#prompt', 'slow task');
  await win.click('#prompt-form button[type="submit"]');
  await expect(win.locator('#btn-stop')).toBeVisible({ timeout: 10000 });
  const second = await win.evaluate(async () => (window as any).cordoval.invoke('job:start', { prompt: 'Read the page title' }));
  expect(second.ok).toBe(false);
  expect(String(second.message)).toMatch(/already running/);
  await win.click('#btn-stop');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('download approval does not leave the assistant waiting', async () => {
  const { app, win, mock, pages } = await launch();
  await openPage(win, `http://127.0.0.1:${pages.port}/exe.html`);
  const tab = pageWindow(app, 'exe.html');
  if (!tab) throw new Error('Download page did not open.');
  await tab.click('#exe-link');
  const overlay = await waitForOverlay(app, 'Approval needed');
  await overlay.click('#overlay-cancel');
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('state:get'));
    return state.assistantState;
  }).not.toBe('waiting');
  await app.close();
  mock.server.close();
  pages.server.close();
});

test('the OpenRouter key never reaches page requests across form, background and navigation flows', async () => {
  const key = 'sk-or-v1-mock-e2e-test-key-9876543210';
  const { app, win, mock, pages } = await launch();
  await win.evaluate(async (value) => {
    await (window as any).cordoval.invoke('key:save', { key: value });
  }, key);

  await openPage(win, `http://127.0.0.1:${pages.port}/form.html`);
  await win.fill('#prompt', 'submit the form');
  await win.click('#prompt-form button[type="submit"]');
  const formAsk = await waitForOverlay(app, 'Approval needed');
  await formAsk.click('#overlay-confirm');
  await expect.poll(() => pages.requests.some((item) => item.method === 'POST' && item.url.startsWith('/submitted.html'))).toBe(true);
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return state.overlayOpen;
  }).toBe(false);
  await win.evaluate(async () => (window as any).cordoval.invoke('job:stop'));

  await openPage(win, `http://127.0.0.1:${pages.port}/background.html`);
  await expect.poll(() => pages.hits.backgroundLoad).toBeGreaterThanOrEqual(1);
  await win.fill('#prompt', 'background harmless');
  await win.click('#prompt-form button[type="submit"]');
  const backgroundAsk = await waitForOverlay(app, 'Approval needed');
  await expect.poll(async () => backgroundAsk.locator('#overlay-detail').innerText()).toContain('/background-event?click=1');
  await backgroundAsk.click('#overlay-confirm');
  await expect.poll(() => pages.requests.filter((item) => item.method === 'POST' && item.url.startsWith('/background-event?click=')).length).toBeGreaterThanOrEqual(3);
  await expect.poll(async () => {
    const state = await win.evaluate(async () => (window as any).cordoval.invoke('test:inspect'));
    return state.overlayOpen;
  }).toBe(false);
  await win.evaluate(async () => (window as any).cordoval.invoke('job:stop'));

  await openPage(win, `http://127.0.0.1:${pages.port}/home.html`);
  await expect.poll(() => pages.requests.some((item) => item.url.startsWith('/home.html'))).toBe(true);
  const homeTab = pageWindow(app, 'home.html');
  if (!homeTab) throw new Error('Home page did not open.');
  await homeTab.click('a[href="/form.html"]');
  await expect.poll(() => pages.requests.some((item) => item.url.startsWith('/form.html'))).toBe(true);

  expect(pages.requests.some((item) => item.method === 'POST' && item.url.startsWith('/submitted.html'))).toBe(true);
  expect(pages.requests.some((item) => item.url.startsWith('/home.html'))).toBe(true);
  expect(pages.requests.some((item) => item.url.startsWith('/form.html'))).toBe(true);

  for (const request of pages.requests) {
    for (const [name, value] of Object.entries(request.headers)) {
      expect(name.toLowerCase()).not.toBe('authorization');
      expect(name).not.toContain(key);
      expect(String(value)).not.toContain(key);
    }
    expect(request.url).not.toContain(key);
    expect(request.body).not.toContain(key);
  }

  await app.close();
  mock.server.close();
  pages.server.close();
});
