import { contextBridge, ipcRenderer } from 'electron';
import type { ConnectorApi } from './contract.cjs';

const api: ConnectorApi = {
  state: () => ipcRenderer.invoke('connector:state'),
  switchProvider: id => ipcRenderer.invoke('connector:provider', id),
  configure: (input, edit) => ipcRenderer.invoke('connector:configure', input, edit),
  removeProvider: () => ipcRenderer.invoke('connector:remove-provider'),
  addModel: (id, name) => ipcRenderer.invoke('connector:model-add', id, name),
  enableModel: (id, enabled) => ipcRenderer.invoke('connector:model-enable', id, enabled),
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
