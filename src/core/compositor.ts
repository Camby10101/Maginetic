import { createCanvas, resetCtx, scratchCanvas, type Ctx } from './canvas';
import type { Doc, StrokeLive } from './doc';
import { intersect, union, type Rect } from './geom';
import { blendOp, isRaster, maskOrigin, type AdjustmentLayer, type Layer, type RasterLayer } from './layer';
import type { Selection } from './selection';
import { previewOnPalette } from './indexsync';

/**
 * Applies an adjustment layer to the composite inside rect `r`. Returns a canvas whose top-left
 * r.w x r.h pixels are the final result (opacity, mask and blend already applied).
 */
export type AdjustHook = (
  composite: HTMLCanvasElement,
  r: Rect,
  layer: AdjustmentLayer,
  mask: { source: CanvasImageSource; x: number; y: number } | null,
) => CanvasImageSource | null;

/**
 * Draws a stroke buffer onto a context whose transform maps doc coords to its pixels.
 * Shared by the live preview and the final commit, so both always match.
 */
export function applyStroke(ctx: Ctx, live: StrokeLive, r: Rect, selection: Selection) {
  let src: CanvasImageSource = live.buffer;
  let sx = r.x, sy = r.y;
  if (live.clip && selection.active) {
    const c = scratchCanvas('stroke-clip', r.w, r.h);
    c.ctx.clearRect(0, 0, r.w, r.h);
    c.ctx.drawImage(live.buffer, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    c.ctx.globalCompositeOperation = 'destination-in';
    c.ctx.drawImage(live.clipCanvas ?? selection.canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    c.ctx.globalCompositeOperation = 'source-over';
    src = c.canvas;
    sx = 0;
    sy = 0;
  }
  ctx.save();
  if (live.mode === 'mask') {
    ctx.globalAlpha = live.opacity;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
    if (live.maskValue > 0) {
      ctx.globalAlpha = live.opacity * live.maskValue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
    }
  } else {
    ctx.globalAlpha = live.opacity;
    ctx.globalCompositeOperation =
      live.mode === 'erase' ? 'destination-out' : live.mode === 'paint-atop' ? 'source-atop' : 'source-over';
    ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

/** Composites all visible layers of a document, re-rendering only dirty regions. */
export class Compositor {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  version = 0;
  private dirty: Rect | null = null;
  static adjustHook: AdjustHook | null = null;
  /** Draws live edits (strokes, previews). Off for renders of other frames. */
  private useLive: boolean;
  /** When set, only layers it accepts are drawn. */
  only: ((l: Layer) => boolean) | null = null;
  /** Draws reference layers: on for the canvas view, off for renders that end up in files. */
  private refs: boolean;

  constructor(private doc: Doc, opts: { live?: boolean; refs?: boolean } = {}) {
    this.useLive = opts.live ?? true;
    this.refs = opts.refs ?? true;
    const c = createCanvas(doc.width, doc.height);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.dirty = doc.rect;
  }

  resize() {
    const c = createCanvas(this.doc.width, this.doc.height);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.dirty = this.doc.rect;
  }

  invalidate(r: Rect | null) {
    this.dirty = r ? union(this.dirty, r) : this.doc.rect;
  }

  get isDirty() {
    return this.dirty !== null;
  }

  /** Re-renders the dirty region. Returns the region rendered, or null if nothing changed. */
  render(): Rect | null {
    if (!this.dirty) return null;
    const R0 = intersect(this.dirty, this.doc.rect);
    this.dirty = null;
    if (!R0) return null;
    const R = { x: Math.floor(R0.x), y: Math.floor(R0.y), w: Math.ceil(R0.x + R0.w) - Math.floor(R0.x), h: Math.ceil(R0.y + R0.h) - Math.floor(R0.y) };
    const ctx = this.ctx;
    resetCtx(ctx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(R.x, R.y, R.w, R.h);
    ctx.clip();
    ctx.clearRect(R.x, R.y, R.w, R.h);
    for (const layer of this.doc.layers) {
      if (!layer.visible) continue;
      if (layer.reference && !this.refs) continue;
      if (this.only && !this.only(layer)) continue;
      if (isRaster(layer)) this.drawRaster(layer, R);
      else this.drawAdjustment(layer, R);
    }
    ctx.restore();
    this.version++;
    return R;
  }

  private drawRaster(layer: RasterLayer, R: Rect) {
    const doc = this.doc;
    const live = this.useLive && doc.live && doc.live.layer === layer ? doc.live : null;
    const ctx = this.ctx;
    const hasMask = !!(layer.mask && layer.mask.enabled);
    const lb = layer.bounds();
    const r = live?.kind === 'float' ? R : intersect(R, lb);
    if (!r) return;

    if (!hasMask && !live) {
      ctx.globalAlpha = layer.opacity * layer.celOpacity;
      ctx.globalCompositeOperation = blendOp(layer.blend);
      ctx.drawImage(layer.canvas, r.x - layer.x, r.y - layer.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    const t = scratchCanvas('comp-layer', r.w, r.h);
    const tctx = t.ctx;
    tctx.clearRect(0, 0, r.w, r.h);
    tctx.setTransform(1, 0, 0, 1, -r.x, -r.y);

    if (live?.kind === 'replace' && live.target === 'layer') {
      tctx.drawImage(live.canvas, layer.x, layer.y);
    } else if (live?.kind === 'float' && live.base) {
      tctx.drawImage(live.base, layer.x, layer.y);
    } else if (!(live?.kind === 'float' && live.hideLayer)) {
      tctx.drawImage(layer.canvas, layer.x, layer.y);
    }
    if (live?.kind === 'stroke' && live.target === 'layer') applyStroke(tctx, live, r, doc.selection);

    let floatMask: HTMLCanvasElement | null = null;
    if (live?.kind === 'float') {
      if (live.result) tctx.drawImage(live.result.canvas, live.result.x, live.result.y);
      else {
        tctx.save();
        tctx.transform(...live.matrix);
        tctx.imageSmoothingEnabled = live.smooth;
        tctx.imageSmoothingQuality = 'high';
        tctx.drawImage(live.canvas, 0, 0);
        tctx.restore();
      }
      floatMask = live.maskCanvas ?? null;
    }
    // in Indexed Color the edit shows on the palette, as it will land
    if (live && (live.kind === 'float' || live.target === 'layer')) previewOnPalette(tctx, r, layer, doc);

    if (hasMask) {
      const mo = maskOrigin(layer);
      let src: CanvasImageSource = layer.mask!.canvas;
      let mx = mo.x, my = mo.y;
      if (live?.kind === 'replace' && live.target === 'mask') src = live.canvas;
      if (live?.kind === 'stroke' && live.target === 'mask') {
        const m = scratchCanvas('comp-mask', r.w, r.h);
        m.ctx.clearRect(0, 0, r.w, r.h);
        m.ctx.setTransform(1, 0, 0, 1, -r.x, -r.y);
        m.ctx.drawImage(layer.mask!.canvas, mo.x, mo.y);
        applyStroke(m.ctx, live, r, doc.selection);
        m.ctx.setTransform(1, 0, 0, 1, 0, 0);
        src = m.canvas;
        mx = r.x;
        my = r.y;
      }
      tctx.globalCompositeOperation = 'destination-in';
      if (floatMask && live?.kind === 'float' && live.result?.mask) {
        tctx.drawImage(live.result.mask, live.result.x, live.result.y);
      } else if (floatMask && live?.kind === 'float') {
        tctx.save();
        tctx.transform(...live.matrix);
        tctx.drawImage(floatMask, 0, 0);
        tctx.restore();
      } else {
        tctx.drawImage(src, mx, my);
      }
      tctx.globalCompositeOperation = 'source-over';
    }
    tctx.setTransform(1, 0, 0, 1, 0, 0);

    ctx.globalAlpha = layer.opacity * layer.celOpacity;
    ctx.globalCompositeOperation = blendOp(layer.blend);
    ctx.drawImage(t.canvas, 0, 0, r.w, r.h, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawAdjustment(layer: AdjustmentLayer, R: Rect) {
    const hook = Compositor.adjustHook;
    if (!hook || layer.opacity <= 0) return;
    const doc = this.doc;
    const live = this.useLive && doc.live && doc.live.layer === layer ? doc.live : null;
    let mask: { source: CanvasImageSource; x: number; y: number } | null = null;
    if (layer.mask && layer.mask.enabled) {
      mask = { source: layer.mask.canvas, x: 0, y: 0 };
      if (live?.kind === 'replace' && live.target === 'mask') mask.source = live.canvas;
      if (live?.kind === 'stroke' && live.target === 'mask') {
        const m = scratchCanvas('adj-mask', R.w, R.h);
        m.ctx.clearRect(0, 0, R.w, R.h);
        m.ctx.setTransform(1, 0, 0, 1, -R.x, -R.y);
        m.ctx.drawImage(layer.mask.canvas, 0, 0);
        applyStroke(m.ctx, live, R, doc.selection);
        m.ctx.setTransform(1, 0, 0, 1, 0, 0);
        mask = { source: m.canvas, x: R.x, y: R.y };
      }
    }
    const out = hook(this.canvas, R, layer, mask);
    if (!out) return;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(out, 0, 0, R.w, R.h, R.x, R.y, R.w, R.h);
    ctx.globalCompositeOperation = 'source-over';
  }
}
