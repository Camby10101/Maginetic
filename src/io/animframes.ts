// The frames of an animated GIF or PNG, built up the way browsers play them: each frame's box drawn over
// (or in place of) what is there, then left, cleared or put back before the next frame. Also the browser
// rules for frame delays, how many frames open, and cutting a picture down to what is drawn on it. No DOM.

/** What happens to a frame's box once it has shown: it stays, is cleared to transparent, or is put back as it was before the frame. */
export type Dispose = 'keep' | 'clear' | 'restore';

/** One frame's box of pixels and how it combines with the picture. */
export interface FrameBox {
  /** Where the box goes. Parts past the picture's edges are cut off. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** w × h × 4 bytes of straight RGBA, or null for a frame that could not be read: it changes nothing. */
  rgba: Uint8Array | Uint8ClampedArray | null;
  /** 'replace': the box's pixels, transparency and all, take the place of what is under them. 'over': drawn over it. */
  blend: 'replace' | 'over';
  dispose: Dispose;
}

/** Builds up an animation's pictures one frame at a time, starting from a transparent picture. */
export class FrameCompositor {
  /** The picture as it shows now: width × height × 4 bytes of straight RGBA. */
  readonly picture: Uint8ClampedArray<ArrayBuffer>;
  /** The last frame's box, cut to the picture, and what was under it when it is to be put back (null: clear it). */
  private pending: { x0: number; y0: number; x1: number; y1: number; saved: Uint8ClampedArray | null } | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.picture = new Uint8ClampedArray(width * height * 4);
  }

  /**
   * Draws the next frame and returns the whole picture as it then shows. It is the same buffer every time,
   * changed by the next call: copy what you keep.
   */
  draw(f: FrameBox): Uint8ClampedArray<ArrayBuffer> {
    this.disposeLast();
    const x0 = Math.max(0, f.x);
    const y0 = Math.max(0, f.y);
    const x1 = Math.min(this.width, f.x + f.w);
    const y1 = Math.min(this.height, f.y + f.h);
    const src = f.rgba;
    if (!src || x1 <= x0 || y1 <= y0) return this.picture;
    if (f.dispose !== 'keep') this.pending = { x0, y0, x1, y1, saved: f.dispose === 'restore' ? this.copy(x0, y0, x1, y1) : null };
    const px = this.picture;
    const run = (x1 - x0) * 4;
    for (let y = y0; y < y1; y++) {
      let s = ((y - f.y) * f.w + (x0 - f.x)) * 4;
      let d = (y * this.width + x0) * 4;
      if (f.blend === 'replace') {
        px.set(src.subarray(s, s + run), d);
        continue;
      }
      for (let x = x0; x < x1; x++, s += 4, d += 4) {
        const sa = src[s + 3];
        if (sa === 0) continue;
        const da = px[d + 3];
        if (sa === 255 || da === 0) {
          px[d] = src[s];
          px[d + 1] = src[s + 1];
          px[d + 2] = src[s + 2];
          px[d + 3] = sa;
          continue;
        }
        // straight-alpha "over", in 255ths: out = src·sa + dst·da·(1 − sa), divided by the alpha that results
        const dw = da * (255 - sa);
        const out = sa * 255 + dw;
        px[d] = Math.round((src[s] * sa * 255 + px[d] * dw) / out);
        px[d + 1] = Math.round((src[s + 1] * sa * 255 + px[d + 1] * dw) / out);
        px[d + 2] = Math.round((src[s + 2] * sa * 255 + px[d + 2] * dw) / out);
        px[d + 3] = Math.round(out / 255);
      }
    }
    return px;
  }

  /** Clears the last frame's box or puts back what was under it, as that frame asked. */
  private disposeLast() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    const run = (p.x1 - p.x0) * 4;
    for (let y = p.y0; y < p.y1; y++) {
      const at = (y * this.width + p.x0) * 4;
      if (p.saved) this.picture.set(p.saved.subarray((y - p.y0) * run, (y - p.y0 + 1) * run), at);
      else this.picture.fill(0, at, at + run);
    }
  }

  private copy(x0: number, y0: number, x1: number, y1: number): Uint8ClampedArray {
    const run = (x1 - x0) * 4;
    const out = new Uint8ClampedArray(run * (y1 - y0));
    for (let y = y0; y < y1; y++) {
      const at = (y * this.width + x0) * 4;
      out.set(this.picture.subarray(at, at + run), (y - y0) * run);
    }
    return out;
  }
}

// ---------- delays ----------

/**
 * How long a frame shows, in milliseconds, the way browsers play it: a delay of 10 ms or less plays at
 * 100 ms (files that say 0 mostly mean "the usual speed").
 */
export function browserDelay(ms: number): number {
  return ms <= 10 ? 100 : ms;
}

/** A GIF frame's delay, which the file gives in hundredths of a second, as browsers play it. */
export function gifDelay(hundredths: number): number {
  return browserDelay(hundredths * 10);
}

/** An APNG frame's delay, which the file gives as a fraction of a second (a denominator of 0 means hundredths), as browsers play it. */
export function apngDelay(num: number, den: number): number {
  return browserDelay(Math.round((num * 1000) / (den || 100)));
}

/** The shortest and longest frame durations a document keeps, in milliseconds (as Doc.setFrameDuration). */
export const MIN_DURATION = 10;
export const MAX_DURATION = 65_000;

/** A delay in milliseconds as a document frame's duration. */
export function frameDuration(ms: number): number {
  return Number.isFinite(ms) ? Math.max(MIN_DURATION, Math.min(MAX_DURATION, Math.round(ms))) : 100;
}

// ---------- limits ----------

/** The most frames an animation opens with. */
export const MAX_FRAMES = 1000;
/** The size limits of a document (as File > New): 30000 px a side, 200 million pixels. */
const MAX_SIDE = 30_000;
const MAX_AREA = 200_000_000;
/** The pixels all of an animation's frames may hold together (about 600 MB). */
const MAX_TOTAL = 150_000_000;

export interface FramePlan {
  /** How many frames open, counting from the first. */
  keep: number;
  /** Why the rest were left out, for the user; null when all of them open. */
  note: string | null;
}

/**
 * How many frames of an animation `width` × `height` px with `count` frames open: no more than MAX_FRAMES,
 * and no more than fit in memory. Throws an Error with a user-facing message when a frame is larger than a
 * document can be.
 */
export function planFrames(width: number, height: number, count: number): FramePlan {
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_AREA) {
    throw new Error(`This animation is ${width} × ${height} px, too large to open (up to ${MAX_SIDE} px a side and ${MAX_AREA / 1e6} megapixels).`);
  }
  const fit = Math.max(1, Math.floor(MAX_TOTAL / Math.max(1, width * height)));
  const keep = Math.max(0, Math.min(count, MAX_FRAMES, fit));
  if (keep >= count) return { keep, note: null };
  const first = keep === 1 ? `Only the first of ${count} frames was opened` : `Only the first ${keep} of ${count} frames were opened`;
  return { keep, note: fit < Math.min(count, MAX_FRAMES) ? `${first}: all of them would not fit in memory.` : `${first}.` };
}

// ---------- cutting out ----------

/** The part of a picture that is drawn on, cut out. */
export interface Cutout {
  x: number;
  y: number;
  w: number;
  h: number;
  /** w × h × 4 bytes of straight RGBA, a copy. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** The alpha byte of a pixel read as one 32-bit word (the last byte in memory: the top byte on little-endian machines). */
const ALPHA_BITS = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 ? 0xff000000 : 0xff;

/** The box around a width × height RGBA picture's pixels with alpha above 0, copied out; null when there are none. */
export function cutToContent(px: Uint8Array | Uint8ClampedArray, width: number, height: number): Cutout | null {
  // whole pixels as 32-bit words, which need a buffer offset that is a multiple of 4
  const aligned = px.byteOffset % 4 ? px.slice(0, width * height * 4) : px;
  const words = new Uint32Array(aligned.buffer, aligned.byteOffset, width * height);
  let x0 = width;
  let x1 = -1;
  let y0 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    // left of the box found so far (the whole row until something is found)
    const left = x1 < 0 ? width : x0;
    let a = 0;
    while (a < left && !(words[row + a] & ALPHA_BITS)) a++;
    let shows = a < left;
    if (shows) x0 = a;
    if (x1 < 0) {
      if (!shows) continue;
      // the first row that shows: its last pixel that does
      let b = width - 1;
      while (!(words[row + b] & ALPHA_BITS)) b--;
      x1 = b;
    } else {
      // right of the box, then (if the row is still blank) inside it
      let b = width - 1;
      while (b > x1 && !(words[row + b] & ALPHA_BITS)) b--;
      if (b > x1) {
        x1 = b;
        shows = true;
      }
      for (let x = x0; !shows && x <= x1; x++) if (words[row + x] & ALPHA_BITS) shows = true;
    }
    if (shows) {
      if (y0 < 0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * width + x0) * 4;
    rgba.set(px.subarray(from, from + w * 4), y * w * 4);
  }
  return { x: x0, y: y0, w, h, rgba };
}
