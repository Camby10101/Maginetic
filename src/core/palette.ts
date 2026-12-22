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
  // game consoles and computers
  p('gb-bgb', 'Game Boy (BGB)', '081820 346856 88c070 e0f8d0'),
  p('nes', 'NES', '000000 fcfcfc f8f8f8 bcbcbc 7c7c7c a4e4fc 3cbcfc 0078f8 0000fc b8b8f8 6888fc 0058f8 0000bc d8b8f8 9878f8 6844fc 4428bc f8b8f8 f878f8 d800cc 940084 f8a4c0 f85898 e40058 a80020 f0d0b0 f87858 f83800 a81000 fce0a8 fca044 e45c10 881400 f8d878 f8b800 ac7c00 503000 d8f878 b8f818 00b800 007800 b8f8b8 58d854 00a800 006800 b8f8d8 58f898 00a844 005800 00fcfc 00e8d8 008888 004058 f8d8f8 787878'),
  p('c64', 'Commodore 64', '000000 626262 898989 adadad ffffff 9f4e44 cb7e75 6d5412 a1683c c9d487 9ae29b 5cab5e 6abfc6 887ecb 50459b a057a3'),
  p('zx', 'ZX Spectrum', '000000 0000d8 0000ff d80000 ff0000 d800d8 ff00ff 00d800 00ff00 00d8d8 00ffff d8d800 ffff00 d8d8d8 ffffff'),
  // popular Lospec palettes
  p('aap64', 'AAP-64', '060608 141013 3b1725 73172d b4202a df3e23 fa6a0a f9a31b ffd541 fffc40 d6f264 9cdb43 59c135 14a02e 1a7a3e 24523b 122020 143464 285cc4 249fde 20d6c7 a6fcdb ffffff fef3c0 fad6b8 f5a097 e86a73 bc4a9b 793a80 403353 242234 221c1a 322b28 71413b bb7547 dba463 f4d29c dae0ea b3b9d1 8b93af 6d758d 4a5462 333941 422433 5b3138 8e5252 ba756a e9b5a3 e3e6ff b9bffb 849be4 588dbe 477d85 23674e 328464 5daf8d 92dcba cdf7e2 e4d2aa c7b08b a08662 796755 5a4e44 423934'),
  p('resurrect64', 'Resurrect 64', '2e222f 3e3546 625565 966c6c ab947a 694f62 7f708a 9babb2 c7dcd0 ffffff 6e2727 b33831 ea4f36 f57d4a ae2334 e83b3b fb6b1d f79617 f9c22b 7a3045 9e4539 cd683d e6904e fbb954 4c3e24 676633 a2a947 d5e04b fbff86 165a4c 239063 1ebc73 91db69 cddf6c 313638 374e4a 547e64 92a984 b2ba90 0b5e65 0b8a8f 0eaf9b 30e1b9 8ff8e2 323353 484a77 4d65b4 4d9be6 8fd3ff 45293f 6b3e75 905ea9 a884f3 eaaded 753c54 a24b6f cf657f ed8099 831c5d c32454 f04f78 f68181 fca790 fdcbb0'),
  p('slso8', 'SLSO8', '0d2b45 203c56 544e68 8d697a d08159 ffaa5e ffd4a3 ffecd6'),
  p('nyx8', 'Nyx8', '08141e 0f2a3f 20394f f6d6bd c3a38a 997577 816271 4e495f'),
  p('ammo8', 'Ammo-8', '040c06 112318 1e3a29 305d42 4d8061 89a257 bedc7f eeffcc'),
  p('oil6', 'Oil 6', 'fbf5ef f2d3ab c69fa5 8b6d9c 494d7e 272744'),
  p('twilight5', 'Twilight 5', 'fbbbad ee8695 4a7a96 333f58 292831'),
  p('hollow', 'Hollow', '0f0f1b 565a75 c6b7be fafbf6'),
  p('demichrome', '2bit Demichrome', '211e20 555568 a0a08b e9efec'),
];

/** Where each group of presets starts in the list, for separators in menus. */
export const PRESET_GROUP_STARTS = new Set(['default', 'gb-bgb', 'aap64']);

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

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Ordered dither pattern: whether the pixel at (x, y) is painted at coverage `level` (0–1). Patterns line up across the
 * whole canvas; 0.5 is a checkerboard, 0.25 every other pixel of every other row.
 */
export function ditherOn(level: number, x: number, y: number): boolean {
  return BAYER4[((y & 3) << 2) | (x & 3)] < Math.round(level * 16);
}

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

/** The palette slug in "slso8", "SLSO8" or a lospec.com palette address. */
export function lospecSlug(text: string): string | null {
  const t = text.trim();
  const m = /lospec\.com\/palette-list\/([a-z0-9-]+)/i.exec(t);
  const slug = (m ? m[1] : t).toLowerCase().replace(/\.json$/, '').replace(/[\s_]+/g, '-');
  return /^[a-z0-9-]{1,80}$/.test(slug) ? slug : null;
}
