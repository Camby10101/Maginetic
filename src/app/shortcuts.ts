// Keyboard handling: the keymap's shortcuts (commands and tool keys, which Edit › Keyboard Shortcuts can change), the
// temporary tools (Space pans, Alt picks colours, Ctrl moves), the opacity keys and the mouse's side buttons.
import type { OptSpec } from '../tools/tool';
import { commandPaletteOpen } from '../ui/cmdpalette';
import { dialogOpen } from '../ui/dialog';
import { isTyping } from '../ui/dom';
import { setTipShortcuts } from '../ui/feedback';
import { menuOpen } from '../ui/menu';
import { player } from './animation';
import { app } from './app';
import { comboOf, commandForCombo, commands, isEnabled, runCommand, type Command } from './commands';
import { mouseCombo, pickTool, withoutMod, type Combo } from './keymap';
import { installKeymap, tipKey, toolsFor } from './keys';
import { saveSettings } from './settings';

type TempKey = 'Alt' | 'Mod';

let tempKey: TempKey | null = null;
let modTimer = 0;
/** Keys pressed since Ctrl went down (a shortcut, not a temporary Move). */
let comboUsed = false;

const MOD_DELAY = 260;

function numberSpec(key: string): Extract<OptSpec, { type: 'number' }> | undefined {
  return app.tool.options().find((o): o is Extract<OptSpec, { type: 'number' }> => o.type === 'number' && o.key === key);
}

/** Changes a numeric tool option and tells the options bar and canvas. */
function setOption(key: string, value: number, label?: string) {
  const t = app.tool;
  const spec = numberSpec(key);
  const min = spec?.min ?? 1;
  const max = spec?.max ?? 1000;
  const v = Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
  if (t.opts[key] === v) return;
  t.opts[key] = v;
  t.optionChanged(key);
  saveSettings();
  app.events.emit('options', t.id);
  app.view.requestOverlay();
  if (label) app.status(`${label} ${Math.round(v)}${spec?.unit ?? ''}`);
}

function sizeStep(s: number) {
  return s < 10 ? 1 : s < 30 ? 2 : s < 100 ? 5 : s < 300 ? 10 : s < 1000 ? 25 : 100;
}

/** One step of the brush's size up or down, for the commands below (and its hardness, next). */
function stepSize(dir: 1 | -1) {
  const s = app.tool.opts.size;
  if (typeof s !== 'number') return;
  setOption('size', dir > 0 ? s + sizeStep(s) : s - sizeStep(Math.max(1, s - 1)), 'Size');
}

function stepHardness(dir: 1 | -1) {
  const v = app.tool.opts.hardness;
  if (typeof v === 'number') setOption('hardness', v + dir * 25, 'Hardness');
}

const hasSize = () => typeof app.tool.opts.size === 'number';
const hasHardness = () => typeof app.tool.opts.hardness === 'number';

/**
 * Commands for the keys that work on the canvas, so Edit › Keyboard Shortcuts can change them: swapping and resetting
 * the colours, and the brush's size and hardness. They are in no menu.
 */
export function canvasCommands(): Command[] {
  return [
    { id: 'color.swap', label: 'Swap Colors', key: 'X', icon: 'swap', once: true, run: () => app.swapColors() },
    { id: 'color.reset', label: 'Default Colors', key: 'D', icon: 'reset', once: true, run: () => app.resetColors() },
    { id: 'brush.sizeDown', label: 'Decrease Brush Size', key: '[', enabled: hasSize, run: () => stepSize(-1) },
    { id: 'brush.sizeUp', label: 'Increase Brush Size', key: ']', enabled: hasSize, run: () => stepSize(1) },
    { id: 'brush.hardnessDown', label: 'Decrease Brush Hardness', key: 'Shift+[', enabled: hasHardness, run: () => stepHardness(-1) },
    { id: 'brush.hardnessUp', label: 'Increase Brush Hardness', key: 'Shift+]', enabled: hasHardness, run: () => stepHardness(1) },
  ];
}

/** Commands whose keys still work while a tool is being dragged (the rest wait until the mouse button is up). */
const WHILE_DRAWING = new Set(['color.swap', 'color.reset', 'brush.sizeDown', 'brush.sizeUp', 'brush.hardnessDown', 'brush.hardnessUp']);

const runsWhileDrawing = (id: string) => id.startsWith('view.') || WHILE_DRAWING.has(id);

/** The number keys set the tool's opacity (Shift: its flow). They are fixed: the keymap can't give them away. */
function brushKeys(e: KeyboardEvent): boolean {
  const t = app.tool;
  const digit = /^Digit(\d)$/.exec(e.code) ?? /^Numpad(\d)$/.exec(e.code);
  if (digit && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const n = Number(digit[1]);
    const pct = n === 0 ? 100 : n * 10;
    const key = e.shiftKey ? 'flow' : typeof t.opts.opacity === 'number' ? 'opacity' : 'strength';
    if (typeof t.opts[key] !== 'number') return false;
    setOption(key, pct, key === 'flow' ? 'Flow' : key === 'opacity' ? 'Opacity' : 'Strength');
    return true;
  }
  return false;
}

/**
 * A tool's shortcut picks the tool. Of the tools that share one (a toolbox group's, by default), the current tool
 * stays, else the one last used in its group; with Shift added, the next of them.
 */
function toolKey(combo: Combo, shift: boolean): boolean {
  let ids = toolsFor(combo);
  let next = false;
  if (!ids.length && shift) {
    ids = toolsFor(withoutMod(combo, 'Shift'));
    next = true;
  }
  if (!ids.length) return false;
  if (app.tool.pressed) return true;
  const lastUsed = (id: string) => app.groupTool[app.tools.get(id)?.group ?? ''] === id;
  app.setTool(pickTool(ids, app.chosenTool.id, lastUsed, next));
  return true;
}

/** Runs the command a shortcut is for, as a key press or a mouse side button would. */
function runShortcut(id: string, repeat: boolean) {
  const c = commands.get(id);
  // toggles and one-shot commands don't run again as a held key repeats
  if (repeat && (c?.once || c?.checked)) return;
  if (app.tool.pressed && !runsWhileDrawing(id)) return;
  void runCommand(id);
}

function releaseTemp() {
  window.clearTimeout(modTimer);
  modTimer = 0;
  if (!tempKey) return;
  tempKey = null;
  app.popTempTool();
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Control' && e.key !== 'Meta') {
    comboUsed = true;
    window.clearTimeout(modTimer);
  }
  if (menuOpen() || dialogOpen()) return;
  if (isTyping()) return;
  const view = app.view;
  const tool = app.tool;

  // the active tool gets the first look (nudges, Enter/Esc for transforms, polygon lasso Backspace)
  if (app.doc && tool.keyDown(e)) {
    e.preventDefault();
    return;
  }

  // Enter applies a transform, crop or polygon first; with nothing to apply it is a shortcut like the others (Play)
  if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && app.doc && tool.commit()) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (app.doc && tool.cancel()) e.preventDefault();
    else if (player.playing) {
      e.preventDefault();
      player.stop();
    }
    return;
  }

  if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    if (!view.spaceDown) {
      view.spaceDown = true;
      view.updateCursor();
      view.requestOverlay();
    }
    return;
  }

  if (e.key === 'Alt') {
    // keeps Windows from moving focus to the (hidden) window menu
    e.preventDefault();
    if (!e.repeat && !tempKey && tool.altPicks && !tool.pressed && view.pointer.inside && app.doc) {
      tempKey = 'Alt';
      app.pushTempTool('eyedropper');
    }
    return;
  }

  if (e.key === 'Control' || e.key === 'Meta') {
    if (e.repeat || tempKey) return;
    comboUsed = false;
    window.clearTimeout(modTimer);
    modTimer = window.setTimeout(() => {
      const t = app.tool;
      if (comboUsed || tempKey || !app.doc || !view.pointer.inside || t.pressed || t.busy) return;
      if (t.id === 'move' || t.id === 'hand' || t.id === 'zoom' || t.id === 'crop' || t.id === 'text') return;
      tempKey = 'Mod';
      app.pushTempTool('move');
    }, MOD_DELAY);
    return;
  }

  const combo = comboOf(e);
  const id = commandForCombo(combo);
  if (id) {
    // a greyed-out command leaves a plain key alone (Enter still presses a focused button with one frame)
    if (isEnabled(id) || e.ctrlKey || e.metaKey || e.altKey) e.preventDefault();
    if (isEnabled(id)) runShortcut(id, e.repeat);
    return;
  }

  if (brushKeys(e) || (!e.repeat && toolKey(combo, e.shiftKey))) {
    e.preventDefault();
    return;
  }

  // keep the browser from acting on stray Ctrl shortcuts (print, find, reload...)
  if ((e.ctrlKey || e.metaKey) && !['c', 'v', 'x', 'a'].includes(e.key.toLowerCase())) e.preventDefault();
}

function onKeyUp(e: KeyboardEvent) {
  const view = app.view;
  if (e.code === 'Space') {
    if (view.spaceDown) {
      view.spaceDown = false;
      view.updateCursor();
      view.requestOverlay();
    }
  }
  if (e.key === 'Alt') {
    e.preventDefault();
    if (tempKey === 'Alt') releaseTemp();
  }
  if (e.key === 'Control' || e.key === 'Meta') {
    window.clearTimeout(modTimer);
    if (tempKey === 'Mod') releaseTemp();
  }
  if (!isTyping() && app.doc) app.tool.keyUp(e);
}

/**
 * The mouse's side buttons (X1, usually Back, and X2) run the command or pick the tool Edit › Keyboard Shortcuts gives
 * them, with any modifiers held. Nothing has them until then, as in Aseprite. Pointerdown rather than mousedown,
 * because the canvas cancels the mouse events that follow its pointer events.
 */
function onPointerDown(e: PointerEvent) {
  const combo = mouseCombo(e);
  if (!combo || menuOpen() || dialogOpen() || commandPaletteOpen() || isTyping()) return;
  const id = commandForCombo(combo);
  if (id) {
    e.preventDefault();
    if (isEnabled(id)) runShortcut(id, false);
    return;
  }
  if (toolKey(combo, false)) e.preventDefault();
}

export function installShortcuts() {
  installKeymap();
  setTipShortcuts(tipKey);
  app.view.tempKeyHeld = () => tempKey !== null;
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('blur', () => {
    app.view.abortPointer();
    app.view.spaceDown = false;
    releaseTemp();
    app.view.updateCursor();
  });
}
