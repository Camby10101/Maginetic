// Edit › Fill, Edit › Stroke and Select › Modify dialogs.
import { app } from '../../app/app';
import type { RGB } from '../../core/color';
import { BLEND_MODES, type BlendMode } from '../../core/layer';
import { fillSelection, strokeSelection, type FillOptions } from '../../core/ops';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, NumberField, sliderField } from '../widgets';

type Source = 'foreground' | 'background' | 'color' | 'white' | 'black' | 'gray';

const SOURCES: { value: Source; label: string }[] = [
  { value: 'foreground', label: 'Foreground color' },
  { value: 'background', label: 'Background color' },
  { value: 'color', label: 'Color…' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
  { value: 'gray', label: '50% Gray' },
];

let lastFill: { source: Source; color: RGB; opacity: number; blend: BlendMode; preserve: boolean } = {
  source: 'foreground',
  color: { r: 255, g: 0, b: 0 },
  opacity: 100,
  blend: 'normal',
  preserve: false,
};

function colorOf(s: Source, custom: RGB): RGB {
  switch (s) {
    case 'foreground':
      return app.fg;
    case 'background':
      return app.bg;
    case 'white':
      return { r: 255, g: 255, b: 255 };
    case 'black':
      return { r: 0, g: 0, b: 0 };
    case 'gray':
      return { r: 128, g: 128, b: 128 };
    default:
      return custom;
  }
}

function blendDropdown(v: BlendMode, on: (b: BlendMode) => void) {
  return new Dropdown<BlendMode>(BLEND_MODES.map((m) => ({ value: m.id, label: m.label, sep: m.sepBefore })), v, on, 170);
}

export async function fillDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const s = { ...lastFill };
  const dlg = new Dialog<boolean>('Fill', { icon: 'bucket', width: 380 });
  const src = new Dropdown<Source>(SOURCES, s.source, async (v) => {
    s.source = v;
    if (v === 'color') {
      const c = await pickColor(s.color, 'Fill Color');
      if (c) s.color = c;
    }
  }, 190);
  const blend = blendDropdown(s.blend, (v) => (s.blend = v));
  dlg.add(
    row('Contents', src.el),
    h('div', { class: 'form-section' }, 'Blending'),
    row('Mode', blend.el),
    sliderField('Opacity', { min: 0, max: 100, value: s.opacity, unit: '%', onInput: (v) => (s.opacity = v) }).el,
    row('', checkbox('Preserve transparency', s.preserve, (v) => (s.preserve = v)).el),
    h('div', { class: 'form-hint' }, doc.selection.active ? 'Fills the selection.' : 'No selection: fills the whole layer.'),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  lastFill = s;
  const o: FillOptions = { color: colorOf(s.source, s.color), opacity: s.opacity / 100, blend: s.blend, preserveTransparency: s.preserve };
  try {
    fillSelection(doc, o);
  } catch (err) {
    toast((err as Error).message);
  }
}

let lastStroke = { width: 2, where: 'center' as 'inside' | 'center' | 'outside', source: 'foreground' as Source, color: { r: 0, g: 0, b: 0 }, opacity: 100, blend: 'normal' as BlendMode };

export async function strokeDialog() {
  const doc = app.doc;
  if (!doc) return;
  if (!doc.selection.active) {
    toast('Make a selection first, then stroke its edge.');
    return;
  }
  app.finishTool();
  const s = { ...lastStroke };
  const dlg = new Dialog<boolean>('Stroke', { icon: 'stroke-rect', width: 380 });
  const width = new NumberField({ min: 1, max: 250, value: s.width, width: 60, onChange: (v) => (s.width = v) });
  const src = new Dropdown<Source>(SOURCES, s.source, async (v) => {
    s.source = v;
    if (v === 'color') {
      const c = await pickColor(s.color, 'Stroke Color');
      if (c) s.color = c;
    }
  }, 190);
  const where = new Dropdown<'inside' | 'center' | 'outside'>(
    [
      { value: 'inside', label: 'Inside' },
      { value: 'center', label: 'Center' },
      { value: 'outside', label: 'Outside' },
    ],
    s.where,
    (v) => (s.where = v),
    120,
  );
  const blend = blendDropdown(s.blend, (v) => (s.blend = v));
  dlg.add(
    row('Width', width.el, h('span', { class: 'unit' }, 'px')),
    row('Color', src.el),
    row('Location', where.el),
    h('div', { class: 'form-section' }, 'Blending'),
    row('Mode', blend.el),
    sliderField('Opacity', { min: 0, max: 100, value: s.opacity, unit: '%', onInput: (v) => (s.opacity = v) }).el,
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  lastStroke = s;
  try {
    strokeSelection(doc, s.width, s.where, { color: colorOf(s.source, s.color), opacity: s.opacity / 100, blend: s.blend, preserveTransparency: false });
  } catch (err) {
    toast((err as Error).message);
  }
}

export type ModifyKind = 'expand' | 'contract' | 'feather' | 'border' | 'smooth';

const MODIFY: Record<ModifyKind, { title: string; label: string; max: number; def: number; step?: number }> = {
  expand: { title: 'Expand Selection', label: 'Expand by', max: 500, def: 4 },
  contract: { title: 'Contract Selection', label: 'Contract by', max: 500, def: 4 },
  feather: { title: 'Feather Selection', label: 'Feather radius', max: 250, def: 4, step: 0.5 },
  border: { title: 'Border Selection', label: 'Width', max: 200, def: 4 },
  smooth: { title: 'Smooth Selection', label: 'Sample radius', max: 100, def: 2 },
};

const lastModify: Partial<Record<ModifyKind, number>> = {};

export async function modifySelection(kind: ModifyKind) {
  const doc = app.doc;
  if (!doc || !doc.selection.active) return;
  const m = MODIFY[kind];
  let v = lastModify[kind] ?? m.def;
  const dlg = new Dialog<boolean>(m.title, { icon: 'marquee-rect', width: 320 });
  const f = new NumberField({ min: m.step ?? 1, max: m.max, step: m.step ?? 1, value: v, width: 64, onChange: (x) => (v = x) });
  dlg.add(row(m.label, f.el, h('span', { class: 'unit' }, 'px')));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  lastModify[kind] = v;
  document.body.classList.add('busy');
  await new Promise((r) => setTimeout(r, 16));
  try {
    doc.changeSelection(m.title.replace(' Selection', ''), (sel) => {
      if (kind === 'expand') sel.grow(v);
      else if (kind === 'contract') sel.grow(-v);
      else if (kind === 'feather') sel.feather(v);
      else if (kind === 'border') sel.border(v);
      else sel.smooth(v);
    });
    if (!doc.selection.active) toast('The selection became empty.');
  } finally {
    document.body.classList.remove('busy');
  }
}
