// Guides: reading them from files, keeping them with the picture when the whole document changes, and finding one.
import { describe, expect, it } from 'vitest';
import { guideNear, guidesThrough, offsetGuides, uniqueGuides, validGuides, type Guide } from '../../src/core/guides';

const g = (dir: 'h' | 'v', pos: number): Guide => ({ dir, pos });

describe('validGuides', () => {
  it('keeps guides, rounds them to whole pixels and leaves out anything else', () => {
    const v = [g('h', 4), { dir: 'v', pos: 7.6 }, { dir: 'x', pos: 1 }, { dir: 'h' }, null, 5, { dir: 'v', pos: NaN }, { dir: 'v', pos: Infinity }];
    expect(validGuides(v)).toEqual([g('h', 4), g('v', 8)]);
  });

  it('gives none for something that is not a list', () => {
    expect(validGuides(undefined)).toEqual([]);
    expect(validGuides({ dir: 'h', pos: 1 })).toEqual([]);
  });

  it('drops repeats and guides far off the canvas', () => {
    expect(validGuides([g('h', 3), g('h', 3), g('v', 3), g('v', 500), g('h', -40)], 64, 32)).toEqual([g('h', 3), g('v', 3)]);
  });
});

describe('guidesThrough', () => {
  const guides = [g('h', 2), g('v', 5)];

  it('flips with the picture', () => {
    // Flip Horizontal on a 16 × 8 canvas: x → 16 - x
    expect(guidesThrough(guides, [-1, 0, 0, 1, 16, 0], 16, 8)).toEqual([g('h', 2), g('v', 11)]);
    expect(guidesThrough(guides, [1, 0, 0, -1, 0, 8], 16, 8)).toEqual([g('h', 6), g('v', 5)]);
  });

  it('turns horizontal guides vertical on a quarter turn', () => {
    // 90° clockwise of a 16 × 8 canvas onto 8 × 16: (x, y) → (8 - y, x)
    expect(guidesThrough(guides, [0, 1, -1, 0, 8, 0], 8, 16)).toEqual([g('v', 6), g('h', 5)]);
    // and counter-clockwise: (x, y) → (y, 16 - x)
    expect(guidesThrough(guides, [0, -1, 1, 0, 0, 16], 8, 16)).toEqual([g('v', 2), g('h', 11)]);
  });

  it('scales with Image Size, rounding to whole pixels', () => {
    expect(guidesThrough([g('h', 3), g('v', 5)], [2, 0, 0, 1.5, 0, 0], 32, 12)).toEqual([g('h', 5), g('v', 10)]);
  });

  it('moves with a crop and drops what falls outside', () => {
    expect(offsetGuides([g('h', 2), g('v', 5), g('v', 12)], -4, -4, 6, 6)).toEqual([g('v', 1)]);
  });

  it('stays put on a turn by another angle', () => {
    const c = Math.cos(0.3);
    const s = Math.sin(0.3);
    expect(guidesThrough(guides, [c, s, -s, c, 0, 0], 16, 8)).toEqual(guides);
  });

  it('merges guides that land on the same place', () => {
    expect(guidesThrough([g('v', 4), g('v', 5)], [0.25, 0, 0, 0.25, 0, 0], 8, 8)).toEqual([g('v', 1)]);
    expect(uniqueGuides([g('v', 2), g('v', 2), g('h', 2)])).toEqual([g('v', 2), g('h', 2)]);
  });
});

describe('guideNear', () => {
  const guides = [g('h', 10), g('v', 10), g('v', 13)];

  it('finds the nearest guide within reach', () => {
    expect(guideNear(guides, { x: 12, y: 30 }, 2)).toBe(2);
    expect(guideNear(guides, { x: 30, y: 10.5 }, 2)).toBe(0);
    expect(guideNear(guides, { x: 30, y: 30 }, 2)).toBe(-1);
  });
});
