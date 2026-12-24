import { describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import { GroupLayer, RasterLayer } from '../../src/core/layer';
import { exportAseprite } from '../../src/io/asedoc';
import { readAseprite } from '../../src/io/aseprite';
import { standInCanvas } from './standin';

/** A 4 × 1 px document with a group at half opacity holding A (red at xs[0]) under B (blue at xs[1]). */
function fadedGroup(xs: [number[], number[]]) {
  const doc = new Doc('Test', 4, 1);
  const g = new GroupLayer('G');
  g.opacity = 0.5;
  const [a, b] = (['A', 'B'] as const).map((name, i) => {
    const l = new RasterLayer(name, 4, 1);
    l.parent = g;
    l.ctx.fillStyle = i ? '#0000ff' : '#ff0000';
    for (const x of xs[i]) l.ctx.fillRect(x, 0, 1, 1);
    return l;
  });
  doc.layers.push(a, b, g);
  doc.activeId = a.id;
  return doc;
}

describe('a faded pass-through group in an Aseprite file', () => {
  standInCanvas();

  it('gives its layers its opacity when they do not overlap', () => {
    const { bytes, warnings } = exportAseprite(fadedGroup([[0], [2]]), { palette: [] });
    const ase = readAseprite(bytes);
    expect(ase.layers.map((l) => [l.name, l.type, l.opacity])).toEqual([
      ['G', 1, 255],
      ['A', 0, 128],
      ['B', 0, 128],
    ]);
    expect(warnings.join(' ')).toMatch(/Group opacity went into the layers inside/);
  });

  it('is saved as one layer at its opacity where its layers overlap, so they blend once', () => {
    const { bytes, warnings } = exportAseprite(fadedGroup([[0, 1], [1, 2]]), { palette: [] });
    const ase = readAseprite(bytes);
    expect(ase.layers.map((l) => [l.name, l.type, l.opacity])).toEqual([['G', 0, 128]]);
    expect(warnings.join(' ')).toMatch(/"G" was saved as one layer/);
    expect(warnings.join(' ')).not.toMatch(/Group opacity went into the layers inside/);
    const cel = ase.cels.find((c) => c.layer === 0)!;
    const px = (x: number) => [...cel.rgba.subarray((x - cel.x) * 4, (x - cel.x) * 4 + 4)];
    expect([cel.x, cel.width]).toEqual([0, 3]);
    expect([px(0), px(1), px(2)]).toEqual([
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [0, 0, 255, 255],
    ]);
  });
});
