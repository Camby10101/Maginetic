// Adjustment dialogs, used both for destructive Image › Adjustments and for adjustment layers.
// Includes the Levels, Curves and Gradient Map editors.
import { app } from '../../app/app';
import { ADJ_DEFS, adjustCanvas, autoLevels, curveLUT, getParam, histogram, newSpec, setParam, type GradientStop, type LevelsChannel } from '../../core/adjust';
import { createCanvas } from '../../core/canvas';
import { parseHex, toHex } from '../../core/color';
import type { Doc } from '../../core/doc';
import { rafThrottle } from '../../core/events';
import { clamp } from '../../core/geom';
import { placeAbove } from '../../core/groups';
import { AdjustmentLayer, createMask, type AdjustmentSpec, type AdjustmentType } from '../../core/layer';
import { RegionEdit } from '../../core/ops';
import { pickColor } from '../colorpicker';
import { Dialog } from '../dialog';
import { cssVar, drag, h } from '../dom';
import { toast } from '../feedback';
import { allFramesBox, commitNow, commitScoped } from './filter';
import { checkbox, Dropdown, NumberField, sliderField } from '../widgets';

type Hist = ReturnType<typeof histogram>;
type Params = Record<string, any>;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Histogram of the visible image (downsampled), optionally with one layer hidden. */
function compositeHistogram(doc: Doc, hide?: AdjustmentLayer): { hist: Hist; img: ImageData } {
  const was = hide?.visible;
  if (hide) {
    hide.visible = false;
    doc.compositor.invalidate(null);
  }
  doc.compositor.render();
  const k = Math.min(1, 640 / Math.max(doc.width, doc.height));
  const w = Math.max(1, Math.round(doc.width * k));
  const hh = Math.max(1, Math.round(doc.height * k));
  const c = createCanvas(w, hh, true);
  c.ctx.imageSmoothingEnabled = k < 1;
  c.ctx.drawImage(doc.compositor.canvas, 0, 0, w, hh);
  if (hide) {
    hide.visible = was!;
    doc.compositor.invalidate(null);
  }
  const img = c.ctx.getImageData(0, 0, w, hh);
  return { hist: histogram(img), img };
}

function canvasHistogram(src: HTMLCanvasElement): { hist: Hist; img: ImageData } {
  const k = Math.min(1, 640 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k));
  const hh = Math.max(1, Math.round(src.height * k));
  const c = createCanvas(w, hh, true);
  c.ctx.imageSmoothingEnabled = k < 1;
  c.ctx.drawImage(src, 0, 0, w, hh);
  const img = c.ctx.getImageData(0, 0, w, hh);
  return { hist: histogram(img), img };
}

function drawHistogram(ctx: CanvasRenderingContext2D, data: Uint32Array, W: number, H: number, color: string) {
  const sorted = [...data].sort((a, b) => a - b);
  const peak = Math.max(1, sorted[Math.floor(255 * 0.995)]);
  ctx.fillStyle = color;
  for (let i = 0; i < 256; i++) {
    const x0 = Math.floor((i / 256) * W);
    const x1 = Math.floor(((i + 1) / 256) * W);
    const hh = Math.min(1, data[i] / peak) * H;
    ctx.fillRect(x0, H - hh, Math.max(1, x1 - x0), hh);
  }
}

const CHANNELS = [
  { value: 'rgb', label: 'RGB' },
  { value: 'r', label: 'Red' },
  { value: 'g', label: 'Green' },
  { value: 'b', label: 'Blue' },
];

const chanColor = (c: string) => (c === 'r' ? '#ff5d5d' : c === 'g' ? '#5ee08c' : c === 'b' ? '#5aa9ff' : '');

// ---------- Levels ----------

class LevelsEditor {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private inTrack: HTMLDivElement;
  private outTrack: HTMLDivElement;
  private fields: NumberField[] = [];
  private channel: Dropdown<string>;

  constructor(private p: Params, private src: { hist: Hist; img: ImageData }, private onChange: () => void) {
    this.channel = new Dropdown<string>(CHANNELS, p.channel ?? 'rgb', (v) => {
      p.channel = v;
      this.render();
    }, 100);
    const auto = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Stretch each channel to the full range' } }, 'Auto');
    auto.addEventListener('click', () => {
      const a = autoLevels(this.src.img, true);
      for (const k of ['rgb', 'r', 'g', 'b']) p[k] = a[k];
      this.render();
      this.onChange();
    });
    this.canvas = h('canvas', { class: 'lv-hist' });
    this.inTrack = h('div', { class: 'lv-track in' });
    this.outTrack = h('div', { class: 'lv-track out' });
    const mk = (i: number, min: number, max: number, step = 1) => {
      const f = new NumberField({
        min,
        max,
        step,
        value: 0,
        width: 46,
        onChange: (v) => {
          const ch = this.cur();
          ch[i] = v;
          this.fix(ch, i);
          this.render();
          this.onChange();
        },
      });
      this.fields[i] = f;
      return f.el;
    };
    this.el = h(
      'div',
      { class: 'levels-editor' },
      h('div', { class: 'lv-row' }, h('span', { class: 'opt-label' }, 'Channel'), this.channel.el, h('span', { class: 'grow' }), auto),
      h('div', { class: 'lv-label' }, 'Input levels'),
      this.canvas,
      this.inTrack,
      h('div', { class: 'lv-fields' }, mk(0, 0, 253), mk(1, 0.1, 9.99, 0.01), mk(2, 2, 255)),
      h('div', { class: 'lv-label' }, 'Output levels'),
      this.outTrack,
      h('div', { class: 'lv-fields two' }, mk(3, 0, 255), mk(4, 0, 255)),
    );
    this.handle(this.inTrack, 'black', 0);
    this.handle(this.inTrack, 'gray', 1);
    this.handle(this.inTrack, 'white', 2);
    this.handle(this.outTrack, 'black', 3);
    this.handle(this.outTrack, 'white', 4);
    requestAnimationFrame(() => this.render());
  }

  private cur(): LevelsChannel {
    return this.p[this.p.channel ?? 'rgb'];
  }

  /** Keeps black < white and recomputes nothing else. */
  private fix(ch: LevelsChannel, changed: number) {
    if (changed === 0) ch[0] = Math.min(ch[0], ch[2] - 2);
    if (changed === 2) ch[2] = Math.max(ch[2], ch[0] + 2);
    ch[1] = clamp(ch[1], 0.1, 9.99);
  }

  private handle(track: HTMLDivElement, kind: string, index: number) {
    const el = h('div', { class: `lv-handle ${kind}` });
    el.dataset.index = String(index);
    track.appendChild(el);
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = track.getBoundingClientRect();
      drag(e, (ev) => {
        const t = clamp((ev.clientX - r.left) / r.width, 0, 1);
        const ch = this.cur();
        if (index === 1) {
          // midtone handle: position between black and white maps to gamma
          const a = ch[0] / 255;
          const b = ch[2] / 255;
          const m = clamp((t - a) / Math.max(0.01, b - a), 0.01, 0.99);
          ch[1] = Math.round(clamp(Math.log(m) / Math.log(0.5), 0.1, 9.99) * 100) / 100;
        } else {
          ch[index] = Math.round(t * 255);
          this.fix(ch, index);
        }
        this.render();
        this.onChange();
      });
    });
  }

  render() {
    const ch = this.cur();
    const key = this.p.channel ?? 'rgb';
    this.channel.set(key);
    ch.forEach((v, i) => this.fields[i]?.set(v));
    const pos = (v: number) => `${(v / 255) * 100}%`;
    const hs = this.el.querySelectorAll<HTMLElement>('.lv-handle');
    hs.forEach((el) => {
      const i = Number(el.dataset.index);
      if (i === 1) {
        const m = Math.pow(0.5, ch[1]);
        el.style.left = pos(ch[0] + (ch[2] - ch[0]) * m);
      } else el.style.left = pos(ch[i]);
    });
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = c.clientWidth || 256;
    const H = c.clientHeight || 90;
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = cssVar('--c-input') || '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    const data = key === 'rgb' ? this.src.hist.l : this.src.hist[key as 'r' | 'g' | 'b'];
    drawHistogram(ctx, data, c.width, c.height, chanColor(key) || cssVar('--c-text') || '#ddd');
  }
}

// ---------- Curves ----------

class CurvesEditor {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private channel: Dropdown<string>;
  private inField: NumberField;
  private outField: NumberField;
  private selected = -1;
  private hover: [number, number] | null = null;
  static SIZE = 256;

  constructor(private p: Params, private src: { hist: Hist; img: ImageData }, private onChange: () => void) {
    this.channel = new Dropdown<string>(CHANNELS, p.channel ?? 'rgb', (v) => {
      p.channel = v;
      this.selected = -1;
      this.draw();
    }, 100);
    // the selected point's values, typed (sums work too); with none selected they follow the pointer
    this.inField = new NumberField({ min: 0, max: 255, value: 0, width: 46, onChange: (v) => this.movePoint(v, null) });
    this.outField = new NumberField({ min: 0, max: 255, value: 0, width: 46, onChange: (v) => this.movePoint(null, v) });
    this.inField.el.dataset.tip = 'Input level of the selected point';
    this.outField.el.dataset.tip = 'Output level of the selected point';
    // greyed out until a point is picked (so the dialog doesn't start in them either)
    this.inField.el.disabled = this.outField.el.disabled = true;
    const reset = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Reset this channel' } }, 'Reset Channel');
    reset.addEventListener('click', () => {
      p[this.key] = [[0, 0], [255, 255]];
      this.selected = -1;
      this.draw();
      this.onChange();
    });
    this.canvas = h('canvas', { class: 'cv-canvas' });
    this.el = h(
      'div',
      { class: 'curves-editor' },
      h('div', { class: 'lv-row' }, h('span', { class: 'opt-label' }, 'Channel'), this.channel.el, h('span', { class: 'grow' }), reset),
      this.canvas,
      h('div', { class: 'cv-foot' }, h('span', { class: 'opt-label' }, 'Input'), this.inField.el, h('span', { class: 'opt-label' }, 'Output'), this.outField.el),
      h('div', { class: 'form-hint' }, 'Click to add a point · drag a point off the graph to remove it'),
    );
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    // the pointer shows in the fields only while no point is selected, so it never undoes what is being typed
    this.canvas.addEventListener('pointermove', (e) => {
      const [x, y] = this.toVal(e);
      this.hover = [x, y];
      if (this.selected < 0) this.updateReadout();
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      if (this.selected < 0) this.updateReadout();
    });
    requestAnimationFrame(() => this.draw());
  }

  private get key(): string {
    return this.p.channel ?? 'rgb';
  }

  private get pts(): [number, number][] {
    return this.p[this.key];
  }

  private toVal(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [Math.round(clamp(((e.clientX - r.left) / r.width) * 255, 0, 255)), Math.round(clamp((1 - (e.clientY - r.top) / r.height) * 255, 0, 255))];
  }

  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const pts = this.pts;
    const sx = r.width / 255;
    const sy = r.height / 255;
    let idx = -1;
    let best = 8;
    pts.forEach(([x, y], i) => {
      const d = Math.hypot(r.left + x * sx - e.clientX, r.bottom - y * sy - e.clientY);
      if (d < best) {
        best = d;
        idx = i;
      }
    });
    if (idx < 0) {
      const [x, y] = this.toVal(e);
      if (pts.some((p) => p[0] === x)) return;
      pts.push([x, y]);
      pts.sort((a, b) => a[0] - b[0]);
      idx = pts.findIndex((p) => p[0] === x);
      this.onChange();
    }
    this.selected = idx;
    this.draw();
    const point = pts[idx];
    let removed = false;
    drag(e, (ev) => {
      if (removed) return;
      const list = this.pts;
      const i = list.indexOf(point);
      if (i < 0) return;
      const out = ev.clientX < r.left - 24 || ev.clientX > r.right + 24 || ev.clientY < r.top - 24 || ev.clientY > r.bottom + 24;
      if (out && list.length > 2) {
        list.splice(i, 1);
        removed = true;
        this.selected = -1;
        this.draw();
        this.onChange();
        return;
      }
      const [x, y] = this.toVal(ev);
      const lo = i > 0 ? list[i - 1][0] + 1 : 0;
      const hi = i < list.length - 1 ? list[i + 1][0] - 1 : 255;
      point[0] = clamp(x, lo, hi);
      point[1] = y;
      this.hover = [point[0], point[1]];
      this.updateReadout();
      this.draw();
      this.onChange();
    });
  }

  private updateReadout() {
    const sel = this.selected >= 0 ? this.pts[this.selected] : undefined;
    const p = sel ?? this.hover;
    for (const [f, v] of [[this.inField, p?.[0]], [this.outField, p?.[1]]] as const) {
      // a field whose point is gone is left first, so that leaving it doesn't write a number back in
      if (!sel && document.activeElement === f.el) f.el.blur();
      f.el.disabled = !sel;
      if (v === undefined) f.el.value = '';
      else f.set(v);
    }
  }

  /** Moves the selected point to typed values (its input stays between its neighbours'). */
  private movePoint(x: number | null, y: number | null) {
    const list = this.pts;
    const i = this.selected;
    const point = list[i];
    if (!point) return;
    if (x !== null) point[0] = clamp(Math.round(x), i > 0 ? list[i - 1][0] + 1 : 0, i < list.length - 1 ? list[i + 1][0] - 1 : 255);
    if (y !== null) point[1] = clamp(Math.round(y), 0, 255);
    this.draw();
    this.onChange();
  }

  draw() {
    this.channel.set(this.key);
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = Math.round((c.clientWidth || CurvesEditor.SIZE) * dpr);
    const H = Math.round((c.clientHeight || CurvesEditor.SIZE) * dpr);
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = cssVar('--c-input') || '#000';
    ctx.fillRect(0, 0, W, H);
    const hdata = this.key === 'rgb' ? this.src.hist.l : this.src.hist[this.key as 'r' | 'g' | 'b'];
    ctx.globalAlpha = 0.28;
    drawHistogram(ctx, hdata, W, H, chanColor(this.key) || cssVar('--c-text-dim') || '#888');
    ctx.globalAlpha = 1;
    // grid
    ctx.fillStyle = cssVar('--c-line') || '#222';
    ctx.globalAlpha = 0.9;
    for (let i = 1; i < 4; i++) {
      ctx.fillRect(Math.round((i * W) / 4), 0, 1, H);
      ctx.fillRect(0, Math.round((i * H) / 4), W, 1);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = cssVar('--c-text-off') || '#555';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(W, 0);
    ctx.stroke();
    // other channels' curves, faint
    if (this.key === 'rgb') {
      for (const k of ['r', 'g', 'b']) {
        const pts = this.p[k] as [number, number][];
        if (pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 255 && pts[1][1] === 255) continue;
        this.curve(ctx, pts, W, H, chanColor(k), 0.5);
      }
    }
    this.curve(ctx, this.pts, W, H, chanColor(this.key) || cssVar('--c-accent') || '#ffb23f', 1);
    const s = Math.max(1, Math.round(dpr));
    this.pts.forEach(([x, y], i) => {
      const px = Math.round((x / 255) * (W - 1));
      const py = Math.round((1 - y / 255) * (H - 1));
      ctx.fillStyle = '#000';
      ctx.fillRect(px - 4 * s, py - 4 * s, 9 * s, 9 * s);
      ctx.fillStyle = i === this.selected ? cssVar('--c-accent') || '#ffb23f' : '#fff';
      ctx.fillRect(px - 3 * s, py - 3 * s, 7 * s, 7 * s);
      if (i !== this.selected) {
        ctx.fillStyle = '#000';
        ctx.fillRect(px - 2 * s, py - 2 * s, 5 * s, 5 * s);
      }
    });
    this.updateReadout();
  }

  private curve(ctx: CanvasRenderingContext2D, pts: [number, number][], W: number, H: number, color: string, alpha: number) {
    const lut = curveLUT(pts);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, Math.round(devicePixelRatio || 1)) * 1.5;
    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * (W - 1);
      const y = (1 - lut[i]) * (H - 1);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

// ---------- Gradient map ----------

const GRADIENT_PRESETS: { label: string; stops: () => GradientStop[] }[] = [
  { label: 'Foreground to Background', stops: () => [{ pos: 0, color: toHex(app.fg) }, { pos: 1, color: toHex(app.bg) }] },
  { label: 'Black to White', stops: () => [{ pos: 0, color: '#000000' }, { pos: 1, color: '#ffffff' }] },
  { label: 'Sepia', stops: () => [{ pos: 0, color: '#1d1208' }, { pos: 0.55, color: '#9c7148' }, { pos: 1, color: '#fff2d8' }] },
  { label: 'Duotone Blue', stops: () => [{ pos: 0, color: '#0b1d4a' }, { pos: 1, color: '#9fe6ff' }] },
  { label: 'Sunset', stops: () => [{ pos: 0, color: '#1a0933' }, { pos: 0.4, color: '#b3245a' }, { pos: 0.75, color: '#ff8a3d' }, { pos: 1, color: '#ffe9a3' }] },
  { label: 'Game Boy (4 shades)', stops: () => [{ pos: 0, color: '#0f380f' }, { pos: 0.33, color: '#0f380f' }, { pos: 0.34, color: '#306230' }, { pos: 0.66, color: '#306230' }, { pos: 0.67, color: '#8bac0f' }, { pos: 0.9, color: '#8bac0f' }, { pos: 0.91, color: '#9bbc0f' }, { pos: 1, color: '#9bbc0f' }] },
];

class GradientEditor {
  el: HTMLDivElement;
  private bar: HTMLDivElement;
  private stopsBox: HTMLDivElement;
  private selected = 0;
  private colorBtn: HTMLButtonElement;
  private posField: NumberField;

  constructor(private p: Params, private key: string, private onChange: () => void) {
    this.bar = h('div', { class: 'gm-bar' });
    this.stopsBox = h('div', { class: 'gm-stops', dataset: { tip: 'Click to add a color stop', tipSub: 'Drag a stop down to remove it' } });
    this.colorBtn = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: 'Stop color' } });
    this.colorBtn.addEventListener('click', () => void this.editColor());
    this.posField = new NumberField({
      min: 0,
      max: 100,
      value: 0,
      width: 46,
      onChange: (v) => {
        const s = this.stops[this.selected];
        if (!s) return;
        s.pos = v / 100;
        this.render();
        this.onChange();
      },
    });
    const presets = new Dropdown<number>(GRADIENT_PRESETS.map((g, i) => ({ value: i, label: g.label })), -1, (i) => {
      this.p[this.key] = GRADIENT_PRESETS[i].stops();
      this.selected = 0;
      this.render();
      this.onChange();
    }, 190);
    presets.el.querySelector('.dd-label')!.textContent = 'Presets…';
    this.stopsBox.addEventListener('pointerdown', (e) => {
      if (e.target !== this.stopsBox || e.button !== 0) return;
      const r = this.stopsBox.getBoundingClientRect();
      const pos = clamp((e.clientX - r.left) / r.width, 0, 1);
      this.stops.push({ pos, color: this.colorAt(pos) });
      this.selected = this.stops.length - 1;
      this.render();
      this.onChange();
    });
    this.el = h(
      'div',
      { class: 'gradient-editor' },
      h('div', { class: 'lv-row' }, h('span', { class: 'opt-label' }, 'Gradient'), presets.el),
      this.bar,
      this.stopsBox,
      h('div', { class: 'lv-row' }, h('span', { class: 'opt-label' }, 'Stop'), this.colorBtn, h('span', { class: 'opt-label' }, 'Location'), this.posField.el, h('span', { class: 'unit' }, '%')),
    );
    this.render();
  }

  private get stops(): GradientStop[] {
    return this.p[this.key];
  }

  private colorAt(pos: number): string {
    const s = [...this.stops].sort((a, b) => a.pos - b.pos);
    if (!s.length) return '#808080';
    if (pos <= s[0].pos) return s[0].color;
    if (pos >= s[s.length - 1].pos) return s[s.length - 1].color;
    for (let i = 0; i < s.length - 1; i++) {
      if (pos >= s[i].pos && pos <= s[i + 1].pos) {
        const f = (pos - s[i].pos) / Math.max(1e-6, s[i + 1].pos - s[i].pos);
        const a = parseHex(s[i].color)!;
        const b = parseHex(s[i + 1].color)!;
        return toHex({ r: a.r + (b.r - a.r) * f, g: a.g + (b.g - a.g) * f, b: a.b + (b.b - a.b) * f });
      }
    }
    return s[0].color;
  }

  private async editColor() {
    const s = this.stops[this.selected];
    if (!s) return;
    const before = s.color;
    const c = await pickColor(parseHex(s.color) ?? { r: 0, g: 0, b: 0 }, 'Stop Color', (live) => {
      s.color = toHex(live);
      this.render();
      this.onChange();
    });
    s.color = c ? toHex(c) : before;
    this.render();
    this.onChange();
  }

  render() {
    const s = [...this.stops].sort((a, b) => a.pos - b.pos);
    this.bar.style.background = `linear-gradient(to right, ${s.map((x) => `${x.color} ${(x.pos * 100).toFixed(2)}%`).join(', ')})`;
    const els = this.stops.map((st, i) => {
      const el = h('div', { class: `gm-stop${i === this.selected ? ' on' : ''}` }, h('span', { style: { background: st.color } }));
      el.style.left = `${st.pos * 100}%`;
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.selected = i;
        this.render();
        const r = this.stopsBox.getBoundingClientRect();
        let removed = false;
        drag(e, (ev) => {
          if (removed) return;
          if (ev.clientY > r.bottom + 28 && this.stops.length > 2) {
            this.stops.splice(this.stops.indexOf(st), 1);
            removed = true;
            this.selected = 0;
            this.render();
            this.onChange();
            return;
          }
          st.pos = Math.round(clamp((ev.clientX - r.left) / r.width, 0, 1) * 1000) / 1000;
          this.render();
          this.onChange();
        });
      });
      el.addEventListener('dblclick', () => void this.editColor());
      return el;
    });
    this.stopsBox.replaceChildren(...els);
    const cur = this.stops[this.selected];
    this.colorBtn.style.background = cur?.color ?? 'transparent';
    this.posField.set(Math.round((cur?.pos ?? 0) * 100));
  }
}

// ---------- the dialog ----------

interface DialogHooks {
  /** Apply the current params as a preview (or remove the preview when `on` is false). */
  preview(on: boolean): void;
  hist: () => { hist: Hist; img: ImageData };
  /** More controls for the footer (the "All frames" checkbox). */
  extra?: HTMLElement | null;
}

function paramsEqual(a: Params, b: Params) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Shows the controls of an adjustment; resolves true when OK was pressed. `p` is edited in place. */
async function adjDialog(type: AdjustmentType, p: Params, hooks: DialogHooks, title?: string): Promise<boolean> {
  const def = ADJ_DEFS[type];
  const initial = clone(p);
  let previewOn = true;
  const update = rafThrottle(() => hooks.preview(previewOn));
  const dlg = new Dialog<boolean>(title ?? def.label, { icon: type === 'curves' ? 'curves' : type === 'levels' ? 'levels' : 'adjust', className: `adj-dialog adj-${type}`, dim: false });
  let histCache: { hist: Hist; img: ImageData } | null = null;
  const hist = () => (histCache ??= hooks.hist());
  const body = h('div', { class: 'adj-body' });
  const build = () => {
    const rows: HTMLElement[] = [];
    for (const c of def.controls) {
      switch (c.type) {
        case 'heading':
          rows.push(h('div', { class: 'form-section' }, c.label));
          break;
        case 'slider': {
          const f = sliderField(c.label, { min: c.min, max: c.max, step: c.step ?? 1, value: getParam(p, c.key), unit: c.unit, onInput: (v) => {
            setParam(p, c.key, v);
            update();
          } });
          rows.push(f.el);
          if (c.gradient === 'hue') f.el.appendChild(h('div', { class: 'hue-strip' }));
          break;
        }
        case 'check':
          rows.push(h('div', { class: 'form-row' }, h('label', {}, ''), checkbox(c.label, !!getParam(p, c.key), (v) => {
            setParam(p, c.key, v);
            update();
          }).el));
          break;
        case 'color': {
          const b = h('button', { class: 'swatch-btn', type: 'button' });
          b.style.background = getParam(p, c.key);
          b.addEventListener('click', async () => {
            const before = getParam(p, c.key);
            const res = await pickColor(parseHex(before) ?? { r: 128, g: 128, b: 128 }, c.label, (live) => {
              setParam(p, c.key, toHex(live));
              b.style.background = toHex(live);
              update();
            });
            setParam(p, c.key, res ? toHex(res) : before);
            b.style.background = getParam(p, c.key);
            update();
          });
          rows.push(h('div', { class: 'form-row' }, h('label', {}, c.label), b));
          break;
        }
        case 'levels':
          rows.push(new LevelsEditor(p, hist(), update).el);
          break;
        case 'curves':
          rows.push(new CurvesEditor(p, hist(), update).el);
          break;
        case 'gradient':
          rows.push(new GradientEditor(p, c.key, update).el);
          break;
      }
    }
    body.replaceChildren(...rows);
  };
  build();
  dlg.add(body);
  const prev = checkbox('Preview', true, (v) => {
    previewOn = v;
    hooks.preview(v);
  });
  dlg.footLeft.append(prev.el);
  if (hooks.extra) dlg.footLeft.append(hooks.extra);
  dlg.button('Reset', null, {
    left: true,
    onClick: () => {
      const d = def.defaults();
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, d);
      build();
      update();
      return false;
    },
  });
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  hooks.preview(true);
  const ok = (await dlg.open()) === true;
  // a preview queued by the last change must not come back after OK or Cancel
  update.cancel();
  if (!ok) {
    for (const k of Object.keys(p)) delete p[k];
    Object.assign(p, initial);
  }
  return ok;
}

/** Image › Adjustments: applies an adjustment to the active layer (or mask), limited to the selection. */
export async function adjustDestructive(type: AdjustmentType) {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  let edit: RegionEdit;
  try {
    edit = new RegionEdit(doc);
  } catch (err) {
    toast((err as Error).message);
    return;
  }
  const def = ADJ_DEFS[type];
  const spec: AdjustmentSpec = newSpec(type);
  if (!def.controls.length) {
    commitNow(edit, def.label, 'adjust', (src) => adjustCanvas(src, spec));
    return;
  }
  const defaults = clone(spec.params);
  const ok = await adjDialog(type, spec.params, {
    preview: (on) => (on ? edit.preview((src) => adjustCanvas(src, spec)) : edit.cancel()),
    hist: () => canvasHistogram(edit.sourcePixels()),
    extra: allFramesBox(edit),
  });
  if (ok && !paramsEqual(spec.params, defaults)) commitScoped(edit, def.label, type === 'curves' ? 'curves' : type === 'levels' ? 'levels' : 'adjust', (src) => adjustCanvas(src, spec));
  else edit.cancel();
}

/** Applies a fixed adjustment straight away (Auto Tone, Desaturate...). */
export function adjustNow(label: string, spec: AdjustmentSpec | ((src: HTMLCanvasElement) => AdjustmentSpec)) {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  try {
    const edit = new RegionEdit(doc);
    // worked out once, from this frame, so every frame gets the same change (no flicker)
    const s = typeof spec === 'function' ? spec(edit.sourcePixels()) : spec;
    commitNow(edit, label, 'adjust', (src) => adjustCanvas(src, s));
  } catch (err) {
    toast((err as Error).message);
  }
}

/** Auto Tone / Auto Contrast for adjustNow. */
export function autoLevelsSpec(perChannel: boolean) {
  return (src: HTMLCanvasElement): AdjustmentSpec => ({ type: 'levels', params: autoLevels(canvasHistogram(src).img, perChannel) });
}

function uniqueName(doc: Doc, base: string) {
  let n = 1;
  const names = new Set(doc.layers.map((l) => l.name));
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Layer › New Adjustment Layer. */
export async function newAdjustmentLayer(type: AdjustmentType) {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const def = ADJ_DEFS[type];
  const layer = new AdjustmentLayer(uniqueName(doc, def.label.replace(/[^\w &/-]/g, '').trim()), newSpec(type));
  const mask = createMask(doc.width, doc.height, !doc.selection.active);
  if (doc.selection.active) mask.ctx.drawImage(doc.selection.canvas, 0, 0);
  layer.mask = mask;
  const hist = compositeHistogram(doc);
  // just above the active layer, as a new layer goes (into an open group, inside a clipping mask)
  const place = placeAbove(doc.layers, doc.active);
  layer.parent = place.parent;
  layer.clip = place.clip;
  const at = place.index;
  let ok = true;
  if (def.controls.length) {
    doc.layers.splice(at, 0, layer);
    doc.structureChanged();
    ok = await adjDialog(type, layer.adj.params, {
      preview: (on) => {
        layer.visible = on;
        layer.touch();
        doc.markPixels(null);
      },
      hist: () => hist,
    }, `New ${def.label} Layer`);
    layer.visible = true;
    doc.layers.splice(doc.layers.indexOf(layer), 1);
    doc.structureChanged();
  }
  if (!ok) return;
  doc.addLayer(layer, at, `New ${def.label} Layer`);
  doc.editMask = true;
  doc.events.emit('active', undefined);
}

/** Opens the settings of an existing adjustment layer. */
export async function editAdjustmentLayer(layer: AdjustmentLayer) {
  const doc = app.doc;
  if (!doc || !doc.layers.includes(layer)) return;
  app.finishTool();
  const def = ADJ_DEFS[layer.adj.type];
  if (!def.controls.length) {
    toast(`${def.label} has no settings.`);
    return;
  }
  const before = clone(layer.adj.params);
  const wasVisible = layer.visible;
  const refresh = () => {
    layer.touch();
    doc.markPixels(null);
  };
  const ok = await adjDialog(layer.adj.type, layer.adj.params, {
    preview: (on) => {
      layer.visible = on && wasVisible;
      refresh();
    },
    hist: () => compositeHistogram(doc, layer),
  }, `${def.label} — ${layer.name}`);
  layer.visible = wasVisible;
  refresh();
  if (!ok || paramsEqual(before, layer.adj.params)) return;
  const after = clone(layer.adj.params);
  doc.record(
    `Edit ${def.label}`,
    () => {
      layer.adj.params = clone(before);
      refresh();
    },
    () => {
      layer.adj.params = clone(after);
      refresh();
    },
    0,
    'adjust',
  );
}
