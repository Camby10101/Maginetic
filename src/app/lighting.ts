// Light Preview (Window › Light Preview): a document's lights (core/lighting.ts), the sprite and normal map they light
// on a frame, the undo steps that change them, and Bake Light to New Layer, the one thing that puts light into pixels.
import { createCanvas, type CanvasPair } from '../core/canvas';
import type { Doc } from '../core/doc';
import type { HistoryEntry } from '../core/history';
import { applyCel, emptyCel, isRaster, RasterLayer, type Cel } from '../core/layer';
import { cloneLighting, decodeNormals, defaultLighting, lightImage, sameLighting, type Lighting } from '../core/lighting';
import { normalMap } from '../core/normalmap';
import { OpError } from '../core/ops';
import { toRGBs } from '../core/palette';
import type { RGB } from '../core/color';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';
import { currentSwatches } from './settings';

/** The panel lights at most this many pixels: a bigger picture is lit as a copy reduced in whole steps, so it keeps up. */
export const PREVIEW_PIXELS = 512 * 512;

/** The layer a document that was never lit takes its normals from: the first with "normal" in its name. */
export function normalLayerGuess(d: Doc): string | null {
  return d.layers.find((l) => isRaster(l) && /normal/i.test(l.name))?.id ?? null;
}

/** The document's lighting, or the default lighting while it was never changed (nothing is stored until then). */
export function lightingOf(d: Doc): Lighting {
  return d.lighting ?? defaultLighting(d.width, d.height, normalLayerGuess(d));
}

/** The layer the normals come from, while it is still in the document. */
export function normalLayerOf(d: Doc, l: Lighting): RasterLayer | null {
  const layer = l.normals.layer ? d.layerById(l.normals.layer) : null;
  return isRaster(layer) ? layer : null;
}

/** The colours lit pixels snap to: the palette the file came with, or else the Swatches panel's (as Aseprite export uses). */
export function lightColors(d: Doc): string[] {
  return d.palette ?? currentSwatches();
}

/** lightColors as RGB. */
export function lightPalette(d: Doc): RGB[] {
  return toRGBs(lightColors(d));
}

/**
 * Records the change from `before` (the lighting when the change began, so a whole drag is one step) to the
 * document's lighting now as one undo step. Changes with the same mergeKey right after one another fold into one
 * step, as the Layers panel's opacity does. Light changes don't belong to a frame, so undoing one stays on the frame
 * shown. A change that ends where it began leaves the document as it was.
 */
export function commitLighting(d: Doc, before: Lighting | null, label: string, mergeKey?: string) {
  const after = cloneLighting(d.lighting);
  // (no lighting stored shows the default lighting, so storing the default is no change either)
  const shown = (l: Lighting | null) => l ?? defaultLighting(d.width, d.height, normalLayerGuess(d));
  if (sameLighting(shown(before), shown(after))) {
    d.lighting = cloneLighting(before);
    return;
  }
  const was = cloneLighting(before);
  const entry: HistoryEntry & { after: Lighting | null } = {
    label,
    icon: 'light',
    bytes: 0,
    frame: null,
    after,
    mergeKey,
    undo() {
      d.lighting = cloneLighting(was);
    },
    redo() {
      d.lighting = cloneLighting(this.after);
    },
    mergeWith(next: HistoryEntry) {
      // a step the file was saved at stays as it was, so the change after it still counts as unsaved
      if (!d.dirty) return false;
      this.after = (next as typeof entry).after;
      return true;
    },
  };
  d.history.push(entry);
}

/** The size the panel lights a document at, and how many document pixels each of its pixels stands for. */
export function previewSize(d: Doc): { w: number; h: number; step: number } {
  const step = Math.max(1, Math.ceil(Math.sqrt((d.width * d.height) / PREVIEW_PIXELS)));
  return { w: Math.max(1, Math.ceil(d.width / step)), h: Math.max(1, Math.ceil(d.height / step)), step };
}

let work: CanvasPair | null = null;

/** Draws into a reusable canvas of w × h, kept on the CPU since its pixels are always read back. */
function readBack(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): ImageData {
  if (!work || work.canvas.width !== w || work.canvas.height !== h) work = createCanvas(w, h, true);
  const ctx = work.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  draw(ctx);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * The sprite the lights fall on, on frame i, w × h (the document's size or a reduced copy): every visible layer
 * flattened, as it exports (reference layers left out), without the normal map layer. `live` shows a stroke still
 * being painted on the current frame.
 */
export function spriteImage(d: Doc, i: number, l: Lighting, w: number, h: number, live: boolean): ImageData {
  const nl = normalLayerOf(d, l);
  let src: HTMLCanvasElement;
  // the canvas's own picture when it shows just that, as the Animation Preview does: nothing to render again
  if (live && i === d.frameIndex && !nl?.visible && !d.layers.some((x) => x.reference && x.visible)) {
    if (d.compositor.isDirty) d.compositor.render();
    src = d.compositor.canvas;
  } else src = d.renderFrame(i, nl ? (x) => x !== nl : undefined, live);
  return readBack(w, h, (ctx) => {
    ctx.imageSmoothingEnabled = w !== d.width || h !== d.height;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, d.width, d.height, 0, 0, w, h);
  });
}

/**
 * The surface directions on frame i for `sprite` (from spriteImage, at w × h): from the normal map layer, or worked
 * out from the sprite itself. A reduced copy gets its bevel and slopes scaled to match the full-size picture.
 */
export function spriteNormals(d: Doc, i: number, l: Lighting, sprite: ImageData): Float32Array {
  const { width: w, height: h } = sprite;
  const nl = normalLayerOf(d, l);
  if (nl) {
    const kx = w / d.width;
    const ky = h / d.height;
    const draw = () =>
      readBack(w, h, (ctx) => {
        ctx.imageSmoothingEnabled = kx < 1 || ky < 1;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(nl.canvas, nl.x * kx, nl.y * ky, nl.canvas.width * kx, nl.canvas.height * ky);
      });
    // the layer holds the current frame's pixels; others are loaded for a moment
    const map = i === d.frameIndex ? draw() : d.withFrame(i, draw);
    return decodeNormals(map, l.normals.flipY);
  }
  const k = Math.min(1, (w / d.width + h / d.height) / 2);
  const g = l.normals.gen;
  return decodeNormals(normalMap(sprite, { source: g.source, bevel: Math.max(1, g.bevel * k), strength: g.strength * k, smooth: g.smooth * k, flipY: false }));
}

/** Frame i lit at full size, as Bake Light puts it on the new layer; null when nothing on the frame shows. */
function litFrame(d: Doc, i: number, l: Lighting, palette: RGB[] | null): HTMLCanvasElement | null {
  const sprite = spriteImage(d, i, l, d.width, d.height, false);
  const lit = lightImage(sprite, spriteNormals(d, i, l, sprite), l, { palette });
  let any = false;
  for (let k = 3; k < lit.data.length && !any; k += 4) any = lit.data[k] > 0;
  if (!any) return null;
  const c = createCanvas(d.width, d.height);
  c.ctx.putImageData(new ImageData(lit.data as Uint8ClampedArray<ArrayBuffer>, lit.width, lit.height), 0, 0);
  return c.canvas;
}

/** A layer name not taken yet: "Baked Light", then "Baked Light 2"… */
function freeName(d: Doc, base: string): string {
  const taken = new Set(d.layers.map((l) => l.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/**
 * Bake Light to New Layer: the lit sprite of the current frame, or of every frame, on a new layer at the top, as one
 * undo step. The lights never change pixels otherwise. Returns the new layer.
 */
export function bakeLight(d: Doc, all: boolean): RasterLayer {
  const l = lightingOf(d);
  if (!l.lights.some((p) => p.on && p.intensity > 0)) throw new OpError('Every light is off: turn one on in the Light Preview panel first.');
  const palette = l.snap ? lightPalette(d) : null;
  const frames = all ? d.frames.map((_, i) => i) : [d.frameIndex];
  const lit = new Map<string, HTMLCanvasElement | null>();
  for (const i of frames) lit.set(d.frames[i].id, litFrame(d, i, l, palette));
  const layer = new RasterLayer(freeName(d, 'Baked Light'), 1, 1);
  d.structural(
    all && d.frames.length > 1 ? 'Bake Light on All Frames' : 'Bake Light',
    () => {
      // a frame with nothing lit, or one not baked, keeps an empty cel
      for (const [id, c] of lit) layer.cels.set(id, c ? { canvas: c, x: 0, y: 0, mask: null, kind: 'raster', text: null } : emptyCel());
      const cur: Cel = layer.cels.get(d.frame.id) ?? emptyCel();
      applyCel(layer, cur);
      d.layers.push(layer);
      d.activeId = layer.id;
      d.editMask = false;
    },
    'light',
  );
  return layer;
}

/** Finishes the current tool, then runs fn on the document, showing OpError messages (as op in actions.ts). */
function run(fn: (d: Doc) => unknown) {
  return async () => {
    const d = app.doc;
    if (!d) return;
    app.finishTool();
    try {
      await fn(d);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  };
}

/** Bakes the light (see bakeLight) and says where it went, since the Layers panel may be out of sight behind this one. */
export async function bakeAndSay(d: Doc, all: boolean) {
  // a big picture or a long animation takes a moment, so the cursor shows it is working (as Modify Selection does)
  document.body.classList.add('busy');
  await new Promise((r) => setTimeout(r, 16));
  let layer: RasterLayer;
  try {
    layer = bakeLight(d, all);
  } finally {
    document.body.classList.remove('busy');
  }
  const n = d.frames.length;
  toast(`The lit sprite${all && n > 1 ? `, on all ${n} frames,` : ''} is on a new layer, "${layer.name}". Hide it to light the sprite under it again.`, 'ok', 4200);
}

/** Bake Light to New Layer, for this frame or for all of them. */
export function lightCommands(): Command[] {
  return [
    { id: 'light.bake', label: 'Bake Light to New Layer', icon: 'light', enabled: () => !!app.doc, run: run((d) => bakeAndSay(d, false)) },
    { id: 'light.bakeAll', label: 'Bake Light on All Frames', icon: 'light', enabled: () => (app.doc?.frames.length ?? 0) > 1, run: run((d) => bakeAndSay(d, true)) },
  ];
}

/** Pixel menu items: the panel and the bakes. */
export function lightItems(): MenuItem[] {
  return [item('window.light'), item('light.bake'), item('light.bakeAll')];
}
