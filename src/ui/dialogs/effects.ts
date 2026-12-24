// Layer › Layer Effects…: a layer's or group's outline, drop shadow, glow and color overlay, shown live on the canvas
// while the dialog is open. OK makes them one undo step; Cancel puts back what was there.
import { app } from '../../app/app';
import { parseHex, toHex } from '../../core/color';
import { anyEffect, cloneEffects, defaultEffects, OVERLAY_BLENDS, type LayerEffects, type OutlinePosition, type OverlayBlend } from '../../core/effects';
import type { Layer } from '../../core/layer';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, NumberField, segmented, sliderField } from '../widgets';

type Key = keyof LayerEffects;

/** Opens the Layer Effects dialog for `layer` (the active layer when left out). */
export async function layerEffectsDialog(layer?: Layer | null) {
  const doc = app.doc;
  const l = layer ?? doc?.active;
  if (!doc || !l) return;
  if (l.kind === 'adjustment') {
    toast('Adjustment layers have no effects. Pick a pixel, type or group layer.');
    return;
  }
  app.finishTool();
  const before = l.effects;
  const fx = before ? cloneEffects(before) : defaultEffects();
  /** Shows the settings on the canvas as they stand. */
  const show = () => {
    l.effects = anyEffect(fx) ? cloneEffects(fx) : null;
    doc.markPixels(null);
  };
  const boxes = {} as Record<Key, ReturnType<typeof checkbox>>;
  /** A change to an effect's settings switches it on, as in Photoshop. */
  const changed = (k: Key) => {
    if (!fx[k].on) {
      fx[k].on = true;
      boxes[k].set(true);
    }
    show();
  };
  const head = (k: Key, label: string) => {
    boxes[k] = checkbox(label, fx[k].on, (v) => {
      fx[k].on = v;
      show();
    });
    return h('div', { class: 'form-section fx-head' }, boxes[k].el);
  };
  const swatch = (k: Key, title: string) => {
    const b = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: title } });
    b.style.background = fx[k].color;
    b.addEventListener('click', async () => {
      const was = fx[k].color;
      const res = await pickColor(parseHex(was) ?? { r: 0, g: 0, b: 0 }, title, (live) => {
        fx[k].color = toHex(live);
        b.style.background = fx[k].color;
        changed(k);
      });
      fx[k].color = res ? toHex(res) : was;
      b.style.background = fx[k].color;
      changed(k);
    });
    return b;
  };
  const num = (k: Key, field: string, min: number, max: number, width = 52) => {
    const o = fx[k] as unknown as Record<string, number>;
    const set = (v: number) => {
      o[field] = v;
      changed(k);
    };
    return new NumberField({ min, max, step: 1, value: o[field], width, onInput: set, onChange: set }).el;
  };
  const opacity = (k: 'shadow' | 'glow' | 'overlay') =>
    sliderField('Opacity', {
      min: 0,
      max: 100,
      step: 1,
      value: Math.round(fx[k].opacity * 100),
      unit: '%',
      onInput: (v) => {
        fx[k].opacity = v / 100;
        changed(k);
      },
    }).el;
  const px = () => h('span', { class: 'unit' }, 'px');

  const position = new Dropdown<OutlinePosition>(
    [
      { value: 'outside', label: 'Outside' },
      { value: 'inside', label: 'Inside' },
      { value: 'center', label: 'Center' },
    ],
    fx.outline.position,
    (v) => {
      fx.outline.position = v;
      changed('outline');
    },
    110,
  );
  const corners = segmented(
    [
      { value: 'square' as const, label: 'Square', tip: 'Grows to all 8 neighbours: diagonals filled' },
      { value: 'round' as const, label: 'Round', tip: 'Grows in a circle: 4 neighbours at 1 px, no diagonal corners' },
    ],
    fx.outline.corners,
    (v) => {
      fx.outline.corners = v;
      changed('outline');
    },
  );
  const blend = new Dropdown<OverlayBlend>(
    OVERLAY_BLENDS.map((b) => ({ value: b.id, label: b.label })),
    fx.overlay.blend,
    (v) => {
      fx.overlay.blend = v;
      changed('overlay');
    },
    130,
  );

  const dlg = new Dialog<boolean>(`Layer Effects: ${l.name}`, { icon: 'fx', width: 420, dim: false, className: 'fx-dialog' });
  dlg.add(
    head('outline', 'Outline'),
    row('Color', swatch('outline', 'Outline Color'), h('span', { class: 'opt-label' }, 'Position'), position.el),
    row('Width', num('outline', 'width', 1, 4), px(), h('span', { class: 'opt-label' }, 'Corners'), corners.el),
    head('shadow', 'Drop Shadow'),
    row('Color', swatch('shadow', 'Shadow Color')),
    opacity('shadow'),
    row('Offset', h('span', { class: 'opt-label' }, 'X'), num('shadow', 'x', -64, 64), h('span', { class: 'opt-label' }, 'Y'), num('shadow', 'y', -64, 64), px()),
    row('Spread', num('shadow', 'spread', 0, 4), px()),
    head('glow', 'Glow'),
    row('Color', swatch('glow', 'Glow Color')),
    opacity('glow'),
    row('Size', num('glow', 'size', 1, 16), px()),
    head('overlay', 'Color Overlay'),
    row('Color', swatch('overlay', 'Overlay Color'), h('span', { class: 'opt-label' }, 'Mode'), blend.el),
    opacity('overlay'),
    h('div', { class: 'form-hint' }, 'Effects follow the layer as you paint it, and keep to its opacity, blend mode and mask.'),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  const ok = await dlg.open();
  // back to how it was, then (on OK) the change as one undo step
  l.effects = before;
  doc.markPixels(null);
  if (!ok || !doc.layers.includes(l)) return;
  const after = anyEffect(fx) ? fx : null;
  if (JSON.stringify(after) === JSON.stringify(before)) return;
  doc.updateProps(l, { effects: after }, 'Layer Effects');
}
