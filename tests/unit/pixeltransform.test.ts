// Free Transform's Pixel art (clean): resizing and turning pixel art without blurring it or adding colours.
import { describe, expect, it } from 'vitest';
import { CLEAN_MAX_PIXELS, preparePixelArt, transformPixelArt, transformPixelArtMask, type Img } from '../../src/core/pixelscale';
import type { Mat } from '../../src/core/geom';

const KEY: Record<string, [number, number, number]> = {
  '#': [20, 20, 30],
  o: [200, 80, 40],
  '+': [250, 220, 90],
  l: [60, 120, 220],
  g: [40, 160, 60],
};

/** A picture from rows of characters ('.' see-through). */
function picture(rows: string[]): Img {
  const w = rows[0].length;
  const h = rows.length;
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch !== '.') data.set([...KEY[ch], 255], (y * w + x) * 4);
    }),
  );
  return { width: w, height: h, data };
}

/** The picture back as rows of characters ('?' for a colour the key doesn't have). */
function rows(img: Img): string[] {
  const out: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let s = '';
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      const [r, g, b, a] = img.data.slice(i, i + 4);
      s += a ? (Object.entries(KEY).find(([, c]) => c[0] === r && c[1] === g && c[2] === b)?.[0] ?? '?') : '.';
    }
    out.push(s);
  }
  return out;
}

const BOX = picture(['########', '#oooooo#', '#oooooo#', '#o++ooo#', '#oooooo#', '#oooooo#', '#oooooo#', '########']);

/** A small symmetrical character with a one-pixel outline, eyes and a belt. */
const HERO = picture([
  '....####....',
  '...#oooo#...',
  '..#oooooo#..',
  '..#o+oo+o#..',
  '..#oooooo#..',
  '...#oooo#...',
  '..##llll##..',
  '.#ollllllo#.',
  '.#o#llll#o#.',
  '..#llllll#..',
  '..#ll##ll#..',
  '..###..###..',
]);

const scale = (sx: number, sy = sx, x = 0, y = 0): Mat => [sx, 0, 0, sy, x, y];

/** Turned by `deg` degrees clockwise about the picture's centre, into a w × h output centred on its middle. */
function turn(img: Img, deg: number, w: number, h: number, k = 1): Mat {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a) * k;
  const s = Math.sin(a) * k;
  const cx = img.width / 2;
  const cy = img.height / 2;
  return [c, s, -s, c, w / 2 - (c * cx - s * cy), h / 2 - (s * cx + c * cy)];
}

/** Whether every pixel of `out` is see-through or one of the picture's own colours. */
function onlyOwnColors(src: Img, out: Img) {
  const own = new Set<number>();
  const word = (d: Uint8ClampedArray, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  for (let i = 0; i < src.data.length; i += 4) if (src.data[i + 3]) own.add(word(src.data, i));
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3] && !own.has(word(out.data, i))) return false;
  return true;
}

/** Whether no 'o' (fill) pixel touches a see-through one: the outline around it stayed closed. */
function outlineClosed(r: string[]) {
  for (let y = 0; y < r.length; y++) {
    for (let x = 0; x < r[y].length; x++) {
      if (r[y][x] !== 'o') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if ((r[y + dy]?.[x + dx] ?? '.') === '.') return false;
    }
  }
  return true;
}

describe('Pixel art (clean)', () => {
  it('copies the pixels as they are for a move, a flip and a quarter turn', () => {
    expect(rows(transformPixelArt(BOX, scale(1, 1, 2, 1), 10, 9))).toEqual(['..........', ...rows(BOX).map((r) => `..${r}`)]);
    const flipped = rows(transformPixelArt(HERO, scale(-1, 1, 12, 0), 12, 12));
    expect(flipped).toEqual(rows(HERO).map((r) => [...r].reverse().join('')));
    const upside = rows(transformPixelArt(BOX, scale(1, -1, 0, 8), 8, 8));
    expect(upside).toEqual([...rows(BOX)].reverse());
    // a quarter turn clockwise: (x, y) goes to (h - y, x)
    const quarter = rows(transformPixelArt(BOX, [0, 1, -1, 0, 8, 0], 8, 8));
    const src = rows(BOX);
    expect(quarter).toEqual(src.map((_, y) => src.map((_, x) => src[7 - x][y]).join('')));
  });

  it('only ever uses the art\'s own colours, at any size and angle', () => {
    for (const m of [scale(1.5), scale(0.75), scale(1.3, 0.8), scale(2.6), turn(HERO, 30, 20, 20), turn(HERO, -15, 14, 14, 0.6), turn(HERO, 45, 30, 30, 1.7)]) {
      const out = transformPixelArt(HERO, m, 30, 30);
      expect(onlyOwnColors(HERO, out)).toBe(true);
      expect(rows(out).join('')).not.toContain('?');
    }
  });

  it('keeps a one-pixel outline one pixel wide when the art grows by half', () => {
    const r = rows(transformPixelArt(BOX, scale(1.5), 12, 12));
    expect(r[0]).toBe('############');
    expect(r[11]).toBe('############');
    for (const row of r.slice(1, 11)) expect(row[0] + row[11]).toBe('##'), expect(row.slice(1, 11)).not.toContain('#');
    // the 2 by 1 highlight grows by about half (to 3 by 1 or 3 by 2), not to twice its size
    const highlight = r.join('').split('').filter((c) => c === '+').length;
    expect(r.find((row) => row.includes('+'))).toMatch(/^#o\+\+\+o/);
    expect([3, 6]).toContain(highlight);
  });

  it('keeps the outline ring when the art shrinks to half', () => {
    const big = picture(['################', ...Array.from({ length: 14 }, () => '#oooooooooooooo#'), '################']);
    const r = rows(transformPixelArt(big, scale(0.5), 8, 8));
    expect(r[0]).toBe('########');
    expect(r[7]).toBe('########');
    for (const row of r.slice(1, 7)) expect(row).toBe('#oooooo#');
  });

  it('keeps one-pixel lines and rare highlights rather than dropping them when shrinking', () => {
    const line = picture(Array.from({ length: 6 }, () => 'ooooolooooooo'.slice(0, 12)));
    for (const row of rows(transformPixelArt(line, scale(0.5), 6, 3))) expect(row).toContain('l');
    expect(rows(transformPixelArt(BOX, scale(0.5), 4, 4)).join('')).toContain('+');
    const r = rows(transformPixelArt(BOX, scale(0.5), 4, 4));
    expect(r[0]).toBe('####');
    expect(r[3]).toBe('####');
    // a diagonal line stays joined up
    const diag = picture(Array.from({ length: 12 }, (_, y) => Array.from({ length: 12 }, (_, x) => (x === y ? 'l' : '.')).join('')));
    for (const k of [0.5, 0.75]) {
      const n = Math.round(12 * k);
      const d = rows(transformPixelArt(diag, scale(k), n, n));
      expect(d.map((row) => row.indexOf('l'))).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });

  it('resizes symmetrical art symmetrically', () => {
    for (const k of [1.25, 1.5, 0.75, 2.5]) {
      const n = Math.round(12 * k);
      const r = rows(transformPixelArt(HERO, scale(k), n, n));
      for (const row of r) expect(row).toBe([...row].reverse().join(''));
      // and its outline stays closed
      expect(outlineClosed(r)).toBe(true);
    }
  });

  it('keeps every column within a pixel of where plain scaling puts it', () => {
    // a row of 20 different colours in turn, so each output column shows which source column it came from
    const cols = 20;
    const data = new Uint8ClampedArray(cols * 4);
    for (let x = 0; x < cols; x++) data.set([x * 10, 255 - x * 10, x % 2 ? 90 : 160, 255], x * 4);
    const strip: Img = { width: cols, height: 1, data };
    for (const k of [1.3, 1.5, 1.85, 0.6, 0.85, 2.4]) {
      const n = Math.round(cols * k);
      const out = transformPixelArt(strip, scale(k, 1), n, 1);
      let last = -1;
      for (let x = 0; x < n; x++) {
        const src = out.data[x * 4] / 10;
        expect(src).toBeGreaterThanOrEqual(last);
        last = src;
        // where the output column's middle falls in the source, give or take a pixel of drift on each side
        const ideal = (x + 0.5) / (n / cols);
        expect(Math.abs(src + 0.5 - ideal)).toBeLessThanOrEqual(1 + 1 / k + 1e-9);
      }
    }
  });

  it('cuts art off where it hangs over the edge instead of pulling it in', () => {
    const r = rows(transformPixelArt(BOX, scale(1, 1, -2, 0), 8, 8));
    expect(r).toEqual(rows(BOX).map((row) => row.slice(2) + '..'));
    const grown = rows(transformPixelArt(BOX, scale(1.5, 1.5, -3, -3), 12, 12));
    expect(grown[0].slice(0, 9)).not.toContain('.');
    expect(grown[0].slice(9)).toBe('...');
  });

  it('keeps the outline of a turned box closed', () => {
    for (const deg of [10, 30, 45, -60]) {
      const r = rows(transformPixelArt(BOX, turn(BOX, deg, 14, 14), 14, 14));
      expect(r.join('')).toContain('+');
      expect(outlineClosed(r)).toBe(true);
    }
    // turning while shrinking still keeps both the outline and the fill
    const small = rows(transformPixelArt(HERO, turn(HERO, 30, 10, 10, 0.6), 10, 10)).join('');
    expect(small).toContain('#');
    expect(small).toContain('o');
  });

  it('turns art too big for the clean way by nearest neighbour', () => {
    const w = 600;
    const h = Math.ceil(CLEAN_MAX_PIXELS / w) + 10;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([((x + y) % 3) * 100, 50, 50, 255], (y * w + x) * 4);
    const big: Img = { width: w, height: h, data };
    expect(preparePixelArt(big).plain).toBe(true);
    // resizing it too: half size takes one pixel of each 2 by 2 block, the one under the output pixel's middle
    const half = transformPixelArt(big, scale(0.5), 64, 64);
    for (const [x, y] of [[0, 0], [7, 3], [40, 63]]) {
      const block = [0, 1, w, w + 1].map((d) => data[(y * 2 * w + x * 2 + d) * 4]);
      expect(block).toContain(half.data[(y * 64 + x) * 4]);
    }
    const m = turn(big, 30, 64, 64);
    const out = transformPixelArt(big, m, 64, 64);
    // the pixel under each output pixel's centre, by the inverse of m
    const det = m[0] * m[3] - m[1] * m[2];
    for (const [x, y] of [[32, 32], [10, 40], [50, 12], [5, 5]]) {
      const cx = x + 0.5 - m[4];
      const cy = y + 0.5 - m[5];
      const sx = Math.floor((m[3] * cx - m[2] * cy) / det);
      const sy = Math.floor((-m[1] * cx + m[0] * cy) / det);
      expect(out.data[(y * 64 + x) * 4]).toBe(data[(sy * w + sx) * 4]);
    }
  });

  it('gives the same result from art prepared once and reused', () => {
    const prepared = preparePixelArt(HERO);
    for (const m of [scale(1.5), scale(0.75), turn(HERO, 30, 20, 20), scale(1.5)]) {
      expect(rows(transformPixelArt(prepared, m, 20, 20))).toEqual(rows(transformPixelArt(HERO, m, 20, 20)));
    }
  });

  it('moves a selection along with the art, pixel for pixel', () => {
    // the selection covers the art's opaque pixels; after resizing it must cover exactly the resized art
    const mask: Img = { width: HERO.width, height: HERO.height, data: new Uint8ClampedArray(HERO.data.length) };
    for (let i = 3; i < HERO.data.length; i += 4) mask.data[i] = HERO.data[i];
    const prepared = preparePixelArt(HERO);
    for (const m of [scale(1.5), scale(0.75), scale(-1.25, 1.25, 15, 0), turn(HERO, 30, 20, 20)]) {
      const art = transformPixelArt(prepared, m, 20, 20);
      const sel = transformPixelArtMask(prepared, mask, m, 20, 20);
      let differ = 0;
      for (let i = 3; i < art.data.length; i += 4) if (!!art.data[i] !== !!sel.data[i]) differ++;
      // straight resizing lines up exactly; turning samples the selection by nearest, so allow its edge to differ a little
      if (m[1] === 0) expect(differ).toBe(0);
      else expect(differ).toBeLessThan(20);
    }
  });
});
