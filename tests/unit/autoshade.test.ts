// Shade from Light (core/autoshade.ts and its filter): shading flat colours along their ramps by a light from one side.
import { describe, expect, it } from 'vitest';
import { bandRange, SHADE_DEFAULTS, shadeFromLight, tonesForSize, type ShadeOptions } from '../../src/core/autoshade';
import { parseHex } from '../../src/core/color';
import { FILTERS } from '../../src/core/filters';
import { insideDistance } from '../../src/core/normalmap';
import type { Img } from '../../src/core/pixelscale';
import { RampLookup } from '../../src/core/ramp';

const REDS = ['#401010', '#802020', '#c04040', '#f08080', '#ffc0c0'];
const BLUES = ['#101040', '#202080', '#4040c0', '#8080f0'];
const GRAYS = ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'];
const ramps = new RampLookup([
  { name: 'Reds', colors: REDS },
  { name: 'Blues', colors: BLUES },
  { name: 'Grays', colors: GRAYS },
]);
const KEY: Record<string, string> = { o: '#000000', r: '#802020', b: '#202080', g: '#33aa33', w: '#ffffff' };

const opts = (o: Partial<ShadeOptions> = {}): ShadeOptions => ({ ...SHADE_DEFAULTS, ramps, ...o });

/** A picture from rows of characters ('.' see-through), each character a colour of KEY. */
function picture(rows: string[], key = KEY): Img {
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

/** A disc of `fill` with a 1-pixel outline of 'o', in a square of side 2r + 5. */
function disc(r: number, fill = 'r', extra: (x: number, y: number) => string | null = () => null): string[] {
  const s = 2 * r + 5;
  const c = (s - 1) / 2;
  const inside = (x: number, y: number) => (x - c) ** 2 + (y - c) ** 2 <= r * r;
  const rows: string[] = [];
  for (let y = 0; y < s; y++) {
    let row = '';
    for (let x = 0; x < s; x++) {
      if (inside(x, y)) row += extra(x, y) ?? fill;
      else if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1)) row += 'o';
      else row += '.';
    }
    rows.push(row);
  }
  return rows;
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

describe('tones', () => {
  it('picks tones by size: 2 up to 16 px, 3 at 32, 4 from 48 to 64, 5 above', () => {
    expect([8, 16, 24, 32, 40, 48, 64, 65, 128].map(tonesForSize)).toEqual([2, 2, 3, 3, 3, 4, 4, 5, 5]);
  });

  it('gives shadows the extra step when the count is even', () => {
    expect([2, 3, 4, 5].map(bandRange)).toEqual([
      [-1, 0],
      [-1, 1],
      [-2, 1],
      [-2, 2],
    ]);
  });
});

describe('shadeFromLight', () => {
  const ball = picture(disc(10));
  const mid = 12;

  it('lights the side facing the light and shades the side away from it, along the ramp', () => {
    const res = shadeFromLight(ball, opts({ tones: 3, highlight: 0 }));
    // the light from the top left: lighter there, darker at the bottom right, the base colour facing the viewer
    expect(hexAt(res.img, mid - 6, mid - 6)).toBe(REDS[2]);
    expect(hexAt(res.img, mid + 6, mid + 6)).toBe(REDS[0]);
    expect(hexAt(res.img, mid, mid)).toBe(REDS[1]);
    expect(res.tones).toBe(3);
    // from the bottom right instead, the other way round
    const back = shadeFromLight(ball, opts({ tones: 3, highlight: 0, light: 315 }));
    expect(hexAt(back.img, mid - 6, mid - 6)).toBe(REDS[0]);
    expect(hexAt(back.img, mid + 6, mid + 6)).toBe(REDS[2]);
  });

  it('puts a highlight a step past the lightest tone on what faces the light most', () => {
    const res = shadeFromLight(ball, opts({ tones: 3, highlight: 1, spot: 0.5 }));
    const spots: [number, number][] = [];
    for (let y = 0; y < ball.height; y++) for (let x = 0; x < ball.width; x++) if (hexAt(res.img, x, y) === REDS[3]) spots.push([x, y]);
    expect(spots.length).toBeGreaterThan(0);
    // up and to the left of the middle
    for (const [x, y] of spots) expect(x < mid && y < mid).toBe(true);
    expect(shadeFromLight(ball, opts({ tones: 3, highlight: 0 })).img.data.some((_, i, d) => i % 4 === 0 && d[i] === 0xf0)).toBe(false);
  });

  it('uses only the colours of the art and its ramps, and leaves colours in no ramp alone', () => {
    // a red ball with a green patch (in no ramp) and a blue band
    const img = picture(disc(10, 'r', (x, y) => (y > 15 && x < 12 ? 'g' : x > 15 ? 'b' : null)));
    const before = colorsOf(img);
    const res = shadeFromLight(img, opts({ contact: true, rim: true, selout: true, dither: true }));
    const allowed = new Set([...before, ...REDS, ...BLUES, ...GRAYS]);
    for (const c of colorsOf(res.img)) expect(allowed.has(c), c).toBe(true);
    expect(res.unramped).toBe(1);
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (hexAt(img, x, y) === KEY.g) expect(hexAt(res.img, x, y)).toBe(KEY.g);
    expect(res.changed).toBeGreaterThan(0);
  });

  it('shades colours in no ramp with new colours when they are allowed', () => {
    const img = picture(disc(10, 'g'));
    expect(shadeFromLight(img, opts()).changed).toBe(0);
    const res = shadeFromLight(img, opts({ allowNew: true }));
    expect(res.unramped).toBe(0);
    expect(res.changed).toBeGreaterThan(0);
    const fresh = [...colorsOf(res.img)].filter((c) => !colorsOf(img).has(c));
    expect(fresh.length).toBeGreaterThan(0);
  });

  it('leaves the outline and transparent pixels as they are', () => {
    const res = shadeFromLight(ball, opts({ contact: true, rim: true, dither: true }));
    for (let y = 0; y < ball.height; y++)
      for (let x = 0; x < ball.width; x++) {
        const was = hexAt(ball, x, y);
        if (was === null || was === KEY.o) expect(hexAt(res.img, x, y), `${x},${y}`).toBe(was);
      }
  });

  it('with sel-out, recolours only the outline the light falls on, in the ramp of the colour inside', () => {
    const res = shadeFromLight(ball, opts({ selout: true }));
    let lit = 0;
    for (let y = 0; y < ball.height; y++)
      for (let x = 0; x < ball.width; x++) {
        const was = hexAt(ball, x, y);
        const now = hexAt(res.img, x, y);
        if (was === null) expect(now).toBe(null);
        if (was !== KEY.o || now === was) continue;
        lit++;
        expect(REDS).toContain(now);
        // on the side towards the light only
        expect(x + y).toBeLessThan(2 * mid);
      }
    expect(lit).toBeGreaterThan(5);
  });

  it('gives the same result every time', () => {
    const img = picture(disc(9, 'r', (x, y) => (y > 13 ? 'b' : null)));
    const copy: Img = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
    const o = opts({ contact: true, rim: true, selout: true, dither: true, form: 'chisel' });
    expect(shadeFromLight(img, o).img.data).toEqual(shadeFromLight(copy, o).img.data);
    expect(shadeFromLight(img, o).img.data).toEqual(shadeFromLight(img, o).img.data);
    // the input is left alone
    expect(img.data).toEqual(copy.data);
  });

  it('keeps the colours of small details, such as an eye', () => {
    const img = picture(disc(10, 'r', (x, y) => (x === 9 && y === 9 ? 'w' : null)));
    const res = shadeFromLight(img, opts());
    expect(hexAt(res.img, 9, 9)).toBe(KEY.w);
  });

  it('flat forms light and shade only their edges', () => {
    const res = shadeFromLight(ball, opts({ form: 'flat', highlight: 0 }));
    expect(hexAt(res.img, mid, mid)).toBe(KEY.r);
    expect(hexAt(res.img, mid - 3, mid - 3)).toBe(KEY.r);
    expect(hexAt(res.img, mid + 3, mid + 3)).toBe(KEY.r);
    // the edge towards the light lit, the edge away from it shaded
    expect(hexAt(res.img, mid, 2)).toBe(REDS[2]);
    expect(hexAt(res.img, mid, ball.height - 3)).toBe(REDS[0]);
  });

  it('chiselled forms slope in planes: a square lights its top and left sides and shades the others', () => {
    const rows = ['..............', ...Array.from({ length: 12 }, (_, y) => (y === 0 || y === 11 ? '.oooooooooooo.' : '.orrrrrrrrrro.')), '..............'];
    const res = shadeFromLight(picture(rows), opts({ form: 'chisel', tones: 3, highlight: 0, bevel: 0.5, unity: 0 }));
    expect(hexAt(res.img, 6, 2)).toBe(REDS[2]);
    expect(hexAt(res.img, 2, 6)).toBe(REDS[2]);
    expect(hexAt(res.img, 6, 11)).toBe(REDS[0]);
    expect(hexAt(res.img, 11, 6)).toBe(REDS[0]);
  });

  it('casts a contact shadow from a part onto the part beside it, away from the light', () => {
    // a blue band across the top of a red block: the red row under it is shaded
    const rows = ['..............', '.oooooooooooo.', ...Array.from({ length: 10 }, (_, y) => `.o${(y < 3 ? 'b' : 'r').repeat(10)}o.`), '.oooooooooooo.', '..............'];
    const img = picture(rows);
    const on = shadeFromLight(img, opts({ form: 'flat', contact: true, highlight: 0 }));
    const off = shadeFromLight(img, opts({ form: 'flat', contact: false, highlight: 0 }));
    expect(hexAt(off.img, 6, 5)).toBe(KEY.r);
    expect(hexAt(on.img, 6, 5)).toBe(REDS[0]);
  });

  it('dithers only where tones meet, in a checkerboard lined up with the canvas', () => {
    const plain = shadeFromLight(ball, opts());
    const dith = shadeFromLight(ball, opts({ dither: true }));
    const moved = shadeFromLight(ball, opts({ dither: true, x: 1 }));
    let diff = 0;
    for (let y = 0; y < ball.height; y++)
      for (let x = 0; x < ball.width; x++) {
        if (hexAt(dith.img, x, y) !== hexAt(plain.img, x, y)) {
          diff++;
          expect((x + y) % 2).toBe(0);
        }
        if (hexAt(moved.img, x, y) !== hexAt(plain.img, x, y)) expect((x + 1 + y) % 2).toBe(0);
      }
    expect(diff).toBeGreaterThan(0);
    for (const c of colorsOf(dith.img)) expect(colorsOf(plain.img).has(c)).toBe(true);
  });

  it('takes forms from all visible layers when given them, shading only its own pixels', () => {
    // the fill on this layer, the outline on another
    const fill = picture(disc(10).map((r) => r.replace(/o/g, '.')));
    const seen = picture(disc(10));
    const shaped = shadeFromLight(fill, opts({ shape: seen }));
    const whole = shadeFromLight(seen, opts());
    for (let y = 0; y < fill.height; y++)
      for (let x = 0; x < fill.width; x++) {
        // nothing appears where the layer has no pixels
        if (hexAt(fill, x, y) === null) expect(hexAt(shaped.img, x, y)).toBe(null);
        else expect(hexAt(shaped.img, x, y), `${x},${y}`).toBe(hexAt(whole.img, x, y));
      }
    expect(shaped.changed).toBeGreaterThan(0);
  });

  it('shades an area cut out with its surroundings as it does in the whole picture', () => {
    // two balls side by side; the right one cut out with 32 pixels round it on the left, as a selection's padding is
    const left = disc(10);
    const rows = left.map((r, y) => r + disc(10, 'b')[y]);
    const img = picture(rows);
    const whole = shadeFromLight(img, opts());
    const w = img.width;
    const x0 = w / 2 - 20;
    const part = picture(rows.map((r) => r.slice(x0)));
    const cut = shadeFromLight(part, opts({ x: x0 }));
    for (let y = 0; y < img.height; y++) for (let x = w / 2; x < w; x++) expect(hexAt(cut.img, x - x0, y)).toBe(hexAt(whole.img, x, y));
  });

  it('leaves an empty picture alone', () => {
    const res = shadeFromLight(picture(['....', '....']), opts());
    expect(res.changed).toBe(0);
  });
});

describe('insideDistance with regions', () => {
  it('measures each region to its own edge', () => {
    // one row: region 0 is 5 pixels, region 1 is 3, with nothing round them
    const inside = new Uint8Array([0, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
    const regions = new Int32Array([-1, 0, 0, 0, 0, 0, 1, 1, 1, -1]);
    const d = insideDistance(inside, 10, 1, regions);
    expect([...d]).toEqual([0, 1, 2, 3, 2, 1, 1, 2, 1, 0]);
    // without regions, the run is one
    expect([...insideDistance(inside, 10, 1)]).toEqual([0, 1, 2, 3, 4, 4, 3, 2, 1, 0]);
  });
});

describe('the Shade from Light filter', () => {
  const def = FILTERS.find((f) => f.id === 'shade-light')!;

  it('is a Pixel Art filter that keeps palette colours crisp and is refused on masks', () => {
    expect(def.group).toBe('Pixel Art');
    expect(def.label).toBe('Shade from Light…');
    expect(def.crisp).toBe(true);
    expect(def.slow).toBe(true);
    expect(def.noMask).toMatch(/mask/);
    expect(def.output?.layerName).toBe('Shading');
    expect(def.hint).toMatch(/first pass/);
  });

  it('has a tooltip on every control, and the light control as in the Outline filter', () => {
    for (const c of def.controls!) expect(c.tip, c.key).toBeTruthy();
    const light = def.controls!.find((c) => c.key === 'light')!;
    const outlineLight = FILTERS.find((f) => f.id === 'outline')!.controls!.find((c) => c.key === 'light')!;
    expect({ ...light, show: undefined }).toEqual({ ...outlineLight, show: undefined });
    expect(def.defaults!().light).toBe(135);
  });

  it('hides the bevel and unity for flat forms, and the highlight size without a highlight', () => {
    const shown = (key: string, p: Record<string, any>) => {
      const c = def.controls!.find((x) => x.key === key)!;
      return c.show ? c.show({ ...def.defaults!(), ...p }, { mask: false }) : true;
    };
    expect(shown('bevel', {})).toBe(true);
    expect(shown('bevel', { form: 'flat' })).toBe(false);
    expect(shown('unity', { form: 'flat' })).toBe(false);
    expect(shown('spot', { highlight: 0 })).toBe(false);
  });
});
