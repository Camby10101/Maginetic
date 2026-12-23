// Edit › Keyboard Shortcuts: every tool and every command, filed under the menu that has it, with its shortcuts. Click a
// shortcut and press the new keys to change it; + adds another, × takes one away and the arrow puts back the ones it
// came with. Changes apply everywhere at once and are kept in the settings (app/keys.ts); what giving a key to one
// command takes from the others is worked out in app/keymap.ts.
import { app } from '../../app/app';
import { comboOf, commands } from '../../app/commands';
import {
  assignKey,
  FIXED_KEYS,
  isChanged,
  isToolTarget,
  keymapJson,
  mouseCombo,
  parseCombo,
  readKeymapJson,
  removeKey,
  reservedWhy,
  resetTakers,
  resetTarget,
  sharers,
  splitCombo,
  takers,
  toolOf,
  toolTarget,
  type Combo,
  type Keymap,
  type Target,
  type TargetId,
} from '../../app/keymap';
import { currentKeymap, keyChanges, keyTargets, onKeymapChange, setKeyChanges } from '../../app/keys';
import { platform } from '../../platform';
import '../../styles/keymap.css';
import { TOOL_GROUPS } from '../../tools/index';
import { shortcutQuery, shortcutText, type MenuSource, type ShortcutQuery } from '../cmdpalette';
import { alertDialog, confirmDialog, Dialog } from '../dialog';
import { fmtKey, h } from '../dom';
import { icon } from '../icons';
import type { MenuItem } from '../menu';

/** A line of the list: a tool or a command. */
interface Row {
  id: TargetId;
  label: string;
  icon?: string;
  /** The submenus it is in ("Adjustments"), if any. */
  path: string;
}

const TOOLS = 'Tools';
const KEYMAP_FILTER = [{ name: 'Keyboard shortcuts', extensions: ['json'] }];
/** Keys that only change others: recording waits for the key they go with. */
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'OS', 'Hyper', 'Super']);
const HINT = 'Click a shortcut and press the new keys (a mouse side button works too). + adds another.';

const val = <T,>(v: T | (() => T) | undefined, d: T): T => (v === undefined ? d : typeof v === 'function' ? (v as () => T)() : v);
const clean = (s: string) => s.replace(/…$/, '').trim();
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const toolName = (id: TargetId) => app.tools.get(toolOf(id))?.name ?? toolOf(id);
/** Fixed keys are written in words in places ("Shift+its key"), so only the Ctrl in them is spelled for the platform. */
const fixedKey = (k: string) => (k.includes(' ') ? k.replace(/Mod/g, fmtKey('Mod')) : fmtKey(k));

/**
 * The list's sections: the tools in toolbox order, then each menu's commands in menu order (a command in two menus goes
 * under the first). Commands in no menu go under the menu their id starts with, as in the Command Palette, or under a
 * heading of their own. The registry is read, so commands added anywhere are listed.
 */
function sectionsFor(menus: MenuSource[]): Map<string, Row[]> {
  const out = new Map<string, Row[]>([[TOOLS, []]]);
  for (const m of menus) out.set(m.label, []);
  const add = (title: string, r: Row) => {
    const rows = out.get(title);
    if (rows) rows.push(r);
    else out.set(title, [r]);
  };
  for (const g of TOOL_GROUPS) {
    for (const id of g.tools) {
      const t = app.tools.get(id);
      add(TOOLS, { id: toolTarget(id), label: t?.name ?? id, icon: t?.icon, path: '' });
    }
  }
  const placed = new Set<string>();
  const commandRow = (id: string, path: string[]): Row => {
    const c = commands.get(id)!;
    return { id, label: clean(c.label), icon: c.icon, path: path.join(' › ') };
  };
  const walk = (items: MenuItem[], title: string, path: string[], depth: number) => {
    for (const it of items) {
      if (it.sep) continue;
      if (it.submenu) {
        if (depth < 4) walk(val(it.submenu, [] as MenuItem[]), title, it.label ? [...path, clean(it.label)] : path, depth + 1);
        continue;
      }
      const id = it.command;
      if (!id || placed.has(id) || !commands.has(id)) continue;
      placed.add(id);
      add(title, commandRow(id, path));
    }
  };
  for (const m of menus) {
    try {
      walk(m.items(), m.label, [], 0);
    } catch (err) {
      console.warn('[maginetic] the keyboard shortcuts list could not read a menu', err);
    }
  }
  for (const c of commands.values()) {
    if (placed.has(c.id)) continue;
    const prefix = c.id.split('.')[0];
    add(menus.find((m) => m.id === prefix)?.label ?? prefix.charAt(0).toUpperCase() + prefix.slice(1), commandRow(c.id, []));
  }
  return out;
}

/** Whether one of these shortcuts is the one typed into the search box (or has all the modifiers typed). */
function keysMatch(keys: Combo[], q: ShortcutQuery): boolean {
  const want = q.key ? parseCombo(shortcutText(q)) : null;
  return keys.some((k) => (want ? k === want : q.mods.every((m) => (splitCombo(k).mods as string[]).includes(m))));
}

interface Recording {
  row: Row;
  /** Which of its shortcuts the new one replaces, or -1 to add one. */
  index: number;
  stop: () => void;
}

/** Edit › Keyboard Shortcuts. `menus` are the app's menus, which the commands are filed under. */
export async function keyboardShortcutsDialog(menus: MenuSource[]) {
  const dlg = new Dialog<boolean>('Keyboard Shortcuts', { icon: 'keyboard', width: 700, className: 'keymap-dialog' });
  const sections = sectionsFor(menus);
  const rows = new Map<TargetId, Row>();
  for (const list of sections.values()) for (const r of list) rows.set(r.id, r);
  const label = (id: TargetId) => rows.get(id)?.label ?? (isToolTarget(id) ? toolName(id) : clean(commands.get(id)?.label ?? id));
  /** “Flip View”, or the Brush, Pencil and Spray tools. */
  const names = (ids: TargetId[]) => {
    const tools = ids.filter(isToolTarget).map(toolName);
    const cmds = ids.filter((id) => !isToolTarget(id)).map((id) => `“${label(id)}”`);
    return listOf([...cmds, ...(tools.length ? [`the ${listOf(tools)} tool${tools.length > 1 ? 's' : ''}`] : [])]);
  };

  const search = h('input', {
    class: 'input wide km-search',
    type: 'text',
    spellcheck: false,
    autocomplete: 'off',
    placeholder: 'Search, or type a shortcut such as "ctrl+shift+h"',
    'aria-label': 'Search shortcuts',
  });
  const list = h('div', { class: 'km-list' });
  const hint = h('span', { class: 'km-hint', role: 'status' }, HINT);
  const count = h('span', { class: 'km-count' });
  let rec: Recording | null = null;

  const say = (text: string, warn = false) => {
    hint.textContent = text;
    hint.classList.toggle('warn', warn);
  };

  const stopRecording = () => {
    const r = rec;
    rec = null;
    r?.stop();
  };

  /** After a change: the keyboard focus back on the row, which was drawn again. */
  const refocus = (id: TargetId) => {
    const row = [...list.querySelectorAll<HTMLElement>('.km-row')].find((el) => el.dataset.target === id);
    row?.querySelector<HTMLElement>('.km-key, .km-add')?.focus();
  };

  /** Gives `row` a new shortcut (in place of its shortcut at `index`), asking first when that takes it from something. */
  const give = async (row: Row, index: number, combo: Combo) => {
    const map = currentKeymap();
    const name = `“${row.label}”`;
    if ((map.keys.get(row.id) ?? []).includes(combo)) {
      say(`${name} already has ${fmtKey(combo)}.`);
      refocus(row.id);
      return;
    }
    const lose = takers(map, row.id, combo);
    if (lose.length) {
      const one = lose.length === 1 && !isToolTarget(lose[0]) ? lose[0] : null;
      const left = one ? (map.keys.get(one) ?? []).filter((k) => k !== combo) : [];
      const after = one ? (left.length ? ` ${names([one])} keeps ${fmtKey(left[0])}.` : ` ${names([one])} will have no shortcut.`) : '';
      const answer = await confirmDialog({
        title: 'Shortcut in Use',
        message: `${fmtKey(combo)} is already the shortcut for ${names(lose)}. Move it to ${name}?${after}`,
        ok: 'Move It',
      });
      if (answer !== 'ok') {
        say(`${fmtKey(combo)} stays with ${names(lose)}.`);
        refocus(row.id);
        return;
      }
    }
    const share = sharers(map, row.id, combo).map(toolName);
    setKeyChanges(assignKey(keyChanges(), map, row.id, combo, index));
    if (share.length) {
      const step = splitCombo(combo).mods.includes('Shift') ? '' : `: ${fmtKey(`Shift+${combo}`)} steps between them`;
      say(`${row.label} shares ${fmtKey(combo)} with ${listOf(share)}${step}.`);
    } else say(`${row.label}: ${fmtKey(combo)}.`);
    refocus(row.id);
  };

  /** Waits for the new shortcut of `row`, shown on `el` (its shortcut at `index`, or the add button). */
  const record = (row: Row, index: number, el: HTMLElement) => {
    stopRecording();
    const restore = [...el.childNodes];
    const show = (e?: KeyboardEvent) => {
      const held = e ? [e.ctrlKey || e.metaKey ? 'Mod' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean).join('+') : '';
      el.textContent = held ? `${fmtKey(held)}+…` : 'Press keys…';
    };
    const done = (combo: Combo) => {
      stopRecording();
      void give(row, index, combo);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      // Windows still closes the window on Alt+F4, so the key goes on to it
      if (!(e.altKey && e.key === 'F4')) e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (MODIFIERS.has(e.key)) return show(e);
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        stopRecording();
        say('Not changed.');
        refocus(row.id);
        return;
      }
      const combo = parseCombo(comboOf(e));
      if (!combo) {
        say("That key can't be a shortcut. Try another, or Esc to stop.", true);
        return;
      }
      const why = reservedWhy(combo);
      if (why) {
        say(`${fmtKey(combo)} can't be a shortcut: ${why} Try another, or Esc to stop.`, true);
        return;
      }
      done(combo);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      // a Space that can't be a shortcut must not press the button either (buttons go on Space's release)
      e.preventDefault();
      if (MODIFIERS.has(e.key)) show(e);
    };
    const onPointer = (e: PointerEvent) => {
      const combo = mouseCombo(e);
      if (!combo) return;
      e.preventDefault();
      e.stopPropagation();
      done(combo);
    };
    // a click anywhere stops waiting (and on the shortcut itself, does nothing else)
    const onClick = (e: MouseEvent) => {
      if (el.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
      }
      stopRecording();
      say(HINT);
    };
    const opts = { capture: true };
    window.addEventListener('keydown', onKey, opts);
    window.addEventListener('keyup', onKeyUp, opts);
    window.addEventListener('pointerdown', onPointer, opts);
    window.addEventListener('click', onClick, opts);
    window.addEventListener('contextmenu', onClick, opts);
    window.addEventListener('blur', stopRecording);
    rec = {
      row,
      index,
      stop: () => {
        window.removeEventListener('keydown', onKey, opts);
        window.removeEventListener('keyup', onKeyUp, opts);
        window.removeEventListener('pointerdown', onPointer, opts);
        window.removeEventListener('click', onClick, opts);
        window.removeEventListener('contextmenu', onClick, opts);
        window.removeEventListener('blur', stopRecording);
        el.classList.remove('recording');
        el.replaceChildren(...restore);
      },
    };
    el.classList.add('recording');
    show();
    el.focus();
    const now = currentKeymap().keys.get(row.id) ?? [];
    say(index >= 0 && now[index] ? `Press the new shortcut for “${row.label}” in place of ${fmtKey(now[index])}. Esc stops.` : `Press a new shortcut for “${row.label}”. Esc stops.`);
  };

  const take = (row: Row, combo: Combo) => {
    stopRecording();
    setKeyChanges(removeKey(keyChanges(), currentKeymap(), row.id, combo));
    say(`Removed ${fmtKey(combo)} from “${row.label}”.`);
    refocus(row.id);
  };

  const resetRow = async (row: Row) => {
    stopRecording();
    const targets = keyTargets();
    const lose = resetTakers(targets, currentKeymap(), row.id);
    if (lose.length) {
      const answer = await confirmDialog({
        title: 'Reset Shortcut',
        message: `Putting back the shortcuts of “${row.label}” takes ${listOf(lose.map((x) => `${fmtKey(x.combo)} from ${names(x.ids)}`))}.`,
        ok: 'Reset',
      });
      if (answer !== 'ok') return;
    }
    setKeyChanges(resetTarget(targets, keyChanges(), currentKeymap(), row.id));
    const now = currentKeymap().keys.get(row.id) ?? [];
    say(`“${row.label}” is back to ${now.length ? now.map(fmtKey).join(', ') : 'no shortcut'}.`);
    refocus(row.id);
  };

  const resetAll = async () => {
    stopRecording();
    const targets = keyTargets();
    const map = currentKeymap();
    if (!targets.some((t) => isChanged(targets, map, t.id)) && !Object.keys(keyChanges()).length) {
      say('Every shortcut is already the one Maginetic comes with.');
      return;
    }
    const answer = await confirmDialog({
      title: 'Reset All Shortcuts',
      message: 'Put every shortcut back the way Maginetic comes? Your changes to them will be lost.',
      ok: 'Reset All',
      danger: true,
    });
    if (answer !== 'ok') return;
    setKeyChanges({});
    say('Every shortcut is back to the way Maginetic comes.');
  };

  const exportKeys = async () => {
    stopRecording();
    const data = new TextEncoder().encode(keymapJson(keyChanges()));
    const saved = await platform.saveFile(data, { name: 'Maginetic Shortcuts.json', filters: KEYMAP_FILTER, dialog: true, title: 'Export Shortcuts' });
    if (saved) say(`Saved your shortcuts as ${saved.name}.`);
  };

  const importKeys = async () => {
    stopRecording();
    const [file] = await platform.openFiles({ filters: KEYMAP_FILTER, title: 'Import Shortcuts' });
    if (!file) return;
    const read = readKeymapJson(new TextDecoder().decode(file.data));
    if ('error' in read) {
      await alertDialog('Import Shortcuts', read.error, 'warning');
      return;
    }
    if (Object.keys(keyChanges()).length) {
      const answer = await confirmDialog({
        title: 'Import Shortcuts',
        message: `Use the shortcuts in “${file.name}” in place of your changes?`,
        ok: 'Import',
      });
      if (answer !== 'ok') return;
    }
    setKeyChanges(read.changes);
    const known = Object.keys(read.changes).filter((id) => rows.has(id)).length;
    const skipped = read.skipped ? ` ${read.skipped} shortcut${read.skipped > 1 ? 's' : ''} could not be used.` : '';
    say(`Imported ${known} changed shortcut${known === 1 ? '' : 's'} from ${file.name}.${skipped}`, !!read.skipped);
  };

  const rowEl = (r: Row, map: Keymap, targets: Target[]) => {
    const keys = map.keys.get(r.id) ?? [];
    const changed = isChanged(targets, map, r.id);
    const chips = keys.map((k, i) => {
      const others = isToolTarget(r.id) ? (map.byCombo.get(k) ?? []).filter((id) => id !== r.id).map(toolName) : [];
      const key = h(
        'button',
        { class: 'km-key', type: 'button', dataset: { tip: 'Click and press the new keys', ...(others.length ? { tipSub: `Shared with ${listOf(others)}` } : {}) } },
        fmtKey(k),
      );
      key.addEventListener('click', () => record(r, i, key));
      const del = h('button', { class: 'km-del', type: 'button', 'aria-label': `Remove ${fmtKey(k)}`, dataset: { tip: 'Remove this shortcut' } }, icon('close'));
      del.addEventListener('click', () => take(r, k));
      return h('span', { class: 'km-chip' }, key, del);
    });
    const add = h('button', { class: 'km-add', type: 'button', 'aria-label': `Add a shortcut for ${r.label}`, dataset: { tip: keys.length ? 'Add another shortcut' : 'Add a shortcut' } }, icon('plus'));
    add.addEventListener('click', () => record(r, -1, add));
    const def = targets.find((t) => t.id === r.id)?.keys ?? [];
    const reset = h(
      'button',
      {
        class: 'km-reset icon-btn',
        type: 'button',
        tabIndex: changed ? 0 : -1,
        'aria-label': `Reset ${r.label}`,
        dataset: { tip: def.length ? `Back to ${def.map(fmtKey).join(', ')}` : 'Back to no shortcut' },
      },
      icon('undo'),
    );
    reset.addEventListener('click', () => void resetRow(r));
    return h(
      'div',
      { class: `km-row${changed ? ' changed' : ''}`, dataset: { target: r.id } },
      h('span', { class: 'km-icon' }, r.icon ? icon(r.icon) : null),
      h('span', { class: 'km-label' }, r.label, r.path ? h('span', { class: 'km-path' }, r.path) : null),
      h('span', { class: 'km-keys' }, ...chips, add),
      reset,
    );
  };

  /** The search the list was last drawn for: the list keeps its place when it is drawn again for a change. */
  let lastQuery = '';
  const render = () => {
    const map = currentKeymap();
    const targets = keyTargets();
    const q = search.value.trim();
    const sq = q ? shortcutQuery(q) : null;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
    const els: HTMLElement[] = [];
    let shown = 0;
    for (const [title, all] of sections) {
      const hits = all.filter((r) => {
        const keys = map.keys.get(r.id) ?? [];
        return (sq && keysMatch(keys, sq)) || has(`${title} ${r.path} ${r.label} ${keys.map(fmtKey).join(' ')}`);
      });
      if (!hits.length) continue;
      els.push(h('div', { class: 'form-section km-section' }, title));
      if (title === TOOLS && !q) els.push(h('div', { class: 'km-note' }, 'Tools that share a key take turns: the key picks the one used last, and Shift with it the next.'));
      for (const r of hits) els.push(rowEl(r, map, targets));
      shown += hits.length;
    }
    const fixed = FIXED_KEYS.filter((f) => has(`fixed ${f.label} ${fixedKey(f.key)}`));
    if (fixed.length) {
      els.push(h('div', { class: 'form-section km-section' }, 'Fixed keys'));
      els.push(h('div', { class: 'km-note' }, "These are part of how the tools work, so they can't be changed."));
      for (const f of fixed) {
        els.push(h('div', { class: 'km-row fixed' }, h('span', { class: 'km-icon' }), h('span', { class: 'km-label' }, f.label), h('span', { class: 'km-keys' }, h('span', { class: 'kbd' }, fixedKey(f.key)))));
      }
    }
    if (!els.length) els.push(h('div', { class: 'panel-empty' }, sq?.key ? `Nothing has ${fmtKey(shortcutText(sq))}.` : `Nothing matches “${q}”.`));
    const top = list.scrollTop;
    list.replaceChildren(...els);
    list.scrollTop = q === lastQuery ? top : 0;
    lastQuery = q;
    count.textContent = q ? `${shown} found` : `${shown} commands and tools`;
  };

  search.addEventListener('input', () => {
    stopRecording();
    render();
  });
  // Enter or Down in the search box goes to the first shortcut found, rather than closing the window
  search.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== 'ArrowDown') || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    list.querySelector<HTMLElement>('.km-key, .km-add')?.focus();
  });
  const off = onKeymapChange(render);
  dlg.beforeClose = () => {
    stopRecording();
    off();
  };
  dlg.add(search, list, h('div', { class: 'km-status' }, hint, count));
  const footButton = (text: string, run: () => Promise<void>) =>
    dlg.button(text, null, {
      left: true,
      onClick: () => {
        void run();
        return false;
      },
    });
  footButton('Import…', importKeys);
  footButton('Export…', exportKeys);
  footButton('Reset All', resetAll);
  dlg.button('Close', true, { primary: true });
  render();
  await dlg.open();
}
