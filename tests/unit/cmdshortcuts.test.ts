import { describe, expect, it } from 'vitest';
import type { Command } from '../../src/app/commands';
import { paletteEntries, paletteResults, shortcutQuery } from '../../src/ui/cmdpalette';
import type { MenuItem } from '../../src/ui/menu';

const cmd = (id: string, label: string, o: Partial<Command> = {}): Command => ({ id, label, run: () => {}, ...o });

const CMDS: Command[] = [
  cmd('file.saveAs', 'Save As…', { key: 'Mod+Shift+S' }),
  cmd('file.save', 'Save', { key: 'Mod+S' }),
  cmd('edit.redo', 'Redo', { key: 'Mod+Shift+Z', keys: ['Mod+Y'] }),
  cmd('view.zoomIn', 'Zoom In', { key: 'Mod+=', keys: ['Mod+Shift+='] }),
  cmd('view.prefs', 'Preferences…', { key: 'Mod+,' }),
  cmd('anim.newFrame', 'New Frame', { key: 'Alt+N' }),
  cmd('help.tutorials', 'Tutorials', { key: 'Shift+F1' }),
  cmd('help.palette', 'Command Palette…', { key: 'Mod+Shift+P' }),
  cmd('edit.fillFgKeep', 'Fill with Foreground (Keep Transparency)', { key: 'Alt+Shift+Backspace' }),
  cmd('select.modify', 'Modify Selection'),
];
const byId = new Map(CMDS.map((c) => [c.id, c]));
const item = (id: string): MenuItem => {
  const c = byId.get(id)!;
  return { label: c.label, key: c.key, action: () => {} };
};
const MENUS = [
  { id: 'file', label: 'File', items: () => [item('file.save'), item('file.saveAs')] },
  { id: 'edit', label: 'Edit', items: () => [item('edit.redo'), item('edit.fillFgKeep')] },
  { id: 'view', label: 'View', items: () => [item('view.zoomIn')] },
];
const entries = paletteEntries(MENUS, CMDS);
const labels = (q: string) => paletteResults(entries, q).map((r) => r.entry.label);

describe('reading a shortcut from the palette query', () => {
  it('reads modifiers and a key, however they are written', () => {
    for (const q of ['ctrl+shift+s', 'Ctrl + Shift + S', 'ctrl shift s', 'ctrl-shift-s', 'shift+ctrl+s', 'cmd+shift+s', '⌘⇧S', 'control+shift+s'])
      expect(shortcutQuery(q), q).toEqual({ mods: ['Mod', 'Shift'], key: 'S' });
    expect(shortcutQuery('shift f1')).toEqual({ mods: ['Shift'], key: 'F1' });
    expect(shortcutQuery('alt+n')).toEqual({ mods: ['Alt'], key: 'N' });
    expect(shortcutQuery('option-n')).toEqual({ mods: ['Alt'], key: 'N' });
    expect(shortcutQuery('F12')).toEqual({ mods: [], key: 'F12' });
  });

  it('reads symbols and named keys', () => {
    expect(shortcutQuery('ctrl++')).toEqual({ mods: ['Mod'], key: '=' });
    expect(shortcutQuery('ctrl+-')).toEqual({ mods: ['Mod'], key: '-' });
    expect(shortcutQuery('ctrl -')).toEqual({ mods: ['Mod'], key: '-' });
    expect(shortcutQuery('ctrl+comma')).toEqual({ mods: ['Mod'], key: ',' });
    expect(shortcutQuery('ctrl+,')).toEqual({ mods: ['Mod'], key: ',' });
    expect(shortcutQuery('alt shift backspace')).toEqual({ mods: ['Alt', 'Shift'], key: 'Backspace' });
    expect(shortcutQuery('ctrl+page up')).toEqual({ mods: ['Mod'], key: 'PageUp' });
  });

  it('takes modifiers ending in "+", or two or more, as every shortcut with them', () => {
    expect(shortcutQuery('ctrl+shift+')).toEqual({ mods: ['Mod', 'Shift'], key: null });
    expect(shortcutQuery('alt +')).toEqual({ mods: ['Alt'], key: null });
    expect(shortcutQuery('ctrl+shift')).toEqual({ mods: ['Mod', 'Shift'], key: null });
    expect(shortcutQuery('shift alt')).toEqual({ mods: ['Alt', 'Shift'], key: null });
  });

  it('leaves words alone', () => {
    for (const q of ['command palette', 'commodore', 'modify', 'shift', 'ctrl', 'save', 'delete', 'f', 's', 'ctrl+banana', 'ctrl+s+'])
      expect(shortcutQuery(q), q).toBeNull();
  });
});

describe('finding commands by shortcut', () => {
  it('lists the command a shortcut runs first', () => {
    const r = paletteResults(entries, 'ctrl+shift+s');
    expect(r[0].entry.label).toBe('Save As');
    expect(r[0].group).toBe('Shortcut Ctrl+Shift+S');
    expect(r[0].key).toBe('Mod+Shift+S');
    expect(labels('shift f1')[0]).toBe('Tutorials');
    expect(labels('alt+n')[0]).toBe('New Frame');
    expect(labels('alt shift backspace')[0]).toBe('Fill with Foreground (Keep Transparency)');
  });

  it('finds other bindings of a command, and commands in no menu', () => {
    const r = paletteResults(entries, 'ctrl+y');
    expect(r[0].entry.label).toBe('Redo');
    expect(r[0].key).toBe('Mod+Y');
    expect(labels('ctrl+shift++')[0]).toBe('Zoom In');
    expect(labels('ctrl+comma')[0]).toBe('Preferences');
    expect(labels('ctrl+shift+p')[0]).toBe('Command Palette');
  });

  it('lists every shortcut with some modifiers', () => {
    const r = paletteResults(entries, 'ctrl+shift+');
    expect(r[0].group).toBe('Shortcuts with Ctrl+Shift');
    expect(r.map((x) => x.entry.label)).toEqual(['Save As', 'Redo', 'Zoom In', 'Command Palette']);
  });

  it('finds nothing for a shortcut no command uses, and still searches words', () => {
    expect(paletteResults(entries, 'ctrl+shift+q')).toEqual([]);
    expect(labels('command palette')[0]).toBe('Command Palette');
    expect(labels('modify')[0]).toBe('Modify Selection');
  });
});
