// File formats: the .mgn project format (a zip of PNGs plus JSON), PSD import/export,
// image decoding and the export encoders (PNG, indexed PNG, JPEG, WebP).
import { readPsd, writePsd, type Layer as PsdLayer, type Psd } from 'ag-psd';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { ADJ_DEFS } from '../core/adjust';
import { canvasToBlob, createCanvas } from '../core/canvas';
import { Doc, flattenToCanvas } from '../core/doc';
import {
  AdjustmentLayer,
  isRaster,
  RasterLayer,
  type AdjustmentSpec,
  type AdjustmentType,
  type BlendMode,
  type Layer,
  type LayerMask,
  type TextStyle,
} from '../core/layer';
import { countColors, medianCut, quantize, type Dither } from '../core/palette';

// ---------- basics ----------

export async function encodePNG(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer());
}

export async function decodeImage(bytes: Uint8Array, type = ''): Promise<HTMLCanvasElement> {
  const blob = new Blob([bytes as BlobPart], type ? { type } : {});
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' });
  const c = createCanvas(bmp.width, bmp.height);
  c.ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return c.canvas;
}

const sig = (b: Uint8Array, ...bytes: number[]) => bytes.every((v, i) => b[i] === v);

/** Guesses the kind of file from its first bytes (falls back to the extension). */
export function sniff(bytes: Uint8Array, ext: string): 'mgn' | 'psd' | 'image' {
  if (sig(bytes, 0x38, 0x42, 0x50, 0x53)) return 'psd'; // 8BPS
  if (sig(bytes, 0x50, 0x4b, 0x03, 0x04)) return 'mgn'; // zip
  if (ext === 'mgn') return 'mgn';
  if (ext === 'psd') return 'psd';
  return 'image';
}

// ---------- .mgn ----------

interface MgnLayer {
  name: string;
  kind: 'raster' | 'text' | 'adjustment';
  visible: boolean;
  locked: boolean;
  opacity: number;
  blend: BlendMode;
  x?: number;
  y?: number;
  alphaLocked?: boolean;
  file?: string;
  text?: TextStyle | null;
  adj?: AdjustmentSpec;
  mask?: { file: string; enabled: boolean };
}

interface MgnDoc {
  format: 'maginetic';
  version: 1;
  app: string;
  width: number;
  height: number;
  ppi: number;
  active: number;
  layers: MgnLayer[];
}

export async function saveMGN(doc: Doc, appVersion: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  const layers: MgnLayer[] = [];
  let i = 0;
  for (const l of doc.layers) {
    const e: MgnLayer = { name: l.name, kind: l.kind, visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend };
    if (isRaster(l)) {
      e.x = l.x;
      e.y = l.y;
      e.alphaLocked = l.alphaLocked;
      e.file = `layers/${i}.png`;
      files[e.file] = [await encodePNG(l.canvas), { level: 0 }];
      if (l.text) e.text = l.text;
    } else {
      e.adj = l.adj;
    }
    if (l.mask) {
      e.mask = { file: `masks/${i}.png`, enabled: l.mask.enabled };
      files[e.mask.file] = [await encodePNG(l.mask.canvas), { level: 0 }];
    }
    layers.push(e);
    i++;
  }
  const meta: MgnDoc = {
    format: 'maginetic',
    version: 1,
    app: `Maginetic ${appVersion}`,
    width: doc.width,
    height: doc.height,
    ppi: doc.ppi,
    active: Math.max(0, doc.layers.findIndex((l) => l.id === doc.activeId)),
    layers,
  };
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
  for (const e of meta.layers) {
    let layer: Layer;
    if (e.kind === 'adjustment' && e.adj && ADJ_DEFS[e.adj.type]) {
      layer = new AdjustmentLayer(e.name, { type: e.adj.type, params: { ...ADJ_DEFS[e.adj.type].defaults(), ...e.adj.params } });
    } else {
      const c = await canvasFromPNG(e.file ? files[e.file] : undefined);
      const r = new RasterLayer(e.name, 1, 1, e.x ?? 0, e.y ?? 0);
      r.setCanvas(c, e.x ?? 0, e.y ?? 0, null);
      r.alphaLocked = !!e.alphaLocked;
      if (e.kind === 'text' && e.text) {
        r.kind = 'text';
        r.text = { ...e.text, color: { ...e.text.color } };
      }
      layer = r;
    }
    layer.visible = e.visible !== false;
    layer.locked = !!e.locked;
    layer.opacity = typeof e.opacity === 'number' ? e.opacity : 1;
    layer.blend = e.blend ?? 'normal';
    if (e.mask && files[e.mask.file]) {
      const mc = await canvasFromPNG(files[e.mask.file]);
      layer.mask = { canvas: mc, ctx: mc.getContext('2d')!, enabled: e.mask.enabled !== false };
    }
    doc.layers.push(layer);
    doc.layerCounter++;
  }
  if (!doc.layers.length) doc.layers.push(new RasterLayer('Layer 1', meta.width, meta.height));
  doc.activeId = (doc.layers[meta.active] ?? doc.layers[doc.layers.length - 1]).id;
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
  const add = (list: PsdLayer[], hidden: boolean, opacity: number) => {
    for (const l of list) {
      if (l.children) {
        add(l.children, hidden || !!l.hidden, opacity * (l.opacity ?? 1));
        warnings.add('Layer groups were flattened into separate layers.');
        continue;
      }
      let layer: Layer;
      if (l.adjustment) {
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
      layer.visible = !hidden && !l.hidden;
      layer.opacity = (l.opacity ?? 1) * opacity;
      const bm = l.blendMode ? FROM_PSD[l.blendMode] : 'normal';
      if (l.blendMode && !bm) warnings.add(`The "${l.blendMode}" blend mode is not supported; Normal was used.`);
      layer.blend = bm ?? 'normal';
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
  add(psd.children ?? [], false, 1);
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
  const children: PsdLayer[] = [];
  for (const l of doc.layers) {
    if (!isRaster(l)) {
      warnings.push('Adjustment layers were left out of the PSD (the flattened image still includes them).');
      continue;
    }
    const img = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height);
    const pl: PsdLayer = {
      name: l.name,
      left: l.x,
      top: l.y,
      opacity: l.opacity,
      hidden: !l.visible,
      blendMode: TO_PSD[l.blend] ?? 'normal',
      transparencyProtected: l.alphaLocked,
      imageData: img,
    };
    if (l.mask) {
      pl.mask = { left: l.x, top: l.y, defaultColor: 255, disabled: !l.mask.enabled, imageData: maskToGray(l.mask.canvas) };
    }
    if (l.kind === 'text') warnings.push('Type layers were saved as pixels.');
    children.push(pl);
  }
  const flat = flattenToCanvas(doc);
  const psd: Psd = {
    width: doc.width,
    height: doc.height,
    children,
    imageData: flat.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, doc.width, doc.height),
  };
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

export interface ExportOptions {
  format: 'png' | 'png8' | 'jpeg' | 'webp';
  quality: number;
  /** Output size multiplier. */
  scale: number;
  /** Nearest neighbour keeps pixel art sharp when scaling. */
  smooth: boolean;
  /** Background for formats without transparency. */
  matte: string;
  colors: number;
  dither: Dither;
}

/** Renders the flattened document at the export size. */
export function exportCanvas(doc: Doc, o: Pick<ExportOptions, 'scale' | 'smooth'>): HTMLCanvasElement {
  const flat = flattenToCanvas(doc);
  if (o.scale === 1) return flat;
  const w = Math.max(1, Math.round(doc.width * o.scale));
  const h = Math.max(1, Math.round(doc.height * o.scale));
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
  const m = createCanvas(c.width, c.height);
  if (o.format === 'jpeg') {
    m.ctx.fillStyle = o.matte;
    m.ctx.fillRect(0, 0, c.width, c.height);
  }
  m.ctx.drawImage(c, 0, 0);
  const blob = await canvasToBlob(m.canvas, o.format === 'jpeg' ? 'image/jpeg' : 'image/webp', o.quality / 100);
  return { bytes: new Uint8Array(await blob.arrayBuffer()) };
}

export const EXPORT_EXT: Record<ExportOptions['format'], string> = { png: 'png', png8: 'png', jpeg: 'jpg', webp: 'webp' };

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

