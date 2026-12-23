// Bugs found in the 0.7.0 colour ramps bug hunt, kept from coming back.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentRamps, replaceSwatch, setRamps } from '../../src/app/ramps';
import { settings } from '../../src/app/settings';
import { parseHex, type RGB } from '../../src/core/color';
import type { Doc } from '../../src/core/doc';
import { RampLookup } from '../../src/core/ramp';
import { image, setPixel } from './helpers';

const rgb = (hex: string): RGB => parseHex(hex)!;
const INDIGOS = ['#323353', '#484a77', '#4d65b4', '#4d9be6', '#8fd3ff'];

// the painting tools load UI modules that listen on the window when they load; settings save through window.setTimeout
let paint: typeof import('../../src/tools/paint');
beforeAll(async () => {
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, setTimeout: () => 0 });
  paint = await import('../../src/tools/paint');
});
afterAll(() => vi.unstubAllGlobals());

describe('ramp colours of half see-through pixels', () => {
  const ramps = new RampLookup([{ name: 'Indigos', colors: INDIGOS }]);

  it('are found though the canvas gives their colour back rounded', () => {
    // #4d65b4 at alpha 128 comes back from a canvas as #4e66b3
    expect(ramps.find(rgb('#4e66b3'))).toBeNull();
    expect(ramps.findFaint(rgb('#4e66b3'), 128)).toEqual({ ramp: 0, index: 2 });
    // the fainter the pixel, the further its colour may be off
    expect(ramps.findFaint(rgb('#5168b0'), 128)).toBeNull();
    expect(ramps.findFaint(rgb('#5168b0'), 24)).toEqual({ ramp: 0, index: 2 });
  });

  it('are only found exactly when the pixel is opaque', () => {
    expect(ramps.findFaint(rgb('#4e66b3'), 255)).toBeNull();
    expect(ramps.findFaint(rgb('#4d65b4'), 255)).toEqual({ ramp: 0, index: 2 });
  });

  it('take the nearest ramp colour', () => {
    const close = new RampLookup([{ name: 'Grays', colors: ['#101010', '#131313', '#808080'] }]);
    expect(close.findFaint(rgb('#121212'), 40)).toEqual({ ramp: 0, index: 1 });
  });

  it('step along their ramp with the shading inks', () => {
    const styles = new Map<string, string>();
    const ctx = {
      fillStyle: '',
      fillRect(x: number, y: number) {
        styles.set(`${x},${y}`, this.fillStyle);
      },
    };
    const src = image(4, 1);
    setPixel(src, 0, 0, [0x4e, 0x66, 0xb3, 128]);
    // the dark end, faint: it stays as it is
    setPixel(src, 1, 0, [0x33, 0x34, 0x52, 128]);
    const p = new paint.PixelPlotter(
      ctx as unknown as CanvasRenderingContext2D,
      { size: 1, shape: 'square', pixelPerfect: false, ink: 'darken', shadeRamps: ramps },
      '#000000',
      { width: 4, height: 1 } as Doc,
      () => {},
      { data: src, x: 0, y: 0 },
    );
    p.point(0, 0);
    p.point(1, 0);
    expect(styles.get('0,0')).toBe('#484a77');
    expect(styles.has('1,0')).toBe(false);
  });
});

describe('Replace with Foreground in My Swatches', () => {
  beforeEach(() => {
    settings.ramps = {};
    settings.palette = 'custom';
    settings.swatches = ['#202020', '#606060', '#a0a0a0', '#401010', '#902020', '#e04040'];
  });

  it('keeps each colour once: one already there moves to the replaced place', () => {
    replaceSwatch(1, '#E04040');
    expect(settings.swatches).toEqual(['#202020', '#e04040', '#a0a0a0', '#401010', '#902020']);
    // from before the place, too
    replaceSwatch(4, '#202020');
    expect(settings.swatches).toEqual(['#e04040', '#a0a0a0', '#401010', '#202020']);
  });

  it('puts the colour in the replaced one\'s place in its ramp', () => {
    setRamps('custom', [
      { name: 'Grays', colors: ['#202020', '#606060', '#a0a0a0'] },
      { name: 'Reds', colors: ['#401010', '#902020', '#e04040'] },
    ]);
    replaceSwatch(1, '#e04040');
    expect(currentRamps().map((r) => r.colors)).toEqual([
      ['#202020', '#e04040', '#a0a0a0'],
      ['#401010', '#902020'],
    ]);
  });

  it('replaces with a new colour as before', () => {
    replaceSwatch(2, '#123456');
    expect(settings.swatches).toEqual(['#202020', '#606060', '#123456', '#401010', '#902020', '#e04040']);
  });
});
