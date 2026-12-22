import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { encodeAPNG, isPNG, splitAPNG, type ApngPart } from '../../src/io/apng';

// --- a small independent PNG reader (RGBA8, not interlaced) to check what the encoder writes ---

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Chunk {
  type: string;
  data: Uint8Array;
  crcOk: boolean;
  at: number;
}

function chunks(png: Uint8Array): Chunk[] {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Chunk[] = [];
  let p = 8;
  while (p + 12 <= png.length) {
    const len = v.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    const data = png.subarray(p + 8, p + 8 + len);
    out.push({ type, data, crcOk: crc(png.subarray(p + 4, p + 8 + len)) === v.getUint32(p + 8 + len), at: p });
    p += 12 + len;
  }
  return out;
}

const be32 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(o);
const be16 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint16(o);

/** Decodes a standalone RGBA8 PNG (as splitAPNG makes them). */
function decode(png: Uint8Array): { w: number; h: number; rgba: Uint8Array } {
  const cs = chunks(png);
  const ihdr = cs.find((c) => c.type === 'IHDR')!.data;
  const w = be32(ihdr, 0);
  const h = be32(ihdr, 4);
  expect([ihdr[8], ihdr[9], ihdr[12]]).toEqual([8, 6, 0]);
  const z = cs.filter((c) => c.type === 'IDAT').map((c) => c.data);
  const joined = new Uint8Array(z.reduce((s, d) => s + d.length, 0));
  let at = 0;
  for (const d of z) {
    joined.set(d, at);
    at += d.length;
  }
  const raw = unzlibSync(joined);
  const row = w * 4;
  expect(raw.length).toBe(h * (row + 1));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const x = raw[y * (row + 1) + 1 + i];
      const a = i >= 4 ? out[y * row + i - 4] : 0;
      const b = y > 0 ? out[(y - 1) * row + i] : 0;
      const c = i >= 4 && y > 0 ? out[(y - 1) * row + i - 4] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else expect(f).toBe(0);
      out[y * row + i] = (x + pred) & 255;
    }
  }
  return { w, h, rgba: out };
}

/** Plays the split frames the way a viewer does and returns the picture after each frame. */
function play(width: number, height: number, parts: ApngPart[]): Uint8Array[] {
  const canvas = new Uint8Array(width * height * 4);
  const shown: Uint8Array[] = [];
  for (const part of parts) {
    const before = canvas.slice();
    const { w, h, rgba } = decode(part.png);
    expect([w, h]).toEqual([part.w, part.h]);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const d = ((part.y + y) * width + part.x + x) * 4;
        if (part.blend === 0 || rgba[s + 3] === 255) canvas.set(rgba.subarray(s, s + 4), d);
        else if (rgba[s + 3] > 0) throw new Error('the test player only blends opaque pixels');
      }
    }
    shown.push(canvas.slice());
    if (part.dispose === 1) {
      for (let y = 0; y < part.h; y++) canvas.fill(0, ((part.y + y) * width + part.x) * 4, ((part.y + y) * width + part.x + part.w) * 4);
    } else if (part.dispose === 2) canvas.set(before);
  }
  return shown;
}

/** A frame of the given size from a colour function. */
function frame(w: number, h: number, at: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(at(x, y), (y * w + x) * 4);
  return d;
}

/** Deterministic noise, so a failure can be repeated. */
function noise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s >>> 24;
  };
}

describe('animated PNG', () => {
  it('writes a valid animated PNG: checksums, frame count, sequence numbers', () => {
    const w = 6;
    const h = 4;
    const a = frame(w, h, (x, y) => [x * 40, y * 60, 100, 255]);
    const b = frame(w, h, (x, y) => (x === 2 && y === 1 ? [255, 0, 0, 255] : [x * 40, y * 60, 100, 255]));
    const c = frame(w, h, (x, y) => (y === 3 ? [0, 0, 0, 0] : [x * 40, y * 60, 100, 255]));
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 80 }, { rgba: c, delay: 120 }], w, h, { loop: 2 });
    expect(isPNG(png)).toBe(true);
    const cs = chunks(png);
    expect(cs.every((ch) => ch.crcOk)).toBe(true);
    expect(cs.map((ch) => ch.type)).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
    const actl = cs[1].data;
    expect([be32(actl, 0), be32(actl, 4)]).toEqual([3, 2]);
    // sequence numbers run 0, 1, 2… across fcTL and fdAT with no gaps
    const seqs = cs.filter((ch) => ch.type === 'fcTL' || ch.type === 'fdAT').map((ch) => be32(ch.data, 0));
    expect(seqs).toEqual([0, 1, 2, 3, 4]);
  });

  it('stores only the part that changed, and plays back exactly', () => {
    const w = 9;
    const h = 7;
    const base = (x: number, y: number): [number, number, number, number] => [(x * 29) & 255, (y * 37) & 255, 90, 255];
    const frames = [
      frame(w, h, base),
      frame(w, h, (x, y) => (x >= 3 && x <= 4 && y >= 2 && y <= 5 ? [255, 255, 0, 255] : base(x, y))),
      // a pixel turns transparent: the box must replace, not draw over
      frame(w, h, (x, y) => (x === 8 && y === 0 ? [0, 0, 0, 0] : x >= 3 && x <= 4 && y >= 2 && y <= 5 ? [255, 255, 0, 255] : base(x, y))),
    ];
    const split = splitAPNG(encodeAPNG(frames.map((rgba) => ({ rgba, delay: 100 })), w, h))!;
    expect(split).not.toBeNull();
    expect([split.width, split.height, split.loop]).toEqual([w, h, 0]);
    expect(split.frames.map((f) => [f.x, f.y, f.w, f.h])).toEqual([
      [0, 0, 9, 7],
      [3, 2, 2, 4],
      [8, 0, 1, 1],
    ]);
    expect(split.frames.every((f) => f.blend === 0 && f.dispose === 0)).toBe(true);
    const shown = play(w, h, split.frames);
    shown.forEach((pic, i) => expect(pic).toEqual(frames[i]));
  });

  it('merges identical frames into one longer frame', () => {
    const a = frame(3, 3, () => [10, 20, 30, 255]);
    const b = frame(3, 3, (x) => (x === 1 ? [200, 20, 30, 255] : [10, 20, 30, 255]));
    const split = splitAPNG(
      encodeAPNG(
        [
          { rgba: a, delay: 100 },
          { rgba: a.slice(), delay: 100 },
          { rgba: b, delay: 50 },
          { rgba: b.slice(), delay: 70 },
          { rgba: a.slice(), delay: 30 },
        ],
        3,
        3,
      ),
    )!;
    expect(split.frames.map((f) => f.delay)).toEqual([200, 120, 30]);
  });

  it('keeps the loop count', () => {
    const a = frame(2, 2, () => [1, 2, 3, 255]);
    const b = frame(2, 2, () => [4, 5, 6, 255]);
    for (const loop of [0, 1, 5]) {
      const split = splitAPNG(encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }], 2, 2, { loop }))!;
      expect(split.loop).toBe(loop);
    }
  });

  it('round-trips noisy frames through every row filter', () => {
    const w = 37;
    const h = 23;
    const rnd = noise(7);
    const frames: Uint8Array[] = [];
    let cur = frame(w, h, (x, y) => [rnd(), (x * y) & 255, x < 18 ? 255 : rnd(), y % 3 ? 255 : rnd()]);
    frames.push(cur);
    for (let i = 0; i < 5; i++) {
      cur = cur.slice();
      // change a random block each frame, sometimes with soft alpha
      const bx = rnd() % 30;
      const by = rnd() % 18;
      for (let y = by; y < by + 5; y++) for (let x = bx; x < bx + 7; x++) cur.set([rnd(), rnd(), rnd(), i % 2 ? rnd() : 255], (y * w + x) * 4);
      frames.push(cur);
    }
    const png = encodeAPNG(frames.map((rgba) => ({ rgba, delay: 60 })), w, h);
    const split = splitAPNG(png)!;
    expect(split.frames.length).toBe(6);
    // decode each part, paste it with "replace" and compare
    const canvas = new Uint8Array(w * h * 4);
    split.frames.forEach((part, i) => {
      const { rgba } = decode(part.png);
      for (let y = 0; y < part.h; y++) canvas.set(rgba.subarray(y * part.w * 4, (y + 1) * part.w * 4), ((part.y + y) * w + part.x) * 4);
      expect(canvas).toEqual(frames[i]);
    });
  });

  it('reads delays the way browsers do', () => {
    const colors: [number, number, number, number][] = [[1, 1, 1, 255], [2, 2, 2, 255], [3, 3, 3, 255], [4, 4, 4, 255], [5, 5, 5, 255]];
    const png = encodeAPNG(colors.map((c) => ({ rgba: frame(2, 1, () => c), delay: 100 })), 2, 1);
    const fctls = chunks(png).filter((c) => c.type === 'fcTL');
    const delay = (i: number, num: number, den: number) => png.set([num >> 8, num & 255, den >> 8, den & 255], fctls[i].at + 8 + 20);
    // 5/0 s: a denominator of 0 means hundredths, so 50 ms
    delay(0, 5, 0);
    // 0 s, and 1/100 s (10 ms): browsers play anything up to 10 ms at 100 ms
    delay(1, 0, 100);
    delay(2, 1, 100);
    // 11 ms plays as it says; 1/30 s rounds to 33 ms
    delay(3, 11, 1000);
    delay(4, 1, 30);
    const split = splitAPNG(png)!;
    expect(split.frames.map((f) => f.delay)).toEqual([50, 100, 100, 11, 33]);
  });

  it('writes delays browsers play as asked: at least 11 ms, and hundredths past 65.5 s', () => {
    const a = frame(2, 1, () => [1, 1, 1, 255]);
    const b = frame(2, 1, () => [2, 2, 2, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 10 }, { rgba: b, delay: 30_000 }, { rgba: b.slice(), delay: 50_000 }], 2, 1);
    const ctl = chunks(png).filter((c) => c.type === 'fcTL').map((c) => [be16(c.data, 20), be16(c.data, 22)]);
    expect(ctl).toEqual([
      [11, 1000],
      [8000, 100],
    ]);
    expect(splitAPNG(png)!.frames.map((f) => f.delay)).toEqual([11, 80_000]);
  });

  it('says how many frames the file was meant to have', () => {
    const a = frame(4, 4, () => [9, 9, 9, 255]);
    const b = frame(4, 4, (x) => [x * 50, 9, 9, 255]);
    const c = frame(4, 4, (x, y) => [x * 50, y * 50, 9, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }, { rgba: c, delay: 100 }], 4, 4);
    expect(splitAPNG(png)!.declared).toBe(3);
    const lastCtl = chunks(png).filter((ch) => ch.type === 'fcTL').pop()!;
    const cut = splitAPNG(png.subarray(0, lastCtl.at))!;
    expect([cut.frames.length, cut.declared]).toEqual([2, 3]);
  });

  it('is a still PNG when its animation control comes after the image data', () => {
    const a = frame(2, 2, () => [9, 9, 9, 255]);
    const b = frame(2, 2, () => [7, 7, 7, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }], 2, 2);
    const cs = chunks(png);
    const piece = (ch: Chunk) => png.subarray(ch.at, ch.at + ch.data.length + 12);
    const byType = (t: string) => cs.find((ch) => ch.type === t)!;
    // IHDR, IDAT, then acTL and the rest
    const order = [byType('IHDR'), byType('IDAT'), byType('acTL'), ...cs.filter((ch) => !['IHDR', 'IDAT', 'acTL'].includes(ch.type))];
    const parts = [png.subarray(0, 8), ...order.map(piece)];
    const moved = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
      moved.set(p, at);
      at += p.length;
    }
    expect(splitAPNG(moved)).toBeNull();
  });

  it('turns a first frame that restores the previous picture into one that clears', () => {
    const a = frame(2, 2, () => [1, 1, 1, 255]);
    const b = frame(2, 2, () => [2, 2, 2, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }], 2, 2);
    const first = chunks(png).find((c) => c.type === 'fcTL')!;
    png[first.at + 8 + 24] = 2;
    png[first.at + 8 + 25] = 1;
    const split = splitAPNG(png)!;
    expect(split.frames[0].dispose).toBe(1);
    expect(split.frames[0].blend).toBe(1);
  });

  it('leaves out a default image that is not part of the animation', () => {
    // IHDR, acTL, IDAT (no fcTL before it), then fcTL + fdAT
    const a = frame(2, 2, () => [9, 9, 9, 255]);
    const b = frame(2, 2, () => [7, 7, 7, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }], 2, 2);
    const cs = chunks(png);
    const firstCtl = cs.find((c) => c.type === 'fcTL')!;
    // cut out the first fcTL: the IDAT is then just the still image for viewers without APNG
    const cut = new Uint8Array(png.length - (firstCtl.data.length + 12));
    cut.set(png.subarray(0, firstCtl.at));
    cut.set(png.subarray(firstCtl.at + firstCtl.data.length + 12), firstCtl.at);
    const split = splitAPNG(cut)!;
    expect(split.frames.length).toBe(1);
    expect([split.frames[0].x, split.frames[0].y, split.frames[0].w, split.frames[0].h]).toEqual([0, 0, 2, 2]);
    expect(decode(split.frames[0].png).rgba).toEqual(b);
  });

  it('returns nothing for a still PNG or something that is not a PNG', () => {
    const a = frame(2, 2, () => [9, 9, 9, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }], 2, 2);
    // drop acTL and fcTL: an ordinary PNG
    const cs = chunks(png);
    const keep = cs.filter((c) => c.type !== 'acTL' && c.type !== 'fcTL');
    const parts = [png.subarray(0, 8), ...keep.map((c) => png.subarray(c.at, c.at + c.data.length + 12))];
    const still = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
      still.set(p, at);
      at += p.length;
    }
    expect(isPNG(still)).toBe(true);
    expect(splitAPNG(still)).toBeNull();
    expect(isPNG(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]))).toBe(false);
    expect(splitAPNG(Uint8Array.from([1, 2, 3]))).toBeNull();
  });

  it('survives a file cut short', () => {
    const a = frame(4, 4, () => [9, 9, 9, 255]);
    const b = frame(4, 4, (x) => [x * 50, 9, 9, 255]);
    const png = encodeAPNG([{ rgba: a, delay: 100 }, { rgba: b, delay: 100 }], 4, 4);
    const lastFd = chunks(png).filter((c) => c.type === 'fdAT').pop()!;
    // cut inside the last frame's data: the first frame still comes through
    const split = splitAPNG(png.subarray(0, lastFd.at + 10))!;
    expect(split.frames.length).toBe(1);
    expect(be16(png, 0)).toBe(0x8950);
  });
});
