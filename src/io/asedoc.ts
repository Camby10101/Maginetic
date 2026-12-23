// Aseprite files as Maginetic documents: opening .aseprite / .ase (frames, durations, tags, layers,
// cel positions, palette) and saving a document back as one. The byte-level work is in aseprite.ts.
import { createCanvas } from '../core/canvas';
import { linkFirsts } from '../core/cellinks';
import { Doc, TAG_COLORS, type Frame, type Tag, type TagDir } from '../core/doc';
import { uid } from '../core/events';
import { applyCel, celOf, emptyCel, isRaster, RasterLayer, type BlendMode, type Cel } from '../core/layer';
import { validSlices } from '../core/slices';
import {
  ASE_BLEND_MODES,
  celOpacityFromByte,
  celOpacityToByte,
  readAseprite,
  writeAseprite,
  type AseCel,
  type AseWriteCel,
  type AseWriteLayer,
} from './aseprite';
import { openAseTilemap, writeAseTilemap, type AseTilesets } from './tilemaps';

const BLENDS = new Set<string>([
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light',
  'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
]);

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const HEX6 = /^#[0-9a-f]{6}$/i;

/** A cel's pixels on a canvas of their own (its opacity stays the cel's own, as in Aseprite). */
function celCanvas(c: AseCel): HTMLCanvasElement | null {
  if (c.width < 1 || c.height < 1) return null;
  const k = createCanvas(c.width, c.height);
  const px = new Uint8ClampedArray(c.width * c.height * 4);
  px.set(c.rgba.subarray(0, px.length));
  k.ctx.putImageData(new ImageData(px, c.width, c.height), 0, 0);
  return k.canvas;
}

/** Whether two cels' pixels are the same. */
const sameRGBA = (a: Uint8Array, b: Uint8Array) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));

export { celOpacityFromByte, celOpacityToByte };

export interface AseImport {
  doc: Doc;
  warnings: string[];
}

/** Opens an Aseprite file. Throws an Error with a user-facing message when the file can't be read. */
export function importAseprite(bytes: Uint8Array, name: string): AseImport {
  const ase = readAseprite(bytes);
  // the same limits as a new document
  if (ase.width > 30_000 || ase.height > 30_000 || ase.width * ase.height > 200_000_000) {
    throw new Error(`This sprite is ${ase.width} × ${ase.height} px, too large to open (up to 30000 px a side and 200 megapixels).`);
  }
  const warnings = new Set(ase.warnings);
  const doc = new Doc(name, ase.width, ase.height);

  const frames: Frame[] = ase.frames.map((f) => ({ id: uid('F'), duration: clamp(Math.round(f.duration || 100), 10, 65_000) }));
  if (!frames.length) frames.push({ id: uid('F'), duration: 100 });
  const last = frames.length - 1;
  const tags: Tag[] = ase.tags.map((t, k) => {
    const from = clamp(Math.round(t.from), 0, last);
    const to = clamp(Math.round(t.to), from, last);
    let dir: TagDir = 'forward';
    if (t.direction === 'reverse') dir = 'reverse';
    else if (t.direction === 'pingpong') dir = 'pingpong';
    else if (t.direction === 'pingpong-reverse') {
      dir = 'pingpong';
      warnings.add('"Ping-pong reverse" tags were opened as ping-pong.');
    }
    // Aseprite's default tag colour is black, which reads as no colour at all on the timeline
    const color = HEX6.test(t.color) && t.color.toLowerCase() !== '#000000' ? t.color.toLowerCase() : TAG_COLORS[k % TAG_COLORS.length];
    const tag: Tag = { id: uid('T'), name: (t.name || `Tag ${k + 1}`).slice(0, 64), from, to, color, dir };
    if (t.repeat > 0) tag.repeat = t.repeat;
    return tag;
  });
  doc.initFrames(frames, 0, tags);
  doc.slices = validSlices(ase.slices.map((sl) => ({ ...sl, keys: sl.keys.filter((k) => k.frame <= last) })));

  // cels by layer, then by frame
  const byLayer = new Map<number, Map<number, AseCel>>();
  for (const c of ase.cels) {
    if (c.frame < 0 || c.frame > last) continue;
    let m = byLayer.get(c.layer);
    if (!m) byLayer.set(c.layer, (m = new Map()));
    m.set(c.frame, c);
  }

  // groups are flattened: a layer shows only when every group above it does, and their opacity multiplies in
  const parents: number[] = ase.layers.map((l, i) => {
    for (let j = i - 1; j >= 0; j--) if (ase.layers[j].childLevel === l.childLevel - 1) return j;
    return -1;
  });
  const shown = (i: number): boolean => {
    for (let p = i; p >= 0; p = parents[p]) if (!ase.layers[p].visible) return false;
    return true;
  };
  const groupOpacity = (i: number): number => {
    let o = 1;
    for (let p = parents[i]; p >= 0; p = parents[p]) o *= ase.layers[p].opacity / 255;
    return o;
  };

  ase.layers.forEach((al, i) => {
    if (al.type === 1) {
      if (ase.layers.some((x, j) => parents[j] === i)) warnings.add('Layer groups were flattened into separate layers.');
      return;
    }
    const tileset = al.type === 2 ? ase.tilesets.find((t) => t.id === al.tileset) : undefined;
    if (al.type !== 0 && !tileset) return; // tilemaps whose tileset is missing: the reader has warned
    const r = new RasterLayer((al.name || `Layer ${doc.layers.length + 1}`).slice(0, 128), 1, 1);
    r.visible = shown(i);
    r.reference = al.reference;
    // a background layer has no Editable flag of its own to read: Aseprite keeps it editable
    r.locked = al.locked && !al.background;
    r.opacity = clamp((al.opacity / 255) * groupOpacity(i), 0, 1);
    const blend = ASE_BLEND_MODES[al.blend] ?? 'normal';
    if (blend === 'addition') r.blend = 'add';
    else if (BLENDS.has(blend)) r.blend = blend as BlendMode;
    else {
      r.blend = 'normal';
      warnings.add(`The "${blend}" blend mode is not supported; Normal was used.`);
    }
    if (tileset) {
      openAseTilemap(doc, r, tileset, new Map(ase.tilemaps.filter((m) => m.layer === i && m.frame >= 0 && m.frame <= last).map((m) => [m.frame, m])), frames, warnings);
      doc.layers.push(r);
      return;
    }

    const cels = byLayer.get(i) ?? new Map<number, AseCel>();
    // Linked cels share one image, and stay linked (see Cel.link): the frames that use it share one cel. An indexed
    // link can come out in other colours when the palette changes between frames, so then it gets a copy.
    const made = new Map<number, { cel: Cel; rgba: Uint8Array }>();
    const celFor = (c: AseCel | undefined): Cel => {
      if (!c) return emptyCel();
      const src = c.linkedFrame ?? c.frame;
      const have = made.get(src);
      if (have && sameRGBA(have.rgba, c.rgba)) {
        if (!have.cel.link) have.cel.link = uid('K');
        return have.cel;
      }
      const canvas = celCanvas(c);
      if (!canvas) return emptyCel();
      const cel: Cel = { canvas, x: c.x, y: c.y, mask: null, kind: 'raster', text: null, opacity: celOpacityFromByte(c.opacity) };
      if (!have) made.set(src, { cel, rgba: c.rgba });
      return cel;
    };

    const sources = [...Array(frames.length).keys()].map((f) => {
      const c = cels.get(f);
      return c ? (c.linkedFrame ?? c.frame) : -1;
    });
    const sharedEverywhere = frames.length > 1 && sources.every((s) => s >= 0 && s === sources[0]);
    if (sharedEverywhere) {
      // one image on every frame (a background, say): a shared layer, as Maginetic makes them
      r.animated = false;
      applyCel(r, celFor(cels.get(0)));
    } else if (frames.length > 1) {
      for (let f = 0; f < frames.length; f++) r.cels.set(frames[f].id, celFor(cels.get(f)));
      applyCel(r, r.cels.get(doc.frame.id)!);
    } else {
      applyCel(r, celFor(cels.get(0)));
    }
    doc.layers.push(r);
  });

  if (!doc.layers.length) doc.layers.push(new RasterLayer('Layer 1', ase.width, ase.height));
  const palette = [...new Set(ase.palette.filter((c) => /^#[0-9a-f]{6}/i.test(c)).map((c) => c.slice(0, 7).toLowerCase()))];
  doc.palette = palette.length ? palette.slice(0, 256) : null;
  doc.layerCounter = doc.layers.length;
  doc.activeId = doc.layers[doc.layers.length - 1].id;
  doc.history.clear('Open');
  doc.isNew = false;
  doc.markSaved();
  doc.compositor.invalidate(null);
  return { doc, warnings: [...warnings] };
}

/** The pixels of a cel that show (alpha > 0), cut out, with an enabled mask applied first. */
function grabCel(c: Cel, warnings: Set<string>): Omit<AseWriteCel, 'layer' | 'frame'> | null {
  const w = c.canvas.width;
  const h = c.canvas.height;
  if (w < 1 || h < 1) return null;
  let src = c.canvas;
  if (c.mask && c.mask.enabled) {
    const k = createCanvas(w, h);
    k.ctx.drawImage(c.canvas, 0, 0);
    k.ctx.globalCompositeOperation = 'destination-in';
    k.ctx.drawImage(c.mask.canvas, 0, 0);
    src = k.canvas;
    warnings.add('Layer masks were applied to the pixels.');
  } else if (c.mask) warnings.add('Turned-off layer masks were left out.');
  if (c.kind === 'text') warnings.add('Type layers were saved as pixels.');
  const data = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const rgba = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const start = ((y0 + y) * w + x0) * 4;
    rgba.set(data.subarray(start, start + cw * 4), y * cw * 4);
  }
  return { x: c.x + x0, y: c.y + y0, width: cw, height: ch, rgba };
}

function aseBlend(b: BlendMode): number {
  const i = ASE_BLEND_MODES.indexOf((b === 'add' ? 'addition' : b) as (typeof ASE_BLEND_MODES)[number]);
  return i < 0 ? 0 : i;
}

export interface AseExportOptions {
  /** Saved as the file's palette (up to 256 colours). */
  palette: string[];
  grid?: { w: number; h: number };
}

/** Saves a document as an Aseprite file (RGBA). */
export function exportAseprite(doc: Doc, o: AseExportOptions): { bytes: Uint8Array; warnings: string[] } {
  const warnings = new Set<string>();
  doc.stash();
  const raster = doc.layers.filter(isRaster);
  if (raster.length < doc.layers.length) warnings.add('Adjustment layers were left out (Aseprite has none).');
  const layers: AseWriteLayer[] = raster.map((l) => ({ name: l.name, visible: l.visible, opacity: Math.round(l.opacity * 255), blend: aseBlend(l.blend), reference: l.reference, locked: l.locked }));
  const cels: AseWriteCel[] = [];
  const tilesets: AseTilesets = [];
  raster.forEach((l, li) => {
    if (writeAseTilemap(doc, l, li, layers[li], tilesets, cels, warnings)) return;
    if (!l.animated || doc.frames.length === 1) {
      const g = grabCel(celOf(l), warnings);
      if (!g) return;
      // cel opacity is Aseprite's own (Cel Properties); linked cels share their cel's
      const opacity = celOpacityToByte(l.celOpacity);
      cels.push({ layer: li, frame: 0, ...g, opacity });
      // the same image on every frame: linked cels, as Aseprite stores them
      for (let f = 1; f < doc.frames.length; f++) cels.push({ layer: li, frame: f, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0, opacity });
      return;
    }
    // linked cels (see Cel.link) are stored once, and the later frames of a link point at the first
    const first = linkFirsts(doc.frames.map((fr) => l.cels.get(fr.id)?.link));
    const written = new Set<number>();
    doc.frames.forEach((fr, f) => {
      const c = l.cels.get(fr.id);
      if (!c) return;
      const to = first[f];
      if (to !== null && to < f) {
        if (written.has(to)) cels.push({ layer: li, frame: f, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: to, opacity: celOpacityToByte(c.opacity) });
        return;
      }
      const g = grabCel(c, warnings);
      if (!g) return;
      cels.push({ layer: li, frame: f, ...g, opacity: celOpacityToByte(c.opacity) });
      written.add(f);
    });
  });
  if (!layers.length) layers.push({ name: 'Layer 1', visible: true, opacity: 255, blend: 0 });
  const palette = o.palette.filter((c) => HEX6.test(c));
  if (palette.length > 256) warnings.add('Only the first 256 colors were saved as the palette.');
  const bytes = writeAseprite({
    width: doc.width,
    height: doc.height,
    frames: doc.frames.map((f) => ({ duration: f.duration })),
    layers,
    cels,
    tags: doc.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, direction: t.dir, color: t.color, repeat: t.repeat ?? 0 })),
    slices: doc.slices.map(({ name, color, keys }) => ({ name, color, keys })),
    palette: palette.slice(0, 256),
    grid: o.grid,
    tilesets,
  });
  return { bytes, warnings: [...warnings] };
}
