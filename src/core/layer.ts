import { createCanvas, type Ctx } from './canvas';
import type { RGB } from './color';
import { uid } from './events';
import { contains, union, type Rect } from './geom';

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
  | 'luminosity';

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

export const BLEND_INDEX: Record<BlendMode, number> = Object.fromEntries(
  BLEND_MODES.map((m, i) => [m.id, i]),
) as Record<BlendMode, number>;

export function blendOp(m: BlendMode): GlobalCompositeOperation {
  if (m === 'normal') return 'source-over';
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

export type LayerKind = 'raster' | 'text' | 'adjustment';

export abstract class LayerBase {
  id = uid('L');
  name: string;
  visible = true;
  locked = false;
  opacity = 1;
  blend: BlendMode = 'normal';
  mask: LayerMask | null = null;
  /** Bumped whenever pixels change, so thumbnails know to refresh. */
  version = 0;
  abstract readonly kind: LayerKind;

  constructor(name: string) {
    this.name = name;
  }

  touch() {
    this.version++;
  }
}

export class RasterLayer extends LayerBase {
  kind: 'raster' | 'text' = 'raster';
  canvas: HTMLCanvasElement;
  ctx: Ctx;
  x = 0;
  y = 0;
  alphaLocked = false;
  text: TextStyle | null = null;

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

export type Layer = RasterLayer | AdjustmentLayer;

export const isRaster = (l: Layer | null | undefined): l is RasterLayer => !!l && l.kind !== 'adjustment';

/** Copies the editable properties of a layer, for history and duplication. */
export interface LayerProps {
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blend: BlendMode;
  alphaLocked?: boolean;
}

export function getProps(l: Layer): LayerProps {
  const p: LayerProps = { name: l.name, visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend };
  if (isRaster(l)) p.alphaLocked = l.alphaLocked;
  return p;
}

export function setProps(l: Layer, p: Partial<LayerProps>) {
  if (p.name !== undefined) l.name = p.name;
  if (p.visible !== undefined) l.visible = p.visible;
  if (p.locked !== undefined) l.locked = p.locked;
  if (p.opacity !== undefined) l.opacity = p.opacity;
  if (p.blend !== undefined) l.blend = p.blend;
  if (p.alphaLocked !== undefined && isRaster(l)) l.alphaLocked = p.alphaLocked;
}

export function duplicateLayer(l: Layer): Layer {
  if (l.kind === 'adjustment') {
    const d = new AdjustmentLayer(`${l.name} copy`, JSON.parse(JSON.stringify(l.adj)));
    setProps(d, { ...getProps(l), name: `${l.name} copy` });
    if (l.mask) d.mask = cloneMask(l.mask);
    return d;
  }
  const d = new RasterLayer(`${l.name} copy`, l.canvas.width, l.canvas.height, l.x, l.y);
  d.ctx.drawImage(l.canvas, 0, 0);
  setProps(d, { ...getProps(l), name: `${l.name} copy` });
  d.kind = l.kind;
  d.text = l.text ? { ...l.text, color: { ...l.text.color } } : null;
  if (l.mask) d.mask = cloneMask(l.mask);
  return d;
}

/** Origin (doc coords) of the pixels a mask covers. */
export function maskOrigin(l: Layer): { x: number; y: number } {
  return isRaster(l) ? { x: l.x, y: l.y } : { x: 0, y: 0 };
}
