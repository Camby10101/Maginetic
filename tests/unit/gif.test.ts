import { describe, expect, it } from 'vitest';
import { encodeGIF, lzwEncode } from '../../src/io/gif';

/** A straightforward GIF LZW decoder, written independently of the encoder. */
function lzwDecode(data: Uint8Array, minCodeSize: number): number[] {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = [];
    for (let i = 0; i < clear; i++) dict[i] = [i];
    dict[clear] = [];
    dict[eoi] = [];
    codeSize = minCodeSize + 1;
  };
  reset();
  const out: number[] = [];
  let bit = 0;
  const read = () => {
    let code = 0;
    for (let i = 0; i < codeSize; i++, bit++) if ((data[bit >> 3] >> (bit & 7)) & 1) code |= 1 << i;
    return code;
  };
  let prev: number[] | null = null;
  for (;;) {
    if (bit + codeSize > data.length * 8) throw new Error('ran out of data before the end code');
    const code = read();
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code];
    else if (prev && code === dict.length) entry = [...prev, prev[0]];
    else throw new Error(`bad code ${code}`);
    out.push(...entry);
    if (prev && dict.length < 4096) {
      dict.push([...prev, entry[0]]);
      if (dict.length === 1 << codeSize && codeSize < 12) codeSize++;
    }
    prev = entry;
  }
  return out;
}

/** Reads the parts of a GIF the encoder writes. */
function parseGIF(b: Uint8Array) {
  let p = 0;
  const u8 = () => b[p++];
  const u16 = () => b[p++] | (b[p++] << 8);
  const ascii = (n: number) => String.fromCharCode(...b.subarray(p, (p += n)));
  const subBlocks = () => {
    const parts: number[] = [];
    for (let n = u8(); n; n = u8()) parts.push(...b.subarray(p, (p += n)));
    return Uint8Array.from(parts);
  };
  const sig = ascii(6);
  const width = u16();
  const height = u16();
  const packed = u8();
  p += 2;
  const tableSize = packed & 0x80 ? 1 << ((packed & 7) + 1) : 0;
  const palette: number[][] = [];
  for (let i = 0; i < tableSize; i++) palette.push([u8(), u8(), u8()]);
  let loop: number | null = null;
  const frames: { delay: number; transparent: number | null; disposal: number; indices: number[] }[] = [];
  let gce = { delay: 0, transparent: null as number | null, disposal: 0 };
  for (;;) {
    const t = u8();
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = u8();
      if (label === 0xf9) {
        u8();
        const flags = u8();
        const delay = u16();
        const ti = u8();
        u8();
        gce = { delay, transparent: flags & 1 ? ti : null, disposal: (flags >> 2) & 7 };
      } else if (label === 0xff) {
        const n = u8();
        const app = ascii(n);
        const data = subBlocks();
        if (app === 'NETSCAPE2.0') loop = data[1] | (data[2] << 8);
      } else subBlocks();
    } else if (t === 0x2c) {
      p += 8;
      expect(u8() & 0x80).toBe(0); // no local colour table
      const min = u8();
      frames.push({ ...gce, indices: lzwDecode(subBlocks(), min) });
    } else throw new Error(`unexpected block ${t}`);
  }
  return { sig, width, height, palette, loop, frames };
}

let seed = 1;
const rnd = (n: number) => ((seed = (seed * 16807) % 2147483647) % n);

describe('LZW', () => {
  for (const [name, len, alphabet, min] of [
    ['random 4-colour data', 5000, 4, 2],
    ['a long single-colour run (fills the table and clears it)', 100000, 1, 2],
    ['random 256-colour data (many clears)', 70000, 256, 8],
  ] as const) {
    it(`round-trips ${name}`, () => {
      const data = Uint8Array.from({ length: len }, () => rnd(alphabet));
      expect(lzwDecode(lzwEncode(data, min), min)).toEqual([...data]);
    });
  }

  it('handles empty input', () => {
    expect(lzwDecode(lzwEncode(new Uint8Array(0), 2), 2)).toEqual([]);
  });
});

describe('encodeGIF', () => {
  const RED = [255, 0, 0, 255];
  const BLUE = [0, 0, 255, 255];
  const CLEAR = [0, 0, 0, 0];
  const frame = (pixels: number[][], delay: number) => ({ data: Uint8ClampedArray.from(pixels.flat()), delay });

  it('writes an animated GIF with transparency, delays and looping', () => {
    const a = [RED, BLUE, CLEAR, RED, RED, BLUE];
    const b = [CLEAR, CLEAR, BLUE, BLUE, RED, RED];
    const gif = parseGIF(encodeGIF([frame(a, 100), frame(b, 250)], 3, 2));
    expect(gif.sig).toBe('GIF89a');
    expect([gif.width, gif.height]).toEqual([3, 2]);
    expect(gif.loop).toBe(0);
    expect(gif.frames.map((f) => f.delay)).toEqual([10, 25]);
    expect(gif.frames.every((f) => f.disposal === 2)).toBe(true);
    [a, b].forEach((src, i) => {
      const f = gif.frames[i];
      const back = f.indices.map((ix) => (ix === f.transparent ? CLEAR : [...gif.palette[ix], 255]));
      expect(back).toEqual(src);
    });
  });

  it('reduces frames with too many colours to one shared palette', () => {
    const px = Array.from({ length: 400 }, (_, i) => [i % 256, (i * 7) % 256, Math.floor(i / 2), 255]);
    const gif = parseGIF(encodeGIF([frame(px, 100)], 20, 20));
    expect(gif.palette.length).toBeLessThanOrEqual(256);
    expect(gif.frames[0].indices.length).toBe(400);
    expect(Math.max(...gif.frames[0].indices)).toBeLessThan(gif.palette.length);
  });

  it('keeps transparency in later frames when an earlier one has too many colours', () => {
    const many = Array.from({ length: 400 }, (_, i) => [i % 256, (i * 7) % 256, Math.floor(i / 2), 255]);
    const holes = many.map((c, i) => (i % 3 === 0 ? CLEAR : c));
    const gif = parseGIF(encodeGIF([frame(many, 100), frame(holes, 100)], 20, 20));
    const f = gif.frames[1];
    expect(f.transparent).not.toBeNull();
    expect(f.transparent).toBeLessThan(gif.palette.length);
    holes.forEach((c, i) => expect(f.indices[i] === f.transparent).toBe(c[3] === 0));
  });

  it('a single frame needs no loop block', () => {
    expect(parseGIF(encodeGIF([frame([RED], 100)], 1, 1)).loop).toBeNull();
  });

  it('plays once with no loop block, or repeats a set number of times', () => {
    const two = [frame([RED], 100), frame([BLUE], 100)];
    expect(parseGIF(encodeGIF(two, 1, 1, { loop: -1 })).loop).toBeNull();
    expect(parseGIF(encodeGIF(two, 1, 1, { loop: 3 })).loop).toBe(3);
    expect(parseGIF(encodeGIF(two, 1, 1, { loop: 0 })).loop).toBe(0);
  });
});
