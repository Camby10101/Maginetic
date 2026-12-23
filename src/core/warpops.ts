// Free Transform's distort and perspective, and its clean pixel-art skew, applied to a layer as one undo step. It works
// as transformLayer (ops.ts) does, on the selected pixels or the layer's content, its mask and type layers alike, but
// draws the pixels through a homography by inverse mapping (warp.ts), or slides whole rows and columns (pixelskew.ts).
import { alphaBounds, cloneCanvas, createCanvas, cropCanvas, readPixels } from './canvas';
import type { Doc } from './doc';
import { inflate, intersect, multiply, union, type Mat, type Rect } from './geom';
import { createMask, type LayerMask, type RasterLayer } from './layer';
import { imgCanvas, OpError, pixelArtOf, transformedBounds } from './ops';
import type { PixelArtSource } from './pixelscale';
import { skewPixelArt, skewPixelArtMask } from './pixelskew';
import { multiplyH, quadBounds, quadOf, warpImage, type Homography } from './warp';

/**
 * Where pixels go (document coordinates to document coordinates): through a homography, taking the nearest pixel or
 * blending (smooth), or through an affine skew the Pixel art (clean) way.
 */
export type Warp = { kind: 'projective'; h: Homography; smooth: boolean } | { kind: 'skew'; m: Mat };

const pixelsOf = (c: HTMLCanvasElement): ImageData => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);

/** The warp for pixels lying at (x, y) rather than at the origin. */
function placed(w: Warp, x: number, y: number): Warp {
  return w.kind === 'skew' ? { kind: 'skew', m: multiply(w.m, [1, 0, 0, 1, x, y]) } : { ...w, h: multiplyH(w.h, [1, 0, x, 0, 1, y, 0, 0, 1]) };
}

/**
 * Where a w × h picture at the origin goes: its bounds in whole pixels (with room for a soft or slid edge), cut to a
 * document's size beyond each edge as transformedBounds does. Null when nothing of it is left.
 */
export function warpBounds(doc: Doc, w: Warp, sw: number, sh: number): Rect | null {
  if (w.kind === 'skew') {
    const r = transformedBounds(doc, w.m, sw, sh);
    // rows and columns slide by whole pixels, up to a pixel past the exact slant
    return r && inflate(r, 2);
  }
  const q = quadOf(w.h, sw, sh);
  if (!q) return null;
  const r = inflate(quadBounds(q), w.smooth ? 1 : 0);
  const pad = Math.max(doc.width, doc.height);
  let out = intersect(r, { x: -pad, y: -pad, w: doc.width + 2 * pad, h: doc.height + 2 * pad });
  if (out && out.w * out.h > 120_000_000) out = intersect(r, doc.rect);
  return out;
}

/** Pixel art (prepared) skewed by m (its pixels to document coordinates) into a new canvas covering r. */
export function skewArtThrough(art: PixelArtSource, m: Mat, r: Rect): HTMLCanvasElement {
  return imgCanvas(skewPixelArt(art, multiply([1, 0, 0, 1, -r.x, -r.y], m), r.w, r.h));
}

/** A selection or mask of the art's size skewed along with it (see skewArtThrough), so the two line up. */
export function skewMaskThrough(art: PixelArtSource, mask: HTMLCanvasElement, m: Mat, r: Rect): HTMLCanvasElement {
  return imgCanvas(skewPixelArtMask(art, pixelsOf(mask), multiply([1, 0, 0, 1, -r.x, -r.y], m), r.w, r.h));
}

/**
 * A canvas lying at the origin drawn through the warp into a new canvas covering r. `art` is the clean skew's
 * prepared pixels, shared by a picture and its mask (`asMask`) so they take the same rows and columns.
 */
function through(src: HTMLCanvasElement, w: Warp, r: Rect, art: PixelArtSource | null, asMask = false): HTMLCanvasElement {
  if (w.kind === 'skew') {
    const a = art ?? pixelArtOf(src);
    return asMask ? skewMaskThrough(a, src, w.m, r) : skewArtThrough(a, w.m, r);
  }
  const img = warpImage(pixelsOf(src), w.h, r, { smooth: w.smooth });
  return img ? imgCanvas(img) : createCanvas(r.w, r.h).canvas;
}

/** A layer mask warped with its layer; what the old mask didn't cover reveals, as with any other transform. */
function warpMask(mask: LayerMask, w: Warp, r: Rect, art: PixelArtSource | null): LayerMask {
  const c = createCanvas(r.w, r.h);
  c.ctx.fillStyle = '#000';
  c.ctx.fillRect(0, 0, r.w, r.h);
  const cover = createCanvas(mask.canvas.width, mask.canvas.height);
  cover.ctx.fillStyle = '#000';
  cover.ctx.fillRect(0, 0, mask.canvas.width, mask.canvas.height);
  c.ctx.globalCompositeOperation = 'destination-out';
  c.ctx.drawImage(through(cover.canvas, w, r, art, true), 0, 0);
  c.ctx.globalCompositeOperation = 'source-over';
  c.ctx.drawImage(through(mask.canvas, w, r, art, true), 0, 0);
  return { canvas: c.canvas, ctx: c.ctx, enabled: mask.enabled };
}

/**
 * Warps a layer, or only its selected pixels when there is a selection (they float off the layer and land warped,
 * and the selection goes with them). Without a selection it works on the layer's content, as Free Transform boxes it,
 * with its mask cut to the same box. A type layer becomes pixels.
 */
export function warpLayer(doc: Doc, layer: RasterLayer, w: Warp, label: string, icon = 'transform') {
  if (layer.locked) throw new OpError(`"${layer.name}" is locked.`);
  const sel = doc.selection;
  if (sel.active && layer.kind === 'raster') {
    const rect = intersect(sel.bounds, layer.bounds());
    if (!rect) throw new OpError('The selected area of this layer is empty.');
    const float = createCanvas(rect.w, rect.h);
    float.ctx.drawImage(layer.canvas, layer.x - rect.x, layer.y - rect.y);
    float.ctx.globalCompositeOperation = 'destination-in';
    float.ctx.drawImage(sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const selPart = createCanvas(rect.w, rect.h);
    selPart.ctx.drawImage(sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const base = cloneCanvas(layer.canvas);
    base.ctx.globalCompositeOperation = 'destination-out';
    base.ctx.drawImage(sel.canvas, -layer.x, -layer.y);
    const wf = placed(w, rect.x, rect.y);
    const out = warpBounds(doc, wf, rect.w, rect.h);
    const art = out && wf.kind === 'skew' ? pixelArtOf(float.canvas) : null;
    const moved = out ? through(float.canvas, wf, out, art) : null;
    const selMoved = out ? through(selPart.canvas, wf, out, art, true) : null;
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
  // the layer's content, as Free Transform boxed it (its empty margins would only make the warp slower)
  let src = layer.canvas;
  let sx = layer.x;
  let sy = layer.y;
  let srcMask = layer.mask;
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
  const wl = placed(w, sx, sy);
  const out = warpBounds(doc, wl, src.width, src.height);
  if (!out) {
    doc.replaceLayerCanvas(layer, createCanvas(1, 1).canvas, 0, 0, layer.mask ? createMask(1, 1, true) : null, label, icon);
    return;
  }
  const art = wl.kind === 'skew' ? pixelArtOf(src) : null;
  const canvas = through(src, wl, out, art);
  const mask = srcMask ? warpMask(srcMask, wl, out, art) : null;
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
