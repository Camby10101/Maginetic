// Keeps a Grayscale or Indexed Color document's pixels in its colours. After every history step, what the step painted
// in place (strokes, fills, retouching) and the canvases it brought in (filters, transforms, merges, pasted layers,
// type) are put in the mode's colours: their greys, or the nearest palette colour, solid or clear. The step keeps the
// settled pixels, so undo and redo do too, and tools, filters and transforms need not know about colour modes at all.
// While an edit is in progress, the canvas shows it settled the same way (previewOnPalette, from the compositor).
//
// Masks are left alone (they hold grey levels, not colours), and so are reference layers (pictures to trace, left
// out of exports).
import type { Ctx } from './canvas';
import type { Doc } from './doc';
import type { Rect } from './geom';
import { CompoundEntry, PixelEntry, type HistoryEntry } from './history';
import { grayColor, PaletteIndex, paletteSet, snapToPalette, toGrayscale, type Pixels } from './indexed';
import { isRaster, type RasterLayer } from './layer';

/** A colour mode as the settling sees it: how pixels and colours are put in its colours, and Indexed Color's palette. */
export interface ModeState {
  /** Puts pixels in the mode's colours, in place. True when anything changed. */
  settle(img: Pixels): boolean;
  /** A colour (0xRRGGBB) in the mode's colours: the nearest palette colour, or its grey. */
  color(c: number): number;
  /** The palette's colours (0xRRGGBB); null for Grayscale. */
  colors: Set<number> | null;
}

/** An Indexed Color document's palette: its colours, and the nearest of them for any colour. */
export interface PaletteState extends ModeState {
  colors: Set<number>;
  index: PaletteIndex;
}

const GRAY: ModeState = { settle: toGrayscale, color: grayColor, colors: null };

const states = new WeakMap<Doc, { palette: string[]; state: PaletteState }>();

/** The palette an Indexed Color document keeps to, or null for another mode. (Palettes are replaced, never changed in place.) */
export function paletteState(doc: Doc): PaletteState | null {
  const palette = doc.palette;
  if (doc.colorMode !== 'indexed' || !palette?.length) return null;
  const had = states.get(doc);
  if (had?.palette === palette) return had.state;
  const index = PaletteIndex.of(palette);
  const state: PaletteState = { colors: paletteSet(palette), index, settle: (img) => snapToPalette(img, index), color: (c) => index.nearest(c) };
  states.set(doc, { palette, state });
  return state;
}

/** How a document's pixels are kept: its palette (Indexed Color), grey (Grayscale), or not at all (RGB Color). */
export function modeState(doc: Doc): ModeState | null {
  return doc.colorMode === 'grayscale' ? GRAY : paletteState(doc);
}

/**
 * What an export needs to write an Indexed Color document's palette exactly (see planIndexed): its colours place for
 * place, and the transparent index of the file it came from. undefined for another mode.
 */
export function indexedExport(doc: Doc): { colors: string[]; hint: number | null } | undefined {
  if (doc.colorMode !== 'indexed' || !doc.palette?.length) return undefined;
  return { colors: doc.palette, hint: doc.transparentIndex };
}

/** The mode each canvas was last found (or made) to keep to. */
const checked = new WeakMap<HTMLCanvasElement, ModeState>();
const covering = new WeakMap<ModeState, WeakMap<ModeState, boolean>>();

/**
 * Notes a canvas a whole-document change just put in the document's colours (see docpalette.ts), so settling after
 * the step need not look at its pixels again.
 */
export function keptToMode(doc: Doc, canvas: HTMLCanvasElement) {
  const mode = modeState(doc);
  if (mode) checked.set(canvas, mode);
}

/** Whether pixels kept to mode `was` keep to mode `now` too: the same mode, or a palette with all of its colours. */
function covers(was: ModeState, now: ModeState): boolean {
  if (was === now) return true;
  const a = was.colors;
  const b = now.colors;
  if (!a || !b) return false;
  let m = covering.get(was);
  if (!m) covering.set(was, (m = new WeakMap()));
  let v = m.get(now);
  if (v === undefined) {
    v = [...a].every((c) => b.has(c));
    m.set(now, v);
  }
  return v;
}

/** The pixel edits a step made in place. */
function pixelEdits(e: HistoryEntry, out: PixelEntry[] = []): PixelEntry[] {
  if (e instanceof PixelEntry) out.push(e);
  else if (e instanceof CompoundEntry) for (const p of e.parts) pixelEdits(p, out);
  return out;
}

/** Puts a canvas's pixels in rect (canvas coords) in the mode's colours. True when anything changed. */
function settleRect(canvas: HTMLCanvasElement, r: Rect, mode: ModeState): boolean {
  if (r.w < 1 || r.h < 1) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(r.x, r.y, r.w, r.h);
  if (!mode.settle(img)) return false;
  ctx.putImageData(img, r.x, r.y);
  return true;
}

/** History hook: puts what step e painted or brought in in the document's colours (see History.settle). */
export function settlePalette(doc: Doc, e: HistoryEntry) {
  const mode = modeState(doc);
  if (!mode) return;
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
    if (settleRect(l.canvas, r, mode)) {
      p.retake();
      doc.markPixels(p.rect);
    }
    // a canvas that kept to the mode still does
    const was = checked.get(l.canvas);
    if (was && was !== mode && covers(was, mode)) checked.set(l.canvas, mode);
  }
  // canvases the step brought in, on any frame
  for (const l of layers) {
    const here = doc.loadedFrameId;
    const list: { canvas: HTMLCanvasElement; current: boolean }[] = [{ canvas: l.canvas, current: true }];
    if (l.animated) for (const [id, c] of l.cels) if (id !== here && c.canvas !== l.canvas) list.push({ canvas: c.canvas, current: false });
    for (const { canvas, current } of list) {
      const was = checked.get(canvas);
      if (was && covers(was, mode)) {
        if (was !== mode) checked.set(canvas, mode);
        continue;
      }
      // (a canvas no step has seen yet belongs to this step's state alone, so it can be settled where it is)
      const changed = settleRect(canvas, { x: 0, y: 0, w: canvas.width, h: canvas.height }, mode);
      checked.set(canvas, mode);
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
 * Puts a document's pixels in its colour mode where no step has yet, outside history: for a document just opened or
 * made (New Document from Selection), whose canvases belong to no step. Canvases already seen are left alone.
 */
export function settleDocument(doc: Doc) {
  const mode = modeState(doc);
  if (!mode) return;
  let changed = false;
  for (const l of doc.layers) {
    if (!isRaster(l) || l.reference) continue;
    // (the entry of the frame the layer holds may be stale: its own canvas is the truth)
    const list = new Set([l.canvas]);
    if (l.animated) for (const [id, c] of l.cels) if (id !== doc.loadedFrameId) list.add(c.canvas);
    let touched = false;
    for (const canvas of list) {
      const was = checked.get(canvas);
      if (was && covers(was, mode)) continue;
      if (settleRect(canvas, { x: 0, y: 0, w: canvas.width, h: canvas.height }, mode)) touched = true;
      checked.set(canvas, mode);
    }
    if (touched) l.touch();
    changed ||= touched;
  }
  if (!changed) return;
  doc.touchFrames();
  doc.markPixels(null);
}

/**
 * Shows an edit in progress (a stroke, a filter's preview, a transform) in the document's colours, as it will land.
 * ctx holds the layer's pixels with the edit drawn in, r.w × r.h of them from its top-left corner.
 */
export function previewOnPalette(ctx: Ctx, r: Rect, layer: RasterLayer, doc: Doc) {
  const mode = modeState(doc);
  if (!mode || layer.reference || r.w < 1 || r.h < 1) return;
  const img = ctx.getImageData(0, 0, r.w, r.h);
  if (mode.settle(img)) ctx.putImageData(img, 0, 0);
}
