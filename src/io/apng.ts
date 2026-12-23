// Animated PNG: an encoder for full-colour animations with real alpha (where a GIF has 256 colours and
// on/off transparency), and a splitter that turns each frame of an APNG into a standalone PNG the browser
// can decode, with where it goes, how long it shows and how it combines with the frame before. No DOM.
import { unzlibSync, zlibSync } from 'fflate';
import { apngDelay, type Dispose, type FrameBox } from './animframes';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC_TABLE[(c ^ p[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

function u32(v: number): Uint8Array {
  return Uint8Array.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
}

function u16(v: number): Uint8Array {
  return Uint8Array.from([(v >>> 8) & 255, v & 255]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = ascii(type);
  return concat([u32(data.length), t, data, u32(crc32([t, data]))]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Filters RGBA rows for compression, choosing per row the filter with the smallest sum (the usual heuristic). */
function filterRows(px: Uint8Array | Uint8ClampedArray, stride: number, x: number, y: number, w: number, h: number): Uint8Array {
  const rowLen = w * 4;
  const out = new Uint8Array(h * (rowLen + 1));
  const cand = Array.from({ length: 5 }, () => new Uint8Array(rowLen));
  for (let r = 0; r < h; r++) {
    const cur = (y + r) * stride + x * 4;
    const up = r > 0 ? (y + r - 1) * stride + x * 4 : -1;
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let sum = 0;
      for (let i = 0; i < rowLen; i++) {
        const v = px[cur + i];
        const a = i >= 4 ? px[cur + i - 4] : 0;
        const b = up >= 0 ? px[up + i] : 0;
        const cc = i >= 4 && up >= 0 ? px[up + i - 4] : 0;
        const o = f === 0 ? v : f === 1 ? v - a : f === 2 ? v - b : f === 3 ? v - ((a + b) >> 1) : v - paeth(a, b, cc);
        c[i] = o & 255;
        sum += c[i] < 128 ? c[i] : 256 - c[i];
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    out[r * (rowLen + 1)] = best;
    out.set(cand[best], r * (rowLen + 1) + 1);
  }
  return out;
}

/** Encodes straight RGBA pixels as a plain PNG, exactly (no canvas in between, so soft edges keep their colours). */
export function encodePNGPixels(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
  return concat([
    SIGNATURE,
    chunk('IHDR', concat([u32(width), u32(height), Uint8Array.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', zlibSync(filterRows(rgba, width * 4, 0, 0, width, height), { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/**
 * Decodes a plain 8-bit RGBA or RGB PNG (not interlaced) to straight RGBA exactly, as encodePNGPixels writes them; null
 * for any other kind, which the browser's decoder reads instead.
 */
export function decodePNGPixels(b: Uint8Array): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (!isPNG(b)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 8;
  let w = 0;
  let h = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  try {
    while (at + 8 <= b.length) {
      const len = view.getUint32(at);
      const type = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
      const data = b.subarray(at + 8, at + 8 + len);
      if (type === 'IHDR') {
        w = view.getUint32(at + 8);
        h = view.getUint32(at + 12);
        const [depth, color, , , interlace] = data.subarray(8, 13);
        if (depth !== 8 || interlace !== 0 || (color !== 6 && color !== 2)) return null;
        channels = color === 6 ? 4 : 3;
      } else if (type === 'IDAT') idat.push(data);
      else if (type === 'acTL') return null;
      else if (type === 'IEND') break;
      at += 12 + len;
    }
    if (!w || !h || !idat.length || w * h > 1 << 24) return null;
    const raw = unzlibSync(concat(idat));
    const stride = w * channels;
    if (raw.length < h * (stride + 1)) return null;
    const cur = new Uint8Array(stride);
    const prev = new Uint8Array(stride);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)];
      const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? cur[i - channels] : 0;
        const c = i >= channels ? prev[i - channels] : 0;
        const up = prev[i];
        const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? paeth(a, up, c) : 0;
        cur[i] = (row[i] + pred) & 255;
      }
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const s = x * channels;
        out[o] = cur[s];
        out[o + 1] = cur[s + 1];
        out[o + 2] = cur[s + 2];
        out[o + 3] = channels === 4 ? cur[s + 3] : 255;
      }
      prev.set(cur);
    }
    return { width: w, height: h, data: out };
  } catch {
    return null;
  }
}

export interface ApngFrame {
  /** The whole picture, width × height × 4 bytes of straight RGBA. */
  rgba: Uint8Array | Uint8ClampedArray;
  /** Milliseconds. */
  delay: number;
}

/**
 * Encodes frames as an animated PNG. Each frame after the first stores only the box that changed, and a
 * frame identical to the one before just lengthens its time. `loop`: 0 plays forever, n plays n times.
 * Frames show for at least 11 ms, since browsers play anything shorter at 100 ms.
 */
export function encodeAPNG(frames: ApngFrame[], width: number, height: number, o: { loop?: number } = {}): Uint8Array {
  if (!frames.length) throw new Error('No frames to encode.');
  const stride = width * 4;
  // runs of identical frames become one longer frame
  const runs: { rgba: ApngFrame['rgba']; delay: number }[] = [];
  for (const f of frames) {
    const last = runs[runs.length - 1];
    if (last && last.rgba.length === f.rgba.length && last.rgba.every((v, i) => v === f.rgba[i])) last.delay += f.delay;
    else runs.push({ rgba: f.rgba, delay: f.delay });
  }
  const parts: Uint8Array[] = [SIGNATURE];
  parts.push(chunk('IHDR', concat([u32(width), u32(height), Uint8Array.from([8, 6, 0, 0, 0])])));
  parts.push(chunk('acTL', concat([u32(runs.length), u32(Math.max(0, Math.round(o.loop ?? 0)))])));
  let seq = 0;
  runs.forEach((f, i) => {
    // the box that differs from the frame before (the whole picture for the first)
    let x0 = 0;
    let y0 = 0;
    let x1 = width - 1;
    let y1 = height - 1;
    if (i > 0) {
      const prev = runs[i - 1].rgba;
      x0 = width;
      y0 = height;
      x1 = -1;
      y1 = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const k = y * stride + x * 4;
          if (f.rgba[k] === prev[k] && f.rgba[k + 1] === prev[k + 1] && f.rgba[k + 2] === prev[k + 2] && f.rgba[k + 3] === prev[k + 3]) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = Math.max(y1, y);
        }
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    // in thousandths of a second, or hundredths past 65.5 s (merged frames can run that long)
    const ms = Math.max(11, Math.round(f.delay) || 0);
    const [num, den] = ms <= 65535 ? [ms, 1000] : [Math.min(65535, Math.round(ms / 10)), 100];
    // dispose: none; blend: source, so the box replaces what was there, transparency included
    parts.push(chunk('fcTL', concat([u32(seq++), u32(w), u32(h), u32(x0), u32(y0), u16(num), u16(den), Uint8Array.from([0, 0])])));
    const data = zlibSync(filterRows(f.rgba, stride, x0, y0, w, h), { level: 9 });
    if (i === 0) parts.push(chunk('IDAT', data));
    else parts.push(chunk('fdAT', concat([u32(seq++), data])));
  });
  parts.push(chunk('IEND', new Uint8Array(0)));
  return concat(parts);
}

export interface ApngPart {
  /** A standalone PNG of just this frame's box. */
  png: Uint8Array;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Milliseconds. */
  delay: number;
  /** 0: leave the picture as it is; 1: clear the box afterwards; 2: put back what was there before. */
  dispose: number;
  /** 0: replace the box; 1: draw over it. */
  blend: number;
}

export interface ApngSplit {
  width: number;
  height: number;
  /** 0 plays forever. */
  loop: number;
  frames: ApngPart[];
  /** How many frames the file says it has: more than `frames` when some were damaged or the file was cut short. */
  declared: number;
}

/** dispose_op 0, 1 and 2. */
const DISPOSE: Dispose[] = ['keep', 'clear', 'restore'];

/** A split frame with its decoded pixels (null if they couldn't be read), ready for FrameCompositor. */
export function apngBox(part: ApngPart, rgba: Uint8Array | Uint8ClampedArray | null): FrameBox {
  return { x: part.x, y: part.y, w: part.w, h: part.h, rgba, blend: part.blend ? 'over' : 'replace', dispose: DISPOSE[part.dispose] ?? 'keep' };
}

/** True when the bytes start like a PNG. */
export function isPNG(b: Uint8Array): boolean {
  return b.length >= 8 && SIGNATURE.every((v, i) => b[i] === v);
}

/**
 * Splits an animated PNG into a PNG per frame, with each frame's delay as browsers play it. Null for a PNG
 * with no animation (or one too damaged to split), which then opens as an ordinary image.
 */
export function splitAPNG(bytes: Uint8Array): ApngSplit | null {
  if (!isPNG(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  let ihdr: Uint8Array | null = null;
  const shared: Uint8Array[] = []; // PLTE, tRNS, gAMA… that every frame's PNG needs
  let actl = false;
  let idat = false;
  let declared = 0;
  let loop = 0;
  const frames: { ctl: Uint8Array; data: Uint8Array[] }[] = [];
  let current: { ctl: Uint8Array; data: Uint8Array[] } | null = null;
  while (p + 12 <= bytes.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (p + 12 + len > bytes.length) break;
    const at = p + 8;
    const data = bytes.subarray(at, at + len);
    p += 12 + len;
    if (type === 'IHDR') ihdr = data;
    else if (type === 'acTL') {
      // only before the image data: after it, the file is a still PNG to every viewer
      if (len >= 8 && !idat) {
        actl = true;
        declared = view.getUint32(at);
        loop = view.getUint32(at + 4);
      }
    } else if (type === 'fcTL' && len >= 26) {
      current = { ctl: data, data: [] };
      frames.push(current);
    } else if (type === 'IDAT') {
      idat = true;
      // the default image is a frame only when an fcTL came before it
      if (current && frames.length === 1) current.data.push(data);
    } else if (type === 'fdAT' && len > 4) {
      if (current) current.data.push(data.subarray(4));
    } else if (type === 'IEND') break;
    else if (!frames.length) shared.push(chunk(type, data));
  }
  if (!actl || !ihdr || ihdr.length < 13 || !frames.some((f) => f.data.length)) return null;
  const ih = new DataView(ihdr.buffer, ihdr.byteOffset, ihdr.byteLength);
  const width = ih.getUint32(0);
  const height = ih.getUint32(4);
  const out: ApngPart[] = [];
  for (const f of frames) {
    if (!f.data.length) continue;
    const c = new DataView(f.ctl.buffer, f.ctl.byteOffset, f.ctl.byteLength);
    const w = c.getUint32(4);
    const h = c.getUint32(8);
    const x = c.getUint32(12);
    const y = c.getUint32(16);
    if (!w || !h || x + w > width || y + h > height) continue;
    const head = Uint8Array.from(ihdr);
    head.set(u32(w), 0);
    head.set(u32(h), 4);
    const png = concat([SIGNATURE, chunk('IHDR', head), ...shared, chunk('IDAT', concat(f.data)), chunk('IEND', new Uint8Array(0))]);
    const delay = apngDelay(c.getUint16(20), c.getUint16(22));
    out.push({ png, x, y, w, h, delay, dispose: f.ctl[24] <= 2 ? f.ctl[24] : 0, blend: f.ctl[25] ? 1 : 0 });
  }
  if (!out.length) return null;
  // the first frame cannot put back a picture from before it: it clears instead (the APNG spec)
  if (out[0].dispose === 2) out[0].dispose = 1;
  return { width, height, loop, frames: out, declared: Math.max(declared, out.length) };
}
