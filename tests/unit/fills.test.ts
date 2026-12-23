// Ramp gradients and tiled brush fills (core/fills.ts).
import { describe, expect, it } from 'vitest';
import { parseHex, toHex, type RGB } from '../../src/core/color';
import { bayerAt, gradientColors, rampIndex, snappedBlend, tilePixels } from '../../src/core/fills';
import { RampLookup } from '../../src/core/ramp';

const rgb = (h: string) => parseHex(h)!;
const hexes = (cs: RGB[]) => cs.map(toHex);
const BLUES = ['#101040', '#202080', '#4040c0', '#8080f0'];
const REDS = ['#401010', '#802020', '#c04040'];
const ramps = new RampLookup([
  { name: 'Blues', colors: BLUES },
  { name: 'Reds', colors: REDS },
]);
const swatches = [...BLUES, ...REDS].map(rgb);

describe('ramp gradient colors', () => {
  it("the foreground's ramp is the whole ramp, darkest first", () => {
    expect(hexes(gradientColors('ramp', rgb('#4040c0'), rgb('#c04040'), ramps, swatches))).toEqual(BLUES);
  });

  it('a foreground in no ramp takes the ramp of the nearest color in one', () => {
    expect(hexes(gradientColors('ramp', rgb('#c84444'), rgb('#000000'), ramps, swatches))).toEqual(REDS);
  });

  it('foreground to background runs along the ramp they share, either way', () => {
    expect(hexes(gradientColors('ramp-bg', rgb('#202080'), rgb('#8080f0'), ramps, swatches))).toEqual(BLUES.slice(1));
    expect(hexes(gradientColors('ramp-bg', rgb('#8080f0'), rgb('#101040'), ramps, swatches))).toEqual([...BLUES].reverse());
    expect(hexes(gradientColors('ramp-bg', rgb('#802020'), rgb('#802020'), ramps, swatches))).toEqual(['#802020']);
  });

  it('with no ramp in common, the colors between are the nearest swatches', () => {
    const cs = hexes(gradientColors('ramp-bg', rgb('#8080f0'), rgb('#401010'), ramps, swatches));
    expect(cs[0]).toBe('#8080f0');
    expect(cs[cs.length - 1]).toBe('#401010');
    expect(cs.every((c) => swatches.some((s) => toHex(s) === c))).toBe(true);
    for (let i = 1; i < cs.length; i++) expect(cs[i]).not.toBe(cs[i - 1]);
  });

  it('with no swatches, a smooth blend', () => {
    const cs = snappedBlend(rgb('#000000'), rgb('#ffffff'), []);
    expect(cs.length).toBeGreaterThan(5);
    expect(toHex(cs[0])).toBe('#000000');
    expect(toHex(cs[cs.length - 1])).toBe('#ffffff');
  });
});

describe('dithering between ramp colors', () => {
  it('ordered dither thresholds are all different and between 0 and 1', () => {
    for (const n of [2, 4, 8]) {
      const seen = new Set<number>();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) seen.add(bayerAt(n, x, y));
      expect(seen.size).toBe(n * n);
      expect([...seen].every((v) => v > 0 && v < 1)).toBe(true);
      // lined up with the canvas: the pattern repeats every n pixels
      expect(bayerAt(n, 3 + n, 5 + n)).toBe(bayerAt(n, 3, 5));
    }
  });

  /** How many pixels of an 8×8 tile take the next color at t. */
  const share = (t: number, n: number, width: number, size: number) => {
    const counts = new Map<number, number>();
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const i = rampIndex(t, n, width, size, x, y);
        counts.set(i, (counts.get(i) ?? 0) + 1);
      }
    return counts;
  };

  it('the ends and the ramp colors themselves are solid', () => {
    expect(share(0, 4, 1, 4)).toEqual(new Map([[0, 64]]));
    expect(share(1, 4, 1, 4)).toEqual(new Map([[3, 64]]));
    expect(share(1 / 3, 4, 1, 8)).toEqual(new Map([[1, 64]]));
  });

  it('halfway between two colors is half of each, for every pattern size', () => {
    for (const size of [2, 4, 8]) expect(share(0.5 / 3, 4, 1, size)).toEqual(new Map([[0, 32], [1, 32]]));
  });

  it('a narrower dither keeps more of each color solid, and 0 gives hard bands', () => {
    // a quarter of the way from color 0 to 1
    const t = 0.25 / 3;
    expect(share(t, 4, 1, 8).get(1)).toBe(16);
    expect(share(t, 4, 0.5, 8).get(1)).toBeUndefined();
    expect(share(t, 4, 0, 8)).toEqual(new Map([[0, 64]]));
    expect(share(0.75 / 3, 4, 0, 8)).toEqual(new Map([[1, 64]]));
  });

  it('only ever picks one of the two neighbouring colors', () => {
    for (let t = 0; t <= 1; t += 0.01)
      for (let x = 0; x < 8; x++) {
        const i = rampIndex(t, 5, 0.7, 4, x, 3);
        const p = t * 4;
        expect(i === Math.floor(p) || i === Math.min(4, Math.floor(p) + 1)).toBe(true);
      }
  });
});

describe('tiled brush fills', () => {
  // a 2×2 tile: red, green / blue, see-through
  const tile = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]) };
  const at = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];

  it('lines up with the canvas, wherever the fill starts', () => {
    const d = tilePixels(tile, { x: 3, y: 5, w: 3, h: 2 });
    // canvas (3, 5) is tile (1, 1): see-through; (4, 5) is tile (0, 1): blue; (4, 6) is tile (0, 0): red
    expect(at(d, 3, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(at(d, 3, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(at(d, 3, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(at(d, 3, 0, 1)).toEqual([0, 255, 0, 255]);
  });

  it('left of and above the canvas too', () => {
    const d = tilePixels(tile, { x: -1, y: -1, w: 2, h: 1 });
    expect(at(d, 2, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(at(d, 2, 1, 0)).toEqual([0, 0, 255, 255]);
  });
});
