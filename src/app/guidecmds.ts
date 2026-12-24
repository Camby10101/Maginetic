// Commands for rulers, guides and snapping (the View menu), and Free Transform's Skew, Distort and Perspective (Edit ›
// Transform).
import { isGroup, isRaster } from '../core/layer';
import { clearGuides } from '../core/guideops';
import type { TransformMode, TransformTool } from '../tools/transform';
import { newGuideDialog } from '../ui/dialogs/guides';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';
import { saveSettings, settings } from './settings';

const changed = () => {
  saveSettings();
  app.events.emit('settings', undefined);
};

/** A command that turns a setting on and off. */
const toggle = (id: string, label: string, key: 'rulers' | 'showGuides' | 'lockGuides' | 'snap' | 'snapGuides' | 'snapGrid' | 'snapEdges' | 'snapSlices', o: Partial<Command> = {}): Command => ({
  id,
  label,
  checked: () => settings[key],
  run: () => {
    settings[key] = !settings[key];
    changed();
  },
  ...o,
});

/**
 * Free Transform with plain handle drags skewing, distorting or putting the box in perspective (Edit › Transform),
 * as Photoshop's commands of those names do. During a transform it only changes what the handles do.
 */
function transformAs(mode: TransformMode) {
  const d = app.doc;
  if (!d) return;
  const t = app.tools.get('transform') as TransformTool;
  if (app.tool === t) {
    t.setMode(mode);
    return;
  }
  t.nextMode = mode;
  const chosen = app.chosenTool;
  t.returnTo = chosen.transient ? 'move' : chosen.id;
  app.finishTool();
  app.setTool('transform');
}

export function guideCommands(): Command[] {
  const hasDoc = () => !!app.doc;
  const transformable = () => isRaster(app.doc?.active ?? null);
  // a group skews as a whole (one matrix), but only single layers distort
  const skewable = () => transformable() || isGroup(app.doc?.active ?? null);
  return [
    toggle('view.rulers', 'Rulers', 'rulers', { key: 'Mod+R', icon: 'ruler' }),
    toggle('view.guides', 'Show Guides', 'showGuides', { key: 'Mod+;', icon: 'guide' }),
    toggle('view.lockGuides', 'Lock Guides', 'lockGuides', { key: 'Mod+Alt+;', icon: 'lock' }),
    { id: 'view.clearGuides', label: 'Clear Guides', icon: 'trash', enabled: () => !!app.doc?.guides.length, run: () => app.doc && clearGuides(app.doc) },
    { id: 'view.newGuide', label: 'New Guide…', icon: 'guide', enabled: hasDoc, run: () => app.doc && newGuideDialog(app.doc) },
    toggle('view.snap', 'Snap', 'snap', { key: 'Mod+Shift+;', icon: 'magnet' }),
    toggle('view.snapGuides', 'Guides', 'snapGuides'),
    toggle('view.snapGrid', 'Grid', 'snapGrid'),
    toggle('view.snapEdges', 'Document Edges', 'snapEdges'),
    toggle('view.snapSlices', 'Slices', 'snapSlices'),
    { id: 'edit.skew', label: 'Skew', icon: 'skew', enabled: skewable, run: () => transformAs('skew') },
    { id: 'edit.distort', label: 'Distort', icon: 'distort', enabled: transformable, run: () => transformAs('distort') },
    { id: 'edit.perspective', label: 'Perspective', icon: 'perspective', enabled: transformable, run: () => transformAs('perspective') },
  ];
}

/** The View menu's rulers, guides and snapping items. */
export function guideItems(): MenuItem[] {
  return [
    item('view.rulers'),
    item('view.guides'),
    item('view.lockGuides'),
    item('view.clearGuides'),
    item('view.newGuide'),
    { sep: true },
    item('view.snap'),
    {
      label: 'Snap To',
      icon: 'magnet',
      submenu: () => [item('view.snapGuides'), item('view.snapGrid'), item('view.snapEdges'), item('view.snapSlices')],
    },
  ];
}

/** Edit › Transform's Skew, Distort and Perspective. */
export const transformModeItems = (): MenuItem[] => [item('edit.skew'), item('edit.distort'), item('edit.perspective')];
