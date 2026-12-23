// Keeps tilemap layers in step with their pixels. After every history step the cells that may
// have changed are worked out again (see tilemap.ts), and the change to the tiles rides along
// with the step, so undo and redo take the tiles back with the pixels. Tools, filters and
// transforms need not know about tilemaps at all.

import type { Doc } from './doc';
import { intersect, union, type Mat, type Rect } from './geom';
import { CompoundEntry, PixelEntry, type HistoryEntry, type HistoryRider, type PixelTarget } from './history';
import { applyCel, celOf, isRaster, RasterLayer } from './layer';
import { cellRect, gridValue, reconcile, renderTile, scaleTilemap, shiftTilemap, SHARED, type CelCheck, type Tilemap } from './tilemap';

interface CelId {
  canvas: HTMLCanvasElement | null;
  x: number;
  y: number;
}

/** What the last step left: the tilemap, and the cels it was worked out from. */
interface Known {
  tm: Tilemap | null;
  version: number;
  cels: Map<string, CelId>;
}

const known = new WeakMap<RasterLayer, Known>();

interface Cel {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
}

/** The map keys of a layer's cels: frame ids, or SHARED for a layer shared by every frame. */
export function celKeys(doc: Doc, l: RasterLayer): string[] {
  return l.animated ? doc.frames.map((f) => f.id) : [SHARED];
}

/** The key of the cel the layer holds now. */
export const loadedKey = (doc: Doc, l: RasterLayer) => (l.animated ? doc.loadedFrameId : SHARED);

function celFor(doc: Doc, l: RasterLayer, key: string): Cel | null {
  if (!l.animated || key === doc.loadedFrameId) return { canvas: l.canvas, ctx: l.ctx, x: l.x, y: l.y };
  const c = l.cels.get(key);
  return c ? { canvas: c.canvas, ctx: c.canvas.getContext('2d')!, x: c.x, y: c.y } : null;
}

/**
 * A layer's cel grown so it covers r (doc coords), for drawing whole tiles into it: a cel cut by a
 * cell's edge (a new frame grows only as far as what is drawn on it) still shows all of its tile.
 */
function coverCel(doc: Doc, l: RasterLayer, key: string, r: Rect): Cel | null {
  if (!l.animated || key === doc.loadedFrameId) {
    l.ensureCovers(r);
    return celFor(doc, l, key);
  }
  const c = l.cels.get(key);
  if (!c) return null;
  const b = { x: c.x, y: c.y, w: c.canvas.width, h: c.canvas.height };
  const inside = intersect(b, r);
  if (!inside || inside.w !== r.w || inside.h !== r.h) {
    // cels are never changed in place (history states share them): a grown copy takes its place
    const k = new RasterLayer('', 1, 1);
    applyCel(k, c, false);
    k.ensureCovers(r);
    l.cels.set(key, celOf(k));
  }
  return celFor(doc, l, key);
}

/** A check of every cell of a cel (see reconcile). */
function fullCheck(key: string, cel: Cel | null): CelCheck {
  return {
    key,
    bounds: cel ? { x: cel.x, y: cel.y, w: cel.canvas.width, h: cel.canvas.height } : { x: 0, y: 0, w: 0, h: 0 },
    read: (r) => cel!.ctx.getImageData(r.x - cel!.x, r.y - cel!.y, r.w, r.h),
    full: true,
  };
}

function remember(doc: Doc, l: RasterLayer, version: number) {
  const cels = new Map<string, CelId>();
  for (const key of celKeys(doc, l)) {
    const c = celFor(doc, l, key);
    cels.set(key, c ? { canvas: c.canvas, x: c.x, y: c.y } : { canvas: null, x: 0, y: 0 });
  }
  known.set(l, { tm: l.tilemap, version, cels });
}

/**
 * Brings a layer's tiles in step with its pixels outside history, for a document being put together
 * (opening a file): cells that match keep their tiles, the rest are worked out afresh.
 */
export function verifyTilemap(doc: Doc, l: RasterLayer) {
  if (!l.tilemap) return;
  const keys = celKeys(doc, l);
  l.tilemap = reconcile(l.tilemap, keys.map((key) => fullCheck(key, celFor(doc, l, key))), new Set(keys)).tilemap;
  remember(doc, l, l.version);
}

/**
 * True when the layer's tiles show exactly its pixels, and nothing past the edges of its cels:
 * then the tiles alone can stand for the layer (an Aseprite tilemap).
 */
export function tilemapInStep(doc: Doc, l: RasterLayer): boolean {
  const tm = l.tilemap;
  if (!tm) return false;
  const keys = celKeys(doc, l);
  if (reconcile(tm, keys.map((key) => fullCheck(key, celFor(doc, l, key))), new Set(keys)).tilemap !== tm) return false;
  for (const key of keys) {
    const cel = celFor(doc, l, key);
    const g = tm.maps.get(key);
    if (!g) continue;
    if (!cel) return false;
    const cb = { x: cel.x, y: cel.y, w: cel.canvas.width, h: cel.canvas.height };
    for (let row = g.y; row < g.y + g.h; row++) {
      for (let col = g.x; col < g.x + g.w; col++) {
        const v = gridValue(g, col, row);
        if (!v) continue;
        const cr = cellRect(tm, col, row);
        const inside = intersect(cr, cb);
        if (inside && inside.w === cr.w && inside.h === cr.h) continue;
        // a cell cut by the cel's edge: what falls outside must be clear
        const px = renderTile(tm, v);
        for (let y = 0; y < cr.h; y++) {
          for (let x = 0; x < cr.w; x++) {
            const p = { x: cr.x + x, y: cr.y + y };
            const inCel = !!inside && p.x >= inside.x && p.y >= inside.y && p.x < inside.x + inside.w && p.y < inside.y + inside.h;
            if (!inCel && px[(y * cr.w + x) * 4 + 3]) return false;
          }
        }
      }
    }
  }
  return true;
}

/** A stroke of the Tile Stamp tool: pixels like any edit, plus the tiles it put down. */
export class TileStampEntry extends PixelEntry {
  constructor(
    label: string,
    target: PixelTarget,
    rect: Rect,
    before: ImageData,
    after: ImageData,
    readonly layer: RasterLayer,
    /** Tile values stamped, by cellKey. */
    readonly hints: ReadonlyMap<number, number>,
    icon?: string,
  ) {
    super(label, target, rect, before, after, icon);
  }
}

/** Pixels the tiles changed in a cel: an edit in Manual mode carried to the tile's other uses. */
interface Patch {
  key: string;
  rect: Rect;
  before: ImageData;
  after: ImageData;
}

class TileRider implements HistoryRider {
  constructor(
    private doc: Doc,
    readonly layer: RasterLayer,
    private before: Tilemap | null,
    public after: Tilemap | null,
    readonly patches: Patch[],
  ) {}
  get bytes() {
    let b = 0;
    for (const p of this.patches) b += p.before.data.length + p.after.data.length;
    const t = this.after?.tiles.length ?? 0;
    const s = this.before?.tiles.length ?? 0;
    if (this.after && t > s) b += (t - s) * this.after.tileW * this.after.tileH * 4;
    return b;
  }
  undo() {
    for (let i = this.patches.length - 1; i >= 0; i--) putPatch(this.doc, this.layer, this.patches[i], this.patches[i].before);
    this.set(this.before, this.after);
  }
  redo() {
    for (const p of this.patches) putPatch(this.doc, this.layer, p, p.after);
    this.set(this.after, this.before);
  }
  private set(tm: Tilemap | null, was: Tilemap | null) {
    this.layer.tilemap = tm;
    const k = known.get(this.layer);
    if (k) k.tm = tm;
    else known.set(this.layer, { tm, version: -1, cels: new Map() });
    // the layer turning into a tilemap or back shows in the layers panel and the grid
    if (!tm !== !was || tm?.tileW !== was?.tileW || tm?.tileH !== was?.tileH) this.doc.structureChanged();
  }
}

function putPatch(doc: Doc, l: RasterLayer, p: Patch, img: ImageData) {
  // (undoing a step before this one may have put back a smaller canvas)
  const cel = coverCel(doc, l, p.key, p.rect);
  if (!cel) return;
  cel.ctx.putImageData(img, p.rect.x - cel.x, p.rect.y - cel.y);
  if (p.key === loadedKey(doc, l)) {
    l.touch();
    doc.markPixels(p.rect);
  } else {
    doc.touchFrames();
  }
}

/** Notes a layer's tilemap as it stands, before code changes it (the next step then records the change). */
function note(l: RasterLayer) {
  if (!known.has(l)) known.set(l, { tm: l.tilemap, version: -1, cels: new Map() });
}

/** Changes a layer's tilemap inside an edit that pushes its own history step (merge, canvas size...). */
export function changeTilemap(l: RasterLayer, tm: Tilemap | null) {
  note(l);
  l.tilemap = tm;
}

/** Sets a layer's tilemap as one undoable step: the tiles are worked out from the pixels as it is pushed. */
export function setTilemap(doc: Doc, l: RasterLayer, tm: Tilemap | null, label: string, icon = 'tile') {
  if (l.tilemap === tm) return;
  changeTilemap(l, tm);
  doc.structureChanged();
  doc.record(label, () => {}, () => {}, 0, icon);
}

/** Moves the tile grids with the pixels, inside a structural edit (canvas size, crop). */
export function shiftTilemaps(doc: Doc, dx: number, dy: number) {
  for (const l of doc.layers) if (isRaster(l) && l.tilemap) changeTilemap(l, shiftTilemap(l.tilemap, dx, dy));
}

/**
 * Scales the tiles with the image, inside a structural edit (image size), when m is a plain scale
 * that keeps the tile size whole. Otherwise the tiles are worked out again from the new pixels.
 */
export function transformTilemaps(doc: Doc, m: Mat) {
  if (Math.abs(m[1]) > 1e-9 || Math.abs(m[2]) > 1e-9 || !(m[0] > 0) || !(m[3] > 0) || !Number.isInteger(m[4]) || !Number.isInteger(m[5])) return;
  for (const l of doc.layers) {
    if (!isRaster(l) || !l.tilemap) continue;
    const s = scaleTilemap(l.tilemap, m[0], m[3]);
    if (s) changeTilemap(l, shiftTilemap(s, m[4], m[5]));
  }
}

/** What a step did to a layer's pixels in place: rects painted, or a stroke of stamped tiles. */
function editsOf(e: HistoryEntry, l: RasterLayer, out: { rects: Rect[]; stamp: TileStampEntry | null }) {
  try {
    if (e instanceof TileStampEntry) {
      if (e.layer === l && e.target.ctx() === l.ctx) out.stamp = e;
    } else if (e instanceof PixelEntry) {
      if (e.target.ctx() === l.ctx) out.rects.push(e.rect);
    } else if (e instanceof CompoundEntry) {
      for (const p of e.parts) editsOf(p, l, out);
    }
  } catch {
    // a target that is gone (a deleted mask) is not this layer's pixels
  }
  return out;
}

/** History hook: brings every tilemap layer in step after step e (see History.settle). */
export function settleTilemaps(doc: Doc, e: HistoryEntry, merged: boolean) {
  for (const l of doc.layers) {
    if (!isRaster(l)) continue;
    const k = known.get(l);
    if (!l.tilemap && !k?.tm) continue;
    settleLayer(doc, l, k, e, merged);
  }
}

function settleLayer(doc: Doc, l: RasterLayer, k: Known | undefined, e: HistoryEntry, merged: boolean) {
  const start = l.tilemap;
  // a layer seen for the first time (new, duplicated, opened) comes with its tiles
  const before = k ? k.tm : start;
  const keys = celKeys(doc, l);
  const loaded = loadedKey(doc, l);
  let tm = start;
  let patches: Patch[] = [];
  const edits = editsOf(e, l, { rects: [], stamp: null });
  if (start) {
    const everything = !k || start !== k.tm;
    const checks: CelCheck[] = [];
    for (const key of keys) {
      const cel = celFor(doc, l, key);
      const id = k?.cels.get(key);
      const same = !!id && (cel ? id.canvas === cel.canvas && id.x === cel.x && id.y === cel.y : !id.canvas);
      const here = key === loaded;
      const painted = here && (edits.rects.length > 0 || !!edits.stamp);
      const full = everything || !same || (here && !painted && l.version !== k!.version);
      if (!full && !painted) continue;
      let area: Rect | null = null;
      if (painted) area = edits.stamp ? edits.stamp.rect : edits.rects.reduce<Rect | null>((a, r) => union(a, r), null);
      checks.push({ ...fullCheck(key, cel), full, area, how: edits.stamp ? 'place' : 'edit', hints: edits.stamp?.hints });
    }
    const live = new Set(keys);
    if (checks.length || [...start.maps.keys()].some((key) => !live.has(key))) {
      const r = reconcile(start, checks, live);
      tm = r.tilemap;
      if (r.writes.length) patches = drawWrites(doc, l, tm, r.writes);
    }
    l.tilemap = tm;
  }
  if (tm !== before || patches.length) {
    const riders = (e.riders ??= []);
    const mine = riders.find((r): r is TileRider => r instanceof TileRider && r.layer === l);
    if (mine && merged) {
      mine.after = tm;
      mine.patches.push(...patches);
    } else {
      riders.push(new TileRider(doc, l, before, tm, patches));
    }
  }
  // a pixel edit marks its layer changed just after it is pushed
  const touching = edits.rects.length > 0 || !!edits.stamp;
  remember(doc, l, l.version + (touching ? 1 : 0));
}

/** Draws the listed cells from the tiles (Manual mode carrying an edit to the tile's other uses). */
function drawWrites(doc: Doc, l: RasterLayer, tm: Tilemap, writes: { key: string; col: number; row: number }[]): Patch[] {
  const byKey = new Map<string, { col: number; row: number }[]>();
  for (const w of writes) {
    const list = byKey.get(w.key);
    if (list) list.push(w);
    else byKey.set(w.key, [w]);
  }
  const patches: Patch[] = [];
  const loaded = loadedKey(doc, l);
  for (const [key, list] of byKey) {
    let area: Rect | null = null;
    for (const w of list) area = union(area, cellRect(tm, w.col, w.row));
    // the whole of each cell, so the edit reaches the parts of the tile past the cel's edge too
    const cel = area && coverCel(doc, l, key, area);
    if (!area || !cel) continue;
    const a = area;
    const before = cel.ctx.getImageData(a.x - cel.x, a.y - cel.y, a.w, a.h);
    const img = new ImageData(new Uint8ClampedArray(before.data), a.w, a.h);
    const g = tm.maps.get(key);
    const rowBytes = tm.tileW * 4;
    for (const w of list) {
      const cr = cellRect(tm, w.col, w.row);
      const px = renderTile(tm, gridValue(g, w.col, w.row));
      for (let y = 0; y < cr.h; y++) img.data.set(px.subarray(y * rowBytes, (y + 1) * rowBytes), ((cr.y + y - a.y) * a.w + (cr.x - a.x)) * 4);
    }
    cel.ctx.putImageData(img, a.x - cel.x, a.y - cel.y);
    const after = cel.ctx.getImageData(a.x - cel.x, a.y - cel.y, a.w, a.h);
    patches.push({ key, rect: a, before, after });
    if (key === loaded) {
      l.touch();
      doc.markPixels(a);
    } else {
      doc.touchFrames();
    }
  }
  return patches;
}
