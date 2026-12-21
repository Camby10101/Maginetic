// Retouch brushes that change pixels in place, dab by dab, using GPU canvas filters:
// smudge, blur, sharpen, dodge, burn and sponge.
import { settings, toolOptions } from '../app/settings';
import { cloneCanvas, scratchCanvas } from '../core/canvas';
import type { Doc } from '../core/doc';
import { inflate, intersect, snapOut, union, type Rect } from '../core/geom';
import { PixelEntry } from '../core/history';
import { maskOrigin, type Layer, type RasterLayer } from '../core/layer';
import { lutPrim, sharpenFilter, svgFilter } from '../core/svgfilters';
import { bucket, getDab, StrokeEngine, type Dab } from './paint';
import { Tool, type OptSpec, type ToolPointer } from './tool';

abstract class DirectTool extends Tool {
  paints = true;
  brushCursor = true;
  protected engine: StrokeEngine | null = null;
  private snap: HTMLCanvasElement | null = null;
  protected tgt: { layer: Layer; which: 'layer' | 'mask' } | null = null;
  private dirty: Rect | null = null;
  protected prev: { x: number; y: number } | null = null;
  declare opts: { size: number; hardness: number; strength: number; [k: string]: unknown };
  protected needPixels = true;
  protected spacing = 0.25;

  options(): OptSpec[] {
    return [
      { type: 'number', key: 'size', label: 'Size', min: 1, max: 1500, log: true, unit: 'px', tip: 'Brush size ( [ and ] )' },
      { type: 'number', key: 'hardness', label: 'Hardness', min: 0, max: 100, unit: '%' },
      { type: 'sep' },
      { type: 'number', key: 'strength', label: 'Strength', min: 1, max: 100, unit: '%' },
    ];
  }

  brushSize() {
    return this.opts.size;
  }

  protected canvasOf(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; x: number; y: number } {
    const t = this.tgt!;
    if (t.which === 'mask') {
      const o = maskOrigin(t.layer);
      return { canvas: t.layer.mask!.canvas, ctx: t.layer.mask!.ctx, x: o.x, y: o.y };
    }
    const l = t.layer as RasterLayer;
    return { canvas: l.canvas, ctx: l.ctx, x: l.x, y: l.y };
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const t = this.app.paintTarget({ needPixels: this.needPixels });
    if (!t) return;
    this.tgt = t;
    if (t.which === 'layer') (t.layer as RasterLayer).ensureCovers(doc.rect);
    this.snap = cloneCanvas(this.canvasOf().canvas).canvas;
    this.dirty = null;
    this.prev = null;
    const o = this.opts;
    this.engine = new StrokeEngine({
      spacing: this.spacing,
      smoothing: 0,
      size: (pr) => o.size * (p.pointerType === 'pen' ? Math.max(0.1, pr) : 1),
      alpha: () => o.strength / 100,
      stamp: (d) => this.stamp(doc, d),
      symmetry: settings.symmetry,
      docW: doc.width,
      docH: doc.height,
    });
    this.engine.begin(p.x, p.y, p.pressure);
  }

  move(p: ToolPointer) {
    this.engine?.add(p.x, p.y, p.pressure);
  }

  up() {
    const doc = this.doc;
    const t = this.tgt;
    this.engine = null;
    if (!doc || !t || !this.snap) return;
    const c = this.canvasOf();
    const bounds = { x: c.x, y: c.y, w: c.canvas.width, h: c.canvas.height };
    const r = this.dirty ? intersect(snapOut(this.dirty), bounds) : null;
    if (r) {
      const before = this.snap.getContext('2d')!.getImageData(r.x - c.x, r.y - c.y, r.w, r.h);
      const after = c.ctx.getImageData(r.x - c.x, r.y - c.y, r.w, r.h);
      const target = doc.targetFor(t.layer, t.which);
      doc.history.push(new PixelEntry(this.name, target, r, before, after, this.icon));
      t.layer.touch();
      doc.events.emit('pixels', r);
    }
    this.snap = null;
    this.dirty = null;
  }

  /** The filtered (or moved) pixels for this dab, drawn into ctx at region R. */
  protected abstract source(ctx: CanvasRenderingContext2D, R: Rect, d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }): void;

  /** Extra margin read around a dab so filters see real neighbours. */
  protected pad(_d: Dab): number {
    return 0;
  }

  private stamp(doc: Doc, d: Dab): Rect | null {
    const c = this.canvasOf();
    const R0 = { x: Math.floor(d.x - d.size / 2) - 1, y: Math.floor(d.y - d.size / 2) - 1, w: Math.ceil(d.size) + 3, h: Math.ceil(d.size) + 3 };
    const R = intersect(intersect(R0, { x: c.x, y: c.y, w: c.canvas.width, h: c.canvas.height }), doc.rect);
    if (!R) return null;
    // dab mask (and the selection)
    const M = scratchCanvas('rt-mask', R.w, R.h);
    M.ctx.clearRect(0, 0, R.w, R.h);
    const b = bucket(Math.max(1, d.size));
    const dab = getDab(b, this.opts.hardness / 100, '#000000');
    const k = Math.max(1, d.size) / b;
    M.ctx.drawImage(dab, d.x - (dab.width * k) / 2 - R.x, d.y - (dab.height * k) / 2 - R.y, dab.width * k, dab.height * k);
    if (doc.selection.active) {
      M.ctx.globalCompositeOperation = 'destination-in';
      M.ctx.drawImage(doc.selection.canvas, R.x, R.y, R.w, R.h, 0, 0, R.w, R.h);
      M.ctx.globalCompositeOperation = 'source-over';
    }
    // new pixels, masked
    const U = scratchCanvas('rt-src', R.w, R.h);
    U.ctx.clearRect(0, 0, R.w, R.h);
    this.source(U.ctx, R, d, c);
    U.ctx.filter = 'none';
    U.ctx.globalCompositeOperation = 'destination-in';
    U.ctx.drawImage(M.canvas, 0, 0, R.w, R.h, 0, 0, R.w, R.h);
    U.ctx.globalCompositeOperation = 'source-over';
    // exact blend: old * (1 - s*m) + new * s*m
    const t = c.ctx;
    t.save();
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.globalAlpha = d.alpha;
    t.globalCompositeOperation = 'destination-out';
    t.drawImage(M.canvas, 0, 0, R.w, R.h, R.x - c.x, R.y - c.y, R.w, R.h);
    t.globalCompositeOperation = 'lighter';
    t.drawImage(U.canvas, 0, 0, R.w, R.h, R.x - c.x, R.y - c.y, R.w, R.h);
    t.restore();
    this.dirty = union(this.dirty, R);
    doc.markPixels(R);
    this.prev = { x: d.x, y: d.y };
    return R;
  }

  /** Draws the target's pixels for region R (padded by p) through a filter into ctx. */
  protected drawFiltered(ctx: CanvasRenderingContext2D, R: Rect, c: { canvas: HTMLCanvasElement; x: number; y: number }, filter: string, p: number) {
    const P = inflate(R, p);
    const T = scratchCanvas('rt-pad', P.w, P.h);
    T.ctx.clearRect(0, 0, P.w, P.h);
    T.ctx.filter = filter;
    T.ctx.drawImage(c.canvas, P.x - c.x, P.y - c.y, P.w, P.h, 0, 0, P.w, P.h);
    T.ctx.filter = 'none';
    ctx.drawImage(T.canvas, p, p, R.w, R.h, 0, 0, R.w, R.h);
  }
}

export class SmudgeTool extends DirectTool {
  readonly id = 'smudge';
  readonly name = 'Smudge';
  readonly icon = 'smudge';
  readonly group = 'blur';
  hint = 'Drag to push paint around, like a finger through wet paint.';
  opts = toolOptions('smudge', { size: 30, hardness: 50, strength: 50 });
  protected needPixels = false;
  protected spacing = 0.08;

  protected source(ctx: CanvasRenderingContext2D, R: Rect, d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }) {
    const from = this.prev ?? { x: d.x, y: d.y };
    const dx = Math.round(from.x - d.x);
    const dy = Math.round(from.y - d.y);
    ctx.drawImage(c.canvas, R.x + dx - c.x, R.y + dy - c.y, R.w, R.h, 0, 0, R.w, R.h);
  }
}

export class BlurTool extends DirectTool {
  readonly id = 'blur';
  readonly name = 'Blur';
  readonly icon = 'blur';
  readonly group = 'blur';
  hint = 'Paint to soften detail.';
  opts = toolOptions('blur', { size: 40, hardness: 30, strength: 50 });
  protected needPixels = false;

  private radius() {
    return 0.6 + (this.opts.strength / 100) * 3;
  }
  protected pad() {
    return Math.ceil(this.radius() * 3) + 1;
  }
  protected source(ctx: CanvasRenderingContext2D, R: Rect, _d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }) {
    this.drawFiltered(ctx, R, c, `blur(${this.radius().toFixed(2)}px)`, this.pad());
  }
}

export class SharpenTool extends DirectTool {
  readonly id = 'sharpen';
  readonly name = 'Sharpen';
  readonly icon = 'sharpen';
  readonly group = 'blur';
  hint = 'Paint to crisp up soft detail. Go gently: it builds up quickly.';
  opts = toolOptions('sharpen', { size: 40, hardness: 30, strength: 30 });

  protected source(ctx: CanvasRenderingContext2D, R: Rect, _d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }) {
    const amount = 0.08 + (this.opts.strength / 100) * 0.5;
    this.drawFiltered(ctx, R, c, sharpenFilter(0.9, +amount.toFixed(2)), 4);
  }
}

type Range = 'shadows' | 'midtones' | 'highlights';

function toneLut(kind: 'dodge' | 'burn', range: Range, e: number): Float32Array {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const w = range === 'shadows' ? (1 - v) ** 2 : range === 'highlights' ? v * v : 1 - (2 * v - 1) ** 2;
    lut[i] = kind === 'dodge' ? v + e * w * (1 - v) : v - e * w * v;
  }
  return lut;
}

class ToneTool extends DirectTool {
  readonly id: string = 'dodge';
  readonly name: string = 'Dodge';
  readonly icon: string = 'dodge';
  readonly group = 'dodge';
  protected kind: 'dodge' | 'burn' = 'dodge';
  hint = 'Paint to lighten. Choose which tones it affects.';
  opts = toolOptions('dodge', { size: 60, hardness: 20, strength: 30, range: 'midtones' });

  options(): OptSpec[] {
    return [
      ...super.options().map((o) => ('key' in o && o.key === 'strength' ? { ...o, label: 'Exposure' } : o)),
      { type: 'select', key: 'range', label: 'Range', options: [{ value: 'shadows', label: 'Shadows' }, { value: 'midtones', label: 'Midtones' }, { value: 'highlights', label: 'Highlights' }], width: 100 },
    ];
  }

  protected source(ctx: CanvasRenderingContext2D, R: Rect, _d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }) {
    const e = +(0.05 + (this.opts.strength / 100) * 0.25).toFixed(3);
    const lut = toneLut(this.kind, this.opts.range as Range, e);
    this.drawFiltered(ctx, R, c, svgFilter([lutPrim(lut, lut, lut)]), 0);
  }
}

export class DodgeTool extends ToneTool {}

export class BurnTool extends ToneTool {
  readonly id = 'burn';
  readonly name = 'Burn';
  readonly icon = 'burn';
  protected kind: 'dodge' | 'burn' = 'burn';
  hint = 'Paint to darken. Choose which tones it affects.';
  opts = toolOptions('burn', { size: 60, hardness: 20, strength: 30, range: 'midtones' });
}

export class SpongeTool extends DirectTool {
  readonly id = 'sponge';
  readonly name = 'Sponge';
  readonly icon = 'sponge';
  readonly group = 'dodge';
  hint = 'Paint to boost or drain colour saturation.';
  opts = toolOptions('sponge', { size: 60, hardness: 20, strength: 40, mode: 'saturate' });

  options(): OptSpec[] {
    return [
      { type: 'seg', key: 'mode', options: [{ value: 'saturate', label: 'Saturate' }, { value: 'desaturate', label: 'Desaturate' }] },
      { type: 'sep' },
      ...super.options().map((o) => ('key' in o && o.key === 'strength' ? { ...o, label: 'Flow' } : o)),
    ];
  }

  protected source(ctx: CanvasRenderingContext2D, R: Rect, _d: Dab, c: { canvas: HTMLCanvasElement; x: number; y: number }) {
    const k = 0.04 + (this.opts.strength / 100) * 0.2;
    const s = this.opts.mode === 'saturate' ? 1 + k : 1 - k;
    this.drawFiltered(ctx, R, c, `saturate(${s.toFixed(3)})`, 0);
  }
}
