// The canvas viewport: shows the active document with zoom and pan, draws grids,
// marching ants and tool overlays, and turns pointer input into tool events.
import { player } from '../app/animation';
import type { App } from '../app/app';
import { settings } from '../app/settings';
import { checkerPattern, createCanvas, type Ctx } from '../core/canvas';
import type { Doc } from '../core/doc';
import { isRaster } from '../core/layer';
import { clamp } from '../core/geom';
import type { ToolPointer } from '../tools/tool';
import { cssVar, h } from '../ui/dom';
import { closeMenus } from '../ui/menu';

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

  constructor(private app: App) {
    this.main = h('canvas', { class: 'view-main' });
    this.over = h('canvas', { class: 'view-over' });
    this.hud = h('div', { class: 'perf-hud hidden' });
    this.layerHost = h('div', { class: 'view-layers' });
    this.el = h('div', { class: 'viewport' }, this.main, this.over, this.layerHost, this.hud);
    this.mctx = this.main.getContext('2d', { alpha: false })!;
    this.octx = this.over.getContext('2d')!;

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
    app.onDoc('resize', () => {
      this.clampPan();
      this.requestAll();
      this.app.events.emit('view', undefined);
    });
    app.events.on('doc', (d) => this.setDoc(d));
    app.events.on('tool', () => {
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
    this.requestAll();
    this.app.events.emit('view', undefined);
  }

  // ---------- coordinates ----------

  get zoom() {
    return this.doc?.view.zoom ?? 1;
  }

  /** Pan snapped to whole device pixels so pixels stay crisp. */
  private get panX() {
    return this.doc ? Math.round(this.doc.view.panX * this.dpr) / this.dpr : 0;
  }
  private get panY() {
    return this.doc ? Math.round(this.doc.view.panY * this.dpr) / this.dpr : 0;
  }

  toScreen(x: number, y: number) {
    return { x: x * this.zoom + this.panX, y: y * this.zoom + this.panY };
  }

  toDoc(sx: number, sy: number) {
    return { x: (sx - this.panX) / this.zoom, y: (sy - this.panY) / this.zoom };
  }

  /** Converts a viewport rectangle in doc units to CSS pixels. */
  docRectToScreen(r: { x: number; y: number; w: number; h: number }) {
    const p = this.toScreen(r.x, r.y);
    return { x: p.x, y: p.y, w: r.w * this.zoom, h: r.h * this.zoom };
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
    const px = (sx - v.panX) / v.zoom;
    const py = (sy - v.panY) / v.zoom;
    v.zoom = z;
    v.panX = sx - px * z;
    v.panY = sy - py * z;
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
    let z = Math.min((this.w - pad * 2) / d.width, (this.h - pad * 2) / d.height);
    // Small pixel art fits at a whole-number zoom so every pixel is the same size.
    if (z >= 1) z = Math.max(1, Math.floor(z));
    z = clamp(z, MIN_ZOOM, MAX_ZOOM);
    d.view.zoom = z;
    d.view.panX = Math.round((this.w - d.width * z) / 2);
    d.view.panY = Math.round((this.h - d.height * z) / 2);
    d.view.initialized = true;
    this.lastFit = { doc: d, zoom: d.view.zoom, panX: d.view.panX, panY: d.view.panY };
    this.changed();
  }

  /** Zooms out so half a tile shows on every side of the canvas (for Tile Preview). */
  fitTiles() {
    const d = this.doc;
    if (!d) return;
    let z = Math.min(this.w / (d.width * 2), this.h / (d.height * 2));
    if (z >= 1) z = Math.max(1, Math.floor(z));
    z = clamp(z, MIN_ZOOM, MAX_ZOOM);
    d.view.zoom = z;
    d.view.panX = Math.round((this.w - d.width * z) / 2);
    d.view.panY = Math.round((this.h - d.height * z) / 2);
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
    d.view.panX = this.w / 2 - x * d.view.zoom;
    d.view.panY = this.h / 2 - y * d.view.zoom;
    this.clampPan();
    this.changed();
  }

  private clampPan() {
    const d = this.doc;
    if (!d) return;
    const v = d.view;
    const dw = d.width * v.zoom;
    const dh = d.height * v.zoom;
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
      d.compositor.render();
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
    const z = d.view.zoom * dpr;
    const ox = Math.round(this.panX * dpr);
    const oy = Math.round(this.panY * dpr);
    const x1 = Math.round(ox + d.width * z);
    const y1 = Math.round(oy + d.height * z);
    const s = Math.max(1, Math.round(dpr));

    // hard pixel drop shadow
    ctx.fillStyle = this.colors.shadow;
    ctx.fillRect(ox + 4 * s, oy + 4 * s, x1 - ox, y1 - oy);

    // transparency checkerboard
    ctx.save();
    ctx.translate(ox, oy);
    ctx.fillStyle = checkerPattern(ctx, settings.checkerSize * s, this.colors.checkerA, this.colors.checkerB);
    ctx.fillRect(0, 0, x1 - ox, y1 - oy);
    ctx.restore();

    // the composite, only the visible part
    const vx0 = clamp(Math.floor(-ox / z), 0, d.width);
    const vy0 = clamp(Math.floor(-oy / z), 0, d.height);
    const vx1 = clamp(Math.ceil((W - ox) / z), 0, d.width);
    const vy1 = clamp(Math.ceil((H - oy) / z), 0, d.height);
    if (vx1 > vx0 && vy1 > vy0) {
      const fast = z < 1 && this.busy;
      ctx.imageSmoothingEnabled = z < 1;
      ctx.imageSmoothingQuality = fast ? 'low' : 'high';
      if (fast) this.redrawWhenIdle();
      ctx.drawImage(
        d.compositor.canvas,
        vx0, vy0, vx1 - vx0, vy1 - vy0,
        ox + vx0 * z, oy + vy0 * z, (vx1 - vx0) * z, (vy1 - vy0) * z,
      );
      // onion skin: the neighbouring frames, faint and tinted, behind the current frame's own drawing
      const onion = this.onionLayer(d);
      if (onion) ctx.drawImage(onion, vx0, vy0, vx1 - vx0, vy1 - vy0, ox + vx0 * z, oy + vy0 * z, (vx1 - vx0) * z, (vy1 - vy0) * z);
    }

    // tile preview: the image repeated all around, to check that its edges meet without seams
    if (settings.tilePreview) {
      const tw = d.width * z;
      const th = d.height * z;
      ctx.imageSmoothingEnabled = z < 1;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue;
          const tx = Math.round(ox + i * tw);
          const ty = Math.round(oy + j * th);
          const tw2 = Math.round(ox + (i + 1) * tw) - tx;
          const th2 = Math.round(oy + (j + 1) * th) - ty;
          if (tx > W || ty > H || tx + tw2 < 0 || ty + th2 < 0) continue;
          ctx.save();
          ctx.translate(tx, ty);
          ctx.fillStyle = checkerPattern(ctx, settings.checkerSize * s, this.colors.checkerA, this.colors.checkerB);
          ctx.fillRect(0, 0, tw2, th2);
          ctx.restore();
          ctx.drawImage(d.compositor.canvas, tx, ty, tw2, th2);
        }
      }
    }

    // pixel grid
    if (settings.pixelGrid && d.view.zoom >= settings.pixelGridMinZoom) {
      ctx.fillStyle = 'rgba(128,128,128,0.32)';
      for (let x = vx0; x <= vx1; x++) ctx.fillRect(Math.round(ox + x * z), Math.max(0, oy), 1, Math.min(H, y1) - Math.max(0, oy));
      for (let y = vy0; y <= vy1; y++) ctx.fillRect(Math.max(0, ox), Math.round(oy + y * z), Math.min(W, x1) - Math.max(0, ox), 1);
    }

    // tile grid (pixel art)
    if (settings.tileGrid && settings.tileW > 0 && settings.tileH > 0) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = this.colors.accent;
      const tw = settings.tileW;
      const th = settings.tileH;
      for (let x = Math.ceil(vx0 / tw) * tw; x <= vx1; x += tw) ctx.fillRect(Math.round(ox + x * z), Math.max(0, oy), s, Math.min(H, y1) - Math.max(0, oy));
      for (let y = Math.ceil(vy0 / th) * th; y <= vy1; y += th) ctx.fillRect(Math.max(0, ox), Math.round(oy + y * z), Math.min(W, x1) - Math.max(0, ox), s);
      ctx.globalAlpha = 1;
    }

    // document border
    ctx.strokeStyle = this.colors.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, x1 - ox + 1, y1 - oy + 1);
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
    // A stroke being painted changes on every redraw, so then the cut is made afresh each time.
    const live = !!d.live;
    const key = `${ghosts.map((g) => `${g.key}@${g.alpha}`).join(',')}|${d.frameStamp(d.frame.id)}|${d.width}x${d.height}`;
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
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(d.renderFrame(d.frameIndex, (l) => isRaster(l) && l.animated, live), 0, 0);
    ctx.globalCompositeOperation = 'source-over';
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
    for (let k = o.before; k >= 1; k--) add(d.frameIndex - k, k, o.before, '#ff2a2a');
    for (let k = o.after; k >= 1; k--) add(d.frameIndex + k, k, o.after, '#2a7bff');
    for (const id of [...this.ghosts.keys()]) if (!used.has(id)) this.ghosts.delete(id);
    return out;
  }

  private drawOverlay() {
    const ctx = this.octx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.over.width, this.over.height);
    const d = this.doc;
    if (!d) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const tool = this.app.tool;
    if (d.selection.active && settings.showSelectionEdges && !tool.hidesSelection) this.drawAnts(ctx, d);
    this.drawSymmetry(ctx, d);
    try {
      tool.overlay(ctx, this);
    } catch (err) {
      console.error(err);
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.pointer.inside && tool.brushCursor && !this.pan && !this.spaceDown) this.drawBrushCursor(ctx);
  }

  private drawAnts(ctx: Ctx, d: Doc) {
    const path = d.selection.outline();
    const z = d.view.zoom * this.dpr;
    ctx.save();
    ctx.setTransform(z, 0, 0, z, Math.round(this.panX * this.dpr) + 0.5, Math.round(this.panY * this.dpr) + 0.5);
    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke(path);
    ctx.strokeStyle = '#000000';
    ctx.setLineDash([4 / z, 4 / z]);
    ctx.lineDashOffset = -this.antsPhase / z;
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
    ctx.beginPath();
    if (sym === 'vertical' || sym === 'both') {
      const x = Math.round(a.x) + 0.5;
      const t = this.toScreen(0, 0).y;
      const b = this.toScreen(0, d.height).y;
      ctx.moveTo(x, t);
      ctx.lineTo(x, b);
    }
    if (sym === 'horizontal' || sym === 'both') {
      const y = Math.round(a.y) + 0.5;
      ctx.moveTo(this.toScreen(0, 0).x, y);
      ctx.lineTo(this.toScreen(d.width, 0).x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBrushCursor(ctx: Ctx) {
    const tool = this.app.tool;
    const size = tool.brushSize();
    const z = this.zoom;
    const { x, y } = this.pointer;
    ctx.save();
    ctx.lineWidth = 1;
    if (tool.brushSquare()) {
      const n = Math.max(1, Math.round(size));
      const px = Math.floor(x) - Math.floor((n - 1) / 2);
      const py = Math.floor(y) - Math.floor((n - 1) / 2);
      const s = this.toScreen(px, py);
      const r = { x: Math.round(s.x) + 0.5, y: Math.round(s.y) + 0.5, w: Math.round(n * z), h: Math.round(n * z) };
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    } else {
      const s = this.toScreen(x, y);
      const r = (size * z) / 2;
      if (r >= 3) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, r + 0.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(0.5, r - 0.5), 0, Math.PI * 2);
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
    else if (t.brushCursor) c = 'none';
    if (!this.doc) c = 'default';
    this.over.style.cursor = c;
  }

  private toPointer(e: PointerEvent | MouseEvent): ToolPointer {
    const r = this.over.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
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
    if (this.activePointer !== null || this.pan) return;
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
    if (this.pan && e.pointerId === this.pan.id) {
      this.doc.view.panX = this.pan.px + (e.clientX - this.pan.sx);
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
    const r = this.over.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const zoomGesture = e.ctrlKey || e.altKey || (settings.wheelZooms && !e.shiftKey);
    if (zoomGesture) {
      // touchpad pinch sends small ctrl+wheel deltas: zoom smoothly; mouse wheels step
      const small = Math.abs(e.deltaY) < 40 && e.deltaMode === 0;
      if (small) this.zoomAt(this.zoom * Math.exp(-e.deltaY * 0.01), sx, sy);
      else this.zoomStep(e.deltaY < 0 ? 1 : -1, sx, sy);
      return;
    }
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    if (e.shiftKey) this.panBy(-(e.deltaY || e.deltaX) * k, 0);
    else this.panBy(-e.deltaX * k, -e.deltaY * k);
  }

  /** Last known pointer, for tools that react to key presses. */
  get lastToolPointer() {
    return this.lastPointer;
  }
}
