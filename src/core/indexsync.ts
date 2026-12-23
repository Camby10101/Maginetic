// Keeps an Indexed Color document's pixels on its palette. After every history step, what the step painted in place
// (strokes, fills, retouching) and the canvases it brought in (filters, transforms, merges, pasted layers, type) are
// put on the palette: the nearest palette colour, solid or clear. The step keeps the settled pixels, so undo and redo
// do too, and tools, filters and transforms need not know about palettes at all. While an edit is in progress, the
// canvas shows it settled the same way (previewOnPalette, from the compositor).
//
// Masks are left alone (they hold grey levels, not colours), and so are reference layers (pictures to trace, left
// out of exports).
import type { Ctx } from './canvas';
import type { Doc } from './doc';
import type { Rect } from './geom';
import { CompoundEntry, PixelEntry, type HistoryEntry } from './history';
import { PaletteIndex, paletteSet, snapToPalette } from './indexed';
import { isRaster, type RasterLayer } from './layer';

/** A palette as the settling sees it: its colours, and the nearest of them for any colour. */
interface PaletteState {
  colors: Set<number>;
  index: PaletteIndex;
}

const states = new WeakMap<Doc, { palette: string[]; state: PaletteState }>();

/** The palette an Indexed Color document keeps to, or null for an RGB one. (Palettes are replaced, never changed in place.) */
export function paletteState(doc: Doc): PaletteState | null {
  const palette = doc.palette;
  if (doc.colorMode !== 'indexed' || !palette?.length) return null;
  const had = states.get(doc);
  if (had?.palette === palette) return had.state;
  const state = { colors: paletteSet(palette), index: PaletteIndex.of(palette) };
  states.set(doc, { palette, state });
  return state;
}

/** The palette each canvas was last found (or made) to keep to. */
const checked = new WeakMap<HTMLCanvasElement, PaletteState>();
const covering = new WeakMap<PaletteState, WeakMap<PaletteState, boolean>>();

/** Whether pixels on palette `was` are on palette `now` too: all its colours are there. */
function covers(was: PaletteState, now: PaletteState): boolean {
  if (was === now) return true;
  let m = covering.get(was);
  if (!m) covering.set(was, (m = new WeakMap()));
  let v = m.get(now);
  if (v === undefined) {
    v = [...was.colors].every((c) => now.colors.has(c));
    m.set(now, v);
  }
  return v;
}

/** Notes that a canvas keeps to the document's palette (it was just made from palette colours). */
export function markOnPalette(doc: Doc, canvas: HTMLCanvasElement) {
  const pal = paletteState(doc);
  if (pal) checked.set(canvas, pal);
}

/** The pixel edits a step made in place. */
function pixelEdits(e: HistoryEntry, out: PixelEntry[] = []): PixelEntry[] {
  if (e instanceof PixelEntry) out.push(e);
  else if (e instanceof CompoundEntry) for (const p of e.parts) pixelEdits(p, out);
  return out;
}

/** Puts a canvas's pixels in rect (canvas coords) on the palette. True when anything changed. */
function settleRect(canvas: HTMLCanvasElement, r: Rect, pal: PaletteState): boolean {
  if (r.w < 1 || r.h < 1) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(r.x, r.y, r.w, r.h);
  if (!snapToPalette(img, pal.index)) return false;
  ctx.putImageData(img, r.x, r.y);
  return true;
}

/** History hook: puts what step e painted or brought in on the palette (see History.settle). */
export function settlePalette(doc: Doc, e: HistoryEntry) {
  const pal = paletteState(doc);
  if (!pal) return;
  const layers = doc.layers.filter((l): l is RasterLayer => isRaster(l) && !l.reference);
  if (!layers.length) return;
  // strokes, fills and retouching: the area they painted (the step then keeps the settled pixels)
  for (const p of pixelEdits(e)) {
    let ctx: Ctx;
    try {
      ctx = p.target.ctx();
    } catch {
      continue; // a target that is gone (a deleted mask)
    }
    const l = layers.find((x) => x.ctx === ctx);
    if (!l) continue;
    const o = p.target.origin();
    const r = { x: p.rect.x - o.x, y: p.rect.y - o.y, w: p.rect.w, h: p.rect.h };
    if (r.x < 0 || r.y < 0 || r.x + r.w > l.canvas.width || r.y + r.h > l.canvas.height) continue;
    if (settleRect(l.canvas, r, pal)) {
      p.retake();
      doc.markPixels(p.rect);
    }
    // a canvas that kept to the palette still does
    const was = checked.get(l.canvas);
    if (was && was !== pal && covers(was, pal)) checked.set(l.canvas, pal);
  }
  // canvases the step brought in, on any frame
  for (const l of layers) {
    const here = doc.loadedFrameId;
    const list: { canvas: HTMLCanvasElement; current: boolean }[] = [{ canvas: l.canvas, current: true }];
    if (l.animated) for (const [id, c] of l.cels) if (id !== here && c.canvas !== l.canvas) list.push({ canvas: c.canvas, current: false });
    for (const { canvas, current } of list) {
      const was = checked.get(canvas);
      if (was && covers(was, pal)) {
        if (was !== pal) checked.set(canvas, pal);
        continue;
      }
      // (a canvas no step has seen yet belongs to this step's state alone, so it can be settled where it is)
      const changed = settleRect(canvas, { x: 0, y: 0, w: canvas.width, h: canvas.height }, pal);
      checked.set(canvas, pal);
      if (!changed) continue;
      if (current) {
        l.touch();
        doc.markPixels({ x: l.x, y: l.y, w: canvas.width, h: canvas.height });
      } else {
        doc.touchFrames();
      }
    }
  }
}

/**
 * Shows an edit in progress (a stroke, a filter's preview, a transform) on the palette, as it will land. ctx holds the
 * layer's pixels with the edit drawn in, r.w × r.h of them from its top-left corner.
 */
export function previewOnPalette(ctx: Ctx, r: Rect, layer: RasterLayer, doc: Doc) {
  const pal = paletteState(doc);
  if (!pal || layer.reference || r.w < 1 || r.h < 1) return;
  const img = ctx.getImageData(0, 0, r.w, r.h);
  if (snapToPalette(img, pal.index)) ctx.putImageData(img, 0, 0);
}
