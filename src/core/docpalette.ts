// Whole-document colour changes: recolouring the pixels of every layer on every frame, and every tile, for the live
// palette and for palette edits in Indexed Color; and converting between the colour modes (Image › Mode). Each is one
// undo step (structural) that also carries the document's palette and mode, so undo puts back the swatches' pixels
// and the swatches together.
//
// Masks are left alone (they hold grey levels, not colours), and so are reference layers (pictures to trace, left out
// of exports). Hidden and locked layers change with the rest: the colours are the document's, as in Aseprite, where a
// palette entry stands for its pixels on every layer.
import { createCanvas } from './canvas';
import { packRGB, parseHex, toHex, unpackRGB } from './color';
import type { Doc } from './doc';
import { countColorsInto, grayColor, mapToPalette, PaletteIndex, partlyClear, recolor, snapToPalette, toGrayscale, type Pixels } from './indexed';
import { keptToMode, modeState } from './indexsync';
import { isRaster, type RasterLayer, type TextStyle } from './layer';
import type { Dither } from './palette';
import { changeTilemap } from './tilesync';

/** The layers whose pixels are the document's colours: raster and type layers, reference layers aside. */
export const colorLayers = (doc: Doc): RasterLayer[] => doc.layers.filter((l): l is RasterLayer => isRaster(l) && !l.reference);

/** Calls fn with the pixels of each colour layer's cels: every frame of an animated layer, a shared layer once. Read only. */
export function eachPicture(doc: Doc, fn: (img: Pixels, l: RasterLayer) => void) {
  for (const l of colorLayers(doc)) {
    // (the layer's own canvas is the truth for the frame it holds; its entry in cels may be stale)
    const canvases = new Set<HTMLCanvasElement>([l.canvas]);
    if (l.animated) {
      for (const f of doc.frames) {
        const c = f.id === doc.loadedFrameId ? null : l.cels.get(f.id);
        if (c) canvases.add(c.canvas);
      }
    }
    for (const c of canvases) fn(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height), l);
  }
}

/** How many pixels of each colour (0xRRGGBB) the document has, counting those at least minAlpha opaque. */
export function documentColors(doc: Doc, minAlpha = 1): Map<number, number> {
  const counts = new Map<number, number>();
  eachPicture(doc, (img) => countColorsInto(img, counts, minAlpha));
  return counts;
}

/** How many of the document's pixels are partly see-through. */
export function documentPartlyClear(doc: Doc): number {
  let n = 0;
  eachPicture(doc, (img) => (n += partlyClear(img)));
  return n;
}

/** A whole-document change: to a cel's pixels (on layer l), to a tile's, and to a type layer's colours (0xRRGGBB). */
interface PictureChange {
  pixels(img: Pixels, l: RasterLayer): boolean;
  tile(img: Pixels): boolean;
  color(c: number): number;
}

/** A type layer's colours changed by fn: the letters', the outline's and the shadow's. */
function textColors(t: TextStyle, fn: (c: number) => number): TextStyle {
  const hex = (s: string | undefined) => {
    const c = s ? parseHex(s) : null;
    return c ? toHex(unpackRGB(fn(packRGB(c)))) : s;
  };
  const next: TextStyle = { ...t, color: unpackRGB(fn(packRGB(t.color))) };
  if (t.outlineColor) next.outlineColor = hex(t.outlineColor);
  if (t.shadowColor) next.shadowColor = hex(t.shadowColor);
  return next;
}

/**
 * Changes every colour layer's pixels on every frame, and every tile, inside structural, then puts them in the
 * document's colour mode as it now stands. Cels that change get new canvases (history states share the old ones).
 */
function changePictures(doc: Doc, ch: PictureChange) {
  const mode = modeState(doc);
  const layers = new Set(colorLayers(doc));
  const pixels = (img: Pixels, l: RasterLayer) => {
    const a = ch.pixels(img, l);
    return mode ? mode.settle(img) || a : a;
  };
  const tile = (img: Pixels) => {
    const a = ch.tile(img);
    return mode ? mode.settle(img) || a : a;
  };
  const color = (c: number) => (mode ? mode.color(ch.color(c)) : ch.color(c));
  doc.forEachCel((l) => {
    if (!isRaster(l) || !layers.has(l)) return;
    if (l.kind === 'text' && l.text) l.text = textColors(l.text, color);
    const c = l.canvas;
    const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    if (pixels(img, l)) {
      const k = createCanvas(c.width, c.height);
      k.ctx.putImageData(img, 0, 0);
      l.setCanvas(k.canvas, l.x, l.y, l.mask);
    }
    keptToMode(doc, l.canvas);
  });
  for (const l of layers) {
    const tm = l.tilemap;
    if (!tm) continue;
    let changed = false;
    const tiles = tm.tiles.map((t) => {
      const img = { width: tm.tileW, height: tm.tileH, data: new Uint8ClampedArray(t) };
      if (!tile(img)) return t;
      changed = true;
      return img.data;
    });
    // a terrain's colour goes the way of its pixels' colours (to the palette, say)
    let terrain = tm.terrain;
    const was = terrain ? parseHex(terrain.color) : null;
    if (terrain && was) {
      const to = toHex(unpackRGB(color(packRGB(was))));
      if (to !== terrain.color.toLowerCase()) {
        terrain = { ...terrain, color: to };
        changed = true;
      }
    }
    // (the tiles change with the pixels, so every cell keeps its tile)
    if (changed) changeTilemap(l, { ...tm, tiles, terrain });
  }
}

/** What becomes of a colour (0xRRGGBB) under a recolour map: its new colour; one that goes clear keeps its own. */
const mapped = (map: ReadonlyMap<number, number>) => (c: number) => {
  const to = map.get(c);
  return to === undefined || to < 0 ? c : to;
};

/**
 * Recolours the whole document as one undo step: each pixel whose colour is a key of `map` takes its value (0xRRGGBB)
 * and keeps its alpha; -1 clears it. `palette` and `transparentIndex`, when given, become the document's (an Indexed
 * Color palette edit); pixels then left off the palette go to its nearest colour.
 */
export function recolorDocument(
  doc: Doc,
  map: ReadonlyMap<number, number>,
  label: string,
  o: { palette?: string[]; transparentIndex?: number | null; icon?: string } = {},
) {
  doc.structural(
    label,
    () => {
      if (o.palette) doc.palette = o.palette;
      if (o.transparentIndex !== undefined) doc.transparentIndex = o.transparentIndex;
      changePictures(doc, { pixels: (img) => recolor(img, map), tile: (img) => recolor(img, map), color: mapped(map) });
    },
    o.icon ?? 'palette',
  );
}

/**
 * Image › Mode › Indexed Color, and a new palette for an Indexed Color document: every pixel goes to the palette, the
 * nearest colour or (with `dither`) a pattern of palette colours, solid or clear. Tilemap layers aren't dithered, so
 * each copy of a tile stays the same tile.
 */
export function convertToIndexed(doc: Doc, palette: string[], o: { dither?: Dither; transparentIndex?: number | null; label?: string } = {}) {
  const pal = PaletteIndex.of(palette);
  doc.structural(
    o.label ?? 'Indexed Color',
    () => {
      doc.palette = palette;
      doc.colorMode = 'indexed';
      doc.transparentIndex = o.transparentIndex ?? null;
      changePictures(doc, {
        pixels: (img, l) => mapToPalette(img, pal, { dither: l.tilemap ? 'none' : o.dither, ox: l.x, oy: l.y }),
        tile: (img) => snapToPalette(img, pal),
        color: (c) => pal.nearest(c),
      });
    },
    'palette',
  );
}

/** Image › Mode › Grayscale: every pixel turns into its grey (its luma), keeping its alpha. */
export function convertToGrayscale(doc: Doc) {
  doc.structural(
    'Grayscale',
    () => {
      doc.colorMode = 'grayscale';
      changePictures(doc, { pixels: toGrayscale, tile: toGrayscale, color: grayColor });
    },
    'palette',
  );
}

/** Image › Mode › RGB Color: the pixels stay as they are, free to take any colour again. */
export function convertToRGB(doc: Doc) {
  doc.structural('RGB Color', () => (doc.colorMode = 'rgb'), 'palette', 0);
}

/** Changes an Indexed Color document's palette without changing any pixel (moving swatches, adding one). */
export function setDocPalette(doc: Doc, palette: string[], label: string, transparentIndex: number | null = doc.transparentIndex, icon = 'palette') {
  const before = { palette: doc.palette, transparentIndex: doc.transparentIndex };
  const after = { palette, transparentIndex };
  const apply = (s: typeof before) => {
    doc.palette = s.palette;
    doc.transparentIndex = s.transparentIndex;
    doc.markPixels(null);
  };
  apply(after);
  doc.record(label, () => apply(before), () => apply(after), 0, icon);
}
