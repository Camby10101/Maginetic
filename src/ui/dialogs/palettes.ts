// Palette dialogs for pixel art: the colour ramp maker, palettes from Lospec, and palette swaps
// (recolouring a sprite colour by colour, for enemy and team variants).
import { app } from '../../app/app';
import { saveRamp, swatchesAdded, swatchesReplaced } from '../../app/ramps';
import { currentSwatches, saveSettings, settings } from '../../app/settings';
import { createCanvas } from '../../core/canvas';
import { hsvToRgb, packRGB, rgbToHsv, toHex, unpackRGB, type RGB } from '../../core/color';
import { rafThrottle } from '../../core/events';
import { isRaster } from '../../core/layer';
import { RegionEdit, type RegionFn } from '../../core/ops';
import { lospecSlug, Matcher, toRGBs } from '../../core/palette';
import { blendRamp, colorRamp } from '../../core/ramp';
import { platform } from '../../platform';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, segmented, sliderField } from '../widgets';
import { allFramesBox, commitScoped, filtersAllFrames } from './filter';

/**
 * Puts colours into My Swatches (replacing them, or added at the end) and shows that palette. `asRamp` also keeps
 * them together as a ramp (a row of the Swatches panel).
 */
export function useSwatches(colors: string[], mode: 'replace' | 'add', note: string, asRamp = false) {
  const list = colors.map((c) => c.toLowerCase());
  // adding keeps My Swatches as they are, even while a preset palette is showing
  const base = mode === 'add' ? settings.swatches : [];
  settings.swatches = [...new Set([...base, ...list])].slice(0, 1024);
  settings.palette = 'custom';
  if (mode === 'add') swatchesAdded(list.filter((c) => !base.includes(c)));
  else swatchesReplaced();
  const ramp = asRamp ? saveRamp(list) : null;
  saveSettings();
  app.events.emit('settings', undefined);
  toast(ramp ? `${note}, kept together as the ramp “${ramp}”` : note, 'ok');
}

/** A clickable strip of colour cells. */
function swatchStrip(colors: RGB[], onPick?: (c: RGB) => void): HTMLElement {
  return h(
    'div',
    { class: 'ramp-strip' },
    colors.map((c) => {
      const cell = h('div', { class: 'ramp-cell', dataset: { tip: toHex(c).toUpperCase(), tipSub: onPick ? 'Click: use as foreground' : '' } });
      cell.style.background = toHex(c);
      if (onPick) cell.addEventListener('click', () => onPick(c));
      return cell;
    }),
  );
}

function colorButton(get: () => RGB, set: (c: RGB) => void, title: string, onChange: () => void): HTMLButtonElement {
  const b = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: title } });
  const paint = () => (b.style.background = toHex(get()));
  b.addEventListener('click', async () => {
    const before = get();
    const res = await pickColor(before, title, (live) => {
      set(live);
      paint();
      onChange();
    });
    set(res ?? before);
    paint();
    onChange();
  });
  paint();
  return b;
}

// ---------- colour ramps ----------

type RampMode = 'shades' | 'blend';

const rampState = { mode: 'shades' as RampMode, steps: 5, hueShift: 24, contrast: 75, saturation: 40, blendSteps: 6, saveRamp: true };

/** Swatches › Color Ramp: shades of a colour with hue shifting, or a blend between two colours. */
export async function colorRampDialog() {
  const o = rampState;
  let base = { ...app.fg };
  let from = { ...app.fg };
  let to = { ...app.bg };
  let colors: RGB[] = [];
  // wide enough for Save as ramp beside the three buttons
  const dlg = new Dialog<'replace' | 'add'>('Color Ramp', { icon: 'color', width: 580 });
  const strip = h('div', { class: 'ramp-preview' });
  const hint = h('div', { class: 'form-hint' });
  const shadesBox = h('div', {});
  const blendBox = h('div', {});
  const update = () => {
    colors = o.mode === 'shades'
      ? colorRamp({ base, steps: o.steps, hueShift: o.hueShift, contrast: o.contrast / 100, saturation: o.saturation / 100 })
      : blendRamp(from, to, o.blendSteps);
    strip.replaceChildren(swatchStrip(colors, (c) => app.setFg(c)));
    shadesBox.style.display = o.mode === 'shades' ? '' : 'none';
    blendBox.style.display = o.mode === 'blend' ? '' : 'none';
    hint.textContent = o.mode === 'shades'
      ? 'Shadows turn towards blue and highlights towards yellow, the way pixel artists shade by hand.'
      : 'Even steps between two colors, spaced so each step looks as big as the next.';
  };
  const mode = segmented<RampMode>([{ value: 'shades', label: 'Shades of a color' }, { value: 'blend', label: 'Blend two colors' }], o.mode, (v) => {
    o.mode = v;
    update();
  });
  shadesBox.append(
    row('Color', colorButton(() => base, (c) => (base = c), 'Ramp color', update), h('span', { class: 'form-hint inline' }, 'starts as the foreground color')),
    sliderField('Colors', { min: 2, max: 16, value: o.steps, onInput: (v) => ((o.steps = v), update()) }).el,
    sliderField('Hue shift', { min: 0, max: 90, value: o.hueShift, unit: '°', onInput: (v) => ((o.hueShift = v), update()) }).el,
    sliderField('Contrast', { min: 10, max: 100, value: o.contrast, unit: '%', onInput: (v) => ((o.contrast = v), update()) }).el,
    sliderField('Saturation', { min: 0, max: 100, value: o.saturation, unit: '%', onInput: (v) => ((o.saturation = v), update()) }).el,
  );
  blendBox.append(
    row('From', colorButton(() => from, (c) => (from = c), 'First color', update), h('span', { class: 'gap' }), h('span', { class: 'opt-label' }, 'To'), colorButton(() => to, (c) => (to = c), 'Last color', update)),
    sliderField('Colors', { min: 3, max: 16, value: o.blendSteps, onInput: (v) => ((o.blendSteps = v), update()) }).el,
  );
  dlg.add(row('Make', mode.el), shadesBox, blendBox, strip, hint);
  dlg.footLeft.append(checkbox('Save as ramp', o.saveRamp, (v) => (o.saveRamp = v), 'Keep these colors together as a ramp, a row of the Swatches panel, so the Pencil\'s shading inks and the ramp tools step along it').el);
  dlg.button('Cancel', null);
  dlg.button('Replace My Swatches', 'replace');
  dlg.button('Add to My Swatches', 'add', { primary: true });
  update();
  const r = await dlg.open();
  if (!r) return;
  const hex = colors.map(toHex);
  const n = new Set(hex).size;
  useSwatches(hex, r, r === 'add' ? `Added ${n} colors to My Swatches` : `My Swatches now hold the ${n}-color ramp`, o.saveRamp);
}

// ---------- Lospec ----------

const LOSPEC = 'https://lospec.com/palette-list';

/** Swatches › Get Palette from Lospec: downloads a palette by name from lospec.com's palette list. */
export async function lospecDialog() {
  const dlg = new Dialog<'replace' | 'add'>('Palette from Lospec', { icon: 'color', width: 470 });
  const input = h('input', { class: 'input', type: 'text', value: '', placeholder: 'slso8, endesga-32 or a lospec.com link', spellcheck: false });
  input.style.width = '300px';
  const status = h('div', { class: 'form-hint anim-info' });
  const strip = h('div', { class: 'ramp-preview' });
  let got: { name: string; colors: string[] } | null = null;
  let addBtn: HTMLButtonElement | null = null;
  let replaceBtn: HTMLButtonElement | null = null;
  const setReady = (v: boolean) => {
    if (addBtn) addBtn.disabled = !v;
    if (replaceBtn) replaceBtn.disabled = !v;
  };
  let seq = 0;
  const fetchIt = async () => {
    const slug = lospecSlug(input.value);
    got = null;
    setReady(false);
    strip.replaceChildren();
    status.classList.remove('error');
    if (!slug) {
      status.textContent = input.value.trim() ? 'Type the palette name as it appears in its lospec.com address.' : '';
      return;
    }
    const mine = ++seq;
    status.textContent = `Looking up "${slug}"…`;
    try {
      const p = await platform.lospecPalette(slug);
      if (mine !== seq) return;
      got = { name: p.name, colors: p.colors.map((c) => `#${c.toLowerCase()}`) };
      strip.replaceChildren(swatchStrip(toRGBs(got.colors)));
      status.textContent = `${p.name}${p.author ? ` by ${p.author}` : ''} · ${got.colors.length} colors`;
      setReady(true);
    } catch (err) {
      if (mine !== seq) return;
      status.textContent = /fetch|network/i.test((err as Error).message) ? 'Could not reach lospec.com. Check the connection, or download the palette as .hex and use Import Palette.' : (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      status.classList.add('error');
    }
  };
  const find = h('button', { class: 'btn small', type: 'button' }, 'Look Up');
  find.addEventListener('click', () => void fetchIt());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !got) {
      e.preventDefault();
      e.stopPropagation();
      void fetchIt();
    }
  });
  input.addEventListener('input', () => {
    got = null;
    setReady(false);
  });
  const browse = h('button', { class: 'link-btn', type: 'button', dataset: { tip: 'Opens lospec.com in your browser' } }, 'Browse palettes on lospec.com');
  browse.addEventListener('click', () => platform.openExternal(LOSPEC));
  dlg.add(
    row('Palette', input, find),
    strip,
    status,
    h('div', { class: 'form-hint' }, 'Lospec hosts thousands of palettes made by pixel artists. Find one you like, then type the name from its address here. ', browse),
  );
  dlg.button('Cancel', null);
  replaceBtn = dlg.button('Replace My Swatches', 'replace');
  addBtn = dlg.button('Add to My Swatches', 'add', { primary: true });
  setReady(false);
  const r = await dlg.open();
  // (set by the lookup callbacks, which TypeScript's flow analysis cannot see)
  const pal = got as { name: string; colors: string[] } | null;
  if (!r || !pal) return;
  useSwatches(pal.colors, r, `${r === 'add' ? 'Added' : 'Loaded'} ${pal.name} (${pal.colors.length} colors)`);
}

// ---------- palette swap ----------

/** Colours of the active layer (on every frame when it has its own pixels on each), most used first. */
function layerColors(edit: RegionEdit, allFrames: boolean, max = 64): number[] {
  const counts = new Map<number, number>();
  const read = (c: HTMLCanvasElement) => {
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  };
  const doc = edit.doc;
  const layer = edit.layer;
  if (allFrames && isRaster(layer)) {
    doc.frames.forEach((_, i) => doc.withFrame(i, () => read(layer.canvas)));
  } else read(edit.sourcePixels());
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([c]) => c);
}

/** Swaps exact colours: every pixel of a listed colour becomes its replacement, alpha kept. */
export function swapColors(src: HTMLCanvasElement, map: Map<number, RGB>): HTMLCanvasElement {
  const ctx = src.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, src.width, src.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const to = map.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    if (!to) continue;
    d[i] = to.r;
    d[i + 1] = to.g;
    d[i + 2] = to.b;
  }
  const out = createCanvas(src.width, src.height);
  out.ctx.putImageData(img, 0, 0);
  return out.canvas;
}

/** Image › Palette Swap: recolours the layer colour by colour (and on every frame, if asked). */
export async function paletteSwapDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  let edit: RegionEdit;
  try {
    edit = new RegionEdit(doc, { grow: false });
  } catch (err) {
    toast((err as Error).message);
    return;
  }
  if (edit.which === 'mask') {
    edit.cancel();
    toast('Palette Swap changes colors: switch from the mask to the layer first.');
    return;
  }
  // the colours of this frame, or of every frame while "All frames" is ticked
  const listFor = (all: boolean) => layerColors(edit, all && edit.spansFrames);
  let originals = listFor(filtersAllFrames());
  if (!originals.length && (!edit.spansFrames || !listFor(true).length)) {
    toast(`"${edit.layer.name}" has no colors to swap here.`);
    return;
  }
  // per-colour picks win over the hue shift
  const picked = new Map<number, RGB>();
  const shift = { hue: 0, sat: 0, light: 0 };
  const target = (k: number): RGB => {
    const own = picked.get(k);
    if (own) return own;
    const c = unpackRGB(k);
    if (!shift.hue && !shift.sat && !shift.light) return c;
    const v = rgbToHsv(c);
    return hsvToRgb({
      h: (v.h + shift.hue + 360) % 360,
      s: Math.max(0, Math.min(1, v.s * (1 + shift.sat / 100))),
      v: Math.max(0, Math.min(1, v.v + (shift.light / 100) * (shift.light > 0 ? 1 - v.v : v.v))),
    });
  };
  const mapping = () => {
    const m = new Map<number, RGB>();
    for (const k of originals) {
      const t = target(k);
      if (packRGB(t) !== k) m.set(k, t);
    }
    return m;
  };
  const fn: RegionFn = (src) => swapColors(src, mapping());
  const preview = rafThrottle(() => edit.preview(fn));
  const dlg = new Dialog<boolean>('Palette Swap', { icon: 'color', className: 'filter-dialog', dim: false, width: 440 });
  const grid = h('div', { class: 'swap-grid' });
  const render = () => {
    grid.replaceChildren(
      ...originals.map((k) => {
        const from = h('div', { class: 'swap-from', dataset: { tip: toHex(unpackRGB(k)).toUpperCase() } });
        from.style.background = toHex(unpackRGB(k));
        const to = h('button', { class: `swap-to${picked.has(k) ? ' own' : ''}`, type: 'button', dataset: { tip: 'Click to pick the new color', tipSub: 'Right-click: back to the original' } });
        to.style.background = toHex(target(k));
        to.addEventListener('click', async () => {
          const before = picked.get(k);
          const res = await pickColor(target(k), 'New Color', (live) => {
            picked.set(k, live);
            to.style.background = toHex(live);
            preview();
          });
          if (res) picked.set(k, res);
          else if (before) picked.set(k, before);
          else picked.delete(k);
          render();
          preview();
        });
        to.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          picked.delete(k);
          render();
          preview();
        });
        return h('div', { class: 'swap-pair' }, from, h('span', { class: 'swap-arrow' }, '→'), to);
      }),
    );
  };
  const onShift = () => {
    render();
    preview();
  };
  const toSwatches = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Each color becomes the nearest color of the Swatches panel' } }, 'Snap to Swatches');
  toSwatches.addEventListener('click', () => {
    const pal = toRGBs(currentSwatches());
    if (!pal.length) {
      toast('The Swatches panel is empty.');
      return;
    }
    const m = new Matcher(pal);
    for (const k of originals) {
      const t = target(k);
      picked.set(k, pal[m.nearest(t.r, t.g, t.b)]);
    }
    render();
    preview();
  });
  const reset = h('button', { class: 'btn small', type: 'button' }, 'Reset All');
  reset.addEventListener('click', () => {
    picked.clear();
    shift.hue = shift.sat = shift.light = 0;
    hueF.set(0);
    satF.set(0);
    lightF.set(0);
    render();
    preview();
  });
  const hueF = sliderField('Hue', { min: -180, max: 180, value: 0, unit: '°', onInput: (v) => ((shift.hue = v), onShift()) });
  const satF = sliderField('Saturation', { min: -100, max: 100, value: 0, unit: '%', onInput: (v) => ((shift.sat = v), onShift()) });
  const lightF = sliderField('Lightness', { min: -100, max: 100, value: 0, unit: '%', onInput: (v) => ((shift.light = v), onShift()) });
  const countHint = h('div', { class: 'form-hint' });
  const syncHint = () => {
    const where = filtersAllFrames() && edit.spansFrames ? ` on all ${edit.doc.frames.length} frames` : edit.spansFrames ? ' on this frame' : '';
    countHint.textContent = `${originals.length} color${originals.length === 1 ? '' : 's'} in "${edit.layer.name}"${where}${originals.length >= 64 ? ' (the 64 most used)' : ''}. Pick new ones, or shift them all at once.`;
  };
  syncHint();
  dlg.add(
    countHint,
    grid,
    hueF.el,
    satF.el,
    lightF.el,
    h('div', { class: 'opt-group' }, toSwatches, reset),
  );
  const frames = allFramesBox(edit, (all) => {
    originals = listFor(all);
    syncHint();
    render();
    preview();
  });
  if (frames) dlg.footLeft.append(frames);
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  render();
  edit.preview(fn);
  const ok = (await dlg.open()) === true;
  // a preview queued by the last change must not come back after OK or Cancel
  preview.cancel();
  if (!ok || !mapping().size) {
    edit.cancel();
    return;
  }
  commitScoped(edit, 'Palette Swap', 'color', fn);
}
