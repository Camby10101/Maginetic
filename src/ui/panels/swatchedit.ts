// The Swatches panel's live palette and Indexed Color parts: the Live Palette toggle, the menus of an Indexed Color
// document's own palette, dragging its swatches to new places, and selecting swatches by whether the document uses
// them (Select Used Colors / Select Unused Colors, as in Aseprite's palette menu).
import type { App } from '../../app/app';
import {
  addDocSwatch,
  deleteDocSwatches,
  docPaletteDoc,
  editSwatchColor,
  loadDocPalette,
  mergeDocDuplicates,
  moveDocSwatch,
  removeUnusedColors,
  setSwatchColor,
  sortDocPalette,
  usedSwatches,
} from '../../app/livepalette';
import { saveSettings, settings } from '../../app/settings';
import { parseHex, rgbToHsv } from '../../core/color';
import { duplicateGroups } from '../../core/indexed';
import { parsePaletteFile } from '../../core/palette';
import { platform } from '../../platform';
import { drag, h } from '../dom';
import { toast } from '../feedback';
import type { MenuItem } from '../menu';
import { toggleButton } from '../widgets';
import '../../styles/livepalette.css';

/** The Live Palette toggle of the panel's head. sync() shows it on, and fixed, for an Indexed Color document. */
export function liveToggle(app: App) {
  const t = toggleButton('live-palette', settings.livePalette, (v) => {
    settings.livePalette = v;
    saveSettings();
    toast(v ? 'Live Palette on: changing a swatch’s color recolors its pixels in the document' : 'Live Palette off', 'info', 2200);
  }, 'Live Palette');
  t.el.setAttribute('aria-label', 'Live Palette');
  const sync = () => {
    const own = !!docPaletteDoc(app);
    t.set(own || settings.livePalette);
    t.el.disabled = own;
    t.el.dataset.tipSub = own
      ? 'Always on in Indexed Color: each color of the palette stands for its pixels, so editing it recolors them'
      : 'On: changing a swatch of My Swatches to another color recolors the document’s pixels of the old color, on every layer, frame and tile, and one undo puts both back. Masks and reference layers are left alone.';
  };
  sync();
  return { el: t.el, sync };
}

/** What a sort orders colours by: hue (greys first) or brightness. */
export function sortKey(by: 'hue' | 'value') {
  return (c: string) => {
    const v = rgbToHsv(parseHex(c) ?? { r: 0, g: 0, b: 0 });
    return by === 'hue' ? (v.s < 0.08 ? -1 + v.v : v.h + v.v / 10) : v.v;
  };
}

/** The parts of the Swatches panel the menus need. */
export interface SwatchesHost {
  colors(): string[];
  selected: Set<number>;
  select(places: Iterable<number>): void;
  exportPalette(kind: 'gpl' | 'hex'): void;
  copyToMySwatches(): void;
}

/** Select Used Colors, Select Unused Colors and Deselect Colors. */
function selectionItems(app: App, host: SwatchesHost): MenuItem[] {
  const pick = (used: boolean) => {
    const u = usedSwatches(app);
    const places = host.colors().flatMap((_, i) => (u.has(i) === used ? [i] : []));
    host.select(places);
    toast(`${places.length} ${used ? 'used' : 'unused'} ${places.length === 1 ? 'color' : 'colors'} selected`, 'info', 2000);
  };
  return [
    { label: 'Select Used Colors', disabled: !app.doc || !host.colors().length, action: () => pick(true) },
    { label: 'Select Unused Colors', disabled: !app.doc || !host.colors().length, action: () => pick(false) },
    { label: 'Deselect Colors', disabled: !host.selected.size, action: () => host.select([]) },
  ];
}

/** Items added to the menu of My Swatches and the preset palettes. */
export function paletteMenuExtras(app: App, host: SwatchesHost, editable: boolean): MenuItem[] {
  return [
    { sep: true },
    ...selectionItems(app, host),
    { label: 'Remove Unused Colors', icon: 'trash', disabled: !app.doc || !editable || !host.colors().length, action: () => removeUnusedColors(app) },
  ];
}

/** The menu of an Indexed Color document's own palette. */
export function docPaletteMenu(app: App, host: SwatchesHost): MenuItem[] {
  const doc = docPaletteDoc(app);
  const n = host.selected.size;
  return [
    { label: 'Load Palette…', icon: 'open', action: () => void importIntoDoc(app) },
    { label: 'Export Palette (.gpl)…', icon: 'save', action: () => host.exportPalette('gpl') },
    { label: 'Export Palette (.hex)…', action: () => host.exportPalette('hex') },
    { label: 'Copy Palette to My Swatches', action: () => host.copyToMySwatches() },
    { sep: true },
    ...selectionItems(app, host),
    { label: n > 1 ? `Delete ${n} Selected Swatches` : 'Delete Selected Swatch', icon: 'trash', disabled: !n, action: () => void deleteDocSwatches(app, host.selected) },
    { label: 'Remove Unused Colors', icon: 'trash', action: () => removeUnusedColors(app) },
    { label: 'Merge Duplicate Colors', disabled: !doc || !duplicateGroups(doc.palette).length, action: () => mergeDocDuplicates(app) },
    { sep: true },
    { label: 'Sort by Hue', action: () => sortDocPalette(app, sortKey('hue')) },
    { label: 'Sort by Brightness', action: () => sortDocPalette(app, sortKey('value')) },
  ];
}

/** Load Palette… of an Indexed Color document: a palette file for the document (see loadDocPalette). */
async function importIntoDoc(app: App) {
  const files = await platform.openFiles({ filters: [{ name: 'Palettes', extensions: ['gpl', 'hex', 'txt', 'pal'] }], title: 'Load Palette' });
  const f = files[0];
  if (!f) return;
  try {
    const p = parsePaletteFile(new TextDecoder().decode(f.data));
    if (!p.colors.length) throw new Error('no colors found');
    await loadDocPalette(app, p.colors, f.name);
  } catch (err) {
    toast(`Could not read ${f.name}: ${(err as Error).message}`, 'error');
  }
}

/** The context menu items that change swatch i of an editable palette (My Swatches, or an Indexed Color document's). */
export function swatchEditItems(app: App, host: SwatchesHost, i: number, remove: () => void): MenuItem[] {
  const own = !!docPaletteDoc(app);
  const many = own && host.selected.size > 1 && host.selected.has(i);
  return [
    { label: 'Edit Color…', icon: 'color', action: () => void editSwatchColor(app, i) },
    { label: 'Replace with Foreground', action: () => setSwatchColor(app, i, app.fg) },
    { label: many ? `Delete ${host.selected.size} Swatches` : 'Delete Swatch', icon: 'trash', action: () => (many ? void deleteDocSwatches(app, host.selected) : remove()) },
  ];
}

/** Adds the foreground colour to an Indexed Color document's palette. */
export const addToDocPalette = (app: App) => addDocSwatch(app, app.fg);

/**
 * Dragging a swatch of an Indexed Color document's palette to another place. `start` runs as the drag begins and `end`
 * once the click that ends it has gone by (so that click doesn't pick the colour).
 */
export function reorderDrag(app: App, e: PointerEvent, i: number, cell: HTMLElement, grid: HTMLElement, hooks: { start(): void; end(): void }) {
  if (e.button !== 0 || e.shiftKey) return;
  const sx = e.clientX;
  const sy = e.clientY;
  let ghost: HTMLElement | null = null;
  let to = -1;
  const cells = () => [...grid.querySelectorAll<HTMLElement>('.swatch')];
  const clear = () => {
    for (const el of grid.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
  };
  drag(
    e,
    (ev) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        hooks.start();
        ghost = h('div', { class: 'sw-ghost' });
        ghost.style.background = cell.style.background;
        document.body.append(ghost);
        cell.classList.add('lifted');
        grid.classList.add('dragging');
      }
      ghost.style.left = `${Math.round(ev.clientX - 8)}px`;
      ghost.style.top = `${Math.round(ev.clientY - 8)}px`;
      clear();
      to = -1;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('.swatch');
      if (!el || !grid.contains(el)) return;
      const r = el.getBoundingClientRect();
      const at = Number(el.dataset.i);
      const after = ev.clientX >= r.left + r.width / 2;
      el.classList.add(after ? 'drop-after' : 'drop-before');
      // the place it lands in once taken out of its own
      const slot = at + (after ? 1 : 0);
      to = slot > i ? slot - 1 : slot;
    },
    () => {
      if (!ghost) return;
      ghost.remove();
      clear();
      for (const c of cells()) c.classList.remove('lifted');
      grid.classList.remove('dragging');
      const target = to;
      setTimeout(() => {
        hooks.end();
        if (target >= 0 && target !== i) moveDocSwatch(app, i, target);
      });
    },
  );
}
