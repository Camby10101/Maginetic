// The tutorial pictures: small pixel-art files (src/learn/art/*.json), each a few layers of character rows in
// the Resurrect 64 palette, with frames, tags and slices when it is an animation. This draws them for the
// Tutorials window and turns them into documents to open, take apart and draw over.
import { createCanvas } from '../core/canvas';
import { createDocument, TAG_COLORS, type Doc, type Frame, type Tag, type TagDir } from '../core/doc';
import { uid } from '../core/events';
import { applyCel, emptyCel, RasterLayer } from '../core/layer';
import { validSlices } from '../core/slices';

export interface ArtLayer {
  name: string;
  opacity?: number;
  /** Blends with the layers below as Multiply does (a shadow painted in one colour); otherwise Normal. */
  blend?: 'multiply';
  /** One cel that shows on every frame (a shadow, a background). */
  shared?: boolean;
  visible?: boolean;
  /** Rows of palette characters, "." for see-through: one cel per frame, or one when shared; null is empty. */
  cels: (string[] | null)[];
}

export interface ArtSliceKey {
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
  center?: { x: number; y: number; w: number; h: number };
  pivot?: { x: number; y: number };
}

export interface Art {
  title: string;
  w: number;
  h: number;
  palette: Record<string, string>;
  frames?: { ms: number }[];
  /** Bottom first. */
  layers: ArtLayer[];
  tags?: { name: string; from: number; to: number; dir?: TagDir; repeat?: number }[];
  slices?: { name: string; color: string; keys: ArtSliceKey[] }[];
}

const files = import.meta.glob('./art/*.json', { eager: true, import: 'default' }) as Record<string, Art>;

/** Every picture, by its file name without ".json". */
export const ARTS: Record<string, Art> = Object.fromEntries(Object.entries(files).map(([path, art]) => [path.slice(path.lastIndexOf('/') + 1, -'.json'.length), art]));

export const frameCount = (a: Art) => Math.max(1, a.frames?.length ?? 1);
export const frameMs = (a: Art, i: number) => a.frames?.[i]?.ms ?? 100;

const rgbOf = new WeakMap<Art, Map<string, [number, number, number]>>();
function colors(a: Art) {
  let m = rgbOf.get(a);
  if (!m) {
    m = new Map();
    for (const [ch, hex] of Object.entries(a.palette)) {
      const n = parseInt(hex.slice(1, 7), 16);
      m.set(ch, [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
    }
    rgbOf.set(a, m);
  }
  return m;
}

/** A layer's pixels on frame i (a shared layer shows its one cel on every frame), or null when it has none there. */
export function layerPixels(a: Art, l: ArtLayer, i: number): ImageData | null {
  const rows = l.shared ? l.cels[0] : l.cels[Math.min(i, l.cels.length - 1)];
  if (!rows) return null;
  const rgb = colors(a);
  const img = new ImageData(a.w, a.h);
  let any = false;
  for (let y = 0; y < a.h; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < a.w; x++) {
      const c = rgb.get(row[x]);
      if (!c) continue;
      const o = (y * a.w + x) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
      any = true;
    }
  }
  return any ? img : null;
}

export interface DrawOptions {
  /** Only these layers (by name), for showing one part on its own. */
  only?: string[];
  /** Leave these layers out. */
  hide?: string[];
}

/** Frame i of a picture at its own size, layers drawn bottom first with their opacity. */
export function renderArt(a: Art, i = 0, o: DrawOptions = {}): HTMLCanvasElement {
  const out = createCanvas(a.w, a.h);
  const one = createCanvas(a.w, a.h);
  for (const l of a.layers) {
    if (o.only ? !o.only.includes(l.name) : l.visible === false || o.hide?.includes(l.name)) continue;
    const px = layerPixels(a, l, i);
    if (!px) continue;
    one.ctx.clearRect(0, 0, a.w, a.h);
    one.ctx.putImageData(px, 0, 0);
    out.ctx.globalAlpha = l.opacity ?? 1;
    out.ctx.globalCompositeOperation = l.blend === 'multiply' ? 'multiply' : 'source-over';
    out.ctx.drawImage(one.canvas, 0, 0);
  }
  out.ctx.globalAlpha = 1;
  out.ctx.globalCompositeOperation = 'source-over';
  return out.canvas;
}

/**
 * The picture as a document to open: a layer per art layer (shared ones the same on every frame), its frames
 * and their times, tags and slices. It starts as a new, unsaved document with nothing to undo.
 */
export function artToDoc(a: Art, name = a.title): Doc {
  const doc = createDocument(name, a.w, a.h, 'transparent');
  const n = frameCount(a);
  const frames: Frame[] = Array.from({ length: n }, (_, i) => ({ id: uid('F'), duration: frameMs(a, i) }));
  const tags: Tag[] = (a.tags ?? []).map((t, i) => ({
    id: uid('T'),
    name: t.name,
    from: t.from,
    to: t.to,
    color: TAG_COLORS[i % TAG_COLORS.length],
    dir: t.dir ?? 'forward',
    ...(t.repeat ? { repeat: t.repeat } : {}),
  }));
  doc.initFrames(frames, 0, tags);
  doc.layers.length = 0;
  for (const l of a.layers) {
    const layer = new RasterLayer(l.name, a.w, a.h);
    layer.opacity = l.opacity ?? 1;
    layer.visible = l.visible !== false;
    if (l.blend) layer.blend = l.blend;
    if (l.shared || n === 1) {
      if (l.shared) layer.animated = false;
      const px = layerPixels(a, l, 0);
      if (px) layer.ctx.putImageData(px, 0, 0);
    } else {
      frames.forEach((f, i) => {
        const px = layerPixels(a, l, i);
        if (!px) return void layer.cels.set(f.id, emptyCel());
        const c = createCanvas(a.w, a.h);
        c.ctx.putImageData(px, 0, 0);
        layer.cels.set(f.id, { canvas: c.canvas, x: 0, y: 0, mask: null, kind: 'raster', text: null });
      });
      applyCel(layer, layer.cels.get(frames[0].id)!);
    }
    doc.layers.push(layer);
  }
  doc.layerCounter = doc.layers.length;
  // start on the layer to draw on: the top one with its own pixels on each frame that shows something on the first
  // (not an effect layer such as a smear that only appears on a few frames)
  const own = doc.layers.filter((l, i) => l instanceof RasterLayer && l.animated && !a.layers[i].shared);
  const top = [...own].reverse().find((l) => layerPixels(a, a.layers[doc.layers.indexOf(l)], 0)) ?? own[own.length - 1] ?? doc.layers[doc.layers.length - 1];
  doc.activeId = top.id;
  doc.slices = validSlices((a.slices ?? []).map((s) => ({ ...s, keys: s.keys.filter((k) => k.frame < n) })));
  doc.history.clear('New');
  doc.compositor.invalidate(null);
  return doc;
}

/** Letters a combined picture can give a colour when two parts use the same letter for different colours. */
const SPARE_KEYS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!$%&*+-/:;<=>?@^_~|';

/**
 * Several animations of one character as one picture (a starter character): their frames one after another, with
 * their tags and slices moved along with them, and every layer any of them has, empty on the frames of the parts
 * without it. A slice stays hidden on the frames of a part that doesn't have it. Colour letters keep their meaning
 * where the parts agree; a letter that means another colour in a later part gets a spare one. The parts must be the
 * same size.
 */
export function combineArts(title: string, parts: Art[]): Art {
  const { w, h } = parts[0];
  if (parts.some((p) => p.w !== w || p.h !== h)) throw new Error(`The parts of “${title}” are not all the same size.`);

  const palette: Record<string, string> = {};
  const letterOf = (hex: string) => Object.keys(palette).find((k) => palette[k].toLowerCase() === hex.toLowerCase());
  const maps = parts.map((p) => {
    const m = new Map<string, string>();
    for (const [ch, hex] of Object.entries(p.palette)) {
      if (palette[ch] === undefined && !letterOf(hex)) palette[ch] = hex;
      const k = palette[ch]?.toLowerCase() === hex.toLowerCase() ? ch : letterOf(hex) ?? [...SPARE_KEYS].find((c) => palette[c] === undefined);
      if (!k) throw new Error(`“${title}” has more colours than letters to write them with.`);
      palette[k] = hex;
      m.set(ch, k);
    }
    return m;
  });
  const recolor = (rows: string[], m: Map<string, string>) => rows.map((r) => [...r].map((c) => m.get(c) ?? '.').join(''));

  // layer names bottom first: a new one goes just above the nearest known layer below it in its part, or else just
  // under the nearest known layer above it
  const names: string[] = [];
  for (const p of parts) {
    p.layers.forEach((l, i) => {
      if (names.includes(l.name)) return;
      const below = p.layers.slice(0, i).reverse().find((x) => names.includes(x.name));
      const above = p.layers.slice(i + 1).find((x) => names.includes(x.name));
      names.splice(below ? names.indexOf(below.name) + 1 : above ? names.indexOf(above.name) : names.length, 0, l.name);
    });
  }
  const layers: ArtLayer[] = names.map((name) => ({ name, cels: [] }));
  const everShared = names.map((name) => parts.every((p) => p.layers.find((l) => l.name === name)?.shared));
  const frames: { ms: number }[] = [];
  const tags: NonNullable<Art['tags']> = [];
  const slices = new Map<string, NonNullable<Art['slices']>[number]>();

  parts.forEach((p, pi) => {
    const n = frameCount(p);
    const at = frames.length;
    for (let i = 0; i < n; i++) frames.push({ ms: frameMs(p, i) });
    for (const t of p.tags ?? []) tags.push({ ...t, from: t.from + at, to: t.to + at });
    layers.forEach((L) => {
      const src = p.layers.find((l) => l.name === L.name);
      if (src?.opacity !== undefined && L.opacity === undefined) L.opacity = src.opacity;
      if (src?.visible === false) L.visible = false;
      if (src?.blend && !L.blend) L.blend = src.blend;
      for (let i = 0; i < n; i++) {
        const rows = src ? (src.shared ? src.cels[0] : src.cels[Math.min(i, src.cels.length - 1)]) : null;
        L.cels.push(rows ? recolor(rows, maps[pi]) : null);
      }
    });
    // slices from earlier parts hide here, unless this part has them too
    for (const s of slices.values()) if (!p.slices?.some((x) => x.name === s.name)) s.keys.push({ frame: at, x: 0, y: 0, w: 0, h: 0 });
    for (const s of p.slices ?? []) {
      const into = slices.get(s.name) ?? { name: s.name, color: s.color, keys: [] };
      into.keys.push(...s.keys.map((k) => ({ ...k, frame: k.frame + at })));
      slices.set(s.name, into);
    }
  });

  // a layer that is the same on every frame of every part stays one shared cel
  layers.forEach((L, i) => {
    const first = JSON.stringify(L.cels[0]);
    if (everShared[i] && L.cels.every((c) => JSON.stringify(c) === first)) {
      L.shared = true;
      L.cels = [L.cels[0]];
    }
  });
  return { title, w, h, palette, frames, layers, tags, ...(slices.size ? { slices: [...slices.values()] } : {}) };
}
