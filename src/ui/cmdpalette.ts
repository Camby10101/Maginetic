// Command palette (Ctrl+Shift+P): type a few letters of any menu command and press Enter. It reads the live menus, so
// it offers what they offer right now, with their paths, shortcuts and ticks; commands that can't run at the moment are
// dimmed. Recently used commands come first. Typing a shortcut ("ctrl+shift+s", "shift f1") finds the command it runs.
import { comboOf, commandForCombo, commands as registry, normalizeCombo, runCommand, type Command } from '../app/commands';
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
  /** The command's other shortcuts (Redo: Ctrl+Y), found by a shortcut search. */
  keys?: string[];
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
  const byId = new Map(cmds.map((c) => [c.id, c]));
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
      // items made by item() name their command; the others are known by shortcut or label
      const ids = it.command && byId.has(it.command) ? [it.command] : find(it);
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
        keys: cmd ? byId.get(cmd)?.keys : undefined,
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
      keys: c.keys,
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

// ---------- finding commands by shortcut ----------

type Modifier = 'Mod' | 'Alt' | 'Shift';

/** A shortcut typed into the palette: its modifiers and its key (null: any key with these modifiers). */
export interface ShortcutQuery {
  mods: Modifier[];
  key: string | null;
}

const MOD_WORDS: Record<string, Modifier> = {
  ctrl: 'Mod', control: 'Mod', ctl: 'Mod', cmd: 'Mod', command: 'Mod', meta: 'Mod', mod: 'Mod', '⌘': 'Mod', '⌃': 'Mod',
  shift: 'Shift', '⇧': 'Shift',
  alt: 'Alt', option: 'Alt', opt: 'Alt', '⌥': 'Alt',
};
const MOD_RE = /^(ctrl|control|ctl|cmd|command|meta|mod|shift|alt|option|opt|⌘|⌃|⇧|⌥)/;
/** Between keys: "+", spaces, or "-" when more follows ("ctrl-s"). */
const SEP_RE = /^\s*\+\s*|^\s*-\s*(?=\S)|^\s+/;

/** Keys by the names people type, as shortcuts spell them. */
const KEY_NAMES: Record<string, string> = {
  enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', del: 'Delete', delete: 'Delete', backspace: 'Backspace', bksp: 'Backspace',
  tab: 'Tab', home: 'Home', end: 'End', space: 'Space', spacebar: 'Space', ins: 'Insert', insert: 'Insert',
  pgup: 'PageUp', pageup: 'PageUp', pgdn: 'PageDown', pgdown: 'PageDown', pagedown: 'PageDown',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
  comma: ',', period: '.', dot: '.', slash: '/', backslash: '\\', minus: '-', dash: '-', hyphen: '-', plus: '=', equals: '=', equal: '=',
  semicolon: ';', quote: "'", apostrophe: "'", backquote: '`', backtick: '`', grave: '`', bracketleft: '[', bracketright: ']',
};

function keyName(t: string): string | null {
  if (/^f([1-9]|1\d|2[0-4])$/.test(t)) return t.toUpperCase();
  if (t.length === 1) return t === '+' ? '=' : /[a-z0-9]/.test(t) ? t.toUpperCase() : /[[\]\\=,./;'`-]/.test(t) ? t : null;
  return KEY_NAMES[t.replace(/\s+/g, '')] ?? null;
}

/**
 * Reads a query as a shortcut: modifiers then a key ("ctrl+shift+s", "shift f1", "alt-n", "⌘S"), modifiers alone when
 * there are two or more or they end in "+" ("ctrl+shift", "alt+": every shortcut with them), or a function key alone
 * ("f1"). Null for anything else, so words such as "command palette" or "shift" stay searches.
 */
export function shortcutQuery(query: string): ShortcutQuery | null {
  let s = query.trim().toLowerCase();
  const mods = new Set<Modifier>();
  let open = false;
  for (let m = MOD_RE.exec(s); m; m = MOD_RE.exec(s)) {
    const rest = s.slice(m[1].length);
    const sep = SEP_RE.exec(rest);
    // a word that only starts like one ("commodore", "modify") is no modifier; ⌘ and its kind need no separator
    if (!sep && rest && m[1].length > 1) break;
    mods.add(MOD_WORDS[m[1]]);
    open = !!sep;
    s = sep ? rest.slice(sep[0].length) : rest;
  }
  const order = (['Mod', 'Alt', 'Shift'] as Modifier[]).filter((x) => mods.has(x));
  if (!s) return order.length && (open || order.length > 1) ? { mods: order, key: null } : null;
  const key = keyName(s);
  if (!key) return null;
  if (!order.length && !/^F\d/.test(key)) return null;
  return { mods: order, key };
}

/** The query's shortcut as the app writes them ("Mod+Shift+S", or "Mod+Shift" for modifiers alone). */
export const shortcutText = (q: ShortcutQuery) => [...q.mods, ...(q.key ? [q.key] : [])].join('+');

/** The commands a shortcut runs (with the binding that matched), in menu order. */
export function shortcutMatches(entries: PaletteEntry[], q: ShortcutQuery): { entry: PaletteEntry; key: string }[] {
  const want = q.key ? normalizeCombo(shortcutText(q)) : null;
  const out: { entry: PaletteEntry; key: string }[] = [];
  for (const e of entries) {
    for (const k of [e.key, ...(e.keys ?? [])]) {
      if (!k) continue;
      const combo = normalizeCombo(k);
      const has = combo.split('+').slice(0, -1);
      if (want ? combo === want : q.mods.every((m) => has.includes(m))) {
        out.push({ entry: e, key: k });
        break;
      }
    }
  }
  return out;
}

export interface PaletteResult {
  entry: PaletteEntry;
  match: FuzzyMatch | null;
  field: number;
  /** A heading shown above this result, where a part of the list begins. */
  group?: string;
  /** The shortcut that found it, when a shortcut was typed. */
  key?: string;
}

/**
 * The commands to show for a query, best first; with no query, the recent ones (by id, latest first) and then all the
 * others in menu order. A query that reads as a shortcut lists the commands it runs first. `group` marks where each part
 * begins.
 */
export function paletteResults(entries: PaletteEntry[], query: string, recentIds: string[] = [], limit = MAX_SHOWN): PaletteResult[] {
  if (!query.trim()) {
    const rank = (e: PaletteEntry) => recentIds.indexOf(e.id);
    const recent = entries.filter((e) => rank(e) >= 0).sort((a, b) => rank(a) - rank(b));
    const rest = entries.filter((e) => rank(e) < 0);
    return [
      ...recent.map((entry, i) => ({ entry, match: null, field: 0, group: i === 0 ? 'Recently used' : undefined })),
      ...rest.map((entry, i) => ({ entry, match: null, field: 0, group: i === 0 && recent.length ? 'All commands' : undefined })),
    ];
  }
  const found: PaletteResult[] = fuzzyFilter(entries, query, searchText, limit).map((r) => ({ entry: r.item, match: r.match, field: r.field }));
  const sq = shortcutQuery(query);
  const hits = sq ? shortcutMatches(entries, sq) : [];
  if (!sq || !hits.length) return found;
  const shown = new Set(hits.map((x) => x.entry));
  const rest = found.filter((r) => !shown.has(r.entry));
  const head = sq.key ? `Shortcut ${fmtKey(shortcutText(sq))}` : `Shortcuts with ${fmtKey(shortcutText(sq))}`;
  return [
    ...hits.map((x, i): PaletteResult => ({ entry: x.entry, match: null, field: 0, key: x.key, group: i === 0 ? head : undefined })),
    ...rest.map((r, i): PaletteResult => ({ ...r, group: i === 0 ? 'Other matches' : undefined })),
  ].slice(0, limit);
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
        s.key ? h('kbd', { class: 'hit' }, fmtKey(s.key)) : e.key ? h('kbd', null, fmtKey(e.key)) : null,
      );
      rows.push(row);
      els.push(row);
    });
    const sq = shortcutQuery(q);
    if (!shown.length) {
      const text = sq?.key ? `No command uses ${fmtKey(shortcutText(sq))}.` : sq ? `No command uses ${fmtKey(shortcutText(sq))} with a key.` : `No command matches “${q}”. Try fewer letters, or a word from its menu.`;
      els.push(h('div', { class: 'cmdp-empty' }, text));
    }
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
    } else if ((mod || e.altKey || /^F\d+$/.test(e.key)) && commandForCombo(comboOf(e)) === 'help.commandPalette') {
      // the palette's own shortcut again (whichever it is now, unless it is a key for typing): start a new search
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
