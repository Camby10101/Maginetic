// Terrains for tilemap layers: tiles that join up, made from a few hand-drawn pieces, and the rules
// that say which tile goes where. A blob set has 47 tiles matched on their sides and corners; a
// corner set has 16 matched on their corners only. The rules ride along with the tilemap
// (Tilemap.terrain), are kept in .mgn files, and go out as a Godot 4 terrain set and a Tiled Wang
// set. No DOM here, so the logic runs, and is tested, on plain RGBA arrays.

import { cellKey, TILE_FLIP_X, TILE_FLIP_Y, TILE_INDEX, type Pixels } from './tilemap';

/** blob: tiles matched on their sides and corners (47 of them). corner: matched on their corners only (16). */
export type TerrainKind = 'blob' | 'corner';

/** A tilemap layer's terrain: which of its tiles join up, and how. Never changed in place. */
export interface TerrainSet {
  /** The terrain's name, as Godot's terrain and Tiled's Wang colour get it. */
  readonly name: string;
  /** '#rrggbb': the colour the terrain is shown in by Godot's and Tiled's editors. */
  readonly color: string;
  readonly kind: TerrainKind;
  /** The terrain's tiles: tile number → mask (BLOB bits for a blob set, CORNER bits for a corner set). */
  readonly tiles: ReadonlyMap<number, number>;
}

/**
 * Blob mask bits: the neighbours that are the terrain too. A corner neighbour counts only when the
 * two side neighbours next to it do, which leaves 47 masks out of 256.
 */
export const BLOB = { N: 1, NE: 2, E: 4, SE: 8, S: 16, SW: 32, W: 64, NW: 128 } as const;

/** Corner mask bits: the corners of a tile that are the terrain. */
export const CORNER = { NE: 1, SE: 2, SW: 4, NW: 8 } as const;

/** The eight neighbours of a cell, as [dx, dy, blob bit]. */
const AROUND: readonly (readonly [number, number, number])[] = [
  [0, -1, BLOB.N],
  [1, -1, BLOB.NE],
  [1, 0, BLOB.E],
  [1, 1, BLOB.SE],
  [0, 1, BLOB.S],
  [-1, 1, BLOB.SW],
  [-1, 0, BLOB.W],
  [-1, -1, BLOB.NW],
];

/** A blob mask with the corners that don't count taken out. */
export function tidyBlob(m: number): number {
  const { N, NE, E, SE, S, SW, W, NW } = BLOB;
  let out = m & (N | E | S | W);
  if (m & NE && m & N && m & E) out |= NE;
  if (m & SE && m & S && m & E) out |= SE;
  if (m & SW && m & S && m & W) out |= SW;
  if (m & NW && m & N && m & W) out |= NW;
  return out;
}

/** The 47 blob masks, smallest first. */
export const BLOB_MASKS: readonly number[] = [...new Set(Array.from({ length: 256 }, (_, m) => tidyBlob(m)))].sort((a, b) => a - b);

/** The 16 corner masks. */
export const CORNER_MASKS: readonly number[] = Array.from({ length: 16 }, (_, m) => m);

/**
 * The sample map a new terrain layer shows: every tile once, laid out so that wherever two tiles
 * meet they agree on whether the terrain runs on (−1: no tile). Tile n of a new terrain is cell
 * n − 1 here, so the tileset laid out `columns` wide is this sheet.
 */
export const TERRAIN_SHEETS: Readonly<Record<TerrainKind, { readonly columns: number; readonly masks: readonly number[] }>> = {
  blob: {
    columns: 8,
    masks: [
      16, 4, 84, 80, 0, 20, 68, 64,
      17, 28, 117, 85, 92, 125, 124, 112,
      21, 95, 245, 69, 87, 215, 223, 241,
      29, 127, 253, 116, 93, 113, 23, 209,
      31, 255, 247, 221, 119, 213, 81, 1,
      7, 199, 197, 71, 193, 5, 65, -1,
    ],
  },
  // a de Bruijn torus of corners, the all-outside tile last
  corner: { columns: 4, masks: [6, 7, 12, 2, 11, 15, 14, 5, 3, 13, 9, 8, 1, 10, 4, 0] },
};

// ---------- pieces ----------

/**
 * The pieces a terrain is made from: a block two tiles wide and three high, as RPG Maker lays out
 * its autotiles. The bottom four tiles are a 2 × 2 patch of the terrain with its whole border; the
 * tile top right is the terrain with a notch cut into each corner (the inner corners); the tile top
 * left is the ground outside the terrain, which only the corner set uses. [column, row] in the block.
 */
export const PIECES = {
  outside: [0, 0],
  inner: [1, 0],
  topLeft: [0, 1],
  topRight: [1, 1],
  bottomLeft: [0, 2],
  bottomRight: [1, 2],
} as const;

export type PieceName = keyof typeof PIECES;

/** What each piece is called in messages. */
export const PIECE_NAMES: Readonly<Record<PieceName, string>> = {
  outside: 'Outside',
  inner: 'Inner corners',
  topLeft: 'Patch top left',
  topRight: 'Patch top right',
  bottomLeft: 'Patch bottom left',
  bottomRight: 'Patch bottom right',
};

export const BLOCK_COLUMNS = 2;
export const BLOCK_ROWS = 3;

/**
 * Where tiles split into quarters: the left quarters are `x` px wide and the top ones `y` px high.
 * On an odd size the middle column and row go with the left and top quarters.
 */
export const quarterSplit = (tw: number, th: number) => ({ x: Math.ceil(tw / 2), y: Math.ceil(th / 2) });

/** A quarter of a tile: 0 top left, 1 top right, 2 bottom left, 3 bottom right (bit 0: right, bit 1: bottom). */
type Quarter = 0 | 1 | 2 | 3;

/**
 * The piece a blob tile takes its quarter q from, given whether the terrain runs on past the
 * quarter's top or bottom side (`v`), its left or right side (`h`), and its corner (`c`). The
 * quarter always comes from the same quarter of the piece, so the patch's art carries on.
 */
function blobPiece(q: Quarter, v: boolean, h: boolean, c: boolean): readonly [number, number] {
  const right = q & 1;
  const bottom = q >> 1;
  // an outer corner: the patch's tile at that corner
  if (!v && !h) return [right, 1 + bottom];
  // a left or right border running on up or down: the patch's other row
  if (v && !h) return [right, 2 - bottom];
  // a top or bottom border running on sideways: the patch's other column
  if (!v && h) return [1 - right, 1 + bottom];
  if (!c) return PIECES.inner;
  // inside: the middle of the patch
  return [1 - right, 2 - bottom];
}

/** Copies a w × h rect at (sx, sy) of the block into a tile at (dx, dy). */
function copyRect(block: Pixels, sx: number, sy: number, w: number, h: number, out: Uint8ClampedArray, tw: number, dx: number, dy: number) {
  for (let y = 0; y < h; y++) {
    const from = ((sy + y) * block.width + sx) * 4;
    out.set(block.data.subarray(from, from + w * 4), ((dy + y) * tw + dx) * 4);
  }
}

/** The blob tile for a mask, put together from quarters of the pieces. `block` holds the pieces, tiles tw × th. */
export function blobTile(block: Pixels, tw: number, th: number, mask: number): Uint8ClampedArray {
  const m = tidyBlob(mask);
  const { x: a, y: b } = quarterSplit(tw, th);
  const out = new Uint8ClampedArray(tw * th * 4);
  for (const q of [0, 1, 2, 3] as const) {
    const right = q & 1;
    const bottom = q >> 1;
    const v = (m & (bottom ? BLOB.S : BLOB.N)) !== 0;
    const h = (m & (right ? BLOB.E : BLOB.W)) !== 0;
    const c = (m & (bottom ? (right ? BLOB.SE : BLOB.SW) : right ? BLOB.NE : BLOB.NW)) !== 0;
    const [pc, pr] = blobPiece(q, v, h, c);
    const x0 = right ? a : 0;
    const y0 = bottom ? b : 0;
    copyRect(block, pc * tw + x0, pr * th + y0, right ? tw - a : a, bottom ? th - b : b, out, tw, x0, y0);
  }
  return out;
}

/**
 * The corner tile for a mask. Each corner of a corner tile is the middle of a blob tile on a grid
 * half a tile off, whose neighbours are the tile's other corners: the quarter of the tile at that
 * corner is the opposite quarter of that blob tile (or of the Outside piece, when the corner is
 * outside). So the tile's quarters split the other way round: the left ones are tw − x px wide.
 */
export function cornerTile(block: Pixels, tw: number, th: number, mask: number): Uint8ClampedArray {
  const { x: a, y: b } = quarterSplit(tw, th);
  const out = new Uint8ClampedArray(tw * th * 4);
  // the corners by [bottom][right]
  const corner = [
    [(mask & CORNER.NW) !== 0, (mask & CORNER.NE) !== 0],
    [(mask & CORNER.SW) !== 0, (mask & CORNER.SE) !== 0],
  ];
  for (const d of [0, 1, 2, 3] as const) {
    const right = d & 1;
    const bottom = d >> 1;
    const q = (3 - d) as Quarter;
    const [pc, pr] = corner[bottom][right] ? blobPiece(q, corner[1 - bottom][right], corner[bottom][1 - right], corner[1 - bottom][1 - right]) : PIECES.outside;
    const w = right ? a : tw - a;
    const h = bottom ? b : th - b;
    copyRect(block, pc * tw + (right ? 0 : a), pr * th + (bottom ? 0 : b), w, h, out, tw, right ? tw - a : 0, bottom ? th - b : 0);
  }
  return out;
}

const isClear = (px: Uint8ClampedArray) => {
  for (let i = 3; i < px.length; i += 4) if (px[i]) return false;
  return true;
};

/** A terrain's tiles, worked out from its pieces. */
export interface MadeTerrain {
  /** The tiles, tile 1 first. */
  tiles: Uint8ClampedArray[];
  /** Each tile's mask (index: tile number − 1). */
  masks: number[];
  /** The sample map: tile numbers (0: none), `columns` to a row. */
  sheet: { columns: number; rows: number; cells: number[] };
  /** The terrain's main colour, '#rrggbb': the commonest one in the middle of the patch. */
  color: string;
}

/** The pieces a kind of terrain needs drawn. */
const NEEDED: readonly PieceName[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'inner'];

/**
 * Makes a terrain's tiles from its pieces. `block` holds the pieces, laid out as PIECES says, with
 * tiles tw × th (at least 2 × 2, so each has four quarters). Returns why not when the pieces can't
 * make a terrain. The tiles only copy the pieces' pixels, so they bring no new colours.
 */
export function makeTerrainTiles(block: Pixels, tw: number, th: number, kind: TerrainKind): MadeTerrain | string {
  if (!(tw >= 2 && th >= 2)) return 'Tiles must be at least 2 × 2 px, so each has four quarters.';
  if (block.width < BLOCK_COLUMNS * tw || block.height < BLOCK_ROWS * th) return `The pieces take ${BLOCK_COLUMNS * tw} × ${BLOCK_ROWS * th} px: two tiles across and three down.`;
  const piece = (name: PieceName) => {
    const [pc, pr] = PIECES[name];
    const out = new Uint8ClampedArray(tw * th * 4);
    copyRect(block, pc * tw, pr * th, tw, th, out, tw, 0, 0);
    return out;
  };
  for (const name of NEEDED) if (isClear(piece(name))) return `The ${PIECE_NAMES[name]} piece is empty. Draw all five terrain pieces first (see the layout).`;
  const sheet = TERRAIN_SHEETS[kind];
  const tiles: Uint8ClampedArray[] = [];
  const masks: number[] = [];
  const cells: number[] = [];
  for (const m of sheet.masks) {
    if (m < 0) {
      cells.push(0);
      continue;
    }
    const px = kind === 'blob' ? blobTile(block, tw, th, m) : cornerTile(block, tw, th, m);
    if (isClear(px)) {
      // the corner set's ground tile is the empty tile when nothing is drawn outside the terrain
      if (kind === 'corner' && m === 0) {
        cells.push(0);
        continue;
      }
      return 'Some tiles come out clear: draw the terrain so it reaches into every quarter of the pieces, or use larger tiles.';
    }
    tiles.push(px);
    masks.push(m);
    cells.push(tiles.length);
  }
  return { tiles, masks, sheet: { columns: sheet.columns, rows: Math.ceil(cells.length / sheet.columns), cells }, color: commonColor(blobTile(block, tw, th, 255)) };
}

/** The commonest colour of the solid pixels, as '#rrggbb' (a green when none are solid). */
function commonColor(px: Uint8ClampedArray): string {
  const counts = new Map<number, number>();
  let best = -1;
  let most = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    const n = (counts.get(c) ?? 0) + 1;
    counts.set(c, n);
    if (n > most) {
      most = n;
      best = c;
    }
  }
  return best < 0 ? '#4c9a2a' : `#${best.toString(16).padStart(6, '0')}`;
}

// ---------- painting ----------

/** A corner mask read with a cell's flips. */
export function flipCorners(m: number, fx: boolean, fy: boolean): number {
  let ne = (m & CORNER.NE) !== 0;
  let se = (m & CORNER.SE) !== 0;
  let sw = (m & CORNER.SW) !== 0;
  let nw = (m & CORNER.NW) !== 0;
  if (fx) [ne, nw, se, sw] = [nw, ne, sw, se];
  if (fy) [ne, se, nw, sw] = [se, ne, sw, nw];
  return (ne ? CORNER.NE : 0) | (se ? CORNER.SE : 0) | (sw ? CORNER.SW : 0) | (nw ? CORNER.NW : 0);
}

/** What a terrain stroke reads, and where it may change cells. */
export interface TerrainCells {
  /** A cell's value (tile number and flips) when the stroke began. */
  get(col: number, row: number): number;
  /** Whether the stroke may change a cell (one in the picture and the selection). */
  can(col: number, row: number): boolean;
}

/** A cell a stroke changed. */
export interface CellChange {
  col: number;
  row: number;
  value: number;
}

const popcount = (v: number) => {
  let n = 0;
  for (let x = v; x; x &= x - 1) n++;
  return n;
};

/**
 * One stroke of the Terrain Brush: paints (or erases) the terrain on cells, and picks the tile of
 * every cell it touches, and of the cells around, from their neighbours. Blob sets go by cells: a
 * cell is the terrain when it holds one of its tiles. Corner sets go by the corners between cells:
 * painting a cell puts the terrain on its four corners, so the cells around get the tiles that
 * lead into it. Cells outside the picture count as they are (empty, mostly), so the terrain gets
 * its border at the edge, as it does in Godot and Tiled.
 */
export class TerrainStroke {
  /** The cells changed so far, by cellKey: the new values. */
  readonly changes = new Map<number, number>();
  /** Blob sets: cells painted (true) or erased (false). Corner sets: corners, by cellKey of the corner. */
  private marks = new Map<number, boolean>();
  /** The tile for each mask: the lowest-numbered one. */
  private byMask = new Map<number, number>();

  constructor(
    readonly terrain: TerrainSet,
    private cells: TerrainCells,
    readonly erase: boolean,
  ) {
    for (const [t, m] of [...terrain.tiles].sort((p, q) => p[0] - q[0])) if (!this.byMask.has(m)) this.byMask.set(m, t);
  }

  /** A cell's value now, with this stroke's changes. */
  value(col: number, row: number): number {
    const v = this.changes.get(cellKey(col, row));
    return v !== undefined ? v : this.cells.get(col, row);
  }

  /** Whether a value is one of the terrain's tiles. */
  isTerrain(v: number): boolean {
    return this.terrain.tiles.has(v & TILE_INDEX);
  }

  /** The tile for a mask. A set changed by hand may lack one: the tile with the nearest mask stands in. */
  tileFor(mask: number): number {
    const t = this.byMask.get(mask);
    if (t !== undefined) return t;
    // (a corner set drawn with nothing outside has the empty tile there)
    if (mask === 0 && this.terrain.kind === 'corner') return 0;
    let best = 0;
    let dist = Infinity;
    for (const [m, n] of this.byMask) {
      const d = popcount(m ^ mask);
      if (d < dist) {
        dist = d;
        best = n;
      }
    }
    return best;
  }

  /** Paints (or erases) a cell; returns the cells that changed, the cell itself first. */
  add(col: number, row: number): CellChange[] {
    if (!this.cells.can(col, row)) return [];
    const out: CellChange[] = [];
    const put = (c: number, r: number, v: number) => {
      if (this.value(c, r) === v) return;
      this.changes.set(cellKey(c, r), v);
      out.push({ col: c, row: r, value: v });
    };
    if (this.terrain.kind === 'blob') {
      // erasing a cell that isn't the terrain changes nothing around it either
      if (this.erase && !this.isTerrain(this.value(col, row))) return out;
      this.marks.set(cellKey(col, row), !this.erase);
      put(col, row, this.erase ? 0 : this.tileFor(this.blobMask(col, row)));
      for (const [dx, dy] of AROUND) {
        const c = col + dx;
        const r = row + dy;
        if (this.inBlob(c, r) && this.cells.can(c, r)) put(c, r, this.tileFor(this.blobMask(c, r)));
      }
      return out;
    }
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ])
      this.marks.set(cellKey(col + dx, row + dy), !this.erase);
    for (const [dx, dy] of [[0, 0], ...AROUND]) {
      const c = col + dx;
      const r = row + dy;
      if (!this.cells.can(c, r)) continue;
      const m = this.cornerMask(c, r);
      // a cell with none of the terrain's corners keeps what it holds, unless that is a terrain tile
      if (m === 0 && !this.isTerrain(this.value(c, r))) continue;
      put(c, r, this.tileFor(m));
    }
    return out;
  }

  /** Blob sets: whether a cell is the terrain. */
  private inBlob(col: number, row: number): boolean {
    const mark = this.marks.get(cellKey(col, row));
    return mark !== undefined ? mark : this.isTerrain(this.cells.get(col, row));
  }

  /** Blob sets: a cell's mask from the cells around it. */
  private blobMask(col: number, row: number): number {
    let m = 0;
    for (const [dx, dy, bit] of AROUND) if (this.inBlob(col + dx, row + dy)) m |= bit;
    return tidyBlob(m);
  }

  /** Corner sets: a cell's corners, as a mask. */
  private cornerMask(col: number, row: number): number {
    return (
      (this.cornerIn(col + 1, row) ? CORNER.NE : 0) |
      (this.cornerIn(col + 1, row + 1) ? CORNER.SE : 0) |
      (this.cornerIn(col, row + 1) ? CORNER.SW : 0) |
      (this.cornerIn(col, row) ? CORNER.NW : 0)
    );
  }

  /**
   * Corner sets: whether the corner at the top left of cell (x, y) is the terrain: painted or erased
   * in this stroke, else as the cells around it had it (any of them).
   */
  private cornerIn(x: number, y: number): boolean {
    const mark = this.marks.get(cellKey(x, y));
    if (mark !== undefined) return mark;
    const at = (col: number, row: number, bit: number) => {
      const v = this.cells.get(col, row);
      const m = this.terrain.tiles.get(v & TILE_INDEX);
      return m !== undefined && (flipCorners(m, (v & TILE_FLIP_X) !== 0, (v & TILE_FLIP_Y) !== 0) & bit) !== 0;
    };
    return at(x - 1, y - 1, CORNER.SE) || at(x, y - 1, CORNER.SW) || at(x - 1, y, CORNER.NE) || at(x, y, CORNER.NW);
  }
}

/** The cells on a line from one cell to another, both ends included, with no gaps. */
export function cellLine(from: { col: number; row: number }, to: { col: number; row: number }): { col: number; row: number }[] {
  const n = Math.max(Math.abs(to.col - from.col), Math.abs(to.row - from.row));
  const out: { col: number; row: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0;
    out.push({ col: Math.round(from.col + (to.col - from.col) * t), row: Math.round(from.row + (to.row - from.row) * t) });
  }
  return out;
}

// ---------- exports ----------

/** The Godot 4 terrain set mode: 0 Match Corners and Sides, 1 Match Corners. */
export const godotTerrainMode = (kind: TerrainKind) => (kind === 'blob' ? 0 : 1);

/** Godot's peering bits for square tiles, by mask bit, in the order Godot lists them. */
const GODOT_BITS: Readonly<Record<TerrainKind, readonly (readonly [number, string])[]>> = {
  blob: [
    [BLOB.E, 'right_side'],
    [BLOB.SE, 'bottom_right_corner'],
    [BLOB.S, 'bottom_side'],
    [BLOB.SW, 'bottom_left_corner'],
    [BLOB.W, 'left_side'],
    [BLOB.NW, 'top_left_corner'],
    [BLOB.N, 'top_side'],
    [BLOB.NE, 'top_right_corner'],
  ],
  corner: [
    [CORNER.SE, 'bottom_right_corner'],
    [CORNER.SW, 'bottom_left_corner'],
    [CORNER.NW, 'top_left_corner'],
    [CORNER.NE, 'top_right_corner'],
  ],
};

/** The Godot 4 peering bits a terrain tile sets to the terrain (the others stay −1, no terrain). */
export function godotPeeringBits(kind: TerrainKind, mask: number): string[] {
  const m = kind === 'blob' ? tidyBlob(mask) : mask;
  return GODOT_BITS[kind].filter(([bit]) => m & bit).map(([, name]) => name);
}

/** The type of Tiled Wang set: mixed (edges and corners) for a blob set, corner for a corner set. */
export const tiledWangType = (kind: TerrainKind) => (kind === 'blob' ? 'mixed' : 'corner');

/**
 * A terrain tile's Tiled wangid: its top, top right, right, bottom right, bottom, bottom left, left
 * and top left, each 1 (the terrain, Wang colour 1) or 0 (no terrain).
 */
export function tiledWangId(kind: TerrainKind, mask: number): number[] {
  if (kind === 'blob') {
    const m = tidyBlob(mask);
    return [BLOB.N, BLOB.NE, BLOB.E, BLOB.SE, BLOB.S, BLOB.SW, BLOB.W, BLOB.NW].map((bit) => (m & bit ? 1 : 0));
  }
  return [0, CORNER.NE, 0, CORNER.SE, 0, CORNER.SW, 0, CORNER.NW].map((bit) => (bit && mask & bit ? 1 : 0));
}

/** How many tiles to a row a tilemap's tileset image gets: its terrain's sample sheet's, else 0 (as square as can be). */
export const tilesetColumns = (t: TerrainSet | null | undefined) => (t ? TERRAIN_SHEETS[t.kind].columns : 0);

/** The tile a terrain is shown by (its middle: every side and corner the terrain), or 0. */
export function terrainIconTile(t: TerrainSet): number {
  const full = t.kind === 'blob' ? 255 : 15;
  let best = 0;
  for (const [n, m] of t.tiles) if (m === full && (!best || n < best)) best = n;
  return best;
}

// ---------- files ----------

/** A terrain as a .mgn document keeps it, with its tilemap. */
export interface MgnTerrain {
  name: string;
  color: string;
  kind: TerrainKind;
  /** [tile number, mask] */
  tiles: [number, number][];
}

export function terrainToJSON(t: TerrainSet): MgnTerrain {
  return { name: t.name, color: t.color, kind: t.kind, tiles: [...t.tiles].sort((p, q) => p[0] - q[0]) };
}

/** A terrain from a file, checked: tiles past `count` and masks the kind can't have are left out. Null when nothing is left. */
export function terrainFromJSON(o: unknown, count: number): TerrainSet | null {
  if (!o || typeof o !== 'object') return null;
  const e = o as Partial<Record<keyof MgnTerrain, unknown>>;
  const kind: TerrainKind | null = e.kind === 'blob' || e.kind === 'corner' ? e.kind : null;
  if (!kind || !Array.isArray(e.tiles)) return null;
  const valid = new Set(kind === 'blob' ? BLOB_MASKS : CORNER_MASKS);
  const tiles = new Map<number, number>();
  for (const p of e.tiles) {
    if (!Array.isArray(p)) continue;
    const [t, m] = p as unknown[];
    if (typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= count && typeof m === 'number' && valid.has(m)) tiles.set(t, m);
  }
  if (!tiles.size) return null;
  const name = typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 64) : 'Terrain';
  const color = typeof e.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color.toLowerCase() : '#4c9a2a';
  return { name, color, kind, tiles };
}
