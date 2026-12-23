import { describe, expect, it } from 'vitest';
import { applyTextFx, dilateAlpha, hasTextFx, outlineWidth, scaledTextFx, shadowOffset, textFxMargin } from '../../src/core/textfx';
import { image, pixel, setPixel } from './helpers';

const RED: [number, number, number, number] = [255, 0, 0, 255];

/** The picture as rows of letters: r letters, k outline (black), b shadow (blue), . nothing, ? anything else. */
function map(img: ImageData): string[] {
  const rows: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let row = '';
    for (let x = 0; x < img.width; x++) {
      const [r, g, b, a] = pixel(img, x, y);
      row += a === 0 ? '.' : a !== 255 ? '?' : r === 255 && !g && !b ? 'r' : !r && !g && !b ? 'k' : !r && !g && b === 255 ? 'b' : '?';
    }
    rows.push(row);
  }
  return rows;
}

/** Letters drawn from rows of 'r' (crisp, red). */
function letters(rows: string[]): ImageData {
  const img = image(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch === 'r' && setPixel(img, x, y, RED)));
  return img;
}

describe('type layer outline', () => {
  it('draws a 1 px outline all round, corners included, for crisp pixel text', () => {
    const img = letters(['.....', '.....', '..r..', '.....', '.....']);
    applyTextFx(img, { outline: 1, outlineColor: '#000000' });
    expect(map(img)).toEqual(['.....', '.kkk.', '.krk.', '.kkk.', '.....']);
  });

  it('rounds the corners of wider outlines', () => {
    const img = letters(['.......', '.......', '.......', '...r...', '.......', '.......', '.......']);
    applyTextFx(img, { outline: 2, outlineColor: '#000000' });
    expect(map(img)).toEqual(['.......', '..kkk..', '.kkkkk.', '.kkrkk.', '.kkkkk.', '..kkk..', '.......']);
  });

  it('keeps the letters on top, in their own colour, with the outline only outside them', () => {
    const img = letters(['......', '..rr..', '..r...', '..rr..', '......']);
    applyTextFx(img, { outline: 1, outlineColor: '#000000' });
    expect(map(img)).toEqual(['.kkkk.', '.krrk.', '.krkk.', '.krrk.', '.kkkk.']);
  });

  it('stays crisp: no half-transparent pixels when the letters are crisp', () => {
    const rows = ['..........', '.r.rr..r..', '..r..r.r..', '.rrr...rr.', '....r.....', '..........'];
    for (const w of [1, 2, 3, 4]) {
      const img = letters(rows.map((r) => `....${r}....`));
      const big = image(img.width, img.height + 8);
      big.data.set(img.data, img.width * 4 * 4);
      applyTextFx(big, { outline: w, outlineColor: '#123456', shadow: true, shadowX: 2, shadowY: 1, shadowColor: '#654321' });
      for (let i = 3; i < big.data.length; i += 4) expect([0, 255]).toContain(big.data[i]);
    }
  });

  it('blends smooth letters into the outline under them', () => {
    const img = image(5, 5);
    setPixel(img, 2, 2, [255, 0, 0, 128]);
    applyTextFx(img, { outline: 1, outlineColor: '#000000' });
    // the outline is as strong as the strongest letter pixel in reach
    expect(pixel(img, 1, 1)).toEqual([0, 0, 0, 128]);
    // the half-transparent letter pixel lies over the outline
    expect(pixel(img, 2, 2)).toEqual([170, 0, 0, 192]);
    expect(pixel(img, 0, 0)[3]).toBe(0);
  });

  it('uses the colour picked for it, black when there is none', () => {
    const img = letters(['...', '.r.', '...']);
    applyTextFx(img, { outline: 1, outlineColor: '#33cc66' });
    expect(pixel(img, 0, 0)).toEqual([0x33, 0xcc, 0x66, 255]);
    const plain = letters(['...', '.r.', '...']);
    applyTextFx(plain, { outline: 1 });
    expect(pixel(plain, 0, 0)).toEqual([0, 0, 0, 255]);
  });

  it('grows alpha like a round brush, the same as checking every pixel in reach', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const w = 23;
    const h = 17;
    const a = new Uint8Array(w * h).map(() => (rand() < 0.08 ? Math.floor(rand() * 256) : 0));
    for (let r = 1; r <= 4; r++) {
      const fast = dilateAlpha(a, w, h, r);
      const R2 = (r + 0.5) * (r + 0.5);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let best = 0;
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const X = x + dx;
              const Y = y + dy;
              if (dx * dx + dy * dy <= R2 && X >= 0 && Y >= 0 && X < w && Y < h) best = Math.max(best, a[Y * w + X]);
            }
          }
          expect(fast[y * w + x]).toBe(best);
        }
      }
    }
  });
});

describe('type layer shadow', () => {
  it('puts the letters again under them, moved by the offset, in the shadow colour', () => {
    const img = letters(['.....', '.r...', '.....', '.....']);
    applyTextFx(img, { shadow: true, shadowX: 2, shadowY: 1, shadowColor: '#0000ff' });
    expect(map(img)).toEqual(['.....', '.r...', '...b.', '.....']);
  });

  it('shadows the outline too, and stays under both', () => {
    const img = letters(['......', '......', '..r...', '......', '......', '......']);
    applyTextFx(img, { outline: 1, outlineColor: '#000000', shadow: true, shadowX: 1, shadowY: 1, shadowColor: '#0000ff' });
    expect(map(img)).toEqual(['......', '.kkk..', '.krkb.', '.kkkb.', '..bbb.', '......']);
  });

  it('moves up and left with negative offsets', () => {
    const img = letters(['....', '....', '..r.', '....']);
    applyTextFx(img, { shadow: true, shadowX: -2, shadowY: -1, shadowColor: '#0000ff' });
    expect(map(img)).toEqual(['....', 'b...', '..r.', '....']);
  });
});

describe('type effect settings', () => {
  it('needs room around the letters for the outline and the shadow', () => {
    expect(textFxMargin({})).toBe(0);
    expect(textFxMargin({ outline: 2 })).toBe(2);
    expect(textFxMargin({ outline: 2, shadow: true, shadowX: -3, shadowY: 1 })).toBe(5);
    // a shadow that is turned off takes no room
    expect(textFxMargin({ outline: 1, shadow: false, shadowX: 9, shadowY: 9 })).toBe(1);
  });

  it('reads missing or odd values safely', () => {
    expect(hasTextFx({})).toBe(false);
    expect(hasTextFx({ outline: 0, shadow: false })).toBe(false);
    expect(hasTextFx({ outline: 1 })).toBe(true);
    expect(hasTextFx({ shadow: true })).toBe(true);
    expect(outlineWidth({ outline: 2.4 })).toBe(2);
    expect(outlineWidth({ outline: -3 })).toBe(0);
    expect(outlineWidth({ outline: 99 })).toBe(16);
    expect(outlineWidth({ outline: Number.NaN })).toBe(0);
    expect(shadowOffset({ shadow: true })).toEqual({ x: 1, y: 1 });
    expect(shadowOffset({ shadow: false, shadowX: 3 })).toBeNull();
  });

  it('scales the outline and shadow with the image, keeping an outline at least 1 px', () => {
    expect(scaledTextFx({ outline: 1, shadow: true, shadowX: 1, shadowY: -2 }, 3)).toEqual({ outline: 3, shadowX: 3, shadowY: -6 });
    expect(scaledTextFx({ outline: 4 }, 0.1)).toEqual({ outline: 1 });
    expect(scaledTextFx({ outline: 0, shadow: false }, 2)).toEqual({});
  });
});
