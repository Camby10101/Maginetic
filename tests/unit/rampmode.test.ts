// The brush colour mode Ramp (core/brushlib.ts rampPixels): a brush's shades moved onto the foreground colour's ramp.
import { describe, expect, it } from 'vitest';
import { brushPaint, rampPixels } from '../../src/core/brushlib';
import { packRGB, parseHex, type RGB } from '../../src/core/color';
import { RampLookup, toOklab } from '../../src/core/ramp';

const rgb = (h: string) => parseHex(h)!;
/** A brush of one row: each entry a colour (or null for see-through) and an alpha. */
function brush(px: ([string, number] | null)[]) {
  const data = new Uint8ClampedArray(px.length * 4);
  px.forEach((p, i) => {
    if (!p) return;
    const c = rgb(p[0]);
    data.set([c.r, c.g, c.b, p[1]], i * 4);
  });
  return { width: px.length, height: 1, data };
}
const colorAt = (b: { data: Uint8ClampedArray }, i: number): RGB => ({ r: b.data[i * 4], g: b.data[i * 4 + 1], b: b.data[i * 4 + 2] });
const greens = ['#165a4c', '#239063', '#1ebc73', '#91db69', '#cddf6c'];
const ramps = new RampLookup([{ name: 'Greens', colors: greens }, { name: 'Reds', colors: ['#6e2727', '#b33831', '#e83b3b'] }]);

describe('brush colour mode Ramp', () => {
  // a grass brush: dark base, mid blades (most of it), light tips
  const grass = brush([['#1a3f3a', 255], ['#3c8a44', 255], ['#3c8a44', 255], ['#3c8a44', 255], ['#b4de65', 255], null]);

  it('paints the most-used colour in the foreground colour and the others beside it on its ramp', () => {
    const out = rampPixels(grass, rgb('#1ebc73'), ramps);
    expect(packRGB(colorAt(out, 0))).toBe(packRGB(rgb('#239063')));
    expect(packRGB(colorAt(out, 1))).toBe(packRGB(rgb('#1ebc73')));
    expect(packRGB(colorAt(out, 4))).toBe(packRGB(rgb('#91db69')));
  });

  it('stops at the ends of the ramp', () => {
    const out = rampPixels(grass, rgb('#e83b3b'), ramps);
    expect(packRGB(colorAt(out, 0))).toBe(packRGB(rgb('#b33831')));
    expect(packRGB(colorAt(out, 2))).toBe(packRGB(rgb('#e83b3b')));
    expect(packRGB(colorAt(out, 4)), 'no lighter red than the lightest').toBe(packRGB(rgb('#e83b3b')));
  });

  it('shades freely from a foreground colour in no ramp', () => {
    const fg = rgb('#4080c0');
    for (const lookup of [ramps, null]) {
      const out = rampPixels(grass, fg, lookup);
      expect(packRGB(colorAt(out, 1))).toBe(packRGB(fg));
      expect(toOklab(colorAt(out, 0))[0]).toBeLessThan(toOklab(fg)[0]);
      expect(toOklab(colorAt(out, 4))[0]).toBeGreaterThan(toOklab(fg)[0]);
    }
  });

  it('keeps transparency, and the shades of nearly the same lightness together', () => {
    const b = brush([['#3c8a44', 255], ['#3c8a44', 120], ['#3d8b45', 255], null]);
    const out = rampPixels(b, rgb('#239063'), ramps);
    expect([...out.data.slice(0, 4)]).toEqual([0x23, 0x90, 0x63, 255]);
    expect(out.data[7]).toBe(120);
    expect(packRGB(colorAt(out, 2)), 'a near twin of the base colour is the base colour').toBe(packRGB(rgb('#239063')));
    expect([...out.data.slice(12, 16)]).toEqual([0, 0, 0, 0]);
    expect(b.data[0], 'the brush itself is left as it was').toBe(0x3c);
  });

  it('is the mode brushPaint uses for "ramp"', () => {
    const fg = rgb('#1ebc73');
    expect([...brushPaint(grass, 'ramp', fg, ramps).data]).toEqual([...rampPixels(grass, fg, ramps).data]);
  });
});
