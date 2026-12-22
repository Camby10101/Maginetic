import { describe, expect, it } from 'vitest';
import { encodeGIF, lzwEncode } from '../../src/io/gif';
import { isGIF, lzwDecode, parseGIF, playGIF, readGIF } from '../../src/io/gifread';

/** RGBA frame data from a list of colours per pixel (null = transparent). */
function rgba(w: number, h: number, at: (x: number, y: number) => [number, number, number] | null): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c) d.set([...c, 255], (y * w + x) * 4);
    }
  }
  return d;
}

const px = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];

/**
 * A hand-built GIF: a 4-colour global table (red, green, blue, white) and the given images, for cases our
 * encoder never writes. `cut` keeps only that many bytes of an image's LZW data.
 */
function handmade(
  w: number,
  h: number,
  images: { x: number; y: number; w: number; h: number; idx: number[]; disposal?: number; transparent?: number; delay?: number; interlaced?: boolean; cut?: number }[],
): Uint8Array {
  const out: number[] = [];
  const word = (v: number) => out.push(v & 255, v >> 8);
  out.push(...[...'GIF89a'].map((c) => c.charCodeAt(0)));
  word(w);
  word(h);
  out.push(0x80 | 0x70 | 1, 0, 0); // global table of 4
  out.push(255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255); // red, green, blue, white
  for (const im of images) {
    out.push(0x21, 0xf9, 4, ((im.disposal ?? 0) << 2) | (im.transparent !== undefined ? 1 : 0));
    word(im.delay ?? 10);
    out.push(im.transparent ?? 0, 0);
    out.push(0x2c);
    word(im.x);
    word(im.y);
    word(im.w);
    word(im.h);
    out.push(im.interlaced ? 0x40 : 0);
    out.push(2);
    const data = lzwEncode(Uint8Array.from(im.idx), 2).subarray(0, im.cut ?? Infinity);
    for (let i = 0; i < data.length; i += 255) {
      const part = data.subarray(i, i + 255);
      out.push(part.length, ...part);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}

describe('GIF reading', () => {
  it('recognises GIF files', () => {
    expect(isGIF(new TextEncoder().encode('GIF89a......'))).toBe(true);
    expect(isGIF(new TextEncoder().encode('GIF87a......'))).toBe(true);
    expect(isGIF(new TextEncoder().encode('PNG.........'))).toBe(false);
  });

  it('decodes what the LZW encoder wrote, across code-size changes and table resets', () => {
    // enough varied data to fill the 4096-entry table more than once
    const src = new Uint8Array(30_000);
    let s = 1;
    for (let i = 0; i < src.length; i++) {
      s = (s * 214013 + 2531011) & 0x7fffffff;
      src[i] = (s >> 16) % 7 === 0 ? (s >> 8) & 255 : i % 13;
    }
    const { indices, complete } = lzwDecode(lzwEncode(src, 8), 8, src.length);
    expect(complete).toBe(true);
    expect(indices).toEqual(src);
  });

  it('reads an animation written by the GIF exporter: frames, delays, transparency and loop', () => {
    const w = 5;
    const h = 4;
    const frames = [
      { data: rgba(w, h, (x, y) => (x === y ? [255, 0, 0] : null)), delay: 100 },
      { data: rgba(w, h, (x) => (x < 2 ? [0, 0, 255] : [20, 200, 40])), delay: 250 },
      { data: rgba(w, h, () => null), delay: 40 },
    ];
    const gif = readGIF(encodeGIF(frames, w, h, { loop: 0 }));
    expect(gif.width).toBe(w);
    expect(gif.height).toBe(h);
    expect(gif.loop).toBe(0);
    expect(gif.frames.map((f) => f.delay)).toEqual([100, 250, 40]);
    expect(gif.frames.map((f) => [...f.rgba])).toEqual(frames.map((f) => [...f.data]));
    expect(gif.warnings).toEqual([]);
  });

  it('a GIF that plays once has no loop', () => {
    const f = { data: rgba(2, 2, () => [1, 2, 3]), delay: 100 };
    expect(readGIF(encodeGIF([f, f], 2, 2, { loop: -1 })).loop).toBe(-1);
  });

  it('draws each frame over the last unless told otherwise (disposal 0/1)', () => {
    const gif = readGIF(
      handmade(3, 1, [
        { x: 0, y: 0, w: 3, h: 1, idx: [0, 0, 0] },
        // only the middle pixel changes; the rest of the picture stays
        { x: 1, y: 0, w: 1, h: 1, idx: [1], disposal: 1 },
      ]),
    );
    expect(px(gif.frames[1].rgba, 3, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(gif.frames[1].rgba, 3, 1, 0)).toEqual([0, 255, 0, 255]);
  });

  it('clears a frame’s area afterwards with disposal 2, and puts the picture back with disposal 3', () => {
    const gif = readGIF(
      handmade(3, 1, [
        { x: 0, y: 0, w: 3, h: 1, idx: [0, 0, 0] },
        { x: 0, y: 0, w: 1, h: 1, idx: [2], disposal: 3 },
        { x: 1, y: 0, w: 1, h: 1, idx: [3], disposal: 2 },
        { x: 2, y: 0, w: 1, h: 1, idx: [1] },
      ]),
    );
    // frame 2 draws blue at x 0, then disposal 3 restores red
    expect(px(gif.frames[1].rgba, 3, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(gif.frames[2].rgba, 3, 0, 0)).toEqual([255, 0, 0, 255]);
    // frame 3 draws white at x 1, then disposal 2 clears it for frame 4
    expect(px(gif.frames[2].rgba, 3, 1, 0)).toEqual([255, 255, 255, 255]);
    expect(px(gif.frames[3].rgba, 3, 1, 0)).toEqual([0, 0, 0, 0]);
    expect(px(gif.frames[3].rgba, 3, 2, 0)).toEqual([0, 255, 0, 255]);
  });

  it('leaves transparent indices see-through', () => {
    const gif = readGIF(
      handmade(2, 1, [
        { x: 0, y: 0, w: 2, h: 1, idx: [0, 1] },
        { x: 0, y: 0, w: 2, h: 1, idx: [3, 2], transparent: 3 },
      ]),
    );
    expect(px(gif.frames[1].rgba, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(gif.frames[1].rgba, 2, 1, 0)).toEqual([0, 0, 255, 255]);
  });

  it('puts interlaced rows back in order', () => {
    const h = 9;
    // stored order: rows 0, 8, 4, 2, 6, 1, 3, 5, 7; each stored row holds its own row number mod 4
    const order = [0, 8, 4, 2, 6, 1, 3, 5, 7];
    const gif = readGIF(handmade(1, h, [{ x: 0, y: 0, w: 1, h, idx: order.map((r) => r % 4), interlaced: true }]));
    const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
    for (let y = 0; y < h; y++) expect(px(gif.frames[0].rgba, 1, 0, y).slice(0, 3)).toEqual(colors[y % 4]);
  });

  it('grows the picture to hold a first image that runs past it, as Chromium does', () => {
    const gif = readGIF(handmade(4, 3, [{ x: 2, y: 1, w: 3, h: 3, idx: [1, 1, 1, 1, 1, 1, 1, 1, 1] }]));
    expect([gif.width, gif.height]).toEqual([5, 4]);
    expect(px(gif.frames[0].rgba, 5, 2, 1)).toEqual([0, 255, 0, 255]);
    expect(px(gif.frames[0].rgba, 5, 4, 3)).toEqual([0, 255, 0, 255]);
    expect(px(gif.frames[0].rgba, 5, 1, 1)).toEqual([0, 0, 0, 0]);
  });

  it('gives a file with no screen size the size of its first image', () => {
    const gif = readGIF(handmade(0, 0, [{ x: 0, y: 0, w: 2, h: 1, idx: [0, 1] }, { x: 0, y: 0, w: 1, h: 1, idx: [2] }]));
    expect([gif.width, gif.height]).toEqual([2, 1]);
    expect(px(gif.frames[1].rgba, 2, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(gif.frames[1].rgba, 2, 1, 0)).toEqual([0, 255, 0, 255]);
  });

  it('cuts off later images at the edges of the picture', () => {
    const gif = readGIF(
      handmade(3, 2, [
        { x: 0, y: 0, w: 3, h: 2, idx: [3, 3, 3, 3, 3, 3] },
        { x: 1, y: 1, w: 3, h: 2, idx: [0, 1, 2, 0, 1, 2] },
      ]),
    );
    expect([gif.width, gif.height]).toEqual([3, 2]);
    expect(px(gif.frames[1].rgba, 3, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(px(gif.frames[1].rgba, 3, 2, 1)).toEqual([0, 255, 0, 255]);
    expect(px(gif.frames[1].rgba, 3, 0, 1)).toEqual([255, 255, 255, 255]);
  });

  it('gives an image without a size the whole picture', () => {
    const gif = readGIF(handmade(2, 1, [{ x: 0, y: 0, w: 2, h: 1, idx: [0, 0] }, { x: 0, y: 0, w: 0, h: 0, idx: [1, 2] }]));
    expect(px(gif.frames[1].rgba, 2, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(px(gif.frames[1].rgba, 2, 1, 0)).toEqual([0, 0, 255, 255]);
  });

  it('takes disposal 4 to mean "restore to previous", as browsers do', () => {
    const gif = readGIF(
      handmade(3, 1, [
        { x: 0, y: 0, w: 3, h: 1, idx: [0, 0, 0] },
        { x: 0, y: 0, w: 1, h: 1, idx: [2], disposal: 4 },
        { x: 2, y: 0, w: 1, h: 1, idx: [1] },
      ]),
    );
    expect(px(gif.frames[1].rgba, 3, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(gif.frames[2].rgba, 3, 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('restores a first frame with disposal 3 to transparency', () => {
    const gif = readGIF(handmade(3, 1, [{ x: 0, y: 0, w: 2, h: 1, idx: [0, 0], disposal: 3 }, { x: 2, y: 0, w: 1, h: 1, idx: [1] }]));
    expect([...gif.frames[1].rgba]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255]);
  });

  it('shows tiny delays at the browser speed: 10 ms or less plays at 100 ms', () => {
    const gif = readGIF(
      handmade(1, 1, [
        { x: 0, y: 0, w: 1, h: 1, idx: [0], delay: 0 },
        { x: 0, y: 0, w: 1, h: 1, idx: [1], delay: 1 },
        { x: 0, y: 0, w: 1, h: 1, idx: [2], delay: 2 },
        { x: 0, y: 0, w: 1, h: 1, idx: [3], delay: 7 },
      ]),
    );
    expect(gif.frames.map((f) => f.delay)).toEqual([100, 100, 20, 70]);
  });

  it('leaves the pixels a frame cut short never reached as they were', () => {
    const w = 64;
    const gif = readGIF(
      handmade(w, 1, [
        { x: 0, y: 0, w, h: 1, idx: Array(w).fill(3) },
        // a run of green whose data stops halfway
        { x: 0, y: 0, w, h: 1, idx: Array(w).fill(1), cut: 4 },
      ]),
    );
    const second = gif.frames[1].rgba;
    const colors = Array.from({ length: w }, (_, x) => px(second, w, x, 0).join());
    expect(colors[0]).toBe('0,255,0,255');
    expect(colors[w - 1]).toBe('255,255,255,255');
    // nothing is painted with colour 0 (red) where the data ran out
    expect(colors.includes('255,0,0,255')).toBe(false);
    expect(gif.warnings.some((s) => s.includes('cut short'))).toBe(true);
  });

  it('maps out every image without decoding, then decodes only the ones asked for', () => {
    const f = (c: [number, number, number]) => ({ data: rgba(2, 2, () => c), delay: 120 });
    const bytes = encodeGIF([f([255, 0, 0]), f([0, 255, 0]), f([0, 0, 255]), f([9, 9, 9])], 2, 2);
    const g = parseGIF(bytes);
    expect(g.images.length).toBe(4);
    expect(g.images.map((im) => [im.delay, im.dispose])).toEqual(Array(4).fill([120, 'clear']));
    const seen: number[][] = [];
    playGIF(bytes, g, 2, (picture, delay) => seen.push([...picture.subarray(0, 4), delay]));
    expect(seen).toEqual([
      [255, 0, 0, 255, 120],
      [0, 255, 0, 255, 120],
    ]);
  });

  it('keeps the images before a cut in the middle of an image header', () => {
    const good = handmade(2, 1, [
      { x: 0, y: 0, w: 2, h: 1, idx: [0, 1] },
      { x: 0, y: 0, w: 2, h: 1, idx: [2, 3] },
    ]);
    // the second image's descriptor follows its 8-byte graphic control block: cut just after its separator
    const controls = [...good.keys()].filter((i) => good[i] === 0x21 && good[i + 1] === 0xf9);
    const second = controls[1] + 8;
    expect(good[second]).toBe(0x2c);
    const gif = readGIF(good.subarray(0, second + 3));
    expect(gif.frames.length).toBe(1);
    expect(gif.warnings.length).toBeGreaterThan(0);
  });

  it('reads past a damaged ending, and refuses files that are not GIFs or have no pictures', () => {
    const good = handmade(2, 1, [{ x: 0, y: 0, w: 2, h: 1, idx: [0, 1] }]);
    const cut = good.subarray(0, good.length - 4);
    const gif = readGIF(cut);
    expect(gif.frames.length).toBe(1);
    expect(() => readGIF(new TextEncoder().encode('not a gif'))).toThrow('not a GIF');
    expect(() => readGIF(good.subarray(0, 30))).toThrow();
  });

  it('refuses animations too large to hold in memory', () => {
    const f = { data: rgba(10, 10, () => [9, 9, 9]), delay: 100 };
    expect(() => readGIF(encodeGIF([f, f, f], 10, 10), { maxPixels: 250 })).toThrow('too large');
  });
});
