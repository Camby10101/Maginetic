// Brush library dialogs: Import Brushes (how pictures are cut into brushes and which set they go to, with a preview
// of what comes in), Brush Set Options, and the choice of a set to export.
import { brushSets, updateBrushSet } from '../../app/brushes';
import { planImport, type CutMode, type ImportOptions, type ImportPlan, type PictureSource } from '../../core/brushcut';
import { ALIGN_MODES, COLOR_MODES, FRAMES_MODES, NAME_MAX, PICK_MODES, TURN_MODES, type BrushSet } from '../../core/brushlib';
import { MAX_BRUSH_SIDE } from '../../core/brushes';
import { brushThumb } from '../brushpicker';
import { Dialog } from '../dialog';
import { h, type Child } from '../dom';
import { checkbox, Dropdown, NumberField, segmented } from '../widgets';

/** A dialog row whose label explains itself on hover. */
const tipRow = (label: string, tip: string, ...control: Child[]) =>
  h('div', { class: 'form-row' }, h('label', { dataset: { tip } }, label), h('div', { class: 'row-ctl' }, ...control));

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface ImportChoice {
  plan: ImportPlan;
  /** Where the loose pictures' brushes go: a set that is there, or a new one. */
  target: { set: string } | { newSet: string };
}

/** The last import's choices, for the next one. */
let last: ImportOptions = { cut: 'whole', cellW: 16, cellH: 16, trim: true, animate: false };

/** How many brushes the preview shows. */
const PREVIEW_MAX = 72;

/**
 * Import Brushes (and Define Brushes from Grid): how the pictures are cut, whether the pieces make one animated
 * brush, and the set the brushes go to, with a preview of what comes in. Null when cancelled.
 */
export async function brushImportDialog(o: { title: string; sources: PictureSource[]; name: string; cut?: CutMode; cell?: { w: number; h: number }; ok?: string }): Promise<ImportChoice | null> {
  const opts: ImportOptions = { ...last, ...(o.cut ? { cut: o.cut } : {}), ...(o.cell ? { cellW: o.cell.w, cellH: o.cell.h } : {}) };
  const dlg = new Dialog<boolean>(o.title, { icon: 'brush', width: 540, className: 'brush-import' });
  const preview = h('div', { class: 'bi-preview' });
  const info = h('div', { class: 'form-hint bi-info' });
  let plan: ImportPlan = { groups: [], tooBig: 0, split: [], empty: [], cutOff: 0 };
  let okBtn: HTMLButtonElement | null = null;

  const cut = segmented<CutMode>(
    [
      { value: 'whole', label: 'Whole pictures', tip: `Each picture, trimmed to what shows, is a brush (an animation, one animated brush). Pictures bigger than ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} are cut into cells.` },
      { value: 'shapes', label: 'Each shape', tip: 'Every separate shape (pixels touching side by side or corner to corner) is a brush of its own' },
      { value: 'grid', label: 'Grid cells', tip: 'The pictures are cut into cells of the size below: a sheet of brushes, or tiles' },
    ],
    opts.cut,
    (v) => {
      opts.cut = v;
      update();
    },
  );
  const cw = new NumberField({ min: 1, max: MAX_BRUSH_SIDE, value: opts.cellW ?? 16, width: 52, onChange: (v) => ((opts.cellW = v), update()) });
  const ch = new NumberField({ min: 1, max: MAX_BRUSH_SIDE, value: opts.cellH ?? 16, width: 52, onChange: (v) => ((opts.cellH = v), update()) });
  const trim = checkbox('Trim cells', opts.trim ?? true, (v) => ((opts.trim = v), update()), 'Cuts each cell down to what shows. Off keeps whole cells, to line up as tiles or patterns.');
  const cellRow = tipRow('Cell size', 'The width and height of a grid cell, in pixels', cw.el, h('span', { class: 'unit' }, '×'), ch.el, h('span', { class: 'unit' }, 'px'), trim.el);
  const make = segmented<'each' | 'one'>(
    [
      { value: 'each', label: 'A brush each', tip: 'Each piece is a brush of its own' },
      { value: 'one', label: 'One animated brush', tip: 'The pieces, in order, are the frames of one animated brush (up to 64 frames)' },
    ],
    opts.animate ? 'one' : 'each',
    (v) => {
      opts.animate = v === 'one';
      update();
    },
  );

  // the loose pictures' brushes go to a new set (named here) or to one that is there
  const NEW = '';
  let target = NEW;
  const where = new Dropdown<string>(
    [{ value: NEW, label: 'A new set' }, ...brushSets().map((s, i) => ({ value: s.id, label: s.name, sep: i === 0 }))],
    NEW,
    (v) => {
      target = v;
      update();
    },
    150,
  );
  const name = h('input', { class: 'input bi-name', type: 'text', value: o.name.slice(0, NAME_MAX), maxLength: NAME_MAX, spellcheck: false, 'aria-label': 'Name of the new set', dataset: { tip: "The new set's name" } });
  const whereRow = tipRow('Add to', 'The set the brushes go into', where.el, name);
  const grouped = o.sources.some((s) => s.group !== null);

  const thumb = (frames: { width: number; height: number; data: Uint8ClampedArray }[]) => {
    const cell = h('div', { class: 'bi-thumb' }, brushThumb(frames[0], 24));
    if (frames.length > 1) cell.append(h('span', { class: 'bi-frames' }, `×${frames.length}`));
    cell.dataset.tip = `${frames[0].width} × ${frames[0].height}${frames.length > 1 ? `, ${frames.length} frames` : ''}`;
    return cell;
  };

  const update = () => {
    plan = planImport(o.sources, opts);
    cellRow.classList.toggle('hidden', opts.cut !== 'grid');
    const loose = plan.groups.some((g) => g.group === null);
    whereRow.classList.toggle('hidden', !loose);
    name.classList.toggle('hidden', target !== NEW);
    const count = plan.groups.reduce((n, g) => n + g.brushes.length, 0);
    const parts: HTMLElement[] = [];
    let shown = 0;
    for (const g of plan.groups) {
      if (shown >= PREVIEW_MAX) break;
      if (g.group !== null) parts.push(h('div', { class: 'bi-group' }, `Random set "${g.group}"`));
      for (const b of g.brushes) {
        if (shown++ >= PREVIEW_MAX) break;
        parts.push(thumb(b.frames));
      }
    }
    if (count > PREVIEW_MAX) parts.push(h('div', { class: 'bi-more' }, `and ${count - PREVIEW_MAX} more`));
    if (!count) parts.push(h('div', { class: 'bi-more' }, 'Nothing to make brushes of: the pictures are empty, or every piece is too big.'));
    preview.replaceChildren(...parts);
    const sets = plan.groups.filter((g) => g.group !== null).length;
    const notes: string[] = [];
    if (plan.split.length) notes.push(`${plural(plan.split.length, 'picture')} bigger than ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} cut into cells`);
    if (plan.tooBig) notes.push(`${plural(plan.tooBig, 'piece')} bigger than ${MAX_BRUSH_SIDE} × ${MAX_BRUSH_SIDE} left out`);
    if (plan.empty.length) notes.push(`${plural(plan.empty.length, 'empty picture')} left out`);
    if (plan.cutOff) notes.push(`${plural(plan.cutOff, 'brush or frame', 'brushes or frames')} past the limit left out`);
    info.textContent = `${plural(count, 'brush', 'brushes')} from ${plural(o.sources.length, 'picture')}${sets ? `, ${plural(sets, 'random set')} among them` : ''}.${notes.length ? ` ${notes.join('; ')}.` : ''}`;
    info.classList.toggle('error', !count);
    if (okBtn) okBtn.disabled = !count;
  };

  dlg.add(
    tipRow('Cut into', 'How each picture becomes brushes', cut.el),
    cellRow,
    tipRow('Make', 'Separate brushes, or one animated brush of them all', make.el),
    whereRow,
    preview,
    info,
    grouped || o.sources.length > 1
      ? h('div', { class: 'form-hint' }, 'Pictures named with a "~" in front ("~grass1.png") or in folders of their own make random sets of their own: each stamp picks one of them.')
      : null,
  );
  dlg.button('Cancel', false);
  okBtn = dlg.button(o.ok ?? 'Import', true, { primary: true });
  update();
  if (!(await dlg.open())) return null;
  last = { ...opts };
  return { plan, target: target === NEW ? { newSet: name.value.trim() || o.name || 'Brushes' } : { set: target } };
}

/** Asks which set (with brushes) to use. Null when cancelled. */
export async function chooseBrushSet(o: { title: string; ok: string; value: string; hint: string }): Promise<string | null> {
  const sets = brushSets().filter((s) => s.brushes.length);
  if (!sets.length) return null;
  let v = sets.some((s) => s.id === o.value) ? o.value : sets[0].id;
  const dd = new Dropdown<string>(
    sets.map((s) => ({ value: s.id, label: `${s.name} (${s.brushes.length})` })),
    v,
    (x) => (v = x),
    240,
  );
  const dlg = new Dialog<boolean>(o.title, { icon: 'brush', width: 420 });
  dlg.add(tipRow('Brush set', 'The set to use, with how many brushes it has', dd.el), h('div', { class: 'form-hint' }, o.hint));
  dlg.button('Cancel', false);
  dlg.button(o.ok, true, { primary: true });
  return (await dlg.open()) ? v : null;
}

/** A dropdown of one of a set's modes, its choices explained in the row's tip. */
function modeDropdown<T extends string>(list: { value: T; label: string; tip: string }[], value: T, onChange: (v: T) => void, width = 170) {
  return new Dropdown<T>(
    list.map((m) => ({ value: m.value, label: m.label })),
    value,
    onChange,
    width,
  );
}

const modesTip = (head: string, list: { label: string; tip: string }[]) => `${head}. ${list.map((m) => `${m.label}: ${m.tip.charAt(0).toLowerCase()}${m.tip.slice(1)}.`).join(' ')}`;

/** Brush Set Options: a set's name, how its stamps are picked and colored, and how they go down along a stroke. */
export async function brushSetDialog(set: BrushSet): Promise<boolean> {
  const p = { name: set.name, pick: set.pick, color: set.color, stroke: { ...set.stroke } };
  const dlg = new Dialog<boolean>('Brush Set Options', { icon: 'brush', width: 460 });
  const name = h('input', { class: 'input wide', type: 'text', value: set.name, maxLength: NAME_MAX, spellcheck: false, 'aria-label': 'Set name' });
  const num = (key: 'spacing' | 'scatter' | 'density', min: number, max: number, unit: string) => {
    const f = new NumberField({ min, max, value: p.stroke[key], width: 56, onChange: (v) => (p.stroke[key] = v) });
    return [f.el, h('span', { class: 'unit' }, unit)];
  };
  dlg.add(
    tipRow('Name', "The set's name in the Brushes panel and the brush menu", name),
    tipRow('Pick', modesTip('Which brush of the set each stamp uses', PICK_MODES), modeDropdown(PICK_MODES, p.pick, (v) => (p.pick = v)).el),
    tipRow('Color', modesTip("How the set's brushes are colored", COLOR_MODES), modeDropdown(COLOR_MODES, p.color, (v) => (p.color = v)).el),
    h('div', { class: 'form-sep' }),
    tipRow('Spacing', 'Pixels between stamps along a stroke (0 stamps at every pixel)', ...num('spacing', 0, MAX_BRUSH_SIDE, 'px')),
    tipRow('Scatter', 'How far each stamp may land from the pointer, at random', ...num('scatter', 0, MAX_BRUSH_SIDE, 'px')),
    tipRow('Turn', modesTip('How scattered stamps turn', TURN_MODES), modeDropdown(TURN_MODES, p.stroke.turn, (v) => (p.stroke.turn = v)).el),
    tipRow('Density', 'The share of stamps put down along a scattered stroke', ...num('density', 1, 100, '%')),
    tipRow('Pattern', modesTip('Where the brush lines up', ALIGN_MODES), modeDropdown(ALIGN_MODES, p.stroke.align, (v) => (p.stroke.align = v)).el),
    tipRow('Frames', modesTip('What an animated brush does with its frames', FRAMES_MODES), modeDropdown(FRAMES_MODES, p.stroke.frames, (v) => (p.stroke.frames = v)).el),
    h('div', { class: 'form-hint' }, 'These belong to the set and are kept with the brush library (they are not undone with the document).'),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return false;
  updateBrushSet(set.id, { name: name.value.trim() || set.name, pick: p.pick, color: p.color, stroke: p.stroke });
  return true;
}
