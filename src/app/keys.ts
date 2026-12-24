// The keymap in use: the shortcuts the code gives every command and tool, with the changes made in Edit › Keyboard
// Shortcuts (kept in the settings). Key presses, menus, tooltips, the toolbox, the Command Palette and the F1 list all
// follow it, and a change applies everywhere at once. The rules it follows are in keymap.ts.
import { TOOL_GROUPS } from '../tools/index';
import { commands, defaultKeysOf, useCommandKeys } from './commands';
import { buildKeymap, isToolTarget, parseCombo, readChanges, toolOf, toolTarget, type Combo, type KeyChanges, type Keymap, type Target, type TargetId } from './keymap';
import { saveSettingsNow, settings } from './settings';

let map: Keymap = { keys: new Map(), byCombo: new Map() };
let targets: Target[] = [];
/** Which commands and tools have each shortcut by default, for keys written into tooltips. */
let defaultOwners = new Map<Combo, TargetId[]>();
const watchers = new Set<() => void>();

/**
 * Every command (in the order they were defined) and tool (in toolbox order) with the shortcuts the code gives it. The
 * commands come from the registry, so commands added anywhere are in the keymap without being listed here.
 */
function allTargets(): Target[] {
  const out: Target[] = [];
  for (const c of commands.values()) out.push({ id: c.id, keys: defaultKeysOf(c.id) });
  for (const g of TOOL_GROUPS) for (const id of g.tools) out.push({ id: toolTarget(id), keys: [g.key] });
  return out;
}

/** Works the keymap out again and gives the commands their shortcuts. */
function refresh() {
  targets = allTargets();
  map = buildKeymap(targets, settings.keymap);
  defaultOwners = new Map();
  for (const t of targets) {
    for (const k of t.keys) {
      const c = parseCombo(k);
      if (c) defaultOwners.set(c, [...(defaultOwners.get(c) ?? []), t.id]);
    }
  }
  useCommandKeys((id) => map.keys.get(id) ?? [], refresh);
  for (const fn of watchers) fn();
}

/** Puts the keymap to use. Commands defined after this get the user's shortcuts too. */
export function installKeymap() {
  refresh();
}

/** The keymap as it is now. */
export const currentKeymap = () => map;

/** Every command and tool with its default shortcuts, in the order shortcuts are given out. */
export const keyTargets = () => targets;

/** The user's changes as kept, checked (see readChanges). */
export const keyChanges = (): KeyChanges => readChanges(settings.keymap);

/** The shortcuts a command or tool ("tool:pencil") has now, first the one menus show. */
export function keysOf(target: TargetId): Combo[] {
  return map.keys.get(target) ?? [];
}

/** The tools a shortcut picks between (their ids, in toolbox order), when it is the tools'. */
export function toolsFor(combo: Combo): string[] {
  const ids = map.byCombo.get(combo);
  return ids && isToolTarget(ids[0]) ? ids.map(toolOf) : [];
}

/** Keeps new changes and applies them everywhere at once. */
export function setKeyChanges(changes: KeyChanges) {
  settings.keymap = changes;
  saveSettingsNow();
  refresh();
}

/** Calls fn whenever a shortcut changes. Returns a function that stops it. */
export function onKeymapChange(fn: () => void): () => void {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/**
 * The shortcut a tooltip shows: the one the command or tool it names has now (data-tip-cmd), or, for a key written into
 * it (data-tip-key), what the command with that key by default has now. So tooltips follow changed shortcuts without
 * being made again, and a key that no longer does what the tooltip says isn't shown.
 */
export function tipKey(target: string | undefined, written: string | undefined): string | undefined {
  if (target) return keysOf(target)[0];
  if (!written) return undefined;
  const combo = parseCombo(written);
  const owners = combo ? defaultOwners.get(combo) : undefined;
  if (!combo || !owners) return written;
  if (owners.some((id) => keysOf(id).includes(combo))) return written;
  return owners.length === 1 ? keysOf(owners[0])[0] : undefined;
}
