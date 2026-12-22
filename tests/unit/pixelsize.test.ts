import { describe, expect, it } from 'vitest';
import {
  colorCount,
  countImageColors,
  cutsEdges,
  detectPixelGrid,
  findPixelGrid,
  gridSize,
  nearColorMap,
  normalGrid,
  remapColors,
  shrinkPlaced,
  shrinkToGrid,
} from '../../src/core/pixelsize';
import { image, pixel, setPixel } from './helpers';

type RGBA = [number, number, number, number];

/** A small sprite with plenty of edges: a deterministic pseudo-random 4-colour pattern. */
function sprite(w: number, h: number, seed = 7): ImageData {
  const colors: RGBA[] = [[0, 0, 0, 0], [26, 28, 44, 255], [177, 62, 83, 255], [255, 205, 117, 255]];
  const img = image(w, h);
  let s = seed;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      setPixel(img, x, y, colors[(s >> 16) % colors.length]);
    }
  }
  return img;
}

/** Nearest-neighbour enlargement by k, with `ox` / `oy` extra columns / rows of a cut-off pixel in front. */
function enlarge(src: ImageData, k: number, ox = 0, oy = 0, padRight = 0, padBottom = 0): ImageData {
  const w = src.width * k + ox + padRight;
  const h = src.height * k + oy + padBottom;
  const out = image(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // the cut-off columns and rows repeat the neighbouring art pixel, as a cropped screenshot would
      const sx = Math.min(src.width - 1, Math.max(0, Math.floor((x - ox) / k)));
      const sy = Math.min(src.height - 1, Math.max(0, Math.floor((y - oy) / k)));
      setPixel(out, x, y, pixel(src, sx, sy) as RGBA);
    }
  }
  return out;
}

const same = (a: ImageData | { width: number; height: number; data: Uint8ClampedArray }, b: ImageData) =>
  a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);

describe('Restore Pixel Size', () => {
  it.each([2, 3, 4, 5, 8])('finds pixel art enlarged %i×', (k) => {
    const src = sprite(12, 10);
    const g = detectPixelGrid(enlarge(src, k));
    expect(g).toMatchObject({ scale: k, x: 0, y: 0, width: 12, height: 10 });
    expect(g!.score).toBe(1);
  });

  it('shrinks it back to the original pixels', () => {
    const src = sprite(16, 9);
    const big = enlarge(src, 4);
    const g = detectPixelGrid(big)!;
    expect(same(shrinkToGrid(big, g), src)).toBe(true);
  });

  it('finds a grid that does not start at the corner (a cropped screenshot)', () => {
    const src = sprite(10, 10, 3);
    const big = enlarge(src, 6, 2, 5, 3, 1);
    const g = detectPixelGrid(big)!;
    expect(g).toMatchObject({ scale: 6, x: 2, y: 5 });
    // the cut-off cells at the edges are left out, the whole ones come back exactly
    const out = shrinkToGrid(big, g);
    expect(out.width).toBe(10);
    expect(out.height).toBe(10);
    expect(same(out, src)).toBe(true);
  });

  it('copes with a little noise, such as JPEG speckle or a cursor', () => {
    const big = enlarge(sprite(20, 20, 11), 4);
    // a few stray pixels inside cells
    for (const [x, y] of [[5, 6], [21, 22], [42, 43], [61, 9], [13, 70]]) setPixel(big, x, y, [250, 250, 250, 255]);
    expect(detectPixelGrid(big)?.scale).toBe(4);
    // small colour differences are not edges at all
    const soft = enlarge(sprite(20, 20, 11), 3);
    for (let i = 0; i < soft.data.length; i += 4 * 7) soft.data[i] = Math.min(255, soft.data[i] + 6);
    expect(detectPixelGrid(soft)?.scale).toBe(3);
  });

  it('says so when the image is already 1 px pixels', () => {
    expect(detectPixelGrid(sprite(40, 30))).toBeNull();
  });

  it('says so when the image is too plain to tell', () => {
    expect(detectPixelGrid(image(64, 64, [10, 20, 30, 255]))).toBeNull();
    // one edge says nothing about pixel size
    const one = image(64, 64, [0, 0, 0, 255]);
    for (let y = 0; y < 64; y++) for (let x = 37; x < 64; x++) setPixel(one, x, y, [255, 255, 255, 255]);
    expect(detectPixelGrid(one)).toBeNull();
  });

  it('treats all fully transparent pixels as the same', () => {
    const src = sprite(8, 8, 5);
    const big = enlarge(src, 5);
    // transparent pixels with different hidden colours
    for (let i = 0; i < big.data.length; i += 4) if (big.data[i + 3] === 0) big.data[i] = (i / 4) % 256;
    expect(detectPixelGrid(big)?.scale).toBe(5);
  });

  it('does not take a multiple of the true size', () => {
    const g = detectPixelGrid(enlarge(sprite(30, 30, 2), 2));
    expect(g?.scale).toBe(2);
  });

  it('works on stripes that only change one way', () => {
    const stripes = image(48, 48);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) setPixel(stripes, x, y, Math.floor(x / 4) % 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]);
    expect(detectPixelGrid(stripes)).toMatchObject({ scale: 4, x: 0, width: 12 });
  });

  it('respects the largest size asked for', () => {
    const big = enlarge(sprite(6, 6), 10);
    expect(detectPixelGrid(big, { maxScale: 8 })?.scale).not.toBe(10);
    expect(detectPixelGrid(big)?.scale).toBe(10);
  });
});

/** A copy of `img` (or transparent) at each spot of a w × h canvas, as a layer at (x, y) shows on the document. */
function placeOn(w: number, h: number, img: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number): ImageData {
  const out = image(w, h);
  for (let sy = 0; sy < img.height; sy++) {
    for (let sx = 0; sx < img.width; sx++) {
      const dx = sx + x;
      const dy = sy + y;
      if (dx < 0 || dy < 0 || dx >= w || dy >= h) continue;
      out.data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (dy * w + dx) * 4);
    }
  }
  return out;
}

describe('Restore Pixel Size on layers', () => {
  it('normalises a grid and works out the new size', () => {
    expect(normalGrid({ scale: 4, x: 6, y: -1 })).toEqual({ scale: 4, x: 2, y: 3 });
    expect(normalGrid({ scale: 3.2, x: 1.4, y: 0 })).toEqual({ scale: 3, x: 1, y: 0 });
    expect(gridSize(258, 193, { scale: 4, x: 2, y: 1 })).toEqual({ width: 64, height: 48 });
    expect(gridSize(3, 3, { scale: 4, x: 0, y: 0 })).toEqual({ width: 0, height: 0 });
    expect(cutsEdges(256, 192, { scale: 4, x: 0, y: 0 })).toBe(false);
    expect(cutsEdges(258, 192, { scale: 4, x: 2, y: 0 })).toBe(true);
    expect(cutsEdges(257, 192, { scale: 4, x: 0, y: 0 })).toBe(true);
  });

  it('shrinks a layer that covers the image just like the image', () => {
    const src = sprite(10, 10, 3);
    const big = enlarge(src, 6, 2, 5, 3, 1);
    const g = { scale: 6, x: 2, y: 5 };
    const r = shrinkPlaced(big, 0, 0, g)!;
    // every cell the layer reaches comes back, part cells too, outside the new canvas: those the image holds more than
    // half of keep their colour (the top row: 5 of 6 rows), the rest are clear (the left column: 2 of 6, the right
    // one: 3 of 6, the bottom row: 1 of 6)
    expect([r.x, r.y, r.img.width, r.img.height]).toEqual([-1, -1, 12, 12]);
    const img = r.img as ImageData;
    for (let i = 0; i < 12; i++) {
      expect([pixel(img, 0, i)[3], pixel(img, 11, i)[3], pixel(img, i, 11)[3]]).toEqual([0, 0, 0]);
      if (i >= 1 && i <= 10) expect(pixel(img, i, 0)).toEqual(pixel(src, i - 1, 0));
    }
    const onDoc = placeOn(10, 10, r.img, r.x, r.y);
    expect(same(onDoc, src)).toBe(true);
  });

  it('puts a small layer anywhere in the cells it covers', () => {
    const k = 4;
    const g = { scale: k, x: 1, y: 3 };
    const W = 41;
    const H = 39;
    const { width, height } = gridSize(W, H, g);
    for (let seed = 1; seed <= 40; seed++) {
      const layer = sprite(3 + (seed % 9), 2 + ((seed * 7) % 11), seed);
      const lx = ((seed * 13) % 37) - 8;
      const ly = ((seed * 29) % 35) - 7;
      // what the layer looks like on the document, shrunk as a whole
      const want = shrinkToGrid(placeOn(W, H, layer, lx, ly), g);
      // the layer shrunk on its own and put back in its new place
      const r = shrinkPlaced(layer, lx, ly, g);
      const got = r ? placeOn(width, height, r.img, r.x, r.y) : image(width, height);
      expect(same(got, want as ImageData)).toBe(true);
    }
  });

  it('leaves a clear pixel where a layer covers half a cell or less', () => {
    const solid = image(2, 4, [200, 40, 40, 255]);
    // a 2 × 4 layer on the left half of a 4 × 4 cell: half of it, which on the document is no art pixel
    const half = shrinkPlaced(solid, 0, 0, { scale: 4, x: 0, y: 0 })!;
    expect(half).toMatchObject({ x: 0, y: 0, img: { width: 1, height: 1 } });
    expect(pixel(half.img as ImageData, 0, 0)).toEqual([0, 0, 0, 0]);
    // a single stray pixel in the middle of a cell is noise too
    expect(pixel(shrinkPlaced(image(1, 1, [255, 255, 255, 255]), 2, 2, { scale: 4, x: 0, y: 0 })!.img as ImageData, 0, 0)).toEqual([0, 0, 0, 0]);
    // three quarters of the cell: the art pixel is there
    expect(pixel(shrinkPlaced(image(3, 4, [200, 40, 40, 255]), 0, 0, { scale: 4, x: 0, y: 0 })!.img as ImageData, 0, 0)).toEqual([200, 40, 40, 255]);
    expect(shrinkPlaced(image(0, 0), 0, 0, { scale: 4, x: 0, y: 0 })).toBeNull();
  });

  it('reads each art pixel past JPEG-like noise: the median of its block, not one pixel', () => {
    const src = sprite(10, 8, 5);
    const big = enlarge(src, 6);
    // every block gets a few noisy pixels, the middle one among them, and its colours shift a little
    let s = 17;
    const rnd = (n: number) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16) % n;
    for (let cy = 0; cy < 8; cy++) {
      for (let cx = 0; cx < 10; cx++) {
        const p = pixel(src, cx, cy) as RGBA;
        if (!p[3]) continue;
        setPixel(big, cx * 6 + 3, cy * 6 + 3, [255 - p[0], 255 - p[1], 255 - p[2], 255]);
        for (let i = 0; i < 6; i++) {
          const x = cx * 6 + rnd(6);
          const y = cy * 6 + rnd(6);
          if (x === cx * 6 + 3 && y === cy * 6 + 3) continue;
          setPixel(big, x, y, [Math.min(255, p[0] + rnd(5)), Math.max(0, p[1] - rnd(5)), p[2], 255]);
        }
      }
    }
    expect(same(shrinkToGrid(big, { scale: 6, x: 0, y: 0 }), src)).toBe(true);
  });
});

describe('Merge near colours', () => {
  const swatch = (colors: RGBA[]) => {
    const img = image(colors.length, 1);
    colors.forEach((c, x) => setPixel(img, x, 0, c));
    return img;
  };

  it('merges colours a shade apart into the most used one, and keeps the rest', () => {
    const img = swatch([
      [100, 50, 50, 255],
      [100, 50, 50, 255],
      [104, 47, 52, 255], // a shade off the red
      [96, 55, 50, 255], // another
      [150, 50, 50, 255], // a lighter red of the palette: too far to merge
      [20, 20, 30, 255],
      [0, 0, 0, 0],
    ]);
    const map = nearColorMap(countImageColors(img), 12);
    remapColors(img, map);
    expect([0, 1, 2, 3].map((x) => pixel(img, x, 0))).toEqual(Array(4).fill([100, 50, 50, 255]));
    expect(pixel(img, 4, 0)).toEqual([150, 50, 50, 255]);
    expect(pixel(img, 5, 0)).toEqual([20, 20, 30, 255]);
    expect(pixel(img, 6, 0)).toEqual([0, 0, 0, 0]);
    expect(colorCount(img)).toBe(3);
  });

  it('only merges colours close in every channel, alpha too', () => {
    const img = swatch([
      [100, 100, 100, 255],
      [100, 100, 100, 255],
      [110, 100, 120, 255], // blue 20 apart
      [105, 100, 100, 200], // alpha 55 apart
    ]);
    remapColors(img, nearColorMap(countImageColors(img), 12));
    expect(colorCount(img)).toBe(3);
  });

  it('merges across the cube edges of its lookup', () => {
    // 12 and 13 sit in different cubes of 13 levels, yet are a shade apart
    const img = swatch([
      [12, 12, 12, 255],
      [12, 12, 12, 255],
      [13, 13, 13, 255],
      [25, 25, 25, 255],
    ]);
    remapColors(img, nearColorMap(countImageColors(img), 12));
    expect(pixel(img, 2, 0)).toEqual([12, 12, 12, 255]);
    // 25 is 13 from 12: it stays
    expect(pixel(img, 3, 0)).toEqual([25, 25, 25, 255]);
  });

  it('does nothing with no tolerance', () => {
    const img = swatch([
      [1, 2, 3, 255],
      [2, 2, 3, 255],
    ]);
    expect(nearColorMap(countImageColors(img), 0).size).toBe(0);
  });

  it('guesses through heavy noise, and says it is only a guess', () => {
    const big = enlarge(sprite(24, 20, 9), 4);
    // strong speckle inside about a fifth of the cells, as a heavily compressed JPEG has
    let s = 99;
    for (let cy = 0; cy < 20; cy++) {
      for (let cx = 0; cx < 24; cx++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        if ((s >> 16) % 5) continue;
        setPixel(big, cx * 4 + 1 + ((s >> 8) % 2), cy * 4 + 1 + ((s >> 4) % 2), [255, 255, 255, 255]);
      }
    }
    expect(detectPixelGrid(big)).toBeNull();
    const f = findPixelGrid(big);
    expect(f).toMatchObject({ sure: false, grid: { scale: 4, x: 0, y: 0 } });
    // clean art is found for sure, and 1 px art not at all
    expect(findPixelGrid(enlarge(sprite(12, 10), 3))).toMatchObject({ sure: true, grid: { scale: 3 } });
    expect(findPixelGrid(sprite(40, 30))).toBeNull();
    expect(findPixelGrid(image(64, 64, [10, 20, 30, 255]))).toBeNull();
  });
});
