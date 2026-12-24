// Aseprite files as Maginetic documents: opening .aseprite / .ase (frames, durations, tags, layers,
// cel positions, palette) and saving a document back as one. The byte-level work is in aseprite.ts.
import { createCanvas } from '../core/canvas';
import { Compositor } from '../core/compositor';
import { linkFirsts } from '../core/cellinks';
import { Doc, TAG_COLORS, type Frame, type Tag, type TagDir } from '../core/doc';
import { anyEffect, effectReach, renderEffects, type FxOptions, type LayerEffects } from '../core/effects';
import { uid } from '../core/events';
import { renderAlone } from '../core/groupops';
import { ancestorsOf, childrenOf, clipBase, depthOf, normalizeTree } from '../core/groups';
import { applyCel, celOf, emptyCel, GroupLayer, isGroup, isRaster, RasterLayer, type BlendMode, type Cel, type Layer } from '../core/layer';
import { fxOptions } from '../core/ops';
import { validSlices } from '../core/slices';
import { isSquare, readPixelRatio } from '../core/pixelratio';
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
import { openedPalette, planColors, planIndexed, type Pixels } from '../core/indexed';
import { indexedExport } from '../core/indexsync';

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
  if (ase.pixelRatio) doc.pixelRatio = readPixelRatio(ase.pixelRatio.w, ase.pixelRatio.h);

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
    if (t.data?.text) tag.data = { text: t.data.text };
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

  // a group comes before its own layers, which sit one child level deeper
  const parents: number[] = ase.layers.map((l, i) => {
    for (let j = i - 1; j >= 0; j--) if (ase.layers[j].childLevel === l.childLevel - 1) return j;
    return -1;
  });
  const blendOf = (b: number): BlendMode => {
    const blend = ASE_BLEND_MODES[b] ?? 'normal';
    if (blend === 'addition') return 'add';
    if (BLENDS.has(blend)) return blend as BlendMode;
    warnings.add(`The "${blend}" blend mode is not supported; Normal was used.`);
    return 'normal';
  };
  // what each of the file's layers became (nothing for the ones left out)
  const built: (Layer | null)[] = [];

  ase.layers.forEach((al, i) => {
    built[i] = null;
    if (al.type === 1) {
      const g = new GroupLayer((al.name || 'Group').slice(0, 128));
      g.data = al.data ?? null;
      g.visible = al.visible;
      g.locked = al.locked;
      g.collapsed = !!al.collapsed;
      // with header flag 2 Aseprite puts groups together on their own, with their blend mode and opacity;
      // without it they only gather layers, which is Pass Through
      if (ase.groupsSeparate) {
        g.blend = blendOf(al.blend);
        g.opacity = clamp(al.opacity / 255, 0, 1);
      }
      doc.layers.push((built[i] = g));
      return;
    }
    const tileset = al.type === 2 ? ase.tilesets.find((t) => t.id === al.tileset) : undefined;
    if (al.type !== 0 && !tileset) return; // tilemaps whose tileset is missing: the reader has warned
    const r = new RasterLayer((al.name || `Layer ${doc.layers.length + 1}`).slice(0, 128), 1, 1);
    built[i] = r;
    r.data = al.data ?? null;
    // each frame's cel z-index and User Data
    for (const c of ase.cels) {
      const fr = c.layer === i ? frames[c.frame] : undefined;
      if (!fr) continue;
      if (c.z) r.celZ.set(fr.id, Math.max(-99, Math.min(99, c.z)));
      if (c.data) r.celData.set(fr.id, c.data);
    }
    r.visible = al.visible;
    r.reference = al.reference;
    // a background layer has no Editable flag of its own to read: Aseprite keeps it editable
    r.locked = al.locked && !al.background;
    r.opacity = clamp(al.opacity / 255, 0, 1);
    r.blend = blendOf(al.blend);
    // Aseprite's "prefer linked cels": Link New Frames (tilemap layers can't link)
    r.continuous = !!al.continuous && !tileset;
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

    // One image linked on every frame stays linked cels too (not a layer that is the same on all frames), so
    // Link and Unlink Cels still work on it and a new empty frame stays empty unless it has Link New Frames.
    // Maginetic saves its own same-on-all-frames layers with Link New Frames, so they go on growing that way.
    if (frames.length > 1) {
      for (let f = 0; f < frames.length; f++) r.cels.set(frames[f].id, celFor(cels.get(f)));
      applyCel(r, r.cels.get(doc.frame.id)!);
    } else {
      applyCel(r, celFor(cels.get(0)));
    }
    doc.layers.push(r);
  });
  // in Maginetic a group's own entry sits above its layers
  built.forEach((l, i) => {
    const p = parents[i] >= 0 ? built[parents[i]] : null;
    if (l) l.parent = isGroup(p) ? p : null;
  });
  doc.layers = normalizeTree(doc.layers);

  if (!doc.layers.length) doc.layers.push(new RasterLayer('Layer 1', ase.width, ase.height));
  const palette = [...new Set(ase.palette.filter((c) => /^#[0-9a-f]{6}/i.test(c)).map((c) => c.slice(0, 7).toLowerCase()))];
  doc.palette = palette.length ? palette.slice(0, 256) : null;
  // Grayscale and Indexed Color sprites keep their mode; an indexed one keeps its palette exactly, place for place
  if (ase.depth === 16) doc.colorMode = 'grayscale';
  const exact = ase.depth === 8 ? openedPalette(ase.palette, ase.transparentIndex) : [];
  if (exact.length) {
    doc.palette = exact;
    doc.colorMode = 'indexed';
    doc.transparentIndex = ase.transparentIndex;
  }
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
  const i = ASE_BLEND_MODES.indexOf((b === 'add' ? 'addition' : b === 'pass-through' ? 'normal' : b) as (typeof ASE_BLEND_MODES)[number]);
  return i < 0 ? 0 : i;
}

export interface AseExportOptions {
  /** Saved as the file's palette (up to 256 colours). */
  palette: string[];
  grid?: { w: number; h: number };
}

/**
 * What Aseprite can't keep about a pixel layer, to go into its pixels instead: the layers it (or a group it's in) is
 * clipped onto, and the masks of the groups it's in. Each gives a shape (alpha) for a frame, in doc coords. Empty
 * when there's nothing to bake.
 */
function bakes(doc: Doc, l: Layer, warnings: Set<string>): ((f: number) => { canvas: HTMLCanvasElement; x: number; y: number })[] {
  const out: ((f: number) => { canvas: HTMLCanvasElement; x: number; y: number })[] = [];
  let comp: Compositor | null = null;
  for (const x of [l, ...ancestorsOf(l)]) {
    const base = clipBase(doc.layers, x);
    if (base && base.kind !== 'adjustment') {
      warnings.add("Clipping masks were applied to the clipped layers' pixels (Aseprite has none).");
      out.push((f) => {
        comp ??= new Compositor(doc, { live: false, refs: false });
        const c = comp;
        // clipped layers keep to the base's own pixels, not its effects
        const fx = base.effects;
        base.effects = null;
        try {
          return { canvas: doc.withFrame(f, () => renderAlone(c, base)), x: 0, y: 0 };
        } finally {
          base.effects = fx;
        }
      });
    }
    if (x !== l && x.mask && x.mask.enabled) {
      warnings.add('Group masks were applied to the pixels of the layers in them.');
      const m = x.mask;
      out.push(() => ({ canvas: m.canvas, x: 0, y: 0 }));
    }
  }
  return out;
}

/**
 * A cel with its layer's effects drawn into its pixels, its mask applied first (Aseprite has neither), on a canvas
 * grown to hold them: a copy, the document is left alone.
 */
function withEffects(c: Cel, fx: LayerEffects, opts: FxOptions, warnings: Set<string>): Cel {
  const m = effectReach(fx);
  const k = createCanvas(c.canvas.width + 2 * m, c.canvas.height + 2 * m, true);
  k.ctx.drawImage(c.canvas, m, m);
  if (c.mask && c.mask.enabled) {
    k.ctx.globalCompositeOperation = 'destination-in';
    k.ctx.drawImage(c.mask.canvas, m, m);
    k.ctx.globalCompositeOperation = 'source-over';
    warnings.add('Layer masks were applied to the pixels.');
  }
  const img = k.ctx.getImageData(0, 0, k.canvas.width, k.canvas.height);
  renderEffects(img, fx, opts);
  k.ctx.putImageData(img, 0, 0);
  return { ...c, canvas: k.canvas, x: c.x - m, y: c.y - m, mask: null };
}

/** A cel with its pixels cut to the shapes `bakes` gives for frame f (a copy; the document is left alone). */
function cutCel(c: Cel, shapes: ReturnType<typeof bakes>, f: number): Cel {
  if (!shapes.length) return c;
  const k = createCanvas(c.canvas.width, c.canvas.height);
  k.ctx.drawImage(c.canvas, 0, 0);
  k.ctx.globalCompositeOperation = 'destination-in';
  for (const shape of shapes) {
    const s = shape(f);
    k.ctx.drawImage(s.canvas, s.x - c.x, s.y - c.y);
  }
  return { ...c, canvas: k.canvas };
}

/** The pixel layers that show inside group g: its hidden layers and groups (and reference layers) left out. */
function shownInside(doc: Doc, g: GroupLayer): RasterLayer[] {
  const out: RasterLayer[] = [];
  const walk = (p: GroupLayer) => {
    for (const l of childrenOf(doc.layers, p)) {
      if (!l.visible) continue;
      if (isGroup(l)) walk(l);
      else if (isRaster(l) && !l.reference) out.push(l);
    }
  };
  walk(g);
  return out;
}

/** Whether two or more of the layers have a pixel (alpha > 0) in the same place on the same frame. */
function overlapping(doc: Doc, comp: Compositor, layers: RasterLayer[]): boolean {
  if (layers.length < 2) return false;
  for (let f = 0; f < doc.frames.length; f++) {
    let hits: Uint8Array | null = null;
    for (const l of layers) {
      const c = doc.withFrame(f, () => renderAlone(comp, l));
      const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
      hits ??= new Uint8Array(c.width * c.height);
      for (let i = 0; i < hits.length; i++) if (d[i * 4 + 3] && hits[i]++) return true;
    }
  }
  return false;
}

/** Saves a document as an Aseprite file (RGBA). */
export function exportAseprite(doc: Doc, o: AseExportOptions): { bytes: Uint8Array; warnings: string[] } {
  const warnings = new Set<string>();
  doc.stash();
  // Aseprite's order: bottom to top, each group just before its own layers
  const order: Layer[] = [];
  const walk = (g: GroupLayer | null) => {
    for (const l of childrenOf(doc.layers, g)) {
      if (l.kind === 'adjustment') continue;
      order.push(l);
      if (isGroup(l)) walk(l);
    }
  };
  walk(null);
  if (doc.layers.some((l) => l.kind === 'adjustment')) warnings.add('Adjustment layers were left out (Aseprite has none).');
  // Aseprite puts every group together one way: on their own (header flag 2) when any group here does
  const separate = doc.layers.some((l) => isGroup(l) && l.blend !== 'pass-through');
  if (separate && doc.layers.some((l) => isGroup(l) && l.blend === 'pass-through')) warnings.add('Aseprite composites every group the same way, so Pass Through groups were saved as Normal groups.');
  // Aseprite's pass-through groups have no opacity: it goes into the layers inside. Where those layers overlap that
  // would blend them twice, so such a group is saved as one layer, put together, at the group's opacity.
  let comp: Compositor | null = null;
  const flat = new Set<GroupLayer>();
  const inFlat = (l: Layer) => ancestorsOf(l).some((g) => flat.has(g));
  if (!separate) {
    for (const l of order) {
      if (!isGroup(l) || l.opacity >= 1 || inFlat(l)) continue;
      comp ??= new Compositor(doc, { live: false, refs: false });
      if (!overlapping(doc, comp, shownInside(doc, l))) continue;
      flat.add(l);
      warnings.add(`The group "${l.name}" was saved as one layer, as its layers overlap and Aseprite's pass-through groups have no opacity of their own.`);
    }
    order.splice(0, order.length, ...order.filter((l) => !inFlat(l)));
  }
  const groupFade = (l: Layer) => (separate ? 1 : ancestorsOf(l).reduce((k, g) => k * g.opacity, 1));
  if (!separate && order.some((l) => isGroup(l) && !flat.has(l) && l.opacity < 1)) warnings.add("Group opacity went into the layers inside (Aseprite's pass-through groups have none).");
  const layers: AseWriteLayer[] = order.map((l) =>
    flat.has(l as GroupLayer)
      ? { name: l.name, visible: l.visible, opacity: Math.round(l.opacity * groupFade(l) * 255), blend: 0, locked: l.locked, childLevel: depthOf(l) }
      : isGroup(l)
      ? {
          name: l.name,
          visible: l.visible,
          opacity: separate ? Math.round(l.opacity * 255) : 255,
          blend: separate ? aseBlend(l.blend) : 0,
          locked: l.locked,
          group: true,
          collapsed: l.collapsed,
          childLevel: depthOf(l),
        }
      : {
          name: l.name,
          visible: l.visible,
          opacity: Math.round(l.opacity * groupFade(l) * 255),
          blend: aseBlend(l.blend),
          reference: l.reference,
          locked: l.locked,
          childLevel: depthOf(l),
          // a layer that is the same on all frames is saved as linked cels; "prefer linked cels" keeps new frames
          // linked to it too, in Aseprite and when the file opens again here (as Link New Frames)
          continuous: isRaster(l) && (l.continuous || (!l.animated && doc.frames.length > 1 && !l.tilemap)),
        },
  );
  order.forEach((l, i) => {
    if (l.data) layers[i].data = l.data;
  });
  const cels: AseWriteCel[] = [];
  const tilesets: AseTilesets = [];
  if (doc.layers.some((l) => isGroup(l) && anyEffect(l.effects))) warnings.add('Effects on groups were left out (Aseprite has none).');
  const opts = fxOptions(doc);
  order.forEach((l, li) => {
    if (isGroup(l) && flat.has(l)) {
      // the group's layers put together (with its mask), without its opacity: that is the layer's
      const shapes = bakes(doc, l, warnings);
      comp ??= new Compositor(doc, { live: false, refs: false });
      const c = comp;
      const grab = (f: number) => {
        const canvas = doc.withFrame(f, () => renderAlone(c, l));
        return grabCel(bakedCel({ canvas, x: 0, y: 0, mask: null, kind: 'raster', text: null, opacity: 1 }, shapes, f), warnings);
      };
      if (doc.frames.length > 1 && !shapes.length && !shownInside(doc, l).some((x) => x.animated)) {
        const g = grab(doc.frameIndex);
        if (!g) return;
        cels.push({ layer: li, frame: 0, ...g, opacity: 255 });
        for (let f = 1; f < doc.frames.length; f++) cels.push({ layer: li, frame: f, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0, opacity: 255 });
        return;
      }
      doc.frames.forEach((_, f) => {
        const g = grab(f);
        if (g) cels.push({ layer: li, frame: f, ...g, opacity: 255 });
      });
      return;
    }
    if (!isRaster(l)) return;
    const fx = anyEffect(l.effects) ? l.effects : null;
    // a tilemap's pixels are its tiles: effects would break them up
    if (fx && l.tilemap) warnings.add('Effects on tilemap layers were left out.');
    if (writeAseTilemap(doc, l, li, layers[li], tilesets, cels, warnings)) return;
    if (fx) warnings.add('Layer effects were drawn into the pixels (Aseprite has none).');
    const shapes = bakes(doc, l, warnings);
    // the effects go in first, then the clipping and group masks cut what shows, as the compositor does
    const bakedCel = (c: Cel, s: typeof shapes, f: number) => cutCel(fx ? withEffects(c, fx, opts, warnings) : c, s, f);
    // a shared layer clipped onto an animated one looks different on each frame
    if (shapes.length && !l.animated && doc.frames.length > 1) {
      doc.frames.forEach((_, f) => {
        const g = grabCel(bakedCel(celOf(l), shapes, f), warnings);
        if (g) cels.push({ layer: li, frame: f, ...g, opacity: celOpacityToByte(l.celOpacity) });
      });
      return;
    }
    if (!l.animated || doc.frames.length === 1) {
      const g = grabCel(bakedCel(celOf(l), shapes, doc.frameIndex), warnings);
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
      const g = grabCel(bakedCel(c, shapes, f), warnings);
      if (!g) return;
      cels.push({ layer: li, frame: f, ...g, opacity: celOpacityToByte(c.opacity) });
      written.add(f);
    });
  });
  // each frame's cel z-index and User Data go with its cel
  for (const c of cels) {
    const l = order[c.layer];
    const fr = doc.frames[c.frame];
    if (!isRaster(l) || !fr) continue;
    const z = l.celZ.get(fr.id);
    if (z) c.z = z;
    const data = l.celData.get(fr.id);
    if (data) c.data = data;
  }
  if (!layers.length) layers.push({ name: 'Layer 1', visible: true, opacity: 255, blend: 0 });
  const palette = o.palette.filter((c) => HEX6.test(c));
  if (palette.length > 256) warnings.add('Only the first 256 colors were saved as the palette.');
  // Grayscale and Indexed Color documents keep their mode in the file
  const indexed = indexedAse(doc, cels, tilesets, warnings);
  // Aseprite's file format has no published way to store them (its specification has a flat list of tags)
  if (doc.tagGroups.length) warnings.add('Tag groups were left out (the tags are kept; .mgn files keep their groups).');
  const bytes = writeAseprite({
    width: doc.width,
    height: doc.height,
    frames: doc.frames.map((f) => ({ duration: f.duration })),
    layers,
    cels,
    tags: doc.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, direction: t.dir, color: t.color, repeat: t.repeat ?? 0, text: t.data?.text })),
    slices: doc.slices.map(({ name, color, keys, data }) => ({ name, color, keys, ...(data?.text ? { data: { text: data.text } } : {}) })),
    palette: indexed?.palette ?? palette.slice(0, 256),
    grid: o.grid,
    ...(isSquare(doc.pixelRatio) ? {} : { pixelRatio: { w: doc.pixelRatio.w, h: doc.pixelRatio.h } }),
    tilesets,
    indexed: indexed ? { transparent: indexed.transparent } : undefined,
    grayscale: !indexed && doc.colorMode === 'grayscale',
    groupsSeparate: separate,
  });
  return { bytes, warnings: [...warnings] };
}

/**
 * How an Indexed Color document goes into an Aseprite file: indexed too, with its palette exactly and a transparent
 * index (see planIndexed). null for other modes, or (with a warning) when all 256 colors are in use.
 */
function indexedAse(doc: Doc, cels: AseWriteCel[], tilesets: AseTilesets, warnings: Set<string>): { palette: string[]; transparent: number } | null {
  const ex = indexedExport(doc);
  if (!ex) return null;
  const images: Pixels[] = [];
  for (const c of cels) {
    if (c.linkTo === undefined && !c.tiles && c.width && c.height) images.push({ width: c.width, height: c.height, data: new Uint8ClampedArray(c.rgba.buffer, c.rgba.byteOffset, c.width * c.height * 4) });
  }
  for (const t of tilesets) for (const x of t.tiles) images.push({ width: t.tileW, height: t.tileH, data: new Uint8ClampedArray(x.buffer, x.byteOffset, t.tileW * t.tileH * 4) });
  const plan = planIndexed(ex.colors, images, { hint: ex.hint, clear: true });
  if (!plan) {
    warnings.add('All 256 colors of the palette are in use, leaving none for transparency, so the file was saved in RGB Color.');
    return null;
  }
  return { palette: planColors(plan), transparent: plan.transparent };
}
