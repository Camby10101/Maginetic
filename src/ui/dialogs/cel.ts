// Cel Properties: the opacity of a layer's cels on the chosen frames, on top of the layer's own (as in Aseprite).
import type { Doc } from '../../core/doc';
import type { RasterLayer } from '../../core/layer';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { sliderField } from '../widgets';

export async function celPropertiesDialog(d: Doc, l: RasterLayer, indices: number[]) {
  // a layer with one image for every frame has one cel
  const list = l.animated && d.frames.length > 1 ? indices : [d.frameIndex];
  if (!list.length) return;
  const shown = list.includes(d.frameIndex);
  const was = l.celOpacity;
  let pct = Math.round(d.celOpacityAt(l, shown ? d.frameIndex : list[0]) * 100);
  // the canvas shows the new opacity while the slider moves; OK makes it one undoable step
  const preview = (v: number) => {
    if (!shown || l.celOpacity === v) return;
    l.celOpacity = v;
    d.structureChanged();
  };
  const dlg = new Dialog<boolean>('Cel Properties', { icon: 'film', width: 380 });
  const which = !l.animated && d.frames.length > 1
    ? 'every frame: this layer shows the same image on all of them'
    : list.length > 1
      ? `frames ${list[0] + 1}–${list[list.length - 1] + 1}`
      : `frame ${list[0] + 1}`;
  dlg.add(
    row('Layer', h('span', {}, l.name)),
    sliderField('Opacity', { min: 0, max: 100, value: pct, unit: '%', onInput: (v) => ((pct = v), preview(v / 100)) }).el,
    h('div', { class: 'form-hint' }, `Applies to ${which}. The cel's opacity multiplies the layer's.`),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  const ok = await dlg.open();
  preview(was);
  if (ok) d.setCelOpacity(l, list, pct / 100);
}
