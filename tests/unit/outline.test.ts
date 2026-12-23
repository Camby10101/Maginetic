// Outlines (core/outline.ts and the Outline filter): one-color, colored and selective outlines, new or recolored.
import { describe, expect, it } from 'vitest';
import { parseHex } from '../../src/core/color';
import { FILTERS } from '../../src/core/filters';
import { drawOutline, existingOutline, facing, outlineRings, signedDistance, solidMask, type OutlineOptions } from '../../src/core/outline';
import { PRESET_PALETTES } from '../../src/core/palette';
import { detectRamps, RampLookup, toOklab } from '../../src/core/ramp';
import type { Img } from '../../src/core/pixelscale';

const REDS = ['#401010', '#802020', '#c04040', '#f08080'];
const GRAYS = ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'];
const ramps = new RampLookup([
  { name: 'Reds', colors: REDS },
  { name: 'Grays', colors: GRAYS },
]);

const opts = (o: Partial<OutlineOptions>): OutlineOptions => ({
  width: 1,
  corners: false,
  inside: false,
  recolor: false,
  coloring: 'flat',
  color: { r: 0, g: 0, b: 0 },
  ramps,
  light: 135,
  ...o,
});

/** A picture from rows of characters ('.' see-through), each character a colour of `key`. */
function picture(rows: string[], key: Record<string, string>): Img {
  const w = rows[0].length;
  const h = rows.length;
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const c = parseHex(key[ch])!;
      data.set([c.r, c.g, c.b, 255], (y * w + x) * 4);
    }),
  );
  return { width: w, height: h, data };
}

/** A colour square of side `size` in the middle of a see-through picture of side `side`. */
function square(side: number, size: number, color: string): Img {
  const a = (side - size) >> 1;
  return picture(Array.from({ length: side }, (_, y) => Array.from({ length: side }, (_, x) => (x >= a && y >= a && x < a + size && y < a + size ? 'f' : '.')).join('')), { f: color });
}

const hexAt = (img: Img, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return img.data[i + 3] < 128 ? null : '#' + [img.data[i], img.data[i + 1], img.data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
};
const count = (a: Uint8Array) => a.reduce((n, v) => n + (v ? 1 : 0), 0);

describe('new outlines', () => {
  it('ring round the art in 4 or 8 directions, or over its edge', () => {
    const img = square(7, 3, '#c04040');
    const solid = solidMask(img);
    expect(count(outlineRings(solid, 7, 7, 1, false, false))).toBe(12);
    expect(count(outlineRings(solid, 7, 7, 1, true, false))).toBe(16);
    expect(count(outlineRings(solid, 7, 7, 1, false, true))).toBe(8);
    const two = outlineRings(solid, 7, 7, 2, false, false);
    expect(two[3 * 7 + 1]).toBe(1);
    expect(two[3 * 7 + 0]).toBe(2);
  });

  it('a one-color outline is that color, fully opaque, and leaves the art alone', () => {
    const img = square(7, 3, '#c04040');
    drawOutline(img, opts({ color: { r: 0, g: 0, b: 255 } }));
    expect(hexAt(img, 3, 1)).toBe('#0000ff');
    expect(hexAt(img, 1, 1)).toBeNull();
    expect(hexAt(img, 3, 3)).toBe('#c04040');
  });

  it('a colored outline is the darkest color of the ramp next to it', () => {
    const img = square(7, 3, '#c04040');
    drawOutline(img, opts({ coloring: 'ramp' }));
    for (const [x, y] of [[3, 1], [1, 3], [5, 3], [3, 5]]) expect(hexAt(img, x, y)).toBe('#401010');
    expect(hexAt(img, 3, 3)).toBe('#c04040');
  });

  it('skips the black that starts a ramp, unless only black is darker', () => {
    const gray = square(7, 3, '#808080');
    drawOutline(gray, opts({ coloring: 'ramp' }));
    expect(hexAt(gray, 3, 1)).toBe('#404040');
    const dark = square(7, 3, '#404040');
    drawOutline(dark, opts({ coloring: 'ramp' }));
    expect(hexAt(dark, 3, 1)).toBe('#000000');
  });

  it('art at the dark end of its ramp, or in no ramp, gets the darkest color there is', () => {
    const end = square(7, 3, '#401010');
    drawOutline(end, opts({ coloring: 'ramp' }));
    expect(hexAt(end, 3, 1)).toBe('#000000');
    const loose = square(7, 3, '#00ff00');
    drawOutline(loose, opts({ coloring: 'selout' }));
    expect(hexAt(loose, 3, 1)).toBe('#000000');
  });

  it('with no ramps at all, stays on the art’s own colors', () => {
    const img = picture(['.....', '.ab..', '.aa..', '.....'], { a: '#c04040', b: '#401010' });
    drawOutline(img, opts({ coloring: 'ramp', ramps: new RampLookup([]) }));
    expect(hexAt(img, 1, 3)).toBe('#401010');
  });

  it('a selective outline is a step lighter where the light falls, and colored in the shade', () => {
    const img = square(11, 5, '#f08080');
    drawOutline(img, opts({ coloring: 'selout', light: 135 }));
    // lit from the top left: the top and left edges are lighter
    expect(hexAt(img, 5, 2)).toBe('#802020');
    expect(hexAt(img, 2, 5)).toBe('#802020');
    expect(hexAt(img, 5, 8)).toBe('#401010');
    expect(hexAt(img, 8, 5)).toBe('#401010');
    const other = square(11, 5, '#f08080');
    drawOutline(other, opts({ coloring: 'selout', light: 315 }));
    expect(hexAt(other, 5, 2)).toBe('#401010');
    expect(hexAt(other, 5, 8)).toBe('#802020');
  });

  it('a wider outline carries the colors outwards', () => {
    const img = square(9, 3, '#c04040');
    drawOutline(img, opts({ coloring: 'ramp', width: 2 }));
    expect(hexAt(img, 4, 1)).toBe('#401010');
    expect(hexAt(img, 4, 2)).toBe('#401010');
  });

  it('an inside outline darkens the art’s own edge', () => {
    const img = square(7, 5, '#f08080');
    drawOutline(img, opts({ coloring: 'ramp', inside: true }));
    expect(hexAt(img, 1, 3)).toBe('#401010');
    expect(hexAt(img, 3, 3)).toBe('#f08080');
    expect(hexAt(img, 0, 3)).toBeNull();
  });
});

describe('facing the light', () => {
  it('the edge faces away from the art, towards or away from the light', () => {
    const img = square(11, 5, '#c04040');
    const solid = solidMask(img);
    const sd = signedDistance(solid, 11, 11);
    expect(sd[5 * 11 + 5]).toBeLessThan(0);
    expect(sd[0]).toBeGreaterThan(0);
    // light from above (90°)
    expect(facing(sd, 11, 11, 5, 2, 90)).toBeCloseTo(1, 1);
    expect(facing(sd, 11, 11, 5, 8, 90)).toBeCloseTo(-1, 1);
    expect(Math.abs(facing(sd, 11, 11, 2, 5, 90))).toBeLessThan(0.2);
  });
});

describe('recoloring an outline', () => {
  const KEY = { o: '#000000', f: '#c04040', h: '#f08080' };
  const ART = [
    '........',
    '.oooooo.',
    '.ofhhfo.',
    '.ofofoo.',
    '.offffo.',
    '.oooooo.',
    '........',
  ];

  it('finds the outline and the lines joined to it, not details drawn apart from it', () => {
    const img = picture(ART, KEY);
    const line = existingOutline(img, solidMask(img));
    expect(line[1 * 8 + 1]).toBe(1);
    // joined to the outline on the right
    expect(line[3 * 8 + 5]).toBe(1);
    // an eye inside
    expect(line[3 * 8 + 3]).toBe(0);
    // the fill
    expect(line[2 * 8 + 3]).toBe(0);
  });

  it('recolors it in place, by the art next to each pixel', () => {
    const img = picture(ART, KEY);
    drawOutline(img, opts({ coloring: 'ramp', recolor: true }));
    expect(hexAt(img, 1, 1)).toBe('#401010');
    expect(hexAt(img, 5, 3)).toBe('#401010');
    expect(hexAt(img, 3, 3)).toBe('#000000');
    expect(hexAt(img, 3, 2)).toBe('#f08080');
    expect(hexAt(img, 0, 0)).toBeNull();
    const flat = picture(ART, KEY);
    drawOutline(flat, opts({ recolor: true, color: { r: 0, g: 0, b: 255 } }));
    expect(hexAt(flat, 1, 1)).toBe('#0000ff');
    expect(hexAt(flat, 3, 3)).toBe('#000000');
  });

  it('leaves art with no outline alone', () => {
    const img = picture(['......', '.ffhh.', '.ffhh.', '......'], KEY);
    const before = img.data.slice();
    drawOutline(img, opts({ coloring: 'ramp', recolor: true }));
    expect([...img.data]).toEqual([...before]);
  });
});

describe('on the tutorial hero', () => {
  interface Art { palette: Record<string, string>; layers: { name: string; cels: (string[] | null)[] }[] }
  const arts = import.meta.glob('../../src/learn/art/hero-outline-*.json', { eager: true, import: 'default' }) as Record<string, Art>;
  const art = (name: string) => Object.entries(arts).find(([p]) => p.endsWith(`/${name}.json`))![1];
  const hero = (name: string) => {
    const a = art(name);
    return picture(a.layers.find((l) => l.name === 'Hero')!.cels[0]!, a.palette);
  };
  const r64 = new RampLookup(detectRamps(PRESET_PALETTES.find((p) => p.id === 'resurrect64')!.colors));
  const L = (hex: string) => toOklab(parseHex(hex)!)[0];

  it('a black outline recolored goes where the hand-made colored one went, and nowhere else', () => {
    const black = hero('hero-outline-black');
    const ref = hero('hero-outline-color');
    const ours = hero('hero-outline-black');
    drawOutline(ours, opts({ coloring: 'ramp', recolor: true, ramps: r64 }));
    let refChanged = 0;
    let both = 0;
    let stray = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const was = hexAt(black, x, y);
        const r = hexAt(ref, x, y) !== was;
        const u = hexAt(ours, x, y) !== was;
        if (r) refChanged++;
        if (r && u) both++;
        if (u && !r) stray++;
      }
    expect(stray).toBe(0);
    expect(both / refChanged).toBeGreaterThan(0.85);
  });

  it('a selective outline is lighter than the colored one on the lit side only', () => {
    const colored = hero('hero-outline-black');
    drawOutline(colored, opts({ coloring: 'ramp', recolor: true, ramps: r64 }));
    const sel = hero('hero-outline-black');
    drawOutline(sel, opts({ coloring: 'selout', recolor: true, ramps: r64, light: 135 }));
    const sd = signedDistance(solidMask(colored), 32, 32);
    let lighter = 0;
    let darker = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const a = hexAt(colored, x, y);
        const b = hexAt(sel, x, y);
        if (!a || !b || a === b) continue;
        if (L(b) > L(a)) lighter++;
        else darker++;
        expect(facing(sd, 32, 32, x, y, 135), `(${x}, ${y}) faces the light`).toBeGreaterThan(0);
      }
    expect(lighter).toBeGreaterThan(20);
    expect(darker).toBe(0);
    // the hair's top edge is the hand-made sel-out's color there
    expect(hexAt(sel, 13, 4)).toBe(art('hero-outline-selout').palette.r);
  });
});

describe('the Outline filter', () => {
  const def = FILTERS.find((f) => f.id === 'outline')!;
  const shown = (key: string, mask: boolean, p: Record<string, any> = def.defaults!()) => {
    const c = def.controls!.find((c) => c.key === key)!;
    return c.show ? c.show(p, { mask }) : true;
  };

  it('offers colored and selective outlines and recoloring, but not on masks', () => {
    const colors = def.controls!.find((c) => c.key === 'color')!;
    expect(colors.type === 'select' && colors.options.map((o) => o.value)).toEqual(['fg', 'bg', 'black', 'custom', 'ramp', 'selout']);
    expect(shown('color', false)).toBe(true);
    expect(shown('recolor', false)).toBe(true);
    expect(shown('color', true)).toBe(false);
    expect(shown('recolor', true)).toBe(false);
    expect(shown('maskColor', true)).toBe(true);
    expect(shown('maskColor', false)).toBe(false);
  });

  it('shows the light only for selective outlines, and width only for new ones', () => {
    expect(shown('light', false)).toBe(false);
    expect(shown('light', false, { ...def.defaults!(), color: 'selout' })).toBe(true);
    expect(shown('light', true, { ...def.defaults!(), color: 'selout' })).toBe(false);
    expect(shown('width', false, { ...def.defaults!(), recolor: true })).toBe(false);
    expect(shown('width', true, { ...def.defaults!(), recolor: true })).toBe(true);
  });

  it('cuts soft selections, as it puts down palette colors', () => {
    expect(def.crisp).toBe(true);
  });
});
