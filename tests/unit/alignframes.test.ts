import { describe, expect, it } from 'vitest';
import { alignGuides, alignOffsets, alignTo, offsetStats } from '../../src/core/align';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('Align Frames', () => {
  it('stands every frame on the bottom of the canvas, centred', () => {
    const canvas = box(0, 0, 32, 32);
    const boxes = [box(9, 6, 14, 22), box(10, 7, 14, 23), null, box(8, 4, 15, 20)];
    const off = alignTo(boxes, canvas, 'center', 'bottom');
    expect(off).toEqual([
      { x: 0, y: 4 },
      { x: -1, y: 2 },
      { x: 0, y: 0 },
      { x: 1, y: 8 },
    ]);
    // after moving, each box's bottom is the canvas bottom and its middle the canvas middle
    boxes.forEach((b, i) => {
      if (!b) return;
      const moved = { ...b, x: b.x + off[i].x, y: b.y + off[i].y };
      expect(moved.y + moved.h).toBe(32);
      expect(moved.x + (moved.w >> 1)).toBe(16);
    });
  });

  it('lines up with any edge, and leaves an axis alone when asked', () => {
    const boxes = [box(4, 4, 10, 10), box(6, 1, 10, 8)];
    expect(alignTo(boxes, boxes[0], 'left', 'top')[1]).toEqual({ x: -2, y: 3 });
    expect(alignTo(boxes, boxes[0], 'right', 'bottom')[1]).toEqual({ x: -2, y: 5 });
    expect(alignTo(boxes, boxes[0], 'none', 'middle')[1]).toEqual({ x: 0, y: 4 });
    expect(alignTo(boxes, boxes[0], 'center', 'none')[1]).toEqual({ x: -2, y: 0 });
    // the same as lining up with the first frame
    expect(alignOffsets(boxes, 0, 'right', 'bottom')).toEqual(alignTo(boxes, boxes[0], 'right', 'bottom'));
  });

  it('moves nothing without a target', () => {
    expect(alignTo([box(1, 1, 2, 2), null], null, 'center', 'bottom')).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });

  it('puts guides on the edges and true middles', () => {
    expect(alignGuides(box(2, 3, 9, 10), 'center', 'bottom')).toEqual({ x: 6.5, y: 13 });
    expect(alignGuides(box(2, 3, 8, 10), 'left', 'middle')).toEqual({ x: 2, y: 8 });
    expect(alignGuides(box(2, 3, 8, 10), 'right', 'top')).toEqual({ x: 10, y: 3 });
    expect(alignGuides(box(2, 3, 8, 10), 'none', 'none')).toEqual({ x: null, y: null });
  });

  it('counts the frames that move and the longest move', () => {
    expect(offsetStats([{ x: 0, y: 0 }, { x: -3, y: 1 }, { x: 0, y: 2 }])).toEqual({ moved: 2, most: 3 });
    expect(offsetStats([{ x: 0, y: 0 }])).toEqual({ moved: 0, most: 0 });
  });
});
