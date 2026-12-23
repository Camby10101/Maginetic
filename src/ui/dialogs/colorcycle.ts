// Pixel › Color Cycle…: choose a ramp, which way its colours turn and how fast, and bake that into frames.
import { app } from '../../app/app';
import { bakeColorCycle, cyclePlan, layerRampCounts } from '../../app/colorcycle';
import { currentRamps } from '../../app/ramps';
import { parseHex, toHex, type RGB } from '../../core/color';
import { cycleLength, type CycleDirection } from '../../core/colorcycle';
import type { RasterLayer } from '../../core/layer';
import { RegionEdit } from '../../core/ops';
import { confirmDialog, Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { Dropdown, NumberField, segmented } from '../widgets';

/** The dialog's choices, kept for the session. */
const last = { dir: 'forward' as CycleDirection, steps: 1 };

const MAX_FRAMES = 256;

export async function colorCycleDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  // the checks every pixel command makes: a visible, unlocked pixel layer
  let edit: RegionEdit;
  try {
    edit = new RegionEdit(doc);
  } catch (err) {
    toast((err as Error).message);
    return;
  }
  if (edit.which === 'mask') {
    toast('Color Cycle changes colors, and a mask has none. Switch from the mask to the layer first.');
    return;
  }
  const layer = edit.layer as RasterLayer;
  if (layer.tilemap) {
    toast('Color Cycle does not work on tilemap layers yet. Convert it first: Layer › Convert to Normal Layer.');
    return;
  }
  const ramps = currentRamps()
    .map((r) => ({ name: r.name, colors: r.colors.map((c) => parseHex(c)).filter((c): c is RGB => !!c) }))
    .filter((r) => r.colors.length >= 2);
  if (!ramps.length) {
    toast('The Swatches panel has no ramps to cycle. Choose the palette the art is drawn in.');
    return;
  }
  // palette colours only: a soft selection edge would blend them
  const sel = doc.selection.crisp();
  const counts = layerRampCounts(doc, layer, ramps.map((r) => r.colors), sel);
  if (!counts.some((c) => c > 0)) {
    toast(`None of the colors of "${layer.name}"${sel ? ' in the selection' : ''} are in a ramp of the Swatches panel. Choose the palette the art is drawn in.`);
    return;
  }
  let ramp = counts.indexOf(Math.max(...counts));
  let dir = last.dir;
  let steps = last.steps;
  let frames = 0;
  // the frame count follows the loop length until it is typed in
  let ownFrames = false;
  const n = () => ramps[ramp].colors.length;

  const dlg = new Dialog<boolean>('Color Cycle', { icon: 'color', width: 440 });
  const strip = h('div', { class: 'ramp-preview' });
  const note = h('div', { class: 'form-hint' });
  const stepsField = new NumberField({ min: 1, max: 15, value: steps, width: 60, onChange: (v) => {
    steps = v;
    update();
  } });
  const framesField = new NumberField({ min: 2, max: MAX_FRAMES, value: 2, width: 60, onChange: (v) => {
    frames = v;
    ownFrames = true;
    update();
  } });
  const update = () => {
    steps = Math.max(1, Math.min(n() - 1, Math.round(steps)));
    stepsField.set(steps);
    if (!ownFrames) frames = Math.max(2, Math.min(MAX_FRAMES, cycleLength(n(), steps, dir)));
    framesField.set(frames);
    strip.replaceChildren(
      h('div', { class: 'ramp-strip' }, ramps[ramp].colors.map((c) => {
        const cell = h('div', { class: 'ramp-cell', dataset: { tip: toHex(c).toUpperCase() } });
        cell.style.background = toHex(c);
        return cell;
      })),
    );
    const plan = cyclePlan(doc, frames);
    const loop = cycleLength(n(), steps, dir);
    const parts = [`Frames ${plan.first + 1}–${plan.last + 1}`];
    if (plan.added) parts.push(`${plan.added} new`);
    if (plan.existing) parts.push(`${plan.existing} replaced`);
    note.textContent = `${parts.join(', ')}. ${frames % loop === 0 ? 'The colors come back round, so it loops seamlessly.' : `A seamless loop takes ${loop} frames.`}`;
  };
  const rampPick = new Dropdown<number>(
    ramps.map((r, i) => ({ value: i, label: `${r.name} (${counts[i]} px)`, swatch: toHex(r.colors[Math.floor(r.colors.length / 2)]) })),
    ramp,
    (v) => {
      ramp = v;
      update();
    },
    220,
  );
  const dirPick = segmented<CycleDirection>(
    [
      { value: 'forward', label: 'Forward', tip: 'Each color moves toward the light end of the ramp, the lightest coming back round as the darkest' },
      { value: 'backward', label: 'Backward', tip: 'Each color moves toward the dark end of the ramp, the darkest coming back round as the lightest' },
      { value: 'pingpong', label: 'Ping-pong', tip: 'Forward round the ramp, then back again' },
    ],
    dir,
    (v) => {
      dir = v;
      update();
    },
  );
  rampPick.el.dataset.tip = 'The ramp whose colors turn: a row of the Swatches panel, with how many of the layer\'s pixels have its colors';
  stepsField.el.dataset.tip = 'How many places along the ramp the colors move from one frame to the next';
  framesField.el.dataset.tip = 'Frames in all, counting this one. It starts as one seamless loop.';
  dlg.add(
    row('Ramp', rampPick.el),
    strip,
    row('Direction', dirPick.el),
    row('Steps per frame', stepsField.el),
    row('Frames', framesField.el),
    note,
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  update();
  if (!(await dlg.open())) return;
  last.dir = dir;
  last.steps = steps;

  // ask before replacing frames, or changing how the layer animates
  const plan = cyclePlan(doc, frames);
  const asks: string[] = [];
  if (!layer.animated) asks.push(`"${layer.name}" is the same on all frames: it becomes different on each frame.`);
  if (plan.existing) {
    const which = plan.existing === 1 ? `Frame ${plan.first + 2} is already there: its` : `Frames ${plan.first + 2}–${plan.first + 1 + plan.existing} are already there: their`;
    asks.push(`${which} pixels of "${layer.name}"${sel ? ' in the selection' : ''} are replaced with this frame's, cycled.`);
  }
  if (asks.length) {
    const ok = await confirmDialog({ title: 'Color Cycle', message: asks.join(' '), ok: 'Cycle Colors', icon: 'color' });
    if (ok !== 'ok') return;
  }
  bakeColorCycle(doc, layer, { ramp: ramps[ramp].colors, dir, steps, frames, selection: sel });
  toast(`Color Cycle: the ${ramps[ramp].name} ramp turns over ${frames} frames.`, 'ok');
}
