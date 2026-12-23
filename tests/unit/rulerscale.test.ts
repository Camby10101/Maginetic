// The rulers' tick spacing at any zoom: readable numbers on round steps, small ticks only where they fit.
import { describe, expect, it } from 'vitest';
import { rulerScale } from '../../src/core/rulerscale';

describe('rulerScale', () => {
  it('numbers every pixel when zoomed far in', () => {
    expect(rulerScale(64)).toEqual({ major: 1, minor: 0 });
  });

  it('picks round steps at least the label gap apart', () => {
    expect(rulerScale(8).major).toBe(10);
    expect(rulerScale(1).major).toBe(50);
    expect(rulerScale(0.25).major).toBe(200);
    expect(rulerScale(0.01).major).toBe(5000);
    for (const z of [0.013, 0.1, 0.33, 0.5, 1, 1.5, 3, 7, 12, 33, 100]) {
      const { major } = rulerScale(z);
      expect(major * z).toBeGreaterThanOrEqual(50);
      // the next smaller round step would have been too close
      const smaller = [1, 2, 5].flatMap((k) => [0, 1, 2, 3, 4].map((p) => k * 10 ** p)).filter((s) => s < major);
      if (smaller.length) expect(Math.max(...smaller) * z).toBeLessThan(50);
    }
  });

  it('splits numbered steps into small ticks that fit', () => {
    expect(rulerScale(8)).toEqual({ major: 10, minor: 1 });
    expect(rulerScale(1)).toEqual({ major: 50, minor: 5 });
    expect(rulerScale(2)).toEqual({ major: 50, minor: 5 });
    expect(rulerScale(3)).toEqual({ major: 20, minor: 2 });
    for (const z of [0.05, 0.3, 1, 4, 16, 40]) {
      const { major, minor } = rulerScale(z);
      if (minor) {
        expect(Number.isInteger(major / minor)).toBe(true);
        expect(minor * z).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('copes with a zoom that is no number', () => {
    expect(rulerScale(0).major).toBe(50);
    expect(rulerScale(NaN).major).toBe(50);
  });
});
