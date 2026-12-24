// File formats: the .mgn project format (a zip of PNGs plus JSON), PSD import/export,
// image decoding and the export encoders (PNG, indexed PNG, JPEG, WebP, QOI).
import { readPsd, writePsd, type Color as PsdColor, type Layer as PsdLayer, type LayerEffectsInfo, type Psd } from 'ag-psd';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { ADJ_DEFS } from '../core/adjust';
import { canvasToBlob, cloneCanvas, createCanvas } from '../core/canvas';
import { linkFirsts, sharedLinks } from '../core/cellinks';
import { Doc, flattenToCanvas, TAG_COLORS, type Frame, type Tag, type TagDir, type TagGroup } from '../core/doc';
import { uid } from '../core/events';
import { anyEffect, defaultEffects, effectsFromJSON, type LayerEffects, type OverlayBlend } from '../core/effects';
import { normalizeTree } from '../core/groups';
import {
  AdjustmentLayer,
  applyCel,
  celOf,
  emptyCel,
  GroupLayer,
  isGroup,
  isRaster,
  RasterLayer,
  type AdjustmentSpec,
  type AdjustmentType,
  type BlendMode,
  type Cel,
  type Layer,
  type LayerMask,
  type TextStyle,
} from '../core/layer';
import { lightingFromJSON, lightingToJSON, type LightingJSON } from '../core/lighting';
import { countColors, medianCut, quantize, type Dither } from '../core/palette';
import { indexPixels, planIndexed, type IndexedPlan, type Pixels } from '../core/indexed';
import { indexedExport } from '../core/indexsync';
import { readExports, type RememberedExport } from '../core/repeatexports';
import { validSlices, type Slice } from '../core/slices';
import { cleanUserData, type UserData } from '../core/userdata';
import { cleanZ } from '../core/zindex';
import { guidesJSON, validGuides, type Guide } from '../core/guides';
import { isSquare, readPixelRatio, type PixelRatio } from '../core/pixelratio';
import { isAseprite } from './aseprite';
import { decodeQOI, encodeQOI, isQOI } from './qoi';
import { openMgnTiles, saveMgnTiles, type MgnTilemap } from './tilemaps';

// ---------- basics ----------

export async function encodePNG(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer());
}

/** The message for a file no reader understands (the browser's own, "The source image could not be decoded", says little). */
export const UNREADABLE =
  "it isn't an image Maginetic can read, or the file is damaged. Maginetic opens PNG, JPEG, WebP, GIF, BMP, ICO, AVIF, QOI, PSD, Aseprite and .mgn files.";

export async function decodeImage(bytes: Uint8Array, type = ''): Promise<HTMLCanvasElement> {
  if (isQOI(bytes)) return decodeQOIToCanvas(bytes).canvas;
  const blob = new Blob([bytes as BlobPart], type ? { type } : {});
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' });
  } catch {
    throw new Error(UNREADABLE);
  }
  const c = createCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return c.canvas;
}

/** The colour space byte of each QOI file that was opened, written back when it is exported as QOI (a note for readers: pixels are never converted). */
export const qoiColorspace = new WeakMap<Doc, 0 | 1>();

/** Decodes a QOI file (browsers can't). */
export function decodeQOIToCanvas(bytes: Uint8Array): { canvas: HTMLCanvasElement; colorspace: 0 | 1 } {
  const q = decodeQOI(bytes);
  const c = createCanvas(q.width, q.height);
  c.ctx.putImageData(new ImageData(q.data, q.width, q.height), 0, 0);
  return { canvas: c.canvas, colorspace: q.colorspace };
}

const sig = (b: Uint8Array, ...bytes: number[]) => bytes.every((v, i) => b[i] === v);

/** An Aseprite header: the file size it gives matches, and its colour depth is 8, 16 or 32. */
function asepriteHeaderFits(b: Uint8Array): boolean {
  if (b.length < 128) return false;
  const size = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
  const depth = b[12] | (b[13] << 8);
  return size === b.length && (depth === 8 || depth === 16 || depth === 32);
}

/** Guesses the kind of file from its first bytes (falls back to the extension). */
export function sniff(bytes: Uint8Array, ext: string): 'mgn' | 'psd' | 'aseprite' | 'qoi' | 'image' {
  if (sig(bytes, 0x38, 0x42, 0x50, 0x53)) return 'psd'; // 8BPS
  if (isQOI(bytes)) return 'qoi';
  if (sig(bytes, 0x50, 0x4b, 0x03, 0x04)) return 'mgn'; // zip
  // two magic bytes alone would take about one image in 65536 for a sprite: the header must also give the
  // file's own length and a colour depth, unless the name already says Aseprite
  if (isAseprite(bytes) && (ext === 'aseprite' || ext === 'ase' || asepriteHeaderFits(bytes))) return 'aseprite';
  if (ext === 'mgn') return 'mgn';
  if (ext === 'psd') return 'psd';
  if (ext === 'aseprite' || ext === 'ase') return 'aseprite';
  return 'image';
}

// ---------- .mgn ----------

/** One frame's pixels of an animated layer. */
interface MgnCel {
  /** Missing: the layer is empty on that frame. */
  file?: string;
  x: number;
  y: number;
  kind?: 'raster' | 'text';
  text?: TextStyle | null;
  mask?: { file: string; enabled: boolean };
  /** The cel's own opacity, 0–1 (0.6); missing: 1. */
  opacity?: number;
  /**
   * Linked cels (0.8): the first frame of the cel's link. Cels with the same number are one cel, stored once (their
   * files are the same); older versions open them as copies.
   */
  link?: number;
}

interface MgnLayer {
  name: string;
  /** 'group' (0.8): a layer group; its layers are the entries before it whose `parent` points at it. */
  kind: 'raster' | 'text' | 'adjustment' | 'group';
  visible: boolean;
  locked: boolean;
  opacity: number;
  blend: BlendMode;
  /** Frame 0's pixels (all a version 1 reader sees). */
  x?: number;
  y?: number;
  alphaLocked?: boolean;
  file?: string;
  text?: TextStyle | null;
  adj?: AdjustmentSpec;
  mask?: { file: string; enabled: boolean };
  /** Version 2: false when one image is shared by every frame. */
  animated?: boolean;
  /** Version 2: one entry per frame, for animated layers of documents with more than one frame. */
  cels?: (MgnCel | null)[];
  /** Shown while drawing, never exported (0.4). */
  reference?: boolean;
  /** Frame 0's cel opacity, or the one cel's of a shared layer, 0–1 (0.6); missing: 1. */
  celOpacity?: number;
  /** A tilemap layer's tiles (0.6). */
  tilemap?: MgnTilemap;
  /** The index (in `layers`) of the group it's in (0.8); missing: the top level. */
  parent?: number;
  /** Clipped onto the layer below it (0.8). */
  clip?: boolean;
  /** A group folded shut in the Layers panel and the timeline (0.8). */
  collapsed?: boolean;
  /** New Frame links the layer's new cel to the one it copies (0.8, see RasterLayer.continuous). */
  continuous?: boolean;
  /** Live layer effects: outline, drop shadow, glow and color overlay (0.8); missing: none. */
  effects?: LayerEffects;
  /** User Data (0.8): a note and a color. */
  data?: UserData;
  /** Cel Properties set on frames (0.8): each frame's cel z-index (`z`, missing: 0) and User Data (missing: none). */
  celProps?: { frame: number; z?: number; data?: UserData }[];
}

interface MgnDoc {
  format: 'maginetic';
  /** 2 added frames, tags and per-frame layer pixels; version 1 readers open frame 0. */
  version: 1 | 2;
  app: string;
  width: number;
  height: number;
  ppi: number;
  active: number;
  layers: MgnLayer[];
  frames?: { duration: number }[];
  /** The current frame. */
  frame?: number;
  tags?: { name: string; from: number; to: number; color: string; dir: TagDir; repeat?: number; group?: number; data?: UserData }[];
  /** The palette an opened Aseprite file carried. */
  palette?: string[];
  /** Guides across the canvas (0.8.0): 'h' at y = pos, 'v' at x = pos. */
  guides?: Guide[];
  /** Hitboxes, pivots and other named boxes, with their keys by frame. */
  slices?: Omit<Slice, 'id'>[];
  /** The Light Preview panel's lights and settings (0.8; never exported). */
  lighting?: LightingJSON;
  /** 'indexed' for Indexed Color (every pixel one of `palette`'s colours), 'grayscale' for Grayscale; left out for RGB Color. */
  colorMode?: 'indexed' | 'grayscale';
  /** The transparent index of the indexed file the document came from, kept for saving it back. */
  transparentIndex?: number;
  /** Tag groups (0.8). A tag in a group has `group`, the group's place in this list. */
  tagGroups?: { name: string; color: string; folded?: boolean }[];
  /** Exports run again each time the document is saved, with their settings and where they write (0.8). */
  exports?: RememberedExport[];
  /** How each pixel shows (0.8.0): 2:1 twice as wide as tall. Left out for square pixels. */
  pixelRatio?: PixelRatio;
}

/** FNV-1a, to spot frames whose pixels are identical. */
function hashBytes(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return `${b.length}:${(h >>> 0).toString(16)}`;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export async function saveMGN(doc: Doc, appVersion: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  // identical images (unchanged copies of a frame) are stored once
  const stored = new Map<string, { path: string; png: Uint8Array }[]>();
  const byCanvas = new Map<HTMLCanvasElement, string>();
  const put = async (canvas: HTMLCanvasElement, path: string): Promise<string> => {
    const known = byCanvas.get(canvas);
    if (known) return known;
    const p = await putNew(canvas, path);
    byCanvas.set(canvas, p);
    return p;
  };
  const putNew = async (canvas: HTMLCanvasElement, path: string): Promise<string> => {
    const png = await encodePNG(canvas);
    const key = hashBytes(png);
    const same = stored.get(key)?.find((x) => sameBytes(x.png, png));
    if (same) return same.path;
    files[path] = [png, { level: 0 }];
    stored.set(key, [...(stored.get(key) ?? []), { path, png }]);
    return path;
  };
  doc.stash();
  const multi = doc.frames.length > 1;
  const layers: MgnLayer[] = [];
  let i = 0;
  for (const l of doc.layers) {
    const e: MgnLayer = { name: l.name, kind: l.kind, visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend };
    if (l.reference) e.reference = true;
    if (l.parent) e.parent = doc.layers.indexOf(l.parent);
    if (l.clip) e.clip = true;
    if (anyEffect(l.effects) && l.kind !== 'adjustment') e.effects = l.effects;
    if (l.data) e.data = l.data;
    let mask = l.mask;
    if (isRaster(l)) {
      const c0 = l.animated ? (l.cels.get(doc.frames[0].id) ?? celOf(l)) : celOf(l);
      e.kind = c0.kind;
      e.x = c0.x;
      e.y = c0.y;
      e.alphaLocked = l.alphaLocked;
      e.file = await put(c0.canvas, `layers/${i}.png`);
      if (c0.text) e.text = c0.text;
      if ((c0.opacity ?? 1) < 1) e.celOpacity = c0.opacity;
      mask = c0.mask;
      e.animated = l.animated;
      if (l.continuous) e.continuous = true;
      if (multi && l.animated) {
        e.cels = [];
        // linked cels share their canvases, so their pixels are stored once
        const links = linkFirsts(doc.frames.map((fr) => l.cels.get(fr.id)?.link));
        for (let f = 0; f < doc.frames.length; f++) {
          const c = l.cels.get(doc.frames[f].id);
          if (!c) {
            e.cels.push(null);
            continue;
          }
          const mc: MgnCel = { file: await put(c.canvas, `cels/${i}/${f}.png`), x: c.x, y: c.y, kind: c.kind };
          if (c.text) mc.text = c.text;
          if ((c.opacity ?? 1) < 1) mc.opacity = c.opacity;
          if (c.mask) mc.mask = { file: await put(c.mask.canvas, `cels/${i}/${f}-mask.png`), enabled: c.mask.enabled };
          if (links[f] !== null) mc.link = links[f]!;
          e.cels.push(mc);
        }
      }
      if (l.tilemap) e.tilemap = await saveMgnTiles(doc, l, i, files, encodePNG);
      const props = doc.frames.flatMap((fr, f) => {
        const z = l.celZ.get(fr.id);
        const data = l.celData.get(fr.id);
        return z || data ? [{ frame: f, ...(z ? { z } : {}), ...(data ? { data } : {}) }] : [];
      });
      if (props.length) e.celProps = props;
    } else if (l.kind === 'adjustment') {
      e.adj = l.adj;
    } else if (l.collapsed) {
      e.collapsed = true;
    }
    if (mask) e.mask = { file: await put(mask.canvas, `masks/${i}.png`), enabled: mask.enabled };
    layers.push(e);
    i++;
  }
  const meta: MgnDoc = {
    format: 'maginetic',
    version: 2,
    app: `Maginetic ${appVersion}`,
    width: doc.width,
    height: doc.height,
    ppi: doc.ppi,
    active: Math.max(0, doc.layers.findIndex((l) => l.id === doc.activeId)),
    layers,
    frames: doc.frames.map((f) => ({ duration: f.duration })),
    frame: doc.frameIndex,
    tags: doc.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, color: t.color, dir: t.dir, ...(t.repeat ? { repeat: t.repeat } : {}), ...(t.data ? { data: t.data } : {}) })),
  };
  if (doc.palette?.length) meta.palette = doc.palette;
  if (doc.colorMode === 'grayscale') meta.colorMode = 'grayscale';
  else if (doc.colorMode === 'indexed' && doc.palette?.length) meta.colorMode = 'indexed';
  if (doc.transparentIndex !== null) meta.transparentIndex = doc.transparentIndex;
  if (doc.guides.length) meta.guides = guidesJSON(doc.guides);
  if (!isSquare(doc.pixelRatio)) meta.pixelRatio = { w: doc.pixelRatio.w, h: doc.pixelRatio.h };
  if (doc.slices.length) meta.slices = doc.slices.map(({ name, color, keys, data }) => ({ name, color, keys, ...(data ? { data } : {}) }));
  if (doc.lighting) meta.lighting = lightingToJSON(doc.lighting, doc.layers.map((l) => l.id));
  if (doc.tagGroups.length) {
    meta.tagGroups = doc.tagGroups.map(({ name, color, folded }) => ({ name, color, ...(folded ? { folded } : {}) }));
    const at = new Map(doc.tagGroups.map((g, k) => [g.id, k]));
    doc.tags.forEach((t, k) => {
      const g = t.group ? at.get(t.group) : undefined;
      if (g !== undefined) meta.tags![k].group = g;
    });
  }
  if (doc.exports.length) meta.exports = doc.exports;
  files['document.json'] = strToU8(JSON.stringify(meta, null, 1));
  // small preview for file browsers and the recovery list
  const flat = flattenToCanvas(doc);
  const k = Math.min(1, 256 / Math.max(doc.width, doc.height));
  const th = createCanvas(Math.max(1, Math.round(doc.width * k)), Math.max(1, Math.round(doc.height * k)));
  th.ctx.imageSmoothingQuality = 'high';
  th.ctx.drawImage(flat, 0, 0, th.canvas.width, th.canvas.height);
  files['thumbnail.png'] = [await encodePNG(th.canvas), { level: 0 }];
  return zipSync(files, { level: 6 });
}

async function canvasFromPNG(bytes: Uint8Array | undefined, w = 1, h = 1): Promise<HTMLCanvasElement> {
  if (!bytes) return createCanvas(w, h).canvas;
  return decodeImage(bytes, 'image/png');
}

export async function loadMGN(bytes: Uint8Array, name: string): Promise<Doc> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This file is not a valid Maginetic document.');
  }
  const json = files['document.json'];
  if (!json) throw new Error('This file is not a valid Maginetic document (document.json is missing).');
  const meta = JSON.parse(strFromU8(json)) as MgnDoc;
  if (meta.format !== 'maginetic') throw new Error('This file is not a Maginetic document.');
  const doc = new Doc(name, meta.width, meta.height);
  doc.ppi = meta.ppi || 72;
  doc.pixelRatio = readPixelRatio(meta.pixelRatio?.w, meta.pixelRatio?.h);
  if (Array.isArray(meta.palette)) {
    const pal = meta.palette.filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 256);
    doc.palette = pal.length ? pal : null;
  }
  // Indexed Color needs its palette: a file without one opens in RGB Color
  if (meta.colorMode === 'indexed' && doc.palette) doc.colorMode = 'indexed';
  else if (meta.colorMode === 'grayscale') doc.colorMode = 'grayscale';
  const ti = Number(meta.transparentIndex);
  if (Number.isInteger(ti) && ti >= 0 && ti <= 256) doc.transparentIndex = ti;
  const frames: Frame[] = (Array.isArray(meta.frames) && meta.frames.length ? meta.frames : [{ duration: 100 }]).map((f) => ({
    id: uid('F'),
    duration: Math.max(10, Math.min(65_000, Math.round(Number(f?.duration) || 100))),
  }));
  const last = frames.length - 1;
  const tags: Tag[] = (Array.isArray(meta.tags) ? meta.tags : []).flatMap((t, k) => {
    const from = Math.max(0, Math.min(last, Math.round(Number(t?.from) || 0)));
    const to = Math.max(from, Math.min(last, Math.round(Number(t?.to) || 0)));
    const dir: TagDir = t?.dir === 'reverse' || t?.dir === 'pingpong' ? t.dir : 'forward';
    const color = typeof t?.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : TAG_COLORS[k % TAG_COLORS.length];
    const tag: Tag = { id: uid('T'), name: String(t?.name ?? `Tag ${k + 1}`).slice(0, 64), from, to, color, dir };
    const repeat = Math.round(Number(t?.repeat) || 0);
    if (repeat > 0) tag.repeat = Math.min(65535, repeat);
    const data = cleanUserData(t?.data);
    if (data) tag.data = data;
    return [tag];
  });
  // tag groups (0.8): a tag names its group by the group's place in the list; groups left with no tags are dropped
  const groups: TagGroup[] = (Array.isArray(meta.tagGroups) ? meta.tagGroups : []).slice(0, 1024).map((g, k) => ({
    id: uid('G'),
    name: String(g?.name ?? `Group ${k + 1}`).slice(0, 64),
    color: typeof g?.color === 'string' && /^#[0-9a-f]{6}$/i.test(g.color) ? g.color : TAG_COLORS[k % TAG_COLORS.length],
    folded: g?.folded === true,
  }));
  (Array.isArray(meta.tags) ? meta.tags : []).forEach((t, k) => {
    const at: unknown = t?.group;
    const g = typeof at === 'number' ? groups[at] : undefined;
    if (g && tags[k]) tags[k].group = g.id;
  });
  doc.initFrames(frames, Math.round(Number(meta.frame) || 0), tags, groups);
  doc.exports = readExports(meta.exports);
  doc.slices = validSlices(meta.slices)
    .map((sl) => ({ ...sl, keys: sl.keys.filter((k) => k.frame <= last) }))
    .filter((sl) => sl.keys.length);
  doc.guides = validGuides(meta.guides, meta.width, meta.height);
  // a file stores identical frames once; every cel still gets its own canvas
  const decoded = new Map<string, HTMLCanvasElement>();
  const image = async (path: string | undefined): Promise<HTMLCanvasElement> => {
    if (!path || !files[path]) return createCanvas(1, 1).canvas;
    const have = decoded.get(path);
    if (have) return cloneCanvas(have).canvas;
    const c = await canvasFromPNG(files[path]);
    decoded.set(path, c);
    return c;
  };
  const maskOf = async (m: { file: string; enabled: boolean } | undefined): Promise<LayerMask | null> => {
    if (!m || !files[m.file]) return null;
    const c = await image(m.file);
    return { canvas: c, ctx: c.getContext('2d')!, enabled: m.enabled !== false };
  };
  const textOf = (t: TextStyle | null | undefined) => (t ? { ...t, color: { ...t.color } } : null);
  const celOpacity = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);
  for (const e of meta.layers) {
    let layer: Layer;
    if (e.kind === 'adjustment' && e.adj && ADJ_DEFS[e.adj.type]) {
      layer = new AdjustmentLayer(e.name, { type: e.adj.type, params: { ...ADJ_DEFS[e.adj.type].defaults(), ...e.adj.params } });
      layer.mask = await maskOf(e.mask);
    } else if (e.kind === 'group') {
      const g = new GroupLayer(e.name);
      g.collapsed = e.collapsed === true;
      g.mask = await maskOf(e.mask);
      layer = g;
    } else {
      const r = new RasterLayer(e.name, 1, 1);
      r.alphaLocked = !!e.alphaLocked;
      r.animated = e.animated !== false;
      r.continuous = e.continuous === true;
      const text0 = e.kind === 'text' ? textOf(e.text) : null;
      const c0: Cel = { canvas: await image(e.file), x: e.x ?? 0, y: e.y ?? 0, mask: await maskOf(e.mask), kind: text0 ? 'text' : 'raster', text: text0, opacity: celOpacity(e.celOpacity) };
      if (frames.length > 1 && r.animated && Array.isArray(e.cels)) {
        // linked cels (0.8) are one cel on all their frames; tilemap layers keep cels of their own
        const links = e.tilemap ? [] : sharedLinks(e.cels.slice(0, frames.length).map((mc) => (Number.isInteger(mc?.link) ? String(mc!.link) : null)));
        const linked = new Map<string, Cel>();
        for (let f = 0; f < frames.length; f++) {
          const mc = e.cels[f];
          const k = links[f] ?? null;
          let cel = k === null ? undefined : linked.get(k);
          if (cel) {
            r.cels.set(frames[f].id, cel);
            continue;
          }
          if (!mc) cel = emptyCel();
          else {
            const text = mc.kind === 'text' ? textOf(mc.text) : null;
            cel = { canvas: await image(mc.file), x: mc.x ?? 0, y: mc.y ?? 0, mask: await maskOf(mc.mask), kind: text ? 'text' : 'raster', text, opacity: celOpacity(mc.opacity) };
          }
          if (k !== null) linked.set(k, (cel = { ...cel, link: uid('K') }));
          r.cels.set(frames[f].id, cel);
        }
        applyCel(r, r.cels.get(doc.frame.id)!);
      } else {
        // a shared layer, or a file without frames: frame 0's pixels everywhere
        applyCel(r, c0);
      }
      if (e.tilemap) await openMgnTiles(doc, r, e.tilemap, files, (b) => canvasFromPNG(b));
      for (const p of Array.isArray(e.celProps) ? e.celProps : []) {
        const fr = frames[Number(p?.frame)];
        if (!fr) continue;
        const z = cleanZ(p.z);
        if (z) r.celZ.set(fr.id, z);
        const data = cleanUserData(p.data);
        if (data) r.celData.set(fr.id, data);
      }
      layer = r;
    }
    layer.visible = e.visible !== false;
    layer.locked = !!e.locked;
    layer.opacity = typeof e.opacity === 'number' ? e.opacity : 1;
    layer.blend = e.blend ?? (isGroup(layer) ? 'pass-through' : 'normal');
    if (layer.blend === 'pass-through' && !isGroup(layer)) layer.blend = 'normal';
    layer.reference = e.reference === true;
    layer.clip = e.clip === true;
    layer.effects = layer.kind === 'adjustment' ? null : effectsFromJSON(e.effects);
    layer.data = cleanUserData(e.data) ?? null;
    doc.layers.push(layer);
    doc.layerCounter++;
  }
  // groups: each layer points at the group's entry; normalizeTree drops anything that doesn't add up
  const loaded = [...doc.layers];
  meta.layers.forEach((e, k) => {
    const g = typeof e.parent === 'number' ? loaded[e.parent] : null;
    if (g && isGroup(g) && loaded[k]) loaded[k].parent = g;
  });
  doc.layers = normalizeTree(loaded);
  if (!doc.layers.length) doc.layers.push(new RasterLayer('Layer 1', meta.width, meta.height));
  doc.activeId = (loaded[meta.active] ?? doc.layers[doc.layers.length - 1]).id;
  // (its normal map layer is saved by its place among the layers, in the file's order)
  doc.lighting = lightingFromJSON(meta.lighting, loaded.map((l) => l.id), doc.width, doc.height);
  doc.history.clear('Open');
  doc.isNew = false;
  doc.markSaved();
  doc.compositor.invalidate(null);
  return doc;
}

// ---------- PSD ----------

const TO_PSD: Partial<Record<BlendMode, PsdLayer['blendMode']>> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  add: 'linear dodge',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
  'pass-through': 'pass through',
};

const FROM_PSD: Record<string, BlendMode> = Object.fromEntries(Object.entries(TO_PSD).map(([k, v]) => [v, k as BlendMode]));

function pixelDataToCanvas(d: { width: number; height: number; data: ArrayLike<number> }): HTMLCanvasElement {
  const c = createCanvas(Math.max(1, d.width), Math.max(1, d.height));
  if (d.width > 0 && d.height > 0) {
    const img = new ImageData(new Uint8ClampedArray(d.data as ArrayLike<number>), d.width, d.height);
    c.ctx.putImageData(img, 0, 0);
  }
  return c.canvas;
}

/** PSD masks are grayscale; Maginetic keeps mask values in alpha. */
function grayToMask(d: { width: number; height: number; data: ArrayLike<number> }): HTMLCanvasElement {
  const n = d.width * d.height;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) out[i * 4 + 3] = d.data[i * 4];
  const c = createCanvas(Math.max(1, d.width), Math.max(1, d.height));
  if (n) c.ctx.putImageData(new ImageData(out, d.width, d.height), 0, 0);
  return c.canvas;
}

function maskToGray(canvas: HTMLCanvasElement): ImageData {
  const src = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
  const out = new ImageData(canvas.width, canvas.height);
  for (let i = 0; i < src.data.length; i += 4) {
    const v = src.data[i + 3];
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    out.data[i + 3] = 255;
  }
  return out;
}

function adjFromPsd(a: NonNullable<PsdLayer['adjustment']>): AdjustmentSpec | null {
  const spec = (t: AdjustmentType, p: Record<string, any>) => ({ type: t, params: { ...ADJ_DEFS[t].defaults(), ...p } });
  switch (a.type) {
    case 'brightness/contrast':
      return spec('brightness-contrast', { brightness: a.brightness ?? 0, contrast: a.contrast ?? 0 });
    case 'levels': {
      const ch = (i: number) => {
        const c = a.channels?.[i];
        return c ? [c.shadowInput, c.midtoneInput || 1, c.highlightInput, c.shadowOutput, c.highlightOutput] : [0, 1, 255, 0, 255];
      };
      return spec('levels', { rgb: ch(0), r: ch(1), g: ch(2), b: ch(3) });
    }
    case 'curves': {
      const ch = (i: number) => {
        const c = a.channels?.[i];
        return c && c.length >= 2 ? c.map((p) => [p.input, p.output]) : [[0, 0], [255, 255]];
      };
      return spec('curves', { rgb: ch(0), r: ch(1), g: ch(2), b: ch(3) });
    }
    case 'exposure':
      return spec('exposure', { exposure: a.exposure ?? 0, offset: a.offset ?? 0, gamma: a.gamma ?? 1 });
    case 'vibrance':
      return spec('vibrance', { vibrance: a.vibrance ?? 0, saturation: a.saturation ?? 0 });
    case 'hue/saturation':
      return spec('hue-saturation', a.colorize && a.colorization
        ? { hue: a.colorization.hue, saturation: a.colorization.saturation, lightness: a.colorization.lightness, colorize: true }
        : { hue: a.master?.hue ?? 0, saturation: a.master?.saturation ?? 0, lightness: a.master?.lightness ?? 0 });
    case 'invert':
      return spec('invert', {});
    case 'posterize':
      return spec('posterize', { levels: a.levels ?? 4 });
    case 'threshold':
      return spec('threshold', { level: a.level ?? 128 });
    default:
      return null;
  }
}

const psdColor = (hex: string): PsdColor => {
  const c = parseInt(hex.slice(1, 7), 16) || 0;
  return { r: (c >> 16) & 255, g: (c >> 8) & 255, b: c & 255 };
};

const hexOfPsd = (c: PsdColor | undefined, def: string): string => {
  const o = c as { r?: number; g?: number; b?: number } | undefined;
  if (!o || typeof o.r !== 'number' || typeof o.g !== 'number' || typeof o.b !== 'number') return def;
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(o.r)}${h(o.g)}${h(o.b)}`;
};

const px = (value: number) => ({ units: 'Pixels' as const, value });

/**
 * A layer's effects as Photoshop's layer style: Outline as a Stroke, Drop Shadow (its offset as an angle and distance,
 * spread as a hard size), Outer Glow, and Color Overlay. Only the effects switched on go in.
 */
export function psdEffects(fx: LayerEffects | null): LayerEffectsInfo | undefined {
  if (!anyEffect(fx)) return undefined;
  const on = { present: true, showInDialog: true, enabled: true };
  const e: LayerEffectsInfo = {};
  if (fx.outline.on) e.stroke = [{ ...on, size: px(fx.outline.width), position: fx.outline.position, fillType: 'color', blendMode: 'normal', opacity: 1, color: psdColor(fx.outline.color) }];
  if (fx.shadow.on) {
    const s = fx.shadow;
    // Photoshop's angle is where the light comes from: the shadow falls the other way
    const angle = s.x || s.y ? (Math.atan2(s.y, -s.x) * 180) / Math.PI : 120;
    e.dropShadow = [
      { ...on, color: psdColor(s.color), opacity: s.opacity, blendMode: 'normal', angle, useGlobalLight: false, distance: px(Math.hypot(s.x, s.y)), size: px(s.spread), choke: px(s.spread ? 100 : 0), antialiased: false, layerConceals: true },
    ];
  }
  if (fx.glow.on) e.outerGlow = { ...on, color: psdColor(fx.glow.color), opacity: fx.glow.opacity, blendMode: 'normal', size: px(fx.glow.size), technique: 'softer', source: 'edge' };
  if (fx.overlay.on) e.solidFill = [{ ...on, color: psdColor(fx.overlay.color), opacity: fx.overlay.opacity, blendMode: fx.overlay.blend }];
  return e;
}

/** A Photoshop layer style as effects: its stroke, drop shadow, outer glow and color overlay (anything else is left out). */
export function effectsFromPsd(e: LayerEffectsInfo | undefined, warnings: Set<string>): LayerEffects | null {
  if (!e || e.disabled) return null;
  const fx = defaultEffects();
  const live = <T extends { enabled?: boolean }>(x: T | T[] | undefined): T | undefined => (Array.isArray(x) ? x.find((i) => i.enabled !== false) : x && x.enabled !== false ? x : undefined);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  const st = live(e.stroke);
  if (st) {
    fx.outline = { on: true, color: hexOfPsd(st.color, '#000000'), position: st.position ?? 'outside', width: clamp(st.size?.value ?? 1, 1, 4), corners: 'square' };
    if ((st.size?.value ?? 1) > 4) warnings.add('Strokes wider than 4 px became 4 px outlines.');
  }
  const sh = live(e.dropShadow);
  if (sh) {
    const d = sh.distance?.value ?? 0;
    const a = ((sh.angle ?? 120) * Math.PI) / 180;
    const spread = (sh.choke?.value ?? 0) >= 50 ? clamp(sh.size?.value ?? 0, 0, 4) : 0;
    fx.shadow = { on: true, color: hexOfPsd(sh.color, '#000000'), opacity: sh.opacity ?? 0.75, x: clamp(-d * Math.cos(a), -64, 64), y: clamp(d * Math.sin(a), -64, 64), spread };
  }
  const gl = live(e.outerGlow);
  if (gl) fx.glow = { on: true, color: hexOfPsd(gl.color, '#ffe08a'), opacity: gl.opacity ?? 0.75, size: clamp(gl.size?.value ?? 4, 1, 16) };
  const so = live(e.solidFill);
  if (so) {
    const blend = (['normal', 'multiply', 'screen', 'overlay'] as OverlayBlend[]).find((b) => b === so.blendMode);
    if (!blend) warnings.add('Color Overlay blend modes other than Normal, Multiply, Screen and Overlay became Normal.');
    fx.overlay = { on: true, color: hexOfPsd(so.color, '#ff4040'), opacity: so.opacity ?? 1, blend: blend ?? 'normal' };
  }
  if (e.innerShadow || e.innerGlow || e.bevel || e.satin || e.gradientOverlay || e.patternOverlay) warnings.add('Layer styles other than Stroke, Drop Shadow, Outer Glow and Color Overlay were left out.');
  return anyEffect(fx) ? fx : null;
}

export function importPSD(bytes: Uint8Array, name: string): { doc: Doc; warnings: string[] } {
  const warnings = new Set<string>();
  let psd: Psd;
  try {
    psd = readPsd(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
  } catch (err) {
    throw new Error(`This PSD could not be read (${(err as Error).message}).`);
  }
  if ((psd.bitsPerChannel ?? 8) !== 8) warnings.add('16 and 32-bit images are converted to 8 bits per channel.');
  const doc = new Doc(name, psd.width, psd.height);
  const add = (list: PsdLayer[], parent: GroupLayer | null) => {
    for (const l of list) {
      let layer: Layer;
      if (l.children) {
        // a group's layers go in first: they sit below the group's own entry
        const g = new GroupLayer(l.name ?? 'Group');
        g.collapsed = l.opened === false;
        g.parent = parent;
        add(l.children, g);
        layer = g;
      } else if (l.adjustment) {
        const a = adjFromPsd(l.adjustment);
        if (!a) {
          warnings.add(`The "${l.adjustment.type}" adjustment layer type is not supported and was left out.`);
          continue;
        }
        layer = new AdjustmentLayer(l.name ?? 'Adjustment', a);
      } else {
        const left = l.left ?? 0;
        const top = l.top ?? 0;
        const r = new RasterLayer(l.name ?? 'Layer', 1, 1, left, top);
        const c = l.imageData ? pixelDataToCanvas(l.imageData) : createCanvas(1, 1).canvas;
        r.setCanvas(c, left, top, null);
        if (l.text) warnings.add('Type layers were converted to pixels.');
        layer = r;
      }
      layer.parent = parent;
      layer.clip = !!l.clipping;
      layer.effects = layer.kind === 'adjustment' ? null : effectsFromPsd(l.effects, warnings);
      layer.visible = !l.hidden;
      layer.opacity = l.opacity ?? 1;
      const bm = l.blendMode ? FROM_PSD[l.blendMode] : 'normal';
      if (l.blendMode && !bm) warnings.add(`The "${l.blendMode}" blend mode is not supported; Normal was used.`);
      layer.blend = bm ?? 'normal';
      // Pass Through is for groups only
      if (layer.blend === 'pass-through' && !isGroup(layer)) layer.blend = 'normal';
      if (l.mask?.imageData) {
        const m = l.mask;
        const mc = grayToMask(m.imageData!);
        const ox = isRaster(layer) ? layer.x : 0;
        const oy = isRaster(layer) ? layer.y : 0;
        const w = isRaster(layer) ? layer.canvas.width : doc.width;
        const h = isRaster(layer) ? layer.canvas.height : doc.height;
        const full = createCanvas(w, h);
        if ((m.defaultColor ?? 255) > 127) {
          full.ctx.fillStyle = '#000';
          full.ctx.fillRect(0, 0, w, h);
          full.ctx.clearRect((m.left ?? 0) - ox, (m.top ?? 0) - oy, mc.width, mc.height);
        }
        full.ctx.drawImage(mc, (m.left ?? 0) - ox, (m.top ?? 0) - oy);
        const mask: LayerMask = { canvas: full.canvas, ctx: full.ctx, enabled: !m.disabled };
        layer.mask = mask;
      }
      doc.layers.push(layer);
    }
  };
  add(psd.children ?? [], null);
  // Photoshop keeps guides to 1/32 of a pixel; here they lie on whole pixels
  doc.guides = validGuides(
    (psd.imageResources?.gridAndGuidesInformation?.guides ?? []).map((g) => ({ dir: g.direction === 'horizontal' ? 'h' : 'v', pos: g.location })),
    psd.width,
    psd.height,
  );
  if (!doc.layers.length) {
    // flat PSD: use the composite image
    const r = new RasterLayer('Background', psd.width, psd.height);
    if (psd.imageData) r.setCanvas(pixelDataToCanvas(psd.imageData), 0, 0, null);
    doc.layers.push(r);
  }
  doc.layerCounter = doc.layers.length;
  doc.activeId = doc.layers[doc.layers.length - 1].id;
  doc.history.clear('Open');
  doc.isNew = false;
  doc.markSaved();
  doc.compositor.invalidate(null);
  return { doc, warnings: [...warnings] };
}

export function exportPSD(doc: Doc): { bytes: Uint8Array; warnings: string[] } {
  const warnings: string[] = [];
  if (doc.frames.length > 1) {
    warnings.push(`PSD files have no frames, so only frame ${doc.frameIndex + 1} of ${doc.frames.length} was saved. Keep a .mgn copy for the animation.`);
  }
  if (doc.layers.some((l) => isRaster(l) && l.tilemap)) warnings.push('PSD files have no tilemaps, so tilemap layers were saved as ordinary pixel layers. Keep a .mgn copy for the tiles.');
  if (!isSquare(doc.pixelRatio)) warnings.push('PSD files have no pixel aspect ratio, so the pixels open square. Keep a .mgn or Aseprite copy for the ratio.');
  const children: PsdLayer[] = [];
  // groups become PSD folders: each layer goes in its group's list (a group's layers come before the group itself)
  const lists = new Map<GroupLayer | null, PsdLayer[]>([[null, children]]);
  const listOf = (g: GroupLayer | null) => lists.get(g) ?? lists.set(g, []).get(g)!;
  for (const l of doc.layers) {
    if (isGroup(l)) {
      const pg: PsdLayer = {
        name: l.name,
        opacity: l.opacity,
        hidden: !l.visible || l.reference,
        blendMode: TO_PSD[l.blend] ?? 'pass through',
        opened: !l.collapsed,
        clipping: l.clip,
        children: listOf(l),
        effects: psdEffects(l.effects),
      };
      if (l.mask) pg.mask = { left: 0, top: 0, defaultColor: 255, disabled: !l.mask.enabled, imageData: maskToGray(l.mask.canvas) };
      listOf(l.parent).push(pg);
      continue;
    }
    if (!isRaster(l)) {
      warnings.push('Adjustment layers were left out of the PSD (the flattened image still includes them).');
      continue;
    }
    const img = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height);
    const pl: PsdLayer = {
      name: l.name,
      left: l.x,
      top: l.y,
      // PSD has no cels: this frame's cel opacity goes into the layer's
      opacity: l.opacity * l.celOpacity,
      // a reference layer stays in the file but hidden, so the PSD looks like the export
      hidden: !l.visible || l.reference,
      blendMode: TO_PSD[l.blend] ?? 'normal',
      transparencyProtected: l.alphaLocked,
      imageData: img,
      clipping: l.clip,
      effects: psdEffects(l.effects),
    };
    if (l.mask) {
      pl.mask = { left: l.x, top: l.y, defaultColor: 255, disabled: !l.mask.enabled, imageData: maskToGray(l.mask.canvas) };
    }
    if (l.kind === 'text') warnings.push('Type layers were saved as pixels.');
    listOf(l.parent).push(pl);
  }
  const flat = flattenToCanvas(doc);
  const psd: Psd = {
    width: doc.width,
    height: doc.height,
    children,
    imageData: flat.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, doc.width, doc.height),
  };
  if (doc.guides.length) {
    psd.imageResources = {
      gridAndGuidesInformation: { guides: doc.guides.map((g) => ({ location: g.pos, direction: g.dir === 'h' ? 'horizontal' : 'vertical' })) },
    };
  }
  const buf = writePsd(psd, { generateThumbnail: false, noBackground: true });
  return { bytes: new Uint8Array(buf), warnings: [...new Set(warnings)] };
}

// ---------- export encoders ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array, crc = 0xffffffff): number {
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 255] ^ (crc >>> 8);
  return crc;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

/** Encodes an image with at most 256 distinct colours as a palette PNG; returns null if it has more. */
export function encodeIndexedPNG(img: ImageData): Uint8Array | null {
  const { width: w, height: h, data: d } = img;
  const index = new Map<number, number>();
  const pal: number[] = [];
  const idx = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = d[i * 4 + 3];
    // fully transparent pixels share one entry
    const key = a === 0 ? -1 : ((d[i * 4] << 24) | (d[i * 4 + 1] << 16) | (d[i * 4 + 2] << 8) | a) >>> 0;
    let k = index.get(key);
    if (k === undefined) {
      if (pal.length >= 256) return null;
      k = pal.length;
      index.set(key, k);
      pal.push(key);
    }
    idx[i] = k;
  }
  const n = pal.length;
  const depth = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = depth;
  ihdr[9] = 3; // palette
  const plte = new Uint8Array(n * 3);
  const trns = new Uint8Array(n);
  let lastAlpha = -1;
  pal.forEach((key, i) => {
    if (key === -1) {
      trns[i] = 0;
      lastAlpha = i;
      return;
    }
    plte[i * 3] = (key >>> 24) & 255;
    plte[i * 3 + 1] = (key >>> 16) & 255;
    plte[i * 3 + 2] = (key >>> 8) & 255;
    trns[i] = key & 255;
    if (trns[i] < 255) lastAlpha = i;
  });
  const stride = Math.ceil((w * depth) / 8);
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const v = idx[y * w + x];
      const bit = x * depth;
      raw[row + 1 + (bit >> 3)] |= v << (8 - depth - (bit & 7));
    }
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte),
    ...(lastAlpha >= 0 ? [pngChunk('tRNS', trns.subarray(0, lastAlpha + 1))] : []),
    pngChunk('IDAT', zlibSync(raw, { level: 9 })),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/**
 * Encodes an image as a palette PNG with a palette exactly (Indexed Color): every entry in its place, used or not,
 * colours not in it mapped to the nearest, and clear pixels at the plan's transparent place (see planIndexed).
 */
export function encodePalettePNG(img: Pixels, plan: IndexedPlan): Uint8Array {
  const { width: w, height: h } = img;
  const idx = indexPixels(img, plan);
  const n = Math.max(1, plan.colors.length);
  const depth = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = depth;
  ihdr[9] = 3; // palette
  const plte = new Uint8Array(n * 3);
  plan.colors.forEach((c, i) => plte.set([c.r, c.g, c.b], i * 3));
  // alpha for the entries up to the transparent one; the rest are solid
  const t = plan.transparent;
  const trns = t >= 0 ? new Uint8Array(t + 1).fill(255) : null;
  if (trns) trns[t] = 0;
  const stride = Math.ceil((w * depth) / 8);
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1);
    for (let x = 0; x < w; x++) {
      const bit = x * depth;
      raw[row + 1 + (bit >> 3)] |= idx[y * w + x] << (8 - depth - (bit & 7));
    }
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte),
    ...(trns ? [pngChunk('tRNS', trns)] : []),
    pngChunk('IDAT', zlibSync(raw, { level: 9 })),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A picture as a palette PNG with an Indexed Color document's palette (see encodePalettePNG); null for RGB documents, or when the palette has no room for transparency. */
export function encodeDocPalettePNG(doc: Doc, c: HTMLCanvasElement): Uint8Array | null {
  const ex = indexedExport(doc);
  if (!ex) return null;
  const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  const plan = planIndexed(ex.colors, [img], { hint: ex.hint });
  return plan ? encodePalettePNG(img, plan) : null;
}

export interface ExportOptions {
  format: 'png' | 'png8' | 'jpeg' | 'webp' | 'qoi';
  quality: number;
  /** Output size multiplier. */
  scale: number;
  /** Nearest neighbour keeps pixel art sharp when scaling. */
  smooth: boolean;
  /** Background for formats without transparency. */
  matte: string;
  colors: number;
  dither: Dither;
  /** Stretches each pixel by the document's pixel ratio first (Image › Pixel Aspect Ratio), as hard pixels. */
  ratio?: boolean;
}

/** A canvas with each pixel stretched to `r.w` × `r.h`, as hard pixels (nearest neighbour). */
export function stretchCanvas(src: HTMLCanvasElement, r: PixelRatio): HTMLCanvasElement {
  if (isSquare(r)) return src;
  const c = createCanvas(src.width * r.w, src.height * r.h);
  c.ctx.imageSmoothingEnabled = false;
  c.ctx.drawImage(src, 0, 0, c.canvas.width, c.canvas.height);
  return c.canvas;
}

/** Renders the flattened document at the export size. */
export function exportCanvas(doc: Doc, o: Pick<ExportOptions, 'scale' | 'smooth' | 'ratio'>): HTMLCanvasElement {
  const flat = o.ratio ? stretchCanvas(flattenToCanvas(doc), doc.pixelRatio) : flattenToCanvas(doc);
  if (o.scale === 1) return flat;
  const w = Math.max(1, Math.round(flat.width * o.scale));
  const h = Math.max(1, Math.round(flat.height * o.scale));
  const c = createCanvas(w, h);
  c.ctx.imageSmoothingEnabled = o.smooth;
  c.ctx.imageSmoothingQuality = 'high';
  c.ctx.drawImage(flat, 0, 0, w, h);
  return c.canvas;
}

export async function encodeExport(doc: Doc, o: ExportOptions): Promise<{ bytes: Uint8Array; note?: string }> {
  const c = exportCanvas(doc, o);
  if (o.format === 'png') return { bytes: await encodePNG(c) };
  if (o.format === 'png8') {
    // Indexed Color writes its own palette exactly, every color in its place
    const exact = encodeDocPalettePNG(doc, c);
    if (exact) return { bytes: exact };
    const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    const max = Math.min(256, Math.max(2, Math.round(o.colors)));
    let out = countColors(img, max + 1) <= max ? encodeIndexedPNG(img) : null;
    let note: string | undefined;
    if (!out) {
      const pal = medianCut(img, max);
      quantize(img, pal, { dither: o.dither, strength: 0.5, alphaThreshold: 128 });
      out = encodeIndexedPNG(img);
      note = `Reduced to ${pal.length} colors.`;
    }
    if (!out) throw new Error('the image could not be reduced to 256 colors');
    return { bytes: out, note };
  }
  if (o.format === 'qoi') {
    const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    return { bytes: encodeQOI(img, { colorspace: qoiColorspace.get(doc) ?? 0 }) };
  }
  const m = createCanvas(c.width, c.height);
  if (o.format === 'jpeg') {
    m.ctx.fillStyle = o.matte;
    m.ctx.fillRect(0, 0, c.width, c.height);
  }
  m.ctx.drawImage(c, 0, 0);
  const blob = await canvasToBlob(m.canvas, o.format === 'jpeg' ? 'image/jpeg' : 'image/webp', o.quality / 100);
  return { bytes: new Uint8Array(await blob.arrayBuffer()) };
}

export const EXPORT_EXT: Record<ExportOptions['format'], string> = { png: 'png', png8: 'png', jpeg: 'jpg', webp: 'webp', qoi: 'qoi' };

/** Creates a new document from a decoded image. */
export function docFromImage(name: string, canvas: HTMLCanvasElement): Doc {
  const doc = new Doc(name, canvas.width, canvas.height);
  const layer = new RasterLayer('Background', canvas.width, canvas.height);
  layer.setCanvas(canvas, 0, 0, null);
  doc.layers.push(layer);
  doc.activeId = layer.id;
  doc.history.clear('Open');
  doc.isNew = false;
  doc.markSaved();
  doc.compositor.invalidate(null);
  return doc;
}

