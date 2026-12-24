// Selection tools: rectangular & elliptical marquee, lasso, polygonal lasso, magic wand.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import { createCanvas, type Ctx } from '../core/canvas';
import type { Doc } from '../core/doc';
import { floodMask, layerPixelsDocSpace, maskToCanvas } from '../core/floodfill';
import { boundsOfPoints, type Point, type Rect } from '../core/geom';
import { isRaster } from '../core/layer';
import type { SelMode } from '../core/selection';
import type { CanvasView } from '../view/view';
import { pixelCursor } from '../view/cursors';
import { snapAt, snapMove } from './snapto';
import { Tool, type OptSpec, type ToolPointer } from './tool';

export const SEL_MODE_OPT: OptSpec = {
  type: 'seg',
  key: 'mode',
  options: [
    { value: 'replace', icon: 'sel-new', tip: 'New selection' },
    { value: 'add', icon: 'sel-add', tip: 'Add to selection (Shift)' },
    { value: 'subtract', icon: 'sel-sub', tip: 'Subtract from selection (Alt)' },
    { value: 'intersect', icon: 'sel-int', tip: 'Intersect with selection (Shift+Alt)' },
  ],
};

function modeFor(p: { shift: boolean; alt: boolean }, base: SelMode): SelMode {
  if (p.shift && p.alt) return 'intersect';
  if (p.shift) return 'add';
  if (p.alt) return 'subtract';
  return base;
}

/** Builds a selection mask from a drawing function, honouring anti-aliasing and feather. */
function shapeMask(doc: Doc, draw: (ctx: Ctx) => void, antialias: boolean): HTMLCanvasElement {
  const c = createCanvas(doc.width, doc.height, !antialias);
  c.ctx.fillStyle = '#fff';
  draw(c.ctx);
  if (!antialias) {
    const img = c.ctx.getImageData(0, 0, doc.width, doc.height);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 128 ? 255 : 0;
    c.ctx.putImageData(img, 0, 0);
  }
  return c.canvas;
}

function applyShape(doc: Doc, label: string, draw: (ctx: Ctx) => void, bounds: Rect, mode: SelMode, antialias: boolean, feather: number) {
  doc.changeSelection(label, (sel) => {
    if (feather > 0 || antialias) sel.apply(draw, bounds, mode, feather);
    else sel.combineCanvas(shapeMask(doc, draw, false), mode, { x: bounds.x - 1, y: bounds.y - 1, w: bounds.w + 2, h: bounds.h + 2 });
  });
}

/** Moves the selection outline when a selection tool drags inside it. */
class OutlineMover {
  dx = 0;
  dy = 0;
  /** `snap` puts the selection's edges or middle on guides and the rest (View › Snap) for a move by (dx, dy). */
  constructor(
    private start: Point,
    private snap: (dx: number, dy: number) => Point = (dx, dy) => ({ x: dx, y: dy }),
  ) {}
  update(p: Point) {
    const m = this.snap(Math.round(p.x - this.start.x), Math.round(p.y - this.start.y));
    this.dx = m.x;
    this.dy = m.y;
  }
  commit(doc: Doc) {
    if (!this.dx && !this.dy) return;
    const snap = doc.selection.snapshot();
    if (!snap) return;
    const { dx, dy } = this;
    doc.changeSelection('Move Selection', (sel) => {
      const moved = { x: snap.bounds.x + dx, y: snap.bounds.y + dy, w: snap.bounds.w, h: snap.bounds.h };
      sel.restore({ bounds: moved, data: snap.data });
      sel.recomputeBounds(moved);
    });
  }
  draw(ctx: CanvasRenderingContext2D, view: CanvasView, doc: Doc) {
    const z = view.zoom;
    const o = view.toScreen(this.dx, this.dy);
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(z, z);
    ctx.lineWidth = 1 / z;
    ctx.setLineDash([4 / z, 4 / z]);
    ctx.strokeStyle = '#fff';
    ctx.stroke(doc.selection.outline());
    ctx.lineDashOffset = 4 / z;
    ctx.strokeStyle = '#000';
    ctx.stroke(doc.selection.outline());
    ctx.restore();
  }
}

abstract class SelectTool extends Tool {
  cursor = 'crosshair';
  protected mover: OutlineMover | null = null;
  declare opts: { mode: SelMode; feather: number; antialias: boolean; [k: string]: unknown };

  /** Returns true (and starts moving the outline) when the press is inside the selection. */
  protected maybeMove(p: ToolPointer): boolean {
    const doc = this.doc!;
    if (p.shift || p.alt || this.opts.mode !== 'replace') return false;
    if (!doc.selection.active || doc.selection.alphaAt(p.x, p.y) < 128) return false;
    const box = doc.selection.bounds;
    this.mover = new OutlineMover({ x: p.x, y: p.y }, (dx, dy) => snapMove(this.doc, this.view.zoom, box, dx, dy));
    this.view.el.style.cursor = 'move';
    return true;
  }

  protected moverMove(p: ToolPointer) {
    this.mover?.update(p);
    this.view.requestOverlay();
  }

  protected moverUp() {
    if (this.mover && this.doc) this.mover.commit(this.doc);
    this.mover = null;
  }

  get hidesSelection() {
    return this.mover !== null;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (this.mover && this.doc) this.mover.draw(ctx, view, this.doc);
  }

  protected deselectIfClick(doc: Doc, mode: SelMode) {
    if (mode === 'replace' && doc.selection.active) doc.changeSelection('Deselect', (s) => s.clear());
  }
}

export class MarqueeTool extends SelectTool {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly group = 'marquee';
  hint: string;
  private start: Point | null = null;
  private cur: Point | null = null;
  private moved = false;
  private alt = false;
  private shift = false;
  /** Modifiers held since the press pick the mode (add / subtract); they constrain only once pressed again. */
  private altFromPress = false;
  private shiftFromPress = false;
  private mode: SelMode = 'replace';

  constructor(app: App, private shape: 'rect' | 'ellipse') {
    super(app);
    this.id = shape === 'rect' ? 'marquee-rect' : 'marquee-ellipse';
    this.name = shape === 'rect' ? 'Rectangular Marquee' : 'Elliptical Marquee';
    this.icon = this.id;
    this.hint = 'Drag to select. Shift adds, Alt subtracts. While dragging: Shift constrains, Alt draws from the center.';
    this.opts = toolOptions(this.id, { mode: 'replace' as SelMode, feather: 0, antialias: true, style: 'normal', fixedW: 64, fixedH: 64 });
  }

  options(): OptSpec[] {
    const o: OptSpec[] = [SEL_MODE_OPT, { type: 'sep' }, { type: 'number', key: 'feather', label: 'Feather', min: 0, max: 250, unit: 'px' }];
    if (this.shape === 'ellipse') o.push({ type: 'check', key: 'antialias', label: 'Anti-alias' });
    o.push({ type: 'sep' }, { type: 'select', key: 'style', label: 'Style', options: [{ value: 'normal', label: 'Normal' }, { value: 'ratio', label: 'Fixed ratio' }, { value: 'size', label: 'Fixed size' }], width: 110 });
    if (this.opts.style !== 'normal') {
      o.push({ type: 'number', key: 'fixedW', label: 'W', min: 1, max: 30000 }, { type: 'number', key: 'fixedH', label: 'H', min: 1, max: 30000 });
    }
    return o;
  }

  optionChanged(key: string) {
    if (key === 'style') this.app.events.emit('tool', undefined);
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (this.maybeMove(p)) return;
    this.mode = modeFor(p, this.opts.mode);
    // its corners snap to guides and the rest (View › Snap)
    p = { ...p, ...snapAt(this.doc, this.view.zoom, p) };
    this.start = { x: Math.round(p.x), y: Math.round(p.y) };
    this.cur = this.start;
    this.moved = false;
    this.altFromPress = p.alt;
    this.shiftFromPress = p.shift;
    this.alt = false;
    this.shift = false;
    if (this.opts.style === 'size') {
      this.cur = { x: this.start.x + (this.opts.fixedW as number), y: this.start.y + (this.opts.fixedH as number) };
      this.moved = true;
    }
  }

  move(p: ToolPointer) {
    if (this.mover) return this.moverMove(p);
    if (!this.start) return;
    if (!p.alt) this.altFromPress = false;
    if (!p.shift) this.shiftFromPress = false;
    this.alt = p.alt && !this.altFromPress;
    this.shift = p.shift && !this.shiftFromPress;
    p = { ...p, ...snapAt(this.doc, this.view.zoom, p) };
    if (this.opts.style === 'size') {
      this.start = { x: Math.round(p.x), y: Math.round(p.y) };
      this.cur = { x: this.start.x + (this.opts.fixedW as number), y: this.start.y + (this.opts.fixedH as number) };
    } else {
      this.cur = { x: Math.round(p.x), y: Math.round(p.y) };
      if (Math.abs(this.cur.x - this.start.x) + Math.abs(this.cur.y - this.start.y) > 0) this.moved = true;
    }
    this.view.requestOverlay();
  }

  private rect(): Rect | null {
    if (!this.start || !this.cur) return null;
    let dx = this.cur.x - this.start.x;
    let dy = this.cur.y - this.start.y;
    if (this.opts.style === 'size') return { x: this.start.x, y: this.start.y, w: this.opts.fixedW as number, h: this.opts.fixedH as number };
    if (this.opts.style === 'ratio') {
      const ratio = (this.opts.fixedW as number) / Math.max(1, this.opts.fixedH as number);
      const m = Math.max(Math.abs(dx), Math.abs(dy) * ratio);
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * (m / ratio);
    } else if (this.shift) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * m;
    }
    let x = this.start.x;
    let y = this.start.y;
    if (this.alt && this.opts.style !== 'size') {
      x -= dx;
      y -= dy;
      dx *= 2;
      dy *= 2;
    }
    const r = { x: Math.round(Math.min(x, x + dx)), y: Math.round(Math.min(y, y + dy)), w: Math.round(Math.abs(dx)), h: Math.round(Math.abs(dy)) };
    return r;
  }

  up() {
    const doc = this.doc;
    if (this.mover) return this.moverUp();
    if (!doc || !this.start) return;
    const r = this.rect();
    this.start = null;
    if (!this.moved || !r || r.w < 1 || r.h < 1) {
      this.deselectIfClick(doc, this.mode);
      this.view.requestOverlay();
      return;
    }
    const draw = (ctx: Ctx) => {
      if (this.shape === 'rect') ctx.fillRect(r.x, r.y, r.w, r.h);
      else {
        ctx.beginPath();
        ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    applyShape(doc, this.name, draw, r, this.mode, this.shape === 'rect' ? true : this.opts.antialias, this.opts.feather);
    this.view.requestOverlay();
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    super.overlay(ctx, view);
    if (!this.start || !this.moved) return;
    const r = this.rect();
    if (!r) return;
    const s = view.docRectToScreen(r);
    const x = Math.round(s.x) + 0.5;
    const y = Math.round(s.y) + 0.5;
    const w = Math.round(s.w);
    const h = Math.round(s.h);
    ctx.save();
    ctx.lineWidth = 1;
    for (const [col, off] of [['#fff', 0], ['#000', 4]] as const) {
      ctx.strokeStyle = col;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = off;
      ctx.beginPath();
      if (this.shape === 'rect') ctx.rect(x, y, w, h);
      else ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    this.app.status(`${r.w} × ${r.h} px`);
  }
}

export class LassoTool extends SelectTool {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly group = 'lasso';
  hint: string;
  private pts: Point[] = [];
  private hoverPt: Point | null = null;
  private mode: SelMode = 'replace';

  constructor(app: App, private poly: boolean) {
    super(app);
    this.id = poly ? 'lasso-poly' : 'lasso';
    this.name = poly ? 'Polygonal Lasso' : 'Lasso';
    this.icon = this.id;
    this.hint = poly
      ? 'Click to add corners; click the first point, double-click or press Enter to close. Backspace removes a point.'
      : 'Drag a freehand outline. Release to close it.';
    this.opts = toolOptions(this.id, { mode: 'replace' as SelMode, feather: 0, antialias: true });
  }

  options(): OptSpec[] {
    return [SEL_MODE_OPT, { type: 'sep' }, { type: 'number', key: 'feather', label: 'Feather', min: 0, max: 250, unit: 'px' }, { type: 'check', key: 'antialias', label: 'Anti-alias' }];
  }

  get busy() {
    return this.poly && this.pts.length > 0;
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (!this.pts.length && this.maybeMove(p)) return;
    if (this.poly) {
      if (!this.pts.length) this.mode = modeFor(p, this.opts.mode);
      const q = this.constrain(p);
      if (this.pts.length >= 3) {
        const f = this.view.toScreen(this.pts[0].x, this.pts[0].y);
        if (Math.hypot(f.x - p.sx, f.y - p.sy) < 7) {
          this.finish();
          return;
        }
      }
      this.pts.push(q);
      this.view.requestOverlay();
      return;
    }
    this.mode = modeFor(p, this.opts.mode);
    this.pts = [{ x: p.x, y: p.y }];
  }

  private constrain(p: ToolPointer): Point {
    const last = this.pts[this.pts.length - 1];
    if (!p.shift || !last) return { x: p.x, y: p.y };
    const dx = p.x - last.x;
    const dy = p.y - last.y;
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { x: last.x + Math.cos(ang) * len, y: last.y + Math.sin(ang) * len };
  }

  move(p: ToolPointer) {
    if (this.mover) return this.moverMove(p);
    if (this.poly) {
      this.hoverPt = this.constrain(p);
      return;
    }
    if (!this.pts.length) return;
    const last = this.pts[this.pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) * this.view.zoom >= 1.5) this.pts.push({ x: p.x, y: p.y });
    this.view.requestOverlay();
  }

  hover(p: ToolPointer) {
    if (this.poly && this.pts.length) {
      this.hoverPt = this.constrain(p);
      this.view.requestOverlay();
    }
  }

  up() {
    if (this.mover) return this.moverUp();
    if (!this.poly) this.finish();
  }

  dblclick() {
    if (this.poly && this.pts.length >= 3) this.finish();
  }

  private finish() {
    const doc = this.doc;
    const pts = this.pts;
    this.pts = [];
    this.hoverPt = null;
    this.view.requestOverlay();
    if (!doc) return;
    if (pts.length < 3) {
      if (!this.poly) this.deselectIfClick(doc, this.mode);
      return;
    }
    const b = boundsOfPoints(pts);
    if (b.w < 1 && b.h < 1) return;
    const draw = (ctx: Ctx) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const q of pts) ctx.lineTo(q.x, q.y);
      ctx.closePath();
      ctx.fill();
    };
    applyShape(doc, this.name, draw, b, this.mode, this.opts.antialias, this.opts.feather);
  }

  commit() {
    if (this.poly && this.pts.length >= 3) {
      this.finish();
      return true;
    }
    return false;
  }

  cancel() {
    if (this.pts.length) {
      this.pts = [];
      this.hoverPt = null;
      this.view.requestOverlay();
      return true;
    }
    return false;
  }

  keyDown(e: KeyboardEvent) {
    if (this.poly && e.key === 'Backspace' && this.pts.length) {
      this.pts.pop();
      this.view.requestOverlay();
      return true;
    }
    return false;
  }

  deactivate() {
    this.cancel();
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    super.overlay(ctx, view);
    if (!this.pts.length) return;
    const pts = this.hoverPt ? [...this.pts, this.hoverPt] : this.pts;
    ctx.save();
    ctx.lineWidth = 1;
    for (const [col, off] of [['#fff', 0], ['#000', 4]] as const) {
      ctx.strokeStyle = col;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = off;
      ctx.beginPath();
      pts.forEach((q, i) => {
        const s = view.toScreen(q.x, q.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();
    }
    if (this.poly) {
      const f = view.toScreen(this.pts[0].x, this.pts[0].y);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.fillRect(Math.round(f.x) - 3, Math.round(f.y) - 3, 6, 6);
      ctx.strokeRect(Math.round(f.x) - 3.5, Math.round(f.y) - 3.5, 7, 7);
    }
    ctx.restore();
  }
}

export class WandTool extends SelectTool {
  readonly id = 'wand';
  readonly name = 'Magic Wand';
  readonly icon = 'wand';
  readonly group = 'wand';
  hint = 'Click to select similar colors. Shift adds, Alt subtracts.';
  constructor(app: App) {
    super(app);
    this.opts = toolOptions('wand', { mode: 'replace' as SelMode, feather: 0, antialias: false, tolerance: 32, contiguous: true, sampleAll: false });
    this.cursor = pixelCursor('wand', 3, 13);
  }

  options(): OptSpec[] {
    return [
      SEL_MODE_OPT,
      { type: 'sep' },
      { type: 'number', key: 'tolerance', label: 'Tolerance', min: 0, max: 255 },
      { type: 'check', key: 'antialias', label: 'Anti-alias' },
      { type: 'check', key: 'contiguous', label: 'Contiguous' },
      { type: 'check', key: 'sampleAll', label: 'Sample all layers' },
    ];
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
    let img: ImageData;
    const layer = doc.active;
    if (this.opts.sampleAll || !isRaster(layer)) {
      doc.compositor.render();
      img = layerPixelsDocSpace(doc.compositor.canvas, 0, 0, doc.width, doc.height);
    } else {
      img = layerPixelsDocSpace(layer.canvas, layer.x, layer.y, doc.width, doc.height);
    }
    const res = floodMask(img.data, doc.width, doc.height, x, y, this.opts.tolerance as number, this.opts.contiguous as boolean);
    if (!res) return;
    const mask = maskToCanvas(res.mask, doc.width, doc.height, this.opts.antialias, res.bounds);
    const mode = modeFor(p, this.opts.mode);
    const b = { x: res.bounds.x - 2, y: res.bounds.y - 2, w: res.bounds.w + 4, h: res.bounds.h + 4 };
    doc.changeSelection('Magic Wand', (sel) => {
      sel.combineCanvas(mask, mode, b);
      if (this.opts.feather > 0) sel.feather(this.opts.feather);
    });
  }
}
