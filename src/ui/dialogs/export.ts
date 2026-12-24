// File › Export As: PNG, indexed PNG (pixel art), JPEG, WebP and QOI, with scaling for sprites.
import { app } from '../../app/app';
import { saveSettings, settings } from '../../app/settings';
import { parseHex, toHex } from '../../core/color';
import type { Doc } from '../../core/doc';
import { isSquare, ratioLabel } from '../../core/pixelratio';
import { indexedExport } from '../../core/indexsync';
import type { Dither } from '../../core/palette';
import { encodeExport, EXPORT_EXT, type ExportOptions } from '../../io/formats';
import { isElectron, platform, stripExt } from '../../platform';
import { pickColor } from '../colorpicker';
import { Dialog, row } from '../dialog';
import { fmtBytes, h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, segmented, sliderField } from '../widgets';

type Format = ExportOptions['format'];

const FORMAT_INFO: Record<Format, { label: string; name: string; mime: string }> = {
  png: { label: 'PNG', name: 'PNG image', mime: 'png' },
  png8: { label: 'PNG-8', name: 'PNG image (indexed)', mime: 'png' },
  jpeg: { label: 'JPEG', name: 'JPEG image', mime: 'jpg' },
  webp: { label: 'WebP', name: 'WebP image', mime: 'webp' },
  qoi: { label: 'QOI', name: 'QOI image', mime: 'qoi' },
};

const SCALES = [0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 16];

function defaults(doc: Doc): ExportOptions {
  const fmt = (['png', 'png8', 'jpeg', 'webp', 'qoi'] as Format[]).includes(settings.exportFormat as Format) ? (settings.exportFormat as Format) : 'png';
  return {
    format: fmt,
    quality: settings.exportQuality,
    scale: settings.exportScale,
    smooth: Math.max(doc.width, doc.height) > 512,
    matte: '#ffffff',
    colors: 256,
    dither: 'none',
  };
}

async function writeExport(doc: Doc, o: ExportOptions) {
  const base = stripExt(doc.name);
  const ext = EXPORT_EXT[o.format];
  const suffix = o.scale !== 1 ? `@${o.scale}x` : '';
  const target = await platform.pickSavePath({
    name: `${base}${suffix}.${ext}`,
    filters: [{ name: FORMAT_INFO[o.format].name, extensions: ext === 'jpg' ? ['jpg', 'jpeg'] : [ext] }],
    title: 'Export As',
  });
  if (!target) return false;
  document.body.classList.add('busy');
  try {
    const r = await encodeExport(doc, o);
    await platform.writeTo(target, r.bytes);
    const size = fmtBytes(r.bytes.length);
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} (${size})${r.note ? ` · ${r.note}` : ''}`, 'ok', 4000);
    return true;
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
    return false;
  } finally {
    document.body.classList.remove('busy');
  }
}

/** File › Quick Export as PNG. */
export async function quickExportPNG() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  await writeExport(doc, { ...defaults(doc), format: 'png', scale: 1 });
}

export async function exportDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.finishTool();
  const o = defaults(doc);
  const dlg = new Dialog<boolean>('Export As', { icon: 'export', width: 430 });
  const sizeInfo = h('div', { class: 'form-hint' });
  const specific = h('div', { class: 'export-specific' });
  const info = () => {
    const r = o.ratio ? doc.pixelRatio : { w: 1, h: 1 };
    const w = Math.max(1, Math.round(doc.width * r.w * o.scale));
    const hh = Math.max(1, Math.round(doc.height * r.h * o.scale));
    sizeInfo.textContent = `Output: ${w} × ${hh} px`;
  };
  const renderSpecific = () => {
    const rows: HTMLElement[] = [];
    if (o.format === 'jpeg' || o.format === 'webp') {
      rows.push(sliderField('Quality', { min: 1, max: 100, value: o.quality, unit: '%', onInput: (v) => (o.quality = v) }).el);
    }
    if (o.format === 'jpeg') {
      const b = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: 'JPEG has no transparency: transparent areas get this color' } });
      b.style.background = o.matte;
      b.addEventListener('click', async () => {
        const c = await pickColor(parseHex(o.matte) ?? { r: 255, g: 255, b: 255 }, 'Matte Color');
        if (c) {
          o.matte = toHex(c);
          b.style.background = o.matte;
        }
      });
      rows.push(row('Matte', b));
    }
    if (o.format === 'png8' && indexedExport(doc)) {
      // Indexed Color: the document's palette, exactly
      rows.push(h('div', { class: 'form-hint' }, `Saved with the document's ${doc.palette!.length}-color palette, every color in its place, as it is in Indexed Color.`));
    } else if (o.format === 'png8') {
      const colors = new Dropdown<number>([2, 4, 8, 16, 32, 64, 128, 256].map((n) => ({ value: n, label: n === 256 ? '256 (max)' : String(n) })), o.colors, (v) => (o.colors = v), 110);
      const dither = new Dropdown<Dither>(
        [
          { value: 'none', label: 'None' },
          { value: 'ordered', label: 'Ordered (Bayer)' },
          { value: 'floyd', label: 'Diffusion' },
        ],
        o.dither,
        (v) => (o.dither = v),
        160,
      );
      rows.push(row('Colors', colors.el), row('Dither', dither.el), h('div', { class: 'form-hint' }, 'Small files with a palette. Images with few colors are saved exactly.'));
    }
    if (o.format === 'qoi') rows.push(h('div', { class: 'form-hint' }, 'Lossless, with transparency. Quick to load in games and tools that read QOI.'));
    specific.replaceChildren(...rows);
  };
  const fmt = segmented<Format>((Object.keys(FORMAT_INFO) as Format[]).map((f) => ({ value: f, label: FORMAT_INFO[f].label })), o.format, (v) => {
    o.format = v;
    renderSpecific();
  });
  const scale = new Dropdown<number>(
    SCALES.map((s) => ({ value: s, label: s < 1 ? `${s * 100}%` : `${s}×` })),
    SCALES.includes(o.scale) ? o.scale : 1,
    (v) => {
      o.scale = v;
      if (v > 1 && Math.max(doc.width, doc.height) <= 1024) {
        o.smooth = false;
        resample.set(false);
      }
      info();
    },
    90,
  );
  const resample = segmented<boolean>(
    [
      { value: false, label: 'Hard pixels' },
      { value: true, label: 'Smooth' },
    ],
    o.smooth,
    (v) => (o.smooth = v),
  );
  if (!SCALES.includes(o.scale)) o.scale = 1;
  dlg.add(row('Format', fmt.el), row('Scale', scale.el), row('Resample', resample.el));
  if (!isSquare(doc.pixelRatio)) {
    // off at first: an export keeps the document's own pixels unless asked
    const ratio = checkbox(
      `Apply pixel ratio (${ratioLabel(doc.pixelRatio)})`,
      false,
      (v) => ((o.ratio = v), info()),
      'Stretches each pixel the way the canvas shows it (Image › Pixel Aspect Ratio), as hard pixels, before scaling.',
    );
    dlg.add(row('', ratio.el));
  }
  dlg.add(specific, sizeInfo);
  if (doc.frames.length > 1) {
    dlg.add(h('div', { class: 'form-hint' }, `Saves frame ${doc.frameIndex + 1} of ${doc.frames.length}. For every frame, use Animation › Export Sprite Sheet or Export Animation.`));
  }
  dlg.button('Cancel', false);
  dlg.button('Export…', true, { primary: true });
  renderSpecific();
  info();
  if (!(await dlg.open())) return;
  settings.exportFormat = o.format;
  settings.exportQuality = o.quality;
  settings.exportScale = o.scale;
  saveSettings();
  await writeExport(doc, o);
}
