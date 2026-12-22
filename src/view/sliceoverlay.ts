// Slices on the canvas: each slice's box on the current frame in its own colour, with its name, the lines of its
// 9-slice middle and a cross on its pivot. Drawn over the picture and under the tools' own overlays.
import type { Doc } from '../core/doc';
import { sliceAt } from '../core/slices';

type Ctx = CanvasRenderingContext2D;

interface ScreenMap {
  toScreen(x: number, y: number): { x: number; y: number };
  zoom: number;
}

/** The slice the Slices dialog is working on, drawn stronger than the rest. */
let highlighted: string | null = null;

export function highlightSlice(id: string | null) {
  highlighted = id;
}

/** `labels`: names on the boxes (left out while the view is mirrored, where they would read backwards). */
export function drawSlices(ctx: Ctx, d: Doc, v: ScreenMap, labels = true) {
  if (!d.slices.length) return;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = '10px "Cascadia Mono", Consolas, monospace';
  ctx.textBaseline = 'middle';
  // names already drawn, so boxes that start at the same corner don't hide each other's
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const s of d.slices) {
    const k = sliceAt(s, d.frameIndex);
    if (!k) continue;
    const a = v.toScreen(k.x, k.y);
    const b = v.toScreen(k.x + k.w, k.y + k.h);
    const x0 = Math.round(Math.min(a.x, b.x)) + 0.5;
    const y0 = Math.round(Math.min(a.y, b.y)) + 0.5;
    const w = Math.max(1, Math.round(Math.abs(b.x - a.x)) - 1);
    const h = Math.max(1, Math.round(Math.abs(b.y - a.y)) - 1);
    const strong = s.id === highlighted;
    ctx.setLineDash([]);
    ctx.globalAlpha = strong ? 0.24 : 0.1;
    ctx.fillStyle = s.color;
    ctx.fillRect(x0, y0, w, h);
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(x0 - 1, y0 - 1, w + 2, h + 2);
    ctx.globalAlpha = strong ? 1 : 0.9;
    ctx.strokeStyle = s.color;
    ctx.strokeRect(x0, y0, w, h);
    if (strong) ctx.strokeRect(x0 + 1, y0 + 1, Math.max(0, w - 2), Math.max(0, h - 2));

    if (k.center) {
      // the middle that stretches: lines right across the box
      const c0 = v.toScreen(k.x + k.center.x, k.y + k.center.y);
      const c1 = v.toScreen(k.x + k.center.x + k.center.w, k.y + k.center.y + k.center.h);
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (const x of [c0.x, c1.x]) {
        const sx = Math.round(x) + 0.5;
        ctx.moveTo(sx, y0);
        ctx.lineTo(sx, y0 + h);
      }
      for (const y of [c0.y, c1.y]) {
        const sy = Math.round(y) + 0.5;
        ctx.moveTo(x0, sy);
        ctx.lineTo(x0 + w, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (k.pivot) {
      // a cross on the pivot's point of the pixel grid
      const p = v.toScreen(k.x + k.pivot.x, k.y + k.pivot.y);
      const px = Math.round(p.x) + 0.5;
      const py = Math.round(p.y) + 0.5;
      const r = Math.max(4, Math.min(8, v.zoom));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px - r, py);
      ctx.lineTo(px + r, py);
      ctx.moveTo(px, py - r);
      ctx.lineTo(px, py + r);
      ctx.stroke();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (labels && (w >= 28 || strong)) {
      const text = s.name;
      const tw = Math.ceil(ctx.measureText(text).width) + 6;
      // above the box, or just inside it at the top of the view
      const ly = y0 - 7 >= 6 ? y0 - 7 : y0 + 7;
      let lx = x0 - 0.5;
      for (let tries = 0; tries < 30; tries++) {
        const hit = placed.find((r) => lx < r.x + r.w && lx + tw > r.x && ly - 6 < r.y + r.h && ly + 6 > r.y);
        if (!hit) break;
        lx = hit.x + hit.w + 2;
      }
      placed.push({ x: lx, y: ly - 6, w: tw, h: 12 });
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#000000';
      ctx.fillRect(lx, ly - 6, tw, 12);
      ctx.globalAlpha = 1;
      ctx.fillStyle = s.color;
      ctx.fillText(text, lx + 3, ly + 0.5);
    }
  }
  ctx.restore();
}
