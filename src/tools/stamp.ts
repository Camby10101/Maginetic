// The custom brush as the brush, pencil, spray and eraser stamp it: in its set's colour mode (or tinted), turned for
// each symmetry image, with a preview under the pointer; and the stamps a stroke picks from when its set is picked at
// random, in order or back and forth.
import { activeBrush, brushOrient, paintPixels } from '../app/brushes';
import type { BrushSet, LibBrush } from '../core/brushlib';
import { brushFrame } from '../core/brushlib';
import { orientPixels, tintPixels, type BrushPixels } from '../core/brushes';
import { createCanvas } from '../core/canvas';
import { toHex, type RGB } from '../core/color';
import type { Rect } from '../core/geom';
import { swapsAxes } from '../core/symmetry';
import { patternPixels, Picker, scatterOne, seededRandom, type AlignMode, type PickMode, type ScatterOptions } from '../core/tips';
import type { CanvasView } from '../view/view';

/** A custom brush ready to stamp: its pixels and canvas in each orientation a symmetry image asks for. */
export class Stamp {
  readonly w: number;
  readonly h: number;
  private pix = new Map<number, BrushPixels>();
  private canvases = new Map<number, HTMLCanvasElement>();

  constructor(private base: BrushPixels) {
    this.w = base.width;
    this.h = base.height;
  }

  /** The stamp's pixels turned or flipped by a symmetry image's orientation. */
  pixels(o = 0): BrushPixels {
    let p = this.pix.get(o);
    if (!p) {
      p = orientPixels(this.base, o);
      this.pix.set(o, p);
    }
    return p;
  }

  canvas(o = 0): HTMLCanvasElement {
    let c = this.canvases.get(o);
    if (!c) {
      const p = this.pixels(o);
      const { canvas, ctx } = createCanvas(p.width, p.height);
      const img = ctx.createImageData(p.width, p.height);
      img.data.set(p.data);
      ctx.putImageData(img, 0, 0);
      c = canvas;
      this.canvases.set(o, c);
    }
    return c;
  }
}

const stamps = new Map<string, Stamp>();
let cachedBytes = 0;

function cached(key: string, make: () => BrushPixels): Stamp {
  let s = stamps.get(key);
  if (!s) {
    // brushes can be large: start again rather than keep every one ever used
    if (cachedBytes > 48 * 1024 * 1024) {
      stamps.clear();
      cachedBytes = 0;
    }
    s = new Stamp(make());
    stamps.set(key, s);
    cachedBytes += s.w * s.h * 4;
  }
  return s;
}

/**
 * The active custom brush as a stamp, or null when the tools use their own tips. `tint` paints every pixel in
 * one colour (black for masks and the eraser, where only the brush's shape counts); null keeps its colours.
 */
export function currentStamp(tint: RGB | null): Stamp | null {
  const b = activeBrush();
  if (!b) return null;
  const o = brushOrient();
  return cached(`${b.brush.id}|0|${o}|${tint ? toHex(tint) : ''}`, () => orientPixels(tint ? tintPixels(b.pixels, tint.r, tint.g, tint.b) : b.pixels, o));
}

/** Frame k of a brush as a stamp, painted in its set's colour mode (or flat, the shape alone) and turned. */
function stampOf(b: LibBrush, k: number, set: BrushSet, flat: boolean, fg: RGB, o: number): Stamp {
  const paint = flat ? 'flat' : set.color === 'own' ? 'own' : `${set.color}:${toHex(fg)}`;
  return cached(`${b.id}|${k}|${o}|${paint}`, () => orientPixels(paintPixels(brushFrame(b, k), set, fg, flat), o));
}

/** The active brush as its set paints it: in the set's colour mode, or flat (the shape alone, for masks and the eraser). */
export function activeStamp(flat: boolean, fg: RGB): Stamp | null {
  const b = activeBrush();
  return b ? stampOf(b.brush, 0, b.set, flat, fg, brushOrient()) : null;
}

/** The size of the active custom brush as it is turned now, or null. */
export function stampSize(): { w: number; h: number } | null {
  const s = currentStamp({ r: 0, g: 0, b: 0 });
  return s ? { w: s.w, h: s.h } : null;
}

/** How the custom brush goes down along a stroke: what to pick from and the set's stroke settings. */
export interface StampStroke {
  /** The brushes a stroke picks from, each as its frames (an animated brush has several, taken in turn). */
  brushes: Stamp[][];
  /** The brush picked in the library: where 'one', 'order' and 'pingpong' start. */
  first: number;
  pick: PickMode;
  /** Pixels between stamps; 0 stamps at every pixel. */
  spacing: number;
  scatter: ScatterOptions;
  align: AlignMode;
}

/** The active set's stamps and stroke settings for a stroke, or null when the tools use their own tips. */
export function strokeStamps(flat: boolean, fg: RGB): StampStroke | null {
  const a = activeBrush();
  if (!a) return null;
  const set = a.set;
  const o = brushOrient();
  // a set picked at random, in order or back and forth paints with all its brushes; otherwise only the one picked
  const list = set.pick === 'one' ? [a.brush] : set.brushes;
  const s = set.stroke;
  return {
    brushes: list.map((b) => b.frames.map((_, k) => stampOf(b, k, set, flat, fg, o))),
    first: set.pick === 'one' ? 0 : Math.max(0, list.indexOf(a.brush)),
    pick: set.pick,
    spacing: s.spacing,
    scatter: { amount: s.scatter, turn: s.turn, density: s.density / 100 },
    align: s.align,
  };
}

/**
 * The active brush's frames as stamps (in its set's colour mode, turned), when it is animated and its set stamps the
 * frames across animation frames; otherwise null (the frames take turns along the stroke).
 */
export function acrossFrameStamps(flat: boolean, fg: RGB): { stamps: Stamp[]; name: string; align: AlignMode } | null {
  const a = activeBrush();
  if (!a || a.brush.frames.length < 2 || a.set.stroke.frames !== 'frames') return null;
  const o = brushOrient();
  return { stamps: a.brush.frames.map((_, k) => stampOf(a.brush, k, a.set, flat, fg, o)), name: a.brush.name, align: a.set.stroke.align };
}

/** A stroke of one stamp, as the pencil's plotter takes it: one frame of an animated brush stamped across frames. */
export function singleStroke(st: Stamp, align: AlignMode): StampStroke {
  return { brushes: [[st]], first: 0, pick: 'one', spacing: 0, scatter: { amount: 0, turn: 'off', density: 1 }, align };
}

/**
 * What the pointer previews: the stroke's first stamp, or, for an animated brush stamped across frames (unless the
 * tool doesn't do that), its first frame, the one a click puts on this frame.
 */
export function previewStamps(flat: boolean, fg: RGB, across = true): StampStroke | null {
  const a = across ? acrossFrameStamps(flat, fg) : null;
  return a ? singleStroke(a.stamps[0], a.align) : strokeStamps(flat, fg);
}

/** Whether a stroke scatters its stamps at all. */
export const scatters = (s: StampStroke) => s.align === 'pointer' && (s.scatter.amount > 0 || s.scatter.turn !== 'off' || s.scatter.density < 1);

/** Where the brush tool puts a stamp centred on (x, y). */
export function brushStampRect(x: number, y: number, w: number, h: number): Rect {
  return { x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h };
}

/** Shows the stamp faintly where it would land, under the brush outline (turned by `o`). */
export function previewStamp(ctx: CanvasRenderingContext2D, view: CanvasView, stamp: Stamp, r: Rect, o = 0) {
  drawPreview(ctx, view, stamp.canvas(o), r);
}

function drawPreview(ctx: CanvasRenderingContext2D, view: CanvasView, img: CanvasImageSource, r: Rect) {
  const s = view.toScreen(r.x, r.y);
  const z = view.zoom;
  ctx.save();
  ctx.imageSmoothingEnabled = z < 1;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(img, Math.round(s.x), Math.round(s.y), Math.round(r.w * z), Math.round(r.h * z));
  ctx.restore();
}

/** The stamps of a stroke in turn: which brush and frame each puts down, and where scatter moves and turns it. */
export class StampSequence {
  private picker: Picker;
  /** Stamps each brush has put down: an animated brush shows its next frame each time it is picked. */
  private counts: number[];

  constructor(readonly s: StampStroke, private rnd: () => number) {
    this.picker = new Picker(s.brushes.length, s.pick, s.first, rnd);
    this.counts = s.brushes.map(() => 0);
  }

  /** The next stamp, or null when the set's density leaves it out. */
  next(): { st: Stamp; dx: number; dy: number; turn: number } | null {
    const i = Math.min(this.picker.next(), this.s.brushes.length - 1);
    const frames = this.s.brushes[i];
    const st = frames[this.counts[i]++ % frames.length];
    if (!scatters(this.s)) return { st, dx: 0, dy: 0, turn: 0 };
    const sc = scatterOne(this.rnd, this.s.scatter);
    return sc ? { st, dx: sc.dx, dy: sc.dy, turn: sc.o } : null;
  }
}

/** The randomness of a stroke's stamps: the preview and the stroke drawn with the same seed pick the same. */
export const stampRandom = (seed: number) => seededRandom(seed);

let lastPattern: { st: Stamp; key: string; canvas: HTMLCanvasElement } | null = null;

/**
 * Shows the stroke's first stamp faintly where it would land: the brush its set picks first and where scatter puts it
 * (the stroke drawn with the same seed starts the same), or the pattern a brush lined up with the canvas shows there.
 * `rectAt` places a w × h stamp on (x, y) the way the tool does.
 */
export function previewStroke(ctx: CanvasRenderingContext2D, view: CanvasView, s: StampStroke, seed: number, x: number, y: number, rectAt: (x: number, y: number, w: number, h: number) => Rect) {
  const first = new StampSequence(s, stampRandom(seed)).next();
  if (!first) return;
  const { st, turn } = first;
  const sw = swapsAxes(turn);
  const r = rectAt(x + first.dx, y + first.dy, sw ? st.h : st.w, sw ? st.w : st.h);
  if (s.align !== 'canvas') return previewStamp(ctx, view, st, r, turn);
  // lined up with the canvas: the part of the pattern under the pointer
  const key = `${((r.x % st.w) + st.w) % st.w},${((r.y % st.h) + st.h) % st.h}`;
  if (lastPattern?.st !== st || lastPattern.key !== key) {
    const p = patternPixels(st.pixels(0), r.x, r.y, 0, 0);
    const { canvas, ctx: c } = createCanvas(p.width, p.height);
    const img = c.createImageData(p.width, p.height);
    img.data.set(p.data);
    c.putImageData(img, 0, 0);
    lastPattern = { st, key, canvas };
  }
  drawPreview(ctx, view, lastPattern.canvas, r);
}

/** A canvas pattern of a stamp lined up with (ox, oy) (pattern alignment), cached per stamp, turn and origin. */
const patterns = new WeakMap<Stamp, Map<string, CanvasPattern>>();
export function stampPattern(ctx: CanvasRenderingContext2D, st: Stamp, o: number, ox: number, oy: number): CanvasPattern | null {
  let m = patterns.get(st);
  if (!m) {
    m = new Map();
    patterns.set(st, m);
  }
  const key = `${o}|${ox}|${oy}`;
  let p = m.get(key);
  if (!p) {
    const made = ctx.createPattern(st.canvas(o), 'repeat');
    if (!made) return null;
    made.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
    if (m.size > 64) m.clear();
    m.set(key, made);
    p = made;
  }
  return p;
}
