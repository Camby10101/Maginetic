// Cutting pictures into brushes: a whole picture trimmed to what shows, each separate shape, the cells of a grid
// (a sheet of brushes, or a tileset's tiles), pictures too big for a brush split into cells, frames of an animated
// brush made the same size; and the names of imported files grouped into random sets the way Pixelorama does (a "~"
// before the name, or a folder of their own).
import { cropPixels, MAX_BRUSH_SIDE, opaqueBounds, type BrushPixels } from './brushes';
import { MAX_BRUSH_FRAMES } from './brushlib';

export type CutMode = 'whole' | 'shapes' | 'grid';

export interface CutOptions {
  /** Grid cells, in pixels. */
  cellW?: number;
  cellH?: number;
  /** Trim each grid cell to what shows (off keeps whole tiles, for patterns). */
  trim?: boolean;
}

/** A picture trimmed to the pixels that show, or null when none do. */
export function trimPixels(p: BrushPixels): BrushPixels | null {
  const r = opaqueBounds(p);
  return r ? (r.w === p.width && r.h === p.height ? p : cropPixels(p, r)) : null;
}

/** Whether every pixel of a picture is fully transparent. */
export const isEmpty = (p: BrushPixels) => !opaqueBounds(p);

/**
 * The cells of a grid of cw × ch pixels, row by row; cells with nothing in them are left out, and each is trimmed to
 * what shows when `trim`. Cells cut off by the picture's right or bottom edge are kept as far as they go.
 */
export function splitGrid(p: BrushPixels, cw: number, ch: number, trim: boolean): BrushPixels[] {
  const w = Math.max(1, Math.round(cw));
  const h = Math.max(1, Math.round(ch));
  const out: BrushPixels[] = [];
  for (let y = 0; y < p.height; y += h) {
    for (let x = 0; x < p.width; x += w) {
      const cell = cropPixels(p, { x, y, w: Math.min(w, p.width - x), h: Math.min(h, p.height - y) });
      if (isEmpty(cell)) continue;
      out.push(trim ? trimPixels(cell)! : cell);
    }
  }
  return out;
}

/** A picture too big for a brush, split into equal cells no larger than `max` (empty ones left out, each trimmed). */
export function splitBig(p: BrushPixels, max = MAX_BRUSH_SIDE): BrushPixels[] {
  const cols = Math.ceil(p.width / max);
  const rows = Math.ceil(p.height / max);
  return splitGrid(p, Math.ceil(p.width / cols), Math.ceil(p.height / rows), true);
}

/**
 * Each separate shape of a picture (pixels that touch side by side or corner to corner), cut out on its own: other
 * shapes reaching into its box are left out. Top to bottom, then left to right; at most `limit` of them.
 */
export function splitShapes(p: BrushPixels, limit = 512): BrushPixels[] {
  const { width: W, height: H, data } = p;
  const label = new Int32Array(W * H).fill(-1);
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < W * H && boxes.length < limit; start++) {
    if (label[start] >= 0 || data[start * 4 + 3] === 0) continue;
    const id = boxes.length;
    const box = { x0: W, y0: H, x1: -1, y1: -1 };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W;
      const y = (i - x) / W;
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const j = ny * W + nx;
          if (label[j] >= 0 || data[j * 4 + 3] === 0) continue;
          label[j] = id;
          stack.push(j);
        }
      }
    }
    boxes.push(box);
  }
  const order = boxes.map((b, id) => ({ b, id })).sort((a, c) => a.b.y0 - c.b.y0 || a.b.x0 - c.b.x0);
  return order.map(({ b, id }) => {
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (b.y0 + y) * W + b.x0 + x;
        if (label[i] === id) out.set(data.subarray(i * 4, i * 4 + 4), (y * w + x) * 4);
      }
    }
    return { width: w, height: h, data: out };
  });
}

/**
 * Cuts a picture into brushes as asked. Pieces bigger than a brush can be are split into cells when the whole
 * picture was asked for, and left out (counted in `tooBig`) when they are shapes or grid cells.
 */
export function cutPicture(p: BrushPixels, mode: CutMode, o: CutOptions = {}): { pieces: BrushPixels[]; tooBig: number; split: boolean } {
  const fits = (q: BrushPixels) => q.width <= MAX_BRUSH_SIDE && q.height <= MAX_BRUSH_SIDE;
  if (mode === 'whole') {
    const t = trimPixels(p);
    if (!t) return { pieces: [], tooBig: 0, split: false };
    return fits(t) ? { pieces: [t], tooBig: 0, split: false } : { pieces: splitBig(t), tooBig: 0, split: true };
  }
  const all = mode === 'shapes' ? splitShapes(p) : splitGrid(p, o.cellW ?? 16, o.cellH ?? 16, o.trim ?? true);
  const pieces = all.filter(fits);
  return { pieces, tooBig: all.length - pieces.length, split: false };
}

/** Pictures made the same size (the largest width and height), each centred: frames of one animated brush. */
export function sameSize(list: BrushPixels[]): BrushPixels[] {
  const w = Math.max(1, ...list.map((p) => p.width));
  const h = Math.max(1, ...list.map((p) => p.height));
  return list.map((p) => {
    if (p.width === w && p.height === h) return p;
    const out = new Uint8ClampedArray(w * h * 4);
    const ox = Math.floor((w - p.width) / 2);
    const oy = Math.floor((h - p.height) / 2);
    for (let y = 0; y < p.height; y++) out.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((oy + y) * w + ox) * 4);
    return { width: w, height: h, data: out };
  });
}

/** A brush's name from its file's: no folder, extension or "~". */
export function nameFromFile(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.[^.]*$/, '').replace(/^~+/, '').trim() || 'Brush';
}

/**
 * The random set an imported file belongs to, or null when it stands alone: files named with a "~" in front go
 * together by the rest of their name without its number ("~grass1.png" and "~grass_2.png" make "grass"), and files in
 * a folder of their own go together by the folder's name.
 */
export function groupOf(file: string, folder?: string): string | null {
  if (folder) return folder;
  const base = file.split(/[\\/]/).pop() ?? file;
  if (!base.startsWith('~')) return null;
  return base.replace(/\.[^.]*$/, '').replace(/^~+/, '').replace(/[\s_-]*\d+$/, '').trim() || 'Random';
}

/** A picture to import: one frame for a still, several (all the picture's size) for an animation. */
export interface PictureSource {
  /** Its file's name. */
  name: string;
  /** The random set it goes into (a file named with a "~", or in a folder of its own), or null. */
  group: string | null;
  frames: BrushPixels[];
}

export interface ImportOptions extends CutOptions {
  cut: CutMode;
  /** The pieces (of each set) make one animated brush, a frame each, instead of a brush each. */
  animate: boolean;
}

export interface PlannedBrush {
  name: string;
  frames: BrushPixels[];
}

export interface ImportPlan {
  /** Brushes for the set chosen in the dialog (group null) and for each random set, in the order first met. */
  groups: { group: string | null; brushes: PlannedBrush[] }[];
  /** Shapes or cells too big for a brush (left out), and animations too big (refused: they aren't split). */
  tooBig: number;
  /** Pictures too big for one brush that were split into cells. */
  split: string[];
  /** Pictures with nothing showing in them. */
  empty: string[];
  /** Brushes or frames past the limits, left out. */
  cutOff: number;
}

/** At most this many brushes come in at once. */
export const MAX_IMPORT_BRUSHES = 1000;

/** What shows on any of several frames of the same size, or null when nothing does. */
export function unionBounds(frames: BrushPixels[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const f of frames) {
    const r = opaqueBounds(f);
    if (!r) continue;
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * What an import makes of its pictures. A still is cut as asked (whole, each shape or grid cells); an animation cut
 * whole stays one animated brush, its frames trimmed together so they stay lined up. With `animate`, every piece
 * of a set becomes a frame of one animated brush instead.
 */
export function planImport(sources: PictureSource[], o: ImportOptions, max = MAX_IMPORT_BRUSHES): ImportPlan {
  const plan: ImportPlan = { groups: [], tooBig: 0, split: [], empty: [], cutOff: 0 };
  const pieces = new Map<string | null, PlannedBrush[]>();
  for (const src of sources) {
    const base = nameFromFile(src.name);
    let list = pieces.get(src.group);
    if (!list) pieces.set(src.group, (list = []));
    if (src.frames.length > 1 && o.cut === 'whole') {
      const r = unionBounds(src.frames);
      if (!r) plan.empty.push(src.name);
      else if (r.w > MAX_BRUSH_SIDE || r.h > MAX_BRUSH_SIDE) plan.tooBig++;
      else {
        plan.cutOff += Math.max(0, src.frames.length - MAX_BRUSH_FRAMES);
        list.push({ name: base, frames: src.frames.slice(0, MAX_BRUSH_FRAMES).map((f) => cropPixels(f, r)) });
      }
      continue;
    }
    const cut: BrushPixels[] = [];
    let split = false;
    let big = 0;
    for (const f of src.frames) {
      const c = cutPicture(f, o.cut, o);
      cut.push(...c.pieces);
      big += c.tooBig;
      split ||= c.split;
    }
    plan.tooBig += big;
    if (split) plan.split.push(src.name);
    if (!cut.length && !big) plan.empty.push(src.name);
    cut.forEach((p, i) => list.push({ name: cut.length > 1 ? `${base} ${i + 1}` : base, frames: [p] }));
  }
  let room = max;
  for (const [group, list] of pieces) {
    let brushes = list;
    if (o.animate && list.length) {
      const frames = list.flatMap((b) => b.frames);
      plan.cutOff += Math.max(0, frames.length - MAX_BRUSH_FRAMES);
      brushes = [{ name: group ?? list[0].name.replace(/\s+\d+$/, ''), frames: sameSize(frames.slice(0, MAX_BRUSH_FRAMES)) }];
    }
    if (brushes.length > room) {
      plan.cutOff += brushes.length - room;
      brushes = brushes.slice(0, room);
    }
    room -= brushes.length;
    if (brushes.length) plan.groups.push({ group, brushes });
  }
  return plan;
}
