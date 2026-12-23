// Shade from Light (Pixel › Shade from Light…): a first pass of shading for art in flat colours. Every colour is
// shaded along its ramp (the rows of the Swatches panel) as if a light shone on the sprite from one side: each part
// of one ramp is a rounded, bevelled or flat form of its own, joined to the form of the whole silhouette. It can only
// guess what the art shows from its shape, so the result is a start to refine by hand, not finished shading.
import { packRGB, unpackRGB, type RGB } from './color';
import { insideDistance } from './normalmap';
import { existingOutline } from './outline';
import type { Img } from './pixelscale';
import { shadeColor, type RampLookup } from './ramp';

export type ShadeForm = 'round' | 'chisel' | 'flat';

export interface ShadeOptions {
  /** Where the light comes from: degrees anticlockwise from the right (135 = top left). */
  light: number;
  /** How high the light stands, in degrees: low light leaves more in shadow, 90 shines straight at the picture. */
  elevation: number;
  /** Round parts curve like a ball or a tube, chiselled ones slope in straight bevels, flat ones only light their edges. */
  form: ShadeForm;
  /** Tones per colour, 2–5, the base colour included; 0 picks them by the art's size. */
  tones: number;
  /** How far light and shadow spread across the forms (1 is the usual amount). */
  strength: number;
  /** 0.1–1: how far in from its edges each part slopes, as a share of its depth (1 makes a dome). */
  bevel: number;
  /** 0–1: how much the parts follow the form of the whole silhouette rather than only their own. */
  unity: number;
  /** 0–1: how readily what faces the light most gets a highlight, a step past the lightest tone (0: none). */
  highlight: number;
  /** 0–1: how big highlights grow on bigger parts (0: one pixel each). */
  spot: number;
  /** Darken a part one step where another part stands next to it towards the light. */
  contact: boolean;
  /** Lighten the rim of the silhouette on the side away from the light by one step (reflected light). */
  rim: boolean;
  /** Recolour the outline where it faces the light one ramp step below the colour inside it (sel-out). */
  selout: boolean;
  /** Mix neighbouring tones in a 1-pixel checkerboard where they meet. */
  dither: boolean;
  /** Shade colours in no ramp with new hue-shifted colours; without it they stay as they are. */
  allowNew: boolean;
  ramps: RampLookup;
  /**
   * What the art looks like with every visible layer (line art on a layer of its own, say), the same size as the
   * image: forms, parts and the outline come from it, but only the image's own pixels are shaded.
   */
  shape?: Img | null;
  /** Document position of the image's top-left pixel, so dither patterns line up with the canvas. */
  x?: number;
  y?: number;
  /**
   * The part of the image that is the layer's own pixels, when past it the edge pixels are only carried on (the
   * surroundings a filter gets past the layer's edges): the art's size is measured inside it, and where the art meets
   * one of its sides with its outline, as a sprite standing on the canvas's edge does, the art ends there.
   */
  inside?: { x: number; y: number; w: number; h: number } | null;
}

export const SHADE_DEFAULTS: Omit<ShadeOptions, 'ramps'> = {
  light: 135,
  elevation: 45,
  form: 'round',
  tones: 0,
  strength: 1,
  bevel: 0.5,
  unity: 0.5,
  highlight: 0.5,
  spot: 0.5,
  contact: true,
  rim: false,
  selout: false,
  dither: false,
  allowNew: false,
};

export interface ShadeResult {
  img: Img;
  /** Colours of the art left as they are because they are in no ramp (none when new colours are allowed). */
  unramped: number;
  /** The tones each colour got (the base colour included). */
  tones: number;
  /** Pixels that changed. */
  changed: number;
}

/** Pixels at least this opaque count as art. */
const OPAQUE = 128;
/** Parts of at most this share of the art's pixels are details (2 pixels at least). */
const DETAIL = 0.015;

const N4: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Tones for art of this size (its longer side): 2 up to 16 px, 3 about 32, 4 from 48 to 64, 5 above. */
export function tonesForSize(size: number): number {
  return size <= 16 ? 2 : size <= 40 ? 3 : size <= 64 ? 4 : 5;
}

/** The bands a number of tones covers: shadows get the extra step when the count is even. */
export function bandRange(tones: number): [number, number] {
  const t = Math.max(2, Math.min(5, Math.round(tones)));
  const lights = Math.floor((t - 1) / 2);
  return [-(t - 1 - lights), lights];
}

/** Where the first band of light or shadow begins (0–1 of the way to facing straight at or away from the light). */
const FIRST_BAND = 0.2;

/** How many bands (up to `bands`) a pixel lies into the lit or the shaded side, measured 0–1 from the base colour. */
function stepUp(u: number, bands: number): number {
  if (u < FIRST_BAND || bands < 1) return 0;
  return Math.min(bands, 1 + Math.floor(((u - FIRST_BAND) / (1 - FIRST_BAND)) * bands));
}

/** The 8 directions as unit vectors, for snapping chiselled slopes. */
const DIRS8 = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

/** One colour's shades: a ramp it is in, or new shades made round it. */
interface Shades {
  /** The colours, darkest first. */
  cols: number[];
  /** Where each pixel colour of this kind sits. */
  index: Map<number, number>;
}

/** Labels the 4-connected regions of equal key (key -1 is no region). Returns the label per pixel and each region's size. */
function regions(key: Int32Array, w: number, h: number): { label: Int32Array; size: number[] } {
  const n = w * h;
  const label = new Int32Array(n).fill(-1);
  const size: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (key[s] < 0 || label[s] >= 0) continue;
    const id = size.length;
    let count = 0;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      count++;
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dx, dy] of N4) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (label[j] < 0 && key[j] === key[s]) {
          label[j] = id;
          stack.push(j);
        }
      }
    }
    size.push(count);
  }
  return { label, size };
}

/**
 * Shades art in flat colours by a light from one side, along the colours' ramps. Transparent pixels and the outline
 * stay as they are (unless sel-out recolours the outline on the lit side), as do colours in no ramp unless new colours
 * are allowed. The same picture and options always give the same result.
 */
export function shadeFromLight(img: Img, o: ShadeOptions): ShadeResult {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Uint8ClampedArray(data);
  const own = new Uint8Array(n);
  for (let i = 0; i < n; i++) own[i] = data[i * 4 + 3] >= OPAQUE ? 1 : 0;

  // the shape: these pixels, or everything visible when the shape comes from all layers
  const given: Img = o.shape && o.shape.width === w && o.shape.height === h ? o.shape : img;
  const own0 = o.inside ? clampRect(o.inside, w, h) : { x: 0, y: 0, w, h };
  const shapeImg = o.inside ? endAtOutline(given, own0) : given;
  const sd = shapeImg.data;
  const solid = new Uint8Array(n);
  const color = new Int32Array(n).fill(-1);
  // the art's size, measured on its own pixels: carried-on edges would make art at the canvas's edge seem bigger
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) {
    if (sd[i * 4 + 3] < OPAQUE) continue;
    solid[i] = 1;
    color[i] = (sd[i * 4] << 16) | (sd[i * 4 + 1] << 8) | sd[i * 4 + 2];
    const x = i % w;
    const y = (i / w) | 0;
    if (x < own0.x || y < own0.y || x >= own0.x + own0.w || y >= own0.y + own0.h) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const size = x1 < 0 ? 0 : Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const tones = o.tones >= 2 ? Math.min(5, Math.round(o.tones)) : tonesForSize(size);
  const result = (changed: number, unramped: number): ShadeResult => ({ img: { width: w, height: h, data: out }, unramped, tones, changed });
  if (!size) return result(0, 0);

  // the outline: not shaded, a boundary between parts; the outer outline (next to the background) bounds the silhouette
  const outline = existingOutline(shapeImg, solid);
  const outer = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!outline[i]) continue;
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1 && !outer[i]; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && !solid[yy * w + xx]) {
          outer[i] = 1;
          break;
        }
      }
  }

  // each colour's shades, and a key per pixel: pixels of one ramp (or one colour outside the ramps) make up parts
  const shades = new Map<number, Shades>();
  const shadesOf = new Map<number, Shades | null>();
  const keyOf = new Map<number, number>();
  const unrampedCols = new Set<number>();
  const kindOf = (c: number): Shades | null => {
    let s = shadesOf.get(c);
    if (s !== undefined) return s;
    const hit = o.ramps.findPacked(c);
    if (hit) {
      s = shades.get(hit.ramp) ?? null;
      if (!s) {
        const cols = o.ramps.ramps[hit.ramp].map(packRGB);
        s = { cols, index: new Map(cols.map((v, k) => [v, k])) };
        shades.set(hit.ramp, s);
      }
      keyOf.set(c, hit.ramp);
    } else {
      // not in a ramp: its own kind, shaded with new colours only when they are allowed
      keyOf.set(c, o.ramps.size + keyOf.size);
      s = o.allowNew ? freeShades(c) : null;
    }
    shadesOf.set(c, s);
    return s;
  };
  // the colours to shade: the image's own (they differ from the shape's only when it comes from all layers)
  const paint = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (own[i]) paint[i] = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2];
  for (let i = 0; i < n; i++) if (solid[i] && !outline[i]) kindOf(color[i]);
  // lines drawn inside the art in a dark colour of the ramp beside them (plank seams, folds) are kept, and divide parts
  const line = innerLines(color, solid, outline, w, h, (c) => o.ramps.findPacked(c));
  const key = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!solid[i] || outline[i] || line[i]) continue;
    key[i] = keyOf.get(color[i])!;
    if (own[i] && !kindOf(paint[i])) unrampedCols.add(paint[i]);
  }

  // parts; very small ones (an eye, a button) are details: they keep their colours and take the form of the part
  // round them instead of having one of their own
  const { label: part, size: partSize } = regions(key, w, h);
  const area = partSize.reduce((s, v) => s + v, 0);
  const detail = Math.max(2, Math.round(area * DETAIL));
  const host = partSize.map((_, p) => p);
  const shared = new Map<number, Map<number, number>>();
  for (let i = 0; i < n; i++) {
    const p = part[i];
    if (p < 0 || partSize[p] > detail) continue;
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy] of N4) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = part[yy * w + xx];
      if (q < 0 || q === p || partSize[q] <= detail) continue;
      const m = shared.get(p) ?? new Map<number, number>();
      m.set(q, (m.get(q) ?? 0) + 1);
      shared.set(p, m);
    }
  }
  for (const [p, m] of shared) {
    let best = -1;
    let most = 0;
    for (const [q, k] of m) if (k > most || (k === most && q < best)) [best, most] = [q, k];
    if (best >= 0) host[p] = best;
  }
  const form = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (part[i] >= 0) form[i] = host[part[i]];
  // an eye or a button drawn in the outline colour doesn't dent the form round it: for its height it counts as that part
  const body = fillHoles(form, solid, outer, w, h);

  // heights in pixels: the whole silhouette as one dome, each part with its own bevel
  const inner = new Uint8Array(n);
  for (let i = 0; i < n; i++) inner[i] = solid[i] && !outer[i] ? 1 : 0;
  const dWhole = insideDistance(inner, w, h);
  let depthWhole = 0;
  for (let i = 0; i < n; i++) if (inner[i] && dWhole[i] > depthWhole) depthWhole = dWhole[i];
  const isPart = new Uint8Array(n);
  for (let i = 0; i < n; i++) isPart[i] = body[i] >= 0 ? 1 : 0;
  const dPart = insideDistance(isPart, w, h, body);
  const depth = new Float32Array(partSize.length);
  for (let i = 0; i < n; i++) if (body[i] >= 0 && dPart[i] > depth[body[i]]) depth[body[i]] = dPart[i];

  const profile = o.form === 'chisel' ? (t: number) => t : (t: number) => Math.sqrt(1 - (1 - t) * (1 - t));
  const bevelOf = (d: number) => Math.max(1, d * Math.max(0.1, Math.min(1, o.bevel)));
  const flat = o.form === 'flat';
  const unity = flat ? 0 : Math.max(0, Math.min(1, o.unity));
  const bw = Math.max(1, depthWhole);
  const hWhole = new Float32Array(n);
  for (let i = 0; i < n; i++) if (inner[i]) hWhole[i] = profile(Math.min(1, dWhole[i] / bw)) * bw;
  const hPart = new Float32Array(n);
  if (!flat)
    for (let i = 0; i < n; i++) {
      const p = body[i];
      if (p < 0) continue;
      const b = bevelOf(depth[p]);
      hPart[i] = profile(Math.min(1, dPart[i] / b)) * b;
    }
  // distances step in eighths of a turn, so a dome made from them has facets: smoothing rounds them off
  if (o.form === 'round') {
    smooth(hWhole, inner, w, h, SMOOTH);
    smooth(hPart, body, w, h, SMOOTH);
  }

  // light: x right, y down, z towards the viewer
  const a = (o.light * Math.PI) / 180;
  const e = (Math.max(1, Math.min(89, o.elevation)) * Math.PI) / 180;
  const L = [Math.cos(a) * Math.cos(e), -Math.sin(a) * Math.cos(e), Math.sin(e)];
  const sinE = Math.sin(e);

  // how much each pixel faces the light, past what a surface facing the viewer gets (so that keeps the base colour)
  const lit = new Float32Array(n);
  const facing = new Float32Array(n);
  const W = (x: number, y: number) => hWhole[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let i = 0; i < n; i++) {
    const p = form[i];
    if (p < 0) continue;
    const x = i % w;
    const y = (i / w) | 0;
    // the part's own height counts only inside it: its edge drops away wherever another part begins
    const P = (xx: number, yy: number) => {
      xx = Math.min(w - 1, Math.max(0, xx));
      yy = Math.min(h - 1, Math.max(0, yy));
      const j = yy * w + xx;
      return body[j] === p ? hPart[j] : 0;
    };
    const H = (xx: number, yy: number) => unity * W(xx, yy) + (1 - unity) * P(xx, yy);
    let gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
    let gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8;
    if (flat) {
      // flat parts face the viewer; only their 1-pixel edge turns away, at 45°
      gx = gy = 0;
      if (dPart[i] < 1.5) {
        const D = (xx: number, yy: number) => {
          xx = Math.min(w - 1, Math.max(0, xx));
          yy = Math.min(h - 1, Math.max(0, yy));
          const j = yy * w + xx;
          return body[j] === p ? Math.min(2, dPart[j]) : 0;
        };
        const ex = D(x + 1, y) - D(x - 1, y) + (D(x + 1, y - 1) + D(x + 1, y + 1) - D(x - 1, y - 1) - D(x - 1, y + 1)) / 2;
        const ey = D(x, y + 1) - D(x, y - 1) + (D(x - 1, y + 1) + D(x + 1, y + 1) - D(x - 1, y - 1) - D(x + 1, y - 1)) / 2;
        const len = Math.hypot(ex, ey);
        if (len > 1e-6) {
          gx = ex / len;
          gy = ey / len;
        }
      }
    }
    if (o.form !== 'round') {
      // straight bevels: the slope turns to the nearest of 8 directions, so each side of a part is one plane
      const len = Math.hypot(gx, gy);
      if (len > 1e-6) {
        let best = 0;
        let bd = -2;
        for (let k = 0; k < 8; k++) {
          const dd = (DIRS8[k][0] * gx + DIRS8[k][1] * gy) / len;
          if (dd > bd) [best, bd] = [k, dd];
        }
        gx = DIRS8[best][0] * len;
        gy = DIRS8[best][1] * len;
      }
    }
    const nl = Math.hypot(gx, gy, 1);
    const f = (-gx * L[0] - gy * L[1] + L[2]) / nl;
    facing[i] = f;
    lit[i] = f - sinE;
  }

  // bands of tone, then highlights on what faces the light most. The lit side only spans 1 − sin e of facing and the
  // shaded side 1 + sin e, so each is measured on its own scale (−1…1): a high light still gets a lit side
  const [lo, hi] = bandRange(tones);
  const band = new Int8Array(n);
  // 1.3: tuned on the tutorial art, so the usual strength spreads light and shadow about as far as shading by hand
  const st = Math.max(0.05, o.strength) * 1.3;
  for (let i = 0; i < n; i++) {
    if (form[i] < 0) continue;
    const u = (lit[i] >= 0 ? lit[i] / (1 - sinE) : lit[i] / (1 + sinE)) * st;
    band[i] = u >= 0 ? stepUp(u, hi) : -stepUp(-u, -lo);
  }
  const peak = new Uint8Array(n);
  if (o.highlight > 0) {
    // per part, the pixels facing the light most closely, if they face it closely enough at all; the spot grows with
    // the part (5 pixels on a 24 px ball at the usual size)
    const hl = Math.min(1, o.highlight);
    const cut = sinE + (1 - sinE) * (1 - 0.3 * hl);
    const want = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const p = form[i];
      // a highlight sits inside a form some pixels thick: on a thin part or right at an edge it reads as noise
      if (p < 0 || depth[p] < 2.5 || dPart[i] < 2 || facing[i] < cut || band[i] < hi) continue;
      const list = want.get(p) ?? [];
      list.push(i);
      want.set(p, list);
    }
    for (const [p, list] of want) {
      const room = Math.max(1, Math.round(depth[p] * depth[p] * 0.08 * Math.max(0, Math.min(1, o.spot))));
      list.sort((i, j) => facing[j] - facing[i] || i - j);
      for (const i of list.slice(0, room)) peak[i] = 1;
    }
  }

  cleanBands(band, form, w, h, size > 48 ? 3 : 2);

  // extras
  const isDetail = (i: number) => part[i] >= 0 && partSize[part[i]] <= detail;
  const extra = new Int8Array(n);
  if (o.contact) {
    // another part next to this one towards the light shades it, as the hair shades a face (2 pixels deep on bigger art)
    const toward = (((Math.round(o.light / 45) % 8) + 8) % 8) * (Math.PI / 4);
    const sx = Math.round(Math.cos(toward));
    const sy = Math.round(-Math.sin(toward));
    const reach = size > 40 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const p = form[i];
      if (p < 0 || isDetail(i)) continue;
      const x = i % w;
      const y = (i / w) | 0;
      for (let step = 1; step <= reach; step++) {
        const xx = x + sx * step;
        const yy = y + sy * step;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
        const j = yy * w + xx;
        // the art's outer edge is no other part: only parts inside the silhouette, and lines between them, cast
        if (!solid[j] || outer[j]) break;
        if (body[j] !== p && !isDetail(j)) {
          extra[i] = -1;
          break;
        }
      }
    }
  }
  if (o.rim) {
    // the rim of the silhouette that faces away from the light catches some light reflected from behind
    for (let i = 0; i < n; i++) {
      if (form[i] < 0 || extra[i]) continue;
      const x = i % w;
      const y = (i / w) | 0;
      let edge = false;
      for (const [dx, dy] of N4) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (!solid[j] || outer[j]) edge = true;
      }
      if (!edge) continue;
      const gx = W(x + 1, y) - W(x - 1, y);
      const gy = W(x, y + 1) - W(x, y - 1);
      const len = Math.hypot(gx, gy);
      // facing away from the light: the slope falls away from it, so the height rises towards it
      if (len > 1e-6 && (gx * Math.cos(a) - gy * Math.sin(a)) / len > 0.5) extra[i] = 1;
    }
  }

  // colours
  let changed = 0;
  const put = (i: number, c: number) => {
    const q = i * 4;
    const r = (c >> 16) & 255;
    const g = (c >> 8) & 255;
    const b = c & 255;
    if (out[q] === r && out[q + 1] === g && out[q + 2] === b) return;
    out[q] = r;
    out[q + 1] = g;
    out[q + 2] = b;
    changed++;
  };
  const tone = (c: number, b: number): number => {
    const s = shadesOf.get(c);
    if (!s) return c;
    const at = s.index.get(c)!;
    return s.cols[Math.max(0, Math.min(s.cols.length - 1, at + b))];
  };
  const ox = o.x ?? 0;
  const oy = o.y ?? 0;
  // contact shadows and rim light stay within the tones; only a highlight goes one past the lightest
  const finalBand = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (form[i] < 0) continue;
    const b = Math.max(lo, Math.min(hi, band[i] + extra[i]));
    finalBand[i] = peak[i] && b === hi ? hi + 1 : b;
  }
  for (let i = 0; i < n; i++) {
    if (!own[i] || form[i] < 0 || isDetail(i)) continue;
    let b = finalBand[i];
    if (o.dither) {
      // a checkerboard step into the next tone down where a lighter tone meets a darker one
      const x = i % w;
      const y = (i / w) | 0;
      if (((x + ox + y + oy) & 1) === 0)
        for (const [dx, dy] of N4) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (form[j] === form[i] && finalBand[j] < b) {
            b = finalBand[j];
            break;
          }
        }
    }
    put(i, tone(paint[i], b));
  }

  if (o.selout) {
    // the outline where it faces the light: one step below the shaded colour it borders
    for (let i = 0; i < n; i++) {
      if (!own[i] || !outer[i]) continue;
      const x = i % w;
      const y = (i / w) | 0;
      let best = -1;
      let votes = 0;
      const seen = new Map<number, number>();
      for (const [dx, dy] of N4) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (!own[j] || form[j] < 0 || !shadesOf.get(paint[j])) continue;
        // the light side: the art lies away from the light, so the light falls on this edge
        if (-(dx * Math.cos(a) - dy * Math.sin(a)) < 0.5) continue;
        const c = (out[j * 4] << 16) | (out[j * 4 + 1] << 8) | out[j * 4 + 2];
        const v = (seen.get(c) ?? 0) + 1;
        seen.set(c, v);
        if (v > votes) [best, votes] = [c, v];
      }
      if (best < 0) continue;
      const below = shadedStep(best, -1, shadesOf);
      if (below !== best) put(i, below);
    }
  }

  return result(changed, unrampedCols.size);
}

/** A shaded colour moved `steps` along its kind's shades (a colour the shading put down is in the same list). */
function shadedStep(c: number, steps: number, shadesOf: Map<number, Shades | null>): number {
  for (const s of shadesOf.values()) {
    const at = s?.index.get(c);
    if (s && at !== undefined) return s.cols[Math.max(0, Math.min(s.cols.length - 1, at + steps))];
  }
  return c;
}

/** Shades for a colour in no ramp: two new ones each way, hue-shifted as the pencil's free shading does. */
function freeShades(c: number): Shades {
  const base = unpackRGB(c);
  const d1 = shadeColor(base, -1);
  const d2 = shadeColor(d1, -1);
  const l1 = shadeColor(base, 1);
  const l2 = shadeColor(l1, 1);
  const cols = [d2, d1, base, l1, l2].map((x: RGB) => packRGB(x));
  const index = new Map<number, number>();
  cols.forEach((v, k) => {
    if (!index.has(v)) index.set(v, k);
  });
  index.set(c, 2);
  return { cols, index };
}

type Box = { x: number; y: number; w: number; h: number };

/** A rectangle cut to a w × h image. */
function clampRect(r: Box, w: number, h: number): Box {
  const x = Math.max(0, Math.min(w, Math.round(r.x)));
  const y = Math.max(0, Math.min(h, Math.round(r.y)));
  return { x, y, w: Math.max(0, Math.min(w, Math.round(r.x + r.w)) - x), h: Math.max(0, Math.min(h, Math.round(r.y + r.h)) - y) };
}

/**
 * The picture with its carried-on surroundings (everything past `r`) see-through on each side where the art meets r's
 * edge with its outline: there the art ends, as a sprite standing on the canvas's edge does, rather than going on as
 * a thick bar of outline that would make it look like the middle of something taller. Where the art meets the edge
 * with anything else (a tile, a background, a body the canvas cuts off), it does go on, as it is carried on.
 */
function endAtOutline(img: Img, r: Box): Img {
  const { width: w, height: h, data } = img;
  const rx1 = r.x + r.w;
  const ry1 = r.y + r.h;
  if ((r.x <= 0 && r.y <= 0 && rx1 >= w && ry1 >= h) || !r.w || !r.h) return img;
  // the outline the art has with nothing past r
  const cut = new Uint8ClampedArray(data.length);
  const solid = new Uint8Array(w * h);
  for (let y = r.y; y < ry1; y++) {
    cut.set(data.subarray((y * w + r.x) * 4, (y * w + rx1) * 4), (y * w + r.x) * 4);
    for (let x = r.x; x < rx1; x++) solid[y * w + x] = data[(y * w + x) * 4 + 3] >= OPAQUE ? 1 : 0;
  }
  const outline = existingOutline({ width: w, height: h, data: cut }, solid);
  // a side ends the art when there is something past it and most of the art along it is outline
  const ends = (past: boolean, x: number, y: number, dx: number, dy: number, len: number) => {
    if (!past) return false;
    let art = 0;
    let line = 0;
    for (let k = 0; k < len; k++) {
      const i = (y + dy * k) * w + x + dx * k;
      if (!solid[i]) continue;
      art++;
      if (outline[i]) line++;
    }
    return art > 0 && line * 2 >= art;
  };
  const left = ends(r.x > 0, r.x, r.y, 0, 1, r.h);
  const right = ends(rx1 < w, rx1 - 1, r.y, 0, 1, r.h);
  const top = ends(r.y > 0, r.x, r.y, 1, 0, r.w);
  const bottom = ends(ry1 < h, r.x, ry1 - 1, 1, 0, r.w);
  if (!left && !right && !top && !bottom) return img;
  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if ((left && x < r.x) || (right && x >= rx1) || (top && y < r.y) || (bottom && y >= ry1)) out.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4);
  return { width: w, height: h, data: out };
}

/**
 * Lines drawn inside the art: pixels of strokes one pixel thick (in no 2 × 2 block of their colour, two pixels at
 * least) next to a colour of the same ramp at least two steps lighter, such as the seams between a crate's planks.
 */
function innerLines(color: Int32Array, solid: Uint8Array, outline: Uint8Array, w: number, h: number, find: (c: number) => { ramp: number; index: number } | null): Uint8Array {
  const n = w * h;
  const ok = (i: number) => solid[i] && !outline[i];
  const same = (x: number, y: number, c: number) => x >= 0 && y >= 0 && x < w && y < h && ok(y * w + x) && color[y * w + x] === c;
  const cand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!ok(i)) continue;
    const hit = find(color[i]);
    if (!hit) continue;
    const c = color[i];
    const x = i % w;
    const y = (i / w) | 0;
    let block = false;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
      if (same(x + dx, y, c) && same(x, y + dy, c) && same(x + dx, y + dy, c)) block = true;
    if (block) continue;
    let lighter = false;
    for (let dy = -1; dy <= 1 && !lighter; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h || !ok(yy * w + xx)) continue;
        const q = find(color[yy * w + xx]);
        if (q && q.ramp === hit.ramp && q.index >= hit.index + 2) {
          lighter = true;
          break;
        }
      }
    if (lighter) cand[i] = 1;
  }
  // a lone dark pixel is a detail, not a line
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!cand[i]) continue;
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1 && !out[i]; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h && cand[yy * w + xx] && color[yy * w + xx] === color[i]) {
          out[i] = 1;
          break;
        }
      }
  }
  return out;
}

/** Passes of smoothing on round heights: enough to round off the facets of chamfer distances. */
const SMOOTH = 2;

/**
 * Blurs a height field within each region of `label` (3 × 3 box, `passes` times): neighbours in another region count
 * as height 0, which keeps each region's edge where it is.
 */
function smooth(f: Float32Array, label: Int32Array | Uint8Array, w: number, h: number, passes: number) {
  const tmp = new Float32Array(f.length);
  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const l = label[i];
        if (label instanceof Int32Array ? l < 0 : !l) continue;
        let s = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.min(w - 1, Math.max(0, x + dx));
            const yy = Math.min(h - 1, Math.max(0, y + dy));
            const j = yy * w + xx;
            if (label[j] === l) s += f[j];
          }
        tmp[i] = s / 9;
      }
    for (let i = 0; i < f.length; i++) if (label instanceof Int32Array ? label[i] >= 0 : label[i]) f[i] = tmp[i];
  }
}

/**
 * The parts with their holes filled: groups of pixels inside the silhouette in no part (an eye in the outline colour,
 * a short line) that border one part for at least 3/4 of their edge join it. Lines between two parts still divide them.
 */
function fillHoles(form: Int32Array, solid: Uint8Array, outer: Uint8Array, w: number, h: number): Int32Array {
  const n = w * h;
  const out = new Int32Array(form);
  const key = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (solid[i] && !outer[i] && form[i] < 0) key[i] = 0;
  const { label, size } = regions(key, w, h);
  const border = size.map(() => new Map<number, number>());
  for (let i = 0; i < n; i++) {
    const l = label[i];
    if (l < 0) continue;
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy] of N4) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const p = form[yy * w + xx];
      if (p >= 0) border[l].set(p, (border[l].get(p) ?? 0) + 1);
    }
  }
  const into = border.map((m) => {
    let best = -1;
    let most = 0;
    let total = 0;
    for (const [p, k] of m) {
      total += k;
      if (k > most || (k === most && p < best)) [best, most] = [p, k];
    }
    return most * 4 >= total * 3 ? best : -1;
  });
  for (let i = 0; i < n; i++) if (label[i] >= 0 && into[label[i]] >= 0) out[i] = into[label[i]];
  return out;
}

/**
 * Tidies the bands inside each part: a pixel most of whose neighbours (3 of 4) are in another band joins it, then
 * patches smaller than `min` pixels join the band they share the most border with.
 */
function cleanBands(band: Int8Array, part: Int32Array, w: number, h: number, min: number) {
  const n = w * h;
  const next = new Int8Array(band);
  for (let i = 0; i < n; i++) {
    if (part[i] < 0) continue;
    const x = i % w;
    const y = (i / w) | 0;
    const votes = new Map<number, number>();
    let count = 0;
    for (const [dx, dy] of N4) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (part[j] !== part[i]) continue;
      count++;
      if (band[j] !== band[i]) votes.set(band[j], (votes.get(band[j]) ?? 0) + 1);
    }
    for (const [b, v] of votes) if (v >= 3 && v * 4 >= count * 3) next[i] = b;
  }
  band.set(next);
  if (min < 2) return;
  // patches of one band within one part
  const key = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (part[i] >= 0) key[i] = part[i] * 16 + band[i] + 8;
  const { label, size } = regions(key, w, h);
  const small = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const l = label[i];
    if (l < 0 || size[l] >= min) continue;
    const list = small.get(l) ?? [];
    list.push(i);
    small.set(l, list);
  }
  for (const list of small.values()) {
    const border = new Map<number, number>();
    for (const i of list) {
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dx, dy] of N4) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (part[j] !== part[i] || band[j] === band[i]) continue;
        border.set(band[j], (border.get(band[j]) ?? 0) + 1);
      }
    }
    let best = 0;
    let most = 0;
    for (const [b, v] of border) if (v > most || (v === most && Math.abs(b) < Math.abs(best))) [best, most] = [b, v];
    if (most) for (const i of list) band[i] = best;
  }
}
