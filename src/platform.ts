// Platform layer: the Electron bridge when running as the desktop app,
// browser fallbacks (file input, downloads, async clipboard) otherwise.

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  path: string | null;
  data: Uint8Array;
}

export interface AppInfo {
  version: string;
  isPackaged: boolean;
  installed: boolean;
  platform: string;
  electron?: string;
  chrome?: string;
}

interface Bridge {
  openFiles(o: { multi?: boolean; filters?: FileFilter[]; title?: string }): Promise<OpenedFile[]>;
  readFile(path: string): Promise<OpenedFile>;
  saveDialog(o: { defaultPath?: string; filters?: FileFilter[]; title?: string; companions?: string[] }): Promise<string | null>;
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  clipboardReadImage(): Promise<Uint8Array | null>;
  clipboardWriteImage(png: Uint8Array): Promise<boolean>;
  appInfo(): Promise<AppInfo>;
  pendingFiles(): Promise<string[]>;
  uninstall(o: { removeData: boolean }): Promise<{ ok: boolean; reason?: string }>;
  onOpenFiles(cb: (paths: string[]) => void): void;
  onCloseRequest(cb: () => void): void;
  confirmClose(): void;
  setTitleBarColors(color: string, symbolColor: string): void;
  setTitle(title: string): void;
  showItemInFolder(path: string): void;
  openExternal(url: string): void;
  setZoomFactor(f: number): void;
  getZoomFactor(): number;
  pathForFile(file: File): string;
}

declare global {
  interface Window {
    maginetic?: Bridge;
  }
}

const bridge: Bridge | undefined = window.maginetic;

export const isElectron = !!bridge;

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif', 'psd', 'mgn'];

export const OPEN_FILTERS: FileFilter[] = [
  { name: 'All supported', extensions: IMAGE_EXT },
  { name: 'Maginetic document', extensions: ['mgn'] },
  { name: 'Photoshop', extensions: ['psd'] },
  { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif'] },
];

function pickInBrowser(multi: boolean, accept: string): Promise<OpenedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multi;
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    input.addEventListener('change', async () => {
      settled = true;
      const files = [...(input.files ?? [])];
      input.remove();
      resolve(await Promise.all(files.map(async (f) => ({ name: f.name, path: null, data: new Uint8Array(await f.arrayBuffer()) }))));
    });
    // A cancelled picker fires 'cancel' in recent Chromium.
    input.addEventListener('cancel', () => {
      if (!settled) resolve([]);
      input.remove();
    });
    input.click();
  });
}

function download(data: Uint8Array, name: string) {
  const blob = new Blob([data as BlobPart]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const platform = {
  async openFiles(o: { multi?: boolean; filters?: FileFilter[]; title?: string } = {}): Promise<OpenedFile[]> {
    if (bridge) return bridge.openFiles({ multi: o.multi, filters: o.filters ?? OPEN_FILTERS, title: o.title });
    const exts = (o.filters ?? OPEN_FILTERS).flatMap((f) => f.extensions);
    return pickInBrowser(!!o.multi, exts.map((e) => `.${e}`).join(','));
  },

  async readFile(path: string): Promise<OpenedFile> {
    if (!bridge) throw new Error('Opening files by path needs the desktop app.');
    return bridge.readFile(path);
  },

  /**
   * Writes a file. With a known path (and no dialog requested) it saves in place;
   * otherwise asks where to save. Returns the path written (null in the browser), or undefined if cancelled.
   */
  async saveFile(
    data: Uint8Array,
    o: { name: string; filters: FileFilter[]; path?: string | null; dialog?: boolean; title?: string },
  ): Promise<{ path: string | null; name: string } | undefined> {
    if (bridge) {
      let path = o.path ?? null;
      if (!path || o.dialog) {
        path = await bridge.saveDialog({ defaultPath: path ?? o.name, filters: o.filters, title: o.title });
        if (!path) return undefined;
      }
      await bridge.writeFile(path, data);
      return { path, name: path.split(/[\\/]/).pop() ?? o.name };
    }
    download(data, o.name);
    return { path: null, name: o.name };
  },

  /**
   * Asks where to save (desktop app). In the browser the file is downloaded under `name`.
   * `companions` are extensions of files written next to it under the same name (see companion).
   */
  async pickSavePath(o: { name: string; filters: FileFilter[]; title?: string; companions?: string[] }): Promise<{ path: string | null; name: string } | undefined> {
    if (bridge) {
      const p = await bridge.saveDialog({ defaultPath: o.name, filters: o.filters, title: o.title, companions: o.companions });
      return p ? { path: p, name: baseName(p) } : undefined;
    }
    return { path: null, name: o.name };
  },

  /** The file next to a picked one with the same name and extension `ext` (allowed by pickSavePath's companions). */
  companion(t: { path: string | null; name: string }, ext: string): { path: string | null; name: string } {
    const swap = (s: string) => s.replace(/\.[^./\\]*$/, '') + `.${ext}`;
    return { path: t.path ? swap(t.path) : null, name: swap(t.name) };
  },

  /** Writes to a path chosen by pickSavePath (or an opened .mgn/.psd file); downloads in the browser. */
  async writeTo(t: { path: string | null; name: string }, data: Uint8Array): Promise<void> {
    if (bridge && t.path) {
      await bridge.writeFile(t.path, data);
      return;
    }
    download(data, t.name);
  },

  async clipboardReadImage(): Promise<Blob | null> {
    if (bridge) {
      const png = await bridge.clipboardReadImage();
      return png ? new Blob([png as BlobPart], { type: 'image/png' }) : null;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) return await it.getType(type);
      }
    } catch {
      /* permission denied or empty */
    }
    return null;
  },

  async clipboardWriteImage(png: Blob): Promise<void> {
    if (bridge) {
      await bridge.clipboardWriteImage(new Uint8Array(await png.arrayBuffer()));
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    } catch {
      /* not allowed; the internal clipboard still works */
    }
  },

  async appInfo(): Promise<AppInfo> {
    if (bridge) return bridge.appInfo();
    return { version: __APP_VERSION__, isPackaged: false, installed: false, platform: 'browser' };
  },

  async pendingFiles(): Promise<string[]> {
    return bridge ? bridge.pendingFiles() : [];
  },

  uninstall(removeData: boolean) {
    return bridge ? bridge.uninstall({ removeData }) : Promise.resolve({ ok: false, reason: 'not-installed' });
  },

  onOpenFiles(cb: (paths: string[]) => void) {
    bridge?.onOpenFiles(cb);
  },

  /** Registers the close handler; the app must call confirmClose() to really close. */
  onCloseRequest(cb: () => void) {
    if (bridge) bridge.onCloseRequest(cb);
  },

  confirmClose() {
    bridge?.confirmClose();
  },

  setTitleBarColors(color: string, symbol: string) {
    bridge?.setTitleBarColors(color, symbol);
  },

  setTitle(t: string) {
    if (bridge) bridge.setTitle(t);
    else document.title = t;
  },

  showItemInFolder(path: string) {
    bridge?.showItemInFolder(path);
  },

  openExternal(url: string) {
    if (bridge) bridge.openExternal(url);
    else window.open(url, '_blank', 'noopener');
  },

  setZoom(f: number) {
    if (bridge) bridge.setZoomFactor(f);
    else (document.documentElement.style as unknown as Record<string, string>).zoom = String(f);
  },

  /** The path of a dropped file in the desktop app (null in the browser). */
  pathForFile(file: File): string | null {
    return bridge ? bridge.pathForFile(file) || null : null;
  },

  getZoom(): number {
    if (bridge) return bridge.getZoomFactor();
    return parseFloat((document.documentElement.style as unknown as Record<string, string>).zoom || '1') || 1;
  },
};

export function baseName(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

export function extOf(name: string) {
  const m = /\.([^.\\/]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

export function stripExt(name: string) {
  return name.replace(/\.[^.\\/]+$/, '');
}
