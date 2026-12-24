// Exports repeated on save, as the user sees them: the "Export again when saving" box of the export dialogs, and
// File › Export › Exports Repeated on Save, the list of a document's repeated exports with a way to remove each.
import { canRepeatExports, forgetRepeatedExport, repeatedExportStates } from '../../app/reexport';
import type { Doc } from '../../core/doc';
import { EXPORT_NAMES, folderOf, lastPart, type ExportKind, type RememberedExport } from '../../core/repeatexports';
import '../../styles/exports.css';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { icon } from '../icons';
import { checkbox, iconButton } from '../widgets';

/** Each kind of export's icon, as its menu command has it. */
const ICONS: Record<ExportKind, string> = { sheet: 'sheet', frames: 'film', animation: 'gif', tiled: 'tile', font: 'text', parts: 'export-parts', godot: 'tile' };

/**
 * The "Export again when saving" box of an export dialog, in a row of its own: checked to start with. The row is left out
 * where files can't be written again by their path (the browser), and the box then counts as unchecked.
 */
export function repeatOption(): { el: HTMLElement; value: () => boolean } {
  let on = canRepeatExports;
  const box = checkbox('Export again when saving', on, (v) => (on = v), 'The document remembers this export, with these settings and this place, and does it again each time you save it. File › Export › Exports Repeated on Save lists them.');
  const el = row('', box.el);
  if (!canRepeatExports) el.style.display = 'none';
  return { el, value: () => canRepeatExports && on };
}

/** File › Export › Exports Repeated on Save: what the document exports again each time it is saved, and where. */
export async function repeatedExportsDialog(d: Doc) {
  const dlg = new Dialog<boolean>('Exports Repeated on Save', { icon: 'export', width: 560 });
  const list = h('div', { class: 'rx-list' });
  const hint = h('div', { class: 'form-hint' });
  const render = async () => {
    const states = d.exports.length ? await repeatedExportStates(d).catch(() => d.exports.map(() => 'ok' as const)) : [];
    list.replaceChildren(...d.exports.map((e, i) => exportRow(d, e, states[i] ?? 'ok', render)));
    list.style.display = d.exports.length ? '' : 'none';
    hint.textContent = d.exports.length
      ? `Each time you save ${d.name}, these exports run again with the settings they had. One whose folder is gone is skipped, and the message after saving says so.`
      : `${d.name} repeats no exports when it is saved. Check “Export again when saving” in an export dialog to add one.`;
  };
  dlg.add(list, hint);
  dlg.button('Close', true, { primary: true });
  await render();
  await dlg.open();
}

function exportRow(d: Doc, e: RememberedExport, state: 'ok' | 'missing' | 'denied', changed: () => void): HTMLElement {
  // a folder ends with its separator, so it reads as one
  const where = e.folder ? `${lastPart(e.path)}${e.path.includes('\\') ? '\\' : '/'}` : lastPart(e.path);
  const note =
    state === 'missing'
      ? h('span', { class: 'rx-state caution' }, 'folder missing')
      : state === 'denied'
        ? h('span', { class: 'rx-state caution', dataset: { tip: 'Not allowed', tipSub: 'Export it once more to let Maginetic write there again.' } }, 'not allowed')
        : null;
  const remove = iconButton('trash', 'Stop exporting this again when saving', () => {
    forgetRepeatedExport(d, e);
    changed();
  });
  return h(
    'div',
    { class: 'rx-row' },
    icon(ICONS[e.kind]),
    h('span', { class: 'rx-kind' }, EXPORT_NAMES[e.kind]),
    h('span', { class: 'rx-path', dataset: { tip: e.path, tipSub: e.folder ? 'Writes its files into this folder.' : `In ${folderOf(e)}` } }, where),
    note,
    remove,
  );
}
