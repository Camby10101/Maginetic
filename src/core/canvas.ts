import type { Rect } from './geom';

export type Ctx = CanvasRenderingContext2D;

export interface CanvasPair {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
}

/** Creates a 2D canvas. `readback` hints that pixels are read often (keeps it on the CPU). */
export function createCanvas(w: number, h: number, readback = false): CanvasPair {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: readback })!;
  return { canvas, ctx };
}

export function ctxOf(canvas: HTMLCanvasElement): Ctx {
  return canvas.getContext('2d')!;
}

export function cloneCanvas(src: HTMLCanvasElement): CanvasPair {
  const c = createCanvas(src.width, src.height);
  c.ctx.drawImage(src, 0, 0);
  return c;
}

export function cropCanvas(src: CanvasImageSource, r: Rect): CanvasPair {
  const c = createCanvas(r.w, r.h);
  c.ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return c;
}

export function resetCtx(ctx: Ctx) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.imageSmoothingEnabled = true;
}

/** Reads pixels, clamped to the canvas; returns null for an empty intersection. */
export function readPixels(ctx: Ctx, r: Rect): ImageData | null {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const x2 = Math.min(ctx.canvas.width, Math.ceil(r.x + r.w));
  const y2 = Math.min(ctx.canvas.height, Math.ceil(r.y + r.h));
  if (x2 <= x || y2 <= y) return null;
  return ctx.getImageData(x, y, x2 - x, y2 - y);
}

/** Computes the bounding box of pixels with alpha > threshold. */
export function alphaBounds(data: ImageData, threshold = 0, ox = 0, oy = 0): Rect | null {
  const { width: w, height: h } = data;
  const d = data.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    let row = y * w * 4 + 3;
    for (let x = 0; x < w; x++, row += 4) {
      if (d[row] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0 + ox, y: y0 + oy, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Scratch canvases reused for temporary compositing work. */
const scratch = new Map<string, CanvasPair>();
export function scratchCanvas(key: string, w: number, h: number): CanvasPair {
  let c = scratch.get(key);
  if (!c) {
    c = createCanvas(w, h);
    scratch.set(key, c);
  }
  if (c.canvas.width < w || c.canvas.height < h) {
    c.canvas.width = Math.max(c.canvas.width, Math.ceil(w));
    c.canvas.height = Math.max(c.canvas.height, Math.ceil(h));
  }
  resetCtx(c.ctx);
  return c;
}

let checkerTile: HTMLCanvasElement | null = null;
let checkerKey = '';
export function checkerPattern(ctx: Ctx, size: number, a: string, b: string): CanvasPattern {
  const key = `${size}|${a}|${b}`;
  if (!checkerTile || checkerKey !== key) {
    const t = createCanvas(size * 2, size * 2);
    t.ctx.fillStyle = b;
    t.ctx.fillRect(0, 0, size * 2, size * 2);
    t.ctx.fillStyle = a;
    t.ctx.fillRect(0, 0, size, size);
    t.ctx.fillRect(size, size, size, size);
    checkerTile = t.canvas;
    checkerKey = key;
  }
  return ctx.createPattern(checkerTile, 'repeat')!;
}

/**
 * Above this many pixels an image is left to canvas.toBlob, which encodes it a little at a time while the window is idle rather
 * than all at once (at this size, up to about a quarter of a second).
 */
const ENCODE_NOW_MAX = 2048 * 2048;

/**
 * Encodes a canvas straight away with the browser's own encoder; null when it can't (a very large or empty canvas, or a type
 * the browser doesn't write). canvas.toBlob waits for the window to be idle and, when it isn't (an animation playing, a busy
 * or slow machine), only gives up waiting after about a second, for every image: saving a document with sixty cels then took
 * over a minute. toDataURL runs the same encoder without waiting.
 */
function encodeNow(canvas: HTMLCanvasElement, type: string, quality?: number): Uint8Array | null {
  if (canvas.width * canvas.height > ENCODE_NOW_MAX) return null;
  let url: string;
  try {
    url = canvas.toDataURL(type, quality);
  } catch {
    return null;
  }
  const head = `data:${type};base64,`;
  if (!url.startsWith(head)) return null;
  const bin = atob(url.slice(head.length));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeWhenIdle(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality),
  );
}

/** Encodes a canvas as an image file (PNG for a type the browser can't write). */
export async function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  const now = encodeNow(canvas, type, quality);
  return now ? new Blob([now as BlobPart], { type }) : encodeWhenIdle(canvas, type, quality);
}

/** Encodes a canvas as the bytes of an image file, as canvasToBlob does. */
export async function canvasBytes(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Uint8Array> {
  return encodeNow(canvas, type, quality) ?? new Uint8Array(await (await encodeWhenIdle(canvas, type, quality)).arrayBuffer());
}

export async function blobToCanvas(blob: Blob): Promise<CanvasPair> {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' });
  const c = createCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return c;
}
