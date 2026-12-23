// Tileset panel: the active tilemap layer's tiles, each with its number and how many cells use it.
// Click a tile to stamp it with the Tile Stamp tool; Auto and Manual set how edits change the tiles.
import '../../styles/tileset.css';
import type { App } from '../../app/app';
import { isEnabled, runCommand } from '../../app/commands';
import type { RasterLayer } from '../../core/layer';
import { tileUses, type TileMode, type Tilemap } from '../../core/tilemap';
import { activeTilemap, tileCanvas, type TileStampTool } from '../../tools/tiles';
import { panelVisible, type PanelContent } from '../dock';
import { h } from '../dom';
import { icon } from '../icons';
import { button, segmented, toggleButton } from '../widgets';

const AUTO_TIP = 'Edits make new tiles, or reuse matching ones (mirrored ones too). Tiles no longer used drop out.';
const MANUAL_TIP = 'An edit to a cell changes its tile everywhere it is used, even outside the selection.';

/** The small badge a tilemap layer gets in the Layers panel. */
export function tilemapBadge(l: RasterLayer): SVGSVGElement {
  const b = icon('tile');
  b.dataset.tip = 'Tilemap layer';
  if (l.tilemap) b.dataset.tipSub = `Tiles of ${l.tilemap.tileW} × ${l.tilemap.tileH} px`;
  return b;
}

export class TilesetPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private queued = false;
  private flipX: ReturnType<typeof toggleButton>;
  private flipY: ReturnType<typeof toggleButton>;
  /** Tile previews, by the tile's pixels (tiles never change in place). */
  private previews = new WeakMap<Uint8ClampedArray, HTMLCanvasElement>();

  constructor(private app: App) {
    this.flipX = toggleButton('flip-h', false, (v) => this.flip('x', v), 'Flip the tile horizontally before stamping it', 'Space+X');
    this.flipY = toggleButton('flip-v', false, (v) => this.flip('y', v), 'Flip the tile vertically before stamping it', 'Space+Y');
    this.tools = [this.flipX.el, this.flipY.el];
    this.el = h('div', { class: 'tileset-panel panel-pad' });
    const q = () => this.queue();
    app.events.on('doc', q);
    app.events.on('options', q);
    app.onDoc('layers', q);
    app.onDoc('active', q);
    app.onDoc('history', q);
  }

  shown() {
    this.render();
  }

  private get stamp(): TileStampTool {
    return this.app.tools.get('tile-stamp') as TileStampTool;
  }

  private flip(axis: 'x' | 'y', v: boolean) {
    const t = this.stamp;
    if ((axis === 'x' ? t.opts.flipX : t.opts.flipY) !== v) t.flip(axis);
  }

  private queue() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  private preview(tm: Tilemap, n: number): HTMLCanvasElement {
    const px = tm.tiles[n - 1];
    let c = this.previews.get(px);
    if (!c || c.width !== tm.tileW || c.height !== tm.tileH) {
      c = tileCanvas(tm, n);
      this.previews.set(px, c);
    }
    return c;
  }

  render() {
    if (!panelVisible('tileset')) return;
    const t = this.stamp;
    this.flipX.set(t.opts.flipX);
    this.flipY.set(t.opts.flipY);
    const doc = this.app.doc;
    if (!doc) {
      this.el.replaceChildren(h('div', { class: 'panel-empty' }, 'No document open'));
      return;
    }
    const l = activeTilemap(doc);
    const tm = l?.tilemap;
    if (!l || !tm) {
      this.el.replaceChildren(
        h('div', { class: 'ts-note' }, 'The active layer is not a tilemap layer. Its tiles would show here.'),
        h(
          'div',
          { class: 'ts-actions' },
          button('New Tilemap Layer…', () => void runCommand('layer.newTilemap'), { small: true, icon: 'tile' }),
          isEnabled('layer.toTilemap') ? button('Convert to Tilemap', () => void runCommand('layer.toTilemap'), { small: true, tip: 'Makes the active layer a tilemap layer, its tiles worked out from its pixels' }) : null,
        ),
      );
      return;
    }
    const mode = segmented<TileMode>(
      [
        { value: 'auto', label: 'Auto', tip: AUTO_TIP },
        { value: 'manual', label: 'Manual', tip: MANUAL_TIP },
      ],
      tm.mode,
      (v) => void runCommand(v === 'auto' ? 'layer.tileMode.auto' : 'layer.tileMode.manual'),
    );
    const n = tm.tiles.length;
    const info = h('div', { class: 'ts-info' }, `${tm.tileW} × ${tm.tileH} px · ${n} tile${n === 1 ? '' : 's'}`);
    const uses = tileUses(tm);
    const cells: HTMLElement[] = [this.cell(tm, 0, 0, t)];
    for (let k = 1; k <= n; k++) cells.push(this.cell(tm, k, uses[k], t));
    const parts: HTMLElement[] = [h('div', { class: 'ts-head' }, mode.el, info), h('div', { class: 'ts-grid' }, ...cells)];
    if (!n) parts.push(h('div', { class: 'ts-note' }, 'No tiles yet. Draw on the layer: each cell you fill becomes a tile, and cells that match share one.'));
    else if (tm.mode === 'manual') parts.push(h('div', { class: 'ts-note' }, `Manual: ${MANUAL_TIP.charAt(0).toLowerCase()}${MANUAL_TIP.slice(1)}`));
    this.el.replaceChildren(...parts);
  }

  private cell(tm: Tilemap, n: number, used: number, t: TileStampTool): HTMLElement {
    const sub = n ? `${used ? `Used ${used === 1 ? 'once' : `${used} times`}` : 'Not used'} · Click to stamp it` : 'Stamping it clears cells';
    const cls = ['ts-tile', 'checker'];
    if (t.tile === n) cls.push('on');
    if (n && !used) cls.push('unused');
    const b = h(
      'button',
      { class: cls.join(' '), type: 'button', tabIndex: -1, 'aria-label': n ? `Tile ${n}` : 'Empty tile', dataset: { tip: n ? `Tile ${n}` : 'Empty tile', tipSub: sub, tile: String(n) } },
      n ? this.preview(tm, n) : null,
      h('span', { class: 'ts-num' }, String(n)),
      n ? h('span', { class: 'ts-uses' }, `×${used}`) : null,
    );
    b.addEventListener('click', () => {
      this.stamp.pick(n);
      this.app.setTool('tile-stamp');
    });
    return b;
  }
}
