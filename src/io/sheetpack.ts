// Packed sprite sheets: frames trimmed to what is drawn on them, identical frames stored once, and the
// pieces packed into the smallest sheet that holds them (a skyline packer), plus edge extrusion against
// colour bleeding when a game engine filters or scales the sheet. No DOM.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Straight RGBA pixels, as in ImageData. */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** What is drawn on a frame: the box around its pixels with alpha > 0, or null when it's empty. */
export function contentBox(px: Pixels): Box | null {
  const { width: w, height: h, data } = px;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (!data[row + x * 4 + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A key for a frame's pixels inside a box (FNV-1a over the bytes plus the size), to find identical frames. */
export function pixelKey(px: { width: number; data: ArrayLike<number> }, b: Box): string {
  let hash = 0x811c9dc5;
  for (let y = b.y; y < b.y + b.h; y++) {
    const start = (y * px.width + b.x) * 4;
    for (let i = start; i < start + b.w * 4; i++) hash = Math.imul(hash ^ px.data[i], 0x01000193);
  }
  return `${b.w}x${b.h}:${(hash >>> 0).toString(16)}`;
}

/** True when box `ab` of `a` and box `bb` of `b` hold exactly the same pixels. */
export function samePixels(a: Pixels, ab: Box, b: Pixels, bb: Box): boolean {
  if (ab.w !== bb.w || ab.h !== bb.h) return false;
  for (let y = 0; y < ab.h; y++) {
    const pa = ((ab.y + y) * a.width + ab.x) * 4;
    const pb = ((bb.y + y) * b.width + bb.x) * 4;
    for (let i = 0; i < ab.w * 4; i++) if (a.data[pa + i] !== b.data[pb + i]) return false;
  }
  return true;
}

/**
 * The pieces to pack for frames `indices`: each frame's box (with `trim` the box around what is drawn,
 * else the whole frame; an empty frame keeps a 1 × 1 corner, as Aseprite does, so it still has a place)
 * and, with `merge`, keys that are equal only for frames whose boxes hold exactly the same pixels.
 */
export function packItems(indices: number[], pixels: (i: number) => Pixels, o: { trim: boolean; merge: boolean }): PackItem[] {
  const seen = new Map<string, { px: Pixels; box: Box; key: string }[]>();
  return indices.map((index) => {
    const px = pixels(index);
    const box = o.trim ? (contentBox(px) ?? { x: 0, y: 0, w: 1, h: 1 }) : { x: 0, y: 0, w: px.width, h: px.height };
    if (!o.merge) return { index, box, key: `#${index}` };
    // the hash finds candidates; the pixels decide
    const hash = pixelKey(px, box);
    const bucket = seen.get(hash) ?? [];
    let match = bucket.find((s) => samePixels(s.px, s.box, px, box));
    if (!match) {
      match = { px, box, key: bucket.length ? `${hash}#${bucket.length}` : hash };
      bucket.push(match);
      seen.set(hash, bucket);
    }
    return { index, box, key: match.key };
  });
}

export interface PackItem {
  /** Source frame index. */
  index: number;
  /** The part of the frame that goes on the sheet (the whole frame, or its trimmed box); null for an empty frame. */
  box: Box | null;
  /** Equal keys mean equal pixels (see pixelKey); used when merging duplicates. */
  key: string;
}

export interface PackOptions {
  /** Identical frames share one place on the sheet. */
  merge: boolean;
  /** Leave out frames with nothing drawn on them. */
  skipEmpty: boolean;
  /** Empty pixels between pieces. */
  padding: number;
  /** Empty pixels around the sheet. */
  border: number;
  /** Edge pixels repeated outward around each piece. */
  extrude: number;
  /** Whole-number upscale. */
  scale: number;
  /** Pick the packing that needs the smallest power-of-two sheet (the size given back is still the packed size). */
  pow2?: boolean;
}

/** The smallest power of two at or above `n` (1, 2, 4, 8…); 0 stays 0. */
export function nextPowerOfTwo(n: number): number {
  if (n <= 0) return 0;
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export interface PackedFrame {
  index: number;
  /** The piece on the sheet (scaled; extrusion lies outside it). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The part of the source frame it shows, in frame pixels (unscaled). Empty frames: a 0 × 0 box. */
  src: Box;
  /** Set when this frame shares the place of an earlier identical frame. */
  sameAs?: number;
}

export interface PackResult {
  width: number;
  height: number;
  frames: PackedFrame[];
}

interface Rect {
  id: number;
  w: number;
  h: number;
}

/** Skyline bottom-left packing into a sheet `width` wide. Returns positions by id and the height used. */
function skyline(rects: Rect[], width: number): { at: Map<number, { x: number; y: number }>; height: number } | null {
  // the skyline: segments of the top edge of what is placed so far, left to right
  let line = [{ x: 0, y: 0, w: width }];
  const at = new Map<number, { x: number; y: number }>();
  let height = 0;
  for (const r of rects) {
    if (r.w > width) return null;
    let best: { x: number; y: number; i: number } | null = null;
    for (let i = 0; i < line.length; i++) {
      const x = line[i].x;
      if (x + r.w > width) break;
      // the rect rests on the highest segment it spans
      let y = 0;
      let left = r.w;
      for (let j = i; j < line.length && left > 0; j++) {
        y = Math.max(y, line[j].y);
        left -= line[j].w;
      }
      if (!best || y < best.y || (y === best.y && x < best.x)) best = { x, y, i };
    }
    if (!best) return null;
    at.set(r.id, { x: best.x, y: best.y });
    height = Math.max(height, best.y + r.h);
    // raise the skyline under the rect
    const next: typeof line = [];
    const end = best.x + r.w;
    for (const s of line) {
      const sEnd = s.x + s.w;
      if (sEnd <= best.x || s.x >= end) next.push(s);
      else {
        if (s.x < best.x) next.push({ x: s.x, y: s.y, w: best.x - s.x });
        if (sEnd > end) next.push({ x: end, y: s.y, w: sEnd - end });
      }
    }
    next.push({ x: best.x, y: best.y + r.h, w: r.w });
    next.sort((a, b) => a.x - b.x);
    // join neighbours at the same height
    line = [];
    for (const s of next) {
      const last = line[line.length - 1];
      if (last && last.y === s.y && last.x + last.w === s.x) last.w += s.w;
      else line.push({ ...s });
    }
  }
  return { at, height };
}

/**
 * Places frames on the smallest sheet that holds them: pieces sorted tallest first and packed along a
 * skyline, trying a range of sheet widths and keeping the smallest (and squarest) result. With `pow2`,
 * the smallest once padded to power-of-two sides.
 */
export function packFrames(items: PackItem[], o: PackOptions): PackResult {
  const scale = Math.max(1, Math.round(o.scale));
  const pad = Math.max(0, Math.round(o.padding));
  const border = Math.max(0, Math.round(o.border));
  const ext = Math.max(0, Math.round(o.extrude));
  const frames: PackedFrame[] = [];
  const firstWithKey = new Map<string, number>();
  const pieces: { id: number; item: PackItem }[] = [];
  for (const it of items) {
    if (!it.box) {
      if (!o.skipEmpty) frames.push({ index: it.index, x: 0, y: 0, w: 0, h: 0, src: { x: 0, y: 0, w: 0, h: 0 } });
      continue;
    }
    const same = o.merge ? firstWithKey.get(it.key) : undefined;
    if (same !== undefined) {
      frames.push({ index: it.index, x: 0, y: 0, w: 0, h: 0, src: { ...it.box }, sameAs: same });
      continue;
    }
    if (o.merge) firstWithKey.set(it.key, it.index);
    pieces.push({ id: it.index, item: it });
    frames.push({ index: it.index, x: 0, y: 0, w: it.box.w * scale, h: it.box.h * scale, src: { ...it.box } });
  }
  // each piece takes its size plus extrusion on both sides plus padding after it
  const rects: Rect[] = pieces
    .map((p) => ({ id: p.id, w: p.item.box!.w * scale + ext * 2 + pad, h: p.item.box!.h * scale + ext * 2 + pad }))
    .sort((a, b) => b.h - a.h || b.w - a.w || a.id - b.id);
  let best: { at: Map<number, { x: number; y: number }>; w: number; h: number } | null = null;
  if (rects.length) {
    const widest = rects.reduce((m, r) => Math.max(m, r.w), 0);
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    const side = Math.ceil(Math.sqrt(area));
    const sum = rects.reduce((s, r) => s + r.w, 0);
    const widthOf = new Map(rects.map((r) => [r.id, r.w]));
    const tries = new Set<number>([widest, sum]);
    for (let k = 0.6; k <= 2.01; k += 0.1) tries.add(Math.max(widest, Math.round(side * k)));
    // for a power-of-two sheet, also the widest packing that fits each power of two
    if (o.pow2) for (let p = nextPowerOfTwo(widest - pad + border * 2); p <= nextPowerOfTwo(sum + border * 2); p *= 2) tries.add(Math.max(widest, p - border * 2 + pad));
    const pot = (w: number, h: number) => nextPowerOfTwo(w + border * 2) * nextPowerOfTwo(h + border * 2);
    const cost = (w: number, h: number) => w * h + Math.abs(w - h) * 0.01;
    for (const tw of tries) {
      const r = skyline(rects, tw);
      if (!r) continue;
      // the padding after the last piece in a row or column is not needed
      let used = 0;
      for (const [id, p] of r.at) used = Math.max(used, p.x + widthOf.get(id)!);
      used -= pad;
      const usedH = r.height - pad;
      const better = !best || (o.pow2 && pot(used, usedH) !== pot(best.w, best.h) ? pot(used, usedH) < pot(best.w, best.h) : cost(used, usedH) < cost(best.w, best.h));
      if (better) best = { at: r.at, w: used, h: usedH };
    }
  }
  const byIndex = new Map(frames.map((f) => [f.index, f]));
  if (best) {
    for (const [id, p] of best.at) {
      const f = byIndex.get(id)!;
      f.x = border + p.x + ext;
      f.y = border + p.y + ext;
    }
  }
  // merged frames point at their first copy
  for (const f of frames) {
    if (f.sameAs === undefined) continue;
    const first = byIndex.get(f.sameAs)!;
    f.x = first.x;
    f.y = first.y;
    f.w = first.w;
    f.h = first.h;
  }
  return { width: best ? best.w + border * 2 : 0, height: best ? best.h + border * 2 : 0, frames };
}

/**
 * Repeats the edge pixels of a piece at (x, y, w, h) outward by `n` pixels, corners included, in an RGBA
 * buffer `width` pixels wide. Keeps filtered or mip-mapped sprites from picking up their neighbours' colours.
 */
export function extrudeEdges(data: Uint8ClampedArray | Uint8Array, width: number, height: number, b: Box, n: number) {
  if (n <= 0 || b.w <= 0 || b.h <= 0) return;
  const copy = (fx: number, fy: number, tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;
    const s = (fy * width + fx) * 4;
    const d = (ty * width + tx) * 4;
    data[d] = data[s];
    data[d + 1] = data[s + 1];
    data[d + 2] = data[s + 2];
    data[d + 3] = data[s + 3];
  };
  for (let k = 1; k <= n; k++) {
    for (let x = b.x - k; x < b.x + b.w + k; x++) {
      const sx = Math.min(b.x + b.w - 1, Math.max(b.x, x));
      copy(sx, b.y, x, b.y - k);
      copy(sx, b.y + b.h - 1, x, b.y + b.h - 1 + k);
    }
    for (let y = b.y; y < b.y + b.h; y++) {
      copy(b.x, y, b.x - k, y);
      copy(b.x + b.w - 1, y, b.x + b.w - 1 + k, y);
    }
  }
}
