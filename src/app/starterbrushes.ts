// The starter brush sets that come with Maginetic: original pixel art drawn for it (src/app/brushart/*.json), each
// set a few rows of palette characters per brush, with the pick mode, colour mode and stroke settings it paints best with.
import { DEFAULT_STROKE, validStroke, type BrushSet } from '../core/brushlib';
import type { PickMode } from '../core/tips';

/** Bumped when a version adds starter sets: those are added to libraries made before it. */
export const STARTER_VERSION = 1;

export interface BrushArt {
  /** The set's name in the library. */
  name: string;
  /** Kept with the set, so Restore Starter Brushes knows it. */
  key: string;
  /** The STARTER_VERSION that first had it. */
  since?: number;
  pick?: PickMode;
  color?: BrushSet['color'];
  stroke?: Partial<BrushSet['stroke']>;
  palette: Record<string, string>;
  /** Rows of palette characters, "." for see-through; `frames` for an animated brush. */
  brushes: { name: string; rows?: string[]; frames?: string[][] }[];
}

export interface StarterSet {
  starter: string;
  since: number;
  set: Omit<BrushSet, 'id' | 'order'>;
}

const files = import.meta.glob('./brushart/*.json', { eager: true, import: 'default' }) as Record<string, BrushArt>;

/** One brush frame's RGBA pixels from rows of palette characters. */
export function artPixels(rows: string[], palette: Record<string, string>): { w: number; h: number; data: Uint8ClampedArray } {
  const h = rows.length;
  const w = Math.max(0, ...rows.map((r) => r.length));
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const hex = palette[row[x]];
      if (!hex) continue;
      const n = parseInt(hex.slice(1, 7), 16);
      data.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], (y * w + x) * 4);
    }
  });
  return { w, h, data };
}

/** A set built from its art (brushes get their ids when they go into the library). */
export function setFromArt(a: BrushArt): StarterSet['set'] {
  return {
    name: a.name,
    starter: a.key,
    pick: a.pick ?? 'one',
    color: a.color ?? 'own',
    stroke: validStroke({ ...DEFAULT_STROKE, ...a.stroke }),
    brushes: a.brushes.map((b, i) => {
      const frames = (b.frames ?? [b.rows ?? []]).map((rows) => artPixels(rows, a.palette));
      return { id: `${a.key}-${i + 1}`, name: b.name, w: frames[0].w, h: frames[0].h, frames: frames.map((f) => f.data) };
    }),
  };
}

/** The art files in their set order (file names start with a number). */
export const BRUSH_ARTS: BrushArt[] = Object.keys(files)
  .sort()
  .map((k) => files[k]);

/** The starter sets, fresh copies each time. */
export function starterSets(): StarterSet[] {
  return BRUSH_ARTS.map((a) => ({ starter: a.key, since: a.since ?? 1, set: setFromArt(a) }));
}
