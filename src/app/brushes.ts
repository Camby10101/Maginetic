// The brush library and the custom brush the brush, pencil, spray and eraser paint with. Brush sets are kept in
// IndexedDB (io/brushstore.ts); 0.6.0 kept its brushes in the settings, and they move into "My Brushes" on the first
// run. Library changes are settings, not document edits: they are kept straight away and are not undone.
import { brushFrame, brushPaint, cleanName, DEFAULT_STROKE, setBytes, uniqueName, validStroke, type BrushSet, type LibBrush, type StrokeSettings } from '../core/brushlib';
import { cropPixels, decodeBrush, MAX_BRUSH_SIDE, opaqueBounds, type BrushPixels } from '../core/brushes';
import { toHex, type RGB } from '../core/color';
import { uid } from '../core/events';
import { layerPixelsDocSpace } from '../core/floodfill';
import { intersect } from '../core/geom';
import { isRaster } from '../core/layer';
import { composeOrient, FLIP_H, FLIP_V, TURN_CW } from '../core/symmetry';
import { brushStore } from '../io/brushstore';
import { confirmDialog } from '../ui/dialog';
import { toast } from '../ui/feedback';
import type { App } from './app';
import { runCommand } from './commands';
import { currentRampLookup } from './ramps';
import { saveSettings, settings } from './settings';
import { STARTER_VERSION, starterSets } from './starterbrushes';

/** Tools that paint with the custom brush. */
export const BRUSH_TOOLS = ['brush', 'pencil', 'spray', 'eraser'];

/** The set Define Brush from Selection adds to (and 0.6.0's brushes moved into). */
export const MY_BRUSHES = 'my-brushes';

/** The whole library stays under this many bytes of pixels. */
const LIBRARY_LIMIT = 256 * 1024 * 1024;

let sets: BrushSet[] = [];
let loaded = false;
let appRef: App | null = null;
let whenLoaded: Promise<void> = Promise.resolve();

/** Every set, in library order. */
export const brushSets = (): readonly BrushSet[] => sets;

/** The library has been read from storage (until then the tools paint with their own tips). */
export const brushLibraryLoaded = () => loaded;

/** Resolves once the library has been read. */
export const brushLibraryReady = () => whenLoaded;

/** The settings' brush fields, repaired in place if an older or damaged file left them out. */
function state() {
  const b = settings.brush as Partial<typeof settings.brush> | undefined;
  if (!b || typeof b !== 'object') settings.brush = { id: '', orient: 0 };
  else {
    if (typeof b.id !== 'string') b.id = '';
    if (!Number.isInteger(b.orient) || b.orient! < 0 || b.orient! > 7) b.orient = 0;
  }
  return settings.brush;
}

/** A brush and the set it is in. */
export function findBrush(id: string): { set: BrushSet; brush: LibBrush; index: number } | null {
  if (!id) return null;
  for (const set of sets) {
    const index = set.brushes.findIndex((b) => b.id === id);
    if (index >= 0) return { set, brush: set.brushes[index], index };
  }
  return null;
}

export const findSet = (id: string) => sets.find((s) => s.id === id) ?? null;

/** The custom brush being painted with (its first frame's pixels), or null for the tools' own tips. */
export function activeBrush(): { brush: LibBrush; set: BrushSet; index: number; pixels: BrushPixels } | null {
  const f = findBrush(state().id);
  return f ? { ...f, pixels: brushFrame(f.brush, 0) } : null;
}

/** The set of the brush being painted with. */
export const activeSet = () => findBrush(state().id)?.set ?? null;

/** A brush's pixels (frame k), for thumbnails. */
export const brushPixels = (b: LibBrush, k = 0): BrushPixels => brushFrame(b, k);

/** How the custom brush is turned and flipped (an index into ORIENTS). */
export const brushOrient = () => state().orient;

export const hasCustomBrush = () => !!activeBrush();

/** The pixels a brush paints with in its set's colour mode (`flat` for masks and the eraser: the shape alone, in black). */
export function paintPixels(p: BrushPixels, set: BrushSet, fg: RGB, flat: boolean): BrushPixels {
  return flat ? brushPaint(p, 'tint', { r: 0, g: 0, b: 0 }) : brushPaint(p, set.color, fg, set.color === 'ramp' ? currentRampLookup() : null);
}

/**
 * What a stamp painted in a set's colour mode depends on besides the brush: nothing for its own colours, the
 * foreground colour for a tint, and for a ramp that and the ramp it is in (the stamps are cached by it).
 */
export function paintKey(set: BrushSet, fg: RGB): string {
  if (set.color === 'own') return 'own';
  if (set.color !== 'ramp') return `${set.color}:${toHex(fg)}`;
  const ramps = currentRampLookup();
  const hit = ramps.find(fg);
  return `ramp:${toHex(fg)}:${hit ? ramps.ramps[hit.ramp].map(toHex).join('') : 'free'}`;
}

/** The brush, pencil, spray and eraser options show the brush, and its outline follows the pointer: tell them. */
function changed() {
  saveSettings();
  const app = appRef;
  if (!app) return;
  app.events.emit('brushes', undefined);
  app.events.emit('tool', undefined);
  app.view?.requestOverlay();
}

function storeFailed(err: unknown) {
  console.error(err);
  toast('The brush library could not be saved. Your latest brush changes may be lost when Maginetic closes.', 'error', 5000);
}

const pending = new Map<string, ReturnType<typeof setTimeout>>();

/** Keeps a set (in the background: the library in memory is already up to date). */
function save(set: BrushSet) {
  clearTimeout(pending.get(set.id));
  pending.delete(set.id);
  void brushStore.put(set).catch(storeFailed);
}

/** Keeps a set a moment later: a control being dragged changes it many times over. */
function saveSoon(set: BrushSet) {
  clearTimeout(pending.get(set.id));
  pending.set(
    set.id,
    setTimeout(() => save(set), 300),
  );
}

const sortSets = () => sets.sort((a, b) => a.order - b.order);

/**
 * Reads the library at start. On the first run it moves 0.6.0's brushes out of the settings into "My Brushes",
 * and puts in the starter sets (and later, starter sets that came with a newer version).
 */
export function loadBrushLibrary(app: App): Promise<void> {
  appRef = app;
  whenLoaded = (async () => {
    let list: BrushSet[];
    try {
      list = await brushStore.all();
    } catch (err) {
      console.error(err);
      toast('The brush library could not be opened. Custom brushes are not available this time.', 'error', 5000);
      return;
    }
    sets = list;
    sortSets();
    await migrateSettingsBrushes();
    await addStarterSets(false);
  })().finally(() => {
    loaded = true;
    changed();
  });
  return whenLoaded;
}

/** The custom brushes of 0.6.0, kept in the settings, move into "My Brushes" (keeping their ids, so the active one stays active). */
async function migrateSettingsBrushes() {
  const legacy = Array.isArray(settings.brushes) ? settings.brushes : [];
  if (!legacy.length) return;
  const mine = mySet();
  for (const b of legacy) {
    const px = decodeBrush(b);
    if (!px || findBrush(b.id)) continue;
    mine.brushes.push({ id: b.id, name: cleanName(b.name, 'Brush'), w: px.width, h: px.height, frames: [px.data] });
  }
  try {
    await brushStore.put(mine);
  } catch (err) {
    // keep them in the settings until they are safely stored
    console.error(err);
    return;
  }
  settings.brushes = [];
  saveSettings();
}

/** "My Brushes", made (first in the library) when it isn't there. */
function mySet(): BrushSet {
  let s = findSet(MY_BRUSHES);
  if (!s) {
    s = { id: MY_BRUSHES, name: 'My Brushes', pick: 'one', color: 'own', stroke: { ...DEFAULT_STROKE }, brushes: [], order: Math.min(0, ...sets.map((x) => x.order)) - 1 };
    sets.push(s);
    sortSets();
  }
  return s;
}

/**
 * Puts in the starter sets that aren't in the library: on the first run (and for sets added in later versions),
 * or all missing ones when `all` (Restore Starter Brushes). Returns how many were added.
 */
async function addStarterSets(all: boolean): Promise<number> {
  let have = 0;
  try {
    have = (await brushStore.meta<number>('starter')) ?? 0;
  } catch {
    /* read as never added */
  }
  if (!all && have >= STARTER_VERSION) return 0;
  const present = new Set(sets.map((s) => s.starter).filter(Boolean));
  let order = Math.max(0, ...sets.map((s) => s.order)) + 1;
  let n = 0;
  for (const s of starterSets()) {
    // a set the user deleted stays deleted, unless asked for again
    if (present.has(s.starter) || (!all && (s.since ?? 1) <= have)) continue;
    const set: BrushSet = {
      ...s.set,
      id: uid('set'),
      name: uniqueName(s.set.name, sets.map((x) => x.name)),
      brushes: s.set.brushes.map((b) => ({ ...b, id: uid('brush') })),
      order: order++,
    };
    sets.push(set);
    save(set);
    n++;
  }
  sortSets();
  void brushStore.setMeta('starter', STARTER_VERSION).catch(() => {});
  return n;
}

/** Restore Starter Brushes (Brushes panel menu): puts back the starter sets that were deleted. */
export async function restoreStarterBrushes() {
  await whenLoaded;
  const n = await addStarterSets(true);
  changed();
  toast(n ? `Restored ${n} starter brush set${n === 1 ? '' : 's'}.` : 'All the starter brush sets are in the library.');
}

// ---------- the active brush ----------

/** The set the Brushes panel shows (chosen there, or the active brush's). */
let shown = '';

/** The set on show in the Brushes panel: the one chosen there, else the active brush's, else the first. */
export function shownSet(): BrushSet | null {
  return findSet(shown) ?? activeSet() ?? sets[0] ?? null;
}

/** Shows a set in the Brushes panel. */
export function showSet(id: string) {
  if (shown === id) return;
  shown = id;
  appRef?.events.emit('brushes', undefined);
}

/** Paints with a brush of the library, or ('') with the tools' own tips again. */
export function selectBrush(_app: App, id: string) {
  const s = state();
  if (s.id === id) return;
  settings.brush = { id, orient: 0 };
  const f = findBrush(id);
  if (f) shown = f.set.id;
  changed();
}

/** Paints with a brush of the library straight away: picks it, and a tool that paints with it if this one doesn't. */
export function paintWith(app: App, id: string) {
  const f = findBrush(id);
  if (!f) return;
  shown = f.set.id;
  if (state().id !== id) settings.brush = { id, orient: 0 };
  if (!BRUSH_TOOLS.includes(app.tool.id)) app.setTool(app.groupTool.brush ?? 'brush');
  changed();
}

/** Flips or turns the custom brush. */
export function orientBrush(app: App, how: 'h' | 'v' | 'turn') {
  const s = state();
  const b = activeBrush();
  if (!b) return;
  s.orient = composeOrient(how === 'h' ? FLIP_H : how === 'v' ? FLIP_V : TURN_CW, s.orient);
  changed();
  app.status(how === 'h' ? `${b.brush.name} flipped horizontally.` : how === 'v' ? `${b.brush.name} flipped vertically.` : `${b.brush.name} turned 90° clockwise.`);
}

// ---------- library edits ----------

/** Checks a library change would stay within the limit (with a message if not). */
function roomFor(bytes: number): boolean {
  const used = sets.reduce((n, s) => n + setBytes(s), 0);
  if (used + bytes <= LIBRARY_LIMIT) return true;
  toast('There is no room for more brushes. Delete some brushes or sets in the Brushes panel first.', 'error', 4000);
  return false;
}

/** Adds brushes to a set, or to a new set named `newSet`. Returns the set, or null when there was no room. */
export function addBrushes(target: { set: string } | { newSet: string; pick?: BrushSet['pick']; color?: BrushSet['color']; stroke?: Partial<StrokeSettings> }, brushes: Omit<LibBrush, 'id'>[]): BrushSet | null {
  const bytes = brushes.reduce((n, b) => n + b.frames.length * b.w * b.h * 4, 0);
  if (!roomFor(bytes)) return null;
  let set: BrushSet | null;
  if ('set' in target) set = target.set === MY_BRUSHES ? mySet() : findSet(target.set);
  else {
    set = {
      id: uid('set'),
      name: uniqueName(target.newSet, sets.map((s) => s.name)),
      pick: target.pick ?? 'one',
      color: target.color ?? 'own',
      stroke: { ...DEFAULT_STROKE, ...target.stroke },
      brushes: [],
      order: Math.max(0, ...sets.map((s) => s.order)) + 1,
    };
    sets.push(set);
    sortSets();
  }
  if (!set) return null;
  const names = set.brushes.map((b) => b.name);
  for (const b of brushes) {
    const name = uniqueName(b.name, names);
    names.push(name);
    set.brushes.push({ ...b, id: uid('brush'), name });
  }
  save(set);
  changed();
  return set;
}

/** Makes a new empty set. */
export function newBrushSet(name = 'New Set'): BrushSet | null {
  return addBrushes({ newSet: name }, []);
}

/**
 * Changes a set's name, pick mode, colour mode or stroke settings. `quiet` (a number being dragged in the options
 * bar) only tells the Brushes panel, leaving the options bar as it is.
 */
export function updateBrushSet(id: string, patch: Partial<Pick<BrushSet, 'name' | 'pick' | 'color'>> & { stroke?: Partial<StrokeSettings> }, quiet = false) {
  const set = findSet(id);
  if (!set) return;
  if (patch.name !== undefined) set.name = uniqueName(patch.name, sets.filter((s) => s !== set).map((s) => s.name));
  if (patch.pick) set.pick = patch.pick;
  if (patch.color) set.color = patch.color;
  if (patch.stroke) set.stroke = validStroke({ ...set.stroke, ...patch.stroke });
  if (quiet) {
    saveSoon(set);
    appRef?.events.emit('brushes', undefined);
    appRef?.view?.requestOverlay();
    return;
  }
  save(set);
  changed();
}

/** Renames a brush. */
export function renameBrush(id: string, name: string) {
  const f = findBrush(id);
  if (!f) return;
  f.brush.name = uniqueName(name, f.set.brushes.filter((b) => b !== f.brush).map((b) => b.name));
  save(f.set);
  changed();
}

/** Moves a brush into another set (at its end). */
export function moveBrush(id: string, toSet: string) {
  const f = findBrush(id);
  const to = findSet(toSet);
  if (!f || !to || to === f.set) return;
  f.set.brushes.splice(f.index, 1);
  f.brush.name = uniqueName(f.brush.name, to.brushes.map((b) => b.name));
  to.brushes.push(f.brush);
  save(f.set);
  save(to);
  changed();
}

/** Moves a set up or down the library. */
export function moveBrushSet(id: string, dir: -1 | 1) {
  const i = sets.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sets.length) return;
  [sets[i].order, sets[j].order] = [sets[j].order, sets[i].order];
  if (sets[i].order === sets[j].order) sets[j].order += dir;
  save(sets[i]);
  save(sets[j]);
  sortSets();
  changed();
}

/** Deletes a brush after asking. */
export async function deleteBrush(_app: App, id: string) {
  const f = findBrush(id);
  if (!f) return;
  const r = await confirmDialog({ title: 'Delete Brush', message: `Delete "${f.brush.name}"? This can't be undone.`, ok: 'Delete', danger: true, icon: 'trash' });
  if (r !== 'ok') return;
  const i = f.set.brushes.indexOf(f.brush);
  if (i >= 0) f.set.brushes.splice(i, 1);
  if (state().id === id) settings.brush = { id: '', orient: 0 };
  save(f.set);
  changed();
}

/** Deletes a set and its brushes after asking. */
export async function deleteBrushSet(id: string) {
  const set = findSet(id);
  if (!set) return;
  const n = set.brushes.length;
  const r = await confirmDialog({
    title: 'Delete Brush Set',
    message: `Delete the set "${set.name}"${n ? ` and its ${n} brush${n === 1 ? '' : 'es'}` : ''}? This can't be undone.${set.starter ? ' Restore Starter Brushes, in the Brushes panel menu, brings starter sets back.' : ''}`,
    ok: 'Delete',
    danger: true,
    icon: 'trash',
  });
  if (r !== 'ok') return;
  sets = sets.filter((s) => s !== set);
  if (set.brushes.some((b) => b.id === state().id)) settings.brush = { id: '', orient: 0 };
  void brushStore.remove(set.id).catch(storeFailed);
  changed();
}

/**
 * Edit › Define Brush from Selection: the selected pixels of the active layer, trimmed to what shows, become a
 * brush in "My Brushes" that the brush, pencil, spray and eraser paint with straight away.
 */
export async function defineBrush(app: App) {
  const d = app.doc;
  if (!d) return;
  app.finishTool();
  const sel = d.selection;
  const area = sel.bounds ? intersect(sel.bounds, d.rect) : null;
  if (!area) {
    toast('Select the pixels to make the brush from first.');
    return;
  }
  const l = d.active;
  if (!isRaster(l)) {
    toast('Choose a pixel layer to make the brush from.');
    return;
  }
  const img = layerPixelsDocSpace(l.canvas, l.x - area.x, l.y - area.y, area.w, area.h);
  const mask = sel.ctx.getImageData(area.x, area.y, area.w, area.h).data;
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = Math.round((img.data[i] * mask[i]) / 255);
  const px: BrushPixels = { width: img.width, height: img.height, data: img.data };
  const r = opaqueBounds(px);
  if (!r) {
    toast('The selection is empty on this layer. Select some pixels first.');
    return;
  }
  if (r.w > MAX_BRUSH_SIDE || r.h > MAX_BRUSH_SIDE) {
    toast(`Brushes can be up to ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} pixels. Select a smaller area.`);
    return;
  }
  await whenLoaded;
  const mine = mySet();
  let n = mine.brushes.length + 1;
  while (mine.brushes.some((b) => b.name === `Brush ${n}`)) n++;
  const cut = cropPixels(px, r);
  const set = addBrushes({ set: MY_BRUSHES }, [{ name: `Brush ${n}`, w: r.w, h: r.h, frames: [cut.data] }]);
  if (!set) return;
  const brush = set.brushes[set.brushes.length - 1];
  settings.brush = { id: brush.id, orient: 0 };
  // the brush is for painting: drop the selection (Reselect brings it back) so strokes aren't clipped to it
  void runCommand('select.deselect');
  if (!BRUSH_TOOLS.includes(app.tool.id)) app.setTool(app.groupTool.brush ?? 'brush');
  changed();
  toast(`Made ${brush.name} (${r.w} × ${r.h}). The brush, pencil, spray and eraser now paint with it.`);
}
