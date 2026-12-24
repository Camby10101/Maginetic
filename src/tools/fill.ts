// Paint bucket, gradient and shape tools.
import type { App } from '../app/app';
import { activeBrush, brushOrient, paintPixels } from '../app/brushes';
import { currentRampLookup } from '../app/ramps';
import { currentSwatches, toolOptions } from '../app/settings';
import { orientPixels } from '../core/brushes';
import { cloneCanvas, createCanvas, type Ctx } from '../core/canvas';
import { luma, toHex, type RGB } from '../core/color';
import { floodMask, layerPixelsDocSpace, maskToCanvas } from '../core/floodfill';
import { intersect, snapOut, type Point, type Rect } from '../core/geom';
import { maskOrigin, RasterLayer } from '../core/layer';
import { evenLinePoints, lineRatioLabel, snapPixelLine } from '../core/snap';
import { roundRectRing, roundRectSpans } from '../core/shapes';
import { svgFilter } from '../core/svgfilters';
import { pixelCursor } from '../view/cursors';
import type { CanvasView } from '../view/view';
import { ditherOn, toRGBs } from '../core/palette';
import { gradientColors, rampIndex, tilePixels, type Pixels, type RampGradient } from '../core/fills';
import { toast } from '../ui/feedback';
import { BufferTool, wrapPainting } from './paint';
import { mirrorTarget } from './shapes';
import { snapPixelEdge, snapPoint } from '../core/snapping';
import { snapper } from './snapto';
import { Tool, type OptSpec, type ToolPointer } from './tool';

export const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9,
  41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

// ---------- paint bucket ----------

export class BucketTool extends Tool {
  readonly id = 'bucket';
  readonly name = 'Paint Bucket';
  readonly icon = 'bucket';
  readonly group = 'fill';
  hint = 'Click to fill similar colors with the foreground color.';
  altPicks = true;
  paints = false;
  opts = toolOptions('bucket', { tolerance: 32, contiguous: true, antialias: false, sampleAll: false, opacity: 100, pattern: 'solid' });

  constructor(app: App) {
    super(app);
    this.cursor = pixelCursor('bucket', 11, 12);
  }

  options(): OptSpec[] {
    return [
      { type: 'number', key: 'opacity', label: 'Opacity', min: 1, max: 100, unit: '%' },
      { type: 'number', key: 'tolerance', label: 'Tolerance', min: 0, max: 255 },
      { type: 'select', key: 'pattern', label: 'Fill', tip: 'Solid color, an ordered dither pattern, or the custom brush repeated across the canvas; patterns line up with the canvas', options: [
        { value: 'solid', label: 'Solid' },
        { value: 'd12', label: 'Dither 12.5%', sep: true },
        { value: 'd25', label: 'Dither 25%' },
        { value: 'd50', label: 'Dither 50%' },
        { value: 'd75', label: 'Dither 75%' },
        { value: 'fgbg', label: 'Dither FG + BG' },
        { value: 'brush', label: 'Custom brush', sep: true },
      ], width: 120 },
      { type: 'sep' },
      { type: 'check', key: 'antialias', label: 'Anti-alias' },
      { type: 'check', key: 'contiguous', label: 'Contiguous' },
      { type: 'check', key: 'sampleAll', label: 'All layers' },
    ];
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    this.pressed = false;
    let x = Math.floor(p.x);
    let y = Math.floor(p.y);
    const wrap = !!wrapPainting(doc);
    // in tile mode a click on one of the copies fills the matching spot, and the fill runs across the tile's edges
    if (wrap) {
      x = ((x % doc.width) + doc.width) % doc.width;
      y = ((y % doc.height) + doc.height) % doc.height;
    }
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
    const t = this.app.paintTarget();
    if (!t) return;
    // the brush pattern: the custom brush as it is turned and flipped for painting (masks fill plain, as with dithers)
    let tile: Pixels | null = null;
    if (this.opts.pattern === 'brush' && t.which !== 'mask') {
      const b = activeBrush();
      if (!b) {
        toast('There is no custom brush to fill with. Pick one in the Brushes panel, or make one with Edit › Define Brush from Selection.');
        return;
      }
      // in the brush's set's colour mode: its own colours, tinted or on the foreground colour's ramp
      tile = orientPixels(paintPixels(b.pixels, b.set, this.app.fg, false), brushOrient());
    }
    const W = doc.width;
    const H = doc.height;
    let img: ImageData;
    if (this.opts.sampleAll) {
      doc.compositor.render();
      img = layerPixelsDocSpace(doc.compositor.canvas, 0, 0, W, H);
    } else if (t.which === 'mask') {
      const o = maskOrigin(t.layer);
      img = layerPixelsDocSpace(t.layer.mask!.canvas, o.x, o.y, W, H);
    } else {
      const l = t.layer as RasterLayer;
      img = layerPixelsDocSpace(l.canvas, l.x, l.y, W, H);
    }
    const res = floodMask(img.data, W, H, x, y, this.opts.tolerance, this.opts.contiguous, wrap);
    if (!res) return;
    const mask = maskToCanvas(res.mask, W, H, this.opts.antialias, res.bounds);
    if (doc.selection.active) {
      const mc = mask.getContext('2d')!;
      mc.globalCompositeOperation = 'destination-in';
      mc.drawImage(doc.selection.canvas, 0, 0);
    }
    const area = intersect({ x: res.bounds.x - 1, y: res.bounds.y - 1, w: res.bounds.w + 2, h: res.bounds.h + 2 }, doc.rect);
    if (!area) return;
    const tx = doc.beginPixels(t.layer, t.which, area, 'Paint Bucket', 'bucket');
    if (!tx) return;
    const r = tx.rect;
    const op = this.opts.opacity / 100;
    if (t.which === 'mask') {
      const o = maskOrigin(t.layer);
      const ctx = t.layer.mask!.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, -o.x, -o.y);
      ctx.globalAlpha = op;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.globalAlpha = op * (luma(this.app.fg) / 255);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(mask, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.restore();
    } else {
      const l = t.layer as RasterLayer;
      const fill = createCanvas(r.w, r.h);
      fillPattern(fill.ctx, r, this.opts.pattern, this.app.fg, this.app.bg, tile);
      fill.ctx.globalCompositeOperation = 'destination-in';
      fill.ctx.drawImage(mask, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      const ctx = l.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, -l.x, -l.y);
      ctx.globalAlpha = op;
      ctx.globalCompositeOperation = l.alphaLocked ? 'source-atop' : 'source-over';
      ctx.drawImage(fill.canvas, r.x, r.y);
      ctx.restore();
    }
    tx.commit();
  }
}

const PATTERN_LEVEL: Record<string, number> = { d50: 0.5, d25: 0.25, d75: 0.75, d12: 0.125 };

/** Fills ctx (covering doc rect r) with a solid colour, a dither pattern or a tiled brush, lined up with the canvas. */
function fillPattern(ctx: Ctx, r: Rect, pattern: string, fg: RGB, bg: RGB, tile: Pixels | null = null) {
  if (pattern === 'brush' && tile) {
    const img = ctx.createImageData(r.w, r.h);
    img.data.set(tilePixels(tile, r));
    ctx.putImageData(img, 0, 0);
    return;
  }
  if (pattern === 'solid' || !(pattern in PATTERN_LEVEL || pattern === 'fgbg')) {
    ctx.fillStyle = toHex(fg);
    ctx.fillRect(0, 0, r.w, r.h);
    return;
  }
  const img = ctx.createImageData(r.w, r.h);
  const d = img.data;
  const level = PATTERN_LEVEL[pattern] ?? 0.5;
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w; x++) {
      const on = ditherOn(level, r.x + x, r.y + y);
      if (!on && pattern !== 'fgbg') continue;
      const c = on ? fg : bg;
      const i = (y * r.w + x) * 4;
      d[i] = c.r;
      d[i + 1] = c.g;
      d[i + 2] = c.b;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---------- gradient ----------

type GradType = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

function gradT(type: GradType, a: Point, b: Point): (x: number, y: number) => number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = Math.max(1e-9, dx * dx + dy * dy);
  const len = Math.sqrt(len2);
  const ang0 = Math.atan2(dy, dx);
  const ux = dx / len;
  const uy = dy / len;
  switch (type) {
    case 'linear':
      return (x, y) => ((x - a.x) * dx + (y - a.y) * dy) / len2;
    case 'reflected':
      return (x, y) => Math.abs(((x - a.x) * dx + (y - a.y) * dy) / len2);
    case 'radial':
      return (x, y) => Math.hypot(x - a.x, y - a.y) / len;
    case 'angle':
      return (x, y) => {
        let t = (Math.atan2(y - a.y, x - a.x) - ang0) / (Math.PI * 2);
        t -= Math.floor(t);
        return t;
      };
    case 'diamond':
      return (x, y) => {
        const px = x - a.x;
        const py = y - a.y;
        return (Math.abs(px * ux + py * uy) + Math.abs(-px * uy + py * ux)) / len;
      };
  }
}

export class GradientTool extends BufferTool {
  readonly id = 'gradient';
  readonly name = 'Gradient';
  readonly icon = 'gradient';
  readonly group = 'fill';
  hint = 'Drag to draw a gradient. Shift snaps the angle to 45°.';
  brushCursor = false;
  paints = false;
  altPicks = true;
  cursor = 'crosshair';
  opts = toolOptions('gradient', { type: 'linear' as GradType, colors: 'fg-bg', reverse: false, opacity: 100, dither: 'none', rampDither: '4', ditherWidth: 50 });
  private a: Point | null = null;
  private b: Point | null = null;
  private area: Rect | null = null;
  private maskPreview: HTMLCanvasElement | null = null;
  private raf = 0;
  /** A ramp gradient's colours, in order, while dragging one. */
  private ramp: RGB[] | null = null;

  private rampMode = () => this.opts.colors === 'ramp' || this.opts.colors === 'ramp-bg';

  options(): OptSpec[] {
    return [
      { type: 'select', key: 'type', label: 'Type', options: [
        { value: 'linear', label: 'Linear' },
        { value: 'radial', label: 'Radial' },
        { value: 'angle', label: 'Angle' },
        { value: 'reflected', label: 'Reflected' },
        { value: 'diamond', label: 'Diamond' },
      ], width: 100 },
      { type: 'select', key: 'colors', label: 'Colors', options: [
        { value: 'fg-bg', label: 'Foreground → Background' },
        { value: 'fg-clear', label: 'Foreground → Transparent' },
        { value: 'bw', label: 'Black → White' },
        { value: 'ramp', label: 'Foreground’s ramp', sep: true },
        { value: 'ramp-bg', label: 'Foreground → Background on the ramp' },
      ], width: 190, tip: 'Ramps are the rows of the Swatches panel. A ramp gradient uses only its colors, dithered where they meet; with no ramp in common, the colors between are the nearest swatches.' },
      { type: 'check', key: 'reverse', label: 'Reverse' },
      { type: 'sep' },
      { type: 'number', key: 'opacity', label: 'Opacity', min: 1, max: 100, unit: '%' },
      ...(this.rampMode()
        ? ([
            { type: 'select', key: 'rampDither', label: 'Dither', options: [
              { value: '2', label: '2×2' },
              { value: '4', label: '4×4' },
              { value: '8', label: '8×8' },
            ], width: 64, tip: 'The ordered dither pattern where two ramp colors meet: 2×2 is coarse, 8×8 the smoothest' },
            { type: 'number', key: 'ditherWidth', label: 'Width', min: 0, max: 100, unit: '%', tip: 'How much of the way from one ramp color to the next is dithered: 0% gives hard bands' },
          ] as OptSpec[])
        : ([
            { type: 'select', key: 'dither', label: 'Dither', options: [
              { value: 'none', label: 'Smooth' },
              { value: 'bayer', label: 'Pixel dither (2 colors)' },
              { value: 'steps', label: 'Banded (8 steps)' },
            ], width: 170, tip: 'Pixel-art gradients made of pure colors' },
          ] as OptSpec[])),
    ];
  }

  private colors(): [RGB & { a: number }, RGB & { a: number }] {
    const fg = this.app.fg;
    const bg = this.app.bg;
    let c0: RGB & { a: number };
    let c1: RGB & { a: number };
    if (this.opts.colors === 'fg-clear') {
      c0 = { ...fg, a: 1 };
      c1 = { ...fg, a: 0 };
    } else if (this.opts.colors === 'bw') {
      c0 = { r: 0, g: 0, b: 0, a: 1 };
      c1 = { r: 255, g: 255, b: 255, a: 1 };
    } else {
      c0 = { ...fg, a: 1 };
      c1 = { ...bg, a: 1 };
    }
    return this.opts.reverse ? [c1, c0] : [c0, c1];
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    this.ramp = null;
    if (this.rampMode()) {
      if (doc.editMask && doc.active?.mask) {
        toast('A ramp gradient paints colors, and a mask has none. Pick other Colors, or paint on the layer.');
        this.pressed = false;
        return;
      }
      this.ramp = gradientColors(this.opts.colors as RampGradient, this.app.fg, this.app.bg, currentRampLookup(), toRGBs(currentSwatches()));
      if (this.opts.reverse) this.ramp.reverse();
    }
    // a ramp gradient is the ramp's colours only: a soft selection edge cuts it rather than blending them
    if (!this.begin('paint', this.opts.opacity / 100, 1, false, !!this.ramp)) return;
    this.area = doc.selection.bounds ? intersect(snapOut(doc.selection.bounds), doc.rect) : doc.rect;
    this.a = { x: p.x, y: p.y };
    this.b = null;
    if (this.tgt!.which === 'mask') {
      // mask gradients replace the mask's values, so they preview as a replacement
      doc.live = { kind: 'replace', layer: this.tgt!.layer, target: 'mask', canvas: cloneCanvas(this.tgt!.layer.mask!.canvas).canvas };
      this.maskPreview = (doc.live as { canvas: HTMLCanvasElement }).canvas;
    } else this.maskPreview = null;
  }

  move(p: ToolPointer) {
    if (!this.a || !this.area) return;
    let b = { x: p.x, y: p.y };
    if (p.shift) {
      const dx = b.x - this.a.x;
      const dy = b.y - this.a.y;
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(dx, dy);
      b = { x: this.a.x + Math.cos(ang) * len, y: this.a.y + Math.sin(ang) * len };
    }
    this.b = b;
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
    this.view.requestOverlay();
  }

  /** Draws the gradient for the current drag into the stroke buffer (or the mask preview). */
  private render() {
    const doc = this.doc;
    if (!doc || !this.a || !this.b || !this.area || !this.buf) return;
    const area = this.area;
    const [c0, c1] = this.colors();
    const target = this.maskPreview ? createCanvas(area.w, area.h) : null;
    const ctx: Ctx = target ? target.ctx : this.buf.ctx;
    const ox = target ? area.x : 0;
    const oy = target ? area.y : 0;
    if (!target) ctx.clearRect(area.x, area.y, area.w, area.h);
    const type = this.opts.type as GradType;
    const a = this.a;
    const b = this.b;
    const ramp = this.ramp;
    if (!ramp && this.opts.dither === 'none' && type !== 'diamond') {
      const css = (c: RGB & { a: number }) => `rgba(${c.r},${c.g},${c.b},${c.a})`;
      let g: CanvasGradient;
      if (type === 'linear') g = ctx.createLinearGradient(a.x - ox, a.y - oy, b.x - ox, b.y - oy);
      else if (type === 'reflected') g = ctx.createLinearGradient(2 * a.x - b.x - ox, 2 * a.y - b.y - oy, b.x - ox, b.y - oy);
      else if (type === 'radial') g = ctx.createRadialGradient(a.x - ox, a.y - oy, 0, a.x - ox, a.y - oy, Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y)));
      else g = ctx.createConicGradient(Math.atan2(b.y - a.y, b.x - a.x), a.x - ox, a.y - oy);
      if (type === 'reflected') {
        g.addColorStop(0, css(c1));
        g.addColorStop(0.5, css(c0));
        g.addColorStop(1, css(c1));
      } else {
        g.addColorStop(0, css(c0));
        g.addColorStop(1, css(c1));
      }
      ctx.fillStyle = g;
      ctx.fillRect(area.x - ox, area.y - oy, area.w, area.h);
    } else {
      const f = gradT(type, a, b);
      const img = new ImageData(area.w, area.h);
      const d = img.data;
      const mode = this.opts.dither;
      const size = Number(this.opts.rampDither) || 4;
      const width = Math.min(100, Math.max(0, Number(this.opts.ditherWidth))) / 100;
      for (let y = 0; y < area.h; y++) {
        const py = area.y + y;
        for (let x = 0; x < area.w; x++) {
          const px = area.x + x;
          let t = Math.min(1, Math.max(0, f(px + 0.5, py + 0.5)));
          if (ramp) {
            // only the ramp's own colours, dithered between neighbours
            const c = ramp[rampIndex(t, ramp.length, width, size, px, py)];
            const i = (y * area.w + x) * 4;
            d[i] = c.r;
            d[i + 1] = c.g;
            d[i + 2] = c.b;
            d[i + 3] = 255;
            continue;
          }
          if (mode === 'bayer') t = t * 64 > BAYER8[(py & 7) * 8 + (px & 7)] + 0.5 ? 1 : 0;
          else if (mode === 'steps') t = Math.min(7, Math.floor(t * 8)) / 7;
          const i = (y * area.w + x) * 4;
          const al = c0.a + (c1.a - c0.a) * t;
          d[i] = c0.r + (c1.r - c0.r) * t;
          d[i + 1] = c0.g + (c1.g - c0.g) * t;
          d[i + 2] = c0.b + (c1.b - c0.b) * t;
          d[i + 3] = al * 255;
        }
      }
      ctx.putImageData(img, area.x - ox, area.y - oy);
    }
    if (target && this.maskPreview) this.composeMask(target.canvas);
    this.touched(area);
  }

  /** Mask target: the preview is the original mask blended toward the gradient's luminance. */
  private composeMask(grad: HTMLCanvasElement) {
    const doc = this.doc!;
    const layer = this.tgt!.layer;
    const area = this.area!;
    const prev = this.maskPreview!;
    const o = maskOrigin(layer);
    const pctx = prev.getContext('2d')!;
    // restore the original mask, then blend in the gradient as alpha
    pctx.save();
    pctx.globalCompositeOperation = 'copy';
    pctx.drawImage(layer.mask!.canvas, 0, 0);
    pctx.restore();
    const g = createCanvas(area.w, area.h);
    g.ctx.filter = svgFilter([{ tag: 'feColorMatrix', attrs: { type: 'luminanceToAlpha' } }]);
    // flatten the gradient on white first so transparency reads as white (reveal)
    const flat = createCanvas(area.w, area.h);
    flat.ctx.fillStyle = '#fff';
    flat.ctx.fillRect(0, 0, area.w, area.h);
    flat.ctx.drawImage(grad, 0, 0);
    g.ctx.drawImage(flat.canvas, 0, 0);
    g.ctx.filter = 'none';
    const sel = createCanvas(area.w, area.h);
    if (doc.selection.active) sel.ctx.drawImage(doc.selection.canvas, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
    else {
      sel.ctx.fillStyle = '#fff';
      sel.ctx.fillRect(0, 0, area.w, area.h);
    }
    g.ctx.globalCompositeOperation = 'destination-in';
    g.ctx.drawImage(sel.canvas, 0, 0);
    const op = this.opts.opacity / 100;
    pctx.save();
    pctx.globalAlpha = op;
    pctx.globalCompositeOperation = 'destination-out';
    pctx.drawImage(sel.canvas, area.x - o.x, area.y - o.y);
    pctx.globalCompositeOperation = 'lighter';
    pctx.drawImage(g.canvas, area.x - o.x, area.y - o.y);
    pctx.restore();
  }

  up() {
    const doc = this.doc;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (!doc || !this.a) return;
    const hadB = !!this.b;
    if (hadB) this.render();
    this.a = null;
    this.b = null;
    if (!hadB) {
      this.abort();
      return;
    }
    if (this.maskPreview) {
      const layer = this.tgt!.layer;
      doc.live = null;
      this.live = null;
      const tx = doc.beginPixels(layer, 'mask', this.area!, 'Gradient', 'gradient');
      if (tx) {
        const o = maskOrigin(layer);
        const ctx = layer.mask!.ctx;
        const r = tx.rect;
        ctx.save();
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(this.maskPreview, r.x - o.x, r.y - o.y, r.w, r.h, r.x - o.x, r.y - o.y, r.w, r.h);
        ctx.restore();
        tx.commit();
      }
      this.maskPreview = null;
      return;
    }
    this.commit_('Gradient', 'gradient');
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (!this.a || !this.b) return;
    const s = view.toScreen(this.a.x, this.a.y);
    const e = view.toScreen(this.b.x, this.b.y);
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(e.x, e.y);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    for (const q of [s, e]) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(Math.round(q.x) - 3, Math.round(q.y) - 3, 6, 6);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(Math.round(q.x) - 3.5, Math.round(q.y) - 3.5, 7, 7);
    }
    ctx.restore();
  }
}

// ---------- shapes ----------

type ShapeKind = 'rect' | 'ellipse' | 'line';

export class ShapeTool extends BufferTool {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly group = 'shape';
  hint = 'Drag to draw. Shift constrains, Alt draws from the center.';
  brushCursor = false;
  paints = true;
  altPicks = false;
  cursor = 'crosshair';
  private a: Point | null = null;
  private b: Point | null = null;
  private last: Rect | null = null;
  private alt = false;
  private shift = false;
  /** The ratio of the pixel line being dragged ("2:1"), shown beside the pointer while its steps are even. */
  private ratio: string | null = null;
  /** Where the drag started, before snapping (which end of a pixel shape it is depends on the way it goes). */
  private a0: Point | null = null;

  constructor(app: App, private kind: ShapeKind) {
    super(app);
    this.id = `shape-${kind}`;
    this.name = kind === 'rect' ? 'Rectangle' : kind === 'ellipse' ? 'Ellipse' : 'Line';
    this.icon = this.id;
    this.opts = toolOptions(this.id, { style: kind === 'line' ? 'stroke' : 'fill', width: kind === 'line' ? 3 : 2, antialias: true, opacity: 100, newLayer: false, ...(kind === 'rect' ? { radius: 0 } : {}) });
    if (kind === 'line') this.hint = 'Drag to draw a line. Shift snaps it to 45°, or with Anti-alias off to clean pixel steps (2:1, 3:1…).';
  }

  options(): OptSpec[] {
    const o: OptSpec[] = [];
    if (this.kind !== 'line') o.push({ type: 'select', key: 'style', label: 'Style', options: [{ value: 'fill', label: 'Fill' }, { value: 'stroke', label: 'Outline' }, { value: 'both', label: 'Fill + outline' }], width: 120 });
    // the outline width only matters when there is an outline
    if (this.kind === 'line' || this.opts.style !== 'fill') o.push({ type: 'number', key: 'width', label: this.kind === 'line' ? 'Weight' : 'Outline', min: 1, max: 500, unit: 'px' });
    if (this.kind === 'rect') o.push({ type: 'number', key: 'radius', label: 'Radius', min: 0, max: 500, unit: 'px', tip: 'Rounds the corners' });
    o.push(
      { type: 'number', key: 'opacity', label: 'Opacity', min: 1, max: 100, unit: '%' },
      { type: 'sep' },
      { type: 'check', key: 'antialias', label: 'Anti-alias', tip: 'Turn off for crisp pixel-art shapes' },
      { type: 'check', key: 'newLayer', label: 'New layer' },
    );
    return o;
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    if (this.opts.newLayer && !(doc.editMask && doc.active?.mask)) {
      const l = new RasterLayer(doc.nextLayerName(this.name), doc.width, doc.height);
      doc.addLayer(l, undefined, `New ${this.name} Layer`);
    }
    if (!this.begin('paint', this.opts.opacity / 100, luma(this.app.fg) / 255)) return;
    const snap = !this.opts.antialias;
    this.a = snap ? { x: Math.floor(p.x), y: Math.floor(p.y) } : { x: p.x, y: p.y };
    this.a0 = { x: p.x, y: p.y };
    this.b = null;
    this.last = null;
  }

  move(p: ToolPointer) {
    if (!this.a || !this.buf) return;
    const snap = !this.opts.antialias;
    this.b = snap ? { x: Math.floor(p.x), y: Math.floor(p.y) } : { x: p.x, y: p.y };
    this.snapEnds(p);
    this.alt = p.alt;
    this.shift = p.shift;
    this.draw();
  }

  /**
   * Puts the shape's ends on guides and the rest within reach (View › Snap). A pixel shape covers its end pixels, so
   * its top left end starts just after a line and its bottom right end stops just before one.
   */
  private snapEnds(p: ToolPointer) {
    const s = snapper(this.doc, this.view.zoom);
    const a0 = this.a0;
    if (!s || !a0) return;
    if (this.opts.antialias) {
      this.a = snapPoint(a0, s.t, s.tol);
      this.b = snapPoint(p, s.t, s.tol);
      return;
    }
    const right = p.x >= a0.x;
    const down = p.y >= a0.y;
    this.a = { x: snapPixelEdge(a0.x, s.t.x, s.tol, right ? 'low' : 'high'), y: snapPixelEdge(a0.y, s.t.y, s.tol, down ? 'low' : 'high') };
    this.b = { x: snapPixelEdge(p.x, s.t.x, s.tol, right ? 'high' : 'low'), y: snapPixelEdge(p.y, s.t.y, s.tol, down ? 'high' : 'low') };
  }

  private geom(): { x0: number; y0: number; x1: number; y1: number } | null {
    if (!this.a || !this.b) return null;
    let { x: x0, y: y0 } = this.a;
    let { x: x1, y: y1 } = this.b;
    if (this.shift) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      if (this.kind === 'line' && !this.opts.antialias) {
        // pixel lines snap to the nearest clean ratio (1:1, 2:1, 3:1…), a whole number of steps long
        const l = snapPixelLine(dx, dy);
        x1 = x0 + l.dx;
        y1 = y0 + l.dy;
      } else if (this.kind === 'line') {
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        x1 = x0 + Math.round(Math.cos(ang) * len);
        y1 = y0 + Math.round(Math.sin(ang) * len);
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        x1 = x0 + Math.sign(dx || 1) * m;
        y1 = y0 + Math.sign(dy || 1) * m;
      }
    }
    if (this.alt && this.kind !== 'line') {
      const dx = x1 - x0;
      const dy = y1 - y0;
      x1 = x0 + dx;
      y1 = y0 + dy;
      x0 -= dx;
      y0 -= dy;
    }
    return { x0, y0, x1, y1 };
  }

  private draw() {
    const g = this.geom();
    const doc = this.doc;
    if (!g || !doc || !this.buf) return;
    const buf = this.buf.ctx;
    if (this.last) buf.clearRect(this.last.x, this.last.y, this.last.w, this.last.h);
    // with symmetry on the shape is drawn aside, then copied in once for each mirror image
    const mirror = mirrorTarget(doc);
    const ctx = mirror ? mirror.ctx : buf;
    const fg = this.tgt!.which === 'mask' ? '#000000' : toHex(this.app.fg);
    const bg = this.tgt!.which === 'mask' ? '#000000' : toHex(this.app.bg);
    const w = this.opts.width;
    const style = this.kind === 'line' ? 'stroke' : this.opts.style;
    const fillCol = fg;
    const strokeCol = style === 'both' ? bg : fg;
    const aa = this.opts.antialias;
    const pad = Math.ceil(w) + 2;
    const rx0 = Math.min(g.x0, g.x1);
    const ry0 = Math.min(g.y0, g.y1);
    const rw = Math.abs(g.x1 - g.x0);
    const rh = Math.abs(g.y1 - g.y0);
    let bounds: Rect = { x: Math.floor(rx0) - pad, y: Math.floor(ry0) - pad, w: Math.ceil(rw) + pad * 2 + 1, h: Math.ceil(rh) + pad * 2 + 1 };
    this.ratio = null;
    if (this.kind === 'line') {
      if (aa) {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(g.x0, g.y0);
        ctx.lineTo(g.x1, g.y1);
        ctx.stroke();
      } else {
        this.pixelLine(ctx, evenLinePoints(g.x0, g.y0, g.x1, g.y1), Math.max(1, Math.round(w)), strokeCol);
        this.ratio = lineRatioLabel(g.x1 - g.x0, g.y1 - g.y0);
      }
    } else if (this.kind === 'rect' && this.opts.radius > 0) {
      this.roundRect(ctx, rx0, ry0, aa ? rw : rw + 1, aa ? rh : rh + 1, style, fillCol, strokeCol, w, aa);
    } else if (this.kind === 'rect') {
      // pixel shapes include the end pixel, smooth shapes span the drag exactly
      const x = rx0;
      const y = ry0;
      const W = aa ? rw : rw + 1;
      const H = aa ? rh : rh + 1;
      if (style !== 'stroke') {
        ctx.fillStyle = fillCol;
        ctx.fillRect(x, y, W, H);
      }
      if (style !== 'fill') {
        ctx.fillStyle = strokeCol;
        const t = Math.min(w, W / 2, H / 2);
        ctx.fillRect(x, y, W, t);
        ctx.fillRect(x, y + H - t, W, t);
        ctx.fillRect(x, y + t, t, H - 2 * t);
        ctx.fillRect(x + W - t, y + t, t, H - 2 * t);
      }
    } else {
      if (aa) {
        const cx = rx0 + rw / 2;
        const cy = ry0 + rh / 2;
        if (style !== 'stroke') {
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rw / 2, rh / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (style !== 'fill') {
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(0.1, rw / 2 - w / 2), Math.max(0.1, rh / 2 - w / 2), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        const x = Math.round(rx0);
        const y = Math.round(ry0);
        const W = Math.round(rw) + 1;
        const H = Math.round(rh) + 1;
        if (style !== 'stroke') this.pixelEllipse(ctx, x, y, W, H, fillCol, 0);
        if (style !== 'fill') this.pixelEllipse(ctx, x, y, W, H, strokeCol, Math.max(1, Math.round(w)));
      }
    }
    // (the images are made from all of the shape: a part off the canvas can land on it turned)
    if (mirror) bounds = mirror.apply(buf, bounds);
    bounds = intersect(bounds, doc.rect) ?? bounds;
    this.touched(union2(this.last, bounds));
    this.last = bounds;
  }

  /** A rectangle with rounded corners: smooth, or in whole pixels with clean 1 px outlines. */
  private roundRect(ctx: Ctx, x: number, y: number, W: number, H: number, style: string, fillCol: string, strokeCol: string, w: number, aa: boolean) {
    const r = this.opts.radius as number;
    if (aa) {
      const rr = Math.min(r, W / 2, H / 2);
      const t = Math.min(w, W / 2, H / 2);
      if (style !== 'stroke') {
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.roundRect(x, y, W, H, rr);
        ctx.fill();
      }
      if (style !== 'fill') {
        // the outline stays inside the box, like the square-cornered one
        ctx.fillStyle = strokeCol;
        ctx.beginPath();
        ctx.roundRect(x, y, W, H, rr);
        if (W - 2 * t > 0 && H - 2 * t > 0) ctx.roundRect(x + t, y + t, W - 2 * t, H - 2 * t, Math.max(0, rr - t));
        ctx.fill('evenodd');
      }
      return;
    }
    const spans = (list: { y: number; x0: number; x1: number }[], col: string) => {
      ctx.fillStyle = col;
      for (const s of list) ctx.fillRect(x + s.x0, y + s.y, s.x1 - s.x0, 1);
    };
    if (style !== 'stroke') spans(roundRectSpans(W, H, r), fillCol);
    if (style !== 'fill') spans(roundRectRing(W, H, r, Math.max(1, Math.round(w))), strokeCol);
  }

  /** Filled (ring = 0) or outlined pixel ellipse inside the box. */
  private pixelEllipse(ctx: Ctx, x: number, y: number, W: number, H: number, col: string, ring: number) {
    const span = (w: number, h: number, yy: number) => {
      const ry = h / 2;
      const rx = w / 2;
      const dy = yy + 0.5 - ry;
      if (Math.abs(dy) > ry) return null;
      const hw = rx * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2));
      return [Math.round(rx - hw), Math.round(rx + hw)];
    };
    ctx.fillStyle = col;
    for (let yy = 0; yy < H; yy++) {
      const o = span(W, H, yy);
      if (!o || o[1] <= o[0]) continue;
      if (!ring) {
        ctx.fillRect(x + o[0], y + yy, o[1] - o[0], 1);
        continue;
      }
      const iy = yy - ring;
      const inner = W - 2 * ring > 0 && H - 2 * ring > 0 && iy >= 0 && iy < H - 2 * ring ? span(W - 2 * ring, H - 2 * ring, iy) : null;
      if (!inner || inner[1] <= inner[0]) ctx.fillRect(x + o[0], y + yy, o[1] - o[0], 1);
      else {
        ctx.fillRect(x + o[0], y + yy, inner[0] + ring - o[0], 1);
        ctx.fillRect(x + inner[1] + ring, y + yy, o[1] - inner[1] - ring, 1);
      }
    }
  }

  /** A hard pixel line: a w × w square on each of its pixels (laid in even steps, see evenLinePoints). */
  private pixelLine(ctx: Ctx, points: [number, number][], w: number, col: string) {
    ctx.fillStyle = col;
    const off = Math.floor((w - 1) / 2);
    for (const [x, y] of points) ctx.fillRect(x - off, y - off, w, w);
  }

  /** Pressing or letting go of Shift or Alt mid-drag changes the shape straight away. */
  private modifier(e: KeyboardEvent, down: boolean) {
    if (e.repeat || !this.live || !this.a || !this.b) return;
    if (e.key === 'Shift') this.shift = down;
    else if (e.key === 'Alt') this.alt = down;
    else return;
    this.draw();
    this.view.requestOverlay();
  }

  keyDown(e: KeyboardEvent): boolean {
    if (super.keyDown(e)) return true;
    this.modifier(e, true);
    return false;
  }

  keyUp(e: KeyboardEvent): boolean {
    this.modifier(e, false);
    return false;
  }

  overlay(_ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (this.live && this.b && this.ratio) view.showCursorLabel(this.ratio);
  }

  up() {
    if (!this.a) return;
    const had = !!this.b;
    this.a = null;
    this.b = null;
    this.ratio = null;
    if (!had) {
      this.abort();
      return;
    }
    this.commit_(this.name, this.icon);
  }
}

function union2(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

