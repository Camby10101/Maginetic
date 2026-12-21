import { describe, expect, it } from 'vitest';
import { clamp255, hsvToRgb, mix, packRGB, parseHex, rgbToHsl, rgbToHsv, toHex, unpackRGB } from '../../src/core/color';

describe('hex colours', () => {
  it('parses short and long forms', () => {
    expect(parseHex('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHex('FFB23F')).toEqual({ r: 255, g: 178, b: 63 });
    expect(parseHex(' #0a0B0c ')).toEqual({ r: 10, g: 11, b: 12 });
  });

  it('rejects junk', () => {
    expect(parseHex('#ggg')).toBeNull();
    expect(parseHex('12345')).toBeNull();
    expect(parseHex('')).toBeNull();
  });

  it('formats with clamping', () => {
    expect(toHex({ r: 255, g: 178, b: 63 })).toBe('#ffb23f');
    expect(toHex({ r: 300, g: -4, b: 12.6 })).toBe('#ff000d');
    expect(clamp255(127.5)).toBe(128);
  });
});

describe('colour spaces', () => {
  it('round-trips RGB through HSV', () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          expect(hsvToRgb(rgbToHsv({ r, g, b }))).toEqual({ r, g, b });
        }
  });

  it('knows the primaries', () => {
    expect(rgbToHsv({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv({ r: 0, g: 255, b: 0 }).h).toBe(120);
    expect(rgbToHsv({ r: 0, g: 0, b: 255 }).h).toBe(240);
    const hsl = rgbToHsl({ r: 128, g: 128, b: 128 });
    expect(hsl.s).toBe(0);
    expect(hsl.l).toBeCloseTo(128 / 255, 5);
  });

  it('mixes and packs', () => {
    expect(mix({ r: 0, g: 0, b: 0 }, { r: 255, g: 100, b: 50 }, 0.5)).toEqual({ r: 128, g: 50, b: 25 });
    expect(unpackRGB(packRGB({ r: 1, g: 2, b: 3 }))).toEqual({ r: 1, g: 2, b: 3 });
  });
});
