// Document file actions: new, open, save, export, close, revert, autosave and recovery.
import { createDocument, type Doc } from '../core/doc';
import type { RGB } from '../core/color';
import { recovery, type RecoveryRecord } from '../io/autosave';
import { importAnimation } from '../io/animimport';
import { exportAseprite, importAseprite } from '../io/asedoc';
import { decodeImage, decodeQOIToCanvas, docFromImage, exportPSD, importPSD, loadMGN, qoiColorspace, saveMGN, sniff, UNREADABLE } from '../io/formats';
import { baseName, extOf, isElectron, platform, stripExt, type OpenedFile } from '../platform';
import { confirmDialog, dialogOpen } from '../ui/dialog';
import { toast } from '../ui/feedback';
import { app } from './app';
import { addRecent, currentSwatches, saveSettings, settings } from './settings';
import { repeatExports } from './reexport';

let untitled = 0;

export const SAVE_FILTERS = [
  { name: 'Maginetic document', extensions: ['mgn'] },
  { name: 'Photoshop document', extensions: ['psd'] },
  { name: 'Aseprite sprite', extensions: ['aseprite', 'ase'] },
];

/** Formats a document saves back to in place (others need Save As, or go through Export). */
const SAVE_KIND: Record<string, 'mgn' | 'psd' | 'aseprite'> = { mgn: 'mgn', psd: 'psd', aseprite: 'aseprite', ase: 'aseprite' };

/** Picture formats, which Save refuses to put a document in (they are exported instead). */
const PICTURE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'qoi', 'apng', 'svg', 'tga', 'ico']);

export function nextUntitled(): string {
  untitled += 1;
  return `Untitled-${untitled}`;
}

export function newDocument(o: { name?: string; width: number; height: number; background: RGB | 'transparent'; ppi?: number }): Doc {
  const doc = createDocument(o.name || nextUntitled(), Math.round(o.width), Math.round(o.height), o.background);
  doc.ppi = o.ppi ?? 72;
  app.addDoc(doc);
  return doc;
}

const samePath = (a: string, b: string) => a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

/** Opens a file that has already been read into memory. */
export async function openFile(f: OpenedFile): Promise<Doc | null> {
  if (f.path) {
    const existing = app.docs.find((d) => d.filePath && samePath(d.filePath, f.path!));
    if (existing) {
      app.setDoc(existing);
      return existing;
    }
  }
  const ext = extOf(f.name);
  const kind = sniff(f.data, ext);
  let doc: Doc;
  try {
    if (kind === 'mgn') doc = await loadMGN(f.data, f.name);
    else if (kind === 'psd') {
      const r = importPSD(f.data, f.name);
      doc = r.doc;
      if (r.warnings.length) toast(r.warnings.join(' '), 'info', 6000);
    } else if (kind === 'aseprite') {
      const r = importAseprite(f.data, f.name);
      doc = r.doc;
      const notes = [...r.warnings];
      if (doc.colorMode === 'indexed' && doc.palette) notes.push(`It is in Indexed Color, with its ${doc.palette.length}-color palette in the Swatches panel.`);
      else if (doc.palette) notes.push(`To paint with its ${doc.palette.length}-color palette, choose Use This File's Palette in the Swatches menu.`);
      if (notes.length) toast(notes.join(' '), 'info', 7000);
    } else if (kind === 'qoi') {
      const q = decodeQOIToCanvas(f.data);
      doc = docFromImage(f.name, q.canvas);
      qoiColorspace.set(doc, q.colorspace);
    } else {
      // an animated GIF or PNG (by its content: a .png can be animated, a .gif can be a still) opens with its frames
      const anim = await importAnimation(f.data, f.name);
      if (anim) {
        doc = anim.doc;
        if (anim.warnings.length) toast(anim.warnings.join(' '), 'info', 7000);
      } else {
        const c = await decodeImage(f.data);
        doc = docFromImage(f.name, c);
      }
    }
  } catch (err) {
    toast(`Could not open "${f.name}": ${(err as Error).message || UNREADABLE}`, 'error', 6000);
    return null;
  }
  doc.name = f.name;
  doc.filePath = f.path;
  app.addDoc(doc);
  if (f.path) addRecent(f.path, f.name);
  return doc;
}

export async function openDialog() {
  const files = await platform.openFiles({ multi: true, title: 'Open' });
  for (const f of files) await openFile(f);
}

export async function openPath(path: string) {
  try {
    const f = await platform.readFile(path);
    return await openFile(f);
  } catch (err) {
    toast(`Could not open ${baseName(path)}: ${(err as Error).message}`, 'error', 5000);
    settings.recent = settings.recent.filter((r) => r.path !== path);
    saveSettings();
    return null;
  }
}

/** Opens image bytes from drag and drop or the clipboard as a new document. */
export async function openBlob(name: string, blob: Blob) {
  return openFile({ name, path: null, data: new Uint8Array(await blob.arrayBuffer()) });
}

/** Saves a document. Returns false when the user cancelled or saving failed. */
export async function saveDoc(doc: Doc, forceDialog = false): Promise<boolean> {
  if (app.doc === doc) app.finishTool();
  // a document keeps the format it was opened from (or last saved as)
  const ext = extOf(doc.filePath ?? doc.name);
  const own = SAVE_KIND[ext];
  const inPlace = !forceDialog && !!doc.filePath && !!own;
  let target: { path: string | null; name: string } | undefined;
  if (inPlace) target = { path: doc.filePath, name: baseName(doc.filePath!) };
  else {
    const base = stripExt(doc.name);
    const first = SAVE_FILTERS.find((f) => own && f.extensions.includes(ext)) ?? SAVE_FILTERS[0];
    target = await platform.pickSavePath({ name: `${base}.${first === SAVE_FILTERS[0] ? 'mgn' : ext}`, filters: [first, ...SAVE_FILTERS.filter((f) => f !== first)], title: 'Save As' });
    if (!target) return false;
  }
  // a picture's name (hero.png) would get a document in it: pictures are written by File › Export
  if (!SAVE_KIND[extOf(target.name)] && PICTURE_EXT.has(extOf(target.name))) {
    toast(`Save keeps the whole document (.mgn, .psd or .aseprite). To write ${target.name} as a picture, use File › Export.`, 'info', 6000);
    return false;
  }
  const format = SAVE_KIND[extOf(target.name)] ?? 'mgn';
  if (format === 'mgn' && extOf(target.name) !== 'mgn') target.name += '.mgn';
  try {
    let bytes: Uint8Array;
    if (format === 'psd') {
      const r = exportPSD(doc);
      bytes = r.bytes;
      if (r.warnings.length) toast(r.warnings.join(' '), 'info', 6000);
    } else if (format === 'aseprite') {
      const r = exportAseprite(doc, { palette: doc.palette ?? currentSwatches(), grid: { w: settings.tileW, h: settings.tileH } });
      bytes = r.bytes;
      if (r.warnings.length) toast(r.warnings.join(' '), 'info', 6000);
    } else {
      const info = await platform.appInfo();
      bytes = await saveMGN(doc, info.version);
    }
    await platform.writeTo(target, bytes);
  } catch (err) {
    toast(`Saving failed: ${(err as Error).message}`, 'error', 6000);
    return false;
  }
  doc.filePath = target.path;
  doc.name = target.name;
  doc.markSaved();
  app.events.emit('docs', undefined);
  if (target.path) addRecent(target.path, target.name);
  void recovery.remove(doc.id);
  // the exports the document repeats on save run now, and the one message says so with the save
  if (!(await repeatExports(doc, target.name))) toast(isElectron ? `Saved ${target.name}` : `Downloaded ${target.name}`, 'ok');
  return true;
}

/** Asks about unsaved changes. Returns true when it is fine to close. */
export async function confirmDiscard(doc: Doc): Promise<boolean> {
  if (!doc.dirty) return true;
  app.setDoc(doc);
  const r = await confirmDialog({
    title: 'Unsaved changes',
    message: `Save the changes to "${doc.name}" before closing?`,
    ok: 'Save',
    extra: "Don't Save",
    cancel: 'Cancel',
    icon: 'warning',
  });
  if (r === 'cancel') return false;
  if (r === 'ok') return saveDoc(doc);
  return true;
}

export async function closeDoc(doc: Doc | null = app.doc): Promise<boolean> {
  if (!doc) return true;
  if (!(await confirmDiscard(doc))) return false;
  app.removeDoc(doc);
  void recovery.remove(doc.id);
  return true;
}

export async function closeAll(): Promise<boolean> {
  for (const d of [...app.docs]) if (!(await closeDoc(d))) return false;
  return true;
}

export async function revertDoc(doc: Doc | null = app.doc) {
  if (!doc) return;
  if (!doc.filePath) {
    toast('This document has not been saved yet.');
    return;
  }
  if (doc.dirty) {
    const r = await confirmDialog({ title: 'Revert', message: `Discard all changes to "${doc.name}" since it was last saved?`, ok: 'Revert', danger: true, icon: 'warning' });
    if (r !== 'ok') return;
  }
  const path = doc.filePath;
  const f = await platform.readFile(path).catch(() => null);
  if (!f) {
    toast('The file could not be read.', 'error');
    return;
  }
  app.removeDoc(doc);
  await openFile(f);
}

// ---------- autosave ----------

const savedVersion = new WeakMap<Doc, number>();
let timer = 0;
let busy = false;

async function autosaveNow() {
  // An open dialog may be previewing a change in the document (Cel Properties, Slices) that Cancel takes back,
  // and nothing is saved again until the next edit: saved now, a crash would bring back a change never made.
  if (busy || dialogOpen()) return;
  busy = true;
  try {
    const info = await platform.appInfo();
    for (const doc of app.docs) {
      // history.index and entries.length stop moving once the history limit trims old steps
      const marker = doc.revision;
      if (!doc.dirty) {
        void recovery.remove(doc.id);
        continue;
      }
      if (savedVersion.get(doc) === marker) continue;
      // never autosave in the middle of a stroke or transform
      if (doc.live) continue;
      const data = await saveMGN(doc, info.version);
      await recovery.put({ id: doc.id, name: doc.name, path: doc.filePath, time: Date.now(), width: doc.width, height: doc.height, data });
      savedVersion.set(doc, marker);
    }
  } catch (err) {
    console.warn('[maginetic] autosave failed', err);
  } finally {
    busy = false;
  }
}

export function startAutosave() {
  window.clearInterval(timer);
  const min = settings.autosaveMinutes;
  if (!min || min <= 0) return;
  timer = window.setInterval(() => {
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(() => void autosaveNow(), { timeout: 5000 });
    else void autosaveNow();
  }, min * 60_000);
}

export async function pendingRecovery(): Promise<RecoveryRecord[]> {
  const open = new Set(app.docs.map((d) => d.id));
  return (await recovery.list()).filter((r) => !open.has(r.id)).sort((a, b) => b.time - a.time);
}

export async function recoverRecord(r: RecoveryRecord) {
  try {
    const doc = await loadMGN(r.data, r.name);
    doc.name = r.name;
    doc.filePath = r.path && extOf(r.path) === 'mgn' ? r.path : null;
    // recovered work is unsaved by definition
    doc.isNew = true;
    doc.history.clear('Recovered');
    doc.markUnsaved();
    app.addDoc(doc);
    // keep the work protected until it is saved or closed: the same snapshot, filed under the reopened document
    await recovery.put({ ...r, id: doc.id });
    savedVersion.set(doc, doc.revision);
    if (r.id !== doc.id) await recovery.remove(r.id);
  } catch (err) {
    toast(`Could not recover "${r.name}": ${(err as Error).message}`, 'error');
  }
}
