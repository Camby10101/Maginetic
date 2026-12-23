// Normal maps for 2D lighting (Godot's CanvasTexture, Unity's lit sprites): a height field made from the sprite (a bevel
// grown in from its edges, its brightness, or both) turned into one normal per pixel, packed into RGB the usual way.
import type { Img } from './pixelscale';

export interface NormalOptions {
  /** Where the height comes from: a bevel rising from the sprite's edges inwards, its brightness, or both mixed. */
  source: 'bevel' | 'brightness' | 'both';
  /** Bevel width in pixels. */
  bevel: number;
  /** How steep the slopes look, about 1–20. */
  strength: number;
  /** Blurs the height first, in pixels (0 keeps hard pixel steps). */
  smooth: number;
  /** Green points down (DirectX, Unreal) instead of up (OpenGL: Godot, Unity). */
  flipY: boolean;
}

export const NORMAL_DEFAULTS: NormalOptions = { source: 'bevel', bevel: 3, strength: 4, smooth: 0, flipY: false };

/**
 * Distance in pixels (chamfer 1 / √2) from each pixel of `inside` (nonzero) to the nearest pixel outside it, which
 * is the boundary; boundary pixels get 0 and the image edge doesn't count. With `regions` (a label per pixel), each
 * region is measured on its own: a neighbour with another label is boundary too, so touching regions each get their
 * own distances in one pass.
 */
export function insideDistance(inside: Uint8Array, w: number, h: number, regions?: Int32Array): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? INF : 0;
  const D = Math.SQRT2;
  // the distance a step from neighbour j to pixel i adds to: j's own, or 0 when j lies in another region
  const at = regions ? (i: number, j: number) => (regions[j] === regions[i] ? d[j] : 0) : (_i: number, j: number) => d[j];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, at(i, i - 1) + 1);
      if (y > 0) {
        v = Math.min(v, at(i, i - w) + 1);
        if (x > 0) v = Math.min(v, at(i, i - w - 1) + D);
        if (x < w - 1) v = Math.min(v, at(i, i - w + 1) + D);
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, at(i, i + 1) + 1);
      if (y < h - 1) {
        v = Math.min(v, at(i, i + w) + 1);
        if (x < w - 1) v = Math.min(v, at(i, i + w + 1) + D);
        if (x > 0) v = Math.min(v, at(i, i + w - 1) + D);
      }
      d[i] = v;
    }
  return d;
}

/** Box blur of radius r, run twice (close to a Gaussian), edges clamped. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src;
  let a = src;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += a[y * w + Math.min(w - 1, Math.max(0, x + k))];
        tmp[y * w + x] = s / (2 * r + 1);
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
        out[y * w + x] = s / (2 * r + 1);
      }
    a = out.slice();
  }
  return a;
}

/** The height field, 0–1 per pixel. */
export function heightField(img: Img, o: Pick<NormalOptions, 'source' | 'bevel' | 'smooth'>): Float32Array {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Float32Array(n);
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) alpha[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
  const bevel = Math.max(1, o.bevel);
  const dist = o.source === 'brightness' ? null : insideDistance(alpha, w, h);
  for (let i = 0; i < n; i++) {
    if (!alpha[i]) continue;
    // a rounded (quarter circle) profile reads as a soft pillow; full height past the bevel
    const t = dist ? Math.min(1, dist[i] / bevel) : 1;
    const hb = Math.sqrt(1 - (1 - t) * (1 - t));
    const hl = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    out[i] = o.source === 'bevel' ? hb : o.source === 'brightness' ? hl : hb * 0.65 + hl * 0.35;
  }
  return blur(out, w, h, Math.round(o.smooth));
}

/**
 * A normal map of `img`, the same size: RGB holds the surface direction ((n + 1) / 2, green up unless flipY), alpha is
 * the sprite's own, so transparent areas stay transparent.
 */
export function normalMap(img: Img, opts: Partial<NormalOptions> = {}): Img {
  const o = { ...NORMAL_DEFAULTS, ...opts };
  const { width: w, height: h, data } = img;
  const hf = heightField(img, o);
  const out = new Uint8ClampedArray(w * h * 4);
  const H = (x: number, y: number) => hf[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const k = Math.max(0, o.strength);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Sobel gradients of the height, image y down
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8;
      // facing away from the slope: left edges face left, top edges face up (+y in OpenGL normal maps)
      let nx = -dx * k;
      let ny = dy * k;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      if (o.flipY) ny = -ny;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = data[i + 3];
    }
  return { width: w, height: h, data: out };
}
