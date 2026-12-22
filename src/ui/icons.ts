// Renders the ASCII pixel icons in icon-data.ts as crisp, theme-aware SVG.
// Each colour becomes one <path> made of merged horizontal runs.
import { ICON_ART, ICON_PALETTES } from './icon-data';

const NS = 'http://www.w3.org/2000/svg';

export const ICON_COLORS: Record<string, string> = {
  '#': 'var(--ic-main, var(--c-icon))',
  a: 'var(--ic-acc, var(--c-accent))',
  w: 'var(--ic-hi, var(--c-icon-hi))',
  d: 'var(--ic-lo, var(--c-icon-lo))',
  k: '#0b0b0f',
  W: '#ffffff',
  r: '#ff5d5d',
  g: '#5ee08c',
  b: '#5aa9ff',
  y: '#ffd84d',
  o: '#ff9a3c',
  p: '#c77dff',
};

interface Compiled {
  size: number;
  /** [fill, path] pairs. */
  paths: [string, string][];
}

const cache = new Map<string, Compiled>();

function compile(name: string): Compiled {
  const hit = cache.get(name);
  if (hit) return hit;
  const rows = ICON_ART[name] ?? ICON_ART.dot;
  const colors = ICON_PALETTES[name] ?? ICON_COLORS;
  const size = rows.length;
  const byColor = new Map<string, string>();
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      const fill = colors[ch];
      if (!fill) {
        x++;
        continue;
      }
      let x2 = x + 1;
      while (x2 < row.length && row[x2] === ch) x2++;
      byColor.set(fill, (byColor.get(fill) ?? '') + `M${x} ${y}h${x2 - x}v1h${x - x2}z`);
      x = x2;
    }
  });
  const c: Compiled = { size, paths: [...byColor.entries()] };
  cache.set(name, c);
  return c;
}

/**
 * Creates an icon. `scale` multiplies the icon's native size (16 or 8 pixels).
 * The CSS variable --ipx keeps each icon pixel on whole device pixels.
 */
export function icon(name: string, scale = 1): SVGSVGElement {
  const c = compile(name);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${c.size} ${c.size}`);
  svg.setAttribute('class', 'px-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.setProperty('--n', String(c.size * scale));
  for (const [fill, d] of c.paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.style.fill = fill;
    svg.appendChild(p);
  }
  return svg;
}

export const hasIcon = (name: string) => name in ICON_ART;

/**
 * Draws an icon into a 2D canvas at an integer scale (used for cursors and the welcome logo).
 * `colors` overrides the icon's colours; icons with their own palette (the logo) need none.
 */
export function drawIcon(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale: number, colors: Record<string, string> = {}) {
  const rows = ICON_ART[name];
  if (!rows) return;
  const own = ICON_PALETTES[name];
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row[rx];
      const fixed = own ? own[ch] : ch in ICON_COLORS && !ICON_COLORS[ch].startsWith('var') ? ICON_COLORS[ch] : null;
      const col = colors[ch] ?? fixed;
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x + rx * scale, y + ry * scale, scale, scale);
    }
  });
}

/** Development check: every icon must be square with rows of equal length. */
export function validateIcons(): string[] {
  const problems: string[] = [];
  for (const [name, rows] of Object.entries(ICON_ART)) {
    const n = rows.length;
    rows.forEach((r, i) => {
      if (r.length !== n) problems.push(`${name}: row ${i} has ${r.length} px, expected ${n}`);
    });
  }
  return problems;
}
