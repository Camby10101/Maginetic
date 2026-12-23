// Smooth Jaggies (core/jaggies.ts and its filter): colours between two others in the elbows of stepped edges.
import { describe, expect, it } from 'vitest';
import { parseHex, type RGB } from '../../src/core/color';
import { FILTERS } from '../../src/core/filters';
import { smoothJaggies, type JaggiesOptions } from '../../src/core/jaggies';
import { paletteById } from '../../src/core/palette';
import type { Img } from '../../src/core/pixelscale';
import { detectRamps, RampLookup } from '../../src/core/ramp';
import none from '../../src/learn/art/aa-curve-none.json';
import manual from '../../src/learn/art/aa-curve-manual.json';

const r64 = new RampLookup(detectRamps(paletteById('resurrect64')!.colors));
const BLACK: RGB = { r: 0, g: 0, b: 0 };
const WHITE: RGB = { r: 255, g: 255, b: 255 };
const opts = (o: Partial<JaggiesOptions> = {}): JaggiesOptions => ({ ramps: r64, onlyFgBg: false, fg: BLACK, bg: WHITE, outer: false, allowNew: false, ...o });

/** A picture from rows of characters ('.' see-through), each character a colour of `key`. */
function picture(rows: string[], key: Record<string, string>): Img {
  const w = rows[0].length;
  const h = rows.length;
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.' || !key[ch]) return;
      const c = parseHex(key[ch])!;
      data.set([c.r, c.g, c.b, 255], (y * w + x) * 4);
    }),
  );
  return { width: w, height: h, data };
}

const hexAt = (img: Img, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return img.data[i + 3] ? '#' + [0, 1, 2].map((k) => img.data[i + k].toString(16).padStart(2, '0')).join('') : null;
};
const colorsOf = (img: Img) => {
  const s = new Set<string>();
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) s.add(hexAt(img, x, y) ?? 'clear');
  return s;
};
/** Changed pixels as "x,y". */
const changes = (a: Img, b: Img) => {
  const out: string[] = [];
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (hexAt(a, x, y) !== hexAt(b, x, y)) out.push(`${x},${y}`);
  return out;
};

const moon = picture(none.layers[0].cels[0] as string[], none.palette);
const moonByHand = picture(manual.layers[0].cels[0] as string[], manual.palette);

describe('smoothJaggies on the anti-aliasing lesson', () => {
  const res = smoothJaggies(moon, opts());

  it('comes out as the moon anti-aliased by hand, but for its two thin tips', () => {
    const auto = changes(moon, res.img);
    const hand = changes(moon, moonByHand);
    const same = auto.filter((p) => hand.includes(p) && hexAt(res.img, ...(p.split(',').map(Number) as [number, number])) === hexAt(moonByHand, ...(p.split(',').map(Number) as [number, number])));
    // the tips: (9,6), (9,7), (24,22), (25,22) differ and (10,5), (26,21) are left alone
    expect(auto.length).toBe(34);
    expect(same.length).toBe(30);
    expect(auto.every((p) => hand.includes(p))).toBe(true);
    // an elbow of a long step gets the colour halfway, the pixel along it the lighter one
    expect(hexAt(res.img, 5, 10)).toBe('#cd683d');
    expect(hexAt(res.img, 5, 11)).toBe('#f79617');
    // a short step gets only the lighter one; a clean diagonal nothing
    expect(hexAt(res.img, 6, 8)).toBe('#f79617');
    expect(hexAt(res.img, 12, 19)).toBe('#f9c22b');
  });

  it('leaves the outline and see-through pixels alone, and uses only colours of the art and its ramps', () => {
    for (let y = 0; y < moon.height; y++)
      for (let x = 0; x < moon.width; x++) {
        const was = hexAt(moon, x, y);
        if (was === null || was === '#45293f') expect(hexAt(res.img, x, y)).toBe(was);
        expect(res.img.data[(y * moon.width + x) * 4 + 3]).toBe(moon.data[(y * moon.width + x) * 4 + 3]);
      }
    const allowed = new Set([...colorsOf(moon), ...r64.ramps.flat().map((c) => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join(''))]);
    for (const c of colorsOf(res.img)) expect(allowed.has(c), c).toBe(true);
  });

  it('mixes new colours only when they are allowed', () => {
    const free = smoothJaggies(moon, opts({ allowNew: true }));
    const fresh = [...colorsOf(free.img)].filter((c) => !colorsOf(moon).has(c));
    expect(fresh.length).toBeGreaterThan(0);
    expect(changes(moon, free.img)).toEqual(changes(moon, res.img));
  });

  it('gives the same result every time', () => {
    const copy: Img = { width: moon.width, height: moon.height, data: new Uint8ClampedArray(moon.data) };
    expect(smoothJaggies(copy, opts()).img.data).toEqual(res.img.data);
    expect(copy.data).toEqual(moon.data);
  });
});

describe('smoothJaggies on steps', () => {
  // a dark (d) region over a light (l) one, with steps of different lengths
  const key = { d: '#2e222f', l: '#c7dcd0', m: '#7f708a', g: '#9babb2', k: '#694f62' };

  it('leaves clean 1:1 diagonals and one-pixel bumps alone', () => {
    const diagonal = picture(['dddddd', 'lddddd', 'lldddd', 'lllddd', 'lllldd', 'llllld'], key);
    expect(smoothJaggies(diagonal, opts()).changed).toBe(0);
    const bump = picture(['llllll', 'llllll', 'lldlll', 'dddddd', 'dddddd'], key);
    expect(smoothJaggies(bump, opts()).changed).toBe(0);
  });

  it('puts the lighter colour in the elbow of a 2-pixel step, and the halfway one plus a lighter one along a longer step', () => {
    // steps two wide, then three: in Resurrect 64, d and l are on one ramp (Grays 2) with m and g between
    // the light colour's elbows at (1,1) and (3,2); the one at the picture's edge has nothing past it, so it stays
    const two = picture(['dddddddd', 'lldddddd', 'lllldddd', 'lllllldd'], key);
    const r2 = smoothJaggies(two, opts());
    expect(changes(two, r2.img).sort()).toEqual(['1,1', '3,2']);
    const three = picture(['ddddddddd', 'llldddddd', 'llllllddd', 'lllllllll'], key);
    const r3 = smoothJaggies(three, opts());
    // the elbows at (2,1) and (5,2) take the halfway colour, the pixels before them along the step a lighter one
    expect(changes(three, r3.img).sort()).toEqual(['1,1', '2,1', '4,2', '5,2']);
    expect(hexAt(r3.img, 2, 1)).toBe(hexAt(r3.img, 5, 2));
    expect(hexAt(r3.img, 1, 1)).toBe(hexAt(r3.img, 4, 2));
    expect(hexAt(r2.img, 1, 1)).toBe(hexAt(r3.img, 1, 1));
  });

  it('takes colours between two of one ramp from the ramp, and skips colours next to each other on it', () => {
    // Grays 2 in Resurrect 64: #694f62, #7f708a, #9babb2, #c7dcd0, #ffffff
    const far = picture(['kkkkkk', 'llkkkk', 'llllkk', 'llllll'], { k: '#694f62', l: '#c7dcd0' });
    const r = smoothJaggies(far, opts());
    expect(r.changed).toBeGreaterThan(0);
    for (const p of changes(far, r.img)) expect(['#7f708a', '#9babb2']).toContain(hexAt(r.img, ...(p.split(',').map(Number) as [number, number])));
    const near = picture(['kkkkkk', 'llkkkk', 'llllkk', 'llllll'], { k: '#9babb2', l: '#c7dcd0' });
    const rn = smoothJaggies(near, opts());
    expect(rn.changed).toBe(0);
    expect(rn.skipped).toBeGreaterThan(0);
  });

  it('only smooths between the foreground and background colours when asked', () => {
    const two = picture(['dddddddd', 'lldddddd', 'lllldddd', 'lllllldd'], key);
    const d = parseHex(key.d)!;
    const l = parseHex(key.l)!;
    expect(smoothJaggies(two, opts({ onlyFgBg: true, fg: d, bg: l })).changed).toBe(2);
    expect(smoothJaggies(two, opts({ onlyFgBg: true, fg: d, bg: WHITE })).changed).toBe(0);
  });

  it('smooths the outer edge only when asked, against the background colour, never painting see-through pixels', () => {
    const blob = picture(['........', 'dd......', 'dddd....', 'dddddd..', 'dddddddd'], key);
    expect(smoothJaggies(blob, opts()).changed).toBe(0);
    const on = smoothJaggies(blob, opts({ outer: true, bg: parseHex(key.l)! }));
    expect(on.changed).toBeGreaterThan(0);
    for (let i = 3; i < blob.data.length; i += 4) expect(on.img.data[i]).toBe(blob.data[i]);
  });

  it('smooths an area cut out with 8 pixels round it as it does in the whole picture', () => {
    const rows = none.layers[0].cels[0] as string[];
    const whole = smoothJaggies(moon, opts());
    // the bottom right quarter, as a selection's area with its padding
    const x0 = 16 - 8;
    const y0 = 16 - 8;
    const part = picture(rows.slice(y0).map((r) => r.slice(x0)), none.palette);
    const cut = smoothJaggies(part, opts());
    for (let y = 16; y < 32; y++) for (let x = 16; x < 32; x++) expect(hexAt(cut.img, x - x0, y - y0), `${x},${y}`).toBe(hexAt(whole.img, x, y));
  });
});

describe('the Smooth Jaggies filter', () => {
  const def = FILTERS.find((f) => f.id === 'smooth-jaggies')!;

  it('is a Pixel Art filter that keeps palette colours crisp, refused on masks, padded for long steps', () => {
    expect(def.group).toBe('Pixel Art');
    expect(def.label).toBe('Smooth Jaggies…');
    expect(def.crisp).toBe(true);
    expect(def.noMask).toMatch(/mask/);
    expect(def.pad!({})).toBe(8);
    for (const c of def.controls!) expect(c.tip, c.key).toBeTruthy();
  });
});
