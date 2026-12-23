// Type layer effects: an outline drawn outside the letters and a drop shadow under them.
// Pure pixel maths on RGBA data (no canvas), so rendering and the unit tests share it.
import { parseHex, type RGB } from './color';
import type { TextStyle } from './layer';

type TextFx = Pick<TextStyle, 'outline' | 'outlineColor' | 'shadow' | 'shadowX' | 'shadowY' | 'shadowColor'>;

/** The widest outline the Type tool offers; scaling the image can make one wider (up to 16). */
export const MAX_OUTLINE = 4;
/** How far the Type tool moves a shadow, either way. */
export const MAX_SHADOW_OFFSET = 16;

const int = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

/** Outline width in pixels; 0 when there is none. */
export function outlineWidth(s: TextFx): number {
  return int(s.outline ?? 0, 0, 16, 0);
}

/** The shadow's offset, or null when the style has no shadow. */
export function shadowOffset(s: TextFx): { x: number; y: number } | null {
  if (!s.shadow) return null;
  return { x: int(s.shadowX ?? 1, -64, 64, 1), y: int(s.shadowY ?? 1, -64, 64, 1) };
}

export const hasTextFx = (s: TextFx) => outlineWidth(s) > 0 || !!s.shadow;

/** The outline and shadow of text scaled by k (Image Size), so they keep their proportions. */
export function scaledTextFx(s: TextFx, k: number): TextFx {
  const o: TextFx = {};
  const w = outlineWidth(s);
  if (w) o.outline = Math.max(1, Math.min(16, Math.round(w * k)));
  const sh = shadowOffset(s);
  if (sh) {
    // Like the outline, a shadow keeps at least 1 px each way it falls, and rounds the same up-left as
    // down-right: Math.round kept a (1, 1) shadow at 50% but put a (-1, -1) one under the letters, out of sight.
    const off = (v: number) => (v ? Math.sign(v) * Math.max(1, Math.min(64, Math.round(Math.abs(v) * k))) : 0);
    o.shadowX = off(sh.x);
    o.shadowY = off(sh.y);
  }
  return o;
}

/** Extra room the outline and shadow need around the letters, in pixels, on every side. */
export function textFxMargin(s: TextFx): number {
  const sh = shadowOffset(s);
  return outlineWidth(s) + (sh ? Math.max(Math.abs(sh.x), Math.abs(sh.y)) : 0);
}

const colorOf = (hex: string | undefined): RGB => (hex && parseHex(hex)) || { r: 0, g: 0, b: 0 };

/**
 * Grows an alpha map by a round brush of radius r + 0.5 (a 3×3 square at 1, a disc after that):
 * each pixel takes the strongest alpha within reach, so smooth letters keep smooth edges and
 * crisp ones stay crisp.
 */
export function dilateAlpha(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return a.slice();
  // rows[k]: the strongest alpha within k pixels left or right
  const rows: Uint8Array[] = [a];
  for (let k = 1; k <= r; k++) {
    const prev = rows[k - 1];
    const next = prev.slice();
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let x = 0; x < w; x++) {
        let v = next[o + x];
        if (x - k >= 0 && a[o + x - k] > v) v = a[o + x - k];
        if (x + k < w && a[o + x + k] > v) v = a[o + x + k];
        next[o + x] = v;
      }
    }
    rows.push(next);
  }
  const out = new Uint8Array(w * h);
  const R2 = (r + 0.5) * (r + 0.5);
  for (let dy = -r; dy <= r; dy++) {
    const src = rows[Math.floor(Math.sqrt(R2 - dy * dy))];
    for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) {
      const o = y * w;
      const s = (y + dy) * w;
      for (let x = 0; x < w; x++) if (src[s + x] > out[o + x]) out[o + x] = src[s + x];
    }
  }
  return out;
}

/** Puts colour c at alpha a under pixel j (byte index): what's already there stays on top. */
function under(d: Uint8ClampedArray, j: number, c: RGB, a: number) {
  if (!a) return;
  const ta = d[j + 3];
  if (ta === 255) return;
  if (ta === 0) {
    d[j] = c.r;
    d[j + 1] = c.g;
    d[j + 2] = c.b;
    d[j + 3] = a;
    return;
  }
  const t = ta / 255;
  const b = (a / 255) * (1 - t);
  const oa = t + b;
  d[j] = Math.round((d[j] * t + c.r * b) / oa);
  d[j + 1] = Math.round((d[j + 1] * t + c.g * b) / oa);
  d[j + 2] = Math.round((d[j + 2] * t + c.b * b) / oa);
  d[j + 3] = Math.round(oa * 255);
}

/**
 * Adds a type layer's outline and shadow to its rendered letters, in place. The letters need
 * textFxMargin(s) of empty room around them. The outline goes under the letters, outside them;
 * the shadow is the letters and outline again, moved by its offset, under both.
 */
export function applyTextFx(img: ImageData, s: TextFx): void {
  const r = outlineWidth(s);
  const sh = shadowOffset(s);
  if (!r && !sh) return;
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const alpha = () => {
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = d[i * 4 + 3];
    return a;
  };
  if (r > 0) {
    const ring = dilateAlpha(alpha(), w, h, r);
    const c = colorOf(s.outlineColor);
    for (let i = 0; i < n; i++) under(d, i * 4, c, ring[i]);
  }
  if (sh) {
    const a = alpha();
    const c = colorOf(s.shadowColor);
    for (let y = Math.max(0, sh.y); y < Math.min(h, h + sh.y); y++) {
      for (let x = Math.max(0, sh.x); x < Math.min(w, w + sh.x); x++) under(d, (y * w + x) * 4, c, a[(y - sh.y) * w + x - sh.x]);
    }
  }
}
