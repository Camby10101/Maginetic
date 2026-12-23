import { alphaBounds, createCanvas, readPixels, resetCtx, type Ctx } from './canvas';
import { distanceTransform } from './edt';
import { inflate, intersect, snapOut, union, type Rect } from './geom';

export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect';

export interface SelSnapshot {
  bounds: Rect;
  data: ImageData;
}

/**
 * A soft selection mask: alpha 255 = fully selected. `bounds` is null when nothing is selected,
 * which tools treat as "the whole document is editable".
 */
export class Selection {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  bounds: Rect | null = null;
  version = 0;
  private outlineCache: { version: number; path: Path2D } | null = null;

  constructor(public width: number, public height: number) {
    const c = createCanvas(width, height, true);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
  }

  get active(): boolean {
    return this.bounds !== null;
  }

  private changed() {
    this.version++;
    this.outlineCache = null;
  }

  /** Replaces the backing canvas (doc resize); the content is cleared. */
  resize(w: number, h: number) {
    const c = createCanvas(w, h, true);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.width = w;
    this.height = h;
    this.bounds = null;
    this.changed();
  }

  clear() {
    if (!this.bounds) return;
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.bounds = null;
    this.changed();
  }

  selectAll() {
    resetCtx(this.ctx);
    this.ctx.fillStyle = '#fff';
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.bounds = { x: 0, y: 0, w: this.width, h: this.height };
    this.changed();
  }

  /** Combines a shape into the selection. `draw` fills the shape (any opaque color) on a blank ctx. */
  apply(draw: (ctx: Ctx) => void, shapeBounds: Rect | null, mode: SelMode, feather = 0) {
    const tmp = createCanvas(this.width, this.height);
    if (feather > 0) tmp.ctx.filter = `blur(${feather / 2}px)`;
    if (feather > 0) {
      // Blur filters need the shape on an intermediate canvas.
      const shape = createCanvas(this.width, this.height);
      shape.ctx.fillStyle = '#fff';
      shape.ctx.strokeStyle = '#fff';
      draw(shape.ctx);
      tmp.ctx.drawImage(shape.canvas, 0, 0);
      tmp.ctx.filter = 'none';
    } else {
      tmp.ctx.fillStyle = '#fff';
      tmp.ctx.strokeStyle = '#fff';
      draw(tmp.ctx);
    }
    const sb = shapeBounds ? inflate(snapOut(shapeBounds), Math.ceil(feather * 1.5) + 1) : null;
    this.combineCanvas(tmp.canvas, mode, sb);
  }

  /** Combines a full-size mask canvas (alpha = selection) using the given mode. */
  combineCanvas(mask: HTMLCanvasElement, mode: SelMode, hint: Rect | null) {
    const ctx = this.ctx;
    resetCtx(ctx);
    const had = this.bounds;
    if (mode === 'replace' || (!had && mode === 'add')) {
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.drawImage(mask, 0, 0);
    } else if (mode === 'add') {
      ctx.drawImage(mask, 0, 0);
    } else if (mode === 'subtract') {
      if (!had) return;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0);
    } else if (mode === 'intersect') {
      if (!had) return;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(mask, 0, 0);
    }
    resetCtx(ctx);
    let region: Rect | null;
    if (mode === 'replace' || (!had && mode === 'add')) region = hint;
    else if (mode === 'add') region = union(had, hint);
    else region = had;
    this.recomputeBounds(region);
  }

  /** Recomputes bounds by scanning alpha inside `region` (or the whole canvas). */
  recomputeBounds(region: Rect | null = null) {
    const docRect = { x: 0, y: 0, w: this.width, h: this.height };
    const r = region ? intersect(snapOut(region), docRect) : docRect;
    if (!r) {
      this.bounds = null;
      this.changed();
      return;
    }
    const data = readPixels(this.ctx, r);
    this.bounds = data ? alphaBounds(data, 0, r.x, r.y) : null;
    this.changed();
  }

  invert() {
    const ctx = this.ctx;
    resetCtx(ctx);
    const tmp = createCanvas(this.width, this.height);
    tmp.ctx.fillStyle = '#fff';
    tmp.ctx.fillRect(0, 0, this.width, this.height);
    if (this.bounds) {
      tmp.ctx.globalCompositeOperation = 'destination-out';
      tmp.ctx.drawImage(this.canvas, 0, 0);
    }
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(tmp.canvas, 0, 0);
    this.recomputeBounds(null);
  }

  /** Alpha (0..255) of the selection at a doc pixel; 255 everywhere when nothing is selected. */
  alphaAt(x: number, y: number): number {
    if (!this.bounds) return 255;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3];
  }

  /**
   * The selection cut at half strength, for commands that put down only palette colours: a soft edge would blend
   * them into in-between colours. Null when nothing is selected; the selection's own canvas when it has no soft edge.
   */
  crisp(): { canvas: HTMLCanvasElement; bounds: Rect } | null {
    if (!this.bounds) return null;
    const b = this.bounds;
    const img = this.ctx.getImageData(b.x, b.y, b.w, b.h);
    const d = img.data;
    let soft = false;
    for (let i = 3; i < d.length && !soft; i += 4) soft = d[i] !== 0 && d[i] !== 255;
    if (!soft) return { canvas: this.canvas, bounds: { ...b } };
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 128 ? 255 : 0;
    const c = createCanvas(this.width, this.height, true);
    c.ctx.putImageData(img, b.x, b.y);
    return { canvas: c.canvas, bounds: { ...b } };
  }

  snapshot(): SelSnapshot | null {
    if (!this.bounds) return null;
    const data = this.ctx.getImageData(this.bounds.x, this.bounds.y, this.bounds.w, this.bounds.h);
    return { bounds: { ...this.bounds }, data };
  }

  restore(snap: SelSnapshot | null) {
    resetCtx(this.ctx);
    this.ctx.clearRect(0, 0, this.width, this.height);
    if (snap) {
      this.ctx.putImageData(snap.data, snap.bounds.x, snap.bounds.y);
      this.bounds = { ...snap.bounds };
    } else {
      this.bounds = null;
    }
    this.changed();
  }

  // ---------- modify ----------

  feather(radius: number) {
    if (!this.bounds || radius <= 0) return;
    const tmp = createCanvas(this.width, this.height);
    tmp.ctx.filter = `blur(${radius / 2}px)`;
    tmp.ctx.drawImage(this.canvas, 0, 0);
    resetCtx(this.ctx);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.drawImage(tmp.canvas, 0, 0);
    this.recomputeBounds(inflate(this.bounds, Math.ceil(radius * 1.5) + 2));
  }

  /** Grows (r > 0) or shrinks (r < 0) the selection by r pixels using a distance transform. */
  grow(r: number) {
    if (!this.bounds || r === 0) return;
    const pad = Math.max(0, Math.ceil(r)) + 2;
    const docRect = { x: 0, y: 0, w: this.width, h: this.height };
    const region = intersect(inflate(this.bounds, pad), docRect)!;
    const img = this.ctx.getImageData(region.x, region.y, region.w, region.h);
    const n = region.w * region.h;
    const inside = new Uint8Array(n);
    for (let i = 0; i < n; i++) inside[i] = img.data[i * 4 + 3] >= 128 ? 1 : 0;
    const out = new Uint8ClampedArray(n * 4);
    if (r > 0) {
      // distance from each outside pixel to the nearest inside pixel
      const d = distanceTransform(inside, region.w, region.h, 1);
      for (let i = 0; i < n; i++) if (inside[i] || d[i] <= r * r) out[i * 4 + 3] = 255;
    } else {
      const outside = new Uint8Array(n);
      for (let i = 0; i < n; i++) outside[i] = inside[i] ? 0 : 1;
      // Pixels on the document edge are not shrunk from the edge side.
      const d = distanceTransform(outside, region.w, region.h, 1);
      const rr = r * r;
      for (let i = 0; i < n; i++) if (inside[i] && d[i] > rr) out[i * 4 + 3] = 255;
    }
    for (let i = 0; i < n; i++) {
      out[i * 4] = 255;
      out[i * 4 + 1] = 255;
      out[i * 4 + 2] = 255;
    }
    this.ctx.clearRect(region.x, region.y, region.w, region.h);
    this.ctx.putImageData(new ImageData(out, region.w, region.h), region.x, region.y);
    this.recomputeBounds(region);
  }

  /** Keeps only a band of `width` pixels around the selection edge. */
  border(width: number) {
    if (!this.bounds || width <= 0) return;
    const before = createCanvas(this.width, this.height);
    before.ctx.drawImage(this.canvas, 0, 0);
    const half = width / 2;
    this.grow(half);
    const outer = createCanvas(this.width, this.height);
    outer.ctx.drawImage(this.canvas, 0, 0);
    // shrink the original
    resetCtx(this.ctx);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.drawImage(before.canvas, 0, 0);
    this.recomputeBounds(null);
    this.grow(-half);
    const inner = createCanvas(this.width, this.height);
    inner.ctx.drawImage(this.canvas, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.drawImage(outer.canvas, 0, 0);
    this.ctx.globalCompositeOperation = 'destination-out';
    this.ctx.drawImage(inner.canvas, 0, 0);
    resetCtx(this.ctx);
    this.recomputeBounds(null);
  }

  /** Smooths jagged edges: blur then threshold. */
  smooth(radius: number) {
    if (!this.bounds || radius <= 0) return;
    const region = intersect(inflate(this.bounds, Math.ceil(radius) + 2), { x: 0, y: 0, w: this.width, h: this.height })!;
    const tmp = createCanvas(this.width, this.height);
    tmp.ctx.filter = `blur(${radius}px)`;
    tmp.ctx.drawImage(this.canvas, 0, 0);
    const img = tmp.ctx.getImageData(region.x, region.y, region.w, region.h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] >= 128 ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = a;
    }
    this.ctx.clearRect(region.x, region.y, region.w, region.h);
    this.ctx.putImageData(img, region.x, region.y);
    this.recomputeBounds(region);
  }

  /** Path2D outline (doc coords) along the 50% alpha boundary, for marching ants. */
  outline(): Path2D {
    if (this.outlineCache && this.outlineCache.version === this.version) return this.outlineCache.path;
    const path = new Path2D();
    if (this.bounds) {
      const b = this.bounds;
      const img = this.ctx.getImageData(b.x, b.y, b.w, b.h);
      buildOutline(path, img.data, b.w, b.h, b.x, b.y);
    }
    this.outlineCache = { version: this.version, path };
    return path;
  }
}

/** Adds boundary segments between selected (alpha >= 128) and unselected pixels to `path`. */
export function buildOutline(path: Path2D, d: Uint8ClampedArray, w: number, h: number, ox: number, oy: number) {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] >= 128;
  // horizontal edges: between row y-1 and row y
  for (let y = 0; y <= h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const edge = x < w && inside(x, y - 1) !== inside(x, y);
      if (edge && start < 0) start = x;
      else if (!edge && start >= 0) {
        path.moveTo(ox + start, oy + y);
        path.lineTo(ox + x, oy + y);
        start = -1;
      }
    }
  }
  // vertical edges: between column x-1 and column x
  for (let x = 0; x <= w; x++) {
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const edge = y < h && inside(x - 1, y) !== inside(x, y);
      if (edge && start < 0) start = y;
      else if (!edge && start >= 0) {
        path.moveTo(ox + x, oy + start);
        path.lineTo(ox + x, oy + y);
        start = -1;
      }
    }
  }
}
