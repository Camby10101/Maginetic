// The colour picker's wheel view (the maths is in core/colorwheel.ts): an RGB or RYB wheel beside a value strip, with
// the harmony's colours as linked dots on it and as swatches under it, or the normal-map wheel with the direction
// picked drawn as a line from the middle and read out under it. ColorPicker shows it in place of its square.
import { wheelPrefs, type WheelPrefs } from '../app/colorwheel';
import { hsvToRgb, parseHex, sameColor, toHex, type HSV, type RGB } from '../core/color';
import { harmonyColors, harmonyRGB, normalAt, normalFacing, normalPoint, wheelColor, wheelPixels, wheelPoint, type WheelLook, type WheelPoint } from '../core/colorwheel';
import { clamp } from '../core/geom';
import { cssVar, drag, h } from './dom';
import { iconButton } from './widgets';
import '../styles/colorwheel.css';

/** The picker whose colour the wheel view shows and edits. */
export interface WheelHost {
  rgb(): RGB;
  /** The colour as HSV, whose hue the picker keeps for greys. */
  hsv(): HSV;
  setHSV(c: HSV, final: boolean): void;
  setRGB(c: RGB, final: boolean): void;
  /**
   * Picks a harmony colour, for the background with Alt or the right button (the Color panel's foreground and
   * background). Without it a harmony colour becomes the picker's colour.
   */
  harmony?: (c: RGB, bg: boolean) => void;
  /** Add Harmony to Swatches. */
  addHarmony(colors: RGB[]): void;
}

type HS = { h: number; s: number };
/** A harmony colour's dot, where it was drawn (device pixels). */
type Dot = WheelPoint & { c: RGB };
const sameHS = (a: HS, b: HS) => Math.abs(a.h - b.h) < 1e-9 && Math.abs(a.s - b.s) < 1e-9;

/** A harmony colour's dot, in UI pixels: k outline, w light ring, c the colour. */
const DOT = ['..kkkkk..', '.kwwwwwk.', 'kwwcccwwk', 'kwcccccwk', 'kwcccccwk', 'kwcccccwk', 'kwwcccwwk', '.kwwwwwk.', '..kkkkk..'];
/** Room around the wheel, in UI pixels, for dots and the marker on its rim. */
const MARGIN = 5;

/** The disc of a wheel `size` device pixels across, with a one UI pixel outline around it. */
function discCanvas(size: number, look: WheelLook, u: number, line: RGB): HTMLCanvasElement {
  const full = size + 2 * u;
  const c = h('canvas');
  c.width = c.height = full;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(full, full);
  const px = wheelPixels(size, look);
  for (let y = 0; y < size; y++) img.data.set(px.subarray(y * size * 4, (y + 1) * size * 4), ((y + u) * full + u) * 4);
  const mid = full / 2;
  const reach = size / 2 + u;
  for (let y = 0; y < full; y++)
    for (let x = 0; x < full; x++) {
      const i = (y * full + x) * 4;
      if (img.data[i + 3] || Math.hypot(x + 0.5 - mid, y + 0.5 - mid) > reach) continue;
      img.data.set([line.r, line.g, line.b, 255], i);
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Fills the cells of a line between two points (device pixels) on a grid of u-pixel cells, `grow` cells thick around it. */
function cellLine(ctx: CanvasRenderingContext2D, a: WheelPoint, b: WheelPoint, u: number, grow: number) {
  let x0 = Math.floor(a.x / u);
  let y0 = Math.floor(a.y / u);
  const x1 = Math.floor(b.x / u);
  const y1 = Math.floor(b.y / u);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  const w = (2 * grow + 1) * u;
  for (let err = dx + dy; ; ) {
    ctx.fillRect((x0 - grow) * u, (y0 - grow) * u, w, w);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Lines between points in turn, round to the first again when there are three or more: an outlined pixel line. */
function links(ctx: CanvasRenderingContext2D, pts: WheelPoint[], u: number) {
  const pairs: [WheelPoint, WheelPoint][] = [];
  for (let i = 0; i + 1 < pts.length; i++) pairs.push([pts[i], pts[i + 1]]);
  if (pts.length > 2) pairs.push([pts[pts.length - 1], pts[0]]);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  for (const [a, b] of pairs) cellLine(ctx, a, b, u, 1);
  ctx.fillStyle = '#ffffff';
  for (const [a, b] of pairs) cellLine(ctx, a, b, u, 0);
}

function drawDot(ctx: CanvasRenderingContext2D, p: WheelPoint, u: number, c: RGB) {
  const n = DOT.length;
  const x0 = Math.round(p.x / u - n / 2) * u;
  const y0 = Math.round(p.y / u - n / 2) * u;
  const fill: Record<string, string> = { k: '#0b0b0f', w: '#ffffff', c: toHex(c) };
  DOT.forEach((row, y) => {
    for (let x = 0; x < n; x++) {
      const f = fill[row[x]];
      if (!f) continue;
      ctx.fillStyle = f;
      ctx.fillRect(x0 + x * u, y0 + y * u, u, u);
    }
  });
}

/** The picker's marker: a cross, as on the square. */
function cross(ctx: CanvasRenderingContext2D, p: WheelPoint, u: number) {
  const mx = Math.round(p.x);
  const my = Math.round(p.y);
  ctx.fillStyle = '#000';
  ctx.fillRect(mx - 5 * u, my - u, 11 * u, 3 * u);
  ctx.fillRect(mx - u, my - 5 * u, 3 * u, 11 * u);
  ctx.fillStyle = '#fff';
  ctx.fillRect(mx - 4 * u, my, 9 * u, u);
  ctx.fillRect(mx, my - 4 * u, u, 9 * u);
}

/** Sizes a canvas's pixels to its box on screen, in device pixels. */
function fitPixels(c: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const hh = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== hh) {
    c.width = w;
    c.height = hh;
  }
}

export class WheelView {
  /** The wheel, with the harmony's swatches or the normal's direction under it. */
  box: HTMLDivElement;
  /** The value strip, beside the box. */
  strip: HTMLCanvasElement;
  private wheel: HTMLCanvasElement;
  private under: HTMLDivElement;
  private underKey = '';
  /**
   * While the harmony's own colours are picked, it stays where it is: its base, and the hue and saturation of the colour
   * picked from it. Any other change of hue or saturation lets it follow the colour again.
   */
  private anchor: { base: HS; held: HS } | null = null;
  private picking = false;
  private disc: { key: string; canvas: HTMLCanvasElement } | null = null;
  /** The wheel's middle and radius on its canvas, and the size of a UI pixel, in device pixels. */
  private geo = { cx: 0, cy: 0, r: 1, u: 1 };
  /** Where the marker and the harmony's dots were drawn (device pixels), for clicks. */
  private marker: WheelPoint = { x: 0, y: 0 };
  private dots: Dot[] = [];

  constructor(private host: WheelHost, o: { width?: number; height: number }) {
    this.wheel = h('canvas', { class: 'cp-wheel', tabIndex: 0, 'aria-label': 'Color wheel' });
    this.under = h('div', { class: 'cp-under hidden' });
    this.box = h('div', { class: 'cp-wheelbox' }, this.wheel, this.under);
    if (o.width) this.box.style.width = `${o.width}px`;
    this.box.style.height = `${o.height}px`;
    this.strip = h('canvas', { class: 'cp-val', tabIndex: 0, 'aria-label': 'Brightness', dataset: { tip: 'Brightness' } });
    this.strip.style.height = `${o.height}px`;

    this.wheel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      // (and keeps the focus where it is: arrows and letters go on to the app)
      e.preventDefault();
      const dot = this.dotAt(e);
      if (dot) return this.pickHarmony(dot.c, e.button === 2 || e.altKey);
      if (e.button !== 0) return;
      this.pickAt(e, false);
      drag(e, (ev) => this.pickAt(ev, false), (ev) => this.pickAt(ev, true));
    });
    this.wheel.addEventListener('pointermove', (e) => {
      if (!e.buttons) this.wheel.classList.toggle('on-dot', !!this.dotAt(e));
    });
    this.wheel.addEventListener('contextmenu', (e) => e.preventDefault());
    this.wheel.addEventListener('keydown', (e) => this.wheelKey(e));

    this.strip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = this.strip.getBoundingClientRect();
      const upd = (ev: PointerEvent, final = false) => this.host.setHSV({ ...this.host.hsv(), v: clamp(1 - (ev.clientY - r.top) / r.height, 0, 1) }, final);
      upd(e);
      drag(e, (ev) => upd(ev), (ev) => upd(ev, true));
    });
    this.strip.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const c = this.host.hsv();
      this.host.setHSV({ ...c, v: clamp(Math.round(c.v * 100 + dir * (e.shiftKey ? 10 : 1)) / 100, 0, 1) }, true);
    });
    new ResizeObserver(() => this.draw()).observe(this.box);
  }

  /** The harmony's colours as RGB, each once (none when the wheel shows no harmony). */
  harmony(): RGB[] {
    const p = wheelPrefs();
    if (p.view !== 'wheel' || p.model === 'normal' || p.harmony === 'none') return [];
    const c = this.host.hsv();
    const b = this.base();
    return harmonyRGB(p.model, { h: b.h, s: b.s, v: c.v }, p.harmony);
  }

  /** The hue and saturation the harmony is built on: where it was anchored, or the colour shown. */
  private base(): HS {
    const c = this.host.hsv();
    if (this.anchor && !this.picking && !sameHS(c, this.anchor.held)) this.anchor = null;
    return this.anchor?.base ?? { h: c.h, s: c.s };
  }

  /**
   * The value the wheel is drawn and picked at: the colour's own, except for black, where a wheel of one value would be
   * all black with no hue to see. A click on it then picks a bright colour.
   */
  private value() {
    const v = this.host.hsv().v;
    return v > 0 ? v : 1;
  }

  /** The point of the wheel under the pointer, in radii (y down). */
  private pointOf(e: PointerEvent | MouseEvent): WheelPoint {
    const r = this.wheel.getBoundingClientRect();
    const k = this.wheel.width / (r.width || 1);
    const { cx, cy, r: rad } = this.geo;
    return { x: ((e.clientX - r.left) * k - cx) / rad, y: ((e.clientY - r.top) * k - cy) / rad };
  }

  /** The harmony dot under the pointer, if any. The one at the colour shown is left to drags, as the wheel is. */
  private dotAt(e: PointerEvent | MouseEvent) {
    const r = this.wheel.getBoundingClientRect();
    const k = this.wheel.width / (r.width || 1);
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    const u = this.geo.u;
    let best: Dot | null = null;
    let bestD = (5.5 * u) ** 2;
    for (const d of this.dots) {
      if (Math.hypot(d.x - this.marker.x, d.y - this.marker.y) <= 2 * u) continue;
      const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
      if (dd <= bestD) {
        best = d;
        bestD = dd;
      }
    }
    return best;
  }

  private pickAt(e: PointerEvent, final: boolean) {
    const q = this.pointOf(e);
    // the few pixels in the middle pick the middle exactly (a grey, or the flat normal), however small the wheel is
    const middle = Math.hypot(q.x, q.y) * this.geo.r <= 2 * this.geo.u;
    this.pickPoint(middle ? { x: 0, y: 0 } : q, final);
  }

  /** Picks the colour at a point of the wheel (in radii). */
  private pickPoint(q: WheelPoint, final: boolean) {
    const p = wheelPrefs();
    if (p.model === 'normal') {
      this.host.setRGB(normalAt(q, p.flipY, p.discrete), final);
      return;
    }
    const c = wheelColor(p.model, q, this.value(), p.discrete);
    // a grey keeps the hue it had, as on the square
    if (c.s === 0) c.h = this.host.hsv().h;
    this.host.setHSV(c, final);
  }

  /** Picks a harmony colour. When the picker then shows it, the harmony stays where it is. */
  private pickHarmony(c: RGB, bg: boolean) {
    const base = this.base();
    this.picking = true;
    try {
      if (this.host.harmony) this.host.harmony(c, bg);
      else this.host.setRGB(c, true);
    } finally {
      this.picking = false;
    }
    if (sameColor(this.host.rgb(), c)) {
      const now = this.host.hsv();
      this.anchor = { base, held: { h: now.h, s: now.s } };
    }
    this.draw();
  }

  /**
   * The arrow keys move the marker across the wheel (Shift: further). A discrete wheel moves on until the colour
   * changes, into the next cell.
   */
  private wheelKey(e: KeyboardEvent) {
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if ((!dx && !dy) || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const p = wheelPrefs();
    const from = p.model === 'normal' ? normalPoint(this.host.rgb(), p.flipY) : wheelPoint(p.model, this.host.hsv());
    const look: WheelLook = { model: p.model, value: this.value(), discrete: p.discrete, flipY: p.flipY };
    const now = this.host.rgb();
    const step = e.shiftKey ? 1 / 8 : 1 / 48;
    let q = from;
    for (let i = 1; i <= (p.discrete ? 48 : 1); i++) {
      q = { x: from.x + dx * step * i, y: from.y + dy * step * i };
      const d = Math.hypot(q.x, q.y);
      if (d > 1) q = { x: q.x / d, y: q.y / d };
      const c = p.model === 'normal' ? normalAt(q, p.flipY, true) : hsvToRgb(wheelColor(p.model, q, look.value, true));
      if (!p.discrete || !sameColor(c, now)) break;
    }
    this.pickPoint(q, true);
  }

  /** Lays out and draws the wheel and the value strip, while they are on screen. */
  draw() {
    if (!this.box.offsetParent) return;
    const p = wheelPrefs();
    this.fillUnder(p);
    // the wheel takes the room the box has, a square, above what is under it
    const room = this.box.clientHeight - (this.under.classList.contains('hidden') ? 0 : this.under.offsetHeight + 4);
    const d = Math.max(32, Math.floor(Math.min(this.box.clientWidth, room)));
    if (this.wheel.style.width !== `${d}px`) this.wheel.style.width = this.wheel.style.height = `${d}px`;
    fitPixels(this.wheel);
    this.drawWheel(p);
    if (p.model !== 'normal') this.drawStrip();
  }

  private drawWheel(p: WheelPrefs) {
    const ctx = this.wheel.getContext('2d')!;
    const n = Math.min(this.wheel.width, this.wheel.height);
    const u = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const size = Math.max(8, n - 2 * MARGIN * u);
    const off = Math.floor((n - size) / 2);
    const look: WheelLook = { model: p.model, value: p.model === 'normal' ? 1 : this.value(), discrete: p.discrete, flipY: p.flipY };
    const line = parseHex(cssVar('--c-line-dark')) ?? { r: 0, g: 0, b: 0 };
    const key = `${size}|${u}|${look.model}|${look.value}|${look.discrete}|${look.flipY}|${toHex(line)}`;
    if (this.disc?.key !== key) this.disc = { key, canvas: discCanvas(size, look, u, line) };
    ctx.clearRect(0, 0, this.wheel.width, this.wheel.height);
    ctx.drawImage(this.disc.canvas, off - u, off - u);
    const g = (this.geo = { cx: off + size / 2, cy: off + size / 2, r: size / 2, u });
    // the radius on screen (CSS pixels; the wheel is in the middle of its canvas), for tests that click on it
    this.wheel.dataset.radius = (g.r * (this.wheel.clientWidth / this.wheel.width)).toFixed(2);
    const at = (q: WheelPoint) => ({ x: g.cx + q.x * g.r, y: g.cy + q.y * g.r });
    const c = this.host.hsv();
    this.dots = [];
    if (p.model === 'normal') {
      this.marker = at(normalPoint(this.host.rgb(), p.flipY));
      // the direction: a line out from the middle to the marker
      links(ctx, [at({ x: 0, y: 0 }), this.marker], u);
    } else {
      const model = p.model;
      this.marker = at(wheelPoint(model, c));
      if (p.harmony !== 'none') {
        const b = this.base();
        const cols = harmonyColors(model, { h: b.h, s: b.s, v: c.v }, p.harmony);
        const pts = cols.map((x) => at(wheelPoint(model, x)));
        links(ctx, pts, u);
        pts.forEach((q, i) => {
          const rgb = hsvToRgb(cols[i]);
          drawDot(ctx, q, u, rgb);
          this.dots.push({ ...q, c: rgb });
        });
      }
    }
    cross(ctx, this.marker, u);
  }

  /** The value strip: the colour from full brightness at the top to black. */
  private drawStrip() {
    fitPixels(this.strip);
    const ctx = this.strip.getContext('2d')!;
    const W = this.strip.width;
    const H = this.strip.height;
    const c = this.host.hsv();
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, toHex(hsvToRgb({ ...c, v: 1 })));
    grad.addColorStop(1, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    const u = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const y = Math.round((1 - c.v) * (H - 1));
    ctx.fillStyle = '#000';
    ctx.fillRect(0, y - 2 * u, W, 5 * u);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, y - u, W, 3 * u);
    ctx.fillStyle = toHex(this.host.rgb());
    ctx.fillRect(u, y, W - 2 * u, u);
  }

  /** What goes under the wheel: the harmony's swatches and Add Harmony to Swatches, or which way the normal faces. */
  private fillUnder(p: WheelPrefs) {
    const rgb = this.host.rgb();
    let key = '';
    let make: () => HTMLElement[] = () => [];
    if (p.model === 'normal') {
      const f = normalFacing(rgb, p.flipY);
      const flat = f.tilt < 0.5;
      const angle = Math.round(f.angle) % 360;
      const tilt = Math.round(f.tilt);
      key = flat ? 'flat' : `${angle}|${tilt}`;
      make = () => [h('span', {}, flat ? 'Faces you' : `Angle ${angle}°`), h('span', {}, `Tilt ${tilt}°`)];
      this.under.dataset.tip = 'Which way the normal faces';
      this.under.dataset.tipSub = 'Angle around the wheel: 0° right, 90° up · Tilt: 0° facing you, 90° edge-on';
    } else if (p.harmony !== 'none') {
      const cols = this.harmony();
      key = `${cols.map(toHex).join()}|${toHex(rgb)}`;
      make = () => [
        ...cols.map((c) => {
          const hex = toHex(c).toUpperCase();
          const tipSub = this.host.harmony ? 'Click: foreground · Alt+click or right-click: background' : 'Click: use this color';
          const b = h('button', { class: `cp-hsw${sameColor(c, rgb) ? ' on' : ''}`, type: 'button', tabIndex: -1, 'aria-label': hex, dataset: { tip: hex, tipSub } });
          b.style.background = hex;
          b.addEventListener('click', (e) => this.pickHarmony(c, e.altKey));
          b.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            this.pickHarmony(c, true);
          });
          return b;
        }),
        iconButton('plus', 'Add Harmony to Swatches', () => this.host.addHarmony(this.harmony())),
      ];
      delete this.under.dataset.tip;
      delete this.under.dataset.tipSub;
    }
    key = `${p.model}|${key}`;
    if (key === this.underKey) return;
    this.underKey = key;
    this.under.replaceChildren(...make());
    this.under.classList.toggle('hidden', !this.under.childElementCount);
  }
}
