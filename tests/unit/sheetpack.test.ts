import { describe, expect, it } from 'vitest';
import { contentBox, extrudeEdges, packFrames, packItems, pixelKey, samePixels, type PackItem, type PackOptions } from '../../src/io/sheetpack';
import { image, pixel, setPixel } from './helpers';

const opts = (o: Partial<PackOptions> = {}): PackOptions => ({ merge: true, skipEmpty: false, padding: 0, border: 0, extrude: 0, scale: 1, ...o });

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('packed sprite sheets', () => {
  it('finds the box around what is drawn', () => {
    const img = image(10, 8);
    expect(contentBox(img)).toBeNull();
    setPixel(img, 2, 3, [1, 2, 3, 255]);
    setPixel(img, 6, 5, [1, 2, 3, 40]);
    expect(contentBox(img)).toEqual({ x: 2, y: 3, w: 5, h: 3 });
  });

  it('gives equal pixels equal keys and different pixels different keys', () => {
    const a = image(6, 6);
    const b = image(6, 6);
    setPixel(a, 1, 1, [9, 9, 9, 255]);
    setPixel(b, 4, 4, [9, 9, 9, 255]);
    expect(pixelKey(a, contentBox(a)!)).toBe(pixelKey(b, contentBox(b)!));
    setPixel(b, 4, 4, [9, 9, 8, 255]);
    expect(pixelKey(a, contentBox(a)!)).not.toBe(pixelKey(b, contentBox(b)!));
  });

  it('packs pieces without overlaps, inside the sheet, smaller than a row of whole frames', () => {
    const items: PackItem[] = [];
    // 20 frames of 32 × 32 whose drawings are 5–20 px
    for (let i = 0; i < 20; i++) items.push({ index: i, box: { x: 3, y: 4, w: 5 + ((i * 7) % 16), h: 6 + ((i * 5) % 15) }, key: `k${i}` });
    const r = packFrames(items, opts({ padding: 1 }));
    const placed = r.frames;
    expect(placed.length).toBe(20);
    for (const f of placed) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(r.width);
      expect(f.y + f.h).toBeLessThanOrEqual(r.height);
    }
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        // padding keeps a 1 px gap
        const a = { ...placed[i], w: placed[i].w + 1, h: placed[i].h + 1 };
        expect(overlaps(a, placed[j])).toBe(false);
      }
    }
    expect(r.width * r.height).toBeLessThan(20 * 32 * 32 * 0.5);
    // it should be close to the total area of the pieces
    const area = items.reduce((s, it) => s + (it.box!.w + 1) * (it.box!.h + 1), 0);
    expect(r.width * r.height).toBeLessThan(area * 1.6);
  });

  it('stores identical frames once', () => {
    const box = { x: 0, y: 0, w: 8, h: 8 };
    const r = packFrames(
      [
        { index: 0, box, key: 'a' },
        { index: 1, box, key: 'b' },
        { index: 2, box, key: 'a' },
      ],
      opts(),
    );
    const [f0, f1, f2] = r.frames;
    expect(f2.sameAs).toBe(0);
    expect([f2.x, f2.y, f2.w, f2.h]).toEqual([f0.x, f0.y, f0.w, f0.h]);
    expect(overlaps(f0, f1)).toBe(false);
    expect(r.width * r.height).toBe(2 * 64);
    // not merged: three pieces
    const all = packFrames([{ index: 0, box, key: 'a' }, { index: 2, box, key: 'a' }], opts({ merge: false }));
    expect(all.width * all.height).toBe(2 * 64);
    expect(all.frames.some((f) => f.sameAs !== undefined)).toBe(false);
  });

  it('keeps or leaves out empty frames', () => {
    const items: PackItem[] = [{ index: 0, box: null, key: '' }, { index: 1, box: { x: 0, y: 0, w: 4, h: 4 }, key: 'x' }];
    expect(packFrames(items, opts()).frames.map((f) => [f.index, f.w])).toEqual([[0, 0], [1, 4]]);
    expect(packFrames(items, opts({ skipEmpty: true })).frames.map((f) => f.index)).toEqual([1]);
  });

  it('adds borders, scale and room for extrusion', () => {
    const r = packFrames([{ index: 0, box: { x: 2, y: 2, w: 3, h: 2 }, key: 'a' }], opts({ border: 4, scale: 2, extrude: 1 }));
    expect(r.frames[0]).toMatchObject({ x: 5, y: 5, w: 6, h: 4, src: { x: 2, y: 2, w: 3, h: 2 } });
    expect([r.width, r.height]).toEqual([4 + 8 + 4, 4 + 6 + 4]);
  });

  it('compares the pixels of two boxes exactly', () => {
    const a = image(6, 6);
    const b = image(9, 9);
    setPixel(a, 1, 2, [5, 6, 7, 255]);
    setPixel(b, 4, 6, [5, 6, 7, 255]);
    expect(samePixels(a, { x: 1, y: 2, w: 2, h: 2 }, b, { x: 4, y: 6, w: 2, h: 2 })).toBe(true);
    expect(samePixels(a, { x: 1, y: 2, w: 2, h: 2 }, b, { x: 3, y: 6, w: 2, h: 2 })).toBe(false);
    expect(samePixels(a, { x: 1, y: 2, w: 2, h: 2 }, b, { x: 4, y: 6, w: 2, h: 1 })).toBe(false);
  });

  it('makes pieces: trimmed boxes, a 1 × 1 corner for empty frames, and keys only identical frames share', () => {
    const frames = [image(8, 8), image(8, 8), image(8, 8), image(8, 8)];
    setPixel(frames[0], 2, 3, [9, 9, 9, 255]);
    setPixel(frames[1], 6, 1, [9, 9, 9, 255]); // the same drawing elsewhere
    setPixel(frames[3], 2, 3, [9, 9, 8, 255]); // a different colour
    const at = (i: number) => frames[i];
    const items = packItems([0, 1, 2, 3], at, { trim: true, merge: true });
    expect(items.map((it) => it.box)).toEqual([
      { x: 2, y: 3, w: 1, h: 1 },
      { x: 6, y: 1, w: 1, h: 1 },
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 2, y: 3, w: 1, h: 1 },
    ]);
    expect(items[1].key).toBe(items[0].key);
    expect(new Set(items.map((it) => it.key)).size).toBe(3);
    // untrimmed: whole frames, and the drawing in another place is another frame
    const whole = packItems([0, 1], at, { trim: false, merge: true });
    expect(whole.map((it) => it.box)).toEqual([{ x: 0, y: 0, w: 8, h: 8 }, { x: 0, y: 0, w: 8, h: 8 }]);
    expect(whole[0].key).not.toBe(whole[1].key);
    // not merging: every key differs, even for the same drawing
    expect(new Set(packItems([0, 1, 2, 3], at, { trim: true, merge: false }).map((it) => it.key)).size).toBe(4);
  });

  it('never merges different frames whose hashes collide', () => {
    // two different 2 × 1 drawings with the same FNV-1a hash
    const a = image(2, 1);
    setPixel(a, 0, 0, [221, 19, 34, 255]);
    setPixel(a, 1, 0, [251, 127, 35, 255]);
    const b = image(2, 1);
    setPixel(b, 0, 0, [85, 44, 194, 255]);
    setPixel(b, 1, 0, [89, 225, 222, 255]);
    const whole = { x: 0, y: 0, w: 2, h: 1 };
    expect(pixelKey(a, whole)).toBe(pixelKey(b, whole));
    const items = packItems([0, 1, 2], (i) => [a, b, a][i], { trim: true, merge: true });
    expect(items[1].key).not.toBe(items[0].key);
    expect(items[2].key).toBe(items[0].key);
    expect(packFrames(items, opts()).frames.map((f) => f.sameAs)).toEqual([undefined, undefined, 0]);
  });

  it('extrudes edge pixels outward, corners included', () => {
    const img = image(6, 6);
    // a 2 × 2 piece at (2, 2): red, green / blue, white
    setPixel(img, 2, 2, [255, 0, 0, 255]);
    setPixel(img, 3, 2, [0, 255, 0, 255]);
    setPixel(img, 2, 3, [0, 0, 255, 255]);
    setPixel(img, 3, 3, [255, 255, 255, 255]);
    extrudeEdges(img.data, 6, 6, { x: 2, y: 2, w: 2, h: 2 }, 2);
    expect(pixel(img, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 3, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(img, 5, 5)).toEqual([255, 255, 255, 255]);
    expect(pixel(img, 0, 3)).toEqual([0, 0, 255, 255]);
    expect(pixel(img, 2, 5)).toEqual([0, 0, 255, 255]);
  });
});
