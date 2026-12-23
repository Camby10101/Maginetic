// What tools snap to (View › Snap To): guides, the grid on show, the canvas's edges and middle, and the current
// frame's slices, each when it is turned on there and showing. The maths is in core/snapping.ts.
import { settings } from '../app/settings';
import type { Doc } from '../core/doc';
import { sliceAt } from '../core/slices';
import { noTargets, type SnapTargets } from '../core/snapping';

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
