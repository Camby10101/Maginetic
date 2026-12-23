// The brush library's data: brush sets, each with its brushes (one or more frames of pixels), how a stroke picks
// among them, how they are coloured and how they go down along a stroke. Pure: storage lives in io/brushstore.ts
// and the active brush in app/brushes.ts.
import { cropPixels, MAX_BRUSH_SIDE, opaqueBounds, tintPixels, type BrushPixels } from './brushes';
import { unpackRGB, type RGB } from './color';
import { shadeColor, toOklab, type RampLookup } from './ramp';
import type { AlignMode, PickMode, TurnMode } from './tips';

/**
 * How a set's brushes are coloured: in their own colours, tinted with the foreground colour (shape and transparency
 * kept), or in the foreground colour's ramp (their shades moved onto it, see rampPixels).
 */
export type ColorMode = 'own' | 'tint' | 'ramp';

export const COLOR_MODES: { value: ColorMode; label: string; tip: string }[] = [
  { value: 'own', label: 'Own colors', tip: 'The brush paints in its own colors' },
  { value: 'tint', label: 'Tint', tip: 'The brush paints in the foreground color, keeping its shape and transparency' },
  {
    value: 'ramp',
    label: 'Ramp',
    tip: "The brush paints in the foreground color's ramp (a row of the Swatches panel): the color it uses most becomes the foreground color, and its lighter and darker colors the ones beside it",
  },
];

export const PICK_MODES: { value: PickMode; label: string; tip: string }[] = [
  { value: 'one', label: 'One', tip: 'Every stamp uses the brush you picked' },
  { value: 'random', label: 'Random', tip: 'Each stamp uses another brush of the set, at random' },
  { value: 'order', label: 'In order', tip: "Each stamp uses the set's next brush, round and round" },
  { value: 'pingpong', label: 'Ping-pong', tip: "Stamps go through the set's brushes and back again" },
];

export const TURN_MODES: { value: TurnMode; label: string; tip: string }[] = [
  { value: 'off', label: 'No turning', tip: 'Scattered stamps keep their way up' },
  { value: 'flip', label: 'Flip', tip: 'Scattered stamps are flipped left to right at random' },
  { value: 'any', label: 'Turn and flip', tip: 'Scattered stamps are turned and flipped any of the eight ways, at random' },
];

export const ALIGN_MODES: { value: AlignMode; label: string; tip: string }[] = [
  { value: 'pointer', label: 'Follow pointer', tip: 'Each stamp is the whole brush, where the pointer is' },
  { value: 'canvas', label: 'Line up with canvas', tip: 'The brush is a pattern lined up with the canvas corner: strokes join up seamlessly (bricks, tiles)' },
  { value: 'start', label: 'Line up with stroke', tip: 'The brush is a pattern lined up with where the stroke starts' },
];

/** What an animated brush does: its frames take turns along the stroke, or a click stamps one frame on each animation frame. */
export type FramesMode = 'stroke' | 'frames';

export const FRAMES_MODES: { value: FramesMode; label: string; tip: string }[] = [
  { value: 'stroke', label: 'Along the stroke', tip: "An animated brush's frames take turns along the stroke" },
  { value: 'frames', label: 'Across frames', tip: "A click stamps the brush's first frame on this animation frame, its second on the next one, and so on" },
];

/** How a set's brushes go down along a stroke. */
export interface StrokeSettings {
  /** Pixels between stamps along the stroke; 0 stamps at every pixel. */
  spacing: number;
  /** How far (px) each stamp may land from the pointer, at random. */
  scatter: number;
  /** Scattered stamps may be flipped left to right, or turned any of the eight ways. */
  turn: TurnMode;
  /** The share of stamps put down, 1–100%. */
  density: number;
  /** Follow the pointer, or line the brush up as a pattern with the canvas or with where the stroke starts. */
  align: AlignMode;
  frames: FramesMode;
}

export const DEFAULT_STROKE: StrokeSettings = { spacing: 0, scatter: 0, turn: 'off', density: 100, align: 'pointer', frames: 'stroke' };

/** A brush of the library. */
export interface LibBrush {
  id: string;
  name: string;
  w: number;
  h: number;
  /** RGBA pixels, row by row: one frame, or several for an animated brush (all w × h). */
  frames: Uint8ClampedArray[];
}

export interface BrushSet {
  id: string;
  name: string;
  pick: PickMode;
  color: ColorMode;
  stroke: StrokeSettings;
  brushes: LibBrush[];
  /** Position in the library (lowest first). */
  order: number;
  /** The starter set it came from, so Restore Starter Brushes can tell which are missing. */
  starter?: string;
}

/** The longest a name may be. */
export const NAME_MAX = 60;

/** An animated brush has at most this many frames, more than a sprite's animation is likely to use. */
export const MAX_BRUSH_FRAMES = 64;

const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
export const cleanName = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, NAME_MAX) : d);

/** Stroke settings with anything missing or out of range set back to its default. */
export function validStroke(raw: unknown): StrokeSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof StrokeSettings, unknown>>;
  const d = DEFAULT_STROKE;
  return {
    spacing: num(s.spacing, 0, MAX_BRUSH_SIDE, d.spacing),
    scatter: num(s.scatter, 0, MAX_BRUSH_SIDE, d.scatter),
    turn: oneOf(s.turn, ['off', 'flip', 'any'] as const, d.turn),
    density: num(s.density, 1, 100, d.density),
    align: oneOf(s.align, ['pointer', 'canvas', 'start'] as const, d.align),
    frames: oneOf(s.frames, ['stroke', 'frames'] as const, d.frames),
  };
}

/** A brush read back from storage or a file, or null when its pixels don't fit its size. */
export function validBrush(raw: unknown): LibBrush | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Partial<Record<keyof LibBrush, unknown>>;
  const w = num(b.w, 0, MAX_BRUSH_SIDE, 0);
  const h = num(b.h, 0, MAX_BRUSH_SIDE, 0);
  if (!w || !h || typeof b.id !== 'string' || !b.id || !Array.isArray(b.frames) || !b.frames.length) return null;
  const frames: Uint8ClampedArray[] = [];
  for (const f of b.frames.slice(0, MAX_BRUSH_FRAMES)) {
    const data = f instanceof Uint8ClampedArray ? f : f instanceof Uint8Array ? new Uint8ClampedArray(f.buffer, f.byteOffset, f.byteLength) : null;
    if (!data || data.length !== w * h * 4) return null;
    frames.push(data);
  }
  return { id: b.id, name: cleanName(b.name, 'Brush'), w, h, frames };
}

/** A set read back from storage, repaired where it can be (bad brushes are dropped), or null. */
export function validSet(raw: unknown): BrushSet | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Record<keyof BrushSet, unknown>>;
  if (typeof s.id !== 'string' || !s.id) return null;
  const brushes = Array.isArray(s.brushes) ? s.brushes.map(validBrush).filter((b): b is LibBrush => !!b) : [];
  const set: BrushSet = {
    id: s.id,
    name: cleanName(s.name, 'Brushes'),
    pick: oneOf(s.pick, ['one', 'random', 'order', 'pingpong'] as const, 'one'),
    color: oneOf(s.color, COLOR_MODES.map((m) => m.value), 'own'),
    stroke: validStroke(s.stroke),
    brushes,
    order: typeof s.order === 'number' && Number.isFinite(s.order) ? s.order : 0,
  };
  if (typeof s.starter === 'string' && s.starter) set.starter = s.starter;
  return set;
}

/** Frame k of a brush (frames go round, so a stroke can count on). */
export function brushFrame(b: LibBrush, k = 0): BrushPixels {
  const n = b.frames.length;
  return { width: b.w, height: b.h, data: b.frames[((k % n) + n) % n] };
}

/**
 * The frame a brush's thumbnail shows: an animated brush's fullest frame (the first with the most pixels), as one
 * that starts small, like a twinkle from a single pixel, would otherwise show as a dot.
 */
export function thumbFrame(b: LibBrush): number {
  if (b.frames.length < 2) return 0;
  const counts = b.frames.map((f) => {
    let n = 0;
    for (let i = 3; i < f.length; i += 4) if (f[i]) n++;
    return n;
  });
  return counts.indexOf(Math.max(...counts));
}

/**
 * What a brush's picture in the Brushes panel and the brush menu shows: frame k (by default its fullest, see
 * thumbFrame), cut down to the pixels that show on any of its frames. Some brushes keep see-through rows above the art
 * so their stamps line up along a stroke (grass, flowers): the picture leaves those out and frames the art.
 */
export function brushPicture(b: LibBrush, k = thumbFrame(b)): BrushPixels {
  const frames = b.frames.map((_, i) => brushFrame(b, i));
  // all the frames' bounds together, so an animated brush's frames stay lined up
  let r: { x: number; y: number; w: number; h: number } | null = null;
  for (const f of frames) {
    const q = opaqueBounds(f);
    if (!q) continue;
    if (!r) r = q;
    else {
      const x = Math.min(r.x, q.x);
      const y = Math.min(r.y, q.y);
      r = { x, y, w: Math.max(r.x + r.w, q.x + q.w) - x, h: Math.max(r.y + r.h, q.y + q.h) - y };
    }
  }
  const p = brushFrame(b, k);
  return r && (r.w < b.w || r.h < b.h) ? cropPixels(p, r) : p;
}

/**
 * The pixels a brush paints with in a colour mode: its own, every pixel the foreground colour, or its shades on the
 * foreground colour's ramp (`ramps` are the palette's; without them, or for a colour in none, the shades are free).
 */
export function brushPaint(p: BrushPixels, mode: ColorMode, fg: RGB, ramps: RampLookup | null = null): BrushPixels {
  switch (mode) {
    case 'tint':
      return tintPixels(p, fg.r, fg.g, fg.b);
    case 'ramp':
      return rampPixels(p, fg, ramps);
    default:
      return p;
  }
}

/** Brush colours this close in OKLab lightness count as one shade when they are ranked. */
const SAME_SHADE = 0.03;

/**
 * The brush in the foreground colour's ramp (a row of the Swatches panel): its colours ranked dark to light, the
 * colour it uses most painted in the foreground colour and each other one as many places along the ramp as it ranks
 * above or below that one, stopping at the ramp's ends. With the foreground colour in no ramp, each place is a free
 * shade of it instead (lighter ones turning warm, darker ones cool). Transparency is kept.
 */
export function rampPixels(p: BrushPixels, fg: RGB, ramps: RampLookup | null): BrushPixels {
  const d = p.data;
  const out = new Uint8ClampedArray(d);
  const count = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  if (!count.size) return { width: p.width, height: p.height, data: out };
  const shades = [...count.keys()].map((k) => ({ k, L: toOklab(unpackRGB(k))[0] })).sort((a, b) => a.L - b.L);
  const rank = new Map<number, number>();
  let r = 0;
  shades.forEach((s, i) => {
    if (i && s.L - shades[i - 1].L > SAME_SHADE) r++;
    rank.set(s.k, r);
  });
  let base = shades[0].k;
  for (const [k, n] of count) if (n > count.get(base)!) base = k;
  const memo = new Map<number, RGB>();
  const at = (off: number): RGB => {
    let c = memo.get(off);
    if (c) return c;
    c = ramps?.step(fg, off) ?? fg;
    if (!ramps?.find(fg)) for (let i = 0; i < Math.abs(off); i++) c = shadeColor(c, off > 0 ? 1 : -1);
    memo.set(off, c);
    return c;
  };
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = at(rank.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])! - rank.get(base)!);
    out[i] = c.r;
    out[i + 1] = c.g;
    out[i + 2] = c.b;
  }
  return { width: p.width, height: p.height, data: out };
}

/** A name not yet used among `taken`: the name itself, or with a number after it ("Grass 2"). */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const base = cleanName(name, 'Brushes');
  if (!used.has(base.toLowerCase())) return base;
  const stem = base.replace(/\s+\d+$/, '');
  for (let i = 2; ; i++) {
    const n = `${stem} ${i}`;
    if (!used.has(n.toLowerCase())) return n;
  }
}

/** Bytes a set's pixels take. */
export const setBytes = (s: BrushSet) => s.brushes.reduce((n, b) => n + b.frames.length * b.w * b.h * 4, 0);

/**
 * Where an animated brush's frames go when a click stamps them across animation frames, from frame `at` of `count`:
 * brush frame k on animation frame at + k. `add` frames are missing at the end; when they aren't to be added
 * (`grow` false) only the frames there are get one.
 */
export function acrossFrames(at: number, count: number, frames: number, grow: boolean): { targets: number[]; add: number } {
  const missing = Math.max(0, at + frames - count);
  const n = grow ? frames : Math.max(0, Math.min(frames, count - at));
  return { targets: Array.from({ length: n }, (_, k) => at + k), add: grow ? missing : 0 };
}
