// GPU image filters for canvas 2D: SVG filter definitions referenced through ctx.filter = 'url(#id)'.
// Chromium runs these on the GPU. All colour maths happens in sRGB, like Photoshop.

const NS = 'http://www.w3.org/2000/svg';
let host: SVGSVGElement | null = null;
const byKey = new Map<string, string>();
let counter = 0;

function ensureHost(): SVGSVGElement {
  if (host) return host;
  host = document.createElementNS(NS, 'svg');
  host.setAttribute('width', '0');
  host.setAttribute('height', '0');
  host.style.position = 'absolute';
  host.style.width = '0';
  host.style.height = '0';
  host.style.pointerEvents = 'none';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  return host;
}

/** A filter primitive: element name, attributes and optional children. */
export interface Prim {
  tag: string;
  attrs?: Record<string, string | number>;
  children?: Prim[];
}

function build(p: Prim): SVGElement {
  const el = document.createElementNS(NS, p.tag);
  for (const [k, v] of Object.entries(p.attrs ?? {})) el.setAttribute(k, String(v));
  for (const c of p.children ?? []) el.appendChild(build(c));
  return el;
}

/**
 * Returns a ctx.filter value for the given primitives. Identical definitions are shared;
 * old definitions are pruned so long sessions do not pile up DOM nodes.
 */
export function svgFilter(prims: Prim[]): string {
  const key = JSON.stringify(prims);
  const hit = byKey.get(key);
  if (hit) return hit;
  const h = ensureHost();
  const id = `mgf${++counter}`;
  const f = document.createElementNS(NS, 'filter');
  f.setAttribute('id', id);
  f.setAttribute('color-interpolation-filters', 'sRGB');
  for (const p of prims) f.appendChild(build(p));
  h.appendChild(f);
  const url = `url(#${id})`;
  byKey.set(key, url);
  if (byKey.size > 400) {
    // drop the oldest half
    const keys = [...byKey.keys()].slice(0, 200);
    for (const k of keys) {
      const u = byKey.get(k)!;
      byKey.delete(k);
      h.querySelector(u.slice(4, -1))?.remove();
    }
  }
  return url;
}

/** Formats a 256-entry 0..1 lookup table for feFunc tableValues (rounded to keep keys short). */
export function tableValues(lut: ArrayLike<number>): string {
  const out: string[] = [];
  for (let i = 0; i < lut.length; i++) out.push((Math.round(lut[i] * 10000) / 10000).toString());
  return out.join(' ');
}

/** feComponentTransfer with per-channel 256-entry tables (alpha untouched). */
export function lutPrim(r: ArrayLike<number>, g: ArrayLike<number>, b: ArrayLike<number>): Prim {
  return {
    tag: 'feComponentTransfer',
    children: [
      { tag: 'feFuncR', attrs: { type: 'table', tableValues: tableValues(r) } },
      { tag: 'feFuncG', attrs: { type: 'table', tableValues: tableValues(g) } },
      { tag: 'feFuncB', attrs: { type: 'table', tableValues: tableValues(b) } },
    ],
  };
}

export function matrixPrim(values: number[]): Prim {
  return { tag: 'feColorMatrix', attrs: { type: 'matrix', values: values.map((v) => +v.toFixed(5)).join(' ') } };
}

/** Rec. 709 luminance into all three channels. */
export const LUMA_MATRIX = [0.2126, 0.7152, 0.0722, 0, 0, 0.2126, 0.7152, 0.0722, 0, 0, 0.2126, 0.7152, 0.0722, 0, 0, 0, 0, 0, 1, 0];

/** Unsharp mask: original + amount * (original - blur). */
export function sharpenFilter(radius: number, amount: number): string {
  return svgFilter([
    { tag: 'feGaussianBlur', attrs: { in: 'SourceGraphic', stdDeviation: Math.max(0.3, radius), result: 'b' } },
    { tag: 'feComposite', attrs: { in: 'SourceGraphic', in2: 'b', operator: 'arithmetic', k1: 0, k2: 1 + amount, k3: -amount, k4: 0 } },
  ]);
}

/** Applies a filter by drawing `src` through it into a new canvas of the same size. */
export function filtered(src: CanvasImageSource & { width: number; height: number }, filter: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.filter = filter;
  ctx.drawImage(src, 0, 0);
  return c;
}
