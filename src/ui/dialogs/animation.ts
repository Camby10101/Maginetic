// Animation dialogs: sprite sheet export and import, animated GIF and PNG, tags, frame timing and onion skin.
import { playOrder, selectedFrames } from '../../app/animation';
import { app } from '../../app/app';
import { registerExportRunner, rememberAfterExport } from '../../app/reexport';
import { DEFAULT_SETTINGS, saveSettings, settings } from '../../app/settings';
import { checkerPattern, cloneCanvas, createCanvas } from '../../core/canvas';
import { createDocument, TAG_COLORS, type Doc, type Frame, type Tag, type TagDir } from '../../core/doc';
import { uid } from '../../core/events';
import { applyCel, type Cel } from '../../core/layer';
import { isSquare, ratioLabel, stretchSlices } from '../../core/pixelratio';
import { normalMap } from '../../core/normalmap';
import { imgCanvas } from '../../core/ops';
import type { Img } from '../../core/pixelscale';
import { lastPart, settingsFrom } from '../../core/repeatexports';
import { zipSync } from 'fflate';
import { encodeAPNG } from '../../io/apng';
import { encodeGIF } from '../../io/gif';
import { decodeImage, encodeDocPalettePNG, encodePNG, stretchCanvas } from '../../io/formats';
import { indexedExport } from '../../core/indexsync';
import { godotSpriteFrames } from '../../io/gamedata';
import { splitByGroup, type SheetSplit } from '../../io/sheetgroups';
import {
  drawSheet,
  framesWithPixels,
  godotAnimations,
  godotRegions,
  guessFrameSize,
  layoutSheet,
  packSheet,
  powerOfTwoPlan,
  safeName,
  sequenceNames,
  sheetData,
  sliceSheet,
  type SheetLayout,
  type SheetPlan,
  type SheetTag,
} from '../../io/spritesheet';
import { isElectron, platform, stripExt } from '../../platform';
import { Dialog, row } from '../dialog';
import { cssVar, fmtBytes, h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, NumberField, segmented, sliderField } from '../widgets';
import { repeatOption } from './reexport';
import { groupPicker } from './taggroups';
import { userDataFields } from './userdata';

// ---------- shared ----------

/** Which frames an export takes. */
type FrameChoice = { kind: 'all' } | { kind: 'tag'; id: string } | { kind: 'sel' };

function frameChoices(d: Doc): { value: string; label: string; pick: FrameChoice }[] {
  const out: { value: string; label: string; pick: FrameChoice }[] = [{ value: 'all', label: `All frames (${d.frames.length})`, pick: { kind: 'all' } }];
  for (const t of d.tags) out.push({ value: `tag:${t.id}`, label: `Tag: ${t.name} (${t.to - t.from + 1})`, pick: { kind: 'tag', id: t.id } });
  const sel = selectedFrames(d);
  if (sel.length > 1) out.push({ value: 'sel', label: `Selected frames ${sel[0] + 1}–${sel[sel.length - 1] + 1}`, pick: { kind: 'sel' } });
  return out;
}

function framesFor(d: Doc, c: FrameChoice): { indices: number[]; tag: Tag | null } {
  if (c.kind === 'tag') {
    const t = d.tags.find((x) => x.id === c.id);
    if (t) {
      const indices: number[] = [];
      for (let i = t.from; i <= t.to; i++) indices.push(i);
      return { indices, tag: t };
    }
  }
  if (c.kind === 'sel') return { indices: selectedFrames(d), tag: null };
  return { indices: d.frames.map((_, i) => i), tag: null };
}

/**
 * Which frames an export takes, as an export repeated on save keeps it: a tag by its name (tag ids are new each time a
 * file opens) and selected frames by their numbers.
 */
type FrameRef = { kind: 'all' } | { kind: 'tag'; name: string } | { kind: 'frames'; list: number[] };

function frameRef(d: Doc, c: FrameChoice): FrameRef {
  const t = c.kind === 'tag' ? d.tags.find((x) => x.id === c.id) : null;
  if (t) return { kind: 'tag', name: t.name };
  if (c.kind === 'sel') return { kind: 'frames', list: selectedFrames(d) };
  return { kind: 'all' };
}

/** The frames an export repeated on save takes now. Throws, saying why, when its tag or its frames have gone. */
function framesAgain(d: Doc, raw: unknown): { indices: number[]; tag: Tag | null } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { kind?: unknown; name?: unknown; list?: unknown };
  if (r.kind === 'tag') {
    const t = d.tags.find((x) => x.name === r.name);
    if (!t) throw new Error(`its tag “${String(r.name)}” is gone`);
    return framesFor(d, { kind: 'tag', id: t.id });
  }
  if (r.kind === 'frames') {
    const list = Array.isArray(r.list) ? r.list.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < d.frames.length) : [];
    if (!list.length) throw new Error('its frames are gone');
    return { indices: [...new Set(list)].sort((a, b) => a - b), tag: null };
  }
  return framesFor(d, { kind: 'all' });
}

/** A file an export wrote: its name, its path (none in the browser) and its size. */
interface Written {
  name: string;
  path: string | null;
  size: number;
}

/** The paths of written files, for keeping the approval to write them again. */
const pathsOf = (files: Written[]) => files.map((f) => f.path).filter((p): p is string => !!p);

/** Each frame flattened into its own canvas (doc size). */
function renderFrames(d: Doc, indices: number[]): Map<number, HTMLCanvasElement> {
  const out = new Map<number, HTMLCanvasElement>();
  for (const i of indices) if (!out.has(i)) out.set(i, cloneCanvas(d.renderFrame(i)).canvas);
  return out;
}

/** A canvas preview that fits a box, with a checkerboard behind transparent pixels. */
export function previewBox(maxW: number, maxH: number) {
  const canvas = h('canvas', { class: 'anim-preview-canvas' });
  const box = h('div', { class: 'anim-preview' }, canvas);
  box.style.height = `${maxH}px`;
  const show = (src: HTMLCanvasElement | null, overlay?: (ctx: CanvasRenderingContext2D, k: number) => void) => {
    const dpr = Math.max(1, devicePixelRatio || 1);
    if (!src || !src.width || !src.height) {
      canvas.width = canvas.height = 0;
      return;
    }
    const fit = Math.min(maxW / src.width, maxH / src.height);
    // whole-number zoom for small sprites keeps pixels crisp
    const k = fit >= 1 ? Math.max(1, Math.floor(fit)) : fit;
    const w = Math.max(1, Math.round(src.width * k));
    const hh = Math.max(1, Math.round(src.height * k));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hh * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hh}px`;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, Math.round(6 * dpr), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = k * dpr < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    if (overlay) {
      ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
      overlay(ctx, k * dpr);
    }
  };
  return { el: box, show };
}

/** Cells of a sheet's grid that hold no frame (the ends of short rows, the rest of a grid). */
function emptyCells(plan: SheetPlan, border: number, gap: number): { x: number; y: number; w: number; h: number }[] {
  if (!plan.frames.length) return [];
  const { w, h: fh } = plan.frames[0];
  const cols = Math.round((plan.width - 2 * border + gap) / (w + gap));
  const rows = Math.round((plan.height - 2 * border + gap) / (fh + gap));
  const taken = new Set(plan.frames.map((f) => `${Math.round((f.x - border) / (w + gap))},${Math.round((f.y - border) / (fh + gap))}`));
  const out = [];
  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) if (!taken.has(`${cx},${ry}`)) out.push({ x: border + cx * (w + gap), y: border + ry * (fh + gap), w, h: fh });
  }
  return out;
}

/** The space a power-of-two size adds on the right and at the bottom of a sheet. */
function paddingOf(base: SheetPlan, plan: SheetPlan): { x: number; y: number; w: number; h: number }[] {
  const out = [];
  if (plan.width > base.width) out.push({ x: base.width, y: 0, w: plan.width - base.width, h: plan.height });
  if (plan.height > base.height) out.push({ x: 0, y: base.height, w: base.width, h: plan.height - base.height });
  return out;
}

/** Hatches an empty cell in a preview, so it doesn't pass for a transparent frame. */
function hatch(ctx: CanvasRenderingContext2D, k: number, r: { x: number; y: number; w: number; h: number }) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 2 / k;
  ctx.beginPath();
  for (let t = -r.h; t < r.w; t += 8 / k) {
    ctx.moveTo(r.x + t, r.y + r.h);
    ctx.lineTo(r.x + t + r.h, r.y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Frames shrunk to fit a preview box (or full size when they already fit), made the first time each is shown. */
function previewFrames(d: Doc, maxW: number, maxH: number): (i: number) => HTMLCanvasElement {
  const cache = new Map<number, HTMLCanvasElement>();
  const dpr = Math.max(1, devicePixelRatio || 1);
  const k = Math.min(1, (maxW * dpr) / d.width, (maxH * dpr) / d.height);
  return (i) => {
    let c = cache.get(i);
    if (!c) {
      const w = Math.max(1, Math.round(d.width * k));
      const hh = Math.max(1, Math.round(d.height * k));
      const out = createCanvas(w, hh);
      out.ctx.imageSmoothingEnabled = k < 1;
      out.ctx.imageSmoothingQuality = 'high';
      out.ctx.drawImage(d.renderFrame(i), 0, 0, w, hh);
      c = out.canvas;
      cache.set(i, c);
    }
    return c;
  };
}

const sheetTags = (d: Doc): SheetTag[] =>
  d.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, direction: t.dir, color: t.color, repeat: t.repeat, group: d.tagGroups.find((g) => g.id === t.group)?.name, data: t.data }));

/** A frame's pixels, read from its canvas the first time they're asked for. */
function pixelReader(frames: Map<number, HTMLCanvasElement>): (i: number) => ImageData {
  const cache = new Map<number, ImageData>();
  return (i) => {
    let px = cache.get(i);
    if (!px) {
      const c = frames.get(i)!;
      px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      cache.set(i, px);
    }
    return px;
  };
}

/** Shows a control as on or off: an off one is dimmed and can't be clicked or tabbed to. */
function setLive(el: HTMLElement, on: boolean) {
  if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) el.disabled = !on;
  else {
    el.tabIndex = on ? 0 : -1;
    el.style.pointerEvents = on ? '' : 'none';
    el.setAttribute('aria-disabled', String(!on));
  }
}

// ---------- sprite sheet export ----------

const LAYOUTS: { value: SheetLayout; label: string; tip: string }[] = [
  { value: 'horizontal', label: 'Row', tip: 'All frames in one row' },
  { value: 'vertical', label: 'Column', tip: 'All frames in one column' },
  { value: 'grid', label: 'Grid', tip: 'Rows of a set number of frames' },
  { value: 'tags', label: 'Row per tag', tip: 'Each tag on its own row: walk, idle, jump...' },
  { value: 'packed', label: 'Packed', tip: 'Frames packed close together, trimmed to what is drawn, with repeats stored once. The data file says where each one is.' },
];

const MAX_SIDE = 16384;
/** Sheets of Indexed Color documents are written with the document's palette (unticked: as RGBA), for this session. */
let sheetIndexed = true;
const MAX_AREA = 120_000_000;

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** What trimming and merging saved on a packed sheet, in words; '' when they saved nothing. */
function packSavings(plan: SheetPlan, frameArea: number): string {
  const stored = plan.frames.filter((f) => f.sameAs === undefined);
  const merged = plan.frames.length - stored.length;
  const trimmed = pct(stored.length * frameArea - stored.reduce((s, f) => s + f.w * f.h, 0), stored.length * frameArea);
  const parts: string[] = [];
  if (trimmed > 0) parts.push(`trimming saved ${trimmed}% of the pixels`);
  if (merged) parts.push(`merging stored ${merged} repeated frame${merged === 1 ? '' : 's'} once`);
  const text = parts.join(' and ');
  return text && `${text[0].toUpperCase()}${text.slice(1)}.`;
}

/** A sprite sheet export as it repeats on save: the dialog's options, its frames and the base name of sheets split by tag group. */
type SheetJob = typeof settings.sheet & {
  frames: FrameRef;
  base: string;
  /** Indexed Color: the sheet is an 8-bit PNG with the document's palette, every color in its place. */
  indexed?: boolean;
  /** Apply pixel ratio: each frame stretched as the canvas shows it (Image › Pixel Aspect Ratio). */
  stretch?: boolean;
  /** A grid filled down each column first (the command line's --sheet-type columns). */
  byColumns?: boolean;
};

const NO_PLAN: SheetPlan = { width: 0, height: 0, frames: [] };

/** The sheet of frames `indices` with tags `tags`, as laid out (`base`) and padded to power-of-two sides when asked (`plan`). */
function sheetPlan(
  d: Doc,
  indices: number[],
  o: typeof settings.sheet & { byColumns?: boolean },
  pixels: (i: number) => ImageData,
  tags: SheetTag[],
  fw = d.width,
  fh = d.height,
): { base: SheetPlan; plan: SheetPlan } {
  const lay = { layout: o.layout, columns: o.columns, spacing: o.spacing, border: o.border, scale: o.scale, byColumns: o.byColumns };
  const base = o.layout === 'packed' ? packSheet(indices, pixels, { ...lay, trim: o.trim, merge: o.merge, extrude: o.extrude, pow2: o.pow2 }) : layoutSheet(indices, fw, fh, lay, tags);
  return { base, plan: o.pow2 ? powerOfTwoPlan(base) : base };
}

/** True when a sheet can be one image. */
const sheetFits = (plan: SheetPlan) => plan.width > 0 && plan.width <= MAX_SIDE && plan.height <= MAX_SIDE && plan.width * plan.height <= MAX_AREA;

/** Draws a planned sheet from the rendered frames. */
function sheetCanvas(plan: SheetPlan, frames: Map<number, HTMLCanvasElement>, pixels: (i: number) => ImageData, o: { layout: SheetLayout; scale: number }): HTMLCanvasElement {
  // a packed sheet is drawn from the pixels, so edges can be extruded
  if (o.layout === 'packed') return imgCanvas(drawSheet(plan, pixels, o.scale));
  const c = createCanvas(plan.width, plan.height);
  c.ctx.imageSmoothingEnabled = false;
  for (const f of plan.frames) c.ctx.drawImage(frames.get(f.index)!, f.x, f.y, f.w, f.h);
  return c.canvas;
}

/** Animation › Export Sprite Sheet: lays the frames out on one image, with a JSON file for game engines. */
export async function spriteSheetDialog(d: Doc, preset?: FrameChoice) {
  app.finishTool();
  const o = { ...settings.sheet };
  const choices = frameChoices(d);
  let choice: FrameChoice = preset ?? { kind: 'all' };
  const valueOf = (c: FrameChoice) => (c.kind === 'tag' ? `tag:${c.id}` : c.kind);
  if (!choices.some((c) => c.value === valueOf(choice))) choice = { kind: 'all' };

  const dlg = new Dialog<boolean>('Export Sprite Sheet', { icon: 'sheet', width: 560 });
  const plainFrames = renderFrames(d, d.frames.map((_, i) => i));
  // Apply pixel ratio: each frame stretched as the canvas shows it (not kept between exports)
  let stretch = false;
  let frames = plainFrames;
  // the packed layout trims and compares the frames' pixels
  let pixels = pixelReader(frames);
  /** A frame's size on the sheet before scaling: stretched by the pixel ratio when asked. */
  const frameW = () => d.width * (stretch ? d.pixelRatio.w : 1);
  const frameH = () => d.height * (stretch ? d.pixelRatio.h : 1);
  const preview = previewBox(520, 200);
  const info = h('div', { class: 'form-hint anim-info' });
  // a second line: which tag each row holds ("Row per tag"), or what packing saved
  const rowsInfo = h('div', { class: 'form-hint' });
  let sheet: HTMLCanvasElement | null = null;
  let plan: SheetPlan = { width: 0, height: 0, frames: [] };
  let ok = true;
  let exportBtn: HTMLButtonElement | null = null;
  // split by tag group: a sheet per group, named after the document and the group
  const docBase = stripExt(d.name) || 'sprite';
  const splitting = () => o.splitGroups && d.tagGroups.length > 0;
  let parts: SheetSplit[] | null = null;

  const build = () => {
    const chosen = framesFor(d, choice).indices;
    const indices = o.ignoreEmpty ? framesWithPixels(chosen, pixels) : chosen;
    const packed = o.layout === 'packed';
    const lay = { layout: o.layout, columns: o.columns, spacing: o.spacing, border: o.border, scale: o.scale };
    // split, every group's sheet must fit, and the first one is shown
    parts = splitting() ? splitByGroup(indices, sheetTags(d), d.tagGroups.map((g) => g.name), docBase) : null;
    const plans = (parts ?? [{ group: '', name: docBase, indices, tags: sheetTags(d) }]).map((p) => sheetPlan(d, p.indices, o, pixels, p.tags, frameW(), frameH()));
    const base = plans[0]?.base ?? NO_PLAN;
    plan = plans[0]?.plan ?? NO_PLAN;
    ok = plans.length > 0 && plans.every((p) => sheetFits(p.plan));
    const worst = plans.find((p) => !sheetFits(p.plan))?.plan ?? plan;
    if (ok && packed) {
      sheet = sheetCanvas(plan, frames, pixels, o);
      preview.show(sheet, (ctx, k) => {
        for (const r of paddingOf(base, plan)) hatch(ctx, k, r);
        ctx.strokeStyle = 'rgba(255, 178, 63, 0.9)';
        ctx.lineWidth = 1 / k;
        for (const f of plan.frames) if (f.sameAs === undefined) ctx.strokeRect(f.x + 0.5 / k, f.y + 0.5 / k, f.w - 1 / k, f.h - 1 / k);
      });
    } else if (ok) {
      sheet = sheetCanvas(plan, frames, pixels, o);
      preview.show(sheet, (ctx, k) => {
        for (const r of [...emptyCells(base, o.border, o.spacing), ...paddingOf(base, plan)]) hatch(ctx, k, r);
        // frame outlines, so the cuts are easy to see
        ctx.strokeStyle = 'rgba(255, 178, 63, 0.9)';
        ctx.lineWidth = 1 / k;
        for (const f of plan.frames) ctx.strokeRect(f.x + 0.5 / k, f.y + 0.5 / k, f.w - 1 / k, f.h - 1 / k);
      });
    } else {
      sheet = null;
      preview.show(null);
    }
    const files = (o.data === 'none' ? 'PNG' : o.data === 'godot' ? 'PNG + Godot .tres' : 'PNG + JSON') + (o.normals ? ' + normal map' : '');
    const fw = frameW() * o.scale;
    const fh = frameH() * o.scale;
    let size = `${plan.width} × ${plan.height} px`;
    if (plan.width !== base.width || plan.height !== base.height) size += ` (padded from ${base.width} × ${base.height})`;
    if (packed) {
      // against the near-square grid of whole frames that the sheet would otherwise be
      const whole = layoutSheet(indices, frameW(), frameH(), { ...lay, layout: 'grid', columns: 0 });
      const grid = o.pow2 ? powerOfTwoPlan(whole) : whole;
      const saved = pct(grid.width * grid.height - plan.width * plan.height, grid.width * grid.height);
      size += saved > 0 ? `, ${saved}% smaller than a grid` : saved < 0 ? `, ${-saved}% larger than a grid` : '';
    }
    const left = chosen.length - indices.length;
    const skipped = left ? ` (${left} empty left out)` : '';
    const sheets = parts && `${parts.length} sheet${parts.length === 1 ? '' : 's'}, one per tag group${parts.some((p) => !p.group) ? ' and one for the frames in no group' : ''}`;
    info.textContent = ok
      ? sheets
        ? `${sheets} · ${files} each${skipped}`
        : `${size} · ${plan.frames.length} frame${plan.frames.length === 1 ? '' : 's'} of ${fw} × ${fh}${skipped} · ${files}`
      : !indices.length && left
        ? 'Every frame here is empty, so Ignore empty frames leaves nothing to export.'
        : `The sheet would be ${worst.width} × ${worst.height} px, too large for one image (up to ${MAX_SIDE} px a side). Try ${packed ? 'a smaller scale' : 'a grid layout or a smaller scale'}.`;
    info.classList.toggle('error', !ok);
    if (exportBtn) exportBtn.disabled = !ok;
    // shown either way (dimmed when they don't apply), so the dialog keeps its size
    setLive(columns.el, o.layout === 'grid');
    columnsRow.classList.toggle('off', o.layout !== 'grid');
    for (const el of [trim.el, merge.el, extrude.el]) setLive(el, packed);
    packRow.classList.toggle('off', !packed);
    let note = '';
    let caution = false;
    if (parts && ok) {
      note = `Shown: ${parts[0].name}.png, ${size}. Sheets, into a folder you choose: ${parts.map((p) => `${p.name}.png`).join(', ')}`;
    } else if (o.layout === 'tags' && plan.tagSlots) {
      const names: string[] = [];
      const tags = sheetTags(d);
      plan.tagSlots.forEach((s, i) => s && names.push(tags[i].name));
      const last = Math.max(-1, ...plan.tagSlots.map((s) => s?.to ?? -1));
      if (plan.frames.length - 1 > last) names.push('frames in no tag');
      if (names.length) note = `Rows, top to bottom: ${names.join(', ')}`;
    } else if (packed && ok) {
      caution = o.data === 'none';
      note = caution ? 'A packed sheet needs its data file: without one, a game can’t tell where the frames are.' : packSavings(plan, fw * fh);
    }
    rowsInfo.textContent = note;
    rowsInfo.classList.toggle('caution', caution);
    rowsInfo.style.display = note ? '' : 'none';
  };

  const which = new Dropdown<string>(choices.map((c) => ({ value: c.value, label: c.label })), valueOf(choice), (v) => {
    choice = choices.find((c) => c.value === v)!.pick;
    build();
  }, 260);
  const ignoreEmpty = checkbox('Ignore empty frames', o.ignoreEmpty, (v) => ((o.ignoreEmpty = v), build()), 'Leaves out frames with nothing visible on them. The data file numbers only the frames on the sheet, and tags keep the frames that are left.');
  const pow2 = checkbox('Power-of-two size', o.pow2, (v) => ((o.pow2 = v), build()), 'Makes the sheet’s width and height powers of two (64, 128, 256…), as some engines and older graphics cards need. The extra space is left empty.');
  const split = checkbox('Split by tag group', o.splitGroups, (v) => ((o.splitGroups = v), build()), 'A sheet, with its own data file, for each tag group, named after it (hero-down.png…), and one more for the frames in no group. They go into a folder you choose.');
  const again = repeatOption();
  const layout = segmented<SheetLayout>(LAYOUTS.map((l) => ({ value: l.value, label: l.label, tip: l.tip })), o.layout, (v) => {
    o.layout = v;
    build();
  });
  const columns = new NumberField({ min: 0, max: 999, value: o.columns, width: 52, onChange: (v) => ((o.columns = v), build()) });
  const columnsRow = row('Columns', columns.el, h('span', { class: 'form-hint inline' }, '0 = as square as possible'));
  const trim = checkbox('Trim', o.trim, (v) => ((o.trim = v), build()), 'Crops each frame to its drawn pixels. The data file keeps where each one sits, so it stays in place in the game.');
  const merge = checkbox('Merge duplicates', o.merge, (v) => ((o.merge = v), build()), 'Identical frames share one place on the sheet.');
  const extrude = new NumberField({ min: 0, max: 16, value: o.extrude, width: 44, onChange: (v) => ((o.extrude = v), build()) });
  const packRow = row(
    'Packing',
    trim.el,
    merge.el,
    h('span', { class: 'gap' }),
    h('span', { class: 'opt-label', dataset: { tip: 'Extrude', tipSub: 'Repeats each frame’s edge pixels outward, so a game that smooths or scales the sheet doesn’t pick up colors from the next frame.' } }, 'Extrude'),
    extrude.el,
    h('span', { class: 'unit' }, 'px'),
  );
  const scale = new Dropdown<number>([1, 2, 3, 4, 5, 6, 8, 10].map((s) => ({ value: s, label: `${s}×` })), o.scale, (v) => ((o.scale = v), build()), 80);
  const spacing = new NumberField({ min: 0, max: 64, value: o.spacing, width: 44, onChange: (v) => ((o.spacing = v), build()) });
  const border = new NumberField({ min: 0, max: 64, value: o.border, width: 44, onChange: (v) => ((o.border = v), build()) });
  const data = new Dropdown<'none' | 'hash' | 'array' | 'godot'>(
    [
      { value: 'hash', label: 'JSON (hash)' },
      { value: 'array', label: 'JSON (array)' },
      { value: 'godot', label: 'Godot SpriteFrames (.tres)' },
      { value: 'none', label: 'None (image only)', sep: true },
    ],
    o.data,
    (v) => ((o.data = v), build()),
    214,
  );
  dlg.add(
    row('Frames', which.el, ignoreEmpty.el),
    row('Layout', layout.el),
    columnsRow,
    packRow,
    row('Scale', scale.el, h('span', { class: 'form-hint inline' }, 'hard pixels'), h('span', { class: 'gap' }), pow2.el),
    // off at first: an export keeps the document's own pixels unless asked
    isSquare(d.pixelRatio)
      ? null
      : row(
          '',
          checkbox(
            `Apply pixel ratio (${ratioLabel(d.pixelRatio)})`,
            false,
            (v) => {
              stretch = v;
              frames = v ? new Map([...plainFrames].map(([i, c]) => [i, stretchCanvas(c, d.pixelRatio)])) : plainFrames;
              pixels = pixelReader(frames);
              build();
            },
            'Stretches each frame the way the canvas shows it (Image › Pixel Aspect Ratio), as hard pixels. The data file gives the stretched sizes.',
          ).el,
        ),
    row('Spacing', spacing.el, h('span', { class: 'unit' }, 'px'), h('span', { class: 'gap' }), h('span', { class: 'opt-label' }, 'Border'), border.el, h('span', { class: 'unit' }, 'px')),
    row(
      'Data file',
      data.el,
      h(
        'span',
        {
          class: 'form-hint inline',
          dataset: {
            tip: 'For game engines',
            tipSub: 'JSON: frame positions, durations, tags and slices in the Aseprite format, which Phaser, Unity, LÖVE and GameMaker importers read. Godot: a SpriteFrames resource with one animation per tag, ready for AnimatedSprite2D.',
          },
        },
        'for game engines',
      ),
    ),
    row(
      '',
      checkbox('Normal map sheet for 2D lights (_n.png)', o.normals, (v) => ((o.normals = v), build()), 'A second sheet with the same layout, holding each frame’s normal map (bevelled from its edges), for lit sprites in Godot, Unity and others.').el,
    ),
    // Indexed Color: the sheet can keep the document's palette exactly
    d.colorMode === 'indexed' && d.palette?.length
      ? row('', checkbox(`Indexed PNG with the document’s palette (${d.palette.length} colors)`, sheetIndexed, (v) => (sheetIndexed = v), 'Writes the sheet as an 8-bit palette PNG whose palette is the document’s, every color in its place, for engines and shaders that swap palettes.').el)
      : null,
    d.tagGroups.length ? row('Tag groups', split.el) : null,
    again.el,
    preview.el,
    info,
    rowsInfo,
  );
  dlg.button('Cancel', false);
  exportBtn = dlg.button('Export…', true, { primary: true });
  build();
  if (!(await dlg.open()) || !ok || !sheet) return;
  settings.sheet = { ...o };
  saveSettings();
  const job: SheetJob = { ...o, frames: frameRef(d, choice), base: docBase, indexed: sheetIndexed && d.colorMode === 'indexed' && !!d.palette?.length, stretch };
  const { indices: chosen, tag } = framesFor(d, choice);
  if (splitting()) {
    const dir = await platform.pickFolder({ title: 'Export Sprite Sheets to Folder' });
    if (dir === null) return;
    await exporting(async () => {
      const files = await writeSpriteSheet(d, job, chosen, { dir });
      const sheets = files.filter((f) => /\.png$/i.test(f.name) && !/_n\.png$/i.test(f.name));
      if (!dir) toast(`Downloaded ${files[0]?.name ?? 'nothing'} (${fmtBytes(files[0]?.size ?? 0)})`, 'ok', 4500);
      else toast(`Exported ${sheets.length} sheet${sheets.length === 1 ? '' : 's'} to ${dir}: ${sheets.map((f) => f.name).join(', ')}${files.length > sheets.length ? ', each with its other files' : ''}`, 'ok', 6000);
      if (dir) await rememberAfterExport(d, { kind: 'sheet', path: dir, folder: true, settings: job }, again.value(), { files: [], dirs: [dir] });
    });
    return;
  }
  const suffix = tag ? `-${tag.name.replace(/[^\w-]+/g, '_')}` : '';
  const target = await platform.pickSavePath({
    name: `${docBase}${suffix}.png`,
    filters: [{ name: 'PNG image', extensions: ['png'] }],
    title: 'Export Sprite Sheet',
    companions: [...(o.data === 'none' ? [] : [o.data === 'godot' ? 'tres' : 'json']), ...(o.normals ? ['_n.png'] : [])],
  });
  if (!target) return;
  await exporting(async () => {
    const files = await writeSpriteSheet(d, job, chosen, { file: target });
    const note = files
      .slice(1)
      .map((f) => ` and ${f.name}`)
      .join('');
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} (${fmtBytes(files[0].size)})${note}`, 'ok', 4500);
    if (target.path) await rememberAfterExport(d, { kind: 'sheet', path: target.path, folder: false, settings: job }, again.value(), { files: pathsOf(files), dirs: [] });
  });
}

/** Runs an export dialog's writing with the busy cursor, and says so when it fails. */
async function exporting(fn: () => Promise<void>) {
  document.body.classList.add('busy');
  try {
    await fn();
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}

/**
 * Writes a sprite sheet of frames `chosen`, as Export Sprite Sheet does and again on save: one sheet with its normal map
 * and data file next to the picked `file`, or split by tag group, each group's sheet and files into the folder `dir`
 * ('' in the browser, which downloads them as one ZIP). Returns the files written, each sheet before its other files.
 */
async function writeSpriteSheet(
  d: Doc,
  s: SheetJob,
  chosen: number[],
  to: { file: { path: string | null; name: string }; data?: { path: string | null; name: string } } | { dir: string },
): Promise<Written[]> {
  // Apply pixel ratio: the frames stretched as the canvas shows them, with the data file giving the stretched sizes
  const stretch = !!s.stretch && !isSquare(d.pixelRatio);
  const plain = renderFrames(d, chosen);
  const frames = stretch ? new Map([...plain].map(([i, c]) => [i, stretchCanvas(c, d.pixelRatio)])) : plain;
  const pixels = pixelReader(frames);
  const fw = d.width * (stretch ? d.pixelRatio.w : 1);
  const fh = d.height * (stretch ? d.pixelRatio.h : 1);
  const slices = stretch ? stretchSlices(d.slices, d.pixelRatio) : d.slices;
  const indices = s.ignoreEmpty ? framesWithPixels(chosen, pixels) : chosen;
  if (!indices.length) throw new Error('every frame in it is empty');
  const tags = sheetTags(d);
  const parts = 'dir' in to ? splitByGroup(indices, tags, d.tagGroups.map((g) => g.name), s.base) : [{ group: '', name: stripExt(to.file.name), indices, tags }];
  const durations = d.frames.map((f) => f.duration);
  const appVersion = s.data === 'hash' || s.data === 'array' ? (await platform.appInfo()).version : '';
  const text = (t: string) => new TextEncoder().encode(t);
  const out: { target: { path: string | null; name: string }; data: Uint8Array }[] = [];
  for (const p of parts) {
    // the picked file and the files beside it, or split, files named after the group
    const image = 'file' in to ? to.file : { path: null, name: `${p.name}.png` };
    const beside = (ext: string) => platform.companion(image, ext);
    const { plan } = sheetPlan(d, p.indices, s, pixels, p.tags, fw, fh);
    if (!sheetFits(plan)) throw new Error(`${image.name} would be ${plan.width} × ${plan.height} px, too large for one image`);
    const sheet = sheetCanvas(plan, frames, pixels, s);
    out.push({ target: image, data: (s.indexed && encodeDocPalettePNG(d, sheet)) || (await encodePNG(sheet)) });
    if (s.normals) out.push({ target: beside('_n.png'), data: await encodePNG(normalSheet(plan, pixels, s.scale)) });
    if (s.data === 'godot') {
      const tres = godotSpriteFrames({ image: image.name, regions: godotRegions(plan, fw, fh, s.scale), animations: godotAnimations(plan, p.tags, durations) });
      out.push({ target: beside('tres'), data: text(tres) });
    } else if (s.data !== 'none') {
      const json = sheetData(plan, { image: image.name, format: s.data, frameW: fw, frameH: fh, scale: s.scale, durations, tags: p.tags, appVersion, slices });
      out.push({ target: ('file' in to && to.data) || beside('json'), data: text(JSON.stringify(json, null, 1)) });
    }
  }
  if ('file' in to) {
    for (const f of out) await platform.writeTo(f.target, f.data);
    return out.map((f) => ({ name: f.target.name, path: f.target.path, size: f.data.length }));
  }
  if (to.dir) {
    const done: Written[] = [];
    for (const f of out) done.push({ name: f.target.name, path: await platform.writeInFolder(to.dir, f.target.name, f.data), size: f.data.length });
    return done;
  }
  // the browser has no folders: one ZIP
  const zip = zipSync(Object.fromEntries(out.map((f) => [f.target.name, [f.data, { level: 0 }]])));
  const t = await platform.pickSavePath({ name: `${safeName(s.base)}-sheets.zip`, filters: [{ name: 'ZIP archive', extensions: ['zip'] }], title: 'Export Sprite Sheets' });
  if (!t) return [];
  await platform.writeTo(t, zip);
  return [{ name: t.name, path: null, size: zip.length }];
}

const SHEET_LIMITS = { columns: [0, 999], spacing: [0, 64], border: [0, 64], scale: [1, 10], extrude: [0, 16] } as const;

// Export Sprite Sheet again on save, with the settings it was remembered with.
registerExportRunner('sheet', async (d, e) => {
  const defaults: SheetJob = { ...DEFAULT_SETTINGS.sheet, frames: { kind: 'all' }, base: stripExt(d.name) || 'sprite', indexed: false, stretch: false };
  const s = settingsFrom(e.settings, defaults, SHEET_LIMITS, { layout: LAYOUTS.map((l) => l.value), data: ['none', 'hash', 'array', 'godot'] });
  const { indices } = framesAgain(d, e.settings.frames);
  await writeSpriteSheet(d, s, indices, e.folder ? { dir: e.path } : { file: { path: e.path, name: lastPart(e.path) } });
});

/**
 * The sheet's normal map: each frame's normals worked out at its own size, then placed like the frame (trimmed,
 * scaled and extruded the same way on a packed sheet).
 */
function normalSheet(plan: SheetPlan, pixels: (i: number) => ImageData, scale: number): HTMLCanvasElement {
  const done = new Map<number, Img>();
  const normals = (i: number) => {
    let n = done.get(i);
    if (!n) {
      n = normalMap(pixels(i));
      done.set(i, n);
    }
    return n;
  };
  return imgCanvas(drawSheet(plan, normals, scale));
}

// ---------- PNG sequence ----------

/** Animation › Export Frames as PNGs: one image per frame, into a folder (a ZIP in the browser). */
export async function pngSequenceDialog(d: Doc) {
  app.finishTool();
  const o = { ...settings.seq };
  const choices = frameChoices(d);
  let choice: FrameChoice = { kind: 'all' };
  const base = stripExt(d.name) || 'sprite';
  const dlg = new Dialog<boolean>('Export Frames as PNGs', { icon: 'film', width: 480 });
  const list = h('div', { class: 'seq-names' });
  const info = h('div', { class: 'form-hint anim-info' });
  let names: string[] = [];
  let indices: number[] = [];
  const build = () => {
    indices = framesFor(d, choice).indices;
    names = sequenceNames(d, indices, base, o.names, o.start);
    const shown = names.length > 5 ? [...names.slice(0, 3), '…', names[names.length - 1]] : names;
    list.replaceChildren(...shown.map((n) => h('span', {}, n)));
    info.textContent = `${names.length} PNG${names.length === 1 ? '' : 's'} of ${d.width * o.scale} × ${d.height * o.scale} px, ${isElectron ? 'written into a folder you choose (files with the same names are replaced)' : 'downloaded as one ZIP'}.`;
  };
  const which = new Dropdown<string>(choices.map((c) => ({ value: c.value, label: c.label })), 'all', (v) => {
    choice = choices.find((c) => c.value === v)!.pick;
    build();
  }, 260);
  const scale = new Dropdown<number>([1, 2, 3, 4, 5, 6, 8, 10].map((k) => ({ value: k, label: `${k}×` })), o.scale, (v) => ((o.scale = v), build()), 80);
  const naming = segmented<'tag' | 'number'>(
    [
      { value: 'tag', label: 'By tag', tip: 'walk_00, walk_01… Each tag counts from the start; frames in no tag keep their frame number.' },
      { value: 'number', label: 'Numbered', tip: 'sprite_00, sprite_01… through every exported frame.' },
    ],
    o.names,
    (v) => ((o.names = v), build()),
  );
  const start = segmented<number>(
    [
      { value: 0, label: '0' },
      { value: 1, label: '1' },
    ],
    o.start === 1 ? 1 : 0,
    (v) => ((o.start = v), build()),
  );
  const again = repeatOption();
  dlg.add(
    row('Frames', which.el),
    row('Scale', scale.el, h('span', { class: 'form-hint inline' }, 'hard pixels')),
    row('File names', naming.el, h('span', { class: 'gap' }), h('span', { class: 'opt-label' }, 'Count from'), start.el),
    again.el,
    list,
    info,
  );
  dlg.button('Cancel', false);
  dlg.button(isElectron ? 'Choose Folder…' : 'Download ZIP', true, { primary: true });
  build();
  if (!(await dlg.open()) || !names.length) return;
  settings.seq = { ...o };
  saveSettings();
  const dir = await platform.pickFolder({ title: 'Export Frames to Folder' });
  if (dir === null) return;
  const job: FramesJob = { ...o, frames: frameRef(d, choice), base };
  await exporting(async () => {
    const files = await writeFrames(d, job, indices, dir);
    if (!dir) {
      if (files[0]) toast(`Downloaded ${files[0].name}: ${indices.length} PNG${indices.length === 1 ? '' : 's'} (${fmtBytes(files[0].size)})`, 'ok', 5000);
      return;
    }
    toast(`Exported ${files.length} PNG${files.length === 1 ? '' : 's'} to ${dir}`, 'ok', 5000);
    await rememberAfterExport(d, { kind: 'frames', path: dir, folder: true, settings: job }, again.value(), { files: [], dirs: [dir] });
  });
}

/** A Frames as PNGs export as it repeats on save: the dialog's options, its frames and the base name of the files. */
type FramesJob = typeof settings.seq & { frames: FrameRef; base: string };

/** Writes frames `indices` as one PNG each into the folder `dir` ('' in the browser, which downloads one ZIP). */
async function writeFrames(d: Doc, s: FramesJob, indices: number[], dir: string): Promise<Written[]> {
  const names = sequenceNames(d, indices, s.base, s.names, s.start);
  const files: [string, Uint8Array][] = [];
  for (let k = 0; k < indices.length; k++) {
    // the render is shared: copy it before the next one
    const c = createCanvas(d.width * s.scale, d.height * s.scale);
    c.ctx.imageSmoothingEnabled = false;
    c.ctx.drawImage(d.renderFrame(indices[k]), 0, 0, c.canvas.width, c.canvas.height);
    files.push([names[k], await encodePNG(c.canvas)]);
  }
  if (dir) {
    const done: Written[] = [];
    for (const [n, data] of files) done.push({ name: n, path: await platform.writeInFolder(dir, n, data), size: data.length });
    return done;
  }
  const zip = zipSync(Object.fromEntries(files.map(([n, data]) => [n, [data, { level: 0 }]])));
  const t = await platform.pickSavePath({ name: `${safeName(s.base)}-frames.zip`, filters: [{ name: 'ZIP archive', extensions: ['zip'] }], title: 'Export Frames' });
  if (!t) return [];
  await platform.writeTo(t, zip);
  return [{ name: t.name, path: null, size: zip.length }];
}

// Export Frames as PNGs again on save, into the folder it was remembered with.
registerExportRunner('frames', async (d, e) => {
  const defaults: FramesJob = { ...DEFAULT_SETTINGS.seq, frames: { kind: 'all' }, base: stripExt(d.name) || 'sprite' };
  const s = settingsFrom(e.settings, defaults, { scale: [1, 10], start: [0, 1] }, { names: ['tag', 'number'] });
  const { indices } = framesAgain(d, e.settings.frames);
  await writeFrames(d, s, indices, e.path);
});

// ---------- animated GIF and PNG ----------

const ANIM_FORMATS: { value: 'gif' | 'apng'; label: string; tip: string }[] = [
  { value: 'gif', label: 'GIF', tip: 'Plays almost everywhere. Up to 256 colors, and pixels are either see-through or not.' },
  { value: 'apng', label: 'Animated PNG', tip: 'Every color and every level of transparency. Web browsers play it.' },
];

const FORMAT_HINTS = {
  gif: 'GIF keeps up to 256 colors and on/off transparency. Frame times round to hundredths of a second.',
  apng: 'Animated PNG keeps every color and full transparency, with exact frame times. Web browsers play it; some apps show only the first frame.',
};

/** Animation › Export Animation: the frames as an animated GIF or animated PNG, with a preview. */
export async function gifDialog(d: Doc) {
  app.finishTool();
  const o = { ...settings.gif };
  if (o.format !== 'apng') o.format = 'gif';
  const choices = frameChoices(d);
  let choice: FrameChoice = { kind: 'all' };
  // Apply pixel ratio: each pixel stretched as the canvas shows it (not kept between exports)
  let stretch = false;
  const rw = () => (stretch ? d.pixelRatio.w : 1);
  const rh = () => (stretch ? d.pixelRatio.h : 1);
  const dlg = new Dialog<boolean>('Export Animation', { icon: 'gif', width: 420 });
  const info = h('div', { class: 'form-hint' });
  const hint = h('div', { class: 'form-hint' });
  // a preview that plays the way the file will
  const preview = previewBox(380, 150);
  const frameAt = previewFrames(d, 380, 150);
  let shown: number[] = [];
  let step = 0;
  let timer = 0;
  const tick = () => {
    window.clearTimeout(timer);
    if (!shown.length) return preview.show(null);
    const i = shown[step];
    preview.show(frameAt(i));
    if (shown.length < 2) return;
    step = (step + 1) % shown.length;
    // played once, the last frame stays a moment before the preview starts over
    timer = window.setTimeout(tick, d.frames[i].duration + (!o.loop && step === 0 ? 1200 : 0));
  };
  const update = () => {
    const { indices, tag } = framesFor(d, choice);
    shown = playOrder(indices, tag?.dir ?? 'forward');
    const ms = shown.reduce((s, i) => s + d.frames[i].duration, 0);
    // a ping-pong tag plays its middle frames twice, so the file has more frames than the tag
    const how = shown.length !== indices.length ? ` (${indices.length} played ping-pong)` : tag?.dir === 'reverse' ? ' (reversed)' : '';
    info.textContent = `${d.width * o.scale * rw()} × ${d.height * o.scale * rh()} px · ${shown.length} frames${how} · ${(ms / 1000).toFixed(2)} s${o.loop ? ', looping' : ''}`;
    hint.textContent = FORMAT_HINTS[o.format];
    step = 0;
    tick();
  };
  const format = segmented<'gif' | 'apng'>(ANIM_FORMATS, o.format, (v) => ((o.format = v), update()));
  const which = new Dropdown<string>(choices.map((c) => ({ value: c.value, label: c.label })), 'all', (v) => {
    choice = choices.find((c) => c.value === v)!.pick;
    update();
  }, 240);
  const scale = new Dropdown<number>([1, 2, 3, 4, 5, 6, 8, 10].map((s) => ({ value: s, label: `${s}×` })), o.scale, (v) => ((o.scale = v), update()), 80);
  const loop = segmented<boolean>(
    [
      { value: true, label: 'Forever' },
      { value: false, label: 'Play once' },
    ],
    o.loop,
    (v) => ((o.loop = v), update()),
  );
  const again = repeatOption();
  dlg.add(
    row('Format', format.el),
    row('Frames', which.el),
    row('Scale', scale.el, h('span', { class: 'form-hint inline' }, 'hard pixels')),
    row('Loop', loop.el),
  );
  if (!isSquare(d.pixelRatio)) {
    // off at first: an export keeps the document's own pixels unless asked
    const ratio = checkbox(
      `Apply pixel ratio (${ratioLabel(d.pixelRatio)})`,
      false,
      (v) => ((stretch = v), update()),
      'Stretches each pixel the way the canvas shows it (Image › Pixel Aspect Ratio), as hard pixels.',
    );
    dlg.add(row('', ratio.el));
  }
  dlg.add(again.el, preview.el, info, hint);
  dlg.button('Cancel', false);
  dlg.button('Export…', true, { primary: true });
  update();
  const go = await dlg.open();
  window.clearTimeout(timer);
  shown = [];
  if (!go) return;
  settings.gif = { ...o };
  saveSettings();
  const { indices, tag } = framesFor(d, choice);
  const base = stripExt(d.name) || 'animation';
  const apng = o.format === 'apng';
  const target = await platform.pickSavePath({
    name: `${base}${tag ? `-${tag.name.replace(/[^\w-]+/g, '_')}` : ''}.${apng ? 'png' : 'gif'}`,
    filters: [apng ? { name: 'Animated PNG', extensions: ['png'] } : { name: 'GIF image', extensions: ['gif'] }],
    title: apng ? 'Export Animated PNG' : 'Export Animated GIF',
  });
  if (!target) return;
  const job: AnimJob = { ...o, frames: frameRef(d, choice), stretch };
  await exporting(async () => {
    const files = await writeAnimation(d, job, indices, tag, target);
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} (${fmtBytes(files[0].size)})`, 'ok', 4500);
    if (target.path) await rememberAfterExport(d, { kind: 'animation', path: target.path, folder: false, settings: job }, again.value(), { files: pathsOf(files), dirs: [] });
  });
}

/** An Export Animation as it repeats on save: the dialog's options and its frames. */
type AnimJob = typeof settings.gif & {
  frames: FrameRef;
  /** Apply pixel ratio: each pixel stretched as the canvas shows it (Image › Pixel Aspect Ratio). */
  stretch?: boolean;
};

/** Writes frames `indices` (played as `tag` plays them) as an animated GIF or PNG to `target`. */
async function writeAnimation(d: Doc, s: AnimJob, indices: number[], tag: Tag | null, target: { path: string | null; name: string }): Promise<Written[]> {
  const order = playOrder(indices, tag?.dir ?? 'forward');
  const stretch = !!s.stretch && !isSquare(d.pixelRatio);
  const w = d.width * s.scale * (stretch ? d.pixelRatio.w : 1);
  const hh = d.height * s.scale * (stretch ? d.pixelRatio.h : 1);
  const rendered = renderFrames(d, order);
  const c = createCanvas(w, hh, true);
  c.ctx.imageSmoothingEnabled = false;
  const pixels = order.map((i) => {
    c.ctx.clearRect(0, 0, w, hh);
    c.ctx.drawImage(rendered.get(i)!, 0, 0, w, hh);
    return { data: c.ctx.getImageData(0, 0, w, hh).data, delay: d.frames[i].duration };
  });
  const bytes =
    s.format === 'apng'
      ? encodeAPNG(pixels.map((f) => ({ rgba: f.data, delay: f.delay })), w, hh, { loop: s.loop ? 0 : 1 })
      : encodeGIF(pixels, w, hh, { loop: s.loop ? 0 : -1, palette: indexedExport(d) });
  await platform.writeTo(target, bytes);
  return [{ name: target.name, path: target.path, size: bytes.length }];
}

// Export Animation again on save, to the file it was remembered with.
registerExportRunner('animation', async (d, e) => {
  const defaults: AnimJob = { ...DEFAULT_SETTINGS.gif, frames: { kind: 'all' }, stretch: false };
  const s = settingsFrom(e.settings, defaults, { scale: [1, 10] }, { format: ['gif', 'apng'] });
  const { indices, tag } = framesAgain(d, e.settings.frames);
  await writeAnimation(d, s, indices, tag, { path: e.path, name: lastPart(e.path) });
});

// ---------- command-line batch mode ----------

/**
 * Command-line batch mode (app/batch.ts): a sprite sheet of frames `indices` written to `file`, and its data (JSON in
 * Aseprite's hash format) to `data` when given. Returns the paths written.
 */
export async function batchSpriteSheet(d: Doc, o: { layout: SheetLayout; byColumns: boolean; scale: number; ignoreEmpty: boolean; indices: number[]; file: string; data: string | null }): Promise<string[]> {
  const s: SheetJob = { ...DEFAULT_SETTINGS.sheet, layout: o.layout, byColumns: o.byColumns, scale: o.scale, ignoreEmpty: o.ignoreEmpty, data: o.data ? 'hash' : 'none', frames: { kind: 'all' }, base: stripExt(d.name) || 'sprite', indexed: false };
  const data = o.data ? { path: o.data, name: lastPart(o.data) } : undefined;
  return pathsOf(await writeSpriteSheet(d, s, o.indices, { file: { path: o.file, name: lastPart(o.file) }, data }));
}

/** Command-line batch mode: frames `indices` (played as `tag` plays them) as an animated GIF or PNG written to `file`. */
export async function batchAnimation(d: Doc, o: { format: 'gif' | 'apng'; scale: number; indices: number[]; tag: Tag | null; file: string }): Promise<string[]> {
  const s: AnimJob = { ...DEFAULT_SETTINGS.gif, format: o.format, scale: o.scale, loop: true, frames: { kind: 'all' } };
  return pathsOf(await writeAnimation(d, s, o.indices, o.tag, { path: o.file, name: lastPart(o.file) }));
}

// ---------- sprite sheet import ----------

/** Animation › Import Sprite Sheet: cuts a sheet into frames of a new document. */
export async function importSheetDialog() {
  const files = await platform.openFiles({ multi: false, title: 'Import Sprite Sheet', filters: [{ name: 'Images', extensions: ['png', 'gif', 'bmp', 'webp', 'jpg', 'jpeg', 'qoi'] }] });
  const f = files[0];
  if (!f) return;
  let img: HTMLCanvasElement;
  try {
    img = await decodeImage(f.data);
  } catch {
    toast(`Could not read "${f.name}" as an image.`, 'error');
    return;
  }
  const guess = guessFrameSize(img.width, img.height);
  const o = { w: guess.w, h: guess.h, ox: 0, oy: 0, sx: 0, sy: 0, ms: 100, skipEmpty: true };
  const dlg = new Dialog<boolean>('Import Sprite Sheet', { icon: 'sheet', width: 540 });
  const preview = previewBox(500, 220);
  const info = h('div', { class: 'form-hint anim-info' });
  let rects: { x: number; y: number; w: number; h: number }[] = [];
  let okBtn: HTMLButtonElement | null = null;
  const update = () => {
    rects = sliceSheet(img.width, img.height, { frameW: o.w, frameH: o.h, offsetX: o.ox, offsetY: o.oy, spacingX: o.sx, spacingY: o.sy });
    preview.show(img, (ctx, k) => {
      ctx.strokeStyle = 'rgba(255, 178, 63, 0.95)';
      ctx.lineWidth = 1 / k;
      for (const r of rects) ctx.strokeRect(r.x + 0.5 / k, r.y + 0.5 / k, r.w - 1 / k, r.h - 1 / k);
    });
    const ok = rects.length > 0 && rects.length <= 2000;
    info.textContent = ok ? `${img.width} × ${img.height} px sheet · ${rects.length} frames of ${o.w} × ${o.h}` : rects.length ? 'More than 2000 frames: check the frame size.' : 'No whole frames fit: check the frame size and offset.';
    info.classList.toggle('error', !ok);
    if (okBtn) okBtn.disabled = !ok;
  };
  const num = (key: 'w' | 'h' | 'ox' | 'oy' | 'sx' | 'sy' | 'ms', min: number, max: number) =>
    new NumberField({ min, max, value: o[key], width: 52, onChange: (v) => ((o[key] = v), update()) }).el;
  dlg.add(
    h('div', { class: 'form-hint' }, `${f.name}`),
    row('Frame size', num('w', 1, img.width), h('span', { class: 'unit' }, '×'), num('h', 1, img.height), h('span', { class: 'unit' }, 'px')),
    row('Offset', num('ox', 0, img.width - 1), h('span', { class: 'unit' }, ','), num('oy', 0, img.height - 1), h('span', { class: 'unit' }, 'px')),
    row('Spacing', num('sx', 0, img.width), h('span', { class: 'unit' }, ','), num('sy', 0, img.height), h('span', { class: 'unit' }, 'px')),
    row('Duration', num('ms', 10, 65000), h('span', { class: 'unit' }, 'ms per frame')),
    row('', checkbox('Skip empty frames', o.skipEmpty, (v) => (o.skipEmpty = v)).el),
    preview.el,
    info,
  );
  dlg.button('Cancel', false);
  okBtn = dlg.button('Import', true, { primary: true });
  update();
  if (!(await dlg.open()) || !rects.length) return;

  const cels: Cel[] = [];
  for (const r of rects) {
    const c = createCanvas(r.w, r.h);
    c.ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    if (o.skipEmpty) {
      const px = c.ctx.getImageData(0, 0, r.w, r.h).data;
      let any = false;
      for (let i = 3; i < px.length; i += 4) {
        if (px[i]) {
          any = true;
          break;
        }
      }
      if (!any) continue;
    }
    cels.push({ canvas: c.canvas, x: 0, y: 0, mask: null, kind: 'raster', text: null });
  }
  if (!cels.length) {
    toast('Every frame was empty.', 'info');
    return;
  }
  const doc = createDocument(stripExt(f.name), o.w, o.h, 'transparent');
  const frames: Frame[] = cels.map(() => ({ id: uid('F'), duration: o.ms }));
  doc.initFrames(frames, 0, []);
  const layer = doc.activeRaster!;
  layer.name = 'Sprite';
  frames.forEach((fr, i) => layer.cels.set(fr.id, cels[i]));
  applyCel(layer, cels[0]);
  doc.history.clear('Import Sprite Sheet');
  doc.compositor.invalidate(null);
  app.addDoc(doc);
  toast(`Imported ${cels.length} frames`, 'ok');
}

// ---------- tags ----------

const DIRS: { value: TagDir; label: string }[] = [
  { value: 'forward', label: 'Forward' },
  { value: 'reverse', label: 'Reverse' },
  { value: 'pingpong', label: 'Ping-pong' },
];

/** Repeat counts offered for a tag (0 loops forever). */
const REPEATS = [0, 1, 2, 3, 4, 5, 6, 8, 10];

/** How a tag's repeat count reads: Loop, Once, 2 times… */
export const repeatLabel = (n: number) => (n > 0 ? (n === 1 ? 'Once' : `${n} times`) : 'Loop');

/** Tag properties; with no tag, makes a new one over `range`. */
export async function tagDialog(d: Doc, tag: Tag | null, range?: [number, number]) {
  const n = d.frames.length;
  const o = {
    name: tag?.name ?? '',
    from: (tag?.from ?? range?.[0] ?? d.frameIndex) + 1,
    to: (tag?.to ?? range?.[1] ?? d.frameIndex) + 1,
    color: tag?.color ?? TAG_COLORS.find((c) => !d.tags.some((t) => t.color === c)) ?? TAG_COLORS[0],
    dir: tag?.dir ?? ('forward' as TagDir),
    repeat: Math.max(0, Math.round(tag?.repeat ?? 0)),
  };
  const dlg = new Dialog<'ok' | 'delete'>(tag ? 'Tag Properties' : 'New Tag', { icon: 'tag', width: 400 });
  const name = h('input', { class: 'input', type: 'text', value: o.name, placeholder: 'walk, idle, jump…', spellcheck: false, maxLength: 64 });
  name.style.width = '200px';
  const from = new NumberField({ min: 1, max: n, value: o.from, width: 52, onChange: (v) => (o.from = v) });
  const to = new NumberField({ min: 1, max: n, value: o.to, width: 52, onChange: (v) => (o.to = v) });
  const chips = h('div', { class: 'tag-colors' });
  const renderChips = () =>
    chips.replaceChildren(
      ...TAG_COLORS.map((c) => {
        const b = h('button', { class: `tag-chip${c === o.color ? ' on' : ''}`, type: 'button', tabIndex: -1 });
        b.style.background = c;
        b.addEventListener('click', () => {
          o.color = c;
          renderChips();
        });
        return b;
      }),
    );
  renderChips();
  const dir = segmented<TagDir>(DIRS, o.dir, (v) => (o.dir = v));
  // a count from an opened file that isn't in the list is offered too
  const counts = REPEATS.includes(o.repeat) ? REPEATS : [...REPEATS, o.repeat].sort((p, q) => p - q);
  const repeat = new Dropdown<number>(counts.map((c) => ({ value: c, label: repeatLabel(c) })), o.repeat, (v) => (o.repeat = v), 96);
  repeat.el.dataset.tip = 'How many times the tag plays';
  repeat.el.dataset.tipSub = 'Then it stops on its last frame. Sprite sheet data keeps it for game engines. With ping-pong, each way counts as one.';
  const group = groupPicker(d, tag);
  const ud = userDataFields(tag?.data);
  dlg.add(
    row('Name', name),
    row('Frames', from.el, h('span', { class: 'unit' }, 'to'), to.el, h('span', { class: 'form-hint inline' }, `of ${n}`)),
    row('Color', chips),
    row('Plays', dir.el),
    row('Repeat', repeat.el),
    row('Group', group.el),
    ...ud.els,
  );
  if (tag) dlg.button('Delete Tag', 'delete', { left: true, danger: true });
  dlg.button('Cancel', null);
  dlg.button('OK', 'ok', { primary: true });
  const r = await dlg.open();
  if (!r) return;
  if (r === 'delete' && tag) {
    d.removeTag(tag.id);
    return;
  }
  const a = Math.min(o.from, o.to) - 1;
  const b = Math.max(o.from, o.to) - 1;
  const nm = name.value.trim();
  const times = o.repeat > 0 ? o.repeat : undefined;
  // the group, and a new one made for it, go in the same undo step as the rest
  const g = group.value(nm || tag?.name || '');
  const data = ud.value();
  if (tag) d.updateTag(tag.id, { name: nm || tag.name, from: a, to: b, color: o.color, dir: o.dir, repeat: times, group: g.group, data }, 'Tag Properties', g.newGroup);
  else d.addTag(a, b, nm || undefined, { color: o.color, dir: o.dir, repeat: times, group: g.group, ...(data ? { data } : {}) }, g.newGroup);
}

// ---------- frame duration ----------

export async function frameDurationDialog(d: Doc, indices: number[]) {
  if (!indices.length) return;
  const first = d.frames[indices[0]].duration;
  let ms = first;
  const dlg = new Dialog<boolean>('Frame Duration', { icon: 'film', width: 400 });
  const fps = h('span', { class: 'form-hint inline' });
  const showFps = () => (fps.textContent = `= ${(1000 / ms).toFixed(ms >= 100 ? 1 : 2).replace(/\.?0+$/, '')} fps`);
  const field = new NumberField({ min: 10, max: 65000, value: ms, width: 64, onInput: (v) => ((ms = v), showFps()) });
  const presets = h(
    'div',
    { class: 'opt-group' },
    [[1000 / 24, '24 fps'], [1000 / 12, '12 fps'], [100, '10 fps'], [1000 / 8, '8 fps']].map(([v, label]) => {
      const b = h('button', { class: 'btn small', type: 'button', tabIndex: -1 }, label as string);
      b.addEventListener('click', () => {
        field.apply(Math.round(v as number), true);
        // back to the field, so Enter still means OK
        field.el.focus();
      });
      return b;
    }),
  );
  const which = indices.length > 1 ? `frames ${indices[0] + 1}–${indices[indices.length - 1] + 1}` : `frame ${indices[0] + 1}`;
  dlg.add(row('Duration', field.el, h('span', { class: 'unit' }, 'ms'), fps), row('', presets), h('div', { class: 'form-hint' }, `Applies to ${which}.`));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  showFps();
  if (!(await dlg.open())) return;
  d.setFrameDuration(indices, ms);
}

// ---------- onion skin ----------

export async function onionDialog() {
  const before = { ...settings.onion };
  const o = settings.onion;
  const redraw = () => {
    saveSettings();
    app.events.emit('settings', undefined);
    app.view?.requestMain();
  };
  const dlg = new Dialog<boolean>('Onion Skin', { icon: 'onion', width: 360 });
  dlg.add(
    row('', checkbox('Show onion skin', o.on, (v) => ((o.on = v), redraw())).el),
    sliderField('Frames before', { min: 0, max: 5, value: o.before, onInput: (v) => ((o.before = v), redraw()) }).el,
    sliderField('Frames after', { min: 0, max: 5, value: o.after, onInput: (v) => ((o.after = v), redraw()) }).el,
    sliderField('Opacity', { min: 5, max: 90, value: Math.round(o.opacity * 100), unit: '%', onInput: (v) => ((o.opacity = v / 100), redraw()) }).el,
    row('', checkbox('Tint: red before, blue after', o.tint, (v) => ((o.tint = v), redraw())).el),
    row('', checkbox('Loop through the current tag', o.loopTag, (v) => ((o.loopTag = v), redraw())).el),
    row('', checkbox('In front of this frame', o.front, (v) => ((o.front = v), redraw())).el),
    h(
      'div',
      { class: 'form-hint' },
      'Neighbouring frames show faintly behind what you draw on this one, or over it when In front is on. Looping keeps them to the tag this frame is in, wrapping round its ends, so the first frame of a cycle shows its last. Layers set to "Same on All Frames" are left out.',
    ),
  );
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) {
    Object.assign(settings.onion, before);
    redraw();
  }
}
