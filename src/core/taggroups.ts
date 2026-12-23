// Tag groups: named sets of tags that fold into one row of the timeline, as tag groups do in Aseprite's timeline (all
// of one direction's moves, say). A tag is in one group at most, and a group always has a tag (Doc.settleGroups). Each
// operation here is one undo step; the layout of the timeline's tag rows is pure.
import { TAG_COLORS, type Doc, type Tag, type TagGroup } from './doc';
import { uid } from './events';

/** A run of frames, first and last inclusive. */
export interface FrameRun {
  from: number;
  to: number;
}

/** A colour for a new group: the first no other group has, then round again. */
export function groupColor(groups: TagGroup[]): string {
  const used = new Set(groups.map((g) => g.color));
  return TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[groups.length % TAG_COLORS.length];
}

/**
 * A name for a new group of `tags`: the end their names share after a dash, as the character creator names its moves
 * ("walk-down" and "attack-down" make "down", "idle-up-left" "up-left"); otherwise "Group 1", "Group 2"…. Never the name
 * of a group the document has.
 */
export function groupName(tags: Pick<Tag, 'name'>[], groups: Pick<TagGroup, 'name'>[]): string {
  const taken = new Set(groups.map((g) => g.name.toLowerCase()));
  const parts = tags.map((t) => t.name.split('-'));
  let shared: string[] = [];
  if (parts.length) {
    // at most every part but the first, so "walk-down" alone still leaves the move's name
    const most = Math.min(...parts.map((p) => p.length - 1));
    for (let k = 1; k <= most; k++) {
      const end = parts[0].slice(-k).join('-').toLowerCase();
      if (!end || !parts.every((p) => p.slice(-k).join('-').toLowerCase() === end)) break;
      shared = parts[0].slice(-k);
    }
  }
  const base = shared.join('-');
  if (base && !taken.has(base.toLowerCase())) return base;
  if (base) for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  for (let n = 1; ; n++) if (!taken.has(`group ${n}`)) return `Group ${n}`;
}

/** The tags lying wholly inside frames a..b. */
export const tagsInRange = (tags: Tag[], a: number, b: number) => tags.filter((t) => t.from >= Math.min(a, b) && t.to <= Math.max(a, b));

/** A group's tags, in the document's order. */
export const tagsOfGroup = (d: Pick<Doc, 'tags'>, id: string) => d.tags.filter((t) => t.group === id);

/** The group a tag is in, if any. */
export const groupOf = (d: Pick<Doc, 'tagGroups'>, t: Pick<Tag, 'group'> | null | undefined) => (t?.group ? (d.tagGroups.find((g) => g.id === t.group) ?? null) : null);

/** The frames of a set of tags as runs, sorted, with runs that overlap or touch joined into one. */
export function tagRuns(tags: FrameRun[]): FrameRun[] {
  const sorted = tags.map((t) => ({ from: Math.min(t.from, t.to), to: Math.max(t.from, t.to) })).sort((a, b) => a.from - b.from);
  const out: FrameRun[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to + 1) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

const groupIcon = 'tag-group';

/** New Tag Group: a group holding the tags `ids` (out of any group they were in). One undo step; null with no tags. */
export function newTagGroup(d: Doc, ids: string[], name?: string, color?: string, folded = false): TagGroup | null {
  const set = new Set(ids);
  const tags = d.tags.filter((t) => set.has(t.id));
  if (!tags.length) return null;
  const g: TagGroup = { id: uid('G'), name: (name ?? '').trim() || groupName(tags, d.tagGroups), color: color ?? groupColor(d.tagGroups), folded };
  d.structural(
    'New Tag Group',
    () => {
      d.tagGroups.push(g);
      d.tags = d.tags.map((t) => (set.has(t.id) ? { ...t, group: g.id } : t));
      d.settleGroups();
    },
    groupIcon,
    0,
  );
  return g;
}

/** Add to Group: moves the tags `ids` into group `id` (out of any other). One undo step. */
export function addToTagGroup(d: Doc, ids: string[], id: string) {
  const g = d.tagGroups.find((x) => x.id === id);
  const set = new Set(ids);
  if (!g || !d.tags.some((t) => set.has(t.id) && t.group !== id)) return;
  d.structural(
    ids.length > 1 ? 'Add Tags to Group' : 'Add Tag to Group',
    () => {
      d.tags = d.tags.map((t) => (set.has(t.id) ? { ...t, group: id } : t));
      // the group they came from may be left with none
      d.settleGroups();
    },
    groupIcon,
    0,
  );
}

/** Remove from Group: the tags `ids` leave their groups. A group left with no tags goes. One undo step. */
export function removeFromTagGroup(d: Doc, ids: string[]) {
  const set = new Set(ids);
  if (!d.tags.some((t) => set.has(t.id) && t.group)) return;
  d.structural(
    ids.length > 1 ? 'Remove Tags from Group' : 'Remove Tag from Group',
    () => {
      d.tags = d.tags.map((t) => {
        if (!set.has(t.id) || !t.group) return t;
        const n = { ...t };
        delete n.group;
        return n;
      });
      d.settleGroups();
    },
    groupIcon,
    0,
  );
}

/** Renames, recolours, folds or unfolds a group. One undo step, under `label`. */
export function updateTagGroup(d: Doc, id: string, patch: Partial<Omit<TagGroup, 'id'>>, label = 'Tag Group Properties') {
  const i = d.tagGroups.findIndex((g) => g.id === id);
  if (i < 0) return;
  const n = { ...d.tagGroups[i], ...patch };
  n.name = n.name.trim() || d.tagGroups[i].name;
  if (JSON.stringify(n) === JSON.stringify(d.tagGroups[i])) return;
  d.structural(label, () => (d.tagGroups[i] = n), groupIcon, 0);
}

/** Folds a group into one bar over its frames, or unfolds it to show its tags. One undo step. */
export function foldTagGroup(d: Doc, id: string, folded: boolean) {
  updateTagGroup(d, id, { folded }, folded ? 'Fold Tag Group' : 'Unfold Tag Group');
}

/** Delete Group: the group goes and its tags stay, in no group. One undo step. */
export function deleteTagGroup(d: Doc, id: string) {
  if (!d.tagGroups.some((g) => g.id === id)) return;
  d.structural(
    'Delete Tag Group',
    () => {
      d.tagGroups = d.tagGroups.filter((g) => g.id !== id);
      d.settleGroups();
    },
    groupIcon,
    0,
  );
}

// ---------- timeline layout ----------

/** A bar in the timeline's tag rows: a tag, or a group's heading (one bar per run of its frames). */
export type StripItem = { kind: 'tag'; tag: Tag; row: number } | { kind: 'group'; group: TagGroup; row: number; runs: FrameRun[]; tags: Tag[] };

/** Something placed in the rows as one: a tag, or a group with its heading and (unfolded) its tags under it. */
interface Block {
  from: number;
  to: number;
  height: number;
  /** The frames it takes on each of its rows. */
  runs: FrameRun[];
  items: (row: number) => StripItem[];
}

/** Puts blocks on the first rows where they fit, in order of their first frame, longer ones first. Returns the rows used. */
function place(blocks: Block[]): { items: StripItem[]; rows: number } {
  const rows: FrameRun[][] = [];
  const items: StripItem[] = [];
  const free = (r: number, runs: FrameRun[]) => !(rows[r] ?? []).some((o) => runs.some((x) => x.from <= o.to && o.from <= x.to));
  for (const b of [...blocks].sort((p, q) => p.from - q.from || q.to - p.to)) {
    let r = 0;
    for (; ; r++) {
      let fits = true;
      for (let k = 0; k < b.height && fits; k++) fits = free(r + k, b.runs);
      if (fits) break;
    }
    for (let k = 0; k < b.height; k++) (rows[r + k] ??= []).push(...b.runs);
    items.push(...b.items(r));
  }
  return { items, rows: rows.length };
}

const tagBlock = (t: Tag): Block => ({ from: t.from, to: t.to, height: 1, runs: [{ from: t.from, to: t.to }], items: (row) => [{ kind: 'tag', tag: t, row }] });

/**
 * The timeline's tag rows. A tag in no group is a bar over its frames; overlapping bars take more rows, as before
 * groups. A folded group is one bar over each run of its tags' frames; an unfolded one is that bar with its tags in
 * rows under it. With no groups this is the plain layout of tags.
 */
export function layoutTagStrip(tags: Tag[], groups: TagGroup[]): { items: StripItem[]; rows: number } {
  const ids = new Set(groups.map((g) => g.id));
  const blocks: Block[] = tags.filter((t) => !t.group || !ids.has(t.group)).map(tagBlock);
  for (const g of groups) {
    const own = tags.filter((t) => t.group === g.id);
    if (!own.length) continue;
    const runs = tagRuns(own);
    const head = (row: number): StripItem => ({ kind: 'group', group: g, row, runs, tags: own });
    if (g.folded) {
      blocks.push({ from: runs[0].from, to: runs[runs.length - 1].to, height: 1, runs, items: (row) => [head(row)] });
      continue;
    }
    const inner = place(own.map(tagBlock));
    blocks.push({
      from: runs[0].from,
      to: runs[runs.length - 1].to,
      height: 1 + inner.rows,
      runs,
      items: (row) => [head(row), ...inner.items.map((it) => ({ ...it, row: row + 1 + it.row }))],
    });
  }
  return place(blocks);
}
