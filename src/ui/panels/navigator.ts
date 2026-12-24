// Navigator (overview with the visible area, drag to pan) and Histogram panels.
import type { App } from '../../app/app';
import { histogram } from '../../core/adjust';
import { checkerPattern, createCanvas } from '../../core/canvas';
import { clamp } from '../../core/geom';
import { MAX_ZOOM, MIN_ZOOM } from '../../view/view';
import { panelVisible, type PanelContent } from '../dock';
import { cssVar, drag, h } from '../dom';
import { Dropdown, iconButton, Slider } from '../widgets';

const fmtZoom = (z: number) => (z >= 1 ? `${Math.round(z * 100)}%` : `${(z * 100).toFixed(z < 0.1 ? 1 : 0)}%`);

export class NavigatorPanel implements PanelContent {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private zoomSlider: Slider;
  private zoomLabel: HTMLSpanElement;
  private timer = 0;
  /** Where the thumbnail sits, and CSS pixels a document pixel takes across and down (the pixel ratio stretches one). */
  private box = { x: 0, y: 0, sx: 1, sy: 1 };

  constructor(private app: App) {
    this.canvas = h('canvas', { class: 'nav-canvas' });
    this.zoomLabel = h('span', { class: 'nav-zoom' }, '100%');
    // the slider works on log2(zoom)
    this.zoomSlider = new Slider({
      min: Math.log2(MIN_ZOOM),
      max: Math.log2(MAX_ZOOM),
      step: 0.01,
      value: 0,
      onInput: (v) => {
        const z = Math.pow(2, v);
        app.view.zoomAt(Math.abs(z - Math.round(z)) < 0.04 ? Math.round(z) || z : z);
      },
    });
    const out = iconButton('zoom-out', 'Zoom out', () => app.view.zoomStep(-1), 'Mod+-');
    const inn = iconButton('zoom-in', 'Zoom in', () => app.view.zoomStep(1), 'Mod+=');
    this.el = h('div', { class: 'nav-panel' }, h('div', { class: 'nav-view' }, this.canvas), h('div', { class: 'nav-bar' }, out, this.zoomSlider.el, inn, this.zoomLabel));
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !app.doc) return;
      e.preventDefault();
      const go = (ev: PointerEvent) => {
        const r = this.canvas.getBoundingClientRect();
        const x = (ev.clientX - r.left - this.box.x) / this.box.sx;
        const y = (ev.clientY - r.top - this.box.y) / this.box.sy;
        app.view.centerOn(x, y);
      };
      go(e);
      drag(e, go);
    });
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    app.events.on('view', () => this.drawSoon(16));
    app.events.on('doc', () => this.drawSoon(0));
    app.onDoc('pixels', () => this.drawSoon(250));
    app.events.on('settings', () => this.drawSoon(0));
  }

  shown() {
    this.draw();
  }

  private drawSoon(ms: number) {
    if (this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.draw();
    }, ms);
  }

  draw() {
    if (!panelVisible('navigator')) return;
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cssVar('--c-bg0') || '#111';
    ctx.fillRect(0, 0, c.width, c.height);
    const doc = this.app.doc;
    const view = this.app.view;
    if (!doc) {
      this.zoomLabel.textContent = '–';
      return;
    }
    // each pixel stretched by the document's pixel ratio, as on the canvas
    const rw = doc.pixelRatio.w;
    const rh = doc.pixelRatio.h;
    const s = Math.min((W - 8) / (doc.width * rw), (H - 8) / (doc.height * rh));
    const sx = s * rw;
    const sy = s * rh;
    const dw = doc.width * sx;
    const dh = doc.height * sy;
    const ox = Math.round((W - dw) / 2);
    const oy = Math.round((H - dh) / 2);
    this.box = { x: ox, y: oy, sx, sy };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, 4, cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(ox, oy, dw, dh);
    if (doc.compositor.isDirty) doc.compositor.render();
    // while the picture changes, skip the mipmaps 'high' rebuilds for the whole image; tidy up once idle
    const fast = Math.min(sx, sy) < 1 && view.busy;
    ctx.imageSmoothingEnabled = Math.min(sx, sy) < 1;
    ctx.imageSmoothingQuality = fast ? 'low' : 'high';
    ctx.drawImage(doc.compositor.canvas, ox, oy, dw, dh);
    if (fast) this.drawSoon(400);
    // visible area
    const v = view.visibleDocRect();
    const x0 = clamp(ox + v.x * sx, ox, ox + dw);
    const y0 = clamp(oy + v.y * sy, oy, oy + dh);
    const x1 = clamp(ox + (v.x + v.w) * sx, ox, ox + dw);
    const y1 = clamp(oy + (v.y + v.h) * sy, oy, oy + dh);
    ctx.lineWidth = 2;
    ctx.strokeStyle = cssVar('--c-accent') || '#ffb23f';
    ctx.strokeRect(Math.round(x0) + 1, Math.round(y0) + 1, Math.max(2, Math.round(x1 - x0) - 2), Math.max(2, Math.round(y1 - y0) - 2));
    this.zoomSlider.set(Math.log2(doc.view.zoom));
    this.zoomLabel.textContent = fmtZoom(doc.view.zoom);
  }
}

type HistChannel = 'l' | 'rgb' | 'r' | 'g' | 'b';

export class HistogramPanel implements PanelContent {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private stats: HTMLDivElement;
  private channel: HistChannel = 'l';
  private timer = 0;

  constructor(private app: App) {
    this.canvas = h('canvas', { class: 'hist-canvas' });
    this.stats = h('div', { class: 'hist-stats' });
    const ch = new Dropdown<HistChannel>(
      [
        { value: 'l', label: 'Luminosity' },
        { value: 'rgb', label: 'RGB' },
        { value: 'r', label: 'Red' },
        { value: 'g', label: 'Green' },
        { value: 'b', label: 'Blue' },
      ],
      'l',
      (v) => {
        this.channel = v;
        this.draw();
      },
      110,
    );
    this.el = h('div', { class: 'hist-panel panel-pad' }, h('div', { class: 'hist-head' }, h('span', { class: 'opt-label' }, 'Channel'), ch.el), this.canvas, this.stats);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    app.events.on('doc', () => this.drawSoon(0));
    app.onDoc('pixels', () => this.drawSoon(400));
  }

  shown() {
    this.draw();
  }

  private drawSoon(ms: number) {
    if (this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.draw();
    }, ms);
  }

  draw() {
    if (!panelVisible('histogram')) return;
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (!W || !H) return;
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = cssVar('--c-input') || '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    const doc = this.app.doc;
    if (!doc) {
      this.stats.textContent = '';
      return;
    }
    if (doc.compositor.isDirty) doc.compositor.render();
    // sample a reduced copy for speed
    const k = Math.min(1, 512 / Math.max(doc.width, doc.height));
    const sw = Math.max(1, Math.round(doc.width * k));
    const sh = Math.max(1, Math.round(doc.height * k));
    const s = createCanvas(sw, sh, true);
    s.ctx.imageSmoothingEnabled = k < 1;
    s.ctx.drawImage(doc.compositor.canvas, 0, 0, sw, sh);
    const hg = histogram(s.ctx.getImageData(0, 0, sw, sh));
    const series: [Uint32Array, string][] =
      this.channel === 'rgb'
        ? [
            [hg.r, 'rgba(255,80,80,0.7)'],
            [hg.g, 'rgba(80,230,120,0.7)'],
            [hg.b, 'rgba(90,150,255,0.7)'],
          ]
        : [[hg[this.channel], this.channel === 'l' ? cssVar('--c-text') || '#ddd' : this.channel === 'r' ? '#ff6060' : this.channel === 'g' ? '#60e080' : '#60a0ff']];
    // scale to the 99.5th percentile bin so one spike does not flatten the rest
    const all = series.flatMap(([a]) => [...a]).sort((x, y) => x - y);
    const peak = Math.max(1, all[Math.floor(all.length * 0.995)] || 1);
    ctx.globalCompositeOperation = this.channel === 'rgb' ? 'lighter' : 'source-over';
    for (const [a, col] of series) {
      ctx.fillStyle = col;
      for (let i = 0; i < 256; i++) {
        const x0 = Math.floor((i / 256) * c.width);
        const x1 = Math.floor(((i + 1) / 256) * c.width);
        const hh = Math.min(1, a[i] / peak) * (c.height - 2);
        ctx.fillRect(x0, c.height - hh, Math.max(1, x1 - x0), hh);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    const src = this.channel === 'rgb' ? hg.l : hg[this.channel];
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 256; i++) {
      sum += i * src[i];
      n += src[i];
    }
    const mean = n ? sum / n : 0;
    let vs = 0;
    for (let i = 0; i < 256; i++) vs += src[i] * (i - mean) * (i - mean);
    const sd = n ? Math.sqrt(vs / n) : 0;
    let acc = 0;
    let median = 0;
    for (let i = 0; i < 256; i++) {
      acc += src[i];
      if (acc >= n / 2) {
        median = i;
        break;
      }
    }
    this.stats.replaceChildren(
      h('span', {}, `Mean ${mean.toFixed(1)}`),
      h('span', {}, `Std dev ${sd.toFixed(1)}`),
      h('span', {}, `Median ${median}`),
      h('span', {}, k < 1 ? `Sampled ${sw}×${sh}` : `Pixels ${hg.count}`),
    );
  }
}
