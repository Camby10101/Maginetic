// Terrain Brush: paints the terrain of a tilemap layer (Layer › New Terrain from Pieces) cell by
// cell, giving each cell it touches, and the cells around, the tile that joins its neighbours (see
// core/terrain.ts). Shift-click draws a line from the last cell; Alt-drag erases.
import { toolOptions } from '../app/settings';
import type { Doc } from '../core/doc';
import { intersect, union, type Rect } from '../core/geom';
import type { RasterLayer } from '../core/layer';
import { cellLine, TerrainStroke } from '../core/terrain';
import { cellAt, cellRect, cellsBox, gridValue, renderTile, type Tilemap } from '../core/tilemap';
import { loadedKey, TileStampEntry } from '../core/tilesync';
import { toast } from '../ui/feedback';
import type { CanvasView } from '../view/view';
import { activeTilemap } from './tiles';
import { Tool, type OptSpec, type ToolPointer } from './tool';

interface Stroke {
  doc: Doc;
  layer: RasterLayer;
  tm: Tilemap;
  /** The layer's pixels when the stroke began. */
  snap: ImageData;
  origin: { x: number; y: number };
  terrain: TerrainStroke;
  dirty: Rect | null;
  last: { col: number; row: number } | null;
}

export class TerrainTool extends Tool {
  readonly id = 'terrain';
  readonly name = 'Terrain Brush';
  readonly icon = 'terrain';
  readonly group = 'clone';
  hint = 'Drag to paint the terrain: each cell gets the tile that joins its neighbours. Alt-drag erases; Shift-click draws a line from the last cell.';
  opts = toolOptions('terrain', { mode: 'paint' as 'paint' | 'erase' });
  private stroke: Stroke | null = null;
  /** Where the last stroke ended, for Shift-click: a line never starts in another document or layer. */
  private lastEnd: { doc: Doc; layer: RasterLayer; col: number; row: number } | null = null;

  options(): OptSpec[] {
    return [
      {
        type: 'seg',
        key: 'mode',
        options: [
          { value: 'paint', label: 'Paint', tip: 'Paint the terrain (hold Alt to erase)' },
          { value: 'erase', label: 'Erase', tip: 'Take the terrain away: the cells around lead away from where it was' },
        ],
      },
    ];
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    const l = activeTilemap(doc);
    const tm = l?.tilemap;
    if (!l || !tm) {
      toast('Select a tilemap layer with a terrain first (Layer › New Terrain from Pieces).');
      return;
    }
    if (!tm.terrain) {
      toast(`"${l.name}" has no terrain to paint. Make one with Layer › New Terrain from Pieces.`);
      return;
    }
    const t = this.app.paintTarget({ needPixels: true });
    if (!t || t.layer !== l) return;
    if (l.alphaLocked) {
      toast('Transparency is locked on this layer.');
      return;
    }
    // whole cells, past the canvas edge too, as the Tile Stamp keeps them
    l.ensureCovers(cellsBox(tm, doc.rect));
    const grid = tm.maps.get(loadedKey(doc, l));
    const sel = doc.selection;
    const can = (col: number, row: number) => {
      const cell = cellRect(tm, col, row);
      const inDoc = intersect(cell, doc.rect);
      if (!inDoc) return false;
      if (!sel.active) return true;
      // with a selection, cells whose middle is selected (as the Tile Stamp)
      const cx = Math.min(inDoc.x + inDoc.w - 1, Math.max(inDoc.x, Math.floor(cell.x + cell.w / 2)));
      const cy = Math.min(inDoc.y + inDoc.h - 1, Math.max(inDoc.y, Math.floor(cell.y + cell.h / 2)));
      return sel.alphaAt(cx, cy) >= 128;
    };
    this.stroke = {
      doc,
      layer: l,
      tm,
      snap: l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height),
      origin: { x: l.x, y: l.y },
      terrain: new TerrainStroke(tm.terrain, { get: (col, row) => gridValue(grid, col, row), can }, p.alt || this.opts.mode === 'erase'),
      dirty: null,
      last: null,
    };
    const from = p.shift && this.lastEnd?.doc === doc && this.lastEnd.layer === l ? this.lastEnd : null;
    this.paintTo(cellAt(tm, p.x, p.y), from);
  }

  move(p: ToolPointer) {
    const s = this.stroke;
    if (s) this.paintTo(cellAt(s.tm, p.x, p.y), null);
    else this.view.requestOverlay();
  }

  hover() {
    this.view.requestOverlay();
  }

  up() {
    const s = this.stroke;
    this.stroke = null;
    if (!s) return;
    if (s.last) this.lastEnd = { doc: s.doc, layer: s.layer, ...s.last };
    if (!s.dirty) return;
    const { doc, layer: l } = s;
    const r = s.dirty;
    const before = new ImageData(r.w, r.h);
    const w = s.snap.width;
    for (let y = 0; y < r.h; y++) {
      const from = ((r.y - s.origin.y + y) * w + (r.x - s.origin.x)) * 4;
      before.data.set(s.snap.data.subarray(from, from + r.w * 4), y * r.w * 4);
    }
    const after = l.ctx.getImageData(r.x - l.x, r.y - l.y, r.w, r.h);
    // the tiles go down as stamped ones, so the tilemap keeps exactly these (cleared cells included)
    doc.history.push(new TileStampEntry(s.terrain.erase ? 'Erase Terrain' : this.name, doc.targetFor(l, 'layer'), r, before, after, l, s.terrain.changes, this.icon));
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

  /** Paints every cell on the way to `to`: from `from` (a Shift-click), else from the stroke's last cell. */
  private paintTo(to: { col: number; row: number }, from: { col: number; row: number } | null) {
    const s = this.stroke;
    if (!s) return;
    const start = from ?? s.last;
    if (start && start.col === to.col && start.row === to.row && s.last) return;
    // whole cells along the line, so a quick drag leaves no gaps
    const cells = start ? cellLine(start, to) : [to];
    for (const c of start === s.last && s.last ? cells.slice(1) : cells) {
      for (const ch of s.terrain.add(c.col, c.row)) this.drawCell(s, ch.col, ch.row, ch.value);
    }
    s.last = to;
    this.view.requestOverlay();
  }

  private drawCell(s: Stroke, col: number, row: number, v: number) {
    const { doc, layer: l, tm } = s;
    const cell = cellRect(tm, col, row);
    const r = intersect(cell, l.bounds());
    if (!r) return;
    const px = renderTile(tm, v);
    const img = new ImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++) {
      const from = ((r.y - cell.y + y) * tm.tileW + (r.x - cell.x)) * 4;
      img.data.set(px.subarray(from, from + r.w * 4), y * r.w * 4);
    }
    l.ctx.putImageData(img, r.x - l.x, r.y - l.y);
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
    const x = Math.round(r.x);
    const y = Math.round(r.y);
    const w = Math.round(r.w);
    const hh = Math.round(r.h);
    ctx.save();
    const erasing = this.stroke ? this.stroke.terrain.erase : this.opts.mode === 'erase';
    if (tm.terrain && !this.stroke) {
      // the terrain's colour shows where it goes; a cross where it comes away
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = tm.terrain.color;
      if (!erasing) ctx.fillRect(x, y, w, hh);
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, hh + 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
    if (erasing) {
      ctx.beginPath();
      ctx.moveTo(x + 3, y + 3);
      ctx.lineTo(x + w - 3, y + hh - 3);
      ctx.moveTo(x + w - 3, y + 3);
      ctx.lineTo(x + 3, y + hh - 3);
      ctx.stroke();
    }
    ctx.restore();
  }
}
