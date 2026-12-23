// Image Size's Pixel art (clean): every layer, mask and frame resized by the same column and row maps.
import { describe, expect, it } from 'vitest';
import { pixelArtMaps, preparePixelArt, remapPlaced, transformPixelArt, type Img } from '../../src/core/pixelscale';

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

/** Pictures placed in a w × h document, each over the ones before (their pixels are all solid or see-through). */
function stack(w: number, h: number, placed: { img: Img; x: number; y: number }[]): string[] {
  const out = Array.from({ length: h }, () => Array(w).fill('.'));
  for (const p of placed) {
    rows(p.img).forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const X = p.x + x;
        const Y = p.y + y;
        if (ch !== '.' && X >= 0 && Y >= 0 && X < w && Y < h) out[Y][X] = ch;
      }),
    );
  }
  return out.map((r) => r.join(''));
}

/** A small symmetrical character with a one-pixel outline, eyes and a belt. */
const HERO_ROWS = [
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
];
const HERO = picture(HERO_ROWS);

describe("Image Size's Pixel art (clean)", () => {
  it('resizes a picture of one layer just as Free Transform does', () => {
    for (const [w, h] of [
      [18, 18],
      [15, 15],
      [30, 18],
      [9, 9],
      [6, 6],
      [24, 12],
    ]) {
      const r = remapPlaced(HERO, 0, 0, pixelArtMaps([HERO], w, h));
      expect(r && [r.x, r.y, r.img.width, r.img.height]).toEqual([0, 0, w, h]);
      expect(rows(r!.img)).toEqual(rows(transformPixelArt(preparePixelArt(HERO), [w / 12, 0, 0, h / 12, 0, 0], w, h)));
    }
  });

  it('keeps layers resized one by one in line with each other', () => {
    // the hero on one layer with its eyes painted over, and the eyes alone on a small layer above
    const body = picture(HERO_ROWS.map((r) => r.replace(/\+/g, 'o')));
    const eyes = picture(['+..+']);
    for (const size of [18, 15, 9, 6]) {
      const maps = pixelArtMaps([HERO], size, size);
      const whole = remapPlaced(HERO, 0, 0, maps)!;
      const parts = [remapPlaced(body, 0, 0, maps), remapPlaced(eyes, 4, 3, maps)].filter((p) => p !== null);
      expect(stack(size, size, parts)).toEqual(rows(whole.img));
    }
  });

  it('resizes the parts of a layer past the edges of the document at the same scale', () => {
    // a 16 x 16 layer at (-2, -2): the hero in the document, and a green frame round it outside
    const side = `g${'.'.repeat(14)}g`;
    const big = picture(['g'.repeat(16), side, ...HERO_ROWS.map((r) => `g.${r}.g`), side, 'g'.repeat(16)]);
    expect([big.width, big.height]).toEqual([16, 16]);
    const maps = pixelArtMaps([HERO], 18, 18);
    const r = remapPlaced(big, -2, -2, maps)!;
    expect([r.x, r.y, r.img.width, r.img.height]).toEqual([-3, -3, 24, 24]);
    const inside = rows(r.img)
      .slice(3, 21)
      .map((row) => row.slice(3, 21));
    expect(inside).toEqual(rows(remapPlaced(HERO, 0, 0, maps)!.img));
    const out = rows(r.img);
    expect(out[0]).toBe('g'.repeat(24));
    expect(out.every((row) => row[0] === 'g' && row[23] === 'g')).toBe(true);
  });

  it('works the maps out from every frame', () => {
    const plain = ['########', '#oooooo#', '#oooooo#', '#oooooo#', '#oooooo#', '#oooooo#', '#oooooo#', '########'];
    const a = picture(plain);
    const b = picture(plain.map((r, y) => (y > 0 && y < 7 ? `${r.slice(0, 3)}l${r.slice(4)}` : r)));
    const maps = pixelArtMaps([a, b], 4, 4);
    const rb = rows(remapPlaced(b, 0, 0, maps)!.img);
    expect(rb[0]).toBe('####');
    expect(rb[3]).toBe('####');
    expect(rb.slice(1, 3).every((r) => /^#[ol]{2}#$/.test(r) && r.includes('l'))).toBe(true);
    expect(rows(remapPlaced(a, 0, 0, maps)!.img)).toEqual(['####', '#oo#', '#oo#', '####']);
  });

  it('leaves out a layer that shrinking drops, and keeps one it keeps', () => {
    const maps = pixelArtMaps([HERO], 6, 6);
    const kept = new Set(maps.cols);
    const dropped = [...Array(12).keys()].find((x) => !kept.has(x))!;
    const shown = [...kept][0];
    const dot = picture(['g']);
    expect(remapPlaced(dot, dropped, maps.rows[0], maps)).toBeNull();
    const r = remapPlaced(dot, shown, maps.rows[0], maps)!;
    expect([r.x, r.y, r.img.width, r.img.height]).toEqual([maps.cols.indexOf(shown), 0, 1, 1]);
  });

  it('only ever shows colours the picture has', () => {
    const maps = pixelArtMaps([HERO], 17, 13);
    expect(rows(remapPlaced(HERO, 0, 0, maps)!.img).join('')).not.toContain('?');
  });
});
