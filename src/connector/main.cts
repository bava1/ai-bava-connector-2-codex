import { app, BrowserWindow, ipcMain, safeStorage, dialog } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConnectorService, requestId } from './service.cjs';
import { ChatError } from '../shared/utils/errors.cjs';

app.setName('AI Bava Connector');
app.setAppUserModelId('com.bavaagents.connector');
app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), app.name));
const page = pathToFileURL(join(__dirname, '../ui/index.html')).href;
let service: ConnectorService;
let window: BrowserWindow | null = null;

async function start() {
  service = new ConnectorService(app.getPath('userData'), safeStorage);
  await service.load();
  const view = new BrowserWindow({ width: 1260, height: 820, minWidth: 850, minHeight: 610,
    title: app.name, backgroundColor: '#f3f5f8', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  window = view;
  view.removeMenu();
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', event => event.preventDefault());
  view.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  function handle(name: string, count: number, run: (...args: any[]) => unknown) {
    ipcMain.handle('connector:' + name, async (event, ...args) => {
      if (event.sender !== view.webContents || event.senderFrame !== view.webContents.mainFrame ||
        event.senderFrame.url !== page || args.length !== count) throw Error('Invalid application request.');
      try { return await run(...args); }
      catch (error) { throw Error(error instanceof ChatError ? error.message : 'Operation failed. Check protected storage and try again.'); }
    });
  }
  handle('state', 0, () => service.state());
  handle('provider', 1, id => service.switchProvider(id));
  handle('configure', 2, (input, edit) => service.configure(input, edit));
  handle('remove-provider', 0, () => service.removeProvider());
  handle('model-add', 2, (id, name) => service.addModel(id, name));
  handle('model-enable', 2, (id, enabled) => service.enableModel(id, enabled));
  handle('save', 1, key => {
    if (typeof key !== 'string') throw new ChatError('Invalid key.');
    return service.changeKey(key);
  });
  handle('remove', 0, () => service.changeKey());
  handle('refresh', 0, () => service.refresh());
  handle('select', 1, id => service.select(id));
  handle('chat', 1, request => service.chat(request, (id, text) => {
    if (!view.isDestroyed() && view.webContents.getURL() === page) view.webContents.send('connector:text', id, text);
  }));
  handle('stop', 1, id => {
    if (!requestId(id)) throw new ChatError('Invalid request ID.');
    service.stop(id);
  });
  view.on('closed', () => { service.close(); window = null; });
  await view.loadURL(page);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.restore(); window?.focus(); });
  app.on('before-quit', () => service?.close());
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(() => { dialog.showErrorBox(app.name, 'Could not open the Connector profile or application window.'); app.quit(); });
}
