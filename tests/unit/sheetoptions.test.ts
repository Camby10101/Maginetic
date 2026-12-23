import { describe, expect, it } from 'vitest';
import type { Slice } from '../../src/core/slices';
import { nextPowerOfTwo, packFrames, type PackItem } from '../../src/io/sheetpack';
import {
  drawSheet,
  framesWithPixels,
  godotAnimations,
  layoutSheet,
  packSheet,
  powerOfTwoPlan,
  sheetData,
  type SheetOptions,
  type SheetTag,
} from '../../src/io/spritesheet';
import { image, pixel, setPixel } from './helpers';

const opts = (o: Partial<SheetOptions> = {}): SheetOptions => ({ layout: 'horizontal', columns: 0, border: 0, spacing: 0, scale: 1, ...o });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** 8 × 8 frames: 0, 1, 4 and 6 have a dot; 2, 3 and 5 are empty (5 only has a fully transparent colour). */
function frames() {
  const out = range(7).map(() => image(8, 8));
  setPixel(out[0], 1, 1, [255, 0, 0, 255]);
  setPixel(out[1], 7, 7, [0, 255, 0, 1]); // barely visible still counts
  setPixel(out[4], 3, 2, [0, 0, 255, 255]);
  setPixel(out[5], 4, 4, [200, 100, 50, 0]);
  setPixel(out[6], 0, 7, [9, 9, 9, 255]);
  return out;
}

describe('ignoring empty frames', () => {
  const px = frames();
  const get = (i: number) => px[i];

  it('keeps only frames with a pixel that is not fully transparent', () => {
    expect(framesWithPixels(range(7), get)).toEqual([0, 1, 4, 6]);
    expect(framesWithPixels([5, 2, 4], get)).toEqual([4]);
    expect(framesWithPixels([2, 3], get)).toEqual([]);
  });

  it('numbers the frames that are left and moves tags, durations and slices with them', () => {
    const tags: SheetTag[] = [
      { name: 'walk', from: 0, to: 4, direction: 'forward' },
      { name: 'blank', from: 2, to: 3, direction: 'forward' },
      { name: 'end', from: 5, to: 6, direction: 'pingpong', repeat: 2 },
    ];
    const durations = [100, 110, 120, 130, 140, 150, 160];
    const slices: Slice[] = [{ id: 's', name: 'hitbox', color: '#e0565b', keys: [{ frame: 0, x: 1, y: 1, w: 2, h: 2 }, { frame: 3, x: 4, y: 4, w: 3, h: 3 }] }];
    const kept = framesWithPixels(range(7), get);
    const plan = layoutSheet(kept, 8, 8, opts());
    const data = sheetData(plan, { image: 'a.png', format: 'hash', frameW: 8, frameH: 8, scale: 1, durations, tags, appVersion: '0.6.0', slices }) as any;
    expect(Object.keys(data.frames)).toEqual(['0', '1', '2', '3']);
    expect(Object.values(data.frames).map((f: any) => [f.frame.x, f.duration])).toEqual([[0, 100], [8, 110], [16, 140], [24, 160]]);
    expect(data.meta.size).toEqual({ w: 32, h: 8 });
    // "walk" had frames 0-4: 0, 1 and 4 are left, now 0-2; "blank" lost every frame; "end" keeps frame 6 only
    expect(data.meta.frameTags.map((t: any) => [t.name, t.from, t.to])).toEqual([['walk', 0, 2], ['end', 3, 3]]);
    // frame 4 (now 2) used the key set on frame 3, which was left out
    expect(data.meta.slices[0].keys.map((k: any) => [k.frame, k.bounds.x])).toEqual([[0, 1], [2, 4]]);
    const godot = godotAnimations(plan, tags, durations);
    expect(godot.map((a) => [a.name, a.frames])).toEqual([['walk', [0, 1, 2]], ['end', [3, 3]]]);
  });

  it('works with a row per tag', () => {
    const tags: SheetTag[] = [
      { name: 'idle', from: 0, to: 2, direction: 'forward' },
      { name: 'gone', from: 3, to: 3, direction: 'forward' },
    ];
    const plan = layoutSheet(framesWithPixels(range(7), get), 8, 8, opts({ layout: 'tags' }), tags);
    expect(plan.frames.map((f) => [f.index, f.x / 8, f.y / 8])).toEqual([[0, 0, 0], [1, 1, 0], [4, 0, 1], [6, 1, 1]]);
    expect(plan.tagSlots).toEqual([{ from: 0, to: 1 }, null]);
  });
});

describe('power-of-two sheets', () => {
  it('finds the next power of two', () => {
    expect([0, 1, 2, 3, 5, 64, 65, 1000, 16384].map(nextPowerOfTwo)).toEqual([0, 1, 2, 4, 8, 64, 128, 1024, 16384]);
  });

  it('pads a grid on the right and at the bottom, frames staying where they are', () => {
    const base = layoutSheet(range(5), 24, 20, opts({ layout: 'grid', spacing: 1, border: 2 }));
    expect([base.width, base.height]).toEqual([2 * 2 + 3 * 24 + 2, 2 * 2 + 2 * 20 + 1]);
    const plan = powerOfTwoPlan(base);
    expect([plan.width, plan.height]).toEqual([128, 64]);
    expect(plan.frames).toEqual(base.frames);
    // already a power of two: nothing to add
    expect(powerOfTwoPlan(layoutSheet(range(4), 16, 16, opts()))).toMatchObject({ width: 64, height: 16 });
  });

  it('draws the padding empty', () => {
    const px = [image(3, 3, [10, 20, 30, 255])];
    const img = drawSheet(powerOfTwoPlan(layoutSheet([0], 3, 3, opts({ scale: 2 }))), () => px[0], 2);
    expect([img.width, img.height]).toEqual([8, 8]);
    expect(pixel(img as unknown as ImageData, 5, 5)).toEqual([10, 20, 30, 255]);
    expect(pixel(img as unknown as ImageData, 6, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(img as unknown as ImageData, 0, 7)).toEqual([0, 0, 0, 0]);
  });

  it('packs for the smallest power-of-two sheet', () => {
    // nine 10 × 10 pieces: packed tight they make 30 × 30, which pads to 32 × 32
    const items: PackItem[] = range(9).map((i) => ({ index: i, box: { x: 0, y: 0, w: 10, h: 10 }, key: `#${i}` }));
    const o = { merge: false, skipEmpty: false, padding: 0, border: 0, extrude: 0, scale: 1 };
    const r = packFrames(items, { ...o, pow2: true });
    expect([nextPowerOfTwo(r.width), nextPowerOfTwo(r.height)]).toEqual([32, 32]);
    // nine 11 × 11 pieces: smallest plainly as 33 × 33, which pads to 64 × 64; five columns (55 × 22) pad to 64 × 32
    const nine: PackItem[] = range(9).map((i) => ({ index: i, box: { x: 0, y: 0, w: 11, h: 11 }, key: `#${i}` }));
    const plain = packFrames(nine, o);
    expect([plain.width, plain.height]).toEqual([33, 33]);
    const small = packFrames(nine, { ...o, pow2: true });
    expect(nextPowerOfTwo(small.width) * nextPowerOfTwo(small.height)).toBe(2048);
    // five 12 × 12 pieces with a 2 px border: one row or column, 64 × 16, is a power of two already
    const five: PackItem[] = range(5).map((i) => ({ index: i, box: { x: 0, y: 0, w: 12, h: 12 }, key: `#${i}` }));
    const p = packFrames(five, { ...o, border: 2, pow2: true });
    expect([p.width, p.height].sort((a, b) => a - b)).toEqual([16, 64]);
    // every piece inside the padded sheet, none overlapping
    const boxes = p.frames.map((f) => [f.x, f.y, f.w, f.h]);
    for (const [x, y, w, h] of boxes) expect(x >= 2 && y >= 2 && x + w <= p.width - 2 && y + h <= p.height - 2).toBe(true);
    for (let a = 0; a < boxes.length; a++)
      for (let b = a + 1; b < boxes.length; b++) {
        const [ax, ay, aw, ah] = boxes[a];
        const [bx, by, bw, bh] = boxes[b];
        expect(ax + aw <= bx || bx + bw <= ax || ay + ah <= by || by + bh <= ay).toBe(true);
      }
  });

  it('never pads larger than the plain best packing would', () => {
    // a 40 × 10 strip and three 10 × 10 squares, 1 px apart
    const items: PackItem[] = [
      { index: 0, box: { x: 0, y: 0, w: 40, h: 10 }, key: 'a' },
      ...range(3).map((i) => ({ index: i + 1, box: { x: 0, y: 0, w: 10, h: 10 }, key: `#${i}` })),
    ];
    const o = { merge: false, skipEmpty: false, padding: 1, border: 0, extrude: 0, scale: 1 };
    const plain = packFrames(items, o);
    const pot = packFrames(items, { ...o, pow2: true });
    expect(nextPowerOfTwo(pot.width) * nextPowerOfTwo(pot.height)).toBeLessThanOrEqual(nextPowerOfTwo(plain.width) * nextPowerOfTwo(plain.height));
  });

  it('pads a packed sheet with ignored frames left out', () => {
    const px = frames();
    const get = (i: number) => px[i];
    const base = packSheet(framesWithPixels(range(7), get), get, { ...opts({ layout: 'packed' }), trim: true, merge: true, extrude: 0, pow2: true });
    expect(base.frames.map((f) => f.index)).toEqual([0, 1, 4, 6]);
    const plan = powerOfTwoPlan(base);
    for (const side of [plan.width, plan.height]) expect(side & (side - 1)).toBe(0);
    const data = sheetData(plan, { image: 'a.png', format: 'array', frameW: 8, frameH: 8, scale: 1, durations: [], tags: [], appVersion: '0.6.0' }) as any;
    expect(data.meta.size).toEqual({ w: plan.width, h: plan.height });
    expect(data.frames.map((f: any) => f.filename)).toEqual(['0', '1', '2', '3']);
  });
});
