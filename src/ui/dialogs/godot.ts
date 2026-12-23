// Pixel › Export Godot TileSet: the active tilemap layer's tiles as a Godot 4 TileSet (.tres) and its
// image (-tiles.png), side by side. A layer with a terrain (Layer › New Terrain from Pieces) brings
// it as a terrain set, so Godot's terrain painting picks its tiles.
import { app } from '../../app/app';
import type { Doc } from '../../core/doc';
import { imgCanvas } from '../../core/ops';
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
    const png = platform.companion(target, '-tiles.png');
    await platform.writeTo(png, await encodePNG(imgCanvas(ts.image)));
    const tres = godotTileSet({ image: png.name, tileW: tw, tileH: th, columns: ts.columns, count: n, terrain: terrain ? godotTerrain(terrain) : null });
    await platform.writeTo(target, new TextEncoder().encode(tres));
    toast(`${isElectron ? 'Exported' : 'Downloaded'} ${target.name} and ${png.name} (${n} tiles${terrain ? `, terrain "${terrain.name}"` : ''})`, 'ok', 5000);
  } catch (err) {
    toast(`Export failed: ${(err as Error).message}`, 'error', 6000);
  } finally {
    document.body.classList.remove('busy');
  }
}
