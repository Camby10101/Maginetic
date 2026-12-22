// Command palette (Ctrl+Shift+P): type a few letters of any menu command and press Enter. It reads the live menus, so
// it offers what they offer right now, with their paths, shortcuts and ticks; commands that can't run at the moment are
// dimmed. Recently used commands come first.
import { commands as registry, runCommand, type Command } from '../app/commands';
import { fuzzyFilter, type FuzzyMatch } from '../app/fuzzy';
import '../styles/cmdpalette.css';
import { fmtKey, h, reveal } from './dom';
import { icon } from './icons';
import { closeMenus, type MenuItem } from './menu';

export interface MenuSource {
  /** The menu's id ("edit"), which commands outside every menu are filed under by the start of their own id. */
  id?: string;
  label: string;
  items: () => MenuItem[];
}

export interface PaletteEntry {
  /** What recent commands are remembered by: the command's id when it is a command, else its path and label. */
  id: string;
  label: string;
  /** The menus it is in, e.g. "Image › Adjustments". */
  path: string;
  key?: string;
  icon?: string;
  checked: boolean;
  /** Whether it is a toggle, so screen readers hear "not checked" when it is off. */
  checkable?: boolean;
  enabled: boolean;
  /** Other places the same command shows, for searching. */
  also: string[];
  run: () => void;
}

const val = <T,>(v: T | (() => T) | undefined, d: T): T => (v === undefined ? d : typeof v === 'function' ? (v as () => T)() : v);
const clean = (s: string) => s.replace(/…$/, '').trim();
const SEP = ' › ';
const RECENT_KEY = 'maginetic.recentCommands';
const MAX_RECENT = 8;
const MAX_SHOWN = 100;

/**
 * Finds the commands a menu item may be: menu items made from commands carry the command's shortcut, or else its label
 * and icon. More than one when that can't tell them apart (an adjustment's label is both an Image and a Layer command).
 */
function commandIndex(list: Iterable<Command>): (it: MenuItem) => string[] {
  const byKey = new Map<string, string[]>();
  const byLabel = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, k: string, id: string) => m.set(k, [...(m.get(k) ?? []), id]);
  for (const c of list) {
    if (c.key) add(byKey, c.key, c.id);
    else add(byLabel, `${c.label}|${c.icon ?? ''}`, c.id);
  }
  return (it) => (it.key ? byKey.get(it.key) : byLabel.get(`${it.label}|${it.icon ?? ''}`)) ?? [];
}

/**
 * Every command the menus offer right now, in menu order, each once, with its menu path. Hidden items are left out and
 * disabled ones kept (marked). Commands of `list` that are in no menu at all come last, filed under the menu their id
 * starts with.
 */
export function paletteEntries(menus: MenuSource[], list: Iterable<Command> = registry.values()): PaletteEntry[] {
  const cmds = [...list];
  const find = commandIndex(cmds);
  const out: PaletteEntry[] = [];
  const byKey = new Map<string, PaletteEntry>();
  const placed = new Set<string>();
  const walk = (items: MenuItem[], path: string[], hidden: boolean, depth: number) => {
    items.forEach((it, index) => {
      if (it.sep || !it.label) return;
      const off = hidden || val(it.hidden, false);
      if (it.submenu) {
        if (depth < 4) walk(val(it.submenu, [] as MenuItem[]), [...path, clean(it.label)], off, depth + 1);
        return;
      }
      const ids = find(it);
      for (const id of ids) placed.add(id);
      const cmd = ids.length === 1 ? ids[0] : null;
      if (off || !it.action) return;
      const label = clean(it.label);
      // one entry per command under each name; items that are no command are told apart by their place in their menu
      const key = cmd ? `cmd:${cmd}|${label}` : `${path[path.length - 1]}|${label}|${it.key ?? ''}|${index}`;
      const seen = byKey.get(key);
      if (seen) {
        seen.also.push(`${path.join(' ')} ${label}`);
        return;
      }
      const e: PaletteEntry = {
        id: cmd ? `cmd:${cmd}` : `${path.join(SEP)}|${label}`,
        label,
        path: path.join(SEP),
        key: it.key,
        icon: it.icon,
        checked: val(it.checked, false),
        checkable: it.checked !== undefined,
        enabled: !val(it.disabled, false),
        also: [],
        run: it.action,
      };
      byKey.set(key, e);
      out.push(e);
    });
  };
  for (const m of menus) {
    try {
      walk(m.items(), [m.label], false, 0);
    } catch (err) {
      console.warn('[maginetic] the command palette could not read a menu', err);
    }
  }
  for (const c of cmds) {
    if (placed.has(c.id)) continue;
    const prefix = c.id.split('.')[0];
    const menu = menus.find((m) => m.id === prefix)?.label ?? prefix.charAt(0).toUpperCase() + prefix.slice(1);
    out.push({
      id: `cmd:${c.id}`,
      label: clean(c.label),
      path: menu,
      key: c.key,
      icon: c.icon,
      checked: !!c.checked?.(),
      checkable: !!c.checked,
      enabled: !c.enabled || c.enabled(),
      also: [],
      run: () => void runCommand(c.id),
    });
  }
  return out;
}

/** What to search a command by: its label first (preferred, and highlighted), then its path, then other places it shows. */
export function searchText(e: PaletteEntry): string[] {
  return [e.label, `${e.path.split(SEP).join(' ')} ${e.label}`, ...e.also];
}

/**
 * The commands to show for a query, best first; with no query, the recent ones (by id, latest first) and then all the
 * others in menu order. `group` marks where each part begins.
 */
export function paletteResults(entries: PaletteEntry[], query: string, recentIds: string[] = [], limit = MAX_SHOWN): { entry: PaletteEntry; match: FuzzyMatch | null; field: number; group?: string }[] {
  if (!query.trim()) {
    const rank = (e: PaletteEntry) => recentIds.indexOf(e.id);
    const recent = entries.filter((e) => rank(e) >= 0).sort((a, b) => rank(a) - rank(b));
    const rest = entries.filter((e) => rank(e) < 0);
    return [
      ...recent.map((entry, i) => ({ entry, match: null, field: 0, group: i === 0 ? 'Recently used' : undefined })),
      ...rest.map((entry, i) => ({ entry, match: null, field: 0, group: i === 0 && recent.length ? 'All commands' : undefined })),
    ];
  }
  return fuzzyFilter(entries, query, searchText, limit).map((r) => ({ entry: r.item, match: r.match, field: r.field }));
}

function recent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function remember(e: PaletteEntry) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([e.id, ...recent().filter((x) => x !== e.id)].slice(0, MAX_RECENT)));
  } catch {
    /* storage full or off: the palette still works */
  }
}

/** The label with the matched letters marked. */
function marked(text: string, m: FuzzyMatch | null): HTMLElement {
  const el = h('span', { class: 'cmdp-label' });
  const at = new Set(m?.positions ?? []);
  let run = '';
  let bold = false;
  const flush = () => {
    if (!run) return;
    el.append(bold ? h('b', null, run) : run);
    run = '';
  };
  [...text].forEach((ch, i) => {
    const b = at.has(i);
    if (b !== bold) {
      flush();
      bold = b;
    }
    run += ch;
  });
  flush();
  return el;
}

let open: { layer: HTMLElement; input: HTMLInputElement } | null = null;

/** Whether the palette is open. */
export function commandPaletteOpen(): boolean {
  return !!open;
}

const HINT = '↑ ↓ to choose · Enter to run · Esc to close';

/** Opens the palette over the window (or brings the focus back to it). */
/**
 * Opens the palette. `whyOff` says why a greyed-out command can't be used (no document, no selection…), when
 * that can be told.
 */
export function openCommandPalette(menus: MenuSource[], whyOff?: (e: PaletteEntry) => string | null) {
  if (open) {
    open.input.focus();
    open.input.select();
    return;
  }
  closeMenus();
  const before = document.activeElement as HTMLElement | null;
  const entries = paletteEntries(menus);
  const recents = recent();
  const input = h('input', {
    class: 'cmdp-input',
    type: 'text',
    spellcheck: false,
    autocomplete: 'off',
    placeholder: 'Type a command, e.g. "new layer" or "export sheet"',
    role: 'combobox',
    'aria-label': 'Command',
    'aria-expanded': 'true',
    'aria-autocomplete': 'list',
    'aria-controls': 'cmdp-list',
  });
  const list = h('div', { class: 'cmdp-list', id: 'cmdp-list', role: 'listbox', 'aria-label': 'Commands' });
  const note = h('span', { class: 'cmdp-note' }, HINT);
  const count = h('span', { class: 'cmdp-count' });
  const box = h(
    'div',
    { class: 'cmdp', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command palette' },
    h('div', { class: 'cmdp-search' }, icon('zoom'), input),
    list,
    h('div', { class: 'cmdp-foot' }, note, count),
  );
  const layer = h('div', { class: 'cmdp-layer' }, box);
  let shown: ReturnType<typeof paletteResults> = [];
  let rows: HTMLElement[] = [];
  let at = -1;

  const close = (refocus: boolean) => {
    layer.remove();
    open = null;
    document.removeEventListener('keydown', onKey, true);
    if (refocus && before?.isConnected) before.focus?.();
  };
  const run = (i: number) => {
    const s = shown[i];
    if (!s) return;
    if (!s.entry.enabled) {
      const why = whyOff?.(s.entry);
      note.textContent = why ? `“${s.entry.label}”: ${why}` : `“${s.entry.label}” can't be used right now.`;
      note.classList.add('warn');
      return;
    }
    close(false);
    remember(s.entry);
    // after the palette is gone and this key has been handled, so a command that opens a dialog gets the focus
    // (a timeout rather than an animation frame, which a window behind others may not get for a while)
    setTimeout(() => s.entry.run(), 0);
  };
  const highlight = (i: number) => {
    if (at >= 0) rows[at]?.classList.remove('on');
    rows[at]?.setAttribute('aria-selected', 'false');
    at = rows.length ? Math.max(0, Math.min(rows.length - 1, i)) : -1;
    const row = rows[at];
    if (row) {
      row.classList.add('on');
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      reveal(row);
    } else input.removeAttribute('aria-activedescendant');
    note.textContent = HINT;
    note.classList.remove('warn');
  };
  const draw = () => {
    const q = input.value.trim();
    shown = paletteResults(entries, q, recents);
    rows = [];
    const els: HTMLElement[] = [];
    shown.forEach((s, i) => {
      const e = s.entry;
      if (s.group) els.push(h('div', { class: 'cmdp-group', role: 'presentation' }, s.group));
      const row = h(
        'div',
        {
          class: `cmdp-row${e.enabled ? '' : ' off'}`,
          id: `cmdp-${i}`,
          role: 'option',
          'aria-selected': 'false',
          'aria-disabled': e.enabled ? null : 'true',
          'aria-checked': e.checkable || e.checked ? String(e.checked) : null,
          onpointermove: () => at !== i && highlight(i),
          onclick: () => run(i),
        },
        h('span', { class: 'cmdp-icon' }, e.checked ? icon('check') : e.icon ? icon(e.icon) : null),
        s.field === 0 && s.match ? marked(e.label, s.match) : h('span', { class: 'cmdp-label' }, e.label),
        h('span', { class: 'cmdp-path' }, e.path),
        e.key ? h('kbd', null, fmtKey(e.key)) : null,
      );
      rows.push(row);
      els.push(row);
    });
    if (!shown.length) els.push(h('div', { class: 'cmdp-empty' }, `No command matches “${q}”. Try fewer letters, or a word from its menu.`));
    list.replaceChildren(...els);
    list.scrollTop = 0;
    count.textContent = q ? `${shown.length}${shown.length >= MAX_SHOWN ? '+' : ''} found` : `${entries.length} commands`;
    at = -1;
    highlight(0);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    const step = (d: number, wrap: boolean) => {
      e.preventDefault();
      if (!rows.length) return;
      const n = rows.length;
      highlight(wrap ? (((at + d) % n) + n) % n : at + d);
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) step(1, true);
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) step(-1, true);
    else if (e.key === 'PageDown') step(8, false);
    else if (e.key === 'PageUp') step(-8, false);
    else if (mod && e.key === 'Home') step(-rows.length, false);
    else if (mod && e.key === 'End') step(rows.length, false);
    else if (e.key === 'Enter') {
      e.preventDefault();
      run(at);
    } else if (mod && e.shiftKey && e.code === 'KeyP') {
      // the palette's own shortcut again: start a new search
      e.preventDefault();
      input.select();
    } else if (e.key === 'Alt') {
      // as in the app: keeps Windows from moving the focus to the window menu
      e.preventDefault();
    } else if (e.target !== input && e.key.length === 1 && !mod && !e.altKey) input.focus();
    // keys never reach the app's shortcuts while the palette is open
    e.stopPropagation();
  };
  input.addEventListener('input', draw);
  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) close(true);
  });
  // keep the focus in the search box when the list is clicked
  box.addEventListener('mousedown', (e) => {
    if (e.target !== input) e.preventDefault();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(layer);
  open = { layer, input };
  draw();
  input.focus();
}
