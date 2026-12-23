import { describe, expect, it } from 'vitest';
import { cropPixels, decodeBrush, encodeBrushPixels, opaqueBounds, orientPixels, stampRectAt, tintPixels, type BrushPixels } from '../../src/core/brushes';
import { composeOrient, FLIP_H, FLIP_V, TURN_CW } from '../../src/core/symmetry';
import { image, pixel, setPixel } from './helpers';

/** A 3 × 2 brush whose pixels are numbered 1…6 in their red channel, row by row. */
function numbered(): BrushPixels {
  const img = image(3, 2);
  for (let i = 0; i < 6; i++) setPixel(img, i % 3, Math.floor(i / 3), [i + 1, 0, 0, 255]);
  return img;
}

/** The red channel row by row. */
const reds = (p: BrushPixels) => {
  const rows: number[][] = [];
  for (let y = 0; y < p.height; y++) {
    const row: number[] = [];
    for (let x = 0; x < p.width; x++) row.push(p.data[(y * p.width + x) * 4]);
    rows.push(row);
  }
  return rows;
};

describe('custom brushes', () => {
  it('flips and turns pixel for pixel', () => {
    const b = numbered();
    expect(reds(b)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    expect(reds(orientPixels(b, FLIP_H))).toEqual([
      [3, 2, 1],
      [6, 5, 4],
    ]);
    expect(reds(orientPixels(b, FLIP_V))).toEqual([
      [4, 5, 6],
      [1, 2, 3],
    ]);
    const turned = orientPixels(b, TURN_CW);
    expect([turned.width, turned.height]).toEqual([2, 3]);
    expect(reds(turned)).toEqual([
      [4, 1],
      [5, 2],
      [6, 3],
    ]);
    expect(reds(orientPixels(b, composeOrient(TURN_CW, TURN_CW)))).toEqual([
      [6, 5, 4],
      [3, 2, 1],
    ]);
  });

  it('comes back to where it started', () => {
    const b = numbered();
    let o = 0;
    for (let i = 0; i < 4; i++) o = composeOrient(TURN_CW, o);
    expect(o).toBe(0);
    expect(reds(orientPixels(orientPixels(b, FLIP_H), FLIP_H))).toEqual(reds(b));
    // a flip after a turn is one of the eight orientations, and matches doing both steps
    const both = composeOrient(FLIP_H, TURN_CW);
    expect(reds(orientPixels(b, both))).toEqual(reds(orientPixels(orientPixels(b, TURN_CW), FLIP_H)));
  });

  it('keeps alpha and colours through flips', () => {
    const img = image(2, 2);
    setPixel(img, 0, 0, [10, 20, 30, 128]);
    const f = orientPixels(img, FLIP_H) as unknown as ImageData;
    expect(pixel(f, 1, 0)).toEqual([10, 20, 30, 128]);
    expect(pixel(f, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('packs into text and back', () => {
    const img = image(5, 4);
    setPixel(img, 1, 2, [255, 0, 128, 200]);
    setPixel(img, 4, 3, [1, 2, 3, 4]);
    const data = encodeBrushPixels(img);
    expect(typeof data).toBe('string');
    const back = decodeBrush({ w: 5, h: 4, data })!;
    expect([back.width, back.height]).toEqual([5, 4]);
    expect([...back.data]).toEqual([...img.data]);
    // damaged or mismatched data is refused
    expect(decodeBrush({ w: 6, h: 4, data })).toBeNull();
    expect(decodeBrush({ w: 5, h: 4, data: 'not base64!' })).toBeNull();
  });

  it('trims to the pixels that show', () => {
    const img = image(6, 5);
    expect(opaqueBounds(img)).toBeNull();
    setPixel(img, 2, 1, [9, 9, 9, 255]);
    setPixel(img, 4, 3, [9, 9, 9, 1]);
    const r = opaqueBounds(img)!;
    expect(r).toEqual({ x: 2, y: 1, w: 3, h: 3 });
    const c = cropPixels(img, r);
    expect(pixel(c as unknown as ImageData, 0, 0)).toEqual([9, 9, 9, 255]);
    expect(pixel(c as unknown as ImageData, 2, 2)).toEqual([9, 9, 9, 1]);
  });

  it('tints every pixel and keeps its alpha', () => {
    const img = image(2, 1);
    setPixel(img, 0, 0, [10, 20, 30, 255]);
    setPixel(img, 1, 0, [40, 50, 60, 64]);
    const t = tintPixels(img, 200, 100, 0) as unknown as ImageData;
    expect(pixel(t, 0, 0)).toEqual([200, 100, 0, 255]);
    expect(pixel(t, 1, 0)).toEqual([200, 100, 0, 64]);
  });

  it('centres stamps on the pencil pixel like its square tip', () => {
    expect(stampRectAt(10, 10, 3, 3)).toEqual({ x: 9, y: 9, w: 3, h: 3 });
    expect(stampRectAt(10, 10, 4, 1)).toEqual({ x: 9, y: 10, w: 4, h: 1 });
  });
});
