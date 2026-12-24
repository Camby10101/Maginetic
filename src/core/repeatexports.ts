// Exports a document repeats each time it is saved ("Export again when saving" in the export dialogs): which export,
// where it wrote and with what settings. They are part of the document (kept in .mgn files); the app runs them after
// each save the user makes (app/reexport.ts). Pure: no DOM.

/** The export dialogs that can repeat on save. */
export type ExportKind = 'sheet' | 'frames' | 'animation' | 'tiled' | 'font' | 'parts' | 'godot';

export interface RememberedExport {
  kind: ExportKind;
  /** The file picked in the save dialog, or the folder picked for an export that writes several files. */
  path: string;
  /** True when `path` is a folder. */
  folder: boolean;
  /** The dialog's settings, as it needs them to export again (each kind reads its own, and checks them). */
  settings: Record<string, unknown>;
}

const KINDS: ExportKind[] = ['sheet', 'frames', 'animation', 'tiled', 'font', 'parts', 'godot'];

/** What each kind of export is called in the list of exports repeated on save. */
export const EXPORT_NAMES: Record<ExportKind, string> = {
  sheet: 'Sprite sheet',
  frames: 'Frames as PNGs',
  animation: 'Animation',
  tiled: 'Tiled map',
  font: 'Bitmap font',
  parts: 'Layers, tags and slices',
  godot: 'Godot TileSet',
};

/** A document keeps this many repeated exports at most. */
export const MAX_REPEATED = 64;

/** A path without slashes at its end, except a root's own ("/", "C:\"). */
const trimSlash = (p: string) => {
  const t = p.replace(/[\\/]+$/, '');
  return !t || /^[a-z]:$/i.test(t) ? p.slice(0, t.length + 1) : t;
};

/** Paths compare without letter case, as the Windows and macOS file systems (and the desktop app's own checks) do. */
export const samePath = (a: string, b: string) => trimSlash(a).toLowerCase() === trimSlash(b).toLowerCase();

/** The last part of a path: "C:\art\hero.png" → "hero.png", "C:\art\out\" → "out". */
export const lastPart = (p: string) => trimSlash(p).split(/[\\/]/).pop() || p;

/** The folder an export writes into: its own path for a folder export, otherwise the folder its file is in. */
export function folderOf(e: Pick<RememberedExport, 'path' | 'folder'>): string {
  const p = trimSlash(e.path);
  if (e.folder) return p;
  const cut = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (cut < 0) return '';
  // the root keeps its slash ("C:\", "/")
  return cut === 0 || /^[a-z]:$/i.test(p.slice(0, cut)) ? p.slice(0, cut + 1) : p.slice(0, cut);
}

/**
 * The list with `e` in it: `e` takes the place of an export of the same kind to the same place (exporting there again
 * with other settings), or goes on the end.
 */
export function rememberExport(list: RememberedExport[], e: RememberedExport): RememberedExport[] {
  const i = list.findIndex((x) => x.kind === e.kind && samePath(x.path, e.path));
  if (i < 0) return [...list, e].slice(-MAX_REPEATED);
  const out = list.slice();
  out[i] = e;
  return out;
}

/** The list without the export of `kind` to `path`. */
export function forgetExport(list: RememberedExport[], kind: ExportKind, path: string): RememberedExport[] {
  return list.filter((x) => !(x.kind === kind && samePath(x.path, path)));
}

/** True when two lists hold the same exports in the same order, with the same settings. */
export const sameExports = (a: RememberedExport[], b: RememberedExport[]) => JSON.stringify(a) === JSON.stringify(b);

/** Exports read back from a document file. Anything malformed is dropped, so a damaged list never stops a file opening. */
export function readExports(raw: unknown): RememberedExport[] {
  if (!Array.isArray(raw)) return [];
  const out: RememberedExport[] = [];
  for (const r of raw.slice(0, MAX_REPEATED)) {
    if (!r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    if (!KINDS.includes(e.kind as ExportKind) || typeof e.path !== 'string' || !e.path.trim() || e.path.length > 4096) continue;
    const s = e.settings && typeof e.settings === 'object' && !Array.isArray(e.settings) ? (e.settings as Record<string, unknown>) : {};
    out.push({ kind: e.kind as ExportKind, path: e.path, folder: e.folder === true, settings: JSON.parse(JSON.stringify(s)) as Record<string, unknown> });
  }
  return out;
}

/**
 * A remembered export's settings, read safely (they come from a file): each key of `defaults` is taken from `raw` when it
 * has the same type, a number when it is finite (and inside `limits`, rounded, for the keys listed there), a string when
 * it is one of `choices` (for the keys listed there); anything else keeps the default. Keys not in `defaults` are left out.
 */
export function settingsFrom<T extends object>(
  raw: Record<string, unknown>,
  defaults: T,
  limits: Partial<Record<keyof T, readonly [number, number]>> = {},
  choices: Partial<Record<keyof T, readonly string[]>> = {},
): T {
  const out = { ...defaults } as Record<string, unknown>;
  for (const [k, d] of Object.entries(defaults)) {
    const v = raw[k];
    if (typeof v !== typeof d || v === null || Array.isArray(v) !== Array.isArray(d)) continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      const lim = limits[k as keyof T];
      out[k] = lim ? Math.max(lim[0], Math.min(lim[1], Math.round(v))) : v;
    } else if (typeof v === 'string') {
      const ok = choices[k as keyof T];
      if (ok && !ok.includes(v)) continue;
      out[k] = v;
    } else if (typeof v !== 'object') out[k] = v;
  }
  return out as T;
}

/** An export in a few words, for messages: the file it writes, or the folder it writes into. */
export function exportLabel(e: RememberedExport): string {
  const name = EXPORT_NAMES[e.kind];
  return e.folder ? `${name[0].toLowerCase()}${name.slice(1)} in ${lastPart(e.path)}` : lastPart(e.path);
}

/** Whether an export's folder is there ('ok'), has gone ('missing'), or may not be written to by the app ('denied'). */
export type FolderState = 'ok' | 'missing' | 'denied';

/** How one repeated export went. */
export interface RepeatOutcome {
  e: RememberedExport;
  /** Exported again. */
  done: boolean;
  /** Why not: its folder has gone, the app may not write there, or the export itself failed (with `detail`). */
  reason?: FolderState | 'failed';
  detail?: string;
}

/** Sorts the list into the exports to run and the ones to skip, from the state of each one's folder. */
export function sortOutExports(list: RememberedExport[], states: FolderState[]): { run: RememberedExport[]; skipped: RepeatOutcome[] } {
  const run: RememberedExport[] = [];
  const skipped: RepeatOutcome[] = [];
  list.forEach((e, i) => {
    const s = states[i] ?? 'denied';
    if (s === 'ok') run.push(e);
    else skipped.push({ e, done: false, reason: s });
  });
  return { run, skipped };
}

/** Why an export was skipped, in words. */
function why(o: RepeatOutcome): string {
  if (o.reason === 'missing') return `its folder ${folderOf(o.e)} no longer exists`;
  if (o.reason === 'denied') return 'Maginetic may no longer write there (export it once more to allow it)';
  return o.detail || 'the export failed';
}

/**
 * The one message after a save that repeated exports: what was saved, what was exported again, and what was skipped
 * and why. `saved` is the document's file name.
 */
export function repeatMessage(saved: string, outcomes: RepeatOutcome[]): string {
  const done = outcomes.filter((o) => o.done).map((o) => exportLabel(o.e));
  const notDone = outcomes.filter((o) => !o.done);
  let text = `Saved ${saved}`;
  text += done.length ? `, and exported again: ${done.join(', ')}.` : '.';
  for (const o of notDone) text += ` Skipped ${exportLabel(o.e)}: ${why(o)}.`;
  return text;
}
