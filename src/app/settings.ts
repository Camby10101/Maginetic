// User preferences, persisted to localStorage.
import { ASCII } from '../io/bmfont';
import { debounce } from '../core/events';
import { paletteById } from '../core/palette';
import type { SavedBrush } from '../core/brushes';
import type { Ramp } from '../core/ramp';
import type { CharacterView } from './character';

export type ThemeId = 'studio' | 'retro' | 'mono' | 'neon';
export type Symmetry = 'off' | 'vertical' | 'horizontal' | 'both' | 'diagonal' | 'antidiagonal' | 'diagonals' | 'eight';

export interface RecentFile {
  path: string;
  name: string;
  time: number;
}

export interface Settings {
  theme: ThemeId;
  /** 'system' leaves Windows scaling alone; 'crisp' snaps to whole device pixels; a number is a zoom factor. */
  uiScale: 'system' | 'crisp' | number;
  pixelFonts: 'accents' | 'full';
  checkerSize: number;
  pixelGrid: boolean;
  pixelGridMinZoom: number;
  tileGrid: boolean;
  tileW: number;
  tileH: number;
  /** Draw the tile grid as 2:1 isometric diamonds instead of squares. */
  tileIso: boolean;
  wheelZooms: boolean;
  historyLimit: number;
  autosaveMinutes: number;
  showSelectionEdges: boolean;
  /** Draw slices (hitboxes, pivots, 9-slice panels) over the canvas. */
  showSlices: boolean;
  /** Rulers along the top and left of the canvas, in pixels. */
  rulers: boolean;
  /** Guides show over the canvas; locked, they can't be dragged (new ones still can). */
  showGuides: boolean;
  lockGuides: boolean;
  /**
   * Moves, selections, shapes, crop, Free Transform and slices line up with the lines picked here when they come
   * within a few screen pixels: guides, the grid on show (pixel, tile or tilemap grid), the canvas's edges and middle,
   * and the current frame's slices.
   */
  snap: boolean;
  snapGuides: boolean;
  snapGrid: boolean;
  snapEdges: boolean;
  snapSlices: boolean;
  symmetry: Symmetry;
  recent: RecentFile[];
  swatches: string[];
  palette: string;
  /**
   * Colour ramps arranged by hand, by palette id ('custom' for My Swatches): each a name and its colours, darkest
   * first. A palette with no entry has its ramps found automatically (see app/ramps.ts).
   */
  ramps: Record<string, Ramp[]>;
  /** The Swatches panel shows the palette's ramps as rows (otherwise one grid in palette order). */
  rampRows: boolean;
  /**
   * Live Palette (the Swatches panel's toggle): changing a swatch of My Swatches to another color recolors the active
   * document's pixels of the old color, on every layer and frame. Always on for an Indexed Color document's palette.
   */
  livePalette: boolean;
  fg: string;
  bg: string;
  tool: string;
  toolOptions: Record<string, Record<string, unknown>>;
  collapsed: Record<string, boolean>;
  panelTabs: Record<string, string>;
  hiddenPanels: string[];
  perfHud: boolean;
  lastNew: { w: number; h: number; bg: string; unit: 'px' };
  exportFormat: string;
  exportQuality: number;
  exportScale: number;
  colorMode: 'hsv' | 'rgb';
  /**
   * The colour picker: the HSV square or a wheel (RGB, RYB or normal map), the harmony drawn on the colour wheels, and
   * the wheel's options (see app/colorwheel.ts).
   */
  colorWheel: { view: 'square' | 'wheel'; model: 'rgb' | 'ryb' | 'normal'; harmony: string; discrete: boolean; flipY: boolean };
  /**
   * Onion skin: faint copies of the frames before (red) and after (blue) the current one. With loopTag they come from
   * the tag the current frame is in, wrapping round its ends (Aseprite's "Loop through tag frames"); with front they
   * are drawn over the current frame instead of behind it.
   */
  onion: { on: boolean; before: number; after: number; opacity: number; tint: boolean; loopTag: boolean; front: boolean };
  /** Playback stays inside the tag the current frame is in. */
  playTag: boolean;
  /** Last used sprite sheet export options. Packed sheets can trim frames to their content, store repeated frames once and extrude edges. Any sheet can leave out empty frames (ignoreEmpty), be padded to power-of-two sides (pow2) and be split into a sheet per tag group (splitGroups). */
  sheet: { layout: 'horizontal' | 'vertical' | 'grid' | 'tags' | 'packed'; columns: number; spacing: number; border: number; scale: number; data: 'none' | 'hash' | 'array' | 'godot'; normals: boolean; trim: boolean; merge: boolean; extrude: number; ignoreEmpty: boolean; pow2: boolean; splitGroups: boolean };
  /** Last used animation export options: scale, looping and GIF or animated PNG. */
  gif: { scale: number; loop: boolean; format: 'gif' | 'apng' };
  /** Strokes wrap around the canvas edges while Tile Preview is on. */
  wrapPaint: boolean;
  /** 0.6.0's custom brushes: on the first run of 0.7.0 they move into the brush library (app/brushes.ts). */
  brushes: SavedBrush[];
  /** What the brush, pencil and eraser paint with: a custom brush's id ('' for their own tips) and how it is turned. */
  brush: { id: string; orient: number };
  /** The Preview panel: zoom (0 = fit) and whether it plays. */
  preview: { zoom: number; playing: boolean };
  /** The Light Preview panel's zoom (0 = fit). */
  lightZoom: number;
  /** Last used PNG sequence options: scale, file names by tag or numbered, first number. */
  seq: { scale: number; names: 'tag' | 'number'; start: number };
  /** Last used Export for Tiled options. */
  tiled: { flips: boolean; layers: 'merged' | 'each' };
  /** Last used Export Bitmap Font options. */
  font: { cellW: number; cellH: number; chars: string; mono: boolean; spacing: number; spaceWidth: number; format: 'text' | 'xml'; sample: string };
  /** Last used New Character options: view, sprite size, extra layers and guides. */
  character: { view: CharacterView; w: number; h: number; weapon: boolean; shadow: boolean; guides: boolean; baseBody: boolean };
  /**
   * Shortcuts changed in Edit › Keyboard Shortcuts: every shortcut of each command (by id) or tool ("tool:pencil") that
   * was changed, an empty list for none. The rest keep the shortcuts the code gives them (see app/keymap.ts).
   */
  keymap: Record<string, string[]>;
  /** Last used Export Layers, Tags and Slices options; pattern '' is the split's own (io/exportparts.ts defaultPattern). */
  parts: { split: 'layers' | 'tags' | 'slices' | 'layers-tags' | 'groups'; output: 'frames' | 'sheet'; layout: 'horizontal' | 'grid'; scale: number; trim: boolean; hidden: boolean; pattern: string; start: number };
}

const KEY = 'maginetic.settings';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'studio',
  uiScale: 'system',
  pixelFonts: 'accents',
  checkerSize: 8,
  pixelGrid: true,
  pixelGridMinZoom: 8,
  tileGrid: false,
  tileW: 16,
  tileH: 16,
  tileIso: false,
  wheelZooms: false,
  historyLimit: 60,
  autosaveMinutes: 2,
  showSelectionEdges: true,
  showSlices: true,
  rulers: false,
  showGuides: true,
  lockGuides: false,
  snap: true,
  snapGuides: true,
  snapGrid: false,
  snapEdges: true,
  snapSlices: true,
  symmetry: 'off',
  recent: [],
  swatches: [],
  palette: 'default',
  ramps: {},
  rampRows: true,
  livePalette: false,
  fg: '#000000',
  bg: '#ffffff',
  tool: 'brush',
  toolOptions: {},
  collapsed: {},
  panelTabs: {},
  hiddenPanels: [],
  perfHud: false,
  lastNew: { w: 1920, h: 1080, bg: 'white', unit: 'px' },
  exportFormat: 'png',
  exportQuality: 90,
  exportScale: 1,
  colorMode: 'hsv',
  colorWheel: { view: 'square', model: 'rgb', harmony: 'none', discrete: false, flipY: false },
  onion: { on: false, before: 1, after: 1, opacity: 0.4, tint: true, loopTag: false, front: false },
  playTag: true,
  sheet: { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1, data: 'hash', normals: false, trim: true, merge: true, extrude: 0, ignoreEmpty: false, pow2: false, splitGroups: false },
  gif: { scale: 1, loop: true, format: 'gif' },
  wrapPaint: true,
  brushes: [],
  brush: { id: '', orient: 0 },
  preview: { zoom: 0, playing: true },
  lightZoom: 0,
  seq: { scale: 1, names: 'tag', start: 0 },
  tiled: { flips: true, layers: 'merged' },
  font: { cellW: 8, cellH: 8, chars: ASCII, mono: false, spacing: 1, spaceWidth: 4, format: 'text', sample: 'The quick brown fox jumps over the lazy dog!' },
  character: { view: 'side', w: 32, h: 32, weapon: false, shadow: true, guides: true, baseBody: false },
  keymap: {},
  parts: { split: 'layers', output: 'frames', layout: 'horizontal', scale: 1, trim: false, hidden: false, pattern: '', start: 0 },
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const s = JSON.parse(raw) as Partial<Settings>;
    const base = structuredClone(DEFAULT_SETTINGS);
    const out = { ...base, ...s };
    // nested option groups keep defaults for keys added in later versions
    for (const k of ['onion', 'sheet', 'gif', 'lastNew', 'preview', 'seq', 'tiled', 'font', 'character', 'parts'] as const) {
      const v = s[k];
      if (v && typeof v === 'object') (out as Record<string, unknown>)[k] = { ...base[k], ...v };
    }
    return out;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export const settings: Settings = load();

const persist = debounce(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage full or blocked */
  }
}, 300);

/** Saves settings soon (debounced). */
export function saveSettings() {
  persist();
}

export function saveSettingsNow() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

/** The options object each tool id was given this session (the one the settings save). */
const given = new Map<string, Record<string, unknown>>();

/**
 * Returns the stored options of a tool merged over its defaults. Asking again for the same tool gives the same
 * object: a tool is also built inside others (the eraser is a brush underneath, its pixel mode a pencil), and a
 * fresh object would take the settings' place and leave the real tool's changes unsaved.
 */
export function toolOptions<T extends object>(toolId: string, defaults: T): T {
  const had = given.get(toolId);
  if (had && settings.toolOptions[toolId] === had) {
    for (const [k, v] of Object.entries(defaults)) if (!(k in had)) had[k] = v;
    return had as T;
  }
  const raw = settings.toolOptions[toolId];
  const stored = raw && typeof raw === 'object' ? raw : {};
  const merged = { ...defaults } as Record<string, unknown>;
  for (const k of Object.keys(defaults)) if (k in stored) merged[k] = stored[k];
  settings.toolOptions[toolId] = merged;
  given.set(toolId, merged);
  return merged as T;
}

export function addRecent(path: string, name: string) {
  settings.recent = [{ path, name, time: Date.now() }, ...settings.recent.filter((r) => r.path.toLowerCase() !== path.toLowerCase())].slice(0, 12);
  saveSettings();
}

/** The palette of the active document when it is in Indexed Color, which it then paints with (see app/colormode.ts). */
let docPalette: () => string[] | null = () => null;

export function setDocPaletteSource(fn: () => string[] | null) {
  docPalette = fn;
}

/** The id of the palette the Swatches panel shows: settings.palette, or 'document' for an Indexed Color document's own. */
export function currentPaletteKey(): string {
  return docPalette() ? 'document' : settings.palette;
}

/** Colours of the palette selected in the Swatches panel (pencil shading, Reduce Colors, Palette Swap). */
export function currentSwatches(): string[] {
  // an Indexed Color document paints with its own palette
  const own = docPalette();
  if (own) return own;
  if (settings.palette === 'custom') return settings.swatches;
  return paletteById(settings.palette)?.colors ?? settings.swatches;
}
