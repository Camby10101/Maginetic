import { describe, expect, it } from 'vitest';
import { apply, boundsOfPoints, contains, fromPoints, inflate, intersect, invert, isEmpty, multiply, rect, rectEquals, snapOut, union } from '../../src/core/geom';

describe('rects', () => {
  it('unions and intersects', () => {
    const a = rect(0, 0, 10, 10);
    const b = rect(5, 5, 10, 10);
    expect(union(a, b)).toEqual(rect(0, 0, 15, 15));
    expect(intersect(a, b)).toEqual(rect(5, 5, 5, 5));
    expect(intersect(a, rect(20, 20, 2, 2))).toBeNull();
    expect(union(null, b)).toEqual(b);
    expect(union(a, null)).toEqual(a);
  });

  it('detects empty rects', () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(rect(0, 0, 0, 5))).toBe(true);
    expect(isEmpty(rect(0, 0, 1, 1))).toBe(false);
  });

  it('snaps out to whole pixels and inflates', () => {
    expect(snapOut(rect(0.5, 0.25, 1.1, 1))).toEqual(rect(0, 0, 2, 2));
    expect(inflate(rect(2, 2, 2, 2), 1)).toEqual(rect(1, 1, 4, 4));
  });

  it('builds rects from points in any order', () => {
    expect(fromPoints({ x: 5, y: 1 }, { x: 1, y: 4 })).toEqual(rect(1, 1, 4, 3));
    expect(boundsOfPoints([{ x: 3, y: 9 }, { x: -1, y: 2 }, { x: 4, y: 4 }])).toEqual(rect(-1, 2, 5, 7));
  });

  it('tests containment and equality', () => {
    expect(contains(rect(0, 0, 2, 2), { x: 1, y: 1 })).toBe(true);
    expect(contains(rect(0, 0, 2, 2), { x: 3, y: 1 })).toBe(false);
    expect(rectEquals(rect(1, 2, 3, 4), rect(1, 2, 3, 4))).toBe(true);
    expect(rectEquals(rect(1, 2, 3, 4), null)).toBe(false);
  });
});

describe('matrices', () => {
  it('inverts an affine transform', () => {
    const m = multiply([2, 0.5, -0.3, 1.5, 10, -4], [Math.cos(0.7), Math.sin(0.7), -Math.sin(0.7), Math.cos(0.7), 3, 8]);
    const p = { x: 12.5, y: -7 };
    const q = apply(invert(m), apply(m, p));
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.y).toBeCloseTo(p.y, 9);
  });
});
