// Tilemap layer commands: Layer › New Tilemap Layer…, Convert to Tilemap / Convert to Normal Layer
// and the tile modes. The tiles themselves are kept in step with the pixels in core/tilesync.ts.
import { hasLinkedCels } from '../core/cellinks';
import type { Doc } from '../core/doc';
import { isRaster, RasterLayer } from '../core/layer';
import { OpError } from '../core/ops';
import { emptyTilemap, withMode, type TileMode } from '../core/tilemap';
import { setTilemap } from '../core/tilesync';
import { activeTilemap } from '../tools/tiles';
import { Dialog, row } from '../ui/dialog';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { NumberField } from '../ui/widgets';
import { app } from './app';
import { item, type Command } from './commands';
import { settings } from './settings';

/** The tile size new tilemaps get: the tile grid's when it is on (View › Tile Grid), else 16 × 16 px. */
export function defaultTileSize(): { w: number; h: number } {
  if (settings.tileGrid && settings.tileW > 0 && settings.tileH > 0) return { w: Math.min(1024, settings.tileW), h: Math.min(1024, settings.tileH) };
  return { w: 16, h: 16 };
}

/** Why the active layer can't become a tilemap layer, or null when it can. */
function convertWhy(d: Doc): string | null {
  const l = d.active;
  if (!l) return 'select a layer first.';
  if (!isRaster(l)) return l.kind === 'group' ? 'a group has no pixels of its own: pick a layer inside it.' : 'adjustment layers have no pixels to make tiles from.';
  if (l.kind === 'text') return "type layers can't be tilemaps: rasterize the type first (Layer › Rasterize Type).";
  if (l.tilemap) return 'this layer is a tilemap layer already.';
  if (hasLinkedCels(d, l)) return "this layer has linked cels, and tilemap cels can't be linked: unlink them first (Animation › Unlink Cel).";
  return null;
}

/** Why a tilemap command is greyed out, for the Command Palette (see whyOff in actions.ts). */
export function tilemapWhyOff(d: Doc, e: { label: string; path: string }): string | null {
  if (e.label === 'Convert to Tilemap') return convertWhy(d);
  if (e.label === 'Convert to Normal Layer' || /Tile Mode/.test(e.path)) return activeTilemap(d) ? null : 'select a tilemap layer first.';
  return null;
}

/** Finishes the current tool, then runs fn, showing OpError messages (as op in actions.ts). */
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

async function newTilemapLayer(d: Doc, showPanel: () => void) {
  const size = defaultTileSize();
  let w = size.w;
  let hh = size.h;
  const dlg = new Dialog<boolean>('New Tilemap Layer', { icon: 'tile', width: 320 });
  const fw = new NumberField({ min: 1, max: 1024, step: 1, value: w, width: 64, onChange: (v) => (w = v) });
  const fh = new NumberField({ min: 1, max: 1024, step: 1, value: hh, width: 64, onChange: (v) => (hh = v) });
  dlg.add(
    row('Tile width', fw.el, h('span', { class: 'unit' }, 'px')),
    row('Tile height', fh.el, h('span', { class: 'unit' }, 'px')),
    h('div', { class: 'form-hint' }, 'Draw on it as on any layer: cells that match share a tile. Its tiles show in the Tileset panel.'),
  );
  dlg.button('Cancel', false);
  dlg.button('Create', true, { primary: true });
  if (!(await dlg.open()) || app.doc !== d) return;
  const l = new RasterLayer(d.nextLayerName('Tilemap'), d.width, d.height);
  l.tilemap = emptyTilemap(Math.max(1, Math.round(w)), Math.max(1, Math.round(hh)));
  d.addLayer(l, undefined, 'New Tilemap Layer');
  showPanel();
}

function convertToTilemap(d: Doc, showPanel: () => void) {
  const why = convertWhy(d);
  const l = d.active;
  if (why || !isRaster(l)) throw new OpError(why ? why.charAt(0).toUpperCase() + why.slice(1) : 'Select a pixel layer first.');
  const { w, h: hh } = defaultTileSize();
  setTilemap(d, l, emptyTilemap(w, hh), 'Convert to Tilemap');
  const n = l.tilemap?.tiles.length ?? 0;
  const tiles = `${n} tile${n === 1 ? '' : 's'} of ${w} × ${hh} px`;
  toast(
    settings.tileGrid ? `"${l.name}" is a tilemap layer now, with ${tiles} (the tile grid's size).` : `"${l.name}" is a tilemap layer now, with ${tiles}. For another size, set View › Tile Grid Size first.`,
    'info',
    4200,
  );
  showPanel();
}

function convertToNormal(d: Doc) {
  const l = activeTilemap(d);
  if (!l) throw new OpError('Select a tilemap layer first.');
  setTilemap(d, l, null, 'Convert to Normal Layer');
}

function setMode(d: Doc, mode: TileMode) {
  const l = activeTilemap(d);
  const tm = l?.tilemap;
  if (!l || !tm) throw new OpError('Select a tilemap layer first.');
  if (tm.mode === mode) return;
  setTilemap(d, l, withMode(tm, mode), mode === 'auto' ? 'Auto Tile Mode' : 'Manual Tile Mode');
}

const tilemapActive = () => !!activeTilemap(app.doc);
const modeIs = (m: TileMode) => activeTilemap(app.doc)?.tilemap?.mode === m;

/** The tilemap commands. `showPanel` brings the Tileset panel into view. */
export function tilemapCommands(showPanel: () => void): Command[] {
  return [
    { id: 'layer.newTilemap', label: 'New Tilemap Layer…', icon: 'tile', enabled: () => !!app.doc, run: run((d) => newTilemapLayer(d, showPanel)) },
    { id: 'layer.toTilemap', label: 'Convert to Tilemap', icon: 'tile', enabled: () => !!app.doc && !convertWhy(app.doc), run: run((d) => convertToTilemap(d, showPanel)) },
    { id: 'layer.toNormal', label: 'Convert to Normal Layer', enabled: tilemapActive, run: run(convertToNormal) },
    { id: 'layer.tileMode.auto', label: 'Auto', enabled: tilemapActive, checked: () => modeIs('auto'), run: run((d) => setMode(d, 'auto')) },
    { id: 'layer.tileMode.manual', label: 'Manual', enabled: tilemapActive, checked: () => modeIs('manual'), run: run((d) => setMode(d, 'manual')) },
  ];
}

/** Layer menu items: Convert to Tilemap, or for a tilemap layer Convert to Normal Layer and the tile modes. */
export function tilemapItems(): MenuItem[] {
  const on = tilemapActive();
  return [
    item('layer.toTilemap', { hidden: on }),
    item('layer.toNormal', { hidden: !on }),
    { label: 'Tile Mode', icon: 'tile', hidden: !on, submenu: () => [item('layer.tileMode.auto'), item('layer.tileMode.manual')] },
  ];
}
