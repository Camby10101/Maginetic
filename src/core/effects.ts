// Live layer effects (Layer › Layer Effects…): an outline, a drop shadow, an outer glow and a color overlay, made from
// a layer's pixels each time it draws, so they follow every edit. The pixel maths works on ImageData-like images, so it
// runs (and is tested) without a canvas; the compositor feeds it each layer's pixels (see compositor.ts).
//
// Bottom to top the effects stack as: drop shadow, glow, the layer's pixels, color overlay, outline. Outline, shadow
// spread and the glow's reach grow the layer's shape (its pixels with any alpha) by whole pixels, with no
// anti-aliasing.

/** Pixels as ImageData holds them: RGBA, 4 bytes a pixel, row by row. */
export interface FxImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type OutlinePosition = 'outside' | 'inside' | 'center';
export type OverlayBlend = 'normal' | 'multiply' | 'screen' | 'overlay';

/** A hard outline around the layer's shape: outside it, just inside its edge, or straddling the edge. */
export interface OutlineFx {
  on: boolean;
  /** '#rrggbb'. */
  color: string;
  position: OutlinePosition;
  /** 1–4 pixels. */
  width: number;
  /** Square corners grow to all 8 neighbours (diagonals too); round ones grow in a circle (4 neighbours at 1 px). */
  corners: 'square' | 'round';
}

/** A copy of the layer's shape in one color, moved by whole pixels, under the layer. */
export interface ShadowFx {
  on: boolean;
  color: string;
  /** 0–1. */
  opacity: number;
  /** −64…64 pixels. */
  x: number;
  y: number;
  /** Grows the shadow's shape by 0–4 pixels, hard-edged. */
  spread: number;
}

/** A soft glow around the layer's shape, under the layer. */
export interface GlowFx {
  on: boolean;
  color: string;
  opacity: number;
  /** How far it reaches, 1–16 pixels. */
  size: number;
}

/** Colors the layer's own pixels, keeping their alpha. */
export interface OverlayFx {
  on: boolean;
  color: string;
  opacity: number;
  blend: OverlayBlend;
}

/** A layer's effects. Each keeps its settings while switched off. */
export interface LayerEffects {
  outline: OutlineFx;
  shadow: ShadowFx;
  glow: GlowFx;
  overlay: OverlayFx;
}

/** How effects keep to an Indexed Color or Grayscale document: colors through `color`, and `hard` alpha (0 or 255 only). */
export interface FxOptions {
  /** A color (0xRRGGBB) in the document's colors. */
  color?: (c: number) => number;
  /** Draws glows and opacities solid or clear, never in between. */
  hard?: boolean;
}

export const OVERLAY_BLENDS: { id: OverlayBlend; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
];

/** Effects as a new layer gets them: all off, with settings that suit pixel art once switched on. */
export function defaultEffects(): LayerEffects {
  return {
    outline: { on: false, color: '#000000', position: 'outside', width: 1, corners: 'square' },
    shadow: { on: false, color: '#000000', opacity: 0.75, x: 2, y: 2, spread: 0 },
    glow: { on: false, color: '#ffe08a', opacity: 0.75, size: 4 },
    overlay: { on: false, color: '#ff4040', opacity: 1, blend: 'normal' },
  };
}

export function cloneEffects(fx: LayerEffects): LayerEffects {
  return { outline: { ...fx.outline }, shadow: { ...fx.shadow }, glow: { ...fx.glow }, overlay: { ...fx.overlay } };
}

/** Whether any effect is switched on. */
export function anyEffect(fx: LayerEffects | null | undefined): fx is LayerEffects {
  return !!fx && (fx.outline.on || fx.shadow.on || fx.glow.on || fx.overlay.on);
}

/** How many pixels from the layer's shape its effects reach (and how far around a pixel they look). */
export function effectReach(fx: LayerEffects): number {
  let m = 0;
  if (fx.outline.on) m = Math.max(m, fx.outline.width);
  if (fx.shadow.on) m = Math.max(m, Math.max(Math.abs(fx.shadow.x), Math.abs(fx.shadow.y)) + fx.shadow.spread);
  if (fx.glow.on) m = Math.max(m, fx.glow.size);
  return m;
}

const clampInt = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def);
const clamp01 = (v: unknown, def: number) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : def);
const hexOr = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);

/** Effects read from a file: anything missing or out of range gets its default. null when there are none. */
export function effectsFromJSON(v: unknown): LayerEffects | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, any>;
  const d = defaultEffects();
  const ol = o.outline ?? {};
  const sh = o.shadow ?? {};
  const gl = o.glow ?? {};
  const ov = o.overlay ?? {};
  const fx: LayerEffects = {
    outline: {
      on: ol.on === true,
      color: hexOr(ol.color, d.outline.color),
      position: oneOf(ol.position, ['outside', 'inside', 'center'] as const, 'outside'),
      width: clampInt(ol.width, 1, 4, 1),
      corners: oneOf(ol.corners, ['square', 'round'] as const, 'square'),
    },
    shadow: {
      on: sh.on === true,
      color: hexOr(sh.color, d.shadow.color),
      opacity: clamp01(sh.opacity, d.shadow.opacity),
      x: clampInt(sh.x, -64, 64, d.shadow.x),
      y: clampInt(sh.y, -64, 64, d.shadow.y),
      spread: clampInt(sh.spread, 0, 4, 0),
    },
    glow: { on: gl.on === true, color: hexOr(gl.color, d.glow.color), opacity: clamp01(gl.opacity, d.glow.opacity), size: clampInt(gl.size, 1, 16, d.glow.size) },
    overlay: {
      on: ov.on === true,
      color: hexOr(ov.color, d.overlay.color),
      opacity: clamp01(ov.opacity, d.overlay.opacity),
      blend: oneOf(ov.blend, OVERLAY_BLENDS.map((b) => b.id), 'normal'),
    },
  };
  return anyEffect(fx) ? fx : null;
}

/** '#rrggbb' as 0xRRGGBB, through the document's colors. */
function colorOf(hex: string, opts: FxOptions): number {
  const c = parseInt(hex.slice(1, 7), 16) || 0;
  return opts.color ? opts.color(c) : c;
}

/** An opacity (0–1) as the document draws it: solid or clear when `hard`. */
const opacityOf = (o: number, opts: FxOptions) => (opts.hard ? (o >= 0.5 ? 1 : 0) : o);

/** The layer's shape: 1 where a pixel has any alpha. */
export function shapeOf(img: FxImage): Uint8Array {
  const n = img.width * img.height;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = img.data[i * 4 + 3] > 0 ? 1 : 0;
  return m;
}

/**
 * A shape grown by r whole pixels: square (every pixel within r steps, diagonals included) or round (within a circle
 * of radius r). `edge` is what lies beyond the image: 0 empty, 1 filled.
 */
export function grow(m: Uint8Array, w: number, h: number, r: number, round: boolean, edge: 0 | 1 = 0): Uint8Array {
  if (r <= 0) return m.slice();
  // the half-width of the brush on each row dy away
  const half: number[] = [];
  for (let dy = -r; dy <= r; dy++) half.push(round ? Math.floor(Math.sqrt(r * r - dy * dy) + 1e-9) : r);
  // each row grown sideways once per half-width needed, using a running count
  const widths = [...new Set(half)];
  const rows = new Map<number, Uint8Array>(widths.map((k) => [k, new Uint8Array(w * h)]));
  const pre = new Int32Array(w + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) pre[x + 1] = pre[x] + m[o + x];
    for (const k of widths) {
      const out = rows.get(k)!;
      for (let x = 0; x < w; x++) {
        const lo = x - k;
        const hi = x + k + 1;
        if (edge && (lo < 0 || hi > w)) out[o + x] = 1;
        else out[o + x] = pre[Math.min(w, hi)] - pre[Math.max(0, lo)] > 0 ? 1 : 0;
      }
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) {
        if (edge) out.fill(1, o, o + w);
        continue;
      }
      const src = rows.get(half[dy + r])!;
      const so = yy * w;
      for (let x = 0; x < w; x++) if (src[so + x]) out[o + x] = 1;
    }
  }
  return out;
}

/** The outline's pixels: a ring around the shape (outside), along its edge (inside), or both halves (center). */
export function outlineRing(m: Uint8Array, w: number, h: number, o: OutlineFx): Uint8Array {
  const width = Math.max(1, Math.min(4, Math.round(o.width)));
  const out = o.position === 'outside' ? width : o.position === 'center' ? Math.ceil(width / 2) : 0;
  const inn = o.position === 'inside' ? width : o.position === 'center' ? Math.floor(width / 2) : 0;
  const round = o.corners === 'round';
  const ring = new Uint8Array(w * h);
  if (out) {
    const g = grow(m, w, h, out, round);
    for (let i = 0; i < ring.length; i++) if (g[i] && !m[i]) ring[i] = 1;
  }
  if (inn) {
    // shrinking the shape is growing what's around it (beyond the image counts as empty)
    const hole = new Uint8Array(w * h);
    for (let i = 0; i < hole.length; i++) hole[i] = m[i] ? 0 : 1;
    const g = grow(hole, w, h, inn, round, 1);
    for (let i = 0; i < ring.length; i++) if (m[i] && g[i]) ring[i] = 1;
  }
  return ring;
}

/** How far each pixel is from the shape (0 inside), in steps of 1 and √2, up to cap + 2. */
export function distanceTo(m: Uint8Array, w: number, h: number, cap: number): Float32Array {
  const far = cap + 2;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = m[i] ? 0 : far;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1] + D);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + D);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 1);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + D);
        if (x > 0) v = Math.min(v, d[i + w - 1] + D);
      }
      d[i] = v;
    }
  }
  return d;
}

/** The glow's strength (0–1) at distance d from the shape: full beside it, fading smoothly to nothing `size` pixels out. */
export function glowFalloff(d: number, size: number): number {
  if (d <= 1) return 1;
  const t = 1 - (d - 1) / size;
  if (t <= 0) return 0;
  return t * t * (3 - 2 * t);
}

/** Draws color c (0xRRGGBB) at alpha a (0–255) over pixel i of d. */
function over(d: Uint8ClampedArray, i: number, c: number, a: number) {
  if (a <= 0) return;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const da = d[i + 3];
  if (a >= 255 || da === 0) {
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    d[i + 3] = a;
    return;
  }
  const sa = a / 255;
  const k = (da / 255) * (1 - sa);
  const oa = sa + k;
  d[i] = (r * sa + d[i] * k) / oa;
  d[i + 1] = (g * sa + d[i + 1] * k) / oa;
  d[i + 2] = (b * sa + d[i + 2] * k) / oa;
  d[i + 3] = oa * 255;
}

/** One channel blended with the overlay's: p is the layer's, c the overlay's (0–255). */
function blendChannel(mode: OverlayBlend, p: number, c: number): number {
  switch (mode) {
    case 'multiply':
      return (p * c) / 255;
    case 'screen':
      return 255 - ((255 - p) * (255 - c)) / 255;
    case 'overlay':
      return p < 128 ? (2 * p * c) / 255 : 255 - (2 * (255 - p) * (255 - c)) / 255;
    default:
      return c;
  }
}

/** Color Overlay: colors the image's pixels in place, keeping their alpha. */
export function applyOverlay(img: FxImage, o: OverlayFx, opts: FxOptions = {}) {
  if (!o.on) return;
  const op = opacityOf(o.opacity, opts);
  if (op <= 0) return;
  const c = colorOf(o.color, opts);
  const cr = (c >> 16) & 255, cg = (c >> 8) & 255, cb = c & 255;
  const d = img.data;
  const snapped = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let r = d[i] + (blendChannel(o.blend, d[i], cr) - d[i]) * op;
    let g = d[i + 1] + (blendChannel(o.blend, d[i + 1], cg) - d[i + 1]) * op;
    let b = d[i + 2] + (blendChannel(o.blend, d[i + 2], cb) - d[i + 2]) * op;
    if (opts.color) {
      // a blend makes colors of its own: put them in the document's colors
      const k = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
      let s = snapped.get(k);
      if (s === undefined) snapped.set(k, (s = opts.color(k)));
      r = (s >> 16) & 255;
      g = (s >> 8) & 255;
      b = s & 255;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}

/**
 * Puts the effects that go around the layer's pixels in place in img: the drop shadow and glow under them, the
 * outline over them. The image must reach far enough past the pixels for the effects (see effectReach); beyond it
 * counts as empty.
 */
export function decorate(img: FxImage, fx: LayerEffects, opts: FxOptions = {}) {
  const { width: w, height: h, data: src } = img;
  if (!fx.shadow.on && !fx.glow.on && !fx.outline.on) return;
  const shape = shapeOf(img);
  const out = new Uint8ClampedArray(src.length);
  const hardA = (a: number) => (opts.hard ? (a >= 128 ? 255 : 0) : a);
  if (fx.shadow.on) {
    const s = fx.shadow;
    const op = opacityOf(s.opacity, opts);
    const c = colorOf(s.color, opts);
    const spread = Math.max(0, Math.min(4, Math.round(s.spread)));
    const grown = spread ? grow(shape, w, h, spread, false) : null;
    const dx = Math.round(s.x), dy = Math.round(s.y);
    if (op > 0) {
      for (let y = 0; y < h; y++) {
        const sy = y - dy;
        if (sy < 0 || sy >= h) continue;
        for (let x = 0; x < w; x++) {
          const sx = x - dx;
          // (under an opaque pixel of the layer it can't show)
          if (sx < 0 || sx >= w || src[(y * w + x) * 4 + 3] === 255) continue;
          const j = sy * w + sx;
          const a = grown ? (grown[j] ? 255 : 0) : src[j * 4 + 3];
          if (a) over(out, (y * w + x) * 4, c, hardA(a * op));
        }
      }
    }
  }
  if (fx.glow.on) {
    const g = fx.glow;
    const size = Math.max(1, Math.min(16, Math.round(g.size)));
    const op = opacityOf(g.opacity, opts);
    const c = colorOf(g.color, opts);
    if (op > 0) {
      const dist = distanceTo(shape, w, h, size);
      for (let i = 0; i < dist.length; i++) {
        if (src[i * 4 + 3] === 255) continue;
        const f = glowFalloff(dist[i], size);
        if (f > 0) over(out, i * 4, c, hardA(f * op * 255));
      }
    }
  }
  // the layer's own pixels
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3];
    if (!a) continue;
    if (a === 255 || !out[i + 3]) {
      out[i] = src[i];
      out[i + 1] = src[i + 1];
      out[i + 2] = src[i + 2];
      out[i + 3] = a;
    } else over(out, i, (src[i] << 16) | (src[i + 1] << 8) | src[i + 2], a);
  }
  if (fx.outline.on) {
    const c = colorOf(fx.outline.color, opts);
    const ring = outlineRing(shape, w, h, fx.outline);
    for (let i = 0; i < ring.length; i++) if (ring[i]) over(out, i * 4, c, 255);
  }
  src.set(out);
}

/** All of a layer's effects on its pixels, in place: the color overlay, then what goes around them. */
export function renderEffects(img: FxImage, fx: LayerEffects, opts: FxOptions = {}) {
  applyOverlay(img, fx.overlay, opts);
  decorate(img, fx, opts);
}
