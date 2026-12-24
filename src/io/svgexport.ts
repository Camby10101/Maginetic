// Export as SVG (File › Export): the picture as crisp pixel squares. A run of pixels of one color along a row becomes
// one rectangle, and the same run in the rows below is stacked into it, so flat areas take few rectangles. With one
// group per layer, each layer is a <g> of its own (layer groups nest as groups). Pure: no DOM (app/svg.ts renders the
// layers and writes the file).

/** A rectangle of pixels of one color: its place and size in document pixels, its color (0xrrggbb) and alpha (1–255). */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rgb: number;
  a: number;
}

/** A layer or layer group in the SVG: a layer has rectangles, a group the layers inside it (bottom first). */
export interface SvgLayer {
  name: string;
  rects: PixelRect[];
  children: SvgLayer[];
}

/**
 * The rectangles that draw a picture's pixels (RGBA, `width` × `height`): runs of one color along each row, each
 * stacked onto the run of the same place, width and color in the row above. See-through pixels are left out.
 */
export function pixelRects(data: ArrayLike<number>, width: number, height: number): PixelRect[] {
  const out: PixelRect[] = [];
  let above = new Map<string, PixelRect>();
  for (let y = 0; y < height; y++) {
    const here = new Map<string, PixelRect>();
    let x = 0;
    while (x < width) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (!a) {
        x++;
        continue;
      }
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      let end = x + 1;
      for (let j = i + 4; end < width && data[j] === r && data[j + 1] === g && data[j + 2] === b && data[j + 3] === a; j += 4) end++;
      const rgb = (r << 16) | (g << 8) | b;
      const key = `${x},${end - x},${rgb},${a}`;
      let rect = above.get(key);
      if (rect) rect.h++;
      else {
        rect = { x, y, w: end - x, h: 1, rgb, a };
        out.push(rect);
      }
      here.set(key, rect);
      x = end;
    }
    above = here;
  }
  return out;
}

const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`;

/** One rectangle as an SVG element; see-through pixels get a fill-opacity. */
function rectTag(r: PixelRect): string {
  const opacity = r.a < 255 ? ` fill-opacity="${+(r.a / 255).toFixed(3)}"` : '';
  return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${hex(r.rgb)}"${opacity}/>`;
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A layer's name as an id an SVG can hold: letters, digits, - _ and . only, not starting with a digit, and unique. */
function layerId(name: string, used: Set<string>): string {
  let base = name.trim().replace(/\s+/g, '_').replace(/[^\w.-]/g, '');
  if (!base) base = 'layer';
  if (!/^[A-Za-z_]/.test(base)) base = `_${base}`;
  let id = base;
  for (let k = 2; used.has(id.toLowerCase()); k++) id = `${base}-${k}`;
  used.add(id.toLowerCase());
  return id;
}

/**
 * The SVG file: `width` × `height` document pixels, shown `scale` times as large, drawn with crisp edges. The picture
 * is either `rects` (all layers as one) or `layers`, one group each (bottom first, as SVG paints them).
 */
export function svgDocument(o: { width: number; height: number; scale: number; rects?: PixelRect[]; layers?: SvgLayer[] }): string {
  const k = Math.max(1, Math.min(20, Math.round(o.scale) || 1));
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width * k}" height="${o.height * k}" viewBox="0 0 ${o.width} ${o.height}" shape-rendering="crispEdges">`,
  ];
  const used = new Set<string>();
  const write = (l: SvgLayer, depth: number) => {
    const pad = '  '.repeat(depth);
    lines.push(`${pad}<g id="${escapeXml(layerId(l.name, used))}">`);
    for (const r of l.rects) lines.push(`${pad}  ${rectTag(r)}`);
    for (const c of l.children) write(c, depth + 1);
    lines.push(`${pad}</g>`);
  };
  if (o.layers) for (const l of o.layers) write(l, 1);
  else for (const r of o.rects ?? []) lines.push(`  ${rectTag(r)}`);
  lines.push('</svg>', '');
  return lines.join('\n');
}
