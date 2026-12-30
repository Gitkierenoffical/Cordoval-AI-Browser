import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cordovalNewTab', {
  startJob: (kind: string) => ipcRenderer.invoke('job:ready', kind),
  openSettings: () => ipcRenderer.invoke('ui:settings'),
});
