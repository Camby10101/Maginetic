// Image › Mode: RGB Color, Grayscale and Indexed Color, as in Aseprite's Sprite › Color Mode. Converting is one undo
// step (core/docpalette.ts); keeping the pixels in the mode's colours as edits land is core/indexsync.ts's work. While
// a document is in Grayscale or Indexed Color, the foreground and background colours keep to its colours too, and an
// Indexed Color document's own palette is the one the Swatches panel shows and the palette tools use.
import { createCanvas, type CanvasPair } from '../core/canvas';
import { packRGB, unpackRGB, type RGB } from '../core/color';
import type { Doc } from '../core/doc';
import { convertToGrayscale, convertToIndexed, convertToRGB, documentColors, documentPartlyClear } from '../core/docpalette';
import { ALPHA_CUT, colorsToAdd, duplicateGroups, MAX_INDEXED, mergeDuplicates, normalPalette, paletteSet, type ColorMode } from '../core/indexed';
import { modeState, paletteState, settleDocument } from '../core/indexsync';
import { paletteById, type Dither } from '../core/palette';
import { Dialog, row } from '../ui/dialog';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { checkbox, Dropdown } from '../ui/widgets';
import { app, type App } from './app';
import { item, type Command } from './commands';
import { setDocPaletteSource, settings } from './settings';

/** The dithering last picked for Indexed Color (this session). */
let lastDither: Dither = 'none';

/** Finishes the current tool, then runs fn on the active document. */
const run = (fn: (d: Doc) => unknown) => async () => {
  const d = app.doc;
  if (!d) return;
  app.finishTool();
  await fn(d);
};

const modeIs = (m: ColorMode) => () => app.doc?.colorMode === m;

/** Image › Mode's commands. */
export function colorModeCommands(): Command[] {
  const hasDoc = () => !!app.doc;
  return [
    { id: 'image.mode.rgb', label: 'RGB Color', enabled: hasDoc, checked: modeIs('rgb'), run: run(toRGB) },
    { id: 'image.mode.grayscale', label: 'Grayscale', enabled: hasDoc, checked: modeIs('grayscale'), run: run(toGrayscale) },
    { id: 'image.mode.indexed', label: 'Indexed Color…', icon: 'palette', enabled: hasDoc, checked: modeIs('indexed'), run: run(toIndexed) },
  ];
}

/** The items of Image › Mode. */
export function colorModeItems(): MenuItem[] {
  return [item('image.mode.rgb'), item('image.mode.grayscale'), item('image.mode.indexed')];
}

function toRGB(d: Doc) {
  if (d.colorMode === 'rgb') return;
  convertToRGB(d);
  toast('RGB Color: the pixels can take any color again.', 'ok');
}

function toGrayscale(d: Doc) {
  if (d.colorMode === 'grayscale') return;
  convertToGrayscale(d);
  toast('Grayscale: every pixel is gray now, and the foreground and background colors are too.', 'ok');
}

/** A palette Indexed Color can start from. */
interface Source {
  id: string;
  label: string;
  colors: string[];
}

/** The palettes on offer: the Swatches panel's, the file's own (from an Aseprite file, say) and My Swatches. */
function sources(d: Doc): Source[] {
  const list: Source[] = [];
  const shown = settings.palette === 'custom' ? settings.swatches : paletteById(settings.palette)?.colors ?? settings.swatches;
  const name = settings.palette === 'custom' ? 'My Swatches' : paletteById(settings.palette)?.name ?? 'My Swatches';
  if (shown.length) list.push({ id: 'shown', label: `${name} (${shown.length} colors)`, colors: shown });
  if (d.palette?.length) list.push({ id: 'file', label: `This file’s palette (${d.palette.length} colors)`, colors: d.palette });
  if (settings.palette !== 'custom' && settings.swatches.length) list.push({ id: 'custom', label: `My Swatches (${settings.swatches.length} colors)`, colors: settings.swatches });
  return list;
}

/** Image › Mode › Indexed Color…: picks the palette and how the colors it lacks are dealt with, then converts. */
async function toIndexed(d: Doc) {
  if (d.colorMode === 'indexed') return;
  const list = sources(d);
  if (!list.length) {
    toast('Pick a palette in the Swatches panel first, or add some colors to My Swatches.');
    return;
  }
  // the pixels that will stay (Indexed Color has no partial transparency)
  const counts = documentColors(d, ALPHA_CUT);
  const faint = documentPartlyClear(d);
  let src = list[0];
  let merge = true;
  let add = false;
  let dither = lastDither;

  const dlg = new Dialog<boolean>('Indexed Color', { icon: 'palette', width: 440 });
  const dupRow = h('div');
  const offRow = h('div');
  const note = h('div', { class: 'form-hint' });
  const fill = () => {
    const pal = normalPalette(src.colors).slice(0, MAX_INDEXED);
    const groups = duplicateGroups(pal);
    const copies = groups.reduce((s, g) => s + g.length - 1, 0);
    dupRow.replaceChildren(
      ...(groups.length
        ? [checkbox(`Merge duplicate colors (${copies} ${copies === 1 ? 'swatch repeats' : 'swatches repeat'} a color)`, merge, (v) => {
            merge = v;
            fill();
          }, 'Keep each color once, so every color has one place in the palette').el]
        : []),
    );
    const base = merge ? mergeDuplicates(pal).palette : pal;
    const have = paletteSet(base);
    const off = [...counts.keys()].filter((c) => !have.has(c)).length;
    const { add: extra, left } = colorsToAdd(base, counts);
    const room = MAX_INDEXED - base.length;
    if (off) {
      const how = new Dropdown<boolean>(
        [
          { value: false, label: 'Map them to the nearest palette colors' },
          { value: true, label: room > 0 ? `Add them to the palette (room for ${room})` : 'Add them to the palette (it is full)' },
        ],
        add,
        (v) => {
          add = v;
          fill();
        },
        290,
      );
      const said = add && extra.length ? ` ${extra.length} will be added, most used first${left ? `, and ${left} mapped to the nearest` : ''}.` : '';
      offRow.replaceChildren(h('div', { class: 'form-hint' }, `${off} ${off === 1 ? 'color' : 'colors'} of the image ${off === 1 ? 'is' : 'are'} not in the palette.${said}`), row('Other colors', how.el));
    } else offRow.replaceChildren(h('div', { class: 'form-hint' }, 'Every color of the image is in the palette.'));
    const total = base.length + (add ? extra.length : 0);
    const cut = src.colors.length > MAX_INDEXED ? ` Only the first ${MAX_INDEXED} colors of the palette are used.` : '';
    note.textContent = `The palette will have ${total} ${total === 1 ? 'color' : 'colors'}.${cut}${faint ? ` ${faint} partly see-through ${faint === 1 ? 'pixel turns' : 'pixels turn'} solid or clear.` : ''}`;
  };
  const pick = new Dropdown<string>(
    list.map((s) => ({ value: s.id, label: s.label })),
    src.id,
    (v) => {
      src = list.find((s) => s.id === v) ?? list[0];
      fill();
    },
    290,
  );
  const ditherPick = new Dropdown<Dither>(
    [
      { value: 'none', label: 'None' },
      { value: 'ordered', label: 'Ordered (Bayer)' },
      { value: 'floyd', label: 'Error Diffusion (Floyd–Steinberg)' },
    ],
    dither,
    (v) => (dither = v),
    290,
  );
  dlg.add(
    row('Palette', pick.el),
    dupRow,
    offRow,
    row('Dither', ditherPick.el),
    note,
    h('div', { class: 'form-hint' }, 'Every pixel becomes a palette color, solid or clear, and painting keeps to the palette from then on. Reference layers and masks are left as they are.'),
  );
  fill();
  dlg.button('Cancel', false);
  dlg.button('Convert', true, { primary: true });
  // (the document may have changed mode while the dialog was open, by undo say)
  if (!(await dlg.open()) || app.doc !== d || (d.colorMode as ColorMode) === 'indexed') return;
  lastDither = dither;
  let palette = normalPalette(src.colors).slice(0, MAX_INDEXED);
  if (merge) palette = mergeDuplicates(palette).palette;
  if (add) palette = [...palette, ...colorsToAdd(palette, counts).add];
  // a file's own palette keeps its transparent index
  convertToIndexed(d, palette, { dither, transparentIndex: src.id === 'file' ? d.transparentIndex : null });
  toast(`Indexed Color with ${palette.length} colors: the Swatches panel shows the document's palette.`, 'ok');
}

/**
 * Keeps the foreground and background colours to the active document's colours: the nearest palette colour in
 * Indexed Color, a grey in Grayscale.
 */
function keepColors(a: App) {
  const d = a.doc;
  const mode = d && modeState(d);
  if (!mode) return;
  const fix = (c: RGB) => {
    const k = packRGB(c);
    const n = mode.color(k);
    return n === k ? null : unpackRGB(n);
  };
  const fg = fix(a.fg);
  if (fg) a.setFg(fg);
  const bg = fix(a.bg);
  if (bg) a.setBg(bg);
}

/** Hooks the colour modes into the app: the document palette as the current one, and colours kept to the mode. */
export function installColorModes(a: App) {
  setDocPaletteSource(() => {
    const d = a.doc;
    return d?.colorMode === 'indexed' && d.palette?.length ? d.palette : null;
  });
  const keep = () => keepColors(a);
  a.events.on('colors', keep);
  a.events.on('doc', (d) => {
    // a document opened or made in Grayscale or Indexed Color starts out in its colours
    if (d) settleDocument(d);
    keep();
  });
  a.onDoc('history', keep);
}

/** What the status bar says of a document's colour mode: '' for RGB Color. */
export function modeLabel(d: Doc): string {
  if (d.colorMode === 'grayscale') return 'Grayscale';
  if (d.colorMode === 'indexed' && d.palette?.length) return `Indexed (${d.palette.length})`;
  return '';
}

let probe: CanvasPair | null = null;

/**
 * The palette place of the colour showing at (x, y) of an Indexed Color document, for the status bar: -1 where it is
 * clear, null outside the canvas or in another mode.
 */
export function paletteIndexAt(d: Doc, x: number, y: number): number | null {
  const st = paletteState(d);
  if (!st || x < 0 || y < 0 || x >= d.width || y >= d.height) return null;
  probe ??= createCanvas(1, 1, true);
  d.compositor.render();
  probe.ctx.clearRect(0, 0, 1, 1);
  probe.ctx.drawImage(d.compositor.canvas, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1);
  const p = probe.ctx.getImageData(0, 0, 1, 1).data;
  if (p[3] < ALPHA_CUT) return -1;
  return st.index.of((p[0] << 16) | (p[1] << 8) | p[2]);
}
