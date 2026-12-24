// The keymap's rules: which keys run which commands and pick which tools, worked out from the shortcuts the code gives
// them and the changes made in Edit › Keyboard Shortcuts; which keys can't be shortcuts; and what giving a key to one
// command takes from the others. Plain functions with no window, so the rules can be tested on their own.

/** A shortcut as the app writes it: the modifiers in the order Mod, Alt, Shift, then the key ("Mod+Shift+S", "F1", "["). */
export type Combo = string;

/** What a shortcut is for: a command's id, or a tool as "tool:" and the tool's id. */
export type TargetId = string;

/** A command or tool, with the shortcuts the code gives it. */
export interface Target {
  id: TargetId;
  keys: string[];
}

/** The user's changes: every shortcut of each command or tool they changed (an empty list: none at all). */
export type KeyChanges = Record<TargetId, Combo[]>;

export interface Keymap {
  /** The shortcuts each command and tool has now, first the one the menus show. */
  keys: Map<TargetId, Combo[]>;
  /** What each shortcut is for: a single command, or the tools that share it. */
  byCombo: Map<Combo, TargetId[]>;
}

type Mod = 'Mod' | 'Alt' | 'Shift';
const MOD_ORDER: Mod[] = ['Mod', 'Alt', 'Shift'];

const TOOL = 'tool:';
export const toolTarget = (toolId: string): TargetId => `${TOOL}${toolId}`;
export const isToolTarget = (id: TargetId) => id.startsWith(TOOL);
/** The tool's id in a tool's target ("tool:pencil" gives "pencil"). */
export const toolOf = (id: TargetId) => id.slice(TOOL.length);

/** The mouse's side buttons as shortcuts name them: X1 (usually Back) and X2 (usually Forward). */
export const MOUSE_X1 = 'MouseX1';
export const MOUSE_X2 = 'MouseX2';

// ---------- reading shortcuts ----------

const MOD_NAMES: Record<string, Mod> = {
  mod: 'Mod', ctrl: 'Mod', control: 'Mod', ctl: 'Mod', cmd: 'Mod', command: 'Mod', meta: 'Mod',
  alt: 'Alt', option: 'Alt', opt: 'Alt',
  shift: 'Shift',
};

const NAMED_KEYS = [
  'Enter', 'Tab', 'Space', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Pause', 'ContextMenu', 'PrintScreen', MOUSE_X1, MOUSE_X2,
];

/** Other names people and files give keys. The plus key is written "=", as the key it is on. */
const KEY_ALIASES: Record<string, string> = {
  esc: 'Escape', return: 'Enter', del: 'Delete', ins: 'Insert', spacebar: 'Space', bksp: 'Backspace',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  pgup: 'PageUp', pgdn: 'PageDown', pgdown: 'PageDown',
  x1: MOUSE_X1, x2: MOUSE_X2, mouse4: MOUSE_X1, mouse5: MOUSE_X2,
  plus: '=', minus: '-', comma: ',', period: '.',
};

function keyName(k: string): string | null {
  if (!k) return null;
  if (k.length === 1) {
    if (k === '+') return '=';
    if (k.trim() === '' || k < ' ') return null;
    const up = k.toUpperCase();
    return up.length === 1 ? up : k;
  }
  const lower = k.toLowerCase();
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(lower);
  if (f) return `F${f[1]}`;
  return KEY_ALIASES[lower] ?? NAMED_KEYS.find((n) => n.toLowerCase() === lower) ?? null;
}

/**
 * Reads a shortcut as people and files write it ("ctrl+shift+s", "Shift+Ctrl+S", "Cmd+K", "Ctrl++") the way the app
 * writes it ("Mod+Shift+S", "Mod+="). Null for anything that is no shortcut: no key, a modifier alone or a word.
 */
export function parseCombo(text: unknown): Combo | null {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!s || s.length > 40) return null;
  // the key comes last; "Ctrl++" ends in the plus key itself
  let keyPart: string;
  let modPart: string;
  if (s === '+') {
    keyPart = '+';
    modPart = '';
  } else if (s.endsWith('++')) {
    keyPart = '+';
    modPart = s.slice(0, -2);
  } else {
    const i = s.lastIndexOf('+');
    keyPart = s.slice(i + 1);
    modPart = i < 0 ? '' : s.slice(0, i);
    if (i === 0) return null;
  }
  const mods = new Set<Mod>();
  if (modPart) {
    for (const p of modPart.split('+')) {
      const m = MOD_NAMES[p.trim().toLowerCase()];
      if (!m) return null;
      mods.add(m);
    }
  }
  const key = keyName(keyPart.trim());
  if (!key) return null;
  return [...MOD_ORDER.filter((m) => mods.has(m)), key].join('+');
}

/** A shortcut's modifiers and key. */
export function splitCombo(combo: Combo): { mods: Mod[]; key: string } {
  const parts = combo.split('+');
  const key = parts.pop() ?? '';
  return { mods: parts.filter((p): p is Mod => (MOD_ORDER as string[]).includes(p)), key };
}

/** The same shortcut without one of its modifiers ("Shift+B" without Shift is "B"). */
export function withoutMod(combo: Combo, mod: Mod): Combo {
  const { mods, key } = splitCombo(combo);
  return [...mods.filter((m) => m !== mod), key].join('+');
}

/** The shortcut name of a mouse button (MouseEvent.button 3 and 4 are the side buttons), or null for the others. */
export function mouseButtonKey(button: number): string | null {
  return button === 3 ? MOUSE_X1 : button === 4 ? MOUSE_X2 : null;
}

/** The shortcut a press of a mouse side button makes with the modifiers held ("Shift+MouseX1"), or null. */
export function mouseCombo(e: { button: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): Combo | null {
  const key = mouseButtonKey(e.button);
  if (!key) return null;
  return [e.ctrlKey || e.metaKey ? 'Mod' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+');
}

/**
 * Why a shortcut can't be given to anything, or null when it can: keys that cancel, pan or set the opacity everywhere,
 * and keys Windows or the developer tools take before the app sees them.
 */
export function reservedWhy(combo: Combo): string | null {
  const { mods, key } = splitCombo(combo);
  const has = (m: Mod) => mods.includes(m);
  if (key === 'Escape') return 'Esc cancels what a tool is doing and stops playback.';
  if (key === 'Space' && has('Alt') && !has('Mod')) return 'Windows opens the window menu with it.';
  if (key === 'Space' && !has('Mod')) return 'Holding Space pans the canvas.';
  if (/^\d$/.test(key) && !has('Mod') && !has('Alt')) return "The number keys set the tool's opacity (with Shift, its flow).";
  // the app opens them on F12 with any modifiers (electron/main.ts)
  if (key === 'F12' || combo === 'Mod+Alt+Shift+I') return 'It opens the developer tools.';
  if (combo === 'Alt+F4') return 'Windows closes the window with it.';
  if (key === 'Tab' && has('Alt') && !has('Mod')) return 'Windows switches between windows with it.';
  if (combo === 'Mod+Alt+Delete') return 'It belongs to Windows.';
  if (key === 'PrintScreen') return 'Windows takes the Print Screen key for itself.';
  return null;
}

/**
 * Keys that are part of how the tools work, the same everywhere: they can't be changed. Listed in Edit › Keyboard
 * Shortcuts and Help › Keyboard Shortcuts.
 */
export const FIXED_KEYS: { label: string; key: string }[] = [
  { label: 'Pan (hold)', key: 'Space' },
  { label: 'Pick a color while painting (hold)', key: 'Alt' },
  { label: 'Move tool (hold)', key: 'Mod' },
  { label: 'Tool opacity 10% … 100%', key: '1 … 0' },
  { label: 'Tool flow 10% … 100%', key: 'Shift+1 … Shift+0' },
  { label: 'Next tool on the same key', key: 'Shift+its key' },
  { label: 'Straight line on from the last point', key: 'Shift+click' },
  { label: 'Snap that line to a clean ratio (1:1, 2:1 …)', key: 'Shift+Ctrl+click' },
  { label: 'Nudge (Move tool, Free Transform)', key: 'Arrows' },
  { label: 'Remove the last point (polygon tools)', key: 'Backspace' },
  { label: 'Flip the tile to stamp (Tile Stamp)', key: 'Space+X / Space+Y' },
  { label: 'Pick the tile under the pointer (Tile Stamp)', key: 'Alt+click' },
  { label: 'Erase the terrain (Terrain Brush)', key: 'Alt+drag' },
  { label: 'Apply / cancel transform or crop', key: 'Enter / Esc' },
  { label: 'Finish / drop a polygon or curve', key: 'Enter / Esc' },
  { label: 'Stop playing', key: 'Esc' },
];

// ---------- the keymap ----------

const MAX_TARGETS = 5000;
const MAX_KEYS = 12;

/**
 * The changes kept in the settings or read from a file, checked: lists of shortcuts the app can read, each once, and
 * none of the keys that can't be shortcuts. Ids of commands that aren't there (any more) are kept, and left unused.
 */
export function readChanges(raw: unknown): KeyChanges {
  const out: KeyChanges = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || id.length > 200 || ++n > MAX_TARGETS) continue;
    const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : value === null ? [] : undefined;
    if (!list) continue;
    const keys: Combo[] = [];
    for (const k of list.slice(0, MAX_KEYS * 2)) {
      const c = parseCombo(k);
      if (c && !reservedWhy(c) && !keys.includes(c) && keys.length < MAX_KEYS) keys.push(c);
    }
    out[id] = keys;
  }
  return out;
}

const own = (changes: KeyChanges, id: TargetId): Combo[] | null => (Object.prototype.hasOwnProperty.call(changes, id) ? changes[id] : null);

/** A target's shortcuts as the code gives them, written the app's way. */
export function defaultsOf(targets: Target[], id: TargetId): Combo[] {
  const t = targets.find((x) => x.id === id);
  const out: Combo[] = [];
  for (const k of t?.keys ?? []) {
    const c = parseCombo(k);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/**
 * Works out every shortcut: each command and tool has its own defaults unless the user changed it. A key the user gave
 * to one command is taken from whatever else has it by default (a later version's new command included), and a key is
 * one command's alone: when two commands' defaults share one, the first defined keeps it. Tools may share a key, as the
 * tools of a toolbox group do, but not with a command, which keeps it. Changes to commands and tools that aren't there
 * are passed over.
 */
export function buildKeymap(targets: Target[], raw: unknown): Keymap {
  const changes = readChanges(raw);
  const known = new Set(targets.map((t) => t.id));
  const takenByCommand = new Set<Combo>();
  const takenByTool = new Set<Combo>();
  for (const [id, list] of Object.entries(changes)) {
    if (!known.has(id)) continue;
    for (const c of list) (isToolTarget(id) ? takenByTool : takenByCommand).add(c);
  }
  const keys = new Map<TargetId, Combo[]>();
  const byCombo = new Map<Combo, TargetId[]>();
  // commands before tools, so a key that both have goes to the command, as key presses do
  const ordered = [...targets.filter((t) => !isToolTarget(t.id)), ...targets.filter((t) => isToolTarget(t.id))];
  for (const t of ordered) {
    if (keys.has(t.id)) continue;
    const tool = isToolTarget(t.id);
    const mine = own(changes, t.id);
    const list = mine ?? defaultsOf(targets, t.id).filter((c) => !takenByCommand.has(c) && (tool || !takenByTool.has(c)));
    const kept: Combo[] = [];
    for (const c of list) {
      const holders = byCombo.get(c);
      if (holders) {
        if (!tool || !isToolTarget(holders[0])) continue;
        holders.push(t.id);
      } else byCombo.set(c, [t.id]);
      kept.push(c);
    }
    keys.set(t.id, kept);
  }
  return { keys, byCombo };
}

/** Whether a command's or tool's shortcuts differ from the ones the code gives it. */
export function isChanged(targets: Target[], map: Keymap, id: TargetId): boolean {
  const now = map.keys.get(id) ?? [];
  const def = defaultsOf(targets, id);
  return now.length !== def.length || now.some((c, i) => c !== def[i]);
}

/**
 * Who would lose a shortcut given to `target`: the command that has it, or every tool that has it when it goes to a
 * command. A tool given a key other tools have shares it with them.
 */
export function takers(map: Keymap, target: TargetId, combo: Combo): TargetId[] {
  const holders = (map.byCombo.get(combo) ?? []).filter((id) => id !== target);
  return isToolTarget(target) ? holders.filter((id) => !isToolTarget(id)) : holders;
}

/** The tools a tool given this shortcut would share it with. */
export function sharers(map: Keymap, target: TargetId, combo: Combo): TargetId[] {
  if (!isToolTarget(target)) return [];
  return (map.byCombo.get(combo) ?? []).filter((id) => id !== target && isToolTarget(id));
}

/** Takes a shortcut from everything but `target` that has it or names it in its changes (other tools keep it for a tool). */
function release(changes: KeyChanges, map: Keymap, target: TargetId, combo: Combo): KeyChanges {
  const next = { ...changes };
  const losers = new Set(takers(map, target, combo));
  for (const [id, list] of Object.entries(changes)) {
    if (id !== target && list.includes(combo) && !(isToolTarget(target) && isToolTarget(id))) losers.add(id);
  }
  for (const id of losers) next[id] = (own(next, id) ?? map.keys.get(id) ?? []).filter((c) => c !== combo);
  return next;
}

/**
 * Gives `target` a shortcut in place of its shortcut at `index` (or after its others), taking it from whatever has it
 * (see takers). Returns the new changes.
 */
export function assignKey(changes: KeyChanges, map: Keymap, target: TargetId, combo: Combo, index = -1): KeyChanges {
  const next = release(changes, map, target, combo);
  const mine = [...(map.keys.get(target) ?? [])];
  if (index >= 0 && index < mine.length) mine[index] = combo;
  else mine.push(combo);
  next[target] = mine.filter((c, i) => mine.indexOf(c) === i);
  return next;
}

/** Takes one shortcut away from `target`. */
export function removeKey(changes: KeyChanges, map: Keymap, target: TargetId, combo: Combo): KeyChanges {
  return { ...changes, [target]: (map.keys.get(target) ?? []).filter((c) => c !== combo) };
}

/** Who would lose a shortcut if `target` went back to its own: whatever has one of them now (see takers). */
export function resetTakers(targets: Target[], map: Keymap, target: TargetId): { combo: Combo; ids: TargetId[] }[] {
  return defaultsOf(targets, target)
    .map((combo) => ({ combo, ids: takers(map, target, combo) }))
    .filter((x) => x.ids.length);
}

/** Gives `target` back the shortcuts the code gives it, taking them from whatever has them now. */
export function resetTarget(targets: Target[], changes: KeyChanges, map: Keymap, target: TargetId): KeyChanges {
  let next = { ...changes };
  for (const combo of defaultsOf(targets, target)) next = release(next, map, target, combo);
  delete next[target];
  return next;
}

/**
 * The tool a tool shortcut picks out of the tools that share it (in toolbox order): the current tool stays, or with
 * `next` (Shift) the one after it, round again after the last; otherwise the one last used in its toolbox group, else
 * the first.
 */
export function pickTool(ids: string[], current: string, lastUsed: (id: string) => boolean, next: boolean): string {
  const i = ids.indexOf(current);
  if (i >= 0) return next ? ids[(i + 1) % ids.length] : current;
  return ids.find(lastUsed) ?? ids[0];
}

// ---------- files ----------

const FORMAT = 'maginetic-keymap';

/** The changes as a JSON file to keep or share (Export in Edit › Keyboard Shortcuts). */
export function keymapJson(changes: KeyChanges): string {
  const sorted: KeyChanges = {};
  for (const id of Object.keys(changes).sort()) sorted[id] = changes[id];
  return `${JSON.stringify({ format: FORMAT, version: 1, shortcuts: sorted }, null, 2)}\n`;
}

/**
 * Reads a keymap file written by keymapJson (or an object of command ids and shortcuts alone). `skipped` counts the
 * shortcuts left out because they can't be read or can't be shortcuts.
 */
export function readKeymapJson(text: string): { changes: KeyChanges; skipped: number } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: 'The file is not a keymap: it is not JSON.' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'The file is not a keymap.' };
  const o = data as Record<string, unknown>;
  if (o.format !== undefined && o.format !== FORMAT) return { error: 'The file is a different kind of JSON file, not a Maginetic keymap.' };
  const raw = o.format === FORMAT || o.shortcuts !== undefined ? o.shortcuts : o;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The file has no shortcuts in it.' };
  const changes = readChanges(raw);
  let given = 0;
  for (const v of Object.values(raw as Record<string, unknown>)) given += Array.isArray(v) ? v.length : typeof v === 'string' ? 1 : 0;
  const kept = Object.values(changes).reduce((n, l) => n + l.length, 0);
  return { changes, skipped: Math.max(0, given - kept) };
}
