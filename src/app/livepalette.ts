// The live palette: changing a swatch's colour recolours the document's pixels of the old colour, on every layer,
// frame and tile, shown on the canvas while the colour is picked and committed as one undo step that also puts the
// swatch back. An Indexed Color document's own palette is always live, as in Aseprite, where a palette entry stands
// for its pixels; for My Swatches it is the Swatches panel's Live Palette toggle. The palette edits of an Indexed
// Color document (adding, moving, deleting, merging, removing unused colours) live here too.
import { createCanvas } from '../core/canvas';
import { packRGB, parseHex, toHex, type RGB } from '../core/color';
import type { Doc } from '../core/doc';
import { colorLayers, convertToIndexed, documentColors, recolorDocument, setDocPalette } from '../core/docpalette';
import {
  changeColorEverywhere,
  editMap,
  grayColor,
  keepPlaces,
  MAX_INDEXED,
  mergeDuplicates,
  moveSwatch,
  normalPalette,
  PaletteIndex,
  paletteSet,
  placeAfter,
  samePalette,
  usedPlaces,
  type PaletteEdit,
} from '../core/indexed';
import type { RasterLayer } from '../core/layer';
import type { Dither } from '../core/palette';
import type { Ramp } from '../core/ramp';
import { pickColor } from '../ui/colorpicker';
import { Dialog, row } from '../ui/dialog';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import { Dropdown } from '../ui/widgets';
import type { App } from './app';
import type { Command } from './commands';
import { fitRamps, replaceSwatch } from './ramps';
import { currentSwatches, saveSettings, settings } from './settings';

/** The active document when the Swatches panel shows its own palette (Indexed Color). */
export function docPaletteDoc(a: App): (Doc & { palette: string[] }) | null {
  const d = a.doc;
  return d?.colorMode === 'indexed' && d.palette?.length ? (d as Doc & { palette: string[] }) : null;
}

/** Whether changing a swatch's colour recolours the active document. */
export const paletteIsLive = (a: App) => !!a.doc && (!!docPaletteDoc(a) || settings.livePalette);

/** Turns Live Palette on or off (the Swatches panel's toggle, and Live Palette in the Command Palette). */
export function setLivePalette(a: App, on: boolean) {
  settings.livePalette = on;
  saveSettings();
  a.events.emit('settings', undefined);
  toast(on ? 'Live Palette on: changing a swatch’s color recolors its pixels in the document' : 'Live Palette off', 'info', 2200);
}

/** The Command Palette's way to the Swatches panel's Live Palette toggle and Remove Unused Colors. */
export function livePaletteCommands(a: App): Command[] {
  return [
    {
      id: 'palette.live',
      label: 'Live Palette',
      icon: 'live-palette',
      // (an Indexed Color document's own palette is always live)
      enabled: () => !docPaletteDoc(a),
      checked: () => settings.livePalette || !!docPaletteDoc(a),
      run: () => setLivePalette(a, !settings.livePalette),
    },
    { id: 'palette.removeUnused', label: 'Remove Unused Colors', icon: 'trash', enabled: () => !!a.doc, run: () => removeUnusedColors(a) },
  ];
}

// ---------- the preview ----------

/**
 * Shows a colour's pixels in another colour on the current frame while it is being picked, by putting recoloured
 * copies in place of the layers' canvases. Nothing is recorded: end() puts the canvases back.
 */
class RecolorPreview {
  private cels: { l: RasterLayer; canvas: HTMLCanvasElement; img: ImageData; hits: number[] }[] = [];
  private gray: boolean;

  constructor(private doc: Doc, from: number) {
    this.gray = doc.colorMode === 'grayscale';
    for (const l of colorLayers(doc)) {
      const c = l.canvas;
      const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
      const d = img.data;
      const hits: number[] = [];
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] && ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) === from) hits.push(i);
      if (hits.length) this.cels.push({ l, canvas: c, img, hits });
    }
  }

  show(to: number) {
    if (this.gray) to = grayColor(to);
    for (const e of this.cels) {
      const k = createCanvas(e.canvas.width, e.canvas.height);
      const img = new ImageData(new Uint8ClampedArray(e.img.data), e.img.width, e.img.height);
      for (const i of e.hits) {
        img.data[i] = to >> 16;
        img.data[i + 1] = (to >> 8) & 255;
        img.data[i + 2] = to & 255;
      }
      k.ctx.putImageData(img, 0, 0);
      e.l.setCanvas(k.canvas, e.l.x, e.l.y, e.l.mask);
    }
    if (this.cels.length) this.doc.markPixels(null);
  }

  end() {
    for (const e of this.cels) if (e.l.canvas !== e.canvas) e.l.setCanvas(e.canvas, e.l.x, e.l.y, e.l.mask);
    if (this.cels.length) this.doc.markPixels(null);
  }
}

// ---------- My Swatches, kept with the document's history ----------

interface SwatchState {
  swatches: string[];
  ramps: Ramp[] | undefined;
}

const swatchState = (): SwatchState => ({ swatches: [...settings.swatches], ramps: settings.ramps?.custom });

function putSwatches(a: App, s: SwatchState) {
  settings.swatches = [...s.swatches];
  const ramps = { ...(settings.ramps ?? {}) };
  if (s.ramps) ramps.custom = s.ramps;
  else delete ramps.custom;
  settings.ramps = ramps;
  saveSettings();
  a.events.emit('settings', undefined);
}

/** Makes a change to My Swatches part of the document's last step, so undo and redo take it back and forth too. */
function rideSwatches(a: App, doc: Doc, before: SwatchState, after: SwatchState) {
  const e = doc.history.entries[doc.history.index - 1];
  if (e) (e.riders ??= []).push({ undo: () => putSwatches(a, before), redo: () => putSwatches(a, after), bytes: 0 });
}

/** Puts a colour in place i of My Swatches; with Live Palette on, the document's pixels of the old colour follow. */
function changeMySwatch(a: App, i: number, hex: string, label: string) {
  const old = parseHex(settings.swatches[i] ?? '');
  const to = parseHex(hex);
  if (!old || !to) return;
  const doc = a.doc;
  const before = swatchState();
  replaceSwatch(i, hex);
  // with the pixels following, other swatches of the old colour stand for the same pixels, so they change too
  const from = packRGB(old);
  const live = !!doc && settings.livePalette && from !== packRGB(to);
  const isOld = (s: string) => {
    const c = parseHex(s);
    return !!c && packRGB(c) === from;
  };
  const copies = live ? settings.swatches.filter(isOld).length : 0;
  if (copies) settings.swatches = settings.swatches.map((s) => (isOld(s) ? toHex(to) : s));
  saveSettings();
  if (doc && settings.livePalette) {
    recolorDocument(doc, live ? new Map([[from, packRGB(to)]]) : new Map(), label, { icon: 'swatches' });
    rideSwatches(a, doc, before, swatchState());
  }
  a.events.emit('settings', undefined);
  if (copies) toast(`${copies + 1} swatches had this color and stand for the same pixels, so all of them changed.`, 'info', 5000);
}

// ---------- an Indexed Color document's palette ----------

/** Changes the colour at place i of the document's palette, and every place sharing the colour, with their pixels. */
function changeDocSwatch(doc: Doc & { palette: string[] }, i: number, hex: string, label: string) {
  const pal = doc.palette;
  const old = pal[i];
  if (old === undefined) return;
  const { palette, count } = changeColorEverywhere(pal, old, hex);
  if (samePalette(pal, palette)) return;
  recolorDocument(doc, editMap(pal, palette), label, { palette, icon: 'swatches' });
  if (count > 1) toast(`${count} swatches had this color and stand for the same pixels, so all of them changed.`, 'info', 5000);
}

/** Changes the colour of swatch i of the palette shown: an Indexed Color document's own, or My Swatches. */
export function setSwatchColor(a: App, i: number, c: RGB, label = 'Replace Swatch') {
  const doc = docPaletteDoc(a);
  if (doc) changeDocSwatch(doc, i, toHex(c), label);
  else changeMySwatch(a, i, toHex(c), label);
}

/** Swatch › Edit Color…: the colour picker, with the canvas showing the change while the palette is live. */
export async function editSwatchColor(a: App, i: number) {
  const doc = a.doc;
  const old = parseHex(currentSwatches()[i] ?? '');
  if (!old) return;
  a.finishTool();
  const preview = doc && paletteIsLive(a) ? new RecolorPreview(doc, packRGB(old)) : null;
  let picked: RGB | null;
  try {
    picked = await pickColor(old, 'Edit Swatch Color', (c) => preview?.show(packRGB(c)));
  } finally {
    preview?.end();
  }
  if (!picked || a.doc !== doc) return;
  setSwatchColor(a, i, picked, 'Edit Swatch Color');
}

/** Adds a colour to the document's palette (it holds at most 256). */
export function addDocSwatch(a: App, c: RGB) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  if (doc.palette.length >= MAX_INDEXED) {
    toast(`An Indexed Color palette holds at most ${MAX_INDEXED} colors.`);
    return;
  }
  setDocPalette(doc, [...doc.palette, toHex(c)], 'Add Swatch', doc.transparentIndex, 'swatches');
}

/**
 * The Swatches panel's + for an Indexed Color document: picks a colour to add to its palette, starting from the
 * foreground colour (which is always one of the palette's already).
 */
export async function pickDocSwatch(a: App) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  if (doc.palette.length >= MAX_INDEXED) {
    toast(`An Indexed Color palette holds at most ${MAX_INDEXED} colors.`);
    return;
  }
  const c = await pickColor(a.fg, 'Add Swatch');
  if (c && a.doc === doc) addDocSwatch(a, c);
}

/** Moves swatch `from` of the document's palette to place `to`. The picture stays as it is. */
export function moveDocSwatch(a: App, from: number, to: number) {
  const doc = docPaletteDoc(a);
  if (!doc || from === to) return;
  const edit = moveSwatch(doc.palette, from, to);
  setDocPalette(doc, edit.palette, 'Move Swatch', placeAfter(doc.transparentIndex, edit), 'swatches');
}

/** Sorts the document's palette (by hue or brightness): the colours change places, the picture stays as it is. */
export function sortDocPalette(a: App, key: (c: string) => number) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  const order = [...doc.palette.keys()].sort((x, y) => key(doc.palette[x]) - key(doc.palette[y]) || x - y);
  const places = new Array<number>(order.length);
  order.forEach((old, k) => (places[old] = k));
  const edit: PaletteEdit = { palette: order.map((k) => doc.palette[k]), places };
  setDocPalette(doc, edit.palette, 'Sort Palette', placeAfter(doc.transparentIndex, edit), 'swatches');
}

/** Merge Duplicate Colors: each colour keeps its first place. The picture stays as it is. */
export function mergeDocDuplicates(a: App) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  const edit = mergeDuplicates(doc.palette);
  const n = doc.palette.length - edit.palette.length;
  if (!n) {
    toast('Every color of the palette is there once already.');
    return;
  }
  setDocPalette(doc, edit.palette, 'Merge Duplicate Colors', placeAfter(doc.transparentIndex, edit), 'swatches');
  toast(`Merged ${n} duplicate ${n === 1 ? 'color' : 'colors'}.`, 'ok');
}

/** Asks what the pixels of colours leaving the palette turn into. null: cancelled. */
async function askRemap(n: number, colors: number, fg: number | null): Promise<'nearest' | 'clear' | number | null> {
  let how = 'nearest' as 'nearest' | 'clear' | 'fg';
  const dlg = new Dialog<boolean>(colors === 1 ? 'Delete Swatch' : 'Delete Swatches', { icon: 'trash', width: 380 });
  const pick = new Dropdown<typeof how>(
    [
      { value: 'nearest', label: 'The nearest color left' },
      ...(fg !== null ? [{ value: 'fg' as const, label: 'The foreground color' }] : []),
      { value: 'clear', label: 'Transparent' },
    ],
    how,
    (v) => (how = v),
    210,
  );
  dlg.add(
    h('div', { class: 'message' }, `${n} ${n === 1 ? 'pixel has' : 'pixels have'} ${colors === 1 ? 'this color' : 'these colors'}, on every layer and frame.`),
    row('Turn them into', pick.el),
  );
  dlg.button('Cancel', false);
  dlg.button('Delete', true, { primary: true });
  if (!(await dlg.open())) return null;
  return how === 'fg' ? fg! : how;
}

/**
 * Takes places out of the document's palette. When pixels have colours that leave the palette altogether, asks what
 * they turn into: the nearest colour left, the foreground colour or transparent.
 */
export async function deleteDocSwatches(a: App, places: Iterable<number>) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  const pal = doc.palette;
  const drop = new Set([...places].filter((p) => p >= 0 && p < pal.length));
  if (!drop.size) return;
  if (drop.size >= pal.length) {
    toast('An Indexed Color palette needs at least one color.');
    return;
  }
  a.finishTool();
  const edit = keepPlaces(pal, new Set([...pal.keys()].filter((p) => !drop.has(p))));
  const kept = paletteSet(edit.palette);
  const counts = documentColors(doc);
  const gone = new Set<number>();
  let n = 0;
  for (const p of drop) {
    const k = packRGB(parseHex(pal[p]) ?? { r: 0, g: 0, b: 0 });
    if (kept.has(k) || gone.has(k) || !counts.has(k)) continue;
    gone.add(k);
    n += counts.get(k)!;
  }
  let how: 'nearest' | 'clear' | number = 'nearest';
  if (gone.size) {
    const fg = packRGB(a.fg);
    const r = await askRemap(n, gone.size, kept.has(fg) ? fg : null);
    if (r === null || a.doc !== doc || doc.palette !== pal) return;
    how = r;
  }
  const rest = PaletteIndex.of(edit.palette);
  const map = new Map<number, number>();
  for (const k of gone) map.set(k, how === 'nearest' ? rest.nearest(k) : how === 'clear' ? -1 : how);
  recolorDocument(doc, map, drop.size === 1 ? 'Delete Swatch' : 'Delete Swatches', { palette: edit.palette, transparentIndex: placeAfter(doc.transparentIndex, edit), icon: 'trash' });
}

/**
 * Uses another palette for the document (picked in the Swatches panel while it is in Indexed Color). As in Aseprite,
 * where pixels hold places, by default each pixel keeps its place and takes the new palette's colour there; or the
 * pixels keep their colours as near as the new palette allows (dithered or not).
 */
export async function loadDocPalette(a: App, colors: string[], name: string) {
  const doc = docPaletteDoc(a);
  if (!doc) return;
  const pal = normalPalette(colors).slice(0, MAX_INDEXED);
  if (!pal.length) return;
  let keep = 'places' as 'colors' | 'places';
  let dither: Dither = 'none';
  const dlg = new Dialog<boolean>('Load Palette', { icon: 'palette', width: 440 });
  const ditherRow = h('div');
  const showDither = () => {
    const pick = new Dropdown<Dither>(
      [
        { value: 'none', label: 'None' },
        { value: 'ordered', label: 'Ordered (Bayer)' },
        { value: 'floyd', label: 'Error Diffusion (Floyd–Steinberg)' },
      ],
      dither,
      (v) => (dither = v),
      250,
    );
    ditherRow.replaceChildren(...(keep === 'colors' ? [row('Dither', pick.el)] : []));
  };
  const how = new Dropdown<typeof keep>(
    [
      { value: 'places', label: 'Keep their places in the palette' },
      { value: 'colors', label: 'Keep their colors (nearest)' },
    ],
    keep,
    (v) => {
      keep = v;
      showDither();
    },
    250,
  );
  dlg.add(
    h('div', { class: 'message' }, `Use ${name} (${pal.length} colors) as the palette of ${doc.name}?`),
    row('The pixels', how.el),
    ditherRow,
    h('div', { class: 'form-hint' }, 'Keeping their places, each pixel takes the color at its place in the new palette, as in Aseprite. Keeping their colors, each takes the nearest color of the new palette.'),
  );
  showDither();
  dlg.button('Cancel', false);
  dlg.button('Use Palette', true, { primary: true });
  if (!(await dlg.open()) || a.doc !== doc) return;
  a.finishTool();
  const ti = doc.transparentIndex !== null && doc.transparentIndex < pal.length ? doc.transparentIndex : null;
  if (keep === 'places') recolorDocument(doc, editMap(doc.palette, pal), 'Load Palette', { palette: pal, transparentIndex: ti });
  else convertToIndexed(doc, pal, { dither, transparentIndex: ti, label: 'Load Palette' });
  toast(`${doc.name} uses ${name} now.`, 'ok');
}

// ---------- used and unused colours ----------

/** The places of the palette shown whose colours the document's pixels use (each colour's first place). */
export function usedSwatches(a: App): Set<number> {
  const doc = a.doc;
  if (!doc) return new Set();
  return usedPlaces(currentSwatches(), documentColors(doc).keys());
}

/**
 * Remove Unused Colors, one undo step: an Indexed Color document's palette keeps the colours its pixels use (so the
 * picture stays as it was); My Swatches keep the colours the document uses.
 */
export function removeUnusedColors(a: App) {
  const doc = a.doc;
  if (!doc) return;
  const own = docPaletteDoc(a);
  if (!own && settings.palette !== 'custom') {
    toast('Only My Swatches and an Indexed Color document’s palette can lose colors: copy this palette to My Swatches first.');
    return;
  }
  a.finishTool();
  const used = usedSwatches(a);
  const list = own ? own.palette : settings.swatches;
  const n = list.length - used.size;
  if (!n) {
    toast('Every color of the palette is in use.');
    return;
  }
  if (!used.size) {
    toast('No pixel has any of these colors yet, so they were all kept.');
    return;
  }
  const edit = keepPlaces(list, used);
  if (own) {
    // (no pixel has a colour taken out, so nothing is recoloured: the step only checks)
    recolorDocument(own, new Map(), 'Remove Unused Colors', { palette: edit.palette, transparentIndex: placeAfter(own.transparentIndex, edit), icon: 'trash' });
  } else {
    const before = swatchState();
    const after: SwatchState = { swatches: edit.palette, ramps: before.ramps && fitRamps(before.ramps, edit.palette) };
    putSwatches(a, after);
    doc.record('Remove Unused Colors', () => putSwatches(a, before), () => putSwatches(a, after), 0, 'trash');
  }
  toast(`Removed ${n} unused ${n === 1 ? 'color' : 'colors'}.`, 'ok');
}
