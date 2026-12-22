import { describe, expect, it } from 'vitest';
import { rotateNearest, rotSprite, scale2x, scale3x, scaleNearest, type Img } from '../../src/core/pixelscale';
import { image, setPixel } from './helpers';

type RGBA = [number, number, number, number];

const INK: Record<string, RGBA> = {
  '.': [0, 0, 0, 0],
  a: [230, 40, 40, 255],
  b: [40, 90, 230, 255],
  c: [250, 210, 60, 255],
  d: [30, 30, 30, 255],
};

/** An image from rows of INK letters. */
function art(rows: string[]): Img {
  const img = image(rows[0].length, rows.length);
  rows.forEach((r, y) => [...r].forEach((ch, x) => setPixel(img, x, y, INK[ch])));
  return img;
}

/** RGBA at (x, y), clamped to the image. */
function at(img: Img, x: number, y: number): RGBA {
  const i = (Math.min(img.height - 1, Math.max(0, y)) * img.width + Math.min(img.width - 1, Math.max(0, x))) * 4;
  return [...img.data.subarray(i, i + 4)] as RGBA;
}

/** The image as rows of INK letters: any fully transparent pixel reads ".", an unknown colour "?". */
function rows(img: Img): string[] {
  const out: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let r = '';
    for (let x = 0; x < img.width; x++) {
      const p = at(img, x, y);
      r += p[3] === 0 ? '.' : (Object.keys(INK).find((k) => INK[k].every((v, i) => v === p[i])) ?? '?');
    }
    out.push(r);
  }
  return out;
}

const opaqueColors = (img: Img) => {
  const s = new Set<string>();
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3]) s.add(img.data.subarray(i, i + 4).join(','));
  return s;
};
const opaqueCount = (img: Img) => img.data.filter((_, i) => i % 4 === 3 && img.data[i] > 0).length;

/** Seeded random numbers (mulberry32), so failures repeat. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomImage(rand: () => number, w: number, h: number, inks: RGBA[]): Img {
  const img = image(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(img, x, y, inks[Math.floor(rand() * inks.length)]);
  return img;
}

// ---------- reference implementations, written straight from the rules ----------

/** What pixels compare by: any fully transparent pixel is the same. */
const same = (p: RGBA, q: RGBA) => (p[3] === 0 && q[3] === 0) || p.every((v, i) => v === q[i]);

function refScale2x(src: Img): Img {
  const out = image(src.width * 2, src.height * 2);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const [B, D, E, F, H] = [at(src, x, y - 1), at(src, x - 1, y), at(src, x, y), at(src, x + 1, y), at(src, x, y + 1)];
      const eq = same;
      setPixel(out, 2 * x, 2 * y, eq(D, B) && !eq(B, F) && !eq(D, H) ? D : E);
      setPixel(out, 2 * x + 1, 2 * y, eq(B, F) && !eq(B, D) && !eq(F, H) ? F : E);
      setPixel(out, 2 * x, 2 * y + 1, eq(D, H) && !eq(D, B) && !eq(H, F) ? D : E);
      setPixel(out, 2 * x + 1, 2 * y + 1, eq(H, F) && !eq(D, H) && !eq(B, F) ? F : E);
    }
  }
  return out;
}

/** AdvMAME3x as published on scale2x.it, in its long form. */
function refScale3x(src: Img): Img {
  const out = image(src.width * 3, src.height * 3);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const [A, B, C] = [at(src, x - 1, y - 1), at(src, x, y - 1), at(src, x + 1, y - 1)];
      const [D, E, F] = [at(src, x - 1, y), at(src, x, y), at(src, x + 1, y)];
      const [G, H, I] = [at(src, x - 1, y + 1), at(src, x, y + 1), at(src, x + 1, y + 1)];
      const eq = same;
      const ne = (p: RGBA, q: RGBA) => !same(p, q);
      const e = [
        eq(D, B) && ne(B, F) && ne(D, H) ? D : E,
        (eq(D, B) && ne(B, F) && ne(D, H) && ne(E, C)) || (eq(B, F) && ne(B, D) && ne(F, H) && ne(E, A)) ? B : E,
        eq(B, F) && ne(B, D) && ne(F, H) ? F : E,
        (eq(D, B) && ne(B, F) && ne(D, H) && ne(E, G)) || (eq(D, H) && ne(D, B) && ne(H, F) && ne(E, A)) ? D : E,
        E,
        (eq(B, F) && ne(B, D) && ne(F, H) && ne(E, I)) || (eq(H, F) && ne(D, H) && ne(B, F) && ne(E, C)) ? F : E,
        eq(D, H) && ne(D, B) && ne(H, F) ? D : E,
        (eq(D, H) && ne(D, B) && ne(H, F) && ne(E, I)) || (eq(H, F) && ne(D, H) && ne(B, F) && ne(E, G)) ? H : E,
        eq(H, F) && ne(D, H) && ne(B, F) ? F : E,
      ];
      e.forEach((p, k) => setPixel(out, 3 * x + (k % 3), 3 * y + Math.floor(k / 3), p));
    }
  }
  return out;
}

/** A square image turned by q clockwise quarter turns, by moving pixels. */
function turned(src: Img, q: number): Img {
  const n = src.width;
  const out = image(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [sx, sy] = [[x, y], [y, n - 1 - x], [n - 1 - x, n - 1 - y], [n - 1 - y, x]][q];
      setPixel(out, x, y, at(src, sx, sy));
    }
  }
  return out;
}

/** RotSprite done the long way: a whole 8× image, rotated about 8 × the centre, read at (8x + 4, 8y + 4). */
function refRotSprite(src: Img, deg: number, cx = src.width / 2, cy = src.height / 2): Img {
  const big = refScale2x(refScale2x(refScale2x(src)));
  const out = image(src.width, src.height);
  const r = (deg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(r), Math.sin(r)];
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const dx = 8 * x + 4.5 - 8 * cx;
      const dy = 8 * y + 4.5 - 8 * cy;
      const sx = Math.floor(8 * cx + cos * dx + sin * dy);
      const sy = Math.floor(8 * cy - sin * dx + cos * dy);
      if (sx >= 0 && sy >= 0 && sx < big.width && sy < big.height) setPixel(out, x, y, at(big, sx, sy));
    }
  }
  return out;
}

// ---------- tests ----------

describe('scale2x', () => {
  it('rounds a 2 × 2 diagonal', () => {
    expect(rows(scale2x(art(['a.', '.a'])))).toEqual([
      'aa..',
      'a.a.',
      '.a.a',
      '..aa',
    ]);
  });

  it('thickens a diagonal line into a smooth one', () => {
    expect(rows(scale2x(art(['a..', '.a.', '..a'])))).toEqual([
      'aa....',
      'a.a...',
      '.aaa..',
      '..aaa.',
      '...a.a',
      '....aa',
    ]);
  });

  it('leaves flat areas and straight edges blocky', () => {
    const img = art(['aab', 'aab', 'ccb']);
    expect(rows(scale2x(img))).toEqual(rows(scaleNearest(img, 2)));
  });

  it('follows the Scale2x rules exactly, copying the chosen pixel whole', () => {
    const rand = rng(7);
    const inks: RGBA[] = [[0, 0, 0, 0], [9, 8, 7, 0], [200, 10, 10, 255], [10, 10, 200, 255], [10, 10, 200, 128]];
    for (let n = 0; n < 60; n++) {
      const src = randomImage(rand, 1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6), inks);
      const out = scale2x(src);
      expect([out.width, out.height]).toEqual([src.width * 2, src.height * 2]);
      expect([...out.data]).toEqual([...refScale2x(src).data]);
    }
  });

  it('treats transparent pixels as equal whatever their RGB, but not other near colours', () => {
    const img = (t2: RGBA) => {
      const i = image(2, 2);
      setPixel(i, 0, 0, INK.a);
      setPixel(i, 1, 0, [10, 20, 30, 0]);
      setPixel(i, 0, 1, t2);
      setPixel(i, 1, 1, INK.b);
      return i;
    };
    // the two transparent pixels form a diagonal, so the red pixel's lower-right corner is cut away
    const out = scale2x(img([40, 50, 60, 0]));
    expect(rows(out)).toEqual(rows(scale2x(art(['a.', '.b']))));
    expect(at(out, 1, 1)[3]).toBe(0);
    // an almost-transparent pixel is a different colour: no diagonal there
    expect(at(scale2x(img([40, 50, 60, 1])), 1, 1)).toEqual(INK.a);
  });

  it('copes with tiny and empty images', () => {
    expect(rows(scale2x(art(['b'])))).toEqual(['bb', 'bb']);
    expect(scale2x(image(0, 0))).toMatchObject({ width: 0, height: 0 });
  });

  it('reads pixel data that does not start on a 4-byte boundary', () => {
    const src = art(['a..', '.a.', '..a']);
    const shifted = new Uint8ClampedArray(src.data.length + 1).subarray(1);
    shifted.set(src.data);
    const img = { width: 3, height: 3, data: shifted };
    expect([...scale2x(img).data]).toEqual([...scale2x(src).data]);
    expect([...scale3x(img).data]).toEqual([...scale3x(src).data]);
    expect([...rotSprite(img, 30).data]).toEqual([...rotSprite(src, 30).data]);
  });
});

describe('scale3x', () => {
  it('rounds a 2 × 2 diagonal', () => {
    expect(rows(scale3x(art(['a.', '.a'])))).toEqual([
      'aaa...',
      'aa.a..',
      'a..aa.',
      '.aa..a',
      '..a.aa',
      '...aaa',
    ]);
  });

  it('follows the AdvMAME3x rules exactly', () => {
    const rand = rng(11);
    const inks: RGBA[] = [[0, 0, 0, 0], [1, 2, 3, 0], [200, 10, 10, 255], [10, 10, 200, 255]];
    for (let n = 0; n < 60; n++) {
      const src = randomImage(rand, 1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6), inks);
      const out = scale3x(src);
      expect([out.width, out.height]).toEqual([src.width * 3, src.height * 3]);
      expect([...out.data]).toEqual([...refScale3x(src).data]);
    }
  });

  it('leaves flat areas and straight edges blocky', () => {
    const img = art(['aab', 'aab', 'ccb']);
    expect(rows(scale3x(img))).toEqual(rows(scaleNearest(img, 3)));
  });
});

describe('scaleNearest', () => {
  it('repeats every pixel k × k times', () => {
    expect(rows(scaleNearest(art(['ab']), 3))).toEqual(['aaabbb', 'aaabbb', 'aaabbb']);
    expect(rows(scaleNearest(art(['ab', 'c.']), 2))).toEqual(['aabb', 'aabb', 'cc..', 'cc..']);
  });

  it('rounds the factor and never goes below 1', () => {
    expect(scaleNearest(art(['ab']), 2.4)).toMatchObject({ width: 4, height: 2 });
    const src = art(['ab', 'ca']);
    const copy = scaleNearest(src, 0);
    expect([...copy.data]).toEqual([...src.data]);
    copy.data[0] = 1;
    expect(src.data[0]).toBe(INK.a[0]);
  });
});

const SPRITE8 = [
  '.dddd...',
  '.daad...',
  '.dacd.b.',
  '.dddd.b.',
  '...c..b.',
  '..cc....',
  '.....aa.',
  'd......a',
];

const SPRITE16 = [
  '................',
  '................',
  '................',
  '.....dddddd.....',
  '....daaaaaad....',
  '....dacccaad....',
  '....dacaaaad....',
  '....daaaaaad....',
  '....daaaabad....',
  '....daaabbad....',
  '....daaaaaad....',
  '.....dddddd.....',
  '.......dd.......',
  '.......dd.......',
  '................',
  '................',
];

describe.each([
  ['rotSprite', rotSprite],
  ['rotateNearest', rotateNearest],
])('%s', (_, rotate) => {
  it('turns clockwise', () => {
    expect(rows(rotate(art(['ab', 'c.']), 90))).toEqual(['ca', '.b']);
  });

  it('gives exact quarter turns of a square sprite', () => {
    const src = art(SPRITE8);
    for (let q = 0; q < 4; q++) expect(rows(rotate(src, q * 90))).toEqual(rows(turned(src, q)));
    expect(rows(rotate(src, -90))).toEqual(rows(turned(src, 3)));
    expect(rows(rotate(src, 450))).toEqual(rows(turned(src, 1)));
    // odd sizes turn about a pixel centre
    const odd = randomImage(rng(3), 7, 7, [INK['.'], INK.a, INK.b, INK.c]);
    for (let q = 0; q < 4; q++) expect([...rotate(odd, q * 90).data]).toEqual([...turned(odd, q).data]);
  });

  it('returns an identical copy at 0°', () => {
    const src = art(SPRITE8);
    setPixel(src as ImageData, 7, 0, [12, 34, 56, 0]);
    const out = rotate(src, 0);
    expect(out.data).not.toBe(src.data);
    expect([...out.data]).toEqual([...src.data]);
  });

  it('keeps the size and leaves areas rotated in from outside transparent', () => {
    const out = rotate(art(Array(7).fill('aaaaaaaaaaaa')), 33);
    expect([out.width, out.height]).toEqual([12, 7]);
    const square = rotate(art(Array(8).fill('aaaaaaaa')), 45);
    expect([at(square, 0, 0), at(square, 7, 0), at(square, 0, 7), at(square, 7, 7)].map((p) => p[3])).toEqual([0, 0, 0, 0]);
    expect(at(square, 4, 4)).toEqual(INK.a);
  });

  it('adds no new colours at 45° and keeps about as many opaque pixels', () => {
    const src = art(SPRITE16);
    const out = rotate(src, 45);
    const colors = opaqueColors(src);
    for (const c of opaqueColors(out)) expect(colors.has(c)).toBe(true);
    const ratio = opaqueCount(out) / opaqueCount(src);
    expect(ratio).toBeGreaterThan(0.75);
    expect(ratio).toBeLessThan(1.25);
  });

  it('turns about a given centre', () => {
    // half a turn about the middle of the top-left pixel keeps only that pixel
    expect(rows(rotate(art(['ab.', 'cc.', '...']), 180, { cx: 0.5, cy: 0.5 }))).toEqual(['a..', '...', '...']);
  });
});

describe('rotSprite', () => {
  it('matches the full 8× pipeline at other angles', () => {
    const sprite = art(SPRITE16);
    const blob = randomImage(rng(5), 9, 7, [INK['.'], INK['.'], INK.a, INK.b, INK.d]);
    for (const deg of [30, 200, -17.5]) {
      expect([...rotSprite(sprite, deg).data]).toEqual([...refRotSprite(sprite, deg).data]);
      expect([...rotSprite(blob, deg).data]).toEqual([...refRotSprite(blob, deg).data]);
    }
    expect([...rotSprite(blob, 30, { cx: 2, cy: 5.5 }).data]).toEqual([...refRotSprite(blob, 30, 2, 5.5).data]);
  });

  it('does quarter turns of any shape just as rotateNearest does', () => {
    const src = randomImage(rng(9), 3, 4, [INK['.'], INK.a, INK.b, INK.c]);
    for (const deg of [90, 180, 270]) {
      expect([...rotSprite(src, deg).data]).toEqual([...rotateNearest(src, deg).data]);
      expect([...rotSprite(src, deg, { cx: 1, cy: 0.5 }).data]).toEqual([...rotateNearest(src, deg, { cx: 1, cy: 0.5 }).data]);
    }
  });

  it('keeps a one-pixel line in one piece where nearest neighbour breaks it', () => {
    const n = 24;
    const line = art(Array.from({ length: n }, (_, y) => [...Array(n)].map((_, x) => (x === y && x >= 2 && x < n - 2 ? 'a' : '.')).join('')));
    /** Pieces of the drawing (8-connected runs of opaque pixels). */
    const pieces = (img: Img) => {
      const seen = new Set<number>();
      let count = 0;
      for (let i = 0; i < n * n; i++) {
        if (seen.has(i) || !img.data[i * 4 + 3]) continue;
        count++;
        const todo = [i];
        seen.add(i);
        while (todo.length) {
          const j = todo.pop()!;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const [x, y] = [(j % n) + dx, Math.floor(j / n) + dy];
              const k = y * n + x;
              if (x < 0 || y < 0 || x >= n || y >= n || seen.has(k) || !img.data[k * 4 + 3]) continue;
              seen.add(k);
              todo.push(k);
            }
          }
        }
      }
      return count;
    };
    for (const deg of [15, 25, 35]) {
      expect(pieces(rotateNearest(line, deg))).toBeGreaterThan(1);
      expect(pieces(rotSprite(line, deg))).toBe(1);
    }
  });

  it('handles a 256 × 256 sprite quickly', () => {
    const src = image(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if ((x - 128) ** 2 + (y - 128) ** 2 < 90 ** 2) setPixel(src, x, y, (x >> 4) % 2 ? INK.a : INK.b);
    const t = performance.now();
    const out = rotSprite(src, 30);
    expect(performance.now() - t).toBeLessThan(2000);
    expect([out.width, out.height]).toEqual([256, 256]);
    const ratio = opaqueCount(out) / opaqueCount(src);
    expect(Math.abs(ratio - 1)).toBeLessThan(0.02);
  });
});
