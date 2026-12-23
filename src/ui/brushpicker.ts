// The brush picker that starts the brush, pencil and eraser options: their own tip or a custom brush made with
// Edit › Define Brush from Selection, plus flipping, turning and deleting custom brushes.
import '../styles/brushes.css';
import type { App } from '../app/app';
import { activeBrush, brushOrient, brushPixels, deleteBrush, selectBrush } from '../app/brushes';
import { item } from '../app/commands';
import { settings } from '../app/settings';
import { orientPixels, type BrushPixels, type SavedBrush } from '../core/brushes';
import { createCanvas } from '../core/canvas';
import type { OptSpec } from '../tools/tool';
import { h } from './dom';
import { icon } from './icons';
import { openMenu, type MenuItem } from './menu';

/** A picture of the brush that fits a `size` pixel square, enlarged by whole pixels so it stays crisp. */
function thumbnail(p: BrushPixels, size: number): HTMLCanvasElement {
  const src = createCanvas(p.width, p.height);
  const img = src.ctx.createImageData(p.width, p.height);
  img.data.set(p.data);
  src.ctx.putImageData(img, 0, 0);
  const { canvas, ctx } = createCanvas(size, size);
  const fit = Math.min(size / p.width, size / p.height);
  const k = fit >= 1 ? Math.floor(fit) : fit;
  const w = p.width * k;
  const hh = p.height * k;
  ctx.imageSmoothingEnabled = k < 1;
  ctx.drawImage(src.canvas, Math.round((size - w) / 2), Math.round((size - hh) / 2), w, hh);
  return canvas;
}

const swatches = new Map<string, string>();

/** The brush as a menu swatch (a CSS background). */
function swatchOf(b: SavedBrush): string | undefined {
  let url = swatches.get(b.id);
  if (!url) {
    const p = brushPixels(b);
    if (!p) return undefined;
    url = thumbnail(p, 24).toDataURL();
    swatches.set(b.id, url);
  }
  // on a light checker: a black brush on the dark menu was a black square on black
  return `url(${url}) center / contain no-repeat, repeating-conic-gradient(#c9c9c9 0 25%, #f2f2f2 0 50%) 0 0 / 6px 6px`;
}

function menuItems(app: App): MenuItem[] {
  const active = activeBrush()?.brush.id ?? '';
  const list = settings.brushes;
  return [
    { label: 'Basic tip', icon: 'dot', checked: !active, action: () => selectBrush(app, '') },
    ...list.map((b): MenuItem => ({ label: `${b.name} (${b.w} × ${b.h})`, swatch: swatchOf(b), checked: b.id === active, action: () => selectBrush(app, b.id) })),
    { sep: true },
    item('brush.flipH'),
    item('brush.flipV'),
    item('brush.turn'),
    { sep: true },
    item('edit.defineBrush'),
    {
      label: 'Delete Brush',
      icon: 'trash',
      disabled: !list.length,
      submenu: () => list.map((b): MenuItem => ({ label: b.name, swatch: swatchOf(b), action: () => void deleteBrush(app, b.id) })),
    },
  ];
}

function picker(app: App): HTMLElement {
  const b = activeBrush();
  const p = b ? orientPixels(b.pixels, brushOrient()) : null;
  const face = p ? thumbnail(p, 16) : icon('dot');
  const btn = h(
    'button',
    {
      class: 'icon-btn brush-pick',
      type: 'button',
      tabIndex: -1,
      dataset: {
        tip: b && p ? `Brush: ${b.brush.name} (${p.width} × ${p.height})` : 'Brush: Basic tip',
        tipSub: 'Choose a custom brush, or make one from a selection',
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
    openMenu(menuItems(app), r.left, r.bottom + 1, { owner: btn, minWidth: 220 });
  });
  return btn;
}

/** The options bar entry for the brush picker. */
export function brushPickerOpt(app: App): OptSpec {
  return { type: 'custom', render: () => picker(app) };
}
