// Bugs found in the 0.6.0 bug hunt over cel opacity, type outlines and shadows, and slice tools.
import { describe, expect, it } from 'vitest';
import { scaledTextFx } from '../../src/core/textfx';

describe('type layer effects through whole-image scaling', () => {
  it('scales a drop shadow the same whichever way it falls', () => {
    // Scale 50%: (1, 1) stayed (1, 1) but (-1, -1) became (0, 0), hidden under the letters
    expect(scaledTextFx({ shadow: true, shadowX: -1, shadowY: -1 }, 0.5)).toEqual({ shadowX: -1, shadowY: -1 });
    expect(scaledTextFx({ shadow: true, shadowX: 1, shadowY: -1 }, 0.5)).toEqual({ shadowX: 1, shadowY: -1 });
    expect(scaledTextFx({ shadow: true, shadowX: -3, shadowY: 3 }, 0.5)).toEqual({ shadowX: -2, shadowY: 2 });
  });

  it('keeps a shadow at least 1 px each way it falls, as it keeps an outline', () => {
    expect(scaledTextFx({ outline: 2, shadow: true, shadowX: 2, shadowY: 0 }, 0.25)).toEqual({ outline: 1, shadowX: 1, shadowY: 0 });
    expect(scaledTextFx({ shadow: true, shadowX: -16, shadowY: 16 }, 10)).toEqual({ shadowX: -64, shadowY: 64 });
  });
});
