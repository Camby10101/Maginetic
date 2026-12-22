// The base body under a new side-view character (Character Creator › Base body to draw over): the tutorials'
// see-through mannequin on a locked reference layer, posed for each move, feet on the ground line. Draw the
// character over it on Body; reference layers show while you draw and never export.
import { baseBodyFrames, type PlannedAnim } from '../app/character';
import { createCanvas } from '../core/canvas';
import type { Doc } from '../core/doc';
import { applyCel, RasterLayer } from '../core/layer';
import { ARTS, frameCount, layerPixels, type Art } from './art';

const IDLE = 'base-body-idle';
const WALK = 'base-body-walk';

/** How much the base body is enlarged on a canvas of this size: whole steps, so its pixels stay square. */
export const baseBodyScale = (w: number, h: number) => {
  const a = ARTS[IDLE];
  return a ? Math.max(1, Math.floor(Math.min(w / a.w, h / a.h))) : 1;
};

/** Where the base body goes on a canvas this size: centred, the lowest row of its feet on `ground`. */
function placement(w: number, h: number, ground: number) {
  const a = ARTS[IDLE];
  const box = a && bodyBox(a);
  if (!box) return null;
  const k = baseBodyScale(w, h);
  // centre what is drawn, not the picture
  const dx = Math.floor(w / 2 - ((box.x0 + box.x1 + 1) / 2) * k);
  const dy = ground - ((box.y1 + 1) * k - 1);
  const fits = dx + box.x0 * k >= 0 && dx + (box.x1 + 1) * k <= w && dy + box.y0 * k >= 0 && ground < h;
  return { k, dx, dy, fits };
}

/** Whether all of the base body fits on a canvas this size, standing on `ground`. */
export const baseBodyFits = (w: number, h: number, ground: number) => !!placement(w, h, ground)?.fits;

function bodyLayer(a: Art) {
  return a.layers.find((l) => l.name === 'Body') ?? a.layers[a.layers.length - 1];
}

/** The rows and columns the body covers on any frame of the idle and walk. */
function bodyBox(a: Art): { x0: number; x1: number; y0: number; y1: number } | null {
  let x0 = Infinity;
  let x1 = -1;
  let y0 = Infinity;
  let y1 = -1;
  for (const art of [a, ARTS[WALK]].filter(Boolean)) {
    const l = bodyLayer(art);
    for (const rows of l.cels) {
      rows?.forEach((r, y) => {
        for (let x = 0; x < r.length; x++) {
          if (r[x] === '.' || !(r[x] in art.palette)) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      });
    }
  }
  return x1 < 0 ? null : { x0, x1, y0, y1 };
}

/**
 * Puts the base body under a new character made by the Character Creator: one cel per frame from the moves it was
 * made with, centred, with its feet on `ground` (the row the creator's guides and shadow use). Part of the new
 * document's starting state, not an undo step. Returns false when it doesn't fit.
 */
export function addBaseBody(doc: Doc, anims: PlannedAnim[], ground: number): boolean {
  const idle = ARTS[IDLE];
  const walk = ARTS[WALK];
  const { width: w, height: h } = doc;
  const at = placement(w, h, ground);
  if (!idle || !walk || !at?.fits) return false;
  const { k, dx, dy } = at;
  const plan = baseBodyFrames(anims, frameCount(idle), frameCount(walk));

  const poses = new Map<string, HTMLCanvasElement>();
  const pose = (cycle: 'idle' | 'walk', frame: number) => {
    const key = `${cycle}:${frame}`;
    let c = poses.get(key);
    if (!c) {
      const a = cycle === 'walk' ? walk : idle;
      const small = createCanvas(a.w, a.h);
      const px = layerPixels(a, bodyLayer(a), frame);
      if (px) small.ctx.putImageData(px, 0, 0);
      c = small.canvas;
      poses.set(key, c);
    }
    return c;
  };

  const layer = new RasterLayer('Base Body', w, h);
  layer.reference = true;
  layer.locked = true;
  layer.opacity = 0.5;
  layer.animated = true;
  doc.frames.forEach((f, i) => {
    const p = plan[i] ?? { cycle: 'idle' as const, frame: 0 };
    const src = pose(p.cycle, p.frame);
    const c = createCanvas(w, h);
    c.ctx.imageSmoothingEnabled = false;
    c.ctx.drawImage(src, dx, dy, src.width * k, src.height * k);
    layer.cels.set(f.id, { canvas: c.canvas, x: 0, y: 0, mask: null, kind: 'raster', text: null });
  });
  applyCel(layer, layer.cels.get(doc.frames[doc.frameIndex].id)!);
  // just under Body, where the character is drawn over it
  const body = doc.layers.findIndex((l) => l.name === 'Body');
  doc.layers.splice(body >= 0 ? body : doc.layers.length, 0, layer);
  doc.history.clear('New');
  doc.structureChanged();
  return true;
}
