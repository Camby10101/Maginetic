// Sprite sheets: laying frames out on a sheet, the frame data file that game engines read
// (the widely supported Aseprite JSON format, or a Godot SpriteFrames resource), and slicing a sheet back into frames.
import { playOrder } from '../core/playback';
import type { GodotAnim } from './gamedata';

export type SheetLayout = 'horizontal' | 'vertical' | 'grid' | 'tags';

export interface SheetTag {
  name: string;
  /** First and last frame index, inclusive. */
  from: number;
  to: number;
  direction: 'forward' | 'reverse' | 'pingpong';
  color?: string;
}

export interface SheetOptions {
  layout: SheetLayout;
  /** Grid layout: frames per row (0 picks a near-square grid). */
  columns: number;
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
  x: number;
  y: number;
  w: number;
  h: number;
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
}

/**
 * Places `indices` frames of fw x fh on a sheet. With the "tags" layout every tag gets its own
 * row, and frames outside all tags share a last row.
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
  else if (o.layout === 'grid') {
    const cols = o.columns > 0 ? Math.round(o.columns) : Math.max(1, Math.ceil(Math.sqrt(indices.length)));
    rows = [];
    for (let i = 0; i < indices.length; i += cols) rows.push(indices.slice(i, i + cols));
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
}

const tagColor = (c?: string) => {
  const hex = (c ?? '#000000').replace('#', '');
  return `#${hex.length === 6 ? hex : '000000'}ff`;
};

/**
 * Frame data in Aseprite's JSON format, which Phaser, Godot, Unity, LÖVE and others can read.
 * Frames are named by their position on the sheet ("0", "1", …): Aseprite's "{frame}" naming,
 * which Phaser's createFromAseprite needs to find a tag's frames.
 */
export function sheetData(plan: SheetPlan, o: SheetDataOptions): Record<string, unknown> {
  const entry = (f: PlacedFrame) => ({
    frame: { x: f.x, y: f.y, w: f.w, h: f.h },
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h },
    sourceSize: { w: f.w, h: f.h },
    duration: Math.round(o.durations[f.index] ?? 100),
  });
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
      return s && { name: t.name, from: s.from, to: s.to, direction: t.direction, color: tagColor(t.color) };
    })
    .filter((t): t is NonNullable<typeof t> => !!t);
  const name = (i: number) => String(i);
  const frames =
    o.format === 'hash'
      ? Object.fromEntries(plan.frames.map((f, i) => [name(i), entry(f)]))
      : plan.frames.map((f, i) => ({ filename: name(i), ...entry(f) }));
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
      slices: [],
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
 * Animations for a Godot SpriteFrames resource, as positions on the sheet: one per tag with its
 * frames in play order (reverse and ping-pong spelled out, as SpriteFrames only plays forward),
 * or a single "default" animation when no tag is on the sheet.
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
    const play = playOrder(at, t.direction);
    anims.push({ name: t.name, frames: play, durations: play.map(ms), loop: true });
  });
  if (!anims.length) {
    const all = plan.frames.map((_, p) => p);
    anims.push({ name: 'default', frames: all, durations: all.map(ms), loop: true });
  }
  return anims;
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
