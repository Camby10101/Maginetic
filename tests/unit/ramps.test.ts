import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentRampLookup, currentRamps, darkToLight, fitRamps, newRampName, rampsArranged, rampsFor, resetRamps, saveRamp, setRamps, swatchChanged, swatchesAdded, swatchesReplaced, swatchRemoved } from '../../src/app/ramps';
import { settings } from '../../src/app/settings';
import { parseHex, rgbToHsv, type RGB } from '../../src/core/color';
import { paletteById, PRESET_PALETTES } from '../../src/core/palette';
import { DEFAULT_SHADE, detectRamps, RampLookup, rampName, shadeColor, toOklab, type Ramp } from '../../src/core/ramp';

const rgb = (hex: string): RGB => parseHex(hex)!;
const L = (hex: string) => toOklab(rgb(hex))[0];

describe('detectRamps', () => {
  it('finds the runs of a palette laid out in ramps, darkest first', () => {
    // Resurrect 64 lists its ramps one after another, some running light to dark
    const ramps = detectRamps(paletteById('resurrect64')!.colors);
    const has = (cols: string[]) => ramps.some((r) => r.colors.join() === cols.join());
    expect(has(['#6e2727', '#b33831', '#ea4f36', '#f57d4a'])).toBe(true);
    expect(has(['#0b5e65', '#0b8a8f', '#0eaf9b', '#30e1b9', '#8ff8e2'])).toBe(true);
    expect(has(['#694f62', '#7f708a', '#9babb2', '#c7dcd0', '#ffffff'])).toBe(true);
  });

  it('puts every colour in one ramp at most, each ramp dark to light', () => {
    for (const p of PRESET_PALETTES) {
      const ramps = detectRamps(p.colors);
      const all = ramps.flatMap((r) => r.colors);
      expect(new Set(all).size).toBe(all.length);
      for (const r of ramps) {
        expect(r.colors.length).toBeGreaterThanOrEqual(2);
        for (let i = 1; i < r.colors.length; i++) expect(L(r.colors[i])).toBeGreaterThan(L(r.colors[i - 1]));
      }
      // names tell the rows apart
      expect(new Set(ramps.map((r) => r.name)).size).toBe(ramps.length);
    }
  });

  it('turns a colour where two runs meet towards the run it suits', () => {
    // AAP-64: a blue-grey ramp falls to #422433, a wine colour that then rises with the wine ramp
    const ramps = detectRamps(paletteById('aap64')!.colors);
    const wine = ramps.find((r) => r.colors.includes('#5b3138'))!;
    expect(wine.colors[0]).toBe('#422433');
  });

  it('groups colours by hue when the palette is not laid out in ramps', () => {
    // a shuffled palette: two reds, three blues, greys and a lone green
    const pal = ['#3a7bd5', '#ffffff', '#a01818', '#1b2f6b', '#808080', '#000000', '#e85050', '#40c040', '#8fc0ff'];
    const ramps = detectRamps(pal);
    const by = (c: string) => ramps.find((r) => r.colors.includes(c));
    expect(by('#000000')!.colors).toEqual(['#000000', '#808080', '#ffffff']);
    expect(by('#1b2f6b')!.colors).toEqual(['#1b2f6b', '#3a7bd5', '#8fc0ff']);
    expect(by('#a01818')!.colors).toEqual(['#a01818', '#e85050']);
    expect(by('#40c040')).toBeUndefined();
  });

  it('takes RGB colours too, and ignores repeats', () => {
    const ramps = detectRamps([rgb('#000000'), rgb('#555555'), rgb('#555555'), rgb('#aaaaaa')]);
    expect(ramps).toEqual([{ name: 'Grays', colors: ['#000000', '#555555', '#aaaaaa'] }]);
  });

  it('names ramps by their colour', () => {
    expect(rampName(['#202020', '#808080'].map(rgb))).toBe('Grays');
    expect(rampName(['#401010', '#a02020', '#ff6060'].map(rgb))).toBe('Reds');
    expect(rampName(['#102050', '#2050c0', '#80b0ff'].map(rgb))).toBe('Blues');
    expect(rampName(['#3a2a1a', '#6b4a2a', '#8a6a4a'].map(rgb))).toBe('Browns');
  });
});

describe('RampLookup', () => {
  const ramps: Ramp[] = [
    { name: 'Reds', colors: ['#400000', '#800000', '#c00000'] },
    { name: 'Blues', colors: ['#000040', '#000080', '#c00000'] },
  ];
  const look = new RampLookup(ramps);

  it('finds a colour and its place', () => {
    expect(look.find(rgb('#800000'))).toEqual({ ramp: 0, index: 1 });
    expect(look.find(rgb('#000080'))).toEqual({ ramp: 1, index: 1 });
    expect(look.findPacked(0x000040)).toEqual({ ramp: 1, index: 0 });
    expect(look.find(rgb('#123456'))).toBeNull();
  });

  it('gives a colour shared by two ramps to the first', () => {
    expect(look.find(rgb('#c00000'))).toEqual({ ramp: 0, index: 2 });
  });

  it('steps along the ramp, stopping at the ends', () => {
    expect(look.step(rgb('#800000'), -1)).toEqual(rgb('#400000'));
    expect(look.step(rgb('#800000'), 1)).toEqual(rgb('#c00000'));
    expect(look.step(rgb('#400000'), -1)).toEqual(rgb('#400000'));
    expect(look.step(rgb('#400000'), 5)).toEqual(rgb('#c00000'));
    expect(look.step(rgb('#123456'), 1)).toBeNull();
    expect(look.size).toBe(2);
  });
});

describe('shadeColor', () => {
  it('darkens towards blue and lightens towards yellow', () => {
    const c = rgb('#40a040');
    const dark = shadeColor(c, -1);
    const light = shadeColor(c, 1);
    expect(rgbToHsv(dark).v).toBeLessThan(rgbToHsv(c).v);
    expect(rgbToHsv(dark).h).toBeGreaterThan(rgbToHsv(c).h);
    expect(rgbToHsv(light).v).toBeGreaterThan(rgbToHsv(c).v);
    expect(rgbToHsv(light).h).toBeLessThan(rgbToHsv(c).h);
  });

  it('moves by the amounts asked for', () => {
    const c = rgb('#40a040');
    const h0 = rgbToHsv(c).h;
    expect(Math.abs(rgbToHsv(shadeColor(c, -1, { hue: 0, value: 0.2 })).h - h0)).toBeLessThan(1.5);
    expect(rgbToHsv(shadeColor(c, -1, { hue: 20, value: 0.09 })).h - h0).toBeGreaterThan(rgbToHsv(shadeColor(c, -1, DEFAULT_SHADE)).h - h0);
    expect(rgbToHsv(shadeColor(c, -1, { hue: 8, value: 0.3 })).v).toBeLessThan(rgbToHsv(shadeColor(c, -1)).v);
  });
});

describe('the ramps of the Swatches palette', () => {
  // settings are saved a moment later through window.setTimeout: there is no window here, and nothing to save to
  beforeAll(() => vi.stubGlobal('window', { setTimeout: () => 0 }));
  beforeEach(() => {
    settings.ramps = {};
    settings.palette = 'custom';
    settings.swatches = ['#202020', '#606060', '#a0a0a0', '#401010', '#902020', '#e04040', '#20a020'];
  });

  it('are found automatically until arranged by hand', () => {
    expect(rampsArranged()).toBe(false);
    const r = currentRamps();
    expect(r.map((x) => x.colors)).toEqual([
      ['#202020', '#606060', '#a0a0a0'],
      ['#401010', '#902020', '#e04040'],
    ]);
    expect(currentRampLookup().find(rgb('#902020'))).toEqual({ ramp: 1, index: 1 });
  });

  it('keep an arrangement to the colours of the palette', () => {
    setRamps('custom', [{ name: 'Mine', colors: ['#e04040', '#123456', '#20a020'] }, { name: 'Empty', colors: ['#654321'] }]);
    expect(rampsArranged()).toBe(true);
    expect(currentRamps()).toEqual([{ name: 'Mine', colors: ['#e04040', '#20a020'] }]);
    resetRamps('custom');
    expect(rampsArranged()).toBe(false);
  });

  it('fit a colour into its first ramp only', () => {
    expect(fitRamps([{ name: 'A', colors: ['#202020', '#606060'] }, { name: 'B', colors: ['#606060', '#a0a0a0'] }], settings.swatches)).toEqual([
      { name: 'A', colors: ['#202020', '#606060'] },
      { name: 'B', colors: ['#a0a0a0'] },
    ]);
  });

  it('save a ramp from the Color Ramp dialog, taking its colours out of other ramps', () => {
    const name = saveRamp(['#e04040', '#a0a0a0', '#606060']);
    const r = rampsFor('custom', settings.swatches);
    // sorted by lightness: this red is darker than the light grey
    expect(r.find((x) => x.name === name)!.colors).toEqual(['#606060', '#e04040', '#a0a0a0']);
    expect(r.find((x) => x.colors.includes('#202020'))!.colors).toEqual(['#202020']);
    expect(r.find((x) => x.colors.includes('#401010'))!.colors).toEqual(['#401010', '#902020']);
  });

  it('take in ramps found among added colours once arranged', () => {
    setRamps('custom', [{ name: 'Grays', colors: ['#202020', '#606060'] }]);
    settings.swatches = [...settings.swatches, '#102060', '#3060c0', '#90b0f0'];
    swatchesAdded(['#102060', '#3060c0', '#90b0f0']);
    expect(currentRamps().map((r) => r.colors)).toEqual([['#202020', '#606060'], ['#102060', '#3060c0', '#90b0f0']]);
    // replacing My Swatches starts afresh
    swatchesReplaced();
    expect(rampsArranged()).toBe(false);
  });

  it('follow a swatch that changes colour or is deleted', () => {
    setRamps('custom', [{ name: 'Reds', colors: ['#401010', '#902020', '#e04040'] }]);
    settings.swatches = settings.swatches.map((c) => (c === '#902020' ? '#a03030' : c));
    swatchChanged('#902020', '#a03030');
    expect(currentRamps()[0].colors).toEqual(['#401010', '#a03030', '#e04040']);
    settings.swatches = settings.swatches.filter((c) => c !== '#401010');
    swatchRemoved('#401010');
    expect(settings.ramps.custom[0].colors).toEqual(['#a03030', '#e04040']);
  });

  it('name new ramps apart from the others', () => {
    const ramps: Ramp[] = [{ name: 'Reds', colors: [] }, { name: 'Reds 2', colors: [] }];
    expect(newRampName(['#401010', '#e04040'], ramps)).toBe('Reds 3');
    expect(newRampName(['#202020'], ramps)).toBe('Grays');
  });

  it('sort colours dark to light', () => {
    expect(darkToLight(['#ffffff', '#000000', '#808080', '#000000'])).toEqual(['#000000', '#808080', '#ffffff']);
  });

  it('come from the preset in use', () => {
    settings.palette = 'gameboy';
    expect(currentRamps()).toEqual([{ name: 'Limes', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] }]);
  });
});
