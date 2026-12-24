import { describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import { convertToIndexed, recolorDocument } from '../../src/core/docpalette';
import { RasterLayer } from '../../src/core/layer';
import { standInCanvas } from './standin';

/** A document with a terrain tilemap layer whose terrain is shown in #123456. */
function terrainDoc() {
  const doc = new Doc('Test', 4, 4);
  const l = new RasterLayer('Terrain', 4, 4);
  l.tilemap = {
    tileW: 2,
    tileH: 2,
    mode: 'manual',
    ox: 0,
    oy: 0,
    tiles: [],
    maps: new Map(),
    terrain: { name: 'Grass', color: '#123456', kind: 'blob', tiles: new Map() },
  };
  doc.layers.push(l);
  doc.activeId = l.id;
  return { doc, l };
}

describe("a terrain's colour", () => {
  standInCanvas();

  it('goes to the palette with Indexed Color, and comes back with undo', () => {
    const { doc, l } = terrainDoc();
    convertToIndexed(doc, ['#000000', '#ffffff', '#103050']);
    expect(l.tilemap?.terrain?.color).toBe('#103050');
    doc.history.undo();
    expect(l.tilemap?.terrain?.color).toBe('#123456');
  });

  it('follows a recoloured swatch', () => {
    const { doc, l } = terrainDoc();
    recolorDocument(doc, new Map([[0x123456, 0xff0000]]), 'Edit Swatch Color');
    expect(l.tilemap?.terrain?.color).toBe('#ff0000');
    doc.history.undo();
    expect(l.tilemap?.terrain?.color).toBe('#123456');
  });
});
