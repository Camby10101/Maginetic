import { describe, expect, it } from 'vitest';
import { guessFrameSize, layoutSheet, sheetData, sliceSheet, type SheetOptions, type SheetTag } from '../../src/io/spritesheet';

const opts = (o: Partial<SheetOptions>): SheetOptions => ({ layout: 'horizontal', columns: 0, border: 0, spacing: 0, scale: 1, ...o });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('layoutSheet', () => {
  it('lays a strip out with border, spacing and scale', () => {
    const p = layoutSheet(range(4), 16, 16, opts({ border: 1, spacing: 2, scale: 2 }));
    expect([p.width, p.height]).toEqual([1 * 2 + 4 * 32 + 3 * 2, 1 * 2 + 32]);
    expect(p.frames[2]).toEqual({ index: 2, x: 1 + 2 * 34, y: 1, w: 32, h: 32 });
  });

  it('stacks frames vertically', () => {
    const p = layoutSheet(range(3), 8, 4, opts({ layout: 'vertical' }));
    expect([p.width, p.height]).toEqual([8, 12]);
    expect(p.frames.map((f) => f.y)).toEqual([0, 4, 8]);
  });

  it('picks a near-square grid or uses the column count', () => {
    expect(layoutSheet(range(5), 10, 10, opts({ layout: 'grid' }))).toMatchObject({ width: 30, height: 20 });
    expect(layoutSheet(range(5), 10, 10, opts({ layout: 'grid', columns: 2 }))).toMatchObject({ width: 20, height: 30 });
  });

  it('gives every tag its own row', () => {
    const tags: SheetTag[] = [
      { name: 'idle', from: 0, to: 1, direction: 'forward' },
      { name: 'walk', from: 2, to: 4, direction: 'pingpong' },
    ];
    const p = layoutSheet(range(6), 10, 10, opts({ layout: 'tags' }), tags);
    expect([p.width, p.height]).toEqual([30, 30]);
    expect(p.frames.map((f) => [f.index, f.x / 10, f.y / 10])).toEqual([
      [0, 0, 0], [1, 1, 0],
      [2, 0, 1], [3, 1, 1], [4, 2, 1],
      [5, 0, 2],
    ]);
    expect(p.tagSlots).toEqual([{ from: 0, to: 1 }, { from: 2, to: 4 }]);
  });

  it('repeats frames that are in two tags, so each row is a whole animation', () => {
    const tags: SheetTag[] = [
      { name: 'all', from: 0, to: 5, direction: 'forward' },
      { name: 'hit', from: 2, to: 3, direction: 'forward' },
      { name: 'none', from: 8, to: 9, direction: 'forward' },
    ];
    const p = layoutSheet(range(6), 10, 10, opts({ layout: 'tags' }), tags);
    expect(p.frames.map((f) => f.index)).toEqual([0, 1, 2, 3, 4, 5, 2, 3]);
    expect(p.tagSlots).toEqual([{ from: 0, to: 5 }, { from: 6, to: 7 }, null]);
    // the other way round, each tag still points at its own row
    const q = layoutSheet(range(6), 10, 10, opts({ layout: 'tags' }), [tags[1], tags[0]]);
    expect(q.frames.map((f) => f.index)).toEqual([2, 3, 0, 1, 2, 3, 4, 5]);
    expect(q.tagSlots).toEqual([{ from: 0, to: 1 }, { from: 2, to: 7 }]);
  });

  it('is empty without frames', () => {
    expect(layoutSheet([], 10, 10, opts({}))).toEqual({ width: 0, height: 0, frames: [] });
  });
});

describe('sheetData', () => {
  const tags: SheetTag[] = [
    { name: 'idle', from: 0, to: 1, direction: 'forward', color: '#ff0000' },
    { name: 'walk', from: 2, to: 4, direction: 'pingpong' },
  ];
  const base = { image: 'hero.png', frameW: 16, frameH: 16, scale: 1, durations: [100, 100, 80, 80, 120], tags, appVersion: '0.2.0' };

  it('writes Aseprite-style hash data', () => {
    const plan = layoutSheet(range(5), 16, 16, opts({}));
    const data = sheetData(plan, { ...base, format: 'hash' }) as any;
    // named by number, as Phaser's createFromAseprite looks frames up
    expect(Object.keys(data.frames)).toEqual(['0', '1', '2', '3', '4']);
    expect(data.frames['3']).toEqual({
      frame: { x: 48, y: 0, w: 16, h: 16 },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: 16, h: 16 },
      sourceSize: { w: 16, h: 16 },
      duration: 80,
    });
    expect(data.meta.size).toEqual({ w: 80, h: 16 });
    expect(data.meta.image).toBe('hero.png');
    expect(data.meta.frameTags).toEqual([
      { name: 'idle', from: 0, to: 1, direction: 'forward', color: '#ff0000ff' },
      { name: 'walk', from: 2, to: 4, direction: 'pingpong', color: '#000000ff' },
    ]);
  });

  it('writes array data and renumbers tags for a partial export', () => {
    const plan = layoutSheet([2, 3, 4], 16, 16, opts({}));
    const data = sheetData(plan, { ...base, format: 'array' }) as any;
    expect(data.frames.map((f: any) => f.filename)).toEqual(['0', '1', '2']);
    expect(data.frames[0].duration).toBe(80);
    expect(data.meta.frameTags).toEqual([{ name: 'walk', from: 0, to: 2, direction: 'pingpong', color: '#000000ff' }]);
  });
});

describe('sheetData with a row per tag', () => {
  it('points each tag at its own row when tags share frames', () => {
    const tags: SheetTag[] = [
      { name: 'all', from: 0, to: 3, direction: 'forward' },
      { name: 'hit', from: 1, to: 2, direction: 'reverse' },
    ];
    const plan = layoutSheet(range(4), 8, 8, opts({ layout: 'tags' }), tags);
    const data = sheetData(plan, { image: 's.png', format: 'hash', frameW: 8, frameH: 8, scale: 1, durations: [10, 20, 30, 40], tags, appVersion: '0.2.0' }) as any;
    expect(Object.keys(data.frames)).toHaveLength(6);
    expect(Object.values(data.frames).map((f: any) => f.duration)).toEqual([10, 20, 30, 40, 20, 30]);
    expect(data.meta.frameTags.map((t: any) => [t.name, t.from, t.to])).toEqual([
      ['all', 0, 3],
      ['hit', 4, 5],
    ]);
  });
});

describe('slicing', () => {
  it('cuts a sheet row by row and skips partial frames', () => {
    const r = sliceSheet(70, 40, { frameW: 16, frameH: 16, offsetX: 2, offsetY: 2, spacingX: 1, spacingY: 4 });
    expect(r.length).toBe(4 * 2);
    expect(r[0]).toEqual({ x: 2, y: 2, w: 16, h: 16 });
    expect(r[1]).toEqual({ x: 19, y: 2, w: 16, h: 16 });
    expect(r[4]).toEqual({ x: 2, y: 22, w: 16, h: 16 });
  });

  it('guesses frame sizes', () => {
    expect(guessFrameSize(128, 32)).toEqual({ w: 32, h: 32 });
    expect(guessFrameSize(96, 64)).toEqual({ w: 32, h: 32 });
    expect(guessFrameSize(30, 7)).toEqual({ w: 30, h: 7 });
  });
});
