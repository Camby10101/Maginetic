// Distort and perspective: homographies from four corners, and pictures drawn through them by inverse mapping.
import { describe, expect, it } from 'vitest';
import {
  affineOf,
  applyH,
  convexQuad,
  fromAffine,
  invertH,
  isAffineH,
  multiplyH,
  quadBounds,
  rectToQuad,
  squareToQuad,
  warpImage,
  type Homography,
  type Quad,
} from '../../src/core/warp';
import { image, pixel, setPixel } from './helpers';

const close = (a: { x: number; y: number } | null, b: { x: number; y: number }) => {
  expect(a).not.toBeNull();
  expect(a!.x).toBeCloseTo(b.x, 6);
  expect(a!.y).toBeCloseTo(b.y, 6);
};

const TRAPEZOID: Quad = [
  { x: 30, y: 10 },
  { x: 70, y: 10 },
  { x: 100, y: 90 },
  { x: 0, y: 90 },
];

describe('homographies', () => {
  it('take the unit square to any four corners', () => {
    const m = squareToQuad(TRAPEZOID)!;
    close(applyH(m, { x: 0, y: 0 }), TRAPEZOID[0]);
    close(applyH(m, { x: 1, y: 0 }), TRAPEZOID[1]);
    close(applyH(m, { x: 1, y: 1 }), TRAPEZOID[2]);
    close(applyH(m, { x: 0, y: 1 }), TRAPEZOID[3]);
    expect(isAffineH(m)).toBe(false);
  });

  it('take a box to a parallelogram affinely', () => {
    const q: Quad = [{ x: 10, y: 5 }, { x: 30, y: 5 }, { x: 40, y: 25 }, { x: 20, y: 25 }];
    const m = rectToQuad(20, 10, q)!;
    expect(isAffineH(m)).toBe(true);
    const a = affineOf(m);
    // a horizontal skew: x' = x + y + 10, y' = 2y + 5
    [1, 0, 1, 2, 10, 5].forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9));
  });

  it('undo and combine', () => {
    const m = rectToQuad(16, 8, TRAPEZOID)!;
    const back = multiplyH(invertH(m)!, m);
    const k = back[8];
    const id: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    back.forEach((v, i) => expect(v / k).toBeCloseTo(id[i], 9));
    close(applyH(multiplyH(fromAffine([1, 0, 0, 1, 5, -2]), m), { x: 16, y: 8 }), { x: 105, y: 88 });
  });

  it('refuse corners all on one line', () => {
    expect(squareToQuad([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }])).toBeNull();
  });
});

describe('convexQuad', () => {
  it('takes convex quads either way round', () => {
    expect(convexQuad(TRAPEZOID)).toBe(true);
    expect(convexQuad([...TRAPEZOID].reverse() as Quad)).toBe(true);
  });

  it('refuses bow ties, dents and flat quads', () => {
    expect(convexQuad([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])).toBe(false);
    expect(convexQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 10 }])).toBe(false);
    expect(convexQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 5, y: 0 }])).toBe(false);
  });

  it('bounds them in whole pixels', () => {
    expect(quadBounds([{ x: 0.5, y: 1.2 }, { x: 9.1, y: 1 }, { x: 9, y: 7.5 }, { x: 1, y: 7 }])).toEqual({ x: 0, y: 1, w: 10, h: 7 });
  });
});

/** An 8 × 8 picture of four solid colours in quarters. */
function quarters() {
  const img = image(8, 8);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) setPixel(img, x, y, x < 4 ? (y < 4 ? [255, 0, 0, 255] : [0, 255, 0, 255]) : y < 4 ? [0, 0, 255, 255] : [255, 255, 0, 255]);
  }
  return img;
}

const colorsOf = (img: { width: number; height: number; data: Uint8ClampedArray }) => {
  const set = new Set<string>();
  for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4 + 3]) set.add(img.data.slice(i * 4, i * 4 + 4).join(','));
  return set;
};

describe('warpImage', () => {
  it('copies the picture as it is through a move by whole pixels', () => {
    const src = quarters();
    const out = warpImage(src, fromAffine([1, 0, 0, 1, 3, 2]), { x: 3, y: 2, w: 8, h: 8 }, { smooth: false })!;
    expect(out.width).toBe(8);
    expect([...out.data]).toEqual([...src.data]);
  });

  it('only uses the picture\'s own colours with Nearest, and leaves the outside see-through', () => {
    const src = quarters();
    const q: Quad = [{ x: 6, y: 0 }, { x: 10, y: 0 }, { x: 16, y: 16 }, { x: 0, y: 16 }];
    const m = rectToQuad(8, 8, q)!;
    const out = warpImage(src, m, quadBounds(q), { smooth: false })!;
    expect([...colorsOf(out)].sort()).toEqual([...colorsOf(src)].sort());
    // the top corners of the bounds lie outside the trapezoid
    expect(pixel(out as ImageData, 0, 0)[3]).toBe(0);
    expect(pixel(out as ImageData, 15, 0)[3]).toBe(0);
    // the bottom row is the picture's bottom row stretched out: green then yellow
    expect(pixel(out as ImageData, 1, 15)).toEqual([0, 255, 0, 255]);
    expect(pixel(out as ImageData, 14, 15)).toEqual([255, 255, 0, 255]);
  });

  it('leaves what lies beyond the horizon see-through', () => {
    // a strong perspective: the horizon crosses the bounds above the short top edge
    const src = image(8, 8, [200, 100, 50, 255]);
    const q: Quad = [{ x: 49, y: 0 }, { x: 51, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }];
    const m = rectToQuad(8, 8, q)!;
    const out = warpImage(src, m, { x: -50, y: -60, w: 200, h: 100 }, { smooth: false })!;
    let inside = 0;
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        if (!out.data[(y * out.width + x) * 4 + 3]) continue;
        inside++;
        // every painted pixel's centre is inside the quad's bounds
        expect(y - 60 + 0.5).toBeGreaterThanOrEqual(0);
        expect(y - 60 + 0.5).toBeLessThanOrEqual(40);
      }
    }
    expect(inside).toBeGreaterThan(1000);
  });

  it('blends the edges when smooth', () => {
    const src = image(4, 4, [10, 20, 30, 255]);
    const out = warpImage(src, fromAffine([2.5, 0, 0, 2.5, 0.25, 0.25]), { x: 0, y: 0, w: 11, h: 11 }, { smooth: true })!;
    const alphas = new Set<number>();
    for (let i = 0; i < 121; i++) alphas.add(out.data[i * 4 + 3]);
    expect(alphas.has(255)).toBe(true);
    expect([...alphas].some((a) => a > 0 && a < 255)).toBe(true);
    // the colour itself stays the same where it shows
    expect(pixel(out as ImageData, 5, 5)).toEqual([10, 20, 30, 255]);
  });

  it('works out a coarse preview a step at a time', () => {
    const out = warpImage(quarters(), fromAffine([4, 0, 0, 4, 0, 0]), { x: 0, y: 0, w: 32, h: 32 }, { smooth: false, step: 4 })!;
    expect(out.width).toBe(8);
    expect(out.height).toBe(8);
    expect([...out.data]).toEqual([...quarters().data]);
  });
});
