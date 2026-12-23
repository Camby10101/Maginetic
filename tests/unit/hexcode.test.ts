import { describe, expect, it } from 'vitest';
import { hexCode, hexMatches, parseHexCodes } from '../../src/core/hexcode';

describe('hex codes', () => {
  it('writes #rrggbb, or #rrggbbaa when the colour is not opaque', () => {
    expect(hexCode({ r: 26, g: 43, b: 60 })).toBe('#1a2b3c');
    expect(hexCode({ r: 255, g: 0, b: 7, a: 255 })).toBe('#ff0007');
    expect(hexCode({ r: 255, g: 0, b: 7, a: 128 })).toBe('#ff000780');
    expect(hexCode({ r: 0, g: 0, b: 0, a: 0 })).toBe('#00000000');
    expect(hexCode({ r: 300, g: -4, b: 12.6 })).toBe('#ff000d');
  });

  it('reads one or more codes', () => {
    expect(parseHexCodes('#1A2B3C')).toEqual([{ r: 26, g: 43, b: 60, a: 255 }]);
    expect(parseHexCodes('  1a2b3c\n')).toEqual([{ r: 26, g: 43, b: 60, a: 255 }]);
    expect(parseHexCodes('#f80')).toEqual([{ r: 255, g: 136, b: 0, a: 255 }]);
    expect(parseHexCodes('#ff000780')).toEqual([{ r: 255, g: 0, b: 7, a: 128 }]);
    expect(parseHexCodes('#000000, #ffffff;\n#f00 00ff00')).toEqual([
      { r: 0, g: 0, b: 0, a: 255 },
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 0, g: 255, b: 0, a: 255 },
    ]);
  });

  it('reads nothing from text that is not only hex codes', () => {
    for (const t of ['', '   ', 'red', '#12345', '#1234567', '#ggg', 'rgb(1,2,3)', '#1a2b3c and more', '0x1a2b3c', '123', 'add', '#1a2b3c#ffffff'])
      expect(parseHexCodes(t), t).toBeNull();
  });

  it('filters swatches by their code', () => {
    expect(hexMatches('#1a2b3c', '2b3')).toBe(true);
    expect(hexMatches('#1a2b3c', '2B 3')).toBe(true);
    expect(hexMatches('#1a2b3c', '#1a')).toBe(true);
    expect(hexMatches('#1a2b3c', '#2b')).toBe(false);
    expect(hexMatches('#1a2b3c', 'ff')).toBe(false);
    expect(hexMatches('#1A2B3C', '')).toBe(true);
    expect(hexMatches('#1a2b3c', '#')).toBe(true);
  });
});
