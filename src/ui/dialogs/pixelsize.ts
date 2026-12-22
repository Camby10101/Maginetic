// Image › Restore Pixel Size: finds the pixel grid of enlarged pixel art (a screenshot, a reference scaled up for
// posting) and shrinks the whole document back to one pixel per art pixel, with a before and after preview.
import { app } from '../../app/app';
import { alphaBounds, checkerPattern, cloneCanvas } from '../../core/canvas';
import { clamp } from '../../core/geom';
import { imgCanvas, OpError, restorePixelSize } from '../../core/ops';
import { colorCount, countImageColors, cutsEdges, findPixelGrid, gridSize, nearColorMap, normalGrid, remapColors, shrinkToGrid, type Grid } from '../../core/pixelsize';
import '../../styles/pixelsize.css';
import { Dialog, row } from '../dialog';
import { cssVar, drag, h } from '../dom';
import { toast } from '../feedback';
import { icon } from '../icons';
import { button, checkbox, NumberField } from '../widgets';

/** Zooms (screen pixels per image pixel) the preview steps through: whole numbers keep pixels crisp. */
const ZOOMS = [1 / 16, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32];
const PANE_W = 256;
const PANE_H = 208;
/** Merge Near Colours: channels this close count as one colour (JPEG noise moves colours a little, a palette's own shades more). */
const MERGE_TOL = 12;

/**
 * Two panes that show the same part of the image before and after shrinking, at the same size on screen, so each new
 * pixel sits over the block it came from. Drag to pan, scroll to zoom, double-click to see it all.
 */
class BeforeAfter {
  readonly el: HTMLElement;
  private before = h('canvas');
  private after = h('canvas');
  private result: HTMLCanvasElement | null = null;
  private g: Grid = { scale: 1, x: 0, y: 0 };
  /** Screen pixels per image pixel, and the image point in the middle of the panes. */
  private z = 1;
  private cx = 0;
  private cy = 0;
  private home = { z: 1, cx: 0, cy: 0 };

  constructor(private src: HTMLCanvasElement, focus: { x: number; y: number }) {
    const pane = (cap: string, canvas: HTMLCanvasElement) => {
      const view = h('div', { class: 'rps-view' }, canvas);
      this.hook(view);
      return h('div', { class: 'rps-pane' }, h('div', { class: 'rps-cap' }, cap), view);
    };
    this.el = h('div', { class: 'rps-panes' }, pane('Before', this.before), pane('After', this.after));
    this.cx = focus.x;
    this.cy = focus.y;
  }

  /** The zoom that shows the whole image: a whole number when it is 1 or more, so pixels stay crisp. */
  private get fit() {
    const z = Math.min(PANE_W / this.src.width, PANE_H / this.src.height);
    return z >= 1 ? Math.floor(z) : z;
  }

  private get maxZ() {
    return Math.max(this.fit, 48 / this.g.scale);
  }

  /** Shows the image shrunk along a new grid. The first time, picks a zoom at which the blocks are easy to see. */
  setGrid(g: Grid, result: HTMLCanvasElement) {
    const first = this.result === null;
    this.g = g;
    this.result = result;
    if (first) {
      if (this.fit * g.scale >= 6) {
        // the blocks show well enough in the whole image
        this.z = this.fit;
        this.cx = this.src.width / 2;
        this.cy = this.src.height / 2;
      } else {
        // a close-up of the middle of the drawing, blocks about 10 screen pixels across
        this.z = clamp(Math.max(1, Math.round(10 / g.scale)), this.fit, this.maxZ);
      }
      this.home = { z: this.z, cx: this.cx, cy: this.cy };
    } else this.z = clamp(this.z, this.fit, this.maxZ);
    this.clampCenter();
    this.draw();
  }

  private clampCenter() {
    this.cx = clamp(this.cx, 0, this.src.width);
    this.cy = clamp(this.cy, 0, this.src.height);
  }

  private hook(view: HTMLElement) {
    view.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      view.classList.add('dragging');
      let lx = e.clientX;
      let ly = e.clientY;
      drag(
        e,
        (ev) => {
          this.cx -= (ev.clientX - lx) / this.z;
          this.cy -= (ev.clientY - ly) / this.z;
          lx = ev.clientX;
          ly = ev.clientY;
          this.clampCenter();
          this.draw();
        },
        () => view.classList.remove('dragging'),
      );
    });
    view.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!e.deltaY) return;
        const next = e.deltaY < 0 ? ZOOMS.find((z) => z > this.z + 1e-9) : [...ZOOMS].reverse().find((z) => z < this.z - 1e-9);
        const z = clamp(next ?? this.z, this.fit, this.maxZ);
        if (z === this.z) return;
        // keep the point under the pointer where it is
        const r = view.getBoundingClientRect();
        const px = e.clientX - r.left - r.width / 2;
        const py = e.clientY - r.top - r.height / 2;
        this.cx += px / this.z - px / z;
        this.cy += py / this.z - py / z;
        this.z = z;
        this.clampCenter();
        this.draw();
      },
      { passive: false },
    );
    view.addEventListener('dblclick', () => {
      const atHome = Math.abs(this.z - this.home.z) < 1e-9 && this.cx === this.home.cx && this.cy === this.home.cy;
      if (atHome) {
        this.z = this.fit;
        this.cx = this.src.width / 2;
        this.cy = this.src.height / 2;
      } else ({ z: this.z, cx: this.cx, cy: this.cy } = this.home);
      this.draw();
    });
  }

  /** A pane's canvas at device resolution, cleared to the workspace colour. */
  private prepare(c: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; dpr: number } {
    const dpr = Math.max(1, devicePixelRatio || 1);
    const w = Math.round(PANE_W * dpr);
    const hh = Math.round(PANE_H * dpr);
    if (c.width !== w || c.height !== hh) {
      c.width = w;
      c.height = hh;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cssVar('--c-bg0') || '#121318';
    ctx.fillRect(0, 0, w, hh);
    return { ctx, dpr };
  }

  /** Draws `img` scaled by s device pixels per pixel, with its (0, 0) at device (ox, oy), over a checkerboard. */
  private paint(ctx: CanvasRenderingContext2D, dpr: number, img: CanvasImageSource & { width: number; height: number }, s: number, ox: number, oy: number) {
    const x0 = Math.round(ox);
    const y0 = Math.round(oy);
    const x1 = Math.round(ox + img.width * s);
    const y1 = Math.round(oy + img.height * s);
    ctx.fillStyle = checkerPattern(ctx, Math.round(6 * dpr), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.imageSmoothingEnabled = s < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, ox, oy, img.width * s, img.height * s);
  }

  draw() {
    const { src, g, result } = this;
    if (!result) return;
    const k = g.scale;
    // device position of image point (x, y): (x - left) * s, where left is the image x at the pane's left edge
    const b = this.prepare(this.before);
    const s = this.z * b.dpr;
    const left = this.cx - PANE_W / 2 / this.z;
    const top = this.cy - PANE_H / 2 / this.z;
    const dev = (x: number, y: number) => [(x - left) * s, (y - top) * s] as const;
    const [ox, oy] = dev(0, 0);
    this.paint(b.ctx, b.dpr, src, s, ox, oy);
    const { width: w, height: hh } = gridSize(src.width, src.height, g);
    const [gx0, gy0] = dev(g.x, g.y);
    const [gx1, gy1] = dev(g.x + w * k, g.y + hh * k);
    const ctx = b.ctx;
    // part pixels that will be cut off
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    const [ix1, iy1] = dev(src.width, src.height);
    ctx.fillRect(ox, oy, ix1 - ox, Math.max(0, gy0 - oy));
    ctx.fillRect(ox, gy1, ix1 - ox, Math.max(0, iy1 - gy1));
    ctx.fillRect(ox, gy0, Math.max(0, gx0 - ox), gy1 - gy0);
    ctx.fillRect(gx1, gy0, Math.max(0, ix1 - gx1), gy1 - gy0);
    // the grid, where its blocks are big enough to see: light lines with dark dashes over them, to show on any colour
    if (k * this.z >= 4 && w && hh) {
      const cell = k * s;
      const path = new Path2D();
      const n0 = Math.max(0, Math.floor((0 - gx0) / cell));
      const n1 = Math.min(w, Math.ceil((b.ctx.canvas.width - gx0) / cell));
      for (let n = n0; n <= n1; n++) {
        const x = Math.round(gx0 + n * cell) + 0.5;
        path.moveTo(x, Math.max(0, gy0));
        path.lineTo(x, Math.min(b.ctx.canvas.height, gy1));
      }
      const m0 = Math.max(0, Math.floor((0 - gy0) / cell));
      const m1 = Math.min(hh, Math.ceil((b.ctx.canvas.height - gy0) / cell));
      for (let m = m0; m <= m1; m++) {
        const y = Math.round(gy0 + m * cell) + 0.5;
        path.moveTo(Math.max(0, gx0), y);
        path.lineTo(Math.min(b.ctx.canvas.width, gx1), y);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.stroke(path);
      ctx.setLineDash([3 * b.dpr, 3 * b.dpr]);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.stroke(path);
      ctx.setLineDash([]);
    }
    // after: one pixel per block, drawn over where its block was
    const a = this.prepare(this.after);
    this.paint(a.ctx, a.dpr, result, k * s, gx0, gy0);
  }
}

/** Image › Restore Pixel Size: shrinks enlarged pixel art back to one pixel per art pixel. */
export async function restorePixelSizeDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const W = doc.width;
  const H = doc.height;
  if (W < 2 || H < 2) {
    toast('The image is too small to shrink.');
    return;
  }
  // look for the grid on what the current frame shows
  const src = cloneCanvas(doc.renderFrame(doc.frameIndex)).canvas;
  const pixels = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H);
  const found = findPixelGrid(pixels);
  const detected: Grid | null = found ? normalGrid(found.grid) : null;
  const maxScale = Math.min(W, H, 512);
  let g: Grid = detected ?? { scale: Math.min(2, maxScale), x: 0, y: 0 };

  const dlg = new Dialog<boolean>('Restore Pixel Size', { icon: 'grid', width: 568, className: 'rps-dialog' });
  const status = h('div', { class: 'rps-status' });
  if (!found) {
    status.append(
      icon('info'),
      h('span', null, 'No pixel grid found. The image may already have one pixel per art pixel, or be too blurred to tell. Enter the size of the blocks to shrink.'),
    );
  } else {
    const k = found.grid.scale;
    status.append(
      icon(found.sure ? 'grid' : 'warning'),
      h(
        'span',
        null,
        found.sure
          ? `Found the pixel grid: each pixel of the art is a block of ${k} × ${k}.`
          : `Best guess: each pixel of the art is a block of ${k} × ${k}, but the edges are blurred or noisy. Check the preview.`,
      ),
    );
  }

  const content = alphaBounds(pixels, 0);
  const preview = new BeforeAfter(src, content ? { x: content.x + content.w / 2, y: content.y + content.h / 2 } : { x: W / 2, y: H / 2 });
  const sizeF = new NumberField({ min: 2, max: maxScale, step: 1, value: g.scale, width: 52, onInput: (v) => update({ ...g, scale: v }) });
  const xF = new NumberField({ min: 0, max: maxScale - 1, step: 1, value: g.x, width: 44, onInput: (v) => update({ ...g, x: v }) });
  const yF = new NumberField({ min: 0, max: maxScale - 1, step: 1, value: g.y, width: 44, onInput: (v) => update({ ...g, y: v }) });
  const reset = detected
    ? button('Reset', () => update(detected), { small: true, tip: 'Back to the grid that was found' })
    : null;
  const result = h('div', { class: 'form-hint rps-result' });
  let ok: HTMLButtonElement;
  // more colours than a sprite's palette: most likely a JPEG or a scaled screenshot, whose noise merging cleans up
  let merge = colorCount(pixels, 257) > 256;
  const mergeBox = checkbox('Merge near colours', merge, (on) => {
    merge = on;
    update(g);
  });

  function update(next: Grid) {
    g = normalGrid({ ...next, scale: clamp(Math.round(next.scale), 2, maxScale) });
    sizeF.set(g.scale);
    xF.set(g.x);
    yF.set(g.y);
    if (reset) reset.disabled = !!detected && detected.scale === g.scale && detected.x === g.x && detected.y === g.y;
    const { width, height } = gridSize(W, H, g);
    const fits = width >= 1 && height >= 1;
    ok.disabled = !fits;
    result.classList.toggle('error', !fits);
    if (!fits) {
      result.textContent = 'That leaves no whole pixel. Choose a smaller size or start.';
      return;
    }
    const small = shrinkToGrid(pixels, g);
    if (merge) remapColors(small, nearColorMap(countImageColors(small), MERGE_TOL));
    const n = colorCount(small);
    result.textContent = `New size: ${width} × ${height} px (now ${W} × ${H}), ${n} ${n === 1 ? 'colour' : 'colours'}. Every layer and frame shrinks the same way${cutsEdges(W, H, g) ? '; the part pixels shaded at the edges are cut off' : ''}.`;
    preview.setGrid(g, imgCanvas(small));
  }

  dlg.add(
    status,
    row('Pixel size', sizeF.el, h('span', { class: 'unit' }, 'px'), reset),
    row('Grid starts at', h('span', { class: 'unit' }, 'X'), xF.el, h('span', { class: 'unit' }, 'Y'), yF.el, h('span', { class: 'unit' }, 'px')),
    preview.el,
    h('div', { class: 'form-hint' }, 'Drag to look around, scroll to zoom, double-click to see it all.'),
    h('div', { class: 'rps-merge' }, mergeBox.el, h('span', { class: 'form-hint' }, 'Blends colours only a shade apart, as JPEG and scaling leave them, into the most used one.')),
    result,
  );
  dlg.button('Cancel', false);
  ok = dlg.button('OK', true, { primary: true });
  update(g);
  if (!(await dlg.open())) return;
  try {
    restorePixelSize(doc, g, { mergeColors: merge ? MERGE_TOL : 0 });
  } catch (err) {
    if (err instanceof OpError) {
      toast(err.message);
      return;
    }
    throw err;
  }
  if (app.doc === doc) app.view.fit();
}
