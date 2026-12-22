import { describe, expect, it } from 'vitest';
import { sliceAt, type Slice } from '../../src/core/slices';
import { layoutSheet, packSheet, sheetData, type SheetDataOptions, type SheetOptions, type SheetPlan } from '../../src/io/spritesheet';
import { image, setPixel } from './helpers';

type Box = { x: number; y: number; w: number; h: number };
type JsonKey = { frame: number; bounds: Box; center?: Box; pivot?: { x: number; y: number } };
type JsonSlice = { name: string; color: string; keys: JsonKey[] };

const lay = (layout: SheetOptions['layout'], o: Partial<SheetOptions> = {}): SheetOptions => ({ layout, columns: 0, spacing: 0, border: 0, scale: 1, ...o });

const data = (plan: SheetPlan, o: Partial<SheetDataOptions> = {}) =>
  sheetData(plan, { image: 's.png', format: 'hash', frameW: 16, frameH: 16, scale: 1, durations: [100, 100, 100, 100, 100, 100], tags: [], appVersion: '0.4.0', ...o }) as {
    frames: Record<string, { trimmed: boolean }>;
    meta: Record<string, unknown> & { slices?: JsonSlice[] };
  };

const hidden = (frame: number) => ({ frame, x: 0, y: 0, w: 0, h: 0 });
// on 16 × 16 frames: a hitbox on frames 2–3 only, a pivot on every frame, a 9-slice panel on frame 5 alone
const HITBOX: Slice = { id: 'a', name: 'hitbox', color: '#e0565b', keys: [{ frame: 2, x: 10, y: 4, w: 6, h: 3 }, hidden(4)] };
const PIVOT: Slice = { id: 'b', name: 'pivot', color: '#F7E26B', keys: [{ frame: 0, x: 4, y: 0, w: 8, h: 16, pivot: { x: 4, y: 16 } }] };
const PANEL: Slice = { id: 'c', name: 'panel', color: '#4fa3e0', keys: [{ frame: 5, x: 1, y: 1, w: 12, h: 12, center: { x: 3, y: 3, w: 6, h: 6 } }] };
// box A, then B on frame 2 alone, then A again
const A = { x: 2, y: 2, w: 4, h: 4 };
const B = { x: 9, y: 3, w: 5, h: 2 };
const SWING: Slice = { id: 'd', name: 'swing', color: '#9a6bd8', keys: [{ frame: 0, ...A }, { frame: 2, ...B }, { frame: 3, ...A }] };

/** The box a slice has on frame i of the file, read back from its keys as an engine does. */
function boxIn(s: JsonSlice, i: number): Box | null {
  let b: Box | null = null;
  for (const k of s.keys) if (k.frame <= i) b = k.bounds;
  return b && b.w && b.h ? b : null;
}

/** Every slice in the file shows, on each frame of the file, what it showed on that frame's source frame. */
function expectSameBoxes(plan: SheetPlan, slices: Slice[], json: JsonSlice[], k = 1) {
  for (const s of json) {
    const src = slices.find((o) => o.name === s.name)!;
    plan.frames.forEach((f, i) => {
      const was = sliceAt(src, f.index);
      expect(boxIn(s, i), `${s.name} on frame ${i}`).toEqual(was && { x: was.x * k, y: was.y * k, w: was.w * k, h: was.h * k });
    });
  }
}

describe('slices in the sheet data', () => {
  it('writes an empty meta.slices when there are none, as Aseprite does, and lists slices after the layers', () => {
    const plan = layoutSheet([0, 1, 2], 16, 16, lay('horizontal'));
    expect(data(plan).meta.slices).toEqual([]);
    expect(data(plan, { slices: [] }).meta.slices).toEqual([]);
    // the panel only shows on frame 5, which is not on this sheet
    expect(data(plan, { slices: [PANEL] }).meta.slices).toEqual([]);
    expect(data(plan, { slices: [HITBOX, PIVOT, PANEL] }).meta.slices!.map((s) => s.name)).toEqual(['hitbox', 'pivot']);
    expect(Object.keys(data(plan, { slices: [PIVOT] }).meta)).toEqual(['app', 'version', 'image', 'format', 'size', 'scale', 'frameTags', 'layers', 'slices']);
    expect(data(plan, { slices: [PIVOT], format: 'array' }).meta.slices).toEqual(data(plan, { slices: [PIVOT] }).meta.slices);
  });

  it('moves keys to the frames in the file, as Aseprite writes them', () => {
    // frames 2–5 of the sprite are frames 0–3 of the file
    const plan = layoutSheet([1, 2, 3, 4], 16, 16, lay('horizontal'));
    const slices = data(plan, { slices: [HITBOX, PIVOT, PANEL] }).meta.slices!;
    expect(slices).toEqual([
      { name: 'hitbox', color: '#e0565bff', keys: [{ frame: 1, bounds: { x: 10, y: 4, w: 6, h: 3 } }, { frame: 3, bounds: { x: 0, y: 0, w: 0, h: 0 } }] },
      { name: 'pivot', color: '#f7e26bff', keys: [{ frame: 0, bounds: { x: 4, y: 0, w: 8, h: 16 }, pivot: { x: 4, y: 16 } }] },
    ]);
    expectSameBoxes(plan, [HITBOX, PIVOT], slices);
  });

  it('scales boxes, 9-slice middles and pivots with the sheet', () => {
    const plan = layoutSheet([4, 5], 16, 16, lay('horizontal', { scale: 2 }));
    const slices = data(plan, { slices: [HITBOX, PIVOT, PANEL], scale: 2 }).meta.slices!;
    expect(slices).toEqual([
      { name: 'pivot', color: '#f7e26bff', keys: [{ frame: 0, bounds: { x: 8, y: 0, w: 16, h: 32 }, pivot: { x: 8, y: 32 } }] },
      { name: 'panel', color: '#4fa3e0ff', keys: [{ frame: 1, bounds: { x: 2, y: 2, w: 24, h: 24 }, center: { x: 6, y: 6, w: 12, h: 12 } }] },
    ]);
    expectSameBoxes(plan, [PIVOT, PANEL], slices, 2);
  });

  it('gives a frame that is on the sheet twice the keys of both places (a row per tag)', () => {
    const tags = [
      { name: 'walk', from: 0, to: 2, direction: 'forward' as const },
      { name: 'run', from: 2, to: 4, direction: 'forward' as const },
    ];
    const plan = layoutSheet([0, 1, 2, 3, 4, 5], 16, 16, lay('tags'), tags);
    expect(plan.frames.map((f) => f.index)).toEqual([0, 1, 2, 2, 3, 4, 5]);
    const slices = data(plan, { slices: [SWING, HITBOX], tags }).meta.slices!;
    expect(slices[0].keys).toEqual([
      { frame: 0, bounds: A },
      { frame: 2, bounds: B },
      { frame: 4, bounds: A },
    ]);
    expectSameBoxes(plan, [SWING, HITBOX], slices);
  });

  it('keeps boxes in whole-frame space on trimmed, merged frames of a packed sheet', () => {
    // 16 × 16 frames with the same small drawing in different places: trimmed, they all share one piece
    const spots = [[2, 2], [9, 8], [4, 10], [2, 2], [12, 1], [6, 6]];
    const frames = spots.map(([x, y]) => {
      const img = image(16, 16);
      for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) setPixel(img, x + i, y + j, [200, 60, 60, 255]);
      return img;
    });
    const all = [0, 1, 2, 3, 4, 5];
    const slices = [SWING, HITBOX, PIVOT, PANEL];
    for (const scale of [1, 3]) {
      const packed = packSheet(all, (i) => frames[i], { ...lay('packed', { scale, spacing: 1 }), trim: true, merge: true, extrude: 1 });
      const plain = layoutSheet(all, 16, 16, lay('horizontal', { scale }));
      const p = data(packed, { slices, scale });
      expect(Object.values(p.frames).every((f) => f.trimmed)).toBe(true);
      expect(packed.frames.map((f) => f.sameAs)).toEqual([undefined, 0, 0, 0, 0, 0]);
      expect(p.meta.slices).toEqual(data(plain, { slices, scale }).meta.slices);
      expectSameBoxes(packed, slices, p.meta.slices!, scale);
    }
  });
});
