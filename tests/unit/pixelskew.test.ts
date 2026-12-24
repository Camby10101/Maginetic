// Free Transform's skew with Pixel art (clean): whole rows or columns slide by whole pixels, so the art keeps its
// colours and every pixel shows exactly once.
import { describe, expect, it } from 'vitest';
import type { Mat } from '../../src/core/geom';
import { isSkew, shearSplit, skewPixelArt, skewPixelArtMask } from '../../src/core/pixelskew';
import type { Img } from '../../src/core/pixelscale';

/** A w × h picture where every pixel has its own colour (see-through where `hole` says). */
function numbered(w: number, h: number, hole: (x: number, y: number) => boolean = () => false): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (hole(x, y)) continue;
      data.set([x * 20 + 5, y * 20 + 5, 77, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

/** Where each colour ended up: "r,g,b" → [x, y]. */
function places(img: Img): Map<string, [number, number][]> {
  const m = new Map<string, [number, number][]>();
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (!img.data[i + 3]) continue;
      const k = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`;
      m.set(k, [...(m.get(k) ?? []), [x, y]]);
    }
  }
  return m;
}

const key = (x: number, y: number) => `${x * 20 + 5},${y * 20 + 5},77`;

describe('shearSplit', () => {
  it('splits a skew into a resize and two shears that give it back', () => {
    const m: Mat = [1.5, 0.3, 0.8, 2, 4, 5];
    const k = shearSplit(m)!;
    // ShearX(a) · ShearY(b) · Scale(sx, sy) = [[sx(1 + ab), a·sy], [b·sx, sy]]
    expect(k.sx * (1 + k.a * k.b)).toBeCloseTo(m[0], 9);
    expect(k.b * k.sx).toBeCloseTo(m[1], 9);
    expect(k.a * k.sy).toBeCloseTo(m[2], 9);
    expect(k.sy).toBeCloseTo(m[3], 9);
  });

  it('tells skews from plain resizes and flips', () => {
    expect(isSkew([2, 0, 0, 3, 1, 1])).toBe(false);
    expect(isSkew([-1, 0, 0, 1, 8, 0])).toBe(false);
    expect(isSkew([1, 0, 0.25, 1, 0, 0])).toBe(true);
    expect(isSkew([1, 0.5, 0, 1, 0, 0])).toBe(true);
    expect(shearSplit([0, 1, -1, 0, 0, 0])).toBeNull();
  });
});

describe('skewPixelArt', () => {
  it('slides whole rows sideways for a horizontal skew', () => {
    const art = numbered(8, 6);
    // x' = x - y + 6: each row one pixel further left than the one above
    const out = skewPixelArt(art, [1, 0, -1, 1, 6, 0], 14, 6);
    const p = places(out);
    expect(p.size).toBe(48);
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 8; x++) expect(p.get(key(x, y))).toEqual([[6 + x - y, y]]);
    }
  });

  it('slides whole columns down for a vertical skew', () => {
    const art = numbered(8, 4);
    // y' = y + x / 2
    const out = skewPixelArt(art, [1, 0.5, 0, 1, 0, 0], 8, 8);
    const p = places(out);
    expect(p.size).toBe(32);
    for (let x = 0; x < 8; x++) {
      const drop = Math.round(0.5 * (x + 0.5));
      for (let y = 0; y < 4; y++) expect(p.get(key(x, y))).toEqual([[x, y + drop]]);
    }
  });

  it('keeps every pixel and adds no colour through a slant both ways', () => {
    const art = numbered(10, 10, (x, y) => (x + y) % 7 === 0);
    // slanting both ways grows the area a little (the clean resize gives the extra column), so pixels may show twice
    const m: Mat = [1, Math.tan(0.2), Math.tan(-0.3), 1, 20, 20];
    const out = skewPixelArt(art, m, 60, 60);
    const want = places(art);
    const got = places(out);
    expect(got.size).toBe(want.size);
    for (const k of got.keys()) expect(want.has(k)).toBe(true);
  });

  it('shows every pixel once through a slant one way', () => {
    const art = numbered(10, 10, (x, y) => (x + y) % 7 === 0);
    for (const m of [[1, 0, Math.tan(0.4), 1, 5, 5], [1, Math.tan(-0.35), 0, 1, 5, 9]] as Mat[]) {
      const got = places(skewPixelArt(art, m, 30, 30));
      expect(got.size).toBe(places(art).size);
      for (const at of got.values()) expect(at.length).toBe(1);
    }
  });

  it('resizes the clean way first, then slants', () => {
    const art = numbered(4, 4);
    // twice the size, then each row of output pixels half a pixel further right per row
    const out = skewPixelArt(art, [2, 0, 1, 2, 0, 0], 16, 8);
    const got = places(out);
    expect(got.size).toBe(16);
    for (const at of got.values()) expect(at.length).toBe(4);
    // each output row is one solid run of whole source pixels, shifted as a block
    for (let y = 0; y < 8; y++) {
      const row = [...got.entries()].flatMap(([k, at]) => at.filter(([, yy]) => yy === y).map(([x]) => [x, k] as const)).sort((a, b) => a[0] - b[0]);
      expect(row.length).toBe(8);
      for (let i = 1; i < row.length; i++) expect(row[i][0]).toBe(row[i - 1][0] + 1);
      expect(row[0][0]).toBe(Math.round(0.5 * (y + 0.5)));
    }
  });

  it('moves a mask with the art, pixel for pixel', () => {
    const art = numbered(9, 7, (x, y) => x === y);
    const mask: Img = { width: 9, height: 7, data: art.data.slice() };
    const m: Mat = [1.3, 0.2, -0.4, 1, 3, 4];
    const a = skewPixelArt(art, m, 24, 24);
    const b = skewPixelArtMask(art, mask, m, 24, 24);
    for (let i = 0; i < 24 * 24; i++) expect(b.data[i * 4 + 3]).toBe(a.data[i * 4 + 3]);
  });
});
