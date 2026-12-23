// Colour cycling (core/colorcycle.ts): how far each frame turns a ramp, the loop length, and the pixels it changes.
import { describe, expect, it } from 'vitest';
import { parseHex } from '../../src/core/color';
import { cycleLength, cycleOffset, cyclePixels, rampPixelCounts } from '../../src/core/colorcycle';

const RAMP = ['#100000', '#400000', '#800000', '#c00000'].map((h) => parseHex(h)!);
const OTHER = ['#000010', '#000080'].map((h) => parseHex(h)!);

/** RGBA pixels of the given colours (null: see-through). */
function pixels(cols: (string | null)[]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(cols.length * 4);
  cols.forEach((c, i) => {
    if (!c) return;
    const v = parseHex(c)!;
    d.set([v.r, v.g, v.b, 255], i * 4);
  });
  return d;
}
const hexes = (d: Uint8ClampedArray) =>
  Array.from({ length: d.length / 4 }, (_, i) => (d[i * 4 + 3] ? '#' + [0, 1, 2].map((k) => d[i * 4 + k].toString(16).padStart(2, '0')).join('') : null));

describe('cycle offsets', () => {
  it('forward and backward turn the ramp round, wrapping at the ends', () => {
    expect([0, 1, 2, 3, 4, 5].map((k) => cycleOffset(k, 4, 1, 'forward'))).toEqual([0, 1, 2, 3, 0, 1]);
    expect([0, 1, 2, 3, 4].map((k) => cycleOffset(k, 4, 1, 'backward'))).toEqual([0, 3, 2, 1, 0]);
    expect([0, 1, 2, 3].map((k) => cycleOffset(k, 4, 3, 'forward'))).toEqual([0, 3, 2, 1]);
  });

  it('ping-pong goes forward and then back', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((k) => cycleOffset(k, 4, 1, 'pingpong'))).toEqual([0, 1, 2, 3, 2, 1, 0]);
    expect([0, 1, 2, 3].map((k) => cycleOffset(k, 2, 1, 'pingpong'))).toEqual([0, 1, 0, 1]);
  });

  it('a one-colour ramp never turns', () => {
    expect(cycleOffset(3, 1, 1, 'forward')).toBe(0);
  });
});

describe('loop length', () => {
  it('is the frames before the colours come back round', () => {
    expect(cycleLength(4, 1, 'forward')).toBe(4);
    expect(cycleLength(4, 2, 'forward')).toBe(2);
    expect(cycleLength(6, 4, 'backward')).toBe(3);
    expect(cycleLength(5, 1, 'pingpong')).toBe(8);
    expect(cycleLength(1, 1, 'forward')).toBe(1);
  });

  it('matches the offsets', () => {
    for (const dir of ['forward', 'backward', 'pingpong'] as const)
      for (let n = 2; n <= 7; n++)
        for (let s = 1; s < n; s++) {
          const len = cycleLength(n, s, dir);
          expect(cycleOffset(len, n, s, dir), `${dir} ${n} colours, ${s} steps`).toBe(0);
          for (let k = 1; k < len; k++) expect([k, cycleOffset(k, n, s, dir)]).not.toEqual([k, 0]);
        }
  });
});

describe('cycling pixels', () => {
  it('moves ramp colours along the ramp and leaves other pixels alone', () => {
    const d = pixels(['#100000', '#c00000', '#000080', null, '#400000']);
    expect(cyclePixels(d, RAMP, 1)).toBe(3);
    expect(hexes(d)).toEqual(['#400000', '#100000', '#000080', null, '#800000']);
  });

  it('only inside the selection', () => {
    const d = pixels(['#100000', '#100000']);
    expect(cyclePixels(d, RAMP, 2, (i) => i === 1)).toBe(1);
    expect(hexes(d)).toEqual(['#100000', '#800000']);
  });

  it('a whole turn changes nothing', () => {
    const d = pixels(['#100000']);
    expect(cyclePixels(d, RAMP, 4)).toBe(0);
    expect(hexes(d)).toEqual(['#100000']);
  });

  it('counts pixels per ramp', () => {
    const d = pixels(['#100000', '#c00000', '#000080', null, '#123456']);
    expect(rampPixelCounts(d, [RAMP, OTHER])).toEqual([2, 1]);
    expect(rampPixelCounts(d, [RAMP, OTHER], (i) => i > 0)).toEqual([1, 1]);
  });
});
