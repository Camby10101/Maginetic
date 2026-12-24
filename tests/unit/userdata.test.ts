import { describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import { duplicateLayer, GroupLayer, RasterLayer } from '../../src/core/layer';
import { slicesJSON, validSlices, type Slice } from '../../src/core/slices';
import { cleanUserData, sameUserData, userColorBytes, userColorJSON, userColorOf, userDataJSON, userDataTip } from '../../src/core/userdata';
import { exportAseprite, importAseprite } from '../../src/io/asedoc';
import { readAseprite, writeAseprite } from '../../src/io/aseprite';
import { layoutSheet, sheetData } from '../../src/io/spritesheet';
import { standInCanvas } from './standin';

/** A document 4 × 1 px with one layer and n frames, on the first frame. */
function animDoc(n: number) {
  const doc = new Doc('Test', 4, 1);
  const l = new RasterLayer('Art', 4, 1);
  doc.layers.push(l);
  doc.activeId = l.id;
  doc.initFrames([...Array(n).keys()].map((i) => ({ id: `F${i}`, duration: 100 })), 0, []);
  return { doc, l };
}

describe('user data values', () => {
  it('treats empty user data as none and keeps text and a color', () => {
    expect(cleanUserData(undefined)).toBeUndefined();
    expect(cleanUserData({ text: '' })).toBeUndefined();
    expect(cleanUserData({ color: 'red' })).toBeUndefined();
    expect(cleanUserData({ text: 'a\nb', color: '#AABBCC' })).toEqual({ text: 'a\nb', color: '#aabbcc' });
    expect(sameUserData(undefined, { text: '' })).toBe(true);
    expect(sameUserData({ text: 'x' }, { text: 'y' })).toBe(false);
  });

  it('turns colors into RGBA bytes and back, and into sprite sheet data', () => {
    expect(userColorBytes('#102030')).toEqual([16, 32, 48, 255]);
    expect(userColorBytes('#10203080')).toEqual([16, 32, 48, 128]);
    expect(userColorOf(16, 32, 48, 255)).toBe('#102030');
    expect(userColorOf(16, 32, 48, 128)).toBe('#10203080');
    expect(userColorJSON('#102030')).toBe('#102030ff');
    expect(userDataJSON({ text: 'hi', color: '#102030' })).toEqual({ color: '#102030ff', data: 'hi' });
    expect(userDataJSON(undefined)).toEqual({});
    expect(userDataTip({ text: 'boss  fight', color: '#ff0000' })).toBe('User data: "boss fight", color #ff0000');
    expect(userDataTip(null)).toBe('');
  });
});

describe('user data in a document', () => {
  standInCanvas();

  it('changes a layer\'s user data as one undo step, and duplicates keep it', () => {
    const { doc, l } = animDoc(1);
    doc.updateProps(l, { data: { text: 'enemy', color: '#ff0000' } }, 'Layer Properties');
    expect(l.data).toEqual({ text: 'enemy', color: '#ff0000' });
    expect(duplicateLayer(l).data).toEqual({ text: 'enemy', color: '#ff0000' });
    doc.history.undo();
    expect(l.data).toBeNull();
    doc.history.redo();
    expect(l.data?.text).toBe('enemy');
  });

  it('keeps cel user data per frame, undoably, with the opacity and z-index in the same step', () => {
    const { doc, l } = animDoc(3);
    expect(doc.setCelProperties(l, [1, 2], { opacity: 0.5, z: 2, data: { text: 'hit' } })).toBe(true);
    expect(doc.celDataAt(l, 0)).toBeUndefined();
    expect(doc.celDataAt(l, 1)).toEqual({ text: 'hit' });
    expect(doc.celZAt(l, 2)).toBe(2);
    expect(doc.celOpacityAt(l, 1)).toBe(0.5);
    doc.history.undo();
    expect(doc.celDataAt(l, 1)).toBeUndefined();
    expect(doc.celZAt(l, 2)).toBe(0);
    expect(doc.celOpacityAt(l, 1)).toBe(1);
    // nothing to change: no step
    expect(doc.setCelProperties(l, [0], { z: 0, data: null })).toBe(false);
  });

  it('keeps tag user data through Tag Properties and undo', () => {
    const { doc } = animDoc(2);
    const t = doc.addTag(0, 1, 'walk', { data: { text: 'loop me' } });
    expect(doc.tags[0].data).toEqual({ text: 'loop me' });
    doc.updateTag(t.id, { data: undefined });
    expect('data' in doc.tags[0]).toBe(false);
    doc.history.undo();
    expect(doc.tags[0].data).toEqual({ text: 'loop me' });
  });

  it('reads slice user data and writes it to sprite sheet data as Aseprite does', () => {
    const [s] = validSlices([{ name: 'hit', color: '#ff0000', keys: [{ frame: 0, x: 0, y: 0, w: 2, h: 2 }], data: { text: 'damage 3', color: '#00ff00' } }]);
    expect(s.data).toEqual({ text: 'damage 3', color: '#00ff00' });
    expect(slicesJSON([s])[0]).toMatchObject({ name: 'hit', color: '#00ff00ff', data: 'damage 3' });
    const plain: Slice = { ...s, data: undefined };
    expect(slicesJSON([plain])[0]).not.toHaveProperty('data');
  });

  it('puts tag user data in frameTags: color and data, only when set', () => {
    const tags = [
      { name: 'walk', from: 0, to: 1, direction: 'forward' as const, color: '#ff0000', data: { text: 'feet', color: '#0000ff' } },
      { name: 'idle', from: 2, to: 2, direction: 'forward' as const, color: '#00ff00' },
    ];
    const plan = layoutSheet([0, 1, 2], 4, 4, { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1 }, tags);
    const json = sheetData(plan, { image: 'a.png', format: 'array', frameW: 4, frameH: 4, scale: 1, durations: [100, 100, 100], tags, appVersion: '0.8.0' });
    const ft = (json.meta as { frameTags: Record<string, unknown>[] }).frameTags;
    expect(ft[0]).toMatchObject({ name: 'walk', color: '#0000ffff', data: 'feet' });
    expect(ft[1]).toMatchObject({ name: 'idle', color: '#00ff00ff' });
    expect(ft[1]).not.toHaveProperty('data');
  });
});

describe('user data in Aseprite files', () => {
  standInCanvas();

  it('reads and writes user data chunks after layers, cels, tags and slices', () => {
    const bytes = writeAseprite({
      width: 2,
      height: 2,
      frames: [{ duration: 100 }],
      layers: [
        { name: 'G', visible: true, opacity: 255, blend: 0, group: true, data: { text: 'group note' } },
        { name: 'A', visible: true, opacity: 255, blend: 0, childLevel: 1, data: { text: 'layer note', color: '#11223344' } },
      ],
      cels: [{ layer: 1, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]), z: -3, data: { color: '#ff8000' } }],
      tags: [{ name: 'walk', from: 0, to: 0, direction: 'forward', color: '#ff0000', text: 'tag note' }],
      slices: [{ name: 'box', color: '#00ff00', keys: [{ frame: 0, x: 0, y: 0, w: 1, h: 1 }], data: { text: 'slice note' } }],
    });
    const file = readAseprite(bytes);
    expect(file.layers[0].data).toEqual({ text: 'group note' });
    expect(file.layers[1].data).toEqual({ text: 'layer note', color: '#11223344' });
    expect(file.cels[0].data).toEqual({ color: '#ff8000' });
    expect(file.cels[0].z).toBe(-3);
    expect(file.tags[0]).toMatchObject({ color: '#ff0000', data: { text: 'tag note' } });
    expect(file.slices[0]).toMatchObject({ color: '#00ff00', data: { text: 'slice note' } });
    expect(file.warnings).toEqual([]);
  });

  it('round-trips a document\'s user data and z-indexes through an Aseprite file', () => {
    const { doc, l } = animDoc(2);
    l.ctx.fillStyle = '#ff0000';
    l.ctx.fillRect(0, 0, 1, 1);
    doc.stash();
    doc.withFrame(1, () => {
      l.ctx.fillStyle = '#00ff00';
      // (the frame starts with an empty 1 × 1 cel at the origin)
      l.ctx.fillRect(0, 0, 1, 1);
    });
    const g = new GroupLayer('Group');
    doc.layers.push(g);
    l.parent = g;
    l.data = { text: 'hero', color: '#123456' };
    g.data = { text: 'all of it' };
    doc.setCelProperties(l, [1], { z: 1, data: { text: 'frame two' } });
    doc.tags = [{ id: 'T1', name: 'walk', from: 0, to: 1, color: '#ff0000', dir: 'forward', data: { text: 'steps' } }];
    const back = importAseprite(exportAseprite(doc, { palette: [] }).bytes, 'back').doc;
    const bl = back.layers.find((x) => x.name === 'Art') as RasterLayer;
    const bg = back.layers.find((x) => x.name === 'Group')!;
    expect(bl.data).toEqual({ text: 'hero', color: '#123456' });
    expect(bg.data).toEqual({ text: 'all of it' });
    expect(back.celZAt(bl, 1)).toBe(1);
    expect(back.celZAt(bl, 0)).toBe(0);
    expect(back.celDataAt(bl, 1)).toEqual({ text: 'frame two' });
    expect(back.tags[0].data).toEqual({ text: 'steps' });
  });

  it('still opens files with no user data or z-index', () => {
    const bytes = writeAseprite({
      width: 1,
      height: 1,
      frames: [{ duration: 100 }],
      layers: [{ name: 'A', visible: true, opacity: 255, blend: 0 }],
      cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([1, 2, 3, 255]) }],
      tags: [],
    });
    const file = readAseprite(bytes);
    expect(file.layers[0].data).toBeUndefined();
    expect(file.cels[0].z).toBeUndefined();
    expect(file.cels[0].data).toBeUndefined();
  });
});
