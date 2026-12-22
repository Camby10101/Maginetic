import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32, encodeIndexedPNG, sniff } from '../../src/io/formats';
import { image, setPixel } from './helpers';

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function chunks(png: Uint8Array) {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Record<string, Uint8Array> = {};
  let o = 8;
  while (o < png.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const data = png.subarray(o + 8, o + 8 + len);
    const crc = dv.getUint32(o + 8 + len);
    expect((crc32(png.subarray(o + 4, o + 8 + len)) ^ 0xffffffff) >>> 0, `${type} crc`).toBe(crc);
    out[type] = data;
    o += 12 + len;
  }
  return out;
}

describe('file sniffing', () => {
  it('recognises PSD and zip signatures before the extension', () => {
    expect(sniff(bytes('8BPS\0\x01'), 'png')).toBe('psd');
    expect(sniff(new Uint8Array([0x50, 0x4b, 3, 4]), 'png')).toBe('mgn');
    expect(sniff(new Uint8Array([0x89, 0x50]), 'mgn')).toBe('mgn');
    expect(sniff(new Uint8Array([0x89, 0x50]), 'png')).toBe('image');
  });

  it('takes a file for an Aseprite sprite only when its header fits', () => {
    // a real header: its own length, the magic, a colour depth
    const ase = new Uint8Array(200);
    new DataView(ase.buffer).setUint32(0, 200, true);
    ase[4] = 0xe0;
    ase[5] = 0xa5;
    ase[12] = 32;
    expect(sniff(ase, 'png')).toBe('aseprite');
    // an image that happens to have the magic bytes at 4–5
    const lookalike = ase.slice();
    new DataView(lookalike.buffer).setUint32(0, 12345, true);
    expect(sniff(lookalike, 'webp')).toBe('image');
    // the name settles it
    expect(sniff(lookalike, 'ase')).toBe('aseprite');
  });
});

describe('PNG writing', () => {
  it('computes the standard CRC', () => {
    expect((crc32(bytes('IEND')) ^ 0xffffffff) >>> 0).toBe(0xae426082);
  });

  it('writes small palettes as indexed PNGs', () => {
    const img = image(3, 2, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [0, 0, 255, 255]);
    setPixel(img, 2, 0, [0, 0, 0, 0]);
    setPixel(img, 0, 1, [0, 255, 0, 128]);
    const png = encodeIndexedPNG(img)!;
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const c = chunks(png);
    const ihdr = new DataView(c.IHDR.buffer, c.IHDR.byteOffset);
    expect(ihdr.getUint32(0)).toBe(3);
    expect(ihdr.getUint32(4)).toBe(2);
    expect(c.IHDR[8]).toBe(2); // 4 colours fit in 2 bits
    expect(c.IHDR[9]).toBe(3);
    expect([...c.PLTE]).toEqual([255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0]);
    expect([...c.tRNS]).toEqual([255, 255, 0, 128]);
    const raw = unzlibSync(c.IDAT);
    // Row 0: filter 0, indices 0 1 2 -> 00 01 10 00 ; row 1: 3 0 0 -> 11 00 00 00
    expect([...raw]).toEqual([0, 0b00011000, 0, 0b11000000]);
  });

  it('gives up above 256 colours', () => {
    const img = image(300, 1);
    for (let x = 0; x < 300; x++) setPixel(img, x, 0, [x & 255, x >> 8, 0, 255]);
    expect(encodeIndexedPNG(img)).toBeNull();
  });
});
