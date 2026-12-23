// The brush library's data: brush sets, each with its brushes (one or more frames of pixels), how a stroke picks
// among them, how they are coloured and how they go down along a stroke. Pure: storage lives in io/brushstore.ts
// and the active brush in app/brushes.ts.
import { MAX_BRUSH_SIDE, tintPixels, type BrushPixels } from './brushes';
import type { RGB } from './color';
import type { AlignMode, PickMode, TurnMode } from './tips';

/**
 * How a set's brushes are coloured: in their own colours, or tinted with the foreground colour (shape and
 * transparency kept). A ramp mode (the brush's colours mapped onto the foreground colour's ramp) is to come: it is
 * one more entry here and in COLOR_MODES, and one more case in brushPaint.
 */
export type ColorMode = 'own' | 'tint';

export const COLOR_MODES: { value: ColorMode; label: string; tip: string }[] = [
  { value: 'own', label: 'Own colors', tip: 'The brush paints in its own colors' },
  { value: 'tint', label: 'Tint', tip: 'The brush paints in the foreground color, keeping its shape and transparency' },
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

/** The pixels a brush paints with in a colour mode: its own, or every pixel the foreground colour. */
export function brushPaint(p: BrushPixels, mode: ColorMode, fg: RGB): BrushPixels {
  switch (mode) {
    case 'tint':
      return tintPixels(p, fg.r, fg.g, fg.b);
    default:
      return p;
  }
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
