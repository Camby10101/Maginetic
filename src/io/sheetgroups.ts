// Sprite sheets split by tag group (Export Sprite Sheet's "Split by tag group"): a sheet, with its own data file, for
// each group of tags, named after the group, and one more for the frames that are in no group. Pure: no DOM.
import { safeName, type SheetTag } from './spritesheet';

/** One sheet of an export split by tag group. */
export interface SheetSplit {
  /** The tag group's name; '' for the sheet of frames in no group. */
  group: string;
  /** The file name without its extension: the base name and the group's ("hero-down"), or the base name alone. */
  name: string;
  /** The frames on this sheet (indices in the whole sprite), in order. */
  indices: number[];
  /** The tags on this sheet, with the whole sprite's frame numbers (the data file numbers them again). */
  tags: SheetTag[];
}

const within = (t: SheetTag, i: number) => i >= Math.min(t.from, t.to) && i <= Math.max(t.from, t.to);

/**
 * Splits the frames `indices` of a sprite sheet by tag group. Each group (in the order of `groups`, the timeline's) gets a
 * sheet with the frames of its tags and those tags; a last sheet holds the frames that no group's tag covers and the
 * frames of tags in no group, with those tags. A sheet that would have no frames is left out. Groups are told apart by
 * name (`SheetTag.group`), so two groups with one name share a sheet. Files are named after the base name and the group
 * ("hero-down"), made safe for file names and unique with -2, -3…; the last sheet takes the base name alone.
 */
export function splitByGroup(indices: number[], tags: SheetTag[], groups: string[], base: string): SheetSplit[] {
  const b = safeName(base);
  const names = [...new Set(groups)];
  const used = new Set<string>([b.toLowerCase()]);
  const covered = new Set<number>();
  const out: SheetSplit[] = [];
  for (const g of names) {
    const own = tags.filter((t) => t.group === g);
    const frames = indices.filter((i) => own.some((t) => within(t, i)));
    if (!frames.length) continue;
    for (const i of frames) covered.add(i);
    let name = `${b}-${safeName(g)}`;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${b}-${safeName(g)}-${k}`;
    used.add(name.toLowerCase());
    out.push({ group: g, name, indices: frames, tags: own });
  }
  const free = tags.filter((t) => !t.group || !names.includes(t.group));
  const rest = indices.filter((i) => !covered.has(i) || free.some((t) => within(t, i)));
  if (rest.length) out.push({ group: '', name: b, indices: rest, tags: free });
  return out;
}
