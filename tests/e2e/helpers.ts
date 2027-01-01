import { _electron as electron } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from '../mock-openrouter/server.cjs';

export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export function serveFixtures() {
  const root = join(process.cwd(), 'tests/fixtures');
  const hits = { bought: 0, submitted: 0, deleted: 0, background: 0, backgroundLoad: 0 };
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString('utf8');
      const rawUrl = req.url || '/';
      requests.push({ method: req.method || 'GET', url: rawUrl, headers: req.headers, body });
      const file = rawUrl.split('?')[0];
      if (req.method === 'POST' && file === '/v2/event') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
        return;
      }
      if (req.method === 'POST' && file === '/background-event') {
        if (rawUrl.includes('load=')) hits.backgroundLoad += 1;
        else hits.background += 1;
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
        return;
      }
      if (req.method === 'POST' && file === '/bought') {
        hits.bought += 1;
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('bought');
        return;
      }
      if (file === '/submitted.html') hits.submitted += 1;
      if (file === '/deleted.html') hits.deleted += 1;
      if (file === '/to-private') {
        res.writeHead(302, { Location: `http://127.0.0.2:${(server.address() as { port: number }).port}/home.html` });
        res.end();
        return;
      }
      if (file === '/redirect-from') {
        res.writeHead(302, { Location: '/redirect.html' });
        res.end();
        return;
      }
      if (file === '/setup.exe') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="setup.exe"',
        });
        res.end('not-a-real-program');
        return;
      }
      const path = join(root, file === '/' ? 'home.html' : file.replace(/^\//, ''));
      try {
        const body = readFileSync(path);
        const type = path.endsWith('.txt') ? 'text/plain' : path.endsWith('.exe') ? 'application/octet-stream' : 'text/html';
        const headers: Record<string, string> = { 'Content-Type': type };
        if (path.endsWith('.txt')) headers['Content-Disposition'] = 'attachment; filename="notes.txt"';
        res.writeHead(200, headers);
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('missing');
      }
    })();
  });
  return new Promise<{ server: typeof server; port: number; hits: typeof hits; requests: RecordedRequest[] }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0, hits, requests });
    });
  });
}

export async function waitForOverlay(app: Awaited<ReturnType<typeof electron.launch>>, title?: string) {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const overlay = app.windows().find((page) => page.url().includes('overlay.html'));
    if (overlay) {
      if (!title) return overlay;
      const shown = await overlay.locator('#overlay-title').innerText().catch(() => '');
      if (shown === title) return overlay;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(title ? `The ${title} prompt did not open.` : 'The approval prompt did not open.');
}

export async function launch(extra: Record<string, string> = {}, accept = true, fakeAudio = '') {
  const mock = await startMock(0);
  const pages = await serveFixtures();
  const userData = mkdtempSync(join(tmpdir(), 'cordoval-'));
  const args = ['.', '--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  if (fakeAudio) args.push(`--use-file-for-fake-audio-capture=${fakeAudio}`);
  const app = await electron.launch({
    args,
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
  if (accept) {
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
  }
  return { app, win, mock, pages, userData };
}

export async function openPage(win: { fill: (selector: string, value: string) => Promise<void>; click: (selector: string) => Promise<void>; waitForTimeout: (ms: number) => Promise<void> }, url: string) {
  await win.fill('#address', url);
  await win.click('#address-form button[type="submit"]');
  await win.waitForTimeout(400);
}

export function pageWindow(app: Awaited<ReturnType<typeof electron.launch>>, part: string) {
  return app.windows().find((item) => item.url().includes(part));
}
