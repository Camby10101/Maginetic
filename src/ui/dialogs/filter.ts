// Filter dialogs with live preview on the canvas, plus Filter › Repeat.
import { app } from '../../app/app';
import { parseHex, toHex } from '../../core/color';
import { debounce, rafThrottle } from '../../core/events';
import type { FilterDef, FilterEnv } from '../../core/filters';
import { RegionEdit, type RegionInfo } from '../../core/ops';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { currentSwatches } from '../panels/color';
import { checkbox, Dropdown, NumberField, sliderField } from '../widgets';

const lastParams = new Map<string, Record<string, any>>();
let lastFilter: { def: FilterDef; params: Record<string, any> } | null = null;

export const lastFilterLabel = () => (lastFilter ? lastFilter.def.label.replace(/…$/, '') : null);

function env(info: RegionInfo): FilterEnv {
  return { ...info, fg: app.fg, bg: app.bg, swatches: currentSwatches() };
}

function makeEdit(): RegionEdit | null {
  const doc = app.doc;
  if (!doc) return null;
  app.finishTool();
  try {
    return new RegionEdit(doc, { grow: true });
  } catch (err) {
    toast((err as Error).message);
    return null;
  }
}

function apply(edit: RegionEdit, def: FilterDef, p: Record<string, any>) {
  const label = def.label.replace(/…$/, '');
  const pad = def.pad?.(p) ?? 0;
  edit.commit(label, 'filter', (src, info) => def.run(src, p, env(info)), pad);
  lastFilter = { def, params: JSON.parse(JSON.stringify(p)) };
}

/** Filter › Repeat: runs the last filter again with the same settings. */
export function repeatFilter() {
  if (!lastFilter) return;
  const { def, params } = lastFilter;
  const edit = makeEdit();
  if (edit) withBusy(() => apply(edit, def, params));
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
  const edit = makeEdit();
  if (!edit) return;
  if (!def.controls?.length || !def.defaults) {
    withBusy(() => apply(edit, def, {}));
    return;
  }
  const defaults = def.defaults();
  const p: Record<string, any> = { ...defaults, ...(lastParams.get(def.id) ?? {}) };
  let previewOn = true;
  const status = h('span', { class: 'form-hint' });
  const doPreview = () => {
    if (!previewOn) {
      edit.cancel();
      return;
    }
    const t0 = performance.now();
    try {
      edit.preview((src, info) => def.run(src, p, env(info)), def.pad?.(p) ?? 0);
      const ms = performance.now() - t0;
      status.textContent = ms > 300 ? `Preview took ${(ms / 1000).toFixed(1)} s` : '';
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
    const showRows = () => def.controls!.forEach((c, i) => rows[i].classList.toggle('hidden', c.show ? !c.show(p) : false));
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
          }, 190);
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
    }
    showRows();
    body.replaceChildren(...rows);
  };
  build();
  dlg.add(body, status);
  dlg.footLeft.append(checkbox('Preview', true, (v) => {
    previewOn = v;
    doPreview();
  }).el);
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
  if (!ok) {
    edit.cancel();
    return;
  }
  lastParams.set(def.id, { ...p });
  withBusy(() => apply(edit, def, p));
}
