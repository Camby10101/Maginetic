// Colour wheels for the colour picker, laid out as Aseprite lays out its own: the hue runs counter-clockwise, with green
// at the top of the RGB wheel and yellow at the top of the RYB (painter's) wheel, and saturation grows from grey in the
// middle to full at the rim. Harmonies are turns around the wheel itself, so on the RYB wheel they are the painter's
// (red's complement is green, blue's is orange). The normal-map wheel shows the directions a surface can face, seen
// from the front, packed into RGB the way normalMap() packs them, so normals painted by hand agree with generated ones.
import { hsvToRgb, type HSV, type RGB } from './color';

/** The colour wheels: hue and saturation in RGB or RYB, or the directions of a normal map. */
export type WheelModel = 'rgb' | 'ryb' | 'normal';
/** The wheels whose colours have a hue. */
export type HueWheel = Exclude<WheelModel, 'normal'>;

/** A point on a wheel, in radii from its middle: x to the right and y down, as on screen. */
export interface WheelPoint {
  x: number;
  y: number;
}

const DEG = Math.PI / 180;
const wrap = (a: number) => ((a % 360) + 360) % 360;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Points this close to the middle (in radii) count as the middle itself: a click there gives a true grey, or the flat
 * normal (128, 128, 255), rather than a colour a hair off it.
 */
export const CENTRE_SNAP = 1 / 64;

// ---------- RYB ----------

/**
 * The HSV hue of a hue of the RYB wheel, as Aseprite maps them: red at 0°, orange at 60°, yellow at 120°, green at
 * 180°, blue at 240° and purple (magenta) at 300°. Red to yellow takes a third of the wheel, as painters see it.
 */
export function rybToHue(ryb: number): number {
  const a = wrap(ryb);
  if (a < 120) return a / 2;
  if (a < 180) return a - 60;
  if (a < 240) return 120 + (a - 180) * 2;
  return a;
}

/** The RYB wheel's hue of an HSV hue (rybToHue the other way). */
export function hueToRyb(hue: number): number {
  const h = wrap(hue);
  if (h < 60) return h * 2;
  if (h < 120) return h + 60;
  if (h < 240) return 180 + (h - 120) / 2;
  return h;
}

/** The HSV hue at a hue of the wheel: the same on the RGB wheel, mapped on the RYB one. */
export const hueOnWheel = (model: HueWheel, angle: number) => (model === 'ryb' ? rybToHue(angle) : wrap(angle));

/** The wheel's own hue of an HSV hue. */
export const wheelHueOf = (model: HueWheel, hue: number) => (model === 'ryb' ? hueToRyb(hue) : wrap(hue));

// ---------- geometry ----------

/**
 * The wheel's hue at a point: counter-clockwise, with 0° a little below the right (30° clockwise from it), so that
 * 120° is at the top. The middle has no direction and reads as 30°.
 */
export function wheelAngle(p: WheelPoint): number {
  return wrap(Math.atan2(-p.y, p.x) / DEG + 30);
}

/** The point at a hue of the wheel and a distance from the middle (in radii). */
export function wheelPointAt(angle: number, r: number): WheelPoint {
  const a = (angle - 30) * DEG;
  return { x: Math.cos(a) * r, y: -Math.sin(a) * r };
}

/** Discrete wheels pick from 12 directions, 30° apart, the first pointing right. */
const snapDirection = (deg: number) => wrap(Math.round(deg / 30) * 30);

/** Discrete wheels pick from 6 rings: a grey (or flat) middle and five steps out to the rim, as Aseprite's. */
const ring = (d: number) => Math.min(5, Math.floor(clamp01(d) * 6));

/**
 * The colour picked at a point of the RGB or RYB wheel, with value v: hue by direction, saturation by distance from the
 * middle (points past the rim count as on it). A discrete wheel snaps the hue to every 30° and the saturation to
 * fifths, so every pick lands in the middle of the cell drawn under the pointer.
 */
export function wheelColor(model: HueWheel, p: WheelPoint, v: number, discrete = false): HSV {
  const d = Math.min(1, Math.hypot(p.x, p.y));
  // (the wheel's hues are 30° round from the screen's directions, so they snap to the same 12 directions)
  if (discrete) return { h: hueOnWheel(model, snapDirection(wheelAngle(p))), s: ring(d) / 5, v };
  return { h: hueOnWheel(model, wheelAngle(p)), s: d < CENTRE_SNAP ? 0 : d, v };
}

/** Where a colour sits on the RGB or RYB wheel (its value aside). */
export function wheelPoint(model: HueWheel, c: HSV): WheelPoint {
  return wheelPointAt(wheelHueOf(model, c.h), clamp01(c.s));
}

// ---------- harmonies ----------

export type HarmonyId = 'none' | 'complementary' | 'monochromatic' | 'analogous' | 'split' | 'triadic' | 'tetradic' | 'square';

export interface Harmony {
  id: HarmonyId;
  label: string;
  /** Each colour's turn from the base colour around the wheel, in degrees (the base first). */
  turns: number[];
  /** Each colour's saturation, times the base colour's. */
  sat: number[];
}

/** The harmonies, as in Aseprite. Every colour keeps the base colour's value. */
export const HARMONIES: Harmony[] = [
  { id: 'none', label: 'None', turns: [0], sat: [1] },
  { id: 'complementary', label: 'Complementary', turns: [0, 180], sat: [1, 1] },
  { id: 'monochromatic', label: 'Monochromatic', turns: [0, 0], sat: [1, 0.5] },
  { id: 'analogous', label: 'Analogous', turns: [0, 30, -30], sat: [1, 1, 1] },
  { id: 'split', label: 'Split Complementary', turns: [0, 150, 210], sat: [1, 1, 1] },
  { id: 'triadic', label: 'Triadic', turns: [0, 120, 240], sat: [1, 1, 1] },
  { id: 'tetradic', label: 'Tetradic', turns: [0, 120, 180, 300], sat: [1, 1, 1, 1] },
  { id: 'square', label: 'Square', turns: [0, 90, 180, 270], sat: [1, 1, 1, 1] },
];

/** A harmony by its id (an unknown id is no harmony). */
export const harmonyById = (id: string): Harmony => HARMONIES.find((x) => x.id === id) ?? HARMONIES[0];

/** The colours of a harmony of `base` on a wheel, the base first. */
export function harmonyColors(model: HueWheel, base: HSV, id: HarmonyId): HSV[] {
  const hm = harmonyById(id);
  const a0 = wheelHueOf(model, base.h);
  return hm.turns.map((t, i) => ({ h: t ? hueOnWheel(model, a0 + t) : wrap(base.h), s: clamp01(base.s * hm.sat[i]), v: base.v }));
}

/** A harmony's colours as RGB, each once, in order. */
export function harmonyRGB(model: HueWheel, base: HSV, id: HarmonyId): RGB[] {
  const out: RGB[] = [];
  for (const c of harmonyColors(model, base, id).map(hsvToRgb)) if (!out.some((o) => o.r === c.r && o.g === c.g && o.b === c.b)) out.push(c);
  return out;
}

// ---------- normal maps ----------

/** A component of a normal, -1 to 1, as a byte of a normal map, packed as normalMap() packs it. */
export const packNormal = (n: number) => Math.round((n * 0.5 + 0.5) * 255);

/** A byte of a normal map as a component of a normal, -1 to 1. */
export const unpackNormal = (b: number) => (b / 255) * 2 - 1;

/**
 * The normal-map colour at a point of the normal wheel. The wheel is the half of a sphere that faces the viewer, seen
 * from the front: its middle faces straight out, (128, 128, 255), its rim lies flat, and a point right of the middle
 * faces right. Green holds up, or down with flipY (DirectX, Unreal), as in normalMap(). Points past the rim count as on
 * it. A discrete wheel snaps to 12 directions and to 6 rings, from flat on to edge-on.
 */
export function normalAt(p: WheelPoint, flipY = false, discrete = false): RGB {
  let x = p.x;
  let y = -p.y;
  let d = Math.hypot(x, y);
  if (discrete) {
    d = ring(d) / 5;
    const a = snapDirection(Math.atan2(y, x) / DEG) * DEG;
    x = Math.cos(a) * d;
    y = Math.sin(a) * d;
  } else if (d < CENTRE_SNAP) {
    x = y = d = 0;
  } else if (d > 1) {
    x /= d;
    y /= d;
    d = 1;
  }
  const z = Math.sqrt(Math.max(0, 1 - d * d));
  return { r: packNormal(x), g: packNormal(flipY ? -y : y), b: packNormal(z) };
}

/** The unit normal a normal-map colour holds: x right, y up (down in the colour with flipY), z towards the viewer. */
export function unpackColor(c: RGB, flipY = false): { x: number; y: number; z: number } {
  const x = unpackNormal(c.r);
  const y = unpackNormal(c.g) * (flipY ? -1 : 1);
  const z = unpackNormal(c.b);
  const len = Math.hypot(x, y, z);
  return len < 1e-9 ? { x: 0, y: 0, z: 1 } : { x: x / len, y: y / len, z: z / len };
}

/** Where a normal-map colour sits on the normal wheel. A colour facing away from the viewer goes to the rim. */
export function normalPoint(c: RGB, flipY = false): WheelPoint {
  const n = unpackColor(c, flipY);
  if (n.z >= 0) return { x: n.x, y: -n.y };
  const flat = Math.hypot(n.x, n.y);
  return flat ? { x: n.x / flat, y: -n.y / flat } : { x: 0, y: 0 };
}

/**
 * Which way a normal-map colour faces: its direction around the wheel (0° right, 90° up, counter-clockwise) and its
 * tilt, from facing the viewer (0°) to lying flat, edge-on (90°).
 */
export function normalFacing(c: RGB, flipY = false): { angle: number; tilt: number } {
  const n = unpackColor(c, flipY);
  return { angle: wrap(Math.atan2(n.y, n.x) / DEG), tilt: Math.acos(Math.max(-1, Math.min(1, n.z))) / DEG };
}

// ---------- drawing ----------

/** How a wheel is drawn: its kind, the value of its colours (hue wheels), whether it is discrete, and green down. */
export interface WheelLook {
  model: WheelModel;
  value: number;
  discrete: boolean;
  flipY: boolean;
}

/** The point of a wheel `size` pixels across under the middle of pixel (px, py). */
export const pixelPoint = (px: number, py: number, size: number): WheelPoint => ({ x: ((px + 0.5) * 2) / size - 1, y: ((py + 0.5) * 2) / size - 1 });

/** The colour a click at a point of a wheel picks. */
export function colorAt(look: WheelLook, p: WheelPoint): RGB {
  return look.model === 'normal' ? normalAt(p, look.flipY, look.discrete) : hsvToRgb(wheelColor(look.model, p, look.value, look.discrete));
}

/**
 * A wheel `size` pixels across as RGBA pixels, row by row: each pixel whose middle is inside the circle has the colour
 * a click there picks, with a hard edge, and the rest stay clear.
 */
export function wheelPixels(size: number, look: WheelLook): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let py = 0; py < size; py++)
    for (let px = 0; px < size; px++) {
      const p = pixelPoint(px, py, size);
      if (p.x * p.x + p.y * p.y > 1) continue;
      const c = colorAt(look, p);
      const i = (py * size + px) * 4;
      out[i] = c.r;
      out[i + 1] = c.g;
      out[i + 2] = c.b;
      out[i + 3] = 255;
    }
  return out;
}
