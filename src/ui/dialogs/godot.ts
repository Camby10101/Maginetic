// Pixel › Export Godot TileSet: the active tilemap layer's tiles as a Godot 4 TileSet (.tres) and its
// image (-tiles.png), side by side. A layer with a terrain (Layer › New Terrain from Pieces) brings
// it as a terrain set, so Godot's terrain painting picks its tiles.
import { app } from '../../app/app';
import { registerExportRunner, rememberAfterExport } from '../../app/reexport';
import type { Doc } from '../../core/doc';
import { isRaster, type RasterLayer } from '../../core/layer';
import { imgCanvas } from '../../core/ops';
import { lastPart, settingsFrom } from '../../core/repeatexports';
import { tilesetColumns } from '../../core/terrain';
import { encodePNG } from '../../io/formats';
import { godotTileSet, tilesetImage } from '../../io/gamedata';
import { godotTerrain } from '../../io/terrainexport';
import { isElectron, platform } from '../../platform';
import { activeTilemap } from '../../tools/tiles';
import { Dialog } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { previewBox } from './animation';
import { repeatOption } from './reexport';

/**
 * Writes the TileSet (.tres) of tilemap layer `l` and its image (-tiles.png) beside it, at `target`, as Export Godot
 * TileSet does and again on save. Returns the files written.
 */
async function writeGodotTileset(l: RasterLayer, target: { path: string | null; name: string }) {
  const tm = l.tilemap;
  if (!tm || !tm.tiles.length) throw new Error(`“${l.name}” has no tiles yet`);
  const terrain = tm.terrain ?? null;
  const ts = tilesetImage(
    tm.tiles.map((data) => ({ width: tm.tileW, height: tm.tileH, data })),
    tm.tileW,
    tm.tileH,
    tilesetColumns(terrain),
  );
  const png = platform.companion(target, '-tiles.png');
  const pngData = await encodePNG(imgCanvas(ts.image));
  await platform.writeTo(png, pngData);
  const tres = new TextEncoder().encode(
    godotTileSet({ image: png.name, tileW: tm.tileW, tileH: tm.tileH, columns: ts.columns, count: tm.tiles.length, terrain: terrain ? godotTerrain(terrain) : null }),
  );
  await platform.writeTo(target, tres);
  return [
    { name: png.name, path: png.path, size: pngData.length },
    { name: target.name, path: target.path, size: tres.length },
  ];
}

// Export Godot TileSet again on save, from the tilemap layer it was remembered with (by name).
registerExportRunner('godot', async (d, e) => {
  const s = settingsFrom(e.settings, { layer: '' });
  const l = d.layers.find((x): x is RasterLayer => isRaster(x) && !!x.tilemap && x.name === s.layer);
  if (!l) throw new Error(`its tilemap layer “${s.layer}” is gone`);
  await writeGodotTileset(l, { path: e.path, name: lastPart(e.path) });
});

export async function godotTilesetDialog(d: Doc) {
  app.finishTool();
  const l = activeTilemap(d);
  const tm = l?.tilemap;
  if (!l || !tm) {
    toast('Select a tilemap layer first.');
    return;
  }
  const n = tm.tiles.length;
  if (!n) {
    toast('This tilemap layer has no tiles yet.');
    return;
  }
  const tw = tm.tileW;
  const th = tm.tileH;
  const terrain = tm.terrain ?? null;
  const ts = tilesetImage(
    tm.tiles.map((data) => ({ width: tw, height: th, data })),
    tw,
    th,
    tilesetColumns(terrain),
  );
  const dlg = new Dialog<boolean>('Export Godot TileSet', { icon: 'tile', width: 460 });
  const preview = previewBox(420, 200);
  const again = repeatOption();
  const sets = terrain ? `, and the terrain "${terrain.name}" in a terrain set that matches ${terrain.kind === 'blob' ? 'corners and sides' : 'corners'}` : '';
  dlg.add(
    preview.el,
    h('div', { class: 'form-hint anim-info' }, `${n} tile${n === 1 ? '' : 's'} of ${tw} × ${th} px from "${l.name}"${sets}.`),
    h(
      'div',
      { class: 'form-hint' },
      `Writes the TileSet (.tres) and its image (-tiles.png) side by side${isElectron ? '' : ', as two downloads'}. In Godot, put both in the project and give the TileSet to a TileMapLayer.` +
        (terrain ? '' : ' Layer › New Terrain from Pieces makes a layer with a terrain.'),
    ),
    again.el,
  );
  dlg.button('Cancel', false);
  dlg.button('Export…', true, { primary: true });
  preview.show(imgCanvas(ts.image), (ctx, k) => {
    ctx.strokeStyle = 'rgba(255, 178, 63, 0.8)';
    ctx.lineWidth = 1 / k;
    for (let i = 0; i < n; i++) ctx.strokeRect((i % ts.columns) * tw + 0.5 / k, Math.floor(i / ts.columns) * th + 0.5 / k, tw - 1 / k, th - 1 / k);
  });
  if (!(await dlg.open())) return;
  // (a layer's name may hold characters no file name can)
  const base = l.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'tileset';
  const target = await platform.pickSavePath({
    name: `${base}.tres`,
    filters: [{ name: 'Godot TileSet', extensions: ['tres'] }],
    title: 'Export Godot TileSet',
    companions: ['-tiles.png'],
  });
  if (!target) return;
  document.body.classList.add('busy');
  try {
    const files = await writeGodotTileset(l, target);
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} and ${files[0].name} (${n} tiles${terrain ? `, terrain "${terrain.name}"` : ''})`, 'ok', 5000);
    if (target.path) await rememberAfterExport(d, { kind: 'godot', path: target.path, folder: false, settings: { layer: l.name } }, again.value(), { files: files.map((f) => f.path).filter((p): p is string => !!p), dirs: [] });
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}
