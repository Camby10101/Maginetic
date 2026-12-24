import { describe, expect, it } from 'vitest';
import { BLOB, CORNER, TERRAIN_SHEETS, tilesetColumns, type TerrainKind, type TerrainSet } from '../../src/core/terrain';
import { godotTileSet, tiledTileset } from '../../src/io/gamedata';
import { godotTerrain, tiledWangSet } from '../../src/io/terrainexport';

const { N, NE, E, S, SE, W } = BLOB;

/** A terrain whose tile n is cell n − 1 of the kind's sample sheet. */
function sheetTerrain(kind: TerrainKind, withGround = true): TerrainSet {
  const masks = TERRAIN_SHEETS[kind].masks.filter((m) => m >= 0 && (withGround || kind === 'blob' || m > 0));
  return { name: 'Grass', color: '#469632', kind, tiles: new Map(masks.map((m, i) => [i + 1, m])) };
}

describe('Godot 4 TileSet', () => {
  it('writes an atlas source, a terrain set and each tile’s peering bits', () => {
    const terrain: TerrainSet = {
      name: 'Grass "tall"',
      color: '#469632',
      kind: 'blob',
      tiles: new Map([
        [1, 0],
        [2, N | E | NE],
        [4, 255],
      ]),
    };
    expect(godotTileSet({ image: 'grass-tiles.png', tileW: 16, tileH: 8, columns: 2, count: 4, terrain: godotTerrain(terrain) })).toBe(
      [
        '[gd_resource type="TileSet" load_steps=3 format=3]',
        '',
        '[ext_resource type="Texture2D" path="grass-tiles.png" id="1_tiles"]',
        '',
        '[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_tiles"]',
        'texture = ExtResource("1_tiles")',
        'texture_region_size = Vector2i(16, 8)',
        '0:0/0 = 0',
        '0:0/0/terrain_set = 0',
        '0:0/0/terrain = 0',
        '1:0/0 = 0',
        '1:0/0/terrain_set = 0',
        '1:0/0/terrain = 0',
        '1:0/0/terrains_peering_bit/right_side = 0',
        '1:0/0/terrains_peering_bit/top_side = 0',
        '1:0/0/terrains_peering_bit/top_right_corner = 0',
        '0:1/0 = 0',
        '1:1/0 = 0',
        '1:1/0/terrain_set = 0',
        '1:1/0/terrain = 0',
        '1:1/0/terrains_peering_bit/right_side = 0',
        '1:1/0/terrains_peering_bit/bottom_right_corner = 0',
        '1:1/0/terrains_peering_bit/bottom_side = 0',
        '1:1/0/terrains_peering_bit/bottom_left_corner = 0',
        '1:1/0/terrains_peering_bit/left_side = 0',
        '1:1/0/terrains_peering_bit/top_left_corner = 0',
        '1:1/0/terrains_peering_bit/top_side = 0',
        '1:1/0/terrains_peering_bit/top_right_corner = 0',
        '',
        '[resource]',
        'tile_size = Vector2i(16, 8)',
        'terrain_set_0/mode = 0',
        'terrain_set_0/terrain_0/name = "Grass \\"tall\\""',
        'terrain_set_0/terrain_0/color = Color(0.2745, 0.5882, 0.1961, 1)',
        'sources/0 = SubResource("TileSetAtlasSource_tiles")',
        '',
      ].join('\n'),
    );
  });

  it('writes just the tiles when there is no terrain', () => {
    const text = godotTileSet({ image: 'a.png', tileW: 8, tileH: 8, columns: 3, count: 4 });
    expect(text).toContain('2:0/0 = 0\n0:1/0 = 0\n\n[resource]');
    expect(text).not.toContain('terrain');
  });

  it('puts every tile of a blob set in the terrain, with Match Corners and Sides', () => {
    const g = godotTerrain(sheetTerrain('blob'));
    expect(g.mode).toBe(0);
    expect(g.tiles).toHaveLength(47);
    // tile 1 of the sample sheet joins only below
    expect(g.tiles[0]).toEqual({ index: 0, bits: ['bottom_side'] });
    // the lone tile is the terrain with no peering bits
    expect(g.tiles.find((t) => t.index === TERRAIN_SHEETS.blob.masks.indexOf(0))!.bits).toEqual([]);
  });

  it('leaves the ground tile out of a corner set, with Match Corners', () => {
    const g = godotTerrain(sheetTerrain('corner'));
    expect(g.mode).toBe(1);
    expect(g.tiles).toHaveLength(15);
    expect(g.tiles.map((t) => t.index)).not.toContain(15);
    // tile 1 has its two bottom corners in the terrain (SE | SW)
    expect(g.tiles[0]).toEqual({ index: 0, bits: ['bottom_right_corner', 'bottom_left_corner'] });
    expect(godotTerrain(sheetTerrain('corner', false)).tiles).toHaveLength(15);
  });
});

describe('Tiled Wang sets', () => {
  it('writes a mixed set for a blob terrain, every tile but the lone one', () => {
    const w = tiledWangSet(sheetTerrain('blob'));
    expect(w.type).toBe('mixed');
    expect(w.tiles).toHaveLength(46);
    expect(w.tiles.map((t) => t.id)).not.toContain(TERRAIN_SHEETS.blob.masks.indexOf(0));
    const full = TERRAIN_SHEETS.blob.masks.indexOf(255);
    expect(w.tile).toBe(full);
    expect(w.colors).toEqual([{ name: 'Grass', color: '#469632', tile: full }]);
    // tile 0 of the sheet joins below; tile 2 (mask 84) joins right, below and left
    expect(w.tiles[0]).toEqual({ id: 0, wangid: [0, 0, 0, 0, 1, 0, 0, 0] });
    expect(TERRAIN_SHEETS.blob.masks[2]).toBe(E | S | W);
    expect(w.tiles[2]).toEqual({ id: 2, wangid: [0, 0, 1, 0, 1, 0, 1, 0] });
    expect(TERRAIN_SHEETS.blob.masks[9]).toBe(E | SE | S);
    expect(w.tiles.find((t) => t.id === 9)!.wangid).toEqual([0, 0, 1, 1, 1, 0, 0, 0]);
  });

  it('writes a corner set for a corner terrain, every tile but the ground', () => {
    const w = tiledWangSet(sheetTerrain('corner'));
    expect(w.type).toBe('corner');
    expect(w.tiles).toHaveLength(15);
    expect(TERRAIN_SHEETS.corner.masks[1]).toBe(CORNER.NE | CORNER.SE | CORNER.SW);
    expect(w.tiles[1]).toEqual({ id: 1, wangid: [0, 1, 0, 1, 0, 1, 0, 0] });
    expect(w.tile).toBe(TERRAIN_SHEETS.corner.masks.indexOf(15));
  });

  it('writes Wang sets into the tileset as Tiled does', () => {
    const text = tiledTileset({
      name: 'grass',
      image: 'grass-tiles.png',
      imageW: 32,
      imageH: 16,
      tileW: 16,
      tileH: 16,
      count: 2,
      columns: 2,
      wangsets: [
        {
          name: 'Grass & co',
          type: 'corner',
          tile: 1,
          colors: [{ name: 'Grass', color: '#469632', tile: 1 }],
          tiles: [
            { id: 1, wangid: [0, 1, 0, 1, 0, 1, 0, 1] },
            { id: 0, wangid: [0, 0, 0, 1, 0, 1, 0, 0] },
          ],
        },
      ],
    });
    expect(text).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<tileset version="1.10" tiledversion="1.10.2" name="grass" tilewidth="16" tileheight="16" tilecount="2" columns="2">',
        ' <image source="grass-tiles.png" width="32" height="16"/>',
        ' <wangsets>',
        '  <wangset name="Grass &amp; co" type="corner" tile="1">',
        '   <wangcolor name="Grass" color="#469632" tile="1" probability="1"/>',
        '   <wangtile tileid="0" wangid="0,0,0,1,0,1,0,0"/>',
        '   <wangtile tileid="1" wangid="0,1,0,1,0,1,0,1"/>',
        '  </wangset>',
        ' </wangsets>',
        '</tileset>',
        '',
      ].join('\n'),
    );
    // no Wang sets: the tileset as before
    expect(tiledTileset({ name: 'g', image: 'g.png', imageW: 16, imageH: 16, tileW: 16, tileH: 16, count: 1, columns: 1, wangsets: [] })).not.toContain('wang');
  });

  it('lays a terrain’s tileset out as its sample sheet', () => {
    expect(tilesetColumns(sheetTerrain('blob'))).toBe(8);
    expect(tilesetColumns(sheetTerrain('corner'))).toBe(4);
    expect(tilesetColumns(null)).toBe(0);
  });
});
