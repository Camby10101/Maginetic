// The colour modes, as in Aseprite's Sprite › Color Mode. Indexed Color: every pixel of a document is one of its
// palette's colours, solid or clear. Grayscale: every pixel is grey (its luma), with any alpha. Pixels stay RGBA, so
// tools and filters work as they always have; what they make is put back in the mode's colours as it lands
// (indexsync.ts), and exports write the palette's places. These are the parts that need no canvas: mapping pixels to
// a palette (dithered or not) or to grey, recolouring them, the palette edits that keep a picture as it was, and the
// plan for writing pixels as palette places (PNG-8, GIF and Aseprite files).
import { packRGB, parseHex, toHex, type RGB } from './color';
import { BAYER8, Matcher, quantize, type Dither } from './palette';

export type ColorMode = 'rgb' | 'grayscale' | 'indexed';

/** The most colours Indexed Color allows, transparency aside: what GIF, PNG-8 and Aseprite files can index. */
export const MAX_INDEXED = 256;

/** Pixels at least this opaque turn solid and the rest clear: Indexed Color has no partial transparency. */
export const ALPHA_CUT = 128;

/** Pixels as ImageData holds them (the unit tests have no ImageData). */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A palette's colours place for place. A code that can't be read counts as black, so the places never shift. */
export const paletteColors = (palette: readonly string[]): RGB[] => palette.map((c) => parseHex(c) ?? { r: 0, g: 0, b: 0 });

/** The colours of a palette (0xRRGGBB), for telling whether a colour is in it. */
export const paletteSet = (palette: readonly string[]): Set<number> => new Set(paletteColors(palette).map(packRGB));

/** A palette in one form: '#rrggbb', lower case. */
export const normalPalette = (palette: readonly string[]): string[] => paletteColors(palette).map(toHex);

/** '#rrggbb' for a packed colour. */
export const hexOf = (c: number) => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;

/** Two palettes with the same colours in the same places. */
export function samePalette(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  if (!a || !b) return !a === !b;
  if (a.length !== b.length) return false;
  const x = paletteColors(a);
  const y = paletteColors(b);
  return x.every((c, i) => packRGB(c) === packRGB(y[i]));
}

/**
 * Finds a palette place for any colour: the first place with exactly that colour, else the nearest one. `skip` is a
 * place never given to a solid pixel (the one that stands for clear pixels in a file).
 */
export class PaletteIndex {
  readonly colors: RGB[];
  private exact = new Map<number, number>();
  private places: number[] = [];
  private matcher: Matcher;

  constructor(colors: readonly RGB[], readonly skip = -1) {
    this.colors = [...colors];
    this.colors.forEach((c, i) => {
      if (i === skip) return;
      this.places.push(i);
      const k = packRGB(c);
      if (!this.exact.has(k)) this.exact.set(k, i);
    });
    this.matcher = new Matcher(this.places.map((i) => this.colors[i]));
  }

  static of(palette: readonly string[], skip = -1) {
    return new PaletteIndex(paletteColors(palette), skip);
  }

  get size() {
    return this.places.length;
  }

  /** The place for colour c (0xRRGGBB), or -1 when the palette is empty. */
  of(c: number): number {
    const hit = this.exact.get(c);
    if (hit !== undefined) return hit;
    if (!this.places.length) return -1;
    return this.places[this.matcher.nearest((c >> 16) & 255, (c >> 8) & 255, c & 255)];
  }

  /** The palette colour nearest c (both 0xRRGGBB); c itself when the palette is empty. */
  nearest(c: number): number {
    const i = this.of(c);
    return i < 0 ? c : packRGB(this.colors[i]);
  }

  /** Whether c (0xRRGGBB) is exactly one of the palette's colours. */
  has(c: number): boolean {
    return this.exact.has(c);
  }
}

/**
 * Puts pixels on a palette, in place: pixels less than half opaque turn clear, the rest solid in the nearest palette
 * colour. True when anything changed.
 */
export function snapToPalette(img: Pixels, pal: PaletteIndex): boolean {
  const d = img.data;
  let changed = false;
  let lastIn = -1;
  let lastOut = 0;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    if (a < ALPHA_CUT) {
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
      changed = true;
      continue;
    }
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    if (c !== lastIn) {
      lastIn = c;
      lastOut = pal.nearest(c);
    }
    if (lastOut !== c || a !== 255) {
      d[i] = lastOut >> 16;
      d[i + 1] = (lastOut >> 8) & 255;
      d[i + 2] = lastOut & 255;
      d[i + 3] = 255;
      changed = true;
    }
  }
  return changed;
}

/**
 * Maps pixels to a palette, in place, as converting to Indexed Color does: like snapToPalette, but with `dither`
 * ('ordered' or 'floyd') colours the palette lacks are made of a pattern of palette colours. Pixels already in the
 * palette keep their colour. (ox, oy): where the pixels lie in the document, so ordered patterns line up across
 * layers and frames. True when anything changed.
 */
export function mapToPalette(img: Pixels, pal: PaletteIndex, o: { dither?: Dither; ox?: number; oy?: number } = {}): boolean {
  if (!o.dither || o.dither === 'none' || !pal.size) return snapToPalette(img, pal);
  if (o.dither === 'ordered') return orderedToPalette(img, pal, o.ox ?? 0, o.oy ?? 0);
  const d = img.data;
  const before = new Uint8ClampedArray(d);
  // error diffusion (Floyd–Steinberg), as palette.ts does it for exports
  quantize(img as unknown as ImageData, pal.colors, { dither: 'floyd', alphaThreshold: ALPHA_CUT });
  let changed = false;
  for (let i = 0; i < d.length; i += 4) {
    // (dithering only blends what the palette lacks)
    if (before[i + 3] >= ALPHA_CUT && pal.has((before[i] << 16) | (before[i + 1] << 8) | before[i + 2])) {
      d[i] = before[i];
      d[i + 1] = before[i + 1];
      d[i + 2] = before[i + 2];
    }
    if (d[i + 3] === 0) {
      d[i] = d[i + 1] = d[i + 2] = 0;
      if (before[i + 3] !== 0) changed = true;
    } else if (d[i] !== before[i] || d[i + 1] !== before[i + 1] || d[i + 2] !== before[i + 2] || d[i + 3] !== before[i + 3]) {
      changed = true;
    }
  }
  return changed;
}

/** How ordered dithering makes a colour: its nearest palette colour, and another taking `share` of the pixels. */
interface Mix {
  near: number;
  other: number;
  share: number;
}

/**
 * The two palette colours whose blend comes closest to c, and the second one's share of the pixels (0 to 1): the
 * nearest colour, and the one on the far side of c from it that leaves the least difference. Just the nearest colour
 * when no blend comes closer than it alone.
 */
function mixFor(c: number, pal: PaletteIndex): Mix {
  const near = pal.nearest(c);
  const mix = { near, other: near, share: 0 };
  if (near === c) return mix;
  const r = (c >> 16) - (near >> 16);
  const g = ((c >> 8) & 255) - ((near >> 8) & 255);
  const b = (c & 255) - (near & 255);
  let best = r * r + g * g + b * b;
  for (const p of pal.colors) {
    const vr = p.r - (near >> 16);
    const vg = p.g - ((near >> 8) & 255);
    const vb = p.b - (near & 255);
    const len = vr * vr + vg * vg + vb * vb;
    if (!len) continue;
    const t = Math.min(1, (r * vr + g * vg + b * vb) / len);
    if (t <= 0) continue;
    const er = r - t * vr;
    const eg = g - t * vg;
    const eb = b - t * vb;
    const left = er * er + eg * eg + eb * eb;
    if (left < best) {
      best = left;
      mix.other = (p.r << 16) | (p.g << 8) | p.b;
      mix.share = t;
    }
  }
  return mix;
}

/**
 * Ordered (Bayer 8 × 8) dithering onto a palette, as in Aseprite: each colour the palette lacks becomes a fixed pattern
 * of two palette colours, the second taking the share of pixels that matches how far the colour lies towards it. This
 * blends even colours far apart, as small pixel-art palettes have them.
 */
function orderedToPalette(img: Pixels, pal: PaletteIndex, ox: number, oy: number): boolean {
  const { width: w, height: h, data: d } = img;
  const mixes = new Map<number, Mix>();
  let changed = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = d[i + 3];
      if (a === 0) continue;
      if (a < ALPHA_CUT) {
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
        changed = true;
        continue;
      }
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      let mix = mixes.get(c);
      if (!mix) {
        if (mixes.size > 65536) mixes.clear();
        mixes.set(c, (mix = mixFor(c, pal)));
      }
      // the second colour where its share passes the matrix's threshold here
      const out = mix.share > (BAYER8[(((y + oy) & 7) << 3) | ((x + ox) & 7)] + 0.5) / 64 ? mix.other : mix.near;
      if (out !== c || a !== 255) {
        d[i] = out >> 16;
        d[i + 1] = (out >> 8) & 255;
        d[i + 2] = out & 255;
        d[i + 3] = 255;
        changed = true;
      }
    }
  }
  return changed;
}

/** A colour's grey in Grayscale mode: its luma (Rec. 709), as Aseprite works it out. */
export const grayOf = (r: number, g: number, b: number) => ((r * 2126 + g * 7152 + b * 722) / 10000) | 0;

/** A packed colour (0xRRGGBB) as its grey. */
export function grayColor(c: number): number {
  const v = grayOf((c >> 16) & 255, (c >> 8) & 255, c & 255);
  return (v << 16) | (v << 8) | v;
}

/** Turns pixels into their greys, in place, keeping alpha (Grayscale). True when anything changed. */
export function toGrayscale(img: Pixels): boolean {
  const d = img.data;
  let changed = false;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (r === g && g === b) continue;
    d[i] = d[i + 1] = d[i + 2] = grayOf(r, g, b);
    changed = true;
  }
  return changed;
}

/** True when every pixel is clear, or solid in one of the colours (0xRRGGBB). */
export function onPalette(img: Pixels, colors: ReadonlySet<number>): boolean {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    if (a !== 255 || !colors.has((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])) return false;
  }
  return true;
}

/**
 * Recolours pixels in place: each pixel whose colour is a key of `map` takes its value (0xRRGGBB) and keeps its alpha;
 * a value of -1 clears the pixel. Clear pixels are left alone. True when anything changed.
 */
export function recolor(img: Pixels, map: ReadonlyMap<number, number>): boolean {
  if (!map.size) return false;
  const d = img.data;
  let changed = false;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const to = map.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    if (to === undefined) continue;
    changed = true;
    if (to < 0) {
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
      continue;
    }
    d[i] = to >> 16;
    d[i + 1] = (to >> 8) & 255;
    d[i + 2] = to & 255;
  }
  return changed;
}

/** Whether any pixel has a colour (0xRRGGBB) that is a key of the map: the pixels a recolour would change. */
export function usesAny(img: Pixels, colors: ReadonlyMap<number, unknown> | ReadonlySet<number>): boolean {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] && colors.has((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])) return true;
  return false;
}

/** Adds up the colours (0xRRGGBB → pixels) of the pixels at least `minAlpha` opaque. */
export function countColorsInto(img: Pixels, counts: Map<number, number>, minAlpha = 1) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < minAlpha) continue;
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
}

/** How many pixels are partly see-through: neither clear nor solid. */
export function partlyClear(img: Pixels): number {
  const d = img.data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] && d[i] !== 255) n++;
  return n;
}

// ---------- palette edits ----------

/** A palette edit: the new palette, and where each old place went (-1: taken out). */
export interface PaletteEdit {
  palette: string[];
  places: number[];
}

/** The places that share a colour, grouped, first place first: [[2, 7], [4, 5, 9]]. Colours seen once are left out. */
export function duplicateGroups(palette: readonly string[]): number[][] {
  const groups = new Map<number, number[]>();
  paletteColors(palette).forEach((c, i) => {
    const k = packRGB(c);
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

/**
 * Keeps each colour once, at its first place; later copies go to that place. The picture stays the same: a copy's
 * pixels already showed the colour of the first.
 */
export function mergeDuplicates(palette: readonly string[]): PaletteEdit {
  const at = new Map<number, number>();
  const out: string[] = [];
  const places = paletteColors(palette).map((c) => {
    const k = packRGB(c);
    const had = at.get(k);
    if (had !== undefined) return had;
    at.set(k, out.length);
    out.push(toHex(c));
    return out.length - 1;
  });
  return { palette: out, places };
}

/** Moves the colour at place `from` to place `to`, the others closing up around it. The picture stays the same. */
export function moveSwatch(palette: readonly string[], from: number, to: number): PaletteEdit {
  const n = palette.length;
  const order = [...Array(n).keys()];
  if (from >= 0 && from < n) {
    const t = Math.max(0, Math.min(n - 1, to));
    order.splice(from, 1);
    order.splice(t, 0, from);
  }
  const places = new Array<number>(n);
  order.forEach((old, i) => (places[old] = i));
  return { palette: order.map((i) => palette[i]), places };
}

/**
 * The places pixels use: for each colour present (0xRRGGBB, as documentColors counts them), its first place. A later
 * place with the same colour counts as unused, as the pixels belong to the first.
 */
export function usedPlaces(palette: readonly string[], colors: Iterable<number>): Set<number> {
  const first = new Map<number, number>();
  paletteColors(palette).forEach((c, i) => {
    const k = packRGB(c);
    if (!first.has(k)) first.set(k, i);
  });
  const used = new Set<number>();
  for (const c of colors) {
    const i = first.get(c);
    if (i !== undefined) used.add(i);
  }
  return used;
}

/** Keeps only the places in `keep`, in their order (Remove Unused Colors). Pixels of the places kept are unchanged. */
export function keepPlaces(palette: readonly string[], keep: ReadonlySet<number>): PaletteEdit {
  const out: string[] = [];
  const places = palette.map((c, i) => {
    if (!keep.has(i)) return -1;
    out.push(c);
    return out.length - 1;
  });
  return { palette: out, places };
}

/** Where a place went in a palette edit (null when it was taken out or there was none). */
export const placeAfter = (place: number | null, edit: PaletteEdit): number | null => {
  if (place === null || place < 0) return null;
  // a place past the end (a clear entry added after the palette) follows the palette's end
  if (place >= edit.places.length) return edit.palette.length;
  const p = edit.places[place];
  return p >= 0 ? p : null;
};

/** Takes the colour at place i out of the palette; the places after it move down one. */
export function removeSwatch(palette: readonly string[], i: number): PaletteEdit {
  return {
    palette: palette.filter((_, k) => k !== i),
    places: palette.map((_, k) => (k < i ? k : k === i ? -1 : k - 1)),
  };
}

/**
 * What the pixels of the colour at place i turn into when it is taken out of the palette, as a recolor map: the
 * nearest colour left ('nearest'), clear ('clear') or a colour (0xRRGGBB). Empty when the colour stays in the palette
 * at another place, as its pixels then still have it.
 */
export function removalMap(palette: readonly string[], i: number, how: 'nearest' | 'clear' | number): Map<number, number> {
  const colors = paletteColors(palette);
  const map = new Map<number, number>();
  const c = colors[i];
  if (!c) return map;
  const k = packRGB(c);
  if (colors.some((x, j) => j !== i && packRGB(x) === k)) return map;
  if (how === 'clear') map.set(k, -1);
  else if (how === 'nearest') {
    const rest = new PaletteIndex(colors, i);
    // (with nothing left, the pixels go clear)
    map.set(k, rest.size ? rest.nearest(k) : -1);
  } else if (how !== k) map.set(k, how);
  return map;
}

/**
 * How pixels change when palette places change colour (a swatch edited, a ramp shifted). As in Aseprite, where pixels
 * hold places, each colour's pixels belong to its first place and take that place's new colour: colours that trade
 * places trade pixels too, rather than merging. Places past the end of either palette are left alone.
 */
export function editMap(before: readonly string[], after: readonly string[]): Map<number, number> {
  const a = paletteColors(before);
  const b = paletteColors(after);
  const map = new Map<number, number>();
  const seen = new Set<number>();
  for (let i = 0; i < a.length && i < b.length; i++) {
    const k = packRGB(a[i]);
    if (seen.has(k)) continue;
    seen.add(k);
    const n = packRGB(b[i]);
    if (n !== k) map.set(k, n);
  }
  return map;
}

/**
 * A palette with one colour changed everywhere it appears: places sharing the old colour stand for the same pixels, so
 * they change together. Returns the new palette and how many places changed.
 */
export function changeColorEverywhere(palette: readonly string[], from: string, to: string): { palette: string[]; count: number } {
  const a = parseHex(from);
  const b = parseHex(to);
  if (!a || !b) return { palette: [...palette], count: 0 };
  const k = packRGB(a);
  let count = 0;
  const out = paletteColors(palette).map((c, i) => {
    if (packRGB(c) !== k) return palette[i];
    count++;
    return toHex(b);
  });
  return { palette: out, count };
}

/**
 * The colours to add to a palette for the pixels' colours that aren't in it, most used first, as many as fit under
 * `max`. Returns them and how many colours were left out.
 */
export function colorsToAdd(palette: readonly string[], counts: ReadonlyMap<number, number>, max = MAX_INDEXED): { add: string[]; left: number } {
  const have = paletteSet(palette);
  const off = [...counts].filter(([c]) => !have.has(c)).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  const room = Math.max(0, max - palette.length);
  return { add: off.slice(0, room).map(([c]) => hexOf(c)), left: Math.max(0, off.length - room) };
}

/**
 * Colours to add to a palette (a harmony's, say), in their order and once each, leaving out the ones it has, as many
 * as fit under `max`. Returns them and how many new colours were left out.
 */
export function newColorsFor(palette: readonly string[], colors: readonly RGB[], max = MAX_INDEXED): { add: string[]; left: number } {
  const rank = new Map<number, number>();
  colors.forEach((c, i) => {
    const k = packRGB(c);
    if (!rank.has(k)) rank.set(k, colors.length - i);
  });
  return colorsToAdd(palette, rank, max);
}

// ---------- writing palette places ----------

/** How to write pixels as palette places: the palette, and the place that stands for clear pixels. */
export interface IndexedPlan {
  /** The file's palette: the document's in its order, then a clear entry when transparency needed one of its own. */
  colors: RGB[];
  /** The place that stands for clear pixels; -1 when none is needed. */
  transparent: number;
  /** True when `transparent` is an entry added after the palette. */
  added: boolean;
}

/**
 * Plans writing pixels with a palette exactly: its colours stay in their places, and clear pixels get a place of their
 * own. That is `hint` (the transparent index of the Aseprite file the document came from) when no solid pixel needs it,
 * else an entry added after the palette while there's room, else the first place no solid pixel needs. `clear`: the
 * file needs a transparent place whatever the pixels (Aseprite). null when there is no room: 256 colours, all in use.
 */
export function planIndexed(palette: readonly string[], images: readonly Pixels[], o: { hint?: number | null; clear?: boolean } = {}): IndexedPlan | null {
  const colors = paletteColors(palette).slice(0, MAX_INDEXED);
  const solid = new Set<number>();
  let clear = !!o.clear;
  for (const img of images) {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < ALPHA_CUT) clear = true;
      else solid.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    }
  }
  if (!clear && colors.length) return { colors, transparent: -1, added: false };
  const all = new PaletteIndex(colors);
  const used = new Set<number>();
  for (const c of solid) used.add(all.of(c));
  const copies = new Map<number, number>();
  for (const c of colors) copies.set(packRGB(c), (copies.get(packRGB(c)) ?? 0) + 1);
  // a place is free when no solid pixel needs it: unused, or a colour that has another place too
  const free = (t: number) => !used.has(t) || copies.get(packRGB(colors[t]))! > 1;
  const hint = o.hint ?? -1;
  if (hint >= 0 && hint < colors.length && free(hint)) return { colors, transparent: hint, added: false };
  if (colors.length < MAX_INDEXED) return { colors: [...colors, { r: 0, g: 0, b: 0 }], transparent: colors.length, added: true };
  for (let t = 0; t < colors.length; t++) if (free(t)) return { colors, transparent: t, added: false };
  return null;
}

/** Pixels as palette places, one byte each, as the plan has them: clear pixels at its transparent place. */
export function indexPixels(img: Pixels, plan: IndexedPlan): Uint8Array {
  const idx = new PaletteIndex(plan.colors, plan.transparent);
  const d = img.data;
  const out = new Uint8Array(img.width * img.height);
  const clear = Math.max(0, plan.transparent);
  let lastIn = -1;
  let lastOut = 0;
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    if (d[i + 3] < ALPHA_CUT) {
      out[p] = clear;
      continue;
    }
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    if (c !== lastIn) {
      lastIn = c;
      lastOut = Math.max(0, idx.of(c));
    }
    out[p] = lastOut;
  }
  return out;
}

/** The plan's palette as '#rrggbb' codes, with '#rrggbb00' for an added clear entry (Aseprite keeps its alpha). */
export function planColors(plan: IndexedPlan): string[] {
  return plan.colors.map((c, i) => (plan.added && i === plan.transparent ? `${toHex(c)}00` : toHex(c)));
}

/**
 * The palette of an Indexed Color file, ready for a document: '#rrggbb' codes place for place, without a clear entry
 * added after the palette for transparency (the transparent index, last, fully clear), which writing puts back.
 */
export function openedPalette(colors: readonly string[], transparent: number): string[] {
  let list = colors.slice(0, MAX_INDEXED);
  const last = list.length - 1;
  if (transparent === last && /^#[0-9a-f]{6}00$/i.test(list[last] ?? '')) list = list.slice(0, last);
  return list.map((c) => (parseHex(c.slice(0, 7)) ? c.slice(0, 7).toLowerCase() : '#000000'));
}
