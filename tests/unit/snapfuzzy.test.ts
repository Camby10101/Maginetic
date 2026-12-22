import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyMatch, fuzzyScore } from '../../src/app/fuzzy';
import { cleanLine, nearestRatio, pixelLinePoints, ratioLabel, snapPixelLine } from '../../src/core/snap';

/** Lengths of the runs along the line's long axis: all equal on a clean line. */
function runs(points: [number, number][]): number[] {
  if (points.length < 2) return [points.length];
  const xMajor = Math.abs(points[points.length - 1][0] - points[0][0]) >= Math.abs(points[points.length - 1][1] - points[0][1]);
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

describe('clean pixel lines', () => {
  it('snaps a drag to the nearest clean slope', () => {
    expect(nearestRatio(10, 0)).toEqual([1, 0]);
    expect(nearestRatio(10, 5)).toEqual([2, 1]);
    expect(nearestRatio(5, 10)).toEqual([1, 2]);
    expect(nearestRatio(10, 10)).toEqual([1, 1]);
    expect(nearestRatio(0, -7)).toEqual([0, 1]);
    expect(nearestRatio(-9, 3)).toEqual([3, 1]);
    expect(nearestRatio(12, 3)).toEqual([4, 1]);
  });

  it('ends on a whole step near where the drag ends', () => {
    const l = snapPixelLine(7, 3);
    expect(l.ratio).toEqual([2, 1]);
    expect([l.steps, l.dx, l.dy]).toEqual([4, 7, 3]);
    const pts = pixelLinePoints(0, 0, l);
    expect(pts).toEqual([
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
      [4, 2],
      [5, 2],
      [6, 3],
      [7, 3],
    ]);
    // a drag a little off the 2:1 line still lands on a whole step
    const off = snapPixelLine(8, 4);
    expect(off.ratio).toEqual([2, 1]);
    expect(Math.abs(off.dx - 8) + Math.abs(off.dy - 4)).toBeLessThanOrEqual(2);
    // and one nearer 3:1 snaps to that
    expect(snapPixelLine(8, 3).ratio).toEqual([3, 1]);
    expect(runs(pixelLinePoints(0, 0, off)).every((r) => r === 2)).toBe(true);
  });

  it('goes the right way in every direction', () => {
    const l = snapPixelLine(-7, -3);
    expect([l.sx, l.sy, l.dx, l.dy]).toEqual([-1, -1, -7, -3]);
    const pts = pixelLinePoints(10, 10, l);
    expect(pts[0]).toEqual([10, 10]);
    expect(pts[pts.length - 1]).toEqual([3, 7]);
    const v = snapPixelLine(0, -4);
    expect(pixelLinePoints(0, 0, v)).toEqual([
      [0, 0],
      [0, -1],
      [0, -2],
      [0, -3],
      [0, -4],
    ]);
    const h = snapPixelLine(5, 0);
    expect(pixelLinePoints(0, 0, h).length).toBe(6);
    const d = snapPixelLine(-4, 4);
    expect(pixelLinePoints(0, 0, d)).toEqual([
      [0, 0],
      [-1, 1],
      [-2, 2],
      [-3, 3],
      [-4, 4],
    ]);
  });

  it('a click without a drag is one pixel', () => {
    const l = snapPixelLine(0, 0);
    expect(pixelLinePoints(3, 4, l)).toEqual([[3, 4]]);
  });

  it('every snapped line has equal steps and ends where it says', () => {
    for (let dx = -20; dx <= 20; dx++) {
      for (let dy = -20; dy <= 20; dy++) {
        const l = snapPixelLine(dx, dy);
        const pts = pixelLinePoints(0, 0, l);
        expect(pts[pts.length - 1]).toEqual([l.dx === 0 ? 0 : l.dx, l.dy === 0 ? 0 : l.dy].map((v) => v + 0) as [number, number]);
        const [a, b] = l.ratio;
        const r = runs(pts);
        const want = Math.max(a, b) / Math.max(1, Math.min(a, b));
        if (a && b) expect(r.every((n) => n === want)).toBe(true);
        // no pixel repeats and each touches the one before
        for (let i = 1; i < pts.length; i++) {
          expect(Math.max(Math.abs(pts[i][0] - pts[i - 1][0]), Math.abs(pts[i][1] - pts[i - 1][1]))).toBe(1);
        }
        // the end is never far from where the drag ended
        expect(Math.hypot(l.dx - dx, l.dy - dy)).toBeLessThan(Math.hypot(dx, dy) * 0.3 + 2.5);
      }
    }
  });

  it('rounds fractional positions and labels the slope', () => {
    const { line, points } = cleanLine(0.4, 0.6, 6.2, 3.4);
    expect(points[0]).toEqual([0, 1]);
    expect(line.ratio).toEqual([3, 1]);
    expect(points[points.length - 1]).toEqual([5, 2]);
    expect(ratioLabel([2, 1])).toBe('2:1');
    expect(ratioLabel([1, 3])).toBe('1:3');
    expect(ratioLabel([1, 0])).toBe('horizontal');
    expect(ratioLabel([0, 1])).toBe('vertical');
  });
});

describe('fuzzy matching', () => {
  it('needs the letters in order', () => {
    expect(fuzzyMatch('nwchr', 'New Character…')?.positions).toEqual([0, 2, 4, 5, 7]);
    expect(fuzzyMatch('xyz', 'New Character…')).toBeNull();
    expect(fuzzyMatch('chn', 'New Character')).toBeNull();
    expect(fuzzyMatch('NEW', 'new layer')).not.toBeNull();
  });

  it('prefers starts of words and runs of letters', () => {
    const sheet = fuzzyScore('sp', 'Sprite Sheet')!;
    const snap = fuzzyScore('sp', 'Snap to Pixel')!;
    expect(sheet).toBeGreaterThan(snap);
    // in "Snap to Pixel" the p of Pixel beats the p inside Snap
    expect(fuzzyMatch('sp', 'Snap to Pixel')?.positions).toEqual([0, 8]);
    expect(fuzzyScore('fl', 'Flip Horizontal')!).toBeGreaterThan(fuzzyScore('fl', 'Fill Layer')!);
    expect(fuzzyScore('gb', 'Gaussian Blur')!).toBeGreaterThan(fuzzyScore('gb', 'Edge Bloom')!);
    expect(fuzzyScore('gb', 'Big Gradient')).toBeNull();
    expect(fuzzyScore('rps', 'Restore Pixel Size…')!).toBeGreaterThan(fuzzyScore('rps', 'Grips')!);
  });

  it('ignores spaces in the query', () => {
    expect(fuzzyMatch('new char', 'New Character…')).not.toBeNull();
    expect(fuzzyMatch('  ', 'anything')).toEqual({ score: 0, positions: [] });
  });

  it('filters and sorts, keeping order for ties and for an empty query', () => {
    const items = ['Export Sprite Sheet…', 'Snap to Pixel Grid', 'Sprite Size…', 'Save', 'Select All'];
    expect(fuzzyFilter(items, '', (s) => s).map((r) => r.item)).toEqual(items);
    const r = fuzzyFilter(items, 'sp', (s) => s).map((x) => x.item);
    expect(r[0]).toBe('Sprite Size…');
    expect(r).not.toContain('Save');
    expect(fuzzyFilter(items, 'sp', (s) => s, 2).length).toBe(2);
    const same = fuzzyFilter(['Alpha', 'Alpha'], 'al', (s) => s);
    expect(same.map((x) => x.item)).toEqual(['Alpha', 'Alpha']);
  });

  it('weighs a match in the label above the same match in its menu', () => {
    const cmds = [
      { label: 'Duplicate', menu: 'Layer' },
      { label: 'Layer Properties…', menu: 'Layer' },
    ];
    const r = fuzzyFilter(cmds, 'layer', (c) => [c.label, c.menu]);
    expect(r[0].item.label).toBe('Layer Properties…');
    expect(r[0].field).toBe(0);
    expect(r[1].field).toBe(1);
  });
});
