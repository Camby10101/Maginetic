import { describe, expect, it } from 'vitest';
import { distanceTransform } from '../../src/core/edt';
import { floodMask } from '../../src/core/floodfill';
import { pushPull, seamlessClone } from '../../src/core/heal';
import { image, setPixel } from './helpers';

describe('distanceTransform', () => {
  it('matches brute force on a random mask', () => {
    const w = 23;
    const h = 17;
    const src = new Uint8Array(w * h);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < src.length; i++) src[i] = rnd() < 0.08 ? 1 : 0;
    const out = distanceTransform(src, w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let best = Infinity;
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) if (src[j * w + i] === 1) best = Math.min(best, (i - x) ** 2 + (j - y) ** 2);
        expect(out[y * w + x]).toBe(best);
      }
  });

  it('can measure to the other value', () => {
    const src = new Uint8Array([1, 1, 1, 0, 1]);
    expect([...distanceTransform(src, 5, 1, 0)]).toEqual([9, 4, 1, 0, 1]);
  });
});

describe('floodMask', () => {
  // 6x4: a red 3x2 block at (1,1) on white, plus a separate red pixel at (5,3).
  function scene() {
    const img = image(6, 4, [255, 255, 255, 255]);
    for (let y = 1; y <= 2; y++) for (let x = 1; x <= 3; x++) setPixel(img, x, y, [255, 0, 0, 255]);
    setPixel(img, 5, 3, [250, 4, 0, 255]);
    return img;
  }
  const count = (m: Uint8Array) => m.reduce((s, v) => s + (v ? 1 : 0), 0);

  it('fills a contiguous region and reports its bounds', () => {
    const r = floodMask(scene().data, 6, 4, 2, 1, 0, true)!;
    expect(count(r.mask)).toBe(6);
    expect(r.bounds).toEqual({ x: 1, y: 1, w: 3, h: 2 });
  });

  it('respects tolerance and global mode', () => {
    expect(count(floodMask(scene().data, 6, 4, 2, 1, 0, false)!.mask)).toBe(6);
    const r = floodMask(scene().data, 6, 4, 2, 1, 8, false)!;
    expect(count(r.mask)).toBe(7);
    expect(r.bounds).toEqual({ x: 1, y: 1, w: 5, h: 3 });
  });

  it('fills around shapes', () => {
    const r = floodMask(scene().data, 6, 4, 0, 0, 0, true)!;
    expect(count(r.mask)).toBe(24 - 6 - 1);
  });

  it('treats transparent pixels as one colour', () => {
    const img = image(3, 1);
    setPixel(img, 0, 0, [10, 20, 30, 0]);
    setPixel(img, 1, 0, [200, 0, 0, 0]);
    setPixel(img, 2, 0, [200, 0, 0, 255]);
    expect(count(floodMask(img.data, 3, 1, 0, 0, 0, true)!.mask)).toBe(2);
  });

  it('wraps across the edges for seamless tiles', () => {
    // 8 x 4 with walls at x = 2 and x = 5: columns 0-1 and 6-7 meet across the left and right edges
    const img = image(8, 4, [0, 0, 0, 0]);
    for (let y = 0; y < 4; y++) {
      setPixel(img, 2, y, [0, 0, 0, 255]);
      setPixel(img, 5, y, [0, 0, 0, 255]);
    }
    const flat = floodMask(img.data, 8, 4, 0, 1, 0, true)!;
    expect(count(flat.mask)).toBe(8);
    const wrapped = floodMask(img.data, 8, 4, 0, 1, 0, true, true)!;
    expect(count(wrapped.mask)).toBe(16);
    expect(wrapped.mask[1 * 8 + 7]).toBe(255);
    expect(wrapped.mask[1 * 8 + 3]).toBe(0);
    expect(wrapped.bounds).toEqual({ x: 0, y: 0, w: 8, h: 4 });
    // and across the top and bottom edges
    const rows = image(3, 6, [0, 0, 0, 0]);
    for (let x = 0; x < 3; x++) setPixel(rows, x, 2, [0, 0, 0, 255]);
    expect(count(floodMask(rows.data, 3, 6, 1, 0, 0, true)!.mask)).toBe(6);
    expect(count(floodMask(rows.data, 3, 6, 1, 0, 0, true, true)!.mask)).toBe(15);
  });

  it('ignores seeds outside the image', () => {
    expect(floodMask(scene().data, 6, 4, -1, 0, 0, true)).toBeNull();
    expect(floodMask(scene().data, 6, 4, 6, 0, 0, true)).toBeNull();
  });
});

describe('healing maths', () => {
  it('push-pull keeps known values and fills holes smoothly', () => {
    const w = 16;
    const h = 16;
    const vals = new Float32Array(w * h);
    const known = new Float32Array(w * h).fill(1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) vals[y * w + x] = x * 10;
    for (let y = 5; y < 10; y++) for (let x = 5; x < 10; x++) known[y * w + x] = 0;
    const out = pushPull(vals, known, w, h, 1);
    for (let i = 0; i < w * h; i++) if (known[i]) expect(out[i]).toBeCloseTo(vals[i], 3);
    for (let y = 5; y < 10; y++)
      for (let x = 5; x < 10; x++) {
        expect(out[y * w + x]).toBeGreaterThanOrEqual(40);
        expect(out[y * w + x]).toBeLessThanOrEqual(100);
      }
  });

  it('seamless clone cancels a constant offset', () => {
    const w = 12;
    const h = 12;
    const dst = new Uint8ClampedArray(w * h * 4).fill(100);
    const src = new Uint8ClampedArray(w * h * 4).fill(140);
    const mask = new Float32Array(w * h);
    for (let y = 3; y < 9; y++) for (let x = 3; x < 9; x++) mask[y * w + x] = 1;
    const out = seamlessClone(dst, src, mask, w, h);
    for (let i = 0; i < out.length; i++) expect(Math.abs(out[i] - 100)).toBeLessThanOrEqual(1);
  });
});
