// View › New Guide…: a guide at a typed position (the field takes sums such as 64/2 or 16*3).
import { app } from '../../app/app';
import { settings, saveSettings } from '../../app/settings';
import type { Doc } from '../../core/doc';
import { addGuide } from '../../core/guideops';
import { guideInReach, type GuideDir } from '../../core/guides';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { NumberField, segmented } from '../widgets';

/** The orientation picked last time, for the next New Guide (Photoshop remembers it too). */
let lastDir: GuideDir = 'v';

export async function newGuideDialog(doc: Doc) {
  let dir = lastDir;
  const size = () => (dir === 'h' ? doc.height : doc.width);
  let pos = Math.round(size() / 2);
  const dlg = new Dialog<boolean>('New Guide', { icon: 'guide', width: 300 });
  const field = new NumberField({ min: -doc.width - doc.height, max: 2 * (doc.width + doc.height), step: 1, value: pos, width: 72, onChange: (v) => (pos = v) });
  const pick = segmented<GuideDir>(
    [
      { value: 'h', label: 'Horizontal', tip: 'A line across the canvas, at a distance from the top' },
      { value: 'v', label: 'Vertical', tip: 'A line up and down the canvas, at a distance from the left' },
    ],
    dir,
    (v) => {
      // the middle offered for one way round becomes the middle the other way, unless a position was typed
      const middle = pos === Math.round(size() / 2);
      dir = v;
      if (middle) {
        pos = Math.round(size() / 2);
        field.set(pos);
      }
    },
  );
  dlg.add(row('Orientation', pick.el), row('Position', field.el, h('span', { class: 'unit' }, 'px')));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  lastDir = dir;
  const p = Math.round(pos);
  if (!guideInReach(p, size())) {
    toast(`A guide must lie within ${size()} pixels of the canvas.`);
    return;
  }
  addGuide(doc, dir, p);
  // a guide nobody can see is no use: show them, as dragging one out of a ruler does
  if (!settings.showGuides) {
    settings.showGuides = true;
    saveSettings();
    app.events.emit('settings', undefined);
  }
}
