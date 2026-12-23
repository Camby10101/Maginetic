// Bringing brushes into the library and taking sets out of it. Import Brushes reads pictures (cut whole, into each
// shape or into grid cells; an animation becomes an animated brush), several at once (files named with a "~" or in
// folders of their own make random sets, the Pixelorama way) and brush set zips (as they were exported). Export
// Brush Set writes a set as a zip. The Define commands make brushes of the open document: from the selection across
// the animation frames (one animated brush), from a grid, or from a tilemap layer's tiles.
import { groupOf, isEmpty, MAX_IMPORT_BRUSHES, unionBounds, type ImportPlan, type PictureSource, type PlannedBrush } from '../core/brushcut';
import { MAX_BRUSH_FRAMES, type BrushSet, type LibBrush } from '../core/brushlib';
import { cropPixels, MAX_BRUSH_SIDE, type BrushPixels } from '../core/brushes';
import type { Doc } from '../core/doc';
import { layerPixelsDocSpace } from '../core/floodfill';
import { intersect, type Rect } from '../core/geom';
import { isRaster } from '../core/layer';
import { renderTile } from '../core/tilemap';
import { importAnimation } from '../io/animimport';
import { decodePNGPixels } from '../io/apng';
import { importAseprite } from '../io/asedoc';
import { packBrushSet, readBrushZip, type ZipSet } from '../io/brushzip';
import { decodeImage, decodeQOIToCanvas, importPSD, loadMGN, sniff } from '../io/formats';
import { extOf, platform, stripExt, type FileFilter } from '../platform';
import { brushImportDialog, chooseBrushSet } from '../ui/dialogs/brushes';
import { toast } from '../ui/feedback';
import type { App } from './app';
import { addBrushes, brushLibraryReady, brushSets, findSet, MY_BRUSHES, paintWith, shownSet } from './brushes';
import { runCommand } from './commands';

const PICTURE_EXT = ['png', 'apng', 'gif', 'webp', 'bmp', 'jpg', 'jpeg', 'qoi', 'aseprite', 'ase', 'psd', 'mgn'];

/** What Import Brushes offers: brush set zips and pictures. */
export const BRUSH_FILTERS: FileFilter[] = [
  { name: 'Brushes and pictures', extensions: ['zip', ...PICTURE_EXT] },
  { name: 'Brush sets', extensions: ['zip'] },
  { name: 'Pictures', extensions: PICTURE_EXT },
];

/** A picture bigger than this (in pixels) is not cut into brushes: it would only make hundreds of them. */
const MAX_PICTURE = 4096 * 4096;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function canvasPixels(c: HTMLCanvasElement): BrushPixels {
  const img = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  return { width: img.width, height: img.height, data: img.data };
}

function tooBig(w: number, h: number, name: string) {
  if (w * h > MAX_PICTURE) throw new Error(`"${name}" is ${w} × ${h}: too big to cut into brushes.`);
}

/** A document's frames as pictures (the first 64: an animated brush has no more). */
function docFrames(d: Doc, name: string): BrushPixels[] {
  tooBig(d.width, d.height, name);
  const out: BrushPixels[] = [];
  for (let i = 0; i < Math.min(d.frames.length, MAX_BRUSH_FRAMES); i++) out.push(canvasPixels(d.renderFrame(i)));
  return out;
}

/**
 * The frames of a picture file: one for a still image, one per frame for an animated GIF or PNG, or an Aseprite,
 * Maginetic or Photoshop file (each frame flattened). Plain PNGs are read exactly, soft edges and all. Throws
 * when the file can't be read.
 */
export async function pictureFrames(name: string, data: Uint8Array): Promise<BrushPixels[]> {
  const exact = decodePNGPixels(data);
  if (exact) {
    tooBig(exact.width, exact.height, name);
    return [exact];
  }
  const kind = sniff(data, extOf(name));
  if (kind === 'mgn') return docFrames(await loadMGN(data, name), name);
  if (kind === 'psd') return docFrames(importPSD(data, name).doc, name);
  if (kind === 'aseprite') return docFrames(importAseprite(data, name).doc, name);
  if (kind === 'qoi') return [canvasPixels(decodeQOIToCanvas(data).canvas)];
  const anim = await importAnimation(data, name);
  if (anim) return docFrames(anim.doc, name);
  const c = await decodeImage(data);
  tooBig(c.width, c.height, name);
  return [canvasPixels(c)];
}

/** Any picture in a zip that isn't a plain PNG, read by the browser. */
async function decodeAny(png: Uint8Array): Promise<BrushPixels | null> {
  try {
    return canvasPixels(await decodeImage(png));
  } catch {
    return null;
  }
}

const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);

interface BrushFile {
  name: string;
  data: Uint8Array;
  /** The folder inside the imported folder it was in. */
  folder?: string | null;
}

/** Reads files picked to import: zips with a set.json come back as sets, and pictures (loose or zipped) as sources. */
async function readBrushFiles(files: BrushFile[]): Promise<{ sets: ZipSet[]; sources: PictureSource[]; failed: string[]; skipped: number }> {
  const sets: ZipSet[] = [];
  const pictures: BrushFile[] = [];
  const failed: string[] = [];
  let skipped = 0;
  for (const f of files) {
    if (!isZip(f.data)) {
      pictures.push(f);
      continue;
    }
    try {
      const z = await readBrushZip(f.data, decodeAny);
      skipped += z.skipped;
      if (z.set) sets.push(z.set);
      else if (!z.pictures.length) failed.push(f.name);
      for (const p of z.pictures) pictures.push(p);
    } catch {
      failed.push(f.name);
    }
  }
  const sources: PictureSource[] = [];
  for (const p of pictures) {
    try {
      sources.push({ name: p.name, group: groupOf(p.name, p.folder ?? undefined), frames: await pictureFrames(p.name, p.data) });
    } catch (err) {
      failed.push(p.name);
      console.warn(err);
    }
  }
  return { sets, sources, failed, skipped };
}

const libBrush = (b: PlannedBrush): Omit<LibBrush, 'id'> => ({ name: b.name, w: b.frames[0].width, h: b.frames[0].height, frames: b.frames.map((f) => f.data) });

/** A random set's spacing to start with: stamps side by side, a little overlapped, rather than piled up at every pixel. */
const randomSpacing = (list: PlannedBrush[]) => Math.max(1, Math.round(Math.max(...list.map((b) => b.frames[0].width)) * 0.75));

/** What a plan's notes say: pictures split, shapes left out, pictures with nothing in them. */
function planNotes(plan: ImportPlan): string[] {
  const out: string[] = [];
  if (plan.split.length) out.push(`${plan.split.length === 1 ? `"${plan.split[0]}" was` : `${plural(plan.split.length, 'picture')} were`} bigger than ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE}, so cut into cells.`);
  if (plan.tooBig) out.push(`${plural(plan.tooBig, 'piece')} bigger than ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} ${plan.tooBig === 1 ? 'was' : 'were'} left out.`);
  if (plan.empty.length) out.push(`Nothing shows in ${plan.empty.length === 1 ? `"${plan.empty[0]}"` : plural(plan.empty.length, 'picture')}.`);
  if (plan.cutOff) out.push(`${plural(plan.cutOff, 'brush or frame', 'brushes or frames')} past the limit (${MAX_IMPORT_BRUSHES} brushes, ${MAX_BRUSH_FRAMES} frames each) ${plan.cutOff === 1 ? 'was' : 'were'} left out.`);
  return out;
}

/** Adds a plan's brushes: the dialog's set gets the loose ones, and each random group a set of its own. */
function addPlan(plan: ImportPlan, target: { set: string } | { newSet: string }): { sets: BrushSet[]; first: string | null; count: number } {
  const sets: BrushSet[] = [];
  let first: string | null = null;
  let count = 0;
  for (const g of plan.groups) {
    const brushes = g.brushes.map(libBrush);
    const set = g.group === null ? addBrushes(target, brushes) : addBrushes({ newSet: g.group, pick: 'random', stroke: { spacing: randomSpacing(g.brushes) } }, brushes);
    if (!set) break;
    first ??= set.brushes[set.brushes.length - brushes.length]?.id ?? null;
    count += brushes.length;
    if (!sets.includes(set)) sets.push(set);
  }
  return { sets, first, count };
}

/** The message after an import: what came in, where, and anything left out. */
function report(count: number, sets: BrushSet[], notes: string[]) {
  const names = sets.map((s) => `"${s.name}"`);
  const where = names.length === 1 ? `the set ${names[0]}` : `${names.length} sets: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`;
  const head = count ? `Imported ${plural(count, 'brush', 'brushes')} into ${where}.` : 'No brushes were imported.';
  toast([head, ...notes].join(' '), count ? 'info' : 'error', notes.length ? 8000 : 4000);
}

/**
 * Imports files: brush set zips come in as they were; pictures go through the Import Brushes dialog (how to cut
 * them, and which set they go to), titled as the command that opened it. `name` names a new set for the loose pictures.
 */
export async function importBrushes(app: App, files: BrushFile[], name: string, notes: string[] = [], title = 'Import Brushes') {
  await brushLibraryReady();
  document.body.classList.add('busy');
  let read: Awaited<ReturnType<typeof readBrushFiles>>;
  try {
    read = await readBrushFiles(files);
  } finally {
    document.body.classList.remove('busy');
  }
  const out = [...notes];
  const sets: BrushSet[] = [];
  let first: string | null = null;
  let count = 0;
  for (const z of read.sets) {
    const set = addBrushes({ newSet: z.name, pick: z.pick, color: z.color, stroke: z.stroke }, z.brushes.map(libBrush));
    if (!set) break;
    sets.push(set);
    first ??= set.brushes[0]?.id ?? null;
    count += set.brushes.length;
  }
  if (read.sources.length) {
    const choice = await brushImportDialog({ title, sources: read.sources, name });
    if (choice) {
      const r = addPlan(choice.plan, choice.target);
      sets.push(...r.sets.filter((s) => !sets.includes(s)));
      first ??= r.first;
      count += r.count;
      out.push(...planNotes(choice.plan));
    } else if (!read.sets.length) return;
  }
  if (read.failed.length) out.push(`${read.failed.length === 1 ? `"${read.failed[0]}"` : plural(read.failed.length, 'file')} could not be read.`);
  if (read.skipped) out.push(`${plural(read.skipped, 'brush or picture', 'brushes or pictures')} in the zip could not be read.`);
  if (first) paintWith(app, first);
  report(count, sets, out);
}

/** Edit › Import Brushes…: pictures and brush set zips. */
export async function importBrushFiles(app: App) {
  app.finishTool();
  const files = await platform.openFiles({ multi: true, filters: BRUSH_FILTERS, title: 'Import Brushes' });
  if (!files.length) return;
  await importBrushes(app, files, files.length === 1 ? stripExt(files[0].name) : 'Imported Brushes');
}

/** Edit › Import Brush Folder…: the pictures in a folder; those in folders inside it make random sets. */
export async function importBrushFolder(app: App) {
  app.finishTool();
  let r: Awaited<ReturnType<typeof platform.openFolderImages>>;
  try {
    r = await platform.openFolderImages({ title: 'Import Brush Folder' });
  } catch (err) {
    toast((err as Error).message, 'error', 5000);
    return;
  }
  if (!r) return;
  if (!r.files.length) {
    toast(`There are no pictures in "${r.name}" or the folders in it.`);
    return;
  }
  await importBrushes(app, r.files, r.name, r.more ? [`Only the first ${plural(r.files.length, 'picture')} of the folder were read.`] : [], 'Import Brush Folder');
}

/** A file name for a set's zip. */
const zipName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Brushes'}.zip`;

/** Edit › Export Brush Set…: a set as a zip (set.json and a PNG per brush) that Import Brushes reads back. */
export async function exportBrushSet(app: App, id?: string) {
  app.finishTool();
  await brushLibraryReady();
  const sets = brushSets().filter((s) => s.brushes.length);
  if (!sets.length) {
    toast('There are no brushes to export yet. Make one with Edit › Define Brush from Selection, or import some.');
    return;
  }
  let set = id ? findSet(id) : null;
  if (!set) {
    const pick = await chooseBrushSet({ title: 'Export Brush Set', ok: 'Export…', value: shownSet()?.id ?? '', hint: 'Saves the set as a .zip: a set.json with its settings and a PNG for each brush. Import Brushes reads it back.' });
    set = pick ? findSet(pick) : null;
  }
  if (!set) return;
  if (!set.brushes.length) {
    toast(`The set "${set.name}" has no brushes to export.`);
    return;
  }
  const data = packBrushSet(set);
  const r = await platform.saveFile(data, { name: zipName(set.name), filters: [{ name: 'Brush set', extensions: ['zip'] }], dialog: true, title: 'Export Brush Set' });
  if (r) toast(`Exported "${set.name}" (${plural(set.brushes.length, 'brush', 'brushes')}) as ${r.name}.`);
}

// ---------- brushes from the open document ----------

/** The area to make brushes of: the selection (within the canvas), or the whole canvas. */
function sourceArea(d: Doc): Rect | null {
  return d.selection.bounds ? intersect(d.selection.bounds, d.rect) : d.rect;
}

/** The active layer's pixels in an area (on the frame loaded now), with the selection's edges applied. */
function areaPixels(d: Doc, area: Rect): BrushPixels | null {
  const l = d.active;
  if (!isRaster(l)) return null;
  const img = layerPixelsDocSpace(l.canvas, l.x - area.x, l.y - area.y, area.w, area.h);
  if (d.selection.active) {
    const mask = d.selection.ctx.getImageData(area.x, area.y, area.w, area.h).data;
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = Math.round((img.data[i] * mask[i]) / 255);
  }
  return { width: img.width, height: img.height, data: img.data };
}

/** The next free "Brush N" name in My Brushes. */
function nextBrushName(): string {
  const mine = findSet(MY_BRUSHES);
  let n = (mine?.brushes.length ?? 0) + 1;
  while (mine?.brushes.some((b) => b.name === `Brush ${n}`)) n++;
  return `Brush ${n}`;
}

/**
 * Edit › Define Brush from Frames: the selection (or the whole canvas) of the active layer on each frame of the
 * current tag (or every frame) becomes one animated brush, its frames trimmed together so they stay lined up.
 */
export async function defineBrushFromFrames(app: App) {
  const d = app.doc;
  if (!d) return;
  app.finishTool();
  const l = d.active;
  if (!isRaster(l) || l.isText) {
    toast('Choose a pixel layer to make the brush from.');
    return;
  }
  if (d.frames.length < 2) {
    toast('There is only one frame. Add frames in the timeline first, or use Define Brush from Selection.');
    return;
  }
  if (!l.animated) {
    toast(`"${l.name}" is the same on every frame. Choose a layer that changes from frame to frame.`);
    return;
  }
  const area = sourceArea(d);
  if (!area) return;
  const tag = d.tagAt();
  const from = tag ? tag.from : 0;
  const last = tag ? tag.to : d.frames.length - 1;
  const to = Math.min(last, from + MAX_BRUSH_FRAMES - 1);
  const frames: BrushPixels[] = [];
  for (let i = from; i <= to; i++) {
    const p = d.withFrame(i, () => areaPixels(d, area));
    if (p) frames.push(p);
  }
  const r = unionBounds(frames);
  if (!r) {
    toast(d.selection.bounds ? 'The selection is empty on every frame of this layer.' : 'This layer is empty on every frame.');
    return;
  }
  if (r.w > MAX_BRUSH_SIDE || r.h > MAX_BRUSH_SIDE) {
    toast(`Brushes can be up to ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} pixels. Select a smaller area.`);
    return;
  }
  await brushLibraryReady();
  const name = nextBrushName();
  const set = addBrushes({ set: MY_BRUSHES }, [{ name, w: r.w, h: r.h, frames: frames.map((f) => cropPixels(f, r).data) }]);
  if (!set) return;
  if (d.selection.bounds) void runCommand('select.deselect');
  paintWith(app, set.brushes[set.brushes.length - 1].id);
  const ofTag = tag ? ` of the tag "${tag.name}"` : '';
  const span =
    to < last ? `the first ${frames.length} frames${ofTag} (a brush holds up to ${MAX_BRUSH_FRAMES})` : tag ? `the ${frames.length} frames${ofTag}` : `all ${frames.length} frames`;
  toast(`Made "${name}" (${r.w} × ${r.h}) from ${span}. Its frames take turns along a stroke; set Frames to "Across frames" to stamp one on each animation frame.`, 'info', 7000);
}

/**
 * Edit › Define Brushes from Grid…: the selection (or the whole canvas) of the active layer cut into grid cells,
 * shapes or kept whole, through the Import Brushes dialog.
 */
export async function defineBrushesFromGrid(app: App) {
  const d = app.doc;
  if (!d) return;
  app.finishTool();
  const l = d.active;
  if (!isRaster(l) || l.isText) {
    toast('Choose a pixel layer to make the brushes from.');
    return;
  }
  const area = sourceArea(d);
  const p = area ? areaPixels(d, area) : null;
  if (!p || !unionBounds([p])) {
    toast(d.selection.bounds ? 'The selection is empty on this layer.' : 'This layer is empty.');
    return;
  }
  await brushLibraryReady();
  const tm = l.tilemap;
  const choice = await brushImportDialog({
    title: 'Define Brushes from Grid',
    sources: [{ name: l.name, group: null, frames: [p] }],
    name: l.name,
    cut: 'grid',
    cell: tm ? { w: tm.tileW, h: tm.tileH } : undefined,
    ok: 'Define',
  });
  if (!choice) return;
  const r = addPlan(choice.plan, choice.target);
  if (r.first) paintWith(app, r.first);
  report(r.count, r.sets, planNotes(choice.plan));
}

/** Edit › Define Brushes from Tiles: each tile of the active tilemap layer becomes a brush, in a set of its own. */
export async function defineBrushesFromTiles(app: App) {
  const d = app.doc;
  const l = d?.activeRaster;
  const tm = l?.tilemap;
  if (!d || !l || !tm) {
    toast('Choose a tilemap layer first: its tiles become the brushes.');
    return;
  }
  app.finishTool();
  if (!tm.tiles.length) {
    toast(`"${l.name}" has no tiles yet.`);
    return;
  }
  if (tm.tileW > MAX_BRUSH_SIDE || tm.tileH > MAX_BRUSH_SIDE) {
    toast(`Brushes can be up to ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} pixels; these tiles are bigger.`);
    return;
  }
  await brushLibraryReady();
  const brushes = tm.tiles
    .map((_, i) => ({ name: `Tile ${i + 1}`, w: tm.tileW, h: tm.tileH, frames: [renderTile(tm, i + 1)] }))
    .filter((b) => !isEmpty({ width: b.w, height: b.h, data: b.frames[0] }))
    .slice(0, MAX_IMPORT_BRUSHES);
  if (!brushes.length) {
    toast(`The tiles of "${l.name}" are all empty.`);
    return;
  }
  const set = addBrushes({ newSet: `${l.name} Tiles` }, brushes);
  if (!set) return;
  paintWith(app, set.brushes[0].id);
  toast(`Made the set "${set.name}" of ${plural(brushes.length, 'tile')}. Each stamps a whole tile.`);
}
