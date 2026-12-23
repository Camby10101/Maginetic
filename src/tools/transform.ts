// Free transform (scale, rotate and move with handles) and the crop tool.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import { alphaBounds, createCanvas, cropCanvas, readPixels } from '../core/canvas';
import type { Doc, FloatLive, GroupFloatLive } from '../core/doc';
import { apply, multiply, type Mat, type Point, type Rect } from '../core/geom';
import { groupContentBounds, transformGroup } from '../core/groupops';
import { descendantsOf, hiddenBy, lockedBy } from '../core/groups';
import { isGroup, isRaster, type GroupLayer, type RasterLayer } from '../core/layer';
import { cropDocument, pixelArtOf, pixelArtThrough, pixelMaskThrough, transformedBounds, transformLayer, type Interp } from '../core/ops';
import type { PixelArtSource } from '../core/pixelscale';
import { toast } from '../ui/feedback';
import { button } from '../ui/widgets';
import type { CanvasView } from '../view/view';
import { liftSelection } from './move';
import { Tool, type OptSpec, type ToolPointer } from './tool';

/** Square white handle with a dark outline, centred on a viewport point. */
function drawHandle(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const px = Math.round(x);
  const py = Math.round(y);
  ctx.fillStyle = '#000000';
  ctx.fillRect(px - 4, py - 4, 9, 9);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px - 3, py - 3, 7, 7);
}

const HANDLES: [number, number][] = [
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
];

/** Resize cursor for a handle direction, taking rotation into account. */
function resizeCursor(hx: number, hy: number, angle: number): string {
  const a = Math.atan2(hy, hx) + angle;
  const k = ((Math.round(a / (Math.PI / 4)) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}

function actions(...els: HTMLElement[]) {
  const wrap = document.createElement('div');
  wrap.className = 'opt opt-actions';
  wrap.append(...els);
  return wrap;
}

// ---------- free transform ----------

interface XState {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  angle: number;
}

type XHit = { kind: 'move' | 'scale' | 'rotate'; hx: number; hy: number };

const RESAMPLE: Interp[] = ['bicubic', 'nearest', 'pixel'];

export class TransformTool extends Tool {
  readonly id = 'transform';
  readonly name = 'Free Transform';
  readonly icon = 'transform';
  readonly group = 'transform';
  readonly transient = true;
  hint = 'Drag a handle to scale (Shift: free, Alt: from center). Drag outside to rotate (Shift: 15°). Enter applies, Esc cancels.';
  cursor = 'move';
  opts = toolOptions('transform', { interp: 'bicubic', w: 100, h: 100, angle: 0 });
  /** Tool to go back to when the transform ends. */
  returnTo = 'move';
  private doc_: Doc | null = null;
  private layer: RasterLayer | null = null;
  /** A group being transformed (with everything in it) in place of a layer. */
  private groupLayer: GroupLayer | null = null;
  private live: FloatLive | GroupFloatLive | null = null;
  /** Doc position and size of the pixels being transformed. */
  private ox = 0;
  private oy = 0;
  /** Where the box starts inside the float canvas (the whole layer canvas when there is no selection). */
  private cox = 0;
  private coy = 0;
  private w = 1;
  private h = 1;
  private st: XState = { cx: 0, cy: 0, sx: 1, sy: 1, angle: 0 };
  private drag: (XHit & { start: XState; p0: Point }) | null = null;
  private modified = false;
  /** For Pixel art (clean): the box's pixels made ready once per transform, its mask, and the frame working it out. */
  private art: PixelArtSource | null = null;
  private artMask: HTMLCanvasElement | null = null;
  private artFrame = 0;

  constructor(app: App) {
    super(app);
  }

  options(): OptSpec[] {
    return [
      { type: 'number', key: 'w', label: 'W', min: -5000, max: 5000, step: 0.1, unit: '%', width: 58 },
      { type: 'number', key: 'h', label: 'H', min: -5000, max: 5000, step: 0.1, unit: '%', width: 58 },
      { type: 'number', key: 'angle', label: 'Angle', min: -180, max: 180, step: 0.1, unit: '°', width: 54 },
      { type: 'sep' },
      {
        type: 'select',
        key: 'interp',
        label: 'Resample',
        options: [
          { value: 'bicubic', label: 'Smooth' },
          { value: 'nearest', label: 'Nearest' },
          { value: 'pixel', label: 'Pixel art (clean)' },
        ],
        width: 150,
        tip: 'Smooth blends pixels (photos). Nearest copies the nearest pixel. Pixel art (clean) keeps outlines and thin lines one pixel wide, keeps small details when shrinking and turns without jaggies, using only the art\'s own colors',
      },
      { type: 'spacer' },
      {
        type: 'custom',
        render: () =>
          actions(
            button('Cancel', () => this.end(false), { small: true, icon: 'close', tip: 'Cancel transform (Esc)' }),
            button('Apply', () => this.end(true), { small: true, primary: true, icon: 'check', tip: 'Apply transform (Enter)' }),
          ),
      },
    ];
  }

  get busy() {
    return this.live !== null;
  }

  get hidesSelection() {
    return this.live !== null;
  }

  /** Applies or cancels, then returns to the previous tool. */
  end(apply: boolean) {
    if (apply) this.commit();
    else this.cancel();
    this.app.setTool(this.returnTo);
  }

  activate() {
    if (!this.live && !this.start()) queueMicrotask(() => this.app.setTool(this.returnTo));
  }

  deactivate() {
    if (this.live) this.commit();
  }

  /** Begins transforming the active layer, or the selected pixels of it. */
  private start(): boolean {
    const doc = this.app.doc;
    if (!doc) return false;
    const layer = doc.active;
    if (isGroup(layer)) return this.startGroup(doc, layer);
    if (!isRaster(layer)) {
      toast('Free Transform needs a pixel or type layer.');
      return false;
    }
    if (layer.locked) {
      toast(`"${layer.name}" is locked.`);
      return false;
    }
    if (!layer.visible) {
      toast(`"${layer.name}" is hidden.`);
      return false;
    }
    this.doc_ = doc;
    this.layer = layer;
    this.modified = false;
    this.art = null;
    this.artMask = null;
    let rect: Rect;
    if (doc.selection.active && layer.kind === 'raster') {
      const f = liftSelection(doc, layer);
      if (!f) {
        toast('The selected area of this layer is empty.');
        return false;
      }
      this.live = f.live;
      this.live.smooth = true;
      rect = f.rect;
    } else {
      // box the layer's visible content, not its whole canvas
      const data = readPixels(layer.ctx, { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height });
      const ab = data ? alphaBounds(data, 0, layer.x, layer.y) : null;
      if (!ab) {
        toast(`"${layer.name}" is empty.`);
        return false;
      }
      rect = ab;
      this.live = {
        kind: 'float',
        layer,
        canvas: layer.canvas,
        matrix: [1, 0, 0, 1, layer.x, layer.y],
        smooth: true,
        hideLayer: true,
        maskCanvas: layer.mask?.canvas,
      };
    }
    this.cox = this.live.canvas === layer.canvas ? rect.x - layer.x : 0;
    this.coy = this.live.canvas === layer.canvas ? rect.y - layer.y : 0;
    this.ox = rect.x;
    this.oy = rect.y;
    this.w = rect.w;
    this.h = rect.h;
    this.st = { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, sx: 1, sy: 1, angle: 0 };
    doc.live = this.live;
    this.update(false);
    return true;
  }

  /**
   * Free Transform on a group: the box goes round what shows of every layer in it, and they all go through it
   * together (see transformGroup). Its "canvas" is the document itself, so the box starts at (ox, oy) in it.
   */
  private startGroup(doc: Doc, g: GroupLayer): boolean {
    const lock = lockedBy(g) ?? descendantsOf(doc.layers, g).find((l) => l.locked);
    if (lock) {
      toast(`"${lock.name}" is locked.`);
      return false;
    }
    const hid = hiddenBy(g);
    if (hid) {
      toast(`"${hid.name}" is hidden.`);
      return false;
    }
    const rect = groupContentBounds(doc, g);
    if (!rect) {
      toast(`"${g.name}" is empty.`);
      return false;
    }
    this.doc_ = doc;
    this.groupLayer = g;
    this.modified = false;
    this.art = null;
    this.artMask = null;
    this.live = { kind: 'group-float', layer: g, matrix: [1, 0, 0, 1, 0, 0], smooth: true };
    this.cox = this.ox = rect.x;
    this.coy = this.oy = rect.y;
    this.w = rect.w;
    this.h = rect.h;
    this.st = { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, sx: 1, sy: 1, angle: 0 };
    doc.live = this.live;
    this.update(false);
    return true;
  }

  private matrix(s: XState = this.st): Mat {
    const c = Math.cos(s.angle);
    const n = Math.sin(s.angle);
    // T(centre) * R(angle) * S(sx, sy) * T(-w/2, -h/2)
    const a = c * s.sx;
    const b = n * s.sx;
    const cc = -n * s.sy;
    const d = c * s.sy;
    const e = s.cx - (a * this.w) / 2 - (cc * this.h) / 2;
    const f = s.cy - (b * this.w) / 2 - (d * this.h) / 2;
    return [a, b, cc, d, e, f];
  }

  private corners(s: XState = this.st): Point[] {
    const m = this.matrix(s);
    return [
      apply(m, { x: 0, y: 0 }),
      apply(m, { x: this.w, y: 0 }),
      apply(m, { x: this.w, y: this.h }),
      apply(m, { x: 0, y: this.h }),
    ];
  }

  private handlePos(hx: number, hy: number): Point {
    return apply(this.matrix(), { x: ((hx + 1) / 2) * this.w, y: ((hy + 1) / 2) * this.h });
  }

  private update(userChange = true) {
    const doc = this.doc_;
    if (!doc || !this.live) return;
    if (userChange) this.modified = true;
    this.live.matrix = multiply(this.matrix(), [1, 0, 0, 1, -this.cox, -this.coy]);
    this.live.smooth = this.interp === 'bicubic';
    this.cleanPreview();
    doc.markPixels(null);
    this.opts.w = Math.round(this.st.sx * 1000) / 10;
    this.opts.h = Math.round(this.st.sy * 1000) / 10;
    this.opts.angle = Math.round(((this.st.angle * 180) / Math.PI) * 10) / 10;
    this.app.events.emit('options', this.id);
    this.view.requestOverlay();
  }

  /** The resampling picked, as transformLayer takes it. */
  private get interp(): Interp {
    const v = this.opts.interp as Interp;
    return RESAMPLE.includes(v) ? v : 'bicubic';
  }

  /**
   * Pixel art (clean) previews the real result, as Apply will make it (Smooth and Nearest draw the pixels through the
   * box as they go): worked out at most once a frame, from the box's pixels made ready on the first one.
   */
  private cleanPreview() {
    const live = this.live;
    // (a group previews Pixel art (clean) as Nearest, which is what it gets)
    if (!live || live.kind === 'group-float') return;
    if (this.interp !== 'pixel') {
      live.result = null;
      return;
    }
    if (this.artFrame) return;
    this.artFrame = requestAnimationFrame(() => {
      this.artFrame = 0;
      const doc = this.doc_;
      const live = this.live;
      if (!doc || !live || live.kind === 'group-float' || this.interp !== 'pixel') return;
      if (!this.art) {
        const c = createCanvas(this.w, this.h);
        c.ctx.drawImage(live.canvas, -this.cox, -this.coy);
        this.art = pixelArtOf(c.canvas);
        this.artMask = live.maskCanvas ? cropCanvas(live.maskCanvas, { x: this.cox, y: this.coy, w: this.w, h: this.h }).canvas : null;
        if (this.art.plain) toast('Pixel art (clean) works on up to 512 × 512 pixels, so this is resampled as Nearest.');
      }
      const m = this.matrix();
      const r = transformedBounds(doc, m, this.w, this.h);
      live.result = r
        ? { canvas: pixelArtThrough(this.art, m, r), x: r.x, y: r.y, mask: this.artMask && pixelMaskThrough(this.art, this.artMask, m, r) }
        : { canvas: createCanvas(1, 1).canvas, x: 0, y: 0 };
      doc.markPixels(null);
    });
  }

  optionChanged(key: string) {
    if (!this.live) return;
    const nz = (v: number) => (Math.abs(v) < 0.01 ? 0.01 : v);
    if (key === 'w') this.st.sx = nz((this.opts.w as number) / 100);
    if (key === 'h') this.st.sy = nz((this.opts.h as number) / 100);
    if (key === 'angle') this.st.angle = ((this.opts.angle as number) * Math.PI) / 180;
    this.update(key !== 'interp' || this.modified);
  }

  /** Coordinates of a doc point relative to the box centre, with rotation removed. */
  private toLocal(p: Point, s: XState): Point {
    const c = Math.cos(-s.angle);
    const n = Math.sin(-s.angle);
    const dx = p.x - s.cx;
    const dy = p.y - s.cy;
    return { x: dx * c - dy * n, y: dx * n + dy * c };
  }

  private hit(p: ToolPointer): XHit {
    for (const [hx, hy] of HANDLES) {
      const hp = this.handlePos(hx, hy);
      const q = this.view.toScreen(hp.x, hp.y);
      if (Math.abs(q.x - p.sx) <= 6 && Math.abs(q.y - p.sy) <= 6) return { kind: 'scale', hx, hy };
    }
    const s = this.st;
    const hw = Math.abs(this.w * s.sx) / 2;
    const hh = Math.abs(this.h * s.sy) / 2;
    const l = this.toLocal(p, s);
    if (Math.abs(l.x) <= hw && Math.abs(l.y) <= hh) return { kind: 'move', hx: 0, hy: 0 };
    return { kind: 'rotate', hx: 0, hy: 0 };
  }

  hover(p: ToolPointer) {
    if (!this.live) return;
    const t = this.hit(p);
    const c = t.kind === 'scale' ? resizeCursor(t.hx, t.hy, this.st.angle) : t.kind === 'rotate' ? 'alias' : 'move';
    if (c !== this.cursor) {
      this.cursor = c;
      this.view.updateCursor();
    }
  }

  down(p: ToolPointer) {
    if (!this.live) return;
    const t = this.hit(p);
    this.drag = { ...t, start: { ...this.st }, p0: { x: p.x, y: p.y } };
  }

  move(p: ToolPointer) {
    const d = this.drag;
    if (!d) return;
    const s0 = d.start;
    if (d.kind === 'move') {
      let dx = p.x - d.p0.x;
      let dy = p.y - d.p0.y;
      if (p.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      // whole-pixel moves keep pixel art crisp when nothing else changed
      if (s0.angle === 0 && s0.sx === 1 && s0.sy === 1) {
        dx = Math.round(dx);
        dy = Math.round(dy);
      }
      this.st = { ...s0, cx: s0.cx + dx, cy: s0.cy + dy };
    } else if (d.kind === 'rotate') {
      const a0 = Math.atan2(d.p0.y - s0.cy, d.p0.x - s0.cx);
      const a1 = Math.atan2(p.y - s0.cy, p.x - s0.cx);
      let ang = s0.angle + (a1 - a0);
      if (p.shift) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      this.st = { ...s0, angle: ang };
    } else {
      this.st = this.scaled(s0, d, p);
    }
    this.update();
  }

  private scaled(s0: XState, d: XHit, p: ToolPointer): XState {
    const l = this.toLocal(p, s0);
    const W0 = this.w * s0.sx;
    const H0 = this.h * s0.sy;
    let L = -W0 / 2;
    let R = W0 / 2;
    let T = -H0 / 2;
    let B = H0 / 2;
    if (d.hx === 1) R = l.x;
    if (d.hx === -1) L = l.x;
    if (d.hy === 1) B = l.y;
    if (d.hy === -1) T = l.y;
    if (p.alt) {
      if (d.hx === 1) L = -R;
      if (d.hx === -1) R = -L;
      if (d.hy === 1) T = -B;
      if (d.hy === -1) B = -T;
    }
    if (d.hx !== 0 && d.hy !== 0 && !p.shift) {
      // corners keep the aspect ratio unless Shift is held
      const kx = (R - L) / (W0 || 1);
      const ky = (B - T) / (H0 || 1);
      const k = Math.abs(kx) > Math.abs(ky) ? kx : ky;
      const W = W0 * k;
      const H = H0 * k;
      if (p.alt) {
        L = -W / 2;
        R = W / 2;
        T = -H / 2;
        B = H / 2;
      } else {
        if (d.hx === 1) R = L + W;
        else L = R - W;
        if (d.hy === 1) B = T + H;
        else T = B - H;
      }
    }
    const mx = (L + R) / 2;
    const my = (T + B) / 2;
    const c = Math.cos(s0.angle);
    const n = Math.sin(s0.angle);
    const nz = (v: number) => (Math.abs(v) < 0.001 ? 0.001 : v);
    return {
      cx: s0.cx + mx * c - my * n,
      cy: s0.cy + mx * n + my * c,
      sx: nz((R - L) / this.w),
      sy: nz((B - T) / this.h),
      angle: s0.angle,
    };
  }

  up() {
    this.drag = null;
  }

  keyDown(e: KeyboardEvent) {
    if (!this.live) return false;
    if (e.key === 'Enter') {
      this.end(true);
      return true;
    }
    if (e.key === 'Escape') {
      this.end(false);
      return true;
    }
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[e.key];
    if (dir) {
      const n = e.shiftKey ? 10 : 1;
      this.st.cx += dir[0] * n;
      this.st.cy += dir[1] * n;
      this.update();
      return true;
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (!this.live) return;
    const pts = this.corners().map((q) => view.toScreen(q.x, q.y));
    ctx.save();
    ctx.lineWidth = 1;
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(Math.round(q.x) + 0.5, Math.round(q.y) + 0.5) : ctx.moveTo(Math.round(q.x) + 0.5, Math.round(q.y) + 0.5)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [hx, hy] of HANDLES) {
      const q = this.handlePos(hx, hy);
      const s = view.toScreen(q.x, q.y);
      drawHandle(ctx, s.x, s.y);
    }
    // centre marker
    const c = view.toScreen(this.st.cx, this.st.cy);
    const cx = Math.round(c.x);
    const cy = Math.round(c.y);
    ctx.fillStyle = '#000';
    ctx.fillRect(cx - 4, cy - 1, 9, 3);
    ctx.fillRect(cx - 1, cy - 4, 3, 9);
    ctx.fillStyle = '#fff';
    ctx.fillRect(cx - 3, cy, 7, 1);
    ctx.fillRect(cx, cy - 3, 1, 7);
    ctx.restore();
  }

  commit(): boolean {
    if (this.groupLayer) return this.commitGroup();
    const doc = this.doc_;
    const layer = this.layer;
    if (!doc || !layer || !this.live) return false;
    this.live = null;
    doc.live = null;
    if (this.modified) {
      const wasText = layer.kind === 'text';
      // the tool's matrix maps the lifted pixels; transformLayer wants doc coords to doc coords
      const m = multiply(this.matrix(), [1, 0, 0, 1, -this.ox, -this.oy]);
      try {
        transformLayer(doc, layer, m, this.interp, 'Free Transform', 'transform');
        if (wasText) toast('The type layer was converted to pixels.');
      } catch (err) {
        toast((err as Error).message, 'error');
        doc.markPixels(null);
      }
    } else {
      doc.markPixels(null);
    }
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  /** Applies Free Transform to a group: every layer in it, and every mask, as one undo step. */
  private commitGroup(): boolean {
    const doc = this.doc_;
    const g = this.groupLayer;
    if (!doc || !g || !this.live) return false;
    this.live = null;
    doc.live = null;
    if (this.modified) {
      const m = multiply(this.matrix(), [1, 0, 0, 1, -this.ox, -this.oy]);
      try {
        transformGroup(doc, g, m, this.interp, 'Free Transform', 'transform');
        if (this.interp === 'pixel') toast('Pixel art (clean) works on one layer at a time, so the group was resampled as Nearest.');
      } catch (err) {
        toast((err as Error).message, 'error');
        doc.markPixels(null);
      }
    } else {
      doc.markPixels(null);
    }
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  cancel(): boolean {
    const doc = this.doc_;
    if (!this.live || !doc) return false;
    this.live = null;
    doc.live = null;
    doc.markPixels(null);
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  private cleanup() {
    this.doc_ = null;
    this.layer = null;
    this.groupLayer = null;
    this.drag = null;
    this.cursor = 'move';
    if (this.artFrame) cancelAnimationFrame(this.artFrame);
    this.artFrame = 0;
    this.art = null;
    this.artMask = null;
  }
}

// ---------- crop ----------

type CropHit = { kind: 'new' | 'move' | 'edge'; hx: number; hy: number };

export class CropTool extends Tool {
  readonly id = 'crop';
  readonly name = 'Crop';
  readonly icon = 'crop';
  readonly group = 'crop';
  hint = 'Drag the edges or draw a new box. Enter or double-click crops, Esc resets.';
  cursor = 'crosshair';
  opts = toolOptions('crop', { ratio: 'free', deletePixels: true });
  private box: Rect | null = null;
  private drag: (CropHit & { start: Rect; p0: Point }) | null = null;
  private changed = false;

  constructor(app: App) {
    super(app);
    app.events.on('doc', () => {
      if (app.tool === this) this.reset();
    });
    app.onDoc('resize', () => {
      if (app.tool === this) this.reset();
    });
  }

  options(): OptSpec[] {
    return [
      {
        type: 'select',
        key: 'ratio',
        label: 'Ratio',
        options: [
          { value: 'free', label: 'Free' },
          { value: 'orig', label: 'Original ratio' },
          { value: '1:1', label: '1 : 1 (square)', sep: true },
          { value: '4:3', label: '4 : 3' },
          { value: '3:2', label: '3 : 2' },
          { value: '16:9', label: '16 : 9' },
          { value: '3:4', label: '3 : 4' },
          { value: '2:3', label: '2 : 3' },
          { value: '9:16', label: '9 : 16' },
        ],
        width: 140,
      },
      { type: 'check', key: 'deletePixels', label: 'Delete cropped pixels', tip: 'Off: pixels outside the crop are kept in the layers, just hidden' },
      { type: 'spacer' },
      {
        type: 'custom',
        render: () =>
          actions(
            button('Reset', () => this.reset(), { small: true, tip: 'Reset the crop box (Esc)' }),
            button('Crop', () => this.commit(), { small: true, primary: true, icon: 'check', tip: 'Crop the image (Enter)' }),
          ),
      },
    ];
  }

  activate() {
    this.reset();
  }

  deactivate() {
    this.box = null;
    this.changed = false;
    this.drag = null;
    this.view.requestOverlay();
  }

  optionChanged(key: string) {
    if (key === 'ratio' && this.box) {
      const r = this.ratio();
      if (r) {
        // fit the ratio inside the current box, keeping its centre
        const b = this.box;
        let w = b.w;
        let h = w / r;
        if (h > b.h) {
          h = b.h;
          w = h * r;
        }
        this.box = { x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
        this.changed = true;
        this.view.requestOverlay();
      }
    }
  }

  private reset() {
    const doc = this.doc;
    this.box = doc ? { ...doc.rect } : null;
    this.changed = false;
    this.view.requestOverlay();
  }

  private ratio(): number | null {
    const r = this.opts.ratio as string;
    if (r === 'free') return null;
    if (r === 'orig') return this.doc ? this.doc.width / this.doc.height : null;
    const [a, b] = r.split(':').map(Number);
    return a > 0 && b > 0 ? a / b : null;
  }

  private hit(p: ToolPointer): CropHit {
    const b = this.box;
    if (!b) return { kind: 'new', hx: 0, hy: 0 };
    for (const [hx, hy] of HANDLES) {
      const q = this.view.toScreen(b.x + ((hx + 1) / 2) * b.w, b.y + ((hy + 1) / 2) * b.h);
      if (Math.abs(q.x - p.sx) <= 7 && Math.abs(q.y - p.sy) <= 7) return { kind: 'edge', hx, hy };
    }
    const s = this.view.docRectToScreen(b);
    const tol = 5;
    const inY = p.sy > s.y && p.sy < s.y + s.h;
    const inX = p.sx > s.x && p.sx < s.x + s.w;
    if (inY && Math.abs(p.sx - s.x) <= tol) return { kind: 'edge', hx: -1, hy: 0 };
    if (inY && Math.abs(p.sx - (s.x + s.w)) <= tol) return { kind: 'edge', hx: 1, hy: 0 };
    if (inX && Math.abs(p.sy - s.y) <= tol) return { kind: 'edge', hx: 0, hy: -1 };
    if (inX && Math.abs(p.sy - (s.y + s.h)) <= tol) return { kind: 'edge', hx: 0, hy: 1 };
    // until the box has been touched, dragging inside it draws a new box
    if (inX && inY) return { kind: this.changed ? 'move' : 'new', hx: 0, hy: 0 };
    return { kind: 'new', hx: 0, hy: 0 };
  }

  hover(p: ToolPointer) {
    const t = this.hit(p);
    const c = t.kind === 'edge' ? resizeCursor(t.hx, t.hy, 0) : t.kind === 'move' ? 'move' : 'crosshair';
    if (c !== this.cursor) {
      this.cursor = c;
      this.view.updateCursor();
    }
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (!this.box) this.reset();
    const t = this.hit(p);
    this.drag = { ...t, start: { ...this.box! }, p0: { x: Math.round(p.x), y: Math.round(p.y) } };
  }

  move(p: ToolPointer) {
    const d = this.drag;
    if (!d || !this.doc) return;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    const s = d.start;
    const ratio = this.ratio();
    if (d.kind === 'move') {
      this.box = { ...s, x: s.x + (x - d.p0.x), y: s.y + (y - d.p0.y) };
    } else if (d.kind === 'new') {
      let w = x - d.p0.x;
      let h = y - d.p0.y;
      if (!w && !h) return;
      const r = ratio ?? (p.shift ? 1 : null);
      if (r) {
        const m = Math.max(Math.abs(w), Math.abs(h) * r);
        w = Math.sign(w || 1) * m;
        h = Math.sign(h || 1) * (m / r);
      }
      this.box = {
        x: Math.round(Math.min(d.p0.x, d.p0.x + w)),
        y: Math.round(Math.min(d.p0.y, d.p0.y + h)),
        w: Math.max(1, Math.round(Math.abs(w))),
        h: Math.max(1, Math.round(Math.abs(h))),
      };
    } else {
      let L = s.x;
      let T = s.y;
      let R = s.x + s.w;
      let B = s.y + s.h;
      if (d.hx === -1) L = Math.min(x, R - 1);
      if (d.hx === 1) R = Math.max(x, L + 1);
      if (d.hy === -1) T = Math.min(y, B - 1);
      if (d.hy === 1) B = Math.max(y, T + 1);
      const r = ratio ?? (p.shift && d.hx !== 0 && d.hy !== 0 ? s.w / s.h : null);
      if (r) {
        let w = R - L;
        let h = B - T;
        if (d.hx !== 0 && d.hy === 0) h = w / r;
        else if (d.hy !== 0 && d.hx === 0) w = h * r;
        else {
          const m = Math.max(w, h * r);
          w = m;
          h = m / r;
        }
        if (d.hx === -1) L = R - w;
        else R = L + w;
        if (d.hy === -1) T = B - h;
        else B = T + h;
      }
      this.box = { x: Math.round(L), y: Math.round(T), w: Math.max(1, Math.round(R - L)), h: Math.max(1, Math.round(B - T)) };
    }
    this.changed = true;
    this.app.status(`Crop: ${this.box!.w} × ${this.box!.h} px`);
    this.view.requestOverlay();
  }

  up() {
    this.drag = null;
  }

  dblclick() {
    this.commit();
  }

  commit(): boolean {
    const doc = this.doc;
    const b = this.box;
    if (!doc || !b) return false;
    const r = { x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) };
    if (r.x === 0 && r.y === 0 && r.w === doc.width && r.h === doc.height) {
      this.reset();
      return true;
    }
    cropDocument(doc, r, this.opts.deletePixels as boolean);
    this.view.fit();
    this.reset();
    return true;
  }

  cancel(): boolean {
    if (!this.changed) return false;
    this.reset();
    return true;
  }

  keyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.commit();
      return true;
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const doc = this.doc;
    const b = this.box;
    if (!doc || !b) return;
    const s = view.docRectToScreen(b);
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const w = Math.round(s.x + s.w) - x;
    const hh = Math.round(s.y + s.h) - y;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.rect(0, 0, view.w, view.h);
    ctx.rect(x, y, w, hh);
    ctx.fill('evenodd');
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    for (let i = 1; i < 3; i++) {
      ctx.fillRect(Math.round(x + (w * i) / 3), y, 1, hh);
      ctx.fillRect(x, Math.round(y + (hh * i) / 3), w, 1);
    }
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, hh + 1);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
    for (const [hx, hy] of HANDLES) drawHandle(ctx, x + ((hx + 1) / 2) * w, y + ((hy + 1) / 2) * hh);
    ctx.restore();
  }
}
