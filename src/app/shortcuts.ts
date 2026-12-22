// Keyboard handling: tool letters, temporary tools (Space pans, Alt picks colours, Ctrl moves),
// brush size/opacity keys and the command shortcuts.
import { TOOL_GROUPS } from '../tools/index';
import type { OptSpec } from '../tools/tool';
import { dialogOpen } from '../ui/dialog';
import { isTyping } from '../ui/dom';
import { menuOpen } from '../ui/menu';
import { player } from './animation';
import { app } from './app';
import { comboOf, commandForCombo, runCommand } from './commands';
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

function brushKeys(e: KeyboardEvent): boolean {
  const t = app.tool;
  const bracket = e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0;
  if (bracket && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.shiftKey) {
      if (typeof t.opts.hardness !== 'number') return false;
      setOption('hardness', t.opts.hardness + bracket * 25, 'Hardness');
      return true;
    }
    if (typeof t.opts.size !== 'number') return false;
    const s = t.opts.size as number;
    setOption('size', bracket > 0 ? s + sizeStep(s) : s - sizeStep(Math.max(1, s - 1)), 'Size');
    return true;
  }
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

function toolKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  const m = /^Key([A-Z])$/.exec(e.code);
  if (!m) return false;
  const letter = m[1];
  if (letter === 'D' && !e.shiftKey) {
    app.resetColors();
    return true;
  }
  if (letter === 'X' && !e.shiftKey) {
    app.swapColors();
    return true;
  }
  const g = TOOL_GROUPS.find((x) => x.key === letter);
  if (!g) return false;
  if (app.tool.pressed) return true;
  const current = app.chosenTool;
  let next = app.groupTool[g.id] ?? g.tools[0];
  const i = g.tools.indexOf(current.id);
  if (e.shiftKey && i >= 0) next = g.tools[(i + 1) % g.tools.length];
  app.setTool(next);
  return true;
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

  if (e.key === 'Enter' && !e.ctrlKey && !e.altKey) {
    if (app.doc && tool.commit()) e.preventDefault();
    else if (app.doc && !e.shiftKey && !e.repeat && !tool.pressed && app.doc.frames.length > 1) {
      // nothing to apply: Enter plays and stops the animation
      e.preventDefault();
      player.toggle();
    }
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
    e.preventDefault();
    if (tool.pressed && !id.startsWith('view.')) return;
    void runCommand(id);
    return;
  }

  if (brushKeys(e) || toolKey(e)) {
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

export function installShortcuts() {
  app.view.tempKeyHeld = () => tempKey !== null;
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    app.view.abortPointer();
    app.view.spaceDown = false;
    releaseTemp();
    app.view.updateCursor();
  });
}
