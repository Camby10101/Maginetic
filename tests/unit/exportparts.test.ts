// Export Layers, Tags and Slices: the parts an export writes, the file name pattern, clashing names and the 9-slice
// data of slices; and sprite sheets split by tag group, with each tag's group in the sheet JSON.
import { describe, expect, it } from 'vitest';
import type { Slice } from '../../src/core/slices';
import { defaultPattern, exportParts, fillPattern, nineSliceData, partFileNames, type PatternValues } from '../../src/io/exportparts';
import { splitByGroup } from '../../src/io/sheetgroups';
import { layoutSheet, sheetData, type SheetTag } from '../../src/io/spritesheet';

const values = (v: Partial<PatternValues>): PatternValues => ({ name: 'hero', layer: '', group: '', tag: '', slice: '', frame: null, ...v });

const layers = [
  { id: 'a', name: 'Body' },
  { id: 'b', name: 'Hair' },
];
const tags = [
  { name: 'idle', from: 0, to: 1, group: 'down' },
  { name: 'walk', from: 2, to: 4 },
];
const slice = (name: string, keys: Slice['keys']): Slice => ({ id: name, name, color: '#00f', keys });

describe('file name pattern', () => {
  it('fills the tokens, and pads the frame number to the zeros given', () => {
    expect(fillPattern('{layer}_{tag}_{frame}', values({ layer: 'Body', tag: 'walk', frame: 3 }))).toBe('Body_walk_3');
    expect(fillPattern('{name}-{slice}', values({ slice: 'button' }))).toBe('hero-button');
    expect(fillPattern('{tag}_{frame:000}', values({ tag: 'walk', frame: 7 }))).toBe('walk_007');
    expect(fillPattern('{tag}_{frame:0}', values({ tag: 'walk', frame: 12 }))).toBe('walk_12');
    expect(fillPattern('{Layer} {GROUP}', values({ layer: 'Body', group: 'down' }))).toBe('Body down');
  });

  it('drops a token with nothing to stand for, with the separator before it (or after it, at the start)', () => {
    expect(fillPattern('{layer}_{tag}_{frame}', values({ layer: 'Body', frame: 0 }))).toBe('Body_0');
    expect(fillPattern('{layer}_{tag}', values({ tag: 'walk' }))).toBe('walk');
    expect(fillPattern('{tag}-{frame:00}', values({ tag: 'walk' }))).toBe('walk');
    expect(fillPattern('{layer}{tag}_{frame}', values({ layer: 'Body', frame: 2 }))).toBe('Body_2');
    expect(fillPattern('{layer}_{tag}_{frame}', values({}))).toBe('part');
  });

  it('keeps tokens it does not know, and makes the name safe for a file', () => {
    expect(fillPattern('{layer}_{size}', values({ layer: 'Body' }))).toBe('Body_{size}');
    expect(fillPattern('{layer}', values({ layer: 'arms/legs: "L"?' }))).toBe('arms_legs_ _L__');
    expect(fillPattern('out/{tag}', values({ tag: 'walk' }))).toBe('out_walk');
    expect(fillPattern('{tag}.', values({ tag: 'walk' }))).toBe('walk');
  });

  it('starts from a pattern that fits the split', () => {
    expect(defaultPattern('layers', true)).toBe('{layer}_{frame}');
    expect(defaultPattern('layers', false)).toBe('{layer}');
    expect(defaultPattern('tags', true)).toBe('{tag}_{frame}');
    expect(defaultPattern('slices', true)).toBe('{slice}_{frame}');
    expect(defaultPattern('slices', false)).toBe('{slice}');
    expect(defaultPattern('layers-tags', false)).toBe('{layer}_{tag}');
  });
});

describe('parts', () => {
  it('takes each layer group, with everything inside it, over all frames', () => {
    const groups = [{ id: 'g1', name: 'Hero', group: 'Hero', members: ['a', 'b'] }];
    const parts = exportParts({ split: 'groups', frames: 3, layers: [], tags: [], slices: [], groups });
    expect(parts.map((p) => [p.layer?.name, p.layer?.members, p.frames])).toEqual([['Hero', ['a', 'b'], [0, 1, 2]]]);
    expect(exportParts({ split: 'groups', frames: 3, layers: [], tags: [], slices: [] })).toEqual([]);
    expect(defaultPattern('groups', true)).toBe('{group}_{frame}');
  });
  it('takes each layer over all frames, or the picture over each tag', () => {
    const byLayer = exportParts({ split: 'layers', frames: 5, layers, tags, slices: [] });
    expect(byLayer.map((p) => [p.layer?.name, p.tag, p.frames])).toEqual([
      ['Body', null, [0, 1, 2, 3, 4]],
      ['Hair', null, [0, 1, 2, 3, 4]],
    ]);
    const byTag = exportParts({ split: 'tags', frames: 5, layers, tags, slices: [] });
    expect(byTag.map((p) => [p.layer, p.tag?.name, p.frames])).toEqual([
      [null, 'idle', [0, 1]],
      [null, 'walk', [2, 3, 4]],
    ]);
  });

  it('takes all frames as one part when there are no tags, and leaves out tags past the last frame', () => {
    expect(exportParts({ split: 'tags', frames: 3, layers, tags: [], slices: [] }).map((p) => [p.tag, p.frames])).toEqual([[null, [0, 1, 2]]]);
    const parts = exportParts({ split: 'tags', frames: 3, layers, tags: [...tags, { name: 'gone', from: 7, to: 9 }], slices: [] });
    expect(parts.map((p) => [p.tag?.name, p.frames])).toEqual([
      ['idle', [0, 1]],
      ['walk', [2]],
    ]);
  });

  it('crosses layers with tags', () => {
    const parts = exportParts({ split: 'layers-tags', frames: 5, layers, tags, slices: [] });
    expect(parts.map((p) => `${p.layer?.name}/${p.tag?.name}:${p.frames.join(',')}`)).toEqual(['Body/idle:0,1', 'Body/walk:2,3,4', 'Hair/idle:0,1', 'Hair/walk:2,3,4']);
  });

  it('cuts slices on the frames they are shown on, and leaves out a slice shown on none', () => {
    const shown = slice('button', [
      { frame: 0, x: 0, y: 0, w: 8, h: 8 },
      { frame: 2, x: 0, y: 0, w: 0, h: 0 },
    ]);
    const hidden = slice('ghost', [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }]);
    const parts = exportParts({ split: 'slices', frames: 4, layers, tags, slices: [shown, hidden] });
    expect(parts.map((p) => [p.slice?.name, p.frames])).toEqual([['button', [0, 1]]]);
  });
});

describe('file names', () => {
  const parts = exportParts({ split: 'layers-tags', frames: 5, layers, tags, slices: [] });

  it('names a PNG for each frame, counting through each part from the first number', () => {
    const r = partFileNames(parts.slice(0, 2), { pattern: '{layer}_{tag}_{frame}', docName: 'hero', perFrame: true, start: 1 });
    expect(r.parts.map((p) => p.files.map((f) => f.name))).toEqual([
      ['Body_idle_1.png', 'Body_idle_2.png'],
      ['Body_walk_1.png', 'Body_walk_2.png', 'Body_walk_3.png'],
    ]);
    expect(r.clashes).toBe(0);
  });

  it('names one sheet per part, without a frame number', () => {
    const r = partFileNames(parts, { pattern: '{layer}_{tag}_{frame}', docName: 'hero', perFrame: false, start: 0 });
    expect(r.parts.map((p) => p.files.map((f) => [f.frame, f.name]))).toEqual([[[null, 'Body_idle.png']], [[null, 'Body_walk.png']], [[null, 'Hair_idle.png']], [[null, 'Hair_walk.png']]]);
  });

  it('tells clashing names apart with -2, -3, whatever their letter case, and counts them', () => {
    const r = partFileNames(parts, { pattern: '{layer}', docName: 'hero', perFrame: false, start: 0 });
    expect(r.parts.map((p) => p.files[0].name)).toEqual(['Body.png', 'Body-2.png', 'Hair.png', 'Hair-2.png']);
    expect(r.parts.map((p) => p.files[0].clash)).toEqual([false, true, false, true]);
    expect(r.clashes).toBe(2);
    const cased = exportParts({ split: 'layers', frames: 1, layers: [{ id: 'a', name: 'Arm' }, { id: 'b', name: 'ARM' }], tags: [], slices: [] });
    expect(partFileNames(cased, { pattern: '{layer}', docName: 'hero', perFrame: false, start: 0 }).parts.map((p) => p.files[0].name)).toEqual(['Arm.png', 'ARM-2.png']);
  });

  it('gives {group} the tag’s tag group, or the layer’s group, and names the data file without the frame', () => {
    const r = partFileNames(parts, { pattern: '{group}_{tag}_{frame}', docName: 'hero', perFrame: true, start: 0 });
    expect(r.parts[0].files[0].name).toBe('down_idle_0.png');
    expect(r.parts[1].files[0].name).toBe('walk_0.png');
    expect(r.parts[0].data).toBe('down_idle.json');
    const grouped = exportParts({ split: 'layers', frames: 1, layers: [{ id: 'a', name: 'Arm', group: 'Body' }], tags: [], slices: [] });
    expect(partFileNames(grouped, { pattern: '{group}-{layer}', docName: 'hero', perFrame: false, start: 0 }).parts[0].files[0].name).toBe('Body-Arm.png');
  });
});

describe('9-slice data', () => {
  const key = { frame: 0, x: 4, y: 4, w: 24, h: 16, center: { x: 6, y: 5, w: 10, h: 4 }, pivot: { x: 12, y: 16 } };

  it('gives the centre, the margins as Godot’s NinePatchRect names them, and the pivot, scaled', () => {
    const data = nineSliceData('button', [{ image: 'button.png', key }], 2)!;
    expect(data).toEqual({
      name: 'button',
      image: 'button.png',
      size: { w: 48, h: 32 },
      center: { x: 12, y: 10, w: 20, h: 8 },
      patch_margin_left: 12,
      patch_margin_top: 10,
      patch_margin_right: 16,
      patch_margin_bottom: 14,
      pivot: { x: 24, y: 32 },
    });
  });

  it('lists each picture when there are several, with its place on a sheet', () => {
    const data = nineSliceData('button', [{ image: 'b.png', region: { x: 0, y: 0, w: 24, h: 16 }, key }, { image: 'b.png', region: { x: 24, y: 0, w: 24, h: 16 }, key: { ...key, frame: 1 } }], 1)!;
    const frames = data.frames as Record<string, unknown>[];
    expect(frames).toHaveLength(2);
    expect(frames[1].region_rect).toEqual({ x: 24, y: 0, w: 24, h: 16 });
    expect(data.region_rect).toEqual({ x: 0, y: 0, w: 24, h: 16 });
    expect(data.patch_margin_right).toBe(8);
  });

  it('is left out for a slice with no 9-slice centre', () => {
    expect(nineSliceData('box', [{ image: 'box.png', key: { frame: 0, x: 0, y: 0, w: 8, h: 8 } }], 1)).toBeNull();
  });
});

describe('sprite sheets split by tag group', () => {
  const sheetTags: SheetTag[] = [
    { name: 'idle-down', from: 0, to: 1, direction: 'forward', group: 'down' },
    { name: 'idle-up', from: 2, to: 3, direction: 'forward', group: 'up' },
    { name: 'walk-down', from: 4, to: 5, direction: 'forward', group: 'down' },
    { name: 'blink', from: 6, to: 6, direction: 'forward' },
  ];
  const all = [0, 1, 2, 3, 4, 5, 6, 7];

  it('makes a sheet per group with its tags, and one for the frames in no group', () => {
    const parts = splitByGroup(all, sheetTags, ['down', 'up'], 'hero');
    expect(parts.map((p) => [p.name, p.group, p.indices, p.tags.map((t) => t.name)])).toEqual([
      ['hero-down', 'down', [0, 1, 4, 5], ['idle-down', 'walk-down']],
      ['hero-up', 'up', [2, 3], ['idle-up']],
      ['hero', '', [6, 7], ['blink']],
    ]);
  });

  it('leaves out a group with no frames on the sheet, and a last sheet with nothing on it', () => {
    const parts = splitByGroup([0, 1, 4, 5], sheetTags, ['down', 'up'], 'hero');
    expect(parts.map((p) => p.name)).toEqual(['hero-down']);
  });

  it('gives frames of a tag in no group that overlaps a group to the last sheet too', () => {
    const parts = splitByGroup([0, 1, 2], [...sheetTags.slice(0, 2), { name: 'all', from: 0, to: 2, direction: 'forward' }], ['down', 'up'], 'hero');
    expect(parts.map((p) => [p.name, p.indices])).toEqual([
      ['hero-down', [0, 1]],
      ['hero-up', [2]],
      ['hero', [0, 1, 2]],
    ]);
  });

  it('makes file names safe and unique', () => {
    const odd: SheetTag[] = [
      { name: 'a', from: 0, to: 0, direction: 'forward', group: 'up left' },
      { name: 'b', from: 1, to: 1, direction: 'forward', group: 'up_left' },
    ];
    expect(splitByGroup([0, 1], odd, ['up left', 'up_left'], 'my hero').map((p) => p.name)).toEqual(['my_hero-up_left', 'my_hero-up_left-2']);
  });

  it('numbers each sheet’s tags on that sheet, and names their group in the JSON', () => {
    const part = splitByGroup(all, sheetTags, ['down', 'up'], 'hero')[0];
    const plan = layoutSheet(part.indices, 8, 8, { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1 });
    const json = sheetData(plan, { image: 'hero-down.png', format: 'hash', frameW: 8, frameH: 8, scale: 1, durations: all.map(() => 100), tags: part.tags, appVersion: '0.8.0' });
    const meta = json.meta as { frameTags: { name: string; from: number; to: number; group?: string }[] };
    expect(meta.frameTags.map((t) => [t.name, t.from, t.to, t.group])).toEqual([
      ['idle-down', 0, 1, 'down'],
      ['walk-down', 2, 3, 'down'],
    ]);
    const plain = sheetData(plan, { image: 'x.png', format: 'hash', frameW: 8, frameH: 8, scale: 1, durations: [], tags: [{ name: 't', from: 0, to: 0, direction: 'forward' }], appVersion: '' });
    expect('group' in (plain.meta as { frameTags: object[] }).frameTags[0]).toBe(false);
  });
});
