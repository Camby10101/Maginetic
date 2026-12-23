// Brushes panel: the brush library, a set at a time (chosen at the top, with how its stamps are picked), each brush
// as a picture on light checks so dark and pale brushes both show. Click a brush to paint with it; right-click to
// rename, move or delete it. The panel menu makes, renames, orders and deletes sets, sets their options, and
// imports, exports and defines brushes.
import '../../styles/brushes.css';
import type { App } from '../../app/app';
import {
  activeBrush,
  brushLibraryLoaded,
  brushSets,
  deleteBrush,
  deleteBrushSet,
  moveBrush,
  moveBrushSet,
  newBrushSet,
  paintWith,
  renameBrush,
  selectBrush,
  shownSet,
  showSet,
  updateBrushSet,
} from '../../app/brushes';
import { exportBrushSet } from '../../app/brushimport';
import { item } from '../../app/commands';
import { PICK_MODES, type BrushSet, type LibBrush } from '../../core/brushlib';
import type { PickMode } from '../../core/tips';
import { libThumb } from '../brushpicker';
import { promptDialog } from '../dialog';
import { brushSetDialog } from '../dialogs/brushes';
import { panelVisible, type PanelContent } from '../dock';
import { h } from '../dom';
import { icon } from '../icons';
import { openMenu, type MenuItem } from '../menu';
import { Dropdown, iconButton } from '../widgets';

const PICK_TIP = PICK_MODES.map((m) => `${m.label}: ${m.tip.charAt(0).toLowerCase()}${m.tip.slice(1)}.`).join(' ');

export class BrushesPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[] = [];
  private setPick: Dropdown<string>;
  private pickMode: Dropdown<PickMode>;
  private grid: HTMLDivElement;
  private note: HTMLDivElement;
  private queued = false;

  constructor(private app: App) {
    this.setPick = new Dropdown<string>([], '', (id) => showSet(id), 120);
    this.setPick.el.dataset.tip = 'The brush set on show';
    this.pickMode = new Dropdown<PickMode>(
      PICK_MODES.map((m) => ({ value: m.value, label: m.label })),
      'one',
      (v) => {
        const s = shownSet();
        if (s) updateBrushSet(s.id, { pick: v });
      },
      86,
    );
    const pick = h('div', { class: 'bp-pick', dataset: { tip: 'Which brush of the set each stamp uses', tipSub: PICK_TIP } }, this.pickMode.el);
    const more = iconButton('more', 'Brush library options', (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(this.menu(), r.left, r.bottom + 2, { minWidth: 240 });
    });
    const add = iconButton('plus', 'New brush set', () => void this.newSet());
    this.grid = h('div', { class: 'bp-grid' });
    this.note = h('div', { class: 'bp-note' });
    this.el = h('div', { class: 'brushes-panel panel-pad' }, h('div', { class: 'bp-head' }, this.setPick.el, pick, add, more), this.grid, this.note);
    app.events.on('brushes', () => this.queue());
    this.render();
  }

  shown() {
    this.render();
  }

  private queue() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  render() {
    if (!panelVisible('brushes')) return;
    const sets = brushSets();
    const set = shownSet();
    this.setPick.setChoices(sets.map((s) => ({ value: s.id, label: s.name })));
    this.setPick.set(set?.id ?? '');
    this.pickMode.set(set?.pick ?? 'one');
    if (!brushLibraryLoaded()) {
      this.grid.replaceChildren();
      this.note.textContent = 'Opening the brush library…';
      return;
    }
    const active = activeBrush()?.brush.id ?? '';
    const basic = h(
      'button',
      { class: `bp-brush bp-basic${active ? '' : ' on'}`, type: 'button', tabIndex: -1, 'aria-label': 'Basic tip', 'aria-pressed': String(!active), dataset: { tip: 'Basic tip', tipSub: "The tools' own tip: its size and shape are in the options bar" } },
      icon('dot'),
    );
    basic.addEventListener('click', () => selectBrush(this.app, ''));
    this.grid.replaceChildren(basic, ...(set?.brushes ?? []).map((b) => this.cell(b, set!, active)));
    this.note.textContent = !set
      ? 'There are no brush sets. Make one with the + button, or import brushes.'
      : set.brushes.length
        ? ''
        : 'No brushes in this set yet. Select some pixels and choose Edit › Define Brush from Selection, or import pictures with Edit › Import Brushes.';
    this.note.classList.toggle('hidden', !this.note.textContent);
  }

  private cell(b: LibBrush, set: BrushSet, active: string): HTMLElement {
    const on = b.id === active;
    const frames = b.frames.length > 1 ? `, ${b.frames.length} frames` : '';
    const btn = h(
      'button',
      {
        class: `bp-brush${on ? ' on' : ''}`,
        type: 'button',
        tabIndex: -1,
        'aria-label': b.name,
        'aria-pressed': String(on),
        dataset: { tip: `${b.name} (${b.w} × ${b.h}${frames})`, tipSub: `${on ? 'Painting with it' : 'Click to paint with it'}. Right-click to rename, move or delete it`, brush: b.id },
      },
      libThumb(b, 24),
    );
    if (frames) btn.append(h('span', { class: 'bp-frames' }, String(b.frames.length)));
    btn.addEventListener('click', () => paintWith(this.app, b.id));
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openMenu(this.brushMenu(b, set), e.clientX, e.clientY, { minWidth: 200 });
    });
    return btn;
  }

  private brushMenu(b: LibBrush, set: BrushSet): MenuItem[] {
    const others = brushSets().filter((s) => s !== set);
    return [
      { label: 'Paint with It', icon: 'brush', action: () => paintWith(this.app, b.id) },
      {
        label: 'Rename…',
        action: async () => {
          const name = await promptDialog('Rename Brush', 'Name', b.name, 'Rename');
          if (name !== null && name.trim()) renameBrush(b.id, name);
        },
      },
      { label: 'Move to Set', disabled: !others.length, submenu: () => others.map((s): MenuItem => ({ label: s.name, action: () => moveBrush(b.id, s.id) })) },
      { sep: true },
      { label: 'Delete…', icon: 'trash', action: () => void deleteBrush(this.app, b.id) },
    ];
  }

  private async newSet() {
    const name = await promptDialog('New Brush Set', 'Name', 'New Set', 'Make');
    if (name === null) return;
    const set = newBrushSet(name.trim() || 'New Set');
    if (set) showSet(set.id);
  }

  private menu(): MenuItem[] {
    const set = shownSet();
    const sets = brushSets();
    const i = set ? sets.indexOf(set) : -1;
    return [
      { label: 'New Set…', icon: 'plus', action: () => void this.newSet() },
      {
        label: 'Rename Set…',
        disabled: !set,
        action: async () => {
          if (!set) return;
          const name = await promptDialog('Rename Brush Set', 'Name', set.name, 'Rename');
          if (name !== null && name.trim()) updateBrushSet(set.id, { name });
        },
      },
      { label: 'Set Options…', icon: 'gear', disabled: !set, action: () => void (set && brushSetDialog(set)) },
      { label: 'Move Set Up', disabled: i <= 0, action: () => set && moveBrushSet(set.id, -1) },
      { label: 'Move Set Down', disabled: i < 0 || i >= sets.length - 1, action: () => set && moveBrushSet(set.id, 1) },
      { label: 'Delete Set…', icon: 'trash', disabled: !set, action: () => void (set && deleteBrushSet(set.id)) },
      { sep: true },
      item('edit.importBrushes'),
      item('edit.importBrushFolder'),
      { label: 'Export This Set…', icon: 'export', disabled: !set?.brushes.length, action: () => void (set && exportBrushSet(this.app, set.id)) },
      { sep: true },
      item('edit.defineBrush'),
      item('edit.defineBrushFrames'),
      item('edit.defineBrushGrid'),
      item('edit.defineBrushTiles'),
      { sep: true },
      item('brushes.restore'),
    ];
  }
}
