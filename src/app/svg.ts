// File › Export › Export as SVG…: the current frame's visible picture as crisp pixel squares (io/svgexport.ts), all
// layers as one picture or one group per layer. Reference layers are left out, as in other exports.
import type { Doc } from '../core/doc';
import { isGroup, isRaster, type Layer } from '../core/layer';
import { pixelRects, svgDocument, type SvgLayer } from '../io/svgexport';
import { platform, stripExt } from '../platform';
import { Dialog, row } from '../ui/dialog';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import { checkbox, Dropdown } from '../ui/widgets';
import { app } from './app';

/** The SVG options: how many times larger the picture shows, and whether each layer is a group of its own. */
export interface SvgOptions {
  scale: number;
  perLayer: boolean;
}

/** The dialog's options, kept for the session. */
const last: SvgOptions = { scale: 1, perLayer: false };

/** Frame `i`'s pixels as drawn by the layers `only` accepts (all visible layers when it is missing). */
function framePixels(d: Doc, i: number, only?: (l: Layer) => boolean): Uint8ClampedArray {
  const c = d.renderFrame(i, only);
  return c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
}

/** The SVG of frame `i`: the picture as it looks, or with `perLayer` each visible layer as a group (groups nested). */
export function frameSvg(d: Doc, i: number, o: SvgOptions): string {
  const base = { width: d.width, height: d.height, scale: o.scale };
  if (!o.perLayer) return svgDocument({ ...base, rects: pixelRects(framePixels(d, i), d.width, d.height) });
  const shown = (l: Layer) => l.visible && !l.reference && (isRaster(l) || isGroup(l));
  // Doc.layers is bottom first, as SVG paints
  const tree = (parent: Layer | null): SvgLayer[] =>
    d.layers
      .filter((l) => l.parent === parent && shown(l))
      .map((l) => ({
        name: l.name,
        rects: isRaster(l) ? pixelRects(framePixels(d, i, (x) => x === l), d.width, d.height) : [],
        children: isGroup(l) ? tree(l) : [],
      }));
  return svgDocument({ ...base, layers: tree(null) });
}

/** File › Export › Export as SVG… */
export async function exportSvgDialog(d: Doc) {
  app.finishTool();
  const o: SvgOptions = { ...last };
  const dlg = new Dialog<boolean>('Export as SVG', { icon: 'export', width: 420 });
  const info = h('div', { class: 'form-hint' });
  const update = () => {
    info.textContent = `Frame ${d.frameIndex + 1} as pixel squares, ${d.width * o.scale} × ${d.height * o.scale} px. Pixels of one color side by side become one rectangle.`;
  };
  const scales = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20];
  const scale = new Dropdown<number>(scales.map((k) => ({ value: k, label: `${k}×` })), scales.includes(o.scale) ? o.scale : 1, (v) => ((o.scale = v), update()), 80);
  const groups = checkbox('One group per layer', o.perLayer, (v) => (o.perLayer = v), 'Each visible layer is a group of its own, named after it; layer groups stay groups.');
  dlg.add(row('Scale', scale.el, h('span', { class: 'form-hint inline' }, 'width and height')), row('Layers', groups.el), info);
  dlg.button('Cancel', false);
  dlg.button('Export…', true, { primary: true });
  update();
  if (!(await dlg.open())) return;
  Object.assign(last, o);
  try {
    const bytes = new TextEncoder().encode(frameSvg(d, d.frameIndex, o));
    const name = `${stripExt(d.name) || 'sprite'}.svg`;
    const saved = await platform.saveFile(bytes, { name, filters: [{ name: 'SVG image', extensions: ['svg'] }], dialog: true, title: 'Export as SVG' });
    if (saved) toast(`Exported ${saved.name}`, 'ok');
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  }
}
