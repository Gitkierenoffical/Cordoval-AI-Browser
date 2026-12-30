import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cordoval', {
  invoke: (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload),
  onState: (handler: (state: unknown) => void) => {
    const listener = (_event: unknown, state: unknown) => handler(state);
    ipcRenderer.on('state:update', listener);
    return () => ipcRenderer.removeListener('state:update', listener);
  },
  onAudio: (handler: (payload: { mime: string; data: string }) => void) => {
    const listener = (_event: unknown, payload: { mime: string; data: string }) => handler(payload);
    ipcRenderer.on('audio:play', listener);
    return () => ipcRenderer.removeListener('audio:play', listener);
  },
  onMicLevel: (handler: (level: number) => void) => {
    const listener = (_event: unknown, level: number) => handler(level);
    ipcRenderer.on('mic:level', listener);
    return () => ipcRenderer.removeListener('mic:level', listener);
  },
});
