// Distort and perspective for Free Transform: a projective transform (a homography) that can take a box's four corners
// anywhere, and pictures drawn through it by inverse mapping. Pure functions on RGBA pixel data, so no canvas is needed.
import { boundsOfPoints, type Mat, type Point, type Rect } from './geom';
import type { Img } from './pixelscale';

/**
 * A projective transform as a 3 × 3 matrix, row by row: (x, y) goes to ((h0·x + h1·y + h2) / w, (h3·x + h4·y + h5) / w)
 * with w = h6·x + h7·y + h8.
 */
export type Homography = [number, number, number, number, number, number, number, number, number];

/** Four corners: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

const EPS = 1e-12;

export const identityH = (): Homography => [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** An affine matrix (canvas order) as a homography. */
export const fromAffine = (m: Mat): Homography => [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1];

/** Whether the transform is affine (straight lines stay parallel), within a hair. */
export const isAffineH = (h: Homography, eps = 1e-9) => Math.abs(h[6]) <= eps * Math.abs(h[8]) && Math.abs(h[7]) <= eps * Math.abs(h[8]);

/** An affine homography back as a canvas matrix. */
export function affineOf(h: Homography): Mat {
  const k = h[8] || 1;
  return [h[0] / k, h[3] / k, h[1] / k, h[4] / k, h[2] / k, h[5] / k];
}

/** a after b: (a·b)(p) = a(b(p)). */
export function multiplyH(a: Homography, b: Homography): Homography {
  const o = new Array(9).fill(0) as Homography;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

export function invertH(m: Homography): Homography | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > EPS)) return null;
  const k = 1 / det;
  return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k];
}

/** Where p goes, or null when it goes to infinity (on the horizon). */
export function applyH(m: Homography, p: Point): Point | null {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  if (!(Math.abs(w) > EPS)) return null;
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** The homography taking the unit square's corners (0,0), (1,0), (1,1), (0,1) to q's, or null when q is degenerate. */
export function squareToQuad(q: Quad): Homography | null {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = p1.x - p2.x;
    const dx2 = p3.x - p2.x;
    const dy1 = p1.y - p2.y;
    const dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    if (!(Math.abs(den) > EPS)) return null;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  const m: Homography = [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
  return invertH(m) ? m : null;
}

/** The homography taking a w × h box at the origin to quad q (corners in the same order), or null. */
export function rectToQuad(w: number, h: number, q: Quad): Homography | null {
  const s = squareToQuad(q);
  return s && multiplyH(s, [1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1]);
}

/** Where a w × h box's corners go. */
export function quadOf(m: Homography, w: number, h: number): Quad | null {
  const pts = [applyH(m, { x: 0, y: 0 }), applyH(m, { x: w, y: 0 }), applyH(m, { x: w, y: h }), applyH(m, { x: 0, y: h })];
  return pts.every((p) => p) ? (pts as Quad) : null;
}

/**
 * Whether a quad is convex with its corners all turning the same way (and not too thin): only then does the box map
 * onto it without folding over or reaching the horizon.
 */
export function convexQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!Number.isFinite(cross) || Math.abs(cross) < 1e-6) return false;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** The quad's bounds snapped out to whole pixels. */
export function quadBounds(q: Quad): Rect {
  const b = boundsOfPoints(q);
  const x = Math.floor(b.x);
  const y = Math.floor(b.y);
  return { x, y, w: Math.ceil(b.x + b.w) - x, h: Math.ceil(b.y + b.h) - y };
}

export interface WarpOptions {
  /** Blend the four nearest pixels (bilinear) instead of taking the nearest one. */
  smooth: boolean;
  /**
   * Work out one pixel in every step × step block (a quick, coarse preview of a big picture while it is dragged): the
   * result is then `step` times smaller than `out` and is drawn scaled up.
   */
  step?: number;
}

/**
 * `src` drawn through m (its pixel coordinates to the output's) into the `out` rectangle of the output, by inverse
 * mapping: each output pixel takes the colour under its centre (Nearest), or a blend of the four pixels around it
 * (smooth). Pixels the source doesn't reach, or beyond the horizon, stay see-through. Null when m can't be undone.
 */
export function warpImage(src: Img, m: Homography, out: Rect, o: WarpOptions): Img | null {
  const inv = invertH(m);
  if (!inv) return null;
  // signs are chosen so that w is positive where the source's middle lands: anything with w ≤ 0 lies beyond the horizon
  const mid = applyH(m, { x: src.width / 2, y: src.height / 2 });
  if (!mid) return null;
  const wMid = inv[6] * mid.x + inv[7] * mid.y + inv[8];
  const k = wMid < 0 ? -1 : 1;
  const [a, b, c, d, e, f, g, h, i] = inv.map((v) => v * k);
  const step = Math.max(1, Math.floor(o.step ?? 1));
  const ow = Math.max(1, Math.ceil(out.w / step));
  const oh = Math.max(1, Math.ceil(out.h / step));
  const data = new Uint8ClampedArray(ow * oh * 4);
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;
  const smooth = o.smooth;
  const src32 = sd.byteOffset % 4 ? null : new Uint32Array(sd.buffer, sd.byteOffset, sw * sh);
  const out32 = new Uint32Array(data.buffer);
  for (let y = 0; y < oh; y++) {
    const Y = out.y + (y + 0.5) * step;
    const X0 = out.x + 0.5 * step;
    let U = a * X0 + b * Y + c;
    let V = d * X0 + e * Y + f;
    let W = g * X0 + h * Y + i;
    const dU = a * step;
    const dV = d * step;
    const dW = g * step;
    for (let x = 0; x < ow; x++, U += dU, V += dV, W += dW) {
      if (W <= 1e-12) continue;
      const u = U / W;
      const v = V / W;
      const o4 = (y * ow + x) * 4;
      if (!smooth) {
        const sx = Math.floor(u);
        const sy = Math.floor(v);
        if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
        const si = sy * sw + sx;
        if (src32) out32[y * ow + x] = src32[si];
        else data.set(sd.subarray(si * 4, si * 4 + 4), o4);
        continue;
      }
      // bilinear between the four pixel centres around (u, v); outside the picture counts as see-through
      const fx = u - 0.5;
      const fy = v - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      if (x0 < -1 || y0 < -1 || x0 >= sw || y0 >= sh) continue;
      const tx = fx - x0;
      const ty = fy - y0;
      let r = 0;
      let gg = 0;
      let bb = 0;
      let al = 0;
      for (let j = 0; j < 2; j++) {
        const yy = y0 + j;
        if (yy < 0 || yy >= sh) continue;
        const wy = j ? ty : 1 - ty;
        for (let n = 0; n < 2; n++) {
          const xx = x0 + n;
          if (xx < 0 || xx >= sw) continue;
          const wgt = wy * (n ? tx : 1 - tx);
          const si = (yy * sw + xx) * 4;
          const wa = wgt * sd[si + 3];
          r += wa * sd[si];
          gg += wa * sd[si + 1];
          bb += wa * sd[si + 2];
          al += wa;
        }
      }
      if (al <= 0) continue;
      data[o4] = r / al;
      data[o4 + 1] = gg / al;
      data[o4 + 2] = bb / al;
      data[o4 + 3] = al;
    }
  }
  return { width: ow, height: oh, data };
}
