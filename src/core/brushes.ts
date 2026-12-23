// Custom brushes' pixels: trimming, cropping, turning and flipping them as the user chooses, and tinting them. The
// library they live in is core/brushlib.ts; 0.6.0 kept them in the settings, deflated and base64-encoded (SavedBrush),
// and they are read that way once to move them into the library.
import { unzlibSync, zlibSync } from 'fflate';
import { ORIENTS, swapsAxes } from './symmetry';

/** RGBA pixels, row by row (the shape of ImageData without needing a canvas). */
export interface BrushPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A saved custom brush. */
export interface SavedBrush {
  id: string;
  name: string;
  w: number;
  h: number;
  /** RGBA pixels, zlib-deflated and base64-encoded. */
  data: string;
}

/** Custom brushes are at most this many pixels wide and high. */
export const MAX_BRUSH_SIDE = 256;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Packs brush pixels for the settings. */
export function encodeBrushPixels(p: BrushPixels): string {
  return toBase64(zlibSync(new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.byteLength), { level: 9 }));
}

/** Unpacks a saved brush, or null when its data is damaged. */
export function decodeBrush(b: Pick<SavedBrush, 'w' | 'h' | 'data'>): BrushPixels | null {
  try {
    const raw = unzlibSync(fromBase64(b.data));
    if (b.w < 1 || b.h < 1 || raw.length !== b.w * b.h * 4) return null;
    return { width: b.w, height: b.h, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength) };
  } catch {
    return null;
  }
}

/** The smallest rectangle holding every pixel that isn't fully transparent, or null when all are. */
export function opaqueBounds(p: BrushPixels): { x: number; y: number; w: number; h: number } | null {
  let x0 = p.width;
  let y0 = p.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (!p.data[(y * p.width + x) * 4 + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A copy of part of the pixels. */
export function cropPixels(p: BrushPixels, r: { x: number; y: number; w: number; h: number }): BrushPixels {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) out.set(p.data.subarray(((r.y + y) * p.width + r.x) * 4, ((r.y + y) * p.width + r.x + r.w) * 4), y * r.w * 4);
  return { width: r.w, height: r.h, data: out };
}

/** The pixels turned or flipped to an orientation (see ORIENTS): pixel for pixel, nothing resampled. */
export function orientPixels(p: BrushPixels, o: number): BrushPixels {
  if (!o) return p;
  const [a, b, c, d] = ORIENTS[o];
  const w = p.width;
  const h = p.height;
  const W = swapsAxes(o) ? h : w;
  const H = swapsAxes(o) ? w : h;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // pixel centres relative to the middle, doubled to keep them whole numbers
      const u = 2 * x + 1 - w;
      const v = 2 * y + 1 - h;
      const nx = (a * u + b * v + W - 1) / 2;
      const ny = (c * u + d * v + H - 1) / 2;
      const s = (y * w + x) * 4;
      out.set(p.data.subarray(s, s + 4), (ny * W + nx) * 4);
    }
  }
  return { width: W, height: H, data: out };
}

/** The brush in one colour: every pixel takes (r, g, b) and keeps its own alpha. */
export function tintPixels(p: BrushPixels, r: number, g: number, b: number): BrushPixels {
  const out = new Uint8ClampedArray(p.data);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }
  return { width: p.width, height: p.height, data: out };
}

/**
 * Where a stamp goes when the pencil puts it down on pixel (x, y): its middle pixel on (x, y), the extra pixel of
 * an even side going right or down, like the pencil's own square tip.
 */
export function stampRectAt(x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  return { x: x - Math.floor((w - 1) / 2), y: y - Math.floor((h - 1) / 2), w, h };
}
