// Animation Preview panel: loops the animation, or the tag being drawn, at its real speed and a
// chosen zoom while you edit, and repeats the frame as a tile in Tile Preview.
import { playOrder } from '../../app/animation';
import { repeatOrder } from '../../core/playback';
import type { App } from '../../app/app';
import { saveSettings, settings } from '../../app/settings';
import { checkerPattern, createCanvas, type CanvasPair } from '../../core/canvas';
import type { Doc, Tag } from '../../core/doc';
import { panelVisible, type PanelContent } from '../dock';
import { cssVar, h } from '../dom';
import { icon } from '../icons';
import { Dropdown, type Choice } from '../widgets';

interface Cached {
  stamp: string;
  canvas: HTMLCanvasElement;
}

/** Frame renders are kept while a document holds at most this many pixels across its frames. */
const CACHE_PIXELS = 24_000_000;

const ZOOMS: Choice<number>[] = [
  { value: 0, label: 'Fit' },
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 3, label: '3×' },
  { value: 4, label: '4×' },
  { value: 6, label: '6×' },
  { value: 8, label: '8×' },
];

export class PreviewPanel implements PanelContent {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private label: HTMLSpanElement;
  private empty: HTMLDivElement;
  private playBtn: HTMLButtonElement;
  private rangeDd: Dropdown<string>;
  /** 'tag' (the current frame's tag), 'all', or a tag id. */
  private range = 'tag';
  private cache = new WeakMap<Doc, Map<string, Cached>>();
  private tileBuf: CanvasPair | null = null;
  /** Position in the play list of the next frame to show. */
  private pos = 0;
  /** The frame being edited without its reference layers, when it has any. */
  private current: HTMLCanvasElement | null = null;
  /** The frame on screen. */
  private showing = -1;
  private timer = 0;
  private redraw = 0;

  constructor(private app: App) {
    this.canvas = h('canvas', { class: 'pv-canvas' });
    this.label = h('span', { class: 'pv-frame' }, '–');
    this.playBtn = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1 });
    this.playBtn.addEventListener('click', () => this.setPlaying(!settings.preview.playing));
    this.rangeDd = new Dropdown<string>(
      this.rangeChoices(),
      'tag',
      (v) => {
        this.range = v;
        this.pos = 0;
        this.restart();
      },
      108,
    );
    this.rangeDd.el.dataset.tip = 'What the preview plays';
    this.rangeDd.el.dataset.tipSub = 'Current tag follows the frame you are drawing on.';
    const zoom = new Dropdown<number>(
      ZOOMS,
      ZOOMS.some((z) => z.value === settings.preview.zoom) ? settings.preview.zoom : 0,
      (v) => {
        settings.preview.zoom = v;
        saveSettings();
        this.repaint();
      },
      58,
    );
    zoom.el.dataset.tip = 'Preview zoom';
    this.empty = h('div', { class: 'panel-empty pv-empty' }, 'No document open');
    const view = h('div', { class: 'pv-view' }, this.canvas, this.empty);
    view.addEventListener('click', () => this.setPlaying(!settings.preview.playing));
    this.el = h('div', { class: 'pv-panel' }, view, h('div', { class: 'pv-bar' }, this.playBtn, this.rangeDd.el, zoom.el, this.label));
    this.renderPlay();
    new ResizeObserver(() => this.restart()).observe(this.canvas);
    app.events.on('doc', () => {
      this.pos = 0;
      this.syncRanges();
      this.renderPlay();
      this.restart();
    });
    app.onDoc('frames', () => {
      this.syncRanges();
      this.prune();
      this.renderPlay();
      this.restart();
    });
    app.onDoc('frame', () => {
      if (!this.playing()) this.repaintSoon(0);
    });
    app.onDoc('pixelRatio', () => this.repaintSoon(0));
    app.onDoc('pixels', () => {
      if (!this.playing() || this.showing === this.app.doc?.frameIndex) this.repaintSoon(40);
    });
    app.events.on('settings', () => this.repaintSoon(0));
  }

  shown() {
    this.syncRanges();
    this.restart();
  }

  private playing(): boolean {
    const d = this.app.doc;
    return settings.preview.playing && !!d && d.frames.length > 1;
  }

  private setPlaying(v: boolean) {
    settings.preview.playing = v;
    saveSettings();
    this.renderPlay();
    const d = this.app.doc;
    // start from the frame being edited
    if (v && d) this.pos = Math.max(0, this.playList(d).indexOf(d.frameIndex));
    this.restart();
  }

  private renderPlay() {
    const d = this.app.doc;
    // nothing to play without a document, or with a single frame
    const can = !!d && d.frames.length > 1;
    const p = settings.preview.playing && can;
    this.playBtn.replaceChildren(icon(p ? 'stop' : 'play'));
    this.playBtn.classList.toggle('on', p);
    this.playBtn.disabled = !can;
    this.playBtn.dataset.tip = !d ? 'Open a document to preview it' : !can ? 'Add frames to play an animation' : p ? 'Pause preview' : 'Play preview';
    this.empty.style.display = d ? 'none' : '';
  }

  private rangeChoices(): Choice<string>[] {
    const out: Choice<string>[] = [
      { value: 'tag', label: 'Current tag' },
      { value: 'all', label: 'All frames' },
    ];
    this.app.doc?.tags.forEach((t, k) => out.push({ value: t.id, label: t.name, swatch: t.color, sep: k === 0 }));
    return out;
  }

  private syncRanges() {
    const d = this.app.doc;
    if (this.range !== 'tag' && this.range !== 'all' && !d?.tags.some((t) => t.id === this.range)) this.range = 'tag';
    this.rangeDd.setChoices(this.rangeChoices());
    this.rangeDd.set(this.range);
  }

  /** The tag being played, or null for all frames. */
  private rangeTag(d: Doc): Tag | null {
    if (this.range === 'all') return null;
    if (this.range !== 'tag') {
      const t = d.tags.find((x) => x.id === this.range);
      if (t) return t;
    }
    return d.tagAt();
  }

  /** One pass of the frames played, in play order; for a tag that plays a set number of times, all of them. */
  private playList(d: Doc): number[] {
    const t = this.rangeTag(d);
    const from = t ? Math.max(0, t.from) : 0;
    const to = t ? Math.min(d.frames.length - 1, t.to) : d.frames.length - 1;
    const idx: number[] = [];
    for (let i = from; i <= to; i++) idx.push(i);
    return t?.repeat ? repeatOrder(idx, t.dir, t.repeat) : playOrder(idx, t?.dir ?? 'forward');
  }

  private restart() {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.tick();
  }

  private tick = () => {
    this.timer = 0;
    if (!panelVisible('preview') || !this.canvas.clientWidth) return;
    const d = this.app.doc;
    if (!d) return this.paint(null, -1);
    if (!this.playing()) return this.paint(d, d.frameIndex);
    const list = this.playList(d);
    if (this.pos >= list.length) this.pos = 0;
    const i = list[this.pos];
    const last = this.pos === list.length - 1;
    this.pos = (this.pos + 1) % list.length;
    this.paint(d, i);
    // a tag that plays a set number of times holds its last frame a moment before the preview starts it again
    const hold = last && (this.rangeTag(d)?.repeat ?? 0) > 0 ? 700 : 0;
    this.timer = window.setTimeout(this.tick, Math.max(16, d.frames[i]?.duration ?? 100) + hold);
  };

  private repaintSoon(ms: number) {
    if (this.redraw) return;
    this.redraw = window.setTimeout(() => {
      this.redraw = 0;
      this.repaint();
    }, ms);
  }

  /** Draws the frame on screen again, without moving the animation on. */
  private repaint() {
    if (!panelVisible('preview')) return;
    const d = this.app.doc;
    if (!d) return this.paint(null, -1);
    if (this.playing() && !this.timer) return this.restart();
    this.paint(d, this.playing() && this.showing >= 0 && this.showing < d.frames.length ? this.showing : d.frameIndex);
  }

  private prune() {
    const d = this.app.doc;
    const m = d && this.cache.get(d);
    if (!m) return;
    const ids = new Set(d.frames.map((f) => f.id));
    for (const k of m.keys()) if (!ids.has(k)) m.delete(k);
  }

  /** Frame i as an image: the live picture for the frame being edited, cached renders for the rest. */
  private frameImage(d: Doc, i: number): CanvasImageSource | null {
    if (i === d.frameIndex) {
      if (!d.layers.some((l) => l.reference && l.visible)) {
        if (d.compositor.isDirty) d.compositor.render();
        return d.compositor.canvas;
      }
      // reference layers (guides, a traced sketch) are left out, as in an export
      const c = this.current && this.current.width === d.width && this.current.height === d.height ? this.current : (this.current = createCanvas(d.width, d.height).canvas);
      const cx = c.getContext('2d')!;
      cx.clearRect(0, 0, c.width, c.height);
      cx.drawImage(d.renderFrame(i, undefined, true), 0, 0);
      return c;
    }
    const f = d.frames[i];
    if (!f) return null;
    let m = this.cache.get(d);
    if (!m) this.cache.set(d, (m = new Map()));
    const e = m.get(f.id);
    const sized = !!e && e.canvas.width === d.width && e.canvas.height === d.height;
    // other frames are not rendered in the middle of a stroke or a transform: show what we have
    if (d.live || this.app.tool.pressed) return e?.canvas ?? null;
    const stamp = d.frameStamp(f.id);
    if (e && sized && e.stamp === stamp) return e.canvas;
    const img = d.renderFrame(i);
    if (d.width * d.height * d.frames.length > CACHE_PIXELS) {
      m.delete(f.id);
      return img;
    }
    const c = e && sized ? e.canvas : createCanvas(d.width, d.height).canvas;
    const cx = c.getContext('2d')!;
    cx.clearRect(0, 0, c.width, c.height);
    cx.drawImage(img, 0, 0);
    m.set(f.id, { stamp, canvas: c });
    return c;
  }

  private paint(d: Doc | null, i: number) {
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = Math.round(c.clientWidth * dpr);
    const H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cssVar('--c-bg0') || '#111';
    ctx.fillRect(0, 0, W, H);
    this.showing = i;
    if (!d || i < 0) {
      this.label.textContent = '';
      delete this.label.dataset.tip;
      return;
    }
    const src = this.frameImage(d, i) ?? this.frameImage(d, d.frameIndex)!;
    const tiled = !!d.view.tilePreview;
    // Tile Preview fits two tiles across, so the seams around the middle copy show
    const span = tiled ? 2 : 1;
    // each pixel stretched by the document's pixel ratio, as on the canvas
    const rw = d.pixelRatio.w;
    const rh = d.pixelRatio.h;
    const fit = Math.min((W - 8 * dpr) / (d.width * rw * span), (H - 8 * dpr) / (d.height * rh * span));
    const z = settings.preview.zoom;
    // whole device pixels per image pixel keep pixel art crisp
    const s = z > 0 ? Math.max(1, Math.round(z * dpr)) : fit >= 1 ? Math.floor(fit) : fit;
    const dw = Math.max(1, Math.round(d.width * s * rw));
    const dh = Math.max(1, Math.round(d.height * s * rh));
    const ox = Math.round((W - dw) / 2);
    const oy = Math.round((H - dh) / 2);
    const checker = (cx: CanvasRenderingContext2D) =>
      checkerPattern(cx, Math.max(4, Math.round(4 * dpr)), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    if (tiled) {
      if (!this.tileBuf || this.tileBuf.canvas.width !== dw || this.tileBuf.canvas.height !== dh) this.tileBuf = createCanvas(dw, dh);
      const t = this.tileBuf.ctx;
      t.clearRect(0, 0, dw, dh);
      t.fillStyle = checker(t);
      t.fillRect(0, 0, dw, dh);
      t.imageSmoothingEnabled = s < 1;
      t.imageSmoothingQuality = 'high';
      t.drawImage(src, 0, 0, dw, dh);
      const pat = ctx.createPattern(this.tileBuf.canvas, 'repeat');
      if (pat) {
        pat.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, W, H);
      }
    } else {
      ctx.fillStyle = checker(ctx);
      ctx.fillRect(ox, oy, dw, dh);
      ctx.imageSmoothingEnabled = s < 1;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, ox, oy, dw, dh);
    }
    const t = this.playing() ? this.rangeTag(d) : null;
    // the tag name gives way before the frame count does
    const count = t ? `${i - t.from + 1}/${t.to - t.from + 1}` : `${i + 1}/${d.frames.length}`;
    this.label.replaceChildren(...(t ? [h('span', { class: 'pv-tag' }, t.name)] : []), h('span', { class: 'pv-count' }, count));
    this.label.dataset.tip = t ? `${t.name}, frame ${count}` : `Frame ${count}`;
  }
}
