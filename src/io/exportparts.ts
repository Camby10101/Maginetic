// Export Layers, Tags and Slices (File › Export): which parts of a document become files of their own, what the files
// are called, and the 9-slice data of slices that have a 9-slice centre. Each layer, tag or slice (or each layer of
// each tag) is a part; its frames become one PNG each, or one sheet, named by a pattern such as "{layer}_{tag}_{frame}".
// Pure: no DOM (ui/dialogs/parts.ts renders and writes the files).
import type { Rect } from '../core/geom';
import { sliceAt, type Slice, type SliceKey } from '../core/slices';

/** How the document is split into parts. */
export type PartSplit = 'layers' | 'tags' | 'slices' | 'layers-tags';

/**
 * A layer that is exported as a part of its own. `group` is the name of the layer group it is in, for the {group} token;
 * `members` are the ids of the layers a part of a layer group draws (see LAYER GROUPS below).
 */
export interface PartLayer {
  id: string;
  name: string;
  group?: string;
  members?: string[];
}

/** A tag as a part takes it: its frames (inclusive) and the name of its tag group. */
export interface PartTag {
  name: string;
  from: number;
  to: number;
  group?: string;
}

/** One part of the export: what it shows and on which frames. */
export interface ExportPart {
  /** The one layer it shows; null for the picture as it looks, all its layers merged. */
  layer: PartLayer | null;
  /** The tag whose frames it takes; null for all frames. */
  tag: PartTag | null;
  /** The slice whose box it is cut to on each frame; null for the whole canvas. */
  slice: Slice | null;
  /** Its frames (frame indices of the document), in order. */
  frames: number[];
}

const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);

/**
 * The parts an export writes. Layers: each layer on its own, over all frames. Tags: the merged picture over each tag's
 * frames (all frames when the document has no tags). Slices: the merged picture cut to each slice's box, on the frames
 * the slice is shown on. Layers × tags: each layer over each tag's frames. Parts with no frames are left out.
 */
export function exportParts(o: { split: PartSplit; frames: number; layers: PartLayer[]; tags: PartTag[]; slices: Slice[] }): ExportPart[] {
  const all = range(0, o.frames - 1);
  const byTag: { tag: PartTag | null; frames: number[] }[] = o.tags.length
    ? o.tags.map((t) => ({ tag: t, frames: range(Math.max(0, Math.min(t.from, t.to)), Math.min(o.frames - 1, Math.max(t.from, t.to))) }))
    : [{ tag: null, frames: all }];
  // LAYER GROUPS: splitting by layer group plugs in here, once layer groups land (track 1 of 0.8.0). A 'groups' split
  // makes one part per layer group, a PartLayer whose `members` are the ids of the layers inside the group (all levels
  // down), so ui/dialogs/parts.ts (partFilter) draws them together; give layers their group's name in `group` for the
  // {group} token, and add the choice to SPLITS there.
  let parts: ExportPart[];
  if (o.split === 'layers') parts = o.layers.map((l) => ({ layer: l, tag: null, slice: null, frames: all }));
  else if (o.split === 'tags') parts = byTag.map((p) => ({ layer: null, tag: p.tag, slice: null, frames: p.frames }));
  else if (o.split === 'layers-tags') parts = o.layers.flatMap((l) => byTag.map((p) => ({ layer: l, tag: p.tag, slice: null, frames: p.frames })));
  else parts = o.slices.map((s) => ({ layer: null, tag: null, slice: s, frames: all.filter((i) => sliceAt(s, i)) }));
  return parts.filter((p) => p.frames.length);
}

/** The tokens a file name pattern can hold. */
export const PATTERN_TOKENS = ['name', 'layer', 'group', 'tag', 'slice', 'frame'] as const;

/** What the tokens stand for in one file's name. `frame` is null for a file that holds all a part's frames (a sheet). */
export interface PatternValues {
  name: string;
  layer: string;
  group: string;
  tag: string;
  slice: string;
  frame: number | null;
}

const SEPARATOR = /[-_. ]/;

/** Characters a file name can't hold on Windows, macOS or Linux, and folder separators (files go straight into one folder). */
const cleanValue = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');

/**
 * Fills a file name pattern: {name} the document, {layer}, {group}, {tag} and {slice} the part's, and {frame} the frame's
 * number, padded with zeros to the width of the zeros given ({frame:000} → 007). A token with nothing to stand for
 * takes the separator before it (or, at the start, the one after it) with it, so "{layer}_{tag}" for a part with no
 * tag is "Body", not "Body_". Tokens the pattern names wrongly stay as they are. The result is made safe for a file
 * name; it has no extension.
 */
export function fillPattern(pattern: string, v: PatternValues): string {
  const re = /\{(\w+)(?::(0+))?\}/g;
  let out = '';
  let last = 0;
  let dropNext = false;
  for (let m = re.exec(pattern); m; m = re.exec(pattern)) {
    let lit = pattern.slice(last, m.index);
    if (dropNext && SEPARATOR.test(lit[0] ?? '')) lit = lit.slice(1);
    dropNext = false;
    last = m.index + m[0].length;
    const key = m[1].toLowerCase();
    if (!(PATTERN_TOKENS as readonly string[]).includes(key)) {
      out += lit + m[0];
      continue;
    }
    const value = key === 'frame' ? (v.frame === null ? '' : String(v.frame).padStart(m[2]?.length ?? 0, '0')) : cleanValue(v[key as Exclude<keyof PatternValues, 'frame'>]);
    if (value) out += lit + value;
    else if (SEPARATOR.test(lit[lit.length - 1] ?? '')) out += lit.slice(0, -1);
    else {
      // at the start of the name, the separator after it goes instead
      out += lit;
      dropNext = !out;
    }
  }
  let tail = pattern.slice(last);
  if (dropNext && SEPARATOR.test(tail[0] ?? '')) tail = tail.slice(1);
  // Windows drops spaces and dots at the end of a name, and a name can't be empty
  return cleanValue(out + tail).replace(/^\s+|[\s.]+$/g, '') || 'part';
}

/** The pattern each split starts with: for PNGs of each frame, and for a sheet per part. */
export function defaultPattern(split: PartSplit, perFrame: boolean): string {
  const base = split === 'layers' ? '{layer}' : split === 'tags' ? '{tag}' : split === 'slices' ? '{slice}' : '{layer}_{tag}';
  return perFrame && split !== 'slices' ? `${base}_{frame}` : base;
}

/** The files of one part: a PNG for each frame (or one sheet, `frame` null), and the name its data file would take. */
export interface PartFiles {
  files: { frame: number | null; name: string; clash: boolean }[];
  data: string;
}

/**
 * Every file the export writes, part by part: with `perFrame`, a PNG for each of the part's frames, {frame} counting
 * from `start` through the part; otherwise one sheet per part. Names that come out the same (letter case aside, as
 * Windows and macOS see it) get -2, -3… and are marked as clashes; `clashes` counts them. A part's data file (its
 * 9-slice data) takes its name without the frame, with .json.
 */
export function partFileNames(parts: ExportPart[], o: { pattern: string; docName: string; perFrame: boolean; start: number }): { parts: PartFiles[]; clashes: number } {
  const used = new Set<string>();
  const usedData = new Set<string>();
  let clashes = 0;
  const unique = (base: string, ext: string, seen: Set<string>) => {
    let name = `${base}${ext}`;
    let clash = false;
    for (let k = 2; seen.has(name.toLowerCase()); k++) {
      name = `${base}-${k}${ext}`;
      clash = true;
    }
    seen.add(name.toLowerCase());
    return { name, clash };
  };
  const out = parts.map((p) => {
    const values = (frame: number | null): PatternValues => ({
      name: o.docName,
      layer: p.layer?.name ?? '',
      group: p.tag?.group || p.layer?.group || '',
      tag: p.tag?.name ?? '',
      slice: p.slice?.name ?? '',
      frame,
    });
    const frames = o.perFrame ? p.frames.map((_, k) => k + o.start) : [null];
    const files = frames.map((f) => {
      const u = unique(fillPattern(o.pattern, values(f)), '.png', used);
      if (u.clash) clashes++;
      return { frame: f, name: u.name, clash: u.clash };
    });
    return { files, data: unique(fillPattern(o.pattern, values(null)), '.json', usedData).name };
  });
  return { parts: out, clashes };
}

/** One picture of a slice part: the file it is in, its place there (sheets), and the slice's key on its frame. */
export interface NineSliceEntry {
  image: string;
  /** Where the frame is on a sheet (scaled); missing when the image is the frame. */
  region?: Rect;
  key: SliceKey;
}

/** The 9-slice data of one picture: its size, the centre, the margins as Godot's NinePatchRect names them, and the pivot. */
function nineSliceOf(e: NineSliceEntry, k: number): Record<string, unknown> {
  const { key } = e;
  const out: Record<string, unknown> = { image: e.image };
  if (e.region) out.region_rect = { ...e.region };
  out.size = { w: key.w * k, h: key.h * k };
  if (key.center) {
    const c = key.center;
    out.center = { x: c.x * k, y: c.y * k, w: c.w * k, h: c.h * k };
    out.patch_margin_left = c.x * k;
    out.patch_margin_top = c.y * k;
    out.patch_margin_right = Math.max(0, key.w - c.x - c.w) * k;
    out.patch_margin_bottom = Math.max(0, key.h - c.y - c.h) * k;
  }
  if (key.pivot) out.pivot = { x: key.pivot.x * k, y: key.pivot.y * k };
  return out;
}

/**
 * A slice part's 9-slice data, for the JSON file written next to its PNGs: the slice's name and the first picture's
 * image, size, centre, margins (patch_margin_left, _top, _right and _bottom, which Godot's NinePatchRect takes as they are)
 * and pivot, all scaled by `scale`; with more than one picture, `frames` lists each one's. Null when none of the
 * pictures has a 9-slice centre.
 */
export function nineSliceData(name: string, entries: NineSliceEntry[], scale: number): Record<string, unknown> | null {
  if (!entries.some((e) => e.key.center)) return null;
  const k = Math.max(1, Math.round(scale));
  const each = entries.map((e) => nineSliceOf(e, k));
  return { name, ...each[0], ...(each.length > 1 ? { frames: each } : {}) };
}
