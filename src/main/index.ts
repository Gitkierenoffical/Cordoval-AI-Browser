import { app, ipcMain, protocol, session, type IpcMainInvokeEvent } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserController, installAppMenu } from './browser';
import { clearKey, saveKey, setKeyRemembered } from './keystore';
import { chooseSpeechFormat } from '../shared/logic/speech';
import { ensureChatModelForAccount, listChatModels, listSttModels, listTtsModels, testKey, transcribe, speak as openRouterSpeak, OpenRouterError } from './openrouter';
import { builtinVoice, pcmFromWav, speechStats, voiceEngine } from './voice';
import { assetsDir, isTestMode, userDataDir } from './paths';
import { getSettings, loadStore, updateSettings } from './store';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cordoval',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false },
  },
]);

const browser = new BrowserController();

function senderOk(event: IpcMainInvokeEvent): boolean {
  const chrome = browser.window?.webContents;
  const overlay = browser.overlay?.webContents;
  return event.sender === chrome || event.sender === overlay;
}

function chromeOnly(event: IpcMainInvokeEvent): boolean {
  return event.sender === browser.window?.webContents;
}

function handle(channel: string, fn: (event: IpcMainInvokeEvent, payload: any) => unknown, chrome = false): void {
  ipcMain.handle(channel, async (event, payload) => {
    if (chrome ? !chromeOnly(event) : !senderOk(event)) {
      throw new Error('Rejected IPC from an unexpected sender.');
    }
    return fn(event, payload);
  });
}

app.setName('Cordoval AI Browser');
app.setPath('userData', userDataDir());

app.whenReady().then(async () => {
  loadStore();
  if (!getSettings().rememberKey) setKeyRemembered(false);
  installAppMenu();
  protocol.handle('cordoval', (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'newtab') {
      return new Response(readFileSync(join(__dirname, '..', 'renderer', 'newtab.html')), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    return new Response('Not found', { status: 404 });
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    if (details.url.startsWith('file:') || details.url.startsWith('cordoval:')) {
      headers['Content-Security-Policy'] = [
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self' blob: data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      ];
    }
    callback({ responseHeaders: headers });
  });

  registerIpc();
  await browser.createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

function registerIpc(): void {
  handle('state:get', () => browser.publicState(), true);
  handle('window:min', () => browser.window?.minimize(), true);
  handle('window:max', () => {
    if (!browser.window) return;
    if (browser.window.isMaximized()) browser.window.unmaximize();
    else browser.window.maximize();
  }, true);
  handle('window:close', () => browser.window?.close(), true);

  handle('tab:new', async (_e, payload) => browser.createTab(payload?.url || 'cordoval://newtab/', true), true);
  handle('tab:close', (_e, payload) => browser.closeTab(payload?.id), true);
  handle('tab:switch', (_e, payload) => browser.switchTab(payload.id), true);
  handle('nav:go', (_e, payload) => browser.navigateActive(String(payload.value || ''), true), true);
  handle('nav:back', () => browser.go('back'), true);
  handle('nav:forward', () => browser.go('forward'), true);
  handle('nav:reload', () => browser.go('reload'), true);
  handle('nav:stop', () => browser.go('stop'), true);
  handle('bookmark:toggle', () => browser.toggleBookmark(), true);
  handle('history:clear', () => browser.clearHistory(), true);
  handle('find:query', (_e, payload) => browser.find(String(payload.query || ''), payload.forward !== false), true);
  handle('zoom:set', (_e, payload) => browser.setZoom(Number(payload.zoom)), true);
  handle('settings:update', (_e, payload) => {
    const previousRemember = getSettings().rememberKey;
    const updated = updateSettings(payload || {});
    if (payload && 'rememberKey' in payload && updated.rememberKey !== previousRemember) {
      setKeyRemembered(updated.rememberKey);
    }
    if (payload?.appearance) {
      const { nativeTheme } = require('electron');
      nativeTheme.themeSource = payload.appearance;
    }
    browser.layout();
    browser.publish();
    return getSettings();
  }, true);

  handle('key:save', async (_e, payload) => {
    const remember = payload?.remember === undefined ? getSettings().rememberKey : Boolean(payload.remember);
    const result = saveKey(String(payload.key || ''), remember);
    if (result.ok) {
      browser.publish();
      try {
        await ensureChatModelForAccount();
      } catch {
        // The key can still be saved if the model list is unavailable.
      }
      browser.publish();
    }
    return result;
  }, true);
  handle('key:clear', () => {
    clearKey();
    browser.publish();
    return true;
  }, true);
  handle('key:test', async () => {
    try {
      return await testKey();
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'The key could not be tested.' };
    }
  }, true);

  handle('models:chat', async (_e, payload) => {
    const models = await listChatModels(payload?.query || '');
    if (!payload?.query) {
      try {
        await ensureChatModelForAccount();
      } catch {
        // The list can still be shown if a default cannot be chosen.
      }
    }
    return models;
  }, true);
  handle('models:stt', async (_e, payload) => listSttModels(payload?.query || ''), true);
  handle('models:tts', async (_e, payload) => listTtsModels(payload?.query || ''), true);

  handle('job:start', async (_e, payload) => {
    if (!getSettings().firstUseAccepted) {
      return { ok: false, message: 'Please read and accept the first-use notice first.' };
    }
    if (browser.jobRunning || browser.assistant.isBusy()) {
      return { ok: false, message: 'A job is already running. Stop it before starting another.' };
    }
    browser.jobRunning = true;
    browser.assistant.run(String(payload.prompt || ''), Boolean(payload.voice)).finally(() => {
      browser.jobRunning = false;
      browser.publish();
    });
    return { ok: true };
  }, true);
  handle('job:stop', (_e, payload) => {
    if (payload?.reason === 'interrupt') {
      browser.stopEverything('interrupt');
      voiceEngine.cancel();
      browser.jobRunning = false;
      browser.publish();
      return true;
    }
    browser.stopEverything();
    voiceEngine.cancel();
    return true;
  }, true);

  handle('speech:cancel', () => {
    browser.speaking = false;
    browser.assistant.cancelSpeech();
    voiceEngine.cancel();
    browser.publish();
    return true;
  }, true);
  handle('audio:finished', () => {
    browser.audioFinished();
    return true;
  }, true);

  handle('voice:prepare', async () => {
    if (!builtinVoice(getSettings().sttModel) && !builtinVoice(getSettings().ttsModel)) return { ok: true };
    browser.voiceBusy = true;
    browser.publish();
    const result = await voiceEngine.prepare();
    const stopped = !browser.voiceBusy;
    browser.voiceBusy = false;
    browser.publish();
    if (stopped) return { ok: false, message: 'Stopped.' };
    return result;
  }, true);

  handle('voice:notices', () => {
    const { readFileSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');
    const file = join(__dirname, '..', '..', 'THIRD_PARTY_NOTICES.txt');
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return 'Third-party notices are not available in this build.';
    }
  }, true);

  handle('voice:preview', async (_e, payload) => {
    const settings = getSettings();
    const text = 'Hello. This is a preview of the selected voice.';
    const model = String(payload?.model || settings.ttsModel || 'builtin');
    const voice = String(payload?.voice || settings.ttsVoice || '');
    const requestedSpeed = Number(payload?.speed ?? settings.ttsSpeed ?? 1.0);
    const speed = Number.isFinite(requestedSpeed) ? Math.min(1.5, Math.max(0.7, requestedSpeed)) : 1.0;
    browser.assistant.cancelSpeech();
    if (builtinVoice(model)) {
      try {
        const result = await voiceEngine.speak(text, { voice, speed });
        if (!result.ok || !result.wav) {
          return { ok: false, message: result.message || 'The preview could not be made.' };
        }
        browser.playAudio(result.wav, 'audio/wav', browser.newAudioSession());
        return { ok: true };
      } catch {
        return { ok: false, message: 'The preview could not be made.' };
      }
    }
    try {
      const models = await listTtsModels('');
      const chosen = models.find((item) => item.id === model);
      if (!chosen) return { ok: false, message: 'The spoken reply model is not available.' };
      const format = chooseSpeechFormat(chosen.formats);
      const chosenVoice = voice && chosen.voices.includes(voice) ? voice : chosen.voices[0] || '';
      const result = await openRouterSpeak(chosen.id, text, chosenVoice, new AbortController().signal, format);
      browser.assistant.addExternalCost(result.cost);
      browser.playAudio(result.audio, result.mime, browser.newAudioSession());
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof OpenRouterError ? error.message : 'The preview could not be made.',
      };
    }
  }, true);

  handle('voice:transcribe', async (_e, payload) => {
    try {
      let data = String(payload.data || '');
      let format = String(payload.format || 'webm');
      if (isTestMode() && process.env.CORDOVAL_TEST_AUDIO) {
        const buf = readFileSync(process.env.CORDOVAL_TEST_AUDIO);
        data = buf.toString('base64');
        format = 'wav';
      }
      const settings = getSettings();
      browser.transcribeAbort?.abort();
      browser.transcribeAbort = new AbortController();
      if (builtinVoice(settings.sttModel)) {
        const wav = Buffer.from(data, 'base64');
        const pcm = format === 'wav' ? pcmFromWav(wav) : null;
        if (!pcm) return { ok: false, message: 'The recording could not be read.' };
        const stats = speechStats(pcm);
        if (stats.seconds < 0.35) return { ok: false, message: 'That press was too short. Hold to talk, then release.' };
        if (stats.rms < 0.012) return { ok: false, message: 'Nothing was heard. Try again and speak clearly.' };
        browser.voiceBusy = true;
        browser.publish();
        const result = await voiceEngine.transcribe(pcm);
        browser.voiceBusy = false;
        browser.publish();
        if (!browser.transcribeAbort || browser.transcribeAbort.signal.aborted) return { ok: false, message: 'Stopped.' };
        if (!result.ok) return { ok: false, message: result.message || 'Speech could not be transcribed.' };
        if (!result.text) return { ok: false, message: 'Nothing was heard. Try again and speak clearly.' };
        return { ok: true, text: result.text };
      }
      browser.voiceBusy = true;
      browser.publish();
      const result = await transcribe(settings.sttModel, data, format, browser.transcribeAbort.signal);
      browser.voiceBusy = false;
      browser.publish();
      if (!browser.transcribeAbort || browser.transcribeAbort.signal.aborted) return { ok: false, message: 'Stopped.' };
      browser.assistant.addExternalCost(result.cost);
      return { ok: true, text: result.text, cost: result.cost };
    } catch (error) {
      const message = error instanceof OpenRouterError ? error.message : 'Speech could not be transcribed.';
      return { ok: false, message };
    }
  }, true);

  handle('voice:abort', () => {
    browser.transcribeAbort?.abort();
    voiceEngine.cancel();
    return true;
  }, true);

  handle('assistant:clear-error', () => {
    browser.assistant.clearError();
    return true;
  }, true);

  handle('mic:set', (_e, payload) => {
    browser.micActive = Boolean(payload.active);
    if (payload.active) browser.assistant.setState('listening');
    else if (browser.assistant.state === 'listening') browser.assistant.setState('idle');
    browser.publish();
    return true;
  }, true);

  handle('backup:save', () => browser.backup(), true);
  handle('backup:load', () => browser.loadBackup(), true);
  handle('history:open', (_e, payload) => browser.navigateActive(String(payload.url), true), true);
  handle('external:open', (_e, payload) => browser.openExternal(String(payload.url)), true);
  handle('ui:panel', (_e, payload) => {
    browser.chromePanelOpen = Boolean(payload?.open);
    browser.layout();
    return true;
  }, true);
  handle('ui:find', (_e, payload) => {
    browser.findOpen = Boolean(payload?.open);
    browser.layout();
    return true;
  }, true);
  handle('overlay:hide', () => {
    browser.hideOverlay();
    return true;
  });

  handle('overlay:reply', (_e, payload) => {
    const id = payload?.id as string | undefined;
    const value = String(payload?.value || '');
    if (payload?.kind === 'approval' && id) {
      browser.currentApproval = null;
      browser.assistant.resolveApproval(id, value === 'allow');
      const waiter = browser.overlayWaiters.get(id);
      if (waiter) {
        browser.overlayWaiters.delete(id);
        waiter(value);
      }
    } else if (id) {
      const waiter = browser.overlayWaiters.get(id);
      if (waiter) {
        browser.overlayWaiters.delete(id);
        waiter(value);
      }
    }
    if (payload?.kind === 'signin-block' && value === 'allow' && payload.url) {
      browser.openExternal(String(payload.url));
    }
    if (payload?.kind === 'certificate') {
      browser.go('back');
    }
    browser.hideOverlay();
    return true;
  });

  handle('first-use:accept', () => {
    updateSettings({ firstUseAccepted: true });
    browser.layout();
    browser.publish();
    return true;
  }, true);

  handle('test:page-escape', () => {
    if (!isTestMode()) return false;
    const contents = browser.activeTab()?.view.webContents;
    if (!contents) return false;
    setImmediate(() => {
      contents.focus();
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    });
    return true;
  }, true);

  handle('test:inspect', async () => {
    if (!isTestMode()) return null;
    const { openRouterBase } = await import('./paths');
    let probe = '';
    try {
      const response = await fetch(`${openRouterBase()}/api/v1/models`);
      probe = `status ${response.status}`;
    } catch (error) {
      probe = error instanceof Error ? error.message : 'probe failed';
    }
    const { existsSync, readdirSync, readFileSync: readDisk } = await import('node:fs');
    const { userDataDir } = await import('./paths');
    const keyFile = `${userDataDir()}/openrouter-key.bin`;
    const files = existsSync(userDataDir()) ? readdirSync(userDataDir()) : [];
    const diskText = files
      .filter((name) => name.endsWith('.json') || name.endsWith('.log') || name.endsWith('.txt'))
      .map((name) => {
        try {
          return readDisk(`${userDataDir()}/${name}`, 'utf8');
        } catch {
          return '';
        }
      })
      .join('\n');
    return {
      keyStorage: browser.publicState().keyStorage,
      hasKey: browser.publicState().hasKey,
      keyFileExists: existsSync(keyFile),
      diskHasKey: diskText.includes('test-key'),
      base: openRouterBase(),
      probe,
      envBase: process.env.CORDOVAL_OPENROUTER_BASE || '',
      zoom: browser.activeTab()?.zoom || browser.zoom,
      findMatches: browser.findMatches,
      findActive: browser.findActive,
      jobRunning: browser.jobRunning,
      overlayOpen: browser.overlayVisible(),
      lastSpokenBytes: browser.lastSpokenBytes,
      downloads: browser.downloads.map((item) => ({ filename: item.filename, state: item.state })),
      chromePanelOpen: browser.chromePanelOpen,
    };
  }, true);
}

void pathToFileURL;
void assetsDir;
