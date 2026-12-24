// Layer › New Terrain from Pieces…: makes a terrain (a 47-tile blob set or a 16-tile corner set)
// from a few pieces drawn on the active layer, as a new tilemap layer that shows every tile once
// and keeps the terrain's rules for the Terrain Brush and the Godot and Tiled exports. The tiles
// themselves are worked out in core/terrain.ts.
import '../styles/terrain.css';
import { createCanvas } from '../core/canvas';
import type { Doc } from '../core/doc';
import type { Img } from '../core/pixelscale';
import { isRaster, RasterLayer } from '../core/layer';
import { imgCanvas, OpError } from '../core/ops';
import { BLOCK_COLUMNS, BLOCK_ROWS, makeTerrainTiles, type MadeTerrain, type TerrainKind } from '../core/terrain';
import { cellKey, gridOf } from '../core/tilemap';
import { loadedKey } from '../core/tilesync';
import { activeTilemap } from '../tools/tiles';
import { Dialog, row } from '../ui/dialog';
import { previewBox } from '../ui/dialogs/animation';
import { godotTilesetDialog } from '../ui/dialogs/godot';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import { NumberField, segmented } from '../ui/widgets';
import { app } from './app';
import { runCommand, type Command } from './commands';
import { defaultTileSize } from './tilemaps';

type From = 'selection' | 'canvas';

/** What the dialog was last given, for the next time. */
let last: { name: string; kind: TerrainKind; from: From } = { name: 'Terrain', kind: 'blob', from: 'selection' };

/** Why the active layer can't hold the pieces, or null when it can. */
function piecesWhy(d: Doc): string | null {
  const l = d.active;
  if (!l) return 'select the layer the pieces are drawn on first.';
  if (!isRaster(l)) return `${l.kind === 'group' ? 'groups' : 'adjustment layers'} have no pixels to make tiles from: select the layer the pieces are drawn on.`;
  return null;
}

/** Why a terrain command is greyed out, for the Command Palette (see whyOff in actions.ts). */
export function terrainWhyOff(d: Doc, e: { label: string; path: string }): string | null {
  if (e.label.startsWith('New Terrain from Pieces')) return piecesWhy(d);
  if (e.label.startsWith('Export Godot TileSet')) return activeTilemap(d) ? null : 'select a tilemap layer first.';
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

// The pieces' layout as a small pixel picture, one character a pixel and tiles 12 px: the ground
// outside, and the inner corners' notches with the border round them (the patch is drawn below).
const OUTSIDE = ['bbbbbbbbbbbb', 'bbsbbbbbbbbb', 'bbbbbbbsbbbb', 'bbbbbbbbbbbb', 'bbbbsbbbbbbb', 'bbbbbbbbbbsb', 'bbbbbbbbbbbb', 'bsbbbbbsbbbb', 'bbbbbbbbbbbb', 'bbbbbbbbbbbb', 'bbbbbsbbbbsb', 'bbbbbbbbbbbb'];
const INNER = ['...egggge...', '...egggge...', '...egggge...', 'eeeeggggeeee', 'gggggggggggg', 'ggglgggggggg', 'gggggggglggg', 'gggggggggggg', 'eeeeggggeeee', '...egggge...', '...egggge...', '...egggge...'];
const COLOURS: Record<string, string> = { b: '#9a6a3a', s: '#7a4e28', g: '#5da43c', l: '#86c95a', e: '#2f6a26' };

/** A picture of what goes where in the block of pieces, drawn at `k` × with the tile grid dashed over it. */
function layoutPicture(k: number): HTMLCanvasElement {
  const s = 12;
  const rows: string[] = [];
  for (let y = 0; y < s; y++) rows.push(OUTSIDE[y] + INNER[y]);
  for (let y = 0; y < 2 * s; y++) {
    const rim = y === 0 || y === 2 * s - 1;
    let line = '';
    for (let x = 0; x < 2 * s; x++) {
      const edge = rim || x === 0 || x === 2 * s - 1;
      const corner = rim && (x === 0 || x === 2 * s - 1);
      line += corner ? '.' : edge ? 'e' : (x * 7 + y * 3) % 23 === 0 ? 'l' : 'g';
    }
    rows.push(line);
  }
  const c = createCanvas(2 * s * k, 3 * s * k);
  const ctx = c.ctx;
  rows.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      const col = COLOURS[line[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x * k, y * k, k, k);
    }
  });
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.setLineDash([k, k]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(s * k + 0.5, 0);
  ctx.lineTo(s * k + 0.5, 3 * s * k);
  for (const y of [s, 2 * s]) {
    ctx.moveTo(0, y * k + 0.5);
    ctx.lineTo(2 * s * k, y * k + 0.5);
  }
  ctx.stroke();
  return c.canvas;
}

/** The sample sheet of a made terrain, as a picture. */
function sheetImage(made: MadeTerrain, tw: number, th: number): Img {
  const { columns, rows, cells } = made.sheet;
  const width = columns * tw;
  const data = new Uint8ClampedArray(width * rows * th * 4);
  cells.forEach((n, i) => {
    if (!n) return;
    const t = made.tiles[n - 1];
    const x0 = (i % columns) * tw;
    const y0 = Math.floor(i / columns) * th;
    for (let y = 0; y < th; y++) data.set(t.subarray(y * tw * 4, (y + 1) * tw * 4), ((y0 + y) * width + x0) * 4);
  });
  return { width, height: rows * th, data };
}

/** Draws a grid of tw × th cells over a preview. */
const gridOver = (cols: number, rows: number, tw: number, th: number) => (ctx: CanvasRenderingContext2D, k: number) => {
  ctx.strokeStyle = 'rgba(255, 178, 63, 0.75)';
  ctx.lineWidth = 1 / k;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) ctx.strokeRect(c * tw + 0.5 / k, r * th + 0.5 / k, tw - 1 / k, th - 1 / k);
};

async function newTerrainDialog(d: Doc, showPanel: () => void) {
  const why = piecesWhy(d);
  const l = d.active;
  if (why || !isRaster(l)) throw new OpError(why ? why.charAt(0).toUpperCase() + why.slice(1) : 'Select the layer the pieces are drawn on first.');
  const sel = d.selection.bounds;
  let from: From = sel ? last.from : 'canvas';
  let kind = last.kind;
  // a selection around the pieces gives the tile size
  const fits = (b: { w: number; h: number } | null) => !!b && b.w % BLOCK_COLUMNS === 0 && b.h % BLOCK_ROWS === 0 && b.w >= 2 * BLOCK_COLUMNS && b.h >= 2 * BLOCK_ROWS;
  const size = sel && fits(sel) ? { w: sel.w / BLOCK_COLUMNS, h: sel.h / BLOCK_ROWS } : defaultTileSize();
  let tw = Math.min(512, size.w);
  let th = Math.min(512, size.h);
  let made: MadeTerrain | null = null;

  const dlg = new Dialog<boolean>('New Terrain from Pieces', { icon: 'terrain', width: 560 });
  const name = h('input', { class: 'input', type: 'text', value: last.name, spellcheck: false, maxLength: 64, 'aria-label': 'Terrain name', dataset: { tip: 'The terrain’s name, as Godot and Tiled show it' } });
  const piecesBox = previewBox(110, 160);
  const resultBox = previewBox(340, 160);
  const info = h('div', { class: 'form-hint' });
  let createBtn: HTMLButtonElement | null = null;

  const origin = () => (from === 'selection' && d.selection.bounds ? { x: d.selection.bounds.x, y: d.selection.bounds.y } : { x: 0, y: 0 });
  const build = () => {
    const o = origin();
    const w = BLOCK_COLUMNS * tw;
    const hh = BLOCK_ROWS * th;
    // (getImageData gives clear pixels past the layer's edges)
    const block = l.ctx.getImageData(o.x - l.x, o.y - l.y, w, hh);
    piecesBox.show(imgCanvas(block), gridOver(BLOCK_COLUMNS, BLOCK_ROWS, tw, th));
    const r = makeTerrainTiles(block, tw, th, kind);
    made = typeof r === 'string' ? null : r;
    if (typeof r === 'string') {
      resultBox.show(null);
      info.textContent = r;
    } else {
      resultBox.show(imgCanvas(sheetImage(r, tw, th)), gridOver(r.sheet.columns, r.sheet.rows, tw, th));
      const n = r.tiles.length;
      info.textContent =
        `${n} tiles of ${tw} × ${th} px from the ${w} × ${hh} px at ${o.x}, ${o.y} on "${l.name}"` +
        (kind === 'corner' && n < 16 ? ' (the Outside piece is clear, so the ground is the empty tile)' : '');
    }
    info.classList.toggle('error', !made);
    if (createBtn) createBtn.disabled = !made;
  };

  const twf = new NumberField({ min: 2, max: 512, step: 1, value: tw, width: 56, onChange: (v) => ((tw = Math.round(v)), build()) });
  const thf = new NumberField({ min: 2, max: 512, step: 1, value: th, width: 56, onChange: (v) => ((th = Math.round(v)), build()) });
  const kinds = segmented<TerrainKind>(
    [
      { value: 'blob', label: '47 tiles', tip: 'Tiles that match on their sides and corners, from the five terrain pieces. Godot: Match Corners and Sides; Tiled: a mixed Wang set.' },
      { value: 'corner', label: '16 tiles', tip: 'Tiles that match on their corners only, from all six pieces (the Outside too). Godot: Match Corners; Tiled: a corner Wang set.' },
    ],
    kind,
    (v) => ((kind = v), build()),
  );
  const where = segmented<From>(
    [
      { value: 'selection', label: 'Selection', tip: 'The pieces start at the top left of the selection' },
      { value: 'canvas', label: 'Top left', tip: 'The pieces start at the top left corner of the canvas' },
    ],
    from,
    (v) => ((from = v), build()),
  );
  if (!sel) where.disable('selection');
  const legend = h(
    'ul',
    { class: 'terrain-legend' },
    h('li', {}, h('b', {}, 'Bottom four tiles: '), 'a 2 × 2-tile patch of the terrain with its whole border round it.'),
    h('li', {}, h('b', {}, 'Top right: '), 'the inner corners. The terrain fills the tile, with a notch cut into each corner where the border turns inwards.'),
    h('li', {}, h('b', {}, 'Top left: '), 'the ground outside, which only the 16-tile set uses. Leave it clear to lay the terrain over another layer.'),
    h(
      'li',
      {},
      'Each tile is put together from quarters of these, so draw the patch’s middle to repeat, and the notches as deep as the border. On odd sizes the middle row and column go with the top and left quarters.',
    ),
  );
  dlg.add(
    h('div', { class: 'terrain-layout' }, layoutPicture(4), legend),
    row('Name', name),
    row('Tiles', kinds.el),
    row('Tile size', twf.el, h('span', { class: 'unit' }, '×'), thf.el, h('span', { class: 'unit' }, 'px')),
    row('Pieces at', where.el),
    h(
      'div',
      { class: 'terrain-previews' },
      h('div', {}, h('span', { class: 'terrain-caption' }, 'Pieces'), piecesBox.el),
      h('div', {}, h('span', { class: 'terrain-caption' }, 'Tiles, as the new layer shows them'), resultBox.el),
    ),
    info,
  );
  dlg.button('Cancel', false);
  createBtn = dlg.button('Create', true, { primary: true });
  build();
  const ok = await dlg.open();
  const m = made as MadeTerrain | null;
  if (!ok || !m || app.doc !== d) return;
  const terrainName = name.value.trim().slice(0, 64) || 'Terrain';
  last = { name: terrainName, kind, from };
  const layer = makeTerrainLayer(d, m, tw, th, kind, terrainName);
  // the selection only showed where the pieces are: drop it (Reselect brings it back), as the brush paints only inside one
  if (d.selection.active) await runCommand('select.deselect');
  showPanel();
  app.setTool('terrain');
  const sheetW = m.sheet.columns * tw;
  const sheetH = m.sheet.rows * th;
  toast(
    `Made the terrain "${terrainName}": ${m.tiles.length} tiles on the layer "${layer.name}", in Manual tile mode so a touch-up reaches every use. Paint it with the Terrain Brush.` +
      (sheetW > d.width || sheetH > d.height ? ` The tiles take ${sheetW} × ${sheetH} px: Image › Canvas Size shows them all.` : ''),
    'ok',
    6000,
  );
}

/** Adds the new terrain's layer above the active one, showing every tile once, as one undoable step. */
export function makeTerrainLayer(d: Doc, m: MadeTerrain, tw: number, th: number, kind: TerrainKind, name: string): RasterLayer {
  const { columns, cells } = m.sheet;
  const l = new RasterLayer(name, d.width, d.height);
  const img = sheetImage(m, tw, th);
  l.ensureCovers({ x: 0, y: 0, w: img.width, h: img.height });
  l.ctx.drawImage(imgCanvas(img), -l.x, -l.y);
  const grid = gridOf(cells.map((n, i): [number, number] => [cellKey(i % columns, Math.floor(i / columns)), n]));
  l.tilemap = {
    tileW: tw,
    tileH: th,
    mode: 'manual',
    ox: 0,
    oy: 0,
    tiles: m.tiles,
    maps: grid ? new Map([[loadedKey(d, l), grid]]) : new Map(),
    terrain: { name, color: m.color, kind, tiles: new Map(m.masks.map((mask, i) => [i + 1, mask])) },
  };
  d.addLayer(l, undefined, 'New Terrain from Pieces');
  return l;
}

/** The terrain commands. `showPanel` brings the Tileset panel into view. */
export function terrainCommands(showPanel: () => void): Command[] {
  return [
    { id: 'layer.newTerrain', label: 'New Terrain from Pieces…', icon: 'terrain', enabled: () => !!app.doc && !piecesWhy(app.doc), run: run((d) => newTerrainDialog(d, showPanel)) },
    { id: 'pixel.exportGodotTiles', label: 'Export Godot TileSet…', icon: 'tile', enabled: () => !!activeTilemap(app.doc), run: run((d) => godotTilesetDialog(d)) },
  ];
}
