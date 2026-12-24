// Cel Properties: the opacity of a layer's cels on the chosen frames, on top of the layer's own, their z-index and
// their User Data (as in Aseprite).
import { framesPhrase, layerLinks, sharedLinks } from '../../core/cellinks';
import type { Doc } from '../../core/doc';
import { clippedOn } from '../../core/groups';
import type { RasterLayer } from '../../core/layer';
import { Z_MAX, Z_MIN } from '../../core/zindex';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { NumberField, sliderField } from '../widgets';
import { userDataFields } from './userdata';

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
  // a linked cel is one cel with one opacity, so the frames linked with these take it too
  const links = sharedLinks(layerLinks(d, l));
  const partners = links.flatMap((k, i) => (k && !list.includes(i) && list.some((j) => links[j] === k) ? [i] : []));
  const linked = partners.length ? ` Linked cels share one opacity, so ${framesPhrase(partners)} ${partners.length > 1 ? 'change' : 'changes'} too.` : '';
  // z-index and User Data belong to each frame, even on a layer with one image for every frame
  const frames = indices.length ? indices : [d.frameIndex];
  const first = frames.includes(d.frameIndex) ? d.frameIndex : frames[0];
  const zField = new NumberField({ min: Z_MIN, max: Z_MAX, value: d.celZAt(l, first), width: 56, onChange: () => {} });
  // (not a .num field: the opacity's is the dialog's number field for keyboard users and tests)
  zField.el.classList.replace('num', 'cel-z');
  zField.el.style.textAlign = 'right';
  const clipped = l.clip || clippedOn(d.layers, l).length > 0;
  const zHint = clipped
    ? 'This layer is part of a clipping mask, so its z-index is kept but not used.'
    : 'Moves the cel up (more) or down (less) among the layers in its group, on its frame only.';
  const ud = userDataFields(d.celDataAt(l, first));
  dlg.add(
    row('Layer', h('span', {}, l.name)),
    sliderField('Opacity', { min: 0, max: 100, value: pct, unit: '%', onInput: (v) => ((pct = v), preview(v / 100)) }).el,
    h('div', { class: 'form-hint' }, `Applies to ${which}. The cel's opacity multiplies the layer's.${linked}`),
    row('Z-index', zField.el),
    // (a hint of its own kind: the opacity's is the dialog's form-hint)
    h('div', { class: 'cel-z-hint' }, zHint),
    ...ud.els,
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  const ok = await dlg.open();
  preview(was);
  if (!ok) return;
  // one undo step for all of it (a layer with one image for every frame has one opacity, whatever the frames)
  const typed = Number(zField.el.value.trim().replace(/\u2212/g, '-'));
  const z = zField.el.value.trim() && Number.isFinite(typed) ? typed : zField.value;
  d.setCelProperties(l, frames, { opacity: pct / 100, z, data: ud.value() ?? null });
}
