// Free transform (scale, rotate and move with handles; skew, distort and perspective with Ctrl) and the crop tool.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import { alphaBounds, createCanvas, cropCanvas, readPixels } from '../core/canvas';
import type { Doc, FloatLive, GroupFloatLive } from '../core/doc';
import { apply, boundsOfPoints, invert, multiply, type Mat, type Point, type Rect } from '../core/geom';
import { groupContentBounds, transformGroup } from '../core/groupops';
import { descendantsOf, hiddenBy, lockedBy } from '../core/groups';
import { isGroup, isRaster, type GroupLayer, type RasterLayer } from '../core/layer';
import { cropDocument, pixelArtOf, pixelArtThrough, pixelMaskThrough, transformedBounds, transformLayer, type Interp } from '../core/ops';
import type { PixelArtSource } from '../core/pixelscale';
import { isSkew } from '../core/pixelskew';
import { snapBoxMove, snapPoint } from '../core/snapping';
import { affineOf, applyH, convexQuad, fromAffine, isAffineH, multiplyH, rectToQuad, warpImage, type Homography, type Quad } from '../core/warp';
import { skewArtThrough, skewMaskThrough, warpBounds, warpLayer, type Warp } from '../core/warpops';
import { toast } from '../ui/feedback';
import { button } from '../ui/widgets';
import type { CanvasView } from '../view/view';
import { liftSelection } from './move';
import { snapAt, snapMove, snapper } from './snapto';
import { Tool, type OptSpec, type ToolPointer } from './tool';

/** Square white handle with a dark outline, centred on a viewport point. */
function drawHandle(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const px = Math.round(x);
  const py = Math.round(y);
  ctx.fillStyle = '#000000';
  ctx.fillRect(px - 4, py - 4, 9, 9);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px - 3, py - 3, 7, 7);
}

const HANDLES: [number, number][] = [
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
];

/** Resize cursor for a handle direction, taking rotation into account. */
function resizeCursor(hx: number, hy: number, angle: number): string {
  const a = Math.atan2(hy, hx) + angle;
  const k = ((Math.round(a / (Math.PI / 4)) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}

function actions(...els: HTMLElement[]) {
  const wrap = document.createElement('div');
  wrap.className = 'opt opt-actions';
  wrap.append(...els);
  return wrap;
}

// ---------- free transform ----------

interface XState {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  angle: number;
  /** Skew: how far the box's sides lean, as tangents of the Skew H and Skew V angles (0 when upright). */
  kx?: number;
  ky?: number;
  /**
   * Distort and perspective: where the box's corners have been pulled to, in the box's own pixels (top-left,
   * top-right, bottom-right, bottom-left), before the scale, skew, turn and move above. Null for a plain box.
   */
  warp?: Quad | null;
}

/** What plain handle drags do: Free Transform's scaling, or Edit › Transform's Skew, Distort or Perspective. */
export type TransformMode = 'free' | 'skew' | 'distort' | 'perspective';

/** What a drag does, and from which handle; `along` keeps a skewed side sliding along itself. */
type XHit = { kind: 'move' | 'scale' | 'rotate' | 'skew' | 'slide' | 'distort' | 'perspective'; hx: number; hy: number; along?: boolean };

/** Why a group's corners won't distort: it goes through one matrix (see transformGroup). */
const GROUP_NO_DISTORT = 'A group can be scaled, turned and skewed, but Distort and Perspective work on one layer at a time. Ctrl-drag a side to skew the group.';

/** Skew stops short of lying flat (89°). */
const MAX_SKEW = Math.tan((89 * Math.PI) / 180);
const clampSkew = (k: number) => Math.max(-MAX_SKEW, Math.min(MAX_SKEW, Number.isFinite(k) ? k : 0));

/** The box's corners, in its own pixels, as handle order (hx, hy) names them: 0 top-left … 3 bottom-left. */
const cornerIndex = (hx: number, hy: number) => (hy < 0 ? (hx < 0 ? 0 : 1) : hx > 0 ? 2 : 3);

/** Whether p lies inside the quad (any convex quad, either way round). */
function insideQuad(q: Point[], p: Point): boolean {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    const s = Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    if (!s) continue;
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

const RESAMPLE: Interp[] = ['bicubic', 'nearest', 'pixel'];

const FREE_HINT =
  'Drag a handle to scale (Shift: free, Alt: from center). Ctrl-drag a side to skew, a corner to distort; Ctrl+Alt+Shift-drag a corner for perspective. Drag outside to rotate (Shift: 15°). Enter applies, Esc cancels.';
const MODE_HINTS: Record<TransformMode, string> = {
  free: FREE_HINT,
  skew: 'Skew: drag a side to slant the box, a corner to slide it along an edge (Alt: from center). Enter applies, Esc cancels.',
  distort: 'Distort: drag a corner anywhere, or a side to move it (Alt: from center). Enter applies, Esc cancels.',
  perspective: 'Perspective: drag a corner to pull it and its neighbour apart or together. Enter applies, Esc cancels.',
};

const MODE_LABELS: Record<TransformMode, string> = { free: 'Free Transform', skew: 'Skew', distort: 'Distort', perspective: 'Perspective' };

/** Pixels in a distorted preview worked out one by one while dragging; bigger ones are worked out coarsely until the drag ends. */
const WARP_LIVE_PIXELS = 600_000;

export class TransformTool extends Tool {
  readonly id = 'transform';
  readonly name = 'Free Transform';
  readonly icon = 'transform';
  readonly group = 'transform';
  readonly transient = true;
  hint = FREE_HINT;
  cursor = 'move';
  opts = toolOptions('transform', { interp: 'bicubic', w: 100, h: 100, angle: 0, skewH: 0, skewV: 0 });
  /** What plain handle drags do in this transform, and in the next one (Edit › Transform sets it, then starts). */
  mode: TransformMode = 'free';
  nextMode: TransformMode = 'free';
  /** Tool to go back to when the transform ends. */
  returnTo = 'move';
  private doc_: Doc | null = null;
  private layer: RasterLayer | null = null;
  /** A group being transformed (with everything in it) in place of a layer. */
  private groupLayer: GroupLayer | null = null;
  private live: FloatLive | GroupFloatLive | null = null;
  /** Doc position and size of the pixels being transformed. */
  private ox = 0;
  private oy = 0;
  /** Where the box starts inside the float canvas (the whole layer canvas when there is no selection). */
  private cox = 0;
  private coy = 0;
  private w = 1;
  private h = 1;
  private st: XState = { cx: 0, cy: 0, sx: 1, sy: 1, angle: 0 };
  private drag: (XHit & { start: XState; p0: Point }) | null = null;
  private modified = false;
  /** For Pixel art (clean): the box's pixels made ready once per transform, its mask, and the frame working it out. */
  private art: PixelArtSource | null = null;
  private artMask: HTMLCanvasElement | null = null;
  private artFrame = 0;
  /** For distort and perspective: the box's pixels and mask, read once per transform, and the frame drawing them. */
  private warpSrc: { pixels: ImageData; mask: ImageData | null } | null = null;
  private warpFrame = 0;
  /** A big distorted picture was drawn coarsely during a drag: draw it properly once the drag ends. */
  private warpCoarse = false;

  constructor(app: App) {
    super(app);
  }

  /** Changes what plain handle drags do (Edit › Transform › Skew, Distort, Perspective). */
  setMode(mode: TransformMode) {
    this.mode = mode;
    this.hint = MODE_HINTS[mode];
    this.app.status(this.hint);
  }

  options(): OptSpec[] {
    return [
      { type: 'number', key: 'w', label: 'W', min: -5000, max: 5000, step: 0.1, unit: '%', width: 58 },
      { type: 'number', key: 'h', label: 'H', min: -5000, max: 5000, step: 0.1, unit: '%', width: 58 },
      { type: 'number', key: 'angle', label: 'Angle', min: -180, max: 180, step: 0.1, unit: '°', width: 54 },
      { type: 'number', key: 'skewH', label: 'Skew H', min: -89, max: 89, step: 0.1, unit: '°', width: 54, tip: 'Horizontal skew: how far the sides lean (or Ctrl-drag the top or bottom handle)' },
      { type: 'number', key: 'skewV', label: 'Skew V', min: -89, max: 89, step: 0.1, unit: '°', width: 54, tip: 'Vertical skew: how far the top and bottom lean (or Ctrl-drag a side handle)' },
      { type: 'sep' },
      {
        type: 'select',
        key: 'interp',
        label: 'Resample',
        options: [
          { value: 'bicubic', label: 'Smooth' },
          { value: 'nearest', label: 'Nearest' },
          { value: 'pixel', label: 'Pixel art (clean)' },
        ],
        width: 150,
        tip: 'Smooth blends pixels (photos). Nearest copies the nearest pixel. Pixel art (clean) keeps outlines and thin lines one pixel wide, keeps small details when shrinking and turns without jaggies, using only the art\'s own colors',
      },
      { type: 'spacer' },
      {
        type: 'custom',
        render: () =>
          actions(
            button('Cancel', () => this.end(false), { small: true, icon: 'close', tip: 'Cancel transform (Esc)' }),
            button('Apply', () => this.end(true), { small: true, primary: true, icon: 'check', tip: 'Apply transform (Enter)' }),
          ),
      },
    ];
  }

  get busy() {
    return this.live !== null;
  }

  get hidesSelection() {
    return this.live !== null;
  }

  /** Applies or cancels, then returns to the previous tool. */
  end(apply: boolean) {
    if (apply) this.commit();
    else this.cancel();
    this.app.setTool(this.returnTo);
  }

  activate() {
    if (!this.live && !this.start()) queueMicrotask(() => this.app.setTool(this.returnTo));
  }

  deactivate() {
    if (this.live) this.commit();
  }

  /** Begins transforming the active layer, or the selected pixels of it. */
  private start(): boolean {
    const mode = this.nextMode;
    this.nextMode = 'free';
    const doc = this.app.doc;
    if (!doc) return false;
    const layer = doc.active;
    if (isGroup(layer)) return this.startGroup(doc, layer, mode);
    if (!isRaster(layer)) {
      toast('Free Transform needs a pixel or type layer.');
      return false;
    }
    if (layer.locked) {
      toast(`"${layer.name}" is locked.`);
      return false;
    }
    if (!layer.visible) {
      toast(`"${layer.name}" is hidden.`);
      return false;
    }
    this.doc_ = doc;
    this.layer = layer;
    this.modified = false;
    this.art = null;
    this.artMask = null;
    this.warpSrc = null;
    this.setMode(mode);
    let rect: Rect;
    if (doc.selection.active && layer.kind === 'raster') {
      const f = liftSelection(doc, layer);
      if (!f) {
        toast('The selected area of this layer is empty.');
        return false;
      }
      this.live = f.live;
      this.live.smooth = true;
      rect = f.rect;
    } else {
      // box the layer's visible content, not its whole canvas
      const data = readPixels(layer.ctx, { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height });
      const ab = data ? alphaBounds(data, 0, layer.x, layer.y) : null;
      if (!ab) {
        toast(`"${layer.name}" is empty.`);
        return false;
      }
      rect = ab;
      this.live = {
        kind: 'float',
        layer,
        canvas: layer.canvas,
        matrix: [1, 0, 0, 1, layer.x, layer.y],
        smooth: true,
        hideLayer: true,
        maskCanvas: layer.mask?.canvas,
      };
    }
    this.cox = this.live.canvas === layer.canvas ? rect.x - layer.x : 0;
    this.coy = this.live.canvas === layer.canvas ? rect.y - layer.y : 0;
    this.ox = rect.x;
    this.oy = rect.y;
    this.w = rect.w;
    this.h = rect.h;
    this.st = { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, sx: 1, sy: 1, angle: 0 };
    doc.live = this.live;
    this.update(false);
    return true;
  }

  /**
   * Free Transform on a group: the box goes round what shows of every layer in it, and they all go through it
   * together (see transformGroup). Its "canvas" is the document itself, so the box starts at (ox, oy) in it.
   */
  private startGroup(doc: Doc, g: GroupLayer, mode: TransformMode): boolean {
    const lock = lockedBy(g) ?? descendantsOf(doc.layers, g).find((l) => l.locked);
    if (lock) {
      toast(`"${lock.name}" is locked.`);
      return false;
    }
    const hid = hiddenBy(g);
    if (hid) {
      toast(`"${hid.name}" is hidden.`);
      return false;
    }
    const rect = groupContentBounds(doc, g);
    if (!rect) {
      toast(`"${g.name}" is empty.`);
      return false;
    }
    this.doc_ = doc;
    this.groupLayer = g;
    this.modified = false;
    this.art = null;
    this.artMask = null;
    this.warpSrc = null;
    // a group goes through one matrix (see transformGroup): it scales, turns and skews, but doesn't distort
    if (mode === 'distort' || mode === 'perspective') toast(GROUP_NO_DISTORT);
    this.setMode(mode === 'skew' ? 'skew' : 'free');
    this.live = { kind: 'group-float', layer: g, matrix: [1, 0, 0, 1, 0, 0], smooth: true };
    this.cox = this.ox = rect.x;
    this.coy = this.oy = rect.y;
    this.w = rect.w;
    this.h = rect.h;
    this.st = { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, sx: 1, sy: 1, angle: 0 };
    doc.live = this.live;
    this.update(false);
    return true;
  }

  /** The box's own pixels to document coordinates, leaving out any distortion (see homography). */
  private matrix(s: XState = this.st): Mat {
    const c = Math.cos(s.angle);
    const n = Math.sin(s.angle);
    const kx = s.kx ?? 0;
    const ky = s.ky ?? 0;
    // T(centre) * R(angle) * K(skew) * S(sx, sy) * T(-w/2, -h/2), with K = [1 kx; ky 1]
    const a = s.sx * (c - n * ky);
    const b = s.sx * (n + c * ky);
    const cc = s.sy * (c * kx - n);
    const d = s.sy * (n * kx + c);
    const e = s.cx - (a * this.w) / 2 - (cc * this.h) / 2;
    const f = s.cy - (b * this.w) / 2 - (d * this.h) / 2;
    return [a, b, cc, d, e, f];
  }

  /** The box's own pixels to document coordinates, distortion included. */
  private homography(s: XState = this.st): Homography {
    const a = fromAffine(this.matrix(s));
    const p = s.warp ? rectToQuad(this.w, this.h, s.warp) : null;
    return p ? multiplyH(a, p) : a;
  }

  /** Where a point of the box (in its own pixels) lies in the document. */
  private boxPoint(x: number, y: number, s: XState = this.st): Point {
    if (!s.warp) return apply(this.matrix(s), { x, y });
    return applyH(this.homography(s), { x, y }) ?? apply(this.matrix(s), { x, y });
  }

  private corners(s: XState = this.st): Point[] {
    return [this.boxPoint(0, 0, s), this.boxPoint(this.w, 0, s), this.boxPoint(this.w, this.h, s), this.boxPoint(0, this.h, s)];
  }

  private handlePos(hx: number, hy: number, s: XState = this.st): Point {
    return this.boxPoint(((hx + 1) / 2) * this.w, ((hy + 1) / 2) * this.h, s);
  }

  private update(userChange = true) {
    const doc = this.doc_;
    if (!doc || !this.live) return;
    if (userChange) this.modified = true;
    this.live.matrix = multiply(this.matrix(), [1, 0, 0, 1, -this.cox, -this.coy]);
    this.live.smooth = this.interp === 'bicubic';
    if (this.st.warp) this.warpPreview();
    else this.cleanPreview();
    doc.markPixels(null);
    this.opts.w = Math.round(this.st.sx * 1000) / 10;
    this.opts.h = Math.round(this.st.sy * 1000) / 10;
    this.opts.angle = Math.round(((this.st.angle * 180) / Math.PI) * 10) / 10;
    this.opts.skewH = Math.round(((Math.atan(this.st.kx ?? 0) * 180) / Math.PI) * 10) / 10;
    this.opts.skewV = Math.round(((Math.atan(this.st.ky ?? 0) * 180) / Math.PI) * 10) / 10;
    this.app.events.emit('options', this.id);
    this.view.requestOverlay();
  }

  /** Pixel art (clean) slants a skewed box that isn't turned by sliding whole rows and columns (see pixelskew.ts). */
  private cleanSkew(s: XState = this.st): boolean {
    return this.interp === 'pixel' && !s.warp && Math.abs(Math.sin(s.angle)) < 1e-9 && Math.cos(s.angle) > 0 && isSkew(this.matrix(s));
  }

  /**
   * Distort and perspective preview the result as Apply will make it: drawn at once the first time (so the box never
   * shows undistorted), then at most once a frame. A big picture is worked out coarsely while it is dragged.
   */
  private warpPreview() {
    // (a group never distorts: see startGroup)
    if (this.live?.kind !== 'float') return;
    if (!this.live.result) this.drawWarp();
    else if (!this.warpFrame) {
      this.warpFrame = requestAnimationFrame(() => {
        this.warpFrame = 0;
        this.drawWarp();
      });
    }
  }

  private drawWarp() {
    const doc = this.doc_;
    const live = this.live;
    if (!doc || live?.kind !== 'float' || !this.st.warp) return;
    if (!this.warpSrc) {
      const read = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(this.cox, this.coy, this.w, this.h);
      this.warpSrc = { pixels: read(live.canvas), mask: live.maskCanvas ? read(live.maskCanvas) : null };
    }
    const smooth = this.interp === 'bicubic';
    const h = this.homography();
    const r = warpBounds(doc, { kind: 'projective', h, smooth }, this.w, this.h);
    if (!r) {
      live.result = { canvas: createCanvas(1, 1).canvas, x: 0, y: 0 };
      doc.markPixels(null);
      return;
    }
    const step = this.drag && r.w * r.h > WARP_LIVE_PIXELS ? Math.ceil(Math.sqrt((r.w * r.h) / WARP_LIVE_PIXELS)) : 1;
    this.warpCoarse = step > 1;
    const draw = (src: ImageData) => {
      const out = createCanvas(r.w, r.h);
      const img = warpImage(src, h, r, { smooth, step });
      if (!img) return out.canvas;
      const data = new ImageData(img.width, img.height);
      data.data.set(img.data);
      if (step === 1) out.ctx.putImageData(data, 0, 0);
      else {
        const small = createCanvas(img.width, img.height);
        small.ctx.putImageData(data, 0, 0);
        out.ctx.imageSmoothingEnabled = smooth;
        out.ctx.drawImage(small.canvas, 0, 0, img.width * step, img.height * step);
      }
      return out.canvas;
    };
    live.result = { canvas: draw(this.warpSrc.pixels), x: r.x, y: r.y, mask: this.warpSrc.mask && draw(this.warpSrc.mask) };
    doc.markPixels(null);
  }

  /** The resampling picked, as transformLayer takes it. */
  private get interp(): Interp {
    const v = this.opts.interp as Interp;
    return RESAMPLE.includes(v) ? v : 'bicubic';
  }

  /**
   * Pixel art (clean) previews the real result, as Apply will make it (Smooth and Nearest draw the pixels through the
   * box as they go): worked out at most once a frame, from the box's pixels made ready on the first one.
   */
  private cleanPreview() {
    const live = this.live;
    // (a group previews Pixel art (clean) as Nearest, which is what it gets)
    if (!live || live.kind === 'group-float') return;
    if (this.interp !== 'pixel') {
      live.result = null;
      return;
    }
    if (this.artFrame) return;
    this.artFrame = requestAnimationFrame(() => {
      this.artFrame = 0;
      const doc = this.doc_;
      const live = this.live;
      if (!doc || !live || live.kind === 'group-float' || this.interp !== 'pixel' || this.st.warp) return;
      if (!this.art) {
        const c = createCanvas(this.w, this.h);
        c.ctx.drawImage(live.canvas, -this.cox, -this.coy);
        this.art = pixelArtOf(c.canvas);
        this.artMask = live.maskCanvas ? cropCanvas(live.maskCanvas, { x: this.cox, y: this.coy, w: this.w, h: this.h }).canvas : null;
        if (this.art.plain) toast('Pixel art (clean) works on up to 512 × 512 pixels, so this is resampled as Nearest.');
      }
      const m = this.matrix();
      // a slant without a turn slides whole rows and columns, as Apply does (see commit)
      const skew = this.cleanSkew();
      const r = skew ? warpBounds(doc, { kind: 'skew', m }, this.w, this.h) : transformedBounds(doc, m, this.w, this.h);
      const art = this.art;
      const artMask = this.artMask;
      live.result = !r
        ? { canvas: createCanvas(1, 1).canvas, x: 0, y: 0 }
        : skew
          ? { canvas: skewArtThrough(art, m, r), x: r.x, y: r.y, mask: artMask && skewMaskThrough(art, artMask, m, r) }
          : { canvas: pixelArtThrough(art, m, r), x: r.x, y: r.y, mask: artMask && pixelMaskThrough(art, artMask, m, r) };
      doc.markPixels(null);
    });
  }

  optionChanged(key: string) {
    if (!this.live) return;
    const nz = (v: number) => (Math.abs(v) < 0.01 ? 0.01 : v);
    if (key === 'w') this.st.sx = nz((this.opts.w as number) / 100);
    if (key === 'h') this.st.sy = nz((this.opts.h as number) / 100);
    if (key === 'angle') this.st.angle = ((this.opts.angle as number) * Math.PI) / 180;
    if (key === 'skewH' || key === 'skewV') {
      const k = clampSkew(Math.tan(((this.opts[key] as number) * Math.PI) / 180));
      const next = { ...this.st, [key === 'skewH' ? 'kx' : 'ky']: k };
      // leaning both ways by 45° or more would fold the box flat
      if (Math.abs(1 - (next.kx ?? 0) * (next.ky ?? 0)) < 0.02) {
        toast('That skew would fold the box flat.');
        this.update(this.modified);
        return;
      }
      this.st = next;
    }
    this.update(key !== 'interp' || this.modified);
  }

  /** Coordinates of a doc point relative to the box centre, with rotation and skew removed (the sides run straight). */
  private toLocal(p: Point, s: XState): Point {
    const c = Math.cos(-s.angle);
    const n = Math.sin(-s.angle);
    const dx = p.x - s.cx;
    const dy = p.y - s.cy;
    const x = dx * c - dy * n;
    const y = dx * n + dy * c;
    const kx = s.kx ?? 0;
    const ky = s.ky ?? 0;
    if (!kx && !ky) return { x, y };
    const det = 1 - kx * ky;
    return { x: (x - kx * y) / det, y: (y - ky * x) / det };
  }

  private hit(p: ToolPointer): XHit {
    for (const [hx, hy] of HANDLES) {
      const hp = this.handlePos(hx, hy);
      const q = this.view.toScreen(hp.x, hp.y);
      if (Math.abs(q.x - p.sx) <= 6 && Math.abs(q.y - p.sy) <= 6) return { kind: 'scale', hx, hy };
    }
    // inside the box, skewed or distorted as it may be
    if (insideQuad(this.corners(), p)) return { kind: 'move', hx: 0, hy: 0 };
    return { kind: 'rotate', hx: 0, hy: 0 };
  }

  /**
   * What dragging handle (hx, hy) does with these keys: Ctrl skews with a side and distorts with a corner, Ctrl+Alt+Shift
   * puts a corner in perspective, and Edit › Transform's modes make plain drags do so (Skew slides a corner along an edge).
   */
  private handleKind(hx: number, hy: number, k: { ctrl: boolean; alt: boolean; shift: boolean }): XHit['kind'] {
    const side = hx === 0 || hy === 0;
    let mode = this.mode;
    if (mode === 'free' && k.ctrl) mode = side ? 'skew' : k.alt && k.shift ? 'perspective' : 'distort';
    if (mode === 'free') return 'scale';
    if (side) return 'skew';
    return mode === 'skew' ? 'slide' : mode;
  }

  hover(p: ToolPointer) {
    if (!this.live) return;
    const t = this.hit(p);
    let c = t.kind === 'rotate' ? 'alias' : 'move';
    if (t.kind === 'scale') {
      const k = this.handleKind(t.hx, t.hy, p);
      // a skewed side moves along itself; corners pulled about show the plain arrow, as in Photoshop
      c = k === 'scale' ? resizeCursor(t.hx, t.hy, this.st.angle) : k === 'skew' ? resizeCursor(Math.abs(t.hy), Math.abs(t.hx), this.st.angle) : 'default';
    }
    if (c !== this.cursor) {
      this.cursor = c;
      this.view.updateCursor();
    }
  }

  /** The cursor follows Ctrl, Alt and Shift as they go down and up over a handle. */
  private hoverWith(e: KeyboardEvent) {
    const p = this.view.lastToolPointer;
    if (!p || this.drag || !this.live) return;
    this.hover({ ...p, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey });
  }

  down(p: ToolPointer) {
    if (!this.live) return;
    const t = this.hit(p);
    let kind = t.kind;
    let along = false;
    if (t.kind === 'scale') {
      kind = this.handleKind(t.hx, t.hy, p);
      // a group skews by its sides, but its corners can't be pulled about (see startGroup): say so, and change nothing
      if (this.groupLayer && (kind === 'distort' || kind === 'perspective' || kind === 'slide')) {
        toast(GROUP_NO_DISTORT);
        return;
      }
      // Skew and Perspective slide a side along itself, as Ctrl+Shift does in Free Transform
      along = kind === 'skew' && (this.mode === 'skew' || this.mode === 'perspective' || (this.mode === 'free' && p.shift));
    }
    this.drag = { ...t, kind, along, start: { ...this.st }, p0: { x: p.x, y: p.y } };
  }

  move(p: ToolPointer) {
    const d = this.drag;
    if (!d) return;
    const s0 = d.start;
    if (d.kind === 'move') {
      let dx = p.x - d.p0.x;
      let dy = p.y - d.p0.y;
      if (p.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      // whole-pixel moves keep pixel art crisp when nothing else changed
      const whole = s0.angle === 0 && s0.sx === 1 && s0.sy === 1;
      if (whole) {
        dx = Math.round(dx);
        dy = Math.round(dy);
      }
      // the box's edges or middle line up with guides and the rest (Shift keeps to one axis)
      const sn = snapper(this.doc_, this.view.zoom);
      if (sn) {
        const to = snapBoxMove(boundsOfPoints(this.corners(s0)), dx, dy, sn.t, sn.tol, whole);
        if (!p.shift || dy === 0) dx = to.x;
        if (!p.shift || dx === 0) dy = to.y;
      }
      this.st = { ...s0, cx: s0.cx + dx, cy: s0.cy + dy };
    } else if (d.kind === 'rotate') {
      const a0 = Math.atan2(d.p0.y - s0.cy, d.p0.x - s0.cx);
      const a1 = Math.atan2(p.y - s0.cy, p.x - s0.cx);
      let ang = s0.angle + (a1 - a0);
      if (p.shift) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      this.st = { ...s0, angle: ang };
    } else {
      // the dragged handle lands on guides and the rest
      const sn = snapper(this.doc_, this.view.zoom);
      const q = sn ? { ...p, ...snapPoint(p, sn.t, sn.tol) } : p;
      if (d.kind === 'scale') this.st = this.scaled(s0, d, q);
      else {
        const next = d.kind === 'skew' && !s0.warp ? this.skewed(s0, d, q) : this.reshaped(s0, d, q);
        // a box that would fold over or flatten keeps its last good shape
        if (!next) return;
        this.st = next;
      }
    }
    this.update();
  }

  /**
   * A side of a plain box dragged (Ctrl, or Skew): the side moves with the pointer while the opposite side stays put
   * (Alt: moves the other way, around the centre), so the box slants, and stretches as the side moves out or in. With
   * `along` the side only slides along itself.
   */
  private skewed(s0: XState, d: XHit, p: ToolPointer): XState | null {
    const c = Math.cos(s0.angle);
    const n = Math.sin(s0.angle);
    // how far the pointer is from where the handle started, turned into the box's frame
    const h0 = this.handlePos(d.hx, d.hy, s0);
    let mx = (p.x - h0.x) * c + (p.y - h0.y) * n;
    let my = -(p.x - h0.x) * n + (p.y - h0.y) * c;
    const kx = s0.kx ?? 0;
    const ky = s0.ky ?? 0;
    const W = this.w * s0.sx;
    const H = this.h * s0.sy;
    // the box's sides as vectors: across (left to right) and down (top to bottom)
    let u = { x: W, y: ky * W };
    let v = { x: kx * H, y: H };
    const upright = d.hx !== 0;
    if (d.along) {
      const dir = upright ? v : u;
      const t = (mx * dir.x + my * dir.y) / (dir.x * dir.x + dir.y * dir.y || 1);
      mx = dir.x * t;
      my = dir.y * t;
    }
    const k = p.alt ? 2 : 1;
    const sgn = upright ? d.hx : d.hy;
    if (upright) u = { x: u.x + sgn * k * mx, y: u.y + sgn * k * my };
    else v = { x: v.x + sgn * k * mx, y: v.y + sgn * k * my };
    if (Math.abs(u.x) < 1e-3 || Math.abs(v.y) < 1e-3) return null;
    const next: XState = { ...s0, sx: u.x / this.w, sy: v.y / this.h, kx: clampSkew(v.x / v.y), ky: clampSkew(u.y / u.x) };
    if (Math.abs(1 - next.kx! * next.ky!) < 0.02) return null;
    // the centre goes half as far as the side (and stays with Alt)
    const ox = k === 2 ? 0 : mx / 2;
    const oy = k === 2 ? 0 : my / 2;
    next.cx = s0.cx + ox * c - oy * n;
    next.cy = s0.cy + ox * n + oy * c;
    return next;
  }

  /**
   * Distort and perspective, on the box's corners in its own pixels (see XState.warp): a corner follows the pointer
   * (Alt: the opposite corner moves the other way); perspective pulls a corner and its neighbour along an edge apart or
   * together; Skew's corners slide along an edge; a distorted box's side moves both its corners. Null when the box
   * would fold over.
   */
  private reshaped(s0: XState, d: XHit & { p0: Point }, p: ToolPointer): XState | null {
    const m0 = this.matrix(s0);
    if (!(Math.abs(m0[0] * m0[3] - m0[1] * m0[2]) > 1e-9)) return null;
    const toBox = invert(m0);
    const w = this.w;
    const h = this.h;
    const q0: Quad = s0.warp ?? [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    const q = q0.map((c) => ({ ...c })) as Quad;
    const at = apply(toBox, p);
    if (d.kind === 'skew') {
      // a side of a distorted box: both its corners move as the pointer does
      const a = apply(toBox, d.p0);
      let dx = at.x - a.x;
      let dy = at.y - a.y;
      const i = d.hy === -1 ? 0 : d.hx === 1 ? 1 : d.hy === 1 ? 2 : 3;
      const j = (i + 1) % 4;
      if (d.along) {
        const ex = q0[j].x - q0[i].x;
        const ey = q0[j].y - q0[i].y;
        const t = (dx * ex + dy * ey) / (ex * ex + ey * ey || 1);
        dx = ex * t;
        dy = ey * t;
      }
      for (const k of [i, j]) q[k] = { x: q0[k].x + dx, y: q0[k].y + dy };
      if (p.alt) for (const k of [(i + 2) % 4, (i + 3) % 4]) q[k] = { x: q0[k].x - dx, y: q0[k].y - dy };
    } else {
      const i = cornerIndex(d.hx, d.hy);
      let dx = at.x - q0[i].x;
      let dy = at.y - q0[i].y;
      if (d.kind === 'perspective') {
        // along the top or bottom edge pulls the corner and its neighbour on that edge apart or together; along a side,
        // the neighbour on that side
        const across = Math.abs(dx) >= Math.abs(dy);
        const k = across ? i ^ 1 : 3 - i;
        if (across) {
          q[i].x = q0[i].x + dx;
          q[k].x = q0[k].x - dx;
        } else {
          q[i].y = q0[i].y + dy;
          q[k].y = q0[k].y - dy;
        }
      } else {
        if (d.kind === 'slide') {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        q[i] = { x: q0[i].x + dx, y: q0[i].y + dy };
        if (p.alt) {
          const o = (i + 2) % 4;
          q[o] = { x: q0[o].x - dx, y: q0[o].y - dy };
        }
      }
    }
    if (!convexQuad(q)) return null;
    return { ...s0, warp: q };
  }

  /** A distorted box that is a parallelogram after all: the same transform as a plain scale, skew and turn. */
  private unwarped(s: XState): XState | null {
    const h = this.homography(s);
    if (!s.warp || !isAffineH(h)) return null;
    const m = affineOf(h);
    // the turn taken out leaves K·S = [sx, kx·sy; ky·sx, sy]
    const c = Math.cos(s.angle);
    const n = Math.sin(s.angle);
    const sx = c * m[0] + n * m[1];
    const kysx = -n * m[0] + c * m[1];
    const kxsy = c * m[2] + n * m[3];
    const sy = -n * m[2] + c * m[3];
    if (Math.abs(sx) < 1e-6 || Math.abs(sy) < 1e-6) return null;
    const centre = apply(m, { x: this.w / 2, y: this.h / 2 });
    return { cx: centre.x, cy: centre.y, sx, sy, angle: s.angle, kx: clampSkew(kxsy / sy), ky: clampSkew(kysx / sx), warp: null };
  }

  private scaled(s0: XState, d: XHit, p: ToolPointer): XState {
    let l = this.toLocal(p, s0);
    const W0 = this.w * s0.sx;
    const H0 = this.h * s0.sy;
    if (s0.warp) {
      // a distorted box's handles aren't where a plain box's are: drag relative to where this one started
      const at = this.toLocal(this.handlePos(d.hx, d.hy, s0), s0);
      l = { x: l.x + (d.hx * W0) / 2 - at.x, y: l.y + (d.hy * H0) / 2 - at.y };
    }
    let L = -W0 / 2;
    let R = W0 / 2;
    let T = -H0 / 2;
    let B = H0 / 2;
    if (d.hx === 1) R = l.x;
    if (d.hx === -1) L = l.x;
    if (d.hy === 1) B = l.y;
    if (d.hy === -1) T = l.y;
    if (p.alt) {
      if (d.hx === 1) L = -R;
      if (d.hx === -1) R = -L;
      if (d.hy === 1) T = -B;
      if (d.hy === -1) B = -T;
    }
    if (d.hx !== 0 && d.hy !== 0 && !p.shift) {
      // corners keep the aspect ratio unless Shift is held
      const kx = (R - L) / (W0 || 1);
      const ky = (B - T) / (H0 || 1);
      const k = Math.abs(kx) > Math.abs(ky) ? kx : ky;
      const W = W0 * k;
      const H = H0 * k;
      if (p.alt) {
        L = -W / 2;
        R = W / 2;
        T = -H / 2;
        B = H / 2;
      } else {
        if (d.hx === 1) R = L + W;
        else L = R - W;
        if (d.hy === 1) B = T + H;
        else T = B - H;
      }
    }
    // the new middle, skewed and turned back into the document
    const lx = (L + R) / 2;
    const ly = (T + B) / 2;
    const mx = lx + (s0.kx ?? 0) * ly;
    const my = (s0.ky ?? 0) * lx + ly;
    const c = Math.cos(s0.angle);
    const n = Math.sin(s0.angle);
    const nz = (v: number) => (Math.abs(v) < 0.001 ? 0.001 : v);
    return {
      ...s0,
      cx: s0.cx + mx * c - my * n,
      cy: s0.cy + mx * n + my * c,
      sx: nz((R - L) / this.w),
      sy: nz((B - T) / this.h),
      angle: s0.angle,
    };
  }

  up() {
    const d = this.drag;
    this.drag = null;
    if (!d || !this.live || !this.st.warp) return;
    // a distorted box that came out a parallelogram is plain again (its skew shows in the fields); a big one drawn
    // coarsely while dragging is drawn properly now
    const plain = this.unwarped(this.st);
    if (plain) {
      this.st = plain;
      this.update();
    } else if (this.warpCoarse) this.drawWarp();
  }

  keyDown(e: KeyboardEvent) {
    if (!this.live) return false;
    if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt' || e.key === 'Shift') {
      this.hoverWith(e);
      return false;
    }
    if (e.key === 'Enter') {
      this.end(true);
      return true;
    }
    if (e.key === 'Escape') {
      this.end(false);
      return true;
    }
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[e.key];
    if (dir) {
      const n = e.shiftKey ? 10 : 1;
      this.st.cx += dir[0] * n;
      this.st.cy += dir[1] * n;
      this.update();
      return true;
    }
    return false;
  }

  keyUp(e: KeyboardEvent) {
    if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt' || e.key === 'Shift') this.hoverWith(e);
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    if (!this.live) return;
    const pts = this.corners().map((q) => view.toScreen(q.x, q.y));
    ctx.save();
    ctx.lineWidth = 1;
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(Math.round(q.x) + 0.5, Math.round(q.y) + 0.5) : ctx.moveTo(Math.round(q.x) + 0.5, Math.round(q.y) + 0.5)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [hx, hy] of HANDLES) {
      const q = this.handlePos(hx, hy);
      const s = view.toScreen(q.x, q.y);
      drawHandle(ctx, s.x, s.y);
    }
    // centre marker
    const c = view.toScreen(this.st.cx, this.st.cy);
    const cx = Math.round(c.x);
    const cy = Math.round(c.y);
    ctx.fillStyle = '#000';
    ctx.fillRect(cx - 4, cy - 1, 9, 3);
    ctx.fillRect(cx - 1, cy - 4, 3, 9);
    ctx.fillStyle = '#fff';
    ctx.fillRect(cx - 3, cy, 7, 1);
    ctx.fillRect(cx, cy - 3, 1, 7);
    ctx.restore();
  }

  commit(): boolean {
    if (this.groupLayer) return this.commitGroup();
    const doc = this.doc_;
    const layer = this.layer;
    if (!doc || !layer || !this.live) return false;
    this.live = null;
    doc.live = null;
    if (this.modified) {
      const wasText = layer.kind === 'text';
      // the tool's matrix maps the lifted pixels; transformLayer wants doc coords to doc coords
      const m = multiply(this.matrix(), [1, 0, 0, 1, -this.ox, -this.oy]);
      // Edit › Transform's commands name their step as Photoshop does
      const label = this.mode === 'free' ? 'Free Transform' : MODE_LABELS[this.mode];
      const icon = this.mode === 'free' ? 'transform' : this.mode;
      try {
        // distorted and in perspective, or slanted the Pixel art (clean) way, it goes through warpLayer
        if (this.st.warp) {
          const h = multiplyH(this.homography(), [1, 0, -this.ox, 0, 1, -this.oy, 0, 0, 1]);
          warpLayer(doc, layer, { kind: 'projective', h, smooth: this.interp === 'bicubic' }, label, icon);
        } else if (this.cleanSkew()) warpLayer(doc, layer, { kind: 'skew', m } satisfies Warp, label, icon);
        else transformLayer(doc, layer, m, this.interp, label, icon);
        if (wasText) toast('The type layer was converted to pixels.');
      } catch (err) {
        toast((err as Error).message, 'error');
        doc.markPixels(null);
      }
    } else {
      doc.markPixels(null);
    }
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  /** Applies Free Transform to a group: every layer in it, and every mask, as one undo step. */
  private commitGroup(): boolean {
    const doc = this.doc_;
    const g = this.groupLayer;
    if (!doc || !g || !this.live) return false;
    this.live = null;
    doc.live = null;
    if (this.modified) {
      const m = multiply(this.matrix(), [1, 0, 0, 1, -this.ox, -this.oy]);
      try {
        transformGroup(doc, g, m, this.interp, 'Free Transform', 'transform');
        if (this.interp === 'pixel') toast('Pixel art (clean) works on one layer at a time, so the group was resampled as Nearest.');
      } catch (err) {
        toast((err as Error).message, 'error');
        doc.markPixels(null);
      }
    } else {
      doc.markPixels(null);
    }
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  cancel(): boolean {
    const doc = this.doc_;
    if (!this.live || !doc) return false;
    this.live = null;
    doc.live = null;
    doc.markPixels(null);
    this.cleanup();
    this.view.requestAll();
    return true;
  }

  private cleanup() {
    this.doc_ = null;
    this.layer = null;
    this.groupLayer = null;
    this.drag = null;
    this.cursor = 'move';
    if (this.artFrame) cancelAnimationFrame(this.artFrame);
    this.artFrame = 0;
    this.art = null;
    this.artMask = null;
    if (this.warpFrame) cancelAnimationFrame(this.warpFrame);
    this.warpFrame = 0;
    this.warpSrc = null;
    this.warpCoarse = false;
    this.mode = 'free';
    this.hint = FREE_HINT;
  }
}

// ---------- crop ----------

type CropHit = { kind: 'new' | 'move' | 'edge'; hx: number; hy: number };

export class CropTool extends Tool {
  readonly id = 'crop';
  readonly name = 'Crop';
  readonly icon = 'crop';
  readonly group = 'crop';
  hint = 'Drag the edges or draw a new box. Enter or double-click crops, Esc resets.';
  cursor = 'crosshair';
  opts = toolOptions('crop', { ratio: 'free', deletePixels: true });
  private box: Rect | null = null;
  private drag: (CropHit & { start: Rect; p0: Point }) | null = null;
  private changed = false;

  constructor(app: App) {
    super(app);
    app.events.on('doc', () => {
      if (app.tool === this) this.reset();
    });
    app.onDoc('resize', () => {
      if (app.tool === this) this.reset();
    });
  }

  options(): OptSpec[] {
    return [
      {
        type: 'select',
        key: 'ratio',
        label: 'Ratio',
        options: [
          { value: 'free', label: 'Free' },
          { value: 'orig', label: 'Original ratio' },
          { value: '1:1', label: '1 : 1 (square)', sep: true },
          { value: '4:3', label: '4 : 3' },
          { value: '3:2', label: '3 : 2' },
          { value: '16:9', label: '16 : 9' },
          { value: '3:4', label: '3 : 4' },
          { value: '2:3', label: '2 : 3' },
          { value: '9:16', label: '9 : 16' },
        ],
        width: 140,
      },
      { type: 'check', key: 'deletePixels', label: 'Delete cropped pixels', tip: 'Off: pixels outside the crop are kept in the layers, just hidden' },
      { type: 'spacer' },
      {
        type: 'custom',
        render: () =>
          actions(
            button('Reset', () => this.reset(), { small: true, tip: 'Reset the crop box (Esc)' }),
            button('Crop', () => this.commit(), { small: true, primary: true, icon: 'check', tip: 'Crop the image (Enter)' }),
          ),
      },
    ];
  }

  activate() {
    this.reset();
  }

  deactivate() {
    this.box = null;
    this.changed = false;
    this.drag = null;
    this.view.requestOverlay();
  }

  optionChanged(key: string) {
    if (key === 'ratio' && this.box) {
      const r = this.ratio();
      if (r) {
        // fit the ratio inside the current box, keeping its centre
        const b = this.box;
        let w = b.w;
        let h = w / r;
        if (h > b.h) {
          h = b.h;
          w = h * r;
        }
        this.box = { x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
        this.changed = true;
        this.view.requestOverlay();
      }
    }
  }

  private reset() {
    const doc = this.doc;
    this.box = doc ? { ...doc.rect } : null;
    this.changed = false;
    this.view.requestOverlay();
  }

  private ratio(): number | null {
    const r = this.opts.ratio as string;
    if (r === 'free') return null;
    if (r === 'orig') return this.doc ? this.doc.width / this.doc.height : null;
    const [a, b] = r.split(':').map(Number);
    return a > 0 && b > 0 ? a / b : null;
  }

  private hit(p: ToolPointer): CropHit {
    const b = this.box;
    if (!b) return { kind: 'new', hx: 0, hy: 0 };
    for (const [hx, hy] of HANDLES) {
      const q = this.view.toScreen(b.x + ((hx + 1) / 2) * b.w, b.y + ((hy + 1) / 2) * b.h);
      if (Math.abs(q.x - p.sx) <= 7 && Math.abs(q.y - p.sy) <= 7) return { kind: 'edge', hx, hy };
    }
    const s = this.view.docRectToScreen(b);
    const tol = 5;
    const inY = p.sy > s.y && p.sy < s.y + s.h;
    const inX = p.sx > s.x && p.sx < s.x + s.w;
    if (inY && Math.abs(p.sx - s.x) <= tol) return { kind: 'edge', hx: -1, hy: 0 };
    if (inY && Math.abs(p.sx - (s.x + s.w)) <= tol) return { kind: 'edge', hx: 1, hy: 0 };
    if (inX && Math.abs(p.sy - s.y) <= tol) return { kind: 'edge', hx: 0, hy: -1 };
    if (inX && Math.abs(p.sy - (s.y + s.h)) <= tol) return { kind: 'edge', hx: 0, hy: 1 };
    // until the box has been touched, dragging inside it draws a new box
    if (inX && inY) return { kind: this.changed ? 'move' : 'new', hx: 0, hy: 0 };
    return { kind: 'new', hx: 0, hy: 0 };
  }

  hover(p: ToolPointer) {
    const t = this.hit(p);
    const c = t.kind === 'edge' ? resizeCursor(t.hx, t.hy, 0) : t.kind === 'move' ? 'move' : 'crosshair';
    if (c !== this.cursor) {
      this.cursor = c;
      this.view.updateCursor();
    }
  }

  down(p: ToolPointer) {
    if (!this.doc) return;
    if (!this.box) this.reset();
    const t = this.hit(p);
    // a new box starts on a guide or the rest within reach (View › Snap)
    if (t.kind === 'new') p = { ...p, ...snapAt(this.doc, this.view.zoom, p) };
    this.drag = { ...t, start: { ...this.box! }, p0: { x: Math.round(p.x), y: Math.round(p.y) } };
  }

  move(p: ToolPointer) {
    const d = this.drag;
    if (!d || !this.doc) return;
    // an edge or a new box's corner snaps where the pointer is; a moved box snaps by its edges and middle
    if (d.kind !== 'move') p = { ...p, ...snapAt(this.doc, this.view.zoom, p) };
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    const s = d.start;
    const ratio = this.ratio();
    if (d.kind === 'move') {
      const m = snapMove(this.doc, this.view.zoom, s, x - d.p0.x, y - d.p0.y);
      this.box = { ...s, x: s.x + m.x, y: s.y + m.y };
    } else if (d.kind === 'new') {
      let w = x - d.p0.x;
      let h = y - d.p0.y;
      if (!w && !h) return;
      const r = ratio ?? (p.shift ? 1 : null);
      if (r) {
        const m = Math.max(Math.abs(w), Math.abs(h) * r);
        w = Math.sign(w || 1) * m;
        h = Math.sign(h || 1) * (m / r);
      }
      this.box = {
        x: Math.round(Math.min(d.p0.x, d.p0.x + w)),
        y: Math.round(Math.min(d.p0.y, d.p0.y + h)),
        w: Math.max(1, Math.round(Math.abs(w))),
        h: Math.max(1, Math.round(Math.abs(h))),
      };
    } else {
      let L = s.x;
      let T = s.y;
      let R = s.x + s.w;
      let B = s.y + s.h;
      if (d.hx === -1) L = Math.min(x, R - 1);
      if (d.hx === 1) R = Math.max(x, L + 1);
      if (d.hy === -1) T = Math.min(y, B - 1);
      if (d.hy === 1) B = Math.max(y, T + 1);
      const r = ratio ?? (p.shift && d.hx !== 0 && d.hy !== 0 ? s.w / s.h : null);
      if (r) {
        let w = R - L;
        let h = B - T;
        if (d.hx !== 0 && d.hy === 0) h = w / r;
        else if (d.hy !== 0 && d.hx === 0) w = h * r;
        else {
          const m = Math.max(w, h * r);
          w = m;
          h = m / r;
        }
        if (d.hx === -1) L = R - w;
        else R = L + w;
        if (d.hy === -1) T = B - h;
        else B = T + h;
      }
      this.box = { x: Math.round(L), y: Math.round(T), w: Math.max(1, Math.round(R - L)), h: Math.max(1, Math.round(B - T)) };
    }
    this.changed = true;
    this.app.status(`Crop: ${this.box!.w} × ${this.box!.h} px`);
    this.view.requestOverlay();
  }

  up() {
    this.drag = null;
  }

  dblclick() {
    this.commit();
  }

  commit(): boolean {
    const doc = this.doc;
    const b = this.box;
    if (!doc || !b) return false;
    const r = { x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) };
    if (r.x === 0 && r.y === 0 && r.w === doc.width && r.h === doc.height) {
      this.reset();
      return true;
    }
    cropDocument(doc, r, this.opts.deletePixels as boolean);
    this.view.fit();
    this.reset();
    return true;
  }

  cancel(): boolean {
    if (!this.changed) return false;
    this.reset();
    return true;
  }

  keyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.commit();
      return true;
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const doc = this.doc;
    const b = this.box;
    if (!doc || !b) return;
    const s = view.docRectToScreen(b);
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const w = Math.round(s.x + s.w) - x;
    const hh = Math.round(s.y + s.h) - y;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.rect(0, 0, view.w, view.h);
    ctx.rect(x, y, w, hh);
    ctx.fill('evenodd');
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    for (let i = 1; i < 3; i++) {
      ctx.fillRect(Math.round(x + (w * i) / 3), y, 1, hh);
      ctx.fillRect(x, Math.round(y + (hh * i) / 3), w, 1);
    }
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, hh + 1);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
    for (const [hx, hy] of HANDLES) drawHandle(ctx, x + ((hx + 1) / 2) * w, y + ((hy + 1) / 2) * hh);
    ctx.restore();
  }
}
