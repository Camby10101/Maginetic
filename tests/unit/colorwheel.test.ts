import { describe, expect, it } from 'vitest';
import { hsvToRgb, toHex, type HSV, type RGB } from '../../src/core/color';
import {
  colorAt,
  HARMONIES,
  harmonyColors,
  harmonyRGB,
  hueToRyb,
  normalAt,
  normalFacing,
  normalPoint,
  packNormal,
  pixelPoint,
  rybToHue,
  unpackNormal,
  wheelAngle,
  wheelColor,
  wheelPixels,
  wheelPoint,
  wheelPointAt,
  type HueWheel,
  type WheelPoint,
} from '../../src/core/colorwheel';
import { normalMap } from '../../src/core/normalmap';

const hex = (c: HSV) => toHex(hsvToRgb(c));
/** The difference between two hues, 0–180. */
const hueGap = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const at = (x: number, y: number): WheelPoint => ({ x, y });
const MODELS: HueWheel[] = ['rgb', 'ryb'];

describe('the RYB wheel', () => {
  it('puts the painter\'s primaries a third of the wheel apart', () => {
    expect(rybToHue(0)).toBe(0); // red
    expect(rybToHue(60)).toBe(30); // orange
    expect(rybToHue(120)).toBe(60); // yellow
    expect(rybToHue(180)).toBe(120); // green
    expect(rybToHue(240)).toBe(240); // blue
    expect(rybToHue(300)).toBe(300); // purple
    expect(rybToHue(360)).toBe(0);
    expect(rybToHue(-60)).toBe(300);
  });

  it('maps hues both ways', () => {
    for (let h = 0; h < 360; h += 0.5) {
      expect(hueGap(rybToHue(hueToRyb(h)), h)).toBeLessThan(1e-9);
      expect(hueGap(hueToRyb(rybToHue(h)), h)).toBeLessThan(1e-9);
    }
    // and without jumps where the pieces meet
    for (const h of [60, 120, 240]) expect(hueGap(hueToRyb(h - 1e-7), hueToRyb(h))).toBeLessThan(1e-5);
    for (const a of [120, 180, 240]) expect(hueGap(rybToHue(a - 1e-7), rybToHue(a))).toBeLessThan(1e-5);
  });
});

describe('wheel positions and colours', () => {
  it('lays the RGB wheel out as Aseprite: green at the top, the hue counter-clockwise', () => {
    const full = (x: number, y: number) => hex(wheelColor('rgb', at(x, y), 1));
    expect(full(0, -1)).toBe('#00ff00');
    expect(full(1, 0)).toBe('#ff8000'); // 30°
    expect(full(0, 1)).toBe('#ff00ff'); // 300°
    expect(full(-1, 0)).toBe('#0080ff'); // 210°
    expect(wheelAngle(at(0, -1))).toBeCloseTo(120, 9);
    // red sits at four o'clock
    const red = wheelPoint('rgb', { h: 0, s: 1, v: 1 });
    expect(red.x).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    expect(red.y).toBeCloseTo(0.5, 9);
  });

  it('lays the RYB wheel out with yellow at the top and the painter\'s complements opposite', () => {
    const full = (p: WheelPoint) => hex(wheelColor('ryb', p, 1));
    expect(full(at(0, -1))).toBe('#ffff00');
    // red at four o'clock, as on the RGB wheel; green opposite it; blue at eight o'clock, orange opposite it
    const red = wheelPoint('ryb', { h: 0, s: 1, v: 1 });
    expect(red.x).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    expect(red.y).toBeCloseTo(0.5, 9);
    expect(full(at(-red.x, -red.y))).toBe('#00ff00');
    expect(full(wheelPointAt(240, 1))).toBe('#0000ff');
    expect(full(wheelPointAt(60, 1))).toBe('#ff8000');
  });

  it('grows the saturation from the middle to the rim, and keeps the value', () => {
    for (const model of MODELS) {
      expect(wheelColor(model, at(0, 0), 0.7)).toMatchObject({ s: 0, v: 0.7 });
      expect(wheelColor(model, at(0.003, -0.004), 1).s).toBe(0);
      expect(wheelColor(model, at(0.3, -0.4), 1).s).toBeCloseTo(0.5, 9);
      // past the rim counts as on it (a drag that leaves the wheel)
      expect(wheelColor(model, at(3, 4), 1).s).toBe(1);
      expect(hex(wheelColor(model, at(0, 0), 1))).toBe('#ffffff');
    }
  });

  it('finds every colour where the wheel shows it', () => {
    for (const model of MODELS)
      for (let h = 0; h < 360; h += 7.5)
        for (let s = 0.1; s <= 1; s += 0.15) {
          const c = { h, s, v: 0.8 };
          const back = wheelColor(model, wheelPoint(model, c), c.v);
          expect(hueGap(back.h, h)).toBeLessThan(1e-6);
          expect(back.s).toBeCloseTo(s, 9);
          expect(back.v).toBe(0.8);
        }
  });

  it('snaps a discrete wheel to 12 hues and 6 rings, each picked in the middle of its cell', () => {
    // 44° from the right is nearest 30° on the screen, so the hue is 60° (orange-yellow), and 0.55 out is the 4th ring
    const p = wheelPointAt(44 + 30, 0.55);
    expect(wheelColor('rgb', p, 1, true)).toEqual({ h: 60, s: 0.6, v: 1 });
    expect(wheelColor('rgb', at(0.1, 0), 1, true).s).toBe(0);
    expect(wheelColor('rgb', at(0.95, 0), 1, true).s).toBe(1);
    // the colour picked is drawn where it was picked: in the same cell
    for (const model of MODELS)
      for (let i = 0; i < 200; i++) {
        const q = wheelPointAt(i * 37.3, ((i * 0.618) % 1) * 1.1);
        const c = wheelColor(model, q, 1, true);
        // (greys in the middle ring have no hue to compare)
        expect(hex(wheelColor(model, wheelPoint(model, c), 1, true))).toBe(hex(c));
      }
  });
});

describe('harmonies', () => {
  const base = { h: 0, s: 1, v: 1 };
  const hexes = (model: HueWheel, id: Parameters<typeof harmonyColors>[2], b: HSV = base) => harmonyColors(model, b, id).map(hex);

  it('turn around the wheel as Aseprite\'s do', () => {
    const turns = Object.fromEntries(HARMONIES.map((x) => [x.id, x.turns]));
    expect(turns).toEqual({
      none: [0],
      complementary: [0, 180],
      monochromatic: [0, 0],
      analogous: [0, 30, -30],
      split: [0, 150, 210],
      triadic: [0, 120, 240],
      tetradic: [0, 120, 180, 300],
      square: [0, 90, 180, 270],
    });
  });

  it('give the base first, then its harmony colours', () => {
    expect(hexes('rgb', 'complementary')).toEqual(['#ff0000', '#00ffff']);
    expect(hexes('rgb', 'triadic')).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    expect(hexes('rgb', 'analogous')).toEqual(['#ff0000', '#ff8000', '#ff0080']);
    expect(hexes('rgb', 'split')).toEqual(['#ff0000', '#00ff80', '#0080ff']);
    expect(hexes('rgb', 'square')).toEqual(['#ff0000', '#80ff00', '#00ffff', '#8000ff']);
    expect(hexes('rgb', 'tetradic')).toEqual(['#ff0000', '#00ff00', '#00ffff', '#ff00ff']);
    expect(hexes('rgb', 'none')).toEqual(['#ff0000']);
  });

  it('turn on the RYB wheel itself, so complements are the painter\'s', () => {
    expect(hexes('ryb', 'complementary')).toEqual(['#ff0000', '#00ff00']);
    expect(hexes('ryb', 'complementary', { h: 240, s: 1, v: 1 })).toEqual(['#0000ff', '#ff8000']);
    expect(hexes('ryb', 'triadic')).toEqual(['#ff0000', '#ffff00', '#0000ff']);
  });

  it('keep the value, and Monochromatic halves the saturation', () => {
    const b = { h: 200, s: 0.8, v: 0.6 };
    const mono = harmonyColors('rgb', b, 'monochromatic');
    expect(mono).toEqual([b, { h: 200, s: 0.4, v: 0.6 }]);
    for (const x of HARMONIES) for (const c of harmonyColors('ryb', b, x.id)) expect(c.v).toBe(0.6);
    // each colour sits on the wheel where its turn puts it
    for (const model of MODELS)
      harmonyColors(model, b, 'tetradic').forEach((c, i) => {
        const p = wheelPoint(model, c);
        expect(hueGap(wheelAngle(p), wheelAngle(wheelPoint(model, b)) + HARMONIES[6].turns[i])).toBeLessThan(1e-6);
      });
  });

  it('list each colour once as RGB', () => {
    expect(harmonyRGB('rgb', { h: 0, s: 0, v: 0.5 }, 'square')).toEqual([{ r: 128, g: 128, b: 128 }]);
    expect(harmonyRGB('rgb', base, 'triadic').map(toHex)).toEqual(['#ff0000', '#00ff00', '#0000ff']);
  });
});

describe('the normal map wheel', () => {
  it('faces straight out in the middle and lies flat at the rim', () => {
    expect(normalAt(at(0, 0))).toEqual({ r: 128, g: 128, b: 255 });
    // a click a hair off the middle is still the flat normal
    expect(normalAt(at(-0.01, 0.005))).toEqual({ r: 128, g: 128, b: 255 });
    expect(normalAt(at(1, 0))).toEqual({ r: 255, g: 128, b: 128 });
    expect(normalAt(at(-1, 0))).toEqual({ r: 0, g: 128, b: 128 });
    expect(normalAt(at(0, -1))).toEqual({ r: 128, g: 255, b: 128 });
    expect(normalAt(at(0, 1))).toEqual({ r: 128, g: 0, b: 128 });
    // past the rim counts as on it
    expect(normalAt(at(5, 0))).toEqual({ r: 255, g: 128, b: 128 });
    // half way out to the right: tilted 30° to the right
    expect(normalAt(at(0.5, 0))).toEqual({ r: packNormal(0.5), g: 128, b: packNormal(Math.sqrt(0.75)) });
  });

  it('puts green down with flipY (DirectX, Unreal)', () => {
    expect(normalAt(at(0, -1), true)).toEqual({ r: 128, g: 0, b: 128 });
    expect(normalAt(at(0, 1), true)).toEqual({ r: 128, g: 255, b: 128 });
    expect(normalAt(at(0, 0), true)).toEqual({ r: 128, g: 128, b: 255 });
  });

  it('packs as normalMap() does', () => {
    expect(packNormal(0)).toBe(128);
    expect(packNormal(1)).toBe(255);
    expect(packNormal(-1)).toBe(0);
    for (let b = 0; b < 256; b++) expect(packNormal(unpackNormal(b))).toBe(b);
  });

  it('finds where a colour of the wheel was picked, with or without flipY', () => {
    for (const flipY of [false, true])
      for (let y = -1; y <= 1; y += 0.125)
        for (let x = -1; x <= 1; x += 0.125) {
          if (Math.hypot(x, y) > 1 || Math.hypot(x, y) < 0.05) continue;
          const p = normalPoint(normalAt(at(x, y), flipY), flipY);
          expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(0.02);
        }
    // a colour facing away from the viewer goes to the rim
    const away = normalPoint({ r: 255, g: 128, b: 40 });
    expect(away.x).toBeCloseTo(1, 1);
    expect(Math.hypot(away.x, away.y)).toBeCloseTo(1, 9);
  });

  it('tells which way a colour faces', () => {
    const right = normalFacing(normalAt(at(1, 0)));
    expect(right.angle).toBeLessThan(0.5);
    expect(right.tilt).toBeCloseTo(90, 0);
    const up = normalFacing(normalAt(at(0, -1)));
    expect(up.angle).toBeCloseTo(90, 0);
    expect(normalFacing(normalAt(at(0, -1), true), true).angle).toBeCloseTo(90, 0);
    expect(normalFacing({ r: 128, g: 128, b: 255 }).tilt).toBeLessThan(0.5);
    const lowerLeft = normalFacing(normalAt(wheelPointAt(225 + 30, Math.sin(Math.PI / 6))));
    expect(lowerLeft.angle).toBeCloseTo(225, 0);
    expect(lowerLeft.tilt).toBeCloseTo(30, 0);
  });

  it('snaps a discrete wheel to 12 directions and 6 rings, each picked in the middle of its cell', () => {
    expect(normalAt(at(0.1, 0.05), false, true)).toEqual({ r: 128, g: 128, b: 255 });
    expect(normalAt(at(0.95, 0.1), false, true)).toEqual({ r: 255, g: 128, b: 128 });
    for (let i = 0; i < 200; i++) {
      const q = wheelPointAt(i * 37.3, ((i * 0.618) % 1) * 1.1);
      const c = normalAt(q, false, true);
      expect(normalAt(normalPoint(c), false, true)).toEqual(c);
    }
  });

  it('agrees with the normal maps Maginetic makes, so painted normals match them', () => {
    // a 10 × 10 square in the middle of a clear 16 × 16 picture: normalMap() bevels its edges, so they face out of it
    const w = 16;
    const data = new Uint8ClampedArray(w * w * 4);
    for (let y = 3; y <= 12; y++) for (let x = 3; x <= 12; x++) data.set([200, 120, 80, 255], (y * w + x) * 4);
    for (const flipY of [false, true]) {
      const n = normalMap({ width: w, height: w, data }, { bevel: 3, strength: 6, flipY });
      const px = (x: number, y: number): RGB => {
        const i = (y * w + x) * 4;
        return { r: n.data[i], g: n.data[i + 1], b: n.data[i + 2] };
      };
      const left = normalPoint(px(3, 8), flipY);
      const top = normalPoint(px(8, 3), flipY);
      const right = normalPoint(px(12, 8), flipY);
      expect(left.x).toBeLessThan(-0.3);
      expect(Math.abs(left.y)).toBeLessThan(0.1);
      expect(top.y).toBeLessThan(-0.3);
      expect(right.x).toBeGreaterThan(0.3);
      expect(normalPoint(px(8, 8), flipY)).toEqual({ x: expect.closeTo(0, 2), y: expect.closeTo(0, 2) });
      // the wheel paints back the very colours the generator made (to within a step of rounding)
      for (const [x, y] of [[3, 8], [8, 3], [12, 8], [8, 12], [4, 4], [8, 8]]) {
        const c = px(x, y);
        const again = normalAt(normalPoint(c, flipY), flipY);
        expect(Math.max(Math.abs(again.r - c.r), Math.abs(again.g - c.g), Math.abs(again.b - c.b))).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('drawing a wheel', () => {
  it('colours each pixel as a click on it picks, inside the circle only', () => {
    const size = 33;
    for (const look of [
      { model: 'rgb' as const, value: 1, discrete: false, flipY: false },
      { model: 'ryb' as const, value: 0.5, discrete: true, flipY: false },
      { model: 'normal' as const, value: 1, discrete: false, flipY: true },
    ]) {
      const px = wheelPixels(size, look);
      for (const [x, y] of [[16, 16], [16, 0], [0, 16], [32, 16], [10, 25], [16, 30]]) {
        const i = (y * size + x) * 4;
        const c = colorAt(look, pixelPoint(x, y, size));
        expect([px[i], px[i + 1], px[i + 2], px[i + 3]]).toEqual([c.r, c.g, c.b, 255]);
      }
      // the corners are outside the circle
      for (const [x, y] of [[0, 0], [32, 0], [0, 32], [32, 32]]) expect(px[(y * size + x) * 4 + 3]).toBe(0);
    }
    const rgb = wheelPixels(size, { model: 'rgb', value: 1, discrete: false, flipY: false });
    expect([...rgb.slice((16 * size + 16) * 4, (16 * size + 16) * 4 + 3)]).toEqual([255, 255, 255]);
    const top = (0 * size + 16) * 4;
    expect(rgb[top]).toBeLessThan(10);
    expect(rgb[top + 1]).toBe(255);
    const normal = wheelPixels(size, { model: 'normal', value: 1, discrete: false, flipY: false });
    expect([...normal.slice((16 * size + 16) * 4, (16 * size + 16) * 4 + 3)]).toEqual([128, 128, 255]);
  });
});
