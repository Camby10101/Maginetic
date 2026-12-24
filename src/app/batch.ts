// Command-line batch mode (Maginetic --batch <file> …; electron/batchargs.ts reads the command line). The hidden window
// opens the file, prints its tags or layers, and writes what was asked with the export code the dialogs use, printing
// a line per file, then tells the main process to quit with the exit code. {frame}, {tag} and {layer} in an output's
// name (or --split-tags and --split-layers) write a file per frame, tag or layer.
import type { BatchJob } from '../../electron/batchargs';
import { createCanvas } from '../core/canvas';
import type { Doc, Tag } from '../core/doc';
import { isRaster, type Layer } from '../core/layer';
import { exportAseprite } from '../io/asedoc';
import { fillPattern, type PatternValues } from '../io/exportparts';
import { encodePNG, exportPSD, saveMGN } from '../io/formats';
import { encodeQOI } from '../io/qoi';
import type { SheetLayout } from '../io/spritesheet';
import { batch, platform, stripExt } from '../platform';
import { batchAnimation, batchSpriteSheet } from '../ui/dialogs/animation';
import { hearToasts } from '../ui/feedback';
import { openFile } from './files';
import { currentSwatches, settings } from './settings';
import { frameSvg } from './svg';

/** One output of a split: a layer shown alone (null: the picture as it looks) over a tag's frames (null: all frames). */
interface Part {
  layer: Layer | null;
  tag: Tag | null;
  frames: number[];
}

const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);

/** A path cut into its folder (with the separator at its end), its name without the extension, and the extension. */
function cutPath(p: string): { dir: string; base: string; ext: string } {
  const slash = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  const file = p.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  return { dir: p.slice(0, slash + 1), base: dot > 0 ? file.slice(0, dot) : file, ext: dot > 0 ? file.slice(dot + 1).toLowerCase() : '' };
}

const hasToken = (s: string, t: string) => new RegExp(`\\{${t}(:0+)?\\}`, 'i').test(s);

/** The name pattern with the tokens a split needs added when the name doesn't hold them: name_{layer}_{tag}. */
function splitPattern(base: string, byLayer: boolean, byTag: boolean): string {
  let p = base;
  if (byLayer && !hasToken(p, 'layer')) p += '_{layer}';
  if (byTag && !hasToken(p, 'tag')) p += '_{tag}';
  return p;
}

/** Shows only layer `l` (with the groups it is in, and its own layers when it is a group). Returns how to put them back. */
function solo(d: Doc, l: Layer | null): () => void {
  if (!l) return () => {};
  const was = d.layers.map((x) => x.visible);
  const inside = (x: Layer) => {
    for (let p: Layer | null = x.parent; p; p = p.parent) if (p === l) return true;
    return false;
  };
  const holds = (x: Layer) => {
    for (let p = l.parent; p; p = p.parent) if (p === x) return true;
    return false;
  };
  for (const x of d.layers) x.visible = x === l || holds(x) ? true : inside(x) ? x.visible : false;
  return () => d.layers.forEach((x, k) => (x.visible = was[k]));
}

/** True when frame `i` draws nothing (with the layers shown now). */
function emptyFrame(d: Doc, i: number): boolean {
  const c = d.renderFrame(i);
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  for (let k = 3; k < px.length; k += 4) if (px[k]) return false;
  return true;
}

/** Frame `i` as it looks, `scale` times larger, in a canvas of its own. */
function frameCanvas(d: Doc, i: number, scale: number): HTMLCanvasElement {
  const c = createCanvas(d.width * scale, d.height * scale, true);
  c.ctx.imageSmoothingEnabled = false;
  c.ctx.drawImage(d.renderFrame(i), 0, 0, c.canvas.width, c.canvas.height);
  return c.canvas;
}

/** Finds a layer by its name (letter case aside when only that differs); throws, listing the layers, when none has it. */
function findLayer(d: Doc, name: string): Layer {
  const l = d.layers.find((x) => x.name === name) ?? d.layers.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!l) throw new Error(`The file has no layer called "${name}". Its layers: ${[...d.layers].reverse().map((x) => x.name).join(', ') || 'none'}.`);
  return l;
}

/** Finds a tag by its name, like findLayer. */
function findTag(d: Doc, name: string): Tag {
  const t = d.tags.find((x) => x.name === name) ?? d.tags.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!t) throw new Error(`The file has no tag called "${name}". ${d.tags.length ? `Its tags: ${d.tags.map((x) => x.name).join(', ')}.` : 'It has no tags.'}`);
  return t;
}

const tagFrames = (d: Doc, t: Tag) => range(Math.max(0, Math.min(t.from, t.to)), Math.min(d.frames.length - 1, Math.max(t.from, t.to)));

/**
 * The outputs of a split: each layer (top first; visible pixel layers, never reference layers) and/or each tag (all
 * frames when the document has none), limited to --layer and --tag.
 */
function partsOf(d: Doc, job: BatchJob, byLayer: boolean, byTag: boolean): Part[] {
  const onlyTag = job.tag ? findTag(d, job.tag) : null;
  const onlyLayer = job.layer ? findLayer(d, job.layer) : null;
  const layers: (Layer | null)[] = onlyLayer ? [onlyLayer] : byLayer ? [...d.layers].reverse().filter((l) => isRaster(l) && l.visible && !l.reference) : [null];
  const tags: (Tag | null)[] = onlyTag ? [onlyTag] : byTag && d.tags.length ? d.tags : [null];
  return layers.flatMap((layer) => tags.map((tag) => ({ layer, tag, frames: tag ? tagFrames(d, tag) : range(0, d.frames.length - 1) })));
}

/** What a part's tokens stand for. */
function values(d: Doc, p: Part, frame: number | null): PatternValues {
  const group = p.tag?.group ? d.tagGroups.find((g) => g.id === p.tag!.group)?.name ?? '' : '';
  return { name: stripExt(d.name) || 'sprite', layer: p.layer?.name ?? '', group, tag: p.tag?.name ?? '', slice: '', frame };
}

/** Gives each file a name of its own: one that came out the same as an earlier one gets -2, -3… */
function namer() {
  const used = new Set<string>();
  return (name: string, ext: string) => {
    let n = `${name}.${ext}`;
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${name}-${k}.${ext}`;
    used.add(n.toLowerCase());
    return n;
  };
}

/** Writes a file the command line named (approved by the main process) and prints its path. */
async function write(path: string, data: Uint8Array) {
  await platform.writeTo({ path, name: cutPath(path).base }, data);
  batch.print(`Wrote ${path}`);
}

const SHEET_LAYOUTS: Record<BatchJob['sheetType'], SheetLayout> = { horizontal: 'horizontal', vertical: 'vertical', rows: 'grid', columns: 'grid', packed: 'packed' };

/** --sheet (and --data): a sprite sheet per part. */
async function writeSheets(d: Doc, job: BatchJob, sheet: string) {
  const out = cutPath(sheet);
  const data = job.data ? cutPath(job.data) : null;
  const byLayer = job.splitLayers || hasToken(out.base, 'layer');
  const byTag = job.splitTags || hasToken(out.base, 'tag');
  const sheetName = namer();
  const dataName = namer();
  for (const p of partsOf(d, job, byLayer, byTag)) {
    const back = solo(d, p.layer);
    try {
      const frames = job.ignoreEmpty ? p.frames.filter((i) => !emptyFrame(d, i)) : p.frames;
      if (!frames.length) continue;
      const file = out.dir + sheetName(fillPattern(splitPattern(out.base, byLayer, byTag), values(d, p, null)), 'png');
      const json = data ? data.dir + dataName(fillPattern(splitPattern(data.base, byLayer, byTag), values(d, p, null)), 'json') : null;
      const written = await batchSpriteSheet(d, { layout: SHEET_LAYOUTS[job.sheetType], byColumns: job.sheetType === 'columns', scale: job.scale, ignoreEmpty: false, indices: frames, file, data: json });
      for (const f of written) batch.print(`Wrote ${f}`);
    } finally {
      back();
    }
  }
}

/** --save-as: the document in its own format (mgn, aseprite, psd), or its frames as pictures, animations or SVGs. */
async function saveAs(d: Doc, job: BatchJob, target: string) {
  const out = cutPath(target);
  const ext = out.ext;
  if (ext === 'mgn' || ext === 'aseprite' || ext === 'psd') {
    const path = out.dir + fillPattern(out.base, values(d, { layer: null, tag: null, frames: [] }, null)) + `.${ext}`;
    let bytes: Uint8Array;
    if (ext === 'psd') bytes = exportPSD(d).bytes;
    else if (ext === 'aseprite') bytes = exportAseprite(d, { palette: d.palette ?? currentSwatches(), grid: { w: settings.tileW, h: settings.tileH } }).bytes;
    else bytes = await saveMGN(d, (await platform.appInfo()).version);
    await write(path, bytes);
    return;
  }
  const byLayer = job.splitLayers || hasToken(out.base, 'layer');
  const byTag = job.splitTags || hasToken(out.base, 'tag');
  const pattern = splitPattern(out.base, byLayer, byTag);
  const name = namer();
  for (const p of partsOf(d, job, byLayer, byTag)) {
    const back = solo(d, p.layer);
    try {
      const frames = job.ignoreEmpty ? p.frames.filter((i) => !emptyFrame(d, i)) : p.frames;
      if (!frames.length) continue;
      if (ext === 'gif' || ext === 'apng') {
        const file = out.dir + name(fillPattern(pattern, values(d, p, null)), ext);
        for (const f of await batchAnimation(d, { format: ext, scale: job.scale, indices: frames, tag: p.tag, file })) batch.print(`Wrote ${f}`);
        continue;
      }
      // a picture per frame: {frame} counts from 0 through the part, and is added when the part has more than one
      const perFrame = hasToken(pattern, 'frame') || p.frames.length < 2 ? pattern : `${pattern}_{frame}`;
      for (const i of frames) {
        const file = out.dir + name(fillPattern(perFrame, values(d, p, p.frames.indexOf(i))), ext);
        let bytes: Uint8Array;
        if (ext === 'svg') bytes = new TextEncoder().encode(frameSvg(d, i, { scale: job.scale, perLayer: false }));
        else {
          const c = frameCanvas(d, i, job.scale);
          if (ext === 'qoi') bytes = encodeQOI(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height));
          else bytes = await encodePNG(c);
        }
        await write(file, bytes);
      }
    } finally {
      back();
    }
  }
}

/** Runs a batch job: returns the exit code, 0 when everything was written. Errors are printed on stderr. */
export async function runBatch(job: BatchJob): Promise<number> {
  let lastError = '';
  hearToasts((message, kind) => {
    if (kind === 'error') lastError = message;
  });
  try {
    const d = await openFile(await platform.readFile(job.input));
    if (!d) throw new Error(lastError || `Could not open ${job.input}`);
    if (job.listTags) for (const t of d.tags) batch.print(t.name);
    if (job.listLayers) for (const l of [...d.layers].reverse()) batch.print(l.name);
    if (job.sheet) await writeSheets(d, job, job.sheet);
    if (job.saveAs) await saveAs(d, job, job.saveAs);
    return 0;
  } catch (err) {
    batch.print(`Maginetic: ${(err as Error).message || String(err)}`, true);
    return 1;
  } finally {
    hearToasts(null);
  }
}
