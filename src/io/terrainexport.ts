// A tilemap layer's terrain for game engines: a Godot terrain set and a Tiled Wang set (gamedata.ts
// writes the files). Tile n of the tilemap is tile n − 1 of the exported tileset image.
import { godotPeeringBits, godotTerrainMode, terrainIconTile, tiledWangId, tiledWangType, type TerrainSet } from '../core/terrain';
import type { GodotTerrain, TiledWangSet } from './gamedata';

const inOrder = (t: TerrainSet) => [...t.tiles].sort((p, q) => p[0] - q[0]);

/**
 * The terrain as Godot's terrain 0 in terrain set 0. Every tile of a blob set is in it (the lone one
 * with no peering bits, just the terrain in its middle). A corner set's ground tile, with none of
 * the terrain's corners, stays out: to Godot that is no terrain, the empty cell's pattern.
 */
export function godotTerrain(t: TerrainSet): GodotTerrain {
  return {
    name: t.name,
    color: t.color,
    mode: godotTerrainMode(t.kind),
    tiles: inOrder(t)
      .filter(([, m]) => t.kind === 'blob' || m !== 0)
      .map(([n, m]) => ({ index: n - 1, bits: godotPeeringBits(t.kind, m) })),
  };
}

/**
 * The terrain as a Tiled Wang set of one colour. Tiled marks only a tile's sides and corners, so a
 * tile with none of them the terrain (the lone blob tile, a corner set's ground) can't be in it.
 */
export function tiledWangSet(t: TerrainSet): TiledWangSet {
  const icon = terrainIconTile(t) - 1;
  return {
    name: t.name,
    type: tiledWangType(t.kind),
    tile: icon,
    colors: [{ name: t.name, color: t.color, tile: icon }],
    tiles: inOrder(t)
      .map(([n, m]) => ({ id: n - 1, wangid: tiledWangId(t.kind, m) }))
      .filter((x) => x.wangid.some((v) => v)),
  };
}
