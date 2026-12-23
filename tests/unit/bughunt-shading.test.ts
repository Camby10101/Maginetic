// Bugs found hunting through automatic shading and Free Transform's Pixel art (clean).
import { describe, expect, it } from 'vitest';
import { SHADE_DEFAULTS, shadeFromLight, type ShadeOptions } from '../../src/core/autoshade';
import { parseHex } from '../../src/core/color';
import type { Img } from '../../src/core/pixelscale';
import { RampLookup } from '../../src/core/ramp';

const REDS = ['#401010', '#802020', '#c04040', '#f08080', '#ffc0c0'];
const BLUES = ['#101040', '#202080', '#4040c0', '#8080f0', '#c0c0ff'];
const GREENS = ['#103010', '#206020', '#309030', '#50c050', '#90f090'];
const ramps = new RampLookup([
  { name: 'Reds', colors: REDS },
  { name: 'Blues', colors: BLUES },
  { name: 'Greens', colors: GREENS },
]);
const KEY: Record<string, string> = { o: '#000000', r: '#802020', b: '#202080', g: '#309030', G: '#206020', l: '#50c050' };
const opts = (o: Partial<ShadeOptions> = {}): ShadeOptions => ({ ...SHADE_DEFAULTS, ramps, ...o });

/** A picture from rows of characters ('.' see-through). */
function picture(rows: string[]): Img {
  const w = rows[0].length;
  const h = rows.length;
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const c = parseHex(KEY[ch])!;
      data.set([c.r, c.g, c.b, 255], (y * w + x) * 4);
    }),
  );
  return { width: w, height: h, data };
}

/** The picture with `pad` pixels round it, as RegionEdit hands a filter its surroundings: edge pixels carried on, or see-through. */
function padded(img: Img, pad: number, carry: boolean): Img {
  const W = img.width + 2 * pad;
  const H = img.height + 2 * pad;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let sx = x - pad;
      let sy = y - pad;
      if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) {
        if (!carry) continue;
        sx = Math.min(img.width - 1, Math.max(0, sx));
        sy = Math.min(img.height - 1, Math.max(0, sy));
      }
      data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * W + x) * 4);
    }
  return { width: W, height: H, data };
}

/** The w × h part of an image at (x, y), as rows of hex colours ('.' see-through). */
function part(img: Img, x: number, y: number, w: number, h: number): string[] {
  const out: string[] = [];
  for (let yy = y; yy < y + h; yy++) {
    const row: string[] = [];
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      row.push(img.data[i + 3] ? [0, 1, 2].map((k) => img.data[i + k].toString(16).padStart(2, '0')).join('') : '.');
    }
    out.push(row.join(' '));
  }
  return out;
}

/** A head (reds) on a body (blues), outlined, its bottom outline on the picture's last row. */
const SPRITE = picture([
  '......oooooo......',
  '....oorrrrrroo....',
  '...orrrrrrrrrro...',
  '..orrrrrrrrrrrro..',
  '..orrrrrrrrrrrro..',
  '..orrrrrrrrrrrro..',
  '...orrrrrrrrrro...',
  '....oorrrrrroo....',
  '...obbbbbbbbbbo...',
  '..obbbbbbbbbbbbo..',
  '.obbbbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbbbo.',
  '..obbbbbbbbbbbbo..',
  '..oooooooooooooo..',
]);

/** A 16 × 16 grass tile filling its canvas: no outline, every edge is grass. */
const TILE = picture(
  Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x * 7 + y * 3) % 11 === 0 ? 'l' : (x + 2 * y) % 9 === 0 ? 'G' : 'g')).join('')),
);

describe('Shade from Light on art touching the canvas edge', () => {
  it('shades a sprite standing on the canvas edge as one in the middle of the canvas', () => {
    // in a canvas the sprite's own size, its outline touches all four edges; RegionEdit carries those edges on
    const pad = 32;
    const inside = { x: pad, y: pad, w: SPRITE.width, h: SPRITE.height };
    const atEdge = shadeFromLight(padded(SPRITE, pad, true), opts({ inside }));
    const inMiddle = shadeFromLight(padded(SPRITE, pad, false), opts());
    expect(part(atEdge.img, pad, pad, SPRITE.width, SPRITE.height)).toEqual(part(inMiddle.img, pad, pad, SPRITE.width, SPRITE.height));
    expect(atEdge.tones).toBe(inMiddle.tones);
    // and its bottom is in shadow, as it is in the middle: the darkest blue, not a lit one
    const bottom = part(atEdge.img, pad, pad + SPRITE.height - 2, SPRITE.width, 1)[0].split(' ').filter((c) => c !== '.' && c !== '000000');
    expect(bottom.length).toBeGreaterThan(5);
    expect(bottom.every((c) => c === '101040' || c === '202080')).toBe(true);
  });

  it('picks the tones by the art\'s own size, not counting its carried-on edges', () => {
    const pad = 32;
    for (const img of [SPRITE, TILE]) {
      const inside = { x: pad, y: pad, w: img.width, h: img.height };
      // 18 and 16 px: 2 tones (up to 16 px) or 3 (up to 40), as for the art alone
      expect(shadeFromLight(padded(img, pad, true), opts({ inside })).tones).toBe(shadeFromLight(img, opts()).tones);
    }
  });

  it('still carries a tile on past the edges, so it is not shaded as one big dome', () => {
    const pad = 32;
    const inside = { x: pad, y: pad, w: 16, h: 16 };
    const carried = padded(TILE, pad, true);
    const tones = shadeFromLight(carried, opts({ inside })).tones;
    const now = shadeFromLight(carried, opts({ inside }));
    // the same as carrying the edges on with the tile's own tones
    const plain = shadeFromLight(carried, opts({ tones }));
    expect(part(now.img, pad, pad, 16, 16)).toEqual(part(plain.img, pad, pad, 16, 16));
    // ending at the canvas edge instead would shade it as one dome, its edges lit and shaded
    const domed = part(shadeFromLight(padded(TILE, pad, false), opts({ tones })).img, pad, pad, 16, 16);
    expect(part(now.img, pad, pad, 16, 16)).not.toEqual(domed);
  });

  it('leaves art in the middle of the canvas as it was', () => {
    const pad = 32;
    const big = padded(SPRITE, 10, false);
    const src = padded(big, pad, true);
    const inside = { x: pad, y: pad, w: big.width, h: big.height };
    expect(part(shadeFromLight(src, opts({ inside })).img, 0, 0, src.width, src.height)).toEqual(part(shadeFromLight(src, opts()).img, 0, 0, src.width, src.height));
  });
});
