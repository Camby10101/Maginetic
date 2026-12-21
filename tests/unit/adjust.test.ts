import { describe, expect, it } from 'vitest';
import { ADJ_DEFS, ADJ_ORDER, autoLevels, composeLUT, curveLUT, getParam, histogram, levelsLUT, LEVELS_IDENTITY, newSpec, setParam } from '../../src/core/adjust';
import { image, setPixel } from './helpers';

const identity = () => Float32Array.from({ length: 256 }, (_, i) => i / 255);

describe('curves', () => {
  it('a straight line is the identity', () => {
    const t = curveLUT([[0, 0], [255, 255]]);
    for (let i = 0; i < 256; i++) expect(t[i]).toBeCloseTo(i / 255, 5);
  });

  it('passes through its points and stays monotone', () => {
    const t = curveLUT([[0, 0], [64, 40], [192, 230], [255, 255]]);
    expect(t[64] * 255).toBeCloseTo(40, 3);
    expect(t[192] * 255).toBeCloseTo(230, 3);
    for (let i = 1; i < 256; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1]);
  });

  it('holds flat outside the end points', () => {
    const t = curveLUT([[50, 20], [200, 240]]);
    expect(t[0] * 255).toBeCloseTo(20, 3);
    expect(t[255] * 255).toBeCloseTo(240, 3);
  });
});

describe('levels', () => {
  it('identity leaves values alone', () => {
    const t = levelsLUT(LEVELS_IDENTITY);
    for (let i = 0; i < 256; i++) expect(t[i]).toBeCloseTo(i / 255, 5);
  });

  it('clips input and maps output range', () => {
    const t = levelsLUT([50, 1, 200, 10, 240]);
    expect(t[0] * 255).toBeCloseTo(10, 3);
    expect(t[50] * 255).toBeCloseTo(10, 3);
    expect(t[125] * 255).toBeCloseTo(125, 3);
    expect(t[200] * 255).toBeCloseTo(240, 3);
    expect(t[255] * 255).toBeCloseTo(240, 3);
  });

  it('gamma brightens the midtones', () => {
    expect(levelsLUT([0, 2, 255, 0, 255])[128]).toBeCloseTo(Math.sqrt(128 / 255), 5);
  });

  it('composes tables', () => {
    const b = levelsLUT([0, 1.6, 255, 0, 255]);
    const ab = composeLUT(identity(), b);
    for (let i = 0; i < 256; i++) expect(ab[i]).toBeCloseTo(b[i], 5);
  });
});

describe('histogram and auto levels', () => {
  it('counts opaque pixels per channel', () => {
    const img = image(4, 1, [10, 20, 30, 255]);
    setPixel(img, 3, 0, [0, 0, 0, 0]);
    const h = histogram(img);
    expect(h.count).toBe(3);
    expect(h.r[10]).toBe(3);
    expect(h.g[20]).toBe(3);
    expect(h.b[30]).toBe(3);
  });

  it('stretches a low-contrast image', () => {
    const img = image(64, 1);
    for (let x = 0; x < 64; x++) setPixel(img, x, 0, [100 + x, 100 + x, 100 + x, 255]);
    const p = autoLevels(img, false);
    expect(p.rgb[0]).toBeGreaterThanOrEqual(100);
    expect(p.rgb[2]).toBeLessThanOrEqual(163);
  });
});

describe('adjustment definitions', () => {
  it('every adjustment has defaults and controls that point at real params', () => {
    for (const type of ADJ_ORDER) {
      const def = ADJ_DEFS[type];
      expect(def, type).toBeTruthy();
      const spec = newSpec(type);
      expect(spec.type).toBe(type);
      for (const c of (def as { controls?: { key?: string }[] }).controls ?? []) {
        if (c.key) expect(getParam(spec.params, c.key), `${type}.${c.key}`).not.toBeUndefined();
      }
    }
  });

  it('reads and writes dotted params', () => {
    const p: Record<string, any> = { midtones: [0, 0, 0] };
    setParam(p, 'midtones.1', 25);
    expect(getParam(p, 'midtones.1')).toBe(25);
  });
});
