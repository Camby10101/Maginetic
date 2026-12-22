import { createCanvas } from './canvas';
import type { RGB } from './color';
import { Compositor } from './compositor';
import { Emitter, uid } from './events';
import { intersect, type Mat, type Rect } from './geom';
import {
  capturePixels,
  FnEntry,
  History,
  PixelEntry,
  type HistoryEntry,
  type PixelTarget,
} from './history';
import {
  getProps,
  isRaster,
  maskOrigin,
  RasterLayer,
  setProps,
  type AdjustmentSpec,
  type Layer,
  type LayerMask,
  type LayerProps,
  type TextStyle,
} from './layer';
import { Selection, type SelSnapshot } from './selection';

/** A stroke being painted: dabs accumulate in `buffer` (doc coords) and are previewed live. */
export interface StrokeLive {
  kind: 'stroke';
  layer: Layer;
  target: 'layer' | 'mask';
  buffer: HTMLCanvasElement;
  mode: 'paint' | 'paint-atop' | 'erase' | 'mask';
  opacity: number;
  /** For mask painting: the gray level being painted (0 = hide, 1 = reveal). */
  maskValue: number;
  clip: boolean;
}

/** Replaces the target pixels with a preview canvas (filter previews). Same size as the target. */
export interface ReplaceLive {
  kind: 'replace';
  layer: Layer;
  target: 'layer' | 'mask';
  canvas: HTMLCanvasElement;
}

/** Floating pixels drawn through a matrix (move and free transform previews). */
export interface FloatLive {
  kind: 'float';
  layer: RasterLayer;
  canvas: HTMLCanvasElement;
  matrix: Mat;
  smooth: boolean;
  hideLayer: boolean;
  /** Mask pixels transformed along with the layer, if it has a mask. */
  maskCanvas?: HTMLCanvasElement;
  /** Drawn instead of the layer's own pixels (the layer with a hole where pixels were lifted). */
  base?: HTMLCanvasElement;
}

export type LiveEdit = StrokeLive | ReplaceLive | FloatLive;

export interface DocEvents extends Record<string, unknown> {
  layers: void;
  pixels: Rect | null;
  selection: void;
  history: void;
  resize: void;
  active: void;
  dirty: void;
}

interface LayerSnapshot {
  layer: Layer;
  props: LayerProps;
  mask: LayerMask | null;
  maskEnabled: boolean;
  canvas?: HTMLCanvasElement;
  x?: number;
  y?: number;
  kind?: 'raster' | 'text';
  text?: TextStyle | null;
  adj?: AdjustmentSpec;
}

export interface DocState {
  width: number;
  height: number;
  layers: LayerSnapshot[];
  activeId: string | null;
  selection: SelSnapshot | null;
}

export class PixelTx {
  private before: ImageData;
  private done = false;
  constructor(
    private doc: Doc,
    private target: PixelTarget,
    readonly rect: Rect,
    private label: string,
    private icon?: string,
  ) {
    this.before = capturePixels(target, rect);
  }
  commit() {
    if (this.done) return;
    this.done = true;
    const after = capturePixels(this.target, this.rect);
    this.doc.history.push(new PixelEntry(this.label, this.target, this.rect, this.before, after, this.icon));
    this.target.changed(this.rect);
  }
  cancel() {
    if (this.done) return;
    this.done = true;
    const o = this.target.origin();
    this.target.ctx().putImageData(this.before, this.rect.x - o.x, this.rect.y - o.y);
    this.target.changed(this.rect);
  }
}

export class Doc {
  readonly id = uid('D');
  name: string;
  width: number;
  height: number;
  layers: Layer[] = [];
  activeId: string | null = null;
  selection: Selection;
  history: History;
  compositor: Compositor;
  events = new Emitter<DocEvents>();
  live: LiveEdit | null = null;
  /** When true, painting targets the active layer's mask. */
  editMask = false;
  filePath: string | null = null;
  /** Resolution in pixels per inch (metadata only). */
  ppi = 72;
  view = { zoom: 1, panX: 0, panY: 0, initialized: false };
  layerCounter = 0;
  private savedMarker: HistoryEntry | 'base' | null = 'base';
  /** Set when the document was created from scratch and never saved. */
  isNew = true;
  /** Goes up on every history change (push, merge, undo, redo, jump), for autosave. */
  revision = 0;

  constructor(name: string, width: number, height: number) {
    this.name = name;
    this.width = width;
    this.height = height;
    this.selection = new Selection(width, height);
    this.history = new History('New');
    this.history.onChange = () => {
      this.revision++;
      this.events.emit('history', undefined);
      this.events.emit('dirty', undefined);
    };
    this.compositor = new Compositor(this);
  }

  // ---------- basics ----------

  get active(): Layer | null {
    return this.layers.find((l) => l.id === this.activeId) ?? null;
  }

  get activeRaster(): RasterLayer | null {
    const a = this.active;
    return isRaster(a) ? a : null;
  }

  get rect(): Rect {
    return { x: 0, y: 0, w: this.width, h: this.height };
  }

  layerById(id: string | null): Layer | null {
    return this.layers.find((l) => l.id === id) ?? null;
  }

  indexOf(l: Layer): number {
    return this.layers.indexOf(l);
  }

  nextLayerName(prefix = 'Layer'): string {
    this.layerCounter += 1;
    return `${prefix} ${this.layerCounter}`;
  }

  get dirty(): boolean {
    const marker = this.history.index === 0 ? 'base' : this.history.entries[this.history.index - 1];
    return marker !== this.savedMarker;
  }

  markSaved() {
    this.savedMarker = this.history.index === 0 ? 'base' : this.history.entries[this.history.index - 1];
    this.isNew = false;
    this.events.emit('dirty', undefined);
  }

  /** Marks the document as having unsaved changes (recovered documents). */
  markUnsaved() {
    this.savedMarker = null;
    this.events.emit('dirty', undefined);
  }

  setActive(id: string | null) {
    if (this.activeId === id) return;
    this.activeId = id;
    const l = this.active;
    if (!l || !l.mask) this.editMask = false;
    if (l && l.kind === 'adjustment') this.editMask = !!l.mask;
    this.events.emit('active', undefined);
    this.events.emit('layers', undefined);
  }

  // ---------- change notification ----------

  /** Marks composite pixels as changed (null = everything). */
  markPixels(rect: Rect | null) {
    const r = rect ? intersect(rect, this.rect) : null;
    if (rect && !r) return;
    this.compositor.invalidate(r);
    this.events.emit('pixels', r);
  }

  structureChanged() {
    this.compositor.invalidate(null);
    this.events.emit('layers', undefined);
    this.events.emit('pixels', null);
  }

  // ---------- pixel targets & transactions ----------

  targetFor(layer: Layer, which: 'layer' | 'mask' = 'layer'): PixelTarget {
    const doc = this;
    if (which === 'mask') {
      return {
        ctx: () => layer.mask!.ctx,
        origin: () => maskOrigin(layer),
        changed: (r) => {
          layer.touch();
          doc.markPixels(r);
        },
        ensure: (r) => {
          if (isRaster(layer)) layer.ensureCovers(r);
        },
      };
    }
    if (!isRaster(layer)) throw new Error('Adjustment layers have no pixels');
    return {
      ctx: () => layer.ctx,
      origin: () => ({ x: layer.x, y: layer.y }),
      changed: (r) => {
        layer.touch();
        doc.markPixels(r);
      },
      ensure: (r) => {
        layer.ensureCovers(r);
      },
    };
  }

  /** Starts an undoable pixel edit of `rect` (doc coords). The target canvas is grown to cover it. */
  beginPixels(layer: Layer, which: 'layer' | 'mask', rect: Rect, label: string, icon?: string): PixelTx | null {
    let r: Rect | null = rect;
    if (which === 'layer' && isRaster(layer)) {
      const want = intersect(rect, this.rect);
      if (want) layer.ensureCovers(want);
      r = intersect(rect, layer.bounds());
    } else if (which === 'mask' && layer.mask) {
      const o = maskOrigin(layer);
      r = intersect(rect, { x: o.x, y: o.y, w: layer.mask.canvas.width, h: layer.mask.canvas.height });
    } else {
      return null;
    }
    if (!r) return null;
    r = { x: Math.floor(r.x), y: Math.floor(r.y), w: Math.ceil(r.w), h: Math.ceil(r.h) };
    return new PixelTx(this, this.targetFor(layer, which), r, label, icon);
  }

  // ---------- structural edits (all undoable) ----------

  record(label: string, undo: () => void, redo: () => void, bytes = 0, icon?: string) {
    this.history.push(new FnEntry(label, undo, redo, bytes, icon));
  }

  addLayer(layer: Layer, index?: number, label = 'New Layer') {
    const prevActive = this.activeId;
    const at = index ?? (this.active ? this.indexOf(this.active) + 1 : this.layers.length);
    const apply = () => {
      this.layers.splice(at, 0, layer);
      this.activeId = layer.id;
      this.structureChanged();
      this.events.emit('active', undefined);
    };
    apply();
    this.record(
      label,
      () => {
        this.layers.splice(this.layers.indexOf(layer), 1);
        this.activeId = prevActive;
        this.structureChanged();
        this.events.emit('active', undefined);
      },
      apply,
      isRaster(layer) ? layer.canvas.width * layer.canvas.height * 4 : 0,
      'layer-add',
    );
  }

  removeLayer(layer: Layer, label = 'Delete Layer') {
    const idx = this.indexOf(layer);
    if (idx < 0) return;
    const prevActive = this.activeId;
    const apply = () => {
      this.layers.splice(idx, 1);
      if (this.activeId === layer.id) {
        const next = this.layers[idx - 1] ?? this.layers[idx] ?? null;
        this.activeId = next ? next.id : null;
      }
      this.structureChanged();
      this.events.emit('active', undefined);
    };
    apply();
    this.record(
      label,
      () => {
        this.layers.splice(idx, 0, layer);
        this.activeId = prevActive;
        this.structureChanged();
        this.events.emit('active', undefined);
      },
      apply,
      0,
      'layer-delete',
    );
  }

  moveLayer(layer: Layer, toIndex: number, label = 'Move Layer') {
    const from = this.indexOf(layer);
    const to = Math.max(0, Math.min(this.layers.length - 1, toIndex));
    if (from < 0 || from === to) return;
    const move = (a: number, b: number) => {
      this.layers.splice(a, 1);
      this.layers.splice(b, 0, layer);
      this.structureChanged();
    };
    move(from, to);
    this.record(label, () => move(to, from), () => move(from, to), 0, 'layers');
  }

  /** Changes layer properties. Calls with the same mergeKey fold into one history step. */
  updateProps(layer: Layer, props: Partial<LayerProps>, label: string, mergeKey?: string) {
    const before = getProps(layer);
    setProps(layer, props);
    const after = getProps(layer);
    this.structureChanged();
    const doc = this;
    const entry: HistoryEntry & { after: LayerProps } = {
      label,
      bytes: 0,
      icon: 'layers',
      after,
      mergeKey: mergeKey ? `${mergeKey}:${layer.id}` : undefined,
      undo() {
        setProps(layer, before);
        doc.structureChanged();
      },
      redo() {
        setProps(layer, this.after);
        doc.structureChanged();
      },
      mergeWith(next: HistoryEntry) {
        this.after = (next as typeof entry).after;
        return true;
      },
    };
    this.history.push(entry);
  }

  /** Moves a raster layer by (dx, dy). Consecutive nudges merge. */
  offsetLayer(layer: RasterLayer, dx: number, dy: number, label = 'Move', mergeKey?: string) {
    if (!dx && !dy) return;
    const doc = this;
    const from = { x: layer.x, y: layer.y };
    layer.x += dx;
    layer.y += dy;
    this.structureChanged();
    const entry: HistoryEntry & { to: { x: number; y: number } } = {
      label,
      bytes: 0,
      icon: 'move',
      to: { x: layer.x, y: layer.y },
      mergeKey: mergeKey ? `${mergeKey}:${layer.id}` : undefined,
      undo() {
        layer.x = from.x;
        layer.y = from.y;
        doc.structureChanged();
      },
      redo() {
        layer.x = this.to.x;
        layer.y = this.to.y;
        doc.structureChanged();
      },
      mergeWith(next: HistoryEntry) {
        this.to = (next as typeof entry).to;
        return true;
      },
    };
    this.history.push(entry);
  }

  /** Swaps a raster layer's canvas (transforms, rasterize, effects that change size). */
  replaceLayerCanvas(layer: RasterLayer, canvas: HTMLCanvasElement, x: number, y: number, mask: LayerMask | null, label: string, icon?: string) {
    const before = { canvas: layer.canvas, x: layer.x, y: layer.y, mask: layer.mask, kind: layer.kind, text: layer.text };
    const after = { canvas, x, y, mask, kind: layer.kind, text: layer.text };
    const apply = (s: typeof before) => {
      layer.setCanvas(s.canvas, s.x, s.y, s.mask);
      layer.kind = s.kind;
      layer.text = s.text;
      this.structureChanged();
    };
    apply(after);
    this.record(label, () => apply(before), () => apply(after), canvas.width * canvas.height * 4, icon);
  }

  // ---------- selection ----------

  /** Runs a selection change as one undoable step. */
  changeSelection(label: string, fn: (sel: Selection) => void) {
    const before = this.selection.snapshot();
    fn(this.selection);
    const after = this.selection.snapshot();
    this.events.emit('selection', undefined);
    const sel = this.selection;
    const bytes = (before?.data.data.length ?? 0) + (after?.data.data.length ?? 0);
    this.record(
      label,
      () => {
        sel.restore(before);
        this.events.emit('selection', undefined);
      },
      () => {
        sel.restore(after);
        this.events.emit('selection', undefined);
      },
      bytes,
      'select',
    );
  }

  // ---------- whole-document state ----------

  captureState(): DocState {
    return {
      width: this.width,
      height: this.height,
      activeId: this.activeId,
      selection: this.selection.snapshot(),
      layers: this.layers.map((layer) => {
        const s: LayerSnapshot = {
          layer,
          props: getProps(layer),
          mask: layer.mask,
          maskEnabled: layer.mask?.enabled ?? false,
        };
        if (isRaster(layer)) {
          s.canvas = layer.canvas;
          s.x = layer.x;
          s.y = layer.y;
          s.kind = layer.kind;
          s.text = layer.text ? { ...layer.text, color: { ...layer.text.color } } : null;
        } else {
          s.adj = JSON.parse(JSON.stringify(layer.adj));
        }
        return s;
      }),
    };
  }

  restoreState(s: DocState) {
    const resized = s.width !== this.width || s.height !== this.height;
    this.width = s.width;
    this.height = s.height;
    if (resized) {
      this.selection.resize(s.width, s.height);
      this.compositor.resize();
    }
    this.layers = s.layers.map((ls) => {
      const l = ls.layer;
      setProps(l, ls.props);
      l.mask = ls.mask;
      if (l.mask) l.mask.enabled = ls.maskEnabled;
      if (isRaster(l)) {
        l.setCanvas(ls.canvas!, ls.x!, ls.y!, ls.mask);
        l.kind = ls.kind!;
        l.text = ls.text ? { ...ls.text, color: { ...ls.text.color } } : null;
      } else if (ls.adj) {
        l.adj = JSON.parse(JSON.stringify(ls.adj));
        l.touch();
      }
      return l;
    });
    this.activeId = s.activeId;
    this.selection.restore(s.selection);
    if (resized) this.events.emit('resize', undefined);
    this.structureChanged();
    this.events.emit('selection', undefined);
    this.events.emit('active', undefined);
  }

  /**
   * Runs a whole-document operation (resize, crop, flatten...) as one undoable step.
   * The operation must replace canvases rather than draw into existing ones.
   */
  structural(label: string, fn: () => void, icon?: string) {
    const before = this.captureState();
    fn();
    const after = this.captureState();
    if (after.width !== before.width || after.height !== before.height) this.events.emit('resize', undefined);
    this.structureChanged();
    this.events.emit('selection', undefined);
    const bytes = after.layers.reduce((s, l) => s + (l.canvas ? l.canvas.width * l.canvas.height * 4 : 0), 0);
    this.record(label, () => this.restoreState(before), () => this.restoreState(after), bytes, icon);
  }

  /** Sets document size and resizes internal buffers (used inside structural operations). */
  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.selection.resize(w, h);
    this.compositor.resize();
  }
}

// ---------- factories ----------

export function createDocument(name: string, w: number, h: number, background: RGB | 'transparent'): Doc {
  const doc = new Doc(name, w, h);
  const layer = new RasterLayer(background === 'transparent' ? 'Layer 1' : 'Background', w, h);
  if (background !== 'transparent') {
    layer.ctx.fillStyle = `rgb(${background.r},${background.g},${background.b})`;
    layer.ctx.fillRect(0, 0, w, h);
  } else {
    doc.layerCounter = 1;
  }
  doc.layers.push(layer);
  doc.activeId = layer.id;
  doc.history.clear('New');
  doc.compositor.invalidate(null);
  return doc;
}

export function documentFromCanvas(name: string, source: CanvasImageSource & { width: number; height: number }): Doc {
  const w = source.width;
  const h = source.height;
  const doc = new Doc(name, w, h);
  const layer = new RasterLayer('Background', w, h);
  layer.ctx.drawImage(source, 0, 0);
  doc.layers.push(layer);
  doc.activeId = layer.id;
  doc.history.clear('Open');
  doc.isNew = false;
  doc.markSaved();
  doc.compositor.invalidate(null);
  return doc;
}

/** Renders the flattened document into a new canvas. */
export function flattenToCanvas(doc: Doc): HTMLCanvasElement {
  doc.compositor.invalidate(null);
  doc.compositor.render();
  const c = createCanvas(doc.width, doc.height);
  c.ctx.drawImage(doc.compositor.canvas, 0, 0);
  return c.canvas;
}
