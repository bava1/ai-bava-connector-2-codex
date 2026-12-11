import { contextBridge, ipcRenderer } from 'electron';
import type { ConnectorApi } from './contract.cjs';

const api: ConnectorApi = {
  state: () => ipcRenderer.invoke('connector:state'),
  saveKey: key => ipcRenderer.invoke('connector:save', key),
  removeKey: () => ipcRenderer.invoke('connector:remove'),
  refresh: () => ipcRenderer.invoke('connector:refresh'),
  select: id => ipcRenderer.invoke('connector:select', id),
  chat: input => ipcRenderer.invoke('connector:chat', input),
  stop: id => ipcRenderer.invoke('connector:stop', id),
  onText(fn) {
    const listener = (_event: unknown, id: string, text: string) => fn(id, text);
    ipcRenderer.on('connector:text', listener);
    return () => { ipcRenderer.removeListener('connector:text', listener); };
  }
};
contextBridge.exposeInMainWorld('connector', api);
