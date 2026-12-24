// Pixel › Export Bitmap Font: turns a grid of hand-drawn characters into a BMFont (.fnt or XML) and its image, with a
// live sample of the text set in the font.
import { app } from '../../app/app';
import { registerExportRunner, rememberAfterExport } from '../../app/reexport';
import { DEFAULT_SETTINGS, saveSettings, settings } from '../../app/settings';
import { checkerPattern, cloneCanvas } from '../../core/canvas';
import type { Doc } from '../../core/doc';
import { lastPart, settingsFrom } from '../../core/repeatexports';
import { ASCII, bmfontText, bmfontXml, cutGlyphs, layoutText, type FontCut } from '../../io/bmfont';
import { encodePNG } from '../../io/formats';
import { isElectron, platform, stripExt } from '../../platform';
import { Dialog, row } from '../dialog';
import { cssVar, h } from '../dom';
import { toast } from '../feedback';
import { NumberField, segmented } from '../widgets';
import { repeatOption } from './reexport';

const quoteList = (cs: string[]) => cs.map((c) => (c === ' ' ? 'space' : c)).join(' ');

export async function bitmapFontDialog(d: Doc) {
  app.finishTool();
  const o = { ...settings.font };
  // the font sheet starts on the tile grid, which font templates set to the cell size
  if (settings.tileGrid || d.width % o.cellW || d.height % o.cellH) {
    o.cellW = settings.tileW;
    o.cellH = settings.tileH;
  }
  const page = cloneCanvas(d.renderFrame(d.frameIndex)).canvas;
  const pixels = page.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, page.width, page.height);
  const dlg = new Dialog<boolean>('Export Bitmap Font', { icon: 'text', width: 560 });
  const info = h('div', { class: 'form-hint anim-info' });
  const warn = h('div', { class: 'form-hint caution' });
  const sampleCanvas = h('canvas', { class: 'font-sample-canvas' });
  const sampleBox = h('div', { class: 'font-sample' }, sampleCanvas);
  let cut: FontCut | null = null;
  let exportBtn: HTMLButtonElement | null = null;

  const drawSample = () => {
    const dpr = Math.max(1, devicePixelRatio || 1);
    const W = 520;
    const H = 72;
    sampleCanvas.width = Math.round(W * dpr);
    sampleCanvas.height = Math.round(H * dpr);
    sampleCanvas.style.width = `${W}px`;
    sampleCanvas.style.height = `${H}px`;
    const ctx = sampleCanvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, Math.round(6 * dpr), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(0, 0, sampleCanvas.width, sampleCanvas.height);
    if (!cut) return;
    const placed = layoutText(cut.glyphs, o.sample);
    const width = placed.length ? placed[placed.length - 1].x + placed[placed.length - 1].glyph.xadvance : 0;
    // the largest whole-number zoom that fits the line in the box
    const k = Math.max(1, Math.min(Math.floor(((W - 12) * dpr) / Math.max(1, width)), Math.floor(((H - 8) * dpr) / Math.max(1, o.cellH))));
    ctx.imageSmoothingEnabled = false;
    const x0 = Math.round(6 * dpr);
    const y0 = Math.round((sampleCanvas.height - o.cellH * k) / 2);
    for (const p of placed) {
      const g = p.glyph;
      if (!g.width || !g.height) continue;
      ctx.drawImage(page, g.x, g.y, g.width, g.height, x0 + (p.x + g.xoffset) * k, y0 + g.yoffset * k, g.width * k, g.height * k);
    }
  };

  const build = () => {
    cut = cutGlyphs(pixels, o);
    const drawn = cut.glyphs.filter((g) => g.width > 0).length;
    info.textContent = `${drawn} glyph${drawn === 1 ? '' : 's'} from a ${cut.columns} × ${cut.rows} grid of ${o.cellW} × ${o.cellH} cells · line height ${o.cellH} px`;
    const notes: string[] = [];
    if (cut.empty.length) notes.push(`Empty cells, left out: ${quoteList(cut.empty.slice(0, 24))}${cut.empty.length > 24 ? ' …' : ''}`);
    if (cut.missing.length) notes.push(`${cut.missing.length} character${cut.missing.length === 1 ? ' has' : 's have'} no cell (the grid has ${cut.columns * cut.rows}).`);
    warn.textContent = notes.join(' · ');
    warn.style.display = notes.length ? '' : 'none';
    spaceRow.classList.toggle('off', o.mono);
    space.el.disabled = o.mono;
    if (exportBtn) exportBtn.disabled = !drawn;
    drawSample();
  };

  const cw = new NumberField({ min: 1, max: 256, value: o.cellW, width: 52, onChange: (v) => ((o.cellW = v), build()) });
  const chh = new NumberField({ min: 1, max: 256, value: o.cellH, width: 52, onChange: (v) => ((o.cellH = v), build()) });
  const chars = h('textarea', { class: 'input font-chars', rows: 3, spellcheck: false });
  chars.value = o.chars;
  chars.addEventListener('input', () => {
    o.chars = chars.value.replace(/[\r\n\t]/g, '');
    build();
  });
  const ascii = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Printable ASCII, space to ~ (95 characters)' } }, 'ASCII');
  ascii.addEventListener('click', () => {
    o.chars = ASCII;
    chars.value = ASCII;
    build();
  });
  const widths = segmented<boolean>(
    [
      { value: false, label: 'Proportional', tip: 'Each letter as wide as what is drawn in its cell.' },
      { value: true, label: 'Monospace', tip: 'Every letter as wide as its cell.' },
    ],
    o.mono,
    (v) => ((o.mono = v), build()),
  );
  const spacing = new NumberField({ min: -8, max: 32, value: o.spacing, width: 44, onChange: (v) => ((o.spacing = v), build()) });
  const space = new NumberField({ min: 0, max: 64, value: o.spaceWidth, width: 44, onChange: (v) => ((o.spaceWidth = v), build()) });
  const spaceRow = h('span', { class: 'inline-group' }, h('span', { class: 'opt-label' }, 'Space'), space.el, h('span', { class: 'unit' }, 'px'));
  const format = segmented<'text' | 'xml'>(
    [
      { value: 'text', label: 'Text (.fnt)', tip: 'Godot, LÖVE, libGDX, MonoGame, Unity add-ons' },
      { value: 'xml', label: 'XML (.xml)', tip: 'Phaser (this.load.bitmapFont)' },
    ],
    o.format,
    (v) => (o.format = v),
  );
  const sample = h('input', { class: 'input wide', type: 'text', value: o.sample, spellcheck: false });
  const again = repeatOption();
  sample.addEventListener('input', () => {
    o.sample = sample.value;
    drawSample();
  });
  dlg.add(
    row('Cell size', cw.el, h('span', { class: 'unit' }, '×'), chh.el, h('span', { class: 'unit' }, 'px')),
    row('Characters', chars, ascii),
    row('Widths', widths.el, h('span', { class: 'gap' }), h('span', { class: 'opt-label' }, 'Spacing'), spacing.el, h('span', { class: 'unit' }, 'px'), h('span', { class: 'gap' }), spaceRow),
    row('Format', format.el),
    row('Sample', sample),
    sampleBox,
    info,
    warn,
    again.el,
  );
  dlg.button('Cancel', false);
  exportBtn = dlg.button('Export…', true, { primary: true });
  build();
  if (!(await dlg.open())) return;
  const c = cut as FontCut | null;
  if (!c) return;
  settings.font = { ...o };
  saveSettings();
  const base = stripExt(d.name) || 'font';
  const ext = o.format === 'xml' ? 'xml' : 'fnt';
  const target = await platform.pickSavePath({
    name: `${base}.${ext}`,
    filters: [{ name: o.format === 'xml' ? 'BMFont XML' : 'BMFont text', extensions: [ext] }],
    title: 'Export Bitmap Font',
    companions: ['png'],
  });
  if (!target) return;
  const job: FontJob = { ...o, frame: d.frameIndex };
  document.body.classList.add('busy');
  try {
    const files = await writeFont(d, job, target);
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} and ${files[0].name} (${c.glyphs.length} characters)`, 'ok', 5000);
    if (target.path) await rememberAfterExport(d, { kind: 'font', path: target.path, folder: false, settings: job }, again.value(), { files: files.map((f) => f.path).filter((p): p is string => !!p), dirs: [] });
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}

/** An Export Bitmap Font as it repeats on save: the dialog's options and the frame the characters are drawn on. */
type FontJob = typeof settings.font & { frame: number };

/** Writes the font's image and its BMFont file (`target`) from frame `s.frame`. Returns the files, the image first. */
async function writeFont(d: Doc, s: FontJob, target: { path: string | null; name: string }) {
  if (s.frame >= d.frames.length) throw new Error(`its frame ${s.frame + 1} is gone`);
  const page = cloneCanvas(d.renderFrame(s.frame)).canvas;
  const c = cutGlyphs(page.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, page.width, page.height), s);
  if (!c.glyphs.some((g) => g.width > 0)) throw new Error('its cells are empty');
  const png = platform.companion(target, 'png');
  const image = await encodePNG(page);
  await platform.writeTo(png, image);
  const meta = { face: stripExt(target.name) || 'font', image: png.name, imageW: page.width, imageH: page.height, lineHeight: s.cellH, base: s.cellH };
  const text = new TextEncoder().encode(s.format === 'xml' ? bmfontXml(c.glyphs, meta) : bmfontText(c.glyphs, meta));
  await platform.writeTo(target, text);
  return [
    { name: png.name, path: png.path, size: image.length },
    { name: target.name, path: target.path, size: text.length },
  ];
}

// Export Bitmap Font again on save, to the file it was remembered with.
registerExportRunner('font', async (d, e) => {
  const defaults: FontJob = { ...DEFAULT_SETTINGS.font, frame: 0 };
  const s = settingsFrom(e.settings, defaults, { cellW: [1, 256], cellH: [1, 256], spacing: [-8, 32], spaceWidth: [0, 64], frame: [0, 1_000_000] }, { format: ['text', 'xml'] });
  await writeFont(d, s, { path: e.path, name: lastPart(e.path) });
});
