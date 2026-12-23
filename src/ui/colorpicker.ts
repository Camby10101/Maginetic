// HSV colour picker: saturation/value square, hue strip, hex and channel fields.
import { hsvToRgb, parseHex, rgbToHsv, toHex, type HSV, type RGB } from '../core/color';
import { clamp } from '../core/geom';
import { Dialog } from './dialog';
import { drag, h } from './dom';
import { NumberField } from './widgets';

export class ColorPicker {
  el: HTMLDivElement;
  private sv: HTMLCanvasElement;
  private hue: HTMLCanvasElement;
  private hsv: HSV;
  private rgb: RGB;
  private hex: HTMLInputElement;
  private fields: Record<string, NumberField> = {};
  private newSwatch: HTMLDivElement | null = null;

  constructor(
    initial: RGB,
    private onChange: (c: RGB, final: boolean) => void,
    o: { size?: number; height?: number; fluid?: boolean; compact?: boolean; compare?: boolean } = {},
  ) {
    const size = o.size ?? 180;
    const height = o.height ?? Math.round(size * 0.8);
    this.rgb = { ...initial };
    this.hsv = rgbToHsv(initial);
    this.sv = h('canvas', { class: 'cp-sv' });
    this.hue = h('canvas', { class: 'cp-hue' });
    if (!o.fluid) this.sv.style.width = `${size}px`;
    this.sv.style.height = `${height}px`;
    this.hue.style.height = `${height}px`;
    // room for #rrggbbaa, so a pasted code with alpha still reads (the alpha is left out)
    this.hex = h('input', { class: 'input cp-hex', spellcheck: false, maxLength: 9 });
    this.hex.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.hex.blur();
    });
    this.hex.addEventListener('change', () => {
      const c = parseHex(this.hex.value);
      if (c) this.setRGB(c, true);
      else this.hex.value = toHex(this.rgb).slice(1);
    });
    this.hex.addEventListener('focus', () => this.hex.select());

    const field = (key: string, label: string, max: number) => {
      const f = new NumberField({
        min: 0,
        max,
        value: 0,
        width: 40,
        onChange: (v) => this.fromField(key, v),
      });
      this.fields[key] = f;
      return h('label', { class: 'cp-field' }, h('span', {}, label), f.el);
    };
    const channels = h(
      'div',
      { class: 'cp-fields' },
      field('h', 'H', 360),
      field('s', 'S', 100),
      field('v', 'B', 100),
      field('r', 'R', 255),
      field('g', 'G', 255),
      field('b', 'B', 255),
    );
    let compare: HTMLElement | null = null;
    if (o.compare) {
      this.newSwatch = h('div', { class: 'cp-new' });
      const old = h('div', { class: 'cp-old', dataset: { tip: 'Original color (click to restore)' } });
      old.style.background = toHex(initial);
      old.addEventListener('click', () => this.setRGB(initial, true));
      compare = h('div', { class: 'cp-compare' }, this.newSwatch, old);
    }
    const side = h('div', { class: 'cp-side' }, compare, h('label', { class: 'cp-field cp-hexrow' }, h('span', {}, '#'), this.hex), o.compact ? null : channels);
    this.el = h('div', { class: `color-picker${o.compact ? ' compact' : ''}` }, this.sv, this.hue, side);

    this.sv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = this.sv.getBoundingClientRect();
      const upd = (ev: PointerEvent, final = false) => {
        this.hsv.s = clamp((ev.clientX - r.left) / r.width, 0, 1);
        this.hsv.v = clamp(1 - (ev.clientY - r.top) / r.height, 0, 1);
        this.fromHSV(final);
      };
      upd(e);
      drag(e, (ev) => upd(ev), (ev) => upd(ev, true));
    });
    this.hue.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = this.hue.getBoundingClientRect();
      const upd = (ev: PointerEvent, final = false) => {
        this.hsv.h = clamp((ev.clientY - r.top) / r.height, 0, 1) * 360;
        this.fromHSV(final);
      };
      upd(e);
      drag(e, (ev) => upd(ev), (ev) => upd(ev, true));
    });
    new ResizeObserver(() => this.draw()).observe(this.sv);
    this.syncFields();
  }

  get value(): RGB {
    return { ...this.rgb };
  }

  /** Updates the picker from outside (no change event). */
  set(c: RGB) {
    if (c.r === this.rgb.r && c.g === this.rgb.g && c.b === this.rgb.b) return;
    this.rgb = { ...c };
    const hsv = rgbToHsv(c);
    // keep the hue when the colour is gray, so the square doesn't jump to red
    if (hsv.s === 0 || hsv.v === 0) hsv.h = this.hsv.h;
    this.hsv = hsv;
    this.syncFields();
    this.draw();
  }

  private setRGB(c: RGB, final: boolean) {
    this.set(c);
    this.onChange(this.value, final);
  }

  private fromHSV(final: boolean) {
    this.rgb = hsvToRgb(this.hsv);
    this.syncFields();
    this.draw();
    this.onChange(this.value, final);
  }

  private fromField(key: string, v: number) {
    if (key === 'h' || key === 's' || key === 'v') {
      if (key === 'h') this.hsv.h = v;
      else this.hsv[key] = v / 100;
      this.fromHSV(true);
    } else {
      this.setRGB({ ...this.rgb, [key]: v } as RGB, true);
    }
  }

  private syncFields() {
    this.hex.value = toHex(this.rgb).slice(1);
    const f = this.fields;
    f.h?.set(Math.round(this.hsv.h) % 360);
    f.s?.set(Math.round(this.hsv.s * 100));
    f.v?.set(Math.round(this.hsv.v * 100));
    f.r?.set(this.rgb.r);
    f.g?.set(this.rgb.g);
    f.b?.set(this.rgb.b);
    if (this.newSwatch) this.newSwatch.style.background = toHex(this.rgb);
  }

  draw() {
    const dpr = window.devicePixelRatio || 1;
    for (const c of [this.sv, this.hue]) {
      const w = Math.round(c.clientWidth * dpr);
      const hh = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== hh) {
        c.width = Math.max(1, w);
        c.height = Math.max(1, hh);
      }
    }
    const ctx = this.sv.getContext('2d')!;
    const W = this.sv.width;
    const H = this.sv.height;
    const base = hsvToRgb({ h: this.hsv.h, s: 1, v: 1 });
    ctx.fillStyle = toHex(base);
    ctx.fillRect(0, 0, W, H);
    const gx = ctx.createLinearGradient(0, 0, W, 0);
    gx.addColorStop(0, '#fff');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, W, H);
    const gy = ctx.createLinearGradient(0, 0, 0, H);
    gy.addColorStop(0, 'rgba(0,0,0,0)');
    gy.addColorStop(1, '#000');
    ctx.fillStyle = gy;
    ctx.fillRect(0, 0, W, H);
    // pixel-style marker
    const mx = Math.round(this.hsv.s * (W - 1));
    const my = Math.round((1 - this.hsv.v) * (H - 1));
    const u = Math.max(1, Math.round(dpr));
    ctx.fillStyle = '#000';
    ctx.fillRect(mx - 5 * u, my - u, 11 * u, 3 * u);
    ctx.fillRect(mx - u, my - 5 * u, 3 * u, 11 * u);
    ctx.fillStyle = '#fff';
    ctx.fillRect(mx - 4 * u, my, 9 * u, u);
    ctx.fillRect(mx, my - 4 * u, u, 9 * u);

    const hc = this.hue.getContext('2d')!;
    const HW = this.hue.width;
    const HH = this.hue.height;
    const g = hc.createLinearGradient(0, 0, 0, HH);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, toHex(hsvToRgb({ h: i * 60, s: 1, v: 1 })));
    hc.fillStyle = g;
    hc.fillRect(0, 0, HW, HH);
    const hy = Math.round((this.hsv.h / 360) * (HH - 1));
    hc.fillStyle = '#000';
    hc.fillRect(0, hy - 2 * u, HW, 5 * u);
    hc.fillStyle = '#fff';
    hc.fillRect(0, hy - u, HW, 3 * u);
    hc.fillStyle = toHex(hsvToRgb({ h: this.hsv.h, s: 1, v: 1 }));
    hc.fillRect(u, hy, HW - 2 * u, u);
  }
}

/** Opens a colour picker dialog. Resolves to the chosen colour, or null if cancelled. */
export async function pickColor(initial: RGB, title = 'Color Picker', live?: (c: RGB) => void): Promise<RGB | null> {
  let current = { ...initial };
  const dlg = new Dialog<'ok'>(title, { icon: 'color', className: 'color-dialog' });
  const picker = new ColorPicker(initial, (c) => {
    current = c;
    live?.(c);
  }, { size: 240, compare: true });
  dlg.add(picker.el);
  dlg.button('Cancel', null);
  dlg.button('OK', 'ok', { primary: true });
  const r = await dlg.open();
  if (r !== 'ok') {
    live?.(initial);
    return null;
  }
  return current;
}
