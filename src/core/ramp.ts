// Colour ramps for pixel art: hue-shifted shades of one colour, smooth blends between two, shading
// along a palette (the next darker or lighter swatch that suits a colour), and the ramps a palette
// holds (found by detectRamps, looked up by RampLookup).
import { clamp255, hsvToRgb, luma, packRGB, parseHex, rgbToHsv, toHex, type RGB } from './color';
import { colorDistance } from './palette';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Moves hue h towards `target` by up to `deg` degrees, the short way round. */
function hueToward(h: number, target: number, deg: number): number {
  const d = ((target - h + 540) % 360) - 180;
  const step = Math.sign(d) * Math.min(Math.abs(d), deg);
  return (h + step + 360) % 360;
}

export interface RampOptions {
  /** The colour the ramp is built around; it sits in the middle. */
  base: RGB;
  /** Number of colours, 2–16. */
  steps: number;
  /** Degrees the hue turns at each end: shadows towards blue, highlights towards yellow. */
  hueShift: number;
  /** 0–1: how far the ends go towards black and white. */
  contrast: number;
  /** 0–1: shadows gain saturation and highlights lose it. */
  saturation: number;
}

/**
 * A pixel-art ramp from dark to light around a base colour, with the classic hue shift: shadows
 * cool towards blue and get richer, highlights warm towards yellow and get paler.
 */
export function colorRamp(o: RampOptions): RGB[] {
  const n = Math.max(2, Math.min(16, Math.round(o.steps)));
  const base = rgbToHsv(o.base);
  const gray = base.s < 0.04;
  const contrast = clamp01(o.contrast);
  const vDark = base.v * (1 - contrast * 0.92);
  const vLight = base.v + (1 - base.v) * contrast;
  const sLight = base.s * (1 - clamp01(o.saturation) * 0.75);
  const sDark = gray ? base.s + 0.12 * clamp01(o.saturation) : base.s + (1 - base.s) * clamp01(o.saturation) * 0.5;
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) {
    // -1 at the darkest end, 0 at the base, +1 at the lightest
    const u = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(u);
    let h = base.h;
    let s = base.s;
    let v = base.v;
    if (u < 0) {
      // greys take the shadow hue outright, since they have none of their own
      h = gray ? 235 : hueToward(base.h, 235, o.hueShift * a);
      s = base.s + (sDark - base.s) * a;
      v = base.v + (vDark - base.v) * a;
    } else if (u > 0) {
      h = gray ? 55 : hueToward(base.h, 55, o.hueShift * a);
      s = base.s + (sLight - base.s) * a;
      v = base.v + (vLight - base.v) * a;
    }
    out.push(hsvToRgb({ h, s: clamp01(s), v: clamp01(v) }));
  }
  return out;
}

// ---------- OKLab blends ----------

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number) => clamp255((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055) * 255);

export function toOklab(c: RGB): [number, number, number] {
  const r = toLinear(c.r);
  const g = toLinear(c.g);
  const b = toLinear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([L, A, B]: [number, number, number]): RGB {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return {
    r: fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/** `steps` colours from a to b (both included), evenly spaced to the eye (OKLab). */
export function blendRamp(a: RGB, b: RGB, steps: number): RGB[] {
  const n = Math.max(2, Math.min(32, Math.round(steps)));
  const la = toOklab(a);
  const lb = toOklab(b);
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    if (i === 0) out.push({ ...a });
    else if (i === n - 1) out.push({ ...b });
    else out.push(fromOklab([la[0] + (lb[0] - la[0]) * t, la[1] + (lb[1] - la[1]) * t, la[2] + (lb[2] - la[2]) * t]));
  }
  return out;
}

// ---------- shading along a palette ----------

/**
 * The palette colour one shade darker (dir -1) or lighter (+1) than c: among the swatches that are
 * darker (or lighter), the one closest to a hue-shifted shade of c. Null when there is none.
 */
export function paletteShade(c: RGB, dir: 1 | -1, pal: RGB[], shade: (c: RGB, dir: 1 | -1) => RGB): RGB | null {
  const y = luma(c);
  const want = shade(c, dir);
  let best: RGB | null = null;
  let bd = Infinity;
  for (const p of pal) {
    const py = luma(p);
    if (dir < 0 ? py >= y - 0.5 : py <= y + 0.5) continue;
    const d = colorDistance(want.r, want.g, want.b, p.r, p.g, p.b);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** How far a free shade moves: degrees of hue (towards yellow when lighter, blue when darker) and value (0–1). */
export interface ShadeAmount {
  hue: number;
  value: number;
}

/** The pencil's shading inks before 0.7.0: up to 8° of hue and 9% of value a step. */
export const DEFAULT_SHADE: ShadeAmount = { hue: 8, value: 0.09 };

/**
 * A colour one shade lighter (dir 1) or darker (-1) with the classic pixel-art hue shift: lighter turns towards
 * yellow and paler, darker towards blue and richer. Makes a new colour (it doesn't look at any palette).
 */
export function shadeColor(c: RGB, dir: 1 | -1, amount: ShadeAmount = DEFAULT_SHADE): RGB {
  const hsv = rgbToHsv(c);
  const towards = dir > 0 ? 60 : 240;
  const lim = Math.max(0, amount.hue);
  let dh = ((towards - hsv.h + 540) % 360) - 180;
  dh = dh < -lim ? -lim : dh > lim ? lim : dh;
  return hsvToRgb({
    h: (hsv.h + (hsv.s > 0.05 ? dh : 0) + 360) % 360,
    s: clamp01(hsv.s + (dir > 0 ? -0.04 : 0.06)),
    v: clamp01(hsv.v + dir * amount.value),
  });
}

// ---------- the ramps in a palette ----------

/** A ramp: the shades of one colour or material, darkest first. Colours are '#rrggbb' hex codes. */
export interface Ramp {
  name: string;
  colors: string[];
}

interface Lab {
  /** Lightness 0–1. */
  L: number;
  a: number;
  b: number;
  /** Chroma: how colourful, about 0–0.32. */
  C: number;
  /** Hue angle in degrees. */
  h: number;
}

/** Below this chroma a colour counts as a grey (warm and cool greys included). */
const GRAY_C = 0.04;

function labOf(c: RGB): Lab {
  const [L, a, b] = toOklab(c);
  return { L, a, b, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** Degrees between two hue angles, the short way round. */
function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** How far apart two colours are in colourfulness and hue together (the OKLab a-b plane). */
const abGap = (p: Lab, q: Lab) => Math.hypot(p.a - q.a, p.b - q.b);

/** Whether two colours side by side in a palette can be neighbours in a ramp: near each other in hue and chroma. */
function nearShades(p: Lab, q: Lab): boolean {
  if (p.C < GRAY_C && q.C < GRAY_C) return true;
  const dab = abGap(p, q);
  // a grey or a soft colour beside another soft one, as at the light and dark ends of many ramps: hue matters little
  if (Math.min(p.C, q.C) < 0.08 && dab <= 0.08) return true;
  return p.C >= GRAY_C && q.C >= GRAY_C && hueGap(p.h, q.h) <= 50 && dab <= 0.16;
}

/** Steps of lightness smaller than this don't make a ramp (two colours that only differ in hue). */
const MIN_STEP = 0.02;

/** Runs of fewer colours than this, in palette order, aren't taken as ramps. */
const MIN_RUN = 3;

/**
 * Runs of the palette in its own order whose lightness only rises or only falls, each colour near the one before:
 * how most pixel-art palettes (DawnBringer, Endesga, AAP-64, Resurrect) are laid out. A colour where one run turns
 * into the next (lightness rising, then falling) joins the run it suits better. Returns lists of indices, darkest
 * first.
 */
function orderRuns(labs: Lab[]): number[][] {
  const n = labs.length;
  // the direction of each link between neighbours: 1 lighter, -1 darker, 0 no link
  const link = (k: number) => {
    const d = labs[k + 1].L - labs[k].L;
    const s = d >= MIN_STEP ? 1 : d <= -MIN_STEP ? -1 : 0;
    return s && nearShades(labs[k], labs[k + 1]) ? s : 0;
  };
  // maximal stretches of links in one direction, as [first, last] colour indices
  const segs: [number, number][] = [];
  for (let k = 0; k < n - 1; ) {
    const s = link(k);
    if (!s) {
      k++;
      continue;
    }
    let e = k + 1;
    while (e < n - 1 && link(e) === s) e++;
    segs.push([k, e]);
    k = e;
  }
  // a turning colour is the last of one stretch and the first of the next: it goes to one of them
  for (let t = 0; t + 1 < segs.length; t++) {
    const a = segs[t];
    const b = segs[t + 1];
    if (a[1] !== b[0]) continue;
    const c = a[1];
    const lenA = a[1] - a[0] + 1;
    const lenB = b[1] - b[0] + 1;
    // keep as many colours in runs as can be, then the closer neighbour wins
    const kept = (x: number, y: number) => (x >= MIN_RUN ? x : 0) + (y >= MIN_RUN ? y : 0);
    const toA = kept(lenA, lenB - 1);
    const toB = kept(lenA - 1, lenB);
    if (toA > toB || (toA === toB && abGap(labs[c - 1], labs[c]) <= abGap(labs[c], labs[c + 1]))) b[0] = c + 1;
    else a[1] = c - 1;
  }
  return segs
    .filter(([s, e]) => e - s + 1 >= MIN_RUN)
    .map(([s, e]) => {
      const run = Array.from({ length: e - s + 1 }, (_, k) => s + k);
      return labs[e].L < labs[s].L ? run.reverse() : run;
    });
}

/**
 * Hue groups: greys together, other colours whose hue angles lie within 35° of the group's first. Each is sorted
 * dark to light and split where two neighbours differ too much in colourfulness to sit side by side in a ramp.
 */
function hueGroups(idx: number[], labs: Lab[]): number[][] {
  const grays = idx.filter((i) => labs[i].C < GRAY_C);
  const hued = idx.filter((i) => labs[i].C >= GRAY_C).sort((x, y) => labs[x].h - labs[y].h);
  const groups: number[][] = grays.length ? [grays] : [];
  if (hued.length) {
    // start after the widest gap round the colour wheel, so a group never straddles it
    let start = 0;
    let gap = -1;
    for (let k = 0; k < hued.length; k++) {
      const next = labs[hued[(k + 1) % hued.length]].h + (k + 1 === hued.length ? 360 : 0);
      const g = next - labs[hued[k]].h;
      if (g > gap) {
        gap = g;
        start = (k + 1) % hued.length;
      }
    }
    let cur: number[] = [];
    let first = 0;
    for (let k = 0; k < hued.length; k++) {
      const i = hued[(start + k) % hued.length];
      const h = labs[i].h;
      if (cur.length && (h - first + 360) % 360 > 35) {
        groups.push(cur);
        cur = [];
      }
      if (!cur.length) first = h;
      cur.push(i);
    }
    if (cur.length) groups.push(cur);
  }
  const out: number[][] = [];
  for (const g of groups) {
    g.sort((x, y) => labs[x].L - labs[y].L || labs[y].C - labs[x].C);
    let cur = [g[0]];
    for (let k = 1; k < g.length; k++) {
      if (abGap(labs[g[k - 1]], labs[g[k]]) > 0.18) {
        out.push(cur);
        cur = [];
      }
      cur.push(g[k]);
    }
    out.push(cur);
  }
  return out;
}

const HUE_NAMES: [number, string][] = [
  [20, 'Pink'], [45, 'Red'], [75, 'Orange'], [105, 'Yellow'], [135, 'Lime'], [165, 'Green'], [195, 'Teal'],
  [225, 'Cyan'], [265, 'Blue'], [300, 'Indigo'], [330, 'Purple'], [360, 'Magenta'],
];

/** A short name for a ramp from its middle colour: "Grays", "Browns", "Reds" and so on. */
export function rampName(colors: RGB[]): string {
  if (!colors.length) return 'Ramp';
  const labs = colors.map(labOf);
  const C = labs.reduce((s, l) => s + l.C, 0) / labs.length;
  if (C < GRAY_C) return 'Grays';
  const mid = labs[Math.floor(labs.length / 2)];
  // warm hues that are dull and dark read as browns
  if (mid.h >= 30 && mid.h < 95 && C < 0.11 && mid.L < 0.62) return 'Browns';
  const name = HUE_NAMES.find(([top]) => mid.h < top)?.[1] ?? 'Pink';
  return `${name}s`;
}

/** Makes names unique: a second "Reds" becomes "Reds 2". */
function uniqueNames(ramps: Ramp[]): Ramp[] {
  const seen = new Map<string, number>();
  return ramps.map((r) => {
    const n = (seen.get(r.name) ?? 0) + 1;
    seen.set(r.name, n);
    return n > 1 ? { ...r, name: `${r.name} ${n}` } : r;
  });
}

/**
 * The ramps in a palette, darkest colour first. When the palette is laid out in ramps (most pixel-art palettes are),
 * its runs are used: lightness moving one way, each colour close in hue and chroma to the one before. Colours outside
 * those runs, or every colour of a palette that isn't laid out that way, are grouped by hue (within about 35°; greys
 * together) and sorted by lightness. Colours alone in their group belong to no ramp. Each colour is in one ramp at most.
 */
export function detectRamps(palette: (string | RGB)[]): Ramp[] {
  const seen = new Set<number>();
  const cols: RGB[] = [];
  for (const p of palette) {
    const c = typeof p === 'string' ? parseHex(p) : p;
    if (!c || seen.has(packRGB(c))) continue;
    seen.add(packRGB(c));
    cols.push(c);
  }
  const labs = cols.map(labOf);
  let runs = orderRuns(labs);
  // a palette counts as laid out in ramps when its runs hold at least 40% of its colours
  if (runs.reduce((n, r) => n + r.length, 0) < cols.length * 0.4) runs = [];
  const used = new Set(runs.flat());
  const rest = cols.map((_, i) => i).filter((i) => !used.has(i));
  const groups = [...runs, ...hueGroups(rest, labs).filter((g) => g.length >= 2)];
  // in palette order of each ramp's first colour, so rows follow the palette
  groups.sort((x, y) => Math.min(...x) - Math.min(...y));
  return uniqueNames(groups.map((g) => {
    const rgbs = g.map((i) => cols[i]);
    return { name: rampName(rgbs), colors: rgbs.map(toHex) };
  }));
}

/** Where a colour sits in a set of ramps. */
export interface RampHit {
  /** Index of the ramp in the list. */
  ramp: number;
  /** Index of the colour in the ramp, 0 = darkest. */
  index: number;
}

/**
 * Looks colours up in a set of ramps (exact colours only). A colour listed in more than one ramp belongs to the
 * first. Ramps keep their colours as RGB, darkest first.
 */
export class RampLookup {
  readonly ramps: RGB[][];
  private at = new Map<number, RampHit>();

  constructor(ramps: readonly Ramp[]) {
    this.ramps = ramps.map((r) => r.colors.map((c) => parseHex(c)).filter((c): c is RGB => !!c));
    this.ramps.forEach((cols, ramp) =>
      cols.forEach((c, index) => {
        const k = packRGB(c);
        if (!this.at.has(k)) this.at.set(k, { ramp, index });
      }),
    );
  }

  get size(): number {
    return this.ramps.length;
  }

  /** The ramp and place of a colour, or null when it is in no ramp. */
  find(c: RGB): RampHit | null {
    return this.at.get(packRGB(c)) ?? null;
  }

  /** Like find, for a colour packed as 0xRRGGBB (see packRGB). */
  findPacked(rgb: number): RampHit | null {
    return this.at.get(rgb) ?? null;
  }

  /**
   * Like find, for the colour of a half see-through pixel (alpha 1–254) as a canvas gives it back. The canvas keeps
   * colours premultiplied by their alpha, so a faint pixel's colour comes back rounded, by up to about 128 / alpha in
   * each channel: the nearest ramp colour that close counts as its colour.
   */
  findFaint(c: RGB, alpha: number): RampHit | null {
    const hit = this.find(c);
    if (hit || alpha >= 255 || alpha < 1) return hit;
    const tol = Math.ceil(128 / alpha);
    let best: RampHit | null = null;
    let bd = Infinity;
    for (const [k, h] of this.at) {
      const d = Math.max(Math.abs(((k >> 16) & 255) - c.r), Math.abs(((k >> 8) & 255) - c.g), Math.abs((k & 255) - c.b));
      if (d <= tol && d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  /**
   * The colour `steps` places along its ramp from c (negative = darker), stopping at the ends; null when c is in no
   * ramp. At an end it gives c's own colour back.
   */
  step(c: RGB, steps: number): RGB | null {
    const hit = this.find(c);
    if (!hit) return null;
    const r = this.ramps[hit.ramp];
    const i = Math.max(0, Math.min(r.length - 1, hit.index + Math.round(steps)));
    return r[i];
  }
}
