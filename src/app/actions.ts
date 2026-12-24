// Every command with its shortcut, and the menus and context menus built from them.
import { ADJ_DEFS, ADJ_ORDER, newSpec } from '../core/adjust';
import type { Doc } from '../core/doc';
import { FILTER_GROUPS, FILTERS, type FilterDef } from '../core/filters';
import {
  arrangeLayer,
  createClippingMask,
  flipGroup,
  groupLayers,
  mergeGroup,
  newGroup,
  releaseClippingMask,
  rotateGroup,
  ungroupLayers,
  visibleClipped,
} from '../core/groupops';
import { blockOf, siblingBelow, visibleRows } from '../core/groups';
import { isGroup, isRaster, type AdjustmentLayer, type AdjustmentType, type GroupLayer, type RasterLayer } from '../core/layer';
import {
  addMask,
  applyMask,
  clearSelection,
  cropToSelection,
  deleteActive,
  deleteMask,
  duplicateActive,
  fillSelection,
  flattenImage,
  flipDocument,
  flipLayer,
  invertMask,
  layerVia,
  mergeDown,
  mergeVisible,
  newLayer,
  OpError,
  rasterizeLayer,
  resizeImage,
  rotateDocument,
  rotateLayer,
  selectionFromLayer,
  smartScale,
  toggleMask,
  trimDocument,
  type MaskMode,
} from '../core/ops';
import type { SelSnapshot } from '../core/selection';
import { decodeImage } from '../io/formats';
import { IMAGE_FILTER, isElectron, platform } from '../platform';
import { TransformTool } from '../tools/transform';
import { Dialog, promptDialog, row } from '../ui/dialog';
import { adjustDestructive, adjustNow, autoLevelsSpec, editAdjustmentLayer, newAdjustmentLayer } from '../ui/dialogs/adjust';
import { layerEffectsDialog } from '../ui/dialogs/effects';
import { canvasSizeDialog, imageSizeDialog, newDocumentDialog, newFromTemplateDialog, rotateDialog } from '../ui/dialogs/document';
import { fillDialog, modifySelection, strokeDialog } from '../ui/dialogs/edit';
import { exportDialog, quickExportPNG } from '../ui/dialogs/export';
import { filtersAllFrames, lastFilterLabel, repeatFilter, runFilter, setFiltersAllFrames } from '../ui/dialogs/filter';
import { aboutDialog, recoveryDialog, REPO, shortcutsDialog, uninstallDialog } from '../ui/dialogs/misc';
import { colorRampDialog, lospecDialog, paletteSwapDialog } from '../ui/dialogs/palettes';
import { colorCycleDialog } from '../ui/dialogs/colorcycle';
import { tiledExportDialog } from '../ui/dialogs/tiled';
import { bitmapFontDialog } from '../ui/dialogs/font';
import { preferencesDialog } from '../ui/dialogs/prefs';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { NumberField } from '../ui/widgets';
import { frameDurationDialog, gifDialog, importSheetDialog, onionDialog, pngSequenceDialog, spriteSheetDialog, tagDialog } from '../ui/dialogs/animation';
import { celPropertiesDialog } from '../ui/dialogs/cel';
import { characterDialog, mirrorTagDialog } from '../ui/dialogs/character';
import { copySliceBoxCommand, duplicateSliceCommand, newSliceDialog, pasteSliceBoxCommand, sliceBoxCopied, slicesDialog } from '../ui/dialogs/slices';
import { restorePixelSizeDialog } from '../ui/dialogs/pixelsize';
import { alignFramesDialog } from '../ui/dialogs/align';
import { openCommandPalette } from '../ui/cmdpalette';
import { isLessonDone, openStarter, openTutorials } from '../ui/learn';
import { LESSONS } from '../learn/lessons';
import { STARTERS } from '../learn/starters';
import { toggleTileIso } from '../ui/dialogs/prefs';
import { goFrame, player, selectedFrames, selectFrames, stepFrame, timelineShown } from './animation';
import { app } from './app';
import { applyAppearance, THEMES } from './appearance';
import { defineBrush, hasCustomBrush, orientBrush, restoreStarterBrushes } from './brushes';
import { defineBrushesFromGrid, defineBrushesFromTiles, defineBrushFromFrames, exportBrushSet, importBrushFiles, importBrushFolder } from './brushimport';
import { celLinkCommands, celLinkItems, framesAndCelsMenu } from './cellinks';
import { copy, cut, newDocumentFromSelection, paste, pasteNewDocument, placeImage } from './clipboard';
import { copyHexCode, pasteHexCode, pasteHexSwatches } from './colorcodes';
import { colorPickerItems, colorWheelCommands } from './colorwheel';
import { colorModeCommands, colorModeItems } from './colormode';
import { pixelRatioCommands, pixelRatioItems } from './pixelratiocmds';
import { livePaletteCommands } from './livepalette';
import { defineCommands, item, type Command } from './commands';
import { closeAll, closeDoc, openDialog, openPath, revertDoc, saveDoc } from './files';
import { guideCommands, guideItems, transformModeItems } from './guidecmds';
import { saveSettings, settings, type Symmetry, type ThemeId } from './settings';
import { tilemapCommands, tilemapItems, tilemapWhyOff } from './tilemaps';
import { lightCommands, lightItems } from './lighting';
import { keyboardShortcutsDialog } from '../ui/dialogs/keymap';
import { canvasCommands } from './shortcuts';
import { terrainCommands, terrainWhyOff } from './terrain';
import { tagGroupCommands, tagGroupItems, tagGroupWhyOff } from './taggroups';
import { exportCommands, exportItems } from './exports';

/** Filled in by the shell so commands can reach the panels. */
export const shellHooks = {
  panelsHidden: () => false,
  togglePanels: () => {},
  showPanel: (_id: string) => {},
  resetLayout: () => {},
};

export const PANELS: { id: string; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'swatches', label: 'Swatches' },
  { id: 'brushes', label: 'Brushes' },
  { id: 'tileset', label: 'Tileset' },
  { id: 'navigator', label: 'Navigator' },
  { id: 'preview', label: 'Animation Preview' },
  { id: 'light', label: 'Light Preview' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'layers', label: 'Layers' },
  { id: 'history', label: 'History' },
];

// ---------- helpers ----------

const hasDoc = () => !!app.doc;
/** Why a greyed-out command can't be used, for the Command Palette, when it is plain to tell. */
const whyOff = (e: { label: string; path: string }): string | null => {
  const d = app.doc;
  if (!d) return 'open or make a document first.';
  if (/selection|deselect/i.test(`${e.label} ${e.path}`) && !d.selection.active) return /deselect/i.test(e.label) ? 'nothing is selected.' : 'select an area first.';
  if (/frame|tag|animation|onion/i.test(`${e.label} ${e.path}`) && d.frames.length < 2) return 'this needs an animation: add a frame first (Animation › New Frame).';
  const tiles = tilemapWhyOff(d, e);
  if (tiles) return tiles;
  const terrain = terrainWhyOff(d, e);
  if (terrain) return terrain;
  const groups = tagGroupWhyOff(d, e);
  if (groups) return groups;
  return null;
};
const hasSel = () => !!app.doc?.selection.active;
const hasLayer = () => !!app.doc?.active;
const rasterActive = () => isRaster(app.doc?.active ?? null);
const hasMask = () => !!app.doc?.active?.mask;
const isAdjustment = () => app.doc?.active?.kind === 'adjustment';
const isText = () => app.doc?.active?.kind === 'text';
const groupActive = () => isGroup(app.doc?.active ?? null);
/** The active layer has a layer below it in its group to clip onto, and isn't clipped already. */
const canClip = () => {
  const d = app.doc;
  const l = d?.active;
  return !!d && !!l && !l.clip && !!siblingBelow(d.layers, l);
};
/** Merge Down's name for the active layer, as Photoshop words it. */
const mergeLabel = () => {
  const d = app.doc;
  const l = d?.active;
  if (!d || !l) return 'Merge Down';
  return isGroup(l) ? 'Merge Group' : visibleClipped(d, l).length ? 'Merge Clipping Mask' : 'Merge Down';
};

/** Wraps a document operation: finishes the current tool first and shows OpError messages. */
function op(fn: (d: Doc) => unknown) {
  return async () => {
    const d = app.doc;
    if (!d) return;
    app.finishTool();
    try {
      await fn(d);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  };
}

/** Like op, for commands that need the active pixel layer. */
function rasterOp(fn: (d: Doc, l: RasterLayer) => unknown) {
  return op((d) => {
    const l = d.active;
    if (isGroup(l)) throw new OpError(`"${l.name}" is a group. Pick a layer inside it.`);
    if (!isRaster(l)) throw new OpError('Select a pixel or type layer first.');
    if (l.locked) throw new OpError(`"${l.name}" is locked.`);
    return fn(d, l);
  });
}

/** Like rasterOp, but on a group: `group` does it to everything in the group together. */
function rasterOrGroupOp(fn: (d: Doc, l: RasterLayer) => unknown, group: (d: Doc, g: GroupLayer) => unknown) {
  const raster = rasterOp(fn);
  return async () => {
    const d = app.doc;
    if (isGroup(d?.active)) await op((doc) => group(doc, doc.active as GroupLayer))();
    else await raster();
  };
}

function layerOp(fn: (d: Doc, l: NonNullable<Doc['active']>) => unknown) {
  return op((d) => {
    const l = d.active;
    if (!l) throw new OpError('Select a layer first.');
    return fn(d, l);
  });
}

function emitSettings() {
  saveSettings();
  app.events.emit('settings', undefined);
}

/** Cancels whatever the current tool has pending. Returns true if there was something. */
function cancelBusyTool(): boolean {
  const t = app.tool;
  if (!t.busy) return false;
  if (t instanceof TransformTool) t.end(false);
  else t.cancel();
  return true;
}

function undo() {
  if (app.tool.pressed) return;
  if (cancelBusyTool()) return;
  app.doc?.history.undo();
}

function redo() {
  if (app.tool.pressed || app.tool.busy) return;
  app.doc?.history.redo();
}

const undoLabel = () => {
  const hi = app.doc?.history;
  const e = hi && hi.canUndo ? hi.entries[hi.index - 1] : null;
  return e ? `Undo ${e.label}` : 'Undo';
};

const redoLabel = () => {
  const hi = app.doc?.history;
  const e = hi && hi.canRedo ? hi.entries[hi.index] : null;
  return e ? `Redo ${e.label}` : 'Redo';
};

function freeTransform() {
  const d = app.doc;
  if (!d || app.tool.id === 'transform') return;
  const t = app.tools.get('transform') as TransformTool;
  const chosen = app.chosenTool;
  t.returnTo = chosen.transient ? 'move' : chosen.id;
  app.finishTool();
  app.setTool('transform');
}

/** Places image files as new layers of the active document. */
async function placeFiles() {
  const d = app.doc;
  if (!d) return;
  const files = await platform.openFiles({ multi: true, title: 'Place Image', filters: [IMAGE_FILTER] });
  for (const f of files) {
    try {
      placeImage(d, f.name, await decodeImage(f.data));
    } catch (err) {
      toast(`Could not place "${f.name}": ${(err as Error).message}`, 'error');
    }
  }
}

/** Moves the active layer (a group with everything in it) among the rows of the Layers panel, into and out of groups. */
function arrange(where: 'front' | 'forward' | 'backward' | 'back') {
  const labels = { front: 'Bring to Front', forward: 'Bring Forward', backward: 'Send Backward', back: 'Send to Back' };
  return layerOp((d, l) => arrangeLayer(d, l, where, labels[where]));
}

/** Selects the layer one row up (1) or down (-1) in the Layers panel, as Photoshop's Alt+] and Alt+[ do. */
function selectNeighbour(dir: 1 | -1) {
  const d = app.doc;
  if (!d?.active) return;
  const rows = visibleRows(d.layers);
  const i = rows.indexOf(d.active);
  // (a layer folded away in a group: its neighbours in the list)
  const next = i < 0 ? d.layers[d.indexOf(d.active) + dir] : rows[i - dir];
  if (next) d.setActive(next.id);
}

function cycleDoc(dir: 1 | -1) {
  const n = app.docs.length;
  if (n < 2 || !app.doc) return;
  const i = app.docs.indexOf(app.doc);
  app.setDoc(app.docs[(i + dir + n) % n]);
}

const lastSelection = new WeakMap<Doc, { snap: SelSnapshot; w: number; h: number }>();

function fillWith(which: 'fg' | 'bg', preserve: boolean) {
  return op((d) => {
    fillSelection(d, { color: which === 'fg' ? app.fg : app.bg, opacity: 1, blend: 'normal', preserveTransparency: preserve });
  });
}

/** Pixel art scaling: whole-pixel nearest-neighbour resize. */
function scaleBy(k: number) {
  return op((d) => {
    const w = Math.max(1, Math.round(d.width * k));
    const hh = Math.max(1, Math.round(d.height * k));
    resizeImage(d, w, hh, 'nearest');
    app.view.fit();
  });
}

function setTheme(id: ThemeId) {
  settings.theme = id;
  applyAppearance();
  emitSettings();
}

function setSymmetry(v: Symmetry) {
  settings.symmetry = v;
  saveSettings();
  app.events.emit('settings', undefined);
  app.events.emit('options', app.tool.id);
}

async function tileSizeDialog() {
  let w = settings.tileW;
  let hh = settings.tileH;
  const dlg = new Dialog<boolean>('Tile Grid Size', { icon: 'tile', width: 300 });
  const fw = new NumberField({ min: 1, max: 1024, step: 1, value: w, width: 64, onChange: (v) => (w = v) });
  const fh = new NumberField({ min: 1, max: 1024, step: 1, value: hh, width: 64, onChange: (v) => (hh = v) });
  dlg.add(row('Width', fw.el, h('span', { class: 'unit' }, 'px')), row('Height', fh.el, h('span', { class: 'unit' }, 'px')));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  settings.tileW = Math.max(1, Math.round(w));
  settings.tileH = Math.max(1, Math.round(hh));
  settings.tileGrid = true;
  emitSettings();
}

async function renameLayer() {
  const d = app.doc;
  const l = d?.active;
  if (!d || !l) return;
  const name = await promptDialog('Rename Layer', 'Name', l.name, 'Rename');
  const v = name?.trim();
  if (v && v !== l.name && d.layers.includes(l)) d.updateProps(l, { name: v }, 'Rename Layer');
}

function maskOp(mode: MaskMode) {
  return layerOp((d, l) => addMask(d, l, mode));
}

const filterLabel = (f: FilterDef) => (f.label.endsWith('…') || !f.controls?.length ? f.label : `${f.label}…`);

const SYMMETRY: { id: Symmetry; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'vertical', label: 'Mirror Left / Right' },
  { id: 'horizontal', label: 'Mirror Top / Bottom' },
  { id: 'both', label: 'Four-way' },
  { id: 'diagonal', label: 'Mirror Top Right / Bottom Left' },
  { id: 'antidiagonal', label: 'Mirror Top Left / Bottom Right' },
  { id: 'diagonals', label: 'Both Diagonals' },
  { id: 'eight', label: 'Eight-way' },
];

// ---------- commands ----------

export function registerCommands() {
  const list: Command[] = [
    // File
    { id: 'file.new', label: 'New…', key: 'Mod+N', icon: 'new-file', run: () => newDocumentDialog() },
    { id: 'file.newTemplate', label: 'New from Game Template…', key: 'Mod+Alt+N', icon: 'sheet', run: () => newFromTemplateDialog() },
    { id: 'file.newCharacter', label: 'New Character…', icon: 'character', run: () => characterDialog('new') },
    { id: 'file.open', label: 'Open…', key: 'Mod+O', icon: 'open', run: () => openDialog() },
    { id: 'file.close', label: 'Close', key: 'Mod+W', enabled: hasDoc, run: () => closeDoc() },
    { id: 'file.closeAll', label: 'Close All', key: 'Mod+Alt+W', enabled: hasDoc, run: () => closeAll() },
    { id: 'file.save', label: 'Save', key: 'Mod+S', icon: 'save', enabled: hasDoc, run: () => app.doc && saveDoc(app.doc) },
    { id: 'file.saveAs', label: 'Save As…', key: 'Mod+Shift+S', enabled: hasDoc, run: () => app.doc && saveDoc(app.doc, true) },
    { id: 'file.revert', label: 'Revert', enabled: () => !!app.doc?.filePath, run: () => revertDoc() },
    { id: 'file.place', label: 'Place Image…', icon: 'image', enabled: hasDoc, run: () => placeFiles() },
    { id: 'file.export', label: 'Export As…', key: 'Mod+Alt+Shift+W', icon: 'export', enabled: hasDoc, run: () => exportDialog() },
    { id: 'file.quickExport', label: 'Quick Export as PNG', enabled: hasDoc, run: () => quickExportPNG() },
    {
      id: 'file.showInFolder',
      label: 'Show in Folder',
      icon: 'folder',
      enabled: () => isElectron && !!app.doc?.filePath,
      run: () => app.doc?.filePath && platform.showItemInFolder(app.doc.filePath),
    },
    { id: 'file.recover', label: 'Recover Unsaved Work…', icon: 'history', run: () => recoveryDialog() },
    { id: 'file.exit', label: 'Exit', key: 'Mod+Q', run: () => window.close() },

    // Edit
    { id: 'edit.undo', label: 'Undo', key: 'Mod+Z', icon: 'undo', enabled: () => !!app.doc && (app.doc.history.canUndo || app.tool.busy), run: undo },
    { id: 'edit.redo', label: 'Redo', key: 'Mod+Shift+Z', keys: ['Mod+Y'], icon: 'redo', enabled: () => !!app.doc?.history.canRedo, run: redo },
    { id: 'edit.cut', label: 'Cut', key: 'Mod+X', icon: 'cut', enabled: hasDoc, run: () => cut() },
    { id: 'edit.copy', label: 'Copy', key: 'Mod+C', icon: 'copy', enabled: hasDoc, run: () => copy(false) },
    { id: 'edit.copyMerged', label: 'Copy Merged', key: 'Mod+Shift+C', enabled: hasDoc, run: () => copy(true) },
    { id: 'edit.paste', label: 'Paste', key: 'Mod+V', icon: 'paste', run: () => paste(false) },
    { id: 'edit.pasteInPlace', label: 'Paste in Place', key: 'Mod+Shift+V', run: () => paste(true) },
    { id: 'edit.pasteNewDoc', label: 'Paste as New Document', key: 'Mod+Alt+V', run: () => pasteNewDocument() },
    { id: 'edit.newFromSelection', label: 'New Document from Selection', enabled: hasSel, run: () => newDocumentFromSelection(false) },
    { id: 'edit.newFromSelectionMerged', label: 'New Document from Selection (Merged)', enabled: hasSel, run: () => newDocumentFromSelection(true) },
    // colours as hex codes (#1a2b3c) on the clipboard; also in the colour chips' and swatches' context menus
    { id: 'color.copyFg', label: 'Copy Foreground Color as Hex', icon: 'copy', run: () => copyHexCode(app.fg) },
    { id: 'color.pasteFg', label: 'Paste Hex Code as Foreground Color', icon: 'paste', run: () => pasteHexCode('fg') },
    { id: 'color.pasteSwatch', label: 'Paste Hex Code as New Swatch', icon: 'paste', run: () => pasteHexSwatches() },
    { id: 'edit.clear', label: 'Clear', key: 'Delete', keys: ['Backspace'], enabled: hasDoc, run: op((d) => clearSelection(d)) },
    { id: 'edit.fill', label: 'Fill…', key: 'Shift+F5', icon: 'bucket', enabled: hasDoc, run: () => fillDialog() },
    { id: 'edit.fillFg', label: 'Fill with Foreground', key: 'Alt+Backspace', keys: ['Alt+Delete'], enabled: hasDoc, run: fillWith('fg', false) },
    { id: 'edit.fillBg', label: 'Fill with Background', key: 'Mod+Backspace', keys: ['Mod+Delete'], enabled: hasDoc, run: fillWith('bg', false) },
    { id: 'edit.fillFgKeep', label: 'Fill with Foreground (Keep Transparency)', key: 'Alt+Shift+Backspace', enabled: hasDoc, run: fillWith('fg', true) },
    { id: 'edit.fillBgKeep', label: 'Fill with Background (Keep Transparency)', key: 'Mod+Shift+Backspace', enabled: hasDoc, run: fillWith('bg', true) },
    { id: 'edit.stroke', label: 'Stroke…', icon: 'stroke-rect', enabled: hasSel, run: () => strokeDialog() },
    { id: 'edit.defineBrush', label: 'Define Brush from Selection', key: 'Mod+Alt+B', icon: 'brush', enabled: hasSel, run: () => defineBrush(app) },
    // the brush library: brushes from the document, from files, and a set out to a file (library changes are not undone)
    { id: 'edit.defineBrushFrames', label: 'Define Brush from Frames', icon: 'film', enabled: () => rasterActive() && (app.doc?.frames.length ?? 0) > 1, run: () => defineBrushFromFrames(app) },
    { id: 'edit.defineBrushGrid', label: 'Define Brushes from Grid…', icon: 'grid', enabled: rasterActive, run: () => defineBrushesFromGrid(app) },
    { id: 'edit.defineBrushTiles', label: 'Define Brushes from Tiles', icon: 'tile', enabled: () => !!app.doc?.activeRaster?.tilemap, run: () => defineBrushesFromTiles(app) },
    { id: 'edit.importBrushes', label: 'Import Brushes…', icon: 'open', run: () => importBrushFiles(app) },
    { id: 'edit.importBrushFolder', label: 'Import Brush Folder…', icon: 'folder', run: () => importBrushFolder(app) },
    { id: 'edit.exportBrushSet', label: 'Export Brush Set…', icon: 'export', run: () => exportBrushSet(app) },
    { id: 'brushes.restore', label: 'Restore Starter Brushes', icon: 'reset', run: () => restoreStarterBrushes() },
    { id: 'brush.flipH', label: 'Flip Brush Horizontally', key: 'Shift+X', icon: 'flip-h', enabled: hasCustomBrush, run: () => orientBrush(app, 'h') },
    { id: 'brush.flipV', label: 'Flip Brush Vertically', key: 'Shift+Y', icon: 'flip-v', enabled: hasCustomBrush, run: () => orientBrush(app, 'v') },
    { id: 'brush.turn', label: 'Rotate Brush 90° Clockwise', key: 'Shift+Q', icon: 'rotate-cw', enabled: hasCustomBrush, run: () => orientBrush(app, 'turn') },
    { id: 'edit.freeTransform', label: 'Free Transform', key: 'Mod+T', icon: 'transform', enabled: () => (rasterActive() || groupActive()) && app.tool.id !== 'transform', run: freeTransform },
    { id: 'layer.flipH', label: 'Flip Horizontal', icon: 'flip-h', enabled: () => rasterActive() || groupActive(), run: rasterOrGroupOp((d, l) => flipLayer(d, l, 'h'), (d, g) => flipGroup(d, g, 'h')) },
    { id: 'layer.flipV', label: 'Flip Vertical', icon: 'flip-v', enabled: () => rasterActive() || groupActive(), run: rasterOrGroupOp((d, l) => flipLayer(d, l, 'v'), (d, g) => flipGroup(d, g, 'v')) },
    { id: 'layer.rotateCW', label: 'Rotate 90° Clockwise', icon: 'rotate-cw', enabled: () => rasterActive() || groupActive(), run: rasterOrGroupOp((d, l) => rotateLayer(d, l, 90), (d, g) => rotateGroup(d, g, 90)) },
    { id: 'layer.rotateCCW', label: 'Rotate 90° Counter Clockwise', icon: 'rotate-ccw', enabled: () => rasterActive() || groupActive(), run: rasterOrGroupOp((d, l) => rotateLayer(d, l, -90), (d, g) => rotateGroup(d, g, -90)) },
    { id: 'layer.rotate180', label: 'Rotate 180°', enabled: () => rasterActive() || groupActive(), run: rasterOrGroupOp((d, l) => rotateLayer(d, l, 180), (d, g) => rotateGroup(d, g, 180)) },
    { id: 'edit.prefs', label: 'Preferences…', key: 'Mod+K', icon: 'gear', run: () => preferencesDialog() },
    // Photoshop's shortcut for its Keyboard Shortcuts window
    { id: 'edit.keyboardShortcuts', label: 'Keyboard Shortcuts…', key: 'Mod+Alt+Shift+K', icon: 'keyboard', run: () => keyboardShortcutsDialog(MENUS) },

    // Image
    { id: 'image.desaturate', label: 'Desaturate', key: 'Mod+Shift+U', enabled: hasDoc, run: () => {
      const spec = newSpec('hue-saturation');
      spec.params.saturation = -100;
      adjustNow('Desaturate', spec);
    } },
    { id: 'image.autoTone', label: 'Auto Tone', key: 'Mod+Shift+L', enabled: hasDoc, run: () => adjustNow('Auto Tone', autoLevelsSpec(true)) },
    { id: 'image.autoContrast', label: 'Auto Contrast', key: 'Mod+Alt+Shift+L', enabled: hasDoc, run: () => adjustNow('Auto Contrast', autoLevelsSpec(false)) },
    { id: 'image.size', label: 'Image Size…', key: 'Mod+Alt+I', icon: 'image', enabled: hasDoc, run: () => imageSizeDialog() },
    { id: 'image.canvasSize', label: 'Canvas Size…', key: 'Mod+Alt+C', enabled: hasDoc, run: () => canvasSizeDialog() },
    { id: 'image.rotate180', label: '180°', enabled: hasDoc, run: op((d) => rotateDocument(d, 180)) },
    { id: 'image.rotateCW', label: '90° Clockwise', icon: 'rotate-cw', enabled: hasDoc, run: op((d) => { rotateDocument(d, 90); app.view.fit(); }) },
    { id: 'image.rotateCCW', label: '90° Counter Clockwise', icon: 'rotate-ccw', enabled: hasDoc, run: op((d) => { rotateDocument(d, -90); app.view.fit(); }) },
    { id: 'image.rotateAny', label: 'Arbitrary…', enabled: hasDoc, run: () => rotateDialog() },
    { id: 'image.flipH', label: 'Flip Canvas Horizontal', icon: 'flip-h', enabled: hasDoc, run: op((d) => flipDocument(d, 'h')) },
    { id: 'image.flipV', label: 'Flip Canvas Vertical', icon: 'flip-v', enabled: hasDoc, run: op((d) => flipDocument(d, 'v')) },
    { id: 'image.crop', label: 'Crop to Selection', icon: 'crop', enabled: hasSel, run: op((d) => { cropToSelection(d); app.view.fit(); }) },
    { id: 'image.trim', label: 'Trim Transparent Pixels', enabled: hasDoc, run: op((d) => { trimDocument(d, 'transparent'); app.view.fit(); }) },
    { id: 'image.trimTL', label: 'Trim Top Left Color', enabled: hasDoc, run: op((d) => { trimDocument(d, 'top-left'); app.view.fit(); }) },
    { id: 'image.trimBR', label: 'Trim Bottom Right Color', enabled: hasDoc, run: op((d) => { trimDocument(d, 'bottom-right'); app.view.fit(); }) },
    { id: 'image.flatten', label: 'Flatten Image', enabled: hasDoc, run: op((d) => flattenImage(d)) },
    { id: 'pixel.paletteSwap', label: 'Palette Swap…', icon: 'color', enabled: rasterActive, run: () => paletteSwapDialog() },
    { id: 'pixel.colorRamp', label: 'Color Ramp…', icon: 'color', run: () => colorRampDialog() },
    { id: 'pixel.colorCycle', label: 'Color Cycle…', icon: 'color', enabled: rasterActive, run: () => colorCycleDialog() },
    { id: 'pixel.lospec', label: 'Get Palette from Lospec…', icon: 'palette', run: () => lospecDialog() },
    { id: 'pixel.scale2', label: 'Scale 200% (Hard Pixels)', enabled: hasDoc, run: scaleBy(2) },
    { id: 'pixel.scale3', label: 'Scale 300% (Hard Pixels)', enabled: hasDoc, run: scaleBy(3) },
    { id: 'pixel.scale4', label: 'Scale 400% (Hard Pixels)', enabled: hasDoc, run: scaleBy(4) },
    { id: 'pixel.scaleHalf', label: 'Scale 50% (Hard Pixels)', enabled: hasDoc, run: scaleBy(0.5) },
    { id: 'pixel.exportFont', label: 'Export Bitmap Font…', icon: 'text', enabled: hasDoc, run: op((d) => bitmapFontDialog(d)) },
    { id: 'pixel.exportTiled', label: 'Export for Tiled…', icon: 'tile', enabled: hasDoc, run: op((d) => tiledExportDialog(d)) },
    { id: 'pixel.scale2x', label: 'Scale2x (Smooth Edges)', enabled: hasDoc, run: op((d) => { smartScale(d, 2); app.view.fit(); }) },
    { id: 'pixel.scale3x', label: 'Scale3x (Smooth Edges)', enabled: hasDoc, run: op((d) => { smartScale(d, 3); app.view.fit(); }) },

    // Layer
    { id: 'layer.new', label: 'New Layer', key: 'Mod+Shift+N', icon: 'layer-add', enabled: hasDoc, run: op((d) => newLayer(d)) },
    { id: 'layer.duplicate', label: 'Duplicate Layer', icon: 'duplicate', enabled: hasLayer, run: op((d) => duplicateActive(d)) },
    { id: 'layer.viaCopy', label: 'Layer via Copy', key: 'Mod+J', enabled: hasLayer, run: op((d) => layerVia(d, false)) },
    { id: 'layer.viaCut', label: 'Layer via Cut', key: 'Mod+Shift+J', enabled: hasSel, run: op((d) => layerVia(d, true)) },
    { id: 'layer.delete', label: 'Delete Layer', icon: 'layer-delete', enabled: () => !!app.doc?.active && blockOf(app.doc.layers, app.doc.active).length < app.doc.layers.length, run: op((d) => deleteActive(d)) },
    { id: 'layer.properties', label: 'Rename Layer…', enabled: hasLayer, run: renameLayer },
    // layer groups and clipping masks
    { id: 'layer.newGroup', label: 'New Group', icon: 'folder-add', enabled: hasDoc, run: op((d) => newGroup(d)) },
    { id: 'layer.group', label: 'Group Layers', key: 'Mod+G', icon: 'folder', enabled: hasLayer, run: op((d) => groupLayers(d)) },
    { id: 'layer.ungroup', label: 'Ungroup Layers', key: 'Mod+Shift+G', enabled: groupActive, run: op((d) => ungroupLayers(d)) },
    { id: 'layer.effects', label: 'Layer Effects…', icon: 'fx', enabled: () => hasLayer() && !isAdjustment(), run: () => layerEffectsDialog() },
    { id: 'layer.clip', label: 'Create Clipping Mask', icon: 'clip', enabled: canClip, run: layerOp((d, l) => createClippingMask(d, l)) },
    { id: 'layer.unclip', label: 'Release Clipping Mask', icon: 'clip', enabled: () => !!app.doc?.active?.clip, run: layerOp((d, l) => releaseClippingMask(d, l)) },
    {
      id: 'layer.editAdjustment',
      label: 'Adjustment Settings…',
      icon: 'adjust',
      enabled: isAdjustment,
      run: () => {
        const l = app.doc?.active;
        return l?.kind === 'adjustment' ? editAdjustmentLayer(l as AdjustmentLayer) : undefined;
      },
    },
    { id: 'layer.mask.auto', label: 'Add Layer Mask', icon: 'mask', enabled: () => hasLayer() && !hasMask(), run: layerOp((d, l) => addMask(d, l, d.selection.active ? 'selection' : 'reveal')) },
    { id: 'layer.mask.reveal', label: 'Reveal All', enabled: () => hasLayer() && !hasMask(), run: maskOp('reveal') },
    { id: 'layer.mask.hide', label: 'Hide All', enabled: () => hasLayer() && !hasMask(), run: maskOp('hide') },
    { id: 'layer.mask.selection', label: 'Reveal Selection', enabled: () => hasSel() && hasLayer() && !hasMask(), run: maskOp('selection') },
    { id: 'layer.mask.hideSelection', label: 'Hide Selection', enabled: () => hasSel() && hasLayer() && !hasMask(), run: maskOp('hide-selection') },
    {
      id: 'layer.mask.target',
      label: 'Paint on Mask',
      key: 'Mod+\\',
      enabled: hasMask,
      checked: () => !!app.doc?.editMask,
      run: layerOp((d, l) => {
        if (!l.mask) return;
        if (l.kind === 'adjustment' || l.kind === 'group') {
          toast(`${l.kind === 'group' ? 'Groups' : 'Adjustment layers'} can only be painted through their mask.`);
          return;
        }
        d.editMask = !d.editMask;
        d.events.emit('active', undefined);
        d.events.emit('layers', undefined);
      }),
    },
    {
      id: 'layer.mask.toggle',
      label: 'Disable Layer Mask',
      enabled: hasMask,
      run: layerOp((d, l) => toggleMask(d, l)),
    },
    { id: 'layer.mask.invert', label: 'Invert Mask', enabled: hasMask, run: layerOp((d, l) => invertMask(d, l)) },
    { id: 'layer.mask.apply', label: 'Apply Layer Mask', enabled: () => hasMask() && rasterActive(), run: layerOp((d, l) => applyMask(d, l)) },
    { id: 'layer.mask.delete', label: 'Delete Layer Mask', enabled: hasMask, run: layerOp((d, l) => deleteMask(d, l)) },
    { id: 'layer.mask.load', label: 'Load Mask as Selection', enabled: hasMask, run: layerOp((d, l) => selectionFromLayer(d, l, true)) },
    { id: 'layer.selectPixels', label: 'Select Layer Pixels', enabled: () => rasterActive() || groupActive(), run: layerOp((d, l) => selectionFromLayer(d, l, false)) },
    { id: 'layer.rasterize', label: 'Rasterize Type', enabled: isText, run: layerOp((d, l) => rasterizeLayer(d, l)) },
    { id: 'layer.front', label: 'Bring to Front', key: 'Mod+Shift+]', enabled: hasLayer, run: arrange('front') },
    { id: 'layer.forward', label: 'Bring Forward', key: 'Mod+]', enabled: hasLayer, run: arrange('forward') },
    { id: 'layer.backward', label: 'Send Backward', key: 'Mod+[', enabled: hasLayer, run: arrange('backward') },
    { id: 'layer.back', label: 'Send to Back', key: 'Mod+Shift+[', enabled: hasLayer, run: arrange('back') },
    { id: 'layer.selectAbove', label: 'Select Layer Above', key: 'Alt+]', enabled: hasLayer, run: () => selectNeighbour(1) },
    { id: 'layer.selectBelow', label: 'Select Layer Below', key: 'Alt+[', enabled: hasLayer, run: () => selectNeighbour(-1) },
    {
      id: 'layer.lock',
      label: 'Lock Layer',
      icon: 'lock',
      enabled: hasLayer,
      checked: () => !!app.doc?.active?.locked,
      run: layerOp((d, l) => d.updateProps(l, { locked: !l.locked }, l.locked ? 'Unlock Layer' : 'Lock Layer')),
    },
    {
      id: 'layer.alphaLock',
      label: 'Lock Transparent Pixels',
      key: '/',
      enabled: rasterActive,
      checked: () => {
        const l = app.doc?.active;
        return isRaster(l ?? null) && !!(l as RasterLayer).alphaLocked;
      },
      run: layerOp((d, l) => {
        if (!isRaster(l)) return;
        d.updateProps(l, { alphaLocked: !l.alphaLocked }, l.alphaLocked ? 'Unlock Transparency' : 'Lock Transparency');
      }),
    },
    {
      id: 'layer.toggleVisible',
      label: 'Hide Layer',
      key: 'Mod+,',
      enabled: hasLayer,
      run: layerOp((d, l) => d.updateProps(l, { visible: !l.visible }, l.visible ? 'Hide Layer' : 'Show Layer')),
    },
    { id: 'layer.mergeDown', label: 'Merge Down', key: 'Mod+E', icon: 'merge', enabled: hasLayer, run: op((d) => (isGroup(d.active) ? mergeGroup(d) : mergeDown(d))) },
    { id: 'layer.mergeVisible', label: 'Merge Visible', key: 'Mod+Shift+E', enabled: hasDoc, run: op((d) => mergeVisible(d)) },

    // Select
    { id: 'select.all', label: 'All', key: 'Mod+A', icon: 'select', enabled: hasDoc, run: op((d) => d.changeSelection('Select All', (s) => s.selectAll())) },
    {
      id: 'select.deselect',
      label: 'Deselect',
      key: 'Mod+D',
      enabled: hasSel,
      run: op((d) => {
        const snap = d.selection.snapshot();
        if (snap) lastSelection.set(d, { snap, w: d.width, h: d.height });
        d.changeSelection('Deselect', (s) => s.clear());
      }),
    },
    {
      id: 'select.reselect',
      label: 'Reselect',
      key: 'Mod+Shift+D',
      enabled: () => !!app.doc && lastSelection.has(app.doc),
      run: op((d) => {
        const last = lastSelection.get(d);
        if (!last) return;
        if (last.w !== d.width || last.h !== d.height) throw new OpError('The canvas size changed since that selection was made.');
        d.changeSelection('Reselect', (s) => s.restore(last.snap));
      }),
    },
    { id: 'select.inverse', label: 'Inverse', key: 'Mod+Shift+I', enabled: hasSel, run: op((d) => d.changeSelection('Select Inverse', (s) => s.invert())) },
    { id: 'select.expand', label: 'Expand…', enabled: hasSel, run: () => modifySelection('expand') },
    { id: 'select.contract', label: 'Contract…', enabled: hasSel, run: () => modifySelection('contract') },
    { id: 'select.feather', label: 'Feather…', key: 'Shift+F6', enabled: hasSel, run: () => modifySelection('feather') },
    { id: 'select.border', label: 'Border…', enabled: hasSel, run: () => modifySelection('border') },
    { id: 'select.smooth', label: 'Smooth…', enabled: hasSel, run: () => modifySelection('smooth') },
    {
      id: 'select.showEdges',
      label: 'Show Selection Edges',
      key: 'Mod+H',
      checked: () => settings.showSelectionEdges,
      run: () => {
        settings.showSelectionEdges = !settings.showSelectionEdges;
        emitSettings();
      },
    },

    // Filter
    {
      id: 'filter.repeat',
      label: 'Repeat Last Filter',
      key: 'Mod+F',
      icon: 'filter',
      enabled: () => hasDoc() && lastFilterLabel() !== null,
      run: () => repeatFilter(),
    },

    // View
    { id: 'view.zoomIn', label: 'Zoom In', key: 'Mod+=', keys: ['Mod+Shift+='], icon: 'zoom-in', enabled: hasDoc, run: () => app.view.zoomStep(1) },
    { id: 'view.zoomOut', label: 'Zoom Out', key: 'Mod+-', keys: ['Mod+Shift+-'], icon: 'zoom-out', enabled: hasDoc, run: () => app.view.zoomStep(-1) },
    { id: 'view.fit', label: 'Fit on Screen', key: 'Mod+0', icon: 'fit', enabled: hasDoc, run: () => app.view.fit() },
    { id: 'view.actual', label: '100%', key: 'Mod+1', enabled: hasDoc, run: () => app.view.actualPixels() },
    { id: 'view.zoom800', label: '800%', key: 'Mod+8', enabled: hasDoc, run: () => app.view.zoomAt(8) },
    {
      id: 'view.pixelGrid',
      label: 'Pixel Grid',
      key: "Mod+'",
      icon: 'grid',
      checked: () => settings.pixelGrid,
      run: () => {
        settings.pixelGrid = !settings.pixelGrid;
        emitSettings();
        if (settings.pixelGrid && app.doc && app.view.zoom < settings.pixelGridMinZoom) {
          toast(`The pixel grid shows from ${Math.round(settings.pixelGridMinZoom * 100)}% zoom.`, 'info', 2200);
        }
      },
    },
    {
      id: 'view.tileGrid',
      label: 'Tile Grid',
      key: "Mod+Shift+'",
      icon: 'tile',
      checked: () => settings.tileGrid,
      run: () => {
        settings.tileGrid = !settings.tileGrid;
        emitSettings();
      },
    },
    { id: 'view.tileSize', label: 'Tile Grid Size…', run: () => tileSizeDialog() },
    {
      id: 'view.wrapPaint',
      label: 'Wrap Strokes at Tile Edges',
      icon: 'tile',
      // it only does something in Tile Preview
      enabled: () => !!app.doc?.view.tilePreview,
      checked: () => settings.wrapPaint,
      run: () => {
        settings.wrapPaint = !settings.wrapPaint;
        emitSettings();
        toast(settings.wrapPaint ? 'In Tile Preview, strokes and fills that cross an edge wrap to the other side.' : 'Strokes stop at the tile edges.', 'info', 3200);
      },
    },
    {
      id: 'view.tilePreview',
      label: 'Tile Preview',
      key: 'Mod+Shift+T',
      icon: 'tile',
      // a setting of each document, so a tile's preview doesn't follow you into the next sprite
      enabled: hasDoc,
      checked: () => !!app.doc?.view.tilePreview,
      run: () => {
        const d = app.doc;
        if (!d) return;
        d.view.tilePreview = !d.view.tilePreview;
        emitSettings();
        // the copies sit around the canvas: make room for them the first time
        if (d.view.tilePreview && app.view.zoom * Math.max(d.width, d.height) > Math.min(app.view.w, app.view.h) * 0.6) app.view.fitTiles();
      },
    },
    { id: 'view.panels', label: 'Hide Panels', key: 'Tab', checked: () => shellHooks.panelsHidden(), run: () => shellHooks.togglePanels() },
    { id: 'view.resetLayout', label: 'Reset Panel Layout', run: () => shellHooks.resetLayout() },
    {
      id: 'view.fullscreen',
      label: 'Full Screen',
      key: 'F11',
      checked: () => !!document.fullscreenElement,
      run: async () => {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      },
    },
    {
      id: 'view.perfHud',
      label: 'Performance Overlay',
      checked: () => settings.perfHud,
      run: () => {
        settings.perfHud = !settings.perfHud;
        emitSettings();
      },
    },
    { id: 'window.nextDoc', label: 'Next Document', key: 'Mod+Tab', enabled: () => app.docs.length > 1, run: () => cycleDoc(1) },
    { id: 'window.prevDoc', label: 'Previous Document', key: 'Mod+Shift+Tab', enabled: () => app.docs.length > 1, run: () => cycleDoc(-1) },

    // Animation
    {
      id: 'anim.play',
      label: 'Play',
      key: 'Enter',
      icon: 'play',
      enabled: () => (app.doc?.frames.length ?? 0) > 1,
      checked: () => player.playing,
      run: () => player.toggle(),
    },
    { id: 'anim.first', label: 'First Frame', key: 'Home', icon: 'frame-first', enabled: hasDoc, run: () => goFrame(0) },
    { id: 'anim.prev', label: 'Previous Frame', key: ',', icon: 'frame-prev', enabled: hasDoc, run: () => stepFrame(-1) },
    { id: 'anim.next', label: 'Next Frame', key: '.', icon: 'frame-next', enabled: hasDoc, run: () => stepFrame(1) },
    { id: 'anim.last', label: 'Last Frame', key: 'End', icon: 'frame-last', enabled: hasDoc, run: () => goFrame((app.doc?.frames.length ?? 1) - 1) },
    { id: 'anim.newFrame', label: 'New Frame', key: 'Alt+N', icon: 'frame-add', enabled: hasDoc, run: op((d) => newFrame(d, true)) },
    { id: 'anim.newEmptyFrame', label: 'New Empty Frame', key: 'Alt+Shift+N', icon: 'frame-empty', enabled: hasDoc, run: op((d) => newFrame(d, false)) },
    {
      id: 'anim.deleteFrame',
      label: 'Delete Frame',
      key: 'Alt+C',
      icon: 'trash',
      enabled: () => (app.doc?.frames.length ?? 0) > 1,
      run: op((d) => {
        player.stop();
        const sel = selectedFrames(d);
        if (sel.length >= d.frames.length) throw new OpError('An animation needs at least one frame.');
        d.deleteFrames(sel);
        selectFrames(d, d.frameIndex, d.frameIndex);
      }),
    },
    { id: 'anim.duration', label: 'Frame Duration…', icon: 'film', enabled: hasDoc, run: op((d) => frameDurationDialog(d, selectedFrames(d))) },
    {
      id: 'anim.celProps',
      label: 'Cel Properties…',
      enabled: () => isRaster(app.doc?.active ?? null),
      run: op((d) => isRaster(d.active) && celPropertiesDialog(d, d.active, selectedFrames(d))),
    },
    {
      id: 'anim.reverse',
      label: 'Reverse Frames',
      enabled: () => !!app.doc && selectedFrames(app.doc).length > 1,
      run: op((d) => {
        const sel = selectedFrames(d);
        d.reverseFrames(sel[0], sel[sel.length - 1]);
      }),
    },
    {
      id: 'anim.newTag',
      label: 'New Tag…',
      key: 'Alt+T',
      icon: 'tag',
      enabled: hasDoc,
      run: op((d) => {
        const sel = selectedFrames(d);
        return tagDialog(d, null, [sel[0], sel[sel.length - 1]]);
      }),
    },
    { id: 'anim.tagProps', label: 'Tag Properties…', enabled: () => !!app.doc?.tagAt(), run: op((d) => d.tagAt() && tagDialog(d, d.tagAt())) },
    { id: 'anim.mirrorTag', label: 'Mirror Tag…', icon: 'flip-h', enabled: () => !!app.doc?.tagAt(), run: op((d) => d.tagAt() && mirrorTagDialog(d, d.tagAt()!)) },
    { id: 'anim.addMoves', label: 'Add Character Moves…', icon: 'character', enabled: hasDoc, run: () => characterDialog('add') },
    { id: 'slice.new', label: 'New Slice…', icon: 'slice', enabled: hasDoc, run: () => newSliceDialog(app.doc!) },
    { id: 'slice.manage', label: 'Slices…', enabled: hasDoc, run: () => slicesDialog(app.doc!) },
    { id: 'slice.duplicate', label: 'Duplicate Slice', icon: 'duplicate', enabled: () => !!app.doc?.slices.length, run: op((d) => duplicateSliceCommand(d)) },
    { id: 'slice.copyBox', label: 'Copy Slice Box', icon: 'copy', enabled: () => !!app.doc?.slices.length, run: op((d) => copySliceBoxCommand(d)) },
    { id: 'slice.pasteBox', label: 'Paste Slice Box', icon: 'paste', enabled: () => !!app.doc?.slices.length && sliceBoxCopied(), run: op((d) => pasteSliceBoxCommand(d)) },
    {
      id: 'view.slices',
      label: 'Show Slices',
      checked: () => settings.showSlices,
      run: () => {
        settings.showSlices = !settings.showSlices;
        emitSettings();
      },
    },
    {
      id: 'anim.onion',
      label: 'Onion Skin',
      key: 'F3',
      icon: 'onion',
      checked: () => settings.onion.on,
      run: () => {
        settings.onion.on = !settings.onion.on;
        emitSettings();
        app.view?.requestMain();
        if (settings.onion.on && app.doc && app.doc.frames.length < 2) toast('Onion skin shows the frames before and after this one: add a frame first (Alt+N).', 'info', 3000);
      },
    },
    { id: 'anim.onionSettings', label: 'Onion Skin Settings…', run: () => onionDialog() },
    {
      id: 'anim.playTag',
      label: 'Loop Current Tag',
      icon: 'loop',
      checked: () => settings.playTag,
      run: () => {
        settings.playTag = !settings.playTag;
        emitSettings();
      },
    },
    {
      id: 'anim.timeline',
      label: 'Timeline',
      icon: 'film',
      enabled: hasDoc,
      checked: () => timelineShown(app.doc),
      run: () => {
        const d = app.doc;
        if (!d) return;
        d.view.timeline = !timelineShown(d);
        d.events.emit('frames', undefined);
      },
    },
    {
      id: 'layer.reference',
      label: 'Reference Layer',
      enabled: rasterActive,
      checked: () => !!app.doc?.active?.reference,
      run: op((d) => {
        const l = d.active;
        if (!isRaster(l)) throw new OpError('Select a pixel layer first.');
        const on = !l.reference;
        d.updateProps(l, { reference: on }, on ? 'Make Reference Layer' : 'Make Normal Layer');
        toast(on ? `"${l.name}" is a reference layer now: it shows while you draw and never exports.` : `"${l.name}" is a normal layer again and exports with the rest.`, 'info', 3200);
      }),
    },
    {
      id: 'anim.shared',
      label: 'Same on All Frames',
      icon: 'pin',
      enabled: rasterActive,
      checked: () => {
        const l = app.doc?.active;
        return isRaster(l) && !l.animated;
      },
      run: rasterOp((d, l) => {
        d.setLayerAnimated(l, !l.animated);
        toast(l.animated ? `"${l.name}" now has its own pixels on each frame.` : `"${l.name}" now shows the same pixels on every frame.`, 'info', 2600);
      }),
    },
    {
      id: 'anim.filtersAllFrames',
      label: 'Filters on All Frames',
      icon: 'filter',
      checked: () => filtersAllFrames(),
      run: () => {
        setFiltersAllFrames(!filtersAllFrames());
        toast(
          filtersAllFrames() ? 'Filters and adjustments now change the layer on every frame.' : 'Filters and adjustments now change the current frame only.',
          'info',
          2600,
        );
      },
    },
    { id: 'anim.exportSheet', label: 'Export Sprite Sheet…', key: 'Mod+Alt+E', icon: 'sheet', enabled: hasDoc, run: op((d) => spriteSheetDialog(d)) },
    { id: 'anim.exportGif', label: 'Export Animation…', key: 'Mod+Alt+G', icon: 'gif', enabled: hasDoc, run: op((d) => gifDialog(d)) },
    { id: 'anim.exportFrames', label: 'Export Frames as PNGs…', icon: 'film', enabled: hasDoc, run: op((d) => pngSequenceDialog(d)) },
    { id: 'anim.importSheet', label: 'Import Sprite Sheet…', icon: 'sheet', run: () => importSheetDialog() },

    // Help
    { id: 'help.shortcuts', label: 'Keyboard Shortcuts', key: 'F1', icon: 'keyboard', run: () => shortcutsDialog() },
    { id: 'help.tutorials', label: 'Open Tutorials', key: 'Shift+F1', icon: 'book', run: () => openTutorials() },
    { id: 'help.commandPalette', label: 'Command Palette…', key: 'Mod+Shift+P', icon: 'zoom', run: () => openCommandPalette(MENUS, whyOff) },
    { id: 'image.restorePixelSize', label: 'Restore Pixel Size…', icon: 'grid', enabled: hasDoc, run: () => restorePixelSizeDialog() },
    { id: 'anim.alignFrames', label: 'Align Frames…', icon: 'move', enabled: hasDoc, run: () => alignFramesDialog() },
    { id: 'view.valueCheck', label: 'Value Check', key: 'Mod+Shift+Y', icon: 'adjust', enabled: hasDoc, checked: () => !!app.view?.checks.value, run: () => app.view.toggleCheck('value') },
    { id: 'view.silhouetteCheck', label: 'Silhouette Check', key: 'Mod+Alt+Y', icon: 'character', enabled: hasDoc, checked: () => !!app.view?.checks.silhouette, run: () => app.view.toggleCheck('silhouette') },
    { id: 'view.flipView', label: 'Flip View', key: 'Mod+Shift+H', icon: 'flip-h', enabled: hasDoc, checked: () => !!app.view?.checks.flip, run: () => app.view.toggleCheck('flip') },
    { id: 'view.tileIso', label: 'Isometric Tile Grid', icon: 'tile', checked: () => settings.tileIso, run: () => toggleTileIso() },
    { id: 'help.about', label: 'About Maginetic', icon: 'info', run: () => aboutDialog() },
    { id: 'help.project', label: 'Project Page', run: () => platform.openExternal(REPO) },
    { id: 'help.issues', label: 'Report a Problem', run: () => platform.openExternal(`${REPO}/issues`) },
    { id: 'help.uninstall', label: 'Uninstall Maginetic…', icon: 'trash', run: () => uninstallDialog() },
  ];
  list.push(...guideCommands());

  for (const t of ADJ_ORDER) {
    const def = ADJ_DEFS[t];
    const dots = def.controls.length ? '…' : '';
    list.push({ id: `image.adj.${t}`, label: `${def.label}${dots}`, key: def.key, enabled: hasDoc, run: () => adjustDestructive(t) });
    list.push({ id: `layer.adj.${t}`, label: `${def.label}${dots}`, enabled: hasDoc, run: () => newAdjustmentLayer(t) });
  }
  for (const f of FILTERS) list.push({ id: `filter.${f.id}`, label: filterLabel(f), key: f.key, enabled: hasDoc, run: () => runFilter(f) });
  for (const p of PANELS) list.push({ id: `window.${p.id}`, label: p.label, run: () => shellHooks.showPanel(p.id) });
  list.push(...tilemapCommands(() => shellHooks.showPanel('tileset')));
  list.push(...lightCommands());
  list.push(...colorWheelCommands(() => shellHooks.showPanel('color')));
  list.push(...canvasCommands());
  list.push(...terrainCommands(() => shellHooks.showPanel('tileset')));
  list.push(...colorModeCommands(), ...livePaletteCommands(app));
  list.push(...tagGroupCommands());
  list.push(...exportCommands());
  list.push(...celLinkCommands());
  list.push(...pixelRatioCommands());

  defineCommands(list);
}

// ---------- menus ----------

const sep: MenuItem = { sep: true };

/** Adjustment types in menu order, with separators between families. */
const ADJ_MENU: (AdjustmentType | null)[] = [
  'brightness-contrast',
  'levels',
  'curves',
  'exposure',
  null,
  'vibrance',
  'hue-saturation',
  'color-balance',
  'black-white',
  'photo-filter',
  'channel-mixer',
  null,
  'invert',
  'posterize',
  'threshold',
  'gradient-map',
];

const adjItems = (prefix: 'image.adj' | 'layer.adj') => ADJ_MENU.map((t) => (t ? item(`${prefix}.${t}`) : sep));

function recentItems(): MenuItem[] {
  if (!settings.recent.length) return [{ label: 'No recent files', disabled: true }];
  return [
    ...settings.recent.map((r) => ({ label: r.name, action: () => void openPath(r.path) })),
    sep,
    {
      label: 'Clear Recent Files',
      action: () => {
        settings.recent = [];
        saveSettings();
        app.events.emit('docs', undefined);
      },
    },
  ];
}

/** New frame after the current one; shows the timeline the first time a document gets frames. */
function newFrame(d: Doc, copy: boolean) {
  player.stop();
  d.addFrame(copy);
  selectFrames(d, d.frameIndex, d.frameIndex);
  if (d.view.timeline === false) {
    d.view.timeline = true;
    d.events.emit('frames', undefined);
  }
}

const symmetryItems = (): MenuItem[] => SYMMETRY.map((s) => ({ label: s.label, checked: () => settings.symmetry === s.id, action: () => setSymmetry(s.id) }));

const filterGroup = (g: string): MenuItem[] => FILTERS.filter((f) => f.group === g).map((f) => item(`filter.${f.id}`));

export interface MenuDef {
  id: string;
  label: string;
  items: () => MenuItem[];
}

export const MENUS: MenuDef[] = [
  {
    id: 'file',
    label: 'File',
    items: () => [
      item('file.new'),
      item('file.newTemplate'),
      item('file.newCharacter'),
      item('file.open'),
      { label: 'Open Recent', submenu: recentItems, hidden: !isElectron },
      sep,
      item('file.close'),
      item('file.closeAll'),
      sep,
      item('file.save'),
      item('file.saveAs'),
      item('file.revert', { hidden: !isElectron }),
      sep,
      item('file.place'),
      item('file.export'),
      item('file.quickExport'),
      { label: 'Export', icon: 'export', submenu: exportItems },
      sep,
      item('file.showInFolder', { hidden: !isElectron }),
      item('file.recover'),
      sep,
      item('file.exit', { hidden: !isElectron }),
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    items: () => [
      item('edit.undo', { label: undoLabel() }),
      item('edit.redo', { label: redoLabel() }),
      sep,
      item('edit.cut'),
      item('edit.copy'),
      item('edit.copyMerged'),
      item('edit.paste'),
      item('edit.pasteInPlace'),
      item('edit.pasteNewDoc'),
      item('edit.newFromSelection'),
      item('edit.newFromSelectionMerged'),
      item('edit.clear'),
      sep,
      item('edit.fill'),
      item('edit.fillFg'),
      item('edit.fillBg'),
      item('edit.stroke'),
      sep,
      item('edit.defineBrush'),
      item('edit.defineBrushFrames'),
      item('edit.defineBrushGrid'),
      item('edit.defineBrushTiles', { hidden: !app.doc?.activeRaster?.tilemap }),
      item('edit.importBrushes'),
      item('edit.importBrushFolder'),
      item('edit.exportBrushSet'),
      sep,
      item('edit.freeTransform'),
      {
        label: 'Transform',
        submenu: () => [...transformModeItems(), sep, item('layer.flipH'), item('layer.flipV'), sep, item('layer.rotateCW'), item('layer.rotateCCW'), item('layer.rotate180')],
      },
      sep,
      item('edit.keyboardShortcuts'),
      item('edit.prefs'),
    ],
  },
  {
    id: 'image',
    label: 'Image',
    items: () => [
      { label: 'Mode', icon: 'palette', submenu: () => colorModeItems() },
      { label: 'Adjustments', icon: 'adjust', submenu: () => [...adjItems('image.adj'), sep, item('image.desaturate')] },
      item('image.autoTone'),
      item('image.autoContrast'),
      item('pixel.paletteSwap'),
      sep,
      item('image.size'),
      item('image.canvasSize'),
      item('image.restorePixelSize'),
      { label: 'Pixel Aspect Ratio', icon: 'grid', submenu: () => pixelRatioItems() },
      {
        label: 'Image Rotation',
        submenu: () => [item('image.rotate180'), item('image.rotateCW'), item('image.rotateCCW'), item('image.rotateAny'), sep, item('image.flipH'), item('image.flipV')],
      },
      sep,
      item('image.crop'),
      { label: 'Trim', submenu: () => [item('image.trim'), item('image.trimTL'), item('image.trimBR')] },
      sep,
      item('image.flatten'),
    ],
  },
  {
    id: 'layer',
    label: 'Layer',
    items: () => {
      const l = app.doc?.active;
      return [
        item('layer.new'),
        item('layer.newGroup'),
        item('layer.newTilemap'),
        item('layer.newTerrain'),
        { label: 'New Adjustment Layer', icon: 'adjust', submenu: () => adjItems('layer.adj') },
        item('layer.viaCopy'),
        item('layer.viaCut'),
        sep,
        item('layer.duplicate', { label: groupActive() ? 'Duplicate Group' : 'Duplicate Layer' }),
        item('layer.delete', { label: groupActive() ? 'Delete Group' : 'Delete Layer' }),
        item('layer.properties'),
        item('layer.editAdjustment', { hidden: !isAdjustment() }),
        item('layer.effects'),
        sep,
        {
          label: 'Layer Mask',
          icon: 'mask',
          submenu: () => [
            item('layer.mask.auto'),
            item('layer.mask.reveal'),
            item('layer.mask.hide'),
            item('layer.mask.selection'),
            item('layer.mask.hideSelection'),
            sep,
            item('layer.mask.target'),
            item('layer.mask.toggle', { label: l?.mask && !l.mask.enabled ? 'Enable Layer Mask' : 'Disable Layer Mask' }),
            item('layer.mask.invert'),
            item('layer.mask.apply'),
            item('layer.mask.delete'),
            sep,
            item('layer.mask.load'),
          ],
        },
        l?.clip ? item('layer.unclip') : item('layer.clip'),
        item('layer.selectPixels'),
        item('layer.rasterize', { hidden: !isText() }),
        ...tilemapItems(),
        sep,
        item('layer.group'),
        item('layer.ungroup'),
        {
          label: 'Arrange',
          submenu: () => [item('layer.front'), item('layer.forward'), item('layer.backward'), item('layer.back'), sep, item('layer.selectAbove'), item('layer.selectBelow')],
        },
        item('layer.toggleVisible', { label: l && !l.visible ? 'Show Layer' : 'Hide Layer' }),
        item('layer.lock'),
        item('layer.alphaLock'),
        item('anim.shared'),
        item('anim.continuous'),
        item('layer.reference'),
        sep,
        item('layer.mergeDown', { label: mergeLabel() }),
        item('layer.mergeVisible'),
        item('image.flatten'),
      ];
    },
  },
  {
    id: 'select',
    label: 'Select',
    items: () => [
      item('select.all'),
      item('select.deselect'),
      item('select.reselect'),
      item('select.inverse'),
      sep,
      { label: 'Modify', submenu: () => [item('select.expand'), item('select.contract'), item('select.feather'), item('select.border'), item('select.smooth')] },
      item('layer.selectPixels', { label: 'Load from Layer' }),
      item('layer.mask.load'),
      sep,
      item('select.showEdges'),
    ],
  },
  {
    id: 'filter',
    label: 'Filter',
    items: () => {
      const last = lastFilterLabel();
      return [
        item('filter.repeat', { label: last ? `Repeat ${last}` : 'Repeat Last Filter' }),
        sep,
        ...FILTER_GROUPS.filter((g) => g !== 'Pixel Art').map((g) => ({ label: g, submenu: () => filterGroup(g) })),
        sep,
        { label: 'Pixel Art', icon: 'dither', submenu: () => filterGroup('Pixel Art') },
      ];
    },
  },
  {
    id: 'pixel',
    label: 'Pixel',
    items: () => [
      item('view.pixelGrid'),
      item('view.tileGrid'),
      item('view.tileSize'),
      item('view.tileIso'),
      item('view.tilePreview'),
      item('view.wrapPaint'),
      { label: 'Symmetry', icon: 'symmetry', submenu: symmetryItems },
      {
        label: 'Slices',
        icon: 'slice',
        submenu: () => [item('slice.new'), item('slice.manage'), sep, item('slice.duplicate'), item('slice.copyBox'), item('slice.pasteBox'), sep, item('view.slices')],
      },
      sep,
      item('pixel.paletteSwap'),
      item('pixel.colorRamp'),
      item('pixel.lospec'),
      item('pixel.colorCycle'),
      { label: 'Color Picker', icon: 'color', submenu: () => colorPickerItems() },
      sep,
      ...filterGroup('Pixel Art'),
      item('filter.mosaic'),
      sep,
      ...lightItems(),
      sep,
      item('pixel.scale2'),
      item('pixel.scale3'),
      item('pixel.scale4'),
      item('pixel.scaleHalf'),
      item('pixel.scale2x'),
      item('pixel.scale3x'),
      item('image.restorePixelSize'),
      sep,
      item('pixel.exportTiled'),
      item('pixel.exportGodotTiles'),
      item('pixel.exportFont'),
      item('anim.exportFrames'),
      item('file.export', { label: 'Export Scaled…' }),
    ],
  },
  {
    id: 'anim',
    label: 'Animation',
    items: () => [
      item('anim.play', { label: player.playing ? 'Stop' : 'Play', icon: player.playing ? 'stop' : 'play', checked: undefined }),
      item('anim.first'),
      item('anim.prev'),
      item('anim.next'),
      item('anim.last'),
      sep,
      item('anim.newFrame'),
      item('anim.newEmptyFrame'),
      item('anim.deleteFrame'),
      item('anim.duration'),
      item('anim.celProps'),
      item('anim.reverse'),
      item('anim.alignFrames'),
      sep,
      ...celLinkItems(),
      framesAndCelsMenu(),
      sep,
      item('anim.addMoves'),
      item('anim.newTag'),
      item('anim.tagProps'),
      item('anim.mirrorTag'),
      { label: 'Tag Group', icon: 'tag-group', submenu: tagGroupItems },
      item('anim.playTag'),
      sep,
      item('anim.onion'),
      item('anim.onionSettings'),
      item('anim.shared'),
      item('anim.filtersAllFrames'),
      sep,
      item('anim.exportSheet'),
      item('anim.exportGif'),
      item('anim.exportFrames'),
      item('anim.importSheet'),
      sep,
      item('anim.timeline'),
    ],
  },
  {
    id: 'view',
    label: 'View',
    items: () => [
      item('view.zoomIn'),
      item('view.zoomOut'),
      item('view.fit'),
      item('view.actual'),
      item('view.zoom800'),
      sep,
      item('view.pixelGrid'),
      item('view.tileGrid'),
      item('view.tilePreview'),
      item('select.showEdges'),
      item('view.slices'),
      { label: 'Symmetry', icon: 'symmetry', submenu: symmetryItems },
      sep,
      ...guideItems(),
      sep,
      item('view.valueCheck'),
      item('view.silhouetteCheck'),
      item('view.flipView'),
      sep,
      { label: 'Theme', submenu: () => THEMES.map((t) => ({ label: t.label, checked: () => settings.theme === t.id, action: () => setTheme(t.id) })) },
      item('view.fullscreen'),
      item('view.perfHud'),
    ],
  },
  {
    id: 'window',
    label: 'Window',
    items: () => [
      ...PANELS.map((p) => item(`window.${p.id}`)),
      item('anim.timeline'),
      sep,
      item('view.panels'),
      item('view.resetLayout'),
      sep,
      item('window.nextDoc'),
      item('window.prevDoc'),
      ...(app.docs.length ? [sep] : []),
      ...app.docs.map((d) => ({ label: d.dirty ? `${d.name} •` : d.name, checked: () => app.doc === d, action: () => app.setDoc(d) })),
    ],
  },
  {
    id: 'learn',
    label: 'Tutorials',
    items: () => [
      item('help.tutorials'),
      // the lessons, a group at a time, ticked once you have been through them
      ...LESSONS.flatMap((l, i) => [
        ...(i === 0 || LESSONS[i - 1].group !== l.group ? [sep] : []),
        { label: l.title, checked: () => isLessonDone(l.id), action: () => openTutorials(l.id) },
      ]),
      sep,
      {
        label: 'Starter Characters',
        icon: 'character',
        submenu: () => STARTERS.map((s) => ({ label: s.label, action: () => openStarter(s.id) })),
      },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    items: () => [
      item('help.commandPalette'),
      item('help.shortcuts'),
      item('help.tutorials'),
      sep,
      item('file.recover'),
      sep,
      item('help.project'),
      item('help.issues'),
      item('help.about'),
      sep,
      item('help.uninstall'),
    ],
  },
];

/** Right-click menu on the canvas. */
export function canvasMenu(): MenuItem[] {
  const d = app.doc;
  if (!d) return [item('file.new'), item('file.open'), item('edit.paste')];
  if (d.selection.active) {
    return [
      item('select.deselect'),
      item('select.inverse'),
      item('select.feather'),
      { label: 'Modify', submenu: () => [item('select.expand'), item('select.contract'), item('select.border'), item('select.smooth')] },
      sep,
      item('layer.viaCopy'),
      item('layer.viaCut'),
      item('edit.copy'),
      item('edit.cut'),
      sep,
      item('edit.fill'),
      item('edit.stroke'),
      item('edit.clear'),
      sep,
      item('edit.freeTransform'),
      item('image.crop'),
    ];
  }
  return [
    item('edit.undo', { label: undoLabel() }),
    item('edit.redo', { label: redoLabel() }),
    sep,
    item('select.all', { label: 'Select All' }),
    item('select.reselect'),
    item('edit.paste'),
    sep,
    item('layer.new'),
    item('layer.duplicate'),
    item('layer.mergeDown'),
    sep,
    item('edit.freeTransform'),
    sep,
    item('view.fit'),
    item('view.actual'),
  ];
}
