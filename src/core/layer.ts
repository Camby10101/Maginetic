import { createCanvas, type Ctx } from './canvas';
import type { RGB } from './color';
import { uid } from './events';
import { contains, union, type Rect } from './geom';
import { cloneEffects, type LayerEffects } from './effects';
import type { Tilemap } from './tilemap';
import type { UserData } from './userdata';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'add'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  /** Groups only: the layers inside blend with everything below, as if there were no group. */
  | 'pass-through';

export const BLEND_MODES: { id: BlendMode; label: string; sepBefore?: boolean }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'darken', label: 'Darken', sepBefore: true },
  { id: 'multiply', label: 'Multiply' },
  { id: 'color-burn', label: 'Color Burn' },
  { id: 'lighten', label: 'Lighten', sepBefore: true },
  { id: 'screen', label: 'Screen' },
  { id: 'color-dodge', label: 'Color Dodge' },
  { id: 'add', label: 'Add (Linear Dodge)' },
  { id: 'overlay', label: 'Overlay', sepBefore: true },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'hard-light', label: 'Hard Light' },
  { id: 'difference', label: 'Difference', sepBefore: true },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'hue', label: 'Hue', sepBefore: true },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosity' },
];

/** A group's blend modes: Pass Through first, as in Photoshop, then the layers' own. */
export const GROUP_BLEND_MODES: { id: BlendMode; label: string; sepBefore?: boolean }[] = [
  { id: 'pass-through', label: 'Pass Through' },
  { ...BLEND_MODES[0], sepBefore: true },
  ...BLEND_MODES.slice(1),
];

export const BLEND_INDEX: Record<BlendMode, number> = Object.fromEntries(
  BLEND_MODES.map((m, i) => [m.id, i]),
) as Record<BlendMode, number>;

export function blendOp(m: BlendMode): GlobalCompositeOperation {
  if (m === 'normal' || m === 'pass-through') return 'source-over';
  if (m === 'add') return 'lighter';
  return m;
}

export interface TextStyle {
  text: string;
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  color: RGB;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  antialias: boolean;
  /** An outline drawn outside the letters, this many pixels wide (1–4); 0 or missing: none. */
  outline?: number;
  /** The outline's colour, '#rrggbb' (black when missing). */
  outlineColor?: string;
  /** A drop shadow: the letters and their outline again, moved by (shadowX, shadowY), under them. */
  shadow?: boolean;
  shadowX?: number;
  shadowY?: number;
  /** The shadow's colour, '#rrggbb' (black when missing). */
  shadowColor?: string;
}

export type AdjustmentType =
  | 'brightness-contrast'
  | 'levels'
  | 'curves'
  | 'exposure'
  | 'vibrance'
  | 'hue-saturation'
  | 'color-balance'
  | 'black-white'
  | 'photo-filter'
  | 'channel-mixer'
  | 'invert'
  | 'posterize'
  | 'threshold'
  | 'gradient-map';

export interface AdjustmentSpec {
  type: AdjustmentType;
  params: Record<string, any>;
}

export interface LayerMask {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  enabled: boolean;
}

export function createMask(w: number, h: number, reveal: boolean): LayerMask {
  const { canvas, ctx } = createCanvas(w, h);
  if (reveal) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
  }
  return { canvas, ctx, enabled: true };
}

export function cloneMask(m: LayerMask): LayerMask {
  const { canvas, ctx } = createCanvas(m.canvas.width, m.canvas.height);
  ctx.drawImage(m.canvas, 0, 0);
  return { canvas, ctx, enabled: m.enabled };
}

export type LayerKind = 'raster' | 'text' | 'adjustment' | 'group';

export abstract class LayerBase {
  id = uid('L');
  name: string;
  visible = true;
  locked = false;
  opacity = 1;
  blend: BlendMode = 'normal';
  mask: LayerMask | null = null;
  /**
   * A reference layer (a sketch, a traced picture, guides) shows while you draw but is left out of exports,
   * other frames' renders and the animation preview.
   */
  reference = false;
  /** Bumped whenever pixels change, so thumbnails know to refresh. */
  version = 0;
  /**
   * The group the layer sits in (null: the top level). A group's layers, at any depth, sit together directly
   * below the group's own entry in Doc.layers, as in a Photoshop file; see groups.ts.
   */
  parent: GroupLayer | null = null;
  /**
   * A clipping mask: the layer shows only where the nearest unclipped layer below it in the same group (its
   * base) has pixels. With no such layer it draws as usual.
   */
  clip = false;
  /** Live effects (outline, drop shadow, glow, color overlay) drawn from the layer's pixels; null: none. Not on adjustment layers. */
  effects: LayerEffects | null = null;
  /** User Data (Layer Properties): a note and a color kept in files for scripts and game engines. Null: none. */
  data: UserData | null = null;
  abstract readonly kind: LayerKind;

  constructor(name: string) {
    this.name = name;
  }

  touch() {
    this.version++;
  }
}

/**
 * One frame's pixels of an animated layer. The current frame's cel lives in the layer's own
 * fields (canvas, x, y, mask, kind, text); the document swaps cels in and out as frames change,
 * so tools and filters only ever see an ordinary layer.
 */
export interface Cel {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  mask: LayerMask | null;
  kind: 'raster' | 'text';
  text: TextStyle | null;
  /** The cel's own opacity (0–1), on top of the layer's, as in Aseprite's Cel Properties. Missing: 1. */
  opacity?: number;
  /**
   * Cels of one layer with the same link are linked, as in Aseprite: they are one cel shown on several frames, sharing
   * its pixels, place, mask, type and opacity, so painting on one paints them all. Missing: the cel is its own.
   */
  link?: string;
}

export class RasterLayer extends LayerBase {
  kind: 'raster' | 'text' = 'raster';
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  x = 0;
  y = 0;
  alphaLocked = false;
  text: TextStyle | null = null;
  /**
   * False when one image is shared by every frame (a background, say). Animated layers keep a
   * cel per frame in `cels`, keyed by frame id; the entry for the current frame may be stale,
   * the layer's own fields are the truth for it.
   */
  animated = true;
  cels = new Map<string, Cel>();
  /** The current cel's opacity (0–1), multiplied with the layer's. A shared layer has one cel, so one value. */
  celOpacity = 1;
  /** The current cel's link (see Cel.link), or null when it is its own: the cels with this link are the same cel. */
  celLink: string | null = null;
  /** New Frame links this layer's new cel to the one it copies instead of copying it (Aseprite's Continuous layers). */
  continuous = false;
  /** A tilemap layer's tileset and tile numbers, kept in step with the pixels (see tilesync.ts). */
  tilemap: Tilemap | null = null;
  /**
   * Each frame's cel z-index (Cel Properties), keyed by frame id; missing: 0. It moves the layer up or down among its
   * neighbours on that frame only (see zindex.ts). Frames keep their own, linked or not, as in Aseprite.
   */
  celZ = new Map<string, number>();
  /** Each frame's cel User Data (Cel Properties), keyed by frame id; missing: none. */
  celData = new Map<string, UserData>();

  constructor(name: string, w: number, h: number, x = 0, y = 0) {
    super(name);
    const c = createCanvas(w, h);
    this.canvas = c.canvas;
    this.ctx = c.ctx;
    this.x = x;
    this.y = y;
  }

  get isText() {
    return this.kind === 'text';
  }

  bounds(): Rect {
    return { x: this.x, y: this.y, w: this.canvas.width, h: this.canvas.height };
  }

  setCanvas(canvas: HTMLCanvasElement, x: number, y: number, mask: LayerMask | null = this.mask) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.x = x;
    this.y = y;
    this.mask = mask;
    this.touch();
  }

  /** Grows the canvas (and mask) so it covers rect r (doc coords). Never shrinks. */
  ensureCovers(r: Rect): boolean {
    const b = this.bounds();
    if (contains(b, { x: r.x, y: r.y }) && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h) return false;
    const u = union(b, r)!;
    const nx = Math.floor(u.x);
    const ny = Math.floor(u.y);
    const nw = Math.ceil(u.x + u.w) - nx;
    const nh = Math.ceil(u.y + u.h) - ny;
    const c = createCanvas(nw, nh);
    c.ctx.drawImage(this.canvas, this.x - nx, this.y - ny);
    let mask = this.mask;
    if (mask) {
      const m = createCanvas(nw, nh);
      // Areas outside the old mask reveal (white), matching how an unbounded mask behaves.
      m.ctx.fillStyle = '#000';
      m.ctx.fillRect(0, 0, nw, nh);
      m.ctx.clearRect(this.x - nx, this.y - ny, this.canvas.width, this.canvas.height);
      m.ctx.drawImage(mask.canvas, this.x - nx, this.y - ny);
      mask = { canvas: m.canvas, ctx: m.ctx, enabled: mask.enabled };
    }
    this.setCanvas(c.canvas, nx, ny, mask);
    return true;
  }
}

export class AdjustmentLayer extends LayerBase {
  readonly kind = 'adjustment' as const;
  adj: AdjustmentSpec;

  constructor(name: string, adj: AdjustmentSpec) {
    super(name);
    this.adj = adj;
  }
}

/**
 * A folder of layers that move, hide, fade, blend and mask together. It has no pixels of its own: its layers are the
 * entries below it in Doc.layers whose parent chain reaches it. Pass Through (the default) lets them blend with what
 * is under the group; any other mode, Normal included, puts them together on their own first.
 */
export class GroupLayer extends LayerBase {
  readonly kind = 'group' as const;
  /** Folded shut in the Layers panel and the timeline. A view setting: kept in files, not an undo step. */
  collapsed = false;

  constructor(name: string) {
    super(name);
    this.blend = 'pass-through';
  }
}

export type Layer = RasterLayer | AdjustmentLayer | GroupLayer;

export const isRaster = (l: Layer | null | undefined): l is RasterLayer => !!l && (l.kind === 'raster' || l.kind === 'text');

export const isGroup = (l: Layer | null | undefined): l is GroupLayer => !!l && l.kind === 'group';

/** Copies the editable properties of a layer, for history and duplication. */
export interface LayerProps {
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blend: BlendMode;
  alphaLocked?: boolean;
  reference?: boolean;
  clip?: boolean;
  /** New frames link this layer's cel (see RasterLayer.continuous). */
  continuous?: boolean;
  effects?: LayerEffects | null;
  /** User Data (null: none). Never changed in place, so copies may share it. */
  data?: UserData | null;
}

export function getProps(l: Layer): LayerProps {
  const p: LayerProps = { name: l.name, visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend, reference: l.reference, clip: l.clip, effects: l.effects ? cloneEffects(l.effects) : null, data: l.data };
  if (isRaster(l)) p.alphaLocked = l.alphaLocked;
  if (isRaster(l)) p.continuous = l.continuous;
  return p;
}

export function setProps(l: Layer, p: Partial<LayerProps>) {
  if (p.name !== undefined) l.name = p.name;
  if (p.visible !== undefined) l.visible = p.visible;
  if (p.locked !== undefined) l.locked = p.locked;
  if (p.opacity !== undefined) l.opacity = p.opacity;
  if (p.blend !== undefined) l.blend = p.blend;
  if (p.alphaLocked !== undefined && isRaster(l)) l.alphaLocked = p.alphaLocked;
  if (p.reference !== undefined) l.reference = p.reference;
  if (p.clip !== undefined) l.clip = p.clip;
  if (p.continuous !== undefined && isRaster(l)) l.continuous = p.continuous;
  if (p.effects !== undefined) l.effects = p.effects ? cloneEffects(p.effects) : null;
  if (p.data !== undefined) l.data = p.data;
}

/**
 * A copy of the layer, in the same group. A group's copy comes out empty: groups.ts copies the layers inside
 * (duplicateBlock).
 */
export function duplicateLayer(l: Layer): Layer {
  if (l.kind === 'group') {
    const d = new GroupLayer(`${l.name} copy`);
    setProps(d, { ...getProps(l), name: `${l.name} copy` });
    if (l.mask) d.mask = cloneMask(l.mask);
    d.collapsed = l.collapsed;
    d.parent = l.parent;
    return d;
  }
  if (l.kind === 'adjustment') {
    const d = new AdjustmentLayer(`${l.name} copy`, JSON.parse(JSON.stringify(l.adj)));
    setProps(d, { ...getProps(l), name: `${l.name} copy` });
    if (l.mask) d.mask = cloneMask(l.mask);
    d.parent = l.parent;
    return d;
  }
  const d = new RasterLayer(`${l.name} copy`, l.canvas.width, l.canvas.height, l.x, l.y);
  d.ctx.drawImage(l.canvas, 0, 0);
  setProps(d, { ...getProps(l), name: `${l.name} copy` });
  d.kind = l.kind;
  d.text = l.text ? { ...l.text, color: { ...l.text.color } } : null;
  if (l.mask) d.mask = cloneMask(l.mask);
  // the other frames come along; the current frame's entry may be stale (the layer's own fields
  // are the truth for it), so the copy just made stands in for it
  d.celOpacity = l.celOpacity;
  d.animated = l.animated;
  // linked cels stay linked in the copy, under links of its own, each link sharing one copy of its pixels (the
  // current cel's partners may be stale too, so they take the copy of the current cel)
  const links = new Map<string, Cel>();
  if (l.celLink) {
    d.celLink = uid('K');
    links.set(l.celLink, celOf(d));
  }
  for (const [id, c] of l.cels) {
    let k = c.link ? links.get(c.link) : undefined;
    if (!k && c.link) links.set(c.link, (k = { ...cloneCel(c), link: uid('K') }));
    d.cels.set(id, k ?? (c.canvas === l.canvas ? celOf(d) : cloneCel(c)));
  }
  // tilemaps never change in place, so the copy can share its tiles
  d.tilemap = l.tilemap;
  d.celZ = new Map(l.celZ);
  d.celData = new Map(l.celData);
  d.parent = l.parent;
  return d;
}

/** The layer's current pixels as a cel. */
export function celOf(l: RasterLayer): Cel {
  const c: Cel = { canvas: l.canvas, x: l.x, y: l.y, mask: l.mask, kind: l.kind, text: l.text, opacity: l.celOpacity };
  if (l.celLink) c.link = l.celLink;
  return c;
}

/** Loads a cel into the layer's own fields. `touch` bumps the version (thumbnails refresh). */
export function applyCel(l: RasterLayer, c: Cel, touch = true) {
  l.canvas = c.canvas;
  l.ctx = c.canvas.getContext('2d')!;
  l.x = c.x;
  l.y = c.y;
  l.mask = c.mask;
  l.kind = c.kind;
  l.text = c.text;
  l.celOpacity = c.opacity ?? 1;
  l.celLink = c.link ?? null;
  if (touch) l.touch();
}

/**
 * The cel with its own copy of the type settings, which the Type tool edits in place. Undo
 * snapshots keep cels this way so later edits cannot reach back into them. Pixels are shared.
 */
export function celWithOwnText(c: Cel): Cel {
  return c.text ? { ...c, text: { ...c.text, color: { ...c.text.color } } } : c;
}

export function emptyCel(): Cel {
  return { canvas: createCanvas(1, 1).canvas, x: 0, y: 0, mask: null, kind: 'raster', text: null };
}

/** A deep copy of a cel: new canvases, so painting one frame leaves the other alone. The copy is linked to nothing. */
export function cloneCel(c: Cel): Cel {
  const k = createCanvas(c.canvas.width, c.canvas.height);
  k.ctx.drawImage(c.canvas, 0, 0);
  return { canvas: k.canvas, x: c.x, y: c.y, mask: c.mask ? cloneMask(c.mask) : null, kind: c.kind, text: c.text ? { ...c.text, color: { ...c.text.color } } : null, opacity: c.opacity };
}

/** Origin (doc coords) of the pixels a mask covers. */
export function maskOrigin(l: Layer): { x: number; y: number } {
  return isRaster(l) ? { x: l.x, y: l.y } : { x: 0, y: 0 };
}
