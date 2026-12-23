// Pixel geometry for the shape tools: rounded rectangles, polygons, Bézier curves and filled contours, laid
// out as whole pixels so that 1 px outlines come out clean (each pixel touching the next, no doubled corners).
// Points are pixel indexes: (x, y) is the pixel whose top-left corner is at x, y.
import { evenLinePoints } from './snap';

export type Px = [number, number];

/** A horizontal run of pixels on row y, from x0 up to (not including) x1. */
export interface Span {
  y: number;
  x0: number;
  x1: number;
}

// ---------- rounded rectangles ----------

/**
 * How many pixels each row of a rounded corner gives up, from the outer row in, for corner radius r: the corner
 * is a quarter of the pixel disc of radius r, with any L-shaped step smoothed into a diagonal so the corner's
 * 1 px outline has no doubled pixels. The result reads the same down a column as along a row.
 */
export function cornerInsets(r: number): number[] {
  r = Math.max(0, Math.floor(r));
  const ins: number[] = [];
  for (let i = 0; i < r; i++) ins.push(r - Math.floor(Math.sqrt(r * r - (r - i) * (r - i))));
  // a run of two or more pixels turning straight down leaves an L-shaped corner: take its last pixel
  for (let i = 1; i < r; i++) {
    const run = ins[i - 1] - ins[i];
    const next = ins[i] - (i + 1 < r ? ins[i + 1] : 0);
    if (run >= 2 && next === 0) ins[i] += 1;
  }
  return ins;
}

/** The largest corner radius a w × h rectangle has room for. */
export const maxCornerRadius = (w: number, h: number) => Math.max(0, Math.floor((Math.min(w, h) - 1) / 2));

/** The rows of a filled w × h rounded rectangle with corner radius r, as spans relative to its top-left corner. */
export function roundRectSpans(w: number, h: number, r: number): Span[] {
  const ins = cornerInsets(Math.min(r, maxCornerRadius(w, h)));
  const out: Span[] = [];
  for (let y = 0; y < h; y++) {
    const i = Math.min(y, h - 1 - y);
    const n = i < ins.length ? ins[i] : 0;
    if (w - 2 * n > 0) out.push({ y, x0: n, x1: w - n });
  }
  return out;
}

/**
 * The outline of a w × h rounded rectangle, t pixels thick, as spans. A 1 px outline is the shape's edge pixels
 * (those with a side open to the outside); thicker ones are the shape less a smaller rounded rectangle inside it.
 */
export function roundRectRing(w: number, h: number, r: number, t: number): Span[] {
  const outer = roundRectSpans(w, h, r);
  t = Math.max(1, Math.floor(t));
  if (2 * t >= w || 2 * t >= h) return outer;
  const row = (spans: Span[], dy: number, dx: number) => {
    const m = new Map<number, [number, number]>();
    for (const s of spans) m.set(s.y + dy, [s.x0 + dx, s.x1 + dx]);
    return m;
  };
  let inner: Map<number, [number, number]>;
  if (t === 1) {
    // a pixel is inside the outline when all four of its neighbours are in the shape
    const o = row(outer, 0, 0);
    inner = new Map();
    for (const s of outer) {
      const up = o.get(s.y - 1);
      const down = o.get(s.y + 1);
      if (!up || !down) continue;
      const x0 = Math.max(s.x0 + 1, up[0], down[0]);
      const x1 = Math.min(s.x1 - 1, up[1], down[1]);
      if (x1 > x0) inner.set(s.y, [x0, x1]);
    }
  } else {
    inner = row(roundRectSpans(w - 2 * t, h - 2 * t, Math.max(0, r - t)), t, t);
  }
  const out: Span[] = [];
  for (const s of outer) {
    const i = inner.get(s.y);
    if (!i) {
      out.push(s);
      continue;
    }
    if (i[0] > s.x0) out.push({ y: s.y, x0: s.x0, x1: i[0] });
    if (s.x1 > i[1]) out.push({ y: s.y, x0: i[1], x1: s.x1 });
  }
  return out;
}

// ---------- lines, curves and outlines ----------

const adjacent = (a: Px, b: Px) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;

/**
 * Drops the middle pixel of every L-shaped corner (two pixels that touch diagonally with a third tucked into
 * the corner between them), the way the pencil's pixel-perfect mode does. The first and last pixels stay.
 */
export function pixelPerfect(points: Px[]): Px[] {
  const out: Px[] = [];
  for (const p of points) {
    const n = out.length;
    if (n && out[n - 1][0] === p[0] && out[n - 1][1] === p[1]) continue;
    if (n >= 2) {
      const a = out[n - 2];
      const b = out[n - 1];
      const l = (a[0] === b[0] || a[1] === b[1]) && (p[0] === b[0] || p[1] === b[1]) && a[0] !== p[0] && a[1] !== p[1];
      if (l) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Joins points into one unbroken path of pixels, filling any gap with a straight pixel line. */
export function connectPixels(points: Px[]): Px[] {
  const out: Px[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) continue;
    if (last && !adjacent(last, p)) out.push(...evenLinePoints(last[0], last[1], p[0], p[1]).slice(1));
    else out.push(p);
  }
  return out;
}

/** A point on the cubic Bézier p0 → p3 with control points p1, p2. */
export function bezierAt(p0: Px, p1: Px, p2: Px, p3: Px, t: number): Px {
  const s = 1 - t;
  const a = s * s * s;
  const b = 3 * s * s * t;
  const c = 3 * s * t * t;
  const d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

/**
 * The pixels of a cubic Bézier curve between pixel p0 and pixel p3, bent by control points p1 and p2: one pixel
 * wide, each pixel touching the one before, with no doubled corners.
 */
export function bezierPixels(p0: Px, p1: Px, p2: Px, p3: Px): Px[] {
  const d = (a: Px, b: Px) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // dense enough that the curve never moves a whole pixel between samples
  const n = Math.max(1, Math.ceil((d(p0, p1) + d(p1, p2) + d(p2, p3)) * 4));
  const pts: Px[] = [];
  for (let i = 0; i <= n; i++) {
    const [x, y] = bezierAt(p0, p1, p2, p3, i / n);
    pts.push([Math.round(x), Math.round(y)]);
  }
  pts[0] = [Math.round(p0[0]), Math.round(p0[1])];
  pts[pts.length - 1] = [Math.round(p3[0]), Math.round(p3[1])];
  return pixelPerfect(connectPixels(pts));
}

/** The outline of a polygon through pixel corners: straight pixel lines from point to point, closed or open. */
export function polylinePixels(points: Px[], closed: boolean): Px[] {
  if (!points.length) return [];
  const out: Px[] = [[points[0][0], points[0][1]]];
  const n = points.length;
  const segs = closed && n > 2 ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    out.push(...evenLinePoints(a[0], a[1], b[0], b[1]).slice(1));
  }
  // a closed outline ends back on its first pixel
  if (closed && out.length > 1 && out[out.length - 1][0] === out[0][0] && out[out.length - 1][1] === out[0][1]) out.pop();
  return out;
}

/**
 * Everything a closed pixel outline encloses, including the outline itself, as spans: the pixels that can't be
 * reached from outside the outline's bounds without crossing it. Loops of a self-crossing outline are all filled.
 */
export function fillOutline(outline: Px[]): Span[] {
  if (!outline.length) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of outline) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  // a one-pixel margin all round, so the outside is connected
  const ox = minX - 1;
  const oy = minY - 1;
  const w = maxX - minX + 3;
  const h = maxY - minY + 3;
  const cells = new Uint8Array(w * h); // 1 = outline, 2 = outside
  for (const [x, y] of outline) cells[(y - oy) * w + (x - ox)] = 1;
  const stack = [0];
  cells[0] = 2;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0 && !cells[i - 1]) (cells[i - 1] = 2), stack.push(i - 1);
    if (x < w - 1 && !cells[i + 1]) (cells[i + 1] = 2), stack.push(i + 1);
    if (y > 0 && !cells[i - w]) (cells[i - w] = 2), stack.push(i - w);
    if (y < h - 1 && !cells[i + w]) (cells[i + w] = 2), stack.push(i + w);
  }
  const out: Span[] = [];
  for (let y = 1; y < h - 1; y++) {
    let start = -1;
    for (let x = 1; x < w; x++) {
      const inside = cells[y * w + x] !== 2 && x < w - 1;
      if (inside && start < 0) start = x;
      else if (!inside && start >= 0) {
        out.push({ y: y + oy, x0: start + ox, x1: x + ox });
        start = -1;
      }
    }
  }
  return out;
}

/** A filled polygon through pixel corners: its outline and everything inside it. */
export function polygonSpans(points: Px[]): Span[] {
  return fillOutline(polylinePixels(points, true));
}

/** A freehand contour: the pixel path the pointer drew (made unbroken), closed with a straight line back to its start. */
export function contourOutline(points: Px[]): Px[] {
  const path = connectPixels(points);
  if (path.length < 2) return path;
  const a = path[path.length - 1];
  const b = path[0];
  return [...path, ...evenLinePoints(a[0], a[1], b[0], b[1]).slice(1, -1)];
}

/** The number of pixels in a list of spans. */
export const spanArea = (spans: Span[]) => spans.reduce((n, s) => n + s.x1 - s.x0, 0);
