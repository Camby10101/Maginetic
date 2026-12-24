// Platform layer: the Electron bridge when running as the desktop app,
// browser fallbacks (file input, downloads, async clipboard) otherwise.
import type { BatchJob } from '../electron/batchargs';

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  path: string | null;
  data: Uint8Array;
}

/** A picture read from a folder for Import Brushes, with the folder inside it that it was in (null: the folder itself). */
export interface FolderFile extends OpenedFile {
  folder: string | null;
}

/** A folder's pictures for Import Brushes; `more` when there were more than could be read at once. */
export interface FolderImages {
  name: string;
  files: FolderFile[];
  more: boolean;
}

export interface AppInfo {
  version: string;
  isPackaged: boolean;
  installed: boolean;
  platform: string;
  electron?: string;
  chrome?: string;
}

export interface LospecPalette {
  name: string;
  author: string;
  /** rrggbb, without '#'. */
  colors: string[];
}

interface Bridge {
  openFiles(o: { multi?: boolean; filters?: FileFilter[]; title?: string }): Promise<OpenedFile[]>;
  readFile(path: string): Promise<OpenedFile>;
  saveDialog(o: { defaultPath?: string; filters?: FileFilter[]; title?: string; companions?: string[] }): Promise<string | null>;
  writeFile(path: string, data: Uint8Array): Promise<boolean>;
  pickFolder(o: { title?: string; defaultPath?: string }): Promise<string | null>;
  keepApprovals(files: string[], dirs: string[]): Promise<boolean>;
  exportFolders(targets: { path: string; folder: boolean }[]): Promise<('ok' | 'missing' | 'denied')[]>;
  openFolderImages(o: { title?: string }): Promise<FolderImages | null>;
  lospecPalette(slug: string): Promise<LospecPalette>;
  clipboardReadImage(): Promise<Uint8Array | null>;
  clipboardWriteImage(png: Uint8Array): Promise<boolean>;
  clipboardReadText(): Promise<string>;
  clipboardWriteText(text: string): Promise<boolean>;
  appInfo(): Promise<AppInfo>;
  pendingFiles(): Promise<string[]>;
  batchJob(): Promise<BatchJob>;
  batchPrint(line: string, error: boolean): void;
  batchDone(code: number): void;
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

/** True in the hidden window of a command-line batch run (Maginetic --batch, see app/batch.ts). */
export const isBatchRun = isElectron && new URLSearchParams(location.search).has('batch');

/** A command-line batch run's job, its output lines and its end. Desktop app only. */
export const batch = {
  job: (): Promise<BatchJob> => bridge!.batchJob(),
  print: (line: string, error = false) => bridge?.batchPrint(line, error),
  done: (code: number) => bridge?.batchDone(code),
};

// .apng is an animated PNG under its own name (most are plain .png)
const IMAGE_EXT = ['png', 'apng', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif', 'qoi', 'psd', 'mgn', 'aseprite', 'ase'];

export const OPEN_FILTERS: FileFilter[] = [
  { name: 'All supported', extensions: IMAGE_EXT },
  { name: 'Maginetic document', extensions: ['mgn'] },
  { name: 'Photoshop', extensions: ['psd'] },
  { name: 'Aseprite', extensions: ['aseprite', 'ase'] },
  { name: 'Images', extensions: ['png', 'apng', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif', 'qoi'] },
];

/** The plain image types (placing images as layers, importing sheets). */
export const IMAGE_FILTER = OPEN_FILTERS[4];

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

/** The browser's folder picker: the pictures in a folder and in the folders inside it, one level down. */
function pickFolderInBrowser(exts: string[]): Promise<FolderImages | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    input.addEventListener('change', async () => {
      settled = true;
      const all = [...(input.files ?? [])];
      input.remove();
      const files: FolderFile[] = [];
      let name = '';
      for (const f of all) {
        const parts = (f.webkitRelativePath || f.name).split('/');
        name ||= parts.length > 1 ? parts[0] : '';
        if (parts.length > 3 || !exts.includes(extOf(f.name))) continue;
        files.push({ name: f.name, path: null, folder: parts.length === 3 ? parts[1] : null, data: new Uint8Array(await f.arrayBuffer()) });
      }
      resolve({ name: name || 'Brushes', files, more: false });
    });
    input.addEventListener('cancel', () => {
      if (!settled) resolve(null);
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

  /**
   * The file next to a picked one with the same name and another extension (`ext` = "json"), or a suffix and
   * extension (`ext` = "-tiles.png"). Allowed when pickSavePath listed it in its companions.
   */
  companion(t: { path: string | null; name: string }, ext: string): { path: string | null; name: string } {
    const tail = ext.includes('.') ? ext : `.${ext}`;
    const swap = (s: string) => s.replace(/\.[^./\\]*$/, '') + tail;
    return { path: t.path ? swap(t.path) : null, name: swap(t.name) };
  },

  /**
   * Asks for a folder to export several files into (desktop app). Returns null when cancelled. In the browser there is no
   * folder: it returns '' and the caller downloads one ZIP instead.
   */
  async pickFolder(o: { title?: string } = {}): Promise<string | null> {
    if (bridge) return bridge.pickFolder({ title: o.title });
    return '';
  },

  /**
   * Keeps the approval to write these files and folders (picked in a dialog this session) for later sessions, so an export
   * repeated on save can write there again after a restart. Desktop app only.
   */
  async keepWriteApprovals(files: string[], dirs: string[]): Promise<void> {
    if (bridge) await bridge.keepApprovals(files, dirs);
  },

  /**
   * Whether each export's folder is there ('ok'), has gone ('missing') or may not be written to ('denied'): a file's
   * folder, or a folder itself when `folder` is set. Nothing is created. The browser writes nowhere by path.
   */
  async exportFolders(targets: { path: string; folder: boolean }[]): Promise<('ok' | 'missing' | 'denied')[]> {
    if (!bridge) return targets.map(() => 'denied');
    return bridge.exportFolders(targets);
  },

  /** Asks for a folder and reads the pictures in it, and in the folders inside it (Import Brushes). Null when cancelled. */
  async openFolderImages(o: { title?: string } = {}): Promise<FolderImages | null> {
    if (bridge) return bridge.openFolderImages({ title: o.title });
    return pickFolderInBrowser(IMAGE_EXT);
  },

  /** Writes a file straight into a folder from pickFolder. */
  async writeInFolder(dir: string, name: string, data: Uint8Array): Promise<string> {
    if (!bridge || !dir) throw new Error('Writing into a folder needs the desktop app.');
    const sep = dir.includes('\\') ? '\\' : '/';
    const path = `${dir.replace(/[\\/]+$/, '')}${sep}${name}`;
    await bridge.writeFile(path, data);
    return path;
  },

  /** A palette from lospec.com by its slug. The desktop app fetches it itself; the browser tries directly. */
  async lospecPalette(slug: string): Promise<LospecPalette> {
    if (bridge) return bridge.lospecPalette(slug);
    let res: Response;
    try {
      res = await fetch(`https://lospec.com/palette-list/${encodeURIComponent(slug)}.json`);
    } catch {
      // in a browser a missing palette fails like a lost connection (lospec.com's "not found" page can't be read here)
      throw new Error(`No palette "${slug}" came back from lospec.com. Check the name and the connection, or download the palette as .hex and use Import Palette.`);
    }
    if (res.status === 404) throw new Error(`Lospec has no palette called "${slug}".`);
    if (!res.ok) throw new Error(`Lospec answered ${res.status}.`);
    const data = (await res.json()) as { name?: string; author?: string; colors?: string[] };
    const colors = (data.colors ?? []).filter((c) => /^[0-9a-f]{6}$/i.test(c)).slice(0, 256);
    if (!colors.length) throw new Error('That palette has no colors.');
    return { name: data.name ?? slug, author: data.author ?? '', colors };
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

  /** The clipboard's text ('' when it holds none or can't be read). */
  async clipboardReadText(): Promise<string> {
    try {
      return bridge ? await bridge.clipboardReadText() : await navigator.clipboard.readText();
    } catch {
      return '';
    }
  },

  /** Puts text on the clipboard; false when that wasn't allowed. */
  async clipboardWriteText(text: string): Promise<boolean> {
    try {
      if (bridge) return await bridge.clipboardWriteText(text);
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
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
