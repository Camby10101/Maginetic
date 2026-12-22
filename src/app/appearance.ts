// Applies appearance settings to the page: theme, fonts, UI scale and title bar colours.
import { isElectron, platform } from '../platform';
import { cssVar } from '../ui/dom';
import { settings } from './settings';

export const THEMES: { id: typeof settings.theme; label: string }[] = [
  { id: 'studio', label: 'Studio (dark)' },
  { id: 'retro', label: 'Retro 95' },
  { id: 'mono', label: 'Mono paper' },
  { id: 'neon', label: 'Neon night' },
];

export function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.pixel = settings.pixelFonts;
  platform.setTitleBarColors(cssVar('--c-titlebar') || '#262832', cssVar('--c-titlebar-symbol') || '#dfe1ea');
  applyScale();
}

/** Windows display scale without our own zoom. */
function systemScale() {
  return (devicePixelRatio || 1) / (platform.getZoom() || 1);
}

/**
 * Sets --ipx, the size of one icon pixel in CSS px. At 150% each icon pixel would alternate between
 * 1 and 2 screen pixels, so icons snap to 2 (a third bigger, crisp). Snapping never shrinks icons:
 * at 125% they keep their size, since 1 screen pixel each would make them a fifth smaller.
 * The Crisp pixels UI scale avoids the question by using a whole-number scale.
 */
function applyIconPixels() {
  const dpr = devicePixelRatio || 1;
  const k = Math.max(1, Math.round(dpr));
  const ipx = k >= dpr && k / dpr <= 4 / 3 + 1e-6 ? k / dpr : 1;
  document.documentElement.style.setProperty('--ipx', `${ipx}px`);
}

export function applyScale() {
  applyIconPixels();
  if (!isElectron) return;
  const s = settings.uiScale;
  let z = 1;
  if (s === 'crisp') {
    const sys = systemScale();
    z = Math.max(1, Math.round(sys)) / sys;
  } else if (typeof s === 'number') z = s;
  if (Math.abs(platform.getZoom() - z) > 0.001) platform.setZoom(z);
}

/** Keeps the menu bar clear of the window buttons drawn by the system (Electron title bar overlay). */
export function trackTitlebar() {
  const wco = (navigator as unknown as { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect; addEventListener(t: string, f: () => void): void } }).windowControlsOverlay;
  const update = () => {
    let pad = 0;
    if (wco?.visible) {
      const r = wco.getTitlebarAreaRect();
      pad = Math.max(0, Math.round(innerWidth - (r.x + r.width)));
    } else if (isElectron) pad = 138;
    document.documentElement.style.setProperty('--titlebar-controls', `${pad}px`);
  };
  wco?.addEventListener('geometrychange', update);
  window.addEventListener('resize', update);
  update();
}
