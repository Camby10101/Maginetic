// The colour picker's view, kept in the settings: the HSV square, or an RGB, RYB or normal-map wheel with its options
// and the harmony drawn on it. Every picker (the Color panel's and those of the colour dialogs) shows the same one.
// Also the commands and menu items that change it, and Add Harmony to Swatches.
import { rgbToHsv, toHex, type RGB } from '../core/color';
import { HARMONIES, harmonyById, harmonyRGB, type HarmonyId, type WheelModel } from '../core/colorwheel';
import { setDocPalette } from '../core/docpalette';
import { MAX_INDEXED, newColorsFor } from '../core/indexed';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';
import { swatchesAdded, swatchRemoved } from './ramps';
import { saveSettings, settings, type Settings } from './settings';

/** The picker's settings, with the harmony checked to be one there is (the settings file keeps any name). */
export type WheelPrefs = Omit<Settings['colorWheel'], 'harmony'> & { harmony: HarmonyId };

const DEFAULTS: WheelPrefs = { view: 'square', model: 'rgb', harmony: 'none', discrete: false, flipY: false };
const MODELS: WheelModel[] = ['rgb', 'ryb', 'normal'];

/** The picker's settings, with defaults for what is missing (settings from before 0.8.0 have none) or damaged. */
export function wheelPrefs(): WheelPrefs {
  const s = settings.colorWheel as Partial<WheelPrefs> | undefined;
  const p = { ...DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
  return {
    view: p.view === 'wheel' ? 'wheel' : 'square',
    model: MODELS.includes(p.model) ? p.model : 'rgb',
    harmony: harmonyById(String(p.harmony)).id,
    discrete: p.discrete === true,
    flipY: p.flipY === true,
  };
}

const listeners = new Set<() => void>();

/** Calls fn whenever the picker's settings change. Returns a function that stops it. */
export function onWheelPrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Changes the picker's settings, keeps them, and shows the change in every picker. */
export function setWheelPrefs(change: Partial<WheelPrefs>) {
  settings.colorWheel = { ...wheelPrefs(), ...change };
  saveSettings();
  for (const fn of [...listeners]) fn();
}

/** The wheel the pickers show, or null for the square. */
export function shownWheel(): WheelModel | null {
  const p = wheelPrefs();
  return p.view === 'wheel' ? p.model : null;
}

/** The harmony the pickers draw, or null when none shows (no harmony chosen, the square, the normal-map wheel). */
export function shownHarmony(): HarmonyId | null {
  const p = wheelPrefs();
  return p.view === 'wheel' && p.model !== 'normal' && p.harmony !== 'none' ? p.harmony : null;
}

/** Choosing a harmony brings up a colour wheel to draw it on, when the picker shows none. */
function chooseHarmony(id: HarmonyId) {
  const p = wheelPrefs();
  if (id === 'none' || shownHarmony() !== null || (p.view === 'wheel' && p.model !== 'normal')) setWheelPrefs({ harmony: id });
  else setWheelPrefs({ harmony: id, view: 'wheel', model: p.model === 'normal' ? 'rgb' : p.model });
}

/** The harmony colours the Color panel shows (it hands them over when it is made), for the menus. */
let panelHarmony: (() => RGB[]) | null = null;

export function setPanelHarmony(fn: () => RGB[]) {
  panelHarmony = fn;
}

/** The harmony of the Color panel, or of the foreground colour before the panel has been shown. */
function currentHarmony(): RGB[] {
  if (panelHarmony) return panelHarmony();
  const id = shownHarmony();
  const model = wheelPrefs().model;
  return id && model !== 'normal' ? harmonyRGB(model, rgbToHsv(app.fg), id) : [];
}

const refresh = () => {
  saveSettings();
  app.events.emit('settings', undefined);
};

/**
 * Adds a harmony's colours to My Swatches and shows them, skipping colours already there. It is one step of the open
 * document's history, so Undo takes the colours out again (and goes back to the palette that was showing). Swatches
 * are kept in the settings, not in a document, so with no document open there is no step to undo. An Indexed Color
 * document's Swatches panel shows its palette instead, so there the colours join the palette (up to 256), undoably.
 */
export function addHarmonyToSwatches(colors: RGB[]) {
  if (!colors.length) {
    const why = wheelPrefs().harmony === 'none' ? 'Choose a harmony first (Pixel › Color Picker › Harmony).' : 'Harmonies show on the RGB and RYB wheels: pick one first (Pixel › Color Picker).';
    toast(why, 'info', 3600);
    return;
  }
  // an Indexed Color document's Swatches panel shows its own palette: the colours go there, as the panel's + does
  const doc = app.doc;
  if (doc && doc.colorMode === 'indexed' && doc.palette?.length) {
    const { add: extra, left } = newColorsFor(doc.palette, colors);
    if (!extra.length) {
      toast(left ? `The palette is full: an Indexed Color palette holds at most ${MAX_INDEXED} colors.` : 'The palette already has these colors.', 'info', 3000);
      return;
    }
    setDocPalette(doc, [...doc.palette, ...extra], 'Add Harmony to Swatches', doc.transparentIndex, 'swatches');
    const more = left ? ` (${left} more did not fit: an Indexed Color palette holds at most ${MAX_INDEXED} colors)` : '';
    toast(`Added ${extra.length === 1 ? extra[0] : `${extra.length} colors`} to the palette${more}.`, 'ok', 3000);
    return;
  }
  const have = new Set(settings.swatches.map((s) => s.toLowerCase()));
  const added = [...new Set(colors.map((c) => toHex(c)))].filter((c) => !have.has(c));
  if (!added.length) {
    toast('My Swatches already have these colors.', 'info', 3000);
    return;
  }
  const palette = settings.palette;
  const add = () => {
    const now = new Set(settings.swatches.map((s) => s.toLowerCase()));
    settings.swatches = [...settings.swatches, ...added.filter((c) => !now.has(c))];
    settings.palette = 'custom';
    swatchesAdded(added);
    refresh();
  };
  const remove = () => {
    settings.swatches = settings.swatches.filter((s) => !added.includes(s.toLowerCase()));
    for (const c of added) swatchRemoved(c);
    if (settings.palette === 'custom') settings.palette = palette;
    refresh();
  };
  add();
  app.doc?.record('Add Harmony to Swatches', remove, add, 0, 'swatches');
  toast(`Added ${added.length === 1 ? added[0] : `${added.length} colors`} to My Swatches.`, 'ok', 3000);
}

/** Brings up the Color panel (set with the commands), so a change made from the Pixel menu can be seen. */
let showColorPanel = () => {};

/** The commands of the picker's menu (in Pixel › Color Picker and beside the hex code of every picker). */
export function colorWheelCommands(showPanel: () => void): Command[] {
  showColorPanel = showPanel;
  const view = (v: WheelPrefs['view'], model?: WheelModel) => () => {
    setWheelPrefs(model ? { view: v, model } : { view: v });
    showPanel();
  };
  return [
    { id: 'color.square', label: 'HSV Square', checked: () => shownWheel() === null, run: view('square') },
    { id: 'color.wheelRgb', label: 'RGB Wheel', checked: () => shownWheel() === 'rgb', run: view('wheel', 'rgb') },
    { id: 'color.wheelRyb', label: 'RYB Wheel', checked: () => shownWheel() === 'ryb', run: view('wheel', 'ryb') },
    { id: 'color.wheelNormal', label: 'Normal Map Wheel', checked: () => shownWheel() === 'normal', run: view('wheel', 'normal') },
    { id: 'color.addHarmony', label: 'Add Harmony to Swatches', icon: 'swatches', run: () => addHarmonyToSwatches(currentHarmony()) },
    { id: 'color.wheelDiscrete', label: 'Discrete Wheel', checked: () => wheelPrefs().discrete, run: () => setWheelPrefs({ discrete: !wheelPrefs().discrete }) },
    { id: 'color.normalGreenDown', label: 'Normal Map Green Down (DirectX, Unreal)', checked: () => wheelPrefs().flipY, run: () => setWheelPrefs({ flipY: !wheelPrefs().flipY }) },
  ];
}

/**
 * The picker's menu: the square or a wheel, the harmony, and the wheel's options. A picker passes its own harmony for
 * Add Harmony to Swatches and changes in place; the Pixel menu's copy adds the Color panel's harmony and brings the
 * panel up to show a change.
 */
export function colorPickerItems(harmony?: () => RGB[]): MenuItem[] {
  const sep: MenuItem = { sep: true };
  const view = (id: string, change: Partial<WheelPrefs>) => item(id, harmony ? { action: () => setWheelPrefs(change) } : {});
  return [
    view('color.square', { view: 'square' }),
    view('color.wheelRgb', { view: 'wheel', model: 'rgb' }),
    view('color.wheelRyb', { view: 'wheel', model: 'ryb' }),
    view('color.wheelNormal', { view: 'wheel', model: 'normal' }),
    sep,
    {
      label: 'Harmony',
      submenu: () =>
        HARMONIES.map((x) => ({
          label: x.label,
          checked: () => wheelPrefs().harmony === x.id,
          action: () => {
            chooseHarmony(x.id);
            if (!harmony) showColorPanel();
          },
        })),
    },
    item('color.addHarmony', harmony ? { action: () => addHarmonyToSwatches(harmony()) } : {}),
    sep,
    item('color.wheelDiscrete'),
    item('color.normalGreenDown'),
  ];
}
