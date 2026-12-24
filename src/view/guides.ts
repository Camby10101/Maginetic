// Guides on the canvas: crisp lines over the picture, dragged out of the rulers, moved with the Move tool (or with
// Ctrl held in another tool) and taken away by dragging them off the canvas, back onto a ruler. Each new guide, move
// and removal is one undo step (core/guideops.ts).
import type { App } from '../app/app';
import { saveSettings, settings } from '../app/settings';
import type { Ctx } from '../core/canvas';
import type { Doc } from '../core/doc';
import { clamp } from '../core/geom';
import { addGuide, deleteGuide, moveGuide } from '../core/guideops';
import { guideNear, type GuideDir } from '../core/guides';
import { rulerScale } from '../core/rulerscale';
import { snapValue } from '../core/snapping';
import type { ToolPointer } from '../tools/tool';
import { snapper } from '../tools/snapto';
import { drag } from '../ui/dom';
import type { CanvasView } from './view';

/** Photoshop's guide colour (cyan), which stands apart from the tile grid and the selection. */
const COLOR = '#4affff';

/** How near the pointer has to come to a guide to pick it up, in screen pixels (so the same at any zoom). */
const GRAB_PX = 4;

const turned = (dir: GuideDir): GuideDir => (dir === 'h' ? 'v' : 'h');

/** The resize cursor across a guide: up and down for a horizontal one, left and right for a vertical one. */
const cursorFor = (dir: GuideDir) => (dir === 'h' ? 'row-resize' : 'col-resize');

interface Dragged {
  /** The guide being moved, or -1 for a new one coming out of a ruler. */
  index: number;
  /** Which way it ran when the drag started (Alt turns it the other way). */
  dir0: GuideDir;
  dir: GuideDir;
  /** Where it would go, in whole pixels; null while the pointer is off the canvas, where letting go takes it away. */
  pos: number | null;
  /** The element that holds the pointer, whose cursor shows the guide's while dragging. */
  el: HTMLElement | null;
}

export class GuideController {
  private dragged: Dragged | null = null;
  /** The cursor over a guide the pointer could pick up, or null. */
  private hovered: string | null = null;

  constructor(
    private app: App,
    private view: CanvasView,
  ) {}

  get dragging(): boolean {
    return this.dragged !== null;
  }

  /** The cursor to show over the canvas for guides (dragging one, or over one that can be picked up), or null. */
  get cursor(): string | null {
    return this.dragged ? cursorFor(this.dragged.dir) : this.hovered;
  }

  /**
   * Whether guides can be picked up now: with the Move tool, or with Ctrl held in any other tool but Free Transform
   * (whose Ctrl drags skew and distort), and never while guides are hidden or locked.
   */
  private canGrab(p: { ctrl: boolean }): boolean {
    const t = this.app.tool;
    if (!settings.showGuides || settings.lockGuides || t.pressed) return false;
    if (t.id === 'move') return true;
    return p.ctrl && t.id !== 'transform' && !t.busy;
  }

  /** The guide a pointer could pick up, or -1. */
  private under(p: ToolPointer): number {
    const d = this.view.doc;
    if (!d || !d.guides.length || !this.canGrab(p)) return -1;
    return guideNear(d.guides, p, GRAB_PX / this.view.zoom);
  }

  /** Updates the cursor for a pointer over the canvas (null when it has left), after the tool's own hover. */
  hover(p: ToolPointer | null) {
    const i = p && !this.dragged ? this.under(p) : -1;
    const c = i >= 0 ? cursorFor(this.view.doc!.guides[i].dir) : null;
    if (c === this.hovered) return;
    this.hovered = c;
    this.view.updateCursor();
  }

  /** Picks up the guide under a pointer pressed on the canvas. True when it did (the tool then hears nothing). */
  grab(e: PointerEvent, p: ToolPointer): boolean {
    if (this.dragged) return true;
    const i = this.under(p);
    if (i < 0) return false;
    this.start(e, i, this.view.doc!.guides[i].dir);
    return true;
  }

  /** Brings a new guide out of a ruler: a horizontal one from the top ruler, a vertical one from the left. */
  fromRuler(e: PointerEvent, dir: GuideDir) {
    if (!this.view.doc || this.dragged || e.button !== 0) return;
    this.start(e, -1, dir);
  }

  private start(e: PointerEvent, index: number, dir: GuideDir) {
    e.preventDefault();
    const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
    this.dragged = { index, dir0: dir, dir, pos: null, el };
    this.hovered = null;
    this.update(e);
    drag(
      e,
      (ev) => this.update(ev),
      (ev) => this.drop(ev),
    );
  }

  private update(e: PointerEvent) {
    const g = this.dragged;
    const v = this.view;
    const d = v.doc;
    if (!g || !d) return;
    // Alt turns the guide the other way, as in Photoshop
    g.dir = e.altKey ? turned(g.dir0) : g.dir0;
    const p = v.clientPoint(e.clientX, e.clientY);
    const r = v.el.getBoundingClientRect();
    const over = e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
    g.pos = over ? this.place(d, g.dir === 'h' ? p.y : p.x, g.dir, e.shiftKey) : null;
    // the rulers' marks, the status bar and the position label follow the pointer, wherever it is
    Object.assign(v.pointer, { sx: p.sx, sy: p.sy, x: p.x, y: p.y });
    this.app.events.emit('cursor', { x: p.x, y: p.y });
    const c = cursorFor(g.dir);
    if (g.el && g.el.style.cursor !== c) g.el.style.cursor = c;
    v.updateCursor();
    v.requestOverlay();
  }

  /**
   * Where a guide dragged to v would go: on a ruler tick with Shift held, else snapped to the grid, the canvas's edges
   * and slices as View › Snap To says, then to a whole pixel, kept within reach of the canvas.
   */
  private place(d: Doc, v: number, dir: GuideDir, shift: boolean): number {
    const zoom = this.view.zoom;
    if (shift) {
      // the ruler along the guide's axis, whose ticks the pixel ratio spaces (see rulers.ts)
      const { major, minor } = rulerScale(dir === 'h' ? this.view.zy : this.view.zx);
      const step = minor || major;
      v = Math.round(v / step) * step;
    } else {
      const s = snapper(d, zoom, { guides: false });
      if (s) v = snapValue(v, dir === 'h' ? s.t.y : s.t.x, s.tol);
    }
    const size = dir === 'h' ? d.height : d.width;
    return clamp(Math.round(v), -size, size * 2);
  }

  private drop(e: PointerEvent) {
    this.update(e);
    const g = this.dragged;
    const d = this.view.doc;
    this.dragged = null;
    if (g?.el) g.el.style.cursor = '';
    if (g && d) {
      if (g.index < 0) {
        // a new guide dropped back on its ruler never was
        if (g.pos !== null) {
          addGuide(d, g.dir, g.pos);
          if (!settings.showGuides) {
            settings.showGuides = true;
            saveSettings();
            this.app.events.emit('settings', undefined);
          }
        }
      } else if (g.pos === null) deleteGuide(d, g.index);
      else moveGuide(d, g.index, g.pos, g.dir);
    }
    this.view.updateCursor();
    this.view.requestOverlay();
  }

  /**
   * Draws the guides on the overlay (whose context is in CSS pixels) as lines one screen pixel wide on the pixel
   * boundaries, right across the view, and the one being dragged where it would go.
   */
  draw(ctx: Ctx, d: Doc) {
    const g = this.dragged;
    if (!settings.showGuides && !g) return;
    const v = this.view;
    const dpr = v.dpr;
    const s = Math.max(1, Math.round(dpr));
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLOR;
    const line = (dir: GuideDir, pos: number) => {
      const p = v.toScreen(pos, pos);
      if (dir === 'v') ctx.fillRect(Math.round(p.x * dpr), 0, s, H);
      else ctx.fillRect(0, Math.round(p.y * dpr), W, s);
    };
    if (settings.showGuides) d.guides.forEach((gd, i) => i !== g?.index && line(gd.dir, gd.pos));
    if (g && g.pos !== null) {
      line(g.dir, g.pos);
      v.showCursorLabel(`${g.dir === 'h' ? 'Y' : 'X'}: ${g.pos} px`);
    }
    ctx.restore();
  }
}
