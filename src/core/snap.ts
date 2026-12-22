// Clean pixel-art lines. Pixel artists keep to slopes whose steps are all the same length (1:1, 2:1,
// 3:1…), because anything else reads as jagged. Here a drag snaps to the nearest such slope, its length
// to a whole number of steps, and the line is drawn step by step rather than by a general line routine
// (which can leave a short step at either end). Also the lines of an isometric (2:1) tile grid.
// Pure: no DOM.

/** Slopes as [pixels along x, pixels along y] per step. */
export const PIXEL_RATIOS: readonly (readonly [number, number])[] = [
  [1, 0],
  [4, 1],
  [3, 1],
  [2, 1],
  [1, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [0, 1],
];

export interface PixelLine {
  /** Run along x and along y per step (one of PIXEL_RATIOS). */
  ratio: readonly [number, number];
  /** Direction of travel on each axis: 1 or -1. */
  sx: number;
  sy: number;
  /** Whole steps. */
  steps: number;
  /** Offset from the first pixel to the last. */
  dx: number;
  dy: number;
}

/** The ratio whose angle is closest to the drag's. */
export function nearestRatio(dx: number, dy: number, ratios = PIXEL_RATIOS): readonly [number, number] {
  const angle = Math.atan2(Math.abs(dy), Math.abs(dx));
  let best = ratios[0];
  let bestDiff = Infinity;
  for (const r of ratios) {
    const d = Math.abs(Math.atan2(r[1], r[0]) - angle);
    if (d < bestDiff - 1e-9) {
      bestDiff = d;
      best = r;
    }
  }
  return best;
}

/** Offset from the first pixel to the last of a clean line with this ratio and number of steps. */
function lastPixel(ratio: readonly [number, number], steps: number): [number, number] {
  const [a, b] = ratio;
  // along the long axis the steps fill the whole run; along the short one the last step starts the run
  if (a >= b) return [a * steps - 1, b * (steps - 1)];
  return [a * (steps - 1), b * steps - 1];
}

/**
 * Snaps a drag of (dx, dy) pixels from the first pixel to a clean line: the nearest ratio, with as many
 * steps as bring its last pixel closest to where the drag ends. A drag of (0, 0) is a single pixel.
 */
export function snapPixelLine(dx: number, dy: number, ratios = PIXEL_RATIOS): PixelLine {
  dx = Math.round(dx);
  dy = Math.round(dy);
  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;
  if (!dx && !dy) return { ratio: [1, 0], sx, sy, steps: 1, dx: 0, dy: 0 };
  const ratio = nearestRatio(dx, dy, ratios);
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  // the last pixel moves along a straight line as steps grow: E(n) = start + n·(a, b), so project onto it
  const [a, b] = ratio;
  const [ex1, ey1] = lastPixel(ratio, 1);
  const n = ((ax - ex1) * a + (ay - ey1) * b) / (a * a + b * b) + 1;
  let steps = Math.max(1, Math.round(n));
  // the projection can be a step off near the ends; check the neighbours
  let bestD = Infinity;
  for (const s of [steps - 1, steps, steps + 1]) {
    if (s < 1) continue;
    const [ex, ey] = lastPixel(ratio, s);
    const d = (ex - ax) ** 2 + (ey - ay) ** 2;
    if (d < bestD) {
      bestD = d;
      steps = s;
    }
  }
  const [ex, ey] = lastPixel(ratio, steps);
  return { ratio, sx, sy, steps, dx: sx * ex, dy: sy * ey };
}

/** Every pixel of a clean line, first to last, starting at (x, y). */
export function pixelLinePoints(x: number, y: number, line: PixelLine): [number, number][] {
  const [a, b] = line.ratio;
  const out: [number, number][] = [];
  if (a >= b) {
    for (let i = 0; i < line.steps; i++) for (let j = 0; j < a; j++) out.push([x + line.sx * (i * a + j), y + line.sy * i * b]);
  } else {
    for (let i = 0; i < line.steps; i++) for (let j = 0; j < b; j++) out.push([x + line.sx * i * a, y + line.sy * (i * b + j)]);
  }
  return out;
}

/** How a line from (x0, y0) to (x1, y1) would look as a clean line: the snapped line and its points. */
export function cleanLine(x0: number, y0: number, x1: number, y1: number, ratios = PIXEL_RATIOS): { line: PixelLine; points: [number, number][] } {
  const sx0 = Math.round(x0);
  const sy0 = Math.round(y0);
  const line = snapPixelLine(Math.round(x1) - sx0, Math.round(y1) - sy0, ratios);
  return { line, points: pixelLinePoints(sx0, sy0, line) };
}

/** A label such as "2:1" for the status bar. */
export function ratioLabel(ratio: readonly [number, number]): string {
  const [a, b] = ratio;
  if (!b) return 'horizontal';
  if (!a) return 'vertical';
  return a >= b ? `${a}:${b}` : `1:${b}`;
}

/**
 * Every pixel of a 1 px line from (x0, y0) to (x1, y1), first to last, laid in runs as even as its ends
 * allow: all the same length when the slope is clean, otherwise differing by one and spread along the
 * line, so it never starts or ends on a short step the way Bresenham's lines can.
 */
export function evenLinePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const ax = Math.abs(x1 - x0);
  const ay = Math.abs(y1 - y0);
  const sx = x1 < x0 ? -1 : 1;
  const sy = y1 < y0 ? -1 : 1;
  const xMajor = ax >= ay;
  // n pixels along the long axis, shared out between m runs (one per row or column of the short axis)
  const n = (xMajor ? ax : ay) + 1;
  const m = (xMajor ? ay : ax) + 1;
  const out: [number, number][] = [];
  let from = 0;
  for (let i = 0; i < m; i++) {
    // run i ends at its share of the line, rounded: (i + 1) · n / m
    const to = Math.floor(((i + 1) * n * 2 + m) / (2 * m));
    for (let j = from; j < to; j++) out.push(xMajor ? [x0 + sx * j, y0 + sy * i] : [x0 + sx * i, y0 + sy * j]);
    from = to;
  }
  return out;
}

/**
 * The ratio of a line between two pixels (dx, dy) apart when all its steps are the same length:
 * [run, 1] for shallow lines, [1, run] for steep ones, [1, 0] or [0, 1] for straight ones.
 * Null for a single pixel and for lines whose steps can't all match.
 */
export function evenRatio(dx: number, dy: number): [number, number] | null {
  const ax = Math.abs(Math.round(dx));
  const ay = Math.abs(Math.round(dy));
  if (!ax && !ay) return null;
  if (!ay) return [1, 0];
  if (!ax) return [0, 1];
  const n = Math.max(ax, ay) + 1;
  const m = Math.min(ax, ay) + 1;
  if (n % m) return null;
  return ax >= ay ? [n / m, 1] : [1, n / m];
}

/** "2:1" and the like for a line between two pixels (dx, dy) apart, or null when its steps are uneven. */
export function lineRatioLabel(dx: number, dy: number): string | null {
  const r = evenRatio(dx, dy);
  return r ? ratioLabel(r) : null;
}

/**
 * The lines of an isometric tile grid that cross the rectangle (x0, y0)–(x1, y1), as [ax, ay, bx, by]
 * segments in pixels. Every tw × th tile holds one diamond touching the middle of each side, so 2:1 tiles
 * such as 32 × 16 give the usual isometric grid, and the diamonds between them fill the gaps.
 */
export function isoGridLines(x0: number, y0: number, x1: number, y1: number, tw: number, th: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  if (!(tw > 0 && th > 0) || !(x1 > x0 && y1 > y0)) return out;
  for (const dir of [1, -1]) {
    // the lines are x / tw + dir · y / th = k + ½ for whole k
    const at = (x: number, y: number) => x / tw + (dir * y) / th;
    const ends = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
    const hi = Math.max(...ends);
    for (let k = Math.ceil(Math.min(...ends) - 0.5); k + 0.5 <= hi; k++) {
      const u = k + 0.5;
      // where the line meets the left and right edges, kept between the top and bottom
      const ya = dir * th * (u - x0 / tw);
      const yb = dir * th * (u - x1 / tw);
      const top = Math.max(y0, Math.min(ya, yb));
      const bottom = Math.min(y1, Math.max(ya, yb));
      if (bottom - top < 1e-9) continue;
      const xAt = (y: number) => tw * (u - (dir * y) / th);
      out.push([xAt(top), top, xAt(bottom), bottom]);
    }
  }
  return out;
}
