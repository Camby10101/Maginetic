import { unzlibSync, zlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { apngDelay, browserDelay, cutToContent, FrameCompositor, frameDuration, gifDelay, MAX_FRAMES, planFrames, type FrameBox } from '../../src/io/animframes';
import { apngBox, encodeAPNG, splitAPNG } from '../../src/io/apng';
import { encodeGIF } from '../../src/io/gif';
import { parseGIF, playGIF, readGIF } from '../../src/io/gifread';

type RGBA = [number, number, number, number];
const R: RGBA = [255, 0, 0, 255];
const G: RGBA = [0, 255, 0, 255];
const B: RGBA = [0, 0, 255, 255];
const W: RGBA = [255, 255, 255, 255];
const _: RGBA = [0, 0, 0, 0];

/** Pixels from rows of colours. */
function pixels(rows: RGBA[][]): Uint8ClampedArray {
  return Uint8ClampedArray.from(rows.flat(2));
}

/** A picture as rows of colours, to compare. */
function rowsOf(px: ArrayLike<number>, w: number): number[][][] {
  const out: number[][][] = [];
  for (let i = 0; i < px.length; i += w * 4) {
    const row: number[][] = [];
    for (let x = 0; x < w; x++) row.push(Array.from({ length: 4 }, (_, k) => px[i + x * 4 + k]));
    out.push(row);
  }
  return out;
}

const box = (x: number, y: number, rows: RGBA[][], o: Partial<FrameBox> = {}): FrameBox => ({
  x,
  y,
  w: rows[0].length,
  h: rows.length,
  rgba: pixels(rows),
  blend: 'over',
  dispose: 'keep',
  ...o,
});

// ---------- a hand-built APNG, for dispose and blend choices our encoder never makes ----------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function pngChunk(type: string, data: number[] | Uint8Array): number[] {
  const body = [...type].map((c) => c.charCodeAt(0)).concat([...data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  c = (c ^ 0xffffffff) >>> 0;
  const be = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  return [...be(data.length), ...body, ...be(c)];
}

interface HandFrame {
  x: number;
  y: number;
  rows: RGBA[][];
  dispose: number;
  blend: number;
  /** Hundredths of a second. */
  delay?: number;
}

/** An APNG of RGBA frames with the given boxes, dispose_op and blend_op (filter 0 rows). */
function handAPNG(width: number, height: number, frames: HandFrame[]): Uint8Array {
  const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const be16 = (v: number) => [(v >>> 8) & 255, v & 255];
  const out = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  out.push(...pngChunk('IHDR', [...be32(width), ...be32(height), 8, 6, 0, 0, 0]));
  out.push(...pngChunk('acTL', [...be32(frames.length), ...be32(0)]));
  let seq = 0;
  frames.forEach((f, i) => {
    const w = f.rows[0].length;
    const h = f.rows.length;
    out.push(...pngChunk('fcTL', [...be32(seq++), ...be32(w), ...be32(h), ...be32(f.x), ...be32(f.y), ...be16(f.delay ?? 10), ...be16(100), f.dispose, f.blend]));
    const raw = f.rows.flatMap((row) => [0, ...row.flat()]);
    const z = zlibSync(Uint8Array.from(raw));
    out.push(...(i === 0 ? pngChunk('IDAT', z) : pngChunk('fdAT', [...be32(seq++), ...z])));
  });
  out.push(...pngChunk('IEND', []));
  return Uint8Array.from(out);
}

/** Decodes a standalone RGBA8 PNG as splitAPNG makes them (all five row filters). */
function decodePNG(png: Uint8Array): Uint8Array {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let w = 0;
  let h = 0;
  const z: number[] = [];
  while (p + 12 <= png.length) {
    const len = v.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    if (type === 'IHDR') {
      w = v.getUint32(p + 8);
      h = v.getUint32(p + 12);
    } else if (type === 'IDAT') z.push(...png.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = unzlibSync(Uint8Array.from(z));
  const row = w * 4;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const a = i >= 4 ? out[y * row + i - 4] : 0;
      const b = y > 0 ? out[(y - 1) * row + i] : 0;
      const c = i >= 4 && y > 0 ? out[(y - 1) * row + i - 4] : 0;
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * row + i] = (raw[y * (row + 1) + 1 + i] + pred) & 255;
    }
  }
  return out;
}

/** Plays an APNG the way the importer does, with a pure PNG decoder standing in for the browser's. */
function playAPNG(bytes: Uint8Array): { pictures: number[][][][]; delays: number[] } {
  const split = splitAPNG(bytes)!;
  const comp = new FrameCompositor(split.width, split.height);
  const pictures: number[][][][] = [];
  for (const part of split.frames) pictures.push(rowsOf(comp.draw(apngBox(part, decodePNG(part.png))), split.width));
  return { pictures, delays: split.frames.map((f) => f.delay) };
}

describe('building up frames', () => {
  it('"replace" puts the box in place of what is there, transparency and all', () => {
    const c = new FrameCompositor(3, 1);
    c.draw(box(0, 0, [[R, R, R]]));
    const pic = c.draw(box(1, 0, [[_, G]], { blend: 'replace' }));
    expect(rowsOf(pic, 3)).toEqual([[R, _, G]]);
  });

  it('"over" leaves the picture where the box is see-through', () => {
    const c = new FrameCompositor(3, 1);
    c.draw(box(0, 0, [[R, R, R]]));
    expect(rowsOf(c.draw(box(0, 0, [[_, G, _]])), 3)).toEqual([[R, G, R]]);
  });

  it('"over" mixes soft alpha the way straight-alpha compositing does', () => {
    const c = new FrameCompositor(2, 1);
    c.draw(box(0, 0, [[B, [0, 0, 255, 128]]]));
    const pic = c.draw(box(0, 0, [[[255, 0, 0, 128], [255, 0, 0, 128]]]));
    // half red over blue: opaque purple; half red over half blue: three quarters alpha, two thirds red
    expect(rowsOf(pic, 2)).toEqual([[[128, 0, 127, 255], [170, 0, 85, 192]]]);
  });

  it('leaves a box, clears it, or puts back what was under it before the next frame', () => {
    const c = new FrameCompositor(3, 1);
    c.draw(box(0, 0, [[R, R, R]]));
    // shows blue, then puts the red back
    expect(rowsOf(c.draw(box(0, 0, [[B]], { dispose: 'restore' })), 3)).toEqual([[B, R, R]]);
    // shows white, then clears its box
    expect(rowsOf(c.draw(box(1, 0, [[W]], { dispose: 'clear' })), 3)).toEqual([[R, W, R]]);
    // shows green, which stays
    expect(rowsOf(c.draw(box(2, 0, [[G]])), 3)).toEqual([[R, _, G]]);
    expect(rowsOf(c.draw(box(0, 0, [[_]])), 3)).toEqual([[R, _, G]]);
  });

  it('puts back transparency after a first frame that restores', () => {
    const c = new FrameCompositor(2, 1);
    expect(rowsOf(c.draw(box(0, 0, [[R, R]], { dispose: 'restore' })), 2)).toEqual([[R, R]]);
    expect(rowsOf(c.draw(box(1, 0, [[G]])), 2)).toEqual([[_, G]]);
  });

  it('cuts boxes off at the edges, for drawing and for clearing', () => {
    const c = new FrameCompositor(2, 2);
    c.draw(box(0, 0, [[W, W], [W, W]]));
    const pic = c.draw(box(1, 1, [[R, R], [R, R]], { dispose: 'clear' }));
    expect(rowsOf(pic, 2)).toEqual([[W, W], [W, R]]);
    expect(rowsOf(c.draw(box(5, 5, [[G]])), 2)).toEqual([[W, W], [W, _]]);
  });

  it('changes nothing for a frame that could not be read', () => {
    const c = new FrameCompositor(2, 1);
    c.draw(box(0, 0, [[R, G]]));
    expect(rowsOf(c.draw({ x: 0, y: 0, w: 2, h: 1, rgba: null, blend: 'replace', dispose: 'clear' }), 2)).toEqual([[R, G]]);
    expect(rowsOf(c.draw(box(0, 0, [[_, _]])), 2)).toEqual([[R, G]]);
  });
});

describe('frame delays', () => {
  it('play 10 ms or less at 100 ms, as browsers do', () => {
    expect([0, 1, 10, 11, 20, 100].map(browserDelay)).toEqual([100, 100, 100, 11, 20, 100]);
  });

  it('read GIF delays in hundredths of a second', () => {
    expect([0, 1, 2, 7, 50].map(gifDelay)).toEqual([100, 100, 20, 70, 500]);
  });

  it('read APNG delays as fractions of a second, a denominator of 0 meaning hundredths', () => {
    expect(apngDelay(5, 0)).toBe(50);
    expect(apngDelay(1, 100)).toBe(100);
    expect(apngDelay(0, 0)).toBe(100);
    expect(apngDelay(11, 1000)).toBe(11);
    expect(apngDelay(1, 30)).toBe(33);
    expect(apngDelay(3, 1)).toBe(3000);
  });

  it('keep document durations between 10 ms and 65 s', () => {
    expect([100, 33.4, 5, 100_000, Number.NaN].map(frameDuration)).toEqual([100, 33, 10, 65_000, 100]);
  });
});

describe('how many frames open', () => {
  it('opens every frame of an ordinary animation', () => {
    expect(planFrames(64, 64, 24)).toEqual({ keep: 24, note: null });
  });

  it(`opens no more than ${MAX_FRAMES} frames, and says so`, () => {
    expect(planFrames(16, 16, 1500)).toEqual({ keep: MAX_FRAMES, note: `Only the first ${MAX_FRAMES} of 1500 frames were opened.` });
  });

  it('opens only as many large frames as fit in memory, and says why', () => {
    const plan = planFrames(1000, 1000, 500);
    expect(plan.keep).toBe(150);
    expect(plan.note).toBe('Only the first 150 of 500 frames were opened: all of them would not fit in memory.');
    expect(planFrames(12_000, 12_000, 3).note).toBe('Only the first of 3 frames was opened: all of them would not fit in memory.');
  });

  it('refuses frames larger than a document can be', () => {
    expect(() => planFrames(30_001, 10, 2)).toThrow('too large');
    expect(() => planFrames(20_000, 20_000, 2)).toThrow('up to 30000 px a side and 200 megapixels');
    expect(planFrames(30_000, 10, 2).keep).toBe(2);
  });
});

describe('cutting frames down to what is drawn', () => {
  it('finds the box around the pixels that show and copies them out', () => {
    const pic = pixels([
      [_, _, _, _],
      [_, R, _, _],
      [_, _, G, _],
    ]);
    const cut = cutToContent(pic, 4, 3)!;
    expect([cut.x, cut.y, cut.w, cut.h]).toEqual([1, 1, 2, 2]);
    expect(rowsOf(cut.rgba, 2)).toEqual([
      [R, _],
      [_, G],
    ]);
    pic.fill(9);
    expect(cut.rgba[0]).toBe(255);
  });

  it('gives nothing for an empty picture', () => {
    expect(cutToContent(new Uint8ClampedArray(4 * 4 * 4), 4, 4)).toBeNull();
  });

  it('finds the same box as looking at every pixel, for scattered pixels and buffers at any offset', () => {
    let seed = 11;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    for (let t = 0; t < 300; t++) {
      const w = 1 + rnd(13);
      const h = 1 + rnd(9);
      const shift = rnd(4);
      const store = new Uint8Array(w * h * 4 + shift);
      const px = store.subarray(shift);
      const dots = rnd(5);
      for (let k = 0; k < dots; k++) px.set([rnd(256), rnd(256), rnd(256), 1 + rnd(255)], (rnd(h) * w + rnd(w)) * 4);
      // colour without alpha must not count
      px[(rnd(h) * w + rnd(w)) * 4] ||= 7;
      let x0 = w;
      let y0 = h;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!px[(y * w + x) * 4 + 3]) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
      const cut = cutToContent(px, w, h);
      if (x1 < 0) expect(cut).toBeNull();
      else {
        expect([cut!.x, cut!.y, cut!.w, cut!.h]).toEqual([x0, y0, x1 - x0 + 1, y1 - y0 + 1]);
        for (let y = 0; y < cut!.h; y++) expect([...cut!.rgba.subarray(y * cut!.w * 4, (y + 1) * cut!.w * 4)]).toEqual([...px.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4)]);
      }
    }
  });
});

describe('opening animated PNGs', () => {
  it('plays dispose and blend choices the way the APNG spec says', () => {
    const { pictures, delays } = playAPNG(
      handAPNG(3, 2, [
        // the first frame's "previous" acts as "background": its box is cleared afterwards
        { x: 0, y: 0, rows: [[R, R, R], [R, R, R]], dispose: 2, blend: 0, delay: 0 },
        // drawn over what is there, then left
        { x: 0, y: 0, rows: [[G, _, _]], dispose: 0, blend: 1, delay: 1 },
        // replaces its box, see-through pixel included, then is put back
        { x: 1, y: 0, rows: [[B, _], [B, B]], dispose: 2, blend: 0, delay: 5 },
        // drawn over, then cleared
        { x: 2, y: 1, rows: [[W]], dispose: 1, blend: 1, delay: 50 },
        { x: 0, y: 1, rows: [[[0, 0, 255, 128]]], dispose: 0, blend: 1 },
      ]),
    );
    expect(pictures).toEqual([
      [[R, R, R], [R, R, R]],
      [[G, _, _], [_, _, _]],
      [[G, B, _], [_, B, B]],
      [[G, _, _], [_, _, W]],
      [[G, _, _], [[0, 0, 255, 128], _, _]],
    ]);
    // hundredths of a second, with 10 ms or less played at 100 ms
    expect(delays).toEqual([100, 100, 50, 500, 100]);
  });

  it('gets back exactly the frames the encoder was given, soft alpha included', () => {
    const w = 7;
    const h = 5;
    const frames = [0, 1, 2, 3].map((k) =>
      Uint8Array.from({ length: w * h * 4 }, (_, i) => {
        const p = i >> 2;
        const x = p % w;
        const ch = i & 3;
        if (ch === 3) return x === k ? 0 : x === k + 1 ? 90 : 255;
        return (p * 37 + ch * 71 + k * 13) & 255;
      }),
    );
    const { pictures, delays } = playAPNG(encodeAPNG(frames.map((rgba, k) => ({ rgba, delay: 40 + k * 10 })), w, h));
    expect(pictures).toEqual(frames.map((f) => rowsOf(f, w)));
    expect(delays).toEqual([40, 50, 60, 70]);
  });
});

describe('opening animated GIFs', () => {
  it('cuts each frame down and puts it back the same', () => {
    const w = 6;
    const h = 4;
    const at = (k: number) => (x: number, y: number) => (x === k || y === k % h ? [40 * k, 200, 90, 255] : [0, 0, 0, 0]);
    const frames = [0, 1, 2].map((k) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(k)(x, y), (y * w + x) * 4);
      return { data, delay: 80 };
    });
    const bytes = encodeGIF(frames, w, h);
    const g = parseGIF(bytes);
    const rebuilt: Uint8ClampedArray[] = [];
    playGIF(bytes, g, g.images.length, (picture) => {
      const cut = cutToContent(picture, w, h);
      const whole = new Uint8ClampedArray(w * h * 4);
      if (cut) for (let y = 0; y < cut.h; y++) whole.set(cut.rgba.subarray(y * cut.w * 4, (y + 1) * cut.w * 4), ((cut.y + y) * w + cut.x) * 4);
      rebuilt.push(whole);
    });
    expect(rebuilt).toEqual(readGIF(bytes).frames.map((f) => f.rgba));
    expect(rebuilt).toEqual(frames.map((f) => f.data));
  });
});
