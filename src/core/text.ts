// Renders type layers: multi-line text with alignment, spacing and optional pixel-crisp output.
import { alphaBounds, createCanvas } from './canvas';
import type { TextStyle } from './layer';
import { applyTextFx, hasTextFx, textFxMargin } from './textfx';

export const FONTS = [
  'Pixelify Sans',
  'Silkscreen',
  'Arial',
  'Segoe UI',
  'Calibri',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Cambria',
  'Courier New',
  'Consolas',
  'Impact',
  'Comic Sans MS',
];

export function fontString(s: Pick<TextStyle, 'font' | 'size' | 'bold' | 'italic'>, scale = 1): string {
  return `${s.italic ? 'italic ' : ''}${s.bold ? '700' : '400'} ${s.size * scale}px "${s.font.replace(/"/g, '')}", sans-serif`;
}

export function defaultTextStyle(): TextStyle {
  return {
    text: '',
    font: 'Arial',
    size: 48,
    bold: false,
    italic: false,
    color: { r: 0, g: 0, b: 0 },
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    antialias: true,
  };
}

export interface TextLayout {
  lines: string[];
  widths: number[];
  width: number;
  lineH: number;
  ascent: number;
  descent: number;
  pad: number;
  height: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;

export function layoutText(s: TextStyle): TextLayout {
  if (!measureCtx) measureCtx = createCanvas(4, 4).ctx;
  const ctx = measureCtx;
  ctx.font = fontString(s);
  ctx.letterSpacing = `${s.letterSpacing}px`;
  const lines = s.text.split('\n');
  const widths = lines.map((l) => ctx.measureText(l).width);
  const m = ctx.measureText('Mg');
  const ascent = m.fontBoundingBoxAscent ?? s.size * 0.8;
  const descent = m.fontBoundingBoxDescent ?? s.size * 0.2;
  const lineH = s.size * s.lineHeight;
  // room for the outline and shadow too
  const pad = Math.ceil(s.size * 0.3) + 2 + textFxMargin(s);
  const width = Math.max(1, ...widths);
  const height = Math.max(lineH, lineH * lines.length);
  return { lines, widths, width, lineH, ascent, descent, pad, height };
}

/**
 * Renders text. (ax, ay) is the anchor: the top of the first line, at the left edge,
 * centre or right edge depending on alignment. Returns the canvas and its doc position.
 */
export function renderText(s: TextStyle, ax: number, ay: number): { canvas: HTMLCanvasElement; x: number; y: number } {
  const L = layoutText(s);
  const W = Math.ceil(L.width) + L.pad * 2;
  const H = Math.ceil(L.height) + L.pad * 2;
  const left = s.align === 'left' ? ax : s.align === 'center' ? ax - L.width / 2 : ax - L.width;
  const x = Math.round(left) - L.pad;
  const y = Math.round(ay) - L.pad;
  const c = createCanvas(W, H, !s.antialias);
  const ctx = c.ctx;
  ctx.font = fontString(s);
  ctx.letterSpacing = `${s.letterSpacing}px`;
  ctx.fillStyle = `rgb(${s.color.r},${s.color.g},${s.color.b})`;
  ctx.textBaseline = 'alphabetic';
  // baseline placed like a CSS line box, so the on-canvas editor lines up exactly
  const base = (L.lineH - (L.ascent + L.descent)) / 2 + L.ascent;
  L.lines.forEach((line, i) => {
    const lw = L.widths[i];
    const off = s.align === 'left' ? 0 : s.align === 'center' ? (L.width - lw) / 2 : L.width - lw;
    const px = left + off - x;
    const py = ay - y + i * L.lineH + base;
    ctx.fillText(line, s.antialias ? px : Math.round(px), s.antialias ? py : Math.round(py));
  });
  if (!s.antialias || hasTextFx(s)) {
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    if (!s.antialias)
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] >= 110) {
          d[i] = s.color.r;
          d[i + 1] = s.color.g;
          d[i + 2] = s.color.b;
          d[i + 3] = 255;
        } else d[i + 3] = 0;
      }
    // the outline and shadow go round the (crisp) letters
    applyTextFx(img, s);
    ctx.putImageData(img, 0, 0);
  }
  return { canvas: c.canvas, x, y };
}

/** Anchor point of a type layer from its current canvas position (inverse of renderText). */
export function textAnchor(s: TextStyle, canvasX: number, canvasY: number): { x: number; y: number } {
  const L = layoutText(s);
  const left = canvasX + L.pad;
  const ax = s.align === 'left' ? left : s.align === 'center' ? left + L.width / 2 : left + L.width;
  return { x: ax, y: canvasY + L.pad };
}

/**
 * Anchor point of a type layer from its canvas. That canvas is normally just what renderText made, but it can have
 * grown (a layer mask was added, or painted past the text), and then the text is found in it by its pixels.
 */
export function layerTextAnchor(s: TextStyle, canvas: HTMLCanvasElement, canvasX: number, canvasY: number): { x: number; y: number } {
  const a = textAnchor(s, canvasX, canvasY);
  const L = layoutText(s);
  // the height doesn't depend on the font, the width does: it can only be trusted once the font has loaded
  if (canvas.height === Math.ceil(L.height) + L.pad * 2 && (canvas.width === Math.ceil(L.width) + L.pad * 2 || !fontReady(s))) return a;
  const r = renderText(s, a.x, a.y);
  const want = alphaBounds(r.canvas.getContext('2d')!.getImageData(0, 0, r.canvas.width, r.canvas.height), 0, r.x, r.y);
  const have = alphaBounds(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), 0, canvasX, canvasY);
  return want && have ? { x: a.x + have.x - want.x, y: a.y + have.y - want.y } : a;
}

function fontReady(s: TextStyle): boolean {
  try {
    return document.fonts.check(fontString(s), s.text || 'A');
  } catch {
    return true;
  }
}

/** Makes sure a web font is ready before rendering with it. */
export async function ensureFont(s: TextStyle) {
  try {
    await document.fonts.load(fontString(s), s.text || 'A');
  } catch {
    /* system fonts need no loading */
  }
}
