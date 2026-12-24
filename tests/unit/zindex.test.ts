import { describe, expect, it } from 'vitest';
import { linkCels } from '../../src/core/cellinks';
import { Doc } from '../../src/core/doc';
import { GroupLayer, RasterLayer, type Layer } from '../../src/core/layer';
import { cleanZ, zBadge, zOrder } from '../../src/core/zindex';
import { standInCanvas } from './standin';

/** Stand-in layers named a, b, c… with the given z-indexes, bottom to top; `clip` names the clipped ones. */
function list(zs: number[], clip = ''): { layers: RasterLayer[]; z: (l: Layer) => number } {
  const layers = zs.map((_, i) => {
    const l = new RasterLayer(String.fromCharCode(97 + i), 1, 1);
    l.clip = clip.includes(l.name);
    return l;
  });
  const z = (l: Layer) => zs[layers.indexOf(l as RasterLayer)] ?? 0;
  return { layers, z };
}
const names = (ls: readonly Layer[]) => ls.map((l) => l.name).join('');

describe('cel z-index order', () => {
  standInCanvas();

  it('keeps the list as it is when no z-index is set', () => {
    const { layers, z } = list([0, 0, 0]);
    expect(zOrder(layers, z)).toBe(layers);
  });

  it('orders by position plus z-index, a tie going to the higher z-index', () => {
    // a moves up one: it ties with b (1 + 0) and, having the higher z-index, draws over it
    const up1 = list([1, 0, 0]);
    expect(names(zOrder(up1.layers, up1.z))).toBe('bac');
    const up2 = list([2, 0, 0]);
    expect(names(zOrder(up2.layers, up2.z))).toBe('bca');
    const down = list([0, 0, -1]);
    expect(names(zOrder(down.layers, down.z))).toBe('acb');
    const far = list([0, 0, -99]);
    expect(names(zOrder(far.layers, far.z))).toBe('cab');
  });

  it('ignores the z-index of clipped layers and of a base with layers clipped onto it, which move as one', () => {
    // b is a base with c clipped onto it: their z-indexes do nothing, and a jumps over both
    const one = list([2, 5, -5, 0], 'c');
    expect(names(zOrder(one.layers, one.z))).toBe('bcad');
    const kept = list([0, 3, 0], 'c');
    expect(zOrder(kept.layers, kept.z)).toBe(kept.layers);
  });

  it('cleans z-index values and shows badges', () => {
    expect(cleanZ(2.4)).toBe(2);
    expect(cleanZ(500)).toBe(99);
    expect(cleanZ(-500)).toBe(-99);
    expect(cleanZ('x')).toBe(0);
    expect(zBadge(2)).toBe('↑2');
    expect(zBadge(-1)).toBe('↓1');
    expect(zBadge(0)).toBe('');
  });
});

describe('cel z-index in a document', () => {
  standInCanvas();

  /** Two layers in a 1 × 1 document with two frames: Bottom red, Top blue. */
  function doc2() {
    const doc = new Doc('Z', 1, 1);
    const bottom = new RasterLayer('Bottom', 1, 1);
    const top = new RasterLayer('Top', 1, 1);
    doc.layers.push(bottom, top);
    doc.activeId = top.id;
    doc.initFrames([{ id: 'F0', duration: 100 }, { id: 'F1', duration: 100 }], 0, []);
    return { doc, bottom, top };
  }

  it('is per frame, one undo step, and copied by New Frame', () => {
    const { doc, bottom } = doc2();
    expect(doc.setCelProperties(bottom, [1], { z: 1 })).toBe(true);
    expect(doc.celZAt(bottom, 0)).toBe(0);
    expect(doc.celZAt(bottom, 1)).toBe(1);
    doc.history.undo();
    expect(doc.celZAt(bottom, 1)).toBe(0);
    doc.history.redo();
    doc.gotoFrame(1);
    doc.addFrame(true);
    expect(doc.celZAt(bottom, 2)).toBe(1);
    expect(doc.setCelProperties(bottom, [0], { z: 500 })).toBe(true);
    expect(doc.celZAt(bottom, 0)).toBe(99);
  });

  it('is kept by each frame of linked cels on its own, as in Aseprite', () => {
    const { doc, bottom } = doc2();
    bottom.ctx.fillStyle = '#ff0000';
    bottom.ctx.fillRect(0, 0, 1, 1);
    doc.stash();
    linkCels(doc, bottom, [0, 1]);
    doc.setCelProperties(bottom, [1], { z: 1 });
    expect(doc.celZAt(bottom, 0)).toBe(0);
    expect(doc.celZAt(bottom, 1)).toBe(1);
  });

  it('only moves layers among those in the same group', () => {
    const { doc, bottom, top } = doc2();
    const g = new GroupLayer('G');
    // Bottom stays at the top level, Top goes in the group (above it in the list)
    doc.layers = [bottom, top, g];
    top.parent = g;
    doc.setCelProperties(bottom, [0], { z: 5 });
    const zOf = (l: Layer) => (l instanceof RasterLayer ? (l.celZ.get('F0') ?? 0) : 0);
    // among the top level, Bottom moves over the group
    expect(names(zOrder([bottom, g], zOf))).toBe('GBottom');
  });
});
