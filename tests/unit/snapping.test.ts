// Snapping to guides, grids and edges: within reach only, the nearest line wins, and boxes line up by an edge or
// their middle.
import { describe, expect, it } from 'vitest';
import { nearestLine, snapBoxMove, snapPixelEdge, snapPoint, snapShift, snapValue, type SnapLines, type SnapTargets } from '../../src/core/snapping';

const lines = (at: number[], grids: { step: number; offset: number }[] = []): SnapLines => ({ at, grids });

describe('nearestLine', () => {
  it('snaps only within reach', () => {
    expect(nearestLine(13, lines([10, 20]), 4)).toBe(10);
    expect(nearestLine(15, lines([10, 20]), 4)).toBeNull();
    expect(snapValue(15, lines([10, 20]), 4)).toBe(15);
  });

  it('takes the nearest of several', () => {
    expect(nearestLine(17, lines([10, 20, 16]), 4)).toBe(16);
  });

  it('snaps to grids, with their offset', () => {
    expect(nearestLine(33, lines([], [{ step: 16, offset: 0 }]), 2)).toBe(32);
    expect(nearestLine(37, lines([], [{ step: 16, offset: 4 }]), 2)).toBe(36);
    expect(nearestLine(-15, lines([], [{ step: 16, offset: 0 }]), 2)).toBe(-16);
    expect(nearestLine(40, lines([], [{ step: 16, offset: 0 }]), 2)).toBeNull();
  });

  it('ignores grids without a size', () => {
    expect(nearestLine(3, lines([], [{ step: 0, offset: 0 }]), 2)).toBeNull();
  });
});

describe('snapPoint', () => {
  it('snaps each axis on its own', () => {
    const t: SnapTargets = { x: lines([8]), y: lines([40]) };
    expect(snapPoint({ x: 9, y: 20 }, t, 2)).toEqual({ x: 8, y: 20 });
  });
});

describe('snapShift and snapBoxMove', () => {
  it('moves the edge or middle that is nearest a line onto it', () => {
    expect(snapShift([3, 8, 13], lines([14]), 2)).toBe(1);
    expect(snapShift([3, 8, 13], lines([7.5]), 2)).toBe(-0.5);
    expect(snapShift([3, 8, 13], lines([30]), 2)).toBe(0);
  });

  it('takes whole-pixel shifts only when asked', () => {
    expect(snapShift([3, 8.5, 14], lines([9]), 2, true)).toBe(0);
    expect(snapShift([3, 8.5, 14], lines([9, 15]), 2, true)).toBe(1);
  });

  it('lines a moved box up by its left, middle or right and its top, middle or bottom', () => {
    const t: SnapTargets = { x: lines([20]), y: lines([50]) };
    const box = { x: 0, y: 0, w: 10, h: 10 };
    // moved by (9, 38): its right edge (19) is 1 from 20, its bottom (48) 2 from 50
    expect(snapBoxMove(box, 9, 38, t, 3)).toEqual({ x: 10, y: 40 });
    // its middle (5 + 14 = 19) goes to 20
    expect(snapBoxMove(box, 14, 0, t, 3)).toEqual({ x: 15, y: 0 });
    // nothing near: unchanged
    expect(snapBoxMove(box, 40, 0, t, 3)).toEqual({ x: 40, y: 0 });
  });
});

describe('snapPixelEdge', () => {
  it('pulls a shape\'s first pixel onto a line near the pointer and stops its last pixel against one', () => {
    const l = lines([10]);
    // the first pixel is the one just after the line, from either side of it
    expect(snapPixelEdge(11.5, l, 2, 'low')).toBe(10);
    expect(snapPixelEdge(8.5, l, 2, 'low')).toBe(10);
    // the last pixel ends at the line: pixel 9 covers 9..10
    expect(snapPixelEdge(10.4, l, 2, 'high')).toBe(9);
    expect(snapPixelEdge(8.2, l, 2, 'high')).toBe(9);
  });

  it('takes the pixel under the pointer when no line is near', () => {
    const l = lines([10]);
    expect(snapPixelEdge(20.7, l, 2, 'high')).toBe(20);
    expect(snapPixelEdge(3.2, l, 2, 'low')).toBe(3);
    // a line between pixels only: the middle of an odd canvas is left alone
    expect(snapPixelEdge(5.2, lines([5.5]), 2, 'low')).toBe(5);
  });
});
