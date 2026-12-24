// Edit › Preferences: changes apply straight away and are saved.
import { app } from '../../app/app';
import { applyAppearance, THEMES } from '../../app/appearance';
import { startAutosave } from '../../app/files';
import { saveSettings, settings, type ThemeId } from '../../app/settings';
import { isElectron } from '../../platform';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, NumberField, segmented } from '../widgets';
import { runCommand } from '../../app/commands';
import { addSettingsSearch } from './prefsearch';

type Scale = 'system' | 'crisp' | number;

/**
 * Turns the isometric tile grid on or off (without saving). Isometric tiles are 2:1, so turning it on
 * while the tiles are square halves their height. Returns true when it changed the tile size.
 */
export function setTileIso(on: boolean): boolean {
  settings.tileIso = on;
  if (!on || settings.tileW !== settings.tileH || settings.tileW < 2) return false;
  settings.tileH = Math.round(settings.tileW / 2);
  return true;
}

/** For a menu command: the isometric tile grid on or off. Turning it on shows the tile grid too. */
export function toggleTileIso() {
  const on = !settings.tileIso;
  const resized = setTileIso(on);
  if (on) settings.tileGrid = true;
  saveSettings();
  app.events.emit('settings', undefined);
  if (resized) toast(`Isometric tiles are 2:1, so the tile grid is now ${settings.tileW} × ${settings.tileH}.`, 'info', 3200);
}

export async function preferencesDialog() {
  const changed = () => {
    saveSettings();
    app.events.emit('settings', undefined);
  };
  const dlg = new Dialog<boolean>('Preferences', { icon: 'gear', width: 500, className: 'prefs-dialog' });

  const theme = new Dropdown<ThemeId>(THEMES.map((t) => ({ value: t.id, label: t.label })), settings.theme, (v) => {
    settings.theme = v;
    applyAppearance();
    changed();
  }, 180);
  const fonts = segmented<'accents' | 'full'>(
    [
      { value: 'accents', label: 'Pixel accents' },
      { value: 'full', label: 'All pixel' },
    ],
    settings.pixelFonts,
    (v) => {
      settings.pixelFonts = v;
      applyAppearance();
      changed();
    },
  );
  const scale = new Dropdown<Scale>(
    [
      { value: 'system', label: 'Follow Windows' },
      { value: 'crisp', label: 'Crisp pixels (whole-number scale)' },
      { value: 1, label: '100%', sep: true },
      { value: 1.25, label: '125%' },
      { value: 1.5, label: '150%' },
      { value: 2, label: '200%' },
    ],
    settings.uiScale,
    (v) => {
      settings.uiScale = v;
      applyAppearance();
      changed();
    },
    240,
  );
  const checker = segmented<number>(
    [
      { value: 4, label: 'Small' },
      { value: 8, label: 'Medium' },
      { value: 16, label: 'Large' },
    ],
    settings.checkerSize,
    (v) => {
      settings.checkerSize = v;
      changed();
    },
  );
  // the pixel grid threshold is shown as a zoom percentage
  const gridZoomField = new NumberField({ min: 200, max: 6400, step: 100, value: settings.pixelGridMinZoom * 100, width: 60, onChange: (v) => {
    settings.pixelGridMinZoom = v / 100;
    changed();
  } });
  const tileW = new NumberField({ min: 1, max: 1024, value: settings.tileW, width: 50, onChange: (v) => {
    settings.tileW = v;
    changed();
  } });
  const tileH = new NumberField({ min: 1, max: 1024, value: settings.tileH, width: 50, onChange: (v) => {
    settings.tileH = v;
    changed();
  } });
  const tileIso = checkbox(
    'Isometric tiles (diamonds)',
    settings.tileIso,
    (v) => {
      if (setTileIso(v)) tileH.set(settings.tileH);
      changed();
    },
    'Draws a diamond in every tile. 2:1 sizes such as 32 × 16 give the usual isometric grid.',
  );
  const history = new NumberField({ min: 10, max: 500, value: settings.historyLimit, width: 60, onChange: (v) => {
    settings.historyLimit = v;
    for (const d of app.docs) d.history.limit = v;
    changed();
  } });
  const autosave = new Dropdown<number>(
    [
      { value: 0, label: 'Off' },
      { value: 1, label: 'Every minute' },
      { value: 2, label: 'Every 2 minutes' },
      { value: 5, label: 'Every 5 minutes' },
      { value: 10, label: 'Every 10 minutes' },
    ],
    settings.autosaveMinutes,
    (v) => {
      settings.autosaveMinutes = v;
      startAutosave();
      changed();
    },
    180,
  );

  // Edit › Keyboard Shortcuts, from here too (and found by searching for "shortcuts" or "keys")
  const keys = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Change the keys of commands and tools' } }, 'Keyboard Shortcuts…');
  keys.addEventListener('click', () => {
    dlg.close(true);
    setTimeout(() => void runCommand('edit.keyboardShortcuts'), 0);
  });

  dlg.add(
    h('div', { class: 'form-section' }, 'Interface'),
    row('Theme', theme.el),
    row('Fonts', fonts.el),
    isElectron ? row('Interface size', scale.el) : null,
    row('Shortcuts', keys),
    h('div', { class: 'form-section' }, 'Canvas'),
    row('Checkerboard', checker.el),
    row('', checkbox('Show pixel grid when zoomed in', settings.pixelGrid, (v) => {
      settings.pixelGrid = v;
      changed();
    }).el),
    row('Pixel grid from', gridZoomField.el, h('span', { class: 'unit' }, '% zoom')),
    row('', checkbox('Show tile grid', settings.tileGrid, (v) => {
      settings.tileGrid = v;
      changed();
    }).el),
    row('Tile size', tileW.el, h('span', { class: 'unit' }, '×'), tileH.el, h('span', { class: 'unit' }, 'px')),
    row('', tileIso.el),
    row('', checkbox('Mouse wheel zooms (instead of scrolling)', settings.wheelZooms, (v) => {
      settings.wheelZooms = v;
      changed();
    }).el),
    row('', checkbox('Show selection edges', settings.showSelectionEdges, (v) => {
      settings.showSelectionEdges = v;
      changed();
    }).el),
    h('div', { class: 'form-section' }, 'Files & performance'),
    row('History steps', history.el),
    row('Autosave for recovery', autosave.el),
    row('', checkbox('Show performance overlay', settings.perfHud, (v) => {
      settings.perfHud = v;
      changed();
    }).el),
  );
  addSettingsSearch(dlg.body);
  dlg.button('Close', true, { primary: true });
  await dlg.open();
}
