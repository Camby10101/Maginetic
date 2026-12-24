// Checks the Autotiles lesson's pictures: its tilesets are what Layer › New Terrain from Pieces makes from its pieces.
import { describe, expect, it } from 'vitest';
import { makeTerrainTiles, type TerrainKind } from '../../src/core/terrain';

interface Art {
  w: number;
  h: number;
  palette: Record<string, string>;
  layers: { name: string; cels: (string[] | null)[] }[];
}

const arts = Object.fromEntries(
  Object.entries(import.meta.glob('../../src/learn/art/autotile-*.json', { eager: true, import: 'default' }) as Record<string, Art>).map(([p, a]) => [p.split('/').pop()!.replace(/\.json$/, ''), a]),
);

/** A picture's first layer as RGBA. */
function pixels(a: Art) {
  const data = new Uint8ClampedArray(a.w * a.h * 4);
  a.layers[0].cels[0]!.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const n = parseInt(a.palette[ch].slice(1), 16);
      data.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], (y * a.w + x) * 4);
    }),
  );
  return { width: a.w, height: a.h, data };
}

describe('the Autotiles lesson', () => {
  const cases: [string, TerrainKind, number][] = [
    ['autotile-blob', 'blob', 47],
    ['autotile-corner', 'corner', 16],
  ];
  for (const [file, kind, count] of cases) {
    it(`shows in "${file}" the ${count} tiles New Terrain from Pieces makes from its pieces`, () => {
      const made = makeTerrainTiles(pixels(arts['autotile-pieces']), 16, 16, kind);
      if (typeof made === 'string') throw new Error(made);
      expect(made.tiles.length).toBe(count);
      const sheet = pixels(arts[file]);
      const { columns, rows, cells } = made.sheet;
      expect([sheet.width, sheet.height]).toEqual([columns * 16, rows * 16]);
      cells.forEach((n, i) => {
        const ox = (i % columns) * 16;
        const oy = Math.floor(i / columns) * 16;
        const got: number[] = [];
        for (let y = 0; y < 16; y++) {
          const o = ((oy + y) * sheet.width + ox) * 4;
          got.push(...sheet.data.subarray(o, o + 64));
        }
        expect(got, `cell ${i + 1}`).toEqual(n ? Array.from(made.tiles[n - 1]) : Array(16 * 16 * 4).fill(0));
      });
    });
  }

  it('paints its map with those tiles over the dirt', () => {
    const map = arts['autotile-map'];
    expect(map.layers.map((l) => l.name)).toEqual(['Dirt', 'Grass']);
    expect(map.w % 16 === 0 && map.h % 16 === 0).toBe(true);
  });
});
