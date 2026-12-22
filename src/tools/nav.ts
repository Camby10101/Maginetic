// Hand, zoom and eyedropper tools.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import { createCanvas } from '../core/canvas';
import { toHex, type RGB } from '../core/color';
import type { Doc } from '../core/doc';
import { isRaster } from '../core/layer';
import { pixelCursor } from '../view/cursors';
import type { CanvasView } from '../view/view';
import { Tool, type OptSpec, type ToolPointer } from './tool';

export class HandTool extends Tool {
  readonly id = 'hand';
  readonly name = 'Hand';
  readonly icon = 'hand';
  readonly group = 'hand';
  hint = 'Drag to scroll the view. Hold Space to use it from any tool. Double-click fits the image.';
  cursor = 'grab';

  dblclick() {
    this.view.fit();
  }
}

export class ZoomTool extends Tool {
  readonly id = 'zoom';
  readonly name = 'Zoom';
  readonly icon = 'zoom';
  readonly group = 'zoom';
  hint = 'Click to zoom in, Alt-click to zoom out. Drag left/right to zoom smoothly.';
  private start: { sx: number; sy: number; zoom: number; alt: boolean } | null = null;
  private dragged = false;

  constructor(app: App) {
    super(app);
    this.cursor = pixelCursor('zoom-in', 5, 5, 'zoom-in');
  }

  keyDown(e: KeyboardEvent) {
    if (e.key === 'Alt') this.setCursor(true);
    return false;
  }

  keyUp(e: KeyboardEvent) {
    if (e.key === 'Alt') this.setCursor(false);
    return false;
  }

  private setCursor(out: boolean) {
    this.cursor = out ? pixelCursor('zoom-out', 5, 5, 'zoom-out') : pixelCursor('zoom-in', 5, 5, 'zoom-in');
    this.view.updateCursor();
  }

  down(p: ToolPointer) {
    this.start = { sx: p.sx, sy: p.sy, zoom: this.view.zoom, alt: p.alt };
    this.dragged = false;
  }

  move(p: ToolPointer) {
    if (!this.start) return;
    const dx = p.sx - this.start.sx;
    if (!this.dragged && Math.abs(dx) < 4) return;
    this.dragged = true;
    // doubles every 120 px of drag
    this.view.zoomAt(this.start.zoom * Math.pow(2, dx / 120), this.start.sx, this.start.sy);
  }

  up(p: ToolPointer) {
    if (this.start && !this.dragged) this.view.zoomStep(this.start.alt || p.alt ? -1 : 1, p.sx, p.sy);
    this.start = null;
  }

  dblclick() {
    this.view.actualPixels();
  }
}

/** Averages the pixels around (x, y); null when they are fully transparent. */
export function sampleColor(doc: Doc, x: number, y: number, size: number, all: boolean): RGB | null {
  const n = Math.max(1, size);
  const x0 = Math.floor(x) - Math.floor((n - 1) / 2);
  const y0 = Math.floor(y) - Math.floor((n - 1) / 2);
  let src: HTMLCanvasElement;
  let ox = 0;
  let oy = 0;
  const layer = doc.active;
  if (all || !isRaster(layer)) {
    doc.compositor.render();
    src = doc.compositor.canvas;
  } else {
    src = layer.canvas;
    ox = layer.x;
    oy = layer.y;
  }
  const c = createCanvas(n, n, true);
  c.ctx.drawImage(src, x0 - ox, y0 - oy, n, n, 0, 0, n, n);
  const d = c.ctx.getImageData(0, 0, n, n).data;
  let r = 0, g = 0, b = 0, a = 0;
  for (let i = 0; i < d.length; i += 4) {
    const w = d[i + 3];
    r += d[i] * w;
    g += d[i + 1] * w;
    b += d[i + 2] * w;
    a += w;
  }
  if (a === 0) return null;
  return { r: Math.round(r / a), g: Math.round(g / a), b: Math.round(b / a) };
}

export class EyedropperTool extends Tool {
  readonly id = 'eyedropper';
  readonly name = 'Eyedropper';
  readonly icon = 'eyedropper';
  readonly group = 'eyedropper';
  hint = 'Click to pick the foreground color. Alt-click picks the background color.';
  opts = toolOptions('eyedropper', { size: '1', sampleAll: true });
  private prev: RGB | null = null;
  private cur: RGB | null = null;
  private toBg = false;

  constructor(app: App) {
    super(app);
    this.cursor = pixelCursor('eyedropper', 0, 14);
  }

  options(): OptSpec[] {
    return [
      { type: 'select', key: 'size', label: 'Sample', options: [
        { value: '1', label: 'Point' },
        { value: '3', label: '3 × 3 average' },
        { value: '5', label: '5 × 5 average' },
        { value: '11', label: '11 × 11 average' },
      ], width: 120 },
      { type: 'select', key: 'sampleAll', label: 'From', options: [{ value: 'true', label: 'All layers' }, { value: 'false', label: 'Current layer' }], width: 110 },
    ];
  }

  down(p: ToolPointer) {
    // Alt is the key that summoned a temporary eyedropper, so it picks the foreground then.
    this.toBg = p.alt && !this.app.hasTempTool;
    this.prev = this.toBg ? this.app.bg : this.app.fg;
    this.pick(p);
  }

  move(p: ToolPointer) {
    this.pick(p);
  }

  up() {
    this.cur = null;
    this.view.requestOverlay();
  }

  private pick(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    if (p.x < 0 || p.y < 0 || p.x >= doc.width || p.y >= doc.height) return;
    const all = String(this.opts.sampleAll) !== 'false';
    const c = sampleColor(doc, p.x, p.y, parseInt(String(this.opts.size), 10) || 1, all);
    if (!c) return;
    this.cur = c;
    if (this.toBg) this.app.setBg(c);
    else this.app.setFg(c);
    this.app.status(`${toHex(c).toUpperCase()}  R ${c.r}  G ${c.g}  B ${c.b}`);
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (!this.pressed || !this.cur) return;
    const { sx, sy } = view.pointer;
    const R = 38;
    const W = 13;
    ctx.save();
    ctx.lineWidth = W;
    ctx.strokeStyle = toHex(this.cur);
    ctx.beginPath();
    ctx.arc(sx, sy, R, Math.PI, 0);
    ctx.stroke();
    ctx.strokeStyle = toHex(this.prev ?? this.cur);
    ctx.beginPath();
    ctx.arc(sx, sy, R, 0, Math.PI);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    ctx.arc(sx, sy, R + W / 2 + 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(sx, sy, R - W / 2 - 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
