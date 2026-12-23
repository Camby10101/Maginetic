// Colours as hex codes, for the clipboard and the Swatches filter: #rrggbb, or #rrggbbaa when not opaque.
import type { RGB, RGBA } from './color';

const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** A colour's hex code: #rrggbb, or #rrggbbaa when its alpha is below 255. */
export function hexCode(c: RGB & { a?: number }): string {
  const a = c.a ?? 255;
  return `#${byte(c.r)}${byte(c.g)}${byte(c.b)}${a < 255 ? byte(a) : ''}`;
}

/**
 * The colours in text that holds hex codes and nothing else: #rgb, #rrggbb or #rrggbbaa (the # may be left out of the
 * longer two), separated by spaces, commas, semicolons or new lines. Null when anything else is in the text.
 */
export function parseHexCodes(text: string): RGBA[] | null {
  const parts = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (!parts.length || parts.length > 1024) return null;
  const out: RGBA[] = [];
  for (const p of parts) {
    const m = /^(?:#([0-9a-f]{3})|#?([0-9a-f]{6}|[0-9a-f]{8}))$/i.exec(p);
    if (!m) return null;
    const t = m[1] ? [...m[1]].map((ch) => ch + ch).join('') : m[2];
    const at = (i: number) => parseInt(t.slice(i, i + 2), 16);
    out.push({ r: at(0), g: at(2), b: at(4), a: t.length === 8 ? at(6) : 255 });
  }
  return out;
}

/** Whether a colour's hex code fits a filter: digits anywhere in it ("2b3"), or its start when the filter has a # ("#1a"). */
export function hexMatches(hex: string, filter: string): boolean {
  const q = filter.toLowerCase().replace(/\s+/g, '');
  const code = hex.toLowerCase().replace(/^#/, '');
  if (q.startsWith('#')) return code.startsWith(q.slice(1));
  return code.includes(q);
}
