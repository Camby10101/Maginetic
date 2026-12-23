// Custom brushes: Edit › Define Brush from Selection, the saved brushes and the one the brush, pencil and
// eraser paint with, and turning and flipping it.
import { cropPixels, decodeBrush, encodeBrushPixels, MAX_BRUSH_SIDE, opaqueBounds, type BrushPixels, type SavedBrush } from '../core/brushes';
import { uid } from '../core/events';
import { layerPixelsDocSpace } from '../core/floodfill';
import { intersect } from '../core/geom';
import { isRaster } from '../core/layer';
import { composeOrient, FLIP_H, FLIP_V, TURN_CW } from '../core/symmetry';
import { confirmDialog } from '../ui/dialog';
import { toast } from '../ui/feedback';
import type { App } from './app';
import { runCommand } from './commands';
import { saveSettings, settings } from './settings';

/** Tools that paint with the custom brush. */
export const BRUSH_TOOLS = ['brush', 'pencil', 'eraser'];

/** All saved brushes together stay under this many characters, so the settings can always be saved. */
const STORE_LIMIT = 1_500_000;

/** The settings' brush fields, repaired in place if an older or damaged file left them out. */
function state() {
  if (!Array.isArray(settings.brushes)) settings.brushes = [];
  const b = settings.brush as Partial<typeof settings.brush> | undefined;
  if (!b || typeof b !== 'object') settings.brush = { id: '', orient: 0 };
  else {
    if (typeof b.id !== 'string') b.id = '';
    if (!Number.isInteger(b.orient) || b.orient! < 0 || b.orient! > 7) b.orient = 0;
  }
  return settings.brush;
}

const decoded = new Map<string, BrushPixels | null>();

/** The custom brush being painted with, or null for the tools' own tips. */
export function activeBrush(): { brush: SavedBrush; pixels: BrushPixels } | null {
  const id = state().id;
  if (!id) return null;
  const brush = settings.brushes.find((b) => b.id === id);
  if (!brush) return null;
  if (!decoded.has(id)) decoded.set(id, decodeBrush(brush));
  const pixels = decoded.get(id);
  return pixels ? { brush, pixels } : null;
}

/** The saved brush's pixels (for thumbnails). */
export function brushPixels(b: SavedBrush): BrushPixels | null {
  if (!decoded.has(b.id)) decoded.set(b.id, decodeBrush(b));
  return decoded.get(b.id) ?? null;
}

/** How the custom brush is turned and flipped (an index into ORIENTS). */
export const brushOrient = () => state().orient;

export const hasCustomBrush = () => !!activeBrush();

/** The brush, pencil and eraser options show the brush and its outline follows the pointer: tell them. */
function changed(app: App) {
  saveSettings();
  app.events.emit('tool', undefined);
  app.view.requestOverlay();
}

/** Paints with a saved brush, or ('') with the tools' own tips again. */
export function selectBrush(app: App, id: string) {
  const s = state();
  if (s.id === id) return;
  settings.brush = { id, orient: 0 };
  changed(app);
}

/** Flips or turns the custom brush. */
export function orientBrush(app: App, how: 'h' | 'v' | 'turn') {
  const s = state();
  const b = activeBrush();
  if (!b) return;
  s.orient = composeOrient(how === 'h' ? FLIP_H : how === 'v' ? FLIP_V : TURN_CW, s.orient);
  changed(app);
  app.status(how === 'h' ? `${b.brush.name} flipped horizontally.` : how === 'v' ? `${b.brush.name} flipped vertically.` : `${b.brush.name} turned 90° clockwise.`);
}

/** Deletes a saved brush after asking. */
export async function deleteBrush(app: App, id: string) {
  const b = settings.brushes.find((x) => x.id === id);
  if (!b) return;
  const r = await confirmDialog({ title: 'Delete Brush', message: `Delete "${b.name}"? This can't be undone.`, ok: 'Delete', danger: true, icon: 'trash' });
  if (r !== 'ok') return;
  settings.brushes = settings.brushes.filter((x) => x.id !== id);
  decoded.delete(id);
  if (state().id === id) settings.brush = { id: '', orient: 0 };
  changed(app);
}

/**
 * Edit › Define Brush from Selection: the selected pixels of the active layer, trimmed to what shows, become a
 * saved brush that the brush, pencil and eraser paint with straight away.
 */
export function defineBrush(app: App) {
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
  const data = encodeBrushPixels(cropPixels(px, r));
  state();
  const used = settings.brushes.reduce((n, b) => n + b.data.length, 0);
  if (used + data.length > STORE_LIMIT) {
    toast('There is no room for more brushes. Delete one in the brush list first.');
    return;
  }
  let n = settings.brushes.length + 1;
  while (settings.brushes.some((b) => b.name === `Brush ${n}`)) n++;
  const brush: SavedBrush = { id: uid('brush'), name: `Brush ${n}`, w: r.w, h: r.h, data };
  settings.brushes = [...settings.brushes, brush];
  settings.brush = { id: brush.id, orient: 0 };
  // the brush is for painting: drop the selection (Reselect brings it back) so strokes aren't clipped to it
  void runCommand('select.deselect');
  if (!BRUSH_TOOLS.includes(app.tool.id)) app.setTool(app.groupTool.brush ?? 'brush');
  changed(app);
  toast(`Made ${brush.name} (${r.w} × ${r.h}). The brush, pencil and eraser now paint with it.`);
}
