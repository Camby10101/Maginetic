// Flood fill by colour similarity (magic wand, paint bucket).
import { createCanvas } from './canvas';
import type { Rect } from './geom';

export interface FloodResult {
  /** One byte per pixel: 255 inside, 0 outside. */
  mask: Uint8Array;
  bounds: Rect;
}

/**
 * Finds pixels similar to the one at (sx, sy). Tolerance is 0..255 per channel.
 * Transparent seeds match other transparent pixels whatever their stored colour.
 * `wrap`: the fill runs off one edge and back in at the other (seamless tiles).
 */
export function floodMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sx: number,
  sy: number,
  tolerance: number,
  contiguous: boolean,
  wrap = false,
): FloodResult | null {
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
  const si = (sy * w + sx) * 4;
  const r0 = data[si];
  const g0 = data[si + 1];
  const b0 = data[si + 2];
  const a0 = data[si + 3];
  const t = tolerance;
  const clear = a0 === 0;
  const match = (i: number) => {
    const a = data[i + 3];
    if (clear) return a <= t;
    return (
      Math.abs(data[i] - r0) <= t &&
      Math.abs(data[i + 1] - g0) <= t &&
      Math.abs(data[i + 2] - b0) <= t &&
      Math.abs(a - a0) <= t
    );
  };
  const mask = new Uint8Array(w * h);
  let x0 = sx, y0 = sy, x1 = sx, y1 = sy;
  if (!contiguous) {
    let any = false;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (match(p * 4)) {
          mask[p] = 255;
          if (!any) {
            x0 = x1 = x;
            y0 = y1 = y;
            any = true;
          }
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    return { mask, bounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
  }
  if (wrap) {
    // pixel by pixel, with neighbours across the edges
    const seed = sy * w + sx;
    mask[seed] = 255;
    const todo: number[] = [seed];
    while (todo.length) {
      const p = todo.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const row = y * w;
      for (const q of [row + ((x + w - 1) % w), row + ((x + 1) % w), ((y + h - 1) % h) * w + x, ((y + 1) % h) * w + x]) {
        if (mask[q] || !match(q * 4)) continue;
        mask[q] = 255;
        todo.push(q);
      }
    }
    return { mask, bounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
  }
  // scanline fill
  const stack: number[] = [sx, sy];
  while (stack.length) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let p = y * w + x;
    if (mask[p] || !match(p * 4)) continue;
    while (x > 0 && !mask[p - 1] && match((p - 1) * 4)) {
      x--;
      p--;
    }
    let upOpen = false;
    let downOpen = false;
    for (; x < w; x++, p++) {
      if (mask[p] || !match(p * 4)) break;
      mask[p] = 255;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (y > 0) {
        const q = p - w;
        const ok = !mask[q] && match(q * 4);
        if (ok && !upOpen) {
          stack.push(x, y - 1);
          upOpen = true;
        } else if (!ok) upOpen = false;
      }
      if (y < h - 1) {
        const q = p + w;
        const ok = !mask[q] && match(q * 4);
        if (ok && !downOpen) {
          stack.push(x, y + 1);
          downOpen = true;
        } else if (!ok) downOpen = false;
      }
    }
  }
  return { mask, bounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

/** Turns a byte mask into a white canvas whose alpha is the mask (optionally anti-aliased). */
export function maskToCanvas(mask: Uint8Array, w: number, h: number, antialias: boolean, bounds?: Rect): HTMLCanvasElement {
  const r = bounds ?? { x: 0, y: 0, w, h };
  const img = new ImageData(r.w, r.h);
  const d = img.data;
  for (let y = 0; y < r.h; y++) {
    let si = (y + r.y) * w + r.x;
    let di = y * r.w * 4;
    for (let x = 0; x < r.w; x++, si++, di += 4) {
      d[di] = d[di + 1] = d[di + 2] = 255;
      d[di + 3] = mask[si];
    }
  }
  const c = createCanvas(w, h);
  if (!antialias) {
    c.ctx.putImageData(img, r.x, r.y);
    return c.canvas;
  }
  const tmp = createCanvas(r.w, r.h);
  tmp.ctx.putImageData(img, 0, 0);
  c.ctx.filter = 'blur(0.6px)';
  c.ctx.drawImage(tmp.canvas, r.x, r.y);
  c.ctx.filter = 'none';
  return c.canvas;
}

/** Reads a doc-sized RGBA snapshot of one layer (transparent where the layer has no pixels). */
export function layerPixelsDocSpace(canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number): ImageData {
  const c = createCanvas(w, h, true);
  c.ctx.drawImage(canvas, x, y);
  return c.ctx.getImageData(0, 0, w, h);
}
