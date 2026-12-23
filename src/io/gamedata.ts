// Game-engine exports: a Godot 4 SpriteFrames resource for a sprite sheet, and Tiled tilesets and maps (an image cut into
// its unique tiles, with mirrored copies of a tile reused through Tiled's flip bits).
import type { Img } from '../core/pixelscale';

// ---------- Godot ----------

export interface GodotAnim {
  name: string;
  /** Indices into `regions`, in play order (the caller expands reverse / ping-pong). */
  frames: number[];
  /** Milliseconds per entry of `frames`. */
  durations: number[];
  loop: boolean;
}

/** A frame's rectangle on the sheet. */
export interface GodotRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * For a trimmed frame: x, y where its piece sits in the whole frame, and w, h how much larger the whole
   * frame is. Godot's AtlasTexture margin, which keeps a trimmed frame in place.
   */
  margin?: { x: number; y: number; w: number; h: number };
}

const GD_ESCAPES: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** A quoted Godot string. */
const gdString = (s: string) => `"${s.replace(/[\\"\n\r\t]/g, (c) => GD_ESCAPES[c])}"`;

/** A float as Godot writes one: at most 4 decimals, and at least one ("10.0", "12.5"). */
function gdFloat(v: number): string {
  const s = v.toFixed(4).replace(/0+$/, '');
  return s.endsWith('.') ? `${s}0` : s;
}

/** A Rect2 component, which Godot writes without a forced decimal. */
const gdNum = (v: number) => String(Math.round(v * 10000) / 10000);

/** True when a region has a margin that isn't all zeros. */
const hasMargin = (r: GodotRegion): r is GodotRegion & { margin: NonNullable<GodotRegion['margin']> } =>
  !!r.margin && (r.margin.x !== 0 || r.margin.y !== 0 || r.margin.w !== 0 || r.margin.h !== 0);

/**
 * A Godot 4 SpriteFrames resource (.tres, format=3) for a sprite sheet, for AnimatedSprite2D. `image` is the sheet's file
 * name; it is written as a path relative to the .tres (Godot resolves relative ext_resource paths against the resource's
 * folder). Each distinct region (with its margin) becomes one AtlasTexture sub-resource, shared by every frame and
 * animation that uses it. Per animation: speed = 1000 / (shortest duration in it) fps, and each frame's "duration" =
 * its ms / shortest (a relative multiplier). Frames that point at no region are left out; a missing or non-positive
 * duration counts as 100 ms.
 */
export function godotSpriteFrames(o: { image: string; regions: GodotRegion[]; animations: GodotAnim[] }): string {
  // regions that are the same rectangle with the same margin (merged frames of a packed sheet) share one texture
  const firstOf = new Map<string, number>();
  const same = o.regions.map((r, i) => {
    const m = hasMargin(r) ? r.margin : null;
    const key = [r.x, r.y, r.w, r.h, ...(m ? [m.x, m.y, m.w, m.h] : [])].join(',');
    if (!firstOf.has(key)) firstOf.set(key, i);
    return firstOf.get(key)!;
  });
  // Names must be unique: a repeat gets the first free "_2", "_3", … (a name that is already unique never changes).
  const given = new Set(o.animations.map((a) => a.name || 'default'));
  const names = new Set<string>();
  const anims = o.animations.map((a) => {
    let name = a.name || 'default';
    if (names.has(name)) {
      let k = 2;
      while (names.has(`${name}_${k}`) || given.has(`${name}_${k}`)) k++;
      name = `${name}_${k}`;
    }
    names.add(name);
    const frames: { region: number; ms: number }[] = [];
    a.frames.forEach((region, i) => {
      if (!Number.isInteger(region) || region < 0 || region >= o.regions.length) return;
      const ms = a.durations[i];
      frames.push({ region: same[region], ms: ms > 0 && Number.isFinite(ms) ? ms : 100 });
    });
    return { name, loop: a.loop, frames };
  });

  const used = [...new Set(anims.flatMap((a) => a.frames.map((f) => f.region)))].sort((p, q) => p - q);
  const atlas = (region: number) => `AtlasTexture_${region}`;
  const rect = (r: { x: number; y: number; w: number; h: number }) => `Rect2(${gdNum(r.x)}, ${gdNum(r.y)}, ${gdNum(r.w)}, ${gdNum(r.h)})`;
  const lines = [`[gd_resource type="SpriteFrames" load_steps=${used.length + 2} format=3]`, '', `[ext_resource type="Texture2D" path=${gdString(o.image)} id="1_sheet"]`, ''];
  for (const i of used) {
    const r = o.regions[i];
    // properties in the order Godot saves them; a margin only when there is one (Godot leaves defaults out)
    lines.push(`[sub_resource type="AtlasTexture" id="${atlas(i)}"]`, 'atlas = ExtResource("1_sheet")', `region = ${rect(r)}`);
    if (hasMargin(r)) lines.push(`margin = ${rect(r.margin)}`);
    lines.push('');
  }
  // Dictionary keys in alphabetical order, one per line, as Godot saves them.
  const entries = anims.map((a) => {
    const shortest = a.frames.reduce((m, f) => Math.min(m, f.ms), Infinity);
    const frames = a.frames.map((f) => `{\n"duration": ${gdFloat(f.ms / shortest)},\n"texture": SubResource("${atlas(f.region)}")\n}`);
    // (an animation without frames gets Godot's default speed)
    const speed = a.frames.length ? 1000 / shortest : 5;
    return `{\n"frames": [${frames.join(', ')}],\n"loop": ${a.loop ? 'true' : 'false'},\n"name": &${gdString(a.name)},\n"speed": ${gdFloat(speed)}\n}`;
  });
  lines.push('[resource]', `animations = [${entries.join(', ')}]`, '');
  return lines.join('\n');
}

/** A terrain for a Godot TileSet: terrain 0 of terrain set 0, and the tiles in it. */
export interface GodotTerrain {
  name: string;
  /** '#rrggbb' */
  color: string;
  /** The terrain set's mode: 0 Match Corners and Sides, 1 Match Corners, 2 Match Sides. */
  mode: number;
  /** The terrain's tiles, by their index on the tileset image (row by row), each with the peering bits it sets to the terrain. */
  tiles: { index: number; bits: string[] }[];
}

/** A colour as Godot writes one: Color(r, g, b, a), components 0–1. */
function gdColor(hex: string): string {
  const v = parseInt(hex.slice(1, 7), 16) || 0;
  return `Color(${gdNum(((v >> 16) & 255) / 255)}, ${gdNum(((v >> 8) & 255) / 255)}, ${gdNum((v & 255) / 255)}, 1)`;
}

/**
 * A Godot 4 TileSet resource (.tres, format=3) with one atlas source: the tileset image `image` (a file name, written
 * as a path relative to the .tres) cut into tileW × tileH tiles, `columns` to a row, of which the first `count` are
 * tiles. With a terrain, terrain set 0 holds it, and each of its tiles gets terrain set 0, terrain 0 and the peering
 * bits it joins on; the other bits stay −1 (no terrain), which Godot leaves out of the file. The terrain set comes
 * before the source in [resource], so it is there when Godot adds the source's tiles to the TileSet.
 */
export function godotTileSet(o: { image: string; tileW: number; tileH: number; columns: number; count: number; terrain?: GodotTerrain | null }): string {
  const cols = Math.max(1, Math.round(o.columns));
  const bits = new Map((o.terrain?.tiles ?? []).map((t) => [t.index, t.bits]));
  const size = `Vector2i(${Math.round(o.tileW)}, ${Math.round(o.tileH)})`;
  const lines = [
    '[gd_resource type="TileSet" load_steps=3 format=3]',
    '',
    `[ext_resource type="Texture2D" path=${gdString(o.image)} id="1_tiles"]`,
    '',
    '[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_tiles"]',
    'texture = ExtResource("1_tiles")',
    `texture_region_size = ${size}`,
  ];
  for (let i = 0; i < o.count; i++) {
    // atlas coordinates, then the tile's first (and only) alternative
    const at = `${i % cols}:${Math.floor(i / cols)}/0`;
    lines.push(`${at} = 0`);
    const b = bits.get(i);
    if (b) lines.push(`${at}/terrain_set = 0`, `${at}/terrain = 0`, ...b.map((name) => `${at}/terrains_peering_bit/${name} = 0`));
  }
  lines.push('', '[resource]', `tile_size = ${size}`);
  const t = o.terrain;
  if (t) lines.push(`terrain_set_0/mode = ${t.mode}`, `terrain_set_0/terrain_0/name = ${gdString(t.name)}`, `terrain_set_0/terrain_0/color = ${gdColor(t.color)}`);
  lines.push('sources/0 = SubResource("TileSetAtlasSource_tiles")', '');
  return lines.join('\n');
}

// ---------- Tiled ----------

export interface TileSplit {
  /** Unique tiles, in first-seen order (row by row). */
  tiles: Img[];
  columns: number;
  rows: number;
  /** One entry per grid cell, row by row: 0 for an empty (fully transparent) cell, else tile index + 1, OR'd with Tiled's flip bits. */
  cells: number[];
}

export const FLIP_H = 0x80000000;
export const FLIP_V = 0x40000000;

/** FNV-1a over whole pixels, to find candidate matches quickly. */
function hash(px: Uint32Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 0x01000193);
  return h >>> 0;
}

function samePixels(p: Uint32Array, q: Uint32Array): boolean {
  if (p.length !== q.length) return false;
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

/**
 * Cuts an image into tileW × tileH cells (partial cells at the right/bottom edges are padded with transparency) and keeps
 * one copy of each distinct tile. With `flips`, a cell that equals a stored tile mirrored horizontally, vertically or both
 * reuses it with the flip bits set (written as unsigned 32-bit numbers in `cells`, i.e. use `>>> 0`).
 * Fully transparent pixels count as equal whatever their RGB, and come out as transparent black.
 */
export function splitTiles(img: Img, tileW: number, tileH: number, o: { flips?: boolean } = {}): TileSplit {
  const tw = Math.floor(tileW);
  const th = Math.floor(tileH);
  if (!(tw >= 1 && th >= 1)) return { tiles: [], columns: 0, rows: 0, cells: [] };
  const { width: w, height: h, data } = img;
  const columns = Math.ceil(w / tw);
  const rows = Math.ceil(h / th);
  const tiles: Img[] = [];
  const cells: number[] = [];
  // Stored tiles by hash, and with flips their mirror images too, each with the cell value that draws it.
  const known = new Map<number, { px: Uint32Array; cell: number }[]>();
  const find = (px: Uint32Array) => known.get(hash(px))?.find((k) => samePixels(k.px, px))?.cell ?? 0;
  const remember = (px: Uint32Array, cell: number) => {
    if (find(px)) return; // a symmetric tile: its plain copy is found first
    const key = hash(px);
    const bucket = known.get(key);
    if (bucket) bucket.push({ px, cell });
    else known.set(key, [{ px, cell }]);
  };
  // Whole pixels are only copied and compared, so byte order doesn't matter.
  const mirror = (px: Uint32Array, horizontal: boolean) => {
    const out = new Uint32Array(px.length);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) out[y * tw + x] = horizontal ? px[y * tw + tw - 1 - x] : px[(th - 1 - y) * tw + x];
    }
    return out;
  };

  const cell = new Uint8ClampedArray(tw * th * 4);
  const cellPx = new Uint32Array(cell.buffer);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < columns; cx++) {
      cell.fill(0);
      const x0 = cx * tw;
      const y0 = cy * th;
      const cw = Math.min(tw, w - x0);
      for (let y = 0; y < Math.min(th, h - y0); y++) {
        const from = ((y0 + y) * w + x0) * 4;
        cell.set(data.subarray(from, from + cw * 4), y * tw * 4);
      }
      let empty = true;
      for (let i = 0; i < cellPx.length; i++) {
        if (cell[i * 4 + 3]) empty = false;
        else cellPx[i] = 0;
      }
      if (empty) {
        cells.push(0);
        continue;
      }
      let value = find(cellPx);
      if (!value) {
        const tile = cell.slice();
        const px = new Uint32Array(tile.buffer);
        tiles.push({ width: tw, height: th, data: tile });
        value = tiles.length;
        remember(px, value);
        if (o.flips) {
          const hFlip = mirror(px, true);
          remember(hFlip, (value | FLIP_H) >>> 0);
          remember(mirror(px, false), (value | FLIP_V) >>> 0);
          remember(mirror(hFlip, false), (value | FLIP_H | FLIP_V) >>> 0);
        }
      }
      cells.push(value);
    }
  }
  return { tiles, columns, rows, cells };
}

/** Lays tiles out on a tileset image `columns` wide (0 → ceil(sqrt(n))), no spacing or margin. Returns the image and the column count used. */
export function tilesetImage(tiles: Img[], tileW: number, tileH: number, columns = 0): { image: Img; columns: number } {
  const n = tiles.length;
  const asked = Math.round(columns);
  const cols = asked >= 1 ? asked : Math.ceil(Math.sqrt(n));
  const rows = cols ? Math.ceil(n / cols) : 0;
  const width = cols * tileW;
  const height = rows * tileH;
  const data = new Uint8ClampedArray(width * height * 4);
  tiles.forEach((t, i) => {
    const x0 = (i % cols) * tileW;
    const y0 = Math.floor(i / cols) * tileH;
    const cw = Math.min(tileW, t.width);
    for (let y = 0; y < Math.min(tileH, t.height); y++) data.set(t.data.subarray(y * t.width * 4, (y * t.width + cw) * 4), ((y0 + y) * width + x0) * 4);
  });
  return { image: { width, height, data }, columns: cols };
}

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/** A quoted XML attribute value. */
const attr = (v: string | number) => `"${String(v).replace(/[&<>"']/g, (c) => XML_ESCAPES[c])}"`;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const TILED_VERSION = 'version="1.10" tiledversion="1.10.2"';

/** A Tiled Wang set (Tiled's terrains), for tiledTileset. */
export interface TiledWangSet {
  name: string;
  /** corner: tiles match on corners; edge: on sides; mixed: on both. */
  type: 'corner' | 'edge' | 'mixed';
  /** The tile id the set is shown by (−1: none). */
  tile: number;
  colors: { name: string; color: string; tile: number }[];
  /** Tile ids and their wangids: top, top right, right, bottom right, bottom, bottom left, left, top left (0: no colour). */
  tiles: { id: number; wangid: number[] }[];
}

/** Wang sets as a tileset's <wangsets> element, as Tiled 1.10 writes it (nothing when there are none). */
function tiledWangSets(sets: readonly TiledWangSet[]): string[] {
  if (!sets.length) return [];
  const out = [' <wangsets>'];
  for (const s of sets) {
    out.push(`  <wangset name=${attr(s.name)} type=${attr(s.type)} tile=${attr(s.tile)}>`);
    for (const c of s.colors) out.push(`   <wangcolor name=${attr(c.name)} color=${attr(c.color)} tile=${attr(c.tile)} probability="1"/>`);
    for (const t of [...s.tiles].sort((p, q) => p.id - q.id)) out.push(`   <wangtile tileid=${attr(t.id)} wangid=${attr(t.wangid.join(','))}/>`);
    out.push('  </wangset>');
  }
  out.push(' </wangsets>');
  return out;
}

/** A Tiled external tileset (.tsx), with Wang sets (terrains) when there are some. */
export function tiledTileset(o: { name: string; image: string; imageW: number; imageH: number; tileW: number; tileH: number; count: number; columns: number; wangsets?: readonly TiledWangSet[] }): string {
  return [
    XML_HEADER,
    `<tileset ${TILED_VERSION} name=${attr(o.name)} tilewidth=${attr(o.tileW)} tileheight=${attr(o.tileH)} tilecount=${attr(o.count)} columns=${attr(o.columns)}>`,
    ` <image source=${attr(o.image)} width=${attr(o.imageW)} height=${attr(o.imageH)}/>`,
    ...tiledWangSets(o.wangsets ?? []),
    '</tileset>',
    '',
  ].join('\n');
}

/** One tile layer of a Tiled map. `cells` as in TileSplit. */
export interface TiledLayer {
  name: string;
  cells: number[];
  visible?: boolean;
  /** 0–1. */
  opacity?: number;
}

/**
 * A Tiled map (.tmx), orthogonal, with CSV tile layers (bottom first) using an external tileset with firstgid 1: one layer
 * from `layerName` and `cells` (as in TileSplit), or several from `layers`.
 */
export function tiledMap(
  o: { columns: number; rows: number; tileW: number; tileH: number; tileset: string } & ({ layerName: string; cells: number[] } | { layers: TiledLayer[] }),
): string {
  const layers: TiledLayer[] = 'layers' in o ? o.layers : [{ name: o.layerName, cells: o.cells }];
  const body: string[] = [];
  layers.forEach((l, k) => {
    // One map row per line, every line but the last ending in a comma, as Tiled writes it.
    const csv: string[] = [];
    for (let y = 0; y < o.rows; y++) {
      const row: number[] = [];
      for (let x = 0; x < o.columns; x++) row.push((l.cells[y * o.columns + x] ?? 0) >>> 0);
      csv.push(row.join(','));
    }
    const extra = (l.visible === false ? ' visible="0"' : '') + (l.opacity !== undefined && l.opacity < 1 ? ` opacity=${attr(Math.round(Math.max(0, l.opacity) * 1000) / 1000)}` : '');
    body.push(` <layer id=${attr(k + 1)} name=${attr(l.name)} width=${attr(o.columns)} height=${attr(o.rows)}${extra}>`, '  <data encoding="csv">', csv.join(',\n'), '</data>', ' </layer>');
  });
  return [
    XML_HEADER,
    `<map ${TILED_VERSION} orientation="orthogonal" renderorder="right-down" width=${attr(o.columns)} height=${attr(o.rows)} tilewidth=${attr(o.tileW)} tileheight=${attr(o.tileH)} infinite="0" nextlayerid=${attr(layers.length + 1)} nextobjectid="1">`,
    ` <tileset firstgid="1" source=${attr(o.tileset)}/>`,
    ...body,
    '</map>',
    '',
  ].join('\n');
}

// ---------- Tiled maps from pictures ----------

/** Pixels cut at once (all layers together), to keep memory in check. */
const MAX_PIXELS = 64_000_000;

export interface TileCut {
  layers: TiledLayer[];
  tiles: number;
  columns: number;
  rows: number;
  tileset: Img;
  tilesetColumns: number;
  /** Cells drawn with a mirrored tile, and empty cells. */
  mirrored: number;
  empty: number;
}

/** Cuts images of one size into tw × th tiles shared by all of them. Pure, for tests. */
export function cutTiles(images: { name: string; img: Img }[], tw: number, th: number, flips: boolean): TileCut | string {
  if (!images.length) return 'There are no visible layers to export.';
  const { width, height } = images[0].img;
  const columns = Math.ceil(width / tw);
  const rows = Math.ceil(height / th);
  const W = columns * tw;
  const H = rows * th;
  if (W * H * images.length > MAX_PIXELS) return 'That is too much to cut into tiles at once: try fewer layers or larger tiles.';
  // the layers one above another, each padded to whole tiles, so one pass finds the tiles they share
  const data = new Uint8ClampedArray(W * H * images.length * 4);
  images.forEach(({ img }, k) => {
    for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), (k * H + y) * W * 4);
  });
  const split = splitTiles({ width: W, height: H * images.length, data }, tw, th, { flips });
  const per = columns * rows;
  const layers = images.map((s, k) => ({ name: s.name, cells: split.cells.slice(k * per, (k + 1) * per) }));
  const ts = tilesetImage(split.tiles, tw, th);
  let mirrored = 0;
  let empty = 0;
  for (const c of split.cells) {
    if (!c) empty++;
    else if (((c >>> 0) & 0xc0000000) !== 0) mirrored++;
  }
  return { layers, tiles: split.tiles.length, columns, rows, tileset: ts.image, tilesetColumns: ts.columns, mirrored, empty };
}
