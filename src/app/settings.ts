// User preferences, persisted to localStorage.
import { debounce } from '../core/events';

export type ThemeId = 'studio' | 'retro' | 'mono' | 'neon';
export type Symmetry = 'off' | 'vertical' | 'horizontal' | 'both';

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
  /** Draws the image repeated around itself, to check seamless tiles. */
  tilePreview: boolean;
  tileW: number;
  tileH: number;
  wheelZooms: boolean;
  historyLimit: number;
  autosaveMinutes: number;
  showSelectionEdges: boolean;
  symmetry: Symmetry;
  recent: RecentFile[];
  swatches: string[];
  palette: string;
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
  /** Onion skin: faint copies of the frames before (red) and after (blue) the current one. */
  onion: { on: boolean; before: number; after: number; opacity: number; tint: boolean };
  /** Playback stays inside the tag the current frame is in. */
  playTag: boolean;
  /** Last used sprite sheet export options. */
  sheet: { layout: 'horizontal' | 'vertical' | 'grid' | 'tags'; columns: number; spacing: number; border: number; scale: number; data: 'none' | 'hash' | 'array' };
  /** Last used animated GIF options. */
  gif: { scale: number; loop: boolean };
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
  tilePreview: false,
  tileW: 16,
  tileH: 16,
  wheelZooms: false,
  historyLimit: 60,
  autosaveMinutes: 2,
  showSelectionEdges: true,
  symmetry: 'off',
  recent: [],
  swatches: [],
  palette: 'default',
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
  onion: { on: false, before: 1, after: 1, opacity: 0.4, tint: true },
  playTag: true,
  sheet: { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1, data: 'hash' },
  gif: { scale: 1, loop: true },
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const s = JSON.parse(raw) as Partial<Settings>;
    const base = structuredClone(DEFAULT_SETTINGS);
    const out = { ...base, ...s };
    // nested option groups keep defaults for keys added in later versions
    for (const k of ['onion', 'sheet', 'gif', 'lastNew'] as const) {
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

/** Returns the stored options of a tool merged over its defaults. */
export function toolOptions<T extends object>(toolId: string, defaults: T): T {
  const stored = settings.toolOptions[toolId] ?? {};
  const merged = { ...defaults } as Record<string, unknown>;
  for (const k of Object.keys(defaults)) if (k in stored) merged[k] = stored[k];
  settings.toolOptions[toolId] = merged;
  return merged as T;
}

export function addRecent(path: string, name: string) {
  settings.recent = [{ path, name, time: Date.now() }, ...settings.recent.filter((r) => r.path.toLowerCase() !== path.toLowerCase())].slice(0, 12);
  saveSettings();
}
