// Aseprite files (.aseprite / .ase): a reader for all three colour modes that hands every cel back as
// straight RGBA, and a writer for RGBA, Grayscale and Indexed files with zlib-compressed cels. No DOM, so it runs anywhere.
// Layout: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md (little-endian throughout).
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import { grayOf, indexPixels } from '../core/indexed';
import { cleanUserData, userColorOf, type UserData } from '../core/userdata';

export type AseDirection = 'forward' | 'reverse' | 'pingpong' | 'pingpong-reverse';

/** Aseprite's blend modes by number: 0 normal … 18 divide. */
export const ASE_BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light',
  'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'addition', 'subtract', 'divide',
] as const;

export interface AseLayer {
  name: string;
  /** 0 image, 1 group, 2 tilemap. */
  type: number;
  childLevel: number;
  visible: boolean;
  background: boolean;
  /** Reference layer flag (64). */
  reference: boolean;
  /** No Editable flag (2): Aseprite's padlock. */
  locked: boolean;
  /** Index into ASE_BLEND_MODES. */
  blend: number;
  /** 0–255. */
  opacity: number;
  /** A tilemap layer's tileset (its id). */
  tileset?: number;
  /** A group folded shut in Aseprite's timeline (layer flag 32). */
  collapsed?: boolean;
  /** New frames link the layer's cel (layer flag 16). */
  continuous?: boolean;
  /** The layer's User Data. */
  data?: UserData;
}

export interface AseCel {
  layer: number;
  frame: number;
  x: number;
  y: number;
  /** 0–255. */
  opacity: number;
  width: number;
  height: number;
  /** width × height × 4 bytes, straight (not premultiplied) RGBA, already converted from grayscale / indexed. */
  rgba: Uint8Array;
  /** When the file stored a linked cel: the frame it links to (rgba and size are copied from that cel). */
  linkedFrame?: number;
  /** The cel's z-index (Aseprite 1.3): it moves up or down among the layers on its frame. Missing: 0. */
  z?: number;
  /** The cel's User Data. */
  data?: UserData;
}

/** A tileset of tilemap layers. */
export interface AseTileset {
  id: number;
  name: string;
  tileW: number;
  tileH: number;
  /** Tiles 1, 2… as straight RGBA, tileW × tileH each. Tile 0 is the empty tile and is not here. */
  tiles: Uint8Array[];
}

/** A cel of a tilemap layer. */
export interface AseTilemap {
  layer: number;
  frame: number;
  /** Where its first tile is, in pixels. */
  x: number;
  y: number;
  /** 0–255. */
  opacity: number;
  /** Size in tiles. */
  width: number;
  height: number;
  /** Row by row: the tile number (0: empty) with TILE_FLIP_X / Y / D flags (0x20000000, 0x40000000, 0x80000000). */
  cells: Uint32Array;
  /** When the file stored a linked cel: the frame it links to (the cells are copied from that cel). */
  linkedFrame?: number;
}

export interface AseTag {
  name: string;
  from: number;
  to: number;
  direction: AseDirection;
  repeat: number;
  /** '#rrggbb' */
  color: string;
  /** The text of the tag's User Data (its color is the tag's own, as in Aseprite 1.3). */
  data?: UserData;
}

/** A slice key: the box from this frame on, until the next key. A 0 × 0 box hides the slice. */
export interface AseSliceKey {
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The 9-slice middle, relative to the box. */
  center?: { x: number; y: number; w: number; h: number };
  /** The pivot, relative to the box. */
  pivot?: { x: number; y: number };
}

export interface AseSlice {
  name: string;
  /** '#rrggbb' */
  color: string;
  /** Sorted by frame, one per frame. */
  keys: AseSliceKey[];
  /** The text of the slice's User Data (its color is the slice's own, as in Aseprite). */
  data?: UserData;
}

export interface AseFile {
  width: number;
  height: number;
  depth: 8 | 16 | 32;
  frames: { duration: number }[];
  layers: AseLayer[];
  /** Every image cel of every frame (tilemap cels left out), in file order. */
  cels: AseCel[];
  /** The tilesets tilemap layers use. */
  tilesets: AseTileset[];
  /** Every tilemap cel of every frame, in file order. */
  tilemaps: AseTilemap[];
  tags: AseTag[];
  /** Named boxes (hitboxes, pivots, 9-slice panels) with a key per frame where they change. */
  slices: AseSlice[];
  /** '#rrggbb' entries, or '#rrggbbaa' when alpha < 255. */
  palette: string[];
  transparentIndex: number;
  grid: { x: number; y: number; w: number; h: number } | null;
  /** The header's pixel width and height, when pixels aren't square (2:1 shows each twice as wide as tall). */
  pixelRatio?: { w: number; h: number };
  /** Things that could not be carried over, as short user-facing sentences (e.g. "Tilemap layers were left out."). De-duplicated. */
  warnings: string[];
  /**
   * Header flag 2: groups have a blend mode and opacity of their own and are put together on their own first. Without
   * it, Aseprite's groups only gather layers (Maginetic's Pass Through).
   */
  groupsSeparate?: boolean;
}

// ---------- the format ----------

const FILE_MAGIC = 0xa5e0;
const FRAME_MAGIC = 0xf1fa;
const HEADER_SIZE = 128;
const FRAME_HEADER_SIZE = 16;
const CHUNK_HEADER_SIZE = 6;

// header flags
const LAYER_OPACITY_VALID = 1;
const GROUP_BLEND_VALID = 2;

// layer flags and types
const VISIBLE = 1;
const EDITABLE = 2;
const BACKGROUND = 8;
/** "Prefer linked cels": new frames link the layer's cel (Maginetic's Link New Frames). */
const CONTINUOUS = 16;
const COLLAPSED = 32;
const REFERENCE = 64;
const GROUP_LAYER = 1;
const TILEMAP_LAYER = 2;

// chunk types
const OLD_PALETTE = 0x0004; // 0–255 values
const OLD_PALETTE_64 = 0x0011; // 0–63 values, numbered as in the spec…
const OLD_PALETTE_64_FLI = 0x000b; // …and as Aseprite's own code numbers it (11: FLI's COLOR_64 chunk)
const LAYER_CHUNK = 0x2004;
const CEL_CHUNK = 0x2005;
const COLOR_PROFILE_CHUNK = 0x2007;
const TAGS_CHUNK = 0x2018;
const PALETTE_CHUNK = 0x2019;
const USER_DATA_CHUNK = 0x2020;
const OLD_SLICES_CHUNK = 0x2021;
const SLICE_CHUNK = 0x2022;
const TILESET_CHUNK = 0x2023;
/**
 * Chunks for things that have user data of their own: the user data chunks after one of these are not for the tags
 * read earlier. (A tags chunk starts a new run for its own tags, if it reads.)
 */
const OWNS_USER_DATA = new Set([LAYER_CHUNK, CEL_CHUNK, PALETTE_CHUNK, TAGS_CHUNK, OLD_SLICES_CHUNK, SLICE_CHUNK, TILESET_CHUNK]);

// cel types
const RAW_CEL = 0;
const LINKED_CEL = 1;
const COMPRESSED_CEL = 2;
const TILEMAP_CEL = 3;

// tileset flags and tile bits
const TILESET_EXTERNAL = 1;
const TILESET_INSIDE = 2;
const TILESET_EMPTY_ZERO = 4;
const TILESET_MATCH_X = 8;
const TILESET_MATCH_Y = 16;
const TILE_ID_MASK = 0x1fffffff;
const TILE_X = 0x20000000;
const TILE_Y = 0x40000000;
const TILE_D = 0x80000000;

const DIRECTIONS: readonly AseDirection[] = ['forward', 'reverse', 'pingpong', 'pingpong-reverse'];

// slice flags
const SLICE_NINE = 1;
const SLICE_PIVOT = 2;
/** What Aseprite writes for a key without a pivot in a slice whose other keys have one. */
const NO_PIVOT = -0x80000000;
/** Aseprite's default slice colour, for slices from the old chunk, which has no user data. */
const DEFAULT_SLICE_COLOR = '#0000ff';

/** Deflate expands data at most about 1032 times: a cel that claims more is damaged, and not worth allocating. */
const MAX_INFLATE_RATIO = 1032;

const WARN = {
  tilemap: 'Some tilemap layers were left out: their tilesets are missing or kept in other files.',
  zIndex: 'Cel z-index (per-frame layer order) was not kept.',
  damaged: 'Some damaged parts of the file were left out.',
  links: 'Some linked cels pointed at missing cels and were left out.',
  notImage: 'Some cels were not on an image layer and were left out.',
  celKind: 'Some cels of an unknown kind were left out.',
  blend: 'Some blend modes are not supported and were set to normal.',
  noPalette: 'The file has no palette, so its colors were read as grays.',
  palettes: 'The palette changes between frames; only the first one was kept.',
};

const incomplete = (frame?: number) =>
  new Error(`This Aseprite file is incomplete${frame === undefined ? '' : ` (it ends part-way through frame ${frame + 1})`}.`);
const damagedFile = (frame: number) => new Error(`This Aseprite file is damaged (frame ${frame + 1} can't be read).`);

/** Packs a colour as 0xRRGGBBAA. */
const rgba = (r: number, g: number, b: number, a: number) => ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
const BLACK = rgba(0, 0, 0, 255);
const GREY_RAMP = Array.from({ length: 256 }, (_, i) => rgba(i, i, i, 255));
const hex2 = (v: number) => v.toString(16).padStart(2, '0');
const hexRGB = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
/** '#rrggbb', or '#rrggbbaa' when the colour is not opaque. */
const toHex = (c: number) => hexRGB(c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255) + ((c & 255) < 255 ? hex2(c & 255) : '');
/** 0–63 to 0–255, as Aseprite does it. */
const scale6 = (v: number) => {
  const s = Math.min(v, 63);
  return (s << 2) | (s >> 4);
};
const samePalette = (a: number[], b: number[]) => a === b || (a.length === b.length && a.every((c, i) => c === b[i]));
/** One number per layer and frame (both are WORDs). */
const key = (layer: number, frame: number) => layer * 0x10000 + frame;

/** A zeroed buffer, or a user-facing error when there is no memory for one that big. */
function alloc(size: number): Uint8Array {
  try {
    return new Uint8Array(size);
  } catch {
    throw new Error('This Aseprite file is too large to open.');
  }
}

/** RGBA bytes for palette indices 0–255 (indices past the end of the palette stay clear). */
function lookupTable(palette: number[]): Uint8Array {
  const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < Math.min(256, palette.length); i++) {
    const c = palette[i];
    lut[i * 4] = c >>> 24;
    lut[i * 4 + 1] = c >>> 16;
    lut[i * 4 + 2] = c >>> 8;
    lut[i * 4 + 3] = c;
  }
  return lut;
}

// ---------- reading ----------

/** Thrown when a chunk's data runs out or makes no sense. */
class Damaged extends Error {}

/** Little-endian reads that stop at `end`: going past it throws Damaged instead of reading the next thing. */
class Reader {
  constructor(
    private readonly data: Uint8Array,
    public pos = 0,
    private readonly end = data.length,
    private readonly view = new DataView(data.buffer, data.byteOffset, data.byteLength),
  ) {}

  /** A reader for bytes start…end of the same data. */
  part(start: number, end: number) {
    return new Reader(this.data, start, end, this.view);
  }

  get left() {
    return this.end - this.pos;
  }

  private take(n: number) {
    const at = this.pos;
    if (at + n > this.end) throw new Damaged();
    this.pos = at + n;
    return at;
  }

  u8() {
    return this.data[this.take(1)];
  }
  u16() {
    return this.view.getUint16(this.take(2), true);
  }
  i16() {
    return this.view.getInt16(this.take(2), true);
  }
  u32() {
    return this.view.getUint32(this.take(4), true);
  }
  i32() {
    return this.view.getInt32(this.take(4), true);
  }
  skip(n: number) {
    this.take(n);
  }
  bytes(n: number) {
    const at = this.take(n);
    return this.data.subarray(at, at + n);
  }
  /** A STRING: WORD byte count, then UTF-8 (no terminator). */
  str() {
    return strFromU8(this.bytes(this.u16()));
  }
}

/** A cel as stored: pixels still in the file's colour depth, links not yet followed. */
type StoredCel = { layer: number; frame: number; x: number; y: number; opacity: number; z: number; user?: UserData } & (
  | { kind: 'image'; w: number; h: number; data: Uint8Array }
  | { kind: 'link'; link: number }
  | { kind: 'tilemap'; w: number; h: number; cells: Uint32Array }
  // nothing to show: empty, or damaged (and warned about already)
  | { kind: 'none' }
);

/** A tileset as stored: pixels still in the file's colour depth. */
interface StoredTileset {
  id: number;
  name: string;
  tileW: number;
  tileH: number;
  count: number;
  /** Tile 0 is the empty tile (Aseprite always says so). */
  emptyZero: boolean;
  data: Uint8Array | null;
}

/** A read in progress: chunks go in frame by frame, then finish() puts the file together. */
class Parser {
  readonly warnings = new Set<string>();
  private readonly layers: AseLayer[] = [];
  private readonly cels: StoredCel[] = [];
  private readonly tags: AseTag[] = [];
  private readonly slices: AseSlice[] = [];
  private readonly frames: { duration: number }[] = [];
  private readonly tilesets: StoredTileset[] = [];
  /** Each frame's palette. A palette is replaced rather than changed, so frames share one until it changes. */
  private readonly palettes: number[][] = [];
  private palette: number[] = [];
  /** Once there has been a new palette chunk, old ones are ignored (as Aseprite does). */
  private newPaletteSeen = false;
  /** The tag the next user data chunk belongs to, or -1. */
  private nextTag = -1;
  /** The slice the next user data chunk belongs to, or null. */
  private nextSlice: AseSlice | null = null;
  /** Keeps the next user data chunk for the layer or cel just read, or null. */
  private nextOwner: ((d: UserData) => void) | null = null;

  constructor(
    private readonly depth: 8 | 16 | 32,
    private readonly flags: number,
    private readonly transparentIndex: number,
  ) {}

  warn(message: string) {
    this.warnings.add(message);
  }

  chunk(type: number, r: Reader, frame: number) {
    if (OWNS_USER_DATA.has(type)) {
      this.nextTag = -1;
      this.nextSlice = null;
      this.nextOwner = null;
    }
    try {
      switch (type) {
        case OLD_PALETTE:
          this.oldPalette(r, false);
          break;
        case OLD_PALETTE_64:
        case OLD_PALETTE_64_FLI:
          this.oldPalette(r, true);
          break;
        case PALETTE_CHUNK:
          this.newPalette(r);
          break;
        case LAYER_CHUNK:
          this.layer(r);
          break;
        case CEL_CHUNK:
          this.cel(r, frame);
          break;
        case TAGS_CHUNK:
          this.tagsChunk(r);
          break;
        case USER_DATA_CHUNK:
          this.userData(r);
          break;
        case OLD_SLICES_CHUNK: {
          // the old chunk: a count, then slices laid out as in the new chunk, with no user data
          const count = r.u32();
          r.skip(8);
          for (let i = 0; i < count && r.left > 0; i++) this.slices.push(this.slice(r, DEFAULT_SLICE_COLOR));
          break;
        }
        case SLICE_CHUNK:
          this.nextSlice = this.slice(r, DEFAULT_SLICE_COLOR);
          this.slices.push(this.nextSlice);
          break;
        case TILESET_CHUNK:
          this.tileset(r);
          break;
        // colour profiles, cel extras, external files, masks and paths have nothing to carry over
      }
    } catch (e) {
      if (!(e instanceof Damaged)) throw e;
      // cels find their layer by its position in the list, so a lost layer would put cels on the wrong ones
      if (type === LAYER_CHUNK) throw damagedFile(frame);
      this.warn(WARN.damaged);
    }
  }

  endFrame(duration: number) {
    this.frames.push({ duration });
    this.palettes.push(this.palette);
  }

  private oldPalette(r: Reader, sixBit: boolean) {
    if (this.newPaletteSeen) return;
    const pal = this.palette.slice();
    const value = (v: number) => (sixBit ? scale6(v) : v);
    let index = 0;
    for (let packets = r.u16(); packets > 0; packets--) {
      index += r.u8(); // entries to skip
      const count = r.u8() || 256;
      if (index + count > 0x10000) throw new Damaged();
      while (pal.length < index + count) pal.push(BLACK);
      for (let i = 0; i < count; i++) pal[index++] = rgba(value(r.u8()), value(r.u8()), value(r.u8()), 255);
    }
    this.palette = pal;
  }

  private newPalette(r: Reader) {
    const size = r.u32();
    const first = r.u32();
    const last = r.u32();
    r.skip(8);
    const length = first <= last ? Math.max(size, last + 1) : size;
    if (length > 0x10000) throw new Damaged();
    const pal = this.palette.slice(0, length);
    while (pal.length < length) pal.push(BLACK);
    for (let i = first; i <= last; i++) {
      const flags = r.u16();
      pal[i] = rgba(r.u8(), r.u8(), r.u8(), r.u8());
      if (flags & 1) r.str(); // the colour's name
    }
    this.palette = pal;
    this.newPaletteSeen = true;
  }

  private layer(r: Reader) {
    const flags = r.u16();
    const type = r.u16();
    const childLevel = r.u16();
    r.skip(4); // default width and height
    const blend = r.u16();
    const opacity = r.u8();
    r.skip(3);
    const name = r.str();
    // a tilemap's tileset comes next (then maybe the layer's UUID, which is not needed)
    const tileset = type === TILEMAP_LAYER && r.left >= 4 ? r.u32() : undefined;
    const background = !!(flags & BACKGROUND);
    // As Aseprite reads them: a background layer is always normal and opaque, a group only has a blend mode and
    // opacity of its own when header flag 2 says so, and opacity also needs header flag 1.
    const own = !background && (type !== GROUP_LAYER || !!(this.flags & GROUP_BLEND_VALID));
    const known = blend < ASE_BLEND_MODES.length;
    if (own && !known) this.warn(WARN.blend);
    const al: AseLayer = {
      name,
      type,
      childLevel,
      visible: !!(flags & VISIBLE),
      background,
      reference: !!(flags & REFERENCE),
      ...(flags & CONTINUOUS ? { continuous: true } : {}),
      locked: !(flags & EDITABLE),
      blend: own && known ? blend : 0,
      opacity: own && this.flags & LAYER_OPACITY_VALID ? opacity : 255,
      ...(tileset !== undefined ? { tileset } : {}),
      ...(type === GROUP_LAYER && flags & COLLAPSED ? { collapsed: true } : {}),
    };
    this.layers.push(al);
    // the user data chunk that may follow is the layer's
    this.nextOwner = (d) => (al.data = d);
  }

  private cel(r: Reader, frame: number) {
    const layer = r.u16();
    const x = r.i16();
    const y = r.i16();
    const opacity = r.u8();
    const type = r.u16();
    const zIndex = r.i16();
    r.skip(5);
    // (tilemap layers keep no z-index)
    if (zIndex && type === TILEMAP_CEL) this.warn(WARN.zIndex);
    const at = { layer, frame, x, y, opacity, z: zIndex };
    if (type === LINKED_CEL) {
      this.cels.push({ ...at, kind: 'link', link: r.u16() });
    } else if (type === RAW_CEL || type === COMPRESSED_CEL) {
      const w = r.u16();
      const h = r.u16();
      // (Aseprite drops empty cels too)
      const data = w && h ? this.pixels(r, type, w * h) : null;
      this.cels.push(data ? { ...at, kind: 'image', w, h, data } : { ...at, kind: 'none' });
    } else if (type === TILEMAP_CEL) {
      const cells = this.tiles(r);
      this.cels.push(cells ? { ...at, kind: 'tilemap', ...cells } : { ...at, kind: 'none' });
    } else {
      this.warn(WARN.celKind);
      this.cels.push({ ...at, kind: 'none' });
    }
    // the user data chunk that may follow is the cel's
    const stored = this.cels[this.cels.length - 1];
    this.nextOwner = (d) => (stored.user = d);
  }

  /** A compressed tilemap's tiles, in this reader's own bit layout (see AseTilemap), or null when empty or damaged. */
  private tiles(r: Reader): { w: number; h: number; cells: Uint32Array } | null {
    const w = r.u16();
    const h = r.u16();
    const bits = r.u16();
    const idMask = r.u32();
    const xMask = r.u32();
    const yMask = r.u32();
    const dMask = r.u32();
    r.skip(10);
    const size = bits / 8;
    if (size !== 1 && size !== 2 && size !== 4) throw new Damaged();
    if (!w || !h) return null;
    const packed = r.bytes(r.left);
    if (w * h * size > packed.length * MAX_INFLATE_RATIO + 1024) {
      this.warn(WARN.damaged);
      return null;
    }
    const raw = alloc(w * h * size);
    try {
      const got = unzlibSync(packed, { out: raw });
      if (got.buffer !== raw.buffer) raw.set(got.subarray(0, raw.length));
      // (cut short: the missing tiles stay empty)
      if (got.length < raw.length) this.warn(WARN.damaged);
    } catch {
      this.warn(WARN.damaged);
      return null;
    }
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const cells = new Uint32Array(w * h);
    for (let i = 0; i < cells.length; i++) {
      const v = size === 4 ? view.getUint32(i * 4, true) : size === 2 ? view.getUint16(i * 2, true) : raw[i];
      const id = (v & idMask) >>> 0;
      if (!id) continue;
      cells[i] = (Math.min(id, TILE_ID_MASK) | (v & xMask ? TILE_X : 0) | (v & yMask ? TILE_Y : 0) | (v & dMask ? TILE_D : 0)) >>> 0;
    }
    return { w, h, cells };
  }

  private tileset(r: Reader) {
    const id = r.u32();
    const flags = r.u32();
    const count = r.u32();
    const tileW = r.u16();
    const tileH = r.u16();
    r.skip(2 + 14); // base index (for the editor's numbers), reserved
    const name = r.str();
    if (flags & TILESET_EXTERNAL) r.skip(8); // the file and the tileset in it
    if (!tileW || !tileH || tileW * tileH * count > 0x10000000) throw new Damaged();
    let data: Uint8Array | null = null;
    if (flags & TILESET_INSIDE) {
      const size = r.u32();
      if (size > r.left) throw new Damaged();
      data = count ? this.pixels(r.part(r.pos, r.pos + size), COMPRESSED_CEL, tileW * tileH * count) : new Uint8Array(0);
    }
    this.tilesets.push({ id, name, tileW, tileH, count, emptyZero: !!(flags & TILESET_EMPTY_ZERO), data });
  }

  /** A cel's pixels in the file's colour depth, or null (with a warning) when they can't be read. */
  private pixels(r: Reader, type: number, count: number): Uint8Array | null {
    const size = count * (this.depth / 8);
    if (type === RAW_CEL) {
      if (r.left < size) {
        this.warn(WARN.damaged);
        return null;
      }
      // a copy: what comes back must not share memory with the file
      return new Uint8Array(r.bytes(size));
    }
    const packed = r.bytes(r.left);
    if (size > packed.length * MAX_INFLATE_RATIO + 1024) {
      this.warn(WARN.damaged);
      return null;
    }
    const out = alloc(size);
    let got: Uint8Array;
    try {
      got = unzlibSync(packed, { out });
    } catch {
      this.warn(WARN.damaged);
      return null;
    }
    if (got.buffer !== out.buffer) out.set(got.subarray(0, size));
    if (got.length < size) {
      this.warn(WARN.damaged);
      if (!got.length) return null;
      // the data stops early: keep what is there, and the rest stays clear
      if (this.depth === 8) out.fill(this.transparentIndex, got.length);
    }
    return out;
  }

  private tagsChunk(r: Reader) {
    const count = r.u16();
    r.skip(8);
    const read: AseTag[] = [];
    for (let i = 0; i < count; i++) {
      const from = r.u16();
      const to = r.u16();
      const direction = DIRECTIONS[r.u8()] ?? 'forward';
      const repeat = r.u16();
      r.skip(6);
      // deprecated: the user data chunk that follows has the real colour
      const color = hexRGB(r.u8(), r.u8(), r.u8());
      r.skip(1);
      read.push({ name: r.str(), from, to, direction, repeat, color });
    }
    // the user data chunks that come next belong to these tags, one each, in order
    this.nextTag = count ? this.tags.length : -1;
    for (const t of read) this.tags.push(t);
  }

  private slice(r: Reader, color: string): AseSlice {
    const count = r.u32();
    const flags = r.u32();
    r.skip(4);
    const name = r.str();
    const byFrame = new Map<number, AseSliceKey>();
    for (let i = 0; i < count; i++) {
      const key: AseSliceKey = { frame: r.u32(), x: r.i32(), y: r.i32(), w: r.u32(), h: r.u32() };
      if (flags & SLICE_NINE) {
        const center = { x: r.i32(), y: r.i32(), w: r.u32(), h: r.u32() };
        // (an empty middle means this key has none)
        if (center.w && center.h) key.center = center;
      }
      if (flags & SLICE_PIVOT) {
        const pivot = { x: r.i32(), y: r.i32() };
        if (pivot.x !== NO_PIVOT || pivot.y !== NO_PIVOT) key.pivot = pivot;
      }
      byFrame.set(key.frame, key);
    }
    return { name, color, keys: [...byFrame.values()].sort((a, b) => a.frame - b.frame) };
  }

  private userData(r: Reader) {
    const flags = r.u32();
    const text = flags & 1 ? r.str() : undefined;
    const rgba = flags & 2 ? [r.u8(), r.u8(), r.u8(), r.u8()] : null;
    // (properties come last, and aren't needed)
    const slice = this.nextSlice;
    if (slice) {
      // a slice has one user data chunk, with its colour
      this.nextSlice = null;
      if (rgba) slice.color = hexRGB(rgba[0], rgba[1], rgba[2]);
      if (text) slice.data = { text };
      return;
    }
    const tag = this.tags[this.nextTag];
    if (tag) {
      this.nextTag = this.nextTag + 1 < this.tags.length ? this.nextTag + 1 : -1;
      if (rgba) tag.color = hexRGB(rgba[0], rgba[1], rgba[2]);
      if (text) tag.data = { text };
      return;
    }
    // a layer's or a cel's (the sprite's own has nothing to carry over); a colour with no alpha is none, as in Aseprite
    const owner = this.nextOwner;
    this.nextOwner = null;
    const data = owner && cleanUserData({ text, color: rgba && rgba[3] ? userColorOf(rgba[0], rgba[1], rgba[2], rgba[3]) : undefined });
    if (owner && data) owner(data);
  }

  finish(head: Pick<AseFile, 'width' | 'height' | 'transparentIndex' | 'grid'>): AseFile {
    const last = this.frames.length - 1;
    for (const t of this.tags) {
      t.from = Math.min(t.from, last);
      t.to = Math.min(Math.max(t.to, t.from), last);
    }
    const slices = this.slices
      .map((s) => ({ ...s, keys: s.keys.filter((k) => k.frame <= last) }))
      .filter((s) => s.keys.length);
    const first = this.palettes[0];
    const grey = this.depth === 8 && !first.length;
    if (grey) this.warn(WARN.noPalette);
    if (this.palettes.some((p) => !samePalette(p, first))) this.warn(WARN.palettes);
    const cels = this.imageCels();
    const { tilesets, tilemaps } = this.tilemapCels();
    return {
      width: head.width,
      height: head.height,
      depth: this.depth,
      frames: this.frames,
      layers: this.layers,
      cels,
      tilesets,
      tilemaps,
      tags: this.tags,
      slices,
      palette: (grey ? GREY_RAMP : first).map(toHex),
      transparentIndex: head.transparentIndex,
      grid: head.grid,
      warnings: [...this.warnings],
      ...(this.flags & GROUP_BLEND_VALID ? { groupsSeparate: true } : {}),
    };
  }

  /** Follows links, leaves out what can't be shown, and converts the rest to RGBA. */
  private imageCels(): AseCel[] {
    const firstAt = new Map<number, StoredCel>();
    for (const c of this.cels) if (!firstAt.has(key(c.layer, c.frame))) firstAt.set(key(c.layer, c.frame), c);
    const luts = new Map<number[], Uint8Array>();
    const out: AseCel[] = [];
    for (const c of this.cels) {
      const layer = this.layers[c.layer];
      if (!layer || layer.type === GROUP_LAYER) {
        this.warn(WARN.notImage);
        continue;
      }
      // a link points at its layer's cel in another frame, which may be a link itself
      let src: StoredCel | undefined = c;
      for (let hops = 0; src?.kind === 'link'; hops++) src = hops < this.cels.length ? firstAt.get(key(c.layer, src.link)) : undefined;
      if (!src) {
        this.warn(WARN.links);
        continue;
      }
      if (src.kind !== 'image') continue;
      const cel: AseCel = {
        layer: c.layer,
        frame: c.frame,
        x: src.x,
        y: src.y,
        opacity: src.opacity,
        width: src.w,
        height: src.h,
        // (an indexed link shares the indices, so it takes its own frame's palette, as in Aseprite)
        rgba: this.toRGBA(src.data, src.w * src.h, layer.background, this.palettes[c.frame], src === c, luts),
      };
      if (src !== c) cel.linkedFrame = src.frame;
      // each frame keeps its own z-index; a linked cel shares its user data, as in Aseprite
      if (c.z) cel.z = c.z;
      const user = c.user ?? src.user;
      if (user) cel.data = user;
      out.push(cel);
    }
    return out;
  }

  /** The tilesets in RGBA, and the tilemap cels whose tileset is there (links followed). */
  private tilemapCels(): { tilesets: AseTileset[]; tilemaps: AseTilemap[] } {
    const luts = new Map<number[], Uint8Array>();
    const tilesets = new Map<number, AseTileset & { shift: number }>();
    for (const t of this.tilesets) {
      if (!t.data) continue;
      const n = t.tileW * t.tileH;
      const rgba = this.toRGBA(t.data, n * t.count, false, this.palettes[0] ?? this.palette, true, luts);
      const first = t.emptyZero ? 1 : 0;
      const tiles: Uint8Array[] = [];
      for (let i = first; i < t.count; i++) tiles.push(rgba.slice(i * n * 4, (i + 1) * n * 4));
      // without an empty tile 0, file tile k is tile k + 1 here
      tilesets.set(t.id, { id: t.id, name: t.name, tileW: t.tileW, tileH: t.tileH, tiles, shift: 1 - first });
    }
    const firstAt = new Map<number, StoredCel>();
    for (const c of this.cels) if (!firstAt.has(key(c.layer, c.frame))) firstAt.set(key(c.layer, c.frame), c);
    const tilemaps: AseTilemap[] = [];
    this.layers.forEach((l) => {
      if (l.type !== TILEMAP_LAYER) return;
      if (l.tileset === undefined || !tilesets.has(l.tileset)) this.warn(WARN.tilemap);
    });
    for (const c of this.cels) {
      const layer = this.layers[c.layer];
      if (layer?.type !== TILEMAP_LAYER) continue;
      const ts = layer.tileset === undefined ? undefined : tilesets.get(layer.tileset);
      if (!ts) continue;
      let src: StoredCel | undefined = c;
      for (let hops = 0; src?.kind === 'link'; hops++) src = hops < this.cels.length ? firstAt.get(key(c.layer, src.link)) : undefined;
      if (!src) {
        this.warn(WARN.links);
        continue;
      }
      if (src.kind !== 'tilemap') continue;
      const n = ts.tiles.length;
      const cells = src.cells.map((v) => {
        const t = (v & TILE_ID_MASK) + ts.shift;
        return v && t <= n ? (t | (v & (TILE_X | TILE_Y | TILE_D))) >>> 0 : 0;
      });
      const m: AseTilemap = { layer: c.layer, frame: c.frame, x: src.x, y: src.y, opacity: src.opacity, width: src.w, height: src.h, cells };
      if (src !== c) m.linkedFrame = src.frame;
      tilemaps.push(m);
    }
    return { tilesets: [...tilesets.values()].map(({ shift: _, ...t }) => t), tilemaps };
  }

  /** `own`: the pixels are this cel's alone, so RGBA ones can be handed over without a copy. */
  private toRGBA(data: Uint8Array, n: number, background: boolean, palette: number[], own: boolean, luts: Map<number[], Uint8Array>) {
    if (this.depth === 32) return own ? data : data.slice();
    const out = alloc(n * 4);
    if (this.depth === 16) {
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        out[j] = out[j + 1] = out[j + 2] = data[i * 2];
        out[j + 3] = data[i * 2 + 1];
      }
      return out;
    }
    let lut = luts.get(palette);
    if (!lut) luts.set(palette, (lut = lookupTable(palette.length ? palette : GREY_RAMP)));
    // the transparent index is clear on every layer but the background
    const clear = background ? -1 : this.transparentIndex;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const k = data[i];
      if (k === clear) continue;
      const p = k * 4;
      out[j] = lut[p];
      out[j + 1] = lut[p + 1];
      out[j + 2] = lut[p + 2];
      out[j + 3] = lut[p + 3];
    }
    return out;
  }
}

const isDepth = (d: number): d is 8 | 16 | 32 => d === 8 || d === 16 || d === 32;

/** True when the bytes start like an Aseprite file (magic 0xA5E0 at offset 4). */
export function isAseprite(bytes: Uint8Array): boolean {
  return bytes.length >= 6 && (bytes[4] | (bytes[5] << 8)) === FILE_MAGIC;
}

/** Parses an .aseprite / .ase file. Throws an Error with a short, user-facing message for files it cannot read. */
export function readAseprite(bytes: Uint8Array): AseFile {
  if (!isAseprite(bytes)) throw new Error('This is not an Aseprite file.');
  if (bytes.length < HEADER_SIZE) throw incomplete();
  const file = new Reader(bytes);
  const head = file.part(0, HEADER_SIZE);
  head.skip(6); // file size (the real length is what counts) and magic
  const frameCount = head.u16();
  const width = head.u16();
  const height = head.u16();
  const depth = head.u16();
  const flags = head.u32();
  const speed = head.u16(); // deprecated, but what Aseprite uses for frames without a duration
  head.skip(8);
  const transparentIndex = head.u8();
  head.skip(5); // reserved, then the number of colours (the palette chunks have them)
  const pixelW = head.u8();
  const pixelH = head.u8();
  const grid = { x: head.i16(), y: head.i16(), w: head.u16(), h: head.u16() };
  if (!isDepth(depth)) throw new Error(`This Aseprite file uses an unknown color depth (${depth} bits per pixel).`);
  if (!width || !height) throw new Error('This Aseprite file has an empty canvas.');
  if (!frameCount) throw new Error('This Aseprite file has no frames.');

  const parser = new Parser(depth, flags, transparentIndex);
  let pos = HEADER_SIZE;
  for (let f = 0; f < frameCount; f++) {
    if (f > 0 && pos === bytes.length) {
      // the file stops cleanly between frames: keep the ones that are there
      parser.warn(`The file ends early: only ${f} of its ${frameCount} frames were read.`);
      break;
    }
    if (pos + FRAME_HEADER_SIZE > bytes.length) throw incomplete(f);
    const fh = file.part(pos, pos + FRAME_HEADER_SIZE);
    const size = fh.u32();
    if (fh.u16() !== FRAME_MAGIC || size < FRAME_HEADER_SIZE) throw damagedFile(f);
    if (pos + size > bytes.length) throw incomplete(f);
    const oldCount = fh.u16();
    const duration = fh.u16();
    fh.skip(2);
    const newCount = fh.u32();
    const end = pos + size;
    let at = pos + FRAME_HEADER_SIZE;
    // the 32-bit count, or the old 16-bit one when that's 0; either way never past the end of the frame
    for (let n = newCount || oldCount; n > 0 && at + CHUNK_HEADER_SIZE <= end; n--) {
      const ch = file.part(at, end);
      const chunkSize = ch.u32();
      const type = ch.u16();
      if (chunkSize < CHUNK_HEADER_SIZE || at + chunkSize > end) throw damagedFile(f);
      parser.chunk(type, file.part(at + CHUNK_HEADER_SIZE, at + chunkSize), f);
      at += chunkSize;
    }
    parser.endFrame(duration || speed || 100);
    pos = end;
  }
  const out = parser.finish({ width, height, transparentIndex, grid: grid.w && grid.h ? grid : null });
  if (pixelW && pixelH && pixelW !== pixelH) out.pixelRatio = { w: pixelW, h: pixelH };
  return out;
}

/** A cel opacity byte as Maginetic keeps it (0–1), and back. */
export const celOpacityFromByte = (b: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(b) ? b : 255))) / 255;
export const celOpacityToByte = (v: number | undefined) => Math.max(0, Math.min(255, Math.round((v ?? 1) * 255)));

// ---------- writing ----------

export interface AseWriteLayer {
  name: string;
  visible: boolean;
  opacity: number;
  blend: number;
  /** Aseprite's reference layer: shown while drawing, left out of exports. */
  reference?: boolean;
  /** Locked: written without the Editable flag, as Aseprite saves its padlock. */
  locked?: boolean;
  /** A tilemap layer using this tileset (an index into AseWriteInput.tilesets). Its cels give tiles, not pixels. */
  tileset?: number;
  /** A group: the layers after it with a child level one deeper are its own. */
  group?: boolean;
  /** How deep in groups the layer sits (0: the top level). */
  childLevel?: number;
  /** A group folded shut. */
  collapsed?: boolean;
  /** New frames link the layer's cel. */
  continuous?: boolean;
  /** User Data, written in a user data chunk after the layer's. */
  data?: UserData;
}

export interface AseWriteCel {
  layer: number;
  frame: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rgba: Uint8Array;
  opacity?: number;
  /** Write a linked cel pointing at this earlier frame of the same layer instead of pixels (rgba is ignored). */
  linkTo?: number;
  /** A tilemap layer's cel: tile numbers as in AseTilemap, with (x, y) the first tile's place (rgba is ignored). */
  tiles?: { width: number; height: number; cells: Uint32Array };
  /** The cel's z-index (Aseprite 1.3); missing: 0. */
  z?: number;
  /** User Data, written in a user data chunk after the cel's. */
  data?: UserData;
}

export interface AseWriteInput {
  width: number;
  height: number;
  frames: { duration: number }[];
  /** Bottom to top: image layers, tilemap layers where a tileset is given, and groups, each before its own layers. */
  layers: AseWriteLayer[];
  /** Header flag 2: the groups' blend modes and opacity count, and groups are put together on their own first. */
  groupsSeparate?: boolean;
  cels: AseWriteCel[];
  /** `repeat` is how many times the tag plays (0 or missing: forever). */
  tags: { name: string; from: number; to: number; direction: AseDirection; color: string; repeat?: number; text?: string }[];
  /** Slices, written in the first frame with a user data chunk each for the colour. Keys past the last frame are left out. */
  slices?: AseSlice[];
  /** Up to 256 '#rrggbb' colours, written as a palette chunk (and an old 0x0004 chunk for old readers). Optional. */
  palette?: string[];
  grid?: { w: number; h: number };
  /** Pixel width and height for the header (each 1 to 255): how each pixel shows. Square when left out. */
  pixelRatio?: { w: number; h: number };
  /** Tilesets for tilemap layers: tiles 1, 2… as RGBA (the empty tile 0 is added). */
  tilesets?: { name: string; tileW: number; tileH: number; tiles: Uint8Array[] }[];
  /**
   * Writes an Indexed Color file (a byte a pixel) instead of RGBA: cels and tiles as places in `palette`, colours not
   * in it mapped to the nearest, and clear pixels at place `transparent` (see planIndexed).
   */
  indexed?: { transparent: number };
  /** Writes a Grayscale file (a grey value and an alpha a pixel, the grey being each pixel's luma) instead of RGBA. */
  grayscale?: boolean;
}

/** A little-endian byte buffer that grows as it's written. */
class Writer {
  private buf = new Uint8Array(1 << 16);
  private view = new DataView(this.buf.buffer);
  pos = 0;

  private room(n: number) {
    if (this.pos + n <= this.buf.length) return;
    const bigger = new Uint8Array(Math.max(this.buf.length * 2, this.pos + n));
    bigger.set(this.buf.subarray(0, this.pos));
    this.buf = bigger;
    this.view = new DataView(bigger.buffer);
  }

  u8(v: number) {
    this.room(1);
    this.buf[this.pos++] = v;
  }
  u16(v: number) {
    this.room(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }
  i16(v: number) {
    this.room(2);
    this.view.setInt16(this.pos, v, true);
    this.pos += 2;
  }
  u32(v: number) {
    this.room(4);
    this.view.setUint32(this.pos, v, true);
    this.pos += 4;
  }
  i32(v: number) {
    this.room(4);
    this.view.setInt32(this.pos, v, true);
    this.pos += 4;
  }
  /** (The buffer starts zeroed and is never rewound.) */
  zeros(n: number) {
    this.room(n);
    this.pos += n;
  }
  bytes(b: Uint8Array) {
    this.room(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  /** A STRING: WORD byte count, then UTF-8, cut to 65535 bytes between characters. */
  str(s: string) {
    const b = strToU8(s);
    let n = Math.min(b.length, 0xffff);
    while (n < b.length && (b[n] & 0xc0) === 0x80) n--;
    this.u16(n);
    this.bytes(b.subarray(0, n));
  }
  setU16(at: number, v: number) {
    this.view.setUint16(at, v, true);
  }
  setU32(at: number, v: number) {
    this.view.setUint32(at, v, true);
  }
  result() {
    return this.buf.slice(0, this.pos);
  }
}

/** '#rgb', '#rrggbb' or '#rrggbbaa' as [r, g, b, a]; anything else is opaque black. */
function parseColor(s: string): [number, number, number, number] {
  let hex = s.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return [0, 0, 0, 255];
  const v = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [v(0), v(2), v(4), hex.length === 8 ? v(6) : 255];
}

const isIndex = (v: number, n: number) => Number.isInteger(v) && v >= 0 && v < n;
const isWord = (v: number) => isIndex(v, 0x10000);
const isShort = (v: number) => v >= -0x8000 && v <= 0x7fff;
const clampInt = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);
const toByte = (v: number) => (Number.isFinite(v) ? clampInt(v, 0, 255) : 255);
const toLong = (v: number) => clampInt(v, -0x80000000, 0x7fffffff);
const toDword = (v: number) => clampInt(v, 0, 0xffffffff);

function check(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

/** RGBA pixels as Aseprite's Grayscale ones: a grey (the luma) and an alpha each. */
function grayPixels(rgba: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3];
    if (!a) continue;
    out[i * 2] = grayOf(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    out[i * 2 + 1] = a;
  }
  return out;
}

/**
 * Writes a 32-bit RGBA Aseprite file with zlib-compressed cels (or a 16-bit Grayscale or an 8-bit Indexed Color one,
 * see AseWriteInput.grayscale and .indexed).
 */
export function writeAseprite(input: AseWriteInput): Uint8Array {
  const { width, height, frames, layers, cels, tags } = input;
  check(isWord(width) && isWord(height) && width > 0 && height > 0, 'An Aseprite file must be 1 to 65535 pixels wide and high.');
  check(frames.length > 0 && frames.length <= 0xffff, 'An Aseprite file must have 1 to 65535 frames.');
  check(layers.length <= 0xffff && tags.length <= 0xffff, 'An Aseprite file can have at most 65535 layers and 65535 tags.');
  const tilesets = input.tilesets ?? [];
  for (const t of tilesets) check(isWord(t.tileW) && isWord(t.tileH) && t.tileW > 0 && t.tileH > 0 && t.tiles.every((x) => x.length >= t.tileW * t.tileH * 4), 'A tileset has tiles of the wrong size.');
  for (const l of layers) check(l.tileset === undefined || isIndex(l.tileset, tilesets.length), 'A tilemap layer uses a tileset that does not exist.');
  const celAt = new Set(cels.map((c) => key(c.layer, c.frame)));
  for (const c of cels) {
    check(isIndex(c.layer, layers.length) && isIndex(c.frame, frames.length), 'A cel is on a layer or frame that does not exist.');
    check(isShort(Math.round(c.x)) && isShort(Math.round(c.y)), 'A cel is too far off the canvas for an Aseprite file.');
    if (c.linkTo !== undefined) {
      check(isIndex(c.linkTo, c.frame) && celAt.has(key(c.layer, c.linkTo)), 'A linked cel must point at an earlier frame of its layer that has a cel.');
    } else if (layers[c.layer].tileset !== undefined) {
      check(!!c.tiles && isWord(c.tiles.width) && isWord(c.tiles.height) && c.tiles.cells.length >= c.tiles.width * c.tiles.height, 'A tilemap cel needs its tiles.');
    } else {
      check(isWord(c.width) && isWord(c.height), 'A cel is too large for an Aseprite file.');
      check(c.rgba.length >= c.width * c.height * 4, 'A cel has fewer pixels than its size needs.');
    }
  }
  // 0 and nonsense mean the usual 100 ms
  const durations = frames.map((f) => {
    const ms = Math.round(f.duration);
    return ms >= 1 ? Math.min(ms, 0xffff) : 100;
  });
  const palette = (input.palette ?? []).slice(0, 0xffff).map(parseColor);
  const byFrame = frames.map((): AseWriteCel[] => []);
  for (const c of cels) byFrame[c.frame].push(c);
  // Indexed Color: pixels go out as palette places
  const indexed = input.indexed;
  if (indexed) check(palette.length > 0 && palette.length <= 256 && isIndex(indexed.transparent, palette.length), 'An indexed Aseprite file needs a palette of 1 to 256 colors with its transparent index in it.');
  const plan = indexed && { colors: palette.map(([r, g, b]) => ({ r, g, b })), transparent: indexed.transparent, added: false };
  const pixelsOut = (rgba: Uint8Array, w: number, h: number) =>
    plan ? indexPixels({ width: w, height: h, data: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, w * h * 4) }, plan) : input.grayscale ? grayPixels(rgba, w * h) : rgba;

  const out = new Writer();
  out.u32(0); // file size, filled in at the end
  out.u16(FILE_MAGIC);
  out.u16(frames.length);
  out.u16(width);
  out.u16(height);
  out.u16(indexed ? 8 : input.grayscale ? 16 : 32); // Indexed Color, Grayscale or RGBA
  out.u32(LAYER_OPACITY_VALID | (input.groupsSeparate ? GROUP_BLEND_VALID : 0));
  out.u16(durations[0]); // speed: deprecated, the first frame's duration for old readers
  out.zeros(8);
  out.u8(indexed?.transparent ?? 0); // transparent index (indexed files only)
  out.zeros(3);
  out.u16(palette.length);
  // pixel width and height: how each pixel shows (1 and 1 for square pixels)
  out.u8(clampInt(input.pixelRatio?.w ?? 1, 1, 255));
  out.u8(clampInt(input.pixelRatio?.h ?? 1, 1, 255));
  out.i16(0); // grid origin
  out.i16(0);
  out.u16(clampInt(input.grid?.w ?? 16, 0, 0xffff));
  out.u16(clampInt(input.grid?.h ?? 16, 0, 0xffff));
  out.zeros(84);

  byFrame.forEach((frameCels, f) => {
    const start = out.pos;
    out.zeros(FRAME_HEADER_SIZE); // filled in once the chunks are counted
    let chunks = 0;
    const chunk = (type: number, body: () => void) => {
      const at = out.pos;
      out.zeros(CHUNK_HEADER_SIZE);
      body();
      out.setU32(at, out.pos - at);
      out.setU16(at + 4, type);
      chunks++;
    };
    /** A user data chunk (for the chunk just written): text and a colour, each if there is one. */
    const userData = (text: string | undefined, color: string | undefined) =>
      chunk(USER_DATA_CHUNK, () => {
        out.u32((text ? 1 : 0) | (color ? 2 : 0));
        if (text) out.str(text);
        if (color) for (const b of parseColor(color)) out.u8(b);
      });
    const ownData = (d: UserData | undefined) => {
      const u = cleanUserData(d);
      if (u) userData(u.text, u.color);
    };

    if (f === 0) {
      chunk(COLOR_PROFILE_CHUNK, () => {
        out.u16(1); // sRGB
        out.u16(0); // no special gamma…
        out.u32(0); // …so no gamma value
        out.zeros(8);
      });
      if (palette.length) {
        // the old chunk first, for readers from before the new one (Aseprite reads both, and the new one wins)
        chunk(OLD_PALETTE, () => {
          const old = palette.slice(0, 256);
          out.u16(1); // one packet…
          out.u8(0); // …skipping no entries…
          out.u8(old.length & 255); // …with this many colours (0 means 256)
          for (const [r, g, b] of old) {
            out.u8(r);
            out.u8(g);
            out.u8(b);
          }
        });
        chunk(PALETTE_CHUNK, () => {
          out.u32(palette.length);
          out.u32(0); // first and last index changed
          out.u32(palette.length - 1);
          out.zeros(8);
          for (const [r, g, b, a] of palette) {
            out.u16(0); // no name
            out.u8(r);
            out.u8(g);
            out.u8(b);
            out.u8(a);
          }
        });
      }
      // tilesets before the layers that use them
      tilesets.forEach((t, i) => {
        chunk(TILESET_CHUNK, () => {
          out.u32(i);
          out.u32(TILESET_INSIDE | TILESET_EMPTY_ZERO | TILESET_MATCH_X | TILESET_MATCH_Y);
          out.u32(t.tiles.length + 1);
          out.u16(t.tileW);
          out.u16(t.tileH);
          out.i16(1); // base index: the editor numbers tiles from 1
          out.zeros(14);
          out.str(t.name);
          // one image, tile under tile, starting with the empty tile 0
          const n = t.tileW * t.tileH * 4;
          const img = new Uint8Array(n * (t.tiles.length + 1));
          t.tiles.forEach((tile, k) => img.set(tile.subarray(0, n), (k + 1) * n));
          const z = zlibSync(pixelsOut(img, t.tileW, t.tileH * (t.tiles.length + 1)));
          out.u32(z.length);
          out.bytes(z);
        });
      });
      for (const l of layers) {
        chunk(LAYER_CHUNK, () => {
          out.u16((l.visible ? VISIBLE : 0) | (l.locked ? 0 : EDITABLE) | (l.reference ? REFERENCE : 0) | (l.group && l.collapsed ? COLLAPSED : 0) | (l.continuous ? CONTINUOUS : 0));
          out.u16(l.group ? GROUP_LAYER : l.tileset !== undefined ? TILEMAP_LAYER : 0); // image, group or tilemap layer
          out.u16(clampInt(l.childLevel ?? 0, 0, 0xffff)); // child level
          out.zeros(4); // default width and height (ignored)
          out.u16(isIndex(l.blend, ASE_BLEND_MODES.length) ? l.blend : 0);
          out.u8(toByte(l.opacity));
          out.zeros(3);
          out.str(l.name);
          if (l.tileset !== undefined && !l.group) out.u32(l.tileset);
        });
        ownData(l.data);
      }
      if (tags.length) {
        chunk(TAGS_CHUNK, () => {
          out.u16(tags.length);
          out.zeros(8);
          for (const t of tags) {
            const from = clampInt(Math.min(t.from, t.to), 0, frames.length - 1);
            out.u16(from);
            out.u16(clampInt(Math.max(t.from, t.to), from, frames.length - 1));
            out.u8(Math.max(0, DIRECTIONS.indexOf(t.direction)));
            out.u16(clampInt(t.repeat ?? 0, 0, 65535)); // 0 plays forever
            out.zeros(6);
            const [r, g, b] = parseColor(t.color); // deprecated, for old readers
            out.u8(r);
            out.u8(g);
            out.u8(b);
            out.u8(0);
            out.str(t.name);
          }
        });
        // one user data chunk per tag, in the same order, with the colour newer readers use (and the tag's text)
        for (const t of tags) userData(t.text || undefined, parseColor(t.color).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').replace(/^/, '#'));
      }
      for (const sl of input.slices ?? []) {
        const byFrame = new Map<number, AseSliceKey>();
        for (const k of sl.keys) if (isIndex(k.frame, frames.length)) byFrame.set(k.frame, k);
        const keys = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
        if (!keys.length) continue;
        let flags = 0;
        for (const k of keys) {
          if (k.center && k.center.w > 0 && k.center.h > 0) flags |= SLICE_NINE;
          if (k.pivot) flags |= SLICE_PIVOT;
        }
        chunk(SLICE_CHUNK, () => {
          out.u32(keys.length);
          out.u32(flags);
          out.u32(0); // reserved
          out.str(sl.name);
          for (const k of keys) {
            out.u32(k.frame);
            out.i32(toLong(k.x));
            out.i32(toLong(k.y));
            out.u32(toDword(k.w));
            out.u32(toDword(k.h));
            if (flags & SLICE_NINE) {
              // (a key without a middle gets an empty one, which reads back as none)
              const c = k.center && k.center.w > 0 && k.center.h > 0 ? k.center : { x: 0, y: 0, w: 0, h: 0 };
              out.i32(toLong(c.x));
              out.i32(toLong(c.y));
              out.u32(toDword(c.w));
              out.u32(toDword(c.h));
            }
            if (flags & SLICE_PIVOT) {
              out.i32(k.pivot ? toLong(k.pivot.x) : NO_PIVOT);
              out.i32(k.pivot ? toLong(k.pivot.y) : NO_PIVOT);
            }
          }
        });
        userData(cleanUserData(sl.data)?.text, `#${parseColor(sl.color).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`);
      }
    }

    for (const c of frameCels) {
      chunk(CEL_CHUNK, () => {
        const link = c.linkTo;
        out.u16(c.layer);
        out.i16(Math.round(c.x));
        out.i16(Math.round(c.y));
        out.u8(toByte(c.opacity ?? 255));
        out.u16(link !== undefined ? LINKED_CEL : c.tiles ? TILEMAP_CEL : COMPRESSED_CEL);
        out.i16(clampInt(c.z ?? 0, -0x8000, 0x7fff)); // z-index (Aseprite 1.3)
        out.zeros(5);
        if (link !== undefined) {
          out.u16(link);
        } else if (c.tiles) {
          const { width: w, height: h, cells } = c.tiles;
          out.u16(w);
          out.u16(h);
          out.u16(32); // bits per tile
          out.u32(TILE_ID_MASK);
          out.u32(TILE_X);
          out.u32(TILE_Y);
          out.u32(TILE_D);
          out.zeros(10);
          const raw = new Uint8Array(w * h * 4);
          const view = new DataView(raw.buffer);
          for (let i = 0; i < w * h; i++) view.setUint32(i * 4, cells[i] >>> 0, true);
          out.bytes(zlibSync(raw));
        } else {
          out.u16(c.width);
          out.u16(c.height);
          out.bytes(zlibSync(pixelsOut(c.rgba.subarray(0, c.width * c.height * 4), c.width, c.height)));
        }
      });
      ownData(c.data);
    }

    out.setU32(start, out.pos - start);
    out.setU16(start + 4, FRAME_MAGIC);
    out.setU16(start + 6, Math.min(chunks, 0xffff)); // 0xffff: "see the 32-bit count"
    out.setU16(start + 8, durations[f]);
    out.setU32(start + 12, chunks);
  });
  out.setU32(0, out.pos);
  return out.result();
}
