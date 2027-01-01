import { contextBridge, ipcRenderer } from 'electron';

const CHANNELS = new Set([
  'state:get',
  'window:min',
  'window:max',
  'window:close',
  'tab:new',
  'tab:close',
  'tab:switch',
  'nav:go',
  'nav:back',
  'nav:forward',
  'nav:reload',
  'nav:stop',
  'bookmark:toggle',
  'history:clear',
  'find:query',
  'zoom:set',
  'settings:update',
  'key:save',
  'key:clear',
  'key:test',
  'models:chat',
  'models:stt',
  'models:tts',
  'job:start',
  'job:stop',
  'speech:cancel',
  'audio:finished',
  'voice:transcribe',
  'voice:abort',
  'voice:prepare',
  'voice:preview',
  'voice:notices',
  'assistant:clear-error',
  'mic:set',
  'backup:save',
  'backup:load',
  'history:open',
  'external:open',
  'ui:panel',
  'ui:find',
  'first-use:accept',
  'test:inspect',
  'test:page-escape',
]);

contextBridge.exposeInMainWorld('cordoval', {
  invoke: (channel: string, payload?: unknown) => {
    if (!CHANNELS.has(channel)) return Promise.reject(new Error('That action is not allowed.'));
    return ipcRenderer.invoke(channel, payload);
  },
  onState: (handler: (state: unknown) => void) => {
    const listener = (_event: unknown, state: unknown) => handler(state);
    ipcRenderer.on('state:update', listener);
    return () => ipcRenderer.removeListener('state:update', listener);
  },
  onAudio: (handler: (payload: { mime: string; data: string; sessionId?: string }) => void) => {
    const listener = (_event: unknown, payload: { mime: string; data: string }) => handler(payload);
    ipcRenderer.on('audio:play', listener);
    return () => ipcRenderer.removeListener('audio:play', listener);
  },
  stopSpeaking: () => ipcRenderer.invoke('speech:cancel'),
  onAudioStop: (handler: (payload?: { reason?: 'interrupt' | 'stop' }) => void) => {
    const listener = (_event: unknown, payload?: { reason?: 'interrupt' | 'stop' }) => handler(payload);
    ipcRenderer.on('audio:stop', listener);
    return () => ipcRenderer.removeListener('audio:stop', listener);
  },
  onReplyFinished: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('assistant:reply-finished', listener);
    return () => ipcRenderer.removeListener('assistant:reply-finished', listener);
  },
  onShortcut: (handler: (payload: { key: string; shift: boolean }) => void) => {
    const listener = (_event: unknown, payload: { key: string; shift: boolean }) => handler(payload);
    ipcRenderer.on('shortcut', listener);
    return () => ipcRenderer.removeListener('shortcut', listener);
  },
  onMicLevel: (handler: (level: number) => void) => {
    const listener = (_event: unknown, level: number) => handler(level);
    ipcRenderer.on('mic:level', listener);
    return () => ipcRenderer.removeListener('mic:level', listener);
  },
});
