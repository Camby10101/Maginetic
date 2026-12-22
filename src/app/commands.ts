// Command registry: every menu item and shortcut runs a named command.
import type { MenuItem } from '../ui/menu';
import { toast } from '../ui/feedback';

export interface Command {
  id: string;
  label: string;
  /** Shortcut, e.g. "Mod+Shift+S". Extra bindings go in `keys`. */
  key?: string;
  keys?: string[];
  icon?: string;
  run: () => unknown;
  enabled?: () => boolean;
  checked?: () => boolean;
}

export const commands = new Map<string, Command>();
const byKey = new Map<string, string>();

export function defineCommands(list: Command[]) {
  for (const c of list) {
    commands.set(c.id, c);
    for (const k of [c.key, ...(c.keys ?? [])]) if (k) byKey.set(normalizeCombo(k), c.id);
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

export function allShortcuts(): { id: string; label: string; key: string }[] {
  const out: { id: string; label: string; key: string }[] = [];
  for (const c of commands.values()) if (c.key) out.push({ id: c.id, label: c.label.replace(/…$/, ''), key: c.key });
  return out;
}
