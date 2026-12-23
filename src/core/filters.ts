// Destructive filters for the Filter menu. GPU filters use canvas/SVG filters; the rest work on
// ImageData. Each filter maps a source canvas (with `pad` pixels of context) to a new one.
import { createCanvas } from './canvas';
import { parseHex, type RGB } from './color';
import { medianCut, paletteById, PRESET_GROUP_STARTS, PRESET_PALETTES, quantize, toRGBs, type Dither } from './palette';
import type { RegionInfo } from './ops';
import { shadeFromLight, type ShadeForm } from './autoshade';
import { smoothJaggies } from './jaggies';
import { normalMap } from './normalmap';
import { drawOutline } from './outline';
import { rotateNearest, rotSprite } from './pixelscale';
import { RampLookup, type Ramp } from './ramp';
import { sharpenFilter, svgFilter } from './svgfilters';

export type FilterControl = (
  | { type: 'slider'; key: string; label: string; min: number; max: number; step?: number; unit?: string; log?: boolean }
  | { type: 'check'; key: string; label: string }
  | { type: 'color'; key: string; label: string }
  | { type: 'select'; key: string; label: string; options: { value: string; label: string; sep?: boolean }[]; width?: number }
  | { type: 'seed'; key: string; label: string }
) & {
  /** Hides the control while it has no effect, e.g. a strength that only applies to one mode, or on a mask. */
  show?: (p: Record<string, any>, on: { mask: boolean }) => boolean;
  /** Tooltip for the control's row. */
  tip?: string;
};

export interface FilterEnv extends RegionInfo {
  fg: RGB;
  bg: RGB;
  swatches: string[];
  /** The ramps of the palette in the Swatches panel, darkest colour first (look colours up with RampLookup). */
  ramps: Ramp[];
  /** Every visible layer flattened, for the same area as the source and padded the same way (dialogs only). */
  visible?: () => HTMLCanvasElement;
  /** Shows a note in the dialog, such as colors the filter had to leave alone. */
  report?: (note: string) => void;
}

export interface FilterDef {
  id: string;
  label: string;
  group: string;
  /** Menu shortcut. */
  key?: string;
  /** No controls: the filter runs straight away. */
  defaults?: () => Record<string, any>;
  controls?: FilterControl[];
  pad?: (p: Record<string, any>) => number;
  /** CPU heavy: previews are debounced. */
  slow?: boolean;
  /** Puts down only palette colours: a feathered selection is cut at 50%, so no in-between colours appear. */
  crisp?: boolean;
  /** Refused on layer masks with this message: the filter works with colors a mask doesn't have. */
  noMask?: string;
  /** A line of help at the top of the dialog. */
  hint?: string;
  /** The 'output' parameter can be 'layer': only the pixels the filter changes go on a new layer above, named so. */
  output?: { layerName: string };
  run: (src: HTMLCanvasElement, p: Record<string, any>, env: FilterEnv) => HTMLCanvasElement;
}

// ---------- helpers ----------

function same(src: HTMLCanvasElement) {
  return createCanvas(src.width, src.height);
}

function withFilter(src: HTMLCanvasElement, filter: string): HTMLCanvasElement {
  const c = same(src);
  c.ctx.filter = filter;
  c.ctx.drawImage(src, 0, 0);
  c.ctx.filter = 'none';
  return c.canvas;
}

function getData(src: HTMLCanvasElement): ImageData {
  return src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, src.width, src.height);
}

function fromData(img: ImageData): HTMLCanvasElement {
  const c = createCanvas(img.width, img.height);
  c.ctx.putImageData(img, 0, 0);
  return c.canvas;
}

/** Averages the source with a transformed copy of itself, doubling the offset each pass. */
function accumulate(src: HTMLCanvasElement, passes: number, transform: (ctx: CanvasRenderingContext2D, k: number) => void): HTMLCanvasElement {
  let cur = same(src);
  cur.ctx.drawImage(src, 0, 0);
  for (let i = 0; i < passes; i++) {
    const next = same(src);
    next.ctx.drawImage(cur.canvas, 0, 0);
    next.ctx.globalAlpha = 0.5;
    next.ctx.save();
    transform(next.ctx, Math.pow(2, i));
    next.ctx.drawImage(cur.canvas, 0, 0);
    next.ctx.restore();
    cur = next;
  }
  return cur.canvas;
}

/** Premultiplied bilinear sample with edge clamping. */
function sampler(img: ImageData) {
  const { width: w, height: h, data: d } = img;
  return (x: number, y: number, out: number[]) => {
    x = Math.min(w - 1, Math.max(0, x));
    y = Math.min(h - 1, Math.max(0, y));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    let r = 0, g = 0, b = 0, a = 0;
    const add = (xx: number, yy: number, wt: number) => {
      const i = (yy * w + xx) * 4;
      const al = d[i + 3] * wt;
      r += d[i] * al;
      g += d[i + 1] * al;
      b += d[i + 2] * al;
      a += al;
    };
    add(x0, y0, (1 - fx) * (1 - fy));
    add(x1, y0, fx * (1 - fy));
    add(x0, y1, (1 - fx) * fy);
    add(x1, y1, fx * fy);
    if (a > 0) {
      out[0] = r / a;
      out[1] = g / a;
      out[2] = b / a;
    } else out[0] = out[1] = out[2] = 0;
    out[3] = a;
  };
}

/** Inverse-maps every pixel through `map` (dest -> source coords, relative to the region centre). */
function distort(src: HTMLCanvasElement, pad: number, map: (dx: number, dy: number, R: number) => [number, number]): HTMLCanvasElement {
  const img = getData(src);
  const out = new ImageData(img.width, img.height);
  const sample = sampler(img);
  const w = img.width;
  const h = img.height;
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w - 2 * pad, h - 2 * pad) / 2;
  const px = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = map(x + 0.5 - cx, y + 0.5 - cy, R);
      sample(sx + cx - 0.5, sy + cy - 0.5, px);
      const i = (y * w + x) * 4;
      out.data[i] = px[0];
      out.data[i + 1] = px[1];
      out.data[i + 2] = px[2];
      out.data[i + 3] = px[3];
    }
  }
  return fromData(out);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgbOf(v: string | RGB): RGB {
  return typeof v === 'string' ? parseHex(v) ?? { r: 0, g: 0, b: 0 } : v;
}

/** Colour choice used by several pixel-art filters. */
function pickColor(choice: string, custom: string, env: FilterEnv): RGB {
  if (choice === 'fg') return env.fg;
  if (choice === 'bg') return env.bg;
  if (choice === 'black') return { r: 0, g: 0, b: 0 };
  return rgbOf(custom);
}

const COLOR_CHOICES = [
  { value: 'fg', label: 'Foreground color' },
  { value: 'bg', label: 'Background color' },
  { value: 'black', label: 'Black' },
  { value: 'custom', label: 'Custom' },
];

/** The Outline filter's colors: the usual ones, then colors taken from the ramps of the art next to the outline. */
const OUTLINE_COLORS = [
  ...COLOR_CHOICES,
  { value: 'ramp', label: 'Colored (darkest of the ramp)', sep: true },
  { value: 'selout', label: 'Selective (sel-out)' },
];

/** The Outline filter's width, corners and position, which only a new outline has. */
const newOutline = (p: Record<string, any>, on: { mask: boolean }) => on.mask || !p.recolor;

// ---------- median ----------

function median(img: ImageData, r: number): ImageData {
  const { width: w, height: h, data: d } = img;
  const out = new ImageData(w, h);
  const o = out.data;
  const size = 2 * r + 1;
  const half = Math.floor((size * size) / 2);
  const hist = [new Uint16Array(256), new Uint16Array(256), new Uint16Array(256), new Uint16Array(256)];
  for (let y = 0; y < h; y++) {
    for (const hh of hist) hh.fill(0);
    const med = [0, 0, 0, 0];
    const below = [0, 0, 0, 0];
    const addPx = (xx: number, sign: number) => {
      const cx = Math.min(w - 1, Math.max(0, xx));
      for (let dy = -r; dy <= r; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        const i = (yy * w + cx) * 4;
        for (let c = 0; c < 4; c++) {
          const v = d[i + c];
          hist[c][v] += sign;
          if (v < med[c]) below[c] += sign;
        }
      }
    };
    for (let dx = -r; dx <= r; dx++) addPx(dx, 1);
    for (let x = 0; x < w; x++) {
      if (x > 0) {
        addPx(x - r - 1, -1);
        addPx(x + r, 1);
      }
      for (let c = 0; c < 4; c++) {
        const hc = hist[c];
        let m = med[c];
        let lt = below[c];
        // move the median pointer until `lt` (values below m) brackets the middle element
        while (lt > half && m > 0) {
          m--;
          lt -= hc[m];
        }
        while (lt + hc[m] <= half && m < 255) {
          lt += hc[m];
          m++;
        }
        med[c] = m;
        below[c] = lt;
        o[(y * w + x) * 4 + c] = m;
      }
    }
  }
  return out;
}

// ---------- 3x3 convolutions ----------

function convolve3(img: ImageData, k: number[], bias: number, gray: boolean): ImageData {
  const { width: w, height: h, data: d } = img;
  const out = new ImageData(w, h);
  const o = out.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      let n = 0;
      for (let j = -1; j <= 1; j++) {
        const yy = Math.min(h - 1, Math.max(0, y + j));
        for (let i = -1; i <= 1; i++, n++) {
          const xx = Math.min(w - 1, Math.max(0, x + i));
          const p = (yy * w + xx) * 4;
          const kv = k[n];
          r += d[p] * kv;
          g += d[p + 1] * kv;
          b += d[p + 2] * kv;
        }
      }
      const q = (y * w + x) * 4;
      if (gray) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b + bias;
        o[q] = o[q + 1] = o[q + 2] = l;
      } else {
        o[q] = r + bias;
        o[q + 1] = g + bias;
        o[q + 2] = b + bias;
      }
      o[q + 3] = d[q + 3];
    }
  }
  return out;
}

// ---------- pixel helpers (pure, so they can be tested without a canvas) ----------

/**
 * Darkens (amount < 0) or lightens (amount > 0) toward the edges, in an ellipse that fits the
 * w×h area inside `pad`. Midpoint moves where the falloff starts; feather is how soft it is.
 */
export function vignetteData(d: Uint8ClampedArray, w: number, h: number, p: { amount: number; midpoint: number; feather: number }, pad = 0) {
  const a = Math.min(1, Math.abs(p.amount) / 100);
  if (!a) return;
  const rx = Math.max(0.5, (w - 2 * pad) / 2);
  const ry = Math.max(0.5, (h - 2 * pad) / 2);
  // distance 1 is the middle of an edge, about 1.41 a corner: by default the falloff runs from
  // halfway out to the corners, so the corners end up darkest
  const e0 = 0.15 + (0.7 * p.midpoint) / 100;
  const e1 = e0 + 0.1 + (1.62 * p.feather) / 100;
  const lighten = p.amount > 0;
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5 - h / 2) / ry;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / rx;
      let t = (Math.sqrt(dx * dx + dy * dy) - e0) / (e1 - e0);
      if (t <= 0) continue;
      t = t >= 1 ? 1 : t * t * (3 - 2 * t);
      const k = t * a;
      const i = (y * w + x) * 4;
      if (lighten) {
        d[i] += (255 - d[i]) * k;
        d[i + 1] += (255 - d[i + 1]) * k;
        d[i + 2] += (255 - d[i + 2]) * k;
      } else {
        d[i] *= 1 - k;
        d[i + 1] *= 1 - k;
        d[i + 2] *= 1 - k;
      }
    }
  }
}

/**
 * Swaps every visible pixel within `tolerance` (per channel, 0 = exact) of `from` for `to`,
 * keeping its alpha; `to` null clears them. Returns how many pixels changed.
 */
export function replaceColorData(d: Uint8ClampedArray, from: RGB, to: RGB | null, tolerance: number): number {
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    if (Math.abs(d[i] - from.r) > tolerance || Math.abs(d[i + 1] - from.g) > tolerance || Math.abs(d[i + 2] - from.b) > tolerance) continue;
    if (to) {
      d[i] = to.r;
      d[i + 1] = to.g;
      d[i + 2] = to.b;
    } else d[i + 3] = 0;
    n++;
  }
  return n;
}

// ---------- definitions ----------

export const FILTERS: FilterDef[] = [
  // Blur
  {
    id: 'gaussian-blur',
    label: 'Gaussian Blur',
    group: 'Blur',
    defaults: () => ({ radius: 4 }),
    controls: [{ type: 'slider', key: 'radius', label: 'Radius', min: 0.1, max: 250, step: 0.1, unit: 'px', log: true }],
    pad: (p) => Math.ceil(p.radius * 3),
    run: (src, p) => withFilter(src, `blur(${p.radius}px)`),
  },
  {
    id: 'motion-blur',
    label: 'Motion Blur',
    group: 'Blur',
    defaults: () => ({ angle: 0, distance: 20 }),
    controls: [
      { type: 'slider', key: 'angle', label: 'Angle', min: -180, max: 180, unit: '°' },
      { type: 'slider', key: 'distance', label: 'Distance', min: 1, max: 500, unit: 'px', log: true },
    ],
    pad: (p) => Math.ceil(p.distance),
    run: (src, p) => {
      const passes = Math.max(1, Math.ceil(Math.log2(Math.max(2, p.distance))));
      const step = p.distance / Math.pow(2, passes);
      const t = (p.angle * Math.PI) / 180;
      const ux = Math.cos(t) * step;
      const uy = -Math.sin(t) * step;
      const out = accumulate(src, passes, (ctx, k) => ctx.translate(ux * k, uy * k));
      // centre the smear on the original position
      const c = same(src);
      c.ctx.drawImage(out, (-ux * (Math.pow(2, passes) - 1)) / 2, (-uy * (Math.pow(2, passes) - 1)) / 2);
      return c.canvas;
    },
  },
  {
    id: 'radial-blur',
    label: 'Radial Blur',
    group: 'Blur',
    defaults: () => ({ amount: 10, method: 'spin' }),
    controls: [
      { type: 'slider', key: 'amount', label: 'Amount', min: 1, max: 100 },
      { type: 'select', key: 'method', label: 'Method', options: [{ value: 'spin', label: 'Spin' }, { value: 'zoom', label: 'Zoom' }] },
    ],
    run: (src, p) => {
      const cx = src.width / 2;
      const cy = src.height / 2;
      const passes = 6;
      if (p.method === 'spin') {
        const total = ((p.amount / 100) * Math.PI) / 4;
        const step = total / Math.pow(2, passes);
        const out = accumulate(src, passes, (ctx, k) => {
          ctx.translate(cx, cy);
          ctx.rotate(step * k);
          ctx.translate(-cx, -cy);
        });
        const c = same(src);
        c.ctx.translate(cx, cy);
        c.ctx.rotate((-step * (Math.pow(2, passes) - 1)) / 2);
        c.ctx.translate(-cx, -cy);
        c.ctx.drawImage(out, 0, 0);
        return c.canvas;
      }
      const total = (p.amount / 100) * 0.5;
      const step = total / Math.pow(2, passes);
      return accumulate(src, passes, (ctx, k) => {
        const s = 1 + step * k;
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.translate(-cx, -cy);
      });
    },
  },
  // Sharpen
  {
    id: 'sharpen',
    label: 'Sharpen',
    group: 'Sharpen',
    pad: () => 3,
    run: (src) => withFilter(src, sharpenFilter(0.7, 0.8)),
  },
  {
    id: 'unsharp-mask',
    label: 'Unsharp Mask',
    group: 'Sharpen',
    defaults: () => ({ amount: 80, radius: 1.5, threshold: 0 }),
    controls: [
      { type: 'slider', key: 'amount', label: 'Amount', min: 1, max: 500, unit: '%' },
      { type: 'slider', key: 'radius', label: 'Radius', min: 0.1, max: 100, step: 0.1, unit: 'px', log: true },
      { type: 'slider', key: 'threshold', label: 'Threshold', min: 0, max: 255, unit: 'levels' },
    ],
    pad: (p) => Math.ceil(p.radius * 3),
    run: (src, p) => {
      const sharp = withFilter(src, sharpenFilter(p.radius, p.amount / 100));
      if (!p.threshold) return sharp;
      // only keep sharpening where the detail exceeds the threshold
      const a = getData(src);
      const b = getData(sharp);
      const blur = getData(withFilter(src, `blur(${p.radius}px)`));
      for (let i = 0; i < a.data.length; i += 4) {
        const diff = Math.abs(a.data[i] - blur.data[i]) + Math.abs(a.data[i + 1] - blur.data[i + 1]) + Math.abs(a.data[i + 2] - blur.data[i + 2]);
        if (diff / 3 < p.threshold) {
          b.data[i] = a.data[i];
          b.data[i + 1] = a.data[i + 1];
          b.data[i + 2] = a.data[i + 2];
        }
      }
      return fromData(b);
    },
  },
  // Noise
  {
    id: 'add-noise',
    label: 'Add Noise',
    group: 'Noise',
    slow: true,
    defaults: () => ({ amount: 12, distribution: 'gaussian', mono: false, seed: 1 }),
    controls: [
      { type: 'slider', key: 'amount', label: 'Amount', min: 0.1, max: 400, step: 0.1, unit: '%' },
      { type: 'select', key: 'distribution', label: 'Distribution', options: [{ value: 'uniform', label: 'Uniform' }, { value: 'gaussian', label: 'Gaussian' }] },
      { type: 'check', key: 'mono', label: 'Monochromatic' },
      { type: 'seed', key: 'seed', label: 'Seed' },
    ],
    run: (src, p) => {
      const img = getData(src);
      const d = img.data;
      const rnd = mulberry32(p.seed * 7919 + 13);
      const amt = (p.amount / 100) * 255;
      const gauss = () => {
        const u = Math.max(1e-9, rnd());
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()) * 0.5;
      };
      const noise = p.distribution === 'gaussian' ? gauss : () => rnd() - 0.5;
      for (let i = 0; i < d.length; i += 4) {
        if (p.mono) {
          const n = noise() * amt;
          d[i] += n;
          d[i + 1] += n;
          d[i + 2] += n;
        } else {
          d[i] += noise() * amt;
          d[i + 1] += noise() * amt;
          d[i + 2] += noise() * amt;
        }
      }
      return fromData(img);
    },
  },
  {
    id: 'median',
    label: 'Median',
    group: 'Noise',
    slow: true,
    defaults: () => ({ radius: 2 }),
    controls: [{ type: 'slider', key: 'radius', label: 'Radius', min: 1, max: 20, unit: 'px' }],
    pad: (p) => p.radius,
    run: (src, p) => fromData(median(getData(src), Math.round(p.radius))),
  },
  {
    id: 'despeckle',
    label: 'Despeckle',
    group: 'Noise',
    pad: () => 1,
    run: (src) => fromData(median(getData(src), 1)),
  },
  // Pixelate
  {
    id: 'mosaic',
    label: 'Mosaic',
    group: 'Pixelate',
    defaults: () => ({ cell: 8 }),
    controls: [{ type: 'slider', key: 'cell', label: 'Cell size', min: 2, max: 200, unit: 'px' }],
    run: (src, p, env) => {
      const img = getData(src);
      const { width: w, height: h, data: d } = img;
      const s = Math.max(1, Math.round(p.cell));
      // cells line up with the document grid
      const x0 = -(((env.x % s) + s) % s);
      const y0 = -(((env.y % s) + s) % s);
      for (let cy = y0; cy < h; cy += s) {
        for (let cx = x0; cx < w; cx += s) {
          const xa = Math.max(0, cx), xb = Math.min(w, cx + s);
          const ya = Math.max(0, cy), yb = Math.min(h, cy + s);
          let r = 0, g = 0, b = 0, a = 0, n = 0;
          for (let y = ya; y < yb; y++)
            for (let x = xa; x < xb; x++) {
              const i = (y * w + x) * 4;
              const al = d[i + 3];
              r += d[i] * al;
              g += d[i + 1] * al;
              b += d[i + 2] * al;
              a += al;
              n++;
            }
          const R = a ? r / a : 0, G = a ? g / a : 0, B = a ? b / a : 0, A = n ? a / n : 0;
          for (let y = ya; y < yb; y++)
            for (let x = xa; x < xb; x++) {
              const i = (y * w + x) * 4;
              d[i] = R;
              d[i + 1] = G;
              d[i + 2] = B;
              d[i + 3] = A;
            }
        }
      }
      return fromData(img);
    },
  },
  // Stylize
  {
    id: 'emboss',
    label: 'Emboss',
    group: 'Stylize',
    slow: true,
    defaults: () => ({ angle: 135, amount: 100 }),
    controls: [
      { type: 'slider', key: 'angle', label: 'Angle', min: -180, max: 180, unit: '°' },
      { type: 'slider', key: 'amount', label: 'Amount', min: 1, max: 500, unit: '%' },
    ],
    pad: () => 1,
    run: (src, p) => {
      const t = (p.angle * Math.PI) / 180;
      const dx = Math.round(Math.cos(t));
      const dy = Math.round(-Math.sin(t));
      const k = new Array(9).fill(0);
      const a = p.amount / 100;
      k[(1 + dy) * 3 + (1 + dx)] = a;
      k[(1 - dy) * 3 + (1 - dx)] = -a;
      return fromData(convolve3(getData(src), k, 128, true));
    },
  },
  {
    id: 'find-edges',
    label: 'Find Edges',
    group: 'Stylize',
    pad: () => 1,
    run: (src) => {
      const img = getData(src);
      const KX = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
      const KY = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
      const out = new ImageData(img.width, img.height);
      const { width: w, height: h, data: d } = img;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const q = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) {
            let sx = 0, sy = 0, n = 0;
            for (let j = -1; j <= 1; j++)
              for (let i = -1; i <= 1; i++, n++) {
                const xx = Math.min(w - 1, Math.max(0, x + i));
                const yy = Math.min(h - 1, Math.max(0, y + j));
                const v = d[(yy * w + xx) * 4 + c];
                sx += v * KX[n];
                sy += v * KY[n];
              }
            out.data[q + c] = 255 - Math.min(255, Math.hypot(sx, sy) / 2);
          }
          out.data[q + 3] = d[q + 3];
        }
      return fromData(out);
    },
  },
  {
    id: 'high-pass',
    label: 'High Pass',
    group: 'Stylize',
    defaults: () => ({ radius: 10 }),
    controls: [{ type: 'slider', key: 'radius', label: 'Radius', min: 0.1, max: 250, step: 0.1, unit: 'px', log: true }],
    pad: (p) => Math.ceil(p.radius * 3),
    run: (src, p) =>
      withFilter(
        src,
        svgFilter([
          { tag: 'feGaussianBlur', attrs: { in: 'SourceGraphic', stdDeviation: p.radius, result: 'b' } },
          { tag: 'feComposite', attrs: { in: 'SourceGraphic', in2: 'b', operator: 'arithmetic', k1: 0, k2: 1, k3: -1, k4: 0.5 } },
        ]),
      ),
  },
  {
    id: 'solarize',
    label: 'Solarize',
    group: 'Stylize',
    run: (src) => {
      const vals = Array.from({ length: 64 }, (_, i) => {
        const v = i / 63;
        return (v < 0.5 ? v : 1 - v) * 2;
      }).join(' ');
      return withFilter(
        src,
        svgFilter([{ tag: 'feComponentTransfer', children: ['R', 'G', 'B'].map((c) => ({ tag: `feFunc${c}`, attrs: { type: 'table', tableValues: vals } })) }]),
      );
    },
  },
  // Distort
  {
    id: 'twirl',
    label: 'Twirl',
    group: 'Distort',
    slow: true,
    defaults: () => ({ angle: 50 }),
    controls: [{ type: 'slider', key: 'angle', label: 'Angle', min: -999, max: 999, unit: '°' }],
    run: (src, p, env) =>
      distort(src, env.pad, (dx, dy, R) => {
        const r = Math.hypot(dx, dy);
        if (r >= R) return [dx, dy];
        const t = 1 - r / R;
        const a = (-(p.angle * Math.PI) / 180) * t * t;
        const c = Math.cos(a);
        const s = Math.sin(a);
        return [dx * c - dy * s, dx * s + dy * c];
      }),
  },
  {
    id: 'pinch',
    label: 'Pinch',
    group: 'Distort',
    slow: true,
    defaults: () => ({ amount: 50 }),
    controls: [{ type: 'slider', key: 'amount', label: 'Amount', min: -100, max: 100, unit: '%' }],
    run: (src, p, env) =>
      distort(src, env.pad, (dx, dy, R) => {
        const r = Math.hypot(dx, dy);
        if (r >= R || r === 0) return [dx, dy];
        const f = Math.pow(Math.sin((Math.PI / 2) * (r / R)), -p.amount / 100);
        return [dx * f, dy * f];
      }),
  },
  {
    id: 'wave',
    label: 'Wave',
    group: 'Distort',
    slow: true,
    defaults: () => ({ amplitude: 8, wavelength: 60, direction: 'both' }),
    controls: [
      { type: 'slider', key: 'amplitude', label: 'Amplitude', min: 1, max: 200, unit: 'px' },
      { type: 'slider', key: 'wavelength', label: 'Wavelength', min: 2, max: 999, unit: 'px', log: true },
      {
        type: 'select',
        key: 'direction',
        label: 'Direction',
        options: [{ value: 'both', label: 'Both' }, { value: 'h', label: 'Horizontal' }, { value: 'v', label: 'Vertical' }],
      },
    ],
    pad: (p) => Math.ceil(p.amplitude),
    run: (src, p) => {
      const k = (2 * Math.PI) / p.wavelength;
      return distort(src, 0, (dx, dy) => [
        dx + (p.direction !== 'v' ? p.amplitude * Math.sin(dy * k) : 0),
        dy + (p.direction !== 'h' ? p.amplitude * Math.sin(dx * k) : 0),
      ]);
    },
  },
  // Render
  {
    id: 'clouds',
    label: 'Clouds',
    group: 'Render',
    slow: true,
    defaults: () => ({ scale: 160, detail: 5, seed: 1 }),
    controls: [
      { type: 'slider', key: 'scale', label: 'Scale', min: 4, max: 1000, unit: 'px', log: true },
      { type: 'slider', key: 'detail', label: 'Detail', min: 1, max: 8 },
      { type: 'seed', key: 'seed', label: 'Seed' },
    ],
    run: (src, p, env) => {
      const w = src.width;
      const h = src.height;
      const img = getData(src);
      const rnd = mulberry32(p.seed * 104729 + 7);
      const N = 256;
      const perm = new Uint8Array(N * 2);
      const vals = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        perm[i] = i;
        vals[i] = rnd();
      }
      for (let i = N - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      for (let i = 0; i < N; i++) perm[N + i] = perm[i];
      const lat = (x: number, y: number) => vals[perm[(perm[x & 255] + y) & 511]];
      const sm = (t: number) => t * t * (3 - 2 * t);
      const noise = (x: number, y: number) => {
        const xi = Math.floor(x), yi = Math.floor(y);
        const fx = sm(x - xi), fy = sm(y - yi);
        const a = lat(xi, yi), b = lat(xi + 1, yi), c = lat(xi, yi + 1), d = lat(xi + 1, yi + 1);
        return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
      };
      const oct = Math.round(p.detail);
      const fg = env.fg;
      const bg = env.bg;
      const d = img.data;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let amp = 1, f = 1 / p.scale, sum = 0, norm = 0;
          for (let o = 0; o < oct; o++) {
            sum += noise((x + env.x) * f, (y + env.y) * f) * amp;
            norm += amp;
            amp *= 0.5;
            f *= 2;
          }
          const t = sum / norm;
          const i = (y * w + x) * 4;
          d[i] = fg.r + (bg.r - fg.r) * t;
          d[i + 1] = fg.g + (bg.g - fg.g) * t;
          d[i + 2] = fg.b + (bg.b - fg.b) * t;
          d[i + 3] = 255;
        }
      return fromData(img);
    },
  },
  {
    id: 'vignette',
    label: 'Vignette',
    group: 'Render',
    defaults: () => ({ amount: -50, midpoint: 50, feather: 50 }),
    controls: [
      { type: 'slider', key: 'amount', label: 'Amount', min: -100, max: 100 },
      { type: 'slider', key: 'midpoint', label: 'Midpoint', min: 0, max: 100 },
      { type: 'slider', key: 'feather', label: 'Feather', min: 0, max: 100 },
    ],
    run: (src, p, env) => {
      const img = getData(src);
      if (!env.mask) vignetteData(img.data, img.width, img.height, p as { amount: number; midpoint: number; feather: number }, env.pad);
      return fromData(img);
    },
  },
  // Other
  {
    id: 'offset',
    label: 'Offset',
    group: 'Other',
    defaults: () => ({ dx: 0, dy: 0, wrap: 'wrap' }),
    controls: [
      { type: 'slider', key: 'dx', label: 'Horizontal', min: -2000, max: 2000, unit: 'px' },
      { type: 'slider', key: 'dy', label: 'Vertical', min: -2000, max: 2000, unit: 'px' },
      {
        type: 'select',
        key: 'wrap',
        label: 'Undefined areas',
        options: [{ value: 'wrap', label: 'Wrap around' }, { value: 'transparent', label: 'Set to transparent' }],
      },
    ],
    run: (src, p) => {
      const c = same(src);
      const w = src.width;
      const h = src.height;
      const dx = ((Math.round(p.dx) % w) + w) % w;
      const dy = ((Math.round(p.dy) % h) + h) % h;
      if (p.wrap === 'wrap') {
        for (const ox of [dx - w, dx]) for (const oy of [dy - h, dy]) c.ctx.drawImage(src, ox, oy);
      } else c.ctx.drawImage(src, Math.round(p.dx), Math.round(p.dy));
      return c.canvas;
    },
  },
  {
    id: 'maximum',
    label: 'Maximum',
    group: 'Other',
    defaults: () => ({ radius: 1 }),
    controls: [{ type: 'slider', key: 'radius', label: 'Radius', min: 1, max: 50, unit: 'px' }],
    pad: (p) => p.radius,
    run: (src, p) => withFilter(src, svgFilter([{ tag: 'feMorphology', attrs: { operator: 'dilate', radius: p.radius } }])),
  },
  {
    id: 'minimum',
    label: 'Minimum',
    group: 'Other',
    defaults: () => ({ radius: 1 }),
    controls: [{ type: 'slider', key: 'radius', label: 'Radius', min: 1, max: 50, unit: 'px' }],
    pad: (p) => p.radius,
    run: (src, p) => withFilter(src, svgFilter([{ tag: 'feMorphology', attrs: { operator: 'erode', radius: p.radius } }])),
  },
  // Pixel Art
  {
    id: 'outline',
    label: 'Outline',
    group: 'Pixel Art',
    // colored and selective outlines are made of palette colors, so a soft selection edge must not blend them
    crisp: true,
    defaults: () => ({ width: 1, corners: false, position: 'outside', recolor: false, color: 'fg', maskColor: 'fg', custom: '#000000', light: 135 }),
    controls: [
      { type: 'slider', key: 'width', label: 'Width', min: 1, max: 16, unit: 'px', show: newOutline },
      { type: 'check', key: 'corners', label: 'Include corners (8 directions)', show: newOutline },
      { type: 'select', key: 'position', label: 'Position', options: [{ value: 'outside', label: 'Outside' }, { value: 'inside', label: 'Inside' }], show: newOutline },
      {
        type: 'check',
        key: 'recolor',
        label: 'Recolor existing outline',
        show: (_p, on) => !on.mask,
        tip: 'Changes the colors of the outline the art already has, and of lines joined to it, instead of drawing a new one',
      },
      {
        type: 'select',
        key: 'color',
        label: 'Color',
        options: OUTLINE_COLORS,
        width: 214,
        show: (_p, on) => !on.mask,
        tip: 'Colored: the darkest color of the ramp next to each outline pixel. Selective: a step lighter where the light falls. Ramps are the rows of the Swatches panel.',
      },
      // a mask has no colors to take ramps from
      { type: 'select', key: 'maskColor', label: 'Color', options: COLOR_CHOICES, show: (_p, on) => on.mask },
      { type: 'color', key: 'custom', label: 'Custom color', show: (p, on) => (on.mask ? p.maskColor : p.color) === 'custom' },
      {
        type: 'slider',
        key: 'light',
        label: 'Light from',
        min: 0,
        max: 360,
        unit: '°',
        show: (p, on) => !on.mask && p.color === 'selout',
        tip: 'Where the light comes from: 0° from the right, 90° from above, 135° from the top left, 180° from the left',
      },
    ],
    pad: (p) => Math.max(1, Math.round(p.width)) + 3,
    run: (src, p, env) => {
      const img = getData(src);
      const coloring = !env.mask && (p.color === 'ramp' || p.color === 'selout') ? (p.color as 'ramp' | 'selout') : 'flat';
      drawOutline(img, {
        width: p.width,
        corners: !!p.corners,
        inside: p.position === 'inside',
        recolor: !env.mask && !!p.recolor,
        coloring,
        color: pickColor(env.mask ? p.maskColor : p.color, p.custom, env),
        ramps: coloring === 'flat' ? null : new RampLookup(env.ramps),
        light: Number(p.light ?? 135),
      });
      return fromData(img);
    },
  },
  {
    id: 'shade-light',
    label: 'Shade from Light…',
    group: 'Pixel Art',
    slow: true,
    // shades along the ramps with palette colors only, so a soft selection edge must not blend them
    crisp: true,
    noMask: 'Shade from Light works on the colors of a layer: select the layer, not its mask.',
    hint: 'A first pass of light and shadow along each color\'s ramp (the rows of the Swatches panel), to refine by hand.',
    output: { layerName: 'Shading' },
    defaults: () => ({
      light: 135,
      elevation: 45,
      form: 'round',
      tones: 'auto',
      strength: 100,
      bevel: 50,
      unity: 50,
      highlight: 50,
      spot: 50,
      contact: true,
      rim: false,
      selout: false,
      dither: false,
      allowNew: false,
      shape: false,
      output: 'place',
    }),
    controls: [
      { type: 'slider', key: 'light', label: 'Light from', min: 0, max: 360, unit: '°', tip: 'Where the light comes from: 0° from the right, 90° from above, 135° from the top left, 180° from the left' },
      { type: 'slider', key: 'elevation', label: 'Light height', min: 5, max: 85, unit: '°', tip: 'How high the light stands over the picture: a low light leaves more of each form in shadow, a high one lights more of it' },
      {
        type: 'select',
        key: 'form',
        label: 'Form',
        options: [
          { value: 'round', label: 'Round' },
          { value: 'chisel', label: 'Chisel (straight bevels)' },
          { value: 'flat', label: 'Flat (lit edges)' },
        ],
        tip: 'The shape guessed for each part: Round curves like a ball or a tube, Chisel slopes in straight bevels, Flat lights and shades only its edges',
      },
      {
        type: 'select',
        key: 'tones',
        label: 'Tones',
        options: [
          { value: 'auto', label: 'Automatic (by size)' },
          { value: '2', label: '2' },
          { value: '3', label: '3' },
          { value: '4', label: '4' },
          { value: '5', label: '5' },
        ],
        tip: 'Tones per color, the base color included. Automatic gives 2 on art up to 16 px, 3 to 40 px, 4 to 64 px and 5 above. Shadows get the extra step.',
      },
      { type: 'slider', key: 'strength', label: 'Strength', min: 0, max: 200, unit: '%', tip: 'How far light and shadow spread across each form' },
      { type: 'slider', key: 'bevel', label: 'Bevel', min: 10, max: 100, unit: '%', show: (p) => p.form !== 'flat', tip: 'How far in from its edges each part curves or slopes, as a share of its depth: 100% makes a dome' },
      { type: 'slider', key: 'unity', label: 'Form unity', min: 0, max: 100, unit: '%', show: (p) => p.form !== 'flat', tip: 'How much the parts follow the form of the whole silhouette rather than only their own' },
      { type: 'slider', key: 'highlight', label: 'Highlight', min: 0, max: 100, unit: '%', tip: 'How readily what faces the light most gets a highlight, a step lighter than the lightest tone. 0% for none.' },
      { type: 'slider', key: 'spot', label: 'Highlight size', min: 0, max: 100, unit: '%', show: (p) => p.highlight > 0, tip: 'How big highlights grow on bigger parts: 0% keeps each to one pixel' },
      { type: 'check', key: 'contact', label: 'Contact shadows', tip: 'Darkens a part by a step where another part stands next to it towards the light, as hair shades a face' },
      { type: 'check', key: 'rim', label: 'Rim light', tip: 'Lightens the edge of the silhouette that faces away from the light by a step, as light bounced back from behind' },
      { type: 'check', key: 'selout', label: 'Sel-out (light the outline)', tip: 'Recolors the outline where the light falls on it a step darker than the color inside it, instead of the outline color' },
      { type: 'check', key: 'dither', label: 'Dither between tones', tip: 'Mixes neighboring tones in a 1-pixel checkerboard where they meet' },
      { type: 'check', key: 'allowNew', label: 'Allow new colors', tip: 'Shades colors in no ramp with new, hue-shifted colors. Without it they stay as they are, and only the colors of the art and its ramps appear.' },
      { type: 'check', key: 'shape', label: 'Shape from all visible layers', tip: 'Finds forms, parts and the outline in everything visible (line art on a layer of its own, say), but shades only this layer' },
      {
        type: 'select',
        key: 'output',
        label: 'Output',
        options: [
          { value: 'place', label: 'In place' },
          { value: 'layer', label: 'New layer above' },
        ],
        tip: 'New layer above puts only the shaded pixels on a layer of their own and leaves this layer as it is',
      },
    ],
    // forms are measured from the shape round the selection too
    pad: () => 32,
    run: (src, p, env) => {
      const img = getData(src);
      const ramps = new RampLookup(env.ramps);
      const res = shadeFromLight(img, {
        light: Number(p.light),
        elevation: Number(p.elevation),
        form: p.form as ShadeForm,
        tones: p.tones === 'auto' ? 0 : Number(p.tones),
        strength: p.strength / 100,
        bevel: p.bevel / 100,
        unity: p.unity / 100,
        highlight: p.highlight / 100,
        spot: p.spot / 100,
        contact: !!p.contact,
        rim: !!p.rim,
        selout: !!p.selout,
        dither: !!p.dither,
        allowNew: !!p.allowNew,
        ramps,
        shape: p.shape && env.visible ? getData(env.visible()) : null,
        x: env.x,
        y: env.y,
        inside: env.inside,
      });
      if (!p.allowNew && !env.ramps.length) env.report?.('The palette has no ramps (rows of the Swatches panel) to shade along. Tick Allow new colors to shade anyway.');
      else if (!p.allowNew && res.unramped)
        env.report?.(res.unramped === 1 ? '1 color is in no ramp and stays as it is.' : `${res.unramped} colors are in no ramp and stay as they are.`);
      img.data.set(res.img.data);
      return fromData(img);
    },
  },
  {
    id: 'smooth-jaggies',
    label: 'Smooth Jaggies…',
    group: 'Pixel Art',
    // puts down palette colors only, so a soft selection edge must not blend them
    crisp: true,
    noMask: 'Smooth Jaggies works on the colors of a layer: select the layer, not its mask.',
    hint: 'Puts a color between the two in the elbow of each step of an edge, as anti-aliasing by hand does. Clean diagonals and one-pixel bumps stay as they are.',
    defaults: () => ({ onlyFgBg: false, outer: false, allowNew: false }),
    controls: [
      { type: 'check', key: 'onlyFgBg', label: 'Only between FG and BG colors', tip: 'Smooths only the edges where the foreground and background colors meet' },
      { type: 'check', key: 'outer', label: 'Outer edge too, against BG', tip: 'Smooths the edge of the art against see-through pixels too, as if it stood on the background color. Only pixels of the art change.' },
      { type: 'check', key: 'allowNew', label: 'Allow new colors', tip: 'Mixes the colors between exactly. Without it they come from the art and its ramps, and a step with no color between its two stays as it is.' },
    ],
    // long steps are measured up to 8 pixels, into the selection's surroundings too
    pad: () => 8,
    run: (src, p, env) => {
      const img = getData(src);
      const res = smoothJaggies(img, { ramps: new RampLookup(env.ramps), onlyFgBg: !!p.onlyFgBg, fg: env.fg, bg: env.bg, outer: !!p.outer, allowNew: !!p.allowNew });
      if (res.skipped && !p.allowNew)
        env.report?.(res.skipped === 1 ? '1 step has no color between its two colors and stays as it is.' : `${res.skipped} steps have no color between their two colors and stay as they are.`);
      img.data.set(res.img.data);
      return fromData(img);
    },
  },
  {
    id: 'alpha-threshold',
    label: 'Clean Edges (Alpha Threshold)',
    group: 'Pixel Art',
    defaults: () => ({ threshold: 128 }),
    controls: [{ type: 'slider', key: 'threshold', label: 'Opaque from alpha', min: 1, max: 255 }],
    run: (src, p) => {
      const img = getData(src);
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= p.threshold ? 255 : 0;
      return fromData(img);
    },
  },
  {
    id: 'reduce-colors',
    label: 'Reduce Colors…',
    group: 'Pixel Art',
    slow: true,
    defaults: () => ({ palette: 'auto', colors: 16, dither: 'none', strength: 50, alpha: 128 }),
    controls: [
      {
        type: 'select',
        key: 'palette',
        label: 'Palette',
        options: [
          { value: 'auto', label: 'Automatic (from image)' },
          { value: 'swatches', label: 'Current swatches' },
          ...PRESET_PALETTES.filter((x) => x.id !== 'default').map((x, i) => ({ value: x.id, label: x.name, sep: i === 0 || PRESET_GROUP_STARTS.has(x.id) })),
        ],
      },
      { type: 'slider', key: 'colors', label: 'Colors', min: 2, max: 256, show: (p) => p.palette === 'auto' },
      {
        type: 'select',
        key: 'dither',
        label: 'Dither',
        options: [
          { value: 'none', label: 'None' },
          { value: 'ordered', label: 'Ordered (Bayer)' },
          { value: 'floyd', label: 'Diffusion (Floyd–Steinberg)' },
        ],
      },
      { type: 'slider', key: 'strength', label: 'Strength', min: 0, max: 100, unit: '%', show: (p) => p.dither === 'ordered' },
      { type: 'slider', key: 'alpha', label: 'Alpha cutoff', min: 0, max: 255 },
    ],
    run: (src, p, env) => {
      const img = getData(src);
      let pal: RGB[];
      if (p.palette === 'auto') pal = medianCut(img, Math.round(p.colors));
      else if (p.palette === 'swatches') pal = toRGBs(env.swatches);
      else pal = toRGBs(paletteById(p.palette)?.colors ?? []);
      if (!pal.length) return src;
      quantize(img, pal, { dither: p.dither as Dither, strength: p.strength / 100, alphaThreshold: p.alpha, ox: env.x, oy: env.y });
      return fromData(img);
    },
  },
  {
    id: 'replace-color',
    label: 'Replace Color',
    group: 'Pixel Art',
    key: 'Mod+Shift+R',
    defaults: () => ({ from: 'fg', fromCustom: '#ffffff', to: 'bg', toCustom: '#000000', tolerance: 0 }),
    controls: [
      { type: 'select', key: 'from', label: 'Replace', options: [{ value: 'fg', label: 'Foreground color' }, { value: 'bg', label: 'Background color' }, { value: 'custom', label: 'Custom' }] },
      { type: 'color', key: 'fromCustom', label: 'Custom color', show: (p) => p.from === 'custom' },
      {
        type: 'select',
        key: 'to',
        label: 'With',
        options: [{ value: 'bg', label: 'Background color' }, { value: 'fg', label: 'Foreground color' }, { value: 'clear', label: 'Transparent' }, { value: 'custom', label: 'Custom' }],
      },
      { type: 'color', key: 'toCustom', label: 'Custom color', show: (p) => p.to === 'custom' },
      { type: 'slider', key: 'tolerance', label: 'Tolerance', min: 0, max: 255 },
    ],
    run: (src, p, env) => {
      const img = getData(src);
      const pick = (v: string, custom: string) => (v === 'fg' ? env.fg : v === 'bg' ? env.bg : rgbOf(custom));
      replaceColorData(img.data, pick(p.from, p.fromCustom), p.to === 'clear' ? null : pick(p.to, p.toCustom), p.tolerance);
      return fromData(img);
    },
  },
  {
    id: 'rotsprite',
    label: 'Rotate Pixel Art…',
    group: 'Pixel Art',
    slow: true,
    defaults: () => ({ angle: 15, method: 'rotsprite' }),
    controls: [
      { type: 'slider', key: 'angle', label: 'Angle', min: -180, max: 180, unit: '°' },
      {
        type: 'select',
        key: 'method',
        label: 'Method',
        options: [
          { value: 'rotsprite', label: 'RotSprite (keeps lines clean)' },
          { value: 'nearest', label: 'Nearest neighbour (fast)' },
        ],
      },
    ],
    // turns about the middle of the layer, or of the selection, without adding colors
    run: (src, p) => {
      const img = getData(src);
      const out = p.method === 'nearest' ? rotateNearest(img, p.angle) : rotSprite(img, p.angle);
      const c = same(src);
      const data = new ImageData(out.width, out.height);
      data.data.set(out.data);
      c.ctx.putImageData(data, 0, 0);
      return c.canvas;
    },
  },
  {
    id: 'normal-map',
    label: 'Normal Map for 2D Lights…',
    group: 'Pixel Art',
    defaults: () => ({ source: 'bevel', bevel: 3, strength: 4, smooth: 0, flipY: false }),
    controls: [
      {
        type: 'select',
        key: 'source',
        label: 'Shape from',
        options: [
          { value: 'bevel', label: 'Edges (a bevel)' },
          { value: 'brightness', label: 'Brightness' },
          { value: 'both', label: 'Edges and brightness' },
        ],
      },
      { type: 'slider', key: 'bevel', label: 'Bevel', min: 1, max: 32, unit: 'px', show: (p) => p.source !== 'brightness' },
      { type: 'slider', key: 'strength', label: 'Strength', min: 1, max: 20 },
      { type: 'slider', key: 'smooth', label: 'Smooth', min: 0, max: 4, unit: 'px' },
      { type: 'check', key: 'flipY', label: 'Green down (DirectX, Unreal)' },
    ],
    // turns the layer into its normal map: use it on a copy, then export it as name_n.png
    run: (src, p) => {
      const out = normalMap(getData(src), { source: p.source, bevel: p.bevel, strength: p.strength, smooth: p.smooth, flipY: !!p.flipY });
      const c = same(src);
      const data = new ImageData(out.width, out.height);
      data.data.set(out.data);
      c.ctx.putImageData(data, 0, 0);
      return c.canvas;
    },
  },
  {
    id: 'offset-half',
    label: 'Offset by Half (Wrap)',
    group: 'Pixel Art',
    // moves the edges of a tile into the middle, where their seams can be painted out
    run: (src) => {
      const c = same(src);
      const w = src.width;
      const h = src.height;
      const dx = Math.floor(w / 2);
      const dy = Math.floor(h / 2);
      for (const ox of [dx - w, dx]) for (const oy of [dy - h, dy]) c.ctx.drawImage(src, ox, oy);
      return c.canvas;
    },
  },
  {
    id: 'hard-shadow',
    label: 'Hard Shadow',
    group: 'Pixel Art',
    defaults: () => ({ dx: 1, dy: 1, opacity: 100, color: 'black', custom: '#000000' }),
    controls: [
      { type: 'slider', key: 'dx', label: 'Offset X', min: -32, max: 32, unit: 'px' },
      { type: 'slider', key: 'dy', label: 'Offset Y', min: -32, max: 32, unit: 'px' },
      { type: 'slider', key: 'opacity', label: 'Opacity', min: 1, max: 100, unit: '%' },
      { type: 'select', key: 'color', label: 'Color', options: COLOR_CHOICES },
      { type: 'color', key: 'custom', label: 'Custom color' },
    ],
    pad: (p) => Math.max(Math.abs(p.dx), Math.abs(p.dy)),
    run: (src, p, env) => {
      const col = pickColor(p.color, p.custom, env);
      const sh = same(src);
      sh.ctx.drawImage(src, 0, 0);
      sh.ctx.globalCompositeOperation = 'source-in';
      sh.ctx.fillStyle = `rgb(${col.r},${col.g},${col.b})`;
      sh.ctx.fillRect(0, 0, src.width, src.height);
      const c = same(src);
      c.ctx.globalAlpha = p.opacity / 100;
      c.ctx.drawImage(sh.canvas, Math.round(p.dx), Math.round(p.dy));
      c.ctx.globalAlpha = 1;
      c.ctx.drawImage(src, 0, 0);
      return c.canvas;
    },
  },
];

export const FILTER_GROUPS = ['Blur', 'Sharpen', 'Noise', 'Pixelate', 'Stylize', 'Distort', 'Render', 'Other', 'Pixel Art'];

export function filterById(id: string): FilterDef | undefined {
  return FILTERS.find((f) => f.id === id);
}
