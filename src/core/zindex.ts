// Cel z-index, as in Aseprite 1.3: a cel can move up or down among its layer's neighbours on its own frame.
import type { Layer } from './layer';
import { isRaster } from './layer';

/** The z-index range Cel Properties offers. */
export const Z_MIN = -99;
export const Z_MAX = 99;

/** A z-index kept to a whole number in range (0 for anything else). */
export const cleanZ = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(Z_MIN, Math.min(Z_MAX, Math.round(v))) : 0);

/** The z-index of a layer's cel on the frame with this id (0 for groups, adjustment layers and no z-index). */
export function zOf(l: Layer, frameId: string): number {
  return isRaster(l) ? (l.celZ.get(frameId) ?? 0) : 0;
}

/** A badge for a cel chip: '↑2', '↓1', or '' at 0. */
export const zBadge = (z: number) => (z > 0 ? `↑${z}` : z < 0 ? `↓${-z}` : '');

/**
 * Layers of one group (or the top level), bottom to top, in the order they draw on a frame: by position plus z-index,
 * a tie going to the higher z-index, as Aseprite draws them. A clipping mask (a base with layers clipped onto it) moves
 * as one and keeps its place, as does a clipped layer: their z-indexes are ignored. Returns `list` itself when no
 * z-index changes anything.
 */
export function zOrder<T extends Layer>(list: readonly T[], z: (l: T) => number): readonly T[] {
  if (!list.some((l) => z(l) !== 0)) return list;
  const units: { at: number; z: number; layers: T[] }[] = [];
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    let j = i + 1;
    if (!l.clip) while (j < list.length && list[j].clip) j++;
    const alone = j === i + 1 && !l.clip;
    units.push({ at: i, z: alone ? z(l) : 0, layers: list.slice(i, j) });
    i = j - 1;
  }
  if (!units.some((u) => u.z !== 0)) return list;
  units.sort((a, b) => a.at + a.z - (b.at + b.z) || a.z - b.z || a.at - b.at);
  return units.flatMap((u) => u.layers);
}
