// Pixel-art mouse cursors built from the icon set (black ink with a white outline).
import { ICON_ART } from '../ui/icon-data';

const cache = new Map<string, string>();

function render(name: string, scale: number): string {
  const rows = ICON_ART[name];
  const n = rows.length;
  const size = (n + 2) * scale;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && rows[y][x] !== '.';
  // white outline
  ctx.fillStyle = '#ffffff';
  for (let y = -1; y <= n; y++)
    for (let x = -1; x <= n; x++) {
      if (ink(x, y)) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (ink(x + dx, y + dy)) near = true;
      if (near) ctx.fillRect((x + 1) * scale, (y + 1) * scale, scale, scale);
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      ctx.fillStyle = ch === 'w' || ch === 'W' ? '#ffffff' : ch === 'a' ? '#4a4a4a' : '#000000';
      ctx.fillRect((x + 1) * scale, (y + 1) * scale, scale, scale);
    }
  return c.toDataURL('image/png');
}

/** CSS cursor from an icon; (hx, hy) is the hotspot in icon pixels. */
export function pixelCursor(name: string, hx: number, hy: number, fallback = 'crosshair'): string {
  const key = `${name}:${hx}:${hy}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!ICON_ART[name]) return fallback;
  const one = render(name, 1);
  const two = render(name, 2);
  const css = `-webkit-image-set(url(${one}) 1x, url(${two}) 2x) ${hx + 1} ${hy + 1}, ${fallback}`;
  cache.set(key, css);
  return css;
}
