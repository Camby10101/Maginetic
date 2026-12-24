// What tools snap to (View › Snap To): guides, the grid on show, the canvas's edges and middle, and the current
// frame's slices, each when it is turned on there and showing. The maths is in core/snapping.ts.
import { settings } from '../app/settings';
import { alphaBounds, readPixels } from '../core/canvas';
import type { Doc } from '../core/doc';
import { sliceAt } from '../core/slices';
import type { Point, Rect } from '../core/geom';
import type { RasterLayer } from '../core/layer';
import { noTargets, snapBoxMove, snapPoint, type SnapTargets } from '../core/snapping';

/** How close something has to come to a line to snap to it, in screen pixels (so the same at any zoom). */
export const SNAP_PX = 6;

export interface Snapper {
  t: SnapTargets;
  /** SNAP_PX in document pixels at the current zoom. */
  tol: number;
}

/**
 * The lines to snap to in `doc` at this zoom, or null when snapping is off or there are none. `guides: false` leaves
 * the guides out (a guide being dragged snaps to everything else).
 */
export function snapper(doc: Doc | null, zoom: number, o: { guides?: boolean } = {}): Snapper | null {
  if (!doc || !settings.snap || !(zoom > 0)) return null;
  const t = noTargets();
  if (settings.snapGuides && settings.showGuides && o.guides !== false) {
    for (const g of doc.guides) (g.dir === 'v' ? t.x : t.y).at.push(g.pos);
  }
  if (settings.snapEdges) {
    t.x.at.push(0, doc.width / 2, doc.width);
    t.y.at.push(0, doc.height / 2, doc.height);
  }
  if (settings.snapGrid) {
    if (settings.pixelGrid && zoom >= settings.pixelGridMinZoom) {
      t.x.grids.push({ step: 1, offset: 0 });
      t.y.grids.push({ step: 1, offset: 0 });
    }
    if (settings.tileGrid && settings.tileW > 0 && settings.tileH > 0) {
      t.x.grids.push({ step: settings.tileW, offset: 0 });
      t.y.grids.push({ step: settings.tileH, offset: 0 });
    }
    const l = doc.activeRaster;
    const tm = l?.visible ? l.tilemap : null;
    if (tm && tm.tileW > 0 && tm.tileH > 0) {
      t.x.grids.push({ step: tm.tileW, offset: tm.ox });
      t.y.grids.push({ step: tm.tileH, offset: tm.oy });
    }
  }
  if (settings.snapSlices && settings.showSlices) {
    for (const s of doc.slices) {
      const k = sliceAt(s, doc.frameIndex);
      if (!k) continue;
      t.x.at.push(k.x, k.x + k.w);
      t.y.at.push(k.y, k.y + k.h);
    }
  }
  if (!t.x.at.length && !t.y.at.length && !t.x.grids.length && !t.y.grids.length) return null;
  return { t, tol: SNAP_PX / zoom };
}

/** A point snapped on each axis to the nearest line within reach (as it was, with snapping off or nothing near). */
export function snapAt(doc: Doc | null, zoom: number, p: Point): Point {
  const s = snapper(doc, zoom);
  return s ? snapPoint(p, s.t, s.tol) : { x: p.x, y: p.y };
}

/**
 * How far to move a box being dragged by (dx, dy) whole pixels: the same, changed just enough to put its edges or its
 * middle on lines within reach (see snapBoxMove). `straight`: a Shift drag held to one axis keeps the other at 0.
 */
export function snapMove(doc: Doc | null, zoom: number, box: Rect | null, dx: number, dy: number, straight = false): Point {
  const s = box && snapper(doc, zoom);
  if (!s || !box) return { x: dx, y: dy };
  const m = snapBoxMove(box, dx, dy, s.t, s.tol, true);
  return { x: straight && !dx ? 0 : m.x, y: straight && !dy ? 0 : m.y };
}

/** What of a layer snaps when it is moved: the box of its painted pixels (its whole canvas when that is huge), or null. */
export function snapBoxOf(layer: RasterLayer): Rect | null {
  const { width: w, height: h } = layer.canvas;
  // reading every pixel of a very large layer would hold up the start of the drag
  if (w * h > 16_000_000) return layer.bounds();
  const data = readPixels(layer.ctx, { x: 0, y: 0, w, h });
  return data ? alphaBounds(data, 0, layer.x, layer.y) : null;
}
