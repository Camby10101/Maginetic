// Animated GIF and PNG files open as documents with frames: one animated layer with each frame's picture
// cut down to what is drawn on it, and each frame's delay as its duration, so a downloaded or exported
// animation can be edited and exported again. The pictures are built up in animframes.ts (pure); this file
// lets the browser decode APNG frames and makes the document.
import { createCanvas, type CanvasPair } from '../core/canvas';
import { Doc, type Frame } from '../core/doc';
import { uid } from '../core/events';
import { applyCel, emptyCel, RasterLayer, type Cel } from '../core/layer';
import { cutToContent, FrameCompositor, frameDuration, MAX_DURATION, planFrames } from './animframes';
import { apngBox, isPNG, splitAPNG } from './apng';
import { isGIF, parseGIF, playGIF, type GifLayout } from './gifread';

export interface AnimImport {
  doc: Doc;
  /** Things the user should know: frames left out, damage read past. */
  warnings: string[];
}

/** Collects frames as cels of one animated layer, then makes the document. */
class FrameCollector {
  private frames: Frame[] = [];
  private cels: Cel[] = [];
  private long = 0;

  constructor(
    private width: number,
    private height: number,
  ) {}

  get count() {
    return this.frames.length;
  }

  /** Adds a frame: the whole picture as it shows, and how long it shows. */
  add(picture: Uint8ClampedArray, delay: number) {
    const cut = cutToContent(picture, this.width, this.height);
    let cel = emptyCel();
    if (cut) {
      const c = createCanvas(cut.w, cut.h);
      c.ctx.putImageData(new ImageData(cut.rgba, cut.w, cut.h), 0, 0);
      cel = { canvas: c.canvas, x: cut.x, y: cut.y, mask: null, kind: 'raster', text: null };
    }
    if (delay > MAX_DURATION) this.long++;
    this.frames.push({ id: uid('F'), duration: frameDuration(delay) });
    this.cels.push(cel);
  }

  /** The document, opened on its first frame with nothing to undo. */
  finish(name: string, warnings: string[]): AnimImport {
    const doc = new Doc(name, this.width, this.height);
    doc.initFrames(this.frames, 0, []);
    const layer = new RasterLayer('Layer 1', 1, 1);
    this.frames.forEach((f, i) => layer.cels.set(f.id, this.cels[i]));
    applyCel(layer, this.cels[0]);
    doc.layers.push(layer);
    doc.layerCounter = 1;
    doc.activeId = layer.id;
    doc.history.clear('Open');
    doc.isNew = false;
    doc.markSaved();
    doc.compositor.invalidate(null);
    const notes = [...warnings];
    if (this.long) notes.push(`Frames longer than ${MAX_DURATION / 1000} seconds were shortened to ${MAX_DURATION / 1000} seconds.`);
    return { doc, warnings: notes };
  }
}

/**
 * Opens an animated GIF or PNG (found by its content, whatever its name) as a document with a frame per
 * picture. Null when the bytes are not an animation: a still image, or something to leave to the browser,
 * which then opens it as before. Throws an Error with a user-facing message when the animation is too large.
 */
export async function importAnimation(bytes: Uint8Array, name: string): Promise<AnimImport | null> {
  if (isGIF(bytes)) return importGIF(bytes, name);
  if (isPNG(bytes)) return importAPNG(bytes, name);
  return null;
}

function importGIF(bytes: Uint8Array, name: string): AnimImport | null {
  let g: GifLayout;
  try {
    g = parseGIF(bytes);
  } catch {
    // the browser reads it as a still image, or says why it can't
    return null;
  }
  if (g.images.length < 2) return null;
  const plan = planFrames(g.width, g.height, g.images.length);
  const out = new FrameCollector(g.width, g.height);
  const warnings = playGIF(bytes, g, plan.keep, (picture, delay) => out.add(picture, delay));
  if (plan.note) warnings.unshift(plan.note);
  return out.finish(name, warnings);
}

async function importAPNG(bytes: Uint8Array, name: string): Promise<AnimImport | null> {
  const split = splitAPNG(bytes);
  if (!split || split.frames.length < 2) return null;
  const { width, height } = split;
  const plan = planFrames(width, height, split.frames.length);
  const comp = new FrameCompositor(width, height);
  const out = new FrameCollector(width, height);
  const scratch = createCanvas(1, 1, true);
  let bad = 0;
  for (const part of split.frames.slice(0, plan.keep)) {
    const rgba = await decodePNG(part.png, part.w, part.h, scratch);
    if (!rgba) bad++;
    out.add(comp.draw(apngBox(part, rgba)), part.delay);
  }
  // nothing could be read: the browser may still show the file's still image
  if (bad === out.count) return null;
  const warnings: string[] = [];
  if (plan.note) warnings.push(plan.note);
  if (split.declared > split.frames.length) warnings.push('Some frames were damaged or missing and were left out.');
  if (bad) warnings.push(`${bad} damaged frame${bad === 1 ? ' was' : 's were'} left as the frame before.`);
  return out.finish(name, warnings);
}

/** A standalone PNG of w × h px decoded by the browser, as straight RGBA; null when it can't be read. */
async function decodePNG(png: Uint8Array, w: number, h: number, scratch: CanvasPair): Promise<Uint8ClampedArray | null> {
  let bmp: ImageBitmap;
  try {
    // colours as decodeImage reads still images, so an animation looks the same as its first frame did before
    bmp = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'default' });
  } catch {
    return null;
  }
  try {
    if (bmp.width !== w || bmp.height !== h) return null;
    scratch.canvas.width = w;
    scratch.canvas.height = h;
    scratch.ctx.drawImage(bmp, 0, 0);
    return scratch.ctx.getImageData(0, 0, w, h).data;
  } finally {
    bmp.close();
  }
}
