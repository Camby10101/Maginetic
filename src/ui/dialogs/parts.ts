// File › Export › Export Layers, Tags and Slices: each layer, tag or slice (or each layer of each tag) becomes PNGs of
// its own, one per frame or one sheet per part, named by a pattern such as "{layer}_{tag}_{frame}". Slices with a
// 9-slice centre also get their 9-slice data in a JSON file. Files go into a folder (one ZIP in the browser).
import { zipSync } from 'fflate';
import { app } from '../../app/app';
import { registerExportRunner, rememberAfterExport } from '../../app/reexport';
import { DEFAULT_SETTINGS, saveSettings, settings } from '../../app/settings';
import type { Doc } from '../../core/doc';
import { descendantsOf, isShown } from '../../core/groups';
import { isGroup, isRaster, type Layer } from '../../core/layer';
import { imgCanvas } from '../../core/ops';
import { settingsFrom } from '../../core/repeatexports';
import { sliceAt } from '../../core/slices';
import { exportParts, defaultPattern, nineSliceData, partFileNames, type ExportPart, type NineSliceEntry, type PartSplit } from '../../io/exportparts';
import { encodePNG } from '../../io/formats';
import { contentBox, type Box } from '../../io/sheetpack';
import { drawSheet, layoutSheet, safeName, type SheetPlan } from '../../io/spritesheet';
import { isElectron, platform, stripExt } from '../../platform';
import '../../styles/exports.css';
import { Dialog, row } from '../dialog';
import { fmtBytes, h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, segmented } from '../widgets';
import { repeatOption } from './reexport';

/** An Export Layers, Tags and Slices as it runs (and repeats on save): the dialog's options, with the pattern filled in. */
type PartsJob = typeof settings.parts;

// A sheet of a part is one image, as large as Export Sprite Sheet allows.
const MAX_SIDE = 16384;
const MAX_AREA = 120_000_000;

const SPLITS: { value: PartSplit; label: string; tip: string }[] = [
  { value: 'layers', label: 'Layers', tip: 'Each layer on its own, over all frames.' },
  { value: 'tags', label: 'Tags', tip: 'The picture as it looks, over each tag’s frames.' },
  { value: 'slices', label: 'Slices', tip: 'The picture cut to each slice’s box. Slices with a 9-slice middle also write their 9-slice data (.json).' },
  { value: 'layers-tags', label: 'Layers × tags', tip: 'Each layer over each tag’s frames.' },
  { value: 'groups', label: 'Groups', tip: 'Each layer group with everything in it, over all frames. {group} is the group’s name.' },
];

/**
 * The layers that are parts of their own, top first as the Layers panel shows them: never reference layers, hidden ones
 * (or ones in a hidden group) when asked. {group} is the group a layer is in.
 */
function partLayers(d: Doc, hidden: boolean) {
  return d.layers
    .filter((l) => isRaster(l) && !l.reference && (hidden || isShown(l)))
    .reverse()
    .map((l) => ({ id: l.id, name: l.name, group: l.parent?.name }));
}

/** The layer groups, top first, each a part of everything inside it; hidden ones when asked. */
function partGroups(d: Doc, hidden: boolean) {
  return d.layers
    .filter((l) => isGroup(l) && (hidden || isShown(l)))
    .reverse()
    .map((g) => ({ id: g.id, name: g.name, group: g.name, members: descendantsOf(d.layers, g).filter((l) => !l.reference).map((l) => l.id) }));
}

/** The parts of the document for these options. */
function partsOf(d: Doc, s: PartsJob): ExportPart[] {
  const tags = d.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, group: d.tagGroups.find((g) => g.id === t.group)?.name }));
  return exportParts({ split: s.split, frames: d.frames.length, layers: partLayers(d, s.hidden), tags, slices: d.slices, groups: partGroups(d, s.hidden) });
}

/** Which layers a part draws: its layer (or a layer group's `members`), or all of them for the picture as it looks. */
function partFilter(part: ExportPart): (l: Layer) => boolean {
  const p = part.layer;
  if (!p) return () => true;
  const ids = new Set([p.id, ...(p.members ?? [])]);
  return (l) => ids.has(l.id);
}

/**
 * A part's frame `i` as pixels, at the document's size. With `hidden`, the hidden pixel layers it draws (and hidden groups
 * around them) are shown while it renders (the compositor leaves hidden layers out), and hidden again at once.
 */
function partPixels(d: Doc, part: ExportPart, i: number, hidden: boolean): ImageData {
  const accept = partFilter(part);
  const drawn = (l: Layer) => isRaster(l) && !l.reference && accept(l);
  const shown = hidden ? d.layers.filter((l) => !l.visible && (isGroup(l) ? descendantsOf(d.layers, l).some(drawn) : drawn(l))) : [];
  for (const l of shown) l.visible = true;
  try {
    const c = d.renderFrame(i, accept);
    return c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  } finally {
    for (const l of shown) l.visible = false;
  }
}

/** A box inside the canvas: `b` cut to it, or null when nothing is left. */
function inCanvas(d: Doc, b: Box): Box | null {
  const x = Math.max(0, b.x);
  const y = Math.max(0, b.y);
  const w = Math.min(d.width, b.x + b.w) - x;
  const hh = Math.min(d.height, b.y + b.h) - y;
  return w > 0 && hh > 0 ? { x, y, w, h: hh } : null;
}

/** What one part writes: its PNGs (and 9-slice data), or nothing when trimming finds it empty. */
async function partOutput(d: Doc, s: PartsJob, part: ExportPart, names: { files: { name: string }[]; data: string }): Promise<[string, Uint8Array][] | null> {
  // With Trim, a first look finds the box all the part's frames fit in. Frames are rendered as they are needed, so a
  // long animation of a large picture is never held in memory whole (a sheet needs them all, but it is small enough).
  let trim: Box | null = null;
  if (!part.slice && s.trim) {
    for (const i of part.frames) {
      const b = contentBox(partPixels(d, part, i, s.hidden));
      if (b) trim = trim ? union(trim, b) : b;
    }
    if (!trim) return null;
  }
  // the part of each frame that is exported: the slice's box, the trimmed box or the whole canvas
  const boxes = new Map<number, Box>();
  for (const i of part.frames) {
    const key = part.slice ? sliceAt(part.slice, i) : null;
    const b = key ? inCanvas(d, key) : trim ?? { x: 0, y: 0, w: d.width, h: d.height };
    if (b) boxes.set(i, b);
  }
  const frames = part.frames.filter((i) => boxes.has(i));
  if (!frames.length) return null;
  const k = Math.max(1, Math.round(s.scale));
  const out: [string, Uint8Array][] = [];
  const nine: NineSliceEntry[] = [];
  if (s.output === 'frames') {
    for (const [n, i] of part.frames.entries()) {
      const b = boxes.get(i);
      if (!b) continue;
      const px = partPixels(d, part, i, s.hidden);
      const plan: SheetPlan = { width: b.w * k, height: b.h * k, frames: [{ index: i, x: 0, y: 0, w: b.w * k, h: b.h * k, src: b }] };
      const name = names.files[n].name;
      out.push([name, await encodePNG(imgCanvas(drawSheet(plan, () => px, k)))]);
      const key = part.slice && sliceAt(part.slice, i);
      if (key) nine.push({ image: name, key });
    }
  } else {
    // a sheet of cells big enough for the largest box, each frame's box at its cell's top left
    const fw = Math.max(...frames.map((i) => boxes.get(i)!.w));
    const fh = Math.max(...frames.map((i) => boxes.get(i)!.h));
    const laid = layoutSheet(frames, fw, fh, { layout: s.layout, columns: 0, spacing: 0, border: 0, scale: k });
    const name = names.files[0].name;
    if (laid.width > MAX_SIDE || laid.height > MAX_SIDE || laid.width * laid.height > MAX_AREA) throw new Error(`${name} would be ${laid.width} × ${laid.height} px, too large for one image`);
    const plan: SheetPlan = { ...laid, frames: laid.frames.map((f) => ({ ...f, src: boxes.get(f.index)! })) };
    const pixels = new Map(frames.map((i) => [i, partPixels(d, part, i, s.hidden)]));
    out.push([name, await encodePNG(imgCanvas(drawSheet(plan, (i) => pixels.get(i)!, k)))]);
    for (const f of plan.frames) {
      const key = part.slice && sliceAt(part.slice, f.index);
      if (key) nine.push({ image: name, region: { x: f.x, y: f.y, w: f.src!.w * k, h: f.src!.h * k }, key });
    }
  }
  const data = part.slice && nineSliceData(part.slice.name, nine, k);
  if (data) out.push([names.data, new TextEncoder().encode(JSON.stringify(data, null, 1))]);
  return out;
}

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** The options with the pattern filled in: '' means the split's own. */
const withPattern = (s: PartsJob): PartsJob => ({ ...s, pattern: s.pattern.trim() || defaultPattern(s.split, s.output === 'frames') });

/**
 * Writes an export of layers, tags and slices into the folder `dir` ('' in the browser, which downloads one ZIP).
 * Returns the files written (or the ZIP) and how many parts were left out as empty.
 */
async function writeParts(d: Doc, job: PartsJob, dir: string): Promise<{ files: { name: string; path: string | null; size: number }[]; empty: number }> {
  const s = withPattern(job);
  const parts = partsOf(d, s);
  if (!parts.length) throw new Error(s.split === 'slices' ? 'the document has no slices' : 'there is nothing to export');
  const names = partFileNames(parts, { pattern: s.pattern, docName: stripExt(d.name) || 'sprite', perFrame: s.output === 'frames', start: s.start });
  const files: { name: string; path: string | null; size: number }[] = [];
  const zip: [string, Uint8Array][] = [];
  let empty = 0;
  for (const [n, part] of parts.entries()) {
    const out = await partOutput(d, s, part, names.parts[n]);
    if (!out) {
      empty++;
      continue;
    }
    for (const [name, data] of out) {
      if (dir) files.push({ name, path: await platform.writeInFolder(dir, name, data), size: data.length });
      else zip.push([name, data]);
    }
  }
  if (dir || !zip.length) return { files, empty };
  const bytes = zipSync(Object.fromEntries(zip.map(([n, data]) => [n, [data, { level: 0 }]])));
  const t = await platform.pickSavePath({ name: `${safeName(stripExt(d.name) || 'sprite')}-parts.zip`, filters: [{ name: 'ZIP archive', extensions: ['zip'] }], title: 'Export Layers, Tags and Slices' });
  if (!t) return { files: [], empty };
  await platform.writeTo(t, bytes);
  return { files: [{ name: t.name, path: null, size: bytes.length }], empty };
}

/** File › Export › Export Layers, Tags and Slices. */
export async function exportPartsDialog(d: Doc) {
  app.finishTool();
  const o: PartsJob = { ...settings.parts };
  const hasGroups = d.layers.some(isGroup);
  if (o.split === 'groups' && !hasGroups) o.split = 'layers';
  // a pattern left as the split's own follows the split; one the user typed stays
  if (!o.pattern.trim()) o.pattern = defaultPattern(o.split, o.output === 'frames');
  const own = () => o.pattern === defaultPattern(o.split, o.output === 'frames');
  const dlg = new Dialog<boolean>('Export Layers, Tags and Slices', { icon: 'export-parts', width: 560 });
  const list = h('div', { class: 'parts-names' });
  const info = h('div', { class: 'form-hint anim-info' });
  const warn = h('div', { class: 'form-hint caution' });
  let okBtn: HTMLButtonElement | null = null;
  let count = 0;

  const build = () => {
    const parts = partsOf(d, o);
    const names = partFileNames(parts, { pattern: o.pattern.trim() || defaultPattern(o.split, o.output === 'frames'), docName: stripExt(d.name) || 'sprite', perFrame: o.output === 'frames', start: o.start });
    const rows: { name: string; clash: boolean }[] = [];
    names.parts.forEach((p, n) => {
      rows.push(...p.files);
      if (parts[n].slice?.keys.some((k) => k.center)) rows.push({ name: p.data, clash: false });
    });
    count = rows.length;
    const shown = rows.slice(0, 8);
    list.replaceChildren(
      ...shown.map((r) => h('span', { class: r.clash ? 'clash' : '' }, r.name)),
      ...(rows.length > shown.length ? [h('span', { class: 'more' }, `… and ${rows.length - shown.length} more`)] : []),
    );
    const what = o.split === 'slices' ? 'slice' : o.split === 'tags' ? (d.tags.length ? 'tag' : 'part') : 'part';
    info.textContent = !parts.length
      ? o.split === 'slices'
        ? 'The document has no slices to export. Make them with the Slice tool.'
        : 'There is nothing to export.'
      : `${count} file${count === 1 ? '' : 's'} from ${parts.length} ${what}${parts.length === 1 ? '' : 's'}` +
        (o.split.includes('tags') && !d.tags.length ? ' · the document has no tags, so all its frames go as one' : '') +
        ` · ${isElectron ? 'into a folder you choose (files with the same names are replaced)' : 'downloaded as one ZIP'}`;
    info.classList.toggle('error', !parts.length);
    const notes: string[] = [];
    if (names.clashes) notes.push(`${names.clashes} file name${names.clashes === 1 ? ' clashes' : 's clash'} with another, so ${names.clashes === 1 ? 'it gets' : 'they get'} -2, -3…: add a token such as {layer}, {tag} or {frame} to tell them apart.`);
    if (o.trim && o.split !== 'slices') notes.push('Trim crops each part to the area its frames use, the same for all its frames; empty parts are left out.');
    warn.textContent = notes.join(' ');
    warn.style.display = notes.length ? '' : 'none';
    warn.classList.toggle('caution', !!names.clashes);
    // a layout only means something for sheets
    for (const v of ['horizontal', 'grid'] as const) layoutSeg.disable(v, o.output !== 'sheet');
    trimBox.disable(o.split === 'slices');
    if (okBtn) okBtn.disabled = !parts.length;
  };

  const pattern = h('input', { class: 'input parts-pattern', type: 'text', value: o.pattern, spellcheck: false, dataset: { tip: 'File names', tipSub: 'Tokens: {name} the document, {layer}, {group} (the tag’s tag group), {tag}, {slice} and {frame}, the frame’s number in its part; {frame:000} pads it to three digits. A token with nothing to stand for drops out with the separator before it.' } });
  pattern.addEventListener('input', () => {
    o.pattern = pattern.value;
    build();
  });
  const follow = (change: () => void) => {
    const keep = !own();
    change();
    if (!keep) pattern.value = o.pattern = defaultPattern(o.split, o.output === 'frames');
    build();
  };
  const split = segmented<PartSplit>(hasGroups ? SPLITS : SPLITS.filter((s) => s.value !== 'groups'), o.split, (v) => follow(() => (o.split = v)));
  const output = segmented<'frames' | 'sheet'>(
    [
      { value: 'frames', label: 'PNG per frame', tip: 'Each frame of each part as a PNG of its own.' },
      { value: 'sheet', label: 'Sheet per part', tip: 'Each part’s frames side by side on one PNG.' },
    ],
    o.output,
    (v) => follow(() => (o.output = v)),
  );
  const layoutSeg = segmented<'horizontal' | 'grid'>(
    [
      { value: 'horizontal', label: 'Row', tip: 'The frames in one row' },
      { value: 'grid', label: 'Grid', tip: 'The frames in a grid, as square as it can be' },
    ],
    o.layout,
    (v) => ((o.layout = v), build()),
  );
  const scale = new Dropdown<number>([1, 2, 3, 4, 5, 6, 8, 10].map((k) => ({ value: k, label: `${k}×` })), o.scale, (v) => ((o.scale = v), build()), 80);
  const trimBox = checkbox('Trim', o.trim, (v) => ((o.trim = v), build()), 'Crops each part to the area its frames use (the same area for all of them, so they stay lined up). Slices are cut to their box anyway.');
  const hidden = checkbox('Hidden layers', o.hidden, (v) => ((o.hidden = v), build()), 'Exports hidden layers too. Reference layers are always left out.');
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
    row('Split by', split.el),
    row('Output', output.el, h('span', { class: 'gap' }), layoutSeg.el),
    row('Scale', scale.el, h('span', { class: 'form-hint inline' }, 'hard pixels'), h('span', { class: 'gap' }), trimBox.el, hidden.el),
    row('File names', pattern, h('span', { class: 'unit' }, '.png'), h('span', { class: 'gap' }), h('span', { class: 'opt-label' }, 'Count from'), start.el),
    list,
    info,
    warn,
    again.el,
  );
  dlg.button('Cancel', false);
  okBtn = dlg.button(isElectron ? 'Choose Folder…' : 'Download ZIP', true, { primary: true });
  build();
  if (!(await dlg.open()) || !count) return;
  // the split's own pattern is kept as '', so it follows the split next time
  settings.parts = { ...o, pattern: own() ? '' : o.pattern };
  saveSettings();
  const dir = await platform.pickFolder({ title: 'Export Layers, Tags and Slices to Folder' });
  if (dir === null) return;
  const job = withPattern(o);
  document.body.classList.add('busy');
  try {
    const r = await writeParts(d, job, dir);
    const left = r.empty ? `; ${r.empty} empty part${r.empty === 1 ? '' : 's'} left out` : '';
    if (!dir) {
      if (r.files[0]) toast(`Downloaded ${r.files[0].name} (${fmtBytes(r.files[0].size)})${left}`, 'ok', 5000);
      return;
    }
    toast(`Exported ${r.files.length} file${r.files.length === 1 ? '' : 's'} to ${dir}${left}`, 'ok', 5000);
    await rememberAfterExport(d, { kind: 'parts', path: dir, folder: true, settings: job }, again.value(), { files: [], dirs: [dir] });
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}

// Export Layers, Tags and Slices again on save, into the folder it was remembered with.
registerExportRunner('parts', async (d, e) => {
  const s = settingsFrom(
    e.settings,
    DEFAULT_SETTINGS.parts,
    { scale: [1, 10], start: [0, 1] },
    { split: SPLITS.map((x) => x.value), output: ['frames', 'sheet'], layout: ['horizontal', 'grid'] },
  );
  await writeParts(d, s, e.path);
});
