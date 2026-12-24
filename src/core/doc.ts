import { createCanvas } from './canvas';
import { celHasContent } from './cellinks';
import type { RGB } from './color';
import { Compositor } from './compositor';
import { Emitter, uid } from './events';
import { intersect, type Mat, type Rect } from './geom';
import type { Lighting } from './lighting';
import { blockRange, placeAbove } from './groups';
import type { RememberedExport } from './repeatexports';
import { mirrorSliceFrames, remapSlices, slicesAfterDelete, slicesAfterInsert, type Slice } from './slices';
import type { Guide } from './guides';
import { sameRatio, SQUARE_PIXELS, type PixelRatio } from './pixelratio';
import {
  capturePixels,
  FnEntry,
  History,
  PixelEntry,
  type HistoryEntry,
  type PixelTarget,
} from './history';
import {
  applyCel,
  celOf,
  celWithOwnText,
  cloneCel,
  emptyCel,
  getProps,
  isRaster,
  maskOrigin,
  RasterLayer,
  setProps,
  type AdjustmentSpec,
  type Cel,
  type GroupLayer,
  type Layer,
  type LayerMask,
  type LayerProps,
  type TextStyle,
} from './layer';
import { Selection, type SelSnapshot } from './selection';
import { settleTilemaps } from './tilesync';
import type { ColorMode } from './indexed';
import { cleanUserData, sameUserData, type UserData } from './userdata';
import { cleanZ } from './zindex';
import { settlePalette } from './indexsync';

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
  /**
   * Clips with this instead of the selection's own canvas: the selection cut at 50% (Selection.crisp), for strokes that
   * put down whole palette colours (the shading inks, ramp gradients), so a soft edge doesn't blend them.
   */
  clipCanvas?: HTMLCanvasElement;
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
  /**
   * The transformed pixels already worked out (Free Transform's Pixel art (clean)), drawn at (x, y) in place of
   * `canvas` through `matrix`, with `mask` in place of `maskCanvas`.
   */
  result?: { canvas: HTMLCanvasElement; x: number; y: number; mask?: HTMLCanvasElement | null } | null;
}

/** A group being moved or transformed: every layer inside it, and the masks, draw through `matrix` (doc to doc coords). */
export interface GroupFloatLive {
  kind: 'group-float';
  layer: GroupLayer;
  matrix: Mat;
  smooth: boolean;
}

export type LiveEdit = StrokeLive | ReplaceLive | FloatLive | GroupFloatLive;

export interface DocEvents extends Record<string, unknown> {
  layers: void;
  pixels: Rect | null;
  selection: void;
  history: void;
  resize: void;
  active: void;
  dirty: void;
  /** The current frame changed (emitted before the 'pixels' that redraws it). */
  frame: void;
  /** Frames or tags were added, removed, reordered or retimed. */
  frames: void;
  /** Slices were added, removed or changed. */
  slices: void;
  /** Guides were added, moved or removed. */
  guides: void;
  /** The pixel aspect ratio changed; carries the one it was before (so the view can keep its place). */
  pixelRatio: PixelRatio;
}

/** One animation frame. Layers keep their pixels for it in their cels, keyed by `id`. */
export interface Frame {
  id: string;
  /** How long the frame shows, in milliseconds. */
  duration: number;
}

export type TagDir = 'forward' | 'reverse' | 'pingpong';

/** A named run of frames (walk, idle, attack...), exported as its own animation. */
export interface Tag {
  id: string;
  name: string;
  /** First and last frame index, inclusive. */
  from: number;
  to: number;
  color: string;
  dir: TagDir;
  /** How many times the tag plays before it stops, as in Aseprite: 0 or missing loops forever, 1 plays once. */
  repeat?: number;
  /** The id of the tag group the tag is in; a tag is in one group at most. */
  group?: string;
  /** User Data (Tag Properties): a note and a color for scripts and game engines. Never changed in place. */
  data?: UserData;
}

/** A named set of tags (all of one direction's moves, say) that folds into one row of the timeline. */
export interface TagGroup {
  id: string;
  name: string;
  color: string;
  /** Folded, the timeline shows one bar over the group's frames in place of its tags. */
  folded: boolean;
}

export const TAG_COLORS = ['#e0565b', '#f2a541', '#f7e26b', '#5fcf80', '#4fa3e0', '#9a6bd8', '#e86fb3', '#8a8f9e'];

/** Tags after a frame is inserted right after index `after` (-1: at the start). Tags holding `after` grow. */
export function tagsAfterInsert(tags: Tag[], after: number): Tag[] {
  return tags.map((t) =>
    t.from > after ? { ...t, from: t.from + 1, to: t.to + 1 } : t.to >= after ? { ...t, to: t.to + 1 } : { ...t },
  );
}

/** Tags after frame `i` is deleted. A tag left with no frames goes. */
export function tagsAfterDelete(tags: Tag[], i: number): Tag[] {
  const out: Tag[] = [];
  for (const t of tags) {
    const from = t.from > i ? t.from - 1 : t.from;
    const to = t.to >= i ? t.to - 1 : t.to;
    if (to >= from) out.push({ ...t, from, to });
  }
  return out;
}

/**
 * Tags and tag groups tidied after tags change: a tag whose group is gone leaves it, and a group left with no tags
 * goes too, as it has no frames to show over in the timeline (undo brings both back).
 */
export function settleTagGroups(tags: Tag[], groups: TagGroup[]): { tags: Tag[]; groups: TagGroup[] } {
  const ids = new Set(groups.map((g) => g.id));
  const out = tags.map((t) => {
    if (!('group' in t) || (t.group && ids.has(t.group))) return t;
    const n = { ...t };
    delete n.group;
    return n;
  });
  const used = new Set(out.map((t) => t.group));
  return { tags: out, groups: groups.filter((g) => used.has(g.id)) };
}

interface LayerSnapshot {
  layer: Layer;
  props: LayerProps;
  parent: GroupLayer | null;
  mask: LayerMask | null;
  maskEnabled: boolean;
  canvas?: HTMLCanvasElement;
  x?: number;
  y?: number;
  kind?: 'raster' | 'text';
  text?: TextStyle | null;
  adj?: AdjustmentSpec;
  animated?: boolean;
  cels?: [string, Cel][];
  celOpacity?: number;
  celLink?: string | null;
  celZ?: [string, number][];
  celData?: [string, UserData][];
}

export interface DocState {
  width: number;
  height: number;
  layers: LayerSnapshot[];
  activeId: string | null;
  selection: SelSnapshot | null;
  frames: Frame[];
  frameIndex: number;
  tags: Tag[];
  tagGroups: TagGroup[];
  slices: Slice[];
  /** The colour mode and the palette (see indexed.ts). */
  palette: string[] | null;
  colorMode: ColorMode;
  transparentIndex: number | null;
  /** Left out by states made before guides existed: those keep the document's guides as they are. */
  guides?: Guide[];
}

/** A deep copy of slices, so history states never share keys with the document. */
export const cloneSlices = (slices: Slice[]): Slice[] =>
  slices.map((s) => ({ ...s, keys: s.keys.map((k) => ({ ...k, center: k.center && { ...k.center }, pivot: k.pivot && { ...k.pivot } })) }));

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
  /**
   * How each pixel shows on screen (see pixelratio.ts): 2:1 shows it twice as wide as tall. Only the view and exports
   * that ask for it stretch the picture. Change it through setPixelRatio.
   */
  pixelRatio: PixelRatio = SQUARE_PIXELS;
  /**
   * The palette the opened file carried (Aseprite), saved back with the document; in Indexed Color, the palette every
   * pixel keeps to, place for place. Replaced, never changed in place (history states share it).
   */
  palette: string[] | null = null;
  /**
   * The Light Preview panel's lights and settings, saved with the document (never exported). Null until they are first
   * changed: until then the panel shows the default lighting (app/lighting.ts lightingOf).
   */
  lighting: Lighting | null = null;
  /**
   * RGB Color; Grayscale, every pixel a grey; or Indexed Color, every pixel one of the palette's colours, solid or
   * clear (see indexed.ts).
   */
  colorMode: ColorMode = 'rgb';
  /** The palette place that stood for clear pixels in the indexed file the document came from, kept for saving it back. */
  transparentIndex: number | null = null;
  /** View state. `timeline` overrides whether the timeline shows (undefined: automatic). */
  view: { zoom: number; panX: number; panY: number; initialized: boolean; timeline?: boolean; tilePreview?: boolean } = { zoom: 1, panX: 0, panY: 0, initialized: false };
  layerCounter = 0;
  private savedMarker: HistoryEntry | 'base' | null = 'base';
  /** Set when the document was created from scratch and never saved. */
  isNew = true;
  /** Goes up on every history change (push, merge, undo, redo, jump), for autosave. */
  revision = 0;

  // ---------- animation ----------
  /** Always at least one. A photo is a one-frame document. */
  frames: Frame[] = [{ id: uid('F'), duration: 100 }];
  frameIndex = 0;
  tags: Tag[] = [];
  /** Groups of tags, each a folding row in the timeline. Every group has at least one tag. */
  tagGroups: TagGroup[] = [];
  /** Named boxes a game reads back: hitboxes, hurtboxes, pivots, 9-slice panels. Their keys follow the frames. */
  slices: Slice[] = [];
  /** Guides across the canvas (see guides.ts): the document's, not a frame's. Change them through setGuides. */
  guides: Guide[] = [];
  /** Exports run again each time the user saves the document ("Export again when saving"), with their settings. */
  exports: RememberedExport[] = [];
  /** The frame whose cels the layers hold right now (it differs from the current one only inside withFrame). */
  private loaded: string;
  /** True while the layers hold another frame for a moment (rendering thumbnails, onion skins, exports). */
  switchingFrame = false;
  private frameComp: Compositor | null = null;
  private liveComp: Compositor | null = null;
  private stamps = new Map<string, number>();
  private stampAll = 0;
  private stampSig = '';

  constructor(name: string, width: number, height: number) {
    this.name = name;
    this.width = width;
    this.height = height;
    this.loaded = this.frames[0].id;
    this.selection = new Selection(width, height);
    this.history = new History('New');
    this.history.onChange = () => {
      this.revision++;
      this.events.emit('history', undefined);
      this.events.emit('dirty', undefined);
    };
    this.history.frameOf = () => this.loaded;
    this.history.gotoFrame = (id) => {
      const i = this.frames.findIndex((f) => f.id === id);
      if (i >= 0) this.gotoFrame(i);
    };
    this.history.settle = (e, merged) => {
      // pixels go onto the palette first (Indexed Color), so the tiles are worked out from what stays
      settlePalette(this, e);
      settleTilemaps(this, e, merged);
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
    if (l && (l.kind === 'adjustment' || l.kind === 'group')) this.editMask = !!l.mask;
    this.events.emit('active', undefined);
    this.events.emit('layers', undefined);
  }

  // ---------- change notification ----------

  /** Marks composite pixels as changed (null = everything). */
  markPixels(rect: Rect | null) {
    const r = rect ? intersect(rect, this.rect) : null;
    if (rect && !r) return;
    this.bumpFrame();
    this.compositor.invalidate(r);
    this.events.emit('pixels', r);
  }

  structureChanged() {
    this.bumpFrame();
    this.compositor.invalidate(null);
    this.events.emit('layers', undefined);
    this.events.emit('pixels', null);
  }

  private bumpFrame() {
    if (this.switchingFrame) return;
    this.stamps.set(this.loaded, (this.stamps.get(this.loaded) ?? 0) + 1);
    // an edit to a linked cel shows on every frame of its link
    for (const l of this.layers) {
      if (!isRaster(l) || !l.animated || !l.celLink) continue;
      for (const [id, c] of l.cels) if (c.link === l.celLink && id !== this.loaded) this.stamps.set(id, (this.stamps.get(id) ?? 0) + 1);
    }
  }

  /**
   * Changes whenever frame `id` may look different, for caches of frame renders (timeline
   * thumbnails, onion skins). Edits to animated layers touch only their frame; edits to shared
   * layers, adjustments, layer properties or the canvas touch every frame.
   */
  frameStamp(id: string): string {
    let sig = `${this.width}x${this.height}`;
    for (const l of this.layers) {
      sig += `|${l.id}${l.visible ? 'v' : 'h'}${l.opacity}${l.blend}${l.mask?.enabled ? 'm' : ''}`;
      sig += isRaster(l) && l.animated ? 'a' : l.version;
      if (l.parent || l.clip) sig += `${l.clip ? 'c' : ''}^${l.parent?.id ?? ''}`;
    }
    if (sig !== this.stampSig) {
      this.stampSig = sig;
      this.stampAll++;
    }
    return `${this.stampAll}.${this.stamps.get(id) ?? 0}`;
  }

  /** Marks every frame as changed, for caches of frame renders (an edit reached other frames' cels in place). */
  touchFrames() {
    this.stampAll++;
  }

  // ---------- animation frames ----------

  get frame(): Frame {
    return this.frames[this.frameIndex];
  }

  get loadedFrameId(): string {
    return this.loaded;
  }

  /** Total running time in milliseconds. */
  get duration(): number {
    return this.frames.reduce((s, f) => s + f.duration, 0);
  }

  /** Saves the animated layers' pixels into their cels for the frame they hold, and the cels linked with it. */
  stash() {
    for (const l of this.layers) {
      if (!isRaster(l) || !l.animated) continue;
      const c = celOf(l);
      l.cels.set(this.loaded, c);
      // Linked cels are one cel. The layer may have been given another canvas since it was loaded (grown by painting
      // past its edge, transformed, filtered on every frame), so the frames linked with this one take it too.
      if (c.link) for (const [id, p] of l.cels) if (p.link === c.link && p !== c) l.cels.set(id, c);
    }
  }

  /** Loads frame `id` into the animated layers (stash first). A layer with no cel there gets an empty one. */
  private load(id: string, touch: boolean) {
    for (const l of this.layers) {
      if (!isRaster(l) || !l.animated) continue;
      let c = l.cels.get(id);
      if (!c) {
        c = emptyCel();
        l.cels.set(id, c);
      }
      applyCel(l, c, touch);
    }
    this.loaded = id;
  }

  /** Sets the frames of a document being built (opening a file). Not undoable. */
  initFrames(frames: Frame[], index: number, tags: Tag[], groups: TagGroup[] = []) {
    this.frames = frames.length ? frames : [{ id: uid('F'), duration: 100 }];
    this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, index));
    this.tags = tags;
    this.tagGroups = groups;
    this.settleGroups();
    this.loaded = this.frame.id;
  }

  /** Drops tag groups left with no tags, and group ids that name no group (see settleTagGroups). */
  settleGroups() {
    const s = settleTagGroups(this.tags, this.tagGroups);
    this.tags = s.tags;
    this.tagGroups = s.groups;
  }

  /** The tag group named `name`, made (at the end of the list) if there is none yet. For use inside structural. */
  private groupNamed(name: string): TagGroup {
    let g = this.tagGroups.find((x) => x.name === name);
    if (!g) {
      const used = new Set(this.tagGroups.map((x) => x.color));
      g = { id: uid('G'), name, color: TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[this.tagGroups.length % TAG_COLORS.length], folded: false };
      this.tagGroups.push(g);
    }
    return g;
  }

  /** Makes frame i current. Refused (false) while a live edit (a stroke, a transform) is in progress. */
  gotoFrame(i: number): boolean {
    i = Math.max(0, Math.min(this.frames.length - 1, Math.round(i)));
    const f = this.frames[i];
    if (f.id === this.loaded) {
      if (this.frameIndex !== i) {
        this.frameIndex = i;
        this.events.emit('frame', undefined);
      }
      return true;
    }
    if (this.live) return false;
    this.stash();
    this.frameIndex = i;
    this.load(f.id, true);
    const a = this.active;
    if (this.editMask && a && !a.mask) this.editMask = false;
    this.compositor.invalidate(null);
    this.switchingFrame = true;
    try {
      this.events.emit('frame', undefined);
      this.events.emit('pixels', null);
    } finally {
      this.switchingFrame = false;
    }
    return true;
  }

  /**
   * Runs fn with frame i's cels loaded into the layers, then puts the current frame back.
   * For reading and rendering only: changes fn makes to the layers are not kept.
   */
  withFrame<T>(i: number, fn: () => T): T {
    const f = this.frames[i];
    if (!f || f.id === this.loaded) return fn();
    const home = this.loaded;
    this.stash();
    const was = this.switchingFrame;
    this.switchingFrame = true;
    try {
      this.load(f.id, false);
      return fn();
    } finally {
      this.load(home, false);
      this.switchingFrame = was;
    }
  }

  /**
   * Loads each frame in turn for a whole-document change (inside structural), keeping what fn
   * does to the layers on that frame, then goes back to the current frame.
   */
  eachFrame(fn: (index: number, frame: Frame) => void) {
    const home = this.loaded;
    this.stash();
    try {
      this.frames.forEach((f, i) => {
        this.load(f.id, false);
        fn(i, f);
        this.stash();
      });
    } finally {
      this.load(home, false);
    }
  }

  /**
   * Runs fn on every layer's pixels on every frame, for whole-document changes (inside
   * structural): adjustment and shared layers once, animated layers once per frame (a linked cel once).
   */
  forEachCel(fn: (l: Layer) => void) {
    const layers = [...this.layers];
    const anim = (l: Layer) => isRaster(l) && l.animated;
    for (const l of layers) if (!anim(l)) fn(l);
    const once = this.linkOnce();
    this.eachFrame(() => {
      for (const l of layers) if (anim(l) && once(l)) fn(l);
    });
  }

  /**
   * A test for changes made with each frame loaded in turn (eachFrame): true for a layer the first time its current cel
   * is met, false when it is a linked cel met before on another frame. A linked cel is one cel, so it changes once (and
   * the frames linked with it get the change when the document stashes).
   */
  linkOnce(): (l: Layer) => boolean {
    const seen = new Set<string>();
    return (l) => {
      if (!isRaster(l) || !l.animated || !l.celLink) return true;
      const k = `${l.id} ${l.celLink}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    };
  }

  /**
   * Makes a link that joins fewer than two frames (deleting frames can leave one) a cel of its own again, so a cel
   * shows as linked only while it is. Not undoable by itself: structural runs it after every change.
   */
  private pruneLinks() {
    this.stash();
    const ids = new Set(this.frames.map((f) => f.id));
    for (const l of this.layers) {
      if (!isRaster(l)) continue;
      if (!l.animated) {
        l.celLink = null;
        continue;
      }
      const count = new Map<string, number>();
      for (const [id, c] of l.cels) if (c.link && ids.has(id)) count.set(c.link, (count.get(c.link) ?? 0) + 1);
      for (const [id, c] of l.cels) {
        if (!c.link || (count.get(c.link) ?? 0) > 1) continue;
        // cels are never changed in place: history states share them
        const own: Cel = { ...c };
        delete own.link;
        l.cels.set(id, own);
        if (id === this.loaded) l.celLink = null;
      }
    }
  }

  /**
   * Frame i flattened, without live previews or reference layers. `only` limits the layers drawn (onion
   * skins draw animated layers only). The canvas is shared: copy it before the next call.
   * `live` draws the edit in progress (a stroke being painted), for the current frame only.
   */
  renderFrame(i: number, only?: (l: Layer) => boolean, live = false): HTMLCanvasElement {
    live = live && i === this.frameIndex && !!this.live;
    let c = live ? this.liveComp : this.frameComp;
    if (!c) {
      c = new Compositor(this, { live, refs: false });
      if (live) this.liveComp = c;
      else this.frameComp = c;
    }
    if (c.canvas.width !== this.width || c.canvas.height !== this.height) c.resize();
    c.only = only ?? null;
    c.invalidate(null);
    this.withFrame(i, () => c.render());
    return c.canvas;
  }

  /**
   * Makes a raster layer shared by all frames (keeping this frame's pixels) or animated (copying
   * them to every frame). Not undoable by itself: for use inside structural.
   */
  makeAnimated(l: RasterLayer, animated: boolean) {
    if (l.animated === animated) return;
    // one cel shared by every frame has nothing to link with, and the copies made for every frame start on their own
    l.celLink = null;
    if (!animated) {
      l.animated = false;
      l.cels.clear();
      return;
    }
    l.animated = true;
    l.cels.clear();
    const cur = celOf(l);
    for (const f of this.frames) l.cels.set(f.id, f.id === this.loaded ? cur : cloneCel(cur));
  }

  /** "Same on All Frames" (false) or "Different on Each Frame" (true), undoable. */
  setLayerAnimated(l: RasterLayer, animated: boolean) {
    if (l.animated === animated) return;
    const bytes = animated ? l.canvas.width * l.canvas.height * 4 * (this.frames.length - 1) : 0;
    this.structural(
      animated ? 'Different on Each Frame' : 'Same on All Frames',
      () => {
        this.stash();
        this.makeAnimated(l, animated);
      },
      'film',
      bytes,
    );
  }

  /** The opacity of a layer's cel on frame i, as Cel Properties sets it (1: as opaque as the layer). */
  celOpacityAt(l: RasterLayer, i: number): number {
    const f = this.frames[i];
    if (!l.animated || !f || f.id === this.loaded) return l.celOpacity;
    const c = l.cels.get(f.id);
    // a cel linked with the current one is the current one
    if (c?.link && c.link === l.celLink) return l.celOpacity;
    return c?.opacity ?? 1;
  }

  /**
   * Cel Properties: sets the opacity (0–1) of a layer's cels on the given frames, as one undoable step. A layer that
   * is the same on all frames has one cel, so it changes everywhere. Returns false when nothing changes.
   */
  setCelOpacity(l: RasterLayer, indices: number[], opacity: number, label = 'Cel Properties'): boolean {
    const v = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
    const list = [...new Set(indices)].filter((i) => !!this.frames[i] && this.celOpacityAt(l, i) !== v);
    if (!list.length || !this.layers.includes(l)) return false;
    this.structural(label, () => this.putCelOpacity(l, list, v), 'film', 0);
    return true;
  }

  /** Sets the opacity of a layer's cels on frames `list` (see setCelOpacity). For use inside structural. */
  private putCelOpacity(l: RasterLayer, list: number[], v: number) {
    const links = new Set<string>();
    for (const i of l.animated ? list : [this.frameIndex]) {
      const f = this.frames[i];
      const c = l.cels.get(f.id);
      // cels are never changed in place: history states share them. A linked cel has one opacity, on every frame
      // of its link (the current cel's partners take it when the document stashes).
      if (!l.animated || f.id === this.loaded || (c?.link && c.link === l.celLink)) l.celOpacity = v;
      else if (c?.link) links.add(c.link);
      else l.cels.set(f.id, { ...(c ?? emptyCel()), opacity: v });
    }
    for (const [id, c] of l.cels) if (c.link && links.has(c.link)) l.cels.set(id, { ...c, opacity: v });
    l.touch();
  }

  /** The z-index of a layer's cel on frame i (see RasterLayer.celZ): 0 when it has none. */
  celZAt(l: RasterLayer, i: number): number {
    const f = this.frames[i];
    return f ? (l.celZ.get(f.id) ?? 0) : 0;
  }

  /** The User Data of a layer's cel on frame i (see RasterLayer.celData), or undefined. */
  celDataAt(l: RasterLayer, i: number): UserData | undefined {
    const f = this.frames[i];
    return f ? l.celData.get(f.id) : undefined;
  }

  /**
   * Cel Properties: the opacity, z-index and User Data of a layer's cels on the given frames, as one undoable step.
   * Opacity is set as setCelOpacity does; each frame keeps a z-index and User Data of its own. Returns false when
   * nothing changes.
   */
  setCelProperties(l: RasterLayer, indices: number[], p: { opacity?: number; z?: number; data?: UserData | null }, label = 'Cel Properties'): boolean {
    const list = [...new Set(indices)].filter((i) => !!this.frames[i]);
    if (!list.length || !this.layers.includes(l)) return false;
    const v = p.opacity === undefined ? undefined : Math.max(0, Math.min(1, Number.isFinite(p.opacity) ? p.opacity : 1));
    const z = p.z === undefined ? undefined : cleanZ(p.z);
    const data = p.data === undefined ? undefined : (cleanUserData(p.data) ?? null);
    const opacityChanges = v !== undefined && list.some((i) => this.celOpacityAt(l, i) !== v);
    const zChanges = z !== undefined && list.some((i) => this.celZAt(l, i) !== z);
    const dataChanges = data !== undefined && list.some((i) => !sameUserData(this.celDataAt(l, i), data));
    if (!opacityChanges && !zChanges && !dataChanges) return false;
    this.structural(
      label,
      () => {
        if (opacityChanges) this.putCelOpacity(l, list, v!);
        for (const i of list) {
          const id = this.frames[i].id;
          if (zChanges) {
            if (z) l.celZ.set(id, z);
            else l.celZ.delete(id);
          }
          if (dataChanges) {
            if (data) l.celData.set(id, data);
            else l.celData.delete(id);
          }
        }
        l.touch();
      },
      'film',
      0,
    );
    return true;
  }

  /** Inserts a frame after the current one, a copy of it or empty, and goes to it. */
  addFrame(copy = true) {
    this.stash();
    let bytes = 0;
    if (copy) {
      for (const l of this.layers) if (isRaster(l) && l.animated && !l.continuous) bytes += l.canvas.width * l.canvas.height * 4;
    }
    this.structural(
      copy ? 'New Frame' : 'New Empty Frame',
      () => {
        const src = this.frame;
        const f: Frame = { id: uid('F'), duration: src.duration };
        for (const l of this.layers) {
          if (!isRaster(l)) continue;
          // the new frame starts with the z-index and User Data of the one it comes from
          const z = l.celZ.get(src.id);
          if (copy && z) l.celZ.set(f.id, z);
          const u = l.celData.get(src.id);
          if (copy && u) l.celData.set(f.id, u);
          if (!l.animated) continue;
          const c = l.cels.get(src.id);
          l.cels.set(f.id, copy && c ? this.celCopy(l, src.id) : emptyCel());
        }
        this.tags = tagsAfterInsert(this.tags, this.frameIndex);
        this.slices = slicesAfterInsert(this.slices, this.frameIndex);
        this.frames.splice(this.frameIndex + 1, 0, f);
        this.frameIndex++;
        this.load(f.id, true);
      },
      copy ? 'frame-add' : 'frame-empty',
      bytes,
    );
  }

  /**
   * The cel a new frame made from frame `from` gets on layer l: the same cel, linked to it, on a continuous layer (see
   * RasterLayer.continuous), as Aseprite's New Frame does; otherwise a copy. Stash first. For use inside structural.
   */
  celCopy(l: RasterLayer, from: string): Cel {
    const c = l.cels.get(from);
    if (!c) return emptyCel();
    // tilemap layers keep cels of their own (see tilesync.ts), and an empty cel has nothing to share yet
    if (!l.continuous || !l.animated || l.tilemap || !celHasContent(c)) return cloneCel(c);
    if (c.link) return c;
    const k: Cel = { ...c, link: uid('K') };
    l.cels.set(from, k);
    if (from === this.loaded) l.celLink = k.link!;
    return k;
  }

  /** Deletes frame i (the current one by default). The last frame cannot go. */
  deleteFrame(i = this.frameIndex): boolean {
    return this.deleteFrames([i]);
  }

  /** Deletes frames; at least one must stay. If the current frame goes, the one before the run becomes current. */
  deleteFrames(indices: number[]): boolean {
    const list = [...new Set(indices)].filter((i) => !!this.frames[i]).sort((a, b) => b - a);
    if (!list.length || list.length >= this.frames.length) return false;
    this.structural(
      list.length > 1 ? 'Delete Frames' : 'Delete Frame',
      () => {
        this.stash();
        const cur = this.frame;
        for (const i of list) {
          const f = this.frames[i];
          for (const l of this.layers) if (isRaster(l)) l.cels.delete(f.id);
          this.slices = slicesAfterDelete(this.slices, i, this.frames.length);
          this.frames.splice(i, 1);
          this.tags = tagsAfterDelete(this.tags, i);
        }
        // a group whose tags all went goes with them
        this.settleGroups();
        let idx = this.frames.indexOf(cur);
        if (idx < 0) idx = Math.max(0, Math.min(this.frames.length - 1, list[list.length - 1] - 1));
        this.frameIndex = idx;
        this.load(this.frame.id, true);
      },
      'trash',
      0,
    );
    return true;
  }

  /** Reverses the order of frames a..b. Tags keep their positions. */
  reverseFrames(a: number, b: number) {
    const lo = Math.max(0, Math.min(a, b));
    const hi = Math.min(this.frames.length - 1, Math.max(a, b));
    if (hi <= lo) return;
    this.structural(
      'Reverse Frames',
      () => {
        const cur = this.frame;
        const old = this.frames.slice();
        const run = this.frames.slice(lo, hi + 1).reverse();
        this.frames.splice(lo, run.length, ...run);
        this.frameIndex = this.frames.indexOf(cur);
        // slice boxes belong to the drawings, so they go with their frames
        this.slices = remapSlices(this.slices, this.frames.map((f) => old.indexOf(f)));
      },
      'film',
      0,
    );
  }

  /**
   * Moves the run of frames a..b so it starts at index `to`. The current frame stays current, and
   * tags keep their positions.
   */
  moveFrames(a: number, b: number, to: number) {
    if (a > b) [a, b] = [b, a];
    if (!this.frames[a] || !this.frames[b]) return;
    const n = b - a + 1;
    to = Math.max(0, Math.min(this.frames.length - n, to));
    if (to === a) return;
    this.structural(
      n > 1 ? 'Move Frames' : 'Move Frame',
      () => {
        this.stash();
        const cur = this.frame.id;
        const old = this.frames.slice();
        const run = this.frames.splice(a, n);
        this.frames.splice(to, 0, ...run);
        this.slices = remapSlices(this.slices, this.frames.map((f) => old.indexOf(f)));
        this.frameIndex = this.frames.findIndex((f) => f.id === cur);
        this.load(cur, true);
      },
      'film',
      0,
    );
  }

  /** Sets how long the given frames show, in milliseconds. */
  setFrameDuration(indices: number[], ms: number) {
    ms = Math.max(10, Math.min(65_000, Math.round(ms)));
    const list = indices.filter((i) => this.frames[i] && this.frames[i].duration !== ms);
    if (!list.length) return;
    this.structural(
      list.length > 1 ? 'Frame Durations' : 'Frame Duration',
      () => {
        for (const i of list) this.frames[i].duration = ms;
      },
      'film',
      0,
    );
  }

  /**
   * Adds animations after the last frame, as the character creator does: for each, `frames` new frames of `ms`
   * each under a tag of its own. Animated layers get empty cels, or copies of frame `copyFrom`'s drawing so
   * every move starts from that pose. Goes to the first new frame. One undoable step. An animation with a `group`
   * goes into the tag group of that name, which is made if there is none.
   */
  appendAnimations(anims: { name: string; frames: number; ms: number; dir?: TagDir; repeat?: number; group?: string }[], copyFrom: number | null = null, label = 'Add Character Moves') {
    const total = anims.reduce((s, a) => s + Math.max(0, a.frames), 0);
    if (!total) return;
    this.stash();
    const src = copyFrom !== null ? this.frames[copyFrom] ?? null : null;
    let bytes = 0;
    if (src) {
      for (const l of this.layers) {
        const c = isRaster(l) && l.animated ? l.cels.get(src.id) : undefined;
        if (c) bytes += c.canvas.width * c.canvas.height * 4 * total;
      }
    }
    this.structural(
      label,
      () => {
        const first = this.frames.length;
        for (const a of anims) {
          if (a.frames < 1) continue;
          const from = this.frames.length;
          for (let i = 0; i < a.frames; i++) {
            const f: Frame = { id: uid('F'), duration: Math.max(10, Math.round(a.ms)) };
            for (const l of this.layers) {
              if (!isRaster(l) || !l.animated) continue;
              const c = src ? l.cels.get(src.id) : undefined;
              l.cels.set(f.id, c ? cloneCel(c) : emptyCel());
            }
            this.frames.push(f);
          }
          const t: Tag = { id: uid('T'), name: a.name, from, to: this.frames.length - 1, color: TAG_COLORS[this.tags.length % TAG_COLORS.length], dir: a.dir ?? 'forward' };
          if (a.repeat && a.repeat > 0) t.repeat = a.repeat;
          if (a.group) t.group = this.groupNamed(a.group).id;
          this.tags.push(t);
        }
        // the new frames have the slice boxes of the pose they start from (or of the last frame)
        const from = src ? this.frames.indexOf(src) : -1;
        this.slices = remapSlices(this.slices, this.frames.map((_, i) => (i < first ? i : from)));
        this.frameIndex = first;
        this.load(this.frames[first].id, true);
      },
      'tag',
      bytes,
    );
  }

  /**
   * Copies a tag's frames to the end of the animation mirrored, left to right ('h') or top to bottom ('v'), under a
   * new tag that plays the same way: walk-right becomes walk-left. Layers shared by every frame stay as they are;
   * slice boxes on the frames are mirrored too. Goes to the first copy. One undoable step; null if there is no such tag.
   * The new tag goes into `group`: the source tag's group when left out, none for null, a group by its id, or a new
   * group (or the one already of that name) for { name }.
   */
  mirrorTag(id: string, name: string, axis: 'h' | 'v' = 'h', group?: string | null | { name: string }): Tag | null {
    const src = this.tags.find((t) => t.id === id);
    if (!src) return null;
    this.stash();
    const run = this.frames.slice(src.from, src.to + 1);
    let bytes = 0;
    for (const l of this.layers) {
      if (!isRaster(l) || !l.animated) continue;
      for (const f of run) {
        const c = l.cels.get(f.id);
        if (c) bytes += c.canvas.width * c.canvas.height * 4;
      }
    }
    const used = new Set(this.tags.map((t) => t.color));
    const tag: Tag = {
      id: uid('T'),
      name,
      from: this.frames.length,
      to: this.frames.length + run.length - 1,
      color: TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[this.tags.length % TAG_COLORS.length],
      dir: src.dir,
    };
    if (src.repeat) tag.repeat = src.repeat;
    this.structural(
      'Mirror Tag',
      () => {
        const first = this.frames.length;
        for (const f of run) {
          const copy: Frame = { id: uid('F'), duration: f.duration };
          for (const l of this.layers) {
            if (!isRaster(l) || !l.animated) continue;
            const c = l.cels.get(f.id);
            l.cels.set(copy.id, c ? mirroredCel(c, axis, this.width, this.height) : emptyCel());
          }
          this.frames.push(copy);
        }
        const g = group === undefined ? src.group : group === null ? undefined : typeof group === 'string' ? group : this.groupNamed(group.name).id;
        if (g && this.tagGroups.some((x) => x.id === g)) tag.group = g;
        this.tags.push(tag);
        this.slices = mirrorSliceFrames(this.slices, src.from, src.to, first, axis, this.width, this.height);
        this.frameIndex = first;
        this.load(this.frames[first].id, true);
      },
      axis === 'h' ? 'flip-h' : 'flip-v',
      bytes,
    );
    return tag;
  }

  /**
   * Adds a tag over frames from..to (one undo step) and returns it. `o.group` puts it in a tag group by id; `newGroup`
   * is a group made in the same step (the tag's `o.group` then names it).
   */
  addTag(from: number, to: number, name?: string, o: { color?: string; dir?: TagDir; repeat?: number; group?: string; data?: UserData } = {}, newGroup?: TagGroup): Tag {
    const lo = Math.max(0, Math.min(from, to));
    const hi = Math.min(this.frames.length - 1, Math.max(from, to));
    const used = new Set(this.tags.map((t) => t.color));
    const color = o.color ?? TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[this.tags.length % TAG_COLORS.length];
    const t: Tag = { id: uid('T'), name: name ?? this.nextTagName(), from: lo, to: hi, color, dir: o.dir ?? 'forward' };
    const repeat = Math.round(o.repeat ?? 0);
    if (repeat > 0) t.repeat = Math.min(65535, repeat);
    if (o.group) t.group = o.group;
    if (o.data) t.data = o.data;
    this.structural(
      'New Tag',
      () => {
        if (newGroup) this.tagGroups.push(newGroup);
        this.tags.push(t);
        this.settleGroups();
      },
      'tag',
      0,
    );
    return t;
  }

  private nextTagName() {
    const names = new Set(this.tags.map((t) => t.name));
    for (let i = 1; ; i++) if (!names.has(`Tag ${i}`)) return `Tag ${i}`;
  }

  /** Changes a tag (one undo step). `newGroup` is a tag group made in the same step, for `patch.group` to name. */
  updateTag(id: string, patch: Partial<Omit<Tag, 'id'>>, label = 'Tag Properties', newGroup?: TagGroup) {
    const t = this.tags.find((x) => x.id === id);
    if (!t) return;
    this.structural(
      label,
      () => {
        const i = this.tags.indexOf(t);
        const n = { ...t, ...patch };
        if (!n.data) delete n.data;
        n.from = Math.max(0, Math.min(this.frames.length - 1, Math.min(n.from, n.to)));
        n.to = Math.max(n.from, Math.min(this.frames.length - 1, Math.max(patch.from ?? t.from, patch.to ?? t.to)));
        this.tags[i] = n;
        if (newGroup) this.tagGroups.push(newGroup);
        // a tag leaving its group may leave the group empty
        this.settleGroups();
      },
      'tag',
      0,
    );
  }

  removeTag(id: string) {
    if (!this.tags.some((t) => t.id === id)) return;
    this.structural(
      'Delete Tag',
      () => {
        this.tags = this.tags.filter((t) => t.id !== id);
        this.settleGroups();
      },
      'tag',
      0,
    );
  }

  /** The tag the current frame is in (the innermost one when tags overlap). */
  tagAt(i = this.frameIndex): Tag | null {
    let best: Tag | null = null;
    for (const t of this.tags) if (i >= t.from && i <= t.to && (!best || t.to - t.from < best.to - best.from)) best = t;
    return best;
  }

  // ---------- slices ----------

  /** Adds a slice (one undo step). */
  addSlice(s: Slice, label = 'New Slice') {
    this.structural(label, () => this.slices.push(s), 'slice', 0);
  }

  /** Replaces a slice with what `fn` makes of it (one undo step); nothing happens when it comes back unchanged. */
  updateSlice(id: string, fn: (s: Slice) => Slice, label = 'Slice Properties') {
    const i = this.slices.findIndex((x) => x.id === id);
    if (i < 0) return;
    const next = fn(this.slices[i]);
    if (JSON.stringify(next) === JSON.stringify(this.slices[i])) return;
    this.structural(label, () => (this.slices[i] = { ...next, id }), 'slice', 0);
  }

  removeSlice(id: string) {
    if (!this.slices.some((s) => s.id === id)) return;
    this.structural('Delete Slice', () => (this.slices = this.slices.filter((s) => s.id !== id)), 'trash', 0);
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
    if (!isRaster(layer)) throw new Error(layer.kind === 'group' ? 'Groups have no pixels' : 'Adjustment layers have no pixels');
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

  /** Sets the pixel aspect ratio as one undoable step (nothing happens when the pixels already show that shape). */
  setPixelRatio(r: PixelRatio) {
    const before = this.pixelRatio;
    if (sameRatio(before, r)) return;
    const after: PixelRatio = { w: r.w, h: r.h };
    const set = (to: PixelRatio) => {
      const was = this.pixelRatio;
      this.pixelRatio = to;
      this.events.emit('pixelRatio', was);
    };
    set(after);
    // the ratio is the document's, not a frame's: undoing it stays on the frame shown
    const entry = new FnEntry('Pixel Aspect Ratio', () => set(before), () => set(after));
    entry.frame = null;
    this.history.push(entry);
  }

  /**
   * Adds a layer at flat index `index`, in the group the caller gave it (layer.parent). Without an index it goes
   * where Photoshop puts new layers: just above the active one, in its group, or at the top of an open group.
   */
  addLayer(layer: Layer, index?: number, label = 'New Layer') {
    const prevActive = this.activeId;
    let at = index;
    if (at === undefined) {
      const place = placeAbove(this.layers, this.active);
      at = place.index;
      layer.parent = place.parent;
      layer.clip = place.clip;
    }
    const apply = () => {
      this.layers.splice(at!, 0, layer);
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

  /** Deletes a layer; a group goes with everything inside it. */
  removeLayer(layer: Layer, label = 'Delete Layer') {
    const { from: idx, to } = blockRange(this.layers, layer);
    if (idx < 0) return;
    const block = this.layers.slice(idx, to + 1);
    const prevActive = this.activeId;
    const apply = () => {
      this.layers.splice(idx, block.length);
      if (block.some((l) => l.id === this.activeId)) {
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
        this.layers.splice(idx, 0, ...block);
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

  /**
   * Changes which layers there are, their order, their groups or their clipping as one undoable step. fn may add
   * and remove layers and set `parent` and `clip`, but must leave pixels alone. Not tied to a frame.
   */
  rearrange(label: string, fn: () => void, icon = 'layers', bytes = 0) {
    const take = () => ({ layers: [...this.layers], parents: this.layers.map((l) => l.parent), clips: this.layers.map((l) => l.clip), active: this.activeId });
    const put = (s: ReturnType<typeof take>) => {
      this.layers = [...s.layers];
      s.layers.forEach((l, i) => {
        l.parent = s.parents[i];
        l.clip = s.clips[i];
      });
      this.activeId = s.active;
      this.structureChanged();
      this.events.emit('active', undefined);
    };
    const before = take();
    fn();
    const after = take();
    this.structureChanged();
    this.events.emit('active', undefined);
    const entry = new FnEntry(label, () => put(before), () => put(after), bytes, icon);
    entry.frame = null;
    this.history.push(entry);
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
    this.stash();
    return {
      width: this.width,
      height: this.height,
      activeId: this.activeId,
      selection: this.selection.snapshot(),
      frames: this.frames.map((f) => ({ ...f })),
      frameIndex: this.frameIndex,
      tags: this.tags.map((t) => ({ ...t })),
      tagGroups: this.tagGroups.map((g) => ({ ...g })),
      slices: cloneSlices(this.slices),
      palette: this.palette,
      colorMode: this.colorMode,
      transparentIndex: this.transparentIndex,
      guides: this.guides.map((g) => ({ ...g })),
      layers: this.layers.map((layer) => {
        const s: LayerSnapshot = {
          layer,
          props: getProps(layer),
          parent: layer.parent,
          mask: layer.mask,
          maskEnabled: layer.mask?.enabled ?? false,
        };
        if (isRaster(layer)) {
          s.canvas = layer.canvas;
          s.x = layer.x;
          s.y = layer.y;
          s.kind = layer.kind;
          s.text = layer.text ? { ...layer.text, color: { ...layer.text.color } } : null;
          s.animated = layer.animated;
          s.cels = [...layer.cels].map(([id, c]): [string, Cel] => [id, celWithOwnText(c)]);
          s.celOpacity = layer.celOpacity;
          s.celLink = layer.celLink;
          s.celZ = [...layer.celZ];
          s.celData = [...layer.celData];
        } else if (layer.kind === 'adjustment') {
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
    this.frames = s.frames.map((f) => ({ ...f }));
    this.frameIndex = s.frameIndex;
    this.tags = s.tags.map((t) => ({ ...t }));
    this.tagGroups = s.tagGroups.map((g) => ({ ...g }));
    this.slices = cloneSlices(s.slices);
    this.palette = s.palette;
    this.colorMode = s.colorMode;
    this.transparentIndex = s.transparentIndex;
    if (s.guides) this.guides = s.guides.map((g) => ({ ...g }));
    this.loaded = this.frames[this.frameIndex].id;
    this.stampAll++;
    this.layers = s.layers.map((ls) => {
      const l = ls.layer;
      setProps(l, ls.props);
      l.parent = ls.parent;
      l.mask = ls.mask;
      if (l.mask) l.mask.enabled = ls.maskEnabled;
      if (isRaster(l)) {
        l.setCanvas(ls.canvas!, ls.x!, ls.y!, ls.mask);
        l.kind = ls.kind!;
        l.text = ls.text ? { ...ls.text, color: { ...ls.text.color } } : null;
        l.animated = ls.animated ?? true;
        l.cels = new Map((ls.cels ?? []).map(([id, c]): [string, Cel] => [id, celWithOwnText(c)]));
        l.celOpacity = ls.celOpacity ?? 1;
        l.celLink = ls.celLink ?? null;
        l.celZ = new Map(ls.celZ ?? []);
        l.celData = new Map(ls.celData ?? []);
      } else if (ls.adj && l.kind === 'adjustment') {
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
    this.events.emit('frames', undefined);
    this.events.emit('frame', undefined);
    this.events.emit('slices', undefined);
    this.events.emit('guides', undefined);
  }

  /**
   * Runs a whole-document operation (resize, crop, flatten...) as one undoable step.
   * The operation must replace canvases rather than draw into existing ones.
   */
  structural(label: string, fn: () => void, icon?: string, bytes?: number) {
    const before = this.captureState();
    fn();
    this.pruneLinks();
    const after = this.captureState();
    if (after.width !== before.width || after.height !== before.height) this.events.emit('resize', undefined);
    this.stampAll++;
    this.structureChanged();
    this.events.emit('selection', undefined);
    this.events.emit('frames', undefined);
    this.events.emit('frame', undefined);
    this.events.emit('slices', undefined);
    this.events.emit('guides', undefined);
    if (bytes === undefined) {
      // canvases the operation made: the after state's, counting each once
      const seen = new Set<HTMLCanvasElement>();
      const old = new Set<HTMLCanvasElement>();
      for (const l of before.layers) {
        if (l.canvas) old.add(l.canvas);
        for (const [, c] of l.cels ?? []) old.add(c.canvas);
      }
      bytes = 0;
      for (const l of after.layers) {
        for (const c of [l.canvas, ...(l.cels ?? []).map(([, x]) => x.canvas)]) {
          if (!c || seen.has(c) || old.has(c)) continue;
          seen.add(c);
          bytes += c.width * c.height * 4;
        }
      }
    }
    // restoring a whole state puts back its own frame: no need to go to the entry's frame first
    const entry = new FnEntry(label, () => this.restoreState(before), () => this.restoreState(after), bytes, icon);
    entry.frame = null;
    this.history.push(entry);
  }

  /** Sets document size and resizes internal buffers (used inside structural operations). */
  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.selection.resize(w, h);
    this.compositor.resize();
  }
}

/** A copy of a cel mirrored across the canvas (w × h): its pixels, its mask and where it sits. Type turns into pixels. */
function mirroredCel(c: Cel, axis: 'h' | 'v', w: number, h: number): Cel {
  const cw = c.canvas.width;
  const ch = c.canvas.height;
  // (a mask lies where its layer does, so it flips within the layer's box)
  const flip = (src: HTMLCanvasElement) => {
    const k = createCanvas(src.width, src.height);
    k.ctx.setTransform(axis === 'h' ? -1 : 1, 0, 0, axis === 'v' ? -1 : 1, axis === 'h' ? cw : 0, axis === 'v' ? ch : 0);
    k.ctx.drawImage(src, 0, 0);
    k.ctx.setTransform(1, 0, 0, 1, 0, 0);
    return k;
  };
  const px = flip(c.canvas);
  const m = c.mask ? flip(c.mask.canvas) : null;
  return {
    canvas: px.canvas,
    x: axis === 'h' ? w - (c.x + cw) : c.x,
    y: axis === 'v' ? h - (c.y + ch) : c.y,
    mask: m && c.mask ? { canvas: m.canvas, ctx: m.ctx, enabled: c.mask.enabled } : null,
    kind: 'raster',
    text: null,
    opacity: c.opacity,
  };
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

/** Renders the flattened current frame into a new canvas, as it would export (reference layers left out). */
export function flattenToCanvas(doc: Doc): HTMLCanvasElement {
  const src = doc.renderFrame(doc.frameIndex, undefined, true);
  const c = createCanvas(doc.width, doc.height);
  c.ctx.drawImage(src, 0, 0);
  return c.canvas;
}
