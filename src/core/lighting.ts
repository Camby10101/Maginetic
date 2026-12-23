// 2D lights for the Light Preview panel: coloured point lights shining on a sprite through its normal map, the way
// Godot's PointLight2D, Laigter or SpriteIlluminator light one. Lambert diffuse light with a smooth falloff, an optional
// Blinn-Phong highlight, light bands for pixel art (each light stepped into a few levels) and lit colours snapped to a
// palette. Pure functions on RGBA pixel data, so the panel, Bake Light and the tests all light a sprite the same way.
import { parseHex, type RGB } from './color';
import { uid } from './events';
import { NORMAL_DEFAULTS, type NormalOptions } from './normalmap';
import { Matcher } from './palette';
import type { Img } from './pixelscale';

/** A point light. Positions and distances are in document pixels. */
export interface PointLight {
  id: string;
  /** Where it stands over the picture; it may stand outside the canvas. */
  x: number;
  y: number;
  /** How high it stands above the picture: a low light grazes the surface and picks out its bumps, a high one lights it face on. */
  height: number;
  /** How far it reaches: its light fades smoothly to nothing at this distance. */
  radius: number;
  /** '#rrggbb' */
  color: string;
  /** Brightness: at 1 a surface facing the light, right next to it, shows its own colour. */
  intensity: number;
  /** A light turned off keeps its settings but gives no light. */
  on: boolean;
}

/** How a normal map is made from the sprite (normalmap.ts); the green channel's direction doesn't matter there. */
export type NormalGen = Omit<NormalOptions, 'flipY'>;

/** Where the surface directions come from. */
export interface NormalSource {
  /** The id of a layer holding a normal map, or null to work one out from the sprite. */
  layer: string | null;
  /** The layer's green channel points down (DirectX, Unreal) rather than up (OpenGL: Godot, Unity). */
  flipY: boolean;
  gen: NormalGen;
}

/** A document's lights and how they light it. */
export interface Lighting {
  lights: PointLight[];
  /** The light that reaches everywhere, '#rrggbb', and how much of it there is (0–1). */
  ambient: string;
  ambientLevel: number;
  /** 0–1: how bright the shiny highlights are (0: none). */
  specular: number;
  /** How many steps each light falls off in, for pixel art (0: smoothly). */
  bands: number;
  /** Snap the lit colours to the document's palette. */
  snap: boolean;
  normals: NormalSource;
}

export const MAX_LIGHTS = 8;

/** Colours new lights take in turn: a warm lamp, then colours that read well against it. */
export const LIGHT_COLORS = ['#ffe6bf', '#6fa8ff', '#ff6a55', '#7cf29a', '#c98bff', '#ffcf40', '#5ee8e8', '#ff8fcf'];

/** How sharp highlights are: higher is a smaller, glossier spot. */
const SHININESS = 24;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const WHITE: RGB = { r: 255, g: 255, b: 255 };

/** Where new lights go in turn, as fractions of the canvas: round the sprite, starting top left. */
const SPOTS: [number, number][] = [
  [0.2, 0.2],
  [0.85, 0.8],
  [0.85, 0.2],
  [0.15, 0.85],
  [0.5, 0.05],
  [0.5, 0.95],
  [0.05, 0.5],
  [0.95, 0.5],
];

/** A light of the size that suits a canvas w × h, at (x, y). */
export function makeLight(w: number, h: number, x: number, y: number, color: string, id = uid('P')): PointLight {
  const s = Math.max(1, w, h);
  return { id, x: Math.round(x), y: Math.round(y), height: Math.max(2, Math.round(s * 0.3)), radius: Math.max(4, Math.round(s * 1.1)), color, intensity: 1, on: true };
}

/**
 * What a document that was never lit is lit with: one warm light at the top left, a dim white ambient light, and
 * normals from `normalLayer` (a layer with "normal" in its name, say) or else worked out from the sprite.
 */
export function defaultLighting(w: number, h: number, normalLayer: string | null): Lighting {
  return {
    lights: [makeLight(w, h, w * SPOTS[0][0], h * SPOTS[0][1], LIGHT_COLORS[0], 'light-1')],
    ambient: '#ffffff',
    ambientLevel: 0.3,
    specular: 0,
    bands: 0,
    snap: false,
    normals: { layer: normalLayer, flipY: false, gen: { source: NORMAL_DEFAULTS.source, bevel: NORMAL_DEFAULTS.bevel, strength: NORMAL_DEFAULTS.strength, smooth: NORMAL_DEFAULTS.smooth } },
  };
}

/** The next light to add (in a colour not used yet, at the next spot round the sprite, or at `at`), or null when there are MAX_LIGHTS. */
export function nextLight(l: Lighting, w: number, h: number, at?: { x: number; y: number }): PointLight | null {
  if (l.lights.length >= MAX_LIGHTS) return null;
  const used = new Set(l.lights.map((p) => p.color.toLowerCase()));
  const color = LIGHT_COLORS.find((c) => !used.has(c)) ?? LIGHT_COLORS[l.lights.length % LIGHT_COLORS.length];
  const [fx, fy] = SPOTS[l.lights.length % SPOTS.length];
  return makeLight(w, h, at ? at.x : w * fx, at ? at.y : h * fy, color);
}

/** A deep copy (history states never share lights with the document). */
export function cloneLighting(l: Lighting): Lighting;
export function cloneLighting(l: Lighting | null): Lighting | null;
export function cloneLighting(l: Lighting | null): Lighting | null {
  return l && { ...l, lights: l.lights.map((p) => ({ ...p })), normals: { ...l.normals, gen: { ...l.normals.gen } } };
}

export const sameLighting = (a: Lighting | null, b: Lighting | null) => JSON.stringify(a) === JSON.stringify(b);

/** A light's strength (0–1) stepped into `bands` levels, to the nearest one; 0 bands leaves it smooth. */
export function bandLevel(s: number, bands: number): number {
  return bands >= 1 ? Math.round(s * bands) / bands : s;
}

/**
 * The surface direction of each pixel of a normal map encoded as normalmap.ts encodes them ((n + 1) / 2 in RGB, green
 * up unless flipY), as unit vectors in picture space (x right, y down, z towards the viewer), three numbers a pixel.
 * Pixels the map leaves transparent face the viewer.
 */
export function decodeNormals(map: Img, flipY = false): Float32Array {
  const n = map.width * map.height;
  const d = map.data;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = 0;
    let y = 0;
    let z = 1;
    if (d[i * 4 + 3]) {
      x = d[i * 4] / 127.5 - 1;
      const g = d[i * 4 + 1] / 127.5 - 1;
      // green up means up on screen, where picture y runs down
      y = flipY ? g : -g;
      z = d[i * 4 + 2] / 127.5 - 1;
      const len = Math.hypot(x, y, z);
      if (len > 1e-6) {
        x /= len;
        y /= len;
        z /= len;
      } else {
        x = 0;
        y = 0;
        z = 1;
      }
    }
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

export interface LightOptions {
  /**
   * Pixels of the image per document pixel, across and down: a big picture is lit as a reduced copy, and the lights
   * move and shrink to match. 1 by default.
   */
  kx?: number;
  ky?: number;
  /** The palette lit colours snap to, when the lighting asks for it (an empty one leaves them alone). */
  palette?: RGB[] | null;
}

/**
 * The sprite `albedo` lit: its colours times the light reaching each pixel (the ambient light, plus each light's,
 * fading with distance and as the surface turns away from it), plus the lights' highlights. `normals` comes from
 * decodeNormals (null: a flat surface facing the viewer). Alpha is kept, so transparent pixels stay transparent.
 */
export function lightImage(albedo: Img, normals: Float32Array | null, l: Lighting, o: LightOptions = {}): Img {
  const { width: w, height: h, data: src } = albedo;
  const kx = o.kx ?? 1;
  const ky = o.ky ?? 1;
  const k = (kx + ky) / 2;
  const out = new Uint8ClampedArray(w * h * 4);
  const amb = parseHex(l.ambient) ?? WHITE;
  const level = clamp(Number(l.ambientLevel) || 0, 0, 1);
  const ar = (amb.r / 255) * level;
  const ag = (amb.g / 255) * level;
  const ab = (amb.b / 255) * level;
  const bands = clamp(Math.round(Number(l.bands) || 0), 0, 64);
  const spec = clamp(Number(l.specular) || 0, 0, 1);
  const lights = l.lights
    .filter((p) => p.on && p.intensity > 0 && p.radius > 0)
    .map((p) => {
      const c = parseHex(p.color) ?? WHITE;
      const r = p.radius * k;
      return { x: p.x * kx, y: p.y * ky, z: Math.max(0, p.height * k), r2: r * r, r: (c.r / 255) * p.intensity, g: (c.g / 255) * p.intensity, b: (c.b / 255) * p.intensity };
    });
  const pal = l.snap && o.palette?.length ? o.palette : null;
  const match = pal ? new Matcher(pal) : null;
  // the light reaching each pixel of a row, and the highlights on it
  const lr = new Float32Array(w);
  const lg = new Float32Array(w);
  const lb = new Float32Array(w);
  const sr = new Float32Array(w);
  const sg = new Float32Array(w);
  const sb = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    lr.fill(ar);
    lg.fill(ag);
    lb.fill(ab);
    if (spec) {
      sr.fill(0);
      sg.fill(0);
      sb.fill(0);
    }
    const py = y + 0.5;
    for (const L of lights) {
      const dy = L.y - py;
      const dy2 = dy * dy;
      if (dy2 >= L.r2) continue;
      // only the pixels of this row inside the light's circle
      const half = Math.sqrt(L.r2 - dy2);
      const x0 = Math.max(0, Math.floor(L.x - half - 0.5));
      const x1 = Math.min(w - 1, Math.ceil(L.x + half - 0.5));
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (!src[i * 4 + 3]) continue;
        const dx = L.x - (x + 0.5);
        const d2 = dx * dx + dy2;
        if (d2 >= L.r2) continue;
        // fades smoothly from full strength under the light to nothing at its radius
        const f = 1 - d2 / L.r2;
        const att = f * f;
        // the direction to the light (straight up when the light stands on the pixel itself)
        const len = Math.sqrt(d2 + L.z * L.z);
        let ux = 0;
        let uy = 0;
        let uz = 1;
        if (len > 1e-9) {
          ux = dx / len;
          uy = dy / len;
          uz = L.z / len;
        }
        let nx = 0;
        let ny = 0;
        let nz = 1;
        if (normals) {
          nx = normals[i * 3];
          ny = normals[i * 3 + 1];
          nz = normals[i * 3 + 2];
        }
        const ndl = nx * ux + ny * uy + nz * uz;
        if (ndl <= 0) continue;
        const s = bandLevel(att * ndl, bands);
        lr[x] += L.r * s;
        lg[x] += L.g * s;
        lb[x] += L.b * s;
        if (spec) {
          // Blinn-Phong, for a viewer looking straight at the picture: the half-way direction is light + (0, 0, 1)
          const hz = uz + 1;
          const hl = Math.sqrt(ux * ux + uy * uy + hz * hz);
          const ndh = (nx * ux + ny * uy + nz * hz) / hl;
          if (ndh > 0) {
            const p = bandLevel(att * spec * Math.pow(ndh, SHININESS), bands);
            sr[x] += L.r * p;
            sg[x] += L.g * p;
            sb[x] += L.b * p;
          }
        }
      }
    }
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      const a = src[j + 3];
      if (!a) continue;
      let r = src[j] * lr[x];
      let g = src[j + 1] * lg[x];
      let b = src[j + 2] * lb[x];
      if (spec) {
        r += sr[x] * 255;
        g += sg[x] * 255;
        b += sb[x] * 255;
      }
      if (match) {
        const c = pal![match.nearest(Math.round(r), Math.round(g), Math.round(b))];
        r = c.r;
        g = c.g;
        b = c.b;
      }
      out[j] = r;
      out[j + 1] = g;
      out[j + 2] = b;
      out[j + 3] = a;
    }
  }
  return { width: w, height: h, data: out };
}

// ---------- in .mgn files ----------

/** A document's lighting as .mgn keeps it (key "lighting" of document.json). */
export interface LightingJSON {
  lights: { x: number; y: number; height: number; radius: number; color: string; intensity: number; on?: boolean }[];
  ambient: string;
  ambientLevel: number;
  specular: number;
  bands: number;
  snap: boolean;
  /** The normal map layer, by its place in the document's layer list; missing: worked out from the sprite. */
  normalLayer?: number;
  flipY?: boolean;
  normalGen: NormalGen;
}

/** The lighting for a file; `layerIds` are the document's layers in file order. */
export function lightingToJSON(l: Lighting, layerIds: string[]): LightingJSON {
  const out: LightingJSON = {
    lights: l.lights.map(({ x, y, height, radius, color, intensity, on }) => ({ x, y, height, radius, color, intensity, ...(on ? {} : { on: false }) })),
    ambient: l.ambient,
    ambientLevel: l.ambientLevel,
    specular: l.specular,
    bands: l.bands,
    snap: l.snap,
    normalGen: { ...l.normals.gen },
  };
  const at = l.normals.layer ? layerIds.indexOf(l.normals.layer) : -1;
  if (at >= 0) out.normalLayer = at;
  if (l.normals.flipY) out.flipY = true;
  return out;
}

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);

/**
 * The lighting a file keeps, checked: values out of range are brought into it and anything unreadable falls back to
 * the defaults. Null when the file has none. `layerIds` are the opened document's layers in file order.
 */
export function lightingFromJSON(v: unknown, layerIds: string[], w: number, h: number): Lighting | null {
  if (!v || typeof v !== 'object') return null;
  const j = v as Partial<LightingJSON>;
  const base = defaultLighting(w, h, null);
  const far = 16 * Math.max(1, w, h);
  const lights = (Array.isArray(j.lights) ? j.lights : []).slice(0, MAX_LIGHTS).flatMap((p) => {
    if (!p || typeof p !== 'object') return [];
    const def = makeLight(w, h, 0, 0, LIGHT_COLORS[0]);
    return [
      {
        id: uid('P'),
        x: num(p.x, def.x, -far, far),
        y: num(p.y, def.y, -far, far),
        height: num(p.height, def.height, 0, far),
        radius: num(p.radius, def.radius, 1, far),
        color: hex(p.color, LIGHT_COLORS[0]),
        intensity: num(p.intensity, 1, 0, 16),
        on: p.on !== false,
      },
    ];
  });
  const g = j.normalGen && typeof j.normalGen === 'object' ? j.normalGen : base.normals.gen;
  const li = typeof j.normalLayer === 'number' && Number.isInteger(j.normalLayer) ? layerIds[j.normalLayer] ?? null : null;
  return {
    lights,
    ambient: hex(j.ambient, base.ambient),
    ambientLevel: num(j.ambientLevel, base.ambientLevel, 0, 1),
    specular: num(j.specular, 0, 0, 1),
    bands: Math.round(num(j.bands, 0, 0, 16)),
    snap: j.snap === true,
    normals: {
      layer: li,
      flipY: j.flipY === true,
      gen: {
        source: g.source === 'brightness' || g.source === 'both' ? g.source : 'bevel',
        bevel: num(g.bevel, NORMAL_DEFAULTS.bevel, 1, 64),
        strength: num(g.strength, NORMAL_DEFAULTS.strength, 0, 40),
        smooth: num(g.smooth, NORMAL_DEFAULTS.smooth, 0, 16),
      },
    },
  };
}
