// Color panel (HSV picker for the foreground/background colour) and Swatches panel (palettes).
import type { App } from '../../app/app';
import { chipMenu, copyHexCode, pasteHexSwatches } from '../../app/colorcodes';
import { swatchChanged, swatchesReplaced, swatchRemoved } from '../../app/ramps';
import { currentSwatches, saveSettings, settings } from '../../app/settings';
import { flattenToCanvas } from '../../core/doc';
import { parseHex, rgbToHsv, sameColor, toHex, type RGB } from '../../core/color';
import { hexMatches } from '../../core/hexcode';
import { extractColors, medianCut, paletteById, parsePaletteFile, PRESET_GROUP_STARTS, PRESET_PALETTES, toGPL, toHexList } from '../../core/palette';
import { platform } from '../../platform';
import { ColorPicker } from '../colorpicker';
import type { PanelContent } from '../dock';
import { h } from '../dom';
import { toast } from '../feedback';
import { contextMenu, openMenu, type MenuItem } from '../menu';
import { Dropdown, iconButton } from '../widgets';
import { colorRampDialog, lospecDialog } from '../dialogs/palettes';
import '../../styles/colorcodes.css';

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
    }, { fluid: true, height: 118 });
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

export class SwatchesPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private grid: HTMLDivElement;
  private picker: Dropdown<string>;
  private info: HTMLDivElement;
  /** Shows only the swatches whose hex code fits (see hexMatches). */
  private filter: HTMLInputElement;

  constructor(private app: App) {
    this.picker = new Dropdown<string>(this.choices(), settings.palette, (v) => {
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
    const add = iconButton('plus', 'Add the foreground color to My Swatches', () => this.addColor(this.app.fg));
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
    this.el = h('div', { class: 'swatches-panel panel-pad' }, h('div', { class: 'sw-head' }, this.picker.el, this.info, add, more), this.filter, this.grid);
    app.events.on('colors', () => this.markCurrent());
    // palettes loaded elsewhere (Lospec, ramps, templates) show at once
    let shown = '';
    app.events.on('settings', () => {
      const now = `${settings.palette}|${settings.palette === 'custom' ? settings.swatches.join() : ''}`;
      if (now !== shown) this.render();
      shown = now;
    });
    this.render();
  }

  private choices() {
    return [
      { value: 'custom', label: 'My Swatches' },
      ...PRESET_PALETTES.map((p) => ({ value: p.id, label: p.name, sep: PRESET_GROUP_STARTS.has(p.id) })),
    ];
  }

  private colors(): string[] {
    return currentSwatches();
  }

  private get editable() {
    return settings.palette === 'custom';
  }

  render() {
    this.picker.set(settings.palette);
    const colors = this.colors();
    const q = this.filter.value.trim();
    const fits = colors.map((c) => !q || hexMatches(c, q));
    const n = fits.filter(Boolean).length;
    this.info.textContent = q ? `${n}/${colors.length}` : `${colors.length}`;
    this.info.dataset.tip = q ? `${n} of ${colors.length} colors` : `${colors.length} colors`;
    // the cells keep their place in the palette (i), so replacing and deleting work while filtered
    const cells: HTMLElement[] = colors.flatMap((c, i) => {
      if (!fits[i]) return [];
      const s = h('div', { class: 'swatch', dataset: { tip: c.toUpperCase(), tipSub: 'Click: foreground · Ctrl+click: background', i: String(i) } });
      s.style.background = c;
      s.addEventListener('click', (e) => {
        const rgb = parseHex(c);
        if (!rgb) return;
        if (e.ctrlKey || e.metaKey) this.app.setBg(rgb);
        else this.app.setFg(rgb);
      });
      s.addEventListener('contextmenu', (e) => {
        const rgb = parseHex(c)!;
        const items: MenuItem[] = [
          { label: 'Use as Foreground', action: () => this.app.setFg(rgb) },
          { label: 'Use as Background', action: () => this.app.setBg(rgb) },
          { label: 'Copy Hex Code', icon: 'copy', action: () => void copyHexCode(rgb) },
        ];
        if (this.editable) {
          items.push(
            { sep: true },
            { label: 'Replace with Foreground', action: () => this.replaceAt(i, this.app.fg) },
            { label: 'Delete Swatch', icon: 'trash', action: () => this.removeAt(i) },
          );
        } else items.push({ sep: true }, { label: 'Add to My Swatches', icon: 'plus', action: () => this.addColor(rgb) });
        contextMenu(e, items);
      });
      return s;
    });
    if (!colors.length) {
      cells.push(h('div', { class: 'panel-empty small' }, this.editable ? 'No swatches yet. Click + to add the foreground color, or import a palette.' : 'Empty palette'));
    } else if (!n) {
      const text = q.startsWith('#') ? `No swatch has a hex code that starts with ${q}.` : `No swatch has “${q}” in its hex code.`;
      cells.push(h('div', { class: 'panel-empty small' }, text));
    }
    this.grid.replaceChildren(...cells);
    this.markCurrent();
  }

  private markCurrent() {
    const fg = this.app.fg;
    for (const s of this.grid.querySelectorAll<HTMLElement>('.swatch')) {
      const c = parseHex(s.dataset.tip ?? '');
      s.classList.toggle('current', !!c && sameColor(c, fg));
    }
  }

  private ensureCustom() {
    if (settings.palette !== 'custom') {
      settings.palette = 'custom';
      saveSettings();
    }
  }

  private addColor(c: RGB) {
    const hex = toHex(c);
    this.ensureCustom();
    if (!settings.swatches.includes(hex)) settings.swatches = [...settings.swatches, hex];
    saveSettings();
    this.render();
  }

  private replaceAt(i: number, c: RGB) {
    const list = [...settings.swatches];
    const old = list[i];
    list[i] = toHex(c);
    settings.swatches = list;
    if (old) swatchChanged(old, list[i]);
    saveSettings();
    this.render();
  }

  private removeAt(i: number) {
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
    ];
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

  private async exportPalette(kind: 'gpl' | 'hex') {
    const colors = this.colors();
    const name = settings.palette === 'custom' ? 'My Swatches' : paletteById(settings.palette)?.name ?? 'Palette';
    const text = kind === 'gpl' ? toGPL(name, colors) : toHexList(colors);
    const t = await platform.pickSavePath({ name: `${name}.${kind}`, filters: [{ name: kind === 'gpl' ? 'GIMP palette' : 'Hex list', extensions: [kind] }], title: 'Export Palette' });
    if (!t) return;
    await platform.writeTo(t, new TextEncoder().encode(text));
    toast(`Exported ${t.name}`, 'ok');
  }
}
