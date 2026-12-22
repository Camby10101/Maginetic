import { describe, expect, it } from 'vitest';
import { FILTER_GROUPS, FILTERS, filterById, replaceColorData, vignetteData } from '../../src/core/filters';

describe('filter registry', () => {
  it('has unique ids in known groups', () => {
    const ids = new Set<string>();
    for (const f of FILTERS) {
      expect(ids.has(f.id), f.id).toBe(false);
      ids.add(f.id);
      expect(FILTER_GROUPS, f.id).toContain(f.group);
      expect(filterById(f.id)).toBe(f);
    }
  });

  it('filters with controls have defaults for every control', () => {
    for (const f of FILTERS) {
      if (!f.controls?.length) continue;
      expect(f.defaults, f.id).toBeTypeOf('function');
      const d = f.defaults!();
      for (const c of f.controls as { key?: string }[]) if (c.key) expect(d[c.key], `${f.id}.${c.key}`).not.toBeUndefined();
    }
  });
});

describe('vignette', () => {
  const white = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(255);
  const at = (d: Uint8ClampedArray, w: number, x: number, y: number) => d[(y * w + x) * 4];

  it('darkens toward the corners and leaves the middle alone', () => {
    const w = 64;
    const h = 40;
    const d = white(w, h);
    vignetteData(d, w, h, { amount: -50, midpoint: 50, feather: 50 });
    const middle = at(d, w, 32, 20);
    const edge = at(d, w, 0, 20);
    const corner = at(d, w, 0, 0);
    expect(middle).toBe(255);
    expect(edge).toBeLessThan(middle);
    expect(corner).toBeLessThan(edge);
    expect(corner).toBeGreaterThanOrEqual(126);
    // alpha untouched
    expect(d[3]).toBe(255);
  });

  it('lightens with a positive amount, and does nothing at zero', () => {
    const w = 32;
    const d = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < d.length; i += 4) d.set([100, 100, 100, 255], i);
    const before = [...d];
    vignetteData(d, w, w, { amount: 0, midpoint: 50, feather: 50 });
    expect([...d]).toEqual(before);
    vignetteData(d, w, w, { amount: 80, midpoint: 50, feather: 50 });
    expect(at(d, w, 0, 0)).toBeGreaterThan(100);
    expect(at(d, w, 16, 16)).toBe(100);
  });

  it('centres on the area inside the padding', () => {
    const w = 40;
    const d = white(w, w);
    vignetteData(d, w, w, { amount: -100, midpoint: 50, feather: 50 }, 10);
    // symmetric around the middle of the padded area
    expect(at(d, w, 10, 20)).toBe(at(d, w, 29, 20));
    expect(at(d, w, 20, 20)).toBe(255);
  });
});

describe('replace color', () => {
  const px = (...p: number[][]) => Uint8ClampedArray.from(p.flat());
  const RED = { r: 200, g: 40, b: 40 };
  const GOLD = { r: 240, g: 200, b: 60 };

  it('swaps exact matches and keeps their alpha', () => {
    const d = px([200, 40, 40, 255], [200, 40, 41, 255], [200, 40, 40, 128], [10, 10, 10, 255]);
    expect(replaceColorData(d, RED, GOLD, 0)).toBe(2);
    expect([...d]).toEqual([240, 200, 60, 255, 200, 40, 41, 255, 240, 200, 60, 128, 10, 10, 10, 255]);
  });

  it('takes near colors within the tolerance, and skips transparent pixels', () => {
    const d = px([205, 35, 44, 255], [200, 40, 40, 0], [230, 40, 40, 255]);
    expect(replaceColorData(d, RED, GOLD, 10)).toBe(1);
    expect([...d.subarray(0, 4)]).toEqual([240, 200, 60, 255]);
    expect([...d.subarray(4, 8)]).toEqual([200, 40, 40, 0]);
    expect([...d.subarray(8, 12)]).toEqual([230, 40, 40, 255]);
  });

  it('clears the color when replacing with transparent', () => {
    const d = px([200, 40, 40, 255], [1, 2, 3, 255]);
    replaceColorData(d, RED, null, 0);
    expect(d[3]).toBe(0);
    expect(d[7]).toBe(255);
  });
});
