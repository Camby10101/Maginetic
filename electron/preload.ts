// Maginetic: preload bridge. Exposes a small, explicit API to the renderer.
import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';

type FileFilter = { name: string; extensions: string[] };

const api = {
  openFiles: (opts: { multi?: boolean; filters?: FileFilter[]; title?: string }) =>
    ipcRenderer.invoke('dialog:openFiles', opts),
  readFile: (path: string) => ipcRenderer.invoke('fs:readFile', path),
  saveDialog: (opts: { defaultPath?: string; filters?: FileFilter[]; title?: string; companions?: string[] }) =>
    ipcRenderer.invoke('dialog:save', opts),
  writeFile: (path: string, data: Uint8Array) => ipcRenderer.invoke('fs:writeFile', path, data),
  pickFolder: (opts: { title?: string; defaultPath?: string }) => ipcRenderer.invoke('dialog:pickFolder', opts),
  /** Keeps the approvals to write these files and folders for later sessions (exports repeated on save). */
  keepApprovals: (files: string[], dirs: string[]) => ipcRenderer.invoke('fs:keepApprovals', files, dirs),
  /** Whether each export's folder is there and may be written to: 'ok', 'missing' or 'denied'. */
  exportFolders: (targets: { path: string; folder: boolean }[]) => ipcRenderer.invoke('fs:exportFolders', targets),
  openFolderImages: (opts: { title?: string }) => ipcRenderer.invoke('dialog:openFolderImages', opts),
  lospecPalette: (slug: string) => ipcRenderer.invoke('net:lospec', slug),
  clipboardReadImage: () => ipcRenderer.invoke('clipboard:readImage'),
  clipboardWriteImage: (png: Uint8Array) => ipcRenderer.invoke('clipboard:writeImage', png),
  clipboardReadText: () => ipcRenderer.invoke('clipboard:readText'),
  clipboardWriteText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),
  appInfo: () => ipcRenderer.invoke('app:info'),
  pendingFiles: () => ipcRenderer.invoke('app:pending-files'),
  uninstall: (opts: { removeData: boolean }) => ipcRenderer.invoke('app:uninstall', opts),
  onOpenFiles: (cb: (paths: string[]) => void) => {
    ipcRenderer.on('app:open-files', (_e, paths: string[]) => cb(paths));
  },
  onCloseRequest: (cb: () => void) => {
    ipcRenderer.on('app:close-request', () => {
      ipcRenderer.send('app:close-ack');
      cb();
    });
  },
  confirmClose: () => ipcRenderer.send('app:close-confirmed'),
  setTitleBarColors: (color: string, symbolColor: string) => ipcRenderer.send('win:titlebar', { color, symbolColor }),
  setTitle: (title: string) => ipcRenderer.send('win:title', title),
  showItemInFolder: (path: string) => ipcRenderer.send('shell:showItemInFolder', path),
  openExternal: (url: string) => ipcRenderer.send('shell:openExternal', url),
  setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),
  getZoomFactor: () => webFrame.getZoomFactor(),
  /** Real path of a dropped file ('' when it has none). */
  pathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
};

contextBridge.exposeInMainWorld('maginetic', api);

export type MagineticBridge = typeof api;
