// Checks the keymap's rules (src/app/keymap.ts): reading shortcuts, the keys that can't be shortcuts, the user's
// changes over the defaults, what giving a key away takes from others, resetting, tools sharing a key, and keymap files.
import { describe, expect, it } from 'vitest';
import { comboOf, normalizeCombo } from '../../src/app/commands';
import {
  assignKey,
  buildKeymap,
  defaultsOf,
  isChanged,
  keymapJson,
  mouseButtonKey,
  mouseCombo,
  parseCombo,
  pickTool,
  readChanges,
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
  withoutMod,
  type KeyChanges,
  type Target,
} from '../../src/app/keymap';
import { ADJ_DEFS, ADJ_ORDER } from '../../src/core/adjust';
import { FILTERS } from '../../src/core/filters';

const TARGETS: Target[] = [
  { id: 'edit.undo', keys: ['Mod+Z'] },
  { id: 'edit.redo', keys: ['Mod+Shift+Z', 'Mod+Y'] },
  { id: 'view.flipView', keys: ['Mod+Shift+H'] },
  { id: 'layer.viaCopy', keys: ['Mod+J'] },
  { id: 'color.swap', keys: ['X'] },
  { id: 'help.about', keys: [] },
  { id: toolTarget('brush'), keys: ['B'] },
  { id: toolTarget('pencil'), keys: ['B'] },
  { id: toolTarget('spray'), keys: ['B'] },
  { id: toolTarget('eraser'), keys: ['E'] },
];
const BRUSHES = ['tool:brush', 'tool:pencil', 'tool:spray'];
const map0 = buildKeymap(TARGETS, {});
const keys = (changes: KeyChanges, id: string) => buildKeymap(TARGETS, changes).keys.get(id);

describe('reading shortcuts', () => {
  it('reads modifiers however they are written, in the app order', () => {
    for (const s of ['ctrl+shift+s', 'Shift+Ctrl+S', 'cmd+shift+s', 'Control+Shift+S', 'Mod+Shift+S', ' meta + shift + s '])
      expect(parseCombo(s), s).toBe('Mod+Shift+S');
    expect(parseCombo('alt+n')).toBe('Alt+N');
    expect(parseCombo('Option+N')).toBe('Alt+N');
    expect(parseCombo('shift+alt+ctrl+k')).toBe('Mod+Alt+Shift+K');
  });

  it('writes the plus key as the "=" key it is on, and reads named keys', () => {
    expect(parseCombo('Ctrl++')).toBe('Mod+=');
    expect(parseCombo('+')).toBe('=');
    expect(parseCombo('ctrl+plus')).toBe('Mod+=');
    expect(parseCombo('f1')).toBe('F1');
    expect(parseCombo('Shift+F12')).toBe('Shift+F12');
    expect(parseCombo('esc')).toBe('Escape');
    expect(parseCombo('del')).toBe('Delete');
    expect(parseCombo('pgup')).toBe('PageUp');
    expect(parseCombo('alt+left')).toBe('Alt+ArrowLeft');
    expect(parseCombo('space')).toBe('Space');
    expect(parseCombo('x1')).toBe('MouseX1');
    expect(parseCombo('Shift+MouseX2')).toBe('Shift+MouseX2');
  });

  it('reads symbol keys', () => {
    for (const s of ['[', ']', ',', '.', '/', '-', '=', "'", ';', '`', '\\']) expect(parseCombo(s), s).toBe(s);
    expect(parseCombo('Shift+[')).toBe('Shift+[');
    expect(parseCombo('Mod+\\')).toBe('Mod+\\');
    expect(parseCombo('ctrl+comma')).toBe('Mod+,');
  });

  it('turns down what is no shortcut', () => {
    for (const s of ['', '   ', 'ctrl', 'ctrl+', 'banana', 'ctrl+banana', 'hyper+s', 'F25', 'Shift+Ctrl', 'a'.repeat(50)]) expect(parseCombo(s), s).toBeNull();
    for (const v of [42, null, undefined, {}, ['Mod+S']]) expect(parseCombo(v)).toBeNull();
  });

  it('reads the keys the app writes as the app reads key presses', () => {
    for (const k of ['Mod+Shift+S', 'Mod+Alt+Shift+K', 'Alt+Shift+Backspace', "Mod+Shift+'", 'Mod+,', 'Mod+=', 'Mod+-', 'Shift+F5', 'Home', 'Tab', 'Alt+]'])
      expect(parseCombo(k), k).toBe(normalizeCombo(k));
    const press = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) =>
      comboOf({ code, key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods } as KeyboardEvent);
    const pressed = [
      press('KeyS', 's', { ctrlKey: true, shiftKey: true }),
      press('BracketLeft', '{', { shiftKey: true }),
      press('Equal', '=', { ctrlKey: true }),
      press('NumpadAdd', '+', { ctrlKey: true }),
      press('Backslash', '\\', { ctrlKey: true }),
      press('Quote', '"', { ctrlKey: true, shiftKey: true }),
      press('Comma', ',', {}),
      press('F5', 'F5', { shiftKey: true }),
      press('ArrowLeft', 'ArrowLeft', { altKey: true }),
      press('Delete', 'Delete', {}),
    ];
    for (const c of pressed) expect(parseCombo(c), c).toBe(c);
    expect(pressed[1]).toBe('Shift+[');
    expect(pressed[3]).toBe('Mod+=');
  });

  it('splits shortcuts and leaves a modifier out', () => {
    expect(splitCombo('Mod+Shift+B')).toEqual({ mods: ['Mod', 'Shift'], key: 'B' });
    expect(withoutMod('Shift+B', 'Shift')).toBe('B');
    expect(withoutMod('Mod+Shift+B', 'Shift')).toBe('Mod+B');
    expect(toolOf(toolTarget('pencil'))).toBe('pencil');
  });

  it('names the mouse side buttons, with the modifiers held', () => {
    expect(mouseButtonKey(3)).toBe('MouseX1');
    expect(mouseButtonKey(4)).toBe('MouseX2');
    for (const b of [0, 1, 2, 5]) expect(mouseButtonKey(b)).toBeNull();
    const e = { button: 3, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(mouseCombo(e)).toBe('MouseX1');
    expect(mouseCombo({ ...e, button: 4, ctrlKey: true, shiftKey: true })).toBe('Mod+Shift+MouseX2');
    expect(mouseCombo({ ...e, metaKey: true })).toBe('Mod+MouseX1');
    expect(mouseCombo({ ...e, button: 0 })).toBeNull();
  });
});

describe('keys that cannot be shortcuts', () => {
  it('keeps Esc, Space, the number keys and the system keys', () => {
    for (const k of ['Escape', 'Shift+Escape', 'Mod+Escape', 'Space', 'Shift+Space', 'Alt+Space', '1', '0', 'Shift+5', 'F12', 'Shift+F12', 'Mod+Alt+Shift+I', 'Alt+F4', 'Alt+Tab', 'PrintScreen'])
      expect(reservedWhy(k), k).toBeTruthy();
  });

  it('lets the rest be shortcuts', () => {
    for (const k of ['Mod+Space', 'Mod+1', 'Alt+1', 'Mod+Shift+0', 'F1', 'F11', 'Tab', 'Mod+Tab', 'Enter', 'Backspace', 'X', 'Shift+X', 'MouseX1', 'Mod+MouseX2'])
      expect(reservedWhy(k), k).toBeNull();
  });
});

describe('the changes kept in the settings', () => {
  it('reads only lists of shortcuts', () => {
    for (const raw of [null, undefined, 'Mod+S', 42, ['Mod+S']]) expect(readChanges(raw)).toEqual({});
    expect(readChanges({ a: 'ctrl+s', b: null, c: [], d: 42, e: { x: 1 } })).toEqual({ a: ['Mod+S'], b: [], c: [] });
  });

  it('leaves out shortcuts it cannot read, keys that cannot be shortcuts and repeats', () => {
    expect(readChanges({ a: ['ctrl+s', 'banana', 'Space', '5', 'Ctrl+S', 'mod+s', 'F2', 7] })).toEqual({ a: ['Mod+S', 'F2'] });
  });

  it('keeps at most twelve shortcuts for one command', () => {
    const many = Array.from({ length: 20 }, (_, i) => `F${i + 1}`);
    expect(readChanges({ a: many }).a).toHaveLength(12);
  });

  it('keeps the ids of commands it does not know', () => {
    expect(readChanges({ 'future.command': ['F9'] })).toEqual({ 'future.command': ['F9'] });
  });
});

describe('the keymap', () => {
  it('gives every command and tool its own shortcuts by default; tools may share one', () => {
    expect(map0.keys.get('edit.redo')).toEqual(['Mod+Shift+Z', 'Mod+Y']);
    expect(map0.keys.get('help.about')).toEqual([]);
    expect(map0.byCombo.get('Mod+Z')).toEqual(['edit.undo']);
    expect(map0.byCombo.get('B')).toEqual(BRUSHES);
    expect(map0.keys.get('tool:pencil')).toEqual(['B']);
    expect(defaultsOf(TARGETS, 'edit.redo')).toEqual(['Mod+Shift+Z', 'Mod+Y']);
    for (const t of TARGETS) expect(isChanged(TARGETS, map0, t.id), t.id).toBe(false);
  });

  it('uses the shortcuts the user gave in place of the defaults', () => {
    const m = buildKeymap(TARGETS, { 'view.flipView': ['F8'], 'edit.redo': [] });
    expect(m.keys.get('view.flipView')).toEqual(['F8']);
    expect(m.byCombo.get('F8')).toEqual(['view.flipView']);
    expect(m.byCombo.has('Mod+Shift+H')).toBe(false);
    expect(m.keys.get('edit.redo')).toEqual([]);
    expect(isChanged(TARGETS, m, 'view.flipView')).toBe(true);
    expect(isChanged(TARGETS, m, 'edit.undo')).toBe(false);
  });

  it('takes a key the user gave away from whatever has it by default, a command added later included', () => {
    expect(keys({ 'view.flipView': ['Mod+J'] }, 'layer.viaCopy')).toEqual([]);
    const tools = buildKeymap(TARGETS, { 'view.flipView': ['B'] });
    for (const id of BRUSHES) expect(tools.keys.get(id), id).toEqual([]);
    expect(tools.byCombo.get('B')).toEqual(['view.flipView']);
    // a key given to a tool is the tool's, even when a command has it by default
    const m = buildKeymap(TARGETS, { 'tool:pencil': ['B', 'X'] });
    expect(m.keys.get('color.swap')).toEqual([]);
    expect(m.byCombo.get('X')).toEqual(['tool:pencil']);
  });

  it('gives a key one command: the first when two have it', () => {
    const twice: Target[] = [{ id: 'a.one', keys: ['Mod+Q'] }, { id: 'a.two', keys: ['Mod+Q', 'F2'] }];
    const m = buildKeymap(twice, {});
    expect(m.keys.get('a.one')).toEqual(['Mod+Q']);
    expect(m.keys.get('a.two')).toEqual(['F2']);
    // as from a file in which two commands were given the same key
    const both = buildKeymap(TARGETS, { 'edit.undo': ['Mod+Q'], 'view.flipView': ['Mod+Q'] });
    expect(both.byCombo.get('Mod+Q')).toEqual(['edit.undo']);
    expect(both.keys.get('view.flipView')).toEqual([]);
  });

  it('passes over changes to commands that are not there', () => {
    const m = buildKeymap(TARGETS, { 'gone.command': ['Mod+J'], 'tool:gone': ['B'] });
    expect(m.keys.get('layer.viaCopy')).toEqual(['Mod+J']);
    expect(m.byCombo.get('B')).toEqual(BRUSHES);
    expect(m.keys.has('gone.command')).toBe(false);
  });

  it('lets a tool share the key of other tools, not a command', () => {
    const m = buildKeymap(TARGETS, { 'tool:eraser': ['E', 'B'] });
    expect(m.byCombo.get('B')).toEqual([...BRUSHES, 'tool:eraser']);
    expect(m.keys.get('tool:eraser')).toEqual(['E', 'B']);
  });
});

describe('changing shortcuts', () => {
  it('says what would lose a key, and which tools would share one', () => {
    expect(takers(map0, 'view.flipView', 'Mod+J')).toEqual(['layer.viaCopy']);
    expect(takers(map0, 'view.flipView', 'B')).toEqual(BRUSHES);
    expect(takers(map0, 'tool:pencil', 'X')).toEqual(['color.swap']);
    expect(takers(map0, 'tool:eraser', 'B')).toEqual([]);
    expect(takers(map0, 'view.flipView', 'F8')).toEqual([]);
    expect(sharers(map0, 'tool:eraser', 'B')).toEqual(BRUSHES);
    expect(sharers(map0, 'tool:pencil', 'B')).toEqual(['tool:brush', 'tool:spray']);
    expect(sharers(map0, 'view.flipView', 'B')).toEqual([]);
  });

  it('moves a key from the command that has it', () => {
    const c = assignKey({}, map0, 'view.flipView', 'Mod+J');
    expect(c).toEqual({ 'layer.viaCopy': [], 'view.flipView': ['Mod+Shift+H', 'Mod+J'] });
    const m = buildKeymap(TARGETS, c);
    expect(m.byCombo.get('Mod+J')).toEqual(['view.flipView']);
    expect(m.keys.get('layer.viaCopy')).toEqual([]);
  });

  it('replaces one shortcut in its place, or adds one', () => {
    expect(assignKey({}, map0, 'view.flipView', 'F8', 0)).toEqual({ 'view.flipView': ['F8'] });
    expect(assignKey({}, map0, 'edit.redo', 'F8', 1)).toEqual({ 'edit.redo': ['Mod+Shift+Z', 'F8'] });
    expect(assignKey({}, map0, 'help.about', 'F8')).toEqual({ 'help.about': ['F8'] });
  });

  it('takes a tool key from every tool that has it when a command gets it, and from none when a tool does', () => {
    const c = assignKey({}, map0, 'view.flipView', 'B');
    for (const id of BRUSHES) expect(c[id], id).toEqual([]);
    const shared = assignKey({}, map0, 'tool:eraser', 'B');
    expect(shared).toEqual({ 'tool:eraser': ['E', 'B'] });
    const fromCommand = assignKey({}, map0, 'tool:pencil', 'X');
    expect(fromCommand).toEqual({ 'color.swap': [], 'tool:pencil': ['B', 'X'] });
  });

  it('takes the key out of other saved changes too, so it does not come back with a later version', () => {
    const c = assignKey({ 'gone.command': ['F8', 'F9'] }, map0, 'view.flipView', 'F8');
    expect(c['gone.command']).toEqual(['F9']);
  });

  it('removes one shortcut', () => {
    expect(removeKey({}, map0, 'edit.redo', 'Mod+Y')).toEqual({ 'edit.redo': ['Mod+Shift+Z'] });
    expect(keys(removeKey({}, map0, 'tool:pencil', 'B'), 'tool:pencil')).toEqual([]);
    expect(buildKeymap(TARGETS, removeKey({}, map0, 'tool:pencil', 'B')).byCombo.get('B')).toEqual(['tool:brush', 'tool:spray']);
  });

  it('puts a command back, taking its keys from whatever has them now', () => {
    const c1 = assignKey({}, map0, 'view.flipView', 'Mod+J');
    const m1 = buildKeymap(TARGETS, c1);
    expect(resetTakers(TARGETS, m1, 'layer.viaCopy')).toEqual([{ combo: 'Mod+J', ids: ['view.flipView'] }]);
    const c2 = resetTarget(TARGETS, c1, m1, 'layer.viaCopy');
    expect(c2).toEqual({ 'view.flipView': ['Mod+Shift+H'] });
    const m2 = buildKeymap(TARGETS, c2);
    expect(m2.keys.get('layer.viaCopy')).toEqual(['Mod+J']);
    expect(m2.keys.get('view.flipView')).toEqual(['Mod+Shift+H']);
    // and the command that lost it goes back to its own too
    expect(resetTarget(TARGETS, c2, m2, 'view.flipView')).toEqual({});
  });

  it('puts a tool back, taking its key from a command but leaving the other tools as they are', () => {
    const c1 = assignKey({}, map0, 'view.flipView', 'B');
    const m1 = buildKeymap(TARGETS, c1);
    expect(resetTakers(TARGETS, m1, 'tool:pencil')).toEqual([{ combo: 'B', ids: ['view.flipView'] }]);
    const m2 = buildKeymap(TARGETS, resetTarget(TARGETS, c1, m1, 'tool:pencil'));
    expect(m2.byCombo.get('B')).toEqual(['tool:pencil']);
    expect(m2.keys.get('tool:brush')).toEqual([]);
    expect(m2.keys.get('view.flipView')).toEqual(['Mod+Shift+H']);
  });

  it('puts a tool back without asking when its key is only shared', () => {
    const c1 = removeKey({}, map0, 'tool:pencil', 'B');
    const m1 = buildKeymap(TARGETS, c1);
    expect(resetTakers(TARGETS, m1, 'tool:pencil')).toEqual([]);
    expect(resetTarget(TARGETS, c1, m1, 'tool:pencil')).toEqual({});
  });
});

describe('picking among tools that share a key', () => {
  const ids = ['brush', 'pencil', 'spray'];
  const never = () => false;
  it('keeps the current tool, or steps to the next with Shift', () => {
    expect(pickTool(ids, 'pencil', never, false)).toBe('pencil');
    expect(pickTool(ids, 'pencil', never, true)).toBe('spray');
    expect(pickTool(ids, 'spray', never, true)).toBe('brush');
  });

  it('picks the one last used, else the first, coming from another tool', () => {
    expect(pickTool(ids, 'eraser', (id) => id === 'spray', false)).toBe('spray');
    expect(pickTool(ids, 'eraser', (id) => id === 'spray', true)).toBe('spray');
    expect(pickTool(ids, 'eraser', never, false)).toBe('brush');
    expect(pickTool(['pencil'], 'pencil', never, true)).toBe('pencil');
  });
});

describe('keymap files', () => {
  it('writes the changes and reads them back', () => {
    const c: KeyChanges = { 'view.flipView': ['F8'], 'edit.redo': [], 'tool:pencil': ['B', 'P'] };
    const text = keymapJson(c);
    expect(JSON.parse(text)).toMatchObject({ format: 'maginetic-keymap', version: 1 });
    expect(Object.keys(JSON.parse(text).shortcuts)).toEqual(['edit.redo', 'tool:pencil', 'view.flipView']);
    expect(readKeymapJson(text)).toEqual({ changes: c, skipped: 0 });
  });

  it('reads a plain list of commands and shortcuts, and counts what it leaves out', () => {
    expect(readKeymapJson('{"view.flipView": "ctrl+alt+f"}')).toEqual({ changes: { 'view.flipView': ['Mod+Alt+F'] }, skipped: 0 });
    expect(readKeymapJson(JSON.stringify({ shortcuts: { a: ['Ctrl+S', 'Space', 'banana'] } }))).toEqual({ changes: { a: ['Mod+S'] }, skipped: 2 });
  });

  it('turns down files that are no keymap', () => {
    for (const text of ['not json', '[]', '42', 'null', '{"format":"something-else","shortcuts":{}}', '{"format":"maginetic-keymap"}', '{"shortcuts":[]}'])
      expect('error' in readKeymapJson(text), text).toBe(true);
  });
});

// The commands are defined in code that needs a browser, so their shortcuts are read from the source.
const source = import.meta.glob(['../../src/app/actions.ts', '../../src/app/shortcuts.ts', '../../src/tools/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const STRING = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`;
/** The strings after every `key:` and in every `keys: [...]`, unescaped. */
const written = (text: string) =>
  [...text.matchAll(new RegExp(String.raw`\bkeys?: (\[(?:\s*(?:${STRING})\s*,?)*\s*\]|${STRING})`, 'g'))].flatMap((m) =>
    [...m[1].matchAll(new RegExp(STRING, 'g'))].map((x) => x[0].slice(1, -1).replace(/\\(.)/g, '$1')),
  );

describe("the app's own shortcuts", () => {
  const commandKeys = [
    ...written(source['../../src/app/actions.ts']),
    ...written(source['../../src/app/shortcuts.ts']),
    ...ADJ_ORDER.map((t) => ADJ_DEFS[t].key).filter((k): k is string => !!k),
    ...FILTERS.map((f) => f.key).filter((k): k is string => !!k),
  ];
  const toolKeys = [...source['../../src/tools/index.ts'].matchAll(/\{ id: '[^']+', key: '([^']+)'/g)].map((m) => m[1]);

  it('are all shortcuts the keymap reads, and none of the keys that cannot be', () => {
    expect(commandKeys.length).toBeGreaterThan(80);
    expect(toolKeys.length).toBeGreaterThan(10);
    for (const k of [...commandKeys, ...toolKeys]) {
      expect(parseCombo(k), k).toBe(normalizeCombo(k));
      expect(reservedWhy(k), k).toBeNull();
    }
  });

  it('give each key to one command, and none of the tool keys to a command', () => {
    const combos = commandKeys.map((k) => parseCombo(k));
    expect(combos.filter((c, i) => combos.indexOf(c) !== i), 'keys two commands have').toEqual([]);
    expect(toolKeys.filter((k) => combos.includes(parseCombo(k))), 'tool keys a command has').toEqual([]);
  });
});
