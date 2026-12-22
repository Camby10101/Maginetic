import { describe, expect, it } from 'vitest';
import { evenLinePoints, evenRatio, isoGridLines, lineRatioLabel, pixelLinePoints, snapPixelLine } from '../../src/core/snap';

/** Lengths of the runs along the line's long axis. */
function runs(points: [number, number][]): number[] {
  const [fx, fy] = points[0];
  const [lx, ly] = points[points.length - 1];
  const xMajor = Math.abs(lx - fx) >= Math.abs(ly - fy);
  const out: number[] = [];
  let last = NaN;
  for (const [x, y] of points) {
    const minor = xMajor ? y : x;
    if (minor === last) out[out.length - 1]++;
    else out.push(1);
    last = minor;
  }
  return out;
}

describe('even-step lines', () => {
  it('runs from the first pixel to the last, each touching the one before', () => {
    for (let dx = -14; dx <= 14; dx++) {
      for (let dy = -14; dy <= 14; dy++) {
        const pts = evenLinePoints(3, -2, 3 + dx, -2 + dy);
        expect(pts[0]).toEqual([3, -2]);
        expect(pts[pts.length - 1]).toEqual([3 + dx, -2 + dy]);
        expect(pts.length).toBe(Math.max(Math.abs(dx), Math.abs(dy)) + 1);
        for (let i = 1; i < pts.length; i++) {
          expect(Math.max(Math.abs(pts[i][0] - pts[i - 1][0]), Math.abs(pts[i][1] - pts[i - 1][1]))).toBe(1);
        }
      }
    }
  });

  it('keeps every run within one pixel of the others', () => {
    for (let dx = 0; dx <= 30; dx++) {
      for (let dy = 0; dy <= dx; dy++) {
        const r = runs(evenLinePoints(0, 0, dx, dy));
        expect(r.length).toBe(dy + 1);
        expect(Math.max(...r) - Math.min(...r)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('draws clean slopes in equal steps where Bresenham leaves short ends', () => {
    // Bresenham draws this 3:1 line as 2, 4, 4, 2
    expect(runs(evenLinePoints(0, 0, 11, 3))).toEqual([3, 3, 3, 3]);
    expect(runs(evenLinePoints(0, 0, 7, 3))).toEqual([2, 2, 2, 2]);
    expect(runs(evenLinePoints(0, 0, 3, 11))).toEqual([3, 3, 3, 3]);
    // an uneven slope spreads its longer runs out instead of starting or ending short
    expect(runs(evenLinePoints(0, 0, 12, 3))).toEqual([3, 4, 3, 3]);
    expect(runs(evenLinePoints(0, 0, 8, 5))).toEqual([2, 1, 2, 1, 2, 1]);
  });

  it('matches the snapped clean line exactly, in every direction', () => {
    for (let dx = -20; dx <= 20; dx++) {
      for (let dy = -20; dy <= 20; dy++) {
        const l = snapPixelLine(dx, dy);
        expect(evenLinePoints(5, 7, 5 + l.dx, 7 + l.dy)).toEqual(pixelLinePoints(5, 7, l));
      }
    }
  });

  it('is a single pixel when both ends are the same', () => {
    expect(evenLinePoints(4, 4, 4, 4)).toEqual([[4, 4]]);
  });
});

describe('line ratios', () => {
  it('names lines whose steps are all the same length', () => {
    expect(evenRatio(7, 3)).toEqual([2, 1]);
    expect(evenRatio(-11, 3)).toEqual([3, 1]);
    expect(evenRatio(3, -7)).toEqual([1, 2]);
    expect(evenRatio(4, 4)).toEqual([1, 1]);
    expect(evenRatio(11, 1)).toEqual([6, 1]);
    expect(evenRatio(5, 0)).toEqual([1, 0]);
    expect(evenRatio(0, -3)).toEqual([0, 1]);
  });

  it('has no ratio for uneven lines or a single pixel', () => {
    expect(evenRatio(7, 4)).toBeNull();
    expect(evenRatio(2, 1)).toBeNull();
    expect(evenRatio(0, 0)).toBeNull();
  });

  it('labels them for the cursor', () => {
    expect(lineRatioLabel(7, 3)).toBe('2:1');
    expect(lineRatioLabel(-3, -11)).toBe('1:3');
    expect(lineRatioLabel(6, 6)).toBe('1:1');
    expect(lineRatioLabel(9, 0)).toBe('horizontal');
    expect(lineRatioLabel(0, 2)).toBe('vertical');
    expect(lineRatioLabel(8, 4)).toBeNull();
  });

  it('labels every snapped line by the ratio it snapped to', () => {
    for (let dx = -20; dx <= 20; dx++) {
      for (let dy = -20; dy <= 20; dy++) {
        const l = snapPixelLine(dx, dy);
        // a one-step line is straight whatever its ratio
        if (l.steps < 2 || (!l.dx && !l.dy)) continue;
        const r = evenRatio(l.dx, l.dy);
        expect(r).toEqual([...l.ratio]);
      }
    }
  });
});

describe('isometric tile grid', () => {
  it('puts a diamond in each tile, touching the middle of its sides', () => {
    const segs = isoGridLines(0, 0, 32, 16, 32, 16);
    const key = (s: number[]) => {
      const [ax, ay, bx, by] = s.map((v) => Math.round(v * 1000) / 1000);
      return ay < by || (ay === by && ax < bx) ? `${ax},${ay}-${bx},${by}` : `${bx},${by}-${ax},${ay}`;
    };
    expect(segs.map(key).sort()).toEqual(['0,8-16,16', '16,0-0,8', '16,0-32,8', '32,8-16,16'].map((k) => key(k.split(/[,-]/).map(Number))).sort());
  });

  it('runs at the tile slope and stays inside the area asked for', () => {
    const segs = isoGridLines(5, 3, 101, 67, 32, 16);
    expect(segs.length).toBeGreaterThan(8);
    for (const [ax, ay, bx, by] of segs) {
      for (const [x, y] of [[ax, ay], [bx, by]]) {
        expect(x).toBeGreaterThanOrEqual(5 - 1e-9);
        expect(x).toBeLessThanOrEqual(101 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(3 - 1e-9);
        expect(y).toBeLessThanOrEqual(67 + 1e-9);
      }
      // 2:1 tiles give 2:1 lines
      expect(Math.abs((by - ay) / (bx - ax))).toBeCloseTo(0.5, 9);
      // every line is one of x/32 ± y/16 = k + ½
      const u = ax / 32 + (Math.sign((by - ay) * (bx - ax)) < 0 ? ay : -ay) / 16;
      expect(Math.abs(u - Math.round(u - 0.5) - 0.5)).toBeLessThan(1e-9);
    }
  });

  it('follows the tile shape it is given', () => {
    // square tiles give 45° diamonds
    for (const [ax, ay, bx, by] of isoGridLines(0, 0, 64, 64, 16, 16)) expect(Math.abs((by - ay) / (bx - ax))).toBeCloseTo(1, 9);
    // a 64 × 32 area of 32 × 16 tiles: two crossing families of lines
    const segs = isoGridLines(0, 0, 64, 32, 32, 16);
    const down = segs.filter(([ax, ay, bx, by]) => (by - ay) * (bx - ax) > 0).length;
    expect(down).toBe(segs.length - down);
    expect(segs.length).toBe(8);
  });

  it('draws nothing for an empty area or tile', () => {
    expect(isoGridLines(0, 0, 0, 10, 32, 16)).toEqual([]);
    expect(isoGridLines(0, 0, 10, 10, 0, 16)).toEqual([]);
  });
});
