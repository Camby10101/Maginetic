// Palettes for pixel art: presets, nearest-colour matching, colour reduction with dithering,
// palette generation (median cut) and .gpl / .hex import and export.
import { parseHex, toHex, type RGB } from './color';

export interface Palette {
  id: string;
  name: string;
  colors: string[];
}

const p = (id: string, name: string, hex: string): Palette => ({ id, name, colors: hex.trim().split(/\s+/).map((h) => `#${h.toLowerCase()}`) });

export const PRESET_PALETTES: Palette[] = [
  p('default', 'Basic', '000000 404040 808080 c0c0c0 ffffff ff0000 ff8000 ffff00 80ff00 00ff00 00ff80 00ffff 0080ff 0000ff 8000ff ff00ff ff0080 800000 804000 808000 008000 008080 000080 800080'),
  p('pico8', 'PICO-8', '000000 1D2B53 7E2553 008751 AB5236 5F574F C2C3C7 FFF1E8 FF004D FFA300 FFEC27 00E436 29ADFF 83769C FF77A8 FFCCAA'),
  p('db16', 'DawnBringer 16', '140c1c 442434 30346d 4e4a4e 854c30 346524 d04648 757161 597dce d27d2c 8595a1 6daa2c d2aa99 6dc2ca dad45e deeed6'),
  p('db32', 'DawnBringer 32', '000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30'),
  p('sweetie16', 'Sweetie 16', '1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57'),
  p('endesga32', 'Endesga 32', 'be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e 124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569'),
  p('gameboy', 'Game Boy', '0f380f 306230 8bac0f 9bbc0f'),
  p('cga', 'CGA 16', '000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff'),
  p('gray8', 'Grayscale 8', '000000 242424 494949 6d6d6d 929292 b6b6b6 dbdbdb ffffff'),
];

export function paletteById(id: string): Palette | undefined {
  return PRESET_PALETTES.find((x) => x.id === id);
}

export const toRGBs = (colors: string[]): RGB[] => colors.map((c) => parseHex(c)).filter((c): c is RGB => !!c);

/** Perceptual-ish RGB distance ("redmean"). */
export function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

/** Finds the nearest palette entry; results are cached per colour. */
export class Matcher {
  private cache = new Map<number, number>();
  constructor(readonly pal: RGB[]) {}

  nearest(r: number, g: number, b: number): number {
    r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    const key = (r << 16) | (g << 8) | b;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0;
    let bd = Infinity;
    const pal = this.pal;
    for (let i = 0; i < pal.length; i++) {
      const c = pal[i];
      const d = colorDistance(r, g, b, c.r, c.g, c.b);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (this.cache.size > 250000) this.cache.clear();
    this.cache.set(key, best);
    return best;
  }
}

export const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

export type Dither = 'none' | 'ordered' | 'floyd';

export interface QuantizeOptions {
  dither: Dither;
  /** 0..1, how strong ordered dithering is. */
  strength?: number;
  /** Alpha below this becomes transparent, above it opaque. 0 keeps alpha unchanged. */
  alphaThreshold?: number;
  /** Doc position of the image, so ordered dither patterns line up across edits. */
  ox?: number;
  oy?: number;
}

/** Maps every pixel to the nearest palette colour (in place). */
export function quantize(img: ImageData, pal: RGB[], o: QuantizeOptions) {
  if (!pal.length) return;
  const { width: w, height: h, data: d } = img;
  const m = new Matcher(pal);
  const at = o.alphaThreshold ?? 128;
  const fixAlpha = (i: number) => {
    if (at > 0) d[i + 3] = d[i + 3] >= at ? 255 : 0;
  };
  if (o.dither === 'floyd') {
    const err = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const e = (y * w + x) * 3;
        fixAlpha(i);
        if (d[i + 3] === 0) continue;
        const r = d[i] + err[e];
        const g = d[i + 1] + err[e + 1];
        const b = d[i + 2] + err[e + 2];
        const c = pal[m.nearest(Math.round(r), Math.round(g), Math.round(b))];
        d[i] = c.r;
        d[i + 1] = c.g;
        d[i + 2] = c.b;
        const er = r - c.r;
        const eg = g - c.g;
        const eb = b - c.b;
        const spread = (xx: number, yy: number, f: number) => {
          if (xx < 0 || xx >= w || yy >= h) return;
          const k = (yy * w + xx) * 3;
          err[k] += er * f;
          err[k + 1] += eg * f;
          err[k + 2] += eb * f;
        };
        spread(x + 1, y, 7 / 16);
        spread(x - 1, y + 1, 3 / 16);
        spread(x, y + 1, 5 / 16);
        spread(x + 1, y + 1, 1 / 16);
      }
    }
    return;
  }
  const spread = o.dither === 'ordered' ? 64 * (o.strength ?? 0.5) : 0;
  const ox = o.ox ?? 0;
  const oy = o.oy ?? 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      fixAlpha(i);
      if (d[i + 3] === 0) continue;
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];
      if (spread) {
        const t = (BAYER8[(((y + oy) & 7) << 3) | ((x + ox) & 7)] / 64 - 0.5) * spread;
        r += t;
        g += t;
        b += t;
      }
      const c = pal[m.nearest(Math.round(r), Math.round(g), Math.round(b))];
      d[i] = c.r;
      d[i + 1] = c.g;
      d[i + 2] = c.b;
    }
  }
}

/** Builds a palette of up to n colours from an image (median cut). */
export function medianCut(img: ImageData, n: number): RGB[] {
  const d = img.data;
  const total = d.length / 4;
  const step = Math.max(1, Math.floor(total / 120000));
  const px: number[] = [];
  for (let i = 0; i < total; i += step) {
    const k = i * 4;
    if (d[k + 3] < 128) continue;
    px.push((d[k] << 16) | (d[k + 1] << 8) | d[k + 2]);
  }
  if (!px.length) return [];
  type Box = number[];
  const ch = (c: number, k: number) => (c >> (16 - k * 8)) & 255;
  const range = (b: Box): [number, number] => {
    let best = 0;
    let bestR = -1;
    for (let k = 0; k < 3; k++) {
      let lo = 255;
      let hi = 0;
      for (const c of b) {
        const v = ch(c, k);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > bestR) {
        bestR = hi - lo;
        best = k;
      }
    }
    return [best, bestR];
  };
  let boxes: Box[] = [px];
  while (boxes.length < n) {
    let bi = -1;
    let br = 0;
    boxes.forEach((b, i) => {
      const [, r] = range(b);
      const score = r * Math.sqrt(b.length);
      if (b.length > 1 && score > br) {
        br = score;
        bi = i;
      }
    });
    if (bi < 0) break;
    const b = boxes[bi];
    const [k] = range(b);
    b.sort((x, y) => ch(x, k) - ch(y, k));
    const mid = b.length >> 1;
    boxes = [...boxes.slice(0, bi), b.slice(0, mid), b.slice(mid), ...boxes.slice(bi + 1)];
  }
  return boxes.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const c of b) {
      r += ch(c, 0);
      g += ch(c, 1);
      bl += ch(c, 2);
    }
    return { r: Math.round(r / b.length), g: Math.round(g / b.length), b: Math.round(bl / b.length) };
  });
}

/** Counts distinct opaque colours (stops counting at `limit`). */
export function countColors(img: ImageData, limit = 100000): number {
  const seen = new Set<number>();
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    if (seen.size >= limit) break;
  }
  return seen.size;
}

/** Distinct colours used in an image, most common first. */
export function extractColors(img: ImageData, max = 256): string[] {
  const counts = new Map<number, number>();
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    counts.set(c, (counts.get(c) ?? 0) + 1);
    if (counts.size > 4096) break;
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([c]) => toHex({ r: (c >> 16) & 255, g: (c >> 8) & 255, b: c & 255 }));
}

// ---------- files ----------

/** Reads GIMP .gpl, plain hex lists (.hex / .txt) or Paint.NET palettes. */
export function parsePaletteFile(text: string): { name: string; colors: string[] } {
  const lines = text.split(/\r?\n/);
  let name = 'Imported';
  const colors: string[] = [];
  if (/^GIMP Palette/i.test(lines[0] ?? '')) {
    for (const line of lines.slice(1)) {
      const nm = /^Name:\s*(.+)$/i.exec(line);
      if (nm) {
        name = nm[1].trim();
        continue;
      }
      const m = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/.exec(line);
      if (m) colors.push(toHex({ r: +m[1], g: +m[2], b: +m[3] }));
    }
  } else {
    for (const line of lines) {
      const t = line.trim();
      if (!t || t.startsWith(';') || t.startsWith('//')) continue;
      for (const tok of t.split(/[\s,]+/)) {
        // Paint.NET uses AARRGGBB
        const hex = tok.replace(/^#/, '');
        const c = /^[0-9a-f]{8}$/i.test(hex) ? parseHex(hex.slice(2)) : parseHex(hex);
        if (c) colors.push(toHex(c));
      }
    }
  }
  return { name, colors: colors.slice(0, 1024) };
}

export function toGPL(name: string, colors: string[]): string {
  const rows = toRGBs(colors).map((c) => `${String(c.r).padStart(3)} ${String(c.g).padStart(3)} ${String(c.b).padStart(3)}\t${toHex(c)}`);
  return `GIMP Palette\nName: ${name}\nColumns: 8\n#\n${rows.join('\n')}\n`;
}

export function toHexList(colors: string[]): string {
  return colors.map((c) => c.replace('#', '').toLowerCase()).join('\n') + '\n';
}
