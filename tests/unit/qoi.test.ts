import { describe, expect, it } from 'vitest';
import { sniff } from '../../src/io/formats';
import { decodeQOI, encodeQOI, isQOI, qoiHash } from '../../src/io/qoi';
import { image, setPixel } from './helpers';

type Px = [number, number, number, number];

const END = [0, 0, 0, 0, 0, 0, 0, 1];

/** A QOI file from a header and hand-written chunks. */
function file(w: number, h: number, chunks: number[], channels = 4, colorspace = 0): Uint8Array {
  const head = [0x71, 0x6f, 0x69, 0x66, w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, channels, colorspace];
  return Uint8Array.from([...head, ...chunks, ...END]);
}

/** The chunk bytes of an encoded file (between the header and the end marker). */
const body = (q: Uint8Array) => [...q.subarray(14, q.length - 8)];

function pixels(w: number, list: Px[]) {
  const img = image(w, Math.ceil(list.length / w));
  list.forEach((p, i) => setPixel(img, i % w, Math.floor(i / w), p));
  return img;
}

/** A deterministic pseudo-random sequence. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('QOI header and end marker', () => {
  it('writes the magic, the size big-endian, channels, color space and the end marker', () => {
    const img = image(300, 2, [10, 20, 30, 255]);
    const q = encodeQOI(img, { colorspace: 1 });
    expect(isQOI(q)).toBe(true);
    expect(String.fromCharCode(...q.subarray(0, 4))).toBe('qoif');
    expect([...q.subarray(4, 8)]).toEqual([0, 0, 1, 44]);
    expect([...q.subarray(8, 12)]).toEqual([0, 0, 0, 2]);
    expect(q[12]).toBe(3); // every pixel is opaque
    expect(q[13]).toBe(1);
    expect([...q.subarray(q.length - 8)]).toEqual(END);
    const back = decodeQOI(q);
    expect([back.width, back.height, back.channels, back.colorspace]).toEqual([300, 2, 3, 1]);
  });

  it('uses 4 channels when any pixel is not opaque, unless told otherwise', () => {
    const img = image(2, 1, [1, 2, 3, 255]);
    setPixel(img, 1, 0, [1, 2, 3, 254]);
    expect(encodeQOI(img)[12]).toBe(4);
    const rgb = decodeQOI(encodeQOI(img, { channels: 3 }));
    expect(rgb.channels).toBe(3);
    expect([...rgb.data]).toEqual([1, 2, 3, 255, 1, 2, 3, 255]);
  });

  it('only takes files that start with qoif', () => {
    expect(isQOI(Uint8Array.from([0x71, 0x6f, 0x69]))).toBe(false);
    expect(isQOI(new TextEncoder().encode('qoif'))).toBe(true);
    // by content, whatever the name says
    expect(sniff(file(1, 1, [0xc0]), 'png')).toBe('qoi');
    expect(sniff(file(1, 1, [0xc0]), 'mgn')).toBe('qoi');
    expect(() => decodeQOI(new TextEncoder().encode('PNG image here, honest'))).toThrow(/not a QOI image/);
  });
});

describe('QOI chunks', () => {
  it('reads every kind of chunk from a hand-written file', () => {
    const red = qoiHash(255, 0, 0, 255);
    const q = file(3, 2, [
      0xfe, 255, 0, 0, // RGB: red (alpha stays 255)
      0xc0, // RUN of 1: red again
      0xff, 0, 0, 255, 128, // RGBA: half-transparent blue
      0x00 | red, // INDEX: red, seen before
      0x40 | (3 << 4) | (2 << 2) | 1, // DIFF: r+1 (wraps to 0), g+0, b-1 (wraps to 255)
      0x80 | (25 + 32), ((-5 + 8) << 4) | (5 + 8), // LUMA: g+25, r+20, b+30 (wraps to 29)
    ]);
    const img = decodeQOI(q);
    expect([...img.data]).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 128, 255, 0, 0, 255, 0, 0, 255, 255, 20, 25, 29, 255]);
  });

  it('writes a run for repeats, at most 62 pixels a chunk', () => {
    const q = encodeQOI(image(200, 1, [10, 20, 30, 255]));
    // the first pixel is new; then 199 repeats: 62 + 62 + 62 + 13
    expect(body(q)).toEqual([0xfe, 10, 20, 30, 0xc0 | 61, 0xc0 | 61, 0xc0 | 61, 0xc0 | 12]);
    expect([...decodeQOI(q).data.subarray(796)]).toEqual([10, 20, 30, 255]);
  });

  it('starts from opaque black, so leading black pixels are a run', () => {
    expect(body(encodeQOI(image(5, 1, [0, 0, 0, 255])))).toEqual([0xc0 | 4]);
  });

  it('reads transparent black from the empty index before it is ever seen', () => {
    const q = encodeQOI(image(3, 1, [0, 0, 0, 0]));
    expect(body(q)).toEqual([0x00, 0xc0 | 1]);
    expect([...decodeQOI(q).data]).toEqual(new Array(12).fill(0));
  });

  it('uses the index for colors seen before', () => {
    const a: Px = [200, 10, 90, 255];
    const b: Px = [5, 250, 7, 255];
    const q = encodeQOI(pixels(3, [a, b, a]));
    const k = body(q);
    expect(k[k.length - 1]).toBe(qoiHash(...a));
    expect([...decodeQOI(q).data]).toEqual([...a, ...b, ...a]);
  });

  it('writes small changes as DIFF and LUMA, wrapping around 0 and 255', () => {
    // from opaque black: +1, 0, -1 is a DIFF; -6 on every channel wraps to 250 and is a LUMA
    expect(body(encodeQOI(pixels(1, [[1, 0, 255, 255]])))).toEqual([0x40 | (3 << 4) | (2 << 2) | 1]);
    expect(body(encodeQOI(pixels(1, [[250, 250, 250, 255]])))).toEqual([0x80 | (-6 + 32), (8 << 4) | 8]);
    expect(body(encodeQOI(pixels(1, [[20, 25, 30, 255]])))).toEqual([0x80 | 57, (3 << 4) | 13]);
    // a red change too far from green's is written in full
    expect(body(encodeQOI(pixels(1, [[40, 25, 30, 255]])))).toEqual([0xfe, 40, 25, 30]);
  });

  it('writes an RGBA chunk whenever alpha changes', () => {
    const q = encodeQOI(pixels(2, [[1, 0, 0, 255], [1, 0, 0, 100]]));
    expect(body(q)).toEqual([0x40 | (3 << 4) | (2 << 2) | 2, 0xff, 1, 0, 0, 100]);
    expect([...decodeQOI(q).data]).toEqual([1, 0, 0, 255, 1, 0, 0, 100]);
  });

  it('gives opaque pixels for 3-channel files, even ones with RGBA chunks', () => {
    const img = decodeQOI(file(2, 1, [0xff, 9, 8, 7, 0, 0xc0], 3));
    expect([...img.data]).toEqual([9, 8, 7, 255, 9, 8, 7, 255]);
  });
});

describe('QOI round trips', () => {
  it('keeps pixel art exactly, transparency included', () => {
    const pal: Px[] = [[0, 0, 0, 0], [34, 32, 52, 255], [217, 87, 99, 255], [251, 242, 54, 255], [91, 110, 225, 200]];
    const next = rng(7);
    const img = image(48, 40);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 48; x++) setPixel(img, x, y, pal[Math.floor(next() * next() * pal.length)]);
    const q = encodeQOI(img);
    expect(q[12]).toBe(4);
    const back = decodeQOI(q);
    expect(back.width).toBe(48);
    expect([...back.data]).toEqual([...img.data]);
    expect(q.length).toBeLessThan(48 * 40 * 4);
  });

  it('keeps a photo-like image with gradients and noise exactly', () => {
    const next = rng(11);
    const img = image(97, 61);
    for (let y = 0; y < 61; y++)
      for (let x = 0; x < 97; x++) {
        const n = Math.floor(next() * 9) - 4;
        setPixel(img, x, y, [(x * 2 + n) & 255, (y * 4 + x + n) & 255, (255 - x - y + n * 3) & 255, 255]);
      }
    const q = encodeQOI(img);
    expect(q[12]).toBe(3);
    expect([...decodeQOI(q).data]).toEqual([...img.data]);
  });

  it('keeps random pixels with random alpha exactly', () => {
    const next = rng(3);
    const img = image(64, 64);
    for (let i = 0; i < 64 * 64 * 4; i++) img.data[i] = next() < 0.3 && i >= 4 ? img.data[i - 4] : Math.floor(next() * 256);
    expect([...decodeQOI(encodeQOI(img)).data]).toEqual([...img.data]);
  });
});

describe('damaged QOI files', () => {
  it('rejects an unknown channel count or color space', () => {
    expect(() => decodeQOI(file(1, 1, [0xc0], 5))).toThrow(/number of channels \(5\)/);
    expect(() => decodeQOI(file(1, 1, [0xc0], 4, 2))).toThrow(/color space \(2\)/);
  });

  it('rejects an empty or huge size', () => {
    expect(() => decodeQOI(file(0, 5, [0xc0]))).toThrow(/no pixels/);
    expect(() => decodeQOI(file(40000, 2, [0xc0]))).toThrow(/too large/);
  });

  it('says a file is cut short when its chunks run out', () => {
    expect(() => decodeQOI(file(4, 1, [0xfe, 1, 2, 3]))).toThrow(/cut short/);
    expect(() => decodeQOI(file(2, 1, [0xfe, 1]))).toThrow(/cut short/);
    const whole = encodeQOI(image(20, 20, [5, 6, 7, 255]));
    expect(() => decodeQOI(whole.subarray(0, 12))).toThrow(/cut short/);
    // a header asking for more pixels than the data could ever hold is refused before anything is allocated
    expect(() => decodeQOI(file(10000, 10000, [0xfd]))).toThrow(/cut short/);
  });
});
