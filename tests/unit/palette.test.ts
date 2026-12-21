import { describe, expect, it } from 'vitest';
import { colorDistance, countColors, extractColors, Matcher, medianCut, parsePaletteFile, PRESET_PALETTES, quantize, toGPL, toRGBs } from '../../src/core/palette';
import { image, pixel, setPixel } from './helpers';

const BW = [{ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }];

function gradient(w: number, h: number) {
  const img = image(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(img, x, y, [Math.round((x / (w - 1)) * 255), 128, 64, 255]);
  return img;
}

function onlyPalette(img: ImageData, pal: { r: number; g: number; b: number }[]) {
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 0) continue;
    if (!pal.some((c) => c.r === img.data[i] && c.g === img.data[i + 1] && c.b === img.data[i + 2])) return false;
  }
  return true;
}

describe('palette matching', () => {
  it('measures distance and finds the nearest colour', () => {
    expect(colorDistance(10, 20, 30, 10, 20, 30)).toBe(0);
    const m = new Matcher(BW);
    expect(m.nearest(30, 30, 30)).toBe(0);
    expect(m.nearest(220, 230, 240)).toBe(1);
    expect(m.nearest(-5, 999, 300)).toBe(1);
  });

  it('ships valid preset palettes', () => {
    const ids = new Set<string>();
    for (const p of PRESET_PALETTES) {
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(toRGBs(p.colors).length).toBe(p.colors.length);
      expect(p.colors.length).toBeGreaterThan(1);
    }
  });
});

describe('quantize', () => {
  for (const dither of ['none', 'ordered', 'floyd'] as const) {
    it(`uses only palette colours (${dither})`, () => {
      const img = gradient(32, 8);
      quantize(img, BW, { dither });
      expect(onlyPalette(img, BW)).toBe(true);
      expect(countColors(img)).toBe(2);
    });
  }

  it('thresholds alpha', () => {
    const img = image(2, 1);
    setPixel(img, 0, 0, [200, 200, 200, 100]);
    setPixel(img, 1, 0, [200, 200, 200, 200]);
    quantize(img, BW, { dither: 'none', alphaThreshold: 128 });
    expect(pixel(img, 0, 0)[3]).toBe(0);
    expect(pixel(img, 1, 0)).toEqual([255, 255, 255, 255]);
  });

  it('dithers a mid grey into a mix of both colours', () => {
    const img = image(8, 8, [128, 128, 128, 255]);
    quantize(img, BW, { dither: 'ordered', strength: 1 });
    const whites = img.data.filter((v, i) => i % 4 === 0 && v === 255).length;
    expect(whites).toBeGreaterThan(16);
    expect(whites).toBeLessThan(48);
  });
});

describe('palette extraction', () => {
  it('median cut finds the colours of a two-colour image', () => {
    const img = image(4, 4, [255, 0, 0, 255]);
    for (let x = 0; x < 4; x++) setPixel(img, x, 0, [0, 0, 255, 255]);
    const pal = medianCut(img, 4);
    expect(pal.length).toBeLessThanOrEqual(4);
    expect(pal).toContainEqual({ r: 255, g: 0, b: 0 });
    expect(pal).toContainEqual({ r: 0, g: 0, b: 255 });
  });

  it('lists colours by frequency and skips transparent pixels', () => {
    const img = image(3, 1, [255, 0, 0, 255]);
    setPixel(img, 2, 0, [0, 255, 0, 255]);
    const clear = image(1, 1);
    expect(extractColors(img)).toEqual(['#ff0000', '#00ff00']);
    expect(countColors(clear)).toBe(0);
  });
});

describe('palette files', () => {
  it('round-trips GIMP palettes', () => {
    const colors = ['#ffb23f', '#000000', '#5aa9ff'];
    const parsed = parsePaletteFile(toGPL('Studio', colors));
    expect(parsed).toEqual({ name: 'Studio', colors });
  });

  it('reads hex lists and Paint.NET files', () => {
    expect(parsePaletteFile('; comment\nff0000\n#00ff00, 0000ff\n').colors).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    expect(parsePaletteFile('FFFF0000\nFF00FF00').colors).toEqual(['#ff0000', '#00ff00']);
  });
});
