import { createCanvas, resetCtx, scratchCanvas, type Ctx } from './canvas';
import type { Doc, GroupFloatLive, LiveEdit, StrokeLive } from './doc';
import { anyEffect, applyOverlay, decorate, effectReach, type FxOptions, type LayerEffects } from './effects';
import { inflate, intersect, union, type Rect } from './geom';
import { hasTree, isInside } from './groups';
import { blendOp, isGroup, isRaster, maskOrigin, type AdjustmentLayer, type GroupLayer, type Layer, type RasterLayer } from './layer';
import type { Selection } from './selection';
import { modeState, previewOnPalette } from './indexsync';
import { zOf, zOrder } from './zindex';

/**
 * Applies an adjustment layer to the composite inside rect `r`. Returns a canvas whose top-left
 * r.w x r.h pixels are the final result (opacity, mask and blend already applied).
 */
export type AdjustHook = (
  composite: HTMLCanvasElement,
  r: Rect,
  layer: AdjustmentLayer,
  mask: { source: CanvasImageSource; x: number; y: number } | null,
) => CanvasImageSource | null;

/**
 * Draws a stroke buffer onto a context whose transform maps doc coords to its pixels.
 * Shared by the live preview and the final commit, so both always match.
 */
export function applyStroke(ctx: Ctx, live: StrokeLive, r: Rect, selection: Selection) {
  let src: CanvasImageSource = live.buffer;
  let sx = r.x, sy = r.y;
  if (live.clip && selection.active) {
    const c = scratchCanvas('stroke-clip', r.w, r.h);
    c.ctx.clearRect(0, 0, r.w, r.h);
    c.ctx.drawImage(live.buffer, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    c.ctx.globalCompositeOperation = 'destination-in';
    c.ctx.drawImage(live.clipCanvas ?? selection.canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    c.ctx.globalCompositeOperation = 'source-over';
    src = c.canvas;
    sx = 0;
    sy = 0;
  }
  ctx.save();
  if (live.mode === 'mask') {
    ctx.globalAlpha = live.opacity;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
    if (live.maskValue > 0) {
      ctx.globalAlpha = live.opacity * live.maskValue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
    }
  } else {
    ctx.globalAlpha = live.opacity;
    ctx.globalCompositeOperation =
      live.mode === 'erase' ? 'destination-out' : live.mode === 'paint-atop' ? 'source-atop' : 'source-over';
    ctx.drawImage(src, sx, sy, r.w, r.h, r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

/** Where layers are drawn: the compositor's canvas, or a buffer covering the region being rendered. */
interface Target {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  /** Doc coords of the canvas's top-left pixel. The context's transform maps doc coords onto it. */
  ox: number;
  oy: number;
}

/** A mask's pixels and where their top-left sits, in doc coords. */
type MaskSrc = { source: CanvasImageSource; x: number; y: number };

/** Draws region R (doc coords) of `src` onto the same region of `dst`. */
function blit(dst: Target, src: Target, R: Rect, alpha: number, op: GlobalCompositeOperation) {
  const c = dst.ctx;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = alpha;
  c.globalCompositeOperation = op;
  c.drawImage(src.canvas, R.x - src.ox, R.y - src.oy, R.w, R.h, R.x - dst.ox, R.y - dst.oy, R.w, R.h);
  c.restore();
}

/** Each group's layers (null: the top level), bottom to top. A parent missing from the list counts as the top level. */
function treeOf(layers: readonly Layer[]): Map<GroupLayer | null, Layer[]> {
  const inDoc = new Set(layers);
  const kids = new Map<GroupLayer | null, Layer[]>();
  for (const l of layers) {
    const p = l.parent && inDoc.has(l.parent) ? l.parent : null;
    const k = kids.get(p);
    if (k) k.push(l);
    else kids.set(p, [l]);
  }
  return kids;
}

/** Buffers in use while groups and clipping masks render: one key each, so nested ones never share a canvas. */
let buffers = 0;

/** Composites all visible layers of a document, re-rendering only dirty regions. */
export class Compositor {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  version = 0;
  private dirty: Rect | null = null;
  static adjustHook: AdjustHook | null = null;
  /** Draws live edits (strokes, previews). Off for renders of other frames. */
  private useLive: boolean;
  /** When set, only layers it accepts are drawn. */
  only: ((l: Layer) => boolean) | null = null;
  /** Draws reference layers: on for the canvas view, off for renders that end up in files. */
  private refs: boolean;
  /** Each group's layers (null: the top level), bottom to top, while a render of a document with groups runs. */
  private kids: Map<GroupLayer | null, Layer[]> | null = null;

  constructor(private doc: Doc, opts: { live?: boolean; refs?: boolean } = {}) {
    this.useLive = opts.live ?? true;
    this.refs = opts.refs ?? true;
    const c = createCanvas(doc.width, doc.height);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.dirty = doc.rect;
  }

  resize() {
    const c = createCanvas(this.doc.width, this.doc.height);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.dirty = this.doc.rect;
  }

  invalidate(r: Rect | null) {
    // layer effects reach past the pixels that changed
    const m = r ? this.reach() : 0;
    if (r && m) r = inflate(r, m);
    this.dirty = r ? union(this.dirty, r) : this.doc.rect;
  }

  /** The farthest any layer's effects (with those of the groups around it) reach past its pixels. */
  private reach(): number {
    let m = 0;
    for (const l of this.doc.layers) {
      let k = 0;
      for (let x: Layer | null = l; x; x = x.parent) {
        const fx = this.fxOf(x);
        if (fx) k += effectReach(fx);
      }
      m = Math.max(m, k);
    }
    return m;
  }

  /** The layer's effects when any are switched on (adjustment layers have none). */
  private fxOf(l: Layer): LayerEffects | null {
    return l.kind !== 'adjustment' && anyEffect(l.effects) ? l.effects : null;
  }

  /** Effects in an Indexed Color or Grayscale document keep to its colors, solid or clear. */
  private fxOpts(): FxOptions {
    const mode = modeState(this.doc);
    return mode ? { color: (c) => mode.color(c), hard: true } : {};
  }

  /**
   * Puts a layer's effects on what buffer B holds over S: 'overlay' colors its pixels, 'around' adds the shadow and
   * glow under them and the outline over them, 'all' does both.
   */
  private applyFx(B: Target, S: Rect, fx: LayerEffects, which: 'all' | 'overlay' | 'around') {
    const x = S.x - B.ox, y = S.y - B.oy;
    const img = B.ctx.getImageData(x, y, S.w, S.h);
    const opts = this.fxOpts();
    if (which !== 'around') applyOverlay(img, fx.overlay, opts);
    if (which !== 'overlay') decorate(img, fx, opts);
    B.ctx.putImageData(img, x, y);
  }

  get isDirty() {
    return this.dirty !== null;
  }

  /** Re-renders the dirty region. Returns the region rendered, or null if nothing changed. */
  render(): Rect | null {
    if (!this.dirty) return null;
    const R0 = intersect(this.dirty, this.doc.rect);
    this.dirty = null;
    if (!R0) return null;
    const R = { x: Math.floor(R0.x), y: Math.floor(R0.y), w: Math.ceil(R0.x + R0.w) - Math.floor(R0.x), h: Math.ceil(R0.y + R0.h) - Math.floor(R0.y) };
    const ctx = this.ctx;
    resetCtx(ctx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(R.x, R.y, R.w, R.h);
    ctx.clip();
    ctx.clearRect(R.x, R.y, R.w, R.h);
    const main: Target = { canvas: this.canvas, ctx, ox: 0, oy: 0 };
    const layers = this.doc.layers;
    if (!hasTree(layers)) {
      // no groups and no clipping: every layer straight onto the canvas, as it always was
      for (const layer of this.zList(layers)) if (this.shows(layer)) this.drawLayer(main, layer, R);
    } else {
      this.kids = treeOf(layers);
      try {
        this.drawList(main, this.kids.get(null) ?? [], R);
      } finally {
        this.kids = null;
      }
    }
    ctx.restore();
    this.version++;
    return R;
  }

  /**
   * Draws only `list` (layers of one group, bottom to top, with what's inside them and clipped onto them) onto the
   * cleared canvas, over the whole document: for merging a group or turning one into pixels.
   */
  renderList(list: readonly Layer[]): HTMLCanvasElement {
    const ctx = this.ctx;
    resetCtx(ctx);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.kids = treeOf(this.doc.layers);
    try {
      this.drawList({ canvas: this.canvas, ctx, ox: 0, oy: 0 }, list, this.doc.rect);
    } finally {
      this.kids = null;
    }
    // the canvas no longer shows the document
    this.dirty = this.doc.rect;
    this.version++;
    return this.canvas;
  }

  /**
   * Whether a layer takes part in this render: visible, not a reference layer where those are left out, and
   * accepted by `only` (a group is when anything inside it is).
   */
  private shows(l: Layer): boolean {
    if (!l.visible || (l.reference && !this.refs)) return false;
    if (!this.only) return true;
    if (isGroup(l)) return (this.kids?.get(l) ?? []).some((k) => this.shows(k));
    return this.only(l);
  }

  private drawLayer(t: Target, l: Layer, R: Rect) {
    if (isRaster(l)) this.drawRaster(t, l, R);
    else if (isGroup(l)) this.drawGroup(t, l, R);
    else this.drawAdjustment(t, l, R);
  }

  /**
   * Sibling layers in the order they draw on the frame the layers hold: moved by their cels' z-indexes (see zindex.ts).
   * The list itself when no cel there has one, so documents without z-indexes take the plain path.
   */
  private zList(list: readonly Layer[]): readonly Layer[] {
    const id = this.doc.loadedFrameId;
    return list.some((l) => isRaster(l) && l.celZ.size > 0) ? zOrder(list, (l) => zOf(l, id)) : list;
  }

  /** Draws one group's layers (or the top level's), bottom to top, taking clipping masks and z-indexes into account. */
  private drawList(t: Target, all: readonly Layer[], R: Rect) {
    const list = this.zList(all);
    for (let i = 0; i < list.length; i++) {
      const base = list[i];
      let j = i + 1;
      // the clipped layers resting on this one (a clipped layer met here has nothing under it: it draws as usual)
      if (!base.clip) while (j < list.length && list[j].clip) j++;
      if (j === i + 1) {
        if (this.shows(base)) this.drawLayer(t, base, R);
        continue;
      }
      this.drawClipping(t, base, list.slice(i + 1, j), R);
      i = j - 1;
    }
  }

  /** The live edit on this layer itself (a stroke, a preview, floating pixels), if any. */
  private liveFor(l: Layer): LiveEdit | null {
    const live = this.useLive ? this.doc.live : null;
    return live && live.layer === l ? live : null;
  }

  /** The group being moved or transformed that this layer is (or sits inside), if any. */
  private groupFloat(l: Layer): GroupFloatLive | null {
    const live = this.useLive ? this.doc.live : null;
    return live && live.kind === 'group-float' && (live.layer === l || isInside(l, live.layer)) ? live : null;
  }

  /**
   * Draws a pixel or type layer onto t: its pixels, with live edits and its mask, at `alpha` with composite
   * operation `op` (its own opacity and blend mode unless a clipping mask says otherwise).
   */
  private drawRaster(t: Target, layer: RasterLayer, R: Rect, alpha = layer.opacity * layer.celOpacity, op = blendOp(layer.blend), effects = true) {
    const fx = effects ? this.fxOf(layer) : null;
    if (fx) return this.drawRasterFx(t, layer, R, alpha, op, fx);
    const doc = this.doc;
    const live = this.liveFor(layer);
    const gf = this.groupFloat(layer);
    const ctx = t.ctx;
    const hasMask = !!(layer.mask && layer.mask.enabled);
    const lb = layer.bounds();
    const r = live?.kind === 'float' || gf ? R : intersect(R, lb);
    if (!r) return;

    if (!hasMask && !live && !gf) {
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = op;
      ctx.drawImage(layer.canvas, r.x - layer.x, r.y - layer.y, r.w, r.h, r.x, r.y, r.w, r.h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    // The layer's own pixels as they show right now, in a buffer. (Layers with effects come through drawRasterFx.)
    const b = scratchCanvas('comp-layer', r.w, r.h);
    const tctx = b.ctx;
    tctx.clearRect(0, 0, r.w, r.h);
    tctx.setTransform(1, 0, 0, 1, -r.x, -r.y);

    if (gf) {
      // inside a group being moved or transformed: through the group's matrix
      tctx.save();
      tctx.transform(...gf.matrix);
      tctx.imageSmoothingEnabled = gf.smooth;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(layer.canvas, layer.x, layer.y);
      tctx.restore();
    } else if (live?.kind === 'replace' && live.target === 'layer') {
      tctx.drawImage(live.canvas, layer.x, layer.y);
    } else if (live?.kind === 'float' && live.base) {
      tctx.drawImage(live.base, layer.x, layer.y);
    } else if (!(live?.kind === 'float' && live.hideLayer)) {
      tctx.drawImage(layer.canvas, layer.x, layer.y);
    }
    if (live?.kind === 'stroke' && live.target === 'layer') applyStroke(tctx, live, r, doc.selection);

    let floatMask: HTMLCanvasElement | null = null;
    if (live?.kind === 'float') {
      if (live.result) tctx.drawImage(live.result.canvas, live.result.x, live.result.y);
      else {
        tctx.save();
        tctx.transform(...live.matrix);
        tctx.imageSmoothingEnabled = live.smooth;
        tctx.imageSmoothingQuality = 'high';
        tctx.drawImage(live.canvas, 0, 0);
        tctx.restore();
      }
      floatMask = live.maskCanvas ?? null;
    }
    // in Indexed Color the edit shows on the palette, as it will land
    if (live && (live.kind === 'float' || (live.kind !== 'group-float' && live.target === 'layer'))) previewOnPalette(tctx, r, layer, doc);

    if (hasMask) {
      const mo = maskOrigin(layer);
      let src: CanvasImageSource = layer.mask!.canvas;
      let mx = mo.x, my = mo.y;
      if (live?.kind === 'replace' && live.target === 'mask') src = live.canvas;
      if (live?.kind === 'stroke' && live.target === 'mask') {
        const m = scratchCanvas('comp-mask', r.w, r.h);
        m.ctx.clearRect(0, 0, r.w, r.h);
        m.ctx.setTransform(1, 0, 0, 1, -r.x, -r.y);
        m.ctx.drawImage(layer.mask!.canvas, mo.x, mo.y);
        applyStroke(m.ctx, live, r, doc.selection);
        m.ctx.setTransform(1, 0, 0, 1, 0, 0);
        src = m.canvas;
        mx = r.x;
        my = r.y;
      }
      tctx.globalCompositeOperation = 'destination-in';
      if (floatMask && live?.kind === 'float' && live.result?.mask) {
        tctx.drawImage(live.result.mask, live.result.x, live.result.y);
      } else if (floatMask && live?.kind === 'float') {
        tctx.save();
        tctx.transform(...live.matrix);
        tctx.drawImage(floatMask, 0, 0);
        tctx.restore();
      } else if (gf) {
        tctx.save();
        tctx.transform(...gf.matrix);
        tctx.imageSmoothingEnabled = gf.smooth;
        tctx.drawImage(src, mx, my);
        tctx.restore();
      } else {
        tctx.drawImage(src, mx, my);
      }
      tctx.globalCompositeOperation = 'source-over';
    }
    tctx.setTransform(1, 0, 0, 1, 0, 0);

    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = op;
    ctx.drawImage(b.canvas, 0, 0, r.w, r.h, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * A pixel or type layer with effects: its pixels (with live edits and mask) drawn by themselves into a buffer that
   * reaches past them, the effects made from what shows, and the lot put onto t at `alpha` with operation `op`.
   */
  private drawRasterFx(t: Target, layer: RasterLayer, R: Rect, alpha: number, op: GlobalCompositeOperation, fx: LayerEffects) {
    const m = effectReach(fx);
    // a layer being moved or transformed can show anywhere
    const anywhere = this.liveFor(layer)?.kind === 'float' || !!this.groupFloat(layer);
    const O = anywhere ? R : intersect(R, inflate(layer.bounds(), m));
    if (!O) return;
    const S = inflate(O, m);
    const B = this.take(S);
    try {
      this.drawRaster(B, layer, S, 1, 'source-over', false);
      this.applyFx(B, S, fx, 'all');
      blit(t, B, O, alpha, op);
    } finally {
      this.give();
    }
  }

  /**
   * A group's or adjustment layer's mask (document-sized, at 0,0) as it shows right now, a stroke, a preview or
   * a group transform in progress included. null when it has no mask switched on.
   */
  private docMask(l: Layer, R: Rect): MaskSrc | null {
    if (!l.mask || !l.mask.enabled) return null;
    const live = this.liveFor(l);
    let mask: MaskSrc = { source: l.mask.canvas, x: 0, y: 0 };
    if (live?.kind === 'replace' && live.target === 'mask') mask.source = live.canvas;
    if (live?.kind === 'stroke' && live.target === 'mask') {
      const m = scratchCanvas('adj-mask', R.w, R.h);
      m.ctx.clearRect(0, 0, R.w, R.h);
      m.ctx.setTransform(1, 0, 0, 1, -R.x, -R.y);
      m.ctx.drawImage(l.mask.canvas, 0, 0);
      applyStroke(m.ctx, live, R, this.doc.selection);
      m.ctx.setTransform(1, 0, 0, 1, 0, 0);
      mask = { source: m.canvas, x: R.x, y: R.y };
    }
    const gf = this.groupFloat(l);
    if (gf) {
      // the mask goes along with its group; past its edges it reveals, as masks do
      const m = scratchCanvas('comp-gmask', R.w, R.h);
      m.ctx.clearRect(0, 0, R.w, R.h);
      m.ctx.fillStyle = '#000';
      m.ctx.fillRect(0, 0, R.w, R.h);
      m.ctx.setTransform(1, 0, 0, 1, -R.x, -R.y);
      m.ctx.transform(...gf.matrix);
      m.ctx.globalCompositeOperation = 'destination-out';
      m.ctx.fillRect(0, 0, this.doc.width, this.doc.height);
      m.ctx.globalCompositeOperation = 'source-over';
      m.ctx.imageSmoothingEnabled = gf.smooth;
      m.ctx.drawImage(mask.source, mask.x, mask.y);
      m.ctx.setTransform(1, 0, 0, 1, 0, 0);
      mask = { source: m.canvas, x: R.x, y: R.y };
    }
    return mask;
  }

  private drawAdjustment(t: Target, layer: AdjustmentLayer, R: Rect) {
    const hook = Compositor.adjustHook;
    if (!hook || layer.opacity <= 0) return;
    const m = this.docMask(layer, R);
    // the hook works in t's own pixels
    const mask = m && { source: m.source, x: m.x - t.ox, y: m.y - t.oy };
    const out = hook(t.canvas, { x: R.x - t.ox, y: R.y - t.oy, w: R.w, h: R.h }, layer, mask);
    if (!out) return;
    const ctx = t.ctx;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(out, 0, 0, R.w, R.h, R.x, R.y, R.w, R.h);
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * A group. Pass Through draws its layers straight onto what's below, as if there were no group; any other
   * mode, Normal included, puts them together on their own first, so their blend modes (and adjustment layers)
   * reach only each other.
   */
  private drawGroup(t: Target, g: GroupLayer, R: Rect) {
    const list = this.kids?.get(g) ?? [];
    // (with effects, a Pass Through group is put together on its own, like Normal, to make them from)
    if (g.blend === 'pass-through' && !this.fxOf(g)) {
      if (g.opacity >= 1 && !(g.mask && g.mask.enabled)) this.drawList(t, list, R);
      // its opacity and mask fade between what was below before and after its layers went on
      else this.mixed(t, R, g.opacity, g, () => this.drawList(t, list, R));
      return;
    }
    const G = this.groupBuffer(g, R);
    try {
      blit(t, G, R, g.opacity, blendOp(g.blend));
    } finally {
      this.give();
    }
  }

  /**
   * A group's layers put together on their own, with its mask and effects, in a buffer covering R (and, with effects,
   * as far past it as they reach). Hand it back with give().
   */
  private groupBuffer(g: GroupLayer, R: Rect): Target {
    const fx = this.fxOf(g);
    const S = fx ? inflate(R, effectReach(fx)) : R;
    const G = this.take(S);
    try {
      this.drawGroupContents(G, g, S);
      if (fx) this.applyFx(G, S, fx, 'all');
    } catch (err) {
      this.give();
      throw err;
    }
    return G;
  }

  /** A group's layers put together on their own into the empty buffer G, with the group's mask. */
  private drawGroupContents(G: Target, g: GroupLayer, R: Rect) {
    this.drawList(G, this.kids?.get(g) ?? [], R);
    const m = this.docMask(g, R);
    if (!m) return;
    const c = G.ctx;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(m.source, R.x - m.x, R.y - m.y, R.w, R.h, R.x - G.ox, R.y - G.oy, R.w, R.h);
    c.restore();
  }

  /**
   * Runs draw() on t, then fades between t before and after by opacity times `maskLayer`'s mask: a Pass Through
   * group's opacity and mask, and the layers clipped onto an adjustment layer.
   */
  private mixed(t: Target, R: Rect, opacity: number, maskLayer: Layer, draw: () => void) {
    const B = this.take(R);
    try {
      blit(B, t, R, 1, 'copy');
      draw();
      // (the mask is read after draw(), which may use the same scratch canvases on the way)
      const m = this.docMask(maskLayer, R);
      const w = scratchCanvas('comp-weight', R.w, R.h);
      w.ctx.clearRect(0, 0, R.w, R.h);
      w.ctx.globalAlpha = opacity;
      if (m) w.ctx.drawImage(m.source, R.x - m.x, R.y - m.y, R.w, R.h, 0, 0, R.w, R.h);
      else {
        w.ctx.fillStyle = '#000';
        w.ctx.fillRect(0, 0, R.w, R.h);
      }
      w.ctx.globalAlpha = 1;
      const W: Target = { canvas: w.canvas, ctx: w.ctx, ox: R.x, oy: R.y };
      // after x weight + before x (1 - weight)
      blit(t, W, R, 1, 'destination-in');
      blit(B, W, R, 1, 'destination-out');
      blit(t, B, R, 1, 'lighter');
    } finally {
      this.give();
    }
  }

  /**
   * A clipping mask: a base layer with the layers clipped onto it, which show only where the base has pixels.
   * As in Photoshop, they're put together on their own and drawn with the base's opacity and blend mode, and
   * they hide along with the base.
   */
  private drawClipping(t: Target, base: Layer, run: Layer[], R: Rect) {
    if (!base.visible) return;
    const clipped = run.filter((l) => this.shows(l));
    const baseIn = this.shows(base);
    if (!clipped.length) {
      if (baseIn) this.drawLayer(t, base, R);
      return;
    }
    if (base.kind === 'adjustment') {
      // An adjustment layer has no pixels of its own: what's clipped onto it shows wherever its mask does.
      if (baseIn) this.drawAdjustment(t, base, R);
      const drawClipped = () => {
        for (const l of clipped) this.drawLayer(t, l, R);
      };
      if (base.mask && base.mask.enabled) this.mixed(t, R, 1, base, drawClipped);
      else drawClipped();
      return;
    }
    // the base's effects draw with it, made from its own pixels: what's clipped onto it keeps to those, not to them
    const fx = baseIn ? this.fxOf(base) : null;
    const S = fx ? inflate(R, effectReach(fx)) : R;
    const T = this.take(S);
    try {
      // the base by itself: its pixels, mask and cel opacity, before its own opacity and blend mode
      if (isGroup(base)) this.drawGroupContents(T, base, S);
      else this.drawRaster(T, base, S, base.celOpacity, 'source-over', false);
      if (baseIn) {
        // its color overlay goes on its own pixels, under the clipped layers; the shadow, glow and outline around the lot
        if (fx) this.applyFx(T, S, fx, 'overlay');
        for (const l of clipped) this.drawAtop(T, l, S);
        if (fx) this.applyFx(T, S, fx, 'around');
        blit(t, T, R, base.opacity, blendOp(base.blend));
      } else {
        // The base is left out of this render (a reference layer in an export, or not an onion skin's kind of
        // layer): what's clipped onto it still keeps to its shape.
        const U = this.take(R);
        try {
          for (const l of clipped) this.drawLayer(U, l, R);
          blit(U, T, R, 1, 'destination-in');
          blit(t, U, R, base.opacity, blendOp(base.blend));
        } finally {
          this.give();
        }
      }
    } finally {
      this.give();
    }
  }

  /** Draws a clipped layer onto its base's pixels in T, keeping T's alpha (the base's shape). */
  private drawAtop(T: Target, l: Layer, R: Rect) {
    // adjustments keep alpha, so a clipped one changes only its base
    if (l.kind === 'adjustment') return this.drawAdjustment(T, l, R);
    const op = blendOp(l.blend);
    if (op === 'source-over') return this.drawFlat(T, l, R, 'source-atop');
    // Canvas can't blend and clip in one step: blend onto a copy of the base, then put that back atop the base.
    // That keeps the base's alpha and comes out as the W3C blend with source-atop compositing; for the
    // 'lighter' operation (Add) it's exact over opaque and clear base pixels.
    const S = this.take(R);
    try {
      blit(S, T, R, 1, 'copy');
      this.drawFlat(S, l, R, op);
      blit(T, S, R, 1, 'source-atop');
    } finally {
      this.give();
    }
  }

  /** Draws a pixel layer, or a group put together on its own, with its opacity and composite operation `op`. */
  private drawFlat(t: Target, l: RasterLayer | GroupLayer, R: Rect, op: GlobalCompositeOperation) {
    if (isRaster(l)) return this.drawRaster(t, l, R, l.opacity * l.celOpacity, op);
    const G = this.groupBuffer(l, R);
    try {
      blit(t, G, R, l.opacity, op);
    } finally {
      this.give();
    }
  }

  /** An empty buffer covering R, its transform mapping doc coords onto it. Hand it back with give(). */
  private take(R: Rect): Target {
    const k = scratchCanvas(`comp-buf-${buffers++}`, R.w, R.h);
    k.ctx.clearRect(0, 0, R.w, R.h);
    k.ctx.setTransform(1, 0, 0, 1, -R.x, -R.y);
    return { canvas: k.canvas, ctx: k.ctx, ox: R.x, oy: R.y };
  }

  private give() {
    buffers--;
  }
}
