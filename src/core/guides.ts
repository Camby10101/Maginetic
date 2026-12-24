// Guides: straight lines across the canvas that moves, selections, shapes, crop, Free Transform and slices snap to.
// They belong to the document rather than to a frame, lie between whole pixels and are saved with it. Pure functions,
// so they can be tested without a canvas.
import type { Mat, Point } from './geom';

/** 'h' runs across the canvas at y = pos, 'v' up and down it at x = pos. */
export type GuideDir = 'h' | 'v';

export interface Guide {
  dir: GuideDir;
  /** In whole pixels from the canvas's top (h) or left (v) edge: the line between pixel pos - 1 and pixel pos. */
  pos: number;
}

/** The furthest a guide may lie beyond the canvas, as a share of its size, before files and edits drop it. */
const REACH = 1;

/** Whether a position is close enough to a size-pixel canvas to keep a guide there. */
export const guideInReach = (pos: number, size: number) => pos >= -size * REACH && pos <= size * (1 + REACH);

/** The guides without repeats (the first of each orientation and position stays). */
export function uniqueGuides(guides: Guide[]): Guide[] {
  const seen = new Set<string>();
  return guides.filter((g) => {
    const k = `${g.dir}${g.pos}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Guides read from a file (.mgn or PSD), for a w × h canvas: anything that isn't a guide, or lies far off the
 * canvas, is left out, and positions are rounded to whole pixels.
 */
export function validGuides(v: unknown, w = Infinity, h = Infinity): Guide[] {
  if (!Array.isArray(v)) return [];
  const out: Guide[] = [];
  for (const g of v) {
    if (!g || typeof g !== 'object') continue;
    const { dir, pos } = g as Record<string, unknown>;
    if ((dir !== 'h' && dir !== 'v') || typeof pos !== 'number' || !Number.isFinite(pos)) continue;
    const p = Math.round(pos);
    if (!guideInReach(p, dir === 'h' ? h : w)) continue;
    out.push({ dir, pos: p });
  }
  return uniqueGuides(out);
}

/** The guides as they are saved: plain copies. */
export const guidesJSON = (guides: Guide[]): Guide[] => guides.map((g) => ({ dir: g.dir, pos: g.pos }));

const isZero = (v: number) => Math.abs(v) < 1e-9;

/**
 * Guides after the whole document changes by m (old document coordinates to new ones: a flip, a quarter turn, Image
 * Size, Canvas Size, a crop or a trim) to a w × h canvas. Guides go with the picture, a quarter turn makes horizontal
 * ones vertical, positions are rounded to whole pixels, and those left outside the new canvas go. A turn by any other
 * angle leaves them where they are (they could no longer follow the picture and stay straight).
 */
export function guidesThrough(guides: Guide[], m: Mat, w: number, h: number): Guide[] {
  const straight = isZero(m[1]) && isZero(m[2]);
  const quarter = isZero(m[0]) && isZero(m[3]);
  const out: Guide[] = [];
  for (const g of guides) {
    let dir = g.dir;
    let pos = g.pos;
    if (straight) pos = g.dir === 'v' ? m[0] * g.pos + m[4] : m[3] * g.pos + m[5];
    else if (quarter) {
      // x' = m[2]·y + m[4] and y' = m[1]·x + m[5]: a line across (fixed y) becomes one up and down (fixed x)
      dir = g.dir === 'h' ? 'v' : 'h';
      pos = g.dir === 'h' ? m[2] * g.pos + m[4] : m[1] * g.pos + m[5];
    }
    pos = Math.round(pos);
    if (pos < 0 || pos > (dir === 'v' ? w : h)) continue;
    out.push({ dir, pos });
  }
  return uniqueGuides(out);
}

/** Guides moved by (dx, dy) onto a w × h canvas (Canvas Size, crop): those left outside it go. */
export const offsetGuides = (guides: Guide[], dx: number, dy: number, w: number, h: number): Guide[] =>
  guidesThrough(guides, [1, 0, 0, 1, dx, dy], w, h);

/** The guide nearest to p within tol (document pixels), or -1. */
export function guideNear(guides: Guide[], p: Point, tol: number): number {
  let best = -1;
  let bestD = tol;
  guides.forEach((g, i) => {
    const d = Math.abs((g.dir === 'h' ? p.y : p.x) - g.pos);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}
