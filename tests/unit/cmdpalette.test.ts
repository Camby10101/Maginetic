import { describe, expect, it } from 'vitest';
import type { Command } from '../../src/app/commands';
import { paletteEntries, paletteResults } from '../../src/ui/cmdpalette';
import type { MenuItem } from '../../src/ui/menu';

const ran: string[] = [];
let on = true;
let grid = false;

const cmd = (id: string, label: string, o: Partial<Command> = {}): Command => ({ id, label, run: () => ran.push(id), ...o });

const CMDS: Command[] = [
  cmd('edit.undo', 'Undo', { key: 'Mod+Z', icon: 'undo' }),
  cmd('edit.fillFgKeep', 'Fill with Foreground (Keep Transparency)', { key: 'Alt+Shift+Backspace' }),
  cmd('image.crop', 'Crop to Selection', { icon: 'crop', enabled: () => on }),
  cmd('image.adj.levels', 'Levels…', { key: 'Mod+L' }),
  cmd('layer.adj.levels', 'Levels…'),
  cmd('image.adj.exposure', 'Exposure…'),
  cmd('layer.adj.exposure', 'Exposure…'),
  cmd('view.pixelGrid', 'Pixel Grid', { key: "Mod+'", icon: 'grid', checked: () => grid }),
  cmd('file.revert', 'Revert'),
  cmd('file.export', 'Export As…', { key: 'Mod+Alt+Shift+W', icon: 'export' }),
];

const byId = new Map(CMDS.map((c) => [c.id, c]));

/** A menu item for a command, as src/app/commands.ts makes them. */
function item(id: string, over: Partial<MenuItem> = {}): MenuItem {
  const c = byId.get(id)!;
  return {
    label: c.label,
    key: c.key,
    icon: c.icon,
    disabled: () => !!c.enabled && !c.enabled(),
    checked: c.checked ? () => c.checked!() : undefined,
    action: () => ran.push(id),
    ...over,
  };
}

const sym = (): MenuItem[] => ['Off', 'Four-way'].map((label) => ({ label, checked: () => label === 'Off', action: () => ran.push(`sym:${label}`) }));

const MENUS = [
  {
    id: 'file',
    label: 'File',
    items: () => [item('file.revert', { hidden: true }), { sep: true }, item('file.export'), { label: 'Open Recent', submenu: () => [{ label: 'No recent files', disabled: true }] }],
  },
  { id: 'edit', label: 'Edit', items: () => [item('edit.undo', { label: 'Undo Brush Stroke' })] },
  {
    id: 'image',
    label: 'Image',
    items: () => [{ label: 'Adjustments', submenu: () => [item('image.adj.levels'), item('image.adj.exposure')] }, item('image.crop')],
  },
  { id: 'layer', label: 'Layer', items: () => [{ label: 'New Adjustment Layer', submenu: () => [item('layer.adj.levels'), item('layer.adj.exposure')] }] },
  {
    id: 'pixel',
    label: 'Pixel',
    items: () => [item('view.pixelGrid'), { label: 'Symmetry', submenu: sym }, item('file.export', { label: 'Export Scaled…' })],
  },
  { id: 'view', label: 'View', items: () => [item('view.pixelGrid'), { label: 'Symmetry', submenu: sym }] },
  {
    id: 'window',
    label: 'Window',
    // two open documents with the same name
    items: () => [
      { label: 'sprite.png', checked: () => true, action: () => ran.push('doc1') },
      { label: 'sprite.png', checked: () => false, action: () => ran.push('doc2') },
    ],
  },
];

const entries = () => paletteEntries(MENUS, CMDS);
const find = (label: string, path?: string) => entries().filter((e) => e.label === label && (path === undefined || e.path === path));

describe('command palette', () => {
  it('lists commands with their menu path, shortcut and state', () => {
    on = false;
    grid = true;
    const crop = find('Crop to Selection')[0];
    expect(crop).toMatchObject({ path: 'Image', icon: 'crop', enabled: false, checked: false, id: 'cmd:image.crop' });
    expect(find('Levels', 'Image › Adjustments')[0]).toMatchObject({ key: 'Mod+L', enabled: true });
    expect(find('Pixel Grid')[0]).toMatchObject({ path: 'Pixel', checked: true, key: "Mod+'" });
    on = true;
    grid = false;
    expect(find('Crop to Selection')[0].enabled).toBe(true);
    expect(find('Pixel Grid')[0].checked).toBe(false);
  });

  it('leaves out hidden items, separators and items that do nothing', () => {
    const labels = entries().map((e) => e.label);
    expect(labels).not.toContain('Revert');
    expect(labels).not.toContain('No recent files');
    expect(labels).not.toContain('');
  });

  it('shows a command once, but keeps a different name for it and same-named different commands', () => {
    // in the Pixel and View menus: once, and still found by its other place
    const grids = find('Pixel Grid');
    expect(grids).toHaveLength(1);
    expect(grids[0].also).toEqual(['View Pixel Grid']);
    // an adjustment's Image and Layer commands share a label, and have no shortcut to tell them apart
    expect(find('Exposure').map((e) => e.path)).toEqual(['Image › Adjustments', 'Layer › New Adjustment Layer']);
    expect(find('Levels')).toHaveLength(2);
    // the Pixel menu's name for Export As stays as its own entry
    expect(find('Export Scaled')[0]).toMatchObject({ path: 'Pixel', id: 'cmd:file.export' });
    // the same submenu in two menus shows once; two documents with one name both show
    expect(find('Four-way')).toHaveLength(1);
    expect(find('sprite.png')).toHaveLength(2);
  });

  it('knows a command by its shortcut when its label changes', () => {
    expect(find('Undo Brush Stroke')[0]).toMatchObject({ id: 'cmd:edit.undo', path: 'Edit', key: 'Mod+Z' });
  });

  it('adds commands that are in no menu, but not ones a menu hides', () => {
    const extra = find('Fill with Foreground (Keep Transparency)');
    expect(extra).toHaveLength(1);
    expect(extra[0]).toMatchObject({ path: 'Edit', key: 'Alt+Shift+Backspace', enabled: true });
    expect(find('Revert')).toHaveLength(0);
  });

  it('runs what the menu item runs', () => {
    ran.length = 0;
    find('Crop to Selection')[0].run();
    find('sprite.png')[1].run();
    expect(ran).toEqual(['image.crop', 'doc2']);
  });

  it('puts recent commands first, then the rest in menu order', () => {
    const all = entries();
    const r = paletteResults(all, '', ['cmd:image.crop', 'cmd:edit.undo', 'cmd:gone']);
    expect(r.slice(0, 3).map((x) => [x.entry.label, x.group])).toEqual([
      ['Crop to Selection', 'Recently used'],
      ['Undo Brush Stroke', undefined],
      ['Export As', 'All commands'],
    ]);
    expect(r).toHaveLength(all.length);
    // without recent commands, no headings
    expect(paletteResults(all, '').every((x) => !x.group)).toBe(true);
  });

  it('filters with the fuzzy matcher, best first, by label before path', () => {
    const all = entries();
    const r = paletteResults(all, 'crop');
    expect(r[0].entry.label).toBe('Crop to Selection');
    expect(r[0].field).toBe(0);
    expect(r[0].match?.positions).toEqual([0, 1, 2, 3]);
    // "layer" is in no label here: the Layer menu's commands come up by their path
    const layer = paletteResults(all, 'layer');
    expect(layer.map((x) => x.entry.path)).toEqual(['Layer › New Adjustment Layer', 'Layer › New Adjustment Layer']);
    expect(layer[0].field).toBe(1);
    expect(paletteResults(all, 'zzz')).toEqual([]);
  });
});
