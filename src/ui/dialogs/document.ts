// Document dialogs: New, Image Size, Canvas Size and Rotate Canvas.
import { app } from '../../app/app';
import { newDocument, nextUntitled } from '../../app/files';
import { applyTemplateSettings, documentFromTemplate, GAME_TEMPLATES, templateById, templateSummary, type GameTemplate } from '../../app/templates';
import { currentSwatches, saveSettings, settings } from '../../app/settings';
import { toRGBs } from '../../core/palette';
import type { RGB } from '../../core/color';
import type { Doc } from '../../core/doc';
import { isRaster, RasterLayer } from '../../core/layer';
import { canvasSize, cleanResizable, resizeImage, rotateDocument, type Interp } from '../../core/ops';
import { Dialog, row } from '../dialog';
import { fmtBytes, h } from '../dom';
import { toast } from '../feedback';
import { icon } from '../icons';
import { checkbox, Dropdown, NumberField, segmented } from '../widgets';

export interface DocPreset {
  label: string;
  w: number;
  h: number;
  group: string;
  /** Pixel-art sizes open at a high zoom with the pixel grid. */
  pixel?: boolean;
}

export const DOC_PRESETS: DocPreset[] = [
  { group: 'Pixel art', label: 'Sprite 16 × 16', w: 16, h: 16, pixel: true },
  { group: 'Pixel art', label: 'Sprite 32 × 32', w: 32, h: 32, pixel: true },
  { group: 'Pixel art', label: 'Sprite 64 × 64', w: 64, h: 64, pixel: true },
  { group: 'Pixel art', label: 'Tile sheet 128 × 128', w: 128, h: 128, pixel: true },
  { group: 'Pixel art', label: 'Handheld 160 × 144', w: 160, h: 144, pixel: true },
  { group: 'Pixel art', label: 'Retro screen 256 × 240', w: 256, h: 240, pixel: true },
  { group: 'Pixel art', label: 'Widescreen 320 × 180', w: 320, h: 180, pixel: true },
  { group: 'Pixel art', label: 'Widescreen 480 × 270', w: 480, h: 270, pixel: true },
  { group: 'Screen', label: 'HD 1280 × 720', w: 1280, h: 720 },
  { group: 'Screen', label: 'Full HD 1920 × 1080', w: 1920, h: 1080 },
  { group: 'Screen', label: 'QHD 2560 × 1440', w: 2560, h: 1440 },
  { group: 'Screen', label: '4K 3840 × 2160', w: 3840, h: 2160 },
  { group: 'Photo', label: 'Photo 3000 × 2000', w: 3000, h: 2000 },
  { group: 'Photo', label: 'Photo 4000 × 3000', w: 4000, h: 3000 },
  { group: 'Social', label: 'Square post 1080 × 1080', w: 1080, h: 1080 },
  { group: 'Social', label: 'Story 1080 × 1920', w: 1080, h: 1920 },
  { group: 'Print', label: 'A4 at 300 ppi', w: 2480, h: 3508 },
  { group: 'Print', label: 'US Letter at 300 ppi', w: 2550, h: 3300 },
];

type BgChoice = 'white' | 'black' | 'transparent' | 'background' | 'foreground';

function bgColor(b: BgChoice): RGB | 'transparent' {
  switch (b) {
    case 'white':
      return { r: 255, g: 255, b: 255 };
    case 'black':
      return { r: 0, g: 0, b: 0 };
    case 'background':
      return app.bg;
    case 'foreground':
      return app.fg;
    default:
      return 'transparent';
  }
}

const MAX_SIDE = 30000;
const MAX_PIXELS = 200_000_000;

/** Creates a document from a preset with no questions (welcome screen). */
export function createFromPreset(p: DocPreset, bg: BgChoice = p.pixel ? 'transparent' : 'white') {
  const doc = newDocument({ width: p.w, height: p.h, background: bgColor(bg) });
  startTool(!!p.pixel);
  return doc;
}

/** Makes a document from a game template and applies its palette and grid. */
export function createFromTemplate(t: GameTemplate, o: { name?: string; w?: number; h?: number; bg?: BgChoice; quiet?: boolean } = {}) {
  const doc = documentFromTemplate(t, o.name || nextUntitled(), o.w ?? t.w, o.h ?? t.h, bgColor(o.bg ?? 'transparent'));
  app.addDoc(doc);
  const changed = applyTemplateSettings(t);
  app.events.emit('settings', undefined);
  startTool(true);
  // a palette template starts with its darkest and lightest colours as foreground and background
  if (t.palette) {
    const pal = toRGBs(currentSwatches());
    if (pal.length > 1) {
      const lum = (c: RGB) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const sorted = [...pal].sort((a, b) => lum(a) - lum(b));
      app.setFg(sorted[0]);
      app.setBg(sorted[sorted.length - 1]);
    }
  }
  if (o.quiet) return doc;
  const what = templateSummary(t);
  const extra = changed.length ? ` With ${changed.join(' and ')}.` : '';
  toast(`${t.label}${what ? `: ${what}.` : ' is ready.'}${extra}`, 'info', 4200);
  return doc;
}

/** The row a character's feet stand on: a little above the bottom edge, leaving room for a shadow. */
export function groundRow(h: number): number {
  return Math.max(0, h - Math.max(1, Math.round(h / 16)) - 1);
}

/**
 * Adds a locked "Guides" reference layer under a new character: a ground line for the feet and a dotted centre
 * line, the same on every frame. Reference layers show while you draw and never export. For a document just
 * made: it becomes part of the starting state, not an undo step.
 */
export function addGuides(doc: Doc) {
  const { width: w, height: h } = doc;
  const l = new RasterLayer('Guides', w, h);
  l.animated = false;
  l.reference = true;
  l.locked = true;
  l.opacity = 0.55;
  const ground = groundRow(h);
  l.ctx.fillStyle = '#4fa3e0';
  l.ctx.fillRect(0, ground, w, 1);
  const cx = Math.floor(w / 2);
  for (let y = ground % 2; y < ground; y += 2) l.ctx.fillRect(cx, y, 1, 1);
  doc.layers.unshift(l);
  doc.history.clear('New');
  doc.structureChanged();
}

/** Draws an oval ground shadow on a new character's "Shadow" layer, under the feet. Part of the starting state. */
export function addGroundShadow(doc: Doc) {
  const l = doc.layers.find((x) => x.name === 'Shadow');
  if (!isRaster(l)) return;
  const { width: w, height: h } = doc;
  const rx = Math.max(2, Math.round(w * 0.22));
  const ry = Math.max(1.5, h / 20);
  const cx = w / 2;
  const cy = groundRow(h) + 0.5;
  l.ctx.fillStyle = '#000';
  for (let y = Math.floor(cy - ry); y < Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x < Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) l.ctx.fillRect(x, y, 1, 1);
    }
  }
  l.opacity = 0.35;
  l.touch();
  doc.history.clear('New');
  doc.structureChanged();
}

/** Which list the New dialog shows, for the session. */
let newTab: 'sizes' | 'templates' = 'sizes';

/** Set while the pencil was picked for a pixel-art document and the user hasn't changed tools since. */
let autoPencil = false;

/**
 * Small canvases are almost always pixel art: swap the soft brush for the pencil. The next
 * photo-sized document swaps back, unless the user picked a tool in between. The pixel grid
 * is left alone: it is a preference, and it only shows when zoomed in.
 */
function startTool(pixel: boolean) {
  if (pixel && app.chosenTool.id === 'brush') {
    app.setTool('pencil');
    autoPencil = true;
    const off = app.events.on('tool', () => {
      if (app.chosenTool.id !== 'pencil') {
        autoPencil = false;
        off();
      }
    });
  } else if (!pixel && autoPencil && app.chosenTool.id === 'pencil') {
    autoPencil = false;
    app.setTool('brush');
  }
}

/** The template the New dialog last made, picked again next time. */
let lastTemplateId = '';

/** The New dialog opened on its game templates. */
export function newFromTemplateDialog() {
  newTab = 'templates';
  return newDocumentDialog();
}

export async function newDocumentDialog() {
  const last = settings.lastNew;
  let w = last.w;
  let hh = last.h;
  let bg = (last.bg as BgChoice) || 'white';
  let ppi = 72;
  const dlg = new Dialog<boolean>('New Document', { icon: 'new-file', className: 'new-dialog', width: 590 });
  const name = h('input', { class: 'input wide', type: 'text', value: '', placeholder: 'Untitled', spellcheck: false });
  const wf = new NumberField({ min: 1, max: MAX_SIDE, value: w, width: 76, onChange: (v) => { w = v; info(); } });
  const hf = new NumberField({ min: 1, max: MAX_SIDE, value: hh, width: 76, onChange: (v) => { hh = v; info(); } });
  const swap = h('button', { class: 'icon-btn', type: 'button', dataset: { tip: 'Swap width and height' } }, icon('rotate-cw'));
  swap.addEventListener('click', () => {
    [w, hh] = [hh, w];
    wf.set(w);
    hf.set(hh);
    info();
  });
  const bgSel = new Dropdown<BgChoice>(
    [
      { value: 'white', label: 'White' },
      { value: 'black', label: 'Black' },
      { value: 'transparent', label: 'Transparent' },
      { value: 'background', label: 'Background color' },
      { value: 'foreground', label: 'Foreground color' },
    ],
    bg,
    (v) => (bg = v),
    170,
  );
  const ppiF = new NumberField({ min: 1, max: 4800, value: ppi, width: 60, onChange: (v) => (ppi = v) });
  const sizeInfo = h('div', { class: 'form-hint' });
  const info = () => {
    const px = w * hh;
    sizeInfo.textContent = `${w} × ${hh} px · ${(px / 1e6).toFixed(px < 1e6 ? 3 : 1)} MP · about ${fmtBytes(px * 4)} per layer`;
    sizeInfo.classList.toggle('warn', px > MAX_PIXELS);
    for (const b of presetList.querySelectorAll<HTMLElement>('.preset-item')) {
      const on = b.dataset.tpl ? b.dataset.tpl === template?.id : !template && Number(b.dataset.w) === w && Number(b.dataset.h) === hh;
      b.classList.toggle('on', on);
    }
  };
  const presetList = h('div', { class: 'preset-list' });
  // a game template: frames, tags, layers, palette and grid come along with the size
  let template: GameTemplate | null = null;
  const tplInfo = h('div', { class: 'tpl-info' });
  const showTemplate = () => {
    tplInfo.replaceChildren();
    tplInfo.style.display = template ? '' : 'none';
    if (!template) return;
    const clear = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1, dataset: { tip: 'Blank document instead' } }, icon('close'));
    clear.addEventListener('click', () => {
      template = null;
      showTemplate();
      info();
    });
    const sum = templateSummary(template);
    tplInfo.append(h('div', { class: 'tpl-text' }, h('b', {}, template.label), h('span', {}, template.note), sum ? h('span', { class: 'tpl-sum' }, sum) : null), clear);
  };
  const pickTemplate = (t: GameTemplate) => {
    template = t;
    w = t.w;
    hh = t.h;
    wf.set(w);
    hf.set(hh);
    if (bg === 'white') {
      bg = 'transparent';
      bgSel.set(bg);
    }
    showTemplate();
    info();
  };
  /** Arrow keys move through the list (picking as they go); Space picks; Enter picks and creates. */
  const listKeys = (b: HTMLElement, pick: () => void) => {
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...presetList.querySelectorAll<HTMLElement>('.preset-item')];
        const next = items[items.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) {
          next.focus();
          next.click();
        }
      } else if (e.key === ' ') {
        e.preventDefault();
        pick();
      } else if (e.key === 'Enter') pick(); // then the dialog's Enter creates
    });
  };
  const fillList = () => {
    presetList.replaceChildren();
    let group = '';
    if (newTab === 'templates') {
      for (const t of GAME_TEMPLATES) {
        if (t.group !== group) {
          group = t.group;
          presetList.appendChild(h('div', { class: 'preset-group' }, group));
        }
        const b = h('div', { class: 'preset-item tpl', tabIndex: 0, role: 'option', dataset: { tpl: t.id, w: String(t.w), h: String(t.h), tip: t.label, tipSub: t.note } }, h('span', {}, t.label), h('span', { class: 'dim' }, `${t.w}×${t.h}`));
        b.addEventListener('click', () => pickTemplate(t));
        b.addEventListener('dblclick', () => dlg.close(true));
        listKeys(b, () => pickTemplate(t));
        presetList.appendChild(b);
      }
      return;
    }
    for (const p of DOC_PRESETS) {
      if (p.group !== group) {
        group = p.group;
        presetList.appendChild(h('div', { class: 'preset-group' }, group));
      }
      const label = p.label.replace(/ \d+ × \d+$/, '');
      const b = h('div', { class: 'preset-item', tabIndex: 0, role: 'option', dataset: { w: String(p.w), h: String(p.h) } }, h('span', {}, label), h('span', { class: 'dim' }, `${p.w}×${p.h}`));
      listKeys(b, () => b.click());
      b.addEventListener('click', () => {
        template = null;
        showTemplate();
        w = p.w;
        hh = p.h;
        wf.set(w);
        hf.set(hh);
        if (p.pixel && bg === 'white') {
          bg = 'transparent';
          bgSel.set(bg);
        }
        info();
      });
      b.addEventListener('dblclick', () => dlg.close(true));
      presetList.appendChild(b);
    }
  };
  const tabs = segmented<'sizes' | 'templates'>(
    [
      { value: 'sizes', label: 'Sizes', tip: 'Blank canvases' },
      { value: 'templates', label: 'Game templates', tip: 'Sprites, tiles and screens set up with frames, tags, palettes and grids' },
    ],
    newTab,
    (v) => {
      newTab = v;
      if (v === 'templates') pickTemplate(templateById(lastTemplateId) ?? GAME_TEMPLATES[0]);
      else if (template) {
        template = null;
        showTemplate();
      }
      fillList();
      info();
    },
  );
  fillList();
  // the template list always has one picked: the last one made, or the first
  if (newTab === 'templates') pickTemplate(templateById(lastTemplateId) ?? GAME_TEMPLATES[0]);
  const form = h(
    'div',
    { class: 'new-form' },
    row('Name', name),
    row('Width', wf.el, h('span', { class: 'unit' }, 'px'), swap),
    row('Height', hf.el, h('span', { class: 'unit' }, 'px')),
    row('Resolution', ppiF.el, h('span', { class: 'unit' }, 'ppi')),
    row('Background', bgSel.el),
    sizeInfo,
    tplInfo,
  );
  dlg.add(h('div', { class: 'new-grid' }, h('div', { class: 'preset-side' }, tabs.el, presetList), form));
  showTemplate();
  dlg.button('Cancel', false);
  dlg.button('Create', true, { primary: true });
  dlg.beforeClose = (v) => {
    if (!v) return true;
    if (w * hh > MAX_PIXELS) {
      toast('That is too large. Keep documents under 200 megapixels.', 'error');
      return false;
    }
    return true;
  };
  info();
  setTimeout(() => wf.el.focus());
  if (!(await dlg.open())) return;
  settings.lastNew = { w, h: hh, bg, unit: 'px' };
  saveSettings();
  // (set in click handlers, which TypeScript does not follow)
  const tpl = template as GameTemplate | null;
  if (tpl) {
    lastTemplateId = tpl.id;
    return createFromTemplate(tpl, { name: name.value.trim() || undefined, w, h: hh, bg });
  }
  const doc = newDocument({ name: name.value.trim() || undefined, width: w, height: hh, background: bgColor(bg), ppi });
  startTool(Math.max(w, hh) <= 256);
  return doc;
}

const INTERPS: { value: Interp; label: string }[] = [
  { value: 'bicubic', label: 'Bicubic (smooth)' },
  { value: 'bilinear', label: 'Bilinear' },
  { value: 'nearest', label: 'Nearest neighbour (hard edges)' },
  { value: 'pixel', label: 'Pixel art (clean)' },
];

export async function imageSizeDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const W0 = doc.width;
  const H0 = doc.height;
  let w = W0;
  let hh = H0;
  let link = true;
  let interp: Interp = Math.max(W0, H0) <= 512 ? 'pixel' : 'bicubic';
  const dlg = new Dialog<boolean>('Image Size', { icon: 'image', width: 420 });
  const pct = h('span', { class: 'form-hint' });
  const wf = new NumberField({ min: 1, max: MAX_SIDE, value: w, width: 76, onChange: (v) => setW(v) });
  const hf = new NumberField({ min: 1, max: MAX_SIDE, value: hh, width: 76, onChange: (v) => setH(v) });
  const show = () => {
    wf.set(w);
    hf.set(hh);
    pct.textContent = `${Math.round((w / W0) * 1000) / 10}% × ${Math.round((hh / H0) * 1000) / 10}% · was ${W0} × ${H0}`;
  };
  const setW = (v: number) => {
    w = Math.round(v);
    if (link) hh = Math.max(1, Math.round((w * H0) / W0));
    show();
  };
  const setH = (v: number) => {
    hh = Math.round(v);
    if (link) w = Math.max(1, Math.round((hh * W0) / H0));
    show();
  };
  const linkBox = checkbox('Keep proportions', link, (v) => (link = v));
  const interpSel = new Dropdown<Interp>(INTERPS, interp, (v) => (interp = v), 220);
  const scaleBtns = segmented<number>(
    [
      { value: 0.5, label: '50%' },
      { value: 2, label: '2×' },
      { value: 3, label: '3×' },
      { value: 4, label: '4×' },
      { value: 8, label: '8×' },
    ],
    0,
    (k) => {
      w = Math.max(1, Math.round(W0 * k));
      hh = Math.max(1, Math.round(H0 * k));
      // whole multiples keep hard edges (Pixel art (clean) gives the same pixels there as Nearest neighbour)
      if (k >= 2 && Math.max(W0, H0) <= 1024 && interp !== 'pixel') {
        interp = 'nearest';
        interpSel.set(interp);
      }
      show();
    },
  );
  dlg.add(
    row('Width', wf.el, h('span', { class: 'unit' }, 'px')),
    row('Height', hf.el, h('span', { class: 'unit' }, 'px')),
    row('', linkBox.el),
    row('Quick scale', scaleBtns.el),
    row('Resample', interpSel.el),
    h('div', { class: 'form-hint' }, 'Pixel art (clean) and Nearest neighbour scale pixel art without blurring. Pixel art (clean) also keeps outlines one pixel wide and small details when shrinking.'),
    pct,
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  show();
  if (!(await dlg.open())) return;
  if (interp === 'pixel' && !cleanResizable(doc)) toast('Pixel art (clean) works on images up to 512 × 512 pixels, so this was resampled as Nearest neighbour.');
  resizeImage(doc, w, hh, interp);
}

const ANCHORS: [number, number][] = [
  [0, 0], [0.5, 0], [1, 0],
  [0, 0.5], [0.5, 0.5], [1, 0.5],
  [0, 1], [0.5, 1], [1, 1],
];

type FillChoice = 'transparent' | 'background' | 'foreground' | 'white' | 'black';

export async function canvasSizeDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  let w = doc.width;
  let hh = doc.height;
  let relative = false;
  let anchor = 4;
  let fill: FillChoice = 'transparent';
  const dlg = new Dialog<boolean>('Canvas Size', { icon: 'crop', width: 420 });
  // sizes start at 1, so "-8" takes 8 away; Relative takes negative numbers, where "-8" is minus eight
  const wf = new NumberField({ min: 1, max: MAX_SIDE, value: w, width: 76, onChange: (v) => (w = v) });
  const hf = new NumberField({ min: 1, max: MAX_SIDE, value: hh, width: 76, onChange: (v) => (hh = v) });
  const rel = checkbox('Relative', relative, (v) => {
    relative = v;
    w = v ? 0 : doc.width;
    hh = v ? 0 : doc.height;
    wf.setRange(v ? -MAX_SIDE : 1, MAX_SIDE);
    hf.setRange(v ? -MAX_SIDE : 1, MAX_SIDE);
    wf.set(w);
    hf.set(hh);
  });
  const grid = h('div', { class: 'anchor-grid' });
  const cells = ANCHORS.map((_, i) => {
    const b = h('button', { class: 'anchor', type: 'button', tabIndex: -1 });
    b.addEventListener('click', () => {
      anchor = i;
      cells.forEach((c, k) => c.classList.toggle('on', k === anchor));
    });
    grid.appendChild(b);
    return b;
  });
  cells[anchor].classList.add('on');
  const fillSel = new Dropdown<FillChoice>(
    [
      { value: 'transparent', label: 'Transparent' },
      { value: 'background', label: 'Background color' },
      { value: 'foreground', label: 'Foreground color' },
      { value: 'white', label: 'White' },
      { value: 'black', label: 'Black' },
    ],
    fill,
    (v) => (fill = v),
    170,
  );
  dlg.add(
    h('div', { class: 'form-hint' }, `Current size: ${doc.width} × ${doc.height} px`),
    row('Width', wf.el, h('span', { class: 'unit' }, 'px')),
    row('Height', hf.el, h('span', { class: 'unit' }, 'px')),
    row('', rel.el),
    row('Anchor', grid),
    row('Extension', fillSel.el),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  const nw = relative ? doc.width + w : w;
  const nh = relative ? doc.height + hh : hh;
  if (nw < 1 || nh < 1) {
    toast('The canvas must be at least 1 pixel wide and tall.', 'error');
    return;
  }
  const [ax, ay] = ANCHORS[anchor];
  const c: RGB | null = fill === 'transparent' ? null : (bgColor(fill as BgChoice) as RGB);
  canvasSize(doc, nw, nh, ax, ay, c);
}

export async function rotateDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  let angle = 15;
  let cw = true;
  const dlg = new Dialog<boolean>('Rotate Canvas', { icon: 'rotate-cw', width: 340 });
  const f = new NumberField({ min: -359.99, max: 359.99, step: 0.01, value: angle, width: 76, onChange: (v) => (angle = v) });
  const dir = segmented<boolean>([{ value: true, label: 'Clockwise' }, { value: false, label: 'Counter clockwise' }], cw, (v) => (cw = v));
  dlg.add(row('Angle', f.el, h('span', { class: 'unit' }, '°')), row('Direction', dir.el));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  rotateDocument(doc, cw ? angle : -angle);
}
