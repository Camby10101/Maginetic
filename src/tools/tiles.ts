// Tile Stamp: puts whole tiles of the active tilemap layer down, snapped to its grid. Pick a tile
// in the Tileset panel, or Alt-click one on the canvas; Space+X and Space+Y flip it.
import { toolOptions } from '../app/settings';
import { createCanvas } from '../core/canvas';
import type { Doc } from '../core/doc';
import { intersect, union, type Rect } from '../core/geom';
import type { RasterLayer } from '../core/layer';
import { cellAt, cellKey, cellRect, cellsBox, gridValue, renderTile, TILE_FLIP_X, TILE_FLIP_Y, TILE_INDEX, type Tilemap } from '../core/tilemap';
import { loadedKey, TileStampEntry } from '../core/tilesync';
import { toast } from '../ui/feedback';
import { h } from '../ui/dom';
import type { CanvasView } from '../view/view';
import { Tool, type OptSpec, type ToolPointer } from './tool';

/** The active layer, when it is a tilemap layer. */
export function activeTilemap(doc: Doc | null): RasterLayer | null {
  const l = doc?.activeRaster ?? null;
  return l && l.tilemap ? l : null;
}

/** A tile (with its flips) as a small canvas, for previews. */
export function tileCanvas(tm: Tilemap, v: number): HTMLCanvasElement {
  const c = createCanvas(tm.tileW, tm.tileH);
  const img = c.ctx.createImageData(tm.tileW, tm.tileH);
  img.data.set(renderTile(tm, v));
  c.ctx.putImageData(img, 0, 0);
  return c.canvas;
}

interface Stroke {
  doc: Doc;
  layer: RasterLayer;
  /** The layer's pixels when the stroke began. */
  snap: ImageData;
  origin: { x: number; y: number };
  /** Tiles put down, by cellKey. */
  cells: Map<number, number>;
  dirty: Rect | null;
  last: { col: number; row: number } | null;
}

export class TileStampTool extends Tool {
  readonly id = 'tile-stamp';
  readonly name = 'Tile Stamp';
  readonly icon = 'tile-stamp';
  readonly group = 'clone';
  hint = 'Click or drag to stamp the picked tile. Alt-click a cell to pick its tile. Space+X and Space+Y flip it.';
  opts = toolOptions('tile-stamp', { flipX: false, flipY: false });
  /** The tile number to stamp (0: the empty tile, which clears cells). */
  tile = 1;
  private stroke: Stroke | null = null;
  private label: HTMLElement | null = null;
  private preview: { tm: Tilemap; v: number; canvas: HTMLCanvasElement } | null = null;

  /** The tile value stamped: its number and flips. */
  get value(): number {
    return (this.tile | (this.opts.flipX ? TILE_FLIP_X : 0) | (this.opts.flipY ? TILE_FLIP_Y : 0)) >>> 0;
  }

  options(): OptSpec[] {
    return [
      { type: 'custom', render: () => (this.label = h('div', { class: 'opt', dataset: { tip: 'Pick tiles in the Tileset panel (Window › Tileset)' } }, this.labelText())) },
      { type: 'toggle', key: 'flipX', icon: 'flip-h', tip: 'Flip the tile horizontally (Space+X)' },
      { type: 'toggle', key: 'flipY', icon: 'flip-v', tip: 'Flip the tile vertically (Space+Y)' },
    ];
  }

  private labelText() {
    return this.tile ? `Tile ${this.tile}` : 'Empty tile';
  }

  /** Picks the tile to stamp (and its flips), from the Tileset panel or the canvas. */
  pick(tile: number, flips?: { x: boolean; y: boolean }) {
    this.tile = tile & TILE_INDEX;
    if (flips) {
      this.opts.flipX = flips.x;
      this.opts.flipY = flips.y;
    }
    if (this.label) this.label.textContent = this.labelText();
    this.app.events.emit('options', this.id);
    this.view?.requestOverlay();
  }

  /** Flips the picked tile (Space+X, Space+Y and the Tileset panel). */
  flip(axis: 'x' | 'y') {
    if (axis === 'x') this.opts.flipX = !this.opts.flipX;
    else this.opts.flipY = !this.opts.flipY;
    this.app.events.emit('options', this.id);
    this.view.requestOverlay();
  }

  keyDown(e: KeyboardEvent): boolean {
    if (!this.view.spaceDown || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
    if (e.code === 'KeyX' || e.code === 'KeyH') this.flip('x');
    else if (e.code === 'KeyY' || e.code === 'KeyV') this.flip('y');
    else return false;
    return true;
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const l = activeTilemap(doc);
    if (!l) {
      toast('Select a tilemap layer first (Layer › New Tilemap Layer).');
      return;
    }
    if (p.alt) {
      this.pickAt(doc, l, p.x, p.y);
      return;
    }
    const t = this.app.paintTarget({ needPixels: true });
    if (!t || t.layer !== l) return;
    if (l.alphaLocked) {
      toast('Transparency is locked on this layer.');
      return;
    }
    const tm = l.tilemap!;
    if (this.tile > tm.tiles.length) {
      toast(tm.tiles.length ? `This tileset has no tile ${this.tile}. Pick one in the Tileset panel.` : 'This tileset has no tiles yet. Draw on the layer to make some.');
      return;
    }
    // whole cells, past the canvas edge too: a tile stamped there is kept whole (as Aseprite keeps it)
    l.ensureCovers(cellsBox(tm, doc.rect));
    this.stroke = {
      doc,
      layer: l,
      snap: l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height),
      origin: { x: l.x, y: l.y },
      cells: new Map(),
      dirty: null,
      last: null,
    };
    this.stampAt(p.x, p.y);
  }

  move(p: ToolPointer) {
    if (this.stroke) this.stampAt(p.x, p.y);
    else this.view.requestOverlay();
  }

  hover() {
    this.view.requestOverlay();
  }

  up() {
    const s = this.stroke;
    this.stroke = null;
    if (!s || !s.dirty) return;
    const { doc, layer: l } = s;
    const r = s.dirty;
    const before = new ImageData(r.w, r.h);
    const w = s.snap.width;
    for (let y = 0; y < r.h; y++) {
      const from = ((r.y - s.origin.y + y) * w + (r.x - s.origin.x)) * 4;
      before.data.set(s.snap.data.subarray(from, from + r.w * 4), y * r.w * 4);
    }
    const after = l.ctx.getImageData(r.x - l.x, r.y - l.y, r.w, r.h);
    doc.history.push(new TileStampEntry(this.name, doc.targetFor(l, 'layer'), r, before, after, l, s.cells, this.icon));
    l.touch();
    doc.markPixels(r);
  }

  get busy() {
    return !!this.stroke;
  }

  commit() {
    if (!this.stroke) return false;
    this.up();
    return true;
  }

  /** Escape during a stroke: puts the pixels back. */
  cancel() {
    const s = this.stroke;
    if (!s) return false;
    this.stroke = null;
    if (s.dirty) {
      s.layer.ctx.putImageData(s.snap, 0, 0, s.dirty.x - s.origin.x, s.dirty.y - s.origin.y, s.dirty.w, s.dirty.h);
      s.doc.markPixels(s.dirty);
    }
    return true;
  }

  deactivate() {
    if (this.stroke) this.up();
  }

  /** Alt-click: the tile under the pointer becomes the one to stamp. */
  private pickAt(doc: Doc, l: RasterLayer, x: number, y: number) {
    const tm = l.tilemap!;
    const { col, row } = cellAt(tm, x, y);
    const v = gridValue(tm.maps.get(loadedKey(doc, l)), col, row);
    this.pick(v, { x: (v & TILE_FLIP_X) !== 0, y: (v & TILE_FLIP_Y) !== 0 });
    this.app.status(v & TILE_INDEX ? `Picked tile ${v & TILE_INDEX}.` : 'Picked the empty tile: stamping it clears cells.');
  }

  /** Stamps every cell on the way from the last one to the cell under (x, y). */
  private stampAt(x: number, y: number) {
    const s = this.stroke;
    if (!s) return;
    const tm = s.layer.tilemap;
    if (!tm) return;
    const to = cellAt(tm, x, y);
    const from = s.last ?? to;
    // whole cells along the line, so a quick drag leaves no gaps
    const n = Math.max(Math.abs(to.col - from.col), Math.abs(to.row - from.row));
    for (let i = s.last ? 1 : 0; i <= n; i++) {
      const t = n ? i / n : 0;
      this.stampCell(s, tm, Math.round(from.col + (to.col - from.col) * t), Math.round(from.row + (to.row - from.row) * t));
    }
    s.last = to;
  }

  private stampCell(s: Stroke, tm: Tilemap, col: number, row: number) {
    const { doc, layer: l } = s;
    const cell = cellRect(tm, col, row);
    const inDoc = intersect(cell, doc.rect);
    if (!inDoc) return;
    // with a selection, cells whose middle is selected
    const sel = doc.selection;
    if (sel.active) {
      const cx = Math.min(inDoc.x + inDoc.w - 1, Math.max(inDoc.x, Math.floor(cell.x + cell.w / 2)));
      const cy = Math.min(inDoc.y + inDoc.h - 1, Math.max(inDoc.y, Math.floor(cell.y + cell.h / 2)));
      if (sel.alphaAt(cx, cy) < 128) return;
    }
    const v = this.value;
    const k = cellKey(col, row);
    if (s.cells.get(k) === v) return;
    const r = intersect(cell, l.bounds());
    if (!r) return;
    const px = renderTile(tm, v);
    const img = new ImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++) {
      const from = ((r.y - cell.y + y) * tm.tileW + (r.x - cell.x)) * 4;
      img.data.set(px.subarray(from, from + r.w * 4), y * r.w * 4);
    }
    l.ctx.putImageData(img, r.x - l.x, r.y - l.y);
    s.cells.set(k, v);
    s.dirty = union(s.dirty, r);
    doc.markPixels(r);
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const doc = this.doc;
    const l = activeTilemap(doc);
    if (!doc || !l || !view.pointer.inside || view.spaceDown) return;
    const tm = l.tilemap!;
    const { col, row } = cellAt(tm, view.pointer.x, view.pointer.y);
    const cell = cellRect(tm, col, row);
    if (!intersect(cell, doc.rect)) return;
    const r = view.docRectToScreen(cell);
    const v = this.tile > tm.tiles.length ? 0 : this.value;
    if (v && !this.stroke) {
      if (this.preview?.tm !== tm || this.preview.v !== v) this.preview = { tm, v, canvas: tileCanvas(tm, v) };
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.preview.canvas, r.x, r.y, r.w, r.h);
      ctx.restore();
    }
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeRect(Math.round(r.x) - 0.5, Math.round(r.y) - 0.5, Math.round(r.w) + 1, Math.round(r.h) + 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
    ctx.restore();
  }
}
