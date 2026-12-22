// Colour adjustments. Every adjustment compiles to an SVG filter chain (lookup tables and colour
// matrices), so adjustment layers re-render on the GPU while painting underneath them.
import { createCanvas, scratchCanvas } from './canvas';
import { parseHex, type RGB } from './color';
import { Compositor } from './compositor';
import type { Rect } from './geom';
import { blendOp, type AdjustmentLayer, type AdjustmentSpec, type AdjustmentType } from './layer';
import { LUMA_MATRIX, lutPrim, matrixPrim, svgFilter, tableValues, type Prim } from './svgfilters';

// ---------- lookup tables ----------

export type LUT = Float32Array;

const identityLUT = (): LUT => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) t[i] = i / 255;
  return t;
};

const mapLUT = (f: (v: number) => number): LUT => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) t[i] = Math.min(1, Math.max(0, f(i / 255)));
  return t;
};

/** a then b. */
export function composeLUT(a: LUT, b: LUT): LUT {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = a[i] * 255;
    const i0 = Math.floor(v);
    const i1 = Math.min(255, i0 + 1);
    const f = v - i0;
    t[i] = b[i0] * (1 - f) + b[i1] * f;
  }
  return t;
}

/** Monotone cubic (Fritsch–Carlson) curve through points in 0..255, as a 256-entry table. */
export function curveLUT(points: [number, number][]): LUT {
  const pts = [...points].sort((a, b) => a[0] - b[0]).filter((p, i, arr) => i === 0 || p[0] !== arr[i - 1][0]);
  if (pts.length === 0) return identityLUT();
  if (pts.length === 1) return mapLUT(() => pts[0][1] / 255);
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  const out = new Float32Array(256);
  let k = 0;
  for (let x = 0; x < 256; x++) {
    let y: number;
    if (x <= xs[0]) y = ys[0];
    else if (x >= xs[n - 1]) y = ys[n - 1];
    else {
      while (k < n - 2 && x > xs[k + 1]) k++;
      const h = xs[k + 1] - xs[k];
      const t = (x - xs[k]) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
    }
    out[x] = Math.min(1, Math.max(0, y / 255));
  }
  return out;
}

/** Levels: [inBlack, gamma, inWhite, outBlack, outWhite] (0..255, gamma 0.1..9.99). */
export type LevelsChannel = [number, number, number, number, number];
export const LEVELS_IDENTITY: LevelsChannel = [0, 1, 255, 0, 255];

export function levelsLUT([ib, g, iw, ob, ow]: LevelsChannel): LUT {
  const range = Math.max(1, iw - ib);
  return mapLUT((v) => {
    const x = Math.min(1, Math.max(0, (v * 255 - ib) / range));
    return (ob + Math.pow(x, 1 / Math.max(0.01, g)) * (ow - ob)) / 255;
  });
}

const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const linearToSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

export function hslToRgb(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/** Saturation matrix (s = 1 leaves colours alone, 0 is gray, >1 boosts). */
function saturateMatrix(s: number): number[] {
  return [
    0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s, 0, 0,
    0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s, 0, 0,
    0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function hueMatrix(deg: number): number[] {
  const t = (deg * Math.PI) / 180;
  const a = Math.cos(t);
  const b = Math.sin(t);
  return [
    0.213 + a * 0.787 - b * 0.213, 0.715 - a * 0.715 - b * 0.715, 0.072 - a * 0.072 + b * 0.928, 0, 0,
    0.213 - a * 0.213 + b * 0.143, 0.715 + a * 0.285 + b * 0.14, 0.072 - a * 0.072 - b * 0.283, 0, 0,
    0.213 - a * 0.213 - b * 0.787, 0.715 - a * 0.715 + b * 0.715, 0.072 + a * 0.928 + b * 0.072, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

/** Tables that map a gray level to a colour of the given hue and saturation (colorize, tint). */
function tintPrim(hue: number, sat: number, lightness = 0): Prim {
  const r = new Float32Array(256);
  const g = new Float32Array(256);
  const b = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let l = i / 255;
    l = lightness >= 0 ? l + (1 - l) * lightness : l * (1 + lightness);
    const c = hslToRgb(hue, sat, l);
    r[i] = c.r / 255;
    g[i] = c.g / 255;
    b[i] = c.b / 255;
  }
  return lutPrim(r, g, b);
}

export interface GradientStop {
  pos: number;
  color: string;
}

export function gradientLUT(stops: GradientStop[], reverse = false): [LUT, LUT, LUT] {
  const s = [...stops].sort((a, b) => a.pos - b.pos).map((st) => ({ pos: st.pos, c: parseHex(st.color) ?? { r: 0, g: 0, b: 0 } }));
  const r = new Float32Array(256);
  const g = new Float32Array(256);
  const b = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = reverse ? 1 - i / 255 : i / 255;
    let c: RGB;
    if (s.length === 0) c = { r: i, g: i, b: i };
    else if (t <= s[0].pos) c = s[0].c;
    else if (t >= s[s.length - 1].pos) c = s[s.length - 1].c;
    else {
      let k = 0;
      while (k < s.length - 2 && t > s[k + 1].pos) k++;
      const f = (t - s[k].pos) / Math.max(1e-6, s[k + 1].pos - s[k].pos);
      c = { r: s[k].c.r + (s[k + 1].c.r - s[k].c.r) * f, g: s[k].c.g + (s[k + 1].c.g - s[k].c.g) * f, b: s[k].c.b + (s[k + 1].c.b - s[k].c.b) * f };
    }
    r[i] = c.r / 255;
    g[i] = c.g / 255;
    b[i] = c.b / 255;
  }
  return [r, g, b];
}

// ---------- definitions ----------

export type AdjControl =
  | { type: 'slider'; key: string; label: string; min: number; max: number; step?: number; unit?: string; gradient?: string }
  | { type: 'check'; key: string; label: string }
  | { type: 'color'; key: string; label: string }
  | { type: 'heading'; label: string }
  | { type: 'levels' }
  | { type: 'curves' }
  | { type: 'gradient'; key: string };

export interface AdjDef {
  type: AdjustmentType;
  label: string;
  /** Menu shortcut for the destructive version. */
  key?: string;
  defaults: () => Record<string, any>;
  controls: AdjControl[];
  prims: (p: Record<string, any>) => Prim[];
}

const CB_TONES = ['shadows', 'midtones', 'highlights'] as const;

function colorBalanceLUTs(p: Record<string, any>): [LUT, LUT, LUT] {
  // GIMP-style tone weights
  const a = 0.25;
  const bb = 0.333;
  const sc = 0.7;
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  const w = {
    shadows: (v: number) => cl((v - bb) / -a + 0.5) * sc,
    midtones: (v: number) => cl((v - bb) / a + 0.5) * cl((v + bb - 1) / -a + 0.5) * sc,
    highlights: (v: number) => cl((v + bb - 1) / a + 0.5) * sc,
  };
  const ch = (idx: number) =>
    mapLUT((v) => {
      let out = v;
      for (const t of CB_TONES) out += (((p[`${t}`] as number[])[idx] ?? 0) / 100) * w[t](v) * 0.5;
      return out;
    });
  return [ch(0), ch(1), ch(2)];
}

export const ADJ_DEFS: Record<AdjustmentType, AdjDef> = {
  'brightness-contrast': {
    type: 'brightness-contrast',
    label: 'Brightness/Contrast',
    defaults: () => ({ brightness: 0, contrast: 0 }),
    controls: [
      { type: 'slider', key: 'brightness', label: 'Brightness', min: -150, max: 150 },
      { type: 'slider', key: 'contrast', label: 'Contrast', min: -50, max: 100 },
    ],
    prims: (p) => {
      const g = Math.pow(2, -p.brightness / 100);
      const k = p.contrast >= 0 ? 1 + p.contrast / 40 : 1 + p.contrast / 100;
      const t = mapLUT((v) => 0.5 + (Math.pow(v, g) - 0.5) * k);
      return [lutPrim(t, t, t)];
    },
  },
  levels: {
    type: 'levels',
    label: 'Levels',
    key: 'Mod+L',
    defaults: () => ({ channel: 'rgb', rgb: [...LEVELS_IDENTITY], r: [...LEVELS_IDENTITY], g: [...LEVELS_IDENTITY], b: [...LEVELS_IDENTITY] }),
    controls: [{ type: 'levels' }],
    prims: (p) => {
      const all = levelsLUT(p.rgb);
      return [lutPrim(composeLUT(levelsLUT(p.r), all), composeLUT(levelsLUT(p.g), all), composeLUT(levelsLUT(p.b), all))];
    },
  },
  curves: {
    type: 'curves',
    label: 'Curves',
    key: 'Mod+M',
    defaults: () => ({ channel: 'rgb', rgb: [[0, 0], [255, 255]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 0], [255, 255]] }),
    controls: [{ type: 'curves' }],
    prims: (p) => {
      const all = curveLUT(p.rgb);
      return [lutPrim(composeLUT(curveLUT(p.r), all), composeLUT(curveLUT(p.g), all), composeLUT(curveLUT(p.b), all))];
    },
  },
  exposure: {
    type: 'exposure',
    label: 'Exposure',
    defaults: () => ({ exposure: 0, offset: 0, gamma: 1 }),
    controls: [
      { type: 'slider', key: 'exposure', label: 'Exposure', min: -5, max: 5, step: 0.01 },
      { type: 'slider', key: 'offset', label: 'Offset', min: -0.5, max: 0.5, step: 0.001 },
      { type: 'slider', key: 'gamma', label: 'Gamma', min: 0.1, max: 9.99, step: 0.01 },
    ],
    prims: (p) => {
      const k = Math.pow(2, p.exposure);
      const t = mapLUT((v) => linearToSrgb(Math.pow(Math.max(0, srgbToLinear(v) * k + p.offset), 1 / p.gamma)));
      return [lutPrim(t, t, t)];
    },
  },
  vibrance: {
    type: 'vibrance',
    label: 'Vibrance',
    defaults: () => ({ vibrance: 0, saturation: 0 }),
    controls: [
      { type: 'slider', key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
      { type: 'slider', key: 'saturation', label: 'Saturation', min: -100, max: 100 },
    ],
    prims: (p) => [matrixPrim(saturateMatrix(Math.max(0, 1 + p.saturation / 100 + p.vibrance / 200)))],
  },
  'hue-saturation': {
    type: 'hue-saturation',
    label: 'Hue/Saturation',
    key: 'Mod+U',
    defaults: () => ({ hue: 0, saturation: 0, lightness: 0, colorize: false }),
    controls: [
      { type: 'slider', key: 'hue', label: 'Hue', min: -180, max: 180, unit: '°', gradient: 'hue' },
      { type: 'slider', key: 'saturation', label: 'Saturation', min: -100, max: 100 },
      { type: 'slider', key: 'lightness', label: 'Lightness', min: -100, max: 100 },
      { type: 'check', key: 'colorize', label: 'Colorize' },
    ],
    prims: (p) => {
      if (p.colorize) {
        const hue = ((p.hue % 360) + 360) % 360;
        const sat = Math.min(1, Math.max(0, (p.saturation + 100) / 200));
        return [matrixPrim(LUMA_MATRIX), tintPrim(hue, sat, p.lightness / 100)];
      }
      const out: Prim[] = [];
      if (p.hue) out.push(matrixPrim(hueMatrix(p.hue)));
      if (p.saturation) out.push(matrixPrim(saturateMatrix(1 + p.saturation / 100)));
      if (p.lightness) {
        const l = p.lightness / 100;
        const t = mapLUT((v) => (l >= 0 ? v + (1 - v) * l : v * (1 + l)));
        out.push(lutPrim(t, t, t));
      }
      if (!out.length) out.push(matrixPrim(saturateMatrix(1)));
      return out;
    },
  },
  'color-balance': {
    type: 'color-balance',
    label: 'Color Balance',
    key: 'Mod+B',
    defaults: () => ({ shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0] }),
    controls: [
      { type: 'heading', label: 'Shadows' },
      { type: 'slider', key: 'shadows.0', label: 'Cyan – Red', min: -100, max: 100 },
      { type: 'slider', key: 'shadows.1', label: 'Magenta – Green', min: -100, max: 100 },
      { type: 'slider', key: 'shadows.2', label: 'Yellow – Blue', min: -100, max: 100 },
      { type: 'heading', label: 'Midtones' },
      { type: 'slider', key: 'midtones.0', label: 'Cyan – Red', min: -100, max: 100 },
      { type: 'slider', key: 'midtones.1', label: 'Magenta – Green', min: -100, max: 100 },
      { type: 'slider', key: 'midtones.2', label: 'Yellow – Blue', min: -100, max: 100 },
      { type: 'heading', label: 'Highlights' },
      { type: 'slider', key: 'highlights.0', label: 'Cyan – Red', min: -100, max: 100 },
      { type: 'slider', key: 'highlights.1', label: 'Magenta – Green', min: -100, max: 100 },
      { type: 'slider', key: 'highlights.2', label: 'Yellow – Blue', min: -100, max: 100 },
    ],
    prims: (p) => {
      const [r, g, b] = colorBalanceLUTs(p);
      return [lutPrim(r, g, b)];
    },
  },
  'black-white': {
    type: 'black-white',
    label: 'Black & White',
    key: 'Mod+Alt+Shift+B',
    defaults: () => ({ red: 40, green: 40, blue: 20, tint: false, tintColor: '#e1d3b3' }),
    controls: [
      { type: 'slider', key: 'red', label: 'Reds', min: -200, max: 300, unit: '%' },
      { type: 'slider', key: 'green', label: 'Greens', min: -200, max: 300, unit: '%' },
      { type: 'slider', key: 'blue', label: 'Blues', min: -200, max: 300, unit: '%' },
      { type: 'check', key: 'tint', label: 'Tint' },
      { type: 'color', key: 'tintColor', label: 'Tint color' },
    ],
    prims: (p) => {
      const r = p.red / 100;
      const g = p.green / 100;
      const b = p.blue / 100;
      const out: Prim[] = [matrixPrim([r, g, b, 0, 0, r, g, b, 0, 0, r, g, b, 0, 0, 0, 0, 0, 1, 0])];
      if (p.tint) {
        const c = parseHex(p.tintColor) ?? { r: 225, g: 211, b: 179 };
        const max = Math.max(c.r, c.g, c.b) / 255;
        const min = Math.min(c.r, c.g, c.b) / 255;
        const l = (max + min) / 2;
        const d = max - min;
        const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let h = 0;
        if (d > 0) {
          const rn = c.r / 255, gn = c.g / 255, bn = c.b / 255;
          if (max === rn) h = ((gn - bn) / d) % 6;
          else if (max === gn) h = (bn - rn) / d + 2;
          else h = (rn - gn) / d + 4;
          h *= 60;
        }
        out.push(tintPrim(h, s));
      }
      return out;
    },
  },
  'photo-filter': {
    type: 'photo-filter',
    label: 'Photo Filter',
    defaults: () => ({ color: '#ec8a00', density: 25, preserve: true }),
    controls: [
      { type: 'color', key: 'color', label: 'Filter color' },
      { type: 'slider', key: 'density', label: 'Density', min: 0, max: 100, unit: '%' },
      { type: 'check', key: 'preserve', label: 'Preserve luminosity' },
    ],
    prims: (p) => {
      const c = parseHex(p.color) ?? { r: 236, g: 138, b: 0 };
      const d = p.density / 100;
      let fr = 1 - d + (d * c.r) / 255;
      let fg = 1 - d + (d * c.g) / 255;
      let fb = 1 - d + (d * c.b) / 255;
      if (p.preserve) {
        const l = 0.2126 * fr + 0.7152 * fg + 0.0722 * fb;
        if (l > 0) {
          fr /= l;
          fg /= l;
          fb /= l;
        }
      }
      return [matrixPrim([fr, 0, 0, 0, 0, 0, fg, 0, 0, 0, 0, 0, fb, 0, 0, 0, 0, 0, 1, 0])];
    },
  },
  'channel-mixer': {
    type: 'channel-mixer',
    label: 'Channel Mixer',
    defaults: () => ({ red: [100, 0, 0], green: [0, 100, 0], blue: [0, 0, 100] }),
    controls: (['red', 'green', 'blue'] as const).flatMap((out): AdjControl[] => [
      { type: 'heading', label: `${out[0].toUpperCase()}${out.slice(1)} output` },
      { type: 'slider', key: `${out}.0`, label: 'From red', min: -200, max: 200, unit: '%' },
      { type: 'slider', key: `${out}.1`, label: 'From green', min: -200, max: 200, unit: '%' },
      { type: 'slider', key: `${out}.2`, label: 'From blue', min: -200, max: 200, unit: '%' },
    ]),
    prims: (p) => {
      const row = (v: number[]) => [v[0] / 100, v[1] / 100, v[2] / 100, 0, 0];
      return [matrixPrim([...row(p.red), ...row(p.green), ...row(p.blue), 0, 0, 0, 1, 0])];
    },
  },
  invert: {
    type: 'invert',
    label: 'Invert',
    key: 'Mod+I',
    defaults: () => ({}),
    controls: [],
    prims: () => [
      {
        tag: 'feComponentTransfer',
        children: ['R', 'G', 'B'].map((c) => ({ tag: `feFunc${c}`, attrs: { type: 'table', tableValues: '1 0' } })),
      },
    ],
  },
  posterize: {
    type: 'posterize',
    label: 'Posterize',
    defaults: () => ({ levels: 4 }),
    controls: [{ type: 'slider', key: 'levels', label: 'Levels', min: 2, max: 64 }],
    prims: (p) => {
      const n = Math.max(2, Math.round(p.levels));
      const vals = Array.from({ length: n }, (_, i) => i / (n - 1));
      const tv = tableValues(vals);
      return [
        {
          tag: 'feComponentTransfer',
          children: ['R', 'G', 'B'].map((c) => ({ tag: `feFunc${c}`, attrs: { type: 'discrete', tableValues: tv } })),
        },
      ];
    },
  },
  threshold: {
    type: 'threshold',
    label: 'Threshold',
    defaults: () => ({ level: 128 }),
    controls: [{ type: 'slider', key: 'level', label: 'Threshold level', min: 1, max: 255 }],
    prims: (p) => {
      const vals = Array.from({ length: 256 }, (_, i) => (i >= p.level ? 1 : 0));
      const tv = vals.join(' ');
      return [
        matrixPrim(LUMA_MATRIX),
        {
          tag: 'feComponentTransfer',
          children: ['R', 'G', 'B'].map((c) => ({ tag: `feFunc${c}`, attrs: { type: 'discrete', tableValues: tv } })),
        },
      ];
    },
  },
  'gradient-map': {
    type: 'gradient-map',
    label: 'Gradient Map',
    defaults: () => ({ stops: [{ pos: 0, color: '#000000' }, { pos: 1, color: '#ffffff' }], reverse: false }),
    controls: [{ type: 'gradient', key: 'stops' }, { type: 'check', key: 'reverse', label: 'Reverse' }],
    prims: (p) => {
      const [r, g, b] = gradientLUT(p.stops, p.reverse);
      return [matrixPrim(LUMA_MATRIX), lutPrim(r, g, b)];
    },
  },
};

export const ADJ_ORDER: AdjustmentType[] = [
  'brightness-contrast',
  'levels',
  'curves',
  'exposure',
  'vibrance',
  'hue-saturation',
  'color-balance',
  'black-white',
  'photo-filter',
  'channel-mixer',
  'invert',
  'posterize',
  'threshold',
  'gradient-map',
];

/** Reads a dotted key ("midtones.1") from params. */
export function getParam(p: Record<string, any>, key: string): any {
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), p as any);
}

export function setParam(p: Record<string, any>, key: string, v: any) {
  const parts = key.split('.');
  let o = p as any;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts[parts.length - 1]] = v;
}

export function newSpec(type: AdjustmentType): AdjustmentSpec {
  return { type, params: ADJ_DEFS[type].defaults() };
}

/** The ctx.filter value for an adjustment. */
export function adjFilter(spec: AdjustmentSpec): string {
  return svgFilter(ADJ_DEFS[spec.type].prims(spec.params));
}

const filterCache = new WeakMap<AdjustmentLayer, { key: string; filter: string }>();

function layerFilter(layer: AdjustmentLayer): string {
  const key = JSON.stringify(layer.adj);
  const hit = filterCache.get(layer);
  if (hit && hit.key === key) return hit.filter;
  const filter = adjFilter(layer.adj);
  filterCache.set(layer, { key, filter });
  return filter;
}

/** Applies an adjustment at full strength to a canvas (destructive adjustments). */
export function adjustCanvas(src: HTMLCanvasElement, spec: AdjustmentSpec): HTMLCanvasElement {
  const c = createCanvas(src.width, src.height);
  c.ctx.filter = adjFilter(spec);
  c.ctx.drawImage(src, 0, 0);
  c.ctx.filter = 'none';
  return c.canvas;
}

/**
 * Applies an adjustment layer to rect r of `src` (opacity, mask and blend mode included).
 * `mask.x/y` is where the mask's top-left sits in src coordinates. The top-left r.w x r.h
 * pixels of the returned canvas hold the result.
 */
export function adjustRegion(
  src: CanvasImageSource,
  r: Rect,
  layer: AdjustmentLayer,
  mask: { source: CanvasImageSource; x: number; y: number } | null,
): HTMLCanvasElement {
  const adj = scratchCanvas('adj-a', r.w, r.h);
  adj.ctx.clearRect(0, 0, r.w, r.h);
  adj.ctx.filter = layerFilter(layer);
  adj.ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  adj.ctx.filter = 'none';
  const plain = !mask && layer.opacity >= 1 && layer.blend === 'normal';
  if (plain) return adj.canvas;
  const out = scratchCanvas('adj-o', r.w, r.h);
  out.ctx.clearRect(0, 0, r.w, r.h);
  out.ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  if (layer.blend !== 'normal') {
    // blend the adjusted pixels over the originals, keeping the original alpha
    const b = scratchCanvas('adj-b', r.w, r.h);
    b.ctx.clearRect(0, 0, r.w, r.h);
    b.ctx.drawImage(out.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
    b.ctx.globalCompositeOperation = blendOp(layer.blend);
    b.ctx.drawImage(adj.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
    b.ctx.globalCompositeOperation = 'destination-in';
    b.ctx.drawImage(out.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
    b.ctx.globalCompositeOperation = 'source-over';
    adj.ctx.clearRect(0, 0, r.w, r.h);
    adj.ctx.drawImage(b.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
  }
  // weight = opacity x mask
  const wgt = scratchCanvas('adj-w', r.w, r.h);
  wgt.ctx.clearRect(0, 0, r.w, r.h);
  wgt.ctx.globalAlpha = layer.opacity;
  if (mask) wgt.ctx.drawImage(mask.source, r.x - mask.x, r.y - mask.y, r.w, r.h, 0, 0, r.w, r.h);
  else {
    wgt.ctx.fillStyle = '#000';
    wgt.ctx.fillRect(0, 0, r.w, r.h);
  }
  wgt.ctx.globalAlpha = 1;
  adj.ctx.globalCompositeOperation = 'destination-in';
  adj.ctx.drawImage(wgt.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
  adj.ctx.globalCompositeOperation = 'source-over';
  out.ctx.globalCompositeOperation = 'destination-out';
  out.ctx.drawImage(wgt.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
  out.ctx.globalCompositeOperation = 'lighter';
  out.ctx.drawImage(adj.canvas, 0, 0, r.w, r.h, 0, 0, r.w, r.h);
  out.ctx.globalCompositeOperation = 'source-over';
  return out.canvas;
}

/** Connects adjustment layers to the compositor. */
export function installAdjustHook() {
  Compositor.adjustHook = (composite, r, layer, mask) => adjustRegion(composite, r, layer, mask);
}

// ---------- automatic corrections ----------

/** Histogram of an image: 256 bins for luminosity, red, green and blue (alpha-weighted). */
export function histogram(img: ImageData): { l: Uint32Array; r: Uint32Array; g: Uint32Array; b: Uint32Array; count: number } {
  const l = new Uint32Array(256);
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const d = img.data;
  let count = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    r[d[i]]++;
    g[d[i + 1]]++;
    b[d[i + 2]]++;
    l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
    count++;
  }
  return { l, r, g, b, count };
}

function clipPoints(h: Uint32Array, count: number, clip: number): [number, number] {
  const limit = count * clip;
  let lo = 0;
  let acc = 0;
  while (lo < 255 && acc + h[lo] <= limit) acc += h[lo++];
  let hi = 255;
  acc = 0;
  while (hi > 0 && acc + h[hi] <= limit) acc += h[hi--];
  return hi > lo ? [lo, hi] : [0, 255];
}

/** Levels settings for Auto Contrast (shared stretch) or Auto Tone (per channel stretch). */
export function autoLevels(img: ImageData, perChannel: boolean): Record<string, any> {
  const hg = histogram(img);
  const p = ADJ_DEFS.levels.defaults();
  if (!hg.count) return p;
  const clip = 0.001;
  if (perChannel) {
    for (const c of ['r', 'g', 'b'] as const) {
      const [lo, hi] = clipPoints(hg[c], hg.count, clip);
      p[c] = [lo, 1, hi, 0, 255];
    }
  } else {
    const [lo, hi] = clipPoints(hg.l, hg.count, clip);
    p.rgb = [lo, 1, hi, 0, 255];
  }
  return p;
}
