// Undoable document and layer operations: image size, canvas size, crop, rotate, flip,
// merge, masks, and region edits (fills, filters and adjustments applied to pixels).
import { adjustRegion } from './adjust';
import { alphaBounds, cloneCanvas, createCanvas, cropCanvas, readPixels } from './canvas';
import type { RGB } from './color';
import type { Doc } from './doc';
import { anyEffect, applyOverlay, effectReach, renderEffects, type FxOptions, type LayerEffects } from './effects';
import { FnEntry } from './history';
import { modeState } from './indexsync';
import { apply, boundsOfPoints, inflate, intersect, multiply, snapOut, union, type Mat, type Point, type Rect } from './geom';
import { blockOf, clipBase, clippedOn, duplicateBlock, hasTree, hiddenBy, isShown, landsInClip, lockedBy, rendersIn, siblingBelow } from './groups';
import {
  applyCel,
  blendOp,
  cloneCel,
  createMask,
  duplicateLayer,
  isGroup,
  isRaster,
  maskOrigin,
  RasterLayer,
  type BlendMode,
  type Layer,
  type LayerMask,
} from './layer';
import {
  CLEAN_MAX_PIXELS,
  pixelArtMaps,
  preparePixelArt,
  remapPlaced,
  scale2x,
  scale3x,
  transformPixelArt,
  transformPixelArtMask,
  type Img,
  type PixelArtSource,
} from './pixelscale';
import { countImageColors, gridSize, nearColorMap, normalGrid, remapColors, shrinkPlaced, shrinkToGrid, type Grid } from './pixelsize';
import { Selection } from './selection';
import { offsetSlices, transformSlices } from './slices';
import { guidesThrough, offsetGuides } from './guides';
import { svgFilter } from './svgfilters';
import { layerTextAnchor, renderText } from './text';
import { scaledTextFx } from './textfx';
import { changeTilemap, shiftTilemaps, transformTilemaps } from './tilesync';

/** How transforms resample. 'pixel' is Free Transform's Pixel art (clean) (see transformPixelArt); elsewhere it works as 'nearest'. */
export type Interp = 'nearest' | 'bilinear' | 'bicubic' | 'pixel';

/** Errors with a message meant for the user. */
export class OpError extends Error {}

const fail = (msg: string): never => {
  throw new OpError(msg);
};

function smoothing(ctx: CanvasRenderingContext2D, interp: Interp | boolean) {
  const on = interp === true || interp === 'bilinear' || interp === 'bicubic';
  ctx.imageSmoothingEnabled = on;
  if (on) ctx.imageSmoothingQuality = interp === 'bilinear' ? 'low' : 'high';
}

/** Draws `src` through matrix `m` (src pixels to doc coords) into a new canvas covering `r`. */
export function renderThrough(src: CanvasImageSource, m: Mat, r: Rect, interp: Interp | boolean): HTMLCanvasElement {
  const c = createCanvas(r.w, r.h);
  smoothing(c.ctx, interp);
  c.ctx.setTransform(m[0], m[1], m[2], m[3], m[4] - r.x, m[5] - r.y);
  c.ctx.drawImage(src, 0, 0);
  return c.canvas;
}

/** Bounds of a w x h source drawn through m, snapped to whole pixels. */
function boundsThrough(m: Mat, w: number, h: number): Rect {
  return snapOut(
    boundsOfPoints([apply(m, { x: 0, y: 0 }), apply(m, { x: w, y: 0 }), apply(m, { x: w, y: h }), apply(m, { x: 0, y: h })]),
  );
}

/**
 * Where a layer transform puts a w x h source drawn through m (its pixels to doc coords): its bounds snapped out to
 * whole pixels, cut to a document's size beyond each edge (to the document itself if that is still huge).
 */
export function transformedBounds(doc: Doc, m: Mat, w: number, h: number): Rect | null {
  const r = boundsThrough(m, w, h);
  const pad = Math.max(doc.width, doc.height);
  let out = intersect(r, { x: -pad, y: -pad, w: doc.width + 2 * pad, h: doc.height + 2 * pad });
  if (out && out.w * out.h > 120_000_000) out = intersect(r, doc.rect);
  return out;
}

const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];

/** A canvas's pixels made ready for transforming the Pixel art (clean) way. */
export function pixelArtOf(c: HTMLCanvasElement): PixelArtSource {
  return preparePixelArt(pixelsOf(c));
}

/** Pixel art drawn through m (its pixels to doc coords) into a new canvas covering r, the Pixel art (clean) way. */
export function pixelArtThrough(art: PixelArtSource, m: Mat, r: Rect): HTMLCanvasElement {
  return imgCanvas(transformPixelArt(art, multiply(translate(-r.x, -r.y), m), r.w, r.h));
}

/** A selection or mask of the art's size drawn through m along with it (see pixelArtThrough), so the two line up. */
export function pixelMaskThrough(art: PixelArtSource, mask: HTMLCanvasElement, m: Mat, r: Rect): HTMLCanvasElement {
  if (mask.width !== art.pw - 2 || mask.height !== art.ph - 2) return renderThrough(mask, m, r, 'nearest');
  return imgCanvas(transformPixelArtMask(art, pixelsOf(mask), multiply(translate(-r.x, -r.y), m), r.w, r.h));
}

/**
 * Transforms a layer mask the same way as its layer. Areas the old mask did not cover reveal. `through` draws a
 * mask-sized canvas through the transform, when that isn't plain resampling (Pixel art (clean)).
 */
export function transformMask(mask: LayerMask, m: Mat, r: Rect, interp: Interp | boolean, through?: (c: HTMLCanvasElement) => HTMLCanvasElement): LayerMask {
  const draw = through ?? ((src: HTMLCanvasElement) => renderThrough(src, m, r, interp));
  const c = createCanvas(r.w, r.h);
  c.ctx.fillStyle = '#000';
  c.ctx.fillRect(0, 0, r.w, r.h);
  const cover = createCanvas(mask.canvas.width, mask.canvas.height);
  cover.ctx.fillStyle = '#000';
  cover.ctx.fillRect(0, 0, mask.canvas.width, mask.canvas.height);
  c.ctx.globalCompositeOperation = 'destination-out';
  c.ctx.drawImage(draw(cover.canvas), 0, 0);
  c.ctx.globalCompositeOperation = 'source-over';
  c.ctx.drawImage(draw(mask.canvas), 0, 0);
  return { canvas: c.canvas, ctx: c.ctx, enabled: mask.enabled };
}

/** A doc-size mask (adjustment layers) moved by (dx, dy) onto a new w x h canvas; new areas reveal. */
export function shiftDocMask(mask: LayerMask, w: number, h: number, dx: number, dy: number): LayerMask {
  const c = createCanvas(w, h);
  c.ctx.fillStyle = '#000';
  c.ctx.fillRect(0, 0, w, h);
  c.ctx.clearRect(dx, dy, mask.canvas.width, mask.canvas.height);
  c.ctx.drawImage(mask.canvas, dx, dy);
  return { canvas: c.canvas, ctx: c.ctx, enabled: mask.enabled };
}

// ---------- whole-document transforms ----------

/** Pixels and where they go in the document. */
export interface Placed {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

/**
 * Makes new pixels directly instead of resampling them through the transform's matrix (Scale2x, Restore Pixel Size).
 * Whatever it leaves out is drawn through the matrix as usual.
 */
interface Resampler {
  /** A layer's pixels lying at (x, y): the new pixels and their place, or null when nothing is left of them. */
  layer: (src: HTMLCanvasElement, x: number, y: number) => Placed | null;
  /** Send layer masks through `layer` too (they lie where their layer does), or through `mask` when given. */
  masks?: boolean;
  mask?: (src: HTMLCanvasElement, x: number, y: number) => Placed | null;
  /** A document-sized canvas (the selection, an adjustment layer's mask) at the new size. */
  plane?: (src: HTMLCanvasElement) => HTMLCanvasElement;
}

const asMask = (canvas: HTMLCanvasElement, enabled: boolean): LayerMask => ({ canvas, ctx: canvas.getContext('2d')!, enabled });

/**
 * Transforms every layer, mask and frame by m (old document coords to new ones), and the selection and slices, and sets the canvas
 * to w × h. Type layers are re-rendered when m is a uniform scale, otherwise turned into pixels. `resample` makes the new
 * pixels itself instead of resampling them through m; m must still describe the change, for type layers.
 */
function transformDocument(doc: Doc, label: string, icon: string, m: Mat, w: number, h: number, interp: Interp | boolean, resample?: Resampler) {
  const oldSel = doc.selection.active ? doc.selection.canvas : null;
  const uniform = Math.abs(m[1]) < 1e-12 && Math.abs(m[2]) < 1e-12 && m[0] > 0 && Math.abs(m[0] - m[3]) < 1e-9;
  doc.structural(
    label,
    () => {
      doc.forEachCel((l) => {
        if (isRaster(l)) {
          if (l.kind === 'text' && l.text && uniform && !l.mask) {
            const s = l.text;
            const a = layerTextAnchor(s, l.canvas, l.x, l.y);
            const k = m[0];
            const ns = { ...s, size: s.size * k, letterSpacing: s.letterSpacing * k, color: { ...s.color }, ...scaledTextFx(s, k) };
            const p = apply(m, a);
            const r = renderText(ns, p.x, p.y);
            l.text = ns;
            l.setCanvas(r.canvas, r.x, r.y, null);
            return;
          }
          const ml = multiply(m, translate(l.x, l.y));
          let out: Placed | null;
          if (resample) out = resample.layer(l.canvas, l.x, l.y);
          else {
            const r = boundsThrough(ml, l.canvas.width, l.canvas.height);
            out = { canvas: renderThrough(l.canvas, ml, r, interp), x: r.x, y: r.y };
          }
          l.kind = 'raster';
          l.text = null;
          if (!out) {
            l.setCanvas(createCanvas(1, 1).canvas, 0, 0, l.mask ? createMask(1, 1, true) : null);
            return;
          }
          const r = { x: out.x, y: out.y, w: out.canvas.width, h: out.canvas.height };
          let mask: LayerMask | null = null;
          if (l.mask) {
            // a mask lies where its layer does, so the same resampling puts it in the same place
            const same = resample?.masks && l.mask.canvas.width === l.canvas.width && l.mask.canvas.height === l.canvas.height;
            const mo = same ? (resample!.mask ?? resample!.layer)(l.mask.canvas, l.x, l.y) : null;
            mask = mo && mo.x === r.x && mo.y === r.y && mo.canvas.width === r.w && mo.canvas.height === r.h ? asMask(mo.canvas, l.mask.enabled) : transformMask(l.mask, ml, r, interp);
          }
          l.setCanvas(out.canvas, out.x, out.y, mask);
        } else if (l.mask) {
          // areas the new mask does not reach reveal, as with any other transform
          l.mask = resample?.plane ? shiftDocMask(asMask(resample.plane(l.mask.canvas), l.mask.enabled), w, h, 0, 0) : transformMask(l.mask, m, { x: 0, y: 0, w, h }, interp);
          l.touch();
        }
      });
      doc.setSize(w, h);
      doc.slices = transformSlices(doc.slices, m);
      doc.guides = guidesThrough(doc.guides, m, w, h);
      transformTilemaps(doc, m);
      if (oldSel) {
        const s = doc.selection;
        if (resample?.plane) s.ctx.drawImage(resample.plane(oldSel), 0, 0);
        else {
          smoothing(s.ctx, interp !== 'nearest' && interp !== false);
          s.ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
          s.ctx.drawImage(oldSel, 0, 0);
          s.ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
        s.recomputeBounds(null);
      }
    },
    icon,
  );
}

export function resizeImage(doc: Doc, w: number, h: number, interp: Interp) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (w === doc.width && h === doc.height) return;
  if (w * h > 268_000_000) fail('That size is too large. Images can be up to about 268 megapixels.');
  const clean = interp === 'pixel' ? cleanResampler(doc, w, h) : undefined;
  transformDocument(doc, 'Image Size', 'image', [w / doc.width, 0, 0, h / doc.height, 0, 0], w, h, interp === 'pixel' ? 'nearest' : interp, clean);
}

/** Whether Image Size can resize this document the Pixel art (clean) way (bigger ones are resampled as Nearest). */
export const cleanResizable = (doc: Doc) => doc.width * doc.height <= CLEAN_MAX_PIXELS;

/**
 * Image Size's Pixel art (clean): every layer, mask, frame and the selection resized by the same column and row maps,
 * worked out from the flattened picture (up to 16 of its frames, spread through the animation), so all stay in line.
 */
function cleanResampler(doc: Doc, w: number, h: number): Resampler | undefined {
  if (!cleanResizable(doc)) return undefined;
  const n = doc.frames.length;
  const take = Math.max(1, Math.min(n, 16, Math.floor(1_048_576 / (doc.width * doc.height))));
  const frames: Img[] = [];
  for (let i = 0; i < take; i++) frames.push(pixelsOf(doc.renderFrame(Math.floor((i * n) / take))));
  const maps = pixelArtMaps(frames, w, h);
  const place = (src: HTMLCanvasElement, x: number, y: number): Placed | null => {
    const r = remapPlaced(pixelsOf(src), x, y, maps);
    return r && { canvas: imgCanvas(r.img), x: r.x, y: r.y };
  };
  return { layer: place, masks: true, plane: (src) => place(src, 0, 0)?.canvas ?? createCanvas(w, h).canvas };
}

/** An image from pixelscale as a canvas. */
export function imgCanvas(img: Img): HTMLCanvasElement {
  const c = createCanvas(img.width, img.height);
  const data = new ImageData(img.width, img.height);
  data.data.set(img.data);
  c.ctx.putImageData(data, 0, 0);
  return c.canvas;
}

/** All of a canvas's pixels. */
const pixelsOf = (c: HTMLCanvasElement): ImageData => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);

/** Scales the whole image 2× or 3× with Scale2x / Scale3x: pixel art keeps smooth diagonals instead of turning blocky. */
export function smartScale(doc: Doc, k: 2 | 3) {
  const w = doc.width * k;
  const h = doc.height * k;
  if (w * h > 268_000_000) fail('That size is too large. Images can be up to about 268 megapixels.');
  const algo = k === 2 ? scale2x : scale3x;
  transformDocument(doc, `Scale${k}x`, 'image', [k, 0, 0, k, 0, 0], w, h, 'nearest', {
    layer: (src, x, y) => ({ canvas: imgCanvas(algo(pixelsOf(src))), x: x * k, y: y * k }),
  });
}

/**
 * Restore Pixel Size: shrinks pixel art that was enlarged, each art pixel a block of `scale` × `scale` pixels, back to
 * one pixel per art pixel. Every layer, mask and frame and the selection shrink along the same grid, whose first whole
 * block starts at (x, y); part blocks at the edges of the image are cut off. Each new pixel is the median colour of the
 * inside of its block, which JPEG blur and stray marks barely move. With `mergeColors`, colours that many apart or
 * less in every channel then merge into the most used of them, across every layer and frame: what is left of JPEG
 * noise goes, and the art keeps a clean palette.
 */
export function restorePixelSize(doc: Doc, grid: Grid, o: { mergeColors?: number } = {}) {
  const g = normalGrid(grid);
  if (g.scale < 2) fail('The pixel size must be 2 or more.');
  const { width: w, height: h } = gridSize(doc.width, doc.height, g);
  if (w < 1 || h < 1) fail('The pixel size is larger than the image.');
  const k = g.scale;
  const tol = Math.max(0, Math.round(o.mergeColors ?? 0));
  const shrink = (src: HTMLCanvasElement, x: number, y: number) => shrinkPlaced(pixelsOf(src), x, y, g);
  // one colour map for the whole document, so a colour becomes the same colour on every layer and frame
  let map: Map<number, number> | null = null;
  if (tol > 0) {
    const counts = new Map<number, number>();
    doc.forEachCel((l) => {
      if (!isRaster(l) || (l.kind === 'text' && l.text && !l.mask)) return;
      const r = shrink(l.canvas, l.x, l.y);
      if (r) countImageColors(r.img, counts);
    });
    map = nearColorMap(counts, tol);
  }
  const placed = (r: ReturnType<typeof shrink>): Placed | null => r && { canvas: imgCanvas(r.img), x: r.x, y: r.y };
  transformDocument(doc, 'Restore Pixel Size', 'grid', [1 / k, 0, 0, 1 / k, -g.x / k, -g.y / k], w, h, 'nearest', {
    layer: (src, x, y) => {
      const r = shrink(src, x, y);
      if (r && map) remapColors(r.img, map);
      return placed(r);
    },
    masks: true,
    // masks are levels of grey, not colours: they shrink but never merge
    mask: (src, x, y) => placed(shrink(src, x, y)),
    plane: (src) => imgCanvas(shrinkToGrid(pixelsOf(src), g)),
  });
}

/** Rotates the whole image. Multiples of 90° are lossless. */
export function rotateDocument(doc: Doc, degrees: number) {
  const d = ((degrees % 360) + 360) % 360;
  if (d === 0) return;
  const exact: Record<number, [number, number]> = { 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  const t = (d * Math.PI) / 180;
  const [c, s] = exact[d] ?? [Math.cos(t), Math.sin(t)];
  const W = doc.width;
  const H = doc.height;
  const nw = Math.max(1, Math.round(Math.abs(W * c) + Math.abs(H * s)));
  const nh = Math.max(1, Math.round(Math.abs(W * s) + Math.abs(H * c)));
  // T(new centre) * R * T(-old centre)
  let m: Mat = multiply(multiply(translate(nw / 2, nh / 2), [c, s, -s, c, 0, 0]), translate(-W / 2, -H / 2));
  if (exact[d]) m = m.map((v) => Math.round(v)) as Mat;
  const label = d === 180 ? 'Rotate 180°' : exact[d] ? `Rotate 90° ${d === 90 ? 'Clockwise' : 'Counter Clockwise'}` : 'Rotate Canvas';
  transformDocument(doc, label, 'rotate-cw', m, nw, nh, exact[d] ? false : 'bicubic');
}

export function flipDocument(doc: Doc, axis: 'h' | 'v') {
  const m: Mat = axis === 'h' ? [-1, 0, 0, 1, doc.width, 0] : [1, 0, 0, -1, 0, doc.height];
  transformDocument(doc, axis === 'h' ? 'Flip Canvas Horizontal' : 'Flip Canvas Vertical', axis === 'h' ? 'flip-h' : 'flip-v', m, doc.width, doc.height, false);
}

/** Changes the canvas size. (ax, ay) in 0..1 anchors the old image; `fill` colours new areas of the bottom layer. */
export function canvasSize(doc: Doc, w: number, h: number, ax: number, ay: number, fill: RGB | null) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (w === doc.width && h === doc.height) return;
  if (w * h > 268_000_000) fail('That size is too large.');
  const dx = Math.round((w - doc.width) * ax);
  const dy = Math.round((h - doc.height) * ay);
  const oldSel = doc.selection.active ? doc.selection.canvas : null;
  const oldW = doc.width;
  const oldH = doc.height;
  doc.structural(
    'Canvas Size',
    () => {
      doc.forEachCel((l) => {
        const i = doc.layers.indexOf(l);
        if (isRaster(l)) {
          if (i === 0 && fill && l.kind === 'raster' && (w > oldW || h > oldH)) {
            const lb = { x: l.x + dx, y: l.y + dy, w: l.canvas.width, h: l.canvas.height };
            const nb = union(lb, { x: 0, y: 0, w, h })!;
            const c = createCanvas(nb.w, nb.h);
            c.ctx.fillStyle = `rgb(${fill.r},${fill.g},${fill.b})`;
            c.ctx.fillRect(-nb.x, -nb.y, w, h);
            c.ctx.clearRect(dx - nb.x, dy - nb.y, oldW, oldH);
            c.ctx.drawImage(l.canvas, lb.x - nb.x, lb.y - nb.y);
            let mask = l.mask;
            if (mask) {
              const mc = createCanvas(nb.w, nb.h);
              mc.ctx.fillStyle = '#000';
              mc.ctx.fillRect(0, 0, nb.w, nb.h);
              mc.ctx.clearRect(lb.x - nb.x, lb.y - nb.y, lb.w, lb.h);
              mc.ctx.drawImage(mask.canvas, lb.x - nb.x, lb.y - nb.y);
              mask = { canvas: mc.canvas, ctx: mc.ctx, enabled: mask.enabled };
            }
            l.setCanvas(c.canvas, nb.x, nb.y, mask);
          } else {
            l.x += dx;
            l.y += dy;
            l.touch();
          }
        } else if (l.mask) {
          l.mask = shiftDocMask(l.mask, w, h, dx, dy);
          l.touch();
        }
      });
      doc.setSize(w, h);
      doc.slices = offsetSlices(doc.slices, dx, dy);
      doc.guides = offsetGuides(doc.guides, dx, dy, w, h);
      shiftTilemaps(doc, dx, dy);
      if (oldSel) {
        doc.selection.ctx.drawImage(oldSel, dx, dy);
        doc.selection.recomputeBounds(null);
      }
    },
    'image',
  );
}

/** Crops the document to rect r (doc coords; may extend past the edges). */
export function cropDocument(doc: Doc, r: Rect, deletePixels = true, label = 'Crop') {
  r = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) };
  if (r.w * r.h > 268_000_000) fail('That size is too large.');
  const oldSel = doc.selection.active ? doc.selection.canvas : null;
  doc.structural(
    label,
    () => {
      doc.forEachCel((l) => {
        if (isRaster(l)) {
          if (deletePixels && l.kind === 'raster') {
            const keep = intersect(l.bounds(), r);
            if (!keep) {
              l.setCanvas(createCanvas(1, 1).canvas, 0, 0, l.mask ? createMask(1, 1, true) : null);
              return;
            }
            const c = createCanvas(keep.w, keep.h);
            c.ctx.drawImage(l.canvas, l.x - keep.x, l.y - keep.y);
            let mask = l.mask;
            if (mask) {
              const mc = createCanvas(keep.w, keep.h);
              mc.ctx.drawImage(mask.canvas, l.x - keep.x, l.y - keep.y);
              mask = { canvas: mc.canvas, ctx: mc.ctx, enabled: mask.enabled };
            }
            l.setCanvas(c.canvas, keep.x - r.x, keep.y - r.y, mask);
          } else {
            l.x -= r.x;
            l.y -= r.y;
            l.touch();
          }
        } else if (l.mask) {
          l.mask = shiftDocMask(l.mask, r.w, r.h, -r.x, -r.y);
          l.touch();
        }
      });
      doc.setSize(r.w, r.h);
      doc.slices = offsetSlices(doc.slices, -r.x, -r.y);
      doc.guides = offsetGuides(doc.guides, -r.x, -r.y, r.w, r.h);
      shiftTilemaps(doc, -r.x, -r.y);
      if (oldSel) {
        doc.selection.ctx.drawImage(oldSel, -r.x, -r.y);
        doc.selection.recomputeBounds(null);
      }
    },
    'crop',
  );
}

export function cropToSelection(doc: Doc) {
  const b = doc.selection.bounds;
  if (!b) fail('Make a selection first.');
  cropDocument(doc, b!, true, 'Crop to Selection');
}

/** Crops away transparent edges, or edges matching the top-left / bottom-right pixel colour. */
export function trimDocument(doc: Doc, basis: 'transparent' | 'top-left' | 'bottom-right') {
  // every frame counts, so trimming never cuts into one of them
  let b: Rect | null = null;
  for (let i = 0; i < doc.frames.length; i++) b = union(b, trimBounds(doc, doc.renderFrame(i), basis));
  if (!b) fail('There is nothing to trim to: the image is empty.');
  if (b!.x === 0 && b!.y === 0 && b!.w === doc.width && b!.h === doc.height) fail('There are no edges to trim.');
  cropDocument(doc, b!, true, 'Trim');
}

function trimBounds(doc: Doc, flat: HTMLCanvasElement, basis: 'transparent' | 'top-left' | 'bottom-right'): Rect | null {
  const ctx = flat.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, doc.width, doc.height);
  let b: Rect | null;
  if (basis === 'transparent') b = alphaBounds(img, 0);
  else {
    const d = img.data;
    const i0 = basis === 'top-left' ? 0 : (img.data.length >> 2) - 1;
    const r0 = d[i0 * 4], g0 = d[i0 * 4 + 1], b0 = d[i0 * 4 + 2], a0 = d[i0 * 4 + 3];
    // mark differing pixels as opaque, then reuse alphaBounds
    const m = new ImageData(doc.width, doc.height);
    for (let i = 0; i < d.length; i += 4) {
      const same = Math.abs(d[i] - r0) <= 2 && Math.abs(d[i + 1] - g0) <= 2 && Math.abs(d[i + 2] - b0) <= 2 && Math.abs(d[i + 3] - a0) <= 2;
      m.data[i + 3] = same ? 0 : 255;
    }
    b = alphaBounds(m, 0);
  }
  return b;
}

// ---------- layer transforms ----------

/**
 * Transforms a layer, or only its selected pixels when there is a selection, by matrix m
 * (doc coords to doc coords). Used by free transform, flip and rotate.
 */
export function transformLayer(doc: Doc, layer: RasterLayer, m: Mat, interp: Interp | boolean, label: string, icon = 'transform') {
  const lock = lockedBy(layer);
  if (lock) fail(`"${lock.name}" is locked.`);
  const sel = doc.selection;
  if (sel.active && layer.kind === 'raster') {
    const b = intersect(sel.bounds, layer.bounds());
    if (!b) fail('The selected area of this layer is empty.');
    const rect = b!;
    const float = createCanvas(rect.w, rect.h);
    float.ctx.drawImage(layer.canvas, layer.x - rect.x, layer.y - rect.y);
    float.ctx.globalCompositeOperation = 'destination-in';
    float.ctx.drawImage(sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const selPart = createCanvas(rect.w, rect.h);
    selPart.ctx.drawImage(sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const base = cloneCanvas(layer.canvas);
    base.ctx.globalCompositeOperation = 'destination-out';
    base.ctx.drawImage(sel.canvas, -layer.x, -layer.y);
    const mf = multiply(m, translate(rect.x, rect.y));
    const out = transformedBounds(doc, mf, rect.w, rect.h);
    const art = out && interp === 'pixel' ? pixelArtOf(float.canvas) : null;
    const moved = out ? (art ? pixelArtThrough(art, mf, out) : renderThrough(float.canvas, mf, out, interp)) : null;
    const selMoved = out ? (art ? pixelMaskThrough(art, selPart.canvas, mf, out) : renderThrough(selPart.canvas, mf, out, interp)) : null;
    doc.structural(
      label,
      () => {
        const lb = layer.bounds();
        const nb = out ? union(lb, out)! : lb;
        const c = createCanvas(nb.w, nb.h);
        c.ctx.drawImage(base.canvas, lb.x - nb.x, lb.y - nb.y);
        if (moved && out) c.ctx.drawImage(moved, out.x - nb.x, out.y - nb.y);
        let mask: LayerMask | null = layer.mask;
        if (mask) {
          const mc = createCanvas(nb.w, nb.h);
          mc.ctx.fillStyle = '#000';
          mc.ctx.fillRect(0, 0, nb.w, nb.h);
          mc.ctx.clearRect(lb.x - nb.x, lb.y - nb.y, lb.w, lb.h);
          mc.ctx.drawImage(mask.canvas, lb.x - nb.x, lb.y - nb.y);
          mask = { canvas: mc.canvas, ctx: mc.ctx, enabled: mask.enabled };
        }
        layer.setCanvas(c.canvas, nb.x, nb.y, mask);
        const s = createCanvas(doc.width, doc.height);
        if (selMoved && out) s.ctx.drawImage(selMoved, out.x, out.y);
        doc.selection.combineCanvas(s.canvas, 'replace', out);
      },
      icon,
    );
    return;
  }
  // Without a mask only the visible content needs to move: transforming the whole canvas would
  // grow the layer by its empty margins too (a 2x scale of a small sprite on a photo-sized layer).
  // Pixel art (clean) always works on the content's own box (its columns and rows are what it resizes, so the live
  // preview shows the same), with a mask cut to the same box.
  let src = layer.canvas;
  let sx = layer.x;
  let sy = layer.y;
  let srcMask = layer.mask;
  if (!layer.mask || interp === 'pixel') {
    const data = readPixels(layer.ctx, { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height });
    const ab = data ? alphaBounds(data, 0, layer.x, layer.y) : null;
    if (ab && (ab.w < layer.canvas.width || ab.h < layer.canvas.height)) {
      const c = createCanvas(ab.w, ab.h);
      c.ctx.drawImage(layer.canvas, layer.x - ab.x, layer.y - ab.y);
      src = c.canvas;
      sx = ab.x;
      sy = ab.y;
      if (layer.mask) {
        const mc = cropCanvas(layer.mask.canvas, { x: ab.x - layer.x, y: ab.y - layer.y, w: ab.w, h: ab.h });
        srcMask = { canvas: mc.canvas, ctx: mc.ctx, enabled: layer.mask.enabled };
      }
    }
  }
  const ml = multiply(m, translate(sx, sy));
  const out = transformedBounds(doc, ml, src.width, src.height);
  if (!out) {
    doc.replaceLayerCanvas(layer, createCanvas(1, 1).canvas, 0, 0, layer.mask ? createMask(1, 1, true) : null, label, icon);
    return;
  }
  const art = interp === 'pixel' ? pixelArtOf(src) : null;
  const canvas = art ? pixelArtThrough(art, ml, out) : renderThrough(src, ml, out, interp);
  const mask = srcMask ? transformMask(srcMask, ml, out, interp, art ? (c) => pixelMaskThrough(art, c, ml, out) : undefined) : null;
  if (layer.kind === 'text') {
    doc.structural(
      label,
      () => {
        layer.kind = 'raster';
        layer.text = null;
        layer.setCanvas(canvas, out.x, out.y, mask);
      },
      icon,
    );
  } else {
    doc.replaceLayerCanvas(layer, canvas, out.x, out.y, mask, label, icon);
  }
}

/** The area a layer flip or rotation turns around: the selection or the layer's content. */
function pivotRect(doc: Doc, layer: RasterLayer): Rect {
  if (doc.selection.active && layer.kind === 'raster') {
    const b = intersect(doc.selection.bounds, layer.bounds());
    if (b) return b;
  }
  const data = readPixels(layer.ctx, { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height });
  const ab = data ? alphaBounds(data, 0, layer.x, layer.y) : null;
  return ab ?? layer.bounds();
}

export function flipLayer(doc: Doc, layer: RasterLayer, axis: 'h' | 'v') {
  const r = pivotRect(doc, layer);
  const m: Mat = axis === 'h' ? [-1, 0, 0, 1, 2 * r.x + r.w, 0] : [1, 0, 0, -1, 0, 2 * r.y + r.h];
  transformLayer(doc, layer, m, false, axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical', axis === 'h' ? 'flip-h' : 'flip-v');
}

export function rotateLayer(doc: Doc, layer: RasterLayer, degrees: 90 | -90 | 180) {
  const r = pivotRect(doc, layer);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const [c, s] = degrees === 90 ? [0, 1] : degrees === -90 ? [0, -1] : [-1, 0];
  let m: Mat = multiply(multiply(translate(cx, cy), [c, s, -s, c, 0, 0]), translate(-cx, -cy));
  // land on whole pixels so the result stays crisp
  const b = boundsOfPoints([apply(m, { x: r.x, y: r.y }), apply(m, { x: r.x + r.w, y: r.y + r.h })]);
  m = [m[0], m[1], m[2], m[3], m[4] + Math.round(b.x) - b.x, m[5] + Math.round(b.y) - b.y];
  transformLayer(doc, layer, m, false, degrees === 180 ? 'Rotate 180°' : degrees === 90 ? 'Rotate 90° CW' : 'Rotate 90° CCW', degrees === -90 ? 'rotate-ccw' : 'rotate-cw');
}

// ---------- frames ----------

/** Raster layers with their own pixels on each frame: the ones whose drawing can move frame by frame. */
export function perFrameLayers(doc: Doc): RasterLayer[] {
  return doc.layers.filter((l): l is RasterLayer => isRaster(l) && l.animated);
}

/** The box around what is drawn on each of the given frames, on the given layers, or null where nothing is. */
export function frameBoxes(doc: Doc, frames: number[], layers: RasterLayer[]): (Rect | null)[] {
  return frames.map((i) =>
    doc.withFrame(i, () => {
      let box: Rect | null = null;
      for (const l of layers) {
        const data = readPixels(l.ctx, { x: 0, y: 0, w: l.canvas.width, h: l.canvas.height });
        box = union(box, data ? alphaBounds(data, 0, l.x, l.y) : null);
      }
      return box;
    }),
  );
}

/**
 * The per-frame layers that hold the same picture on every frame, such as a ground shadow drawn on each: they say
 * nothing about what changes from frame to frame. Very large animations are not looked through (none count).
 */
export function steadyLayers(doc: Doc, layers: RasterLayer[]): Set<RasterLayer> {
  const n = doc.frames.length;
  const out = new Set(layers.filter((l) => l.animated));
  if (n < 2 || !out.size || n * doc.width * doc.height * out.size > 64_000_000) return new Set();
  // what a layer shows on a frame, wherever on its canvas it lies: its box on the document and a hash of its pixels
  const look = (l: RasterLayer): string => {
    const data = readPixels(l.ctx, { x: 0, y: 0, w: l.canvas.width, h: l.canvas.height });
    const b = data ? alphaBounds(data, 0, l.x, l.y) : null;
    if (!b) return 'empty';
    const px = l.ctx.getImageData(b.x - l.x, b.y - l.y, b.w, b.h).data;
    let h = 0x811c9dc5;
    for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 0x01000193);
    return `${b.x},${b.y},${b.w},${b.h}:${h >>> 0}`;
  };
  const first = new Map<RasterLayer, string>();
  for (let i = 0; i < n && out.size; i++) {
    doc.withFrame(i, () => {
      for (const l of [...out]) {
        const k = look(l);
        const was = first.get(l);
        if (was === undefined) first.set(l, k);
        else if (was !== k) out.delete(l);
      }
    });
  }
  return out;
}

/** Frame i flattened with the given layers moved by `by`, for previews: a new canvas, and the document is left as it was. */
export function renderFrameMoved(doc: Doc, i: number, layers: RasterLayer[], by: Point): HTMLCanvasElement {
  return doc.withFrame(i, () => {
    const at = layers.map((l) => ({ x: l.x, y: l.y }));
    try {
      for (const l of layers) {
        l.x += by.x;
        l.y += by.y;
      }
      return cloneCanvas(doc.renderFrame(i)).canvas;
    } finally {
      layers.forEach((l, j) => {
        l.x = at[j].x;
        l.y = at[j].y;
      });
    }
  });
}

/**
 * Align Frames: moves what is drawn on each frame by its offset (frame index to offset), on the given layers, as one undo
 * step. Only the cels' places change, not their pixels. Returns false when nothing would move.
 */
export function moveFrameContent(doc: Doc, offsets: Map<number, Point>, layers: RasterLayer[], label = 'Align Frames'): boolean {
  const moving = layers.filter((l) => l.animated && doc.layers.includes(l));
  if (!moving.length || ![...offsets.values()].some((o) => o.x || o.y)) return false;
  for (const l of moving) {
    const lock = lockedBy(l);
    if (lock) fail(`"${lock.name}" is locked.`);
  }
  doc.structural(
    label,
    () => {
      // a linked cel is one cel: it moves with the first of its frames that moves
      const once = doc.linkOnce();
      doc.eachFrame((i) => {
        const o = offsets.get(i);
        if (!o || (!o.x && !o.y)) return;
        for (const l of moving) {
          if (!once(l)) continue;
          l.x += o.x;
          l.y += o.y;
        }
      });
      // thumbnails redraw
      for (const l of moving) l.touch();
    },
    'move',
    0,
  );
  return true;
}

// ---------- layers ----------

export function newLayer(doc: Doc, name?: string): RasterLayer {
  const l = new RasterLayer(name ?? doc.nextLayerName(), doc.width, doc.height);
  doc.addLayer(l);
  return l;
}

export function duplicateActive(doc: Doc) {
  const l = doc.active;
  if (!l) fail('Select a layer first.');
  if (isGroup(l)) {
    // a group comes with copies of everything inside it, right above the original
    const copies = duplicateBlock(doc.layers, l);
    // right above the original, inside a clipping mask when that's where it lands (as Photoshop's copies are)
    copies[copies.length - 1].clip = l.clip || landsInClip(doc.layers, doc.indexOf(l) + 1, l.parent);
    const bytes = copies.reduce((n, c) => n + (isRaster(c) ? c.canvas.width * c.canvas.height * 4 : 0), 0);
    doc.rearrange(
      'Duplicate Group',
      () => {
        doc.layers.splice(doc.indexOf(l) + 1, 0, ...copies);
        doc.activeId = copies[copies.length - 1].id;
      },
      'layer-add',
      bytes,
    );
    return;
  }
  const d = duplicateLayer(l!);
  d.clip = l!.clip || landsInClip(doc.layers, doc.indexOf(l!) + 1, l!.parent);
  doc.addLayer(d, doc.indexOf(l!) + 1, 'Duplicate Layer');
}

export function deleteActive(doc: Doc) {
  const l = doc.active;
  if (!l) fail('Select a layer first.');
  if (blockOf(doc.layers, l!).length >= doc.layers.length) fail('A document needs at least one layer.');
  doc.removeLayer(l!, isGroup(l) ? 'Delete Group' : 'Delete Layer');
}

/** Pixels of a raster layer with its mask applied (a new canvas the size of the layer). */
export function pixelsWithMask(l: RasterLayer): HTMLCanvasElement {
  const c = cloneCanvas(l.canvas);
  if (l.mask && l.mask.enabled) {
    c.ctx.globalCompositeOperation = 'destination-in';
    c.ctx.drawImage(l.mask.canvas, 0, 0);
  }
  return c.canvas;
}

/** How a document's effects keep to its color mode (Indexed Color, Grayscale): its colors, solid or clear. */
export function fxOptions(doc: Doc): FxOptions {
  const mode = modeState(doc);
  return mode ? { color: (c) => mode.color(c), hard: true } : {};
}

/**
 * A pixel layer's pixels as they show before its opacity and blend mode: its mask applied and its effects drawn in
 * ('overlay': only its color overlay), on a canvas grown to hold them, and where that lies.
 */
export function shownPixels(doc: Doc, l: RasterLayer, which: 'all' | 'overlay' | 'none' = 'all'): { canvas: HTMLCanvasElement; x: number; y: number } {
  const src = pixelsWithMask(l);
  const fx = l.effects;
  if (which === 'none' || !anyEffect(fx)) return { canvas: src, x: l.x, y: l.y };
  const m = which === 'all' ? effectReach(fx) : 0;
  const c = createCanvas(src.width + 2 * m, src.height + 2 * m, true);
  c.ctx.drawImage(src, m, m);
  const img = c.ctx.getImageData(0, 0, c.canvas.width, c.canvas.height);
  if (which === 'all') renderEffects(img, fx, fxOptions(doc));
  else applyOverlay(img, fx.overlay, fxOptions(doc));
  c.ctx.putImageData(img, 0, 0);
  return { canvas: c.canvas, x: l.x - m, y: l.y - m };
}

/** A clipping base's effects once its color overlay went into its pixels: the rest stay live (null when none are left). */
function withoutOverlay(fx: LayerEffects | null): LayerEffects | null {
  if (!fx) return null;
  const rest = { ...fx, overlay: { ...fx.overlay, on: false } };
  return anyEffect(rest) ? rest : null;
}

export function mergeDown(doc: Doc) {
  const upper = doc.active;
  if (!upper) fail('Select a layer first.');
  if (isGroup(upper)) fail('Use Layer › Merge Group to merge a group.');
  // a clipping mask's base takes in the layers clipped onto it, as Photoshop's Merge Clipping Mask does
  const clipped = clippedOn(doc.layers, upper!).filter((l) => l.visible && !l.reference);
  if (clipped.length && isRaster(upper)) return mergeClipped(doc, upper, clipped);
  // the layer below in the same group
  const lower = siblingBelow(doc.layers, upper!);
  if (!lower) fail('There is no layer below to merge into.');
  if (isGroup(lower)) fail(`The layer below, "${lower!.name}", is a group. Drag this layer into it, or merge the group first.`);
  if (!isRaster(lower)) fail('The layer below is an adjustment layer, which has no pixels to merge into.');
  const lo = lower as RasterLayer;
  // onto its base a clipped layer keeps to the base's shape; anything else merged into a clipped layer would be clipped too
  const atop = clipBase(doc.layers, upper!) === lo;
  if (lo.clip && !upper!.clip) fail(`The layer below, "${lo.name}", is clipped to the layer under it, so this layer would be clipped too. Release the clipping mask first.`);
  // a reference layer never exports: merging into or out of one would hide art from exports, or bake a sketch in
  if (upper!.reference) fail(`"${upper!.name}" is a reference layer, so it doesn't merge. Turn off Layer › Reference Layer first to merge it.`);
  if (lo.reference) fail(`The layer below, "${lo.name}", is a reference layer, which never exports. Move this layer under it, or turn off Layer › Reference Layer, to merge.`);
  const lock = lockedBy(lo);
  if (lock) fail(`"${lock.name}" is locked.`);
  if (!upper!.visible) fail('The layer is hidden. Show it before merging.');
  if (!lo.visible) fail('The layer below is hidden. Show it before merging.');
  const up = upper!;
  doc.structural(
    'Merge Down',
    () => {
      // the result differs per frame when either layer does
      if (isRaster(up) && up.animated && !lo.animated && doc.frames.length > 1) doc.makeAnimated(lo, true);
      // the effects of both go into the pixels; onto its base a clipped layer leaves the base's own (bar its color
      // overlay, now under the merged pixels) live, as they're made from the base's shape, which stays
      const loFx = atop ? 'overlay' : 'all';
      if (lo.animated) {
        // a linked cel stays one cel only where what lands on it is the same on all its frames, and merges once
        unevenLinks(doc, lo, up);
        const once = doc.linkOnce();
        doc.eachFrame(() => {
          if (once(lo)) mergeInto(doc, up, lo, atop, loFx);
        });
      } else mergeInto(doc, up, lo, atop, loFx);
      lo.effects = atop ? withoutOverlay(lo.effects) : null;
      // merging gives ordinary pixels, as with type layers
      changeTilemap(lo, null);
      doc.layers.splice(doc.layers.indexOf(up), 1);
      doc.activeId = lo.id;
      doc.editMask = false;
    },
    'merge',
  );
}

/**
 * Merge Down on a clipping mask's base (Merge Clipping Mask): the visible layers clipped onto it go into its pixels,
 * keeping its shape. Hidden and reference ones stay, clipped onto the result.
 */
function mergeClipped(doc: Doc, base: RasterLayer, clipped: Layer[]) {
  const lock = lockedBy(base);
  if (lock) fail(`"${lock.name}" is locked.`);
  if (!base.visible) fail('The layer is hidden. Show it before merging.');
  const group = clipped.find(isGroup);
  if (group) fail(`"${group.name}" is a group clipped onto this layer. Merge the group first (Layer › Merge Group).`);
  doc.structural(
    'Merge Clipping Mask',
    () => {
      if (!base.animated && doc.frames.length > 1 && clipped.some((l) => isRaster(l) && l.animated)) doc.makeAnimated(base, true);
      // (the base's color overlay goes in under the first; its other effects stay live)
      const all = () => clipped.forEach((up, i) => mergeInto(doc, up, base, true, i ? 'none' : 'overlay'));
      if (base.animated) {
        // linked cels: split where the clipped layers differ between their frames, then merge into each link once
        for (const up of clipped) unevenLinks(doc, base, up);
        const once = doc.linkOnce();
        doc.eachFrame(() => {
          if (once(base)) all();
        });
      } else all();
      base.effects = withoutOverlay(base.effects);
      changeTilemap(base, null);
      doc.layers = doc.layers.filter((l) => !clipped.includes(l));
      doc.activeId = base.id;
      doc.editMask = false;
    },
    'merge',
  );
}

/**
 * Before `up` merges into `lo` frame by frame: the frames of each of lo's linked cels get copies of their own where
 * what lands on them differs from frame to frame (up has cels there that are not linked together).
 */
function unevenLinks(doc: Doc, lo: RasterLayer, up: Layer) {
  if (!isRaster(up) || !up.animated) return;
  doc.stash();
  const home = doc.loadedFrameId;
  const linkOf = (l: RasterLayer, id: string) => (id === home ? l.celLink : (l.cels.get(id)?.link ?? null));
  const links = new Map<string, string[]>();
  for (const f of doc.frames) {
    const k = linkOf(lo, f.id);
    if (k) links.set(k, [...(links.get(k) ?? []), f.id]);
  }
  for (const ids of links.values()) {
    const u = linkOf(up, ids[0]);
    if (ids.length < 2 || (u && ids.every((id) => linkOf(up, id) === u))) continue;
    for (const id of ids) {
      const own = cloneCel(lo.cels.get(id)!);
      lo.cels.set(id, own);
      if (id === home) applyCel(lo, own);
    }
  }
}

/**
 * Draws `up` (with its mask, opacity and blend, or its adjustment) into `lo`. `atop`: up is clipped onto lo, so it
 * keeps to lo's pixels, the way the compositor draws a clipping mask.
 */
function mergeInto(doc: Doc, up: Layer, lo: RasterLayer, atop = false, loFx: 'all' | 'overlay' | 'none' = 'all') {
  // both layers as they show, effects drawn in
  const low = shownPixels(doc, lo, loFx);
  const upp = isRaster(up) ? shownPixels(doc, up) : null;
  const lb = { x: low.x, y: low.y, w: low.canvas.width, h: low.canvas.height };
  const ub = upp ? intersect({ x: upp.x, y: upp.y, w: upp.canvas.width, h: upp.canvas.height }, inflate(doc.rect, Math.max(doc.width, doc.height))) : null;
  const nb = ub ? union(lb, ub)! : lb;
  const c = createCanvas(nb.w, nb.h);
  // the lower cel's own opacity goes into its pixels, so what lands on top keeps its full strength
  c.ctx.globalAlpha = lo.celOpacity;
  c.ctx.drawImage(low.canvas, lb.x - nb.x, lb.y - nb.y);
  c.ctx.globalAlpha = 1;
  lo.celOpacity = 1;
  if (isRaster(up) && atop) {
    // blend onto a copy, then put that back atop the lower pixels (a normal layer goes atop directly)
    const op = blendOp(up.blend);
    const s = op === 'source-over' ? c : cloneCanvas(c.canvas);
    s.ctx.globalAlpha = up.opacity * up.celOpacity;
    s.ctx.globalCompositeOperation = op === 'source-over' ? 'source-atop' : op;
    s.ctx.drawImage(upp!.canvas, upp!.x - nb.x, upp!.y - nb.y);
    s.ctx.globalAlpha = 1;
    s.ctx.globalCompositeOperation = 'source-over';
    if (s !== c) {
      c.ctx.globalCompositeOperation = 'source-atop';
      c.ctx.drawImage(s.canvas, 0, 0);
      c.ctx.globalCompositeOperation = 'source-over';
    }
  } else if (isRaster(up)) {
    c.ctx.globalAlpha = up.opacity * up.celOpacity;
    c.ctx.globalCompositeOperation = blendOp(up.blend);
    c.ctx.drawImage(upp!.canvas, upp!.x - nb.x, upp!.y - nb.y);
    c.ctx.globalAlpha = 1;
    c.ctx.globalCompositeOperation = 'source-over';
  } else if (up.kind === 'adjustment') {
    const mask = up.mask && up.mask.enabled ? { source: up.mask.canvas, x: -nb.x, y: -nb.y } : null;
    const out = adjustRegion(c.canvas, { x: 0, y: 0, w: nb.w, h: nb.h }, up, mask);
    c.ctx.globalCompositeOperation = 'copy';
    c.ctx.drawImage(out, 0, 0, nb.w, nb.h, 0, 0, nb.w, nb.h);
    c.ctx.globalCompositeOperation = 'source-over';
  }
  lo.kind = 'raster';
  lo.text = null;
  lo.setCanvas(c.canvas, nb.x, nb.y, null);
}

/**
 * The flattened image as a new layer: one cel per frame when any of the layers is animated,
 * otherwise a single image shared by every frame.
 */
function flattenedLayer(doc: Doc, layers: Layer[], name: string): RasterLayer {
  const l = new RasterLayer(name, doc.width, doc.height);
  l.animated = layers.some((x) => isRaster(x) && x.animated);
  if (l.animated && doc.frames.length > 1) {
    doc.frames.forEach((f, i) => {
      const c = cloneCanvas(doc.renderFrame(i)).canvas;
      l.cels.set(f.id, { canvas: c, x: 0, y: 0, mask: null, kind: 'raster', text: null });
    });
    l.setCanvas(l.cels.get(doc.frame.id)!.canvas, 0, 0, null);
  } else {
    l.setCanvas(cloneCanvas(doc.renderFrame(doc.frameIndex)).canvas, 0, 0, null);
  }
  return l;
}

export function mergeVisible(doc: Doc) {
  // reference layers never export, so they stay as they are (the merged picture leaves them out too)
  const vis = doc.layers.filter((l) => l.visible && !l.reference);
  if (hasTree(doc.layers)) return mergeVisibleTree(doc);
  if (vis.length < 2) fail('Merging needs at least two visible layers.');
  const merged = flattenedLayer(doc, vis, isRaster(vis[0]) ? vis[0].name : 'Merged');
  doc.structural(
    'Merge Visible',
    () => {
      // the merged picture goes where the lowest merged layer was. Of the layers that sat between the merged ones,
      // reference layers (a sketch under the ink) go under it, where they can't cover the art; hidden ones go over it
      const at = vis.map((l) => doc.indexOf(l));
      const lo = Math.min(...at);
      const hi = Math.max(...at);
      const between = doc.layers.slice(lo, hi + 1).filter((l) => !vis.includes(l));
      doc.layers = [...doc.layers.slice(0, lo), ...between.filter((l) => l.reference), merged, ...between.filter((l) => !l.reference), ...doc.layers.slice(hi + 1)];
      doc.activeId = merged.id;
      doc.editMask = false;
    },
    'merge',
  );
}

/**
 * Merge Visible with groups or clipping: every shown layer (visible, in visible groups, on a visible base, not a reference layer) goes into one
 * picture at the top level, where the lowest of them was, and groups left with nothing in them go. Hidden layers
 * and reference layers stay in their groups; those groups go over the picture, or under it when they hold a
 * reference layer, as single layers do.
 */
function mergeVisibleTree(doc: Doc) {
  const merges = new Set(doc.layers.filter((l) => !isGroup(l) && rendersIn(doc.layers, l) && !l.reference));
  if (merges.size < 2) fail('Merging needs at least two visible layers.');
  // groups whose layers all merge go too
  for (const l of doc.layers) if (isGroup(l) && isShown(l) && blockOf(doc.layers, l).slice(0, -1).every((x) => merges.has(x))) merges.add(l);
  const leaves = doc.layers.filter((l) => merges.has(l) && !isGroup(l));
  const merged = flattenedLayer(doc, leaves, isRaster(leaves[0]) ? leaves[0].name : 'Merged');
  doc.structural(
    'Merge Visible',
    () => {
      const blocks: Layer[][] = [];
      for (const l of doc.layers) if (!l.parent) blocks.push(blockOf(doc.layers, l));
      const touched = blocks.map((b) => b.some((x) => merges.has(x)));
      const lo = touched.indexOf(true);
      const hi = touched.lastIndexOf(true);
      const under: Layer[] = [];
      const over: Layer[] = [];
      for (let i = lo; i <= hi; i++) {
        const rest = blocks[i].filter((x) => !merges.has(x));
        if (rest.length) (rest.some((x) => x.reference) ? under : over).push(...rest);
      }
      doc.layers = [...blocks.slice(0, lo).flat(), ...under, merged, ...over, ...blocks.slice(hi + 1).flat()];
      doc.activeId = merged.id;
      doc.editMask = false;
    },
    'merge',
  );
}

export function flattenImage(doc: Doc) {
  const flat = doc.layers.filter((x) => !isGroup(x) && rendersIn(doc.layers, x) && !x.reference);
  const l = flattenedLayer(doc, flat, 'Background');
  doc.structural(
    'Flatten Image',
    () => {
      // reference layers stay (they never export): those above the top flattened layer stay above the picture,
      // the rest go under it, where they can't cover the art
      const top = flat.length ? Math.max(...flat.map((x) => doc.indexOf(x))) : doc.layers.length - 1;
      const refs = (from: number, to: number) => doc.layers.slice(from, to).filter((x) => x.reference && !isGroup(x));
      doc.layers = [...refs(0, top), l, ...refs(top + 1, doc.layers.length)];
      // groups go, so the reference layers that were in them stand on their own
      for (const x of doc.layers) {
        x.parent = null;
        x.clip = false;
      }
      doc.activeId = l.id;
      doc.editMask = false;
    },
    'merge',
  );
}

/** Ctrl+J / Shift+Ctrl+J: copies (or cuts) the selected pixels to a new layer above. */
export function layerVia(doc: Doc, cut: boolean) {
  const l = doc.active;
  if (!l) fail('Select a layer first.');
  if (!doc.selection.active) {
    if (cut) fail('Select an area to cut to a new layer.');
    duplicateActive(doc);
    return;
  }
  if (isGroup(l)) fail(`"${l!.name}" is a group. Pick a layer inside it to copy pixels from.`);
  if (!isRaster(l)) fail('Adjustment layers have no pixels to copy.');
  const src = l as RasterLayer;
  const lock = cut ? lockedBy(src) : null;
  if (lock) fail(`"${lock.name}" is locked.`);
  const sel = doc.selection;
  const b = intersect(sel.bounds, src.bounds());
  if (!b) fail('The selected area of this layer is empty.');
  const r = b!;
  const c = createCanvas(r.w, r.h);
  c.ctx.drawImage(src.canvas, src.x - r.x, src.y - r.y);
  c.ctx.globalCompositeOperation = 'destination-in';
  c.ctx.drawImage(sel.canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  doc.structural(
    cut ? 'Layer via Cut' : 'Layer via Copy',
    () => {
      if (cut) {
        const base = cloneCanvas(src.canvas);
        base.ctx.globalCompositeOperation = 'destination-out';
        base.ctx.drawImage(sel.canvas, -src.x, -src.y);
        src.kind = 'raster';
        src.text = null;
        src.setCanvas(base.canvas, src.x, src.y);
      }
      const nl = new RasterLayer(doc.nextLayerName(), r.w, r.h, r.x, r.y);
      nl.setCanvas(c.canvas, r.x, r.y, null);
      // shared layers give shared copies; from an animated layer only this frame's pixels come
      nl.animated = src.animated;
      const at = doc.indexOf(src) + 1;
      nl.parent = src.parent;
      nl.clip = landsInClip(doc.layers, at, src.parent);
      doc.layers.splice(at, 0, nl);
      doc.activeId = nl.id;
      doc.editMask = false;
    },
    'layer-add',
  );
}

/** Turns a type layer into ordinary pixels. */
export function rasterizeLayer(doc: Doc, layer: Layer) {
  if (!isRaster(layer) || layer.kind !== 'text') fail('Only type layers need rasterizing.');
  const l = layer as RasterLayer;
  doc.structural(
    'Rasterize Type',
    () =>
      eachCelOf(doc, l, () => {
        if (l.kind !== 'text') return;
        l.kind = 'raster';
        l.text = null;
        l.setCanvas(cloneCanvas(l.canvas).canvas, l.x, l.y);
      }),
    'text',
  );
}

/**
 * Runs fn with each of the layer's cels loaded in turn (once for shared and adjustment layers),
 * so layer-wide changes such as masks reach every frame. For use inside structural.
 */
function eachCelOf(doc: Doc, layer: Layer, fn: () => void) {
  if (isRaster(layer) && layer.animated && doc.frames.length > 1) {
    // a linked cel is one cel, so it changes once
    const once = doc.linkOnce();
    doc.eachFrame(() => {
      if (once(layer)) fn();
    });
  } else fn();
}

// ---------- masks ----------

export type MaskMode = 'reveal' | 'hide' | 'selection' | 'hide-selection';

export function addMask(doc: Doc, layer: Layer, mode: MaskMode) {
  if (layer.mask) fail('This layer already has a mask.');
  if ((mode === 'selection' || mode === 'hide-selection') && !doc.selection.active) mode = mode === 'selection' ? 'reveal' : 'hide';
  doc.structural(
    'Add Layer Mask',
    () =>
      eachCelOf(doc, layer, () => {
        if (layer.mask) return;
        if (isRaster(layer)) layer.ensureCovers(doc.rect);
        const o = maskOrigin(layer);
        const w = isRaster(layer) ? layer.canvas.width : doc.width;
        const h = isRaster(layer) ? layer.canvas.height : doc.height;
        const m = createMask(w, h, mode === 'reveal' || mode === 'hide-selection');
        if (mode === 'selection') m.ctx.drawImage(doc.selection.canvas, -o.x, -o.y);
        if (mode === 'hide-selection') {
          m.ctx.globalCompositeOperation = 'destination-out';
          m.ctx.drawImage(doc.selection.canvas, -o.x, -o.y);
          m.ctx.globalCompositeOperation = 'source-over';
        }
        layer.mask = m;
        layer.touch();
        doc.editMask = true;
      }),
    'mask',
  );
}

export function deleteMask(doc: Doc, layer: Layer) {
  if (!layer.mask) fail('This layer has no mask.');
  doc.structural(
    'Delete Layer Mask',
    () =>
      eachCelOf(doc, layer, () => {
        layer.mask = null;
        layer.touch();
        doc.editMask = false;
      }),
    'mask',
  );
}

export function applyMask(doc: Doc, layer: Layer) {
  if (!layer.mask) fail('This layer has no mask.');
  if (!isRaster(layer)) fail(`${isGroup(layer) ? 'Groups' : 'Adjustment layers'} keep their mask; there are no pixels to apply it to.`);
  const l = layer as RasterLayer;
  doc.structural(
    'Apply Layer Mask',
    () =>
      eachCelOf(doc, l, () => {
        if (!l.mask) return;
        const c = cloneCanvas(l.canvas);
        c.ctx.globalCompositeOperation = 'destination-in';
        c.ctx.drawImage(l.mask.canvas, 0, 0);
        l.kind = 'raster';
        l.text = null;
        l.setCanvas(c.canvas, l.x, l.y, null);
        doc.editMask = false;
      }),
    'mask',
  );
}

export function toggleMask(doc: Doc, layer: Layer) {
  const m = layer.mask;
  if (!m) fail('This layer has no mask.');
  // every frame's mask of an animated layer goes on or off together
  const all = new Set<LayerMask>([m!]);
  if (isRaster(layer)) for (const c of layer.cels.values()) if (c.mask) all.add(c.mask);
  const flip = () => {
    const on = !m!.enabled;
    for (const x of all) x.enabled = on;
    layer.touch();
    doc.structureChanged();
  };
  flip();
  doc.history.push(new FnEntry(m!.enabled ? 'Enable Layer Mask' : 'Disable Layer Mask', flip, flip, 0, 'mask'));
}

export function invertMask(doc: Doc, layer: Layer) {
  const m = layer.mask;
  if (!m) fail('This layer has no mask.');
  doc.structural(
    'Invert Mask',
    () =>
      eachCelOf(doc, layer, () => {
        const k = layer.mask;
        if (!k) return;
        const c = createCanvas(k.canvas.width, k.canvas.height);
        c.ctx.fillStyle = '#000';
        c.ctx.fillRect(0, 0, c.canvas.width, c.canvas.height);
        c.ctx.globalCompositeOperation = 'destination-out';
        c.ctx.drawImage(k.canvas, 0, 0);
        c.ctx.globalCompositeOperation = 'source-over';
        layer.mask = { canvas: c.canvas, ctx: c.ctx, enabled: k.enabled };
        layer.touch();
      }),
    'mask',
  );
}

/** Loads a layer's mask (or its transparency) as the selection. */
export function selectionFromLayer(doc: Doc, layer: Layer, useMask: boolean) {
  const s = createCanvas(doc.width, doc.height);
  if (useMask && layer.mask) {
    const o = maskOrigin(layer);
    s.ctx.drawImage(layer.mask.canvas, o.x, o.y);
  } else if (isRaster(layer)) {
    s.ctx.drawImage(layer.canvas, layer.x, layer.y);
  } else if (isGroup(layer)) {
    // A group's pixels: those of every layer showing inside it, each with its mask, whether or not the group itself
    // is hidden (as for a single layer). A clipped layer shows only inside its base, which is already there.
    const shows = (l: Layer) => {
      for (let p: Layer | null = l; p && p !== layer; p = p.parent) if (!p.visible) return false;
      return true;
    };
    for (const l of blockOf(doc.layers, layer)) {
      if (!isRaster(l) || !shows(l) || clipBase(doc.layers, l)) continue;
      s.ctx.drawImage(pixelsWithMask(l), l.x, l.y);
    }
  } else fail('Adjustment layers have no pixels.');
  doc.changeSelection('Load Selection', (sel) => sel.combineCanvas(s.canvas, 'replace', null));
}

// ---------- region edits ----------

/** Turns mask alpha into an opaque gray image, and back. */
const ALPHA_TO_GRAY = () =>
  svgFilter([{ tag: 'feColorMatrix', attrs: { type: 'matrix', values: '0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1' } }]);
const GRAY_TO_ALPHA = () => svgFilter([{ tag: 'feColorMatrix', attrs: { type: 'luminanceToAlpha' } }]);

export interface RegionInfo {
  /** Doc position of the canvas handed to the edit function (includes padding). */
  x: number;
  y: number;
  /** Padding around the edited rect, in pixels. */
  pad: number;
  /** True when editing a mask: the canvas is grayscale, white = reveal. */
  mask: boolean;
  /** Where on that canvas the target's own pixels are: past this its edge pixels are carried on. */
  inside?: Rect;
}

export type RegionFn = (src: HTMLCanvasElement, info: RegionInfo) => HTMLCanvasElement;

/**
 * An edit of the active layer's pixels (or mask), limited to the selection, with live preview.
 * The edit function receives a copy of the pixels plus `pad` pixels of context on each side
 * (edges are extended) and returns a canvas of the same size.
 */
export class RegionEdit {
  readonly layer: Layer;
  readonly which: 'layer' | 'mask';
  readonly rect: Rect;
  private sel: HTMLCanvasElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private last: HTMLCanvasElement | null = null;

  constructor(
    readonly doc: Doc,
    private readonly o: { grow?: boolean; allowText?: boolean; selection?: { canvas: HTMLCanvasElement; bounds: Rect } | null; which?: 'layer' | 'mask' } = {},
  ) {
    const l = doc.active;
    if (!l) fail('Select a layer first.');
    const layer = l!;
    const lock = lockedBy(layer);
    if (lock) fail(`"${lock.name}" is locked.`);
    const hid = hiddenBy(layer);
    if (hid) fail(`"${hid.name}" is hidden. Show it first.`);
    const which: 'layer' | 'mask' = o.which ?? (doc.editMask && layer.mask ? 'mask' : 'layer');
    if (which === 'mask' && !layer.mask) fail(`"${layer.name}" has no mask here.`);
    if (which === 'layer') {
      if (isGroup(layer)) fail(`"${layer.name}" is a group. Pick a layer inside it${layer.mask ? ', or its mask' : ''}.`);
      if (!isRaster(layer)) fail('Adjustment layers have no pixels. Select its mask, or a pixel layer.');
      if ((layer as RasterLayer).kind === 'text' && !o.allowText) fail('This is a type layer. Rasterize it first (Layer › Rasterize Type).');
    }
    this.layer = layer;
    this.which = which;
    const selection = o.selection !== undefined ? o.selection : doc.selection.active ? { canvas: doc.selection.canvas, bounds: doc.selection.bounds! } : null;
    if (o.grow && which === 'layer') {
      const want = intersect(selection ? selection.bounds : doc.rect, doc.rect);
      if (want) (layer as RasterLayer).ensureCovers(want);
    }
    const tb = this.targetBounds();
    const r = selection ? intersect(selection.bounds, tb) : (intersect(tb, doc.rect) ?? tb);
    if (!r) fail('The selected area does not overlap this layer.');
    this.rect = snapOut(r!);
    if (selection) {
      const s = createCanvas(this.rect.w, this.rect.h);
      s.ctx.drawImage(selection.canvas, this.rect.x, this.rect.y, this.rect.w, this.rect.h, 0, 0, this.rect.w, this.rect.h);
      this.sel = s.canvas;
    }
  }

  private target(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; x: number; y: number } {
    if (this.which === 'mask') {
      const o = maskOrigin(this.layer);
      return { canvas: this.layer.mask!.canvas, ctx: this.layer.mask!.ctx, x: o.x, y: o.y };
    }
    const l = this.layer as RasterLayer;
    return { canvas: l.canvas, ctx: l.ctx, x: l.x, y: l.y };
  }

  private targetBounds(): Rect {
    const t = this.target();
    return { x: t.x, y: t.y, w: t.canvas.width, h: t.canvas.height };
  }

  private srcCache: { pad: number; canvas: HTMLCanvasElement } | null = null;

  /** Copies the rect plus padding (edges extended) out of the target (cached: previews reuse it). */
  private source(pad: number): HTMLCanvasElement {
    if (this.srcCache?.pad === pad) return this.srcCache.canvas;
    const c = this.readSource(pad);
    this.srcCache = { pad, canvas: c };
    return c;
  }

  /** The pixels the edit starts from (a copy; with mask targets, gray). */
  sourcePixels(): HTMLCanvasElement {
    return this.source(0);
  }

  private readSource(pad: number): HTMLCanvasElement {
    const t = this.target();
    const r = this.rect;
    const W = r.w + pad * 2;
    const H = r.h + pad * 2;
    const ox = r.x - pad;
    const oy = r.y - pad;
    const c = createCanvas(W, H);
    const avail = intersect(inflate(r, pad), this.targetBounds())!;
    const ax = avail.x - ox;
    const ay = avail.y - oy;
    if (this.which === 'mask') c.ctx.filter = ALPHA_TO_GRAY();
    c.ctx.drawImage(t.canvas, avail.x - t.x, avail.y - t.y, avail.w, avail.h, ax, ay, avail.w, avail.h);
    c.ctx.filter = 'none';
    if (pad > 0) {
      const ctx = c.ctx;
      if (ax > 0) ctx.drawImage(c.canvas, ax, ay, 1, avail.h, 0, ay, ax, avail.h);
      const right = ax + avail.w;
      if (right < W) ctx.drawImage(c.canvas, right - 1, ay, 1, avail.h, right, ay, W - right, avail.h);
      if (ay > 0) ctx.drawImage(c.canvas, 0, ay, W, 1, 0, 0, W, ay);
      const bottom = ay + avail.h;
      if (bottom < H) ctx.drawImage(c.canvas, 0, bottom - 1, W, 1, 0, bottom, W, H - bottom);
    }
    return c.canvas;
  }

  /** Runs the edit function and returns the new pixels of the rect (in the target's format). */
  compute(fn: RegionFn, pad = 0): HTMLCanvasElement {
    pad = Math.max(0, Math.ceil(pad));
    const src = this.source(pad);
    const r = this.rect;
    // the part readSource copies from the target, as it works it out
    const avail = intersect(inflate(r, pad), this.targetBounds());
    const inside = avail ? { x: avail.x - (r.x - pad), y: avail.y - (r.y - pad), w: avail.w, h: avail.h } : undefined;
    const out = fn(src, { x: r.x - pad, y: r.y - pad, pad, mask: this.which === 'mask', inside });
    const c = createCanvas(r.w, r.h);
    if (this.which === 'mask') c.ctx.filter = GRAY_TO_ALPHA();
    c.ctx.drawImage(out, pad, pad, r.w, r.h, 0, 0, r.w, r.h);
    c.ctx.filter = 'none';
    this.last = c.canvas;
    return c.canvas;
  }

  /** Writes new pixels into ctx at (x, y), blending by the selection's softness. */
  private write(ctx: CanvasRenderingContext2D, x: number, y: number, pixels: HTMLCanvasElement) {
    const r = this.rect;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    if (!this.sel) {
      ctx.clearRect(x, y, r.w, r.h);
      ctx.drawImage(pixels, x, y);
    } else {
      const t = createCanvas(r.w, r.h);
      t.ctx.drawImage(pixels, 0, 0);
      t.ctx.globalCompositeOperation = 'destination-in';
      t.ctx.drawImage(this.sel, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(this.sel, x, y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(t.canvas, x, y);
    }
    ctx.restore();
  }

  /** Shows the result of fn live, without changing the document. */
  preview(fn: RegionFn, pad = 0) {
    const pixels = this.compute(fn, pad);
    const t = this.target();
    if (!this.previewCanvas || this.previewCanvas.width !== t.canvas.width || this.previewCanvas.height !== t.canvas.height) {
      this.previewCanvas = createCanvas(t.canvas.width, t.canvas.height).canvas;
    }
    const pctx = this.previewCanvas.getContext('2d')!;
    pctx.globalCompositeOperation = 'copy';
    pctx.drawImage(t.canvas, 0, 0);
    pctx.globalCompositeOperation = 'source-over';
    this.write(pctx, this.rect.x - t.x, this.rect.y - t.y, pixels);
    this.doc.live = { kind: 'replace', layer: this.layer, target: this.which, canvas: this.previewCanvas };
    this.doc.markPixels(this.rect);
  }

  /** Stops previewing. */
  cancel() {
    if (this.doc.live?.kind === 'replace' && this.doc.live.layer === this.layer) this.doc.live = null;
    this.doc.markPixels(this.rect);
  }

  /** Applies the edit as one undo step. Reuses the last preview unless fn is given. */
  commit(label: string, icon: string, fn?: RegionFn, pad = 0) {
    const pixels = fn ? this.compute(fn, pad) : this.last;
    if (this.doc.live?.kind === 'replace' && this.doc.live.layer === this.layer) this.doc.live = null;
    if (!pixels) return;
    const tx = this.doc.beginPixels(this.layer, this.which, this.rect, label, icon);
    if (!tx) return;
    const t = this.target();
    this.write(t.ctx, this.rect.x - t.x, this.rect.y - t.y, pixels);
    tx.commit();
  }

  /** Whether the layer has its own pixels on each frame, so the edit could reach all of them. */
  get spansFrames(): boolean {
    return this.doc.frames.length > 1 && isRaster(this.layer) && this.layer.animated;
  }

  /**
   * Applies fn to this layer (or its mask) on every frame, as one undo step. Frames with nothing
   * in the selected area are left alone.
   */
  commitAllFrames(label: string, icon: string, fn: RegionFn, pad = 0) {
    const doc = this.doc;
    if (doc.live?.kind === 'replace' && doc.live.layer === this.layer) doc.live = null;
    doc.structural(
      label,
      () => {
        // a linked cel is one cel, so it changes once
        const once = doc.linkOnce();
        doc.eachFrame(() => {
          if (!once(this.layer)) return;
          let e: RegionEdit;
          try {
            e = new RegionEdit(doc, { ...this.o, which: this.which });
          } catch {
            return;
          }
          e.replaceTarget(e.compute(fn, pad));
        });
      },
      icon,
    );
  }

  /**
   * Puts what fn changes on a new layer above instead, as one undo step, and leaves this layer as it is: only the
   * pixels that change, on this frame or (with `all`) on every frame. The new layer becomes the active one.
   */
  commitAsLayer(label: string, icon: string, fn: RegionFn, pad = 0, all = false, name = 'Layer') {
    if (this.which === 'mask') {
      this.commit(label, icon, fn, pad);
      return;
    }
    const doc = this.doc;
    if (doc.live?.kind === 'replace' && doc.live.layer === this.layer) doc.live = null;
    const src = this.layer as RasterLayer;
    doc.structural(
      label,
      () => {
        const nl = new RasterLayer(doc.nextLayerName(name), 1, 1);
        // from a shared layer the new one is shared too; from an animated one it has its own pixels on each frame
        nl.animated = src.animated;
        const put = (e: RegionEdit) => {
          const c = e.changes(e.compute(fn, pad));
          if (c) nl.setCanvas(c, e.rect.x, e.rect.y, null);
        };
        const at = doc.indexOf(src) + 1;
        nl.parent = src.parent;
        nl.clip = landsInClip(doc.layers, at, src.parent);
        doc.layers.splice(at, 0, nl);
        if (all && this.spansFrames)
          doc.eachFrame(() => {
            let e: RegionEdit;
            try {
              e = new RegionEdit(doc, { ...this.o, which: 'layer' });
            } catch {
              return;
            }
            put(e);
          });
        else put(this);
        doc.activeId = nl.id;
        doc.editMask = false;
      },
      icon,
    );
  }

  /** The pixels of the rect that writing `pixels` (through the selection) would change, the rest transparent; null if none. */
  private changes(pixels: HTMLCanvasElement): HTMLCanvasElement | null {
    const t = this.target();
    const r = this.rect;
    const c = createCanvas(r.w, r.h);
    c.ctx.drawImage(t.canvas, t.x - r.x, t.y - r.y);
    const before = c.ctx.getImageData(0, 0, r.w, r.h).data;
    this.write(c.ctx, 0, 0, pixels);
    const after = c.ctx.getImageData(0, 0, r.w, r.h);
    const a = after.data;
    let any = false;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] === before[i] && a[i + 1] === before[i + 1] && a[i + 2] === before[i + 2] && a[i + 3] === before[i + 3]) a[i] = a[i + 1] = a[i + 2] = a[i + 3] = 0;
      else any = true;
    }
    if (!any) return null;
    c.ctx.putImageData(after, 0, 0);
    return c.canvas;
  }

  /** Writes the new pixels into a copy of the target and puts the copy in its place (undo keeps the old one). */
  private replaceTarget(pixels: HTMLCanvasElement) {
    const t = this.target();
    const copy = createCanvas(t.canvas.width, t.canvas.height);
    copy.ctx.drawImage(t.canvas, 0, 0);
    this.write(copy.ctx, this.rect.x - t.x, this.rect.y - t.y, pixels);
    if (this.which === 'mask') {
      this.layer.mask = { ...this.layer.mask!, canvas: copy.canvas, ctx: copy.ctx };
      this.layer.touch();
    } else {
      const l = this.layer as RasterLayer;
      l.setCanvas(copy.canvas, l.x, l.y);
    }
  }
}

/** Runs a region edit immediately (no preview). */
export function editRegion(doc: Doc, label: string, icon: string, fn: RegionFn, o: { pad?: number; grow?: boolean; selection?: { canvas: HTMLCanvasElement; bounds: Rect } | null } = {}) {
  const e = new RegionEdit(doc, { grow: o.grow, selection: o.selection });
  e.commit(label, icon, fn, o.pad ?? 0);
}

// ---------- fill & stroke ----------

export interface FillOptions {
  color: RGB;
  opacity: number;
  blend: BlendMode;
  preserveTransparency: boolean;
}

function fillFn(o: FillOptions): RegionFn {
  return (src, info) => {
    const c = createCanvas(src.width, src.height);
    c.ctx.drawImage(src, 0, 0);
    const color = info.mask ? (() => {
      const g = Math.round(0.2126 * o.color.r + 0.7152 * o.color.g + 0.0722 * o.color.b);
      return `rgb(${g},${g},${g})`;
    })() : `rgb(${o.color.r},${o.color.g},${o.color.b})`;
    const layer = createCanvas(src.width, src.height);
    layer.ctx.fillStyle = color;
    layer.ctx.fillRect(0, 0, src.width, src.height);
    c.ctx.globalAlpha = o.opacity;
    c.ctx.globalCompositeOperation = info.mask ? 'source-over' : o.preserveTransparency ? 'source-atop' : blendOp(o.blend);
    if (o.preserveTransparency && o.blend !== 'normal' && !info.mask) {
      // blend, then keep the original alpha
      const b = createCanvas(src.width, src.height);
      b.ctx.drawImage(src, 0, 0);
      b.ctx.globalAlpha = o.opacity;
      b.ctx.globalCompositeOperation = blendOp(o.blend);
      b.ctx.drawImage(layer.canvas, 0, 0);
      b.ctx.globalAlpha = 1;
      b.ctx.globalCompositeOperation = 'destination-in';
      b.ctx.drawImage(src, 0, 0);
      return b.canvas;
    }
    c.ctx.drawImage(layer.canvas, 0, 0);
    return c.canvas;
  };
}

/** Edit › Fill: fills the selection (or the whole layer) with a colour. */
export function fillSelection(doc: Doc, o: FillOptions) {
  editRegion(doc, 'Fill', 'bucket', fillFn(o), { grow: !o.preserveTransparency });
}

/** Delete: clears the selected pixels (a mask is set to hide). */
export function clearSelection(doc: Doc) {
  if (!doc.selection.active) fail('Select an area to clear first.');
  editRegion(doc, 'Clear', 'eraser', (src, info) => {
    const c = createCanvas(src.width, src.height);
    if (info.mask) {
      c.ctx.fillStyle = '#000';
      c.ctx.fillRect(0, 0, src.width, src.height);
    }
    return c.canvas;
  });
}

/** Edit › Stroke: draws a border of `width` pixels along the selection edge. */
export function strokeSelection(doc: Doc, width: number, where: 'inside' | 'center' | 'outside', o: FillOptions) {
  const sel = doc.selection;
  if (!sel.active) fail('Make a selection to stroke first.');
  const copy = () => {
    const s = new Selection(doc.width, doc.height);
    s.restore(sel.snapshot());
    return s;
  };
  const outer = copy();
  const inner = copy();
  if (where === 'inside') inner.grow(-width);
  else if (where === 'outside') outer.grow(width);
  else {
    outer.grow(width / 2);
    inner.grow(-width / 2);
  }
  const ring = createCanvas(doc.width, doc.height);
  ring.ctx.drawImage(outer.canvas, 0, 0);
  ring.ctx.globalCompositeOperation = 'destination-out';
  ring.ctx.drawImage(inner.canvas, 0, 0);
  const b = outer.bounds;
  if (!b) fail('The selection is too small to stroke.');
  editRegion(doc, 'Stroke', 'stroke-rect', fillFn(o), { grow: true, selection: { canvas: ring.canvas, bounds: b! } });
}
