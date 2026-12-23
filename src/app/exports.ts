// File › Export: the export commands in one place, and the list of exports a document repeats each time it is saved.
import { repeatedExportsDialog } from '../ui/dialogs/reexport';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';
import { canRepeatExports } from './reexport';

export function exportCommands(): Command[] {
  const hasDoc = () => !!app.doc;
  return [
    {
      id: 'file.repeatedExports',
      label: 'Exports Repeated on Save…',
      icon: 'export',
      enabled: () => hasDoc() && canRepeatExports,
      run: () => app.doc && repeatedExportsDialog(app.doc),
    },
  ];
}

const sep: MenuItem = { sep: true };

/** The File › Export submenu. */
export function exportItems(): MenuItem[] {
  return [
    item('anim.exportSheet'),
    item('anim.exportFrames'),
    item('anim.exportGif'),
    item('pixel.exportTiled'),
    item('pixel.exportFont'),
    sep,
    item('file.repeatedExports', { hidden: !canRepeatExports }),
  ];
}
