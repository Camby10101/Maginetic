import { describe, expect, it } from 'vitest';
import { heightField, normalMap } from '../../src/core/normalmap';
import { ASCII, bmfontText, bmfontXml, cutGlyphs, layoutText } from '../../src/io/bmfont';
import { image, pixel, setPixel } from './helpers';

/** A w × h image with an opaque rectangle. */
function block(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const img = image(w, h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPixel(img, x, y, [200, 120, 80, 255]);
  return img;
}

describe('normal maps', () => {
  const img = block(24, 24, 4, 4, 19, 19);
  const n = normalMap(img, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: false }) as unknown as ImageData;

  it('faces straight out in the flat middle', () => {
    expect(pixel(n, 12, 12)).toEqual([128, 128, 255, 255]);
  });

  it('tilts the bevelled edges outwards, green up', () => {
    expect(pixel(n, 5, 12)[0]).toBeLessThan(110); // left edge faces left
    expect(pixel(n, 18, 12)[0]).toBeGreaterThan(146); // right edge faces right
    expect(pixel(n, 12, 5)[1]).toBeGreaterThan(146); // top edge faces up
    expect(pixel(n, 12, 18)[1]).toBeLessThan(110); // bottom edge faces down
  });

  it('flips green for DirectX-style maps', () => {
    const dx = normalMap(img, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: true }) as unknown as ImageData;
    expect(pixel(dx, 12, 5)[1]).toBe(255 - pixel(n, 12, 5)[1]);
    expect(pixel(dx, 5, 12)[0]).toBe(pixel(n, 5, 12)[0]);
  });

  it('keeps the sprite’s alpha', () => {
    expect(pixel(n, 1, 1)[3]).toBe(0);
    expect(pixel(n, 4, 4)[3]).toBe(255);
  });

  it('can take its height from brightness', () => {
    const img2 = block(8, 8, 0, 0, 7, 7);
    for (let y = 0; y < 8; y++) setPixel(img2, 4, y, [255, 255, 255, 255]);
    const hf = heightField(img2, { source: 'brightness', bevel: 1, smooth: 0 });
    expect(hf[3 * 8 + 4]).toBeCloseTo(1);
    expect(hf[3 * 8 + 1]).toBeLessThan(0.7);
    const nm = normalMap(img2, { source: 'brightness', strength: 8 }) as unknown as ImageData;
    // the bright stripe's left side slopes up to the right, so it faces left
    expect(pixel(nm, 3, 4)[0]).toBeLessThan(128);
    expect(pixel(nm, 5, 4)[0]).toBeGreaterThan(128);
  });
});

describe('bitmap fonts', () => {
  // a 4 × 2 grid of 4 × 4 cells holding " ABC" and "D" (E's cell left empty)
  const sheet = () => {
    const img = image(16, 8);
    const dot = (cell: number, x: number, y: number) => setPixel(img, (cell % 4) * 4 + x, Math.floor(cell / 4) * 4 + y, [255, 255, 255, 255]);
    dot(1, 0, 0); // A: one column wide, at the left
    dot(2, 1, 1);
    dot(2, 2, 3); // B: columns 1–2
    for (let x = 0; x < 4; x++) dot(3, x, 2); // C: full width
    dot(4, 3, 0); // D: last column
    return img;
  };

  it('trims proportional glyphs to their drawn columns', () => {
    const cut = cutGlyphs(sheet(), { cellW: 4, cellH: 4, chars: ' ABCDE', mono: false, spacing: 1, spaceWidth: 3 });
    const by = new Map(cut.glyphs.map((g) => [String.fromCodePoint(g.id), g]));
    expect(by.get(' ')).toMatchObject({ width: 0, height: 0, xadvance: 3 });
    expect(by.get('A')).toMatchObject({ x: 4, y: 0, width: 1, height: 4, xadvance: 2 });
    expect(by.get('B')).toMatchObject({ x: 9, width: 2, xadvance: 3 });
    expect(by.get('C')).toMatchObject({ x: 12, width: 4, xadvance: 5 });
    expect(by.get('D')).toMatchObject({ x: 3, y: 4, width: 1 });
    expect(by.has('E')).toBe(false);
    expect(cut.empty).toEqual(['E']);
    expect(cut.missing).toEqual([]);
    expect(cut.columns).toBe(4);
    expect(cut.rows).toBe(2);
  });

  it('keeps whole cells for monospace fonts', () => {
    const cut = cutGlyphs(sheet(), { cellW: 4, cellH: 4, chars: ' ABC', mono: true, spacing: 0, spaceWidth: 3 });
    for (const g of cut.glyphs) expect(g.xadvance).toBe(4);
    expect(cut.glyphs.find((g) => g.id === 65)).toMatchObject({ x: 4, width: 4 });
  });

  it('always has a space, and reports characters past the grid', () => {
    const cut = cutGlyphs(sheet(), { cellW: 4, cellH: 4, chars: 'ABCDEFGHIJ', mono: false, spacing: 1, spaceWidth: 2 });
    expect(cut.glyphs[0]).toMatchObject({ id: 32, xadvance: 2 });
    expect(cut.missing).toEqual(['I', 'J']);
  });

  it('writes the text and XML formats', () => {
    const cut = cutGlyphs(sheet(), { cellW: 4, cellH: 4, chars: ' ABCD', mono: false, spacing: 1, spaceWidth: 3 });
    const meta = { face: 'Tiny "8"', image: 'tiny.png', imageW: 16, imageH: 8, lineHeight: 4, base: 4 };
    const fnt = bmfontText(cut.glyphs, meta);
    expect(fnt).toContain(`info face="Tiny '8'" size=4`);
    expect(fnt).toContain('common lineHeight=4 base=4 scaleW=16 scaleH=8 pages=1');
    expect(fnt).toContain('page id=0 file="tiny.png"');
    expect(fnt).toContain('chars count=5');
    expect(fnt).toContain('char id=65 x=4 y=0 width=1 height=4 xoffset=0 yoffset=0 xadvance=2 page=0 chnl=15');
    const xml = bmfontXml(cut.glyphs, meta);
    expect(xml).toContain('<info face="Tiny &quot;8&quot;" size="4"');
    expect(xml).toContain('<page id="0" file="tiny.png"/>');
    expect(xml).toContain('<char id="66" x="9" y="0" width="2" height="4" xoffset="0" yoffset="0" xadvance="3" page="0" chnl="15"/>');
    expect(xml.match(/<char /g)).toHaveLength(5);
  });

  it('sets text with each glyph’s advance', () => {
    const cut = cutGlyphs(sheet(), { cellW: 4, cellH: 4, chars: ' ABC', mono: false, spacing: 1, spaceWidth: 3 });
    expect(layoutText(cut.glyphs, 'AB C?').map((p) => [String.fromCodePoint(p.glyph.id), p.x])).toEqual([
      ['A', 0],
      ['B', 2],
      [' ', 5],
      ['C', 8],
    ]);
  });

  it('knows printable ASCII', () => {
    expect(ASCII).toHaveLength(95);
    expect(ASCII[0]).toBe(' ');
    expect(ASCII[ASCII.length - 1]).toBe('~');
  });
});
