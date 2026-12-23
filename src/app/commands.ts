// Command registry: every menu item and shortcut runs a named command.
import type { MenuItem } from '../ui/menu';
import { toast } from '../ui/feedback';

export interface Command {
  id: string;
  label: string;
  /**
   * Shortcut, e.g. "Mod+Shift+S". Extra bindings go in `keys`. These are the defaults: once the keymap is installed
   * (app/keys.ts) both hold the shortcuts in use, which Edit › Keyboard Shortcuts can change.
   */
  key?: string;
  keys?: string[];
  icon?: string;
  run: () => unknown;
  enabled?: () => boolean;
  checked?: () => boolean;
  /** Runs once while its key is held down, not again as the key repeats (toggles always do). */
  once?: boolean;
}

export const commands = new Map<string, Command>();
const byKey = new Map<string, string>();
/** Each command's shortcuts as its definition gives them, before any changes in Edit › Keyboard Shortcuts. */
const defaultKeys = new Map<string, string[]>();
/** Set by the keymap (app/keys.ts) to give commands defined later the user's shortcuts too. */
let keymapHook: (() => void) | null = null;

export function defineCommands(list: Command[]) {
  for (const c of list) {
    // a command defined again as the same object already holds the keymap's shortcuts, not its own
    if (commands.get(c.id) !== c || !defaultKeys.has(c.id)) defaultKeys.set(c.id, [c.key, ...(c.keys ?? [])].filter((k): k is string => !!k));
    commands.set(c.id, c);
    for (const k of [c.key, ...(c.keys ?? [])]) if (k) byKey.set(normalizeCombo(k), c.id);
  }
  keymapHook?.();
}

/** A command's shortcuts as its definition gives them. */
export function defaultKeysOf(id: string): string[] {
  return defaultKeys.get(id) ?? [];
}

/**
 * Gives every command the shortcuts it has now (the keymap's: the defaults with the user's changes), so the menus, the
 * Command Palette and tooltips show them and key presses find them. `hook` runs again whenever commands are defined.
 */
export function useCommandKeys(keysOf: (id: string) => string[], hook: () => void) {
  keymapHook = hook;
  byKey.clear();
  for (const c of commands.values()) {
    const list = keysOf(c.id);
    c.key = list[0];
    c.keys = list.length > 1 ? list.slice(1) : undefined;
    for (const k of list) if (!byKey.has(k)) byKey.set(k, c.id);
  }
}

export function isEnabled(id: string): boolean {
  const c = commands.get(id);
  return !!c && (!c.enabled || c.enabled());
}

export async function runCommand(id: string): Promise<boolean> {
  const c = commands.get(id);
  if (!c) {
    console.warn(`[maginetic] unknown command ${id}`);
    return false;
  }
  if (c.enabled && !c.enabled()) return false;
  try {
    await c.run();
  } catch (err) {
    console.error(err);
    toast(`${c.label.replace(/…$/, '')} failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
  }
  return true;
}

/** Menu item for a command (label, shortcut, enabled and checked state come from the command). */
export function item(id: string, over: Partial<MenuItem> = {}): MenuItem {
  const c = commands.get(id);
  if (!c) return { label: `?${id}`, disabled: true };
  return {
    label: c.label,
    key: c.key,
    command: id,
    icon: c.icon,
    disabled: () => !!c.enabled && !c.enabled(),
    checked: c.checked ? () => c.checked!() : undefined,
    action: () => void runCommand(id),
    ...over,
  };
}

export function shortcutOf(id: string) {
  return commands.get(id)?.key;
}

// ---------- key combos ----------

const CODE_NAMES: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  NumpadAdd: '=',
  NumpadSubtract: '-',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Space: 'Space',
};

/** Builds "Mod+Alt+Shift+K" from a keyboard event (layout-independent for letters, digits and symbols). */
export function comboOf(e: KeyboardEvent): string {
  let k: string;
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  else if (/^Numpad\d$/.test(e.code)) k = e.code.slice(6);
  else if (CODE_NAMES[e.code]) k = CODE_NAMES[e.code];
  else k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(k);
  return parts.join('+');
}

export function normalizeCombo(k: string): string {
  const parts = k.split('+');
  const key = parts.pop()!;
  const mods = new Set(parts.map((p) => (p === 'Ctrl' || p === 'Cmd' ? 'Mod' : p)));
  const out: string[] = [];
  for (const m of ['Mod', 'Alt', 'Shift']) if (mods.has(m)) out.push(m);
  out.push(key.length === 1 ? key.toUpperCase() : key);
  return out.join('+');
}

export function commandForCombo(combo: string): string | undefined {
  return byKey.get(combo);
}

/** Every command with a shortcut: `key` is the one menus show, `keys` all of them. */
export function allShortcuts(): { id: string; label: string; key: string; keys: string[] }[] {
  const out: { id: string; label: string; key: string; keys: string[] }[] = [];
  for (const c of commands.values()) if (c.key) out.push({ id: c.id, label: c.label.replace(/…$/, ''), key: c.key, keys: [c.key, ...(c.keys ?? [])] });
  return out;
}
