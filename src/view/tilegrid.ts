// The active tilemap layer's grid, dashed over the canvas while that layer is active, so the cells
// its tiles fill are plain to see.
import type { Ctx } from '../core/canvas';
import type { Doc } from '../core/doc';

const mod = (a: number, m: number) => ((a % m) + m) % m;

/**
 * Draws the grid over the visible part (vx0, vy0)–(vx1, vy1) of the canvas. ctx is in device pixels
 * with the canvas at (ox, oy) to (x1, y1), a pixel zx device pixels across and zy down (the pixel ratio),
 * s device pixels a line; W × H is the view's size.
 */
export function drawTilemapGrid(
  ctx: Ctx,
  d: Doc,
  o: { ox: number; oy: number; x1: number; y1: number; zx: number; zy: number; s: number; vx0: number; vy0: number; vx1: number; vy1: number; W: number; H: number; color: string },
) {
  const l = d.activeRaster;
  const tm = l?.tilemap;
  if (!l || !tm || !l.visible) return;
  const tw = tm.tileW;
  const th = tm.tileH;
  // lines a few device pixels apart would only wash the picture over
  if (Math.min(o.zx * tw, o.zy * th) < 4 || o.vx1 <= o.vx0 || o.vy1 <= o.vy0) return;
  const top = Math.max(0, o.oy);
  const bottom = Math.min(o.H, o.y1);
  const left = Math.max(0, o.ox);
  const right = Math.min(o.W, o.x1);
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = o.color;
  ctx.lineWidth = o.s;
  ctx.setLineDash([3 * o.s, 3 * o.s]);
  ctx.beginPath();
  const fx = mod(tm.ox, tw);
  const fy = mod(tm.oy, th);
  for (let x = Math.ceil((o.vx0 - fx) / tw) * tw + fx; x <= o.vx1; x += tw) {
    const sx = Math.round(o.ox + x * o.zx) + o.s / 2;
    ctx.moveTo(sx, top);
    ctx.lineTo(sx, bottom);
  }
  for (let y = Math.ceil((o.vy0 - fy) / th) * th + fy; y <= o.vy1; y += th) {
    const sy = Math.round(o.oy + y * o.zy) + o.s / 2;
    ctx.moveTo(left, sy);
    ctx.lineTo(right, sy);
  }
  ctx.stroke();
  ctx.restore();
}
