// Move tool: drags layers or selected pixels; arrow keys nudge.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import { cloneCanvas, createCanvas } from '../core/canvas';
import type { Doc, FloatLive } from '../core/doc';
import { intersect, union, type Rect } from '../core/geom';
import { groupContentBounds, moveGroup, revealLayer } from '../core/groupops';
import { descendantsOf, landsInClip, lockedBy, rendersIn } from '../core/groups';
import { duplicateLayer, isGroup, isRaster, type GroupLayer, type LayerMask, type RasterLayer } from '../core/layer';
import { duplicateActive, OpError } from '../core/ops';
import { toast } from '../ui/feedback';
import type { CanvasView } from '../view/view';
import { snapBoxOf, snapMove } from './snapto';
import { Tool, type OptSpec, type ToolPointer } from './tool';

/** Lifts the selected pixels of a layer into a floating preview. */
export function liftSelection(doc: Doc, layer: RasterLayer): { live: FloatLive; rect: Rect } | null {
  const sel = doc.selection;
  if (!sel.bounds) return null;
  const b = intersect(sel.bounds, layer.bounds());
  if (!b) return null;
  const f = createCanvas(b.w, b.h);
  f.ctx.drawImage(layer.canvas, layer.x - b.x, layer.y - b.y);
  f.ctx.globalCompositeOperation = 'destination-in';
  f.ctx.drawImage(sel.canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  const base = cloneCanvas(layer.canvas);
  base.ctx.globalCompositeOperation = 'destination-out';
  base.ctx.drawImage(sel.canvas, -layer.x, -layer.y);
  const live: FloatLive = { kind: 'float', layer, canvas: f.canvas, matrix: [1, 0, 0, 1, b.x, b.y], smooth: false, hideLayer: false, base: base.canvas };
  return { live, rect: b };
}

/** Writes a moved float back into its layer and moves the selection with it (one undo step). */
export function dropFloat(doc: Doc, live: FloatLive, rect: Rect, dx: number, dy: number, label = 'Move Selection') {
  const layer = live.layer;
  doc.live = null;
  if (!dx && !dy) {
    doc.markPixels(null);
    return;
  }
  const moved = { x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h };
  const snap = doc.selection.snapshot();
  doc.structural(label, () => {
    const nb = union(layer.bounds(), moved)!;
    const c = createCanvas(nb.w, nb.h);
    c.ctx.drawImage(live.base!, layer.x - nb.x, layer.y - nb.y);
    c.ctx.drawImage(live.canvas, moved.x - nb.x, moved.y - nb.y);
    let mask: LayerMask | null = layer.mask;
    if (mask) {
      const m = createCanvas(nb.w, nb.h);
      m.ctx.fillStyle = '#000';
      m.ctx.fillRect(0, 0, nb.w, nb.h);
      m.ctx.clearRect(layer.x - nb.x, layer.y - nb.y, layer.canvas.width, layer.canvas.height);
      m.ctx.drawImage(mask.canvas, layer.x - nb.x, layer.y - nb.y);
      mask = { canvas: m.canvas, ctx: m.ctx, enabled: mask.enabled };
    }
    layer.setCanvas(c.canvas, nb.x, nb.y, mask);
    if (snap) {
      const sb = { x: snap.bounds.x + dx, y: snap.bounds.y + dy, w: snap.bounds.w, h: snap.bounds.h };
      doc.selection.restore({ bounds: sb, data: snap.data });
      doc.selection.recomputeBounds(sb);
    }
  }, 'move');
}

export class MoveTool extends Tool {
  readonly id = 'move';
  readonly name = 'Move';
  readonly icon = 'move';
  readonly group = 'move';
  hint = 'Drag to move the layer or the selected pixels. Ctrl-click picks a layer. Alt-drag duplicates. Arrow keys nudge.';
  cursor = 'move';
  opts = toolOptions('move', { autoSelect: false });
  private drag: {
    sx: number;
    sy: number;
    layer: RasterLayer;
    x0: number;
    y0: number;
    float: { live: FloatLive; rect: Rect } | null;
    dx: number;
    dy: number;
    prevDirty: Rect | null;
  } | null = null;
  /** What snaps to guides and the rest while dragging: the selected pixels' box, or the layer's painted pixels. */
  private snapBox: Rect | null = null;
  /** A group being dragged: everything in it is drawn moved by (dx, dy) until the button comes up. */
  private groupDrag: { sx: number; sy: number; group: GroupLayer; dx: number; dy: number } | null = null;

  constructor(app: App) {
    super(app);
  }

  options(): OptSpec[] {
    return [{ type: 'check', key: 'autoSelect', label: 'Auto-select layer', tip: 'Click picks the topmost layer under the pointer (or hold Ctrl)' }];
  }

  get hidesSelection() {
    return !!this.drag?.float;
  }

  /** Topmost visible layer with a solid pixel at (x, y). */
  private pickLayer(doc: Doc, x: number, y: number): RasterLayer | null {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const l = doc.layers[i];
      if (!isRaster(l) || !rendersIn(doc.layers, l)) continue;
      const lx = ix - l.x;
      const ly = iy - l.y;
      if (lx < 0 || ly < 0 || lx >= l.canvas.width || ly >= l.canvas.height) continue;
      if (l.ctx.getImageData(lx, ly, 1, 1).data[3] > 10) return l;
    }
    return null;
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    if (this.opts.autoSelect || p.ctrl) {
      const hit = this.pickLayer(doc, p.x, p.y);
      if (hit && hit.id !== doc.activeId) doc.setActive(hit.id);
      if (hit) revealLayer(doc, hit);
    }
    if (isGroup(doc.active)) {
      this.downGroup(doc, doc.active, p);
      return;
    }
    let layer = doc.active;
    if (!isRaster(layer)) {
      toast('Select a pixel or text layer to move.');
      this.pressed = false;
      return;
    }
    const lock = lockedBy(layer);
    if (lock) {
      toast(`"${lock.name}" is locked.`);
      this.pressed = false;
      return;
    }
    let float: { live: FloatLive; rect: Rect } | null = null;
    if (doc.selection.active && layer.kind === 'raster') {
      float = liftSelection(doc, layer);
      if (!float) {
        toast('The selected area of this layer is empty.');
        this.pressed = false;
        return;
      }
      doc.live = float.live;
    } else if (p.alt) {
      const copy = duplicateLayer(layer) as RasterLayer;
      // right above the original, inside a clipping mask when that's where it lands
      copy.clip = layer.clip || landsInClip(doc.layers, doc.indexOf(layer) + 1, layer.parent);
      doc.addLayer(copy, doc.indexOf(layer) + 1, 'Duplicate Layer');
      layer = copy;
    }
    this.drag = { sx: p.x, sy: p.y, layer, x0: layer.x, y0: layer.y, float, dx: 0, dy: 0, prevDirty: float ? float.rect : layer.bounds() };
    this.snapBox = float ? float.rect : snapBoxOf(layer);
  }

  move(p: ToolPointer) {
    if (this.groupDrag) {
      this.moveGroupDrag(p);
      return;
    }
    const d = this.drag;
    const doc = this.doc;
    if (!d || !doc) return;
    let dx = Math.round(p.x - d.sx);
    let dy = Math.round(p.y - d.sy);
    if (p.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    // its edges and middle snap to guides and the rest (View › Snap)
    ({ x: dx, y: dy } = snapMove(doc, this.view.zoom, this.snapBox, dx, dy, p.shift));
    if (dx === d.dx && dy === d.dy) return;
    d.dx = dx;
    d.dy = dy;
    let now: Rect;
    if (d.float) {
      const r = d.float.rect;
      d.float.live.matrix = [1, 0, 0, 1, r.x + dx, r.y + dy];
      now = { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
    } else {
      d.layer.x = d.x0 + dx;
      d.layer.y = d.y0 + dy;
      now = d.layer.bounds();
    }
    doc.markPixels(union(d.prevDirty, now));
    d.prevDirty = now;
    this.app.status(`Δ ${dx}, ${dy}`);
  }

  up() {
    if (this.groupDrag) {
      this.upGroupDrag();
      return;
    }
    const d = this.drag;
    const doc = this.doc;
    this.drag = null;
    if (!d || !doc) return;
    if (d.float) {
      dropFloat(doc, d.float.live, d.float.rect, d.dx, d.dy);
    } else {
      d.layer.x = d.x0;
      d.layer.y = d.y0;
      if (d.dx || d.dy) doc.offsetLayer(d.layer, d.dx, d.dy, 'Move');
      else doc.markPixels(d.layer.bounds());
    }
    this.view.requestOverlay();
  }

  keyDown(e: KeyboardEvent) {
    const doc = this.doc;
    if (!doc || this.drag) return false;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[e.key];
    if (!dir || e.ctrlKey || e.altKey) return false;
    const n = e.shiftKey ? 10 : 1;
    const layer = doc.active;
    if (isGroup(layer)) {
      this.moveWhole(doc, layer, dir[0] * n, dir[1] * n, 'Nudge', 'nudge');
      return true;
    }
    if (!isRaster(layer) || lockedBy(layer)) return true;
    if (doc.selection.active && layer.kind === 'raster') {
      const f = liftSelection(doc, layer);
      if (f) dropFloat(doc, f.live, f.rect, dir[0] * n, dir[1] * n, 'Nudge');
    } else {
      doc.offsetLayer(layer, dir[0] * n, dir[1] * n, 'Nudge', 'nudge');
    }
    return true;
  }

  // ---------- groups ----------

  /**
   * Pressing on a group: dragging moves everything in it, as one layer (Alt: a copy of the group). A selection plays
   * no part: a group has no pixels of its own to lift.
   */
  private downGroup(doc: Doc, group: GroupLayer, p: ToolPointer) {
    const lock = lockedBy(group) ?? descendantsOf(doc.layers, group).find((l) => l.locked);
    if (lock) {
      toast(`"${lock.name}" is locked.`);
      this.pressed = false;
      return;
    }
    if (p.alt) {
      duplicateActive(doc);
      if (!isGroup(doc.active)) return;
      group = doc.active;
    }
    this.groupDrag = { sx: p.x, sy: p.y, group, dx: 0, dy: 0 };
    // what shows of the group's layers snaps, as one layer's pixels do
    this.snapBox = groupContentBounds(doc, group);
    doc.live = { kind: 'group-float', layer: group, matrix: [1, 0, 0, 1, 0, 0], smooth: false };
  }

  private moveGroupDrag(p: ToolPointer) {
    const g = this.groupDrag!;
    const doc = this.doc;
    let dx = Math.round(p.x - g.sx);
    let dy = Math.round(p.y - g.sy);
    if (p.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    if (!doc) return;
    ({ x: dx, y: dy } = snapMove(doc, this.view.zoom, this.snapBox, dx, dy, p.shift));
    if (dx === g.dx && dy === g.dy) return;
    g.dx = dx;
    g.dy = dy;
    if (doc.live?.kind === 'group-float') doc.live.matrix = [1, 0, 0, 1, dx, dy];
    doc.markPixels(null);
    this.app.status(`Δ ${dx}, ${dy}`);
  }

  private upGroupDrag() {
    const g = this.groupDrag!;
    const doc = this.doc;
    this.groupDrag = null;
    if (!doc) return;
    if (doc.live?.kind === 'group-float') doc.live = null;
    if (g.dx || g.dy) this.moveWhole(doc, g.group, g.dx, g.dy, 'Move');
    else doc.markPixels(null);
  }

  /** Moves a whole group as one undo step (nudges in a row as one), saying why when it can't. */
  private moveWhole(doc: Doc, group: GroupLayer, dx: number, dy: number, label: string, mergeKey?: string) {
    try {
      moveGroup(doc, group, dx, dy, label, mergeKey);
    } catch (err) {
      if (!(err instanceof OpError)) throw err;
      toast(err.message);
      doc.markPixels(null);
    }
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const d = this.drag;
    const doc = this.doc;
    if (!d?.float || !doc) return;
    const z = view.zoom;
    const o = view.toScreen(d.dx, d.dy);
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(z, z);
    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = '#fff';
    ctx.stroke(doc.selection.outline());
    ctx.setLineDash([4 / z, 4 / z]);
    ctx.strokeStyle = '#000';
    ctx.stroke(doc.selection.outline());
    ctx.restore();
  }
}
