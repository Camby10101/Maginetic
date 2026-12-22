// Pixel-art scaling and rotation: Scale2x and Scale3x (EPX), whole-number nearest-neighbour upscaling, and RotSprite,
// which rotates sprites without breaking their lines. Pure functions on RGBA pixel data, so no canvas is needed.

/** A straight-alpha RGBA image (ImageData has the same shape). */
export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

// Pixels are handled as whole 32-bit words that are only ever copied and compared, never split into channels, so the
// platform's byte order doesn't matter.

const blank = (width: number, height: number): Img => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

const fromWords = (width: number, height: number, px: Uint32Array): Img => ({
  width,
  height,
  data: new Uint8ClampedArray(px.buffer, px.byteOffset, px.length * 4),
});

/** The pixels as words: a view of the image when its bytes are 4-aligned, else a copy. */
function words(img: Img): Uint32Array {
  const d = img.data;
  const n = img.width * img.height;
  return d.byteOffset % 4 ? new Uint32Array(d.slice(0, n * 4).buffer) : new Uint32Array(d.buffer, d.byteOffset, n);
}

/** Words to compare pixels by: every fully transparent pixel becomes 0 whatever its RGB (no other pixel's word is 0). */
function keys(img: Img, px: Uint32Array): Uint32Array {
  const d = img.data;
  const k = new Uint32Array(px.length);
  for (let i = 0; i < px.length; i++) k[i] = d[i * 4 + 3] ? px[i] : 0;
  return k;
}

/**
 * One Scale2x output pixel: quarter (qx, qy) of pixel (x, y) of a w × h image, comparing `key`s and copying `px`.
 * With B, D, F, H the pixels above, left, right and below (clamped at the edges), quarter (0, 0) is
 * D==B && B!=F && D!=H ? D : E, and the other quarters are its mirror images.
 */
function quarter(px: Uint32Array, key: Uint32Array, w: number, h: number, x: number, y: number, qx: number, qy: number): number {
  const i = y * w + x;
  const b = key[y > 0 ? i - w : i];
  const hh = key[y < h - 1 ? i + w : i];
  const d = x > 0 ? i - 1 : i;
  const f = x < w - 1 ? i + 1 : i;
  // Given D==B, the tests B!=F and D!=H are the same as D!=F and B!=H, which all four quarters share.
  if (b === hh || key[d] === key[f]) return px[i];
  const side = qx ? f : d;
  return key[side] === (qy ? hh : b) ? px[side] : px[i];
}

/** Scale2x of a w × h image, comparing `key`s and copying `px`. */
function scale2xWords(px: Uint32Array, key: Uint32Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h * 4);
  const ow = w * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * 2 * ow + x * 2;
      out[o] = quarter(px, key, w, h, x, y, 0, 0);
      out[o + 1] = quarter(px, key, w, h, x, y, 1, 0);
      out[o + ow] = quarter(px, key, w, h, x, y, 0, 1);
      out[o + ow + 1] = quarter(px, key, w, h, x, y, 1, 1);
    }
  }
  return out;
}

/** Scale3x of a w × h image (the AdvMAME3x rules), comparing `key`s and copying `px`. */
function scale3xWords(px: Uint32Array, key: Uint32Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h * 9);
  const ow = w * 3;
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w;
    const row = y * w;
    const down = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : x;
      const r = x < w - 1 ? x + 1 : x;
      const e = px[row + x];
      let e0 = e, e1 = e, e2 = e, e3 = e, e5 = e, e6 = e, e7 = e, e8 = e;
      const B = key[up + x], D = key[row + l], F = key[row + r], H = key[down + x];
      if (B !== H && D !== F) {
        const A = key[up + l], C = key[up + r], E = key[row + x], G = key[down + l], I = key[down + r];
        const db = D === B, bf = B === F, dh = D === H, hf = H === F;
        if (db) e0 = px[row + l];
        if ((db && E !== C) || (bf && E !== A)) e1 = px[up + x];
        if (bf) e2 = px[row + r];
        if ((db && E !== G) || (dh && E !== A)) e3 = px[row + l];
        if ((bf && E !== I) || (hf && E !== C)) e5 = px[row + r];
        if (dh) e6 = px[row + l];
        if ((dh && E !== I) || (hf && E !== G)) e7 = px[down + x];
        if (hf) e8 = px[row + r];
      }
      const o = y * 3 * ow + x * 3;
      out[o] = e0;
      out[o + 1] = e1;
      out[o + 2] = e2;
      out[o + ow] = e3;
      out[o + ow + 1] = e;
      out[o + ow + 2] = e5;
      out[o + 2 * ow] = e6;
      out[o + 2 * ow + 1] = e7;
      out[o + 2 * ow + 2] = e8;
    }
  }
  return out;
}

/**
 * Scale2x (EPX / AdvMAME2x): doubles the size, rounding diagonal edges. Pixels compare by exact RGBA (all fully transparent
 * pixels count as equal, whatever their RGB).
 */
export function scale2x(src: Img): Img {
  const px = words(src);
  return fromWords(src.width * 2, src.height * 2, scale2xWords(px, keys(src, px), src.width, src.height));
}

/** Scale3x (AdvMAME3x): triples the size, rounding diagonal edges. Pixels compare as in scale2x. */
export function scale3x(src: Img): Img {
  const px = words(src);
  return fromWords(src.width * 3, src.height * 3, scale3xWords(px, keys(src, px), src.width, src.height));
}

/** Nearest-neighbour upscale by a whole factor (rounded, at least 1). */
export function scaleNearest(src: Img, k: number): Img {
  const f = Number.isFinite(k) ? Math.max(1, Math.round(k)) : 1;
  const { width: w, height: h } = src;
  const px = words(src);
  const ow = w * f;
  const out = new Uint32Array(ow * h * f);
  for (let y = 0; y < h; y++) {
    const o = y * f * ow;
    for (let x = 0; x < w; x++) out.fill(px[y * w + x], o + x * f, o + x * f + f);
    for (let i = 1; i < f; i++) out.copyWithin(o + i * ow, o, o + ow);
  }
  return fromWords(ow, h * f, out);
}

interface Turn {
  cos: number;
  sin: number;
  /** A whole number of quarter turns (cos and sin are then exact). */
  quarter: boolean;
}

/** cos and sin of a clockwise angle in degrees, exact for whole quarter turns (which then move whole pixels). */
function turn(angle: number): Turn {
  const a = Number.isFinite(angle) ? angle : 0;
  const q = Math.round(a / 90);
  if (Math.abs(a - q * 90) < 1e-9) {
    const k = ((q % 4) + 4) % 4;
    return { cos: [1, 0, -1, 0][k], sin: [0, 1, 0, -1][k], quarter: true };
  }
  const r = (a * Math.PI) / 180;
  return { cos: Math.cos(r), sin: Math.sin(r), quarter: false };
}

/**
 * Nearest-neighbour rotation about (cx, cy) into `out` (w × h), from a sw × sh source `s` times its size (1, or 8 for
 * RotSprite). Output pixel (x, y) is pixel (s·x + ⌊s/2⌋, s·y + ⌊s/2⌋) of the rotated source: the source pixel under that
 * pixel's centre turned back. Centre and coordinates are in source pixels; `at` reads a source pixel, and whatever comes
 * from outside the source stays transparent.
 */
function rotateInto(out: Uint32Array, w: number, h: number, sw: number, sh: number, s: number, t: Turn, cx: number, cy: number, at: (x: number, y: number) => number) {
  const c = Math.floor(s / 2) + 0.5;
  for (let y = 0; y < h; y++) {
    const dy = s * y + c - cy;
    const ax = cx + t.sin * dy;
    const ay = cy + t.cos * dy;
    for (let x = 0; x < w; x++) {
      const dx = s * x + c - cx;
      const sx = Math.floor(ax + t.cos * dx);
      const sy = Math.floor(ay - t.sin * dx);
      if (sx >= 0 && sy >= 0 && sx < sw && sy < sh) out[y * w + x] = at(sx, sy);
    }
  }
}

/**
 * RotSprite: rotates pixel art without breaking its lines. Upscales 8× with Scale2x three times, rotates that by nearest
 * neighbour around the image centre, then samples back down 8× (nearest, at block centres). Output has the same size as the
 * input; areas rotated in from outside are transparent. `angle` in degrees, clockwise (screen coordinates, y down).
 * Whole quarter turns only move pixels, so they are done as rotateNearest does them: byte-for-byte (0° is an identical copy),
 * without the 8× work, and with the half-pixel offset of a non-square turn (odd width + height) rounded the same way.
 */
export function rotSprite(src: Img, angle: number, o: { cx?: number; cy?: number } = {}): Img {
  const t = turn(angle);
  if (t.quarter) return rotateNearest(src, angle, o);
  const { width: w, height: h } = src;
  const out = blank(w, h);
  // Fully transparent pixels all become 0 here, so they compare equal (and come out as transparent black).
  let px = keys(src, words(src));
  for (let s = 1; s <= 2; s *= 2) px = scale2xWords(px, px, w * s, h * s);
  // The third Scale2x pass is only worked out where the rotation samples it (an 8× image would be 64 times the size).
  const big = px;
  const w4 = w * 4;
  const h4 = h * 4;
  const at = (x: number, y: number) => quarter(big, big, w4, h4, x >> 1, y >> 1, x & 1, y & 1);
  rotateInto(words(out), w, h, w * 8, h * 8, 8, t, (o.cx ?? w / 2) * 8, (o.cy ?? h / 2) * 8, at);
  return out;
}

/** Rotation by nearest neighbour only (the fast, jaggy one), same conventions as rotSprite. */
export function rotateNearest(src: Img, angle: number, o: { cx?: number; cy?: number } = {}): Img {
  const { width: w, height: h } = src;
  const out = blank(w, h);
  const px = words(src);
  rotateInto(words(out), w, h, w, h, 1, turn(angle), o.cx ?? w / 2, o.cy ?? h / 2, (x, y) => px[y * w + x]);
  return out;
}
