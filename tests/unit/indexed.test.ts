import { describe, expect, it } from 'vitest';
import {
  changeColorEverywhere,
  colorsToAdd,
  duplicateGroups,
  editMap,
  grayColor,
  grayOf,
  indexPixels,
  keepPlaces,
  mapToPalette,
  mergeDuplicates,
  moveSwatch,
  newColorsFor,
  onPalette,
  openedPalette,
  PaletteIndex,
  partlyClear,
  placeAfter,
  planColors,
  planIndexed,
  recolor,
  removalMap,
  removeSwatch,
  snapToPalette,
  toGrayscale,
  usedPlaces,
  type Pixels,
} from '../../src/core/indexed';
import { image, pixel, setPixel } from './helpers';

const px = (img: ImageData) => img as unknown as Pixels;
const RGB3 = ['#000000', '#ff0000', '#0000ff'];

/** The colour of every pixel, '' where clear. */
function colorsOf(img: ImageData): string[] {
  const out: string[] = [];
  for (let i = 0; i < img.data.length; i += 4) {
    const d = img.data;
    out.push(d[i + 3] ? `#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}` : '');
  }
  return out;
}

/** The colours a palette's places stand for, for pixels written as places. */
const shown = (places: Uint8Array, palette: string[], transparent: number) => [...places].map((i) => (i === transparent ? '' : palette[i]));

describe('finding palette places', () => {
  it('gives the first place with exactly the colour, or the nearest', () => {
    const p = PaletteIndex.of(['#000000', '#ff0000', '#ff0000', '#ffffff']);
    expect(p.of(0xff0000)).toBe(1);
    expect(p.of(0xf00000)).toBe(1);
    expect(p.of(0x202020)).toBe(0);
    expect(p.nearest(0xeeeeee)).toBe(0xffffff);
    expect(p.has(0xff0000)).toBe(true);
    expect(p.has(0xfe0000)).toBe(false);
  });

  it('never gives the skipped place', () => {
    const p = PaletteIndex.of(['#000000', '#ff0000', '#ff0000'], 1);
    expect(p.of(0xff0000)).toBe(2);
    const q = PaletteIndex.of(['#000000', '#ffffff'], 0);
    expect(q.of(0x000000)).toBe(1);
    expect(PaletteIndex.of([]).of(0x123456)).toBe(-1);
  });
});

describe('snapping to a palette', () => {
  it('maps colours to the nearest palette colour and cuts alpha at half', () => {
    const img = image(4, 1);
    setPixel(img, 0, 0, [250, 10, 10, 255]);
    setPixel(img, 1, 0, [10, 10, 240, 200]);
    setPixel(img, 2, 0, [255, 0, 0, 100]);
    expect(snapToPalette(px(img), PaletteIndex.of(RGB3))).toBe(true);
    expect(pixel(img, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(img, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(pixel(img, 2, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(img, 3, 0)).toEqual([0, 0, 0, 0]);
    expect(onPalette(px(img), new Set([0, 0xff0000, 0x0000ff]))).toBe(true);
    expect(partlyClear(px(img))).toBe(0);
  });

  it('leaves pixels already on the palette alone', () => {
    const img = image(2, 2, [255, 0, 0, 255]);
    setPixel(img, 1, 1, [0, 0, 0, 0]);
    expect(snapToPalette(px(img), PaletteIndex.of(RGB3))).toBe(false);
    setPixel(img, 0, 0, [255, 0, 0, 254]);
    expect(onPalette(px(img), new Set([0xff0000]))).toBe(false);
    expect(partlyClear(px(img))).toBe(1);
    expect(snapToPalette(px(img), PaletteIndex.of(RGB3))).toBe(true);
    expect(pixel(img, 0, 0)).toEqual([255, 0, 0, 255]);
  });
});

describe('recolouring', () => {
  it('changes only exact colours, keeping each pixel’s alpha', () => {
    const img = image(4, 1);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [255, 0, 0, 90]);
    setPixel(img, 2, 0, [254, 0, 0, 255]);
    setPixel(img, 3, 0, [0, 0, 255, 255]);
    expect(recolor(px(img), new Map([[0xff0000, 0x00ff00], [0x0000ff, -1]]))).toBe(true);
    expect(pixel(img, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(img, 1, 0)).toEqual([0, 255, 0, 90]);
    expect(pixel(img, 2, 0)).toEqual([254, 0, 0, 255]);
    expect(pixel(img, 3, 0)).toEqual([0, 0, 0, 0]);
    expect(recolor(px(img), new Map([[0x123456, 0]]))).toBe(false);
  });

  it('trades colours in one go rather than merging them', () => {
    const img = image(2, 1);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [0, 0, 255, 255]);
    recolor(px(img), editMap(RGB3, ['#000000', '#0000ff', '#ff0000']));
    expect(colorsOf(img)).toEqual(['#0000ff', '#ff0000']);
  });
});

describe('palette edits', () => {
  it('finds and merges duplicate colours, keeping the first place', () => {
    const pal = ['#112233', '#FF0000', '#445566', '#ff0000', '#112233'];
    expect(duplicateGroups(pal)).toEqual([[0, 4], [1, 3]]);
    const m = mergeDuplicates(pal);
    expect(m.palette).toEqual(['#112233', '#ff0000', '#445566']);
    expect(m.places).toEqual([0, 1, 2, 1, 0]);
    expect(duplicateGroups(m.palette)).toEqual([]);
  });

  it('moves a swatch without changing the picture', () => {
    const pal = ['#000000', '#ff0000', '#00ff00', '#0000ff'];
    const img = image(4, 1);
    pal.forEach((c, i) => setPixel(img, i, 0, [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255]));
    const before = indexPixels(px(img), planIndexed(pal, [px(img)])!);
    const m = moveSwatch(pal, 3, 0);
    expect(m.palette).toEqual(['#0000ff', '#000000', '#ff0000', '#00ff00']);
    expect(m.places).toEqual([1, 2, 3, 0]);
    const after = indexPixels(px(img), planIndexed(m.palette, [px(img)])!);
    // each pixel's place follows its colour
    expect([...after]).toEqual([...before].map((i) => m.places[i]));
    expect(shown(after, m.palette, -1)).toEqual(shown(before, pal, -1));
    expect(moveSwatch(pal, 1, 9).palette).toEqual(['#000000', '#00ff00', '#0000ff', '#ff0000']);
  });

  it('takes a swatch out and says what its pixels become', () => {
    const pal = ['#000000', '#ff0000', '#ee1111', '#0000ff'];
    const r = removeSwatch(pal, 1);
    expect(r.palette).toEqual(['#000000', '#ee1111', '#0000ff']);
    expect(r.places).toEqual([0, -1, 1, 2]);
    expect(removalMap(pal, 1, 'nearest')).toEqual(new Map([[0xff0000, 0xee1111]]));
    expect(removalMap(pal, 1, 'clear')).toEqual(new Map([[0xff0000, -1]]));
    expect(removalMap(pal, 1, 0x0000ff)).toEqual(new Map([[0xff0000, 0x0000ff]]));
    // a colour that has another place keeps its pixels
    expect(removalMap(['#ff0000', '#000000', '#ff0000'], 0, 'nearest').size).toBe(0);
    expect(removalMap(['#ff0000'], 0, 'nearest')).toEqual(new Map([[0xff0000, -1]]));
  });

  it('maps edited places by the first place of each colour', () => {
    expect(editMap(RGB3, ['#000000', '#00ff00', '#0000ff'])).toEqual(new Map([[0xff0000, 0x00ff00]]));
    // a later copy changing alone doesn't own the pixels
    expect(editMap(['#ff0000', '#ff0000'], ['#ff0000', '#00ff00']).size).toBe(0);
    expect(changeColorEverywhere(['#ff0000', '#000000', '#FF0000'], '#ff0000', '#00ff00')).toEqual({ palette: ['#00ff00', '#000000', '#00ff00'], count: 2 });
  });

  it('adds the most used missing colours while there is room', () => {
    const counts = new Map([[0x111111, 5], [0x222222, 50], [0x000000, 9], [0x333333, 7]]);
    expect(colorsToAdd(['#000000'], counts)).toEqual({ add: ['#222222', '#333333', '#111111'], left: 0 });
    expect(colorsToAdd(['#000000', '#ffffff'], counts, 3)).toEqual({ add: ['#222222'], left: 2 });
  });

  it('adds new colours in their own order, once each, as many as fit', () => {
    const red = { r: 255, g: 0, b: 0 };
    const green = { r: 0, g: 255, b: 0 };
    const blue = { r: 0, g: 0, b: 255 };
    expect(newColorsFor(['#00FF00'], [blue, green, red, blue])).toEqual({ add: ['#0000ff', '#ff0000'], left: 0 });
    expect(newColorsFor(['#000000', '#ffffff'], [blue, green, red], 3)).toEqual({ add: ['#0000ff'], left: 2 });
    expect(newColorsFor(['#ff0000'], [red])).toEqual({ add: [], left: 0 });
  });
});

describe('writing palette places', () => {
  const sprite = () => {
    const img = image(3, 1);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [0, 0, 255, 255]);
    return img;
  };

  it('keeps the palette in its order and adds a clear entry after it', () => {
    const plan = planIndexed(RGB3, [px(sprite())])!;
    expect(plan.transparent).toBe(3);
    expect(plan.added).toBe(true);
    expect(planColors(plan)).toEqual([...RGB3, '#00000000']);
    expect([...indexPixels(px(sprite()), plan)]).toEqual([1, 2, 3]);
  });

  it('needs no clear entry for a solid picture, unless asked', () => {
    const img = image(2, 1, [0, 0, 255, 255]);
    expect(planIndexed(RGB3, [px(img)])).toEqual({ colors: expect.any(Array), transparent: -1, added: false });
    expect(planIndexed(RGB3, [px(img)], { clear: true })!.transparent).toBe(3);
  });

  it('uses the file’s transparent index when no solid pixel needs it', () => {
    expect(planIndexed(RGB3, [px(sprite())], { hint: 0 })!.transparent).toBe(0);
    // red is painted, so place 1 can't be clear
    expect(planIndexed(RGB3, [px(sprite())], { hint: 1 })!.transparent).toBe(3);
    // unless red has another place
    const plan = planIndexed(['#ff0000', '#ff0000', '#0000ff'], [px(sprite())], { hint: 0 })!;
    expect(plan.transparent).toBe(0);
    expect([...indexPixels(px(sprite()), plan)]).toEqual([1, 2, 0]);
  });

  it('uses a free place of a full palette, and gives up when there is none', () => {
    const full = Array.from({ length: 256 }, (_, i) => `#${i.toString(16).padStart(2, '0')}0000`);
    const img = image(2, 1);
    setPixel(img, 0, 0, [0, 0, 0, 255]);
    const plan = planIndexed(full, [px(img)])!;
    expect(plan.transparent).toBe(1);
    expect(plan.colors.length).toBe(256);
    const every = image(257, 1);
    for (let i = 0; i < 256; i++) setPixel(every, i, 0, [i, 0, 0, 255]);
    expect(planIndexed(full, [px(every)])).toBeNull();
  });

  it('opens an indexed file’s palette without the clear entry added for transparency', () => {
    expect(openedPalette(['#FF0000', '#0000ff', '#00000000'], 2)).toEqual(['#ff0000', '#0000ff']);
    expect(openedPalette(['#00000000', '#ff0000'], 0)).toEqual(['#000000', '#ff0000']);
    expect(openedPalette(['#ff0000', '#00ff00'], 1)).toEqual(['#ff0000', '#00ff00']);
  });
});

describe('mapping to a palette with dithering', () => {
  const BW = ['#000000', '#ffffff'];
  const grey = (v: number, w = 8, h = 8) => image(w, h, [v, v, v, 255]);
  const count = (img: ImageData) => {
    const n = new Map<string, number>();
    for (const c of colorsOf(img)) n.set(c, (n.get(c) ?? 0) + 1);
    return n;
  };

  it('without dithering, snaps every pixel to the nearest colour', () => {
    const img = grey(100);
    expect(mapToPalette(px(img), PaletteIndex.of(BW))).toBe(true);
    expect([...count(img)]).toEqual([['#000000', 64]]);
  });

  it('ordered dithering mixes the two colours around a colour in the share it lies between them', () => {
    for (const v of [64, 128, 192]) {
      const img = grey(v);
      mapToPalette(px(img), PaletteIndex.of(BW), { dither: 'ordered' });
      const n = count(img);
      expect([...n.keys()].sort()).toEqual(['#000000', '#ffffff']);
      // about v / 255 of the pixels are white
      expect(Math.abs(n.get('#ffffff')! / 64 - v / 255)).toBeLessThan(0.05);
    }
  });

  it('ordered patterns line up with where the pixels lie', () => {
    const a = grey(128, 8, 1);
    const b = grey(128, 8, 1);
    mapToPalette(px(a), PaletteIndex.of(BW), { dither: 'ordered', ox: 0, oy: 1 });
    mapToPalette(px(b), PaletteIndex.of(BW), { dither: 'ordered', ox: 8, oy: 9 });
    expect(colorsOf(a)).toEqual(colorsOf(b));
  });

  it('error diffusion mixes the colours too', () => {
    const img = grey(128);
    mapToPalette(px(img), PaletteIndex.of(BW), { dither: 'floyd' });
    const n = count(img);
    expect([...n.keys()].sort()).toEqual(['#000000', '#ffffff']);
    expect(Math.abs(n.get('#ffffff')! - 32)).toBeLessThan(6);
  });

  it('keeps palette colours, makes pixels solid or clear, and leaves only palette colours', () => {
    for (const dither of ['ordered', 'floyd'] as const) {
      const img = grey(128, 4, 2);
      setPixel(img, 0, 0, [255, 0, 0, 255]);
      setPixel(img, 1, 0, [0, 0, 0, 255]);
      setPixel(img, 2, 0, [90, 90, 90, 60]);
      setPixel(img, 3, 0, [90, 90, 90, 200]);
      mapToPalette(px(img), PaletteIndex.of([...BW, '#ff0000']), { dither });
      expect(pixel(img, 0, 0)).toEqual([255, 0, 0, 255]);
      expect(pixel(img, 1, 0)).toEqual([0, 0, 0, 255]);
      expect(pixel(img, 2, 0)).toEqual([0, 0, 0, 0]);
      expect(pixel(img, 3, 0)[3]).toBe(255);
      expect(onPalette(px(img), new Set([0, 0xffffff, 0xff0000]))).toBe(true);
    }
  });

  it('changes nothing in a picture already on the palette', () => {
    const img = image(3, 1, [255, 255, 255, 255]);
    setPixel(img, 1, 0, [0, 0, 0, 0]);
    for (const dither of ['none', 'ordered', 'floyd'] as const) expect(mapToPalette(px(img), PaletteIndex.of(BW), { dither })).toBe(false);
  });
});

describe('Grayscale', () => {
  it('turns colours into their luma, keeping alpha', () => {
    expect(grayOf(255, 0, 0)).toBe(54);
    expect(grayOf(0, 255, 0)).toBe(182);
    expect(grayOf(255, 255, 255)).toBe(255);
    expect(grayColor(0x0000ff)).toBe(0x121212);
    const img = image(3, 1);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [0, 255, 0, 80]);
    setPixel(img, 2, 0, [70, 70, 70, 255]);
    expect(toGrayscale(px(img))).toBe(true);
    expect(pixel(img, 0, 0)).toEqual([54, 54, 54, 255]);
    expect(pixel(img, 1, 0)).toEqual([182, 182, 182, 80]);
    expect(pixel(img, 2, 0)).toEqual([70, 70, 70, 255]);
    expect(toGrayscale(px(img))).toBe(false);
  });
});

describe('used and unused colours', () => {
  it('counts a colour once, at its first place', () => {
    const pal = ['#000000', '#ff0000', '#00ff00', '#ff0000', '#0000ff'];
    expect([...usedPlaces(pal, [0xff0000, 0x0000ff, 0x123456])].sort()).toEqual([1, 4]);
  });

  it('removes the unused places, keeping the used ones and the picture', () => {
    const pal = ['#000000', '#ff0000', '#00ff00', '#ff0000', '#0000ff'];
    const img = image(2, 1);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 1, 0, [0, 0, 255, 255]);
    const before = indexPixels(px(img), planIndexed(pal, [px(img)])!);
    const edit = keepPlaces(pal, usedPlaces(pal, [0xff0000, 0x0000ff]));
    expect(edit.palette).toEqual(['#ff0000', '#0000ff']);
    expect(edit.places).toEqual([-1, 0, -1, -1, 1]);
    const plan = planIndexed(edit.palette, [px(img)])!;
    expect(shown(indexPixels(px(img), plan), planColors(plan), plan.transparent)).toEqual(shown(before, pal, -1));
  });

  it('follows a place through an edit', () => {
    const edit = keepPlaces(['#000000', '#ff0000', '#00ff00'], new Set([0, 2]));
    expect(placeAfter(2, edit)).toBe(1);
    expect(placeAfter(1, edit)).toBeNull();
    expect(placeAfter(3, edit)).toBe(2);
    expect(placeAfter(null, edit)).toBeNull();
  });
});
