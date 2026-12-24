import { describe, expect, it } from 'vitest';
import {
  anyEffect,
  applyOverlay,
  decorate,
  defaultEffects,
  distanceTo,
  effectReach,
  effectsFromJSON,
  glowFalloff,
  grow,
  outlineRing,
  renderEffects,
  shapeOf,
  type LayerEffects,
} from '../../src/core/effects';
import { effectsFromPsd, psdEffects } from '../../src/io/formats';
import { image, pixel, setPixel } from './helpers';

/** A 9×9 clear image with one red pixel in the middle. */
function dot() {
  const img = image(9, 9);
  setPixel(img, 4, 4, [255, 0, 0, 255]);
  return img;
}

function fx(patch: (f: LayerEffects) => void): LayerEffects {
  const f = defaultEffects();
  patch(f);
  return f;
}

const count = (m: Uint8Array) => m.reduce((s, v) => s + v, 0);

describe('growing shapes', () => {
  it('grows square to all 8 neighbours and round to 4 at 1 px', () => {
    const m = shapeOf(dot());
    expect(count(grow(m, 9, 9, 1, false))).toBe(9);
    expect(count(grow(m, 9, 9, 1, true))).toBe(5);
    // 2 px round: the diamond
    expect(count(grow(m, 9, 9, 2, true))).toBe(13);
    expect(count(grow(m, 9, 9, 2, false))).toBe(25);
  });

  it('counts beyond the image as filled when asked (for shrinking)', () => {
    const m = new Uint8Array(9);
    expect(count(grow(m, 3, 3, 1, false, 1))).toBe(8);
  });
});

describe('outline', () => {
  it('rings the outside of the shape, leaving its pixels alone', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.outline, { on: true, color: '#00ff00', width: 1, corners: 'round' })));
    expect(pixel(img, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 3, 4)).toEqual([0, 255, 0, 255]);
    expect(pixel(img, 4, 5)).toEqual([0, 255, 0, 255]);
    // round corners: no diagonal
    expect(pixel(img, 3, 3)[3]).toBe(0);
  });

  it('square corners take the diagonals too', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.outline, { on: true, width: 1, corners: 'square' })));
    expect(pixel(img, 3, 3)).toEqual([0, 0, 0, 255]);
  });

  it('inside paints the shape’s edge and keeps within it', () => {
    const img = image(5, 5, [255, 0, 0, 255]);
    decorate(img, fx((f) => Object.assign(f.outline, { on: true, position: 'inside', width: 1 })));
    expect(pixel(img, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(img, 2, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(img, 2, 2)).toEqual([255, 0, 0, 255]);
  });

  it('center splits the width across the edge', () => {
    const m = new Uint8Array(81);
    for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) m[y * 9 + x] = 1;
    const ring = outlineRing(m, 9, 9, { on: true, color: '#000000', position: 'center', width: 2, corners: 'square' });
    expect(ring[1 * 9 + 4]).toBe(1); // one outside
    expect(ring[2 * 9 + 4]).toBe(1); // one inside
    expect(ring[3 * 9 + 4]).toBe(0);
    expect(ring[0 * 9 + 4]).toBe(0);
  });
});

describe('drop shadow', () => {
  it('copies the shape in its color, moved by whole pixels, under the layer', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.shadow, { on: true, color: '#0000ff', opacity: 1, x: 2, y: 1, spread: 0 })));
    expect(pixel(img, 6, 5)).toEqual([0, 0, 255, 255]);
    expect(pixel(img, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it('spread grows it, and opacity fades it', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.shadow, { on: true, opacity: 0.5, x: 0, y: 3, spread: 1 })));
    expect(pixel(img, 3, 8)[3]).toBe(128);
    expect(pixel(img, 5, 6)[3]).toBe(128);
  });

  it('draws solid or clear in a hard (indexed) document', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.shadow, { on: true, opacity: 0.6, x: 1, y: 1 })), { hard: true });
    expect(pixel(img, 5, 5)[3]).toBe(255);
  });
});

describe('glow', () => {
  it('fades from full beside the shape to nothing past its size', () => {
    expect(glowFalloff(0, 4)).toBe(1);
    expect(glowFalloff(1, 4)).toBe(1);
    expect(glowFalloff(3, 4)).toBeGreaterThan(0);
    expect(glowFalloff(3, 4)).toBeLessThan(1);
    expect(glowFalloff(5, 4)).toBe(0);
  });

  it('measures distance in steps of 1 and √2', () => {
    const d = distanceTo(shapeOf(dot()), 9, 9, 8);
    expect(d[4 * 9 + 6]).toBe(2);
    expect(d[3 * 9 + 3]).toBeCloseTo(Math.SQRT2);
  });

  it('draws under the layer and softens outward; hard mode has no in-between alpha', () => {
    const img = dot();
    decorate(img, fx((f) => Object.assign(f.glow, { on: true, color: '#ffffff', opacity: 1, size: 3 })));
    expect(pixel(img, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 5, 4)[3]).toBe(255);
    const a = pixel(img, 7, 4)[3];
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    expect(pixel(img, 0, 0)[3]).toBe(0);
    const hard = dot();
    decorate(hard, fx((f) => Object.assign(f.glow, { on: true, opacity: 1, size: 3 })), { hard: true });
    for (let i = 3; i < hard.data.length; i += 4) expect([0, 255]).toContain(hard.data[i]);
  });
});

describe('color overlay', () => {
  it('colors the pixels and keeps their alpha', () => {
    const img = image(2, 1, [100, 100, 100, 128]);
    applyOverlay(img, { on: true, color: '#ff0000', opacity: 1, blend: 'normal' });
    expect(pixel(img, 0, 0)).toEqual([255, 0, 0, 128]);
  });

  it('blends Multiply, Screen and Overlay, at an opacity', () => {
    const m = image(1, 1, [128, 255, 0, 255]);
    applyOverlay(m, { on: true, color: '#808080', opacity: 1, blend: 'multiply' });
    expect(pixel(m, 0, 0)).toEqual([64, 128, 0, 255]);
    const s = image(1, 1, [0, 0, 0, 255]);
    applyOverlay(s, { on: true, color: '#ff0000', opacity: 0.5, blend: 'screen' });
    expect(pixel(s, 0, 0)).toEqual([128, 0, 0, 255]);
    const o = image(1, 1, [255, 0, 0, 255]);
    applyOverlay(o, { on: true, color: '#808080', opacity: 1, blend: 'overlay' });
    expect(pixel(o, 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('snaps blended colors through the document’s colors', () => {
    const img = image(1, 1, [200, 200, 200, 255]);
    applyOverlay(img, { on: true, color: '#ff0000', opacity: 0.5, blend: 'normal' }, { color: () => 0x123456, hard: true });
    expect(pixel(img, 0, 0)).toEqual([0x12, 0x34, 0x56, 255]);
  });
});

describe('stacking and settings', () => {
  it('stacks shadow, glow, layer, overlay, outline from the bottom up', () => {
    const img = dot();
    renderEffects(
      img,
      fx((f) => {
        Object.assign(f.shadow, { on: true, color: '#0000ff', opacity: 1, x: 1, y: 0 });
        Object.assign(f.overlay, { on: true, color: '#00ff00', opacity: 1 });
        Object.assign(f.outline, { on: true, color: '#ffffff', width: 1, corners: 'round' });
      }),
    );
    // the outline covers the shadow beside the pixel; the overlay colors the pixel itself
    expect(pixel(img, 5, 4)).toEqual([255, 255, 255, 255]);
    expect(pixel(img, 4, 4)).toEqual([0, 255, 0, 255]);
  });

  it('reaches as far as the farthest effect', () => {
    expect(effectReach(defaultEffects())).toBe(0);
    expect(effectReach(fx((f) => Object.assign(f.shadow, { on: true, x: -5, y: 2, spread: 2 })))).toBe(7);
    expect(effectReach(fx((f) => Object.assign(f.glow, { on: true, size: 9 })))).toBe(9);
  });

  it('reads settings from files with defaults and limits', () => {
    expect(effectsFromJSON(null)).toBeNull();
    expect(effectsFromJSON({ outline: { on: false } })).toBeNull();
    const f = effectsFromJSON({ outline: { on: true, width: 9, color: 'red', position: 'weird' }, glow: { on: true, size: 0.4 } })!;
    expect(anyEffect(f)).toBe(true);
    expect(f.outline).toMatchObject({ width: 4, color: '#000000', position: 'outside' });
    expect(f.glow.size).toBe(1);
    expect(f.shadow.on).toBe(false);
  });
});

describe('Photoshop layer styles', () => {
  it('write and read back the four effects, shadow offsets through angle and distance', () => {
    const f = fx((e) => {
      Object.assign(e.outline, { on: true, color: '#102030', position: 'inside', width: 3 });
      Object.assign(e.shadow, { on: true, opacity: 0.5, x: -4, y: 7, spread: 2 });
      Object.assign(e.glow, { on: true, size: 9 });
      Object.assign(e.overlay, { on: true, blend: 'screen', opacity: 0.25 });
    });
    const psd = psdEffects(f)!;
    expect(psd.stroke?.[0]).toMatchObject({ position: 'inside', size: { units: 'Pixels', value: 3 }, color: { r: 0x10, g: 0x20, b: 0x30 } });
    expect(psd.dropShadow?.[0].distance?.value).toBeCloseTo(Math.hypot(4, 7));
    const warnings = new Set<string>();
    expect(effectsFromPsd(psd, warnings)).toEqual(f);
    expect(warnings.size).toBe(0);
  });

  it('leaves out what is switched off, and styles it has no effect for', () => {
    expect(psdEffects(defaultEffects())).toBeUndefined();
    const warnings = new Set<string>();
    expect(effectsFromPsd({ innerGlow: { enabled: true } }, warnings)).toBeNull();
    expect([...warnings][0]).toMatch(/left out/);
    expect(effectsFromPsd({ dropShadow: [{ enabled: false }] }, new Set())).toBeNull();
  });
});
