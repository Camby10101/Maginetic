// Sprite sheets: laying frames out on a sheet (in rows, a grid, a row per tag, or packed tight with trimming
// and merging), the frame data file that game engines read (the widely supported Aseprite JSON format, or a
// Godot SpriteFrames resource), and slicing a sheet back into frames.
import type { Img } from '../core/pixelscale';
import { playOrder, repeatOrder } from '../core/playback';
import { remapSlices, scaleSlices, slicesJSON, type Slice } from '../core/slices';
import { userColorJSON, type UserData } from '../core/userdata';
import type { GodotAnim, GodotRegion } from './gamedata';
import { extrudeEdges, nextPowerOfTwo, packFrames, packItems, type Box, type Pixels } from './sheetpack';

export type SheetLayout = 'horizontal' | 'vertical' | 'grid' | 'tags' | 'packed';

export interface SheetTag {
  name: string;
  /** First and last frame index, inclusive. */
  from: number;
  to: number;
  direction: 'forward' | 'reverse' | 'pingpong';
  color?: string;
  /** Plays this many times, as in Aseprite; 0 or missing loops forever. */
  repeat?: number;
  /** The name of the tag group the tag is in, written into the JSON's frameTags (missing: in no group). */
  group?: string;
  /** User Data: its color stands for the tag's in frameTags, and its text goes in "data", as Aseprite writes them. */
  data?: UserData;
}

export interface SheetOptions {
  layout: SheetLayout;
  /** Grid layout: frames per row (0 picks a near-square grid). */
  columns: number;
  /** Grid layout: the frames go down each column before the next, instead of along each row (the command line's --sheet-type columns). */
  byColumns?: boolean;
  /** Empty pixels around the whole sheet. */
  border: number;
  /** Empty pixels between frames. */
  spacing: number;
  /** Whole-number upscale, nearest neighbour. */
  scale: number;
}

export interface PlacedFrame {
  /** Index of the source frame. */
  index: number;
  /** Its place on the sheet (scaled). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Packed sheets: the part of the frame on the sheet, in frame pixels before scaling. Missing: the whole frame. */
  src?: Box;
  /** Packed sheets: the frame shares its place with this earlier frame (by index), which holds the same pixels. */
  sameAs?: number;
}

export interface SheetPlan {
  width: number;
  height: number;
  frames: PlacedFrame[];
  /**
   * "tags" layout only: each tag's row as a run of positions in `frames`, in tag order (null
   * when none of its frames are on the sheet). A frame in two tags is on the sheet twice.
   */
  tagSlots?: ({ from: number; to: number } | null)[];
  /** Packed sheets: edge pixels repeated outward around each piece. */
  extrude?: number;
}

/** Options of the "packed" layout, on top of spacing, border and scale. */
export interface PackSheetOptions {
  /** Crop each frame to its drawn pixels. */
  trim: boolean;
  /** Store identical frames once. */
  merge: boolean;
  /** Repeat each piece's edge pixels this far outward (sheet pixels). */
  extrude: number;
  /** Pack for a power-of-two sheet (then pad the plan with powerOfTwoPlan). */
  pow2?: boolean;
}

/**
 * The frames with something visible on them (a pixel that isn't fully transparent). "Ignore empty frames"
 * lays out only these: the data file then names frames by their place among them, and tags keep the frames
 * that are left (a tag with none left is dropped).
 */
export function framesWithPixels(indices: number[], pixels: (i: number) => Pixels): number[] {
  return indices.filter((i) => {
    const d = pixels(i).data;
    for (let k = 3; k < d.length; k += 4) if (d[k]) return true;
    return false;
  });
}

/**
 * The sheet grown to power-of-two sides, as some engines and older graphics cards want textures: frames
 * stay where they are and the new space on the right and at the bottom is left empty.
 */
export function powerOfTwoPlan(plan: SheetPlan): SheetPlan {
  return { ...plan, width: nextPowerOfTwo(plan.width), height: nextPowerOfTwo(plan.height) };
}

/**
 * Places `indices` frames of fw x fh on a sheet. With the "tags" layout every tag gets its own
 * row, and frames outside all tags share a last row. The "packed" layout needs the frames' pixels:
 * see packSheet.
 */
export function layoutSheet(indices: number[], fw: number, fh: number, o: SheetOptions, tags: SheetTag[] = []): SheetPlan {
  const scale = Math.max(1, Math.round(o.scale));
  const w = fw * scale;
  const h = fh * scale;
  const border = Math.max(0, Math.round(o.border));
  const gap = Math.max(0, Math.round(o.spacing));

  let rows: number[][];
  let tagRows: (number | null)[] | null = null;
  if (o.layout === 'horizontal') rows = [indices];
  else if (o.layout === 'vertical') rows = indices.map((i) => [i]);
  else if (o.layout !== 'tags') {
    // a grid ("packed" has no pixels to pack here, so it gets a near-square grid of whole frames)
    const cols = o.layout === 'grid' && o.columns > 0 ? Math.round(o.columns) : Math.max(1, Math.ceil(Math.sqrt(indices.length)));
    rows = [];
    if (o.layout === 'grid' && o.byColumns) {
      // down each column first: with n rows, the k-th frame goes to row k mod n, column k / n
      const count = Math.ceil(indices.length / cols);
      for (let r = 0; r < count; r++) rows.push(indices.filter((_, k) => k % count === r));
    } else for (let i = 0; i < indices.length; i += cols) rows.push(indices.slice(i, i + cols));
  } else {
    const wanted = new Set(indices);
    const used = new Set<number>();
    rows = [];
    tagRows = [];
    for (const t of tags) {
      const row: number[] = [];
      for (let i = Math.min(t.from, t.to); i <= Math.max(t.from, t.to); i++) {
        if (!wanted.has(i)) continue;
        row.push(i);
        used.add(i);
      }
      tagRows.push(row.length ? rows.length : null);
      if (row.length) rows.push(row);
    }
    const rest = indices.filter((i) => !used.has(i));
    if (rest.length) rows.push(rest);
  }
  // (rows of the tags layout are never empty, so tagRows stay in step)
  rows = rows.filter((r) => r.length);

  const cols = Math.max(1, ...rows.map((r) => r.length));
  const frames: PlacedFrame[] = [];
  rows.forEach((row, ry) =>
    row.forEach((index, cx) => frames.push({ index, x: border + cx * (w + gap), y: border + ry * (h + gap), w, h })),
  );
  // down each column, the frames still keep their order (the data file numbers them as they are listed)
  if (o.layout === 'grid' && o.byColumns) frames.sort((a, b) => indices.indexOf(a.index) - indices.indexOf(b.index));
  const plan: SheetPlan = {
    width: rows.length ? border * 2 + cols * w + (cols - 1) * gap : 0,
    height: rows.length ? border * 2 + rows.length * h + (rows.length - 1) * gap : 0,
    frames,
  };
  if (tagRows) {
    const start: number[] = [];
    let n = 0;
    for (const r of rows) {
      start.push(n);
      n += r.length;
    }
    plan.tagSlots = tagRows.map((ri) => (ri === null ? null : { from: start[ri], to: start[ri] + rows[ri].length - 1 }));
  }
  return plan;
}

/**
 * The "packed" layout: frames `indices` (fw × fh, pixels from `pixels`) trimmed to what is drawn on them
 * (with `trim`), identical frames stored once (with `merge`) and the pieces packed into the smallest sheet.
 * Spacing goes between pieces, the border around them all and extrusion around each piece. Frames keep the
 * order of `indices`; each has `src`, the part of the frame on the sheet, and a merged frame has `sameAs`.
 */
export function packSheet(indices: number[], pixels: (i: number) => Pixels, o: SheetOptions & PackSheetOptions): SheetPlan {
  const items = packItems(indices, pixels, o);
  const extrude = Math.max(0, Math.round(o.extrude));
  const r = packFrames(items, { merge: o.merge, skipEmpty: false, padding: o.spacing, border: o.border, extrude, scale: o.scale, pow2: o.pow2 });
  const frames = r.frames.map((f): PlacedFrame => {
    const p: PlacedFrame = { index: f.index, x: f.x, y: f.y, w: f.w, h: f.h, src: { ...f.src } };
    if (f.sameAs !== undefined) p.sameAs = f.sameAs;
    return p;
  });
  return { width: r.width, height: r.height, frames, ...(extrude ? { extrude } : {}) };
}

/**
 * Draws a sheet from the frames' pixels: each frame's part (`src`, or the whole frame) scaled up by whole
 * pixels into its place, then with `plan.extrude` each piece's edge pixels repeated outward. A frame that
 * shares its place with another is drawn once. Works for every layout; the packed one needs it for extrusion.
 */
export function drawSheet(plan: SheetPlan, pixels: (i: number) => Pixels, scale: number): Img {
  const W = plan.width;
  const H = plan.height;
  const out = new Uint8ClampedArray(W * H * 4);
  const k = Math.max(1, Math.round(scale));
  const drawn = plan.frames.filter((f) => f.sameAs === undefined && f.w > 0 && f.h > 0);
  for (const f of drawn) {
    const px = pixels(f.index);
    const s = f.src ?? { x: 0, y: 0, w: px.width, h: px.height };
    const x0 = Math.max(0, -f.x);
    const x1 = Math.min(f.w, W - f.x, s.w * k);
    for (let y = Math.max(0, -f.y); y < Math.min(f.h, H - f.y, s.h * k); y++) {
      const from = (s.y + Math.floor(y / k)) * px.width + s.x;
      const to = (f.y + y) * W + f.x;
      for (let x = x0; x < x1; x++) {
        const si = (from + Math.floor(x / k)) * 4;
        const ti = (to + x) * 4;
        out[ti] = px.data[si];
        out[ti + 1] = px.data[si + 1];
        out[ti + 2] = px.data[si + 2];
        out[ti + 3] = px.data[si + 3];
      }
    }
  }
  if (plan.extrude) for (const f of drawn) extrudeEdges(out, W, H, f, plan.extrude);
  return { width: W, height: H, data: out };
}

export interface SheetDataOptions {
  /** Name of the sheet image file, written into meta.image. */
  image: string;
  format: 'hash' | 'array';
  /** Source frame size before scaling. */
  frameW: number;
  frameH: number;
  scale: number;
  durations: number[];
  tags: SheetTag[];
  appVersion: string;
  /** The sprite's slices, with keys on the sprite's frames; written to meta.slices. */
  slices?: Slice[];
}

const tagColor = (c?: string) => {
  const hex = (c ?? '#000000').replace('#', '');
  return `#${hex.length === 6 ? hex : '000000'}ff`;
};

/** A tag's repeat count as a whole number (at most 65535, as Aseprite stores it); 0 loops forever. */
export const repeatOf = (t: { repeat?: number }) => (t.repeat && t.repeat >= 0.5 ? Math.min(65535, Math.round(t.repeat)) : 0);

/**
 * Where a frame's piece sits in the whole frame, in sheet pixels (scaled), or null when the piece is the
 * whole frame. `spriteSourceSize` in the JSON, a margin in Godot.
 */
export function trimOf(f: PlacedFrame, frameW: number, frameH: number, scale: number): Box | null {
  if (!f.src) return null;
  const k = Math.max(1, Math.round(scale));
  const b = { x: f.src.x * k, y: f.src.y * k, w: f.src.w * k, h: f.src.h * k };
  return b.x === 0 && b.y === 0 && b.w === frameW * k && b.h === frameH * k ? null : b;
}

/**
 * Slices for meta.slices: keys moved to the frames as the file numbers them (a frame on the sheet twice
 * gets the keys of both places), boxes scaled with the sheet. Boxes stay in whole-frame space, as Aseprite
 * writes them, so they line up with sourceSize on trimmed frames too. A slice shown on none of the
 * frames is left out; null when no slice is left.
 */
function sheetSlices(slices: Slice[] | undefined, plan: SheetPlan, scale: number): unknown[] | null {
  if (!slices?.length || !plan.frames.length) return null;
  const k = Math.max(1, Math.round(scale));
  const moved = scaleSlices(remapSlices(slices, plan.frames.map((f) => f.index)), k, k);
  const shown = moved.filter((s) => s.keys.some((key) => key.w > 0 && key.h > 0));
  return shown.length ? slicesJSON(shown) : null;
}

/**
 * Frame data in Aseprite's JSON format, which Phaser, Godot, Unity, LÖVE and others can read.
 * Frames are named by their position on the sheet ("0", "1", …): Aseprite's "{frame}" naming,
 * which Phaser's createFromAseprite needs to find a tag's frames. A trimmed frame (packed sheets) says so,
 * as Aseprite and TexturePacker write it: "frame" is its piece of the sheet, "spriteSourceSize" where that
 * piece sits in the whole frame and "sourceSize" the whole frame. Merged frames point at the same piece.
 * A tag that plays a set number of times has "repeat" (a string, as Aseprite 1.3 writes it), and a tag in a tag group
 * has "group", the group's name. Slices
 * (hitboxes, pivots, 9-slices) go in meta.slices, keyed to the frames in the file; an empty list when there are
 * none, as Aseprite writes it (importers read meta.slices without checking for it).
 */
export function sheetData(plan: SheetPlan, o: SheetDataOptions): Record<string, unknown> {
  const k = Math.max(1, Math.round(o.scale));
  const entry = (f: PlacedFrame) => {
    const trim = trimOf(f, o.frameW, o.frameH, o.scale);
    return {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: !!trim,
      spriteSourceSize: trim ?? { x: 0, y: 0, w: f.w, h: f.h },
      sourceSize: trim ? { w: o.frameW * k, h: o.frameH * k } : { w: f.w, h: f.h },
      duration: Math.round(o.durations[f.index] ?? 100),
    };
  };
  // Frame numbers in the file follow the order on the sheet, so tags are remapped to match.
  const order = new Map(plan.frames.map((f, i) => [f.index, i]));
  const slotsOf = (t: SheetTag, ti: number): { from: number; to: number } | null => {
    // a row per tag: the tag's own row (its frames may be on the sheet more than once)
    if (plan.tagSlots) return plan.tagSlots[ti] ?? null;
    const placed = [];
    for (let i = Math.min(t.from, t.to); i <= Math.max(t.from, t.to); i++) if (order.has(i)) placed.push(order.get(i)!);
    return placed.length ? { from: Math.min(...placed), to: Math.max(...placed) } : null;
  };
  const tags = o.tags
    .map((t, ti) => {
      const s = slotsOf(t, ti);
      const times = repeatOf(t);
      const color = t.data?.color ? userColorJSON(t.data.color) : tagColor(t.color);
      return s && { name: t.name, from: s.from, to: s.to, direction: t.direction, ...(times ? { repeat: String(times) } : {}), color, ...(t.data?.text ? { data: t.data.text } : {}), ...(t.group ? { group: t.group } : {}) };
    })
    .filter((t): t is NonNullable<typeof t> => !!t);
  const name = (i: number) => String(i);
  const frames =
    o.format === 'hash'
      ? Object.fromEntries(plan.frames.map((f, i) => [name(i), entry(f)]))
      : plan.frames.map((f, i) => ({ filename: name(i), ...entry(f) }));
  const slices = sheetSlices(o.slices, plan, o.scale);
  return {
    frames,
    meta: {
      app: 'https://github.com/Camby10101/Maginetic',
      version: o.appVersion,
      image: o.image,
      format: 'RGBA8888',
      size: { w: plan.width, h: plan.height },
      scale: String(o.scale),
      frameTags: tags,
      layers: [],
      slices: slices ?? [],
    },
  };
}

export interface SliceOptions {
  frameW: number;
  frameH: number;
  /** Where the first frame starts. */
  offsetX: number;
  offsetY: number;
  /** Gap between frames. */
  spacingX: number;
  spacingY: number;
}

/** Cuts a sheet into frame rectangles, row by row. Partial frames at the edges are skipped. */
export function sliceSheet(sheetW: number, sheetH: number, o: SliceOptions): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  if (o.frameW < 1 || o.frameH < 1) return out;
  for (let y = o.offsetY; y + o.frameH <= sheetH; y += o.frameH + o.spacingY)
    for (let x = o.offsetX; x + o.frameW <= sheetW; x += o.frameW + o.spacingX) out.push({ x, y, w: o.frameW, h: o.frameH });
  return out;
}

/** Guesses the frame size of a strip or grid: square frames along the short side, if they fit evenly. */
export function guessFrameSize(sheetW: number, sheetH: number): { w: number; h: number } {
  const side = Math.min(sheetW, sheetH);
  if (side > 0 && sheetW % side === 0 && sheetH % side === 0) return { w: side, h: side };
  for (const n of [64, 48, 32, 24, 16, 8]) if (sheetW % n === 0 && sheetH % n === 0) return { w: n, h: n };
  return { w: sheetW, h: sheetH };
}

/**
 * A tag's frames in the order they show, as the app plays them. Looping (`repeat` 0): one cycle, reversed or
 * there and back for ping-pong. Played `repeat` times: that many passes, as Aseprite plays them; with
 * ping-pong each pass goes one way (the first forward), so 1 plays A B C, 2 plays A B C B A, and the turning
 * frame shows once.
 */
export function tagPlay(frames: number[], dir: SheetTag['direction'], repeat = 0): number[] {
  const n = Math.max(0, Math.round(repeat));
  return n ? repeatOrder(frames, dir, n) : playOrder(frames, dir);
}

/**
 * Animations for a Godot SpriteFrames resource, as positions on the sheet: one per tag with its
 * frames in play order (reverse, ping-pong and repeats spelled out, as SpriteFrames only plays forward
 * and either loops or plays once), or a single "default" animation when no tag is on the sheet.
 * A tag with a repeat count doesn't loop.
 */
export function godotAnimations(plan: SheetPlan, tags: SheetTag[], durations: number[]): GodotAnim[] {
  const first = new Map<number, number>();
  plan.frames.forEach((f, p) => {
    if (!first.has(f.index)) first.set(f.index, p);
  });
  const ms = (p: number) => durations[plan.frames[p].index] ?? 100;
  const anims: GodotAnim[] = [];
  tags.forEach((t, ti) => {
    const at: number[] = [];
    if (plan.tagSlots) {
      const s = plan.tagSlots[ti];
      if (s) for (let p = s.from; p <= s.to; p++) at.push(p);
    } else for (let i = Math.min(t.from, t.to); i <= Math.max(t.from, t.to); i++) if (first.has(i)) at.push(first.get(i)!);
    if (!at.length) return;
    const times = repeatOf(t);
    const play = tagPlay(at, t.direction, times);
    anims.push({ name: t.name, frames: play, durations: play.map(ms), loop: !times });
  });
  if (!anims.length) {
    const all = plan.frames.map((_, p) => p);
    anims.push({ name: 'default', frames: all, durations: all.map(ms), loop: true });
  }
  return anims;
}

/**
 * Each frame's region of the sheet for a Godot AtlasTexture. A trimmed frame gets a margin that puts its
 * piece back where it was in the whole frame (x, y: the piece's offset; w, h: what the trim took off), so
 * it stays in place as it animates.
 */
export function godotRegions(plan: SheetPlan, frameW: number, frameH: number, scale: number): GodotRegion[] {
  const k = Math.max(1, Math.round(scale));
  return plan.frames.map((f) => {
    const r: GodotRegion = { x: f.x, y: f.y, w: f.w, h: f.h };
    const t = trimOf(f, frameW, frameH, scale);
    if (t) r.margin = { x: t.x, y: t.y, w: frameW * k - t.w, h: frameH * k - t.h };
    return r;
  });
}

/** A name safe to use in a file name. */
export const safeName = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'frame';

/**
 * File names for frames exported one PNG each. 'tag': each tag counts from `start` again
 * (walk_0, walk_1…) and frames outside tags keep their frame number; 'number': base_00, base_01…
 * through the exported frames. Names are made unique.
 */
export function sequenceNames(d: { tags: { name: string; from: number; to: number }[] }, indices: number[], base: string, names: 'tag' | 'number', start: number): string[] {
  const b = safeName(base);
  const digits = (n: number) => Math.max(2, String(n).length);
  const pad = (n: number, last: number) => String(n).padStart(digits(last), '0');
  const used = new Set<string>();
  return indices.map((i, k) => {
    let n: string;
    if (names === 'number') n = `${b}_${pad(k + start, indices.length - 1 + start)}`;
    else {
      const t = d.tags.find((x) => x.from <= i && i <= x.to);
      n = t ? `${safeName(t.name)}_${pad(i - t.from + start, t.to - t.from + start)}` : `${b}_${pad(i + start, Math.max(...indices) + start)}`;
    }
    let out = `${n}.png`;
    for (let j = 2; used.has(out.toLowerCase()); j++) out = `${n}-${j}.png`;
    used.add(out.toLowerCase());
    return out;
  });
}
