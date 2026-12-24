// File › Export: the export commands in one place, Export Layers, Tags and Slices, and the list of exports a document
// repeats each time it is saved.
import { exportPartsDialog } from '../ui/dialogs/parts';
import { repeatedExportsDialog } from '../ui/dialogs/reexport';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';
import { canRepeatExports } from './reexport';
import { exportSvgDialog } from './svg';

export function exportCommands(): Command[] {
  const hasDoc = () => !!app.doc;
  return [
    {
      id: 'file.exportParts',
      label: 'Export Layers, Tags and Slices…',
      icon: 'export-parts',
      enabled: hasDoc,
      run: () => app.doc && exportPartsDialog(app.doc),
    },
    {
      id: 'file.exportSvg',
      label: 'Export as SVG…',
      icon: 'export',
      enabled: hasDoc,
      run: () => app.doc && exportSvgDialog(app.doc),
    },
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
    item('file.exportParts'),
    sep,
    item('anim.exportSheet'),
    item('anim.exportFrames'),
    item('anim.exportGif'),
    item('file.exportSvg'),
    item('pixel.exportTiled'),
    item('pixel.exportFont'),
    sep,
    item('file.repeatedExports', { hidden: !canRepeatExports }),
  ];
}
