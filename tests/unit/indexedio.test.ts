// Indexed Color and Grayscale documents in files: PNG-8, GIF and Aseprite files written with the document's palette
// exactly (every color in its place, unused ones too) and read back.
import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { openedPalette, planColors, planIndexed, type Pixels } from '../../src/core/indexed';
import { readAseprite, writeAseprite, type AseWriteInput } from '../../src/io/aseprite';
import { encodePalettePNG } from '../../src/io/formats';
import { encodeGIF } from '../../src/io/gif';
import { parseGIF, readGIF } from '../../src/io/gifread';
import { image, setPixel } from './helpers';

const px = (img: ImageData) => img as unknown as Pixels;
/** Black and white unused, red and blue painted. */
const PALETTE = ['#000000', '#ff0000', '#ffffff', '#0000ff'];

/** 3 × 2: red, blue, clear / blue, clear, red. */
function sprite() {
  const img = image(3, 2);
  setPixel(img, 0, 0, [255, 0, 0, 255]);
  setPixel(img, 1, 0, [0, 0, 255, 255]);
  setPixel(img, 0, 1, [0, 0, 255, 255]);
  setPixel(img, 2, 1, [255, 0, 0, 255]);
  return img;
}

function pngChunks(png: Uint8Array) {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Record<string, Uint8Array> = {};
  for (let o = 8; o < png.length; ) {
    const len = dv.getUint32(o);
    out[String.fromCharCode(...png.subarray(o + 4, o + 8))] = png.subarray(o + 8, o + 8 + len);
    o += 12 + len;
  }
  return out;
}

const triples = (b: Uint8Array) => Array.from({ length: b.length / 3 }, (_, i) => `#${[...b.subarray(i * 3, i * 3 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`);

describe('PNG-8 with the document palette', () => {
  it('writes every palette color in its place, unused ones too, with a clear entry after them', () => {
    const plan = planIndexed(PALETTE, [px(sprite())])!;
    const c = pngChunks(encodePalettePNG(px(sprite()), plan));
    expect(triples(c.PLTE)).toEqual([...PALETTE, '#000000']);
    expect([...c.tRNS]).toEqual([255, 255, 255, 255, 0]);
    // 5 entries: 4 bits a pixel
    expect(c.IHDR[8]).toBe(4);
    expect(c.IHDR[9]).toBe(3);
    const raw = unzlibSync(c.IDAT);
    // rows: a filter byte, then two pixels a byte
    expect([...raw]).toEqual([0, 0x13, 0x40, 0, 0x34, 0x10]);
  });

  it('uses the transparent index the document came with', () => {
    const plan = planIndexed(PALETTE, [px(sprite())], { hint: 2 })!;
    const c = pngChunks(encodePalettePNG(px(sprite()), plan));
    expect(triples(c.PLTE)).toEqual(PALETTE);
    expect([...c.tRNS]).toEqual([255, 255, 0]);
  });

  it('writes no transparency for a solid picture', () => {
    const img = image(2, 1, [255, 0, 0, 255]);
    const c = pngChunks(encodePalettePNG(px(img), planIndexed(PALETTE, [px(img)])!));
    expect(triples(c.PLTE)).toEqual(PALETTE);
    expect(c.tRNS).toBeUndefined();
    expect(c.IHDR[8]).toBe(2);
  });
});

describe('GIF with the document palette', () => {
  it('writes the palette as the color table in its order', () => {
    const frames = [sprite(), sprite()].map((img, i) => ({ data: img.data, delay: 100 * (i + 1) }));
    // the second frame's red becomes white, a color the palette has
    frames[1].data.set([255, 255, 255, 255], 0);
    const bytes = encodeGIF(frames, 3, 2, { palette: { colors: PALETTE } });
    const g = parseGIF(bytes);
    // 5 entries, padded to the next power of two
    expect(triples(g.images[0].colors!).slice(0, 5)).toEqual([...PALETTE, '#000000']);
    expect(g.images[0].colors!.length).toBe(8 * 3);
    expect(g.images[0].transparent).toBe(4);
    const back = readGIF(bytes);
    expect(back.frames.length).toBe(2);
    const p = (f: number, x: number, y: number) => [...back.frames[f].rgba.subarray((y * 3 + x) * 4, (y * 3 + x) * 4 + 4)];
    expect(p(0, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(p(0, 2, 0)[3]).toBe(0);
    expect(p(1, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(p(1, 1, 0)).toEqual([0, 0, 255, 255]);
  });

  it('maps colors the palette lacks to the nearest one', () => {
    const img = image(1, 1, [250, 10, 10, 255]);
    const back = readGIF(encodeGIF([{ data: img.data, delay: 100 }], 1, 1, { palette: { colors: PALETTE } }));
    expect([...back.frames[0].rgba]).toEqual([255, 0, 0, 255]);
  });
});

/** A one-layer, two-frame sprite for writeAseprite. */
function aseInput(o: Partial<AseWriteInput>): AseWriteInput {
  const a = sprite();
  const b = sprite();
  b.data.set([255, 255, 255, 255], 0);
  return {
    width: 3,
    height: 2,
    frames: [{ duration: 100 }, { duration: 100 }],
    layers: [{ name: 'Layer 1', visible: true, opacity: 255, blend: 0 }],
    cels: [a, b].map((img, frame) => ({ layer: 0, frame, x: 0, y: 0, width: 3, height: 2, rgba: new Uint8Array(img.data.buffer) })),
    tags: [],
    ...o,
  };
}

/** The pixel at (x, y) of a frame of a one-layer file, clear outside its cel. */
function at(ase: ReturnType<typeof readAseprite>, frame: number, x: number, y: number): number[] {
  const c = ase.cels.find((k) => k.frame === frame);
  if (!c || x < c.x || y < c.y || x >= c.x + c.width || y >= c.y + c.height) return [0, 0, 0, 0];
  const i = ((y - c.y) * c.width + (x - c.x)) * 4;
  return [...c.rgba.subarray(i, i + 4)];
}

describe('Aseprite files in Indexed Color and Grayscale', () => {
  it('writes an indexed sprite with the palette in its order and its transparent index', () => {
    const plan = planIndexed(PALETTE, [px(sprite())], { clear: true })!;
    const ase = readAseprite(writeAseprite(aseInput({ palette: planColors(plan), indexed: { transparent: plan.transparent } })));
    expect(ase.depth).toBe(8);
    expect(ase.transparentIndex).toBe(4);
    expect(ase.palette).toEqual([...PALETTE, '#00000000']);
    expect(openedPalette(ase.palette, ase.transparentIndex)).toEqual(PALETTE);
    expect(at(ase, 0, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(ase, 0, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(at(ase, 0, 2, 0)[3]).toBe(0);
    expect(at(ase, 1, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(at(ase, 1, 2, 1)).toEqual([255, 0, 0, 255]);
  });

  it('keeps a transparent index inside the palette', () => {
    const plan = planIndexed(PALETTE, [px(sprite())], { clear: true, hint: 0 })!;
    expect(plan.transparent).toBe(0);
    const ase = readAseprite(writeAseprite(aseInput({ palette: planColors(plan), indexed: { transparent: 0 } })));
    expect(ase.palette).toEqual(PALETTE);
    expect(ase.transparentIndex).toBe(0);
    expect(openedPalette(ase.palette, ase.transparentIndex)).toEqual(PALETTE);
  });

  it('refuses a transparent index outside the palette', () => {
    expect(() => writeAseprite(aseInput({ palette: PALETTE, indexed: { transparent: 4 } }))).toThrow();
  });

  it('writes a grayscale sprite as greys and alphas', () => {
    const img = image(2, 1);
    setPixel(img, 0, 0, [54, 54, 54, 255]);
    setPixel(img, 1, 0, [200, 200, 200, 90]);
    const ase = readAseprite(
      writeAseprite({
        width: 2,
        height: 1,
        frames: [{ duration: 100 }],
        layers: [{ name: 'Layer 1', visible: true, opacity: 255, blend: 0 }],
        cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 2, height: 1, rgba: new Uint8Array(img.data.buffer) }],
        tags: [],
        grayscale: true,
      }),
    );
    expect(ase.depth).toBe(16);
    expect(at(ase, 0, 0, 0)).toEqual([54, 54, 54, 255]);
    expect(at(ase, 0, 1, 0)).toEqual([200, 200, 200, 90]);
  });
});
