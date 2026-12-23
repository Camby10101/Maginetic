// Painting: the dab-based stroke engine and the tools built on it
// (brush, pixel pencil, eraser, clone stamp, healing brush, spot healing).
import type { App } from '../app/app';
import { currentSwatches, settings, toolOptions, type Symmetry } from '../app/settings';
import { cloneCanvas, createCanvas, scratchCanvas, type CanvasPair } from '../core/canvas';
import { hsvToRgb, luma, parseHex, rgbToHsv, toHex, type RGB } from '../core/color';
import { applyStroke } from '../core/compositor';
import type { Doc, StrokeLive } from '../core/doc';
import { clamp, inflate, intersect, snapOut, union, type Rect } from '../core/geom';
import { bestPatchOffset, seamlessClone } from '../core/heal';
import { isRaster, maskOrigin, type Layer, type RasterLayer } from '../core/layer';
import { ditherOn, toRGBs } from '../core/palette';
import { paletteShade, shadeColor as shadeFree, type RampLookup, type ShadeAmount } from '../core/ramp';
import { currentRampLookup } from '../app/ramps';
import { cleanLine, evenLinePoints, lineRatioLabel } from '../core/snap';
import { stampRectAt } from '../core/brushes';
import { composeOrient, mirrorImages, mirrorRect, swapsAxes, symmetryOrients } from '../core/symmetry';
import { newSeed, orientOffsets, patternPixels, pressureLevel, seededRandom, sprayPoints, textureStep, tipOffsets, tipOutline, TIP_SHAPES, type Offsets, type PressureDither } from '../core/tips';
import { toast } from '../ui/feedback';
import { brushPickerOpt, brushSetOpts, COLOR_OPT } from '../ui/brushpicker';
import type { CanvasView } from '../view/view';
import { stampAcrossFrames } from './framestamp';
import { acrossFrameStamps, activeStamp, brushStampRect, previewStamps, previewStroke, singleStroke, StampSequence, stampPattern, stampRandom, strokeStamps, type Stamp, type StampStroke } from './stamp';
import { Tool, type OptSpec, type ToolPointer } from './tool';

// ---------- dabs ----------

const dabCache = new Map<string, HTMLCanvasElement>();

/** A round brush tip of the given diameter and hardness, filled with `color`. */
export function getDab(diameter: number, hardness: number, color: string): HTMLCanvasElement {
  const d = Math.max(0.5, diameter);
  const hd = Math.round(clamp(hardness, 0, 1) * 100) / 100;
  const key = `${d.toFixed(2)}|${hd}|${color}`;
  const hit = dabCache.get(key);
  if (hit) return hit;
  if (dabCache.size > 48) dabCache.clear();
  const size = Math.ceil(d) + 2;
  const { canvas, ctx } = createCanvas(size, size);
  const c = size / 2;
  const r = d / 2;
  const m = /^#(..)(..)(..)$/.exec(color)!;
  const [cr, cg, cb] = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  if (hd >= 0.99) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(c, c, 0, c, c, r);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},1)`);
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = 0.5 + 0.5 * Math.cos(Math.PI * t);
      g.addColorStop(hd + (1 - hd) * t, `rgba(${cr},${cg},${cb},${a.toFixed(4)})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  dabCache.set(key, canvas);
  return canvas;
}

/** Rounds sizes into buckets so pressure strokes reuse a handful of dab images. */
export const bucket = (s: number) => (s <= 6 ? Math.max(0.5, Math.round(s * 4) / 4) : Math.pow(1.04, Math.round(Math.log(s) / Math.log(1.04))));

/** Draws a dab into ctx; returns the touched rect. */
function drawDab(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, hardness: number, color: string, alpha: number): Rect {
  const b = bucket(size);
  const dab = getDab(b, hardness, color);
  const k = size / b;
  const w = dab.width * k;
  const h = dab.height * k;
  const dx = x - w / 2;
  const dy = y - h / 2;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(dab, dx, dy, w, h);
  ctx.globalAlpha = 1;
  return { x: Math.floor(dx) - 1, y: Math.floor(dy) - 1, w: Math.ceil(w) + 3, h: Math.ceil(h) + 3 };
}

/**
 * Puts a custom brush down for a dab, turned to match its symmetry image (and scatter); returns the touched rect. A
 * pattern brush (`tile`: where the tile at its origin lands in this image) shows the pattern instead of following
 * the pointer.
 */
function stampDab(ctx: CanvasRenderingContext2D, d: Dab, tile: { x: number; y: number } | null): Rect | null {
  const c = d.custom;
  if (!c) return null;
  const o = composeOrient(d.orient ?? 0, c.turn);
  const img = c.st.canvas(o);
  const r = brushStampRect(d.x, d.y, img.width, img.height);
  ctx.globalAlpha = clamp(d.alpha, 0, 1);
  const fill = tile ? stampPattern(ctx, c.st, o, tile.x, tile.y) : null;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else ctx.drawImage(img, r.x, r.y);
  ctx.globalAlpha = 1;
  return r;
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** Where a pattern brush's tile at `origin` lands in a dab's symmetry image (null: the brush follows the pointer). */
function tileAt(origin: { x: number; y: number } | null, d: Dab, W: number, H: number): { x: number; y: number } | null {
  if (!origin || !d.custom) return null;
  const m = mirrorRect({ x: origin.x, y: origin.y, w: d.custom.st.w, h: d.custom.st.h }, d.orient ?? 0, W, H);
  return { x: Math.round(m.x), y: Math.round(m.y) };
}

/** An animated brush's frames for stamping across animation frames (see framestamp.ts). */
type AcrossFrames = NonNullable<ReturnType<typeof acrossFrameStamps>>;

/** Strokes wrap around the canvas edges while Tile Preview shows the copies (unless turned off). */
export function wrapPainting(doc: Doc): { w: number; h: number } | null {
  return doc.view.tilePreview && settings.wrapPaint ? { w: doc.width, h: doc.height } : null;
}

// ---------- stroke engine ----------

export interface Dab {
  x: number;
  y: number;
  size: number;
  alpha: number;
  pressure: number;
  /** How the symmetry image this dab belongs to turns and flips it (an index into ORIENTS; 0 for the stroke itself). */
  orient?: number;
  /** The custom brush this dab stamps (picked from its set) and how scatter turned it. */
  custom?: { st: Stamp; turn: number };
}

interface EngineOpts {
  /** Dab spacing as a fraction of the brush size. */
  spacing: number;
  /** 0..1: how much the stroke lags behind the pointer to smooth it. */
  smoothing: number;
  size: (pressure: number) => number;
  alpha: (pressure: number) => number;
  stamp: (d: Dab) => Rect | null;
  symmetry: Symmetry;
  docW: number;
  docH: number;
  /** Tile mode: dabs wrap around the canvas edges. */
  wrap?: boolean;
  /**
   * Places each dab before it is mirrored: custom brushes pick their stamp, scatter it and keep their pixels on the
   * pixel grid. Null leaves the dab out.
   */
  place?: (x: number, y: number) => { x: number; y: number; custom?: Dab['custom'] } | null;
}

/** Turns pointer samples into evenly spaced dabs. */
export class StrokeEngine {
  bounds: Rect | null = null;
  private last: { x: number; y: number; p: number } | null = null;
  private carry = 0;
  private sm: { x: number; y: number; p: number } | null = null;

  constructor(private o: EngineOpts) {}

  private stampAll(x: number, y: number, p: number): Rect | null {
    const size = this.o.size(p);
    const alpha = this.o.alpha(p);
    const { docW: W, docH: H } = this.o;
    let r: Rect | null = null;
    let custom: Dab['custom'];
    if (this.o.place) {
      const at = this.o.place(x, y);
      if (!at) return null;
      ({ x, y, custom } = at);
    }
    for (const { x: px, y: py, o: orient } of mirrorImages(x, y, this.o.symmetry, W, H)) {
      if (!this.o.wrap) {
        r = union(r, this.o.stamp({ x: px, y: py, size, alpha, pressure: p, orient, custom }));
        continue;
      }
      // the dab, plus its copies on the far side of any edge it hangs over
      const wx = mod(px, W);
      const wy = mod(py, H);
      const reach = size / 2 + 2;
      const xs = [wx, ...(wx < reach ? [wx + W] : []), ...(wx > W - reach ? [wx - W] : [])];
      const ys = [wy, ...(wy < reach ? [wy + H] : []), ...(wy > H - reach ? [wy - H] : [])];
      for (const sx of xs) for (const sy of ys) r = union(r, this.o.stamp({ x: sx, y: sy, size, alpha, pressure: p, orient, custom }));
    }
    this.bounds = union(this.bounds, r);
    return r;
  }

  begin(x: number, y: number, p: number, from?: { x: number; y: number }): Rect | null {
    this.carry = 0;
    if (from) {
      this.last = { x: from.x, y: from.y, p };
      this.sm = { x, y, p };
      const r = this.stampAll(from.x, from.y, p);
      return union(r, this.segment(x, y, p));
    }
    this.last = { x, y, p };
    this.sm = { x, y, p };
    return this.stampAll(x, y, p);
  }

  add(x: number, y: number, p: number): Rect | null {
    if (!this.sm) return null;
    const k = 1 - this.o.smoothing * 0.88;
    this.sm.x += (x - this.sm.x) * k;
    this.sm.y += (y - this.sm.y) * k;
    this.sm.p += (p - this.sm.p) * k;
    return this.segment(this.sm.x, this.sm.y, this.sm.p);
  }

  /** Finishes the stroke at the real pointer position (smoothing catches up). */
  end(x: number, y: number, p: number): Rect | null {
    if (!this.sm || this.o.smoothing <= 0) return null;
    return this.segment(x, y, p);
  }

  private segment(x: number, y: number, p: number): Rect | null {
    const a = this.last;
    if (!a) return null;
    const dx = x - a.x;
    const dy = y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return null;
    let r: Rect | null = null;
    let t = 0;
    let since = this.carry;
    for (let guard = 0; guard < 200000; guard++) {
      const pAt = a.p + (p - a.p) * (t / len);
      const step = Math.max(0.35, this.o.spacing * this.o.size(pAt));
      const need = step - since;
      if (t + need > len) {
        this.carry = since + (len - t);
        break;
      }
      t += need;
      since = 0;
      const f = t / len;
      r = union(r, this.stampAll(a.x + dx * f, a.y + dy * f, a.p + (p - a.p) * f));
    }
    this.last = { x, y, p };
    return r;
  }
}

// ---------- buffer-based painting ----------

/** The shared doc-sized stroke buffer, cleared for each stroke. */
function strokeBuffer(doc: Doc): CanvasPair {
  const c = scratchCanvas('stroke-buffer', doc.width, doc.height);
  c.ctx.clearRect(0, 0, c.canvas.width, c.canvas.height);
  return c;
}

/** Base for tools that paint into a stroke buffer which is composited live and committed on release. */
export abstract class BufferTool extends Tool {
  paints = true;
  brushCursor = true;
  protected live: StrokeLive | null = null;
  protected buf: CanvasPair | null = null;
  protected tgt: { layer: Layer; which: 'layer' | 'mask' } | null = null;
  protected bounds: Rect | null = null;
  protected lastEnd: { x: number; y: number } | null = null;

  /**
   * Starts a stroke. `crisp`: it puts down whole palette colours (the shading inks, ramp gradients), so a soft selection
   * edge cuts it at 50% (Selection.crisp) instead of blending it into in-between colours.
   */
  protected begin(mode: StrokeLive['mode'], opacity: number, maskValue = 1, needPixels = false, crisp = false): boolean {
    const doc = this.doc;
    if (!doc) return false;
    const t = this.app.paintTarget({ needPixels });
    if (!t) return false;
    this.tgt = t;
    this.buf = strokeBuffer(doc);
    this.bounds = null;
    const layer = t.layer;
    let m = mode;
    if (t.which === 'mask') m = 'mask';
    else if (m === 'paint' && isRaster(layer) && layer.alphaLocked) m = 'paint-atop';
    else if (m === 'erase' && isRaster(layer) && layer.alphaLocked) {
      toast('Transparency is locked on this layer.');
      return false;
    }
    const clip = doc.selection.active;
    const clipCanvas = clip && crisp ? doc.selection.crisp()?.canvas : undefined;
    this.live = { kind: 'stroke', layer, target: t.which, buffer: this.buf.canvas, mode: m, opacity, maskValue, clip, ...(clipCanvas ? { clipCanvas } : {}) };
    doc.live = this.live;
    return true;
  }

  protected touched(r: Rect | null) {
    if (!r || !this.doc) return;
    this.bounds = union(this.bounds, r);
    this.doc.markPixels(r);
  }

  /** Writes the stroke into the layer as one undoable step. */
  protected commit_(label: string, icon: string) {
    const doc = this.doc;
    const live = this.live;
    const tgt = this.tgt;
    this.live = null;
    if (!doc || !live || !tgt) return;
    doc.live = null;
    const b = this.bounds ? intersect(snapOut(this.bounds), doc.rect) : null;
    if (!b) {
      doc.markPixels(null);
      return;
    }
    const tx = doc.beginPixels(tgt.layer, tgt.which, b, label, icon);
    if (tx) {
      const layer = tgt.layer;
      const ctx = tgt.which === 'mask' ? layer.mask!.ctx : (layer as RasterLayer).ctx;
      const o = tgt.which === 'mask' ? maskOrigin(layer) : { x: (layer as RasterLayer).x, y: (layer as RasterLayer).y };
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, -o.x, -o.y);
      applyStroke(ctx, live, tx.rect, doc.selection);
      ctx.restore();
      tx.commit();
    } else {
      doc.markPixels(b);
    }
  }

  protected abort() {
    const doc = this.doc;
    if (doc && this.live) {
      doc.live = null;
      doc.markPixels(this.bounds);
    }
    this.live = null;
  }

  deactivate() {
    if (this.live) this.abort();
  }

  keyDown(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.live) {
      this.abort();
      this.pressed = false;
      return true;
    }
    return false;
  }
}

/** Size, opacity and pressure controls shared by soft brushes. */
const sizeOpt = (max = 2500): OptSpec => ({ type: 'number', key: 'size', label: 'Size', min: 1, max, log: true, unit: 'px', tip: 'Brush size ( [ and ] )' });
const pctOpt = (key: string, label: string, tip?: string): OptSpec => ({ type: 'number', key, label, min: 1, max: 100, unit: '%', tip });
const smoothOpt = (tip: string): OptSpec => ({ type: 'number', key: 'smoothing', label: 'Smooth', min: 0, max: 100, unit: '%', tip });

/** The pixel tip's shape, and the line tip's angle. */
const tipOpts = (shape: string): OptSpec[] => [
  { type: 'select', key: 'shape', label: 'Tip', tip: 'The pixel tip: a square, round, a plus, a diamond, a line at an angle or a hollow ring', options: TIP_SHAPES.map((t) => ({ value: t.value, label: t.label })), width: 86 },
  ...(shape === 'line' ? [{ type: 'number', key: 'angle', label: 'Angle', min: 0, max: 180, unit: '°', tip: "The line tip's angle: 0° lies flat, 45° rises to the right, 90° stands upright" } as OptSpec] : []),
];

const TEXTURE_OPT: OptSpec = { type: 'check', key: 'texture', label: 'Texture', tip: 'Light and dark texture: each pixel takes the color, or a shade darker or lighter, at random' };

const PRESSURE_OPT: OptSpec = {
  type: 'select',
  key: 'pressure',
  label: 'Pressure',
  tip: 'Pen pressure thins the stroke out in a dither pattern. The pixels it leaves out stay as they are, take the background color or a lighter shade (on masks they stay as they are).',
  options: [
    { value: 'off', label: 'Off' },
    { value: 'dither', label: 'Dither' },
    { value: 'bg', label: 'Dither to BG' },
    { value: 'shade', label: 'Dither to lighter' },
  ],
  width: 118,
};

const tipEdgeCache = new Map<string, [number, number, number, number][] | null>();

/** The outline of a pixel tip for the cursor, or null when it fills its square (the cursor draws the square). */
function tipEdges(shape: string, size: number, angle: number): [number, number, number, number][] | null {
  const n = Math.max(1, Math.round(size));
  const key = `${shape}|${n}|${angle}`;
  let e = tipEdgeCache.get(key);
  if (e === undefined) {
    const cells = tipOffsets(shape, n, angle);
    e = cells ? tipOutline(cells, n) : null;
    if (tipEdgeCache.size > 64) tipEdgeCache.clear();
    tipEdgeCache.set(key, e);
  }
  return e;
}

export class BrushTool extends BufferTool {
  readonly id: string = 'brush';
  readonly name: string = 'Brush';
  readonly icon: string = 'brush';
  readonly group: string = 'brush';
  hint = 'Drag to paint. Shift-click draws a straight line. Alt picks a color. [ ] change size.';
  altPicks = true;
  opts = toolOptions('brush', { size: 24, hardness: 80, opacity: 100, flow: 100, spacing: 12, smoothing: 15, pressureSize: true, pressureOpacity: false });
  private engine: StrokeEngine | null = null;
  /** The next stroke's seed: the preview shows the stamp a custom brush set will pick first. */
  private seed = newSeed();
  /** The document lastEnd belongs to: a line never starts from a point in another document. */
  private lastDoc: Doc | null = null;

  options(): OptSpec[] {
    // a custom brush has its own size and edges, and its set's spacing
    const custom = !!this.stamp();
    return [
      brushPickerOpt(this.app),
      ...(custom ? [] : [sizeOpt(), { type: 'number', key: 'hardness', label: 'Hardness', min: 0, max: 100, unit: '%' } as OptSpec]),
      { type: 'sep' },
      pctOpt('opacity', 'Opacity', 'Maximum stroke opacity (keys 1–0)'),
      pctOpt('flow', 'Flow', 'How fast paint builds up'),
      { type: 'number', key: 'smoothing', label: 'Smooth', min: 0, max: 100, unit: '%', tip: 'Stroke smoothing' },
      ...(custom ? [] : [{ type: 'number', key: 'spacing', label: 'Spacing', min: 1, max: 200, unit: '%' } as OptSpec]),
      { type: 'sep' },
      ...(custom ? [] : [{ type: 'toggle', key: 'pressureSize', icon: 'pressure', tip: 'Pen pressure controls size' } as OptSpec]),
      { type: 'toggle', key: 'pressureOpacity', icon: 'alpha', tip: 'Pen pressure controls opacity' },
      ...(custom && !this.flat() ? [COLOR_OPT] : []),
      ...(custom ? brushSetOpts() : []),
    ];
  }

  brushSize() {
    return this.opts.size;
  }

  /** Masks and the eraser take a custom brush's shape alone, not its colours. */
  protected flat(): boolean {
    const d = this.doc;
    return this.strokeMode() !== 'paint' || !!(d?.editMask && d.active?.mask);
  }

  /** The custom brush this tool stamps, or null for its round tip. */
  protected stamp(): Stamp | null {
    return activeStamp(this.flat(), this.strokeColor());
  }

  brushRect(x: number, y: number): Rect | null {
    const s = this.stamp();
    return s ? brushStampRect(x, y, s.w, s.h) : null;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const s = !this.pressed && view.pointer.inside && !view.spaceDown && this.strokeMode() === 'paint' ? previewStamps(this.flat(), this.strokeColor()) : null;
    if (s) previewStroke(ctx, view, s, this.seed, view.pointer.x, view.pointer.y, brushStampRect);
  }

  protected strokeMode(): StrokeLive['mode'] {
    return 'paint';
  }

  protected strokeColor(): RGB {
    return this.app.fg;
  }

  protected label() {
    return 'Brush';
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const color = this.strokeColor();
    // an animated brush whose set stamps across frames: a click stamps its frames on this frame and the next ones
    const across = p.shift ? null : acrossFrameStamps(this.flat(), color);
    if (across) {
      this.stampFrames(p, across);
      return;
    }
    if (!this.begin(this.strokeMode(), this.opts.opacity / 100, luma(color) / 255)) return;
    const dabColor = this.tgt!.which === 'mask' ? '#000000' : toHex(color);
    const hard = this.opts.hardness / 100;
    const o = this.opts;
    // a custom brush: its set picks, spaces, scatters and lines up the stamps
    const stroke = this.stamp() ? strokeStamps(this.flat(), color) : null;
    const seq = stroke ? new StampSequence(stroke, stampRandom(this.seed)) : null;
    const side = stroke ? Math.max(1, ...stroke.brushes.flat().map((st) => Math.max(st.w, st.h))) : 1;
    const W = doc.width;
    const H = doc.height;
    let origin: { x: number; y: number } | null = null;
    const tile = (d: Dab) => tileAt(origin, d, W, H);
    this.engine = new StrokeEngine({
      spacing: stroke ? Math.max(1, stroke.spacing) / side : o.spacing / 100,
      smoothing: o.smoothing / 100,
      size: stroke ? () => side : (pr) => o.size * (o.pressureSize ? Math.max(0.04, pr) : 1),
      alpha: (pr) => (o.flow / 100) * (o.pressureOpacity ? pr : 1),
      stamp: stroke ? (d) => stampDab(this.buf!.ctx, d, tile(d)) : (d) => drawDab(this.buf!.ctx, d.x, d.y, d.size, hard, dabColor, d.alpha),
      place: seq
        ? (x, y) => {
            const n = seq.next();
            if (!n) return null;
            const sw = swapsAxes(n.turn);
            const w = sw ? n.st.h : n.st.w;
            const h = sw ? n.st.w : n.st.h;
            // whole pixels: the stamp's box goes on the pixel grid
            const r = brushStampRect(x + n.dx, y + n.dy, w, h);
            if (stroke!.align !== 'pointer' && !origin) origin = stroke!.align === 'canvas' ? { x: 0, y: 0 } : { x: r.x, y: r.y };
            return { x: r.x + w / 2, y: r.y + h / 2, custom: { st: n.st, turn: n.turn } };
          }
        : undefined,
      symmetry: settings.symmetry,
      docW: doc.width,
      docH: doc.height,
      wrap: !!wrapPainting(doc),
    });
    const from = p.shift && this.lastEnd && this.lastDoc === doc ? this.lastEnd : undefined;
    this.touched(this.engine.begin(p.x, p.y, p.pressure, from));
    this.lastEnd = { x: p.x, y: p.y };
    this.lastDoc = doc;
  }

  /** Across frames: brush frame k stamped where the pointer went down, on animation frame k from this one (one undo step). */
  private stampFrames(p: ToolPointer, across: AcrossFrames) {
    const doc = this.doc!;
    const o = this.opts;
    const color = this.strokeColor();
    const W = doc.width;
    const H = doc.height;
    void stampAcrossFrames({
      app: this.app,
      doc,
      name: across.name,
      frames: across.stamps.length,
      label: `${this.label()} Across Frames`,
      icon: this.icon,
      mode: this.strokeMode() === 'erase' ? 'erase' : 'paint',
      opacity: o.opacity / 100,
      maskValue: luma(color) / 255,
      draw: (ctx, k) => {
        const st = across.stamps[k];
        let origin: { x: number; y: number } | null = null;
        const engine = new StrokeEngine({
          spacing: 1,
          smoothing: 0,
          size: () => Math.max(st.w, st.h),
          alpha: (pr) => (o.flow / 100) * (o.pressureOpacity ? pr : 1),
          stamp: (d) => stampDab(ctx, d, tileAt(origin, d, W, H)),
          place: (x, y) => {
            const r = brushStampRect(x, y, st.w, st.h);
            if (across.align !== 'pointer' && !origin) origin = across.align === 'canvas' ? { x: 0, y: 0 } : { x: r.x, y: r.y };
            return { x: r.x + st.w / 2, y: r.y + st.h / 2, custom: { st, turn: 0 } };
          },
          symmetry: settings.symmetry,
          docW: W,
          docH: H,
          wrap: !!wrapPainting(doc),
        });
        return engine.begin(p.x, p.y, p.pressure);
      },
    });
  }

  move(p: ToolPointer) {
    if (!this.engine || !this.live) return;
    this.touched(this.engine.add(p.x, p.y, p.pressure));
    this.lastEnd = { x: p.x, y: p.y };
  }

  up(p: ToolPointer) {
    if (!this.engine || !this.live) return;
    this.touched(this.engine.end(p.x, p.y, p.pressure));
    this.engine = null;
    this.seed = newSeed();
    this.commit_(this.label(), this.icon);
  }
}

// ---------- pixel pencil ----------

/** Shades a colour lighter or darker with the classic pixel-art hue shift. */
export function shadeColor(c: RGB, dir: 1 | -1): RGB {
  const hsv = rgbToHsv(c);
  const towards = dir > 0 ? 60 : 240;
  let dh = ((towards - hsv.h + 540) % 360) - 180;
  dh = clamp(dh, -8, 8);
  return hsvToRgb({
    h: (hsv.h + (hsv.s > 0.05 ? dh : 0) + 360) % 360,
    s: clamp(hsv.s + (dir > 0 ? -0.04 : 0.06), 0, 1),
    v: clamp(hsv.v + dir * 0.09, 0, 1),
  });
}

/** Pencil inks that paint an ordered dither pattern, by coverage. */
const DITHER_INKS: Record<string, number> = { dither: 0.5, dither25: 0.25, dither75: 0.75, dither12: 0.125 };

/** How the shading inks shade at first: 0.6.0's "Use swatches" box carries over, otherwise along the ramps. */
function shadeModeDefault(): string {
  return (settings.toolOptions.pencil as { onPalette?: unknown } | undefined)?.onPalette === true ? 'swatches' : 'ramps';
}

/** The shading inks' options: where the next shade comes from, and how far a free shade goes. */
function shadeOpts(mode: string): OptSpec[] {
  return [
    { type: 'seg', key: 'shade', label: 'Shade', options: [
      { value: 'ramps', label: 'Ramps', tip: 'One step along the color\'s ramp (the rows of the Swatches panel). Colors in no ramp shade freely.' },
      { value: 'swatches', label: 'Swatches', tip: 'To the next darker or lighter color of the Swatches panel, from any ramp' },
      { value: 'free', label: 'Free', tip: 'A new color: lighter and warmer, or darker and cooler' },
    ] },
    ...(mode === 'free'
      ? ([
          { type: 'number', key: 'shadeHue', label: 'Hue', min: 0, max: 45, unit: '°', tip: 'How far a step turns the hue: towards yellow when lighter, blue when darker' },
          { type: 'number', key: 'shadeValue', label: 'Value', min: 1, max: 50, unit: '%', tip: 'How much lighter or darker a step is' },
        ] as OptSpec[])
      : []),
  ];
}

export interface PlotterOptions {
  size: number;
  shape: string;
  pixelPerfect: boolean;
  ink: string;
  /** Second colour of the two-colour dither ink. */
  color2?: string;
  /** Shading inks step through these colours instead of shading freely. */
  shadePalette?: RGB[] | null;
  /** Shading inks move colours that are in one of these ramps one step along it (the ends stay as they are). */
  shadeRamps?: RampLookup | null;
  /** How far free shading moves a colour (colours in no ramp, or the Free shading mode). */
  shadeAmount?: ShadeAmount;
  /** Tile mode: pixels wrap around the canvas edges. */
  wrap?: { w: number; h: number } | null;
  /** A custom brush, stamped in place of the square or round tip. */
  stamp?: Stamp | null;
  /** The Line tip's angle in degrees: 0 lies flat, 45 rises to the right, 90 stands upright. */
  angle?: number;
  /** The light and dark texture: each pixel takes the paint colour, or it a shade lighter or darker, at random. */
  texture?: boolean;
  /**
   * Where the texture's and the pressure gaps' lighter and darker shades come from (Use swatches): one place along
   * the colour's ramp, else the next colour of these swatches. Without them the shades are free ones.
   */
  stepRamps?: RampLookup | null;
  stepPalette?: RGB[] | null;
  /**
   * Pen pressure as a dither level (see pressureLevel). The pixels the pattern leaves out stay as they are ('dither'),
   * take the second colour ('bg') or a shade lighter ('shade'). Inks other than Normal only thin out.
   */
  pressure?: PressureDither;
  /** Custom brushes along the stroke: a set to pick from, spacing, scatter and pattern alignment (in place of `stamp`). */
  stroke?: StampStroke | null;
  /** Seeds the stroke's randomness (texture, scatter, random picks): the same stroke drawn again comes out the same. */
  seed?: number;
}

/** A custom brush on its own, with no stroke settings: stamped at every pixel, following the pointer. */
const singleStamp = (st: Stamp): StampStroke => ({ brushes: [[st]], first: 0, pick: 'one', spacing: 0, scatter: { amount: 0, turn: 'off', density: 1 }, align: 'pointer' });

/** Plots single pixels with optional pixel-perfect corners, dithering and shading inks. */
export class PixelPlotter {
  private pts: { x: number; y: number }[] = [];
  private counts = new Map<number, number>();
  private shaded = new Set<number>();
  last: { x: number; y: number } | null = null;
  private offsets: Offsets | null;
  /** The tip turned for each symmetry image (only the line tip looks different turned). */
  private tips = new Map<number, Offsets | null>();
  /** The pen pressure of the point being plotted. */
  private pr = 1;
  private lastPr = 1;
  private seed: number;
  private stroke: StampStroke | null;
  /** Which brush of the set each stamp puts down, and where scatter moves it. */
  private seq: StampSequence | null = null;
  /** Where the last stamp went, for spacing. */
  private lastStamp: { x: number; y: number } | null = null;
  /** Where a pattern brush is lined up (pattern alignment), once the stroke has started. */
  private origin: { x: number; y: number } | null = null;
  /** What fills the gaps pen pressure leaves: nothing, the second colour or a lighter shade. */
  private gap: 'bg' | 'shade' | null = null;
  /** The paint colour a shade darker, as it is, and a shade lighter (the texture and the pressure gaps). */
  private shades: string[] = [];
  private steps = new Map<number, RGB>();

  constructor(
    private ctx: CanvasRenderingContext2D,
    private o: PlotterOptions,
    private color: string,
    private doc: Doc,
    private touched: (r: Rect) => void,
    private shadeSrc: { data: ImageData; x: number; y: number } | null,
  ) {
    this.offsets = tipOffsets(o.shape, o.size, o.angle ?? 0);
    this.seed = o.seed ?? newSeed();
    this.stroke = o.stroke ?? (o.stamp ? singleStamp(o.stamp) : null);
    if (this.stroke) this.seq = new StampSequence(this.stroke, stampRandom(this.seed));
    const pressure = o.pressure ?? 'off';
    // only Normal ink fills the gaps; the dither and shading inks just thin out
    if ((pressure === 'bg' && o.color2) || pressure === 'shade') this.gap = o.ink === 'normal' ? pressure : null;
    const base = parseHex(color) ?? { r: 0, g: 0, b: 0 };
    this.shades = [toHex(this.step(base, -1)), color, toHex(this.step(base, 1))];
  }

  /** Pixels are put down one by one (not as one rectangle or image) when the texture or pen pressure is on. */
  private get perPixel(): boolean {
    return !!this.o.texture || ((this.o.pressure ?? 'off') !== 'off' && pressureLevel(this.pr) < 1);
  }

  /**
   * A colour one shade lighter (+1) or darker (-1), for the texture and the pressure gaps: with Use swatches one place
   * along its ramp, or the next swatch for a colour in no ramp; otherwise the free hue-shifted shade.
   */
  private step(c: RGB, dir: 1 | -1): RGB {
    const key = ((c.r << 16) | (c.g << 8) | c.b) * 2 + (dir > 0 ? 1 : 0);
    let s = this.steps.get(key);
    if (!s) {
      const pal = this.o.stepPalette;
      // with swatches, the end of a ramp or of the palette stays as it is rather than leave the palette
      s = this.o.stepRamps?.step(c, dir) ?? (pal?.length ? (paletteShade(c, dir, pal, shadeColor) ?? c) : shadeColor(c, dir));
      this.steps.set(key, s);
    }
    return s;
  }

  /** The colour the tip paints pixel (px, py) with: the paint colour, or with the texture a shade of it. */
  private paint(px: number, py: number): string {
    return this.o.texture ? this.shades[textureStep(this.seed, px, py) + 1] : this.color;
  }

  /** The colour a pressure gap gets at (px, py), or null to leave it alone. */
  private gapColor(): string | null {
    return this.gap === 'bg' ? this.o.color2 ?? null : this.gap === 'shade' ? this.shades[2] : null;
  }

  /** A stamp pixel's colour: its own (or tint), shaded by the texture, or the pressure gap's colour; with its alpha. */
  private stampColor(d: Uint8ClampedArray, i: number, px: number, py: number, off: boolean, alpha: string): string {
    let c: RGB = { r: d[i], g: d[i + 1], b: d[i + 2] };
    if (off) c = this.gap === 'bg' ? parseHex(this.o.color2 ?? '') ?? c : this.step(c, 1);
    else if (this.o.texture) {
      const t = textureStep(this.seed, px, py);
      if (t) c = this.step(c, t);
    }
    return `rgba(${c.r},${c.g},${c.b},${alpha})`;
  }

  /** The tip as it lands in a symmetry image of orientation o. */
  private tipFor(o: number): Offsets | null {
    if (!o || !this.offsets) return this.offsets;
    let t = this.tips.get(o);
    if (t === undefined) {
      t = orientOffsets(this.offsets, Math.max(1, Math.round(this.o.size)), o);
      this.tips.set(o, t);
    }
    return t;
  }

  private footprint(x: number, y: number): Rect {
    const n = this.o.size;
    const off = Math.floor((n - 1) / 2);
    return { x: x - off, y: y - off, w: n, h: n };
  }

  /** The colour a shading ink puts on (px, py), or null to leave the pixel alone. */
  private shadeAt(px: number, py: number, dir: 1 | -1): string | null {
    const s = this.shadeSrc;
    if (!s) return null;
    const key = py * 65536 + px;
    if (this.shaded.has(key)) return null;
    const lx = px - s.x;
    const ly = py - s.y;
    if (lx < 0 || ly < 0 || lx >= s.data.width || ly >= s.data.height) return null;
    const i = (ly * s.data.width + lx) * 4;
    const alpha = s.data.data[i + 3];
    if (alpha === 0) return null;
    this.shaded.add(key);
    let from = { r: s.data.data[i], g: s.data.data[i + 1], b: s.data.data[i + 2] };
    const ramps = this.o.shadeRamps;
    // a half see-through pixel's colour comes back from the canvas rounded: near a ramp colour, it is that colour
    const faint = ramps && alpha < 255 ? ramps.findFaint(from, alpha) : null;
    if (faint) from = ramps!.ramps[faint.ramp][faint.index];
    const pal = this.o.shadePalette;
    // a colour in a ramp moves one step along it; others shade as the mode says
    const c = ramps?.step(from, dir) ?? (pal?.length ? paletteShade(from, dir, pal, shadeColor) : shadeFree(from, dir, this.o.shadeAmount));
    // (the end of a ramp, or black and white, can't go further: the pixel is left alone)
    return c && (c.r !== from.r || c.g !== from.g || c.b !== from.b) ? toHex(c) : null;
  }

  private plotOne(x: number, y: number, offsets = this.offsets) {
    const f = this.footprint(x, y);
    const ink = this.o.ink;
    const ctx = this.ctx;
    const wrap = this.o.wrap;
    if (ink === 'normal' && !offsets && !wrap && !this.perPixel) {
      ctx.fillStyle = this.color;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      this.touched(f);
      return;
    }
    const cells: Offsets = offsets ?? [];
    if (!offsets) for (let yy = 0; yy < f.h; yy++) for (let xx = 0; xx < f.w; xx++) cells.push([xx, yy]);
    const level = DITHER_INKS[ink];
    const pl = (this.o.pressure ?? 'off') === 'off' ? 1 : pressureLevel(this.pr);
    const gap = this.gapColor();
    for (const [cx, cy] of cells) {
      let px = f.x + cx;
      let py = f.y + cy;
      if (wrap) {
        px = mod(px, wrap.w);
        py = mod(py, wrap.h);
      }
      // pen pressure: the dither pattern of its level decides, and the pixels it leaves out are gaps
      const off = pl < 1 && !ditherOn(pl, px, py);
      if (off && !gap) continue;
      if (level !== undefined && !ditherOn(level, px, py)) continue;
      if (ink === 'lighten' || ink === 'darken') {
        const c = this.shadeAt(px, py, ink === 'lighten' ? 1 : -1);
        if (!c) continue;
        ctx.fillStyle = c;
      } else if (ink === 'dither2') {
        ctx.fillStyle = ditherOn(0.5, px, py) ? this.color : (this.o.color2 ?? this.color);
      } else {
        ctx.fillStyle = off ? gap! : this.paint(px, py);
      }
      ctx.fillRect(px, py, 1, 1);
    }
    if (!wrap) return this.touched(f);
    const wx = mod(f.x, wrap.w);
    const wy = mod(f.y, wrap.h);
    // a footprint over an edge lands in pieces on both sides
    this.touched(wx + f.w <= wrap.w && wy + f.h <= wrap.h ? { x: wx, y: wy, w: f.w, h: f.h } : { x: 0, y: 0, w: wrap.w, h: wrap.h });
  }

  /**
   * Puts the custom brush down on pixel (x, y), and its mirror images turned to match: spaced out, picked from its
   * set, scattered and lined up as the set says (scatter happens before symmetry, so the images mirror it). `free`
   * (spray dots) skips the spacing.
   */
  private plotStamp(x: number, y: number, s: StampStroke, free = false) {
    if (!free) {
      const l = this.lastStamp;
      if (l && s.spacing > 0 && Math.hypot(x - l.x, y - l.y) < s.spacing) return;
      this.lastStamp = { x, y };
    }
    const next = this.seq!.next();
    if (!next) return;
    const { st, turn } = next;
    x += next.dx;
    y += next.dy;
    const sw = swapsAxes(turn);
    const r = stampRectAt(x, y, sw ? st.h : st.w, sw ? st.w : st.h);
    // a pattern brush shows the brush tiled from the canvas corner or the stroke's first stamp
    if (s.align !== 'pointer' && !this.origin) this.origin = s.align === 'canvas' ? { x: 0, y: 0 } : { x: r.x, y: r.y };
    const W = this.doc.width;
    const H = this.doc.height;
    for (const o of symmetryOrients(settings.symmetry)) {
      const m = mirrorRect(r, o, W, H);
      const t = composeOrient(o, turn);
      let pat: { x: number; y: number } | null = null;
      if (this.origin) {
        // the tile at the origin, mirrored: the pattern lines up in every image
        const tile = mirrorRect({ x: this.origin.x, y: this.origin.y, w: r.w, h: r.h }, o, W, H);
        pat = { x: Math.round(tile.x), y: Math.round(tile.y) };
      }
      this.stampOne(Math.round(m.x), Math.round(m.y), st, t, pat);
    }
  }

  private stampOne(x: number, y: number, st: Stamp, o: number, pat: { x: number; y: number } | null) {
    const ink = this.o.ink;
    const ctx = this.ctx;
    const wrap = this.o.wrap;
    const base = st.pixels(o);
    const f = { x, y, w: base.width, h: base.height };
    if (ink === 'normal' && !wrap && !this.perPixel) {
      const fill = pat ? stampPattern(ctx, st, o, pat.x, pat.y) : null;
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, f.w, f.h);
      } else ctx.drawImage(st.canvas(o), x, y);
      this.touched(f);
      return;
    }
    // dithered, shaded, textured, under pen pressure or wrapping: pixel by pixel, wherever the brush has paint
    const p = pat ? patternPixels(base, x, y, pat.x, pat.y) : base;
    const level = DITHER_INKS[ink];
    const bg = ink === 'dither2' && this.o.color2 ? parseHex(this.o.color2) : null;
    const pl = (this.o.pressure ?? 'off') === 'off' ? 1 : pressureLevel(this.pr);
    const gap = !!this.gapColor();
    for (let yy = 0; yy < p.height; yy++) {
      for (let xx = 0; xx < p.width; xx++) {
        const i = (yy * p.width + xx) * 4;
        const a = p.data[i + 3];
        if (!a) continue;
        let px = x + xx;
        let py = y + yy;
        if (wrap) {
          px = mod(px, wrap.w);
          py = mod(py, wrap.h);
        }
        const off = pl < 1 && !ditherOn(pl, px, py);
        if (off && !gap) continue;
        if (level !== undefined && !ditherOn(level, px, py)) continue;
        const alpha = (a / 255).toFixed(3);
        const own = `rgba(${p.data[i]},${p.data[i + 1]},${p.data[i + 2]},${alpha})`;
        if (ink === 'lighten' || ink === 'darken') {
          const c = this.shadeAt(px, py, ink === 'lighten' ? 1 : -1);
          if (!c) continue;
          ctx.fillStyle = c;
        } else if (ink === 'dither2') {
          // the background colour's pixels keep the brush's alpha too, so a soft edge stays soft
          ctx.fillStyle = ditherOn(0.5, px, py) || !bg ? own : `rgba(${bg.r},${bg.g},${bg.b},${alpha})`;
        } else {
          ctx.fillStyle = off || this.o.texture ? this.stampColor(p.data, i, px, py, off, alpha) : own;
        }
        ctx.fillRect(px, py, 1, 1);
      }
    }
    if (!wrap) return this.touched(f);
    const wx = mod(f.x, wrap.w);
    const wy = mod(f.y, wrap.h);
    this.touched(wx + f.w <= wrap.w && wy + f.h <= wrap.h ? { x: wx, y: wy, w: f.w, h: f.h } : { x: 0, y: 0, w: wrap.w, h: wrap.h });
  }

  /**
   * The pixel the tip goes on in each symmetry image of pixel (x, y), and how that image turns it. The tip's square
   * is mirrored as a whole: a tip of even size has its extra row and column right and below its pixel, so its mirror
   * image is not simply the tip put down on the mirrored pixel.
   */
  private images(x: number, y: number): [number, number, number][] {
    const f = this.footprint(x, y);
    return symmetryOrients(settings.symmetry).map((o) => {
      const m = mirrorRect(f, o, this.doc.width, this.doc.height);
      return [Math.round(m.x) + x - f.x, Math.round(m.y) + y - f.y, o];
    });
  }

  private plot(x: number, y: number) {
    if (this.stroke) return this.plotStamp(x, y, this.stroke);
    for (const [ix, iy, o] of this.images(x, y)) this.plotOne(ix, iy, this.tipFor(o));
  }

  private unplot(x: number, y: number) {
    const wrap = this.o.wrap;
    for (let [ix, iy] of this.images(x, y)) {
      if (wrap) {
        ix = mod(ix, wrap.w);
        iy = mod(iy, wrap.h);
      }
      this.ctx.clearRect(ix, iy, 1, 1);
      this.touched({ x: ix, y: iy, w: 1, h: 1 });
    }
  }

  /** One dot of the spray: the tip or custom brush on (x, y) at this pen pressure, with no spacing or corner clean-up. */
  dot(x: number, y: number, pressure = 1) {
    this.pr = pressure;
    if (this.stroke) this.plotStamp(x, y, this.stroke, true);
    else for (const [ix, iy, o] of this.images(x, y)) this.plotOne(ix, iy, this.tipFor(o));
  }

  point(x: number, y: number, pressure = 1) {
    this.pr = pressure;
    this.lastPr = pressure;
    const key = y * 65536 + x;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    this.pts.push({ x, y });
    this.plot(x, y);
    if (this.o.pixelPerfect && this.o.size === 1 && this.o.ink !== 'lighten' && this.o.ink !== 'darken' && this.pts.length >= 3) {
      const n = this.pts.length;
      const a = this.pts[n - 3];
      const b = this.pts[n - 2];
      const c = this.pts[n - 1];
      const corner = (a.x === b.x || a.y === b.y) && (c.x === b.x || c.y === b.y) && a.x !== c.x && a.y !== c.y;
      const bk = b.y * 65536 + b.x;
      if (corner && this.counts.get(bk) === 1) {
        this.unplot(b.x, b.y);
        this.counts.delete(bk);
        this.pts.splice(n - 2, 1);
      }
    }
    this.last = { x, y };
  }

  /** Bresenham line from the last point to (x1, y1), the pen pressure going evenly from the last point's to `pressure`. */
  lineTo(x1: number, y1: number, pressure = 1) {
    if (!this.last) {
      this.point(x1, y1, pressure);
      return;
    }
    let { x: x0, y: y0 } = this.last;
    if (x0 === x1 && y0 === y1) return;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    const p0 = this.lastPr;
    const steps = Math.max(dx, -dy);
    // a line tip moved one pixel diagonally leaves a gap beside it (like a calligraphy pen): go round the corner
    const corners = this.o.shape === 'line' && !!this.offsets && !this.stroke;
    let err = dx + dy;
    for (let i = 1; i <= 100000; i++) {
      const pr = p0 + (pressure - p0) * Math.min(1, i / steps);
      const e2 = 2 * err;
      let stepped = false;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
        stepped = true;
      }
      if (e2 <= dx) {
        err += dx;
        if (stepped && corners) this.point(x0, y0, pr);
        y0 += sy;
      }
      this.point(x0, y0, pr);
      if (x0 === x1 && y0 === y1) break;
    }
  }
}

export class PencilTool extends BufferTool {
  readonly id: string = 'pencil';
  readonly name: string = 'Pencil';
  readonly icon: string = 'pencil';
  readonly group: string = 'brush';
  hint = 'Hard-edged pixel painting. Shift-click draws a line, Ctrl+Shift-click a clean one (2:1, 3:1…). Pixel-perfect removes doubled corners.';
  altPicks = true;
  opts = toolOptions('pencil', { size: 1, shape: 'square', opacity: 100, pixelPerfect: true, ink: 'normal', shade: shadeModeDefault(), shadeHue: 8, shadeValue: 9, onPalette: false, smoothing: 0, angle: 45, texture: false, pressure: 'off' });
  protected plotter: PixelPlotter | null = null;
  /** An animated brush whose set stamps across frames does so with a click (the spray only sprays). */
  protected acrossFrames = true;
  /** The next stroke's seed: the preview shows the stamp a custom brush set will pick first, and the texture repeats. */
  protected seed = newSeed();
  /** The smoothed pointer position the stroke follows (see the Smooth option). */
  private sm: { x: number; y: number } | null = null;
  /** A fresh plotter for this stroke's colour and ink (a line being dragged out is redrawn with a new one). */
  private newPlotter: (() => PixelPlotter) | null = null;
  /**
   * The Shift-click line from the last point, while the button is held: dragging moves its end, and Ctrl
   * snaps it to the nearest clean ratio. `ratio` labels it ("2:1") while its steps are even.
   */
  private line: { from: { x: number; y: number }; x: number; y: number; snap: boolean; ratio: string | null } | null = null;
  /** The document lastEnd belongs to: a line never starts from a point in another document. */
  private lastDoc: Doc | null = null;

  options(): OptSpec[] {
    // a custom brush has its own size and shape
    const custom = !!this.stamp();
    const mask = this.onMask();
    const shading = this.opts.ink === 'lighten' || this.opts.ink === 'darken';
    return [
      brushPickerOpt(this.app),
      ...(custom
        ? []
        : ([
            { type: 'number', key: 'size', label: 'Size', min: 1, max: 128, unit: 'px', tip: 'Pencil size ( [ and ] )' },
            ...tipOpts(this.opts.shape),
          ] as OptSpec[])),
      { type: 'sep' },
      pctOpt('opacity', 'Opacity'),
      { type: 'select', key: 'ink', label: 'Ink', tip: 'How the pencil puts pixels down', options: [
        { value: 'normal', label: 'Normal' },
        { value: 'dither12', label: 'Dither 12.5%', sep: true },
        { value: 'dither25', label: 'Dither 25%' },
        { value: 'dither', label: 'Dither 50% (checker)' },
        { value: 'dither75', label: 'Dither 75%' },
        { value: 'dither2', label: 'Dither FG + BG' },
        { value: 'lighten', label: 'Shade lighter', sep: true },
        { value: 'darken', label: 'Shade darker' },
      ], width: 150 },
      ...(shading ? shadeOpts(this.opts.shade) : []),
      ...(custom ? (mask ? [] : [COLOR_OPT]) : [{ type: 'check', key: 'pixelPerfect', label: 'Pixel-perfect', tip: 'Removes L-shaped corners from 1px lines' } as OptSpec]),
      ...(custom ? this.setOpts() : []),
      // the texture is colours: masks take the pressure dither alone
      ...(mask ? [] : [TEXTURE_OPT]),
      ...(!mask && this.opts.texture && !shading
        ? [{ type: 'check', key: 'onPalette', label: 'Use swatches', tip: "The texture takes the next darker and lighter colors of the Swatches panel: along the color's ramp when it is in one" } as OptSpec]
        : []),
      PRESSURE_OPT,
      smoothOpt('Steadies the stroke: it trails the pointer and smooths out wobbles'),
    ];
  }

  /** The custom brush's set options in the options bar. */
  protected setOpts(): OptSpec[] {
    return brushSetOpts();
  }

  protected onMask(): boolean {
    const d = this.doc;
    return !!(d?.editMask && d.active?.mask);
  }

  /** Masks and the eraser take a custom brush's shape alone, not its colours. */
  protected flat(): boolean {
    return this.mode() !== 'paint' || this.onMask();
  }

  /** The custom brush this tool stamps, or null for its own tip. */
  stamp(): Stamp | null {
    return activeStamp(this.flat(), this.colorFor());
  }

  brushRect(x: number, y: number): Rect | null {
    const s = this.stamp();
    return s ? stampRectAt(Math.floor(x), Math.floor(y), s.w, s.h) : null;
  }

  brushEdges(): [number, number, number, number][] | null {
    return tipEdges(this.opts.shape, this.opts.size, this.opts.angle ?? 45);
  }

  /**
   * What the plotter takes besides the pencil's own options: the tip's angle, the texture, pen pressure and the
   * custom brush's set. Masks and the eraser only take the pressure dither (the rest are colours).
   */
  protected plotterExtras(): Partial<PlotterOptions> {
    const o = this.opts;
    const paint = !this.flat();
    const pressure = (o.pressure ?? 'off') as PressureDither;
    const swatches = paint && !!o.onPalette;
    return {
      angle: o.angle ?? 45,
      texture: paint && !!o.texture,
      stepRamps: swatches ? currentRampLookup() : null,
      stepPalette: swatches ? toRGBs(currentSwatches()) : null,
      pressure: pressure === 'off' || paint ? pressure : 'dither',
      stroke: strokeStamps(this.flat(), this.colorFor()),
      seed: this.seed,
    };
  }

  /** The stroke's first pixel (the spray starts spraying instead). */
  protected firstPoint(p: ToolPointer, x: number, y: number) {
    this.plotter!.point(x, y, p.pressure);
  }

  optionChanged(key: string) {
    // the swatches box only belongs to the shading inks
    if (key === 'ink') this.app.events.emit('tool', undefined);
  }

  brushSize() {
    return this.opts.size;
  }

  brushSquare() {
    return true;
  }

  protected colorFor(): RGB {
    return this.app.fg;
  }

  protected mode(): StrokeLive['mode'] {
    return 'paint';
  }

  protected label() {
    return 'Pencil';
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const color = this.colorFor();
    const shading = this.mode() === 'paint' && (this.opts.ink === 'lighten' || this.opts.ink === 'darken');
    if (shading && doc.editMask && doc.active?.mask) {
      toast('The shading inks change colors, and a mask has none. Paint on the layer, or pick another ink.');
      this.pressed = false;
      return;
    }
    // an animated brush whose set stamps across frames: a click stamps its frames on this frame and the next ones
    const across = p.shift || !this.acrossFrames ? null : acrossFrameStamps(this.flat(), color);
    if (across) {
      this.stampFrames(p, across);
      return;
    }
    // the shading inks change colours, never how see-through a pixel is: painted atop the layer, a half see-through
    // pixel keeps its alpha. They put down whole shades, so a soft selection edge cuts them rather than blending them.
    if (!this.begin(shading ? 'paint-atop' : this.mode(), this.opts.opacity / 100, luma(color) / 255, false, shading)) return;
    let shade: { data: ImageData; x: number; y: number } | null = null;
    const layer = this.tgt!.layer;
    if ((this.opts.ink === 'lighten' || this.opts.ink === 'darken') && this.tgt!.which === 'layer' && isRaster(layer)) {
      shade = { data: layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height), x: layer.x, y: layer.y };
    }
    const mask = this.tgt!.which === 'mask';
    const hex = mask ? '#000000' : toHex(color);
    const ink = this.mode() === 'erase' ? 'normal' : this.opts.ink;
    const stamp = this.stamp();
    const opts: PlotterOptions = {
      size: this.opts.size,
      shape: this.opts.shape,
      pixelPerfect: this.opts.pixelPerfect && !stamp,
      ink,
      // on a mask the two colours are both "paint": the pattern alone decides
      color2: mask ? undefined : toHex(this.app.bg),
      shadePalette: this.opts.shade === 'swatches' ? toRGBs(currentSwatches()) : null,
      shadeRamps: this.opts.shade === 'ramps' ? currentRampLookup() : null,
      shadeAmount: { hue: this.opts.shadeHue, value: this.opts.shadeValue / 100 },
      wrap: wrapPainting(doc),
      stamp,
      ...this.plotterExtras(),
    };
    const ctx = this.buf!.ctx;
    this.newPlotter = () => new PixelPlotter(ctx, opts, hex, doc, (r) => this.touched(r), shade);
    this.plotter = this.newPlotter();
    this.sm = { x: p.x, y: p.y };
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    if (p.shift && this.lastEnd && this.lastDoc === doc) {
      this.line = { from: { ...this.lastEnd }, x, y, snap: p.ctrl, ratio: null };
      this.drawLine();
    } else {
      this.line = null;
      this.firstPoint(p, x, y);
    }
  }

  /** Across frames: brush frame k stamped where the pointer went down, on animation frame k from this one (one undo step). */
  private stampFrames(p: ToolPointer, across: AcrossFrames) {
    const doc = this.doc!;
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    const color = this.colorFor();
    const erase = this.mode() === 'erase';
    // the shading inks shade the layer as it is: across frames each frame's stamp goes down in its own colors
    const ink = erase || this.opts.ink === 'lighten' || this.opts.ink === 'darken' ? 'normal' : this.opts.ink;
    void stampAcrossFrames({
      app: this.app,
      doc,
      name: across.name,
      frames: across.stamps.length,
      label: `${this.label()} Across Frames`,
      icon: this.icon,
      mode: erase ? 'erase' : 'paint',
      opacity: this.opts.opacity / 100,
      maskValue: luma(color) / 255,
      draw: (ctx, k, which) => {
        const mask = which === 'mask';
        let r: Rect | null = null;
        const opts: PlotterOptions = {
          size: this.opts.size,
          shape: this.opts.shape,
          pixelPerfect: false,
          ink,
          color2: mask ? undefined : toHex(this.app.bg),
          shadePalette: null,
          wrap: wrapPainting(doc),
          stamp: across.stamps[k],
          ...this.plotterExtras(),
          stroke: singleStroke(across.stamps[k], across.align),
        };
        new PixelPlotter(ctx, opts, mask ? '#000000' : toHex(color), doc, (t) => (r = union(r, t)), null).point(x, y, p.pressure);
        return r;
      },
    });
  }

  /**
   * Draws the Shift-click line from the last point to the pointer, over the version drawn before: in even
   * steps, or snapped to the nearest clean ratio (1:1, 2:1, 3:1…) a whole number of steps long.
   */
  private drawLine() {
    const l = this.line;
    const doc = this.doc;
    if (!l || !doc || !this.buf || !this.newPlotter) return;
    // the stroke so far is only the line: wipe it and plot it afresh (pixel-perfect and shading start over too)
    if (this.bounds) {
      const b = this.bounds;
      this.buf.ctx.clearRect(b.x, b.y, b.w, b.h);
      doc.markPixels(b);
    }
    const pts = l.snap ? cleanLine(l.from.x, l.from.y, l.x, l.y).points : evenLinePoints(l.from.x, l.from.y, l.x, l.y);
    const plotter = this.newPlotter();
    for (const [x, y] of pts) plotter.point(x, y);
    this.plotter = plotter;
    const [ex, ey] = pts[pts.length - 1];
    l.ratio = lineRatioLabel(ex - l.from.x, ey - l.from.y);
    this.view.requestOverlay();
  }

  move(p: ToolPointer) {
    if (!this.plotter || !this.live) return;
    const l = this.line;
    if (!l && this.sm) {
      // smoothing: the stroke closes only part of the gap to the pointer each time
      const k = 1 - ((this.opts.smoothing ?? 0) / 100) * 0.88;
      this.sm.x += (p.x - this.sm.x) * k;
      this.sm.y += (p.y - this.sm.y) * k;
      p = { ...p, x: this.sm.x, y: this.sm.y };
    }
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    if (l) {
      if (x === l.x && y === l.y && p.ctrl === l.snap) return;
      Object.assign(l, { x, y, snap: p.ctrl });
      this.drawLine();
      return;
    }
    this.plotter.lineTo(x, y, p.pressure);
  }

  up(p?: ToolPointer) {
    if (!this.plotter || !this.live) return;
    // a smoothed stroke catches up with the pointer where it was let go
    if (p && !this.line && this.opts.smoothing > 0) this.plotter.lineTo(Math.floor(p.x), Math.floor(p.y), p.pressure);
    this.sm = null;
    this.lastEnd = this.plotter.last;
    this.lastDoc = this.doc;
    this.plotter = null;
    this.line = null;
    this.seed = newSeed();
    this.commit_(this.label(), this.icon);
  }

  keyDown(e: KeyboardEvent): boolean {
    if (super.keyDown(e)) {
      // Escape dropped the stroke
      this.line = null;
      return true;
    }
    if (e.key !== 'Control' && e.key !== 'Meta') return false;
    const l = this.line;
    if (l && this.pressed && this.live) {
      if (!e.repeat && !l.snap) {
        l.snap = true;
        this.drawLine();
      }
      return true;
    }
    // Ctrl joining a held Shift asks for a clean line: keep the temporary Move tool out of the way
    return e.shiftKey;
  }

  keyUp(e: KeyboardEvent): boolean {
    const l = this.line;
    if ((e.key === 'Control' || e.key === 'Meta') && l?.snap && this.pressed && this.live) {
      l.snap = false;
      this.drawLine();
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (this.line?.ratio && this.pressed && this.live) view.showCursorLabel(this.line.ratio);
    const s = !this.pressed && view.pointer.inside && !view.spaceDown && this.mode() === 'paint' ? previewStamps(this.flat(), this.colorFor(), this.acrossFrames) : null;
    if (s) previewStroke(ctx, view, s, this.seed, Math.floor(view.pointer.x), Math.floor(view.pointer.y), stampRectAt);
  }
}

// ---------- eraser ----------

export class EraserTool extends BrushTool {
  readonly id = 'eraser';
  readonly name = 'Eraser';
  readonly icon = 'eraser';
  readonly group = 'eraser';
  hint = 'Drag to erase to transparency. On a mask it paints the background color.';
  altPicks = false;
  opts = toolOptions('eraser', { size: 40, hardness: 70, opacity: 100, flow: 100, spacing: 12, smoothing: 10, pressureSize: true, pressureOpacity: false, mode: 'brush', shape: 'square', angle: 45 });
  private pencil: PencilTool;

  constructor(app: App) {
    super(app);
    this.pencil = new PencilTool(app);
    // it only ever erases, so it never previews a custom brush in colour
    (this.pencil as unknown as { mode: () => string }).mode = () => 'erase';
  }

  options(): OptSpec[] {
    const base = super.options().filter((o) => !('key' in o) || o.key !== 'spacing');
    const pixel = this.opts.mode === 'pencil';
    const list = pixel ? base.filter((o) => !('key' in o) || ['size', 'opacity'].includes(o.key)) : base;
    // the pixel eraser has the pencil's tips
    const at = list.findIndex((o) => 'key' in o && o.key === 'size');
    if (pixel && at >= 0) list.splice(at + 1, 0, ...tipOpts(this.opts.shape));
    return [{ type: 'seg', key: 'mode', options: [{ value: 'brush', label: 'Brush', tip: 'Soft eraser' }, { value: 'pencil', label: 'Pixel', tip: 'Hard pixel eraser' }] }, { type: 'sep' }, ...list];
  }

  brushSquare() {
    return this.opts.mode === 'pencil';
  }

  // the pixel eraser's tips stop at the pencil's largest size, so its cursor does too (a shaped tip's outline is
  // drawn in a square this size)
  brushSize() {
    return this.opts.mode === 'pencil' ? Math.min(128, Math.round(this.opts.size)) : this.opts.size;
  }

  brushEdges(): [number, number, number, number][] | null {
    return this.opts.mode === 'pencil' ? tipEdges(this.opts.shape, Math.min(128, Math.round(this.opts.size)), this.opts.angle ?? 45) : null;
  }

  brushRect(x: number, y: number): Rect | null {
    return this.opts.mode === 'pencil' ? this.pencil.brushRect(x, y) : super.brushRect(x, y);
  }

  protected strokeMode(): StrokeLive['mode'] {
    return 'erase';
  }

  protected strokeColor(): RGB {
    return this.app.bg;
  }

  protected label() {
    return 'Eraser';
  }

  down(p: ToolPointer) {
    if (this.opts.mode === 'pencil') {
      const pt = this.pencil as unknown as { opts: Record<string, unknown>; mode: () => string; colorFor: () => RGB; label: () => string };
      pt.opts = { size: Math.min(128, Math.round(this.opts.size)), shape: this.opts.shape ?? 'square', angle: this.opts.angle ?? 45, opacity: this.opts.opacity, pixelPerfect: false, ink: 'normal' };
      pt.mode = () => 'erase';
      pt.colorFor = () => this.app.bg;
      pt.label = () => 'Eraser';
      this.pencil.pressed = true;
      this.pencil.down(p);
      return;
    }
    super.down(p);
  }

  move(p: ToolPointer) {
    if (this.opts.mode === 'pencil') this.pencil.move(p);
    else super.move(p);
  }

  up(p: ToolPointer) {
    if (this.opts.mode === 'pencil') {
      this.pencil.pressed = false;
      this.pencil.up(p);
    } else super.up(p);
  }

  // the pixel eraser is a pencil underneath: its Shift-click lines, their ratio label and Escape go through to it
  keyDown(e: KeyboardEvent): boolean {
    return this.opts.mode === 'pencil' ? this.pencil.keyDown(e) : super.keyDown(e);
  }

  keyUp(e: KeyboardEvent): boolean {
    return this.opts.mode === 'pencil' ? this.pencil.keyUp(e) : super.keyUp(e);
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (this.opts.mode === 'pencil') this.pencil.overlay(ctx, view);
    else super.overlay(ctx, view);
  }

  optionChanged(key: string) {
    if (key === 'mode') this.app.events.emit('tool', undefined);
  }
}

// ---------- spray ----------

/**
 * The spray: while the button is held it puts pixels down at random over a circle, so many a second. Each is a dot of
 * the pencil's tip (or the custom brush), so the inks, texture and pen pressure work as they do for the pencil.
 */
export class SprayTool extends PencilTool {
  readonly id: string = 'spray';
  readonly name: string = 'Spray';
  readonly icon: string = 'spray';
  readonly group: string = 'brush';
  hint = 'Hold the button down to spray pixels over the circle: the longer you hold, the more land. [ ] change its size.';
  altPicks = true;
  // the plotter reads the pencil's options: pixelPerfect and smoothing are here for it, always off
  opts = toolOptions('spray', { size: 16, rate: 80, dot: 1, shape: 'square', opacity: 100, pixelPerfect: false, ink: 'normal', shade: 'ramps', shadeHue: 8, shadeValue: 9, onPalette: false, smoothing: 0, angle: 45, texture: false, pressure: 'off' });
  protected acrossFrames = false;
  private timer = 0;
  private at: { x: number; y: number; pressure: number } | null = null;
  private lastTick = 0;
  private carry = 0;
  private rnd: () => number = Math.random;

  options(): OptSpec[] {
    const custom = !!this.stamp();
    const list = super.options().filter((o) => !('key' in o) || !['size', 'pixelPerfect', 'smoothing'].includes(o.key));
    list.splice(
      1,
      0,
      { type: 'number', key: 'size', label: 'Size', min: 2, max: 256, log: true, unit: 'px', tip: 'How wide the spray is ( [ and ] )' },
      { type: 'number', key: 'rate', label: 'Rate', min: 1, max: 2000, log: true, unit: '/s', tip: 'How many dots land each second' },
      ...(custom ? [] : [{ type: 'number', key: 'dot', label: 'Dot', min: 1, max: 16, unit: 'px', tip: 'The size of each dot' } as OptSpec]),
    );
    return list;
  }

  protected setOpts(): OptSpec[] {
    // dots land where they land: a set's spacing doesn't apply
    return brushSetOpts({ spacing: false, frames: false });
  }

  protected label() {
    return 'Spray';
  }

  brushSquare() {
    return false;
  }

  brushRect(): Rect | null {
    return null;
  }

  brushEdges(): [number, number, number, number][] | null {
    return null;
  }

  protected plotterExtras(): Partial<PlotterOptions> {
    return { ...super.plotterExtras(), size: this.opts.dot };
  }

  protected firstPoint(p: ToolPointer) {
    this.at = { x: p.x, y: p.y, pressure: p.pressure };
    this.rnd = seededRandom(this.seed ^ 0x5bd1e995);
    this.carry = 0;
    this.lastTick = performance.now();
    // a first puff straight away, then more for as long as the button is held
    this.puff(Math.max(1, Math.round(this.opts.rate / 30)));
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  private tick() {
    if (!this.plotter || !this.live || !this.at) return this.stop();
    const now = performance.now();
    const n = this.carry + ((now - this.lastTick) / 1000) * this.opts.rate;
    this.lastTick = now;
    const whole = Math.floor(n);
    this.carry = n - whole;
    if (whole) this.puff(whole);
  }

  /** Sprays `n` dots over the circle under the pointer. */
  private puff(n: number) {
    const a = this.at;
    const pl = this.plotter;
    if (!a || !pl) return;
    for (const [x, y] of sprayPoints(this.rnd, a.x, a.y, this.opts.size, Math.min(n, 4000))) pl.dot(x, y, a.pressure);
  }

  private stop() {
    window.clearInterval(this.timer);
    this.timer = 0;
    this.at = null;
  }

  move(p: ToolPointer) {
    if (!this.plotter || !this.live || !this.at) return;
    this.at = { x: p.x, y: p.y, pressure: p.pressure };
  }

  up(p?: ToolPointer) {
    if (this.plotter && this.live) this.tick();
    this.stop();
    super.up(p);
  }

  keyDown(e: KeyboardEvent): boolean {
    const handled = super.keyDown(e);
    if (!this.live) this.stop();
    return handled;
  }

  deactivate() {
    this.stop();
    super.deactivate();
  }

  overlay() {
    // the circle cursor shows where it sprays
  }
}

// ---------- clone stamp & healing ----------

export class CloneTool extends BufferTool {
  readonly id: string = 'clone';
  readonly name: string = 'Clone Stamp';
  readonly icon: string = 'clone';
  readonly group: string = 'clone';
  hint = 'Alt-click to set the source, then paint to copy pixels from it.';
  opts = toolOptions('clone', { size: 60, hardness: 60, opacity: 100, flow: 100, aligned: true, sample: 'layer' });
  protected source: { x: number; y: number; docId: string } | null = null;
  protected offset: { x: number; y: number } | null = null;
  protected src: { canvas: HTMLCanvasElement; x: number; y: number } | null = null;
  protected engine: StrokeEngine | null = null;

  options(): OptSpec[] {
    return [
      sizeOpt(1500),
      { type: 'number', key: 'hardness', label: 'Hardness', min: 0, max: 100, unit: '%' },
      { type: 'sep' },
      pctOpt('opacity', 'Opacity'),
      pctOpt('flow', 'Flow'),
      { type: 'check', key: 'aligned', label: 'Aligned', tip: 'Keep the same offset between strokes' },
      { type: 'select', key: 'sample', label: 'Sample', options: [{ value: 'layer', label: 'Current layer' }, { value: 'all', label: 'All layers' }], width: 120 },
    ];
  }

  brushSize() {
    return this.opts.size;
  }

  protected strokeLabel() {
    return 'Clone Stamp';
  }

  /** Snapshot of what is cloned from, taken at stroke start. */
  protected snapshotSource(doc: Doc, layer: Layer, which: 'layer' | 'mask') {
    if (this.opts.sample === 'all' && which === 'layer') {
      doc.compositor.render();
      return { canvas: cloneCanvas(doc.compositor.canvas).canvas, x: 0, y: 0 };
    }
    if (which === 'mask') {
      const o = maskOrigin(layer);
      return { canvas: cloneCanvas(layer.mask!.canvas).canvas, x: o.x, y: o.y };
    }
    const r = layer as RasterLayer;
    return { canvas: cloneCanvas(r.canvas).canvas, x: r.x, y: r.y };
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    if (p.alt) {
      this.source = { x: Math.round(p.x), y: Math.round(p.y), docId: doc.id };
      this.offset = null;
      this.app.status(`Clone source set at ${Math.round(p.x)}, ${Math.round(p.y)}.`);
      this.pressed = false;
      return;
    }
    if (!this.source || this.source.docId !== doc.id) {
      toast('Alt-click to choose where to clone from.');
      this.pressed = false;
      return;
    }
    if (!this.begin('paint', this.opts.opacity / 100, 1)) return;
    if (!this.opts.aligned || !this.offset) this.offset = { x: Math.round(this.source.x - p.x), y: Math.round(this.source.y - p.y) };
    this.src = this.snapshotSource(doc, this.tgt!.layer, this.tgt!.which);
    const hard = this.opts.hardness / 100;
    const o = this.opts;
    this.engine = new StrokeEngine({
      spacing: 0.1,
      smoothing: 0,
      size: () => o.size,
      alpha: () => o.flow / 100,
      stamp: (d) => this.cloneDab(d, hard),
      symmetry: 'off',
      docW: doc.width,
      docH: doc.height,
    });
    this.touched(this.engine.begin(p.x, p.y, 1));
  }

  protected cloneDab(d: Dab, hard: number): Rect {
    const b = bucket(d.size);
    const dab = getDab(b, hard, '#000000');
    const k = d.size / b;
    const w = dab.width * k;
    const h = dab.height * k;
    const x = d.x - w / 2;
    const y = d.y - h / 2;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iw = Math.ceil(x + w) - ix;
    const ih = Math.ceil(y + h) - iy;
    const t = scratchCanvas('clone-dab', iw, ih);
    t.ctx.clearRect(0, 0, iw, ih);
    const off = this.offset!;
    const s = this.src!;
    t.ctx.drawImage(s.canvas, ix + off.x - s.x, iy + off.y - s.y, iw, ih, 0, 0, iw, ih);
    t.ctx.globalCompositeOperation = 'destination-in';
    t.ctx.drawImage(dab, x - ix, y - iy, w, h);
    t.ctx.globalCompositeOperation = 'source-over';
    const bctx = this.buf!.ctx;
    bctx.globalAlpha = d.alpha;
    bctx.drawImage(t.canvas, 0, 0, iw, ih, ix, iy, iw, ih);
    bctx.globalAlpha = 1;
    return { x: ix, y: iy, w: iw, h: ih };
  }

  move(p: ToolPointer) {
    if (!this.engine || !this.live) return;
    this.touched(this.engine.add(p.x, p.y, 1));
  }

  up() {
    if (!this.engine || !this.live) return;
    this.engine = null;
    this.beforeCommit();
    this.src = null;
    this.commit_(this.strokeLabel(), this.icon);
  }

  protected beforeCommit() {}

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const doc = this.doc;
    if (!doc || !this.source || this.source.docId !== doc.id) return;
    let sx: number;
    let sy: number;
    const ptr = view.pointer;
    if (this.offset && (this.pressed || this.opts.aligned)) {
      sx = ptr.x + this.offset.x;
      sy = ptr.y + this.offset.y;
    } else {
      sx = this.source.x;
      sy = this.source.y;
    }
    const s = view.toScreen(sx, sy);
    const x = Math.round(s.x) + 0.5;
    const y = Math.round(s.y) + 0.5;
    ctx.save();
    ctx.lineWidth = 1;
    for (const [col, d] of [['rgba(0,0,0,0.8)', 1], ['rgba(255,255,255,0.95)', 0]] as const) {
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - 7 + d, y + d);
      ctx.lineTo(x + 7 + d, y + d);
      ctx.moveTo(x + d, y - 7 + d);
      ctx.lineTo(x + d, y + 7 + d);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Reads a doc-space rect of a layer (or its mask) as RGBA, transparent outside the canvas. */
function readLayerRect(layer: Layer, which: 'layer' | 'mask', r: Rect): ImageData {
  const c = createCanvas(r.w, r.h, true);
  const src = which === 'mask' ? layer.mask!.canvas : (layer as RasterLayer).canvas;
  const o = which === 'mask' ? maskOrigin(layer) : { x: (layer as RasterLayer).x, y: (layer as RasterLayer).y };
  c.ctx.drawImage(src, o.x - r.x, o.y - r.y);
  return c.ctx.getImageData(0, 0, r.w, r.h);
}

export class HealTool extends CloneTool {
  readonly id = 'heal';
  readonly name = 'Healing Brush';
  readonly icon = 'heal';
  readonly group = 'heal';
  hint = 'Alt-click a clean area, then paint over flaws. Texture is copied and blended into the surrounding tone.';
  opts = toolOptions('heal', { size: 50, hardness: 70, opacity: 100, flow: 100, aligned: true, sample: 'layer' });

  options(): OptSpec[] {
    return super.options().filter((o) => !('key' in o) || o.key !== 'flow');
  }

  protected strokeLabel() {
    return 'Healing Brush';
  }

  /** Replaces the cloned pixels in the buffer with a seamless blend. */
  protected beforeCommit() {
    const doc = this.doc;
    const tgt = this.tgt;
    if (!doc || !tgt || !this.bounds || !this.src || !this.offset) return;
    const R = intersect(inflate(snapOut(this.bounds), 3), doc.rect);
    if (!R) return;
    const dst = readLayerRect(tgt.layer, tgt.which, R);
    // source patch for the whole region (not just under the stroke), so edges blend properly
    const sc = createCanvas(R.w, R.h, true);
    sc.ctx.drawImage(this.src.canvas, R.x + this.offset.x - this.src.x, R.y + this.offset.y - this.src.y, R.w, R.h, 0, 0, R.w, R.h);
    const src = sc.ctx.getImageData(0, 0, R.w, R.h);
    const bufData = this.buf!.ctx.getImageData(R.x, R.y, R.w, R.h);
    const n = R.w * R.h;
    const mask = new Float32Array(n);
    for (let i = 0; i < n; i++) mask[i] = bufData.data[i * 4 + 3] / 255;
    const out = seamlessClone(dst.data, src.data, mask, R.w, R.h);
    for (let i = 0; i < n; i++) {
      out[i * 4 + 3] = Math.round((out[i * 4 + 3] / 255) * bufData.data[i * 4 + 3]);
    }
    this.buf!.ctx.putImageData(new ImageData(out as Uint8ClampedArray<ArrayBuffer>, R.w, R.h), R.x, R.y);
  }
}

export class SpotHealTool extends BufferTool {
  readonly id = 'heal-spot';
  readonly name = 'Spot Healing Brush';
  readonly icon = 'heal-spot';
  readonly group = 'heal';
  hint = 'Paint over small flaws. Maginetic finds matching texture nearby and blends it in.';
  opts = toolOptions('heal-spot', { size: 30, hardness: 80 });
  private engine: StrokeEngine | null = null;

  options(): OptSpec[] {
    return [sizeOpt(800), { type: 'number', key: 'hardness', label: 'Hardness', min: 0, max: 100, unit: '%' }];
  }

  brushSize() {
    return this.opts.size;
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    if (!this.begin('paint', 0.55, 1)) return;
    const hard = this.opts.hardness / 100;
    this.engine = new StrokeEngine({
      spacing: 0.1,
      smoothing: 0,
      size: () => this.opts.size,
      alpha: () => 1,
      stamp: (d) => drawDab(this.buf!.ctx, d.x, d.y, d.size, hard, '#3c3c46', 1),
      symmetry: 'off',
      docW: doc.width,
      docH: doc.height,
    });
    this.touched(this.engine.begin(p.x, p.y, 1));
  }

  move(p: ToolPointer) {
    if (!this.engine || !this.live) return;
    this.touched(this.engine.add(p.x, p.y, 1));
  }

  up() {
    const doc = this.doc;
    const tgt = this.tgt;
    if (!this.engine || !this.live || !doc || !tgt) return;
    this.engine = null;
    const hole = this.bounds ? intersect(snapOut(this.bounds), doc.rect) : null;
    if (hole) {
      const size = Math.max(hole.w, hole.h);
      const R = intersect(inflate(hole, Math.ceil(size * 2.4) + 6), doc.rect)!;
      const img = readLayerRect(tgt.layer, tgt.which, R);
      const bufData = this.buf!.ctx.getImageData(R.x, R.y, R.w, R.h);
      const n = R.w * R.h;
      const mask = new Float32Array(n);
      for (let i = 0; i < n; i++) mask[i] = bufData.data[i * 4 + 3] / 255;
      const m = (x: number, y: number) => (x < 0 || y < 0 || x >= R.w || y >= R.h ? 0 : mask[y * R.w + x]);
      const local = { x: hole.x - R.x, y: hole.y - R.y, w: hole.w, h: hole.h };
      const off = bestPatchOffset(img.data, R.w, R.h, local, m);
      // shifted source patch
      const src = new Uint8ClampedArray(n * 4);
      for (let y = 0; y < R.h; y++) {
        const sy = clamp(y + off.dy, 0, R.h - 1);
        for (let x = 0; x < R.w; x++) {
          const sx = clamp(x + off.dx, 0, R.w - 1);
          const i = (y * R.w + x) * 4;
          const j = (sy * R.w + sx) * 4;
          src[i] = img.data[j];
          src[i + 1] = img.data[j + 1];
          src[i + 2] = img.data[j + 2];
          src[i + 3] = img.data[j + 3];
        }
      }
      const out = seamlessClone(img.data, src, mask, R.w, R.h);
      for (let i = 0; i < n; i++) out[i * 4 + 3] = Math.round((out[i * 4 + 3] / 255) * bufData.data[i * 4 + 3]);
      this.buf!.ctx.putImageData(new ImageData(out as Uint8ClampedArray<ArrayBuffer>, R.w, R.h), R.x, R.y);
      this.live.opacity = 1;
    }
    this.commit_('Spot Healing', this.icon);
  }
}
