// The rulers along the top and left of the canvas (View › Rulers): document pixels at the current zoom and pan, with
// numbers in a small pixel font, a mark that follows the pointer, and the place guides are dragged out of. They sit
// outside the canvas view, so the picture never hides under them, and show only while a document is open.
import '../styles/rulers.css';
import type { App } from '../app/app';
import { settings } from '../app/settings';
import type { Ctx } from '../core/canvas';
import { rulerScale } from '../core/rulerscale';
import { cssVar, h } from '../ui/dom';
import type { CanvasView } from './view';

/** Digits and the minus sign, 3 × 5 pixels each, row by row. */
const GLYPHS: Record<string, string> = {
  '0': '###' + '#.#' + '#.#' + '#.#' + '###',
  '1': '.#.' + '##.' + '.#.' + '.#.' + '###',
  '2': '###' + '..#' + '###' + '#..' + '###',
  '3': '###' + '..#' + '.##' + '..#' + '###',
  '4': '#.#' + '#.#' + '###' + '..#' + '..#',
  '5': '###' + '#..' + '###' + '..#' + '###',
  '6': '###' + '#..' + '###' + '#.#' + '###',
  '7': '###' + '..#' + '..#' + '.#.' + '.#.',
  '8': '###' + '#.#' + '###' + '#.#' + '###',
  '9': '###' + '#.#' + '###' + '..#' + '###',
  '-': '...' + '...' + '###' + '...' + '...',
};

/** One character of the ruler font at (x, y), each of its pixels s × s device pixels. */
function glyph(ctx: Ctx, ch: string, x: number, y: number, s: number) {
  const g = GLYPHS[ch];
  if (!g) return;
  for (let i = 0; i < 15; i++) if (g[i] === '#') ctx.fillRect(x + (i % 3) * s, y + Math.floor(i / 3) * s, s, s);
}

export class Rulers {
  /** The canvas view with the rulers around it: what the shell lays out in its place. */
  readonly el: HTMLDivElement;
  private top: HTMLCanvasElement;
  private left: HTMLCanvasElement;
  /** Where the pointer is on the canvas (document pixels), marked on both rulers; null when it is elsewhere. */
  private mark: { x: number; y: number } | null = null;
  private raf = 0;
  private colors = { bg: '#262832', ink: '#9094a8', edge: '#07080b', mark: '#ffb23f' };

  constructor(
    app: App,
    private view: CanvasView,
  ) {
    this.top = h('canvas', { class: 'ruler ruler-top' });
    this.left = h('canvas', { class: 'ruler ruler-left' });
    this.el = h('div', { class: 'view-frame' }, h('div', { class: 'ruler-corner' }), this.top, this.left, view.el);
    // the top ruler gives horizontal guides, the left one vertical guides
    this.top.addEventListener('pointerdown', (e) => view.guideCtl.fromRuler(e, 'h'));
    this.left.addEventListener('pointerdown', (e) => view.guideCtl.fromRuler(e, 'v'));
    for (const c of [this.top, this.left]) {
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      new ResizeObserver(() => this.request()).observe(c);
    }
    app.events.on('view', () => this.request());
    app.events.on('doc', () => this.sync());
    app.events.on('settings', () => {
      this.readColors();
      this.sync();
    });
    app.events.on('cursor', (p) => {
      this.mark = p;
      if (this.shown) this.request();
    });
    this.readColors();
    this.sync();
  }

  private get shown(): boolean {
    return settings.rulers && !!this.view.doc;
  }

  /** Shows or hides the rulers (the canvas view then grows or shrinks, and keeps its fit) and redraws them. */
  private sync() {
    this.el.classList.toggle('with-rulers', this.shown);
    this.request();
  }

  private readColors() {
    this.colors = {
      bg: cssVar('--c-bar') || '#262832',
      ink: cssVar('--c-text-dim') || '#9094a8',
      edge: cssVar('--c-line-dark') || '#07080b',
      mark: cssVar('--c-accent') || '#ffb23f',
    };
  }

  private request() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.shown) this.draw();
    });
  }

  private draw() {
    this.drawRuler(this.top, 'x');
    this.drawRuler(this.left, 'y');
  }

  /**
   * One ruler: `axis` x along the top, y down the left side. Numbered ticks on round steps far enough apart to read,
   * smaller ones between where they fit, all on whole device pixels; a flipped view runs the top ruler backwards.
   */
  private drawRuler(c: HTMLCanvasElement, axis: 'x' | 'y') {
    const v = this.view;
    const d = v.doc;
    if (!d) return;
    const dpr = v.dpr;
    const r = c.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * dpr));
    const H = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    const ctx = c.getContext('2d')!;
    const s = Math.max(1, Math.round(dpr));
    const along = axis === 'x' ? W : H;
    const across = axis === 'x' ? H : W;
    // a box in ruler terms: a along the ruler, b across it, from the edge away from the canvas
    const box = (a: number, b: number, len: number, thick: number) => (axis === 'x' ? ctx.fillRect(a, b, len, thick) : ctx.fillRect(b, a, thick, len));
    ctx.fillStyle = this.colors.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = this.colors.edge;
    box(0, across - s, along, s);

    const flip = axis === 'x' && v.checks.flip;
    const size = axis === 'x' ? v.w : v.h;
    // device pixel along the ruler for a document position
    const at = (p: number) => {
      const q = axis === 'x' ? v.toScreen(p, 0).x : v.toScreen(0, p).y;
      return Math.round((flip ? size - q : q) * dpr);
    };
    const a0 = axis === 'x' ? v.toDoc(0, 0).x : v.toDoc(0, 0).y;
    const a1 = axis === 'x' ? v.toDoc(size, 0).x : v.toDoc(0, size).y;
    // ticks count document pixels, so with non-square pixels the two rulers space them differently
    const { major, minor } = rulerScale(axis === 'x' ? v.zx : v.zy);
    const step = minor || major;
    const half = major / 2;
    const halves = minor > 0 && Number.isInteger(half / minor);
    ctx.fillStyle = this.colors.ink;
    for (let i = Math.floor(a0 / step); i * step <= a1; i++) {
      const p = i * step;
      const q = at(p);
      if (p % major === 0) {
        box(q, 0, s, across);
        const text = String(p);
        if (axis === 'x') for (let k = 0; k < text.length; k++) glyph(ctx, text[k], q + 2 * s + k * 4 * s, 2 * s, s);
        // down the left ruler the figures stand one above the other, as in Photoshop
        else for (let k = 0; k < text.length; k++) glyph(ctx, text[k], 2 * s, q + 2 * s + k * 6 * s, s);
      } else {
        const len = Math.round(across * (halves && p % half === 0 ? 0.5 : 0.25));
        box(q, across - len, s, len);
      }
    }

    // the pointer's place
    const m = this.mark;
    if (m) {
      ctx.fillStyle = this.colors.mark;
      box(at(axis === 'x' ? m.x : m.y), 0, s, across - s);
    }
  }
}
