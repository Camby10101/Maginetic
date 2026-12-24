// Exports repeated on save. An export dialog with "Export again when saving" checked remembers the export in the
// document (doc.exports, kept in .mgn files); after each save the user makes, saveDoc runs them again here and says so
// in one message. Each kind of export registers how it runs again (the dialogs do, as they load), so this file needs
// none of them. Desktop app only: the browser can't write a file again by its path.
import type { Doc } from '../core/doc';
import {
  forgetExport,
  rememberExport,
  repeatMessage,
  sameExports,
  sortOutExports,
  type ExportKind,
  type RememberedExport,
  type RepeatOutcome,
} from '../core/repeatexports';
import { isElectron, platform } from '../platform';
import { toast } from '../ui/feedback';

/** Runs a remembered export again for `d`; throws an Error whose message says why it couldn't (for the message after saving). */
export type ExportRunner = (d: Doc, e: RememberedExport) => Promise<void>;

const runners = new Map<ExportKind, ExportRunner>();

/** How an export of `kind` runs again on save. */
export function registerExportRunner(kind: ExportKind, run: ExportRunner) {
  runners.set(kind, run);
}

/** True where exports can repeat on save: the desktop app, which writes files by their path. */
export const canRepeatExports = isElectron;

/** Replaces the document's list of repeated exports as one undo step (nothing when it stays the same). */
function setExports(d: Doc, next: RememberedExport[], label: string) {
  const before = d.exports;
  if (sameExports(before, next)) return;
  d.exports = next;
  d.record(label, () => (d.exports = before), () => (d.exports = next), 0, 'export');
}

/**
 * After an export dialog wrote its files: with `again` (its "Export again when saving" box), the document remembers the
 * export, taking the place of one of the same kind to the same place, and the approvals to write `files` and `dirs`
 * are kept for later sessions; without it, an export of that kind to that place is forgotten. Each change is one undo step.
 */
export async function rememberAfterExport(d: Doc, e: RememberedExport, again: boolean, written: { files: string[]; dirs: string[] }) {
  if (!canRepeatExports || !e.path) return;
  if (!again) {
    setExports(d, forgetExport(d.exports, e.kind, e.path), 'Stop Exporting Again on Save');
    return;
  }
  setExports(d, rememberExport(d.exports, e), 'Export Again on Save');
  try {
    await platform.keepWriteApprovals(written.files, written.dirs);
  } catch {
    /* the export still repeats in this session */
  }
}

/** Forgets one repeated export (the list in File › Export › Exports Repeated on Save), as one undo step. */
export function forgetRepeatedExport(d: Doc, e: RememberedExport) {
  setExports(d, forgetExport(d.exports, e.kind, e.path), 'Stop Exporting Again on Save');
}

/** Whether each repeated export's folder is there and may be written to. */
export function repeatedExportStates(d: Doc) {
  return platform.exportFolders(d.exports.map((e) => ({ path: e.path, folder: e.folder })));
}

/** The repeated exports running for each document, which a save made meanwhile waits for. */
const running = new WeakMap<Doc, Promise<void>>();

/**
 * Runs the document's repeated exports after a save of the file `saved`, and says in one message what was saved, what
 * was exported again and what was skipped and why (a folder that has gone is never made again). False when the document
 * has none, and nothing was said. A save made while the last save's exports still run waits for them: both would write
 * the same files, and this way the files end up as the last save left the document.
 */
export async function repeatExports(d: Doc, saved: string): Promise<boolean> {
  if (!canRepeatExports || !d.exports.length) return false;
  const earlier = running.get(d);
  let finished = () => {};
  const mine = new Promise<void>((resolve) => (finished = () => resolve()));
  running.set(d, mine);
  try {
    await earlier;
    await runExports(d, saved);
  } finally {
    finished();
    if (running.get(d) === mine) running.delete(d);
  }
  return true;
}

/** Runs the document's repeated exports once, one after another, and says how they went. */
async function runExports(d: Doc, saved: string) {
  const list = d.exports.slice();
  document.body.classList.add('busy');
  const outcomes = new Map<RememberedExport, RepeatOutcome>();
  try {
    const { run, skipped } = sortOutExports(list, await platform.exportFolders(list.map((e) => ({ path: e.path, folder: e.folder }))));
    for (const o of skipped) outcomes.set(o.e, o);
    for (const e of run) {
      const runner = runners.get(e.kind);
      try {
        if (!runner) throw new Error('this kind of export can’t run again here');
        await runner(d, e);
        outcomes.set(e, { e, done: true });
      } catch (err) {
        outcomes.set(e, { e, done: false, reason: 'failed', detail: (err as Error).message });
      }
    }
  } catch (err) {
    for (const e of list) if (!outcomes.has(e)) outcomes.set(e, { e, done: false, reason: 'failed', detail: (err as Error).message });
  } finally {
    document.body.classList.remove('busy');
  }
  const all = list.map((e) => outcomes.get(e)!);
  const missed = all.some((o) => !o.done);
  toast(repeatMessage(saved, all), missed ? 'info' : 'ok', missed ? 9000 : 4500);
}
