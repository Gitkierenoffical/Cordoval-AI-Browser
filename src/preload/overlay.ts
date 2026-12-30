import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cordovalOverlay', {
  onShow: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on('overlay:show', listener);
    return () => ipcRenderer.removeListener('overlay:show', listener);
  },
  reply: (payload: unknown) => ipcRenderer.invoke('overlay:reply', payload),
});
