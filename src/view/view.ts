// The canvas viewport: shows the active document with zoom and pan, draws grids,
// marching ants and tool overlays, and turns pointer input into tool events.
// It also runs the readability checks, which change only what is on screen.
import '../styles/view-checks.css';
import { player } from '../app/animation';
import type { App } from '../app/app';
import { settings } from '../app/settings';
import { checkerPattern, createCanvas, type Ctx } from '../core/canvas';
import type { Doc } from '../core/doc';
import { Emitter } from '../core/events';
import { isRaster } from '../core/layer';
import { clamp, union, type Rect } from '../core/geom';
import { onionFrames } from '../core/onion';
import { isoGridLines } from '../core/snap';
import { fitZoom, SQUARE_PIXELS, type PixelRatio } from '../core/pixelratio';
import { symmetryAxes } from '../core/symmetry';
import { LUMA_MATRIX, matrixPrim, svgFilter } from '../core/svgfilters';
import type { ToolPointer } from '../tools/tool';
import { cssVar, h } from '../ui/dom';
import { toast } from '../ui/feedback';
import { icon } from '../ui/icons';
import { closeMenus } from '../ui/menu';
import { GuideController } from './guides';
import { drawSlices } from './sliceoverlay';
import { drawTilemapGrid } from './tilegrid';

/**
 * Readability checks, on screen only: `value` shows the canvas in greyscale (light and dark contrast),
 * `silhouette` every painted pixel in solid black (does the shape read?) and `flip` mirrors the view left
 * to right (the painter's mirror, to catch lopsided drawing). They combine.
 */
export type ViewCheck = 'value' | 'silhouette' | 'flip';

/** The checks in menu order, with the names their chips show on the canvas. */
export const VIEW_CHECKS: readonly { id: ViewCheck; label: string }[] = [
  { id: 'value', label: 'Value check' },
  { id: 'silhouette', label: 'Silhouette check' },
  { id: 'flip', label: 'Flipped' },
];

/** Turns every pixel that isn't fully transparent solid black (for the silhouette check). */
const silhouetteFilter = () =>
  svgFilter([
    {
      tag: 'feComponentTransfer',
      children: [
        { tag: 'feFuncR', attrs: { type: 'linear', slope: 0, intercept: 0 } },
        { tag: 'feFuncG', attrs: { type: 'linear', slope: 0, intercept: 0 } },
        { tag: 'feFuncB', attrs: { type: 'linear', slope: 0, intercept: 0 } },
        { tag: 'feFuncA', attrs: { type: 'linear', slope: 255, intercept: 0 } },
      ],
    },
  ]);

export const ZOOM_STEPS = [
  1 / 32, 1 / 24, 1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128,
];
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

interface PanDrag {
  id: number;
  sx: number;
  sy: number;
  px: number;
  py: number;
}

export class CanvasView {
  el: HTMLDivElement;
  private main: HTMLCanvasElement;
  private over: HTMLCanvasElement;
  private mctx: Ctx;
  private octx: Ctx;
  private hud: HTMLDivElement;
  /** Size in CSS pixels. */
  w = 1;
  h = 1;
  dpr = 1;
  doc: Doc | null = null;
  private needMain = true;
  private needOverlay = true;
  private raf = 0;
  pointer = { sx: 0, sy: 0, x: 0, y: 0, inside: false };
  private pan: PanDrag | null = null;
  private activePointer: number | null = null;
  private lastPointer: ToolPointer | null = null;
  spaceDown = false;
  private antsPhase = 0;
  private colors = { bg: '#121318', checkerA: '#ffffff', checkerB: '#cccccc', border: '#000', shadow: 'rgba(0,0,0,.5)', accent: '#ffb23f' };
  private perf = { last: 0, frames: [] as number[], comp: 0, draw: 0 };
  /** The picture counts as changing until this time (see busy). */
  private busyUntil = 0;
  private idleTimer = 0;
  /** Extra elements layered over the canvas (text editor). */
  layerHost: HTMLDivElement;
  /** Which readability checks are on. Change them with setCheck or toggleCheck. */
  readonly checks: Record<ViewCheck, boolean> = { value: false, silhouette: false, flip: false };
  /** Fires with the check's id whenever a readability check is turned on or off. */
  readonly checkEvents = new Emitter<{ change: ViewCheck }>();
  /** Chips in the corner naming the checks that are on. */
  private chips: HTMLDivElement;
  /** A short label beside the pointer (a line's ratio), asked for by the tool on each overlay redraw. */
  private label: HTMLDivElement;
  private labelText: string | null = null;
  /** The composite as the value or silhouette check shows it, redone where the composite changes. */
  private checked: { canvas: HTMLCanvasElement; ctx: Ctx; src: HTMLCanvasElement; mode: 'value' | 'silhouette'; version: number; stale: Rect | null } | null = null;
  /** The guides on the canvas: drawing them, picking them up and bringing new ones out of the rulers. */
  readonly guideCtl: GuideController;

  constructor(private app: App) {
    this.main = h('canvas', { class: 'view-main' });
    this.over = h('canvas', { class: 'view-over' });
    this.hud = h('div', { class: 'perf-hud hidden' });
    this.layerHost = h('div', { class: 'view-layers' });
    this.chips = h('div', { class: 'view-checks', hidden: true });
    this.label = h('div', { class: 'view-cursor-label', hidden: true });
    this.el = h('div', { class: 'viewport' }, this.main, this.over, this.layerHost, this.hud, this.chips, this.label);
    this.mctx = this.main.getContext('2d', { alpha: false })!;
    this.octx = this.over.getContext('2d')!;
    this.guideCtl = new GuideController(app, this);

    new ResizeObserver(() => this.resize()).observe(this.el);
    this.watchDpr();

    const o = this.over;
    o.addEventListener('pointerdown', (e) => this.onDown(e));
    o.addEventListener('pointermove', (e) => this.onMove(e));
    o.addEventListener('pointerup', (e) => this.onUp(e));
    o.addEventListener('pointercancel', (e) => this.onUp(e));
    o.addEventListener('pointerleave', () => {
      this.pointer.inside = false;
      this.app.events.emit('cursor', null);
      this.requestOverlay();
    });
    o.addEventListener('pointerenter', (e) => {
      // also fires when a dialog or the welcome screen closes over a still mouse: take its place now,
      // or the brush outline would show at the last known spot until the mouse moves
      const p = this.toPointer(e);
      Object.assign(this.pointer, { sx: p.sx, sy: p.sy, x: p.x, y: p.y, inside: true });
      this.lastPointer = p;
      this.requestOverlay();
    });
    o.addEventListener('dblclick', (e) => {
      if (!this.doc) return;
      this.app.tool.dblclick(this.toPointer(e));
    });
    o.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    o.addEventListener('contextmenu', (e) => e.preventDefault());

    window.setInterval(() => {
      if (this.doc?.selection.active && settings.showSelectionEdges) {
        this.antsPhase = (this.antsPhase + 1) % 8;
        this.requestOverlay();
      }
    }, 140);

    app.onDoc('pixels', () => this.requestMain());
    app.onDoc('layers', () => this.requestMain());
    app.onDoc('selection', () => this.requestOverlay());
    // slice boxes: when they change, and on each frame (their keys follow the frames)
    app.onDoc('slices', () => this.requestOverlay());
    app.onDoc('frame', () => this.requestOverlay());
    app.onDoc('guides', () => this.requestOverlay());
    app.onDoc('pixelRatio', (was) => this.ratioChanged(was));
    app.onDoc('resize', () => {
      this.clampPan();
      this.requestAll();
      this.app.events.emit('view', undefined);
    });
    app.events.on('doc', (d) => this.setDoc(d));
    app.events.on('tool', () => {
      // the Move tool picks guides up; others only with Ctrl, which a tool change means is no longer down
      const lp = this.lastPointer;
      this.guideCtl.hover(this.pointer.inside && lp ? { ...lp, ctrl: false } : null);
      this.updateCursor();
      this.requestOverlay();
    });
    app.events.on('options', () => this.requestOverlay());
    app.events.on('settings', () => {
      this.readColors();
      this.hud.classList.toggle('hidden', !settings.perfHud);
      this.requestAll();
    });
    this.readColors();
  }

  // ---------- setup ----------

  private watchDpr() {
    const mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    mq.addEventListener('change', () => {
      this.resize();
      this.watchDpr();
    }, { once: true });
  }

  readColors() {
    this.colors = {
      bg: cssVar('--c-bg0') || '#121318',
      checkerA: cssVar('--c-checker-a') || '#ffffff',
      checkerB: cssVar('--c-checker-b') || '#cccccc',
      border: cssVar('--c-doc-border') || '#000',
      shadow: cssVar('--c-shadow-a') || 'rgba(0,0,0,.5)',
      accent: cssVar('--c-accent') || '#ffb23f',
    };
  }

  private resize() {
    const r = this.el.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    const first = this.w <= 1;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    for (const c of [this.main, this.over]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    // still showing the fit it opened with (the timeline appearing, the window resized): fit again
    const d = this.doc;
    const keptFit = !!d && this.lastFit?.doc === d && d.view.zoom === this.lastFit.zoom && d.view.panX === this.lastFit.panX && d.view.panY === this.lastFit.panY;
    if (d && (first || !d.view.initialized || keptFit)) this.fit();
    this.clampPan();
    this.requestAll();
    this.app.events.emit('view', undefined);
  }

  setDoc(doc: Doc | null) {
    this.doc = doc;
    if (doc && !doc.view.initialized && this.w > 1) this.fit();
    this.updateCursor();
    this.updateChips();
    this.requestAll();
    this.app.events.emit('view', undefined);
  }

  // ---------- readability checks ----------

  /**
   * Turns a readability check on or off. They change only the screen, never the image, and last until
   * turned off (for every document). Flipping waits while a drag or pan is under way.
   */
  setCheck(which: ViewCheck, on: boolean) {
    if (this.checks[which] === on) return;
    if (which === 'flip' && (this.activePointer !== null || this.pan)) return;
    this.checks[which] = on;
    if (which === 'flip') {
      this.el.classList.toggle('view-flipped', on);
      // the mouse stays put on screen, so the canvas point under it mirrors
      const w = this.over.getBoundingClientRect().width || this.w;
      this.pointer.sx = w - this.pointer.sx;
      this.refreshPointerDoc();
      const lp = this.lastPointer;
      if (lp) this.lastPointer = { ...lp, sx: w - lp.sx, x: this.toDoc(w - lp.sx, lp.sy).x };
      if (this.pointer.inside && this.doc) this.app.events.emit('cursor', { x: this.pointer.x, y: this.pointer.y });
      this.app.events.emit('view', undefined);
    }
    if (which === 'silhouette' && on) this.warnIfSolid();
    this.updateChips();
    this.requestAll();
    this.checkEvents.emit('change', which);
  }

  /** Turns a readability check on if it is off, off if it is on. */
  toggleCheck(which: ViewCheck) {
    this.setCheck(which, !this.checks[which]);
  }

  /** True while any readability check is on. */
  get checking(): boolean {
    return this.checks.value || this.checks.silhouette || this.checks.flip;
  }

  private updateChips() {
    const on = VIEW_CHECKS.filter((c) => this.checks[c.id]);
    this.chips.replaceChildren(
      ...on.map((c) =>
        h(
          'button',
          { class: 'view-check', type: 'button', tabIndex: -1, dataset: { tip: 'Turn off' }, onClick: () => this.setCheck(c.id, false) },
          h('span', {}, c.label),
          icon('close'),
        ),
      ),
    );
    this.chips.hidden = !this.doc || !on.length;
  }

  /** A silhouette of a canvas painted edge to edge is one black block: say how to see the shape. */
  private warnIfSolid() {
    const d = this.doc;
    if (!d) return;
    d.compositor.render();
    const src = d.compositor.canvas;
    // big pictures are judged from a small copy: any transparent pixel lowers the averaged alpha
    const k = Math.min(1, 2048 / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * k));
    const hh = Math.max(1, Math.round(src.height * k));
    const c = createCanvas(w, hh, true);
    c.ctx.imageSmoothingQuality = 'high';
    c.ctx.drawImage(src, 0, 0, w, hh);
    const a = c.ctx.getImageData(0, 0, w, hh).data;
    for (let i = 3; i < a.length; i += 4) if (a[i] < 255) return;
    toast('Every pixel of the canvas is painted. Hide the background layer to see the silhouette.', 'info', 4200);
  }

  /** Shows a short label beside the pointer. Tools call it from overlay(); it lasts for that redraw. */
  showCursorLabel(text: string) {
    this.labelText = text;
  }

  private placeLabel() {
    const el = this.label;
    const text = this.labelText;
    if (!text || !this.doc) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    if (el.textContent !== text) el.textContent = text;
    el.hidden = false;
    // below and to the right of the pointer on screen, kept inside the canvas
    const px = this.checks.flip ? this.w - this.pointer.sx : this.pointer.sx;
    const py = this.pointer.sy;
    const bw = el.offsetWidth;
    const bh = el.offsetHeight;
    let x = px + 16;
    let y = py + 18;
    if (x + bw > this.w - 4) x = px - 12 - bw;
    if (y + bh > this.h - 4) y = py - 12 - bh;
    el.style.transform = `translate(${Math.round(clamp(x, 4, this.w - bw - 4))}px, ${Math.round(clamp(y, 4, this.h - bh - 4))}px)`;
  }

  /** Which picture the value and silhouette checks show, or null with neither on (silhouette wins: it is black anyway). */
  private get checkMode(): 'value' | 'silhouette' | null {
    return this.checks.silhouette ? 'silhouette' : this.checks.value ? 'value' : null;
  }

  /**
   * The composite in greyscale (Rec. 709 luma, as Black & White and Desaturate use) or as a solid black
   * silhouette of every pixel that isn't fully transparent. Kept between frames and redone only where the
   * composite changed. Null when neither check is on.
   */
  private checkedComposite(d: Doc): HTMLCanvasElement | null {
    const mode = this.checkMode;
    if (!mode) {
      this.checked = null;
      return null;
    }
    const comp = d.compositor;
    const src = comp.canvas;
    let c = this.checked;
    if (!c || c.src !== src || c.mode !== mode || c.canvas.width !== src.width || c.canvas.height !== src.height) {
      const reuse = c && c.canvas.width === src.width && c.canvas.height === src.height ? c.canvas : null;
      const canvas = reuse ?? createCanvas(src.width, src.height).canvas;
      c = this.checked = { canvas, ctx: canvas.getContext('2d')!, src, mode, version: -1, stale: null };
    }
    // renders the view didn't see (or a fresh cache) mean the whole picture may have changed
    const area = c.version !== comp.version ? d.rect : c.stale;
    c.version = comp.version;
    c.stale = null;
    if (area) {
      const ctx = c.ctx;
      ctx.save();
      ctx.clearRect(area.x, area.y, area.w, area.h);
      ctx.filter = mode === 'value' ? svgFilter([matrixPrim(LUMA_MATRIX)]) : silhouetteFilter();
      ctx.drawImage(src, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
      ctx.restore();
    }
    return c.canvas;
  }

  // ---------- coordinates ----------

  get zoom() {
    return this.doc?.view.zoom ?? 1;
  }

  /** How each document pixel shows (Image › Pixel Aspect Ratio): 2:1 is twice as wide as tall. */
  get ratio(): PixelRatio {
    return this.doc?.pixelRatio ?? SQUARE_PIXELS;
  }

  /** Screen pixels a document pixel takes across: the zoom stretched by the pixel ratio. Everything drawn uses it. */
  get zx() {
    return this.zoom * this.ratio.w;
  }

  /** Screen pixels a document pixel takes down. */
  get zy() {
    return this.zoom * this.ratio.h;
  }

  /** Pan snapped to whole device pixels so pixels stay crisp. */
  private get panX() {
    return this.doc ? Math.round(this.doc.view.panX * this.dpr) / this.dpr : 0;
  }
  private get panY() {
    return this.doc ? Math.round(this.doc.view.panY * this.dpr) / this.dpr : 0;
  }

  toScreen(x: number, y: number) {
    return { x: x * this.zx + this.panX, y: y * this.zy + this.panY };
  }

  toDoc(sx: number, sy: number) {
    return { x: (sx - this.panX) / this.zx, y: (sy - this.panY) / this.zy };
  }

  /** Converts a viewport rectangle in doc units to CSS pixels. */
  docRectToScreen(r: { x: number; y: number; w: number; h: number }) {
    const p = this.toScreen(r.x, r.y);
    return { x: p.x, y: p.y, w: r.w * this.zx, h: r.h * this.zy };
  }

  /**
   * A path in document pixels, moved by (dx, dy), as a path in CSS pixels on screen. Stroke it with no scale set:
   * its lines then keep one even width whatever the pixel ratio (a scaled context would draw them thicker one way).
   */
  docPathToScreen(path: Path2D, dx = 0, dy = 0): Path2D {
    const o = this.toScreen(dx, dy);
    const out = new Path2D();
    out.addPath(path, new DOMMatrix([this.zx, 0, 0, this.zy, o.x, o.y]));
    return out;
  }

  /** Visible part of the document in doc coordinates. */
  visibleDocRect() {
    const a = this.toDoc(0, 0);
    const b = this.toDoc(this.w, this.h);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  // ---------- zoom & pan ----------

  zoomAt(z: number, sx = this.w / 2, sy = this.h / 2) {
    const d = this.doc;
    if (!d) return;
    z = clamp(z, MIN_ZOOM, MAX_ZOOM);
    const v = d.view;
    const { w: rw, h: rh } = d.pixelRatio;
    const px = (sx - v.panX) / (v.zoom * rw);
    const py = (sy - v.panY) / (v.zoom * rh);
    v.zoom = z;
    v.panX = sx - px * z * rw;
    v.panY = sy - py * z * rh;
    this.clampPan();
    this.changed();
  }

  zoomStep(dir: 1 | -1, sx?: number, sy?: number) {
    const z = this.zoom;
    let next = z;
    if (dir > 0) next = ZOOM_STEPS.find((s) => s > z * 1.001) ?? MAX_ZOOM;
    else next = [...ZOOM_STEPS].reverse().find((s) => s < z / 1.001) ?? MIN_ZOOM;
    this.zoomAt(next, sx, sy);
  }

  fit() {
    const d = this.doc;
    if (!d) return;
    const pad = 40;
    // Small pixel art fits at a whole-number zoom so every pixel is the same size (stretched by the pixel ratio).
    const r = d.pixelRatio;
    const z = clamp(fitZoom(d.width, d.height, r, this.w - pad * 2, this.h - pad * 2), MIN_ZOOM, MAX_ZOOM);
    d.view.zoom = z;
    d.view.panX = Math.round((this.w - d.width * z * r.w) / 2);
    d.view.panY = Math.round((this.h - d.height * z * r.h) / 2);
    d.view.initialized = true;
    this.lastFit = { doc: d, zoom: d.view.zoom, panX: d.view.panX, panY: d.view.panY };
    this.changed();
  }

  /** Zooms out so half a tile shows on every side of the canvas (for Tile Preview). */
  fitTiles() {
    const d = this.doc;
    if (!d) return;
    const r = d.pixelRatio;
    const z = clamp(fitZoom(d.width * 2, d.height * 2, r, this.w, this.h), MIN_ZOOM, MAX_ZOOM);
    d.view.zoom = z;
    d.view.panX = Math.round((this.w - d.width * z * r.w) / 2);
    d.view.panY = Math.round((this.h - d.height * z * r.h) / 2);
    this.changed();
  }

  /** The view a fit produced, to tell whether the user has zoomed or panned since. */
  private lastFit: { doc: Doc; zoom: number; panX: number; panY: number } | null = null;

  /** 100% zoom, centred on the viewport centre. */
  actualPixels() {
    this.zoomAt(1);
  }

  panBy(dx: number, dy: number) {
    const d = this.doc;
    if (!d) return;
    d.view.panX += dx;
    d.view.panY += dy;
    this.clampPan();
    this.changed();
  }

  /** Centres the view on a doc point. */
  centerOn(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    d.view.panX = this.w / 2 - x * this.zx;
    d.view.panY = this.h / 2 - y * this.zy;
    this.clampPan();
    this.changed();
  }

  /**
   * After the pixel ratio changes: a view still showing its fit fits again; otherwise the document point at the
   * middle of the view stays there, at the same zoom.
   */
  private ratioChanged(was: PixelRatio) {
    const d = this.doc;
    if (!d) return;
    const v = d.view;
    const f = this.lastFit;
    if (f?.doc === d && v.zoom === f.zoom && v.panX === f.panX && v.panY === f.panY) {
      this.fit();
      return;
    }
    const cx = (this.w / 2 - v.panX) / (v.zoom * was.w);
    const cy = (this.h / 2 - v.panY) / (v.zoom * was.h);
    this.centerOn(cx, cy);
  }

  private clampPan() {
    const d = this.doc;
    if (!d) return;
    const v = d.view;
    const dw = d.width * v.zoom * d.pixelRatio.w;
    const dh = d.height * v.zoom * d.pixelRatio.h;
    const keep = 48;
    v.panX = clamp(v.panX, keep - dw, this.w - keep);
    v.panY = clamp(v.panY, keep - dh, this.h - keep);
  }

  private changed() {
    this.requestAll();
    this.app.events.emit('view', undefined);
    if (this.lastPointer) this.refreshPointerDoc();
  }

  private refreshPointerDoc() {
    const p = this.toDoc(this.pointer.sx, this.pointer.sy);
    this.pointer.x = p.x;
    this.pointer.y = p.y;
  }

  // ---------- rendering ----------

  requestMain() {
    this.needMain = true;
    this.schedule();
  }

  requestOverlay() {
    this.needOverlay = true;
    this.schedule();
  }

  requestAll() {
    this.needMain = true;
    this.needOverlay = true;
    this.schedule();
  }

  private schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * True while the picture is changing (a stroke, a live adjustment). Downscaled drawing then
   * uses plain bilinear filtering: high quality rebuilds mipmaps of the whole image every frame.
   */
  get busy(): boolean {
    return this.activePointer !== null || performance.now() < this.busyUntil;
  }

  /** Redraws at full quality once the picture stops changing. */
  private redrawWhenIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = 0;
      if (this.busy) this.redrawWhenIdle();
      else this.requestMain();
    }, 220);
  }

  private frame(t: number) {
    this.raf = 0;
    const d = this.doc;
    if (d?.compositor.isDirty) {
      this.busyUntil = performance.now() + 200;
      const t0 = performance.now();
      const before = d.compositor.version;
      const r = d.compositor.render();
      // the value or silhouette picture needs redoing only where the composite changed
      const c = this.checked;
      if (c && c.src === d.compositor.canvas && c.version === before) {
        c.version = d.compositor.version;
        c.stale = union(c.stale, r);
      }
      this.perf.comp = performance.now() - t0;
      this.needMain = true;
    }
    const t1 = performance.now();
    if (this.needMain) {
      this.needMain = false;
      this.drawMain();
    }
    if (this.needOverlay) {
      this.needOverlay = false;
      this.drawOverlay();
    }
    this.perf.draw = performance.now() - t1;
    if (settings.perfHud) this.updateHud(t);
  }

  private updateHud(t: number) {
    const f = this.perf.frames;
    f.push(t);
    while (f.length && t - f[0] > 1000) f.shift();
    const d = this.doc;
    this.hud.textContent =
      `fps   ${f.length}\ncomp  ${this.perf.comp.toFixed(1)} ms\ndraw  ${this.perf.draw.toFixed(1)} ms` +
      (d ? `\ndoc   ${d.width}x${d.height}\nlayers ${d.layers.length}  hist ${d.history.index}` : '');
    // keep sampling while the HUD is visible
    this.schedule();
  }

  private drawMain() {
    const ctx = this.mctx;
    const W = this.main.width;
    const H = this.main.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.colors.bg;
    ctx.fillRect(0, 0, W, H);
    const d = this.doc;
    if (!d) return;
    const dpr = this.dpr;
    // device pixels a document pixel takes across (zx) and down (zy): the zoom stretched by the pixel ratio
    const zx = this.zx * dpr;
    const zy = this.zy * dpr;
    const ox = Math.round(this.panX * dpr);
    const oy = Math.round(this.panY * dpr);
    const x1 = Math.round(ox + d.width * zx);
    const y1 = Math.round(oy + d.height * zy);
    const s = Math.max(1, Math.round(dpr));

    // hard pixel drop shadow (to the lower right on screen, also when the view is flipped)
    ctx.fillStyle = this.colors.shadow;
    ctx.fillRect(ox + (this.checks.flip ? -4 : 4) * s, oy + 4 * s, x1 - ox, y1 - oy);

    // transparency checkerboard; a silhouette reads best on plain white
    const backdrop = (x: number, y: number, w: number, hh: number) => {
      if (this.checks.silhouette) {
        ctx.fillStyle = this.colors.checkerB;
        ctx.fillRect(x, y, w, hh);
        return;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = checkerPattern(ctx, settings.checkerSize * s, this.colors.checkerA, this.colors.checkerB);
      ctx.fillRect(0, 0, w, hh);
      ctx.restore();
    };
    backdrop(ox, oy, x1 - ox, y1 - oy);

    // the composite, only the visible part (as the value or silhouette check shows it, when one is on)
    const pic = this.checkedComposite(d) ?? d.compositor.canvas;
    const vx0 = clamp(Math.floor(-ox / zx), 0, d.width);
    const vy0 = clamp(Math.floor(-oy / zy), 0, d.height);
    const vx1 = clamp(Math.ceil((W - ox) / zx), 0, d.width);
    const vy1 = clamp(Math.ceil((H - oy) / zy), 0, d.height);
    // shrinking along either axis smooths the picture; enlarging keeps pixels sharp
    const smooth = Math.min(zx, zy) < 1;
    if (vx1 > vx0 && vy1 > vy0) {
      const fast = smooth && this.busy;
      ctx.imageSmoothingEnabled = smooth;
      ctx.imageSmoothingQuality = fast ? 'low' : 'high';
      if (fast) this.redrawWhenIdle();
      ctx.drawImage(
        pic,
        vx0, vy0, vx1 - vx0, vy1 - vy0,
        ox + vx0 * zx, oy + vy0 * zy, (vx1 - vx0) * zx, (vy1 - vy0) * zy,
      );
      // onion skin: the neighbouring frames, faint and tinted, behind the current frame's own drawing
      const onion = this.onionLayer(d);
      if (onion) ctx.drawImage(onion, vx0, vy0, vx1 - vx0, vy1 - vy0, ox + vx0 * zx, oy + vy0 * zy, (vx1 - vx0) * zx, (vy1 - vy0) * zy);
    }

    // tile preview: the image repeated all around, to check that its edges meet without seams
    if (d.view.tilePreview) {
      const tw = d.width * zx;
      const th = d.height * zy;
      ctx.imageSmoothingEnabled = smooth;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue;
          const tx = Math.round(ox + i * tw);
          const ty = Math.round(oy + j * th);
          const tw2 = Math.round(ox + (i + 1) * tw) - tx;
          const th2 = Math.round(oy + (j + 1) * th) - ty;
          if (tx > W || ty > H || tx + tw2 < 0 || ty + th2 < 0) continue;
          backdrop(tx, ty, tw2, th2);
          ctx.drawImage(pic, tx, ty, tw2, th2);
        }
      }
    }

    // pixel grid
    if (settings.pixelGrid && d.view.zoom >= settings.pixelGridMinZoom) {
      ctx.fillStyle = 'rgba(128,128,128,0.32)';
      for (let x = vx0; x <= vx1; x++) ctx.fillRect(Math.round(ox + x * zx), Math.max(0, oy), 1, Math.min(H, y1) - Math.max(0, oy));
      for (let y = vy0; y <= vy1; y++) ctx.fillRect(Math.max(0, ox), Math.round(oy + y * zy), Math.min(W, x1) - Math.max(0, ox), 1);
    }

    // tile grid (pixel art): squares, or a diamond in every tile for isometric tiles
    if (settings.tileGrid && settings.tileW > 0 && settings.tileH > 0) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = this.colors.accent;
      const tw = settings.tileW;
      const th = settings.tileH;
      if (settings.tileIso) this.drawIsoGrid(ctx, ox, oy, zx, zy, s, vx0, vy0, vx1, vy1);
      else {
        for (let x = Math.ceil(vx0 / tw) * tw; x <= vx1; x += tw) ctx.fillRect(Math.round(ox + x * zx), Math.max(0, oy), s, Math.min(H, y1) - Math.max(0, oy));
        for (let y = Math.ceil(vy0 / th) * th; y <= vy1; y += th) ctx.fillRect(Math.max(0, ox), Math.round(oy + y * zy), Math.min(W, x1) - Math.max(0, ox), s);
      }
      ctx.globalAlpha = 1;
    }

    // the active tilemap layer's cells
    drawTilemapGrid(ctx, d, { ox, oy, x1, y1, zx, zy, s, vx0, vy0, vx1, vy1, W, H, color: this.colors.accent });

    // document border
    ctx.strokeStyle = this.colors.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, x1 - ox + 1, y1 - oy + 1);
  }

  /**
   * The isometric tile grid over the visible part (x0, y0)–(x1, y1) of the canvas: a diamond of
   * tileW × tileH in every tile. ctx is in device pixels with the canvas at (ox, oy), a pixel zx device pixels across
   * and zy down.
   */
  private drawIsoGrid(ctx: Ctx, ox: number, oy: number, zx: number, zy: number, s: number, x0: number, y0: number, x1: number, y1: number) {
    const tw = settings.tileW;
    const th = settings.tileH;
    // lines closer than a few device pixels would only wash the picture over
    if ((Math.min(zx, zy) * tw * th) / Math.hypot(tw, th) < 3) return;
    ctx.save();
    ctx.strokeStyle = this.colors.accent;
    ctx.lineWidth = s;
    ctx.beginPath();
    for (const [ax, ay, bx, by] of isoGridLines(x0, y0, x1, y1, tw, th)) {
      ctx.moveTo(ox + ax * zx, oy + ay * zy);
      ctx.lineTo(ox + bx * zx, oy + by * zy);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Rendered neighbour frames for the onion skin, cached until their pixels change. */
  private ghosts = new Map<string, { key: string; canvas: HTMLCanvasElement }>();
  private onion: { key: string; canvas: HTMLCanvasElement } | null = null;

  /**
   * The onion skin as one doc-sized image: the ghosts together, cut away wherever the current frame
   * has pixels of its own, so they read as sitting behind it (but still over a shared background).
   */
  private onionLayer(d: Doc): HTMLCanvasElement | null {
    const ghosts = this.onionGhosts(d);
    if (!ghosts.length) {
      this.onion = null;
      return null;
    }
    // Onion Skin Settings › In front of this frame: the ghosts are drawn over it, with nothing cut away.
    const front = settings.onion.front;
    // A stroke being painted changes on every redraw, so then the cut is made afresh each time.
    const live = !!d.live && !front;
    const key = `${ghosts.map((g) => `${g.key}@${g.alpha}`).join(',')}|${front ? 'front' : d.frameStamp(d.frame.id)}|${d.width}x${d.height}`;
    if (!live && this.onion?.key === key) return this.onion.canvas;
    const old = this.onion?.canvas;
    const c = old && old.width === d.width && old.height === d.height ? old : createCanvas(d.width, d.height).canvas;
    const ctx = c.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, c.width, c.height);
    for (const g of ghosts) {
      ctx.globalAlpha = g.alpha;
      ctx.drawImage(g.canvas, 0, 0);
    }
    ctx.globalAlpha = 1;
    if (!front) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(d.renderFrame(d.frameIndex, (l) => isRaster(l) && l.animated, live), 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.onion = { key: live ? '' : key, canvas: c };
    return c;
  }

  private onionGhosts(d: Doc): { canvas: HTMLCanvasElement; alpha: number; key: string }[] {
    const o = settings.onion;
    if (!o.on || d.frames.length < 2 || player.playing) {
      this.ghosts.clear();
      return [];
    }
    const out: { canvas: HTMLCanvasElement; alpha: number; key: string }[] = [];
    const used = new Set<string>();
    const add = (i: number, k: number, n: number, tint: string) => {
      if (i < 0 || i >= d.frames.length || i === d.frameIndex) return;
      const f = d.frames[i];
      const id = `${d.id}|${f.id}|${tint}`;
      const key = `${d.frameStamp(f.id)}|${o.tint}|${d.width}x${d.height}`;
      used.add(id);
      let g = this.ghosts.get(id);
      if (!g || g.key !== key) {
        // only layers that change from frame to frame: a shared background would just cover the view
        const src = d.renderFrame(i, (l) => isRaster(l) && l.animated);
        const c = g && g.canvas.width === d.width && g.canvas.height === d.height ? g.canvas : createCanvas(d.width, d.height).canvas;
        const gc = c.getContext('2d')!;
        gc.globalCompositeOperation = 'copy';
        gc.drawImage(src, 0, 0);
        if (o.tint) {
          gc.globalCompositeOperation = 'source-atop';
          gc.globalAlpha = 0.6;
          gc.fillStyle = tint;
          gc.fillRect(0, 0, c.width, c.height);
          gc.globalAlpha = 1;
        }
        gc.globalCompositeOperation = 'source-over';
        g = { key, canvas: c };
        this.ghosts.set(id, g);
      }
      // nearer frames show stronger
      out.push({ canvas: g.canvas, alpha: (o.opacity * (n - k + 1)) / n, key: `${id}:${key}` });
    };
    const loop = o.loopTag ? d.tagAt() : null;
    for (const g of onionFrames(d.frameIndex, d.frames.length, o.before, o.after, loop)) {
      if (g.side < 0) add(g.i, g.k, o.before, '#ff2a2a');
      else add(g.i, g.k, o.after, '#2a7bff');
    }
    for (const id of [...this.ghosts.keys()]) if (!used.has(id)) this.ghosts.delete(id);
    return out;
  }

  private drawOverlay() {
    const ctx = this.octx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.over.width, this.over.height);
    // the tool asks for the pointer label afresh on every redraw
    this.labelText = null;
    const d = this.doc;
    if (!d) {
      this.placeLabel();
      return;
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const tool = this.app.tool;
    if (d.selection.active && settings.showSelectionEdges && !tool.hidesSelection) this.drawAnts(ctx, d);
    this.drawSymmetry(ctx, d);
    // (names would read backwards on a flipped view, so they are left off there)
    if (settings.showSlices) drawSlices(ctx, d, this, !this.checks.flip);
    this.guideCtl.draw(ctx, d);
    try {
      tool.overlay(ctx, this);
    } catch (err) {
      console.error(err);
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.pointer.inside && tool.brushCursor && !this.pan && !this.spaceDown) this.drawBrushCursor(ctx);
    this.placeLabel();
  }

  private drawAnts(ctx: Ctx, d: Doc) {
    // the outline in device pixels, so its line keeps one even width whatever the pixel ratio
    const dpr = this.dpr;
    const path = new Path2D();
    path.addPath(d.selection.outline(), new DOMMatrix([this.zx * dpr, 0, 0, this.zy * dpr, Math.round(this.panX * dpr), Math.round(this.panY * dpr)]));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0.5, 0.5);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke(path);
    ctx.strokeStyle = '#000000';
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -this.antsPhase;
    ctx.stroke(path);
    ctx.restore();
  }

  private drawSymmetry(ctx: Ctx, d: Doc) {
    const sym = settings.symmetry;
    if (sym === 'off' || !this.app.tool.paints) return;
    ctx.save();
    ctx.strokeStyle = this.colors.accent;
    ctx.globalAlpha = 0.8;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    const a = this.toScreen(d.width / 2, d.height / 2);
    const axes = symmetryAxes(sym);
    ctx.beginPath();
    if (axes.vertical) {
      const x = Math.round(a.x) + 0.5;
      const t = this.toScreen(0, 0).y;
      const b = this.toScreen(0, d.height).y;
      ctx.moveTo(x, t);
      ctx.lineTo(x, b);
    }
    if (axes.horizontal) {
      const y = Math.round(a.y) + 0.5;
      ctx.moveTo(this.toScreen(0, 0).x, y);
      ctx.lineTo(this.toScreen(d.width, 0).x, y);
    }
    // the diagonal axes run at 45° through the center, as far as the canvas reaches
    const m = Math.min(d.width, d.height) / 2;
    for (const [on, dir] of [
      [axes.diagonal, 1],
      [axes.antidiagonal, -1],
    ] as const) {
      if (!on) continue;
      const p = this.toScreen(d.width / 2 - m, d.height / 2 - m * dir);
      const q = this.toScreen(d.width / 2 + m, d.height / 2 + m * dir);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBrushCursor(ctx: Ctx) {
    const tool = this.app.tool;
    const size = tool.brushSize();
    const zx = this.zx;
    const zy = this.zy;
    const { x, y } = this.pointer;
    ctx.save();
    ctx.lineWidth = 1;
    const stamp = tool.brushRect(x, y);
    if (stamp) {
      // a custom brush: the box it fills
      const s = this.toScreen(stamp.x, stamp.y);
      const r = { x: Math.round(s.x) + 0.5, y: Math.round(s.y) + 0.5, w: Math.round(stamp.w * zx), h: Math.round(stamp.h * zy) };
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    } else if (tool.brushSquare()) {
      const n = Math.max(1, Math.round(size));
      const px = Math.floor(x) - Math.floor((n - 1) / 2);
      const py = Math.floor(y) - Math.floor((n - 1) / 2);
      const s = this.toScreen(px, py);
      const r = { x: Math.round(s.x) + 0.5, y: Math.round(s.y) + 0.5, w: Math.round(n * zx), h: Math.round(n * zy) };
      const edges = tool.brushEdges();
      if (edges) {
        // a shaped tip (round, plus, line…): the outline of its pixels, dark under light
        const path = new Path2D();
        for (const [x0, y0, x1, y1] of edges) {
          path.moveTo(r.x + Math.round(x0 * zx), r.y + Math.round(y0 * zy));
          path.lineTo(r.x + Math.round(x1 * zx), r.y + Math.round(y1 * zy));
        }
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.stroke(path);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.stroke(path);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
    } else {
      const s = this.toScreen(x, y);
      // a round brush shows as an ellipse when pixels aren't square
      const rx = (size * zx) / 2;
      const ry = (size * zy) / 2;
      const r = Math.min(rx, ry);
      if (r >= 3) {
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, rx + 0.5, ry + 0.5, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, Math.max(0.5, rx - 0.5), Math.max(0.5, ry - 0.5), 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
      }
      if (r < 6) {
        const cx = Math.round(s.x) + 0.5;
        const cy = Math.round(s.y) + 0.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy);
        ctx.lineTo(cx + 6, cy);
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx, cy + 6);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------- input ----------

  updateCursor() {
    const t = this.app.tool;
    let c = t.cursor;
    if (this.pan) c = 'grabbing';
    else if (this.spaceDown) c = 'grab';
    else if (this.guideCtl.cursor) c = this.guideCtl.cursor;
    else if (t.brushCursor) c = 'none';
    if (!this.doc) c = 'default';
    this.over.style.cursor = c;
  }

  /**
   * Viewport coordinates of a mouse event. A flipped view is mirrored on screen, so this maps the point
   * back through the mirror: tools and overlays always work on the unflipped canvas.
   */
  private viewPoint(e: { clientX: number; clientY: number }): { sx: number; sy: number } {
    const r = this.over.getBoundingClientRect();
    const sx = e.clientX - r.left;
    return { sx: this.checks.flip ? r.width - sx : sx, sy: e.clientY - r.top };
  }

  /** Viewport and document coordinates of a place on screen (client coordinates), through a flipped view's mirror. */
  clientPoint(clientX: number, clientY: number): { sx: number; sy: number; x: number; y: number } {
    const { sx, sy } = this.viewPoint({ clientX, clientY });
    const d = this.toDoc(sx, sy);
    return { sx, sy, x: d.x, y: d.y };
  }

  private toPointer(e: PointerEvent | MouseEvent): ToolPointer {
    const { sx, sy } = this.viewPoint(e);
    const d = this.toDoc(sx, sy);
    const pe = e as PointerEvent;
    const pen = pe.pointerType === 'pen';
    return {
      x: d.x,
      y: d.y,
      sx,
      sy,
      pressure: pen ? (pe.pressure > 0 ? pe.pressure : 0.5) : 1,
      button: e.button,
      shift: e.shiftKey,
      alt: e.altKey,
      ctrl: e.ctrlKey || e.metaKey,
      pointerType: pe.pointerType ?? 'mouse',
      time: e.timeStamp,
    };
  }

  private onDown(e: PointerEvent) {
    if (!this.doc) return;
    closeMenus();
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae !== document.body && !ae.classList.contains('text-editor')) ae.blur();
    if (this.activePointer !== null || this.pan || this.guideCtl.dragging) return;
    e.preventDefault();
    const p = this.toPointer(e);
    this.lastPointer = p;
    if (e.button === 1 || (e.button === 0 && (this.spaceDown || this.app.tool.id === 'hand'))) {
      this.pan = { id: e.pointerId, sx: e.clientX, sy: e.clientY, px: this.doc.view.panX, py: this.doc.view.panY };
      this.over.setPointerCapture(e.pointerId);
      this.updateCursor();
      return;
    }
    if (e.button === 2) {
      this.app.events.emit('status', '');
      this.contextMenu?.(e, p);
      return;
    }
    if (e.button !== 0) return;
    // a guide under the pointer (Move tool, or Ctrl held) is picked up instead of the tool starting
    if (this.guideCtl.grab(e, p)) return;
    this.activePointer = e.pointerId;
    this.over.setPointerCapture(e.pointerId);
    const tool = this.app.tool;
    tool.pressed = true;
    tool.down(p);
    this.requestOverlay();
  }

  /** Set by the shell to show the canvas context menu. */
  contextMenu: ((e: PointerEvent, p: ToolPointer) => void) | null = null;

  private onMove(e: PointerEvent) {
    const p = this.toPointer(e);
    this.pointer.sx = p.sx;
    this.pointer.sy = p.sy;
    this.pointer.x = p.x;
    this.pointer.y = p.y;
    this.pointer.inside = true;
    this.lastPointer = p;
    if (!this.doc) return;
    this.app.events.emit('cursor', { x: p.x, y: p.y });
    // a guide being dragged follows the pointer by itself (see GuideController)
    if (this.guideCtl.dragging) return;
    if (this.pan && e.pointerId === this.pan.id) {
      // on a flipped view the picture follows the hand on screen, so it pans the other way on the canvas
      this.doc.view.panX = this.pan.px + (e.clientX - this.pan.sx) * (this.checks.flip ? -1 : 1);
      this.doc.view.panY = this.pan.py + (e.clientY - this.pan.sy);
      this.clampPan();
      this.changed();
      return;
    }
    const tool = this.app.tool;
    if (this.activePointer === e.pointerId && tool.pressed) {
      const events = e.getCoalescedEvents?.() ?? [];
      if (events.length > 1) for (const ce of events) tool.move(this.toPointer(ce));
      else tool.move(p);
    } else if (this.activePointer === null) {
      tool.hover(p);
      this.guideCtl.hover(p);
    }
    this.requestOverlay();
  }

  private onUp(e: PointerEvent) {
    if (this.pan && e.pointerId === this.pan.id) {
      this.pan = null;
      this.updateCursor();
      return;
    }
    if (this.activePointer !== e.pointerId) return;
    this.activePointer = null;
    const tool = this.app.tool;
    const p = this.toPointer(e);
    if (tool.pressed) {
      tool.pressed = false;
      tool.up(p);
    }
    this.requestOverlay();
    // a temporary tool whose key was released mid-drag goes back now
    if (this.app.hasTempTool && !this.tempKeyHeld?.()) this.app.popTempTool();
  }

  /** Set by the shortcut handler: whether the key that triggered a temp tool is still down. */
  tempKeyHeld: (() => boolean) | null = null;

  /** Cancels an in-progress drag (used when focus is lost). */
  abortPointer() {
    if (this.activePointer !== null) {
      const tool = this.app.tool;
      this.activePointer = null;
      if (tool.pressed && this.lastPointer) {
        tool.pressed = false;
        tool.up(this.lastPointer);
      }
    }
    this.pan = null;
    this.updateCursor();
  }

  private onWheel(e: WheelEvent) {
    if (!this.doc) return;
    e.preventDefault();
    const { sx, sy } = this.viewPoint(e);
    const zoomGesture = e.ctrlKey || e.altKey || (settings.wheelZooms && !e.shiftKey);
    if (zoomGesture) {
      // touchpad pinch sends small ctrl+wheel deltas: zoom smoothly; mouse wheels step
      const small = Math.abs(e.deltaY) < 40 && e.deltaMode === 0;
      if (small) this.zoomAt(this.zoom * Math.exp(-e.deltaY * 0.01), sx, sy);
      else this.zoomStep(e.deltaY < 0 ? 1 : -1, sx, sy);
      return;
    }
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    // sideways scrolling moves the picture the same way on screen when the view is flipped
    const fx = this.checks.flip ? -1 : 1;
    if (e.shiftKey) this.panBy(-(e.deltaY || e.deltaX) * k * fx, 0);
    else this.panBy(-e.deltaX * k * fx, -e.deltaY * k);
  }

  /** Last known pointer, for tools that react to key presses. */
  get lastToolPointer() {
    return this.lastPointer;
  }
}
