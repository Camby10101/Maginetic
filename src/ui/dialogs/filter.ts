// Filter dialogs with live preview on the canvas, plus Filter › Repeat.
import { app } from '../../app/app';
import { createCanvas } from '../../core/canvas';
import { parseHex, toHex } from '../../core/color';
import type { Doc } from '../../core/doc';
import { debounce, rafThrottle } from '../../core/events';
import type { FilterDef, FilterEnv } from '../../core/filters';
import { isRaster } from '../../core/layer';
import { RegionEdit, type RegionFn, type RegionInfo } from '../../core/ops';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { currentSwatches } from '../../app/settings';
import { currentRamps } from '../../app/ramps';
import { checkbox, Dropdown, NumberField, sliderField } from '../widgets';

const lastParams = new Map<string, Record<string, any>>();
let lastFilter: { def: FilterDef; params: Record<string, any>; all: boolean } | null = null;

export const lastFilterLabel = () => (lastFilter ? lastFilter.def.label.replace(/…$/, '') : null);

/** "All frames" in filter and adjustment dialogs, remembered for the session. */
const frameScope = { all: false };

/** Whether filters and adjustments change a layer on every frame (the "All frames" box, Animation › Filters on All Frames). */
export const filtersAllFrames = () => frameScope.all;
export function setFiltersAllFrames(v: boolean) {
  frameScope.all = v;
}

/** The "All frames" checkbox, shown when the layer has its own pixels on each frame. */
export function allFramesBox(edit: RegionEdit, onChange?: (all: boolean) => void): HTMLElement | null {
  if (!edit.spansFrames) return null;
  const n = edit.doc.frames.length;
  const box = checkbox(`All ${n} frames`, frameScope.all, (v) => {
    frameScope.all = v;
    onChange?.(v);
  }).el;
  box.dataset.tip = 'Apply to this layer on every frame. The preview shows the current frame.';
  return box;
}

/** Commits on the current frame, or on every frame when "All frames" is ticked. Returns whether it went to all. */
export function commitScoped(edit: RegionEdit, label: string, icon: string, fn: RegionFn, pad = 0, all = frameScope.all): boolean {
  if (all && edit.spansFrames) {
    edit.commitAllFrames(label, icon, fn, pad);
    return true;
  }
  edit.commit(label, icon, fn, pad);
  return false;
}

/** For a change made without a dialog: like commitScoped, and says so when every frame changed. */
export function commitNow(edit: RegionEdit, label: string, icon: string, fn: RegionFn, pad = 0): boolean {
  const all = commitScoped(edit, label, icon, fn, pad);
  if (all) toast(`${label}: changed "${edit.layer.name}" on all ${edit.doc.frames.length} frames.`, 'info', 3000);
  return all;
}

function env(doc: Doc, src: HTMLCanvasElement, info: RegionInfo, report?: (note: string) => void): FilterEnv {
  return { ...info, fg: app.fg, bg: app.bg, swatches: currentSwatches(), ramps: currentRamps(), visible: () => visibleRegion(doc, info, src.width, src.height), report };
}

/**
 * Every visible layer of the frame being worked on, flattened, for the area of a filter's source: past the document's
 * edges its edge pixels carry on, as the source's do past the layer's.
 */
function visibleRegion(doc: Doc, info: RegionInfo, w: number, h: number): HTMLCanvasElement {
  const i = doc.frames.findIndex((f) => f.id === doc.loadedFrameId);
  const flat = doc.renderFrame(i < 0 ? doc.frameIndex : i);
  const c = createCanvas(w, h);
  const ax = Math.max(0, -info.x);
  const ay = Math.max(0, -info.y);
  const aw = Math.min(w, doc.width - info.x) - ax;
  const ah = Math.min(h, doc.height - info.y) - ay;
  if (aw <= 0 || ah <= 0) return c.canvas;
  c.ctx.drawImage(flat, info.x + ax, info.y + ay, aw, ah, ax, ay, aw, ah);
  if (ax > 0) c.ctx.drawImage(c.canvas, ax, ay, 1, ah, 0, ay, ax, ah);
  if (ax + aw < w) c.ctx.drawImage(c.canvas, ax + aw - 1, ay, 1, ah, ax + aw, ay, w - ax - aw, ah);
  if (ay > 0) c.ctx.drawImage(c.canvas, 0, ay, w, 1, 0, 0, w, ay);
  if (ay + ah < h) c.ctx.drawImage(c.canvas, 0, ay + ah - 1, w, 1, 0, ay + ah, w, h - ay - ah);
  return c.canvas;
}

function makeEdit(def: FilterDef): RegionEdit | null {
  const doc = app.doc;
  if (!doc) return null;
  app.finishTool();
  try {
    const edit = new RegionEdit(doc, { grow: true, ...(def.crisp ? { selection: doc.selection.crisp() } : {}) });
    if (def.noMask && edit.which === 'mask') {
      toast(def.noMask);
      return null;
    }
    return edit;
  } catch (err) {
    toast((err as Error).message);
    return null;
  }
}

function apply(edit: RegionEdit, def: FilterDef, p: Record<string, any>, all: boolean, say = false) {
  const label = def.label.replace(/…$/, '');
  const pad = def.pad?.(p) ?? 0;
  const fn: RegionFn = (src, info) => def.run(src, p, env(edit.doc, src, info));
  let went: boolean;
  if (def.output && p.output === 'layer' && edit.which === 'layer') {
    went = all && edit.spansFrames;
    edit.commitAsLayer(label, 'filter', fn, pad, went, def.output.layerName);
    if (say && went) toast(`${label}: put the changes to "${edit.layer.name}" on a new layer, on all ${edit.doc.frames.length} frames.`, 'info', 3000);
  } else went = say && all ? commitNow(edit, label, 'filter', fn, pad) : commitScoped(edit, label, 'filter', fn, pad, all);
  lastFilter = { def, params: JSON.parse(JSON.stringify(p)), all: went };
}

/** Filter › Repeat: runs the last filter again with the same settings (and on all frames again, if it was). */
export function repeatFilter() {
  if (!lastFilter) return;
  const { def, params, all } = lastFilter;
  const edit = makeEdit(def);
  if (edit) withBusy(() => apply(edit, def, params, all));
}

function withBusy(fn: () => void) {
  document.body.classList.add('busy');
  // let the cursor change paint before heavy work
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        fn();
      } catch (err) {
        console.error(err);
        toast(`Filter failed: ${(err as Error).message}`, 'error');
      } finally {
        document.body.classList.remove('busy');
      }
    }),
  );
}

export async function runFilter(def: FilterDef) {
  const edit = makeEdit(def);
  if (!edit) return;
  if (!def.controls?.length || !def.defaults) {
    withBusy(() => apply(edit, def, {}, frameScope.all, true));
    return;
  }
  const defaults = def.defaults();
  const p: Record<string, any> = { ...defaults, ...(lastParams.get(def.id) ?? {}) };
  let previewOn = true;
  // set once the dialog closes: a preview queued by the last change (Enter in a number box) must not run after OK or Cancel
  let closed = false;
  const status = h('span', { class: 'form-hint' });
  const doPreview = () => {
    if (closed) return;
    if (!previewOn) {
      edit.cancel();
      return;
    }
    const t0 = performance.now();
    try {
      let note = '';
      edit.preview((src, info) => def.run(src, p, env(edit.doc, src, info, (s) => (note = s))), def.pad?.(p) ?? 0);
      const ms = performance.now() - t0;
      status.textContent = [note, ms > 300 ? `Preview took ${(ms / 1000).toFixed(1)} s` : ''].filter(Boolean).join(' ');
    } catch (err) {
      console.error(err);
      status.textContent = `Preview failed: ${(err as Error).message}`;
    }
  };
  const preview = def.slow ? debounce(doPreview, 160) : rafThrottle(doPreview);
  const title = def.label.replace(/…$/, '');
  const dlg = new Dialog<boolean>(title, { icon: 'filter', className: 'filter-dialog', dim: false, width: 380 });
  const body = h('div', { class: 'filter-body' });
  const build = () => {
    const rows: HTMLElement[] = [];
    // Controls with a `show` rule appear only while they have an effect.
    const on = { mask: edit.which === 'mask' };
    const showRows = () => def.controls!.forEach((c, i) => rows[i].classList.toggle('hidden', c.show ? !c.show(p, on) : false));
    const update = () => {
      showRows();
      preview();
    };
    for (const c of def.controls!) {
      switch (c.type) {
        case 'slider':
          rows.push(sliderField(c.label, { min: c.min, max: c.max, step: c.step ?? 1, log: c.log, unit: c.unit, value: p[c.key], onInput: (v) => {
            p[c.key] = v;
            update();
          } }).el);
          break;
        case 'check':
          rows.push(h('div', { class: 'form-row' }, h('label', {}, ''), checkbox(c.label, !!p[c.key], (v) => {
            p[c.key] = v;
            update();
          }).el));
          break;
        case 'select': {
          const d = new Dropdown<string>(c.options, String(p[c.key]), (v) => {
            p[c.key] = v;
            update();
          }, c.width ?? 190);
          rows.push(row(c.label, d.el));
          break;
        }
        case 'color': {
          const b = h('button', { class: 'swatch-btn', type: 'button' });
          b.style.background = p[c.key];
          b.addEventListener('click', async () => {
            const before = p[c.key];
            const res = await pickColor(parseHex(before) ?? { r: 0, g: 0, b: 0 }, c.label, (live) => {
              p[c.key] = toHex(live);
              b.style.background = p[c.key];
              update();
            });
            p[c.key] = res ? toHex(res) : before;
            b.style.background = p[c.key];
            update();
          });
          rows.push(row(c.label, b));
          break;
        }
        case 'seed': {
          const f = new NumberField({ min: 0, max: 99999, value: p[c.key], width: 70, onChange: (v) => {
            p[c.key] = v;
            update();
          } });
          const again = h('button', { class: 'btn small', type: 'button' }, 'Randomize');
          again.addEventListener('click', () => {
            p[c.key] = Math.floor(Math.random() * 99999);
            f.set(p[c.key]);
            update();
          });
          rows.push(row(c.label, f.el, again));
          break;
        }
      }
      if (c.tip) rows[rows.length - 1].dataset.tip = c.tip;
    }
    showRows();
    body.replaceChildren(...rows);
  };
  build();
  const hints: HTMLElement[] = [];
  if (def.hint) hints.push(h('div', { class: 'form-hint' }, def.hint));
  const layer = edit.layer;
  if (edit.which === 'layer' && isRaster(layer) && layer.tilemap?.mode === 'manual')
    hints.push(h('div', { class: 'form-hint caution' }, 'This tilemap layer is in Manual mode: changes reach every use of a tile.'));
  dlg.add(...hints, body, status);
  dlg.footLeft.append(checkbox('Preview', true, (v) => {
    previewOn = v;
    doPreview();
  }).el);
  const frames = allFramesBox(edit);
  if (frames) dlg.footLeft.append(frames);
  dlg.button('Reset', null, {
    left: true,
    onClick: () => {
      Object.assign(p, def.defaults!());
      build();
      preview();
      return false;
    },
  });
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  doPreview();
  const ok = (await dlg.open()) === true;
  closed = true;
  preview.cancel();
  if (!ok) {
    edit.cancel();
    return;
  }
  lastParams.set(def.id, { ...p });
  withBusy(() => apply(edit, def, p, frameScope.all));
}
