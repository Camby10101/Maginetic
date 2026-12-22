import { describe, expect, it } from 'vitest';
import { alignOffsets } from '../../src/core/align';
import {
  defaultCenter,
  hideSliceOn,
  mirrorSliceFrames,
  newSliceKey,
  offsetSlices,
  remapSlices,
  scaleSlices,
  setSliceKey,
  shownFramesText,
  sliceAt,
  slicesAfterDelete,
  slicesAfterInsert,
  slicesJSON,
  transformSlices,
  uniqueSliceName,
  validSlices,
  type Slice,
} from '../../src/core/slices';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const base = (): Slice => ({ id: 's1', name: 'hitbox', color: '#e0565b', keys: [{ frame: 0, ...box(2, 3, 4, 5) }] });

describe('slices', () => {
  it('a key holds until the next one', () => {
    let s = base();
    s = setSliceKey(s, 3, box(10, 10, 2, 2), 'from', 8);
    expect(sliceAt(s, 0)).toMatchObject(box(2, 3, 4, 5));
    expect(sliceAt(s, 2)).toMatchObject(box(2, 3, 4, 5));
    expect(sliceAt(s, 3)).toMatchObject(box(10, 10, 2, 2));
    expect(sliceAt(s, 7)).toMatchObject(box(10, 10, 2, 2));
  });

  it('can change one frame only, or every frame', () => {
    let s = setSliceKey(base(), 2, box(0, 0, 1, 1), 'only', 6);
    expect(sliceAt(s, 1)).toMatchObject(box(2, 3, 4, 5));
    expect(sliceAt(s, 2)).toMatchObject(box(0, 0, 1, 1));
    expect(sliceAt(s, 3)).toMatchObject(box(2, 3, 4, 5));
    s = setSliceKey(s, 4, box(7, 7, 7, 7), 'all', 6);
    expect(s.keys).toEqual([{ frame: 0, ...box(7, 7, 7, 7) }]);
  });

  it('hides a slice on some frames (an attack hitbox on one frame only)', () => {
    let s: Slice = { id: 'h', name: 'hitbox', color: '#e0565b', keys: [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }] };
    s = setSliceKey(s, 2, box(5, 5, 6, 3), 'only', 4);
    expect([0, 1, 2, 3].map((f) => !!sliceAt(s, f))).toEqual([false, false, true, false]);
    s = hideSliceOn(s, 2, 'only', 4);
    expect([0, 1, 2, 3].map((f) => !!sliceAt(s, f))).toEqual([false, false, false, false]);
    // a slice whose first key comes late is not there before it
    const late = setSliceKey({ id: 'x', name: 'x', color: '#000000', keys: [] }, 2, box(1, 1, 1, 1), 'from', 4);
    expect([0, 1, 2, 3].map((f) => !!sliceAt(late, f))).toEqual([false, false, true, true]);
  });

  it('drops keys that change nothing', () => {
    const s = setSliceKey(base(), 3, box(2, 3, 4, 5), 'from', 8);
    expect(s.keys.length).toBe(1);
  });

  it('follows frames as they are added and deleted', () => {
    let s = setSliceKey(base(), 2, box(9, 9, 1, 1), 'only', 5);
    // keys at 0, 2 (the 1 × 1 box), 3 (back to the first box)
    expect(s.keys.map((k) => k.frame)).toEqual([0, 2, 3]);
    const [ins] = slicesAfterInsert([s], 0);
    expect(ins.keys.map((k) => k.frame)).toEqual([0, 3, 4]);
    expect(sliceAt(ins, 1)).toMatchObject(box(2, 3, 4, 5));
    // deleting frame 2 (the 1 × 1 frame): frame 3 had its own key, which now starts at 2
    const [del] = slicesAfterDelete([s], 2);
    expect(del.keys.map((k) => k.frame)).toEqual([0]);
    expect(sliceAt(del, 2)).toMatchObject(box(2, 3, 4, 5));
    // deleting a keyed frame whose next frame had no key: the box carries on
    const t = setSliceKey(base(), 2, box(9, 9, 1, 1), 'from', 5);
    const [d2] = slicesAfterDelete([t], 2);
    expect(sliceAt(d2, 2)).toMatchObject(box(9, 9, 1, 1));
    // deleting the last frame: its key has no frame to carry on to, and none is left past the end
    const u = setSliceKey(base(), 4, box(9, 9, 1, 1), 'only', 5);
    expect(u.keys.map((k) => k.frame)).toEqual([0, 4]);
    const [d3] = slicesAfterDelete([u], 4, 5);
    expect(d3.keys.map((k) => k.frame)).toEqual([0]);
    expect(sliceAt(d3, 3)).toMatchObject(box(2, 3, 4, 5));
  });

  it('follows frames that are moved, reversed or copied', () => {
    // hitbox only on frame 1 of 4
    let s: Slice = { id: 'h', name: 'hitbox', color: '#e0565b', keys: [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }] };
    s = setSliceKey(s, 1, box(5, 5, 2, 2), 'only', 4);
    const on = (x: Slice, n: number) => Array.from({ length: n }, (_, f) => !!sliceAt(x, f));
    expect(on(s, 4)).toEqual([false, true, false, false]);
    const [rev] = remapSlices([s], [3, 2, 1, 0]);
    expect(on(rev, 4)).toEqual([false, false, true, false]);
    const [moved] = remapSlices([s], [1, 0, 2, 3]);
    expect(on(moved, 4)).toEqual([true, false, false, false]);
    expect(moved.keys[0].frame).toBe(0);
    // two new frames appended copy the last frame: still hidden
    const [more] = remapSlices([s], [0, 1, 2, 3, -1, -1]);
    expect(on(more, 6)).toEqual([false, true, false, false, false, false]);
    // a new frame right after the hitbox frame shows it too
    const [ins] = remapSlices([s], [0, 1, -1, 2, 3]);
    expect(on(ins, 5)).toEqual([false, true, true, false, false]);
    // and a slice on every frame stays one key
    const [all] = remapSlices([base()], [2, 0, 1, -1]);
    expect(all.keys).toEqual([{ frame: 0, ...box(2, 3, 4, 5) }]);
  });

  it('moves and scales with the canvas', () => {
    const s = setSliceKey(base(), 0, { ...box(2, 2, 8, 6), center: box(2, 2, 4, 2), pivot: { x: 4, y: 6 } }, 'all', 1);
    const [o] = offsetSlices([s], -2, 5);
    expect(o.keys[0]).toMatchObject(box(0, 7, 8, 6));
    const [sc] = scaleSlices([s], 2, 3);
    expect(sc.keys[0]).toMatchObject({ ...box(4, 6, 16, 18), center: box(4, 6, 8, 6), pivot: { x: 8, y: 18 } });
  });

  it('follows whole-image transforms', () => {
    const s = setSliceKey(base(), 0, { ...box(2, 1, 4, 2), center: box(1, 0, 2, 2), pivot: { x: 0, y: 2 } }, 'all', 1);
    // halve (Restore Pixel Size from 2×)
    expect(transformSlices([s], [0.5, 0, 0, 0.5, 0, 0])[0].keys[0]).toMatchObject({ ...box(1, 1, 2, 1), pivot: { x: 0, y: 1 } });
    // flip horizontally on a 10 px wide canvas
    const [f] = transformSlices([s], [-1, 0, 0, 1, 10, 0]);
    expect(f.keys[0]).toMatchObject({ ...box(4, 1, 4, 2), center: box(1, 0, 2, 2), pivot: { x: 4, y: 2 } });
    // rotate 90° clockwise on a canvas 8 tall: (x, y) → (8 - y, x)
    const [r] = transformSlices([s], [0, 1, -1, 0, 8, 0]);
    expect(r.keys[0]).toMatchObject(box(5, 2, 2, 4));
    // crop: a move
    expect(transformSlices([s], [1, 0, 0, 1, -2, -1])[0].keys[0]).toMatchObject(box(0, 0, 4, 2));
  });

  it('names, 9-slice middles and JSON in the Aseprite layout', () => {
    expect(uniqueSliceName([base()], 'hitbox')).toBe('hitbox 2');
    expect(uniqueSliceName([base()], 'pivot')).toBe('pivot');
    expect(defaultCenter(16, 8)).toEqual(box(4, 2, 8, 4));
    expect(defaultCenter(2, 2)).toEqual(box(1, 1, 1, 1));
    const s = setSliceKey(base(), 0, { ...box(0, 0, 12, 12), center: box(3, 3, 6, 6) }, 'all', 1);
    expect(slicesJSON([s])).toEqual([{ name: 'hitbox', color: '#e0565bff', keys: [{ frame: 0, bounds: box(0, 0, 12, 12), center: box(3, 3, 6, 6) }] }]);
  });

  it('cleans slices read from a file', () => {
    const v = validSlices([
      { id: 'a', name: '  feet ', color: '#123456', keys: [{ frame: 2, x: 1.4, y: 2, w: 3, h: 4 }, { frame: 0, x: 0, y: 0, w: 1, h: 1, pivot: { x: 0, y: 1 } }] },
      { name: 'no keys', keys: [] },
      'junk',
      { keys: [{ frame: -3, x: 'a', y: 0, w: -2, h: 1 }] },
    ]);
    expect(v.length).toBe(2);
    expect(v[0].name).toBe('feet');
    expect(v[0].keys.map((k) => k.frame)).toEqual([0, 2]);
    expect(v[0].keys[1].x).toBe(1);
    expect(v[1]).toMatchObject({ name: 'slice', keys: [{ frame: 0, x: 0, y: 0, w: 0, h: 1 }] });
    expect(validSlices(null)).toEqual([]);
  });
});

describe('slices for people', () => {
  const mk = (keys: Slice['keys']): Slice => ({ id: 's', name: 'hitbox', color: '#e0565b', keys });
  it('says which frames a slice shows on', () => {
    expect(shownFramesText(mk([{ frame: 0, ...box(0, 0, 4, 4) }]), 6)).toBe('all frames');
    expect(shownFramesText(mk([{ frame: 0, ...box(0, 0, 4, 4) }]), 1)).toBe('shown');
    expect(shownFramesText(mk([{ frame: 2, ...box(0, 0, 4, 4) }, { frame: 3, ...box(0, 0, 0, 0) }]), 6)).toBe('frame 3');
    expect(
      shownFramesText(mk([{ frame: 2, ...box(0, 0, 4, 4) }, { frame: 4, ...box(0, 0, 0, 0) }, { frame: 6, ...box(1, 1, 2, 2) }]), 8),
    ).toBe('frames 3–4, 7–8');
    expect(shownFramesText(mk([{ frame: 0, ...box(0, 0, 0, 0) }]), 3)).toBe('no frames');
  });

  it('mirrors the boxes of copied frames (walk-right to walk-left)', () => {
    // frames 0–2: a hitbox on frame 1 only, at the right of a 16 px wide sprite, with its pivot at its left edge
    const hit = mk([
      { frame: 0, ...box(0, 0, 0, 0) },
      { frame: 1, ...box(10, 4, 5, 3), pivot: { x: 0, y: 3 }, center: box(1, 0, 2, 3) },
      { frame: 2, ...box(0, 0, 0, 0) },
    ]);
    const [m] = mirrorSliceFrames([hit], 0, 2, 3, 'h', 16, 16);
    expect(m.keys).toEqual([
      { frame: 0, ...box(0, 0, 0, 0) },
      { frame: 1, ...box(10, 4, 5, 3), pivot: { x: 0, y: 3 }, center: box(1, 0, 2, 3) },
      { frame: 2, ...box(0, 0, 0, 0) },
      { frame: 4, ...box(1, 4, 5, 3), pivot: { x: 5, y: 3 }, center: box(2, 0, 2, 3) },
      { frame: 5, ...box(0, 0, 0, 0) },
    ]);
    // upside down: a pivot at the feet ends up at the top
    const feet = mk([{ frame: 0, ...box(2, 1, 4, 6), pivot: { x: 2, y: 6 } }]);
    expect(mirrorSliceFrames([feet], 0, 0, 1, 'v', 8, 8)[0].keys).toEqual([
      { frame: 0, ...box(2, 1, 4, 6), pivot: { x: 2, y: 6 } },
      { frame: 1, ...box(2, 1, 4, 6), pivot: { x: 2, y: 0 } },
    ]);
  });

  it('starts pivots at the feet and 9-slices with a middle', () => {
    expect(newSliceKey('pivot', box(4, 2, 9, 12))).toEqual({ ...box(4, 2, 9, 12), pivot: { x: 4, y: 12 } });
    expect(newSliceKey('nine', box(0, 0, 16, 8))).toEqual({ ...box(0, 0, 16, 8), center: { x: 4, y: 2, w: 8, h: 4 } });
    expect(newSliceKey('hitbox', box(1, 1, 0, 3))).toEqual(box(1, 1, 1, 3));
  });
});

describe('align frames', () => {
  it('lines up feet: bottom edge and middle', () => {
    const boxes = [box(4, 2, 8, 12), box(5, 1, 8, 12), null, box(3, 4, 10, 11)];
    const off = alignOffsets(boxes, 0, 'center', 'bottom');
    expect(off).toEqual([
      { x: 0, y: 0 },
      { x: -1, y: 1 },
      { x: 0, y: 0 },
      { x: 0, y: -1 },
    ]);
  });

  it('can leave an axis alone and falls back when the reference frame is empty', () => {
    const boxes = [null, box(5, 1, 8, 12), box(2, 3, 8, 12)];
    expect(alignOffsets(boxes, 0, 'left', 'none')).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 3, y: 0 },
    ]);
    expect(alignOffsets(boxes, 2, 'none', 'top')).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 2 },
      { x: 0, y: 0 },
    ]);
    expect(alignOffsets([null, null], 0, 'center', 'middle')).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});
