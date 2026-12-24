import { strToU8, unzlibSync, zlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { isAseprite, readAseprite, writeAseprite, type AseFile, type AseWriteInput } from '../../src/io/aseprite';

// ---------- hand-made files, built without the writer ----------

/** Little-endian bytes. */
class Bytes {
  readonly a: number[] = [];
  u8(...v: number[]) {
    for (const x of v) this.a.push(x & 255);
    return this;
  }
  /** WORDs, or SHORTs (negative numbers come out as two's complement). */
  u16(...v: number[]) {
    for (const x of v) this.a.push(x & 255, (x >> 8) & 255);
    return this;
  }
  u32(...v: number[]) {
    for (const x of v) this.a.push(x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24);
    return this;
  }
  zeros(n: number) {
    for (let i = 0; i < n; i++) this.a.push(0);
    return this;
  }
  bytes(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.a.push(b[i]);
    return this;
  }
  /** A STRING: WORD byte count, then UTF-8. */
  str(s: string) {
    const b = strToU8(s);
    return this.u16(b.length).bytes(b);
  }
}

const chunk = (type: number, body: Bytes) => new Bytes().u32(6 + body.a.length).u16(type).bytes(body.a);

interface FileSpec {
  depth: number;
  width?: number;
  height?: number;
  /** Header flags: 1 (layer opacity is valid) unless given. */
  flags?: number;
  transparent?: number;
  speed?: number;
  pixelRatio?: [number, number];
  /** oldCountOnly: a 0 in the 32-bit chunk count, as files from before it existed have. */
  frames: { duration?: number; oldCountOnly?: boolean; chunks: Bytes[] }[];
}

/** A whole file: the 128-byte header, then each frame's header and chunks. */
function aseFile(s: FileSpec): Uint8Array {
  const frames = s.frames.map((f) => {
    const body = new Bytes();
    for (const c of f.chunks) body.bytes(c.a);
    const n = f.chunks.length;
    return new Bytes()
      .u32(16 + body.a.length)
      .u16(0xf1fa, n, f.duration ?? 100)
      .zeros(2)
      .u32(f.oldCountOnly ? 0 : n)
      .bytes(body.a);
  });
  const header = new Bytes()
    .u32(128 + frames.reduce((sum, f) => sum + f.a.length, 0))
    .u16(0xa5e0, s.frames.length, s.width ?? 4, s.height ?? 4, s.depth)
    .u32(s.flags ?? 1)
    .u16(s.speed ?? 100)
    .u32(0, 0)
    .u8(s.transparent ?? 0)
    .zeros(3)
    .u16(0) // number of colours
    .u8(...(s.pixelRatio ?? [1, 1]))
    .u16(0, 0, 16, 16) // grid
    .zeros(84);
  expect(header.a.length).toBe(128);
  return Uint8Array.from([...header.a, ...frames.flatMap((f) => f.a)]);
}

interface LayerSpec {
  flags?: number;
  type?: number;
  level?: number;
  blend?: number;
  opacity?: number;
  /** Bytes after the name: a tilemap's tileset index, a UUID. */
  tail?: number[];
}
const layer = (name: string, o: LayerSpec = {}) =>
  chunk(0x2004, new Bytes().u16(o.flags ?? 3, o.type ?? 0, o.level ?? 0, 0, 0, o.blend ?? 0).u8(o.opacity ?? 255).zeros(3).str(name).bytes(o.tail ?? []));

interface CelSpec {
  x?: number;
  y?: number;
  opacity?: number;
  z?: number;
}
const celHeader = (layerIndex: number, type: number, o: CelSpec) =>
  new Bytes().u16(layerIndex, o.x ?? 0, o.y ?? 0).u8(o.opacity ?? 255).u16(type, o.z ?? 0).zeros(5);
const rawCel = (layerIndex: number, w: number, h: number, pixels: number[], o: CelSpec = {}) =>
  chunk(0x2005, celHeader(layerIndex, 0, o).u16(w, h).bytes(pixels));
const zlibCel = (layerIndex: number, w: number, h: number, pixels: number[], o: CelSpec = {}) =>
  chunk(0x2005, celHeader(layerIndex, 2, o).u16(w, h).bytes(zlibSync(Uint8Array.from(pixels))));
const linkedCel = (layerIndex: number, frame: number, o: CelSpec = {}) => chunk(0x2005, celHeader(layerIndex, 1, o).u16(frame));
/** A 2×2 compressed tilemap cel: 32-bit tiles, the bitmasks Aseprite writes, 10 reserved bytes, then zlib data. */
const tilemapCel = (layerIndex: number, tiles: number[] = [0, 0, 0, 0]) =>
  chunk(
    0x2005,
    celHeader(layerIndex, 3, {}).u16(2, 2, 32).u32(0x1fffffff, 0x20000000, 0x40000000, 0x80000000).zeros(10).bytes(zlibSync(Uint8Array.from(new Bytes().u32(...tiles).a))),
  );
/** A tileset chunk with its tiles inside (flags 2 and 4: tile 0 is the empty tile), tile under tile in one image. */
const tilesetChunk = (id: number, w: number, h: number, tiles: number[][]) =>
  chunk(
    0x2023,
    new Bytes()
      .u32(id, 2 | 4, tiles.length + 1)
      .u16(w, h, 1)
      .zeros(14)
      .str('Tileset')
      .u32(zlibSync(Uint8Array.from([...new Array<number>(w * h * 4).fill(0), ...tiles.flat()])).length)
      .bytes(zlibSync(Uint8Array.from([...new Array<number>(w * h * 4).fill(0), ...tiles.flat()]))),
  );

/** A 0x2019 palette chunk from index 0; a fifth item names the colour. */
const palette = (colors: [number, number, number, number, string?][]) => {
  const b = new Bytes().u32(colors.length, 0, colors.length - 1).zeros(8);
  for (const [r, g, bl, a, name] of colors) {
    b.u16(name === undefined ? 0 : 1).u8(r, g, bl, a);
    if (name !== undefined) b.str(name);
  }
  return chunk(0x2019, b);
};

/** An old palette chunk: packets of [entries to skip, colours]. */
const oldPalette = (type: number, packets: [number, number[][]][]) => {
  const b = new Bytes().u16(packets.length);
  for (const [skip, colors] of packets) b.u8(skip, colors.length & 255, ...colors.flat());
  return chunk(type, b);
};

interface TagSpec {
  from: number;
  to: number;
  dir: number;
  repeat: number;
  rgb: number[];
  name: string;
}
const tagsChunk = (tags: TagSpec[]) => {
  const b = new Bytes().u16(tags.length).zeros(8);
  for (const t of tags) b.u16(t.from, t.to).u8(t.dir).u16(t.repeat).zeros(6).u8(...t.rgb, 0).str(t.name);
  return chunk(0x2018, b);
};

const userData = (o: { text?: string; color?: number[]; properties?: boolean }) => {
  const b = new Bytes().u32((o.text === undefined ? 0 : 1) | (o.color ? 2 : 0) | (o.properties ? 4 : 0));
  if (o.text !== undefined) b.str(o.text);
  if (o.color) b.u8(...o.color);
  // one map holding one boolean: size (counting these first two DWORDs), map count, key, property count, name, type, value
  if (o.properties) b.u32(26, 1, 0, 1).str('solid').u16(1).u8(1);
  return chunk(0x2020, b);
};

interface ChunkPos {
  type: number;
  at: number;
  size: number;
}

/** A file's frames and chunks, found without the reader. */
function layout(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames: { end: number; duration: number; oldCount: number; newCount: number; chunks: ChunkPos[] }[] = [];
  let p = 128;
  for (let f = 0; f < v.getUint16(6, true); f++) {
    const end = p + v.getUint32(p, true);
    expect(v.getUint16(p + 4, true)).toBe(0xf1fa);
    const chunks: ChunkPos[] = [];
    for (let at = p + 16; at < end; at += v.getUint32(at, true)) chunks.push({ type: v.getUint16(at + 4, true), at, size: v.getUint32(at, true) });
    frames.push({ end, duration: v.getUint16(p + 8, true), oldCount: v.getUint16(p + 6, true), newCount: v.getUint32(p + 12, true), chunks });
    p = end;
  }
  expect(p).toBe(bytes.length);
  return frames;
}

/** The file, or the Error it threw. */
function tryRead(bytes: Uint8Array): AseFile | Error {
  try {
    return readAseprite(bytes);
  } catch (e) {
    return e as Error;
  }
}

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR = [0, 0, 0, 0];

/** Distinct, repeatable pixel bytes. */
const pixels = (w: number, h: number, seed: number) => Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 37 + seed * 101) & 255);

const input: AseWriteInput = {
  width: 6,
  height: 5,
  frames: [{ duration: 100 }, { duration: 250 }, { duration: 40 }],
  layers: [
    { name: 'Background', visible: true, opacity: 255, blend: 0 },
    { name: 'Ombre légère', visible: false, opacity: 128, blend: 16 },
  ],
  cels: [
    { layer: 0, frame: 0, x: 0, y: 0, width: 6, height: 5, rgba: pixels(6, 5, 1) },
    { layer: 1, frame: 0, x: -2, y: 3, width: 3, height: 2, rgba: pixels(3, 2, 2), opacity: 200 },
    { layer: 0, frame: 1, x: 0, y: 0, width: 6, height: 5, rgba: new Uint8Array(0), linkTo: 0 },
    { layer: 1, frame: 1, x: 4, y: -1, width: 2, height: 2, rgba: pixels(2, 2, 3) },
    { layer: 1, frame: 2, x: 5, y: 4, width: 1, height: 1, rgba: Uint8Array.of(9, 8, 7, 0), opacity: 0 },
  ],
  tags: [
    { name: 'Idle', from: 0, to: 1, direction: 'pingpong', color: '#ff8000' },
    { name: 'Blink', from: 2, to: 2, direction: 'pingpong-reverse', color: '#0080ff' },
  ],
  palette: ['#000000', '#ff0000', '#00ff00', '#123456'],
  grid: { w: 8, h: 4 },
};

describe('writeAseprite and readAseprite', () => {
  it('round-trip layers, cels (a linked one too), tags, palette, durations and grid', () => {
    const file = readAseprite(writeAseprite(input));
    const expected: AseFile = {
      width: 6,
      height: 5,
      depth: 32,
      frames: [{ duration: 100 }, { duration: 250 }, { duration: 40 }],
      layers: [
        { name: 'Background', type: 0, childLevel: 0, visible: true, background: false, reference: false, locked: false, blend: 0, opacity: 255 },
        { name: 'Ombre légère', type: 0, childLevel: 0, visible: false, background: false, reference: false, locked: false, blend: 16, opacity: 128 },
      ],
      cels: [
        { layer: 0, frame: 0, x: 0, y: 0, opacity: 255, width: 6, height: 5, rgba: pixels(6, 5, 1) },
        { layer: 1, frame: 0, x: -2, y: 3, opacity: 200, width: 3, height: 2, rgba: pixels(3, 2, 2) },
        { layer: 0, frame: 1, x: 0, y: 0, opacity: 255, width: 6, height: 5, rgba: pixels(6, 5, 1), linkedFrame: 0 },
        { layer: 1, frame: 1, x: 4, y: -1, opacity: 255, width: 2, height: 2, rgba: pixels(2, 2, 3) },
        { layer: 1, frame: 2, x: 5, y: 4, opacity: 0, width: 1, height: 1, rgba: Uint8Array.of(9, 8, 7, 0) },
      ],
      tags: [
        { name: 'Idle', from: 0, to: 1, direction: 'pingpong', repeat: 0, color: '#ff8000' },
        { name: 'Blink', from: 2, to: 2, direction: 'pingpong-reverse', repeat: 0, color: '#0080ff' },
      ],
      slices: [],
      palette: ['#000000', '#ff0000', '#00ff00', '#123456'],
      transparentIndex: 0,
      grid: { x: 0, y: 0, w: 8, h: 4 },
      tilesets: [],
      tilemaps: [],
      warnings: [],
    };
    expect(file).toEqual(expected);
    // the linked cel has a copy of the pixels, not the same array
    expect(file.cels[2].rgba).not.toBe(file.cels[0].rgba);
  });

  it('read a file that sits part-way into a bigger buffer', () => {
    const bytes = writeAseprite(input);
    const bigger = new Uint8Array(bytes.length + 7);
    bigger.set(bytes, 5);
    expect(readAseprite(bigger.subarray(5, 5 + bytes.length))).toEqual(readAseprite(bytes));
  });
});

describe('writeAseprite', () => {
  it('writes the header and chunks as the spec lays them out', () => {
    const bytes = writeAseprite(input);
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(0, true)).toBe(bytes.length);
    expect([0, 1, 2, 3, 4].map((i) => v.getUint16(4 + i * 2, true))).toEqual([0xa5e0, 3, 6, 5, 32]); // magic, frames, size, depth
    expect(v.getUint32(14, true)).toBe(1); // layer opacity is valid
    expect(v.getUint16(18, true)).toBe(100); // speed: the first frame's duration
    expect(bytes[28]).toBe(0); // transparent index
    expect(v.getUint16(32, true)).toBe(4); // number of colours
    expect([bytes[34], bytes[35]]).toEqual([1, 1]); // square pixels
    expect([v.getInt16(36, true), v.getInt16(38, true), v.getUint16(40, true), v.getUint16(42, true)]).toEqual([0, 0, 8, 4]); // grid
    expect(bytes.subarray(44, 128).every((b) => b === 0)).toBe(true);

    const frames = layout(bytes);
    expect(frames.map((f) => f.duration)).toEqual([100, 250, 40]);
    expect(frames.map((f) => f.chunks.map((c) => c.type))).toEqual([
      [0x2007, 0x0004, 0x2019, 0x2004, 0x2004, 0x2018, 0x2020, 0x2020, 0x2005, 0x2005],
      [0x2005, 0x2005],
      [0x2005],
    ]);
    for (const f of frames) expect([f.oldCount, f.newCount]).toEqual([f.chunks.length, f.chunks.length]);

    const body = (c: ChunkPos) => [...bytes.subarray(c.at + 6, c.at + c.size)];
    const [profile, oldPal, newPal, layer0, layer1, tags, tagData0, tagData1, cel0] = frames[0].chunks;
    expect(body(profile)).toEqual(new Bytes().u16(1, 0).u32(0).zeros(8).a); // sRGB, no fixed gamma
    expect(body(oldPal)).toEqual(new Bytes().u16(1).u8(0, 4).u8(0, 0, 0, 255, 0, 0, 0, 255, 0, 0x12, 0x34, 0x56).a);
    expect(body(newPal)).toEqual(
      new Bytes().u32(4, 0, 3).zeros(8).u16(0).u8(0, 0, 0, 255).u16(0).u8(255, 0, 0, 255).u16(0).u8(0, 255, 0, 255).u16(0).u8(0x12, 0x34, 0x56, 255).a,
    );
    expect(body(layer0)).toEqual(new Bytes().u16(3, 0, 0, 0, 0, 0).u8(255).zeros(3).str('Background').a); // visible + editable
    expect(body(layer1)).toEqual(new Bytes().u16(2, 0, 0, 0, 0, 16).u8(128).zeros(3).str('Ombre légère').a); // editable only
    const idle = new Bytes().u16(0, 1).u8(2).u16(0).zeros(6).u8(255, 128, 0, 0).str('Idle').a; // from, to, ping-pong, repeat, RGB
    const blink = new Bytes().u16(2, 2).u8(3).u16(0).zeros(6).u8(0, 128, 255, 0).str('Blink').a; // ping-pong reverse
    expect(body(tags)).toEqual(new Bytes().u16(2).zeros(8).bytes(idle).bytes(blink).a);
    expect(body(tagData0)).toEqual(new Bytes().u32(2).u8(255, 128, 0, 255).a);
    expect(body(tagData1)).toEqual(new Bytes().u32(2).u8(0, 128, 255, 255).a);
    // a zlib-compressed cel, and in frame 1 a linked one
    expect(body(cel0).slice(0, 20)).toEqual(new Bytes().u16(0, 0, 0).u8(255).u16(2, 0).zeros(5).u16(6, 5).a);
    expect(unzlibSync(Uint8Array.from(body(cel0).slice(20)))).toEqual(pixels(6, 5, 1));
    expect(body(frames[1].chunks[0])).toEqual(new Bytes().u16(0, 0, 0).u8(255).u16(1, 0).zeros(5).u16(0).a);
  });

  it('puts 0xFFFF in the old chunk count of a frame with more chunks than that, and the real count in the new one', () => {
    const n = 0xffff; // n + 2 chunks in frame 0: the colour profile, n layers and a cel on the last one
    const layers = Array.from({ length: n }, (_, i) => ({ name: `L${i}`, visible: true, opacity: 255, blend: 0 }));
    const cels = [{ layer: n - 1, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: Uint8Array.from(GREEN) }];
    const bytes = writeAseprite({ width: 1, height: 1, frames: [{ duration: 100 }], layers, cels, tags: [] });
    const [frame] = layout(bytes);
    expect([frame.oldCount, frame.newCount, frame.chunks.length]).toEqual([0xffff, n + 2, n + 2]);
    // (reading only 0xffff chunks would miss the last layer and the cel)
    const file = readAseprite(bytes);
    expect(file.layers).toHaveLength(n);
    expect(file.layers[n - 1].name).toBe(`L${n - 1}`);
    expect(file.cels).toEqual([{ layer: n - 1, frame: 0, x: 0, y: 0, opacity: 255, width: 1, height: 1, rgba: Uint8Array.from(GREEN) }]);
  });

  it('tidies values an Aseprite file cannot hold', () => {
    const file = readAseprite(
      writeAseprite({
        width: 1,
        height: 1,
        frames: [{ duration: 0 }, { duration: 99999 }],
        layers: [{ name: 'L', visible: true, opacity: 300, blend: 99 }],
        cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: Uint8Array.from(RED), opacity: -5 }],
        tags: [{ name: 'Backwards', from: 5, to: 0, direction: 'reverse', color: 'not a colour' }],
      }),
    );
    expect(file.frames).toEqual([{ duration: 100 }, { duration: 65535 }]);
    expect(file.layers[0]).toMatchObject({ opacity: 255, blend: 0 });
    expect(file.cels[0].opacity).toBe(0);
    expect(file.tags).toEqual([{ name: 'Backwards', from: 0, to: 1, direction: 'reverse', repeat: 0, color: '#000000' }]);
    expect(file.palette).toEqual([]);
    expect(file.grid).toEqual({ x: 0, y: 0, w: 16, h: 16 });
  });

  it('refuses input it cannot write', () => {
    const base = { width: 2, height: 2, frames: [{ duration: 100 }], layers: [{ name: 'L', visible: true, opacity: 255, blend: 0 }], tags: [] };
    const cel = { layer: 0, frame: 0, x: 0, y: 0, width: 2, height: 2, rgba: new Uint8Array(16) };
    expect(() => writeAseprite({ ...base, width: 0, cels: [] })).toThrow('An Aseprite file must be 1 to 65535 pixels wide and high.');
    expect(() => writeAseprite({ ...base, frames: [], cels: [] })).toThrow('An Aseprite file must have 1 to 65535 frames.');
    expect(() => writeAseprite({ ...base, cels: [{ ...cel, layer: 1 }] })).toThrow('A cel is on a layer or frame that does not exist.');
    expect(() => writeAseprite({ ...base, cels: [{ ...cel, rgba: new Uint8Array(15) }] })).toThrow('A cel has fewer pixels than its size needs.');
    expect(() => writeAseprite({ ...base, cels: [{ ...cel, x: 40000 }] })).toThrow('A cel is too far off the canvas for an Aseprite file.');
    const twoFrames = { ...base, frames: [{ duration: 100 }, { duration: 100 }] };
    expect(() => writeAseprite({ ...twoFrames, cels: [{ ...cel, frame: 1, linkTo: 0 }] })).toThrow('A linked cel must point at an earlier frame');
    expect(() => writeAseprite({ ...twoFrames, cels: [cel, { ...cel, frame: 1, linkTo: 1 }] })).toThrow('A linked cel must point at an earlier frame');
  });
});

describe('readAseprite', () => {
  it('reads an indexed file: palette colours, with the transparent index clear except on the background layer', () => {
    const bytes = aseFile({
      depth: 8,
      width: 2,
      height: 2,
      transparent: 2,
      frames: [
        {
          chunks: [
            palette([
              [255, 0, 0, 255],
              [0, 255, 0, 255, 'Leaf'],
              [0, 0, 255, 255],
              [16, 32, 48, 128],
            ]),
            layer('Back', { flags: 1 | 2 | 8 }),
            layer('Ink'),
            rawCel(0, 2, 2, [0, 1, 2, 3]),
            rawCel(1, 2, 2, [2, 3, 1, 0], { x: 1, y: -1, opacity: 77 }),
          ],
        },
      ],
    });
    const file = readAseprite(bytes);
    expect(file).toMatchObject({ depth: 8, transparentIndex: 2, palette: ['#ff0000', '#00ff00', '#0000ff', '#10203080'], warnings: [] });
    expect(file.layers.map((l) => [l.name, l.background])).toEqual([
      ['Back', true],
      ['Ink', false],
    ]);
    const [back, ink] = file.cels;
    expect([...back.rgba]).toEqual([...RED, ...GREEN, ...BLUE, 16, 32, 48, 128]); // index 2 is drawn on the background
    expect([...ink.rgba]).toEqual([...CLEAR, 16, 32, 48, 128, ...GREEN, ...RED]);
    expect(ink).toMatchObject({ layer: 1, frame: 0, x: 1, y: -1, opacity: 77, width: 2, height: 2 });
  });

  it('reads a grayscale file with a compressed cel', () => {
    const bytes = aseFile({
      depth: 16,
      frames: [{ duration: 80, chunks: [layer('Grey'), zlibCel(0, 2, 2, [0, 255, 128, 255, 255, 0, 64, 32], { x: 1, y: 2, opacity: 200 })] }],
    });
    const file = readAseprite(bytes);
    expect(file.depth).toBe(16);
    expect(file.frames).toEqual([{ duration: 80 }]);
    const rgba = Uint8Array.of(0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 0, 64, 64, 64, 32);
    expect(file.cels).toEqual([{ layer: 0, frame: 0, x: 1, y: 2, opacity: 200, width: 2, height: 2, rgba }]);
    expect(file.warnings).toEqual([]);
  });

  it('uses an old 0x0004 palette chunk for an indexed file that has no 0x2019 one', () => {
    const bytes = aseFile({
      depth: 8,
      width: 4,
      height: 1,
      frames: [
        {
          chunks: [
            // entries 0 and 1, then skip one: entry 3
            oldPalette(0x0004, [
              [0, [[0, 0, 0], [255, 0, 0]]],
              [1, [[0, 0, 255]]],
            ]),
            layer('L'),
            rawCel(0, 4, 1, [0, 1, 2, 3]),
          ],
        },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.palette).toEqual(['#000000', '#ff0000', '#000000', '#0000ff']);
    expect([...file.cels[0].rgba]).toEqual([...CLEAR, ...RED, 0, 0, 0, 255, ...BLUE]);
    expect(file.warnings).toEqual([]);
  });

  it('scales 6-bit old palette chunks (0x0011 as the spec numbers it, 0x000b as Aseprite does)', () => {
    for (const type of [0x0011, 0x000b]) {
      const file = readAseprite(aseFile({ depth: 8, frames: [{ chunks: [oldPalette(type, [[0, [[63, 0, 32]]]])] }] }));
      expect(file.palette).toEqual(['#ff0082']);
    }
  });

  it('prefers the 0x2019 palette chunk to old ones, whichever comes first', () => {
    const red = oldPalette(0x0004, [[0, [[255, 0, 0]]]]);
    const green = palette([[0, 255, 0, 255]]);
    for (const chunks of [
      [red, green],
      [green, red],
    ]) {
      expect(readAseprite(aseFile({ depth: 8, frames: [{ chunks }] })).palette).toEqual(['#00ff00']);
    }
  });

  it('reads an indexed file with no palette as greys', () => {
    const file = readAseprite(aseFile({ depth: 8, frames: [{ chunks: [layer('L'), rawCel(0, 2, 1, [0, 200])] }] }));
    expect([...file.cels[0].rgba]).toEqual([...CLEAR, 200, 200, 200, 255]);
    expect(file.palette).toHaveLength(256);
    expect(file.warnings).toEqual(['The file has no palette, so its colors were read as grays.']);
  });

  it('draws each frame with its own palette when the palette changes', () => {
    const bytes = aseFile({
      depth: 8,
      transparent: 1,
      frames: [
        { chunks: [palette([[255, 0, 0, 255], CLEAR as [number, number, number, number]]), layer('L'), rawCel(0, 1, 1, [0])] },
        { chunks: [palette([[0, 0, 255, 255], CLEAR as [number, number, number, number]]), linkedCel(0, 0)] },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.cels.map((c) => [...c.rgba])).toEqual([RED, BLUE]);
    expect(file.palette).toEqual(['#ff0000', '#00000000']);
    expect(file.warnings).toEqual(['The palette changes between frames; only the first one was kept.']);
  });

  it('reads layer opacity only when header flag 1 is set, and group blending only with flag 2', () => {
    const chunks = [
      layer('Image', { opacity: 128, blend: 1 }),
      layer('Group', { type: 1, opacity: 64, blend: 2 }),
      layer('Child', { level: 1, opacity: 32, blend: 5 }),
      layer('Back', { flags: 1 | 8, opacity: 10, blend: 3 }), // a background layer is always normal and opaque
    ];
    const read = (flags: number) => readAseprite(aseFile({ depth: 32, flags, frames: [{ chunks }] })).layers.map((l) => [l.blend, l.opacity]);
    expect(read(0)).toEqual([[1, 255], [0, 255], [5, 255], [0, 255]]);
    expect(read(1)).toEqual([[1, 128], [0, 255], [5, 32], [0, 255]]);
    expect(read(1 | 2)).toEqual([[1, 128], [2, 64], [5, 32], [0, 255]]);
  });

  it('reads layer flags, types and child levels', () => {
    const chunks = [layer('Group', { type: 1, flags: 1 | 2 }), layer('Hidden', { level: 1, flags: 0 }), layer('Ref', { level: 1, flags: 1 | 2 | 64 })];
    const file = readAseprite(aseFile({ depth: 32, frames: [{ chunks }] }));
    expect(file.layers).toEqual([
      { name: 'Group', type: 1, childLevel: 0, visible: true, background: false, reference: false, locked: false, blend: 0, opacity: 255 },
      // no Editable flag: Aseprite's padlock
      { name: 'Hidden', type: 0, childLevel: 1, visible: false, background: false, reference: false, locked: true, blend: 0, opacity: 255 },
      { name: 'Ref', type: 0, childLevel: 1, visible: true, background: false, reference: true, locked: false, blend: 0, opacity: 255 },
    ]);
  });

  it('writes a locked layer without the Editable flag, and reads it back locked', () => {
    const bytes = writeAseprite({
      width: 2,
      height: 2,
      frames: [{ duration: 100 }],
      layers: [
        { name: 'Ink', visible: true, opacity: 255, blend: 0, locked: true },
        { name: 'Colour', visible: true, opacity: 255, blend: 0 },
      ],
      cels: [],
      tags: [],
    });
    expect(readAseprite(bytes).layers.map((l) => [l.name, l.locked])).toEqual([
      ['Ink', true],
      ['Colour', false],
    ]);
  });

  it('takes tag colours from the user data chunks after the tags, over the deprecated RGB', () => {
    const bytes = aseFile({
      depth: 32,
      frames: [
        {
          chunks: [
            palette([[0, 0, 0, 255]]),
            userData({ text: 'for the sprite' }),
            layer('L'),
            userData({ color: [9, 9, 9, 255] }), // the layer's
            tagsChunk([
              { from: 0, to: 1, dir: 0, repeat: 0, rgb: [1, 2, 3], name: 'Walk' },
              { from: 1, to: 2, dir: 1, repeat: 2, rgb: [4, 5, 6], name: 'Run' },
              { from: 2, to: 3, dir: 2, repeat: 0, rgb: [7, 8, 9], name: 'Jump' },
              { from: 3, to: 3, dir: 3, repeat: 1, rgb: [10, 11, 12], name: 'Fall' },
            ]),
            userData({ color: [255, 0, 0, 255] }), // Walk
            userData({ text: 'no colour here' }), // Run
            userData({ text: 'all three', color: [0, 0, 255, 128], properties: true }), // Jump
            // (none for Fall)
            rawCel(0, 1, 1, RED),
            userData({ color: [0, 255, 0, 255] }), // the cel's, not Fall's
          ],
        },
        { chunks: [] },
        { chunks: [] },
        { chunks: [] },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.tags).toEqual([
      { name: 'Walk', from: 0, to: 1, direction: 'forward', repeat: 0, color: '#ff0000' },
      { name: 'Run', from: 1, to: 2, direction: 'reverse', repeat: 2, color: '#040506', data: { text: 'no colour here' } },
      { name: 'Jump', from: 2, to: 3, direction: 'pingpong', repeat: 0, color: '#0000ff', data: { text: 'all three' } },
      { name: 'Fall', from: 3, to: 3, direction: 'pingpong-reverse', repeat: 1, color: '#0a0b0c' },
    ]);
    expect(file.warnings).toEqual([]);
  });

  it('reads tilemap layers with their tileset, and the cels around them', () => {
    const uuid = (n: number) => new Array<number>(16).fill(n);
    const bytes = aseFile({
      depth: 32,
      width: 2,
      height: 1,
      flags: 1 | 4, // layers have a UUID
      frames: [
        {
          chunks: [
            tilesetChunk(3, 2, 1, [[...RED, ...BLUE]]),
            layer('Ground', { tail: uuid(1) }),
            layer('Tiles', { type: 2, tail: [3, 0, 0, 0, ...uuid(2)] }), // tileset index, then the UUID
            layer('Top', { tail: uuid(3) }),
            rawCel(0, 2, 1, [...RED, ...BLUE]),
            tilemapCel(1, [1, 1 | 0x20000000, 0, (1 | 0x40000000 | 0x80000000) >>> 0]),
            zlibCel(2, 1, 1, GREEN, { x: 1 }),
          ],
        },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.layers.map((l) => [l.name, l.type, l.tileset])).toEqual([
      ['Ground', 0, undefined],
      ['Tiles', 2, 3],
      ['Top', 0, undefined],
    ]);
    expect(file.cels.map((c) => [c.layer, c.x, [...c.rgba]])).toEqual([
      [0, 0, [...RED, ...BLUE]],
      [2, 1, GREEN],
    ]);
    expect(file.tilesets).toEqual([{ id: 3, name: 'Tileset', tileW: 2, tileH: 1, tiles: [Uint8Array.from([...RED, ...BLUE])] }]);
    expect(file.tilemaps).toEqual([
      { layer: 1, frame: 0, x: 0, y: 0, opacity: 255, width: 2, height: 2, cells: Uint32Array.of(1, 1 | 0x20000000, 0, (1 | 0x40000000 | 0x80000000) >>> 0) },
    ]);
    expect(file.warnings).toEqual([]);
    // the cels don't share memory with the file
    bytes.fill(0);
    expect([...file.cels[0].rgba]).toEqual([...RED, ...BLUE]);
  });

  it('leaves out tilemap layers whose tileset is in another file, with a warning', () => {
    const bytes = aseFile({
      depth: 32,
      frames: [
        {
          chunks: [
            // flag 1: an external tileset (file 7, tileset 0 there), no tiles inside
            chunk(0x2023, new Bytes().u32(0, 1, 2).u16(8, 8, 1).zeros(14).str('Elsewhere').u32(7, 0)),
            layer('Tiles', { type: 2, tail: [0, 0, 0, 0] }),
            tilemapCel(0, [1, 1, 1, 1]),
          ],
        },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.tilemaps).toEqual([]);
    expect(file.warnings).toEqual(['Some tilemap layers were left out: their tilesets are missing or kept in other files.']);
  });

  it('resolves linked cels (even through another link) to the same layer’s cel, and drops links to nothing', () => {
    const bytes = aseFile({
      depth: 32,
      frames: [
        { chunks: [layer('A'), layer('B'), rawCel(0, 1, 1, RED, { x: 1, y: 2, opacity: 90 })] },
        { chunks: [linkedCel(0, 0, { x: 1, y: 2, opacity: 90 }), linkedCel(1, 0)] }, // B has no cel in frame 0
        { chunks: [linkedCel(0, 1)] }, // a link to a link (its own position is not used)
      ],
    });
    const file = readAseprite(bytes);
    const red = { layer: 0, x: 1, y: 2, opacity: 90, width: 1, height: 1, rgba: Uint8Array.from(RED) };
    expect(file.cels).toEqual([
      { ...red, frame: 0 },
      { ...red, frame: 1, linkedFrame: 0 },
      { ...red, frame: 2, linkedFrame: 0 },
    ]);
    expect(file.warnings).toEqual(['Some linked cels pointed at missing cels and were left out.']);
  });

  it('gives frames without a duration the header speed, or 100 ms', () => {
    const frames = (speed: number) => readAseprite(aseFile({ depth: 32, speed, frames: [{ duration: 0, chunks: [] }, { duration: 30, chunks: [] }] })).frames;
    expect(frames(70)).toEqual([{ duration: 70 }, { duration: 30 }]);
    expect(frames(0)).toEqual([{ duration: 100 }, { duration: 30 }]);
  });

  it('reads frames that only have the old 16-bit chunk count', () => {
    const file = readAseprite(aseFile({ depth: 32, frames: [{ oldCountOnly: true, chunks: [layer('L'), rawCel(0, 1, 1, GREEN)] }] }));
    expect(file.cels.map((c) => [...c.rgba])).toEqual([GREEN]);
  });

  it('leaves out what it cannot carry over, with one warning for each kind of thing', () => {
    const bytes = aseFile({
      depth: 32,
      pixelRatio: [2, 1],
      frames: [
        {
          chunks: [
            layer('Group', { type: 1 }),
            layer('Child', { level: 1, blend: 42 }),
            rawCel(1, 1, 1, RED, { z: 2 }),
            rawCel(0, 1, 1, RED), // on a group
            rawCel(7, 1, 1, RED), // on no layer at all
            chunk(0x2005, celHeader(1, 9, {}).u16(1, 1)), // an unknown kind of cel
          ],
        },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.cels.map((c) => c.layer)).toEqual([1]);
    // the cel keeps its z-index (Aseprite 1.3)
    expect(file.cels[0].z).toBe(2);
    expect(file.layers[1].blend).toBe(0);
    expect(file.pixelRatio).toEqual({ w: 2, h: 1 });
    expect(file.warnings).toEqual([
      'Some blend modes are not supported and were set to normal.',
      'Some cels of an unknown kind were left out.',
      'Some cels were not on an image layer and were left out.',
    ]);
  });

  it('reads slices from both slice chunks, each new one with its colour from the user data after it', () => {
    const bytes = aseFile({
      depth: 32,
      frames: [
        {
          chunks: [
            layer('L'),
            // the old chunk: a count, 8 reserved bytes, then slices with no user data of their own
            chunk(0x2021, new Bytes().u32(1).zeros(8).u32(1, 0, 0).str('old').u32(0, 1, 1, 2, 2)),
            // a new one with a pivot, then its user data: text first, then the colour
            chunk(0x2022, new Bytes().u32(2, 2, 0).str('feet').u32(0, -3, 4, 5, 6).u32(2, 6).u32(1, 0, 0, 0, 0).u32(0x80000000, 0x80000000)),
            chunk(0x2020, new Bytes().u32(3).str('note').u8(10, 20, 30, 255)),
            // a 9-slice whose second key has an empty middle (that key has none)
            chunk(0x2022, new Bytes().u32(2, 1, 0).str('panel').u32(0, 0, 0, 8, 8, 2, 2, 4, 4).u32(1, 0, 0, 8, 8, 0, 0, 0, 0)),
          ],
        },
        { chunks: [] },
      ],
    });
    const file = readAseprite(bytes);
    expect(file.slices).toEqual([
      { name: 'old', color: '#0000ff', keys: [{ frame: 0, x: 1, y: 1, w: 2, h: 2 }] },
      {
        name: 'feet',
        color: '#0a141e',
        data: { text: 'note' },
        keys: [
          { frame: 0, x: -3, y: 4, w: 5, h: 6, pivot: { x: 2, y: 6 } },
          { frame: 1, x: 0, y: 0, w: 0, h: 0 },
        ],
      },
      {
        name: 'panel',
        color: '#0000ff',
        keys: [
          { frame: 0, x: 0, y: 0, w: 8, h: 8, center: { x: 2, y: 2, w: 4, h: 4 } },
          { frame: 1, x: 0, y: 0, w: 8, h: 8 },
        ],
      },
    ]);
    expect(file.warnings).toEqual([]);
  });

  it('skips damaged chunks with a warning, but a damaged layer chunk spoils the file', () => {
    const brokenZlib = chunk(0x2005, celHeader(0, 2, {}).u16(1, 1).bytes([0x78, 0x9c, 0x07, 0, 0, 0, 0, 0])); // block type 3 does not exist
    const shortRaw = chunk(0x2005, celHeader(1, 0, {}).u16(4, 4).bytes([1, 2, 3]));
    const cutTags = chunk(0x2018, new Bytes().u16(3).zeros(8).u16(0, 0).u8(0));
    const shortZlib = chunk(0x2005, celHeader(3, 2, {}).u16(2, 1).bytes(zlibSync(Uint8Array.from(RED)))); // one pixel of two
    const file = readAseprite(
      aseFile({
        depth: 32,
        frames: [
          { chunks: [layer('A'), layer('B'), layer('C'), layer('D'), brokenZlib, shortRaw, zlibCel(2, 1, 1, GREEN), cutTags, shortZlib] },
          { chunks: [linkedCel(0, 0)] }, // a link to the broken cel goes with it
        ],
      }),
    );
    expect(file.cels.map((c) => [c.layer, [...c.rgba]])).toEqual([
      [2, GREEN],
      [3, [...RED, ...CLEAR]],
    ]);
    expect(file.tags).toEqual([]);
    expect(file.warnings).toEqual(['Some damaged parts of the file were left out.']);

    const badLayer = chunk(0x2004, new Bytes().u16(3, 0, 0, 0, 0, 0).u8(255).zeros(3).u16(50).bytes(strToU8('short')));
    expect(() => readAseprite(aseFile({ depth: 32, frames: [{ chunks: [layer('A'), badLayer] }] }))).toThrow(
      "This Aseprite file is damaged (frame 1 can't be read).",
    );
  });

  it('rejects files that are not Aseprite files', () => {
    expect(() => readAseprite(new Uint8Array(0))).toThrow('This is not an Aseprite file.');
    expect(() => readAseprite(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toThrow('This is not an Aseprite file.');
    const bytes = writeAseprite(input);
    bytes[5] = 0;
    expect(() => readAseprite(bytes)).toThrow('This is not an Aseprite file.');
  });

  it('rejects unknown colour depths, empty canvases, no frames and broken frames with clear messages', () => {
    expect(() => readAseprite(aseFile({ depth: 24, frames: [{ chunks: [] }] }))).toThrow(
      'This Aseprite file uses an unknown color depth (24 bits per pixel).',
    );
    expect(() => readAseprite(aseFile({ depth: 32, width: 0, frames: [{ chunks: [] }] }))).toThrow('This Aseprite file has an empty canvas.');
    expect(() => readAseprite(aseFile({ depth: 32, frames: [] }))).toThrow('This Aseprite file has no frames.');
    const bytes = writeAseprite(input);
    bytes[128 + 4] = 0; // the first frame's magic number
    expect(() => readAseprite(bytes)).toThrow("This Aseprite file is damaged (frame 1 can't be read).");
  });

  it('throws a clear error for a cut-short file wherever it is cut, or keeps the whole frames before a cut between frames', () => {
    const full = writeAseprite(input);
    const frameEnds = layout(full).map((f) => f.end);
    for (let n = 0; n < full.length; n++) {
      const result = tryRead(full.subarray(0, n));
      if (result instanceof Error) {
        expect(result.name).toBe('Error'); // not a RangeError from reading past the end
        expect(result.message).toMatch(n < 6 ? /^This is not an Aseprite file\.$/ : /^This Aseprite file is incomplete\b/);
        continue;
      }
      const frames = frameEnds.indexOf(n) + 1;
      expect(frames).toBeGreaterThan(0);
      expect(result.frames).toHaveLength(frames);
      expect(result.warnings).toEqual([`The file ends early: only ${frames} of its 3 frames were read.`]);
    }
    expect(() => readAseprite(full.subarray(0, 100))).toThrow(/^This Aseprite file is incomplete\.$/);
    expect(() => readAseprite(full.subarray(0, full.length - 10))).toThrow('This Aseprite file is incomplete (it ends part-way through frame 3).');
  });

  it('reads damaged files or throws a user-facing Error, and never crashes', () => {
    const good = writeAseprite(input);
    let seed = 12345;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 500; i++) {
      const bad = good.slice();
      for (let k = rnd(4); k >= 0; k--) bad[6 + rnd(bad.length - 6)] = rnd(256);
      const result = tryRead(bad);
      if (result instanceof Error) {
        expect(result.name).toBe('Error');
        expect(result.message).toMatch(/^This Aseprite file /);
      } else {
        for (const c of result.cels) expect(c.rgba.length).toBe(c.width * c.height * 4);
      }
    }
  });
});

describe('isAseprite', () => {
  it('looks for the magic number at offset 4', () => {
    expect(isAseprite(writeAseprite(input))).toBe(true);
    expect(isAseprite(Uint8Array.of(0, 0, 0, 0, 0xe0, 0xa5))).toBe(true);
    expect(isAseprite(Uint8Array.of(0, 0, 0, 0, 0xa5, 0xe0))).toBe(false); // the wrong way round
    expect(isAseprite(Uint8Array.of(0, 0, 0, 0, 0xe0))).toBe(false);
    expect(isAseprite(new Uint8Array(0))).toBe(false);
    expect(isAseprite(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(false); // a PNG
  });
});

describe('Aseprite tilemaps', () => {
  const tile = (seed: number) => pixels(2, 2, seed);
  const tilemapInput: AseWriteInput = {
    width: 6,
    height: 4,
    frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
    layers: [
      { name: 'Sky', visible: true, opacity: 255, blend: 0 },
      { name: 'Ground', visible: true, opacity: 200, blend: 0, tileset: 0 },
    ],
    cels: [
      { layer: 0, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: Uint8Array.of(1, 2, 3, 255) },
      { layer: 1, frame: 0, x: 2, y: -2, width: 0, height: 0, rgba: new Uint8Array(0), tiles: { width: 2, height: 2, cells: Uint32Array.of(1, 2, (1 | 0x20000000) >>> 0, 0) } },
      { layer: 1, frame: 1, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0 },
      { layer: 1, frame: 2, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), tiles: { width: 3, height: 1, cells: Uint32Array.of((2 | 0x40000000 | 0x20000000) >>> 0, 0, 1) } },
    ],
    tags: [],
    tilesets: [{ name: 'Ground', tileW: 2, tileH: 2, tiles: [tile(1), tile(2)] }],
  };

  it('round-trip a tilemap layer: its tileset, flips and a linked cel', () => {
    const file = readAseprite(writeAseprite(tilemapInput));
    expect(file.warnings).toEqual([]);
    expect(file.layers.map((l) => [l.name, l.type, l.tileset])).toEqual([
      ['Sky', 0, undefined],
      ['Ground', 2, 0],
    ]);
    expect(file.tilesets).toEqual([{ id: 0, name: 'Ground', tileW: 2, tileH: 2, tiles: [tile(1), tile(2)] }]);
    expect(file.tilemaps).toEqual([
      { layer: 1, frame: 0, x: 2, y: -2, opacity: 255, width: 2, height: 2, cells: Uint32Array.of(1, 2, (1 | 0x20000000) >>> 0, 0) },
      { layer: 1, frame: 1, x: 2, y: -2, opacity: 255, width: 2, height: 2, cells: Uint32Array.of(1, 2, (1 | 0x20000000) >>> 0, 0), linkedFrame: 0 },
      { layer: 1, frame: 2, x: 0, y: 0, opacity: 255, width: 3, height: 1, cells: Uint32Array.of((2 | 0x40000000 | 0x20000000) >>> 0, 0, 1) },
    ]);
    // tilemap cels are not image cels
    expect(file.cels.map((c) => c.layer)).toEqual([0]);
  });

  it('writes the tileset before the layers, with tile 0 empty and the flip-matching flags, as the spec lays out', () => {
    const bytes = writeAseprite(tilemapInput);
    const [first] = layout(bytes);
    const types = first.chunks.map((c) => c.type);
    expect(types.indexOf(0x2023)).toBeLessThan(types.indexOf(0x2004));
    const ts = first.chunks.find((c) => c.type === 0x2023)!;
    const v = new DataView(bytes.buffer, bytes.byteOffset + ts.at + 6);
    expect(v.getUint32(0, true)).toBe(0); // id
    expect(v.getUint32(4, true)).toBe(2 | 4 | 8 | 16); // tiles inside, empty tile 0, match X and Y flips
    expect(v.getUint32(8, true)).toBe(3); // tiles, the empty one included
    expect([v.getUint16(12, true), v.getUint16(14, true), v.getInt16(16, true)]).toEqual([2, 2, 1]);
    const nameLen = v.getUint16(32, true);
    const size = v.getUint32(34 + nameLen, true);
    const img = unzlibSync(new Uint8Array(bytes.buffer, bytes.byteOffset + ts.at + 6 + 38 + nameLen, size));
    expect([...img.subarray(0, 16)]).toEqual(new Array(16).fill(0));
    expect(img.subarray(16)).toEqual(Uint8Array.from([...tile(1), ...tile(2)]));
    // the layer: type 2, then its tileset index after the name
    const layerChunk = first.chunks.filter((c) => c.type === 0x2004)[1];
    const lv = new DataView(bytes.buffer, bytes.byteOffset + layerChunk.at + 6);
    expect(lv.getUint16(2, true)).toBe(2);
    const ln = lv.getUint16(16, true);
    expect(lv.getUint32(18 + ln, true)).toBe(0);
    expect(layerChunk.size).toBe(6 + 18 + ln + 4);
  });

  it('refuses tilemap cels without tiles and layers with a missing tileset', () => {
    expect(() => writeAseprite({ ...tilemapInput, cels: [{ layer: 1, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array(4) }] })).toThrow('A tilemap cel needs its tiles.');
    expect(() => writeAseprite({ ...tilemapInput, tilesets: [] })).toThrow('A tilemap layer uses a tileset that does not exist.');
  });
});
