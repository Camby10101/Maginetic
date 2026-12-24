// Free Transform's skew for pixel art (Pixel art (clean)): the art is resized the clean way (see transformPixelArt),
// then whole columns slide up or down (vertical skew) and whole rows slide sideways (horizontal skew) by whole pixels,
// as you would skew a sprite by hand. Every pixel lands on exactly one pixel, so no colour is added and no pixel
// doubled or lost. Pure functions on RGBA pixel data, so no canvas is needed.
import type { Mat } from './geom';
import { preparePixelArt, transformPixelArt, transformPixelArtMask, type Img, type PixelArtSource } from './pixelscale';

/**
 * The linear part of m (canvas order: x' = m0·x + m2·y + m4, y' = m1·x + m3·y + m5) split into a resize by (sx, sy),
 * then a vertical shear by b (y += b·x), then a horizontal one by a (x += a·y). Null when that isn't possible (m flat,
 * or turned on its side).
 */
export function shearSplit(m: Mat): { sx: number; sy: number; a: number; b: number } | null {
  const [p, q, r, s] = m;
  if (!(Math.abs(s) > 1e-9)) return null;
  const sx = (p * s - r * q) / s;
  if (!(Math.abs(sx) > 1e-9)) return null;
  return { sx, sy: s, a: r / s, b: q / sx };
}

/** Whether m slants the art at all (a shear left after any resize). */
export function isSkew(m: Mat): boolean {
  const k = shearSplit(m);
  return !!k && (Math.abs(k.a) > 1e-9 || Math.abs(k.b) > 1e-9);
}

/** Where each column moves down and each row moves across (see shiftsInto). */
interface Shifts {
  /** The resized art's corner in the output, before the shears. */
  x0: number;
  y0: number;
  cols: Int32Array;
  /** Row shifts by output row, from row `rowFrom`. */
  rowFrom: number;
  rows: Int32Array;
}

/** The whole-pixel shifts that shear an nx × ny resized picture lying at m's resize (see shearSplit). */
function shifts(m: Mat, sw: number, sh: number, k: { sx: number; sy: number; a: number; b: number }, nx: number, ny: number): Shifts {
  // the shears turn about the art's own corner (0, 0), which lands at (m4, m5)
  const tx = m[4];
  const ty = m[5];
  const x0 = Math.round(tx + Math.min(0, k.sx * sw));
  const y0 = Math.round(ty + Math.min(0, k.sy * sh));
  const cols = new Int32Array(nx);
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < nx; i++) {
    cols[i] = Math.round(k.b * (x0 + i + 0.5 - tx));
    lo = Math.min(lo, cols[i]);
    hi = Math.max(hi, cols[i]);
  }
  const rowFrom = y0 + lo;
  const rows = new Int32Array(ny + hi - lo);
  for (let j = 0; j < rows.length; j++) rows[j] = Math.round(k.a * (rowFrom + j + 0.5 - ty));
  return { x0, y0, cols, rowFrom, rows };
}

/**
 * Copies the resized picture `src` (nx × ny words) into `o` (w × h, see-through to begin with) column by column and
 * row by row, shifted. No two pixels land on the same place, so see-through ones can be skipped.
 */
function shiftInto(o: Uint32Array, w: number, h: number, src: Uint32Array, nx: number, ny: number, s: Shifts) {
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const v = src[j * nx + i];
      if (!v) continue;
      const y = s.y0 + j + s.cols[i];
      if (y < 0 || y >= h) continue;
      const x = s.x0 + i + s.rows[y - s.rowFrom];
      if (x < 0 || x >= w) continue;
      o[y * w + x] = v;
    }
  }
}

const words = (img: Img) => new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height);

/** The resize part of m on its own, putting the resized art at the origin. */
function resizeOnly(k: { sx: number; sy: number }, sw: number, sh: number): { m: Mat; nx: number; ny: number } {
  return {
    m: [k.sx, 0, 0, k.sy, -Math.min(0, k.sx * sw), -Math.min(0, k.sy * sh)],
    nx: Math.max(1, Math.round(sw * Math.abs(k.sx))),
    ny: Math.max(1, Math.round(sh * Math.abs(k.sy))),
  };
}

/**
 * Pixel art through an affine transform that skews it without turning it (see shearSplit), the clean way: resized as
 * transformPixelArt would, then sheared by sliding whole columns and rows. `m` maps the art's pixel coordinates to the
 * output's (output pixel (x, y) covers x..x+1, y..y+1); the result is w × h. A transform that can't be split this way
 * goes to transformPixelArt.
 */
export function skewPixelArt(art: Img | PixelArtSource, m: Mat, w: number, h: number): Img {
  const s = 'key' in art ? art : preparePixelArt(art);
  const k = shearSplit(m);
  if (!k) return transformPixelArt(s, m, w, h);
  const sw = s.pw - 2;
  const sh = s.ph - 2;
  const r = resizeOnly(k, sw, sh);
  const resized = transformPixelArt(s, r.m, r.nx, r.ny);
  const out: Img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  shiftInto(words(out), w, h, words(resized), r.nx, r.ny, shifts(m, sw, sh, k, r.nx, r.ny));
  return out;
}

/**
 * A selection or mask (the art's size) moved along with art by skewPixelArt: resized with the same columns and rows,
 * then shifted the same, so the two still line up pixel for pixel.
 */
export function skewPixelArtMask(art: Img | PixelArtSource, mask: Img, m: Mat, w: number, h: number): Img {
  const s = 'key' in art ? art : preparePixelArt(art);
  const k = shearSplit(m);
  if (!k) return transformPixelArtMask(s, mask, m, w, h);
  const sw = s.pw - 2;
  const sh = s.ph - 2;
  const r = resizeOnly(k, sw, sh);
  const resized = transformPixelArtMask(s, mask, r.m, r.nx, r.ny);
  const out: Img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  shiftInto(words(out), w, h, words(resized), r.nx, r.ny, shifts(m, sw, sh, k, r.nx, r.ny));
  return out;
}
