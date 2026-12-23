import { describe, expect, it } from 'vitest';
import { multiply, type Mat } from '../../src/core/geom';
import { duplicateSlice, offsetSlices, pasteBoxInto, sliceAt, transformSlices, type Slice } from '../../src/core/slices';

// The matrices Image Size, Rotate and Flip Canvas send slices through (as in core/ops.ts).
const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
const flipH = (w: number): Mat => [-1, 0, 0, 1, w, 0];
const flipV = (h: number): Mat => [1, 0, 0, -1, 0, h];
const scale = (sx: number, sy: number): Mat => [sx, 0, 0, sy, 0, 0];
function rotate(deg: 90 | 180 | 270, W: number, H: number): { m: Mat; w: number; h: number } {
  const [c, s] = ({ 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const)[deg];
  const w = Math.round(Math.abs(W * c) + Math.abs(H * s));
  const h = Math.round(Math.abs(W * s) + Math.abs(H * c));
  const m = multiply(multiply(translate(w / 2, h / 2), [c, s, -s, c, 0, 0]), translate(-W / 2, -H / 2)).map((v) => Math.round(v)) as Mat;
  return { m, w, h };
}

/** A 16 × 10 sprite's slices: a hitbox shown on frame 1 only, a 9-slice panel and a pivot. */
const slices = (): Slice[] => [
  {
    id: 'a',
    name: 'hitbox',
    color: '#e0565b',
    keys: [
      { frame: 0, x: 0, y: 0, w: 0, h: 0 },
      { frame: 1, x: 2, y: 3, w: 4, h: 5 },
      { frame: 2, x: 0, y: 0, w: 0, h: 0 },
    ],
  },
  { id: 'b', name: 'panel', color: '#4fa3e0', keys: [{ frame: 0, x: 1, y: 1, w: 12, h: 8, center: { x: 3, y: 2, w: 5, h: 3 } }] },
  { id: 'c', name: 'feet', color: '#f7e26b', keys: [{ frame: 0, x: 5, y: 2, w: 6, h: 8, pivot: { x: 3, y: 8 } }] },
];

const hiddenFrames = (s: Slice[]) => s.map((x) => x.keys.filter((k) => !k.w || !k.h).map((k) => k.frame));

describe('slices follow whole-image changes', () => {
  it('Flip Canvas mirrors the boxes, the 9-slice middle and the pivot, and twice gives them back', () => {
    const once = transformSlices(slices(), flipH(16));
    expect(once[0].keys[1]).toEqual({ frame: 1, x: 10, y: 3, w: 4, h: 5 });
    expect(once[1].keys[0]).toEqual({ frame: 0, x: 3, y: 1, w: 12, h: 8, center: { x: 4, y: 2, w: 5, h: 3 } });
    expect(once[2].keys[0]).toEqual({ frame: 0, x: 5, y: 2, w: 6, h: 8, pivot: { x: 3, y: 8 } });
    expect(transformSlices(once, flipH(16))).toEqual(slices());
    const v = transformSlices(slices(), flipV(10));
    expect(v[0].keys[1]).toMatchObject({ x: 2, y: 2, w: 4, h: 5 });
    expect(v[2].keys[0].pivot).toEqual({ x: 3, y: 0 });
    expect(transformSlices(v, flipV(10))).toEqual(slices());
  });

  it('Rotate turns the boxes with the sprite: four quarter turns, or a turn and back, give them back', () => {
    let s = slices();
    let w = 16;
    let h = 10;
    const r = rotate(90, w, h);
    const turned = transformSlices(s, r.m);
    // a quarter turn clockwise: x becomes 10 - y and y becomes x
    expect(turned[0].keys[1]).toEqual({ frame: 1, x: 2, y: 2, w: 5, h: 4 });
    expect(turned[2].keys[0].pivot).toEqual({ x: 0, y: 3 });
    for (let i = 0; i < 4; i++) {
      const q = rotate(90, w, h);
      s = transformSlices(s, q.m);
      [w, h] = [q.w, q.h];
    }
    expect(s).toEqual(slices());
    const back = rotate(270, r.w, r.h);
    expect(transformSlices(turned, back.m)).toEqual(slices());
    // a half turn is a flip both ways
    expect(transformSlices(slices(), rotate(180, 16, 10).m)).toEqual(transformSlices(transformSlices(slices(), flipH(16)), flipV(10)));
  });

  it('Image Size scales them, and scaling back gives them back', () => {
    const big = transformSlices(slices(), scale(2, 3));
    expect(big[0].keys[1]).toEqual({ frame: 1, x: 4, y: 9, w: 8, h: 15 });
    expect(big[1].keys[0].center).toEqual({ x: 6, y: 6, w: 10, h: 9 });
    expect(big[2].keys[0].pivot).toEqual({ x: 6, y: 24 });
    expect(transformSlices(big, scale(1 / 2, 1 / 3))).toEqual(slices());
    // never smaller than a pixel
    expect(transformSlices(slices(), scale(0.1, 0.1))[0].keys[1]).toMatchObject({ w: 1, h: 1 });
  });

  it('Canvas Size moves them with the anchor, and Crop and Trim move them with the corner', () => {
    // 16 × 10 grown to 20 × 14 around the middle: the old image moves 2 right and 2 down
    const grown = offsetSlices(slices(), 2, 2);
    expect(grown[0].keys[1]).toMatchObject({ x: 4, y: 5, w: 4, h: 5 });
    expect(grown[2].keys[0].pivot).toEqual({ x: 3, y: 8 });
    // cropped back to the old area
    expect(offsetSlices(grown, -2, -2)).toEqual(slices());
  });

  it('keeps hidden keys hidden, on the same frames, through every change', () => {
    const want = hiddenFrames(slices());
    const r = rotate(90, 16, 10);
    for (const s of [
      transformSlices(slices(), flipH(16)),
      transformSlices(slices(), flipV(10)),
      transformSlices(slices(), r.m),
      transformSlices(slices(), scale(3, 3)),
      transformSlices(slices(), scale(0.5, 0.5)),
      offsetSlices(slices(), 7, -4),
    ]) {
      expect(hiddenFrames(s)).toEqual(want);
      expect(sliceAt(s[0], 0)).toBeNull();
      expect(sliceAt(s[0], 1)).not.toBeNull();
      expect(sliceAt(s[0], 2)).toBeNull();
    }
  });
});

describe('duplicating slices and pasting boxes', () => {
  it('duplicates a slice under a new name, with its own copy of the keys', () => {
    const all = slices();
    const copy = duplicateSlice(all[1], all, 'new');
    expect(copy).toEqual({ ...all[1], id: 'new', name: 'panel copy' });
    copy.keys[0].center!.w = 1;
    expect(all[1].keys[0].center!.w).toBe(5);
    expect(duplicateSlice(all[1], [...all, copy], 'again').name).toBe('panel copy 2');
  });

  it('pastes a box on one frame only, leaving the frames around it as they were', () => {
    const hit = slices()[0];
    const out = pasteBoxInto(hit, 3, { x: 7, y: 1, w: 2, h: 2 }, 'only', 6);
    expect(sliceAt(out, 1)).toMatchObject({ x: 2, y: 3, w: 4, h: 5 });
    expect(sliceAt(out, 2)).toBeNull();
    expect(sliceAt(out, 3)).toMatchObject({ x: 7, y: 1, w: 2, h: 2 });
    expect(sliceAt(out, 4)).toBeNull();
  });

  it('pastes from a frame on, or onto every frame', () => {
    const hit = slices()[0];
    const from = pasteBoxInto(hit, 1, { x: 0, y: 0, w: 3, h: 3 }, 'from', 6);
    expect(sliceAt(from, 1)).toMatchObject({ x: 0, y: 0, w: 3, h: 3 });
    expect(sliceAt(from, 2)).toBeNull();
    const all = pasteBoxInto(hit, 4, { x: 1, y: 1, w: 3, h: 3 }, 'all', 6);
    expect(all.keys).toEqual([{ frame: 0, x: 1, y: 1, w: 3, h: 3 }]);
  });

  it('keeps the slice’s own pivot and fits its 9-slice middle in the new box', () => {
    const [, panel, feet] = slices();
    const p = pasteBoxInto(panel, 0, { x: 0, y: 0, w: 6, h: 4 }, 'all', 1);
    expect(p.keys[0]).toEqual({ frame: 0, x: 0, y: 0, w: 6, h: 4, center: { x: 3, y: 2, w: 3, h: 2 } });
    const f = pasteBoxInto(feet, 0, { x: 1, y: 1, w: 4, h: 4 }, 'all', 1);
    expect(f.keys[0].pivot).toEqual({ x: 3, y: 8 });
    // a box from a plain slice brings no middle or pivot of its own
    expect(pasteBoxInto(slices()[0], 1, { x: 1, y: 1, w: 2, h: 2 }, 'only', 3).keys.some((k) => k.center || k.pivot)).toBe(false);
  });
});
