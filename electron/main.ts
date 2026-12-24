// Maginetic: Electron main process.
// Owns the window, native dialogs, file access, clipboard, file associations
// and the in-app uninstall flow. The editor itself lives in the renderer.
import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  screen,
  shell,
} from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BATCH_USAGE, isBatch, parseBatchArgs, type BatchArgs, type BatchJob } from './batchargs';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const DIST = path.join(__dirname, '..', 'dist');
const SUPPORTED_EXT = new Set([
  '.png', '.apng', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif', '.qoi', '.psd', '.mgn', '.aseprite', '.ase',
]);
// Formats the app saves in place, so opening one approves writing back to it.
const SAVES_IN_PLACE = new Set(['.mgn', '.psd', '.aseprite', '.ase']);
// Brush sets travel as .zip files: an open dialog that offers them (Import Brushes) may read them, nothing else.
const BRUSH_ZIP = new Set(['.zip']);
// Keyboard shortcuts travel as .json files: likewise, an open dialog that offers them (Import Shortcuts) may read them.
const KEYMAP_JSON = new Set(['.json']);
// Import Brushes from a folder reads at most this many pictures, this big each and this much in all.
const FOLDER_MAX_FILES = 1000;
const FOLDER_MAX_FILE = 64 * 1024 * 1024;
const FOLDER_MAX_BYTES = 256 * 1024 * 1024;
// What may be written into a folder picked for an export (frames as PNGs and their data files).
const FOLDER_EXT = new Set(['.png', '.json', '.tres', '.tsx', '.tmx', '.txt']);
// Sites the app may open in the user's browser.
const EXTERNAL_OK = /^https:\/\/(github\.com|lospec\.com)\//;
const TITLEBAR_HEIGHT = 30;

// A command-line batch run (--batch, see batchargs.ts): null for a normal launch.
const batchArgs: BatchArgs | null = isBatch(process.argv) ? parseBatchArgs(process.argv, (p) => path.resolve(p)) : null;
// A batch run's own throwaway profile, so it never shares one with a window that is open.
let batchProfile: string | null = null;

// The end-to-end test runs against a throwaway profile.
if (process.env.MAGINETIC_USER_DATA) app.setPath('userData', path.resolve(process.env.MAGINETIC_USER_DATA));
else if (batchArgs) {
  batchProfile = path.join(os.tmpdir(), `maginetic-batch-${process.pid}`);
  app.setPath('userData', batchProfile);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let win: BrowserWindow | null = null;
let allowClose = false;
let closeAckTimer: NodeJS.Timeout | null = null;
let pendingFiles: string[] = batchArgs ? [] : filesFromArgv(process.argv);
// Paths the renderer may write to: ones the user picked in a save dialog or opened.
const writablePaths = new Set<string>();
// Folders picked in a folder dialog: the renderer may write files of FOLDER_EXT straight into them.
const writableDirs = new Set<string>();
// A batch run's output folders, with the extension the files written there may have ({frame}, {tag} and {layer} names).
const batchWrites: { dir: string; ext: string }[] = [];

// ---------- exports repeated on save ----------
// A document can export again each time it is saved ("Export again when saving"), also in a later session, when the
// approvals above are gone. So the approvals such an export needs are kept in a file and loaded at start. Only paths the
// user picked in a save or folder dialog can be kept: the renderer asks, and this checks they were approved.
const KEPT_MAX = 2000;
const keptFile = () => path.join(app.getPath('userData'), 'export-approvals.json');
let kept: { files: string[]; dirs: string[] } = { files: [], dirs: [] };

function loadKeptApprovals() {
  try {
    const raw = JSON.parse(fs.readFileSync(keptFile(), 'utf8')) as { files?: unknown; dirs?: unknown };
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && path.isAbsolute(x)).slice(-KEPT_MAX) : []);
    kept = { files: strings(raw.files), dirs: strings(raw.dirs) };
  } catch {
    kept = { files: [], dirs: [] };
  }
  for (const f of kept.files) writablePaths.add(f.toLowerCase());
  for (const d of kept.dirs) writableDirs.add(d.toLowerCase());
}

function keepApprovals(files: unknown, dirs: unknown) {
  const add = (list: string[], v: unknown, approved: Set<string>) => {
    if (!Array.isArray(v)) return list;
    const next = list.slice();
    for (const p of v) {
      if (typeof p !== 'string' || !p) continue;
      const full = path.resolve(p).toLowerCase();
      if (!approved.has(full)) continue;
      const i = next.indexOf(full);
      if (i >= 0) next.splice(i, 1);
      next.push(full);
    }
    return next.slice(-KEPT_MAX);
  };
  kept = { files: add(kept.files, files, writablePaths), dirs: add(kept.dirs, dirs, writableDirs) };
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(keptFile(), JSON.stringify(kept));
  } catch {
    /* best effort: the export still repeats in this session */
  }
}

/**
 * Whether an export's folder is there ('ok'), has gone ('missing'), or may not be written to ('denied'). Only approved
 * paths are looked up, so the renderer can't use this to find out what is on the disk.
 */
function exportFolderState(t: { path?: unknown; folder?: unknown }): 'ok' | 'missing' | 'denied' {
  if (!t || typeof t.path !== 'string' || !t.path) return 'denied';
  const full = path.resolve(t.path);
  if (!(t.folder === true ? writableDirs : writablePaths).has(full.toLowerCase())) return 'denied';
  try {
    return fs.statSync(t.folder === true ? full : path.dirname(full)).isDirectory() ? 'ok' : 'missing';
  } catch {
    return 'missing';
  }
}

function filesFromArgv(argv: string[]): string[] {
  const out: string[] = [];
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const ext = path.extname(arg).toLowerCase();
    if (!SUPPORTED_EXT.has(ext)) continue;
    const full = path.resolve(arg);
    try {
      if (fs.statSync(full).isFile()) out.push(full);
    } catch {
      /* not a file */
    }
  }
  return out;
}

// ---------- window state ----------
interface WindowState { x?: number; y?: number; width: number; height: number; maximized: boolean }
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState(): WindowState {
  const fallback: WindowState = { width: 1440, height: 900, maximized: true };
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as WindowState;
    if (typeof s.width !== 'number' || typeof s.height !== 'number') return fallback;
    if (s.x !== undefined && s.y !== undefined) {
      const visible = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return s.x! < b.x + b.width - 50 && s.x! + s.width > b.x + 50 && s.y! < b.y + b.height - 50 && s.y! + 30 > b.y;
      });
      if (!visible) { delete s.x; delete s.y; }
    }
    return s;
  } catch {
    return fallback;
  }
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  const maximized = win.isMaximized();
  const b = maximized ? win.getNormalBounds() : win.getBounds();
  const s: WindowState = { x: b.x, y: b.y, width: b.width, height: b.height, maximized };
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(s));
  } catch {
    /* best effort */
  }
}

// ---------- install detection ----------
function uninstallerPath(): string {
  return path.join(path.dirname(app.getPath('exe')), `Uninstall ${app.getName()}.exe`);
}
function isInstalled(): boolean {
  return app.isPackaged && process.platform === 'win32' && fs.existsSync(uninstallerPath());
}

// ---------- window ----------
function createWindow() {
  const state = loadWindowState();
  win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Maginetic',
    backgroundColor: '#16171d',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#30323d', symbolColor: '#d9dbe4', height: TITLEBAR_HEIGHT },
    icon: app.isPackaged ? undefined : path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => {
    if (!win) return;
    if (state.maximized) win.maximize();
    win.show();
  });

  win.on('close', (e) => {
    if (allowClose) {
      saveWindowState();
      return;
    }
    e.preventDefault();
    win?.webContents.send('app:close-request');
    // If the renderer never answers (crashed or hung), close anyway.
    if (closeAckTimer) clearTimeout(closeAckTimer);
    closeAckTimer = setTimeout(() => {
      allowClose = true;
      win?.close();
    }, 4000);
  });
  win.on('closed', () => { win = null; });

  win.webContents.on('render-process-gone', () => { allowClose = true; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (EXTERNAL_OK.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const ok = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('app://');
    if (!ok) e.preventDefault();
  });
  win.webContents.on('before-input-event', (_e, input) => {
    const devtools = input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.alt && input.key.toLowerCase() === 'i'));
    if (devtools) win?.webContents.toggleDevTools();
  });

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadURL('app://maginetic/index.html');
}

// ---------- IPC ----------
type FileFilter = { name: string; extensions: string[] };
interface OpenedFile { path: string; name: string; data: Uint8Array }

function readForRenderer(p: string, also?: Set<string>): OpenedFile {
  const full = path.resolve(p);
  const ext = path.extname(full).toLowerCase();
  if (!SUPPORTED_EXT.has(ext) && !also?.has(ext)) throw new Error(`Unsupported file type: ${ext}`);
  const data = fs.readFileSync(full);
  if (SAVES_IN_PLACE.has(ext)) writablePaths.add(full.toLowerCase());
  return { path: full, name: path.basename(full), data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

function registerIpc() {
  loadKeptApprovals();
  ipcMain.handle('dialog:openFiles', async (_e, opts: { multi?: boolean; filters?: FileFilter[]; title?: string }) => {
    if (!win) return [];
    const res = await dialog.showOpenDialog(win, {
      title: opts?.title ?? 'Open',
      properties: opts?.multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: opts?.filters,
    });
    if (res.canceled) return [];
    let also = opts?.filters?.some((f) => f.extensions?.includes('zip')) ? BRUSH_ZIP : undefined;
    if (opts?.filters?.some((f) => f.extensions?.includes('json'))) also = new Set([...(also ?? []), ...KEYMAP_JSON]);
    const files: OpenedFile[] = [];
    for (const p of res.filePaths) {
      try { files.push(readForRenderer(p, also)); } catch { /* skip unreadable */ }
    }
    return files;
  });

  // Import Brushes from a folder: the pictures in it and in the folders inside it (one level down; each of those
  // folders makes a set of its own, as in Pixelorama). Nothing here is approved for writing.
  ipcMain.handle('dialog:openFolderImages', async (_e, opts: { title?: string }) => {
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, { title: opts?.title ?? 'Choose a Folder', properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    const dir = path.resolve(res.filePaths[0]);
    const files: (OpenedFile & { folder: string | null })[] = [];
    let bytes = 0;
    let more = false;
    const byName = (a: fs.Dirent, b: fs.Dirent) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    const read = async (d: string, folder: string | null) => {
      const entries = (await fs.promises.readdir(d, { withFileTypes: true })).sort(byName);
      const inner: fs.Dirent[] = [];
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        if (e.isDirectory()) inner.push(e);
        if (!e.isFile() || !SUPPORTED_EXT.has(path.extname(e.name).toLowerCase())) continue;
        const p = path.join(d, e.name);
        const size = (await fs.promises.stat(p)).size;
        if (size > FOLDER_MAX_FILE) continue;
        if (files.length >= FOLDER_MAX_FILES || bytes + size > FOLDER_MAX_BYTES) {
          more = true;
          return inner;
        }
        const data = await fs.promises.readFile(p);
        bytes += data.byteLength;
        files.push({ path: p, name: e.name, folder, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) });
      }
      return inner;
    };
    try {
      const inner = await read(dir, null);
      for (const e of inner) if (!more) await read(path.join(dir, e.name), e.name);
    } catch (err) {
      throw new Error(`The folder could not be read: ${(err as Error).message}`);
    }
    return { name: path.basename(dir), files, more };
  });

  ipcMain.handle('fs:readFile', async (_e, p: string) => readForRenderer(p));

  ipcMain.handle('dialog:save', async (_e, opts: { defaultPath?: string; filters?: FileFilter[]; title?: string; companions?: string[] }) => {
    if (!win) return null;
    const res = await dialog.showSaveDialog(win, {
      title: opts?.title ?? 'Save',
      defaultPath: opts?.defaultPath,
      filters: opts?.filters,
    });
    if (res.canceled || !res.filePath) return null;
    let file = res.filePath;
    // A name typed without an extension gets the first filter's one, so the file and its name agree.
    const ext = opts?.filters?.[0]?.extensions?.[0];
    if (!path.extname(file) && ext && ext !== '*') file += `.${ext}`;
    writablePaths.add(path.resolve(file).toLowerCase());
    // files that belong with the chosen one (a sprite sheet's frame data): same folder and name,
    // another extension ("json"), or a suffix and extension ("-tiles.png")
    for (const c of opts?.companions ?? []) {
      const parsed = path.parse(path.resolve(file));
      if (/^[a-z0-9]{1,8}$/i.test(c)) writablePaths.add(path.join(parsed.dir, `${parsed.name}.${c}`).toLowerCase());
      else if (/^[-_a-z0-9]{1,16}\.[a-z0-9]{1,8}$/i.test(c)) writablePaths.add(path.join(parsed.dir, `${parsed.name}${c}`).toLowerCase());
    }
    return file;
  });

  ipcMain.handle('dialog:pickFolder', async (_e, opts: { title?: string; defaultPath?: string }) => {
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: opts?.title ?? 'Choose a Folder',
      defaultPath: opts?.defaultPath,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const dir = path.resolve(res.filePaths[0]);
    await fs.promises.mkdir(dir, { recursive: true });
    writableDirs.add(dir.toLowerCase());
    return dir;
  });

  // Palettes from lospec.com by their slug (the last part of a palette's address there).
  ipcMain.handle('net:lospec', async (_e, slug: string) => {
    if (typeof slug !== 'string' || !/^[a-z0-9-]{1,80}$/.test(slug)) throw new Error('That is not a Lospec palette name.');
    const res = await net.fetch(`https://lospec.com/palette-list/${slug}.json`, { headers: { Accept: 'application/json' } });
    if (res.status === 404) throw new Error(`Lospec has no palette called "${slug}".`);
    if (!res.ok) throw new Error(`Lospec answered ${res.status}.`);
    const text = await res.text();
    if (text.length > 200_000) throw new Error('The answer from Lospec was too large.');
    const data = JSON.parse(text) as { name?: unknown; author?: unknown; colors?: unknown };
    const colors = Array.isArray(data.colors) ? data.colors.filter((c): c is string => typeof c === 'string' && /^[0-9a-f]{6}$/i.test(c)).slice(0, 256) : [];
    if (!colors.length) throw new Error('That palette has no colors.');
    return { name: typeof data.name === 'string' ? data.name.slice(0, 80) : slug, author: typeof data.author === 'string' ? data.author.slice(0, 80) : '', colors };
  });

  /** Files that are documents, for the recent list: what File › Save writes, not exports. */
  const RECENT_EXT = new Set(['.mgn', '.psd', '.aseprite', '.ase']);
  ipcMain.handle('fs:writeFile', async (_e, p: string, data: Uint8Array) => {
    const full = path.resolve(p);
    const inPickedDir = writableDirs.has(path.dirname(full).toLowerCase()) && FOLDER_EXT.has(path.extname(full).toLowerCase());
    const dir = path.dirname(full).toLowerCase();
    const ext = path.extname(full).toLowerCase();
    const forBatch = batchWrites.some((w) => w.dir === dir && w.ext === ext);
    if (!writablePaths.has(full.toLowerCase()) && !inPickedDir && !forBatch) throw new Error('Writing to this path was not approved by a save dialog.');
    const tmp = `${full}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, full);
    // only documents go in the recent list (Windows' jump list): not every exported frame, which also slowed exports
    if (!batchArgs && RECENT_EXT.has(path.extname(full).toLowerCase())) app.addRecentDocument(full);
    return true;
  });

  ipcMain.handle('fs:keepApprovals', async (_e, files: unknown, dirs: unknown) => {
    keepApprovals(files, dirs);
    return true;
  });

  ipcMain.handle('fs:exportFolders', async (_e, targets: unknown) => (Array.isArray(targets) ? targets.slice(0, 256).map(exportFolderState) : []));

  ipcMain.handle('clipboard:readImage', async () => {
    for (const it of await clipboard.read()) {
      const type = it.types.includes('image/png') ? 'image/png' : it.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = (await it.getType(type)) as Blob;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (type === 'image/png') return bytes;
      // other image types (BMP from older programs): convert to PNG
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) continue;
      const png = img.toPNG();
      return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
    }
    return null;
  });

  ipcMain.handle('clipboard:writeImage', async (_e, png: Uint8Array) => {
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(png)], { type: 'image/png' }) })]);
    return true;
  });

  // text, for colour codes (#1a2b3c)
  ipcMain.handle('clipboard:readText', async () => (await clipboard.readText()).slice(0, 100_000));

  ipcMain.handle('clipboard:writeText', async (_e, text: string) => {
    await clipboard.writeText(String(text).slice(0, 10_000));
    return true;
  });

  ipcMain.handle('app:info', async () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    installed: isInstalled(),
    platform: process.platform,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  }));

  ipcMain.handle('app:pending-files', async () => {
    const files = pendingFiles;
    pendingFiles = [];
    return files;
  });

  ipcMain.handle('app:uninstall', async (_e, opts: { removeData?: boolean }) => {
    if (!isInstalled()) return { ok: false, reason: 'not-installed' };
    try {
      // The NSIS uninstaller deletes %APPDATA%\Maginetic itself when given this flag.
      const args = opts?.removeData ? ['--delete-app-data'] : [];
      const child = spawn(uninstallerPath(), args, { detached: true, stdio: 'ignore' });
      child.unref();
    } catch (err) {
      return { ok: false, reason: String(err) };
    }
    allowClose = true;
    setTimeout(() => app.quit(), 150);
    return { ok: true };
  });

  ipcMain.on('app:close-ack', () => {
    if (closeAckTimer) { clearTimeout(closeAckTimer); closeAckTimer = null; }
  });
  ipcMain.on('app:close-confirmed', () => {
    if (closeAckTimer) { clearTimeout(closeAckTimer); closeAckTimer = null; }
    allowClose = true;
    win?.close();
  });

  ipcMain.on('win:titlebar', (_e, opts: { color: string; symbolColor: string }) => {
    try { win?.setTitleBarOverlay({ color: opts.color, symbolColor: opts.symbolColor, height: TITLEBAR_HEIGHT }); } catch { /* not supported */ }
  });
  ipcMain.on('win:title', (_e, title: string) => { win?.setTitle(String(title).slice(0, 200)); });
  ipcMain.on('shell:showItemInFolder', (_e, p: string) => { if (typeof p === 'string') shell.showItemInFolder(path.resolve(p)); });
  ipcMain.on('shell:openExternal', (_e, url: string) => {
    if (typeof url === 'string' && EXTERNAL_OK.test(url)) void shell.openExternal(url);
  });
}

// ---------- batch mode ----------
/** Serves the built app to the window (app://maginetic/…). */
function serveApp() {
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const filePath = path.normalize(path.join(DIST, rel));
    if (!filePath.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

let batchEnded = false;

/** Ends a batch run with `code`, once what was printed has gone out (or after 2 s, when there is nowhere it can go). */
function endBatch(code: number) {
  if (batchEnded) return;
  batchEnded = true;
  let exited = false;
  const exit = () => {
    if (exited) return;
    exited = true;
    if (batchProfile) {
      try {
        fs.rmSync(batchProfile, { recursive: true, force: true, maxRetries: 2 });
      } catch {
        /* files the browser still holds: the next batch run removes them */
      }
    }
    app.exit(code);
  };
  let left = 2;
  const done = () => {
    if (--left <= 0) exit();
  };
  setTimeout(exit, 2000);
  for (const stream of [process.stdout, process.stderr]) {
    try {
      stream.write('', done);
    } catch {
      done();
    }
  }
}

/**
 * Removes the profiles earlier batch runs left behind: the browser still holds some of a profile's files as a run ends,
 * so a run can't always remove its own. Profiles of runs still going are left alone.
 */
function removeOldBatchProfiles() {
  let names: string[] = [];
  try {
    names = fs.readdirSync(os.tmpdir());
  } catch {
    return;
  }
  for (const name of names) {
    const m = /^maginetic-batch-(\d+)$/.exec(name);
    if (!m || Number(m[1]) === process.pid) continue;
    try {
      process.kill(Number(m[1]), 0);
      continue;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') continue;
    }
    try {
      fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
    } catch {
      /* try again next time */
    }
  }
}

/** Says what went wrong on stderr and ends the batch run with `code`. */
function failBatch(message: string, code = 1) {
  process.stderr.write(`Maginetic: ${message}\n`);
  endBatch(code);
}

/**
 * A batch run (Maginetic --batch <file> [options]): no window shows, the single-instance lock is left alone (a window
 * that is open keeps running and isn't sent the file), and the hidden window runs the job, printing a line per file it
 * writes, then quits with exit code 0, or 1 when something failed.
 */
function startBatch(args: Exclude<BatchArgs, { batch: false }>) {
  if ('help' in args) {
    process.stdout.write(`${BATCH_USAGE}\n`);
    endBatch(0);
    return;
  }
  if ('error' in args) {
    failBatch(`${args.error}\nRun Maginetic --batch --help to see the options.`, 2);
    return;
  }
  const job: BatchJob = args.job;
  let isFile = false;
  try {
    isFile = fs.statSync(job.input).isFile();
  } catch {
    /* missing */
  }
  if (!isFile) return failBatch(`Can't find the file ${job.input}`);
  if (!SUPPORTED_EXT.has(path.extname(job.input).toLowerCase())) return failBatch(`Can't open ${path.extname(job.input) || 'files without an extension'}: ${job.input}`, 2);
  // the outputs named on the command line count as approved, and their folders are made
  for (const out of [job.saveAs, job.sheet, job.data]) {
    if (!out) continue;
    const dir = path.dirname(out);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      return failBatch(`Can't make the folder ${dir}: ${(err as Error).message}`);
    }
    writablePaths.add(out.toLowerCase());
    batchWrites.push({ dir: dir.toLowerCase(), ext: path.extname(out).toLowerCase() });
  }
  app.on('window-all-closed', () => failBatch('The batch window closed before it finished.'));
  if (batchProfile) removeOldBatchProfiles();
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    serveApp();
    registerIpc();
    ipcMain.handle('app:batch-job', async () => job);
    ipcMain.on('batch:print', (_e, line: unknown, error: unknown) => {
      (error === true ? process.stderr : process.stdout).write(`${String(line)}\n`);
    });
    ipcMain.on('batch:done', (_e, code: unknown) => endBatch(typeof code === 'number' && Number.isInteger(code) ? code : 1));
    win = new BrowserWindow({
      show: false,
      width: 1024,
      height: 768,
      title: 'Maginetic',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false },
    });
    win.webContents.on('render-process-gone', () => failBatch('The batch run stopped unexpectedly.'));
    win.webContents.on('did-fail-load', (_e, _code, desc) => failBatch(`The app could not load: ${desc}`));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // a job that never finishes (a hang) ends after 10 minutes
    setTimeout(() => failBatch('The batch run took too long and was stopped.'), 10 * 60_000).unref();
    void win.loadURL(DEV_URL ? `${DEV_URL}?batch=1` : 'app://maginetic/index.html?batch=1');
  });
}

// ---------- startup ----------
if (batchArgs) {
  if (batchArgs.batch) startBatch(batchArgs);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const files = filesFromArgv(argv);
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    if (files.length) win.webContents.send('app:open-files', files);
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    serveApp();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
