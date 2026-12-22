// Bitmap fonts for games: glyphs cut from a grid of characters drawn on the canvas, written as an AngelCode BMFont
// descriptor next to the image: text (.fnt) for Godot, LÖVE, libGDX and MonoGame, or XML for Phaser.
import type { Img } from '../core/pixelscale';

/** Printable ASCII, space to tilde: the usual order of a font sheet. */
export const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

export interface Glyph {
  /** Unicode code point. */
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  xoffset: number;
  yoffset: number;
  xadvance: number;
}

export interface FontGrid {
  cellW: number;
  cellH: number;
  /** The characters in the cells, left to right and top to bottom. */
  chars: string;
  /** Every glyph as wide as its cell; otherwise trimmed to its drawn columns. */
  mono: boolean;
  /** Pixels between letters. */
  spacing: number;
  /** How far a space moves on, in proportional fonts. */
  spaceWidth: number;
}

export interface FontCut {
  glyphs: Glyph[];
  columns: number;
  rows: number;
  /** Characters whose cell is empty (left out), and characters past the last cell. */
  empty: string[];
  missing: string[];
}

/** Glyphs from a grid of cells, one character each. Empty cells drop out, except for spaces; a space is always there. */
export function cutGlyphs(img: Img, o: FontGrid): FontCut {
  const cw = Math.max(1, Math.floor(o.cellW));
  const ch = Math.max(1, Math.floor(o.cellH));
  const columns = Math.floor(img.width / cw);
  const rows = Math.floor(img.height / ch);
  const chars = [...o.chars];
  const glyphs: Glyph[] = [];
  const seen = new Set<number>();
  const empty: string[] = [];
  const missing: string[] = [];
  chars.forEach((c, k) => {
    const id = c.codePointAt(0)!;
    if (seen.has(id)) return;
    if (k >= columns * rows) {
      missing.push(c);
      return;
    }
    const cx = (k % columns) * cw;
    const cy = Math.floor(k / columns) * ch;
    let x0 = cw;
    let x1 = -1;
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++)
        if (img.data[((cy + y) * img.width + cx + x) * 4 + 3] > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
        }
    const blank = x1 < 0;
    if (blank && !/\s/u.test(c)) {
      empty.push(c);
      return;
    }
    seen.add(id);
    if (blank) glyphs.push({ id, x: cx, y: cy, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: o.mono ? cw + o.spacing : o.spaceWidth });
    else if (o.mono) glyphs.push({ id, x: cx, y: cy, width: cw, height: ch, xoffset: 0, yoffset: 0, xadvance: cw + o.spacing });
    else glyphs.push({ id, x: cx + x0, y: cy, width: x1 - x0 + 1, height: ch, xoffset: 0, yoffset: 0, xadvance: x1 - x0 + 1 + o.spacing });
  });
  if (!seen.has(32)) glyphs.unshift({ id: 32, x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: o.mono ? cw + o.spacing : o.spaceWidth });
  return { glyphs, columns, rows, empty, missing };
}

export interface FontInfo {
  face: string;
  /** The image's file name, beside the descriptor. */
  image: string;
  imageW: number;
  imageH: number;
  lineHeight: number;
  /** From the top of a line to the baseline. */
  base: number;
}

const FIELDS = ['id', 'x', 'y', 'width', 'height', 'xoffset', 'yoffset', 'xadvance'] as const;

/** BMFont's text format (.fnt). Its quoted strings can't escape a quote, so quotes in names become apostrophes. */
export function bmfontText(glyphs: Glyph[], o: FontInfo): string {
  const q = (s: string) => `"${s.replace(/["\r\n]/g, "'")}"`;
  const lines = [
    `info face=${q(o.face)} size=${o.lineHeight} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=0,0 outline=0`,
    `common lineHeight=${o.lineHeight} base=${o.base} scaleW=${o.imageW} scaleH=${o.imageH} pages=1 packed=0 alphaChnl=0 redChnl=0 greenChnl=0 blueChnl=0`,
    `page id=0 file=${q(o.image)}`,
    `chars count=${glyphs.length}`,
    ...glyphs.map((g) => `char ${FIELDS.map((f) => `${f}=${g[f]}`).join(' ')} page=0 chnl=15`),
    'kernings count=0',
    '',
  ];
  return lines.join('\n');
}

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xa = (v: string | number) => `"${String(v).replace(/[&<>"']/g, (c) => XML_ESCAPES[c])}"`;

/** BMFont's XML format, which Phaser's bitmap text loads. */
export function bmfontXml(glyphs: Glyph[], o: FontInfo): string {
  return [
    '<?xml version="1.0"?>',
    '<font>',
    `  <info face=${xa(o.face)} size=${xa(o.lineHeight)} bold="0" italic="0" charset="" unicode="1" stretchH="100" smooth="0" aa="1" padding="0,0,0,0" spacing="0,0" outline="0"/>`,
    `  <common lineHeight=${xa(o.lineHeight)} base=${xa(o.base)} scaleW=${xa(o.imageW)} scaleH=${xa(o.imageH)} pages="1" packed="0"/>`,
    '  <pages>',
    `    <page id="0" file=${xa(o.image)}/>`,
    '  </pages>',
    `  <chars count=${xa(glyphs.length)}>`,
    ...glyphs.map((g) => `    <char ${FIELDS.map((f) => `${f}=${xa(g[f])}`).join(' ')} page="0" chnl="15"/>`),
    '  </chars>',
    '</font>',
    '',
  ].join('\n');
}

/** Where each character of `text` is drawn, for previews: glyph and pen position. Unknown characters are skipped. */
export function layoutText(glyphs: Glyph[], text: string): { glyph: Glyph; x: number }[] {
  const by = new Map(glyphs.map((g) => [g.id, g]));
  const out: { glyph: Glyph; x: number }[] = [];
  let pen = 0;
  for (const c of text) {
    const g = by.get(c.codePointAt(0)!);
    if (!g) continue;
    out.push({ glyph: g, x: pen });
    pen += g.xadvance;
  }
  return out;
}
