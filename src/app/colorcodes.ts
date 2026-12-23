// Colours as hex codes on the clipboard (#1a2b3c): copying the foreground colour or a swatch, and pasting a code as the
// foreground or background colour or as new swatches. Only these commands touch the clipboard's text.
import { toHex, type RGB } from '../core/color';
import { hexCode, parseHexCodes } from '../core/hexcode';
import { platform } from '../platform';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { swatchesAdded } from './ramps';
import { saveSettings, settings } from './settings';

const NO_CODE = 'The clipboard holds no hex color code, such as #1a2b3c.';
const OPAQUE = 'Colors here are opaque, so alpha was left out.';

/** Puts a colour's hex code on the clipboard. */
export async function copyHexCode(c: RGB) {
  const code = hexCode(c);
  if (await platform.clipboardWriteText(code)) toast(`Copied ${code}`, 'ok', 2500);
  else toast('Could not copy: the clipboard is not available right now.', 'error');
}

async function clipboardColors() {
  const colors = parseHexCodes(await platform.clipboardReadText());
  if (!colors) toast(NO_CODE, 'error', 4000);
  return colors;
}

/** Makes the clipboard's hex code (the first, when it holds several) the foreground or background colour. */
export async function pasteHexCode(target: 'fg' | 'bg') {
  const colors = await clipboardColors();
  if (!colors) return;
  const { r, g, b, a } = colors[0];
  const c = { r, g, b };
  if (target === 'fg') app.setFg(c);
  else app.setBg(c);
  toast(`${target === 'fg' ? 'Foreground' : 'Background'} color is now ${toHex(c)}.${a < 255 ? ` ${OPAQUE}` : ''}`, 'ok', 3000);
}

/** Adds the clipboard's hex codes to My Swatches (and shows them); codes already there are skipped. */
export async function pasteHexSwatches() {
  const colors = await clipboardColors();
  if (!colors) return;
  const codes = [...new Set(colors.map((c) => toHex(c)))];
  const have = new Set(settings.swatches.map((s) => s.toLowerCase()));
  const added = codes.filter((c) => !have.has(c));
  settings.palette = 'custom';
  settings.swatches = [...settings.swatches, ...added];
  swatchesAdded(added);
  saveSettings();
  app.events.emit('settings', undefined);
  const alpha = colors.some((c) => c.a < 255) ? ` ${OPAQUE}` : '';
  if (added.length) toast(`Added ${added.length === 1 ? added[0] : `${added.length} colors`} to My Swatches.${alpha}`, 'ok', 3000);
  else toast(`My Swatches already have ${codes.length === 1 ? codes[0] : 'these colors'}.`, 'info', 3000);
}

/** The context menu of a colour chip (toolbox, Color panel). */
export function chipMenu(target: 'fg' | 'bg'): MenuItem[] {
  return [
    { label: 'Copy Hex Code', icon: 'copy', action: () => void copyHexCode(target === 'fg' ? app.fg : app.bg) },
    { label: 'Paste Hex Code', icon: 'paste', action: () => void pasteHexCode(target) },
  ];
}
