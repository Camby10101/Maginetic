// Copy, cut and paste. Pixels go to the system clipboard as PNG and to an internal clipboard
// that remembers where they came from (for Paste in Place) and keeps exact transparency.
import { blobToCanvas, canvasToBlob, createCanvas } from '../core/canvas';
import { flattenToCanvas, type Doc } from '../core/doc';
import { intersect, type Rect } from '../core/geom';
import { isRaster, RasterLayer } from '../core/layer';
import { clearSelection, OpError } from '../core/ops';
import { docFromImage } from '../io/formats';
import { platform, stripExt } from '../platform';
import { toast } from '../ui/feedback';
import { app } from './app';

let stamp = 0;
/** Size of the image we last put on the system clipboard, to recognise it when pasting. */
let written: { w: number; h: number } | null = null;

function sourceRect(doc: Doc, layerBounds: Rect | null): Rect | null {
  const base = doc.selection.active ? doc.selection.bounds! : doc.rect;
  const r = layerBounds ? intersect(base, layerBounds) : intersect(base, doc.rect);
  return r ? intersect(r, doc.rect) : null;
}

/** Pixels of the active layer (or the merged image) inside the selection. */
function grab(doc: Doc, merged: boolean, noLayer = 'Select a pixel layer to copy from (or use Copy Merged).'): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  let src: HTMLCanvasElement;
  let ox = 0;
  let oy = 0;
  let r: Rect | null;
  if (merged) {
    src = flattenToCanvas(doc);
    r = sourceRect(doc, null);
  } else {
    const l = doc.active;
    if (!isRaster(l)) {
      toast(noLayer);
      return null;
    }
    if (!l.visible) {
      toast(`"${l.name}" is hidden.`);
      return null;
    }
    src = l.canvas;
    ox = l.x;
    oy = l.y;
    r = sourceRect(doc, l.bounds());
  }
  if (!r || r.w < 1 || r.h < 1) {
    toast('The selected area is empty.');
    return null;
  }
  const c = createCanvas(r.w, r.h);
  c.ctx.drawImage(src, ox - r.x, oy - r.y);
  if (doc.selection.active) {
    c.ctx.globalCompositeOperation = 'destination-in';
    c.ctx.drawImage(doc.selection.canvas, -r.x, -r.y);
    c.ctx.globalCompositeOperation = 'source-over';
  }
  return { canvas: c.canvas, x: r.x, y: r.y };
}

async function put(g: { canvas: HTMLCanvasElement; x: number; y: number }) {
  stamp += 1;
  app.clipboard = { ...g, stamp };
  written = { w: g.canvas.width, h: g.canvas.height };
  try {
    await platform.clipboardWriteImage(await canvasToBlob(g.canvas));
  } catch {
    /* the internal clipboard still works */
  }
}

export async function copy(merged = false) {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const g = grab(doc, merged);
  if (!g) return;
  await put(g);
  toast(merged ? 'Copied merged' : 'Copied', 'ok', 1200);
}

export async function cut() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const g = grab(doc, false);
  if (!g) return;
  try {
    clearSelection(doc);
  } catch (err) {
    if (err instanceof OpError) {
      toast(err.message);
      return;
    }
    throw err;
  }
  await put(g);
}

/** The best image to paste: our own copy (with its position) unless something else was copied since. */
async function clipboardImage(): Promise<{ canvas: HTMLCanvasElement; x: number | null; y: number | null } | null> {
  const internal = app.clipboard;
  let sys: HTMLCanvasElement | null = null;
  try {
    const blob = await platform.clipboardReadImage();
    if (blob) sys = (await blobToCanvas(blob)).canvas;
  } catch {
    sys = null;
  }
  if (internal && (!sys || (written && sys.width === written.w && sys.height === written.h))) return { canvas: internal.canvas, x: internal.x, y: internal.y };
  if (sys) return { canvas: sys, x: null, y: null };
  return null;
}

export async function paste(inPlace = false) {
  const img = await clipboardImage();
  if (!img) {
    toast('There is no image on the clipboard.');
    return;
  }
  const doc = app.doc;
  if (!doc) {
    pasteAsDocument(img.canvas);
    return;
  }
  app.finishTool();
  let x: number;
  let y: number;
  if (inPlace && img.x !== null && img.y !== null) {
    x = img.x;
    y = img.y;
  } else {
    // centre on the visible part of the document
    const v = app.view.visibleDocRect();
    const vr = intersect(v, doc.rect) ?? doc.rect;
    x = Math.round(vr.x + vr.w / 2 - img.canvas.width / 2);
    y = Math.round(vr.y + vr.h / 2 - img.canvas.height / 2);
  }
  const layer = new RasterLayer(doc.nextLayerName(), img.canvas.width, img.canvas.height, x, y);
  layer.ctx.drawImage(img.canvas, 0, 0);
  doc.addLayer(layer, undefined, inPlace ? 'Paste in Place' : 'Paste');
  if (doc.selection.active) doc.changeSelection('Deselect', (s) => s.clear());
}

function pasteAsDocument(canvas: HTMLCanvasElement) {
  const c = createCanvas(canvas.width, canvas.height);
  c.ctx.drawImage(canvas, 0, 0);
  const doc = docFromImage('Pasted', c.canvas);
  doc.isNew = true;
  doc.markUnsaved();
  app.addDoc(doc);
}

export async function pasteNewDocument() {
  const img = await clipboardImage();
  if (!img) {
    toast('There is no image on the clipboard.');
    return;
  }
  pasteAsDocument(img.canvas);
}

/**
 * Edit › New Document from Selection: the selected pixels of the active layer, or of the whole image with `merged`, as
 * a new document of their own (which keeps the resolution and palette).
 */
export function newDocumentFromSelection(merged = false) {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  if (!doc.selection.active) {
    toast('Select an area first.');
    return;
  }
  const g = grab(doc, merged, 'Select a pixel layer first (or use New Document from Selection (Merged)).');
  if (!g) return;
  const nd = docFromImage(`${stripExt(doc.name) || 'Untitled'} selection`, g.canvas);
  nd.ppi = doc.ppi;
  // its pixels show the same shape (Image › Pixel Aspect Ratio)
  nd.pixelRatio = doc.pixelRatio;
  if (doc.palette) nd.palette = [...doc.palette];
  // the new document keeps the colour mode (its pixels are put in its colours once it shows)
  nd.colorMode = doc.colorMode;
  nd.transparentIndex = doc.transparentIndex;
  nd.isNew = true;
  nd.markUnsaved();
  app.addDoc(nd);
}

/** Adds an image as a new layer, centred (File › Place, drag and drop onto the canvas). */
export function placeImage(doc: Doc, name: string, canvas: HTMLCanvasElement) {
  const x = Math.round((doc.width - canvas.width) / 2);
  const y = Math.round((doc.height - canvas.height) / 2);
  const layer = new RasterLayer(name.replace(/\.[^.]+$/, ''), canvas.width, canvas.height, x, y);
  layer.ctx.drawImage(canvas, 0, 0);
  doc.addLayer(layer, undefined, 'Place Image');
}
