// Color panel (HSV picker for the foreground/background colour) and Swatches panel (palettes).
import type { App } from '../../app/app';
import { chipMenu, copyHexCode, pasteHexSwatches } from '../../app/colorcodes';
import { setPanelHarmony } from '../../app/colorwheel';
import { addDocSwatch, deleteDocSwatches, docPaletteDoc, editSwatchColor, loadDocPalette, pickDocSwatch } from '../../app/livepalette';
import { currentRamps, fitRamps, newRampName, rampsArranged, resetRamps, setRamps, swatchesReplaced, swatchRemoved } from '../../app/ramps';
import { currentPaletteKey, currentSwatches, saveSettings, settings } from '../../app/settings';
import { flattenToCanvas } from '../../core/doc';
import { parseHex, rgbToHsv, sameColor, toHex, type RGB } from '../../core/color';
import { hexMatches } from '../../core/hexcode';
import type { Ramp } from '../../core/ramp';
import { extractColors, medianCut, paletteById, parsePaletteFile, PRESET_GROUP_STARTS, PRESET_PALETTES, toGPL, toHexList } from '../../core/palette';
import { platform } from '../../platform';
import { ColorPicker } from '../colorpicker';
import type { PanelContent } from '../dock';
import { promptDialog } from '../dialog';
import { drag, h } from '../dom';
import { toast } from '../feedback';
import { contextMenu, openMenu, type MenuItem } from '../menu';
import { Dropdown, iconButton } from '../widgets';
import { colorRampDialog, lospecDialog } from '../dialogs/palettes';
import { docPaletteMenu, liveToggle, paletteMenuExtras, reorderDrag, swatchEditItems, type SwatchesHost } from './swatchedit';
import '../../styles/colorcodes.css';
import '../../styles/ramps.css';

export class ColorPanel implements PanelContent {
  el: HTMLDivElement;
  private picker: ColorPicker;
  private target: 'fg' | 'bg' = 'fg';
  private fgChip: HTMLDivElement;
  private bgChip: HTMLDivElement;

  constructor(private app: App) {
    this.picker = new ColorPicker(app.fg, (c) => {
      if (this.target === 'fg') app.setFg(c);
      else app.setBg(c);
    }, { fluid: true, height: 118, harmony: (c, bg) => (bg ? app.setBg(c) : app.setFg(c)) });
    // the colour wheel's harmony, for Add Harmony to Swatches in the menus
    setPanelHarmony(() => this.picker.harmony());
    this.fgChip = h('div', { class: 'cpanel-chip fg', dataset: { tip: 'Edit the foreground color' } });
    this.bgChip = h('div', { class: 'cpanel-chip bg', dataset: { tip: 'Edit the background color' } });
    this.fgChip.addEventListener('click', () => this.setTarget('fg'));
    this.bgChip.addEventListener('click', () => this.setTarget('bg'));
    this.fgChip.addEventListener('contextmenu', (e) => contextMenu(e, chipMenu('fg')));
    this.bgChip.addEventListener('contextmenu', (e) => contextMenu(e, chipMenu('bg')));
    const chips = h('div', { class: 'cpanel-chips' }, this.bgChip, this.fgChip);
    this.el = h('div', { class: 'color-panel panel-pad' }, chips, this.picker.el);
    app.events.on('colors', () => this.sync());
    this.sync();
  }

  shown() {
    this.picker.draw();
  }

  private setTarget(t: 'fg' | 'bg') {
    this.target = t;
    this.sync();
  }

  private sync() {
    this.fgChip.style.background = toHex(this.app.fg);
    this.bgChip.style.background = toHex(this.app.bg);
    this.fgChip.classList.toggle('on', this.target === 'fg');
    this.bgChip.classList.toggle('on', this.target === 'bg');
    this.picker.set(this.target === 'fg' ? this.app.fg : this.app.bg);
  }
}

// ---------- swatches ----------

export { currentSwatches } from '../../app/settings';

const PALETTE_FILTERS = [{ name: 'Palettes', extensions: ['gpl', 'hex', 'txt', 'pal'] }];

/** Where a dragged swatch lands: at a place in a ramp, outside the ramps, or in a new ramp of its own. */
type SwatchDrop = { kind: 'ramp'; ramp: number; at: number } | { kind: 'loose' } | { kind: 'new' };

export class SwatchesPanel implements PanelContent, SwatchesHost {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private grid: HTMLDivElement;
  private picker: Dropdown<string>;
  private info: HTMLDivElement;
  /** Shows only the swatches whose hex code fits (see hexMatches). */
  private filter: HTMLInputElement;
  private live: ReturnType<typeof liveToggle>;
  /** Adds the foreground colour to My Swatches, or (Indexed Color) a colour picked for the document's palette. */
  private addBtn: HTMLButtonElement;
  /** Swatches selected by place (Shift+click, Select Used / Unused Colors). */
  selected = new Set<number>();
  /** The palette the selection belongs to. */
  private selectedOf = '';

  constructor(private app: App) {
    this.picker = new Dropdown<string>(this.choices(), currentPaletteKey(), (v) => {
      // an Indexed Color document's own palette is only replaced on purpose (see loadDocPalette)
      if (docPaletteDoc(this.app)) {
        if (v !== 'document') void this.loadIntoDoc(v);
        this.render();
        return;
      }
      settings.palette = v;
      saveSettings();
      this.render();
    }, 150);
    this.info = h('div', { class: 'sw-info' });
    this.grid = h('div', { class: 'swatch-grid' });
    const more = iconButton('more', 'Palette options', (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(this.menu(), r.left, r.bottom + 2, { minWidth: 230 });
    });
    // (an Indexed Color document's foreground colour is always in its palette, so its + picks a new colour)
    this.addBtn = iconButton('plus', 'Add the foreground color to My Swatches', () => (docPaletteDoc(this.app) ? void pickDocSwatch(this.app) : this.addColor(this.app.fg)));
    this.live = liveToggle(app);
    this.filter = h('input', { class: 'input sw-filter', type: 'text', spellcheck: false, autocomplete: 'off', placeholder: 'Filter by hex', 'aria-label': 'Filter swatches by hex code', dataset: { tip: 'Shows the swatches whose hex code has these digits (#1a: codes that start with them)' } });
    this.filter.addEventListener('input', () => this.render());
    this.filter.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        this.filter.value = '';
        this.render();
        this.filter.blur();
      }
    });
    this.tools = [];
    this.el = h('div', { class: 'swatches-panel panel-pad' }, h('div', { class: 'sw-head' }, this.picker.el, this.info, this.live.el, this.addBtn, more), this.filter, this.grid);
    app.events.on('colors', () => this.markCurrent());
    // palettes and ramps changed elsewhere (Lospec, Color Ramp, templates) show at once
    let shown = '';
    app.events.on('settings', () => {
      this.live.sync();
      const now = `${settings.palette}|${settings.palette === 'custom' ? settings.swatches.join() : ''}|${JSON.stringify(settings.ramps?.[settings.palette] ?? null)}|${settings.rampRows}`;
      if (now !== shown) this.render();
      shown = now;
    });
    // an Indexed Color document's own palette shows while it is active, and changes with its history
    let shownDoc = '';
    const docChanged = () => {
      this.live.sync();
      const d = docPaletteDoc(app);
      const now = d ? `${d.id}|${d.palette.join()}` : '';
      if (now !== shownDoc) this.render();
      shownDoc = now;
    };
    app.events.on('doc', docChanged);
    app.onDoc('history', docChanged);
    this.render();
  }

  private choices() {
    const own = !!docPaletteDoc(this.app);
    return [
      ...(own ? [{ value: 'document', label: 'Document Palette' }] : []),
      { value: 'custom', label: 'My Swatches', sep: own },
      ...PRESET_PALETTES.map((p) => ({ value: p.id, label: p.name, sep: PRESET_GROUP_STARTS.has(p.id) })),
    ];
  }

  colors(): string[] {
    return currentSwatches();
  }

  private get editable() {
    return settings.palette === 'custom' || !!docPaletteDoc(this.app);
  }

  render() {
    this.picker.setChoices(this.choices());
    this.picker.set(currentPaletteKey());
    const colors = this.colors();
    if (colors.join() !== this.selectedOf) {
      this.selectedOf = colors.join();
      this.selected.clear();
    }
    const q = this.filter.value.trim();
    const fits = colors.map((c) => !q || hexMatches(c, q));
    const n = fits.filter(Boolean).length;
    this.info.textContent = q ? `${n}/${colors.length}` : `${colors.length}`;
    this.info.dataset.tip = q ? `${n} of ${colors.length} colors` : `${colors.length} colors`;
    const addTip = docPaletteDoc(this.app) ? 'Add a color to the document’s palette' : 'Add the foreground color to My Swatches';
    this.addBtn.dataset.tip = addTip;
    this.addBtn.setAttribute('aria-label', addTip);
    // (an Indexed Color document's palette shows in its order, its places being what files keep)
    const ramps = settings.rampRows !== false && colors.length && !docPaletteDoc(this.app) ? currentRamps() : [];
    this.grid.classList.toggle('as-ramps', ramps.length > 0);
    const cells: HTMLElement[] = [];
    if (ramps.length) {
      // each ramp is a row, dark to light; colours in no ramp follow in palette order
      const place = new Map<string, number>();
      colors.forEach((c, i) => {
        if (!place.has(c.toLowerCase())) place.set(c.toLowerCase(), i);
      });
      ramps.forEach((r, ri) => {
        const row = r.colors.flatMap((c) => {
          const i = place.get(c);
          return i !== undefined && fits[i] ? [this.cell(colors[i], i, ri)] : [];
        });
        if (row.length) cells.push(h('div', { class: 'sw-ramp', dataset: { ramp: String(ri) } }, this.grip(r, ri), row));
      });
      const inRamp = new Set(ramps.flatMap((r) => r.colors));
      const loose = colors.flatMap((c, i) => (fits[i] && !inRamp.has(c.toLowerCase()) ? [this.cell(c, i, null)] : []));
      cells.push(
        h('div', { class: `sw-loose${loose.length ? '' : ' empty'}`, dataset: { tip: 'Colors in no ramp', tipSub: 'Drop a swatch here to take it out of its ramp' } }, loose),
        h('div', { class: 'sw-new', dataset: { tip: 'New ramp', tipSub: 'Drop a swatch here to start a ramp of its own' } }, 'Drop here for a new ramp'),
      );
    } else {
      // the cells keep their place in the palette (i), so replacing and deleting work while filtered
      colors.forEach((c, i) => fits[i] && cells.push(this.cell(c, i, null)));
    }
    if (!colors.length) {
      cells.push(h('div', { class: 'panel-empty small' }, this.editable ? 'No swatches yet. Click + to add the foreground color, or import a palette.' : 'Empty palette'));
    } else if (!n) {
      const text = q.startsWith('#') ? `No swatch has a hex code that starts with ${q}.` : `No swatch has “${q}” in its hex code.`;
      cells.push(h('div', { class: 'panel-empty small' }, text));
    }
    this.grid.replaceChildren(...cells);
    this.markCurrent();
  }

  /** A swatch: palette colour c at place i, in ramp `ramp` (null: shown outside the ramps). */
  private cell(c: string, i: number, ramp: number | null): HTMLElement {
    const rows = this.grid.classList.contains('as-ramps');
    const own = !!docPaletteDoc(this.app);
    const tipSub = `${own ? `Index ${i} · ` : ''}Click: foreground · Ctrl+click: background · Shift+click: select${rows ? ' · Drag: to another ramp or place' : own ? ' · Drag: to another place' : ''}`;
    const s = h('div', { class: 'swatch', dataset: { tip: c.toUpperCase(), tipSub, i: String(i) } });
    s.style.background = c;
    s.addEventListener('click', (e) => {
      // the click that ends a drag doesn't pick the colour
      if (this.dragged) return;
      if (e.shiftKey) {
        this.select(this.selected.has(i) ? [...this.selected].filter((k) => k !== i) : [...this.selected, i]);
        return;
      }
      const rgb = parseHex(c);
      if (!rgb) return;
      if (e.ctrlKey || e.metaKey) this.app.setBg(rgb);
      else this.app.setFg(rgb);
    });
    if (rows) s.addEventListener('pointerdown', (e) => this.swatchDown(e, c, s));
    if (own) s.addEventListener('pointerdown', (e) => reorderDrag(this.app, e, i, s, this.grid, { start: () => (this.dragged = true), end: () => (this.dragged = false) }));
    if (this.editable) s.addEventListener('dblclick', () => void editSwatchColor(this.app, i));
    s.addEventListener('contextmenu', (e) => {
      const rgb = parseHex(c)!;
      const items: MenuItem[] = [
        { label: 'Use as Foreground', action: () => this.app.setFg(rgb) },
        { label: 'Use as Background', action: () => this.app.setBg(rgb) },
        { label: 'Copy Hex Code', icon: 'copy', action: () => void copyHexCode(rgb) },
      ];
      if (ramp !== null) items.push({ sep: true }, { label: 'Take Out of Ramp', action: () => this.moveColor(c, { kind: 'loose' }) });
      if (this.editable) {
        items.push({ sep: true }, ...swatchEditItems(this.app, this, i, () => this.removeAt(i)));
      } else items.push({ sep: true }, { label: 'Add to My Swatches', icon: 'plus', action: () => this.addColor(rgb) });
      contextMenu(e, items);
    });
    return s;
  }

  /** The handle at the start of a ramp's row: its name, drag to move the row, right-click to rename or ungroup it. */
  private grip(r: Ramp, ri: number): HTMLElement {
    const g = h('div', { class: 'sw-grip', dataset: { tip: r.name, tipSub: `A ramp of ${r.colors.length} colors, dark to light · Drag: move the row · Right-click: rename` } });
    g.addEventListener('pointerdown', (e) => this.rowDown(e, ri));
    g.addEventListener('contextmenu', (e) =>
      contextMenu(e, [
        { label: 'Rename Ramp…', action: () => void this.renameRamp(ri) },
        { label: 'Ungroup Ramp', action: () => this.editRamps((rs) => rs.filter((_, k) => k !== ri)) },
      ]),
    );
    return g;
  }

  /** Changes the current palette's ramps (they then count as arranged by hand) and shows them. */
  private editRamps(fn: (ramps: Ramp[]) => Ramp[]) {
    const ramps = currentRamps().map((r) => ({ name: r.name, colors: [...r.colors] }));
    setRamps(settings.palette, fitRamps(fn(ramps), this.colors()));
    this.render();
    this.app.events.emit('settings', undefined);
  }

  private async renameRamp(ri: number) {
    const r = currentRamps()[ri];
    if (!r) return;
    const name = (await promptDialog('Rename Ramp', 'Name', r.name, 'Rename'))?.trim();
    if (name) this.editRamps((rs) => rs.map((x, k) => (k === ri ? { ...x, name } : x)));
  }

  /** True while a swatch or a row is dragged, and until the click that ends the drag has gone by. */
  private dragged = false;

  /** Dragging a swatch: onto a ramp's row (at a place in it), out of the ramps, or into a new ramp. */
  private swatchDown(e: PointerEvent, c: string, cell: HTMLElement) {
    if (e.button !== 0 || this.filter.value.trim()) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let ghost: HTMLElement | null = null;
    let target: SwatchDrop | null = null;
    drag(
      e,
      (ev) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          this.dragged = true;
          ghost = h('div', { class: 'sw-ghost' });
          ghost.style.background = c;
          document.body.append(ghost);
          cell.classList.add('lifted');
          this.grid.classList.add('dragging');
        }
        ghost.style.left = `${Math.round(ev.clientX - 8)}px`;
        ghost.style.top = `${Math.round(ev.clientY - 8)}px`;
        target = this.dropAt(ev.clientX, ev.clientY);
        this.showDrop(target);
      },
      () => {
        if (!ghost) return;
        ghost.remove();
        const t = target;
        // the click that ends the drag comes next, and the swatch it lands on must still be there
        setTimeout(() => {
          this.dragged = false;
          this.grid.classList.remove('dragging');
          if (t) this.moveColor(c, t);
          else this.render();
        });
      },
    );
  }

  /** Where a dragged swatch would land with the pointer at (x, y). */
  private dropAt(x: number, y: number): SwatchDrop | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!el || !this.grid.contains(el)) return null;
    if (el.closest('.sw-new')) return { kind: 'new' };
    if (el.closest('.sw-loose')) return { kind: 'loose' };
    const row = el.closest<HTMLElement>('.sw-ramp');
    if (!row) return null;
    const cells = [...row.querySelectorAll<HTMLElement>('.swatch')];
    // before the first swatch past the pointer on its line (rows wrap in a narrow panel)
    let at = cells.length;
    for (let k = 0; k < cells.length; k++) {
      const r = cells[k].getBoundingClientRect();
      if (y < r.top - 1 || (y <= r.bottom + 1 && x < r.left + r.width / 2)) {
        at = k;
        break;
      }
    }
    return { kind: 'ramp', ramp: Number(row.dataset.ramp), at };
  }

  private showDrop(t: SwatchDrop | null) {
    for (const el of this.grid.querySelectorAll('.drop-before, .drop-after, .drop-on')) el.classList.remove('drop-before', 'drop-after', 'drop-on');
    if (!t) return;
    if (t.kind !== 'ramp') {
      this.grid.querySelector(t.kind === 'new' ? '.sw-new' : '.sw-loose')?.classList.add('drop-on');
      return;
    }
    const cells = [...this.grid.querySelectorAll<HTMLElement>(`.sw-ramp[data-ramp="${t.ramp}"] .swatch`)];
    if (t.at < cells.length) cells[t.at].classList.add('drop-before');
    else cells[cells.length - 1]?.classList.add('drop-after');
  }

  /** Moves a colour into a ramp (at a place), out of the ramps, or into a ramp of its own. */
  private moveColor(c: string, t: SwatchDrop) {
    const hex = c.toLowerCase();
    this.editRamps((ramps) => {
      let from = -1;
      let fromAt = -1;
      ramps.forEach((r, ri) => {
        const k = r.colors.indexOf(hex);
        if (k >= 0) [from, fromAt] = [ri, k];
      });
      if (from >= 0) ramps[from].colors.splice(fromAt, 1);
      if (t.kind === 'ramp' && ramps[t.ramp]) ramps[t.ramp].colors.splice(from === t.ramp && fromAt < t.at ? t.at - 1 : t.at, 0, hex);
      else if (t.kind === 'new') ramps.push({ name: newRampName([hex], ramps), colors: [hex] });
      return ramps;
    });
  }

  /** Dragging a ramp's handle up or down moves its row. */
  private rowDown(e: PointerEvent, ri: number) {
    if (e.button !== 0 || this.filter.value.trim()) return;
    e.preventDefault();
    const sy = e.clientY;
    let moving = false;
    let to = ri;
    const rows = () => [...this.grid.querySelectorAll<HTMLElement>('.sw-ramp')];
    drag(
      e,
      (ev) => {
        if (!moving && Math.abs(ev.clientY - sy) < 4) return;
        moving = true;
        this.dragged = true;
        const list = rows();
        to = list.length;
        for (let k = 0; k < list.length; k++) {
          const r = list[k].getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) {
            to = k;
            break;
          }
        }
        list.forEach((r, k) => {
          r.classList.toggle('lifted', k === ri);
          r.classList.toggle('row-before', k === to);
          r.classList.toggle('row-after', to === list.length && k === list.length - 1);
        });
      },
      () => {
        if (!moving) return;
        setTimeout(() => {
          this.dragged = false;
          const final = to > ri ? to - 1 : to;
          if (final === ri) this.render();
          else
            this.editRamps((ramps) => {
              const [r] = ramps.splice(ri, 1);
              ramps.splice(final, 0, r);
              return ramps;
            });
        });
      },
    );
  }

  private markCurrent() {
    const fg = this.app.fg;
    // in Indexed Color the colours are always swatches, so the background colour's shows too
    const bg = docPaletteDoc(this.app) ? this.app.bg : null;
    for (const s of this.grid.querySelectorAll<HTMLElement>('.swatch')) {
      const c = parseHex(s.dataset.tip ?? '');
      s.classList.toggle('current', !!c && sameColor(c, fg));
      s.classList.toggle('current-bg', !!c && !!bg && sameColor(c, bg));
      s.classList.toggle('selected', this.selected.has(Number(s.dataset.i)));
    }
  }

  /** Selects swatches by place (Shift+click, Select Used / Unused Colors). */
  select(places: Iterable<number>) {
    this.selected = new Set(places);
    this.markCurrent();
  }

  copyToMySwatches() {
    this.setCustom(this.colors(), 'Copied to My Swatches');
  }

  /** Another palette picked while an Indexed Color document's own shows: it may become the document's. */
  private async loadIntoDoc(v: string) {
    const colors = v === 'custom' ? settings.swatches : paletteById(v)?.colors;
    if (colors?.length) await loadDocPalette(this.app, colors, v === 'custom' ? 'My Swatches' : paletteById(v)?.name ?? 'the palette');
    else toast('That palette has no colors yet.');
    this.render();
  }

  private ensureCustom() {
    if (settings.palette !== 'custom') {
      settings.palette = 'custom';
      saveSettings();
    }
  }

  private addColor(c: RGB) {
    if (docPaletteDoc(this.app)) return addDocSwatch(this.app, c);
    const hex = toHex(c);
    this.ensureCustom();
    if (!settings.swatches.includes(hex)) settings.swatches = [...settings.swatches, hex];
    saveSettings();
    this.render();
  }

  private removeAt(i: number) {
    if (docPaletteDoc(this.app)) return void deleteDocSwatches(this.app, [i]);
    const old = settings.swatches[i];
    settings.swatches = settings.swatches.filter((_, k) => k !== i);
    if (old) swatchRemoved(old);
    saveSettings();
    this.render();
  }

  private setCustom(colors: string[], note: string) {
    settings.swatches = [...new Set(colors.map((c) => c.toLowerCase()))];
    settings.palette = 'custom';
    swatchesReplaced();
    saveSettings();
    this.render();
    toast(note, 'ok');
  }

  private menu(): MenuItem[] {
    const doc = this.app.doc;
    if (docPaletteDoc(this.app)) return docPaletteMenu(this.app, this);
    return [
      { label: 'Get Palette from Lospec…', icon: 'palette', action: () => void lospecDialog() },
      { label: 'Color Ramp…', icon: 'color', action: () => void colorRampDialog() },
      { sep: true },
      { label: 'Import Palette…', icon: 'open', action: () => void this.importPalette() },
      { label: 'Paste Hex Code as New Swatch', icon: 'paste', action: () => void pasteHexSwatches() },
      { label: 'Export Palette (.gpl)…', icon: 'save', disabled: !this.colors().length, action: () => void this.exportPalette('gpl') },
      { label: 'Export Palette (.hex)…', disabled: !this.colors().length, action: () => void this.exportPalette('hex') },
      { sep: true },
      {
        label: 'Colors from Image',
        icon: 'image',
        disabled: !doc,
        submenu: [
          { label: 'All Colors (up to 256)', action: () => this.fromImage(0) },
          { label: 'Best 8', action: () => this.fromImage(8) },
          { label: 'Best 16', action: () => this.fromImage(16) },
          { label: 'Best 32', action: () => this.fromImage(32) },
          { label: 'Best 64', action: () => this.fromImage(64) },
        ],
      },
      { label: 'Copy Palette to My Swatches', disabled: this.editable, action: () => this.setCustom(this.colors(), 'Copied to My Swatches') },
      ...(doc?.palette?.length
        ? [{ label: `Use This File's Palette (${doc.palette.length})`, icon: 'palette', action: () => this.setCustom(doc.palette!, `My Swatches now hold the palette of ${doc.name}`) }]
        : []),
      { sep: true },
      { label: 'Sort by Hue', disabled: !this.editable, action: () => this.sort('hue') },
      { label: 'Sort by Brightness', disabled: !this.editable, action: () => this.sort('value') },
      { label: 'Clear My Swatches', icon: 'trash', disabled: !this.editable || !settings.swatches.length, action: () => this.setCustom([], 'Swatches cleared') },
      { sep: true },
      { label: 'Show Ramps as Rows', checked: settings.rampRows !== false, action: () => this.toggleRows() },
      { label: 'Find Ramps Again', disabled: !rampsArranged(), action: () => this.findRampsAgain() },
      ...paletteMenuExtras(this.app, this, this.editable),
    ];
  }

  private toggleRows() {
    settings.rampRows = settings.rampRows === false;
    saveSettings();
    this.render();
  }

  /** Forgets how this palette's ramps were arranged and finds them in its colors again. */
  private findRampsAgain() {
    resetRamps(settings.palette);
    this.render();
    this.app.events.emit('settings', undefined);
    const n = currentRamps().length;
    toast(`Found ${n} ${n === 1 ? 'ramp' : 'ramps'} in the palette`, 'ok');
  }

  private sort(by: 'hue' | 'value') {
    const key = (c: string) => {
      const v = rgbToHsv(parseHex(c) ?? { r: 0, g: 0, b: 0 });
      return by === 'hue' ? (v.s < 0.08 ? -1 + v.v : v.h + v.v / 10) : v.v;
    };
    settings.swatches = [...settings.swatches].sort((a, b) => key(a) - key(b));
    saveSettings();
    this.render();
  }

  private fromImage(n: number) {
    const doc = this.app.doc;
    if (!doc) return;
    const c = flattenToCanvas(doc);
    const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    let colors: string[];
    if (n === 0) {
      colors = extractColors(img, 256);
      if (colors.length >= 256) toast('The image has more than 256 colors. Using the 256 most common ones.');
    } else colors = medianCut(img, n).map(toHex);
    this.setCustom(colors, `${colors.length} colors added to My Swatches`);
  }

  private async importPalette() {
    const files = await platform.openFiles({ filters: PALETTE_FILTERS, title: 'Import Palette' });
    const f = files[0];
    if (!f) return;
    try {
      const p = parsePaletteFile(new TextDecoder().decode(f.data));
      if (!p.colors.length) throw new Error('no colors found');
      this.setCustom(p.colors, `Imported ${p.colors.length} colors from ${f.name}`);
    } catch (err) {
      toast(`Could not read ${f.name}: ${(err as Error).message}`, 'error');
    }
  }

  async exportPalette(kind: 'gpl' | 'hex') {
    const colors = this.colors();
    const own = docPaletteDoc(this.app);
    const name = own ? `${own.name.replace(/\.[^.]+$/, '')} palette` : settings.palette === 'custom' ? 'My Swatches' : paletteById(settings.palette)?.name ?? 'Palette';
    const text = kind === 'gpl' ? toGPL(name, colors) : toHexList(colors);
    const t = await platform.pickSavePath({ name: `${name}.${kind}`, filters: [{ name: kind === 'gpl' ? 'GIMP palette' : 'Hex list', extensions: [kind] }], title: 'Export Palette' });
    if (!t) return;
    await platform.writeTo(t, new TextEncoder().encode(text));
    toast(`Exported ${t.name}`, 'ok');
  }
}
