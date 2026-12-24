// Undoable guide edits: each add, move, delete or clear is one step in the history. Guides belong to the document,
// not to a frame, so undoing one never changes the frame on show.
import type { Doc } from './doc';
import { uniqueGuides, type Guide, type GuideDir } from './guides';
import { FnEntry } from './history';

const copy = (gs: Guide[]): Guide[] => gs.map((g) => ({ dir: g.dir, pos: g.pos }));
const same = (a: Guide[], b: Guide[]) => a.length === b.length && a.every((g, i) => g.dir === b[i].dir && g.pos === b[i].pos);

/** Replaces the document's guides as one undo step called `label`; nothing happens when they stay the same. */
export function setGuides(doc: Doc, next: Guide[], label: string, icon = 'guide'): boolean {
  const before = copy(doc.guides);
  const after = uniqueGuides(copy(next));
  if (same(before, after)) return false;
  const put = (gs: Guide[]) => {
    doc.guides = copy(gs);
    doc.events.emit('guides', undefined);
  };
  put(after);
  const entry = new FnEntry(label, () => put(before), () => put(after), 0, icon);
  entry.frame = null;
  doc.history.push(entry);
  return true;
}

export function addGuide(doc: Doc, dir: GuideDir, pos: number): boolean {
  return setGuides(doc, [...doc.guides, { dir, pos: Math.round(pos) }], 'New Guide');
}

/** Moves guide i to pos (and turns it, when dir is given). */
export function moveGuide(doc: Doc, i: number, pos: number, dir?: GuideDir): boolean {
  const g = doc.guides[i];
  if (!g) return false;
  const next = copy(doc.guides);
  next[i] = { dir: dir ?? g.dir, pos: Math.round(pos) };
  // a guide dropped onto another one merges with it
  return setGuides(doc, next, 'Move Guide');
}

export function deleteGuide(doc: Doc, i: number): boolean {
  if (!doc.guides[i]) return false;
  return setGuides(doc, doc.guides.filter((_, j) => j !== i), 'Delete Guide', 'trash');
}

export function clearGuides(doc: Doc): boolean {
  return setGuides(doc, [], 'Clear Guides', 'trash');
}
