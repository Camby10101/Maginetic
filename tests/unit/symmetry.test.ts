import { describe, expect, it } from 'vitest';
import { composeOrient, FLIP_H, FLIP_V, mirrorImages, mirrorPixel, mirrorRect, mirrorTransform, ORIENTS, symmetryAxes, symmetryOrients, TURN_CW } from '../../src/core/symmetry';

/** The points of mirrorImages, as the pencil and brush used to list them. */
const mirrorPoints = (x: number, y: number, mode: string, W: number, H: number) => mirrorImages(x, y, mode, W, H).map((p) => [p.x, p.y]);
const sorted = (pts: { x: number; y: number }[]) => pts.map((p) => [p.x, p.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

describe('symmetry', () => {
  it('keeps the straight mirrors where they were', () => {
    expect(mirrorPoints(3, 5, 'off', 32, 20)).toEqual([[3, 5]]);
    expect(mirrorPoints(3, 5, 'vertical', 32, 20)).toEqual([
      [3, 5],
      [29, 5],
    ]);
    expect(mirrorPoints(3, 5, 'horizontal', 32, 20)).toEqual([
      [3, 5],
      [3, 15],
    ]);
    expect(mirrorPoints(3, 5, 'both', 32, 20)).toEqual([
      [3, 5],
      [29, 5],
      [3, 15],
      [29, 15],
    ]);
  });

  it('mirrors across the diagonals through the canvas center', () => {
    // a 32 × 32 canvas: the \ diagonal swaps x and y, the / diagonal swaps and reverses them
    expect(sorted(mirrorImages(3, 10, 'diagonal', 32, 32))).toEqual([
      [3, 10],
      [10, 3],
    ]);
    expect(sorted(mirrorImages(3, 10, 'antidiagonal', 32, 32))).toEqual([
      [3, 10],
      [22, 29],
    ]);
    expect(sorted(mirrorImages(3, 10, 'diagonals', 32, 32))).toEqual([
      [3, 10],
      [10, 3],
      [22, 29],
      [29, 22],
    ]);
    // eight-way: every turn and flip of the point
    expect(sorted(mirrorImages(3, 10, 'eight', 32, 32))).toEqual([
      [3, 10],
      [3, 22],
      [10, 3],
      [10, 29],
      [22, 3],
      [22, 29],
      [29, 10],
      [29, 22],
    ]);
  });

  it('puts the diagonal axes through the center of a wide canvas', () => {
    // 40 × 20: center (20, 10); the \ axis runs through (10, 0) and (30, 20)
    expect(mirrorImages(10, 0, 'diagonal', 40, 20)[1]).toEqual({ x: 10, y: 0, o: 6 });
    expect(mirrorImages(30, 20, 'diagonal', 40, 20)[1]).toEqual({ x: 30, y: 20, o: 6 });
    expect(mirrorImages(20, 0, 'diagonal', 40, 20)[1]).toEqual({ x: 10, y: 10, o: 6 });
    // the / axis runs through (10, 20) and (30, 0)
    expect(mirrorImages(30, 0, 'antidiagonal', 40, 20)[1]).toEqual({ x: 30, y: 0, o: 7 });
    expect(mirrorImages(20, 0, 'antidiagonal', 40, 20)[1]).toEqual({ x: 30, y: 10, o: 7 });
  });

  it('mirrors whole pixels onto whole pixels', () => {
    expect(mirrorPixel(0, 0, 6, 16, 16)).toEqual([0, 0]);
    expect(mirrorPixel(5, 2, 6, 16, 16)).toEqual([2, 5]);
    expect(mirrorPixel(5, 2, 7, 16, 16)).toEqual([13, 10]);
    expect(mirrorPixel(5, 2, 4, 16, 16)).toEqual([10, 2]);
    // odd sizes keep the middle pixel on itself
    expect(mirrorPixel(4, 4, 6, 9, 9)).toEqual([4, 4]);
    expect(mirrorPixel(4, 4, 7, 9, 9)).toEqual([4, 4]);
    expect(mirrorPixel(0, 3, 7, 9, 9)).toEqual([5, 8]);
  });

  it('mirrors rectangles and canvas drawing the same way as points', () => {
    const r = { x: 2, y: 3, w: 5, h: 2 };
    expect(mirrorRect(r, 6, 32, 32)).toEqual({ x: 3, y: 2, w: 2, h: 5 });
    expect(mirrorRect(r, 4, 32, 32)).toEqual({ x: 25, y: 3, w: 5, h: 2 });
    for (let o = 0; o < 8; o++) {
      const [a, b, c, d, e, f] = mirrorTransform(o, 30, 18);
      const [x, y] = [7, 4];
      const m = mirrorImages(x, y, 'eight', 30, 18).find((p) => p.o === o)!;
      // eight-way lists each orientation once
      expect(m).toBeDefined();
      expect([a * x + c * y + e, b * x + d * y + f]).toEqual([m.x, m.y]);
    }
  });

  it('composes turns and flips like the square they act on', () => {
    expect(composeOrient(TURN_CW, composeOrient(TURN_CW, composeOrient(TURN_CW, TURN_CW)))).toBe(0);
    expect(composeOrient(FLIP_H, FLIP_H)).toBe(0);
    expect(composeOrient(FLIP_V, FLIP_H)).toBe(2);
    // flipping then turning differs from turning then flipping
    expect(composeOrient(TURN_CW, FLIP_H)).not.toBe(composeOrient(FLIP_H, TURN_CW));
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) expect(composeOrient(i, j)).toBeGreaterThanOrEqual(0);
    expect(new Set(ORIENTS.map((o) => o.join())).size).toBe(8);
  });

  it('lists the images and guides of each mode', () => {
    expect(symmetryOrients('off')).toEqual([0]);
    expect(symmetryOrients('nonsense')).toEqual([0]);
    expect(symmetryOrients('eight')).toHaveLength(8);
    expect(symmetryAxes('diagonals')).toEqual({ vertical: false, horizontal: false, diagonal: true, antidiagonal: true });
    expect(symmetryAxes('both')).toEqual({ vertical: true, horizontal: true, diagonal: false, antidiagonal: false });
    expect(symmetryAxes('eight')).toEqual({ vertical: true, horizontal: true, diagonal: true, antidiagonal: true });
  });
});
