// Pixel › Export for Tiled: cuts the picture into its distinct tiles and writes a Tiled map (.tmx), its tileset (.tsx)
// and the tileset image (-tiles.png). Mirrored copies of a tile can reuse it through Tiled's flip flags, and each
// visible layer can become a map layer of its own, all sharing one tileset.
import { app } from '../../app/app';
import { saveSettings, settings } from '../../app/settings';
import type { Doc } from '../../core/doc';
import { isShown } from '../../core/groups';
import { isRaster } from '../../core/layer';
import { imgCanvas } from '../../core/ops';
import { loadedKey } from '../../core/tilesync';
import { encodePNG } from '../../io/formats';
import { cutTiles, tiledMap, tiledTileset, type TileCut } from '../../io/gamedata';
import { tilemapCut } from '../../io/tilemaps';
import { tiledWangSet } from '../../io/terrainexport';
import { isElectron, platform, stripExt } from '../../platform';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, NumberField, segmented } from '../widgets';
import { previewBox } from './animation';

interface Source {
  name: string;
  img: ImageData;
}

/** What is cut into tiles: the whole picture, or each visible layer on its own (bottom first). */
function sources(d: Doc, each: boolean): Source[] {
  const read = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  if (!each) return [{ name: stripExt(d.name) || 'Tiles', img: read(d.renderFrame(d.frameIndex)) }];
  const out: Source[] = [];
  for (const l of d.layers) if (isRaster(l) && isShown(l)) out.push({ name: l.name, img: read(d.renderFrame(d.frameIndex, (x) => x === l)) });
  return out;
}

export async function tiledExportDialog(d: Doc) {
  app.finishTool();
  const o = { ...settings.tiled };
  let tw = Math.max(1, settings.tileW);
  let th = Math.max(1, settings.tileH);
  const dlg = new Dialog<boolean>('Export for Tiled', { icon: 'tile', width: 540 });
  const preview = previewBox(500, 190);
  const info = h('div', { class: 'form-hint anim-info' });
  let cut: TileCut | null = null;
  let exportBtn: HTMLButtonElement | null = null;
  let srcs = sources(d, o.layers === 'each');
  // the active tilemap layer can go as it is: its own tile size, tiles and tile numbers
  const tl = d.activeRaster?.tilemap ? d.activeRaster : null;
  let useTiles = !!tl;

  const build = () => {
    const r = tl?.tilemap && useTiles ? tilemapCut(tl.tilemap, loadedKey(d, tl), d.width, d.height, tl.name) : cutTiles(srcs, tw, th, o.flips);
    if (typeof r === 'string') {
      cut = null;
      preview.show(null);
      info.textContent = r;
    } else {
      cut = r;
      const ts = r.tiles ? imgCanvas(r.tileset) : null;
      preview.show(ts, (ctx, k) => {
        ctx.strokeStyle = 'rgba(255, 178, 63, 0.8)';
        ctx.lineWidth = 1 / k;
        for (let i = 0; i < r.tiles; i++) ctx.strokeRect((i % r.tilesetColumns) * tw + 0.5 / k, Math.floor(i / r.tilesetColumns) * th + 0.5 / k, tw - 1 / k, th - 1 / k);
      });
      const cells = r.columns * r.rows * r.layers.length;
      info.textContent = r.tiles
        ? `${r.tiles} distinct tile${r.tiles === 1 ? '' : 's'} of ${tw} × ${th}, on a map of ${r.columns} × ${r.rows} tiles` +
          (r.layers.length > 1 ? ` with ${r.layers.length} layers` : '') +
          ` · ${cells - r.empty} of ${cells} cells filled` +
          (r.mirrored ? `, ${r.mirrored} with a mirrored tile` : '') +
          (d.width % tw || d.height % th ? ` · the edges are padded to whole tiles` : '') +
          (useTiles && tl?.tilemap?.terrain ? ` · the terrain "${tl.tilemap.terrain.name}" as a Wang set` : '')
        : 'The picture is empty: there are no tiles to export.';
    }
    info.classList.toggle('error', !cut || !cut.tiles);
    if (exportBtn) exportBtn.disabled = !cut || !cut.tiles;
  };

  const twf = new NumberField({ min: 1, max: 512, value: tw, width: 56, onChange: (v) => ((tw = v), build()) });
  const thf = new NumberField({ min: 1, max: 512, value: th, width: 56, onChange: (v) => ((th = v), build()) });
  const layers = segmented<'merged' | 'each' | 'tilemap'>(
    [
      { value: 'merged', label: 'Merged', tip: 'The visible picture, as one map layer.' },
      { value: 'each', label: 'Each layer', tip: 'Each visible layer becomes a map layer, all sharing one tileset.' },
      ...(tl ? [{ value: 'tilemap' as const, label: 'Tilemap layer', tip: `The tilemap layer "${tl.name}" as it is: its tile size, its tiles and their numbers.` }] : []),
    ],
    useTiles ? 'tilemap' : o.layers,
    (v) => {
      useTiles = v === 'tilemap';
      if (v !== 'tilemap') {
        o.layers = v;
        srcs = sources(d, v === 'each');
      }
      syncTiles();
      build();
    },
  );
  const flips = checkbox('Reuse mirrored tiles', o.flips, (v) => ((o.flips = v), build()), 'A tile that is a flipped copy of another is stored once and drawn with Tiled’s flip flags.');
  // a tilemap layer brings its own tile size and flips; the sizes typed come back after
  let typed = { tw, th };
  const syncTiles = () => {
    const tm = useTiles ? tl?.tilemap : null;
    if (tm && !twf.el.disabled) typed = { tw, th };
    if (tm) [tw, th] = [tm.tileW, tm.tileH];
    else if (twf.el.disabled) [tw, th] = [typed.tw, typed.th];
    twf.set(tw);
    thf.set(th);
    twf.el.disabled = thf.el.disabled = !!tm;
    flips.disable(!!tm);
  };
  dlg.add(
    row('Tile size', twf.el, h('span', { class: 'unit' }, '×'), thf.el, h('span', { class: 'unit' }, 'px')),
    row('Map layers', layers.el),
    row('', flips.el),
    preview.el,
    info,
    h('div', { class: 'form-hint' }, `Writes the map (.tmx), its tileset (.tsx) and the tileset image (-tiles.png) side by side${isElectron ? '' : ', as three downloads'}. Frame ${d.frameIndex + 1} is used.`),
  );
  dlg.button('Cancel', false);
  exportBtn = dlg.button('Export…', true, { primary: true });
  syncTiles();
  build();
  const ok = await dlg.open();
  // (set inside build, which TypeScript can't follow)
  const c = cut as TileCut | null;
  if (!ok || !c || !c.tiles) return;
  settings.tiled = { ...o };
  saveSettings();
  const base = stripExt(d.name) || 'map';
  const target = await platform.pickSavePath({
    name: `${base}.tmx`,
    filters: [{ name: 'Tiled map', extensions: ['tmx'] }],
    title: 'Export for Tiled',
    companions: ['tsx', '-tiles.png'],
  });
  if (!target) return;
  document.body.classList.add('busy');
  try {
    const tsx = platform.companion(target, 'tsx');
    const png = platform.companion(target, '-tiles.png');
    const pngData = await encodePNG(imgCanvas(c.tileset));
    await platform.writeTo(png, pngData);
    const tilesetName = stripExt(png.name).replace(/-tiles$/, '') || 'tiles';
    // a tilemap layer's terrain goes with its tiles, as a Wang set
    const terrain = useTiles ? tl?.tilemap?.terrain : null;
    await platform.writeTo(
      tsx,
      new TextEncoder().encode(
        tiledTileset({ name: tilesetName, image: png.name, imageW: c.tileset.width, imageH: c.tileset.height, tileW: tw, tileH: th, count: c.tiles, columns: c.tilesetColumns, wangsets: terrain ? [tiledWangSet(terrain)] : [] }),
      ),
    );
    // a tilemap layer goes as its tile numbers, so its opacity (and this frame's cel's) goes on the map layer:
    // the other choices draw it into the tiles
    const layers = useTiles && tl ? c.layers.map((l) => ({ ...l, opacity: tl.opacity * tl.celOpacity })) : c.layers;
    await platform.writeTo(target, new TextEncoder().encode(tiledMap({ columns: c.columns, rows: c.rows, tileW: tw, tileH: th, tileset: tsx.name, layers })));
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name}, ${tsx.name} and ${png.name} (${c.tiles} tiles)`, 'ok', 5000);
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}
