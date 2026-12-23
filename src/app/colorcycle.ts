// Pixel › Color Cycle: bakes a ramp's colours turning round into the frames of an animation, one undo step.
import { createCanvas } from '../core/canvas';
import type { RGB } from '../core/color';
import { cycleOffset, cyclePixels, rampPixelCounts, type CycleDirection } from '../core/colorcycle';
import { tagsAfterInsert, type Doc, type Frame } from '../core/doc';
import { uid } from '../core/events';
import { intersect, type Rect } from '../core/geom';
import { applyCel, celOf, cloneCel, emptyCel, isRaster, type Cel, type RasterLayer } from '../core/layer';
import { slicesAfterInsert } from '../core/slices';

export type CycleSelection = { canvas: HTMLCanvasElement; bounds: Rect } | null;

export interface CycleOptions {
  /** The ramp's colours, darkest first. */
  ramp: RGB[];
  dir: CycleDirection;
  /** Places the colours move from one frame to the next. */
  steps: number;
  /** Frames in all, counting the one it starts from. */
  frames: number;
  /** Only these pixels change (a selection cut at half strength); null for the whole layer. */
  selection: CycleSelection;
}

/** The frames a cycle of `frames` frames from the current one reaches: the last one, and how many are new. */
export function cyclePlan(doc: Doc, frames: number) {
  const first = doc.frameIndex;
  const last = first + Math.max(1, frames) - 1;
  const have = doc.frames.length - 1;
  return { first, last, existing: Math.max(0, Math.min(last, have) - first), added: Math.max(0, last - have) };
}

/** Whether pixel (x, y) of the document is selected (always, with no selection). */
function selectedAt(sel: CycleSelection, r: Rect): ((i: number) => boolean) | undefined {
  if (!sel) return undefined;
  const s = sel.canvas.getContext('2d')!.getImageData(r.x, r.y, r.w, r.h).data;
  return (i) => s[i * 4 + 3] >= 128;
}

/** How many of the layer's pixels on this frame (in the selection) have a colour of each ramp. */
export function layerRampCounts(doc: Doc, layer: RasterLayer, ramps: RGB[][], sel: CycleSelection): number[] {
  const own = { x: layer.x, y: layer.y, w: layer.canvas.width, h: layer.canvas.height };
  const r = intersect(own, sel ? sel.bounds : doc.rect);
  if (!r) return ramps.map(() => 0);
  const data = layer.ctx.getImageData(r.x - layer.x, r.y - layer.y, r.w, r.h).data;
  return rampPixelCounts(data, ramps, selectedAt(sel, r));
}

/**
 * The layer on the loaded frame becomes the start frame's pixels with the ramp turned `offset` places: all of it, or
 * inside the selection only (outside, the frame keeps its own pixels). The canvas is replaced, never changed in place.
 * The frame keeps its own mask, where it is: cels can differ in size (art moved off the canvas on one frame), so the
 * frame's canvas grows to take the start frame's pixels, mask and all, rather than taking the start frame's bounds.
 */
function cycleInto(l: RasterLayer, from: Cel, ramp: RGB[], offset: number, sel: CycleSelection) {
  const fromRect = { x: from.x, y: from.y, w: from.canvas.width, h: from.canvas.height };
  const brought = sel ? intersect(sel.bounds, fromRect) : fromRect;
  if (brought) l.ensureCovers(brought);
  const u = l.bounds();
  const out = createCanvas(u.w, u.h, true);
  if (!sel) {
    out.ctx.drawImage(from.canvas, from.x - u.x, from.y - u.y);
    const img = out.ctx.getImageData(0, 0, u.w, u.h);
    cyclePixels(img.data, ramp, offset);
    out.ctx.putImageData(img, 0, 0);
    l.setCanvas(out.canvas, u.x, u.y);
    return;
  }
  out.ctx.drawImage(l.canvas, 0, 0);
  const r = intersect(sel.bounds, u);
  if (r) {
    const img = out.ctx.getImageData(r.x - u.x, r.y - u.y, r.w, r.h);
    // outside the start frame's canvas this reads as see-through, which is what it holds there
    const src = from.canvas.getContext('2d')!.getImageData(r.x - from.x, r.y - from.y, r.w, r.h).data;
    const inside = selectedAt(sel, r)!;
    for (let i = 0; i < r.w * r.h; i++) if (inside(i)) img.data.set(src.subarray(i * 4, i * 4 + 4), i * 4);
    cyclePixels(img.data, ramp, offset, inside);
    out.ctx.putImageData(img, r.x - u.x, r.y - u.y);
  }
  l.setCanvas(out.canvas, u.x, u.y);
}

/**
 * Bakes the cycle into frames as one undo step. Frame k after the current one becomes the current frame's pixels of
 * the layer with the ramp turned cycleOffset(k) places (frames already there are replaced); frames are added after
 * the last as needed, copies of the current one. A layer that is the same on all frames becomes different on each.
 */
export function bakeColorCycle(doc: Doc, layer: RasterLayer, o: CycleOptions) {
  const n = o.ramp.length;
  doc.structural(
    'Color Cycle',
    () => {
      doc.stash();
      if (!layer.animated) doc.makeAnimated(layer, true);
      const f0 = doc.frameIndex;
      const base = doc.frames[f0];
      while (doc.frames.length < f0 + o.frames) {
        const after = doc.frames.length - 1;
        const f: Frame = { id: uid('F'), duration: base.duration };
        for (const l of doc.layers) {
          if (!isRaster(l) || !l.animated) continue;
          const c = l.cels.get(base.id);
          l.cels.set(f.id, c ? cloneCel(c) : emptyCel());
        }
        doc.tags = tagsAfterInsert(doc.tags, after);
        doc.slices = slicesAfterInsert(doc.slices, after);
        doc.frames.push(f);
      }
      const from = layer.cels.get(base.id)!;
      doc.eachFrame((i) => {
        const k = i - f0;
        if (k < 1 || k >= o.frames) return;
        // each of these frames gets pixels of its own, so a linked cel leaves its link first
        if (layer.celLink) applyCel(layer, cloneCel(celOf(layer)), false);
        cycleInto(layer, from, o.ramp, cycleOffset(k, n, o.steps, o.dir), o.selection);
      });
    },
    'color',
  );
}
