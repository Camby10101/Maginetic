// Colour ramps for pixel art: hue-shifted shades of one colour, smooth blends between two, and
// shading along a palette (the next darker or lighter swatch that suits a colour).
import { clamp255, hsvToRgb, luma, rgbToHsv, type RGB } from './color';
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
