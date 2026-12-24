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
import { button, iconButton, segmented, toggleButton } from '../widgets';

const AUTO_TIP = 'Edits make new tiles, or reuse matching ones (mirrored ones too). Tiles no longer used drop out.';
const MANUAL_TIP = 'An edit to a cell changes its tile everywhere it is used, even outside the selection.';
/** A tile button's side and the space between buttons, in CSS px (.ts-tile and .ts-grid in tileset.css). */
const TILE = 34;
const GAP = 3;

/**
 * The rows of a grid of `count` tile buttons that are in sight in a grid `width` × `height` CSS px (inside
 * its padding) scrolled `top` px down, and two more rows each way: rows `first` up to `last`, of `cols`
 * tiles. `above` and `below` are the space the rows out of sight take.
 */
export function tileWindow(count: number, width: number, height: number, top: number) {
  const row = TILE + GAP;
  // as many columns as fit (repeat(auto-fill) in tileset.css)
  const cols = Math.max(1, Math.floor((width + GAP) / row));
  const rows = Math.ceil(count / cols);
  const first = Math.min(rows, Math.max(0, Math.floor(top / row) - 2));
  const last = Math.max(first, Math.min(rows, Math.ceil((top + height) / row) + 2));
  return { cols, rows, first, last, above: first ? first * row - GAP : 0, below: last < rows ? (rows - last) * row - GAP : 0 };
}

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
  // The tiles' view is kept from one render to the next, and only the tiles in sight have buttons: a
  // tileset can have thousands of tiles, and building them all afresh after every edit took a second
  // (and a new grid lost its scroll position).
  private head = h('div', { class: 'ts-head' });
  private grid = h('div', { class: 'ts-grid' });
  private note = h('div', { class: 'ts-note' });
  /** Space for the rows of tiles above and below the ones in sight. */
  private above = h('div', { class: 'ts-space' });
  private below = h('div', { class: 'ts-space' });
  /** What the grid shows: the layer, its tiles, how many cells use each, and the picked tile. */
  private layer: RasterLayer | null = null;
  private tm: Tilemap | null = null;
  private uses: number[] = [];
  private picked = 0;
  private gridQueued = false;
  /** Tile buttons, by the tile's pixels (tiles never change in place). */
  private buttons = new WeakMap<Uint8ClampedArray, HTMLButtonElement>();
  private empty: HTMLButtonElement;
  /** What each button shows now (number, uses, picked), to leave unchanged ones alone. */
  private showing = new WeakMap<HTMLButtonElement, string>();

  constructor(private app: App) {
    this.flipX = toggleButton('flip-h', false, (v) => this.flip('x', v), 'Flip the tile horizontally before stamping it', 'Space+X');
    this.flipY = toggleButton('flip-v', false, (v) => this.flip('y', v), 'Flip the tile vertically before stamping it', 'Space+Y');
    this.tools = [this.flipX.el, this.flipY.el];
    this.el = h('div', { class: 'tileset-panel panel-pad' });
    this.empty = this.tileButton(null, 0);
    const q = () => this.queue();
    app.events.on('doc', q);
    // the Tile Stamp's options (its tile and flips) show here; other tools' (a brush size) do not
    app.events.on('options', (id) => {
      if (id === 'tile-stamp') q();
    });
    app.onDoc('layers', q);
    app.onDoc('active', q);
    app.onDoc('history', q);
    this.grid.addEventListener('scroll', () => this.queueGrid(), { passive: true });
    new ResizeObserver(() => this.queueGrid()).observe(this.grid);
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

  /** Brings other tiles into the grid after a scroll or a resize. */
  private queueGrid() {
    if (this.gridQueued) return;
    this.gridQueued = true;
    requestAnimationFrame(() => {
      this.gridQueued = false;
      if (this.grid.isConnected) this.fillGrid();
    });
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
    this.head.replaceChildren(mode.el, info);
    // a terrain's name, and the tool that paints it
    if (tm.terrain) {
      info.textContent += ` · terrain "${tm.terrain.name}"`;
      // (a narrow panel cuts the line short)
      info.dataset.tip = info.textContent;
      this.head.append(iconButton('terrain', `Paint the terrain "${tm.terrain.name}" with the Terrain Brush`, () => this.app.setTool('terrain')));
    }
    // another layer's tiles start at the top
    if (l !== this.layer || this.grid.parentNode !== this.el) {
      this.layer = l;
      this.el.replaceChildren(this.head, this.grid);
      this.grid.scrollTop = 0;
    }
    const note = !n
      ? 'No tiles yet. Draw on the layer: each cell you fill becomes a tile, and cells that match share one.'
      : tm.mode === 'manual'
        ? `Manual: ${MANUAL_TIP.charAt(0).toLowerCase()}${MANUAL_TIP.slice(1)}`
        : '';
    this.note.textContent = note;
    if (note && this.note.parentNode !== this.el) this.el.append(this.note);
    else if (!note) this.note.remove();
    this.tm = tm;
    this.uses = tileUses(tm);
    this.picked = t.tile;
    this.fillGrid();
  }

  /** Puts buttons in the grid for the tiles in sight (and a few rows more), reusing the ones it has. */
  private fillGrid() {
    const tm = this.tm;
    if (!tm) return;
    const g = this.grid;
    const cs = getComputedStyle(g);
    const n = tm.tiles.length + 1;
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const { cols, first, last, above, below } = tileWindow(n, g.clientWidth - padX, g.clientHeight, g.scrollTop - (parseFloat(cs.paddingTop) || 0));
    const want: HTMLElement[] = [];
    if (above) {
      this.above.style.height = `${above}px`;
      want.push(this.above);
    }
    const seen = new Set<Element>();
    for (let k = first * cols; k < Math.min(n, last * cols); k++) {
      const px = k ? tm.tiles[k - 1] : null;
      let b = px ? this.buttons.get(px) : this.empty;
      // (a tile listed twice would need two buttons)
      if (!b || seen.has(b)) {
        b = this.tileButton(tm, k);
        if (px && !this.buttons.has(px)) this.buttons.set(px, b);
      }
      seen.add(b);
      this.update(b, k, k ? (this.uses[k] ?? 0) : 0, this.picked === k);
      want.push(b);
    }
    if (below) {
      this.below.style.height = `${below}px`;
      want.push(this.below);
    }
    const keep = new Set<Element>(want);
    for (const c of [...g.children]) if (!keep.has(c)) c.remove();
    for (let i = 0; i < want.length; i++) {
      const c = g.children[i];
      if (c !== want[i]) g.insertBefore(want[i], c ?? null);
    }
  }

  /** A button for tile k of tm (0: the empty tile): update() gives it its number and uses. */
  private tileButton(tm: Tilemap | null, k: number): HTMLButtonElement {
    const tile = tm && k > 0;
    const b = h('button', { class: 'ts-tile checker', type: 'button', tabIndex: -1 }, tile ? tileCanvas(tm, k) : null, h('span', { class: 'ts-num' }), tile ? h('span', { class: 'ts-uses' }) : null);
    b.addEventListener('click', () => {
      // the number the tile has now: tiles after one that drops out move up
      this.stamp.pick(Number(b.dataset.tile));
      this.app.setTool('tile-stamp');
    });
    return b;
  }

  /** Shows tile n (0: the empty tile) on b, with its uses and whether it is the one picked. */
  private update(b: HTMLButtonElement, n: number, used: number, on: boolean) {
    const now = `${n} ${used} ${on}`;
    if (this.showing.get(b) === now) return;
    this.showing.set(b, now);
    b.dataset.tile = String(n);
    b.dataset.tip = n ? `Tile ${n}` : 'Empty tile';
    b.dataset.tipSub = n ? `${used ? `Used ${used === 1 ? 'once' : `${used} times`}` : 'Not used'} · Click to stamp it` : 'Stamping it clears cells';
    b.setAttribute('aria-label', n ? `Tile ${n}` : 'Empty tile');
    b.classList.toggle('on', on);
    b.classList.toggle('unused', n > 0 && !used);
    b.querySelector('.ts-num')!.textContent = String(n);
    const u = b.querySelector('.ts-uses');
    if (u) u.textContent = `×${used}`;
  }
}
