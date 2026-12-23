// Snapping: what a moved box, a dragged edge or the pointer lines up with (guides, the grid, the document's edges,
// slices) when it comes within a few screen pixels of it. Pure functions, so they can be tested without a canvas.
// (snap.ts is something else: the pixel-perfect slopes of lines.)
import type { Point, Rect } from './geom';

/** Lines along one axis: single positions (guides, edges) and evenly spaced ones (a grid every `step` from `offset`). */
export interface SnapLines {
  at: number[];
  grids: { step: number; offset: number }[];
}

/** Vertical lines (x positions) and horizontal ones (y positions). */
export interface SnapTargets {
  x: SnapLines;
  y: SnapLines;
}

export const noLines = (): SnapLines => ({ at: [], grids: [] });

export const noTargets = (): SnapTargets => ({ x: noLines(), y: noLines() });

/** The line nearest to v no further than tol, or null. A single line wins a tie with a grid line. */
export function nearestLine(v: number, lines: SnapLines, tol: number): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  for (const a of lines.at) {
    const d = Math.abs(a - v);
    if (d <= tol && d < bestD) {
      best = a;
      bestD = d;
    }
  }
  for (const g of lines.grids) {
    if (!(g.step > 0)) continue;
    const a = g.offset + Math.round((v - g.offset) / g.step) * g.step;
    const d = Math.abs(a - v);
    if (d <= tol && d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/** A position snapped to the nearest line within tol (unchanged when none is that close). */
export const snapValue = (v: number, lines: SnapLines, tol: number): number => nearestLine(v, lines, tol) ?? v;

/** A point snapped on each axis on its own. */
export const snapPoint = (p: Point, t: SnapTargets, tol: number): Point => ({ x: snapValue(p.x, t.x, tol), y: snapValue(p.y, t.y, tol) });

/**
 * The smallest shift that puts one of `values` (a box's edges and middle, say) on a line no further than tol away,
 * or 0 when none is that close. `whole` only takes shifts of whole pixels (a box moved by whole pixels can't put its
 * middle on a line half a pixel off).
 */
export function snapShift(values: number[], lines: SnapLines, tol: number, whole = false): number {
  let best = 0;
  let bestD = Infinity;
  for (const v of values) {
    const a = nearestLine(v, lines, tol);
    if (a === null) continue;
    const d = a - v;
    if (whole && Math.abs(d - Math.round(d)) > 1e-6) continue;
    if (Math.abs(d) < bestD) {
      best = whole ? Math.round(d) : d;
      bestD = Math.abs(d);
    }
  }
  return best;
}

/**
 * How far to move a box that is being moved by (dx, dy): the same, changed just enough to put its left edge, middle
 * or right edge on a vertical line, and its top, middle or bottom on a horizontal one, when one is within tol.
 */
export function snapBoxMove(box: Rect, dx: number, dy: number, t: SnapTargets, tol: number, whole = false): Point {
  const x = box.x + dx;
  const y = box.y + dy;
  return {
    x: dx + snapShift([x, x + box.w / 2, x + box.w], t.x, tol, whole),
    y: dy + snapShift([y, y + box.h / 2, y + box.h], t.y, tol, whole),
  };
}

/**
 * A pixel-mode shape's corner pixels, which cover from..to inclusive along one axis: a line pulls the shape's near
 * edge onto itself, so a pixel just after a line moves onto it, and its far edge stops against it, so a pixel just
 * before a line moves up to it. Returns the pixel to use for `p`, which is the low end (start) or the high end.
 */
export function snapPixelEdge(p: number, lines: SnapLines, tol: number, end: 'low' | 'high'): number {
  // the pixel's edge that would meet the line: its left/top for the low end, its right/bottom for the high end
  const edge = end === 'low' ? p : p + 1;
  const a = nearestLine(edge, lines, tol);
  if (a === null || Math.abs(a - Math.round(a)) > 1e-6) return p;
  return end === 'low' ? Math.round(a) : Math.round(a) - 1;
}
