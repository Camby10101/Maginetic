// The brush picker that starts the brush, pencil, spray and eraser options: their own tip or a brush of the library
// (Window › Brushes), plus flipping, turning and deleting brushes; and the custom brush's set options (its colour mode,
// spacing, scatter and pattern alignment), which belong to its set and are kept with the library.
import '../styles/brushes.css';
import type { App } from '../app/app';
import { activeBrush, activeSet, brushOrient, brushSets, deleteBrush, selectBrush, updateBrushSet } from '../app/brushes';
import { item } from '../app/commands';
import { ALIGN_MODES, brushFrame, COLOR_MODES, FRAMES_MODES, thumbFrame, type BrushSet, type LibBrush, type StrokeSettings } from '../core/brushlib';
import { orientPixels, type BrushPixels } from '../core/brushes';
import { createCanvas } from '../core/canvas';
import type { OptSpec } from '../tools/tool';
import { h } from './dom';
import { icon } from './icons';
import { openMenu, type MenuItem } from './menu';
import { Dropdown, numberControl } from './widgets';

/** Light checks for brushes with any darkness in them; darker ones for brushes that are all pale (sparkles, snow). */
const LIGHT_CHECKS = ['#f4f4f4', '#d2d2d2'];
const DARK_CHECKS = ['#7c7c7c', '#626262'];

/** Whether a brush is pale all over, so its picture needs dark checks behind it to show. */
function pale(p: BrushPixels): boolean {
  const d = p.data;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 64) continue;
    sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    n++;
  }
  return n > 0 && sum / n > 205;
}

const thumbs = new Map<string, HTMLCanvasElement>();

/**
 * A picture of the brush that fits a `size` (CSS) pixel square on a checkerboard, enlarged by whole screen pixels so
 * it stays crisp. Brushes bigger than the square are shrunk smoothly.
 */
export function brushThumb(p: BrushPixels, size = 24, key?: string): HTMLCanvasElement {
  const dpr = Math.max(1, Math.round((window.devicePixelRatio || 1) * 4) / 4);
  const side = Math.round(size * dpr);
  const id = key ? `${key}|${side}` : '';
  let src = id ? thumbs.get(id) : undefined;
  if (!src) {
    const { canvas, ctx } = createCanvas(side, side);
    const cell = Math.max(2, Math.round(4 * dpr));
    const [a, b] = pale(p) ? DARK_CHECKS : LIGHT_CHECKS;
    for (let y = 0; y < side; y += cell) {
      for (let x = 0; x < side; x += cell) {
        ctx.fillStyle = ((x + y) / cell) % 2 ? b : a;
        ctx.fillRect(x, y, cell, cell);
      }
    }
    const pix = createCanvas(p.width, p.height);
    const img = pix.ctx.createImageData(p.width, p.height);
    img.data.set(p.data);
    pix.ctx.putImageData(img, 0, 0);
    // a little room round the edge, so the checks frame the brush
    const room = side - 2 * Math.round(dpr);
    const fit = Math.min(room / p.width, room / p.height);
    const k = fit >= 1 ? Math.floor(fit) : fit;
    const w = Math.max(1, Math.round(p.width * k));
    const hh = Math.max(1, Math.round(p.height * k));
    ctx.imageSmoothingEnabled = k < 1;
    ctx.drawImage(pix.canvas, Math.floor((side - w) / 2), Math.floor((side - hh) / 2), w, hh);
    src = canvas;
    if (id) {
      if (thumbs.size > 600) thumbs.clear();
      thumbs.set(id, src);
    }
  }
  // each list gets its own canvas: one element can only be in one place
  const out = createCanvas(side, side);
  out.ctx.drawImage(src, 0, 0);
  out.canvas.className = 'brush-thumb';
  out.canvas.style.width = `${size}px`;
  out.canvas.style.height = `${size}px`;
  return out.canvas;
}

/** A library brush's picture (frame k, turned by `o`): an animated brush shows its fullest frame unless told. */
export function libThumb(b: LibBrush, size = 24, o = 0, k = thumbFrame(b)): HTMLCanvasElement {
  const p = brushFrame(b, k);
  return brushThumb(o ? orientPixels(p, o) : p, size, `${b.id}|${k}|${o}`);
}

const sizeLabel = (b: LibBrush) => `${b.name} (${b.w} × ${b.h})`;

function setItems(app: App, s: BrushSet, active: string): MenuItem[] {
  return s.brushes.map((b): MenuItem => ({ label: sizeLabel(b), thumb: () => libThumb(b), checked: b.id === active, action: () => selectBrush(app, b.id) }));
}

/** A set's row: its active brush's picture if it has it, else its first brush's. */
function setThumb(s: BrushSet, active: string) {
  const b = s.brushes.find((x) => x.id === active) ?? s.brushes[0];
  return b ? () => libThumb(b) : undefined;
}

function menuItems(app: App): MenuItem[] {
  const active = activeBrush()?.brush.id ?? '';
  const sets = brushSets();
  const full = sets.filter((s) => s.brushes.length);
  return [
    { label: 'Basic tip', icon: 'dot', checked: !active, action: () => selectBrush(app, '') },
    { sep: true },
    ...sets.map(
      (s): MenuItem => ({
        label: s.name,
        thumb: setThumb(s, active),
        icon: s.brushes.length ? undefined : 'brush',
        checked: s.brushes.some((b) => b.id === active),
        disabled: !s.brushes.length,
        submenu: () => setItems(app, s, active),
      }),
    ),
    { sep: true },
    item('brush.flipH'),
    item('brush.flipV'),
    item('brush.turn'),
    { sep: true },
    item('edit.defineBrush'),
    item('edit.defineBrushFrames'),
    item('edit.importBrushes'),
    item('window.brushes', { label: 'Brushes Panel', icon: 'brush' }),
    { sep: true },
    {
      label: 'Delete Brush',
      icon: 'trash',
      disabled: !full.length,
      submenu: () =>
        full.map(
          (s): MenuItem => ({
            label: s.name,
            thumb: setThumb(s, ''),
            submenu: () => s.brushes.map((b): MenuItem => ({ label: b.name, thumb: () => libThumb(b), action: () => void deleteBrush(app, b.id) })),
          }),
        ),
    },
  ];
}

function picker(app: App): HTMLElement {
  const b = activeBrush();
  const o = brushOrient();
  const p = b ? orientPixels(b.pixels, o) : null;
  const face = b ? libThumb(b.brush, 20, o) : icon('dot');
  const btn = h(
    'button',
    {
      class: 'icon-btn brush-pick',
      type: 'button',
      tabIndex: -1,
      dataset: {
        tip: b && p ? `Brush: ${b.brush.name} (${p.width} × ${p.height})` : 'Brush: Basic tip',
        tipSub: b ? `From the set ${b.set.name}. Choose another brush or the basic tip` : 'Choose a brush of the library, or make one from a selection',
      },
    },
    face,
    icon('chevron-down'),
  );
  btn.classList.toggle('on', !!b);
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = btn.getBoundingClientRect();
    openMenu(menuItems(app), r.left, r.bottom + 1, { owner: btn, minWidth: 230 });
  });
  return btn;
}

/** The options bar entry for the brush picker. */
export function brushPickerOpt(app: App): OptSpec {
  return { type: 'custom', render: () => picker(app) };
}

// ---------- the custom brush's set options ----------

const modeTip = (list: { label: string; tip: string }[]) => list.map((m) => `${m.label}: ${m.tip.charAt(0).toLowerCase()}${m.tip.slice(1)}.`).join(' ');

/** A dropdown of the options bar bound to the active brush's set. */
function setSelect<T extends string>(label: string, tip: string, list: { value: T; label: string; tip: string }[], get: (s: BrushSet) => T, patch: (v: T) => Parameters<typeof updateBrushSet>[1], width: number): HTMLElement {
  const set = activeSet();
  const d = new Dropdown<T>(
    list.map((m) => ({ value: m.value, label: m.label })),
    set ? get(set) : list[0].value,
    (v) => {
      const s = activeSet();
      if (s) updateBrushSet(s.id, patch(v));
    },
    width,
  );
  return h('div', { class: 'opt', dataset: { tip, tipSub: `${modeTip(list)} Kept with the brush set.` } }, h('span', { class: 'opt-label' }, label), d.el);
}

/** A number of the options bar bound to the active brush's set's stroke settings. */
function setNumber(key: 'spacing' | 'scatter', label: string, tip: string): HTMLElement {
  const set = activeSet();
  const c = numberControl(label, {
    min: 0,
    max: 256,
    log: false,
    unit: 'px',
    tip: `${tip} Kept with the brush set.`,
    value: set?.stroke[key] ?? 0,
    onInput: (v) => {
      const s = activeSet();
      if (s) updateBrushSet(s.id, { stroke: { [key]: v } as Partial<StrokeSettings> }, true);
    },
  });
  return c.el;
}

/** The custom brush's colour mode (its set's): its own colours, or tinted with the foreground colour. */
export const COLOR_OPT: OptSpec = {
  type: 'custom',
  render: () => setSelect('Color', "How the brush's set is colored", COLOR_MODES, (s) => s.color, (v) => ({ color: v }), 100),
};

/**
 * The custom brush's set options for a stroke: spacing (unless `spacing` is false), scatter and pattern alignment,
 * and for an animated brush what its frames do (unless `frames` is false).
 */
export function brushSetOpts(o: { spacing?: boolean; frames?: boolean } = {}): OptSpec[] {
  const animated = o.frames !== false && (activeBrush()?.brush.frames.length ?? 0) > 1;
  return [
    ...(o.spacing === false
      ? []
      : [{ type: 'custom', render: () => setNumber('spacing', 'Spacing', 'Pixels between stamps along the stroke (0 stamps at every pixel).') } as OptSpec]),
    { type: 'custom', render: () => setNumber('scatter', 'Scatter', 'How far each stamp may land from the pointer, at random. Window › Brushes sets how scattered stamps turn and how many land.') },
    { type: 'custom', render: () => setSelect('Pattern', 'Pattern alignment', ALIGN_MODES, (s) => s.stroke.align, (v) => ({ stroke: { align: v } }), 140) },
    ...(animated
      ? [{ type: 'custom', render: () => setSelect('Frames', "What the animated brush's frames do", FRAMES_MODES, (s) => s.stroke.frames, (v) => ({ stroke: { frames: v } }), 126) } as OptSpec]
      : []),
  ];
}
