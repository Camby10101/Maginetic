// End-to-end smoke test for the built Electron app, run with throwaway profiles.
//   1. Core flow: new sprite, paint, undo/redo, a menu, a dialog, clipboard, layers,
//      .mgn and PSD round trips, and the unsaved-changes prompt on close.
//   2. Crash recovery: autosave an animation, kill the app, relaunch, recover.
//   3. Animation: frames, playback keys, tags, durations, sprite sheet + JSON and GIF export,
//      a .mgn round trip with frames, and importing the sheet back.
//   4. Game art: a template, the preview panel, the dither ink, pixel-art filters and Scale2x, palette
//      tools (ramp, Lospec, swap), Godot / Tiled / bitmap font / PNG frame exports, an Aseprite round
//      trip and wrap-around painting on a seamless tile.
//   5. Sprite tools: the character creator, reference layers, a hitbox slice made from the command palette,
//      Mirror Tag, a packed sheet with its JSON, a .mgn round trip, animated PNG and GIF round trips, the view
//      checks, Restore Pixel Size and Align Frames.
//   6. Tutorials: the welcome screen's starter characters, the Tutorials window (Shift+F1, steps, a playing
//      picture, Try it), the Tutorials menu, the hero starter and a new character drawn over the base body.
//   7. Drawing tools: polygon, rounded rectangle, curve and contour shapes, diagonal symmetry, a custom brush
//      (define, stamp, flip, turn, tint, brush, eraser, delete), the pencil's smoothing, and shapes on a selection,
//      a transparency-locked layer, a layer mask and a second frame.
//   8. Cels and text: a type layer with an outline and a drop shadow, a mask and an adjustment layer over it, Free
//      Transform, cel opacity from the Animation menu and the timeline, slices duplicated, boxes copied between
//      frames and slices following whole-image changes, a sprite sheet, an animated PNG, and .mgn, Aseprite and PSD
//      round trips.
//   9. Files: QOI export of a layered document (mask, adjustment layer, type) and of a photo, QOI opened by Ctrl+O,
//      drag and drop and the command line, sums in number fields, the Command Palette by shortcut, hex codes on
//      the clipboard, Solo, New Document from Selection and a sprite sheet without empty frames.
//   10. Tilemaps: a new tilemap layer, tiles made and shared (mirrored too) as you draw, Manual mode, the Tile
//      Stamp tool and the Tileset panel, frames, .mgn and Aseprite round trips, the Tiled export and conversions.
//   11. Ramps: a palette's ramps as rows of the Swatches panel (turned off and on, a color dragged to another ramp,
//      Find Ramps Again, Save as ramp from Color Ramp), the pencil's shading along a ramp, colored, selective and
//      recolored outlines, ramp gradients, the bucket's custom brush pattern and Color Cycle baked into frames, with
//      masks, a selection, a shared layer and a tilemap layer.
//   12. Shading: Shade from Light on a ball in Resurrect 64 (ramp colors only, outline kept, one undo step), on a
//      selection, onto a new layer, refused on a mask, on all frames and on a tilemap layer; Smooth Jaggies on the
//      anti-aliasing lesson's moon.
//   13. Brushes: 0.6.0 brushes moving into the brush library, the Brushes panel and a starter set, importing pictures
//      (shapes, a "~" random set) and a folder, a set exported as a zip and imported back, Set Options and Delete Set,
//      and an animated brush defined from frames and stamped across frames, all kept after a restart.
//   14. Light Preview: a sprite lit by coloured lights through normals made from it (options shown live, one undo step),
//      lights added, dragged, undone and redone while the document's pixels stay as they were, the picture following
//      painting, frames and playback, Bake Light to New Layer (a frame and all frames, one undo step each), light bands
//      and snapping to the Swatches panel's colours, a .mgn round trip, a normal map on a layer, switching documents,
//      the panel closed and opened again, and a big photo.
//   15. Color wheel: the RGB, RYB and discrete wheels clicked at known places, the arrow keys, the hex and channel
//      fields and the background chip with a wheel, a harmony's dots, Add Harmony to Swatches and its undo, the
//      normal map wheel (flat middle, right, up, Green Down), the color dialog, and the wheel kept after a restart.
//   16. Keyboard shortcuts: Flip View given F8 in Edit › Keyboard Shortcuts (the menu, the Command Palette and the F1
//      list follow), a shortcut in use moved and reset, a key that can't be one, a tool key, the mouse's back button
//      given to Undo, export, a restart, Reset All and import, and the search box of Edit › Preferences.
//   17. Autotile: terrains made from drawn pieces (grass on dirt) as 47- and 16-tile sets, checked pixel for pixel, odd
//      and non-square tiles too; the Terrain Brush (strokes, erasing, Shift-click lines, the map's edges, a selection,
//      frames, undo); Godot TileSet and Tiled exports with the terrain; .mgn and Aseprite saves.
//   18. Palette: Live Palette recoloring two layers on two frames (a shared, hidden and locked layer and a tilemap's
//      tiles too, a reference layer left alone) as one undo step; Indexed Color with duplicate colors merged and other
//      colors dithered or added, painting and a blur kept to the palette, the document palette's edits (Select Used and
//      Unused Colors, Remove Unused Colors), PNG-8, GIF, Aseprite and .mgn files keeping the palette; and Grayscale.
//   19. Rulers and guides: Ctrl+R, guides dragged out of the rulers, moved, removed and undone, Ctrl-drag in another
//      tool, Lock and Show Guides, New Guide and Clear Guides, a layer move and a marquee snapping to guides (and not
//      with Snap off), and guides kept through .mgn and PSD round trips and by autosave through a crash; Free
//      Transform's skew by a Ctrl-dragged side and by the Skew fields with Pixel art (clean), distort and perspective
//      by corners, and Edit › Transform › Perspective, on a selection, a masked layer, another frame, a 2 x 2 canvas
//      and a 3000 x 2000 photo.
//   20. Groups: Ctrl+G, a layer dragged into a group and stepped out and back with Bring Forward and Send Backward,
//      a hidden, a faded and a locked group, Pass Through against Normal with a Multiply layer, clipping by Alt+click
//      and a clipped adjustment layer, nested and empty groups, a group's pixels as a selection, the Move tool on a
//      group over two frames, folding in the Layers panel and the timeline, and .mgn, Aseprite and PSD round trips.
//   21. Exports: three tags with two in a tag group, folded and unfolded in the timeline and kept in a .mgn file, New
//      Character's groups by direction, a sprite sheet split by group, Export Layers, Tags and Slices with a pattern
//      and 9-slice data, and a sheet exported again on each save, skipped when its folder has gone, after a restart too,
//      and in seconds while the window is never idle.
//   22. Linked cels: three frames linked from the timeline, a pixel painted on one showing on all (undo, redo), Unlink
//      Cel, a linked cel growing past its edge, Link New Frames, frames deleted, reversed, inserted and moved inside a
//      link, Free Transform, a filter on all frames and cel opacity on a linked cel, frames and cels copied, cut and
//      pasted in the timeline (and pixels outside it, the last copy winning, even from another app), cels dragged to
//      other frames and layers, frames and cels copied by dragging with Alt or Ctrl, images dropped on the timeline,
//      the onion skin options, and Aseprite and .mgn round trips.
//   23. Pixel aspect ratio: Image › Pixel Aspect Ratio's checks, double-wide pixels as one undo step, the view (fit,
//      100%, the pointer, the status bar, the brush outline, guides from the rulers), .mgn and Aseprite round trips,
//      Export As, Export Animation and Export Sprite Sheet with Apply pixel ratio, double-high pixels and square pixels again.
//   24. Layer effects: an outline shown live from Layer › Layer Effects… (one undo step, the fx badge), Cancel taking a
//      drop shadow away, a pencil stroke getting its outline as it lands, PNG, sprite sheet and GIF exports with the
//      effects, .mgn and PSD round trips, an Aseprite file with them in its pixels, a duplicate keeping them, Merge
//      Down baking them in, a glow on a group, and Grayscale keeping them gray and hard-edged.
//   25. Lessons 0.8.0: the Shading with clipping masks and groups and the Autotiles lessons, every step with its
//      pictures drawn, and each Try it: the toadstool opened unclipped and clipped, grouped, a new group, Pass Through,
//      Merge Group, the pieces opened and made into a 47-tile terrain, and the Godot TileSet and Tiled exports.
//   26. Batch: the built app run from the command line with --batch on a small Aseprite file (two layers, two tags)
//      and the .mgn it saves: --list-tags and --list-layers, a sprite sheet with its JSON (size, frames, tags), PNGs,
//      GIFs and an SVG split by tag, layer and frame, --ignore-empty, exit codes and errors (a missing file, an
//      unknown option, layer or format), and a run while the app is open, which leaves its window alone.
//   27. User Data and cel z-index: Layer Properties' text and color (undo, redo), a cel's z-index and User Data in Cel
//      Properties with its badge in the timeline, and a .mgn round trip.
// Needs a build first: `npm run build && npm run test:e2e`.
// `node tests/e2e/smoke.mjs core`, `... recovery`, `... animation`, `... gameart`, `... sprites`, `... tutorials`,
// `... drawing`, `... cels`, `... files`, `... tilemaps`, `... ramps`, `... shading`, `... brushes`, `... light`,
// `... wheel`, `... keys`, `... autotile`, `... palette`, `... guides`, `... groups`, `... exports`, `... linked`,
// `... ratio`, `... effects`, `... lessons08`, `... batch` or `... userdata` runs one scenario.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import electronPath from 'electron';
import { _electron as electron } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const f of ['dist/index.html', 'dist-electron/main.cjs', 'dist-electron/preload.cjs']) {
  if (!fs.existsSync(path.join(root, f))) {
    console.error(`Missing ${f}: run "npm run build" first.`);
    process.exit(1);
  }
}

const only = process.argv[2];
const errors = [];
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};
/** A check that can't be made on this machine right now, said so rather than failed. */
const skip = (what, why) => console.log(`skip ${what} (${why})`);

/**
 * Chromium stops drawing a window that is covered, minimised or behind a locked screen, and then strokes
 * never land and waits that poll on animation frames never end. The test windows keep drawing regardless.
 */
const KEEP_DRAWING = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];

async function launch(profile, files = []) {
  const app = await electron.launch({ executablePath: electronPath, args: [root, ...KEEP_DRAWING, ...files], cwd: root, env: { ...process.env, MAGINETIC_USER_DATA: profile } });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.setDefaultTimeout(10000);
  return { app, page };
}

/**
 * Ends the whole app at once, like a crash. The process Playwright starts is only a launcher on
 * Windows, so its child (the real app) and the helpers must go too.
 */
function killTree(app) {
  const pid = app.process().pid;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
  } else {
    try { app.process().kill('SIGKILL'); } catch { /* already gone */ }
  }
}

/** Closes the app without ever waiting on a save prompt; kills it if it won't go. */
/** Removes a test folder, giving an app that is still closing a moment to let go of its files (a folder left in Temp is harmless). */
function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (err) {
    console.log(`note: could not remove ${dir} (${err.code})`);
  }
}

async function shutdown(app) {
  if (!app) return;
  const win = app.windows()[0];
  if (win) await win.evaluate(() => { for (const d of window.__maginetic?.docs ?? []) d.markSaved(); }).catch(() => {});
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000));
  await Promise.race([app.close(), timeout]).catch(() => killTree(app));
}

/** Opaque pixels in the active layer, and across all raster layers. */
const pixelState = (page) =>
  page.evaluate(() => {
    const a = window.__maginetic;
    const d = a.doc;
    const count = (l) => {
      const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) n++;
      return n;
    };
    const rasters = (d?.layers ?? []).filter((l) => l.ctx);
    return {
      w: d?.width,
      h: d?.height,
      name: d?.name,
      tool: a.tool.id,
      docs: a.docs.length,
      layers: d?.layers.length ?? 0,
      dirty: d?.dirty,
      painted: d?.activeRaster ? count(d.activeRaster) : 0,
      total: rasters.reduce((s, l) => s + count(l), 0),
    };
  });

/** Frames, tags and each frame's opaque pixel count (all layers flattened). */
const frameState = (page) =>
  page.evaluate(() => {
    const d = window.__maginetic.doc;
    if (!d) return { frames: 0, index: -1, durations: [], tags: [], pixels: [] };
    const opaque = (c) => {
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) n++;
      return n;
    };
    return {
      name: d.name,
      frames: d.frames.length,
      index: d.frameIndex,
      durations: d.frames.map((f) => f.duration),
      tags: d.tags.map((t) => `${t.name} ${t.from + 1}-${t.to + 1} ${t.dir}`),
      pixels: d.frames.map((_, i) => opaque(d.renderFrame(i))),
    };
  });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Answers the next native save or open dialog with a path (stubbed in the main process). */
const answerSave = (app, file) => app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
const answerOpen = (app, file) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);

/** Waits up to 5 s for a file to appear and returns its bytes. */
async function waitForFile(page, file) {
  for (let i = 0; i < 50 && !fs.existsSync(file); i++) await page.waitForTimeout(100);
  // a moment more, so a file still being written is read whole
  await page.waitForTimeout(150);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

async function drawLine(page, dx, dy) {
  const box = await page.locator('.viewport').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - dx, cy - dy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 12 });
  await page.mouse.up();
}

// ---------- 1. core flow ----------
async function coreFlow() {
  console.log('\ncore flow');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);

  // The test copies an image, so the user's clipboard is saved first and put back right after.
  let savedClipboard = null;
  try {
    savedClipboard = await app.evaluate(async ({ clipboard }) => {
      const out = [];
      for (const it of await clipboard.read()) {
        const entry = {};
        for (const t of it.types) entry[t] = Buffer.from(await (await it.getType(t)).arrayBuffer()).toString('base64');
        out.push(entry);
      }
      return out;
    });
  } catch {
    // unreadable now (as when the screen is locked): then there is nothing to put back
  }
  let clipboardRestored = false;
  const restoreClipboard = async () => {
    if (clipboardRestored || !savedClipboard) return;
    clipboardRestored = true;
    await app.evaluate(async ({ clipboard, ClipboardItem }, items) => {
      // what was there may hold nothing readable (a format Electron has no type for): that part can't come back
      const readable = items.filter((entry) => Object.keys(entry).length);
      if (!readable.length) return clipboard.clear();
      const toBlob = ([t, b64]) => [t, new Blob([Buffer.from(b64, 'base64')], { type: t })];
      await clipboard.write(readable.map((entry) => new ClipboardItem(Object.fromEntries(Object.entries(entry).map(toBlob)))));
    }, savedClipboard);
  };

  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    check(true, 'window opens on the welcome screen');

    await page.locator('.welcome .btn.preset').first().click();
    let s = await pixelState(page);
    check(s.w === 32 && s.h === 32, `Sprite preset makes a 32x32 document (${s.w}x${s.h})`);
    check(s.tool === 'pencil', `pixel documents start with the pencil (${s.tool})`);

    await drawLine(page, 80, 40);
    const painted = (await pixelState(page)).painted;
    check(painted > 4, `pencil stroke paints pixels (${painted})`);
    await page.keyboard.press('Control+z');
    check((await pixelState(page)).painted === 0, 'Ctrl+Z undoes the stroke');
    await page.keyboard.press('Control+Shift+z');
    check((await pixelState(page)).painted === painted, 'Ctrl+Shift+Z redoes it');

    await page.locator('.menu-btn', { hasText: 'Filter' }).click();
    check(await page.locator('.menu').first().isVisible(), 'Filter menu opens');
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+m');
    await page.waitForSelector('.dialog');
    check(true, 'Ctrl+M opens Curves');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dialog', { state: 'detached' });

    // Windows refuses every program the clipboard while the screen is locked: then only the internal one is tested.
    // Electron's clipboard calls give promises: each is awaited (a promise never equals the text, so the check was skipped).
    const clipboardOpen =
      !!savedClipboard &&
      (await app.evaluate(async ({ clipboard }) => {
        try {
          await clipboard.writeText('maginetic e2e');
          return (await clipboard.readText()) === 'maginetic e2e';
        } catch {
          return false;
        }
      }));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.waitForTimeout(400);
    if (clipboardOpen) {
      // the image lands a moment after the key (made into a PNG, then handed to the main process): wait for it
      let types = [];
      await until(page, async () => {
        types = await app.evaluate(async ({ clipboard }) => {
          try {
            return (await clipboard.read()).flatMap((i) => i.types);
          } catch {
            return [];
          }
        });
        return types.some((t) => t.startsWith('image/'));
      });
      check(types.some((t) => t.startsWith('image/')), `copy puts an image on the system clipboard (${types.join(', ')})`);
    } else skip('copy puts an image on the system clipboard', 'the system clipboard cannot be opened now, as when the screen is locked');
    const layers = (await pixelState(page)).layers;
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(400);
    check((await pixelState(page)).layers === layers + 1, 'paste adds a layer');
    await restoreClipboard();

    await page.keyboard.press('Control+Shift+n');
    check((await pixelState(page)).layers === layers + 2, 'Ctrl+Shift+N adds a layer');

    const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
    check(/Untitled-1 \*/.test(title), `window title shows the unsaved document (${title})`);

    // Files: native dialogs are stubbed in the main process to answer with paths in the profile.
    const saved = await pixelState(page);
    const mgn = path.join(profile, 'sprite.mgn');
    await answerSave(app, mgn);
    await page.keyboard.press('Control+s');
    check((await waitForFile(page, mgn))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S writes a .mgn project');
    await page.waitForTimeout(200);
    check((await pixelState(page)).dirty === false, 'the document is clean after saving');

    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
    check(true, 'Ctrl+W closes a saved document without asking');

    await answerOpen(app, mgn);
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.__maginetic.doc?.name === 'sprite.mgn');
    let back = await pixelState(page);
    check(back.layers === saved.layers && back.total === saved.total, `.mgn reopens with the same layers and pixels (${back.layers}/${saved.layers} layers, ${back.total}/${saved.total} px)`);

    const psd = path.join(profile, 'sprite.psd');
    await answerSave(app, psd);
    await page.keyboard.press('Control+Shift+s');
    check((await waitForFile(page, psd))?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
    // Opening a file that is already open only switches to it, so close it first.
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
    await answerOpen(app, psd);
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.__maginetic.doc?.name === 'sprite.psd');
    back = await pixelState(page);
    check(back.total === saved.total, `the PSD reopens with the same pixels (${back.layers} layers, ${back.total}/${saved.total} px)`);

    // Closing with unsaved changes asks first; "Don't Save" then quits.
    await page.keyboard.press('Control+Shift+n');
    const closed = app.waitForEvent('close', { timeout: 15000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.getByRole('button', { name: "Don't Save" }).click();
    check(true, 'closing asks about unsaved changes');
    await closed;
    check(true, 'app quits after "Don\'t Save"');
  } catch (err) {
    check(false, `core flow stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await restoreClipboard().catch((e) => console.error('could not restore the clipboard:', e.message));
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 2. crash recovery ----------
async function crashRecovery() {
  console.log('\ncrash recovery');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  let { app, page } = await launch(profile);
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    // Autosave every 3 seconds instead of every 2 minutes: the init script runs before the app on reload.
    await page.addInitScript(() => {
      const key = 'maginetic.settings';
      const s = JSON.parse(localStorage.getItem(key) || '{}');
      s.autosaveMinutes = 0.05;
      localStorage.setItem(key, JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    // Paint two frames and tag them through the app (this scenario is about autosave, not input).
    await page.evaluate(() => {
      const doc = window.__maginetic.doc;
      const paint = (color, x, y, w, h) => {
        const layer = doc.activeRaster;
        const tx = doc.beginPixels(layer, 'layer', { x: 0, y: 0, w: doc.width, h: doc.height }, 'Test paint');
        layer.ctx.fillStyle = color;
        layer.ctx.fillRect(x - layer.x, y - layer.y, w, h);
        tx.commit();
      };
      paint('#ff0000', 4, 4, 6, 3);
      doc.addFrame(false);
      paint('#0000ff', 10, 12, 5, 5);
      doc.setFrameDuration([1], 180);
      doc.addTag(0, 1, 'idle');
      doc.gotoFrame(0);
    });
    const before = await frameState(page);
    check(before.frames === 2 && before.pixels[0] === 18 && before.pixels[1] === 25, `painted two frames before the crash (${before.pixels.join(' and ')} px)`);
    await page.waitForTimeout(9000);

    const gone = app.waitForEvent('close', { timeout: 10000 }).catch(() => {});
    killTree(app);
    await gone;
    // Let Windows release the profile's files, or the new instance finds them locked.
    await new Promise((r) => setTimeout(r, 1500));
    check(true, 'app killed');

    ({ app, page } = await launch(profile));
    await page.getByText('Recover Unsaved Work').first().waitFor({ timeout: 20000 });
    check(true, 'the next launch offers to recover unsaved work');
    await page.getByRole('button', { name: 'Recover All' }).click();
    await page.waitForFunction(() => window.__maginetic.docs.length === 1);
    const after = await frameState(page);
    check(same(after.pixels, before.pixels), `the recovered document has the painting on each frame (${after.pixels.join(' and ')} px)`);
    check(same(after.durations, before.durations) && same(after.tags, before.tags), `frame durations and tags come back too (${after.durations.join(', ')} ms; ${after.tags.join(', ')})`);
    // The recovered work stays protected: its snapshot is kept (under the new document) until it is saved.
    let kept = false;
    for (let i = 0; i < 30 && !kept; i++) {
      kept = await page.evaluate(async () => {
        const id = window.__maginetic.doc.id;
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('maginetic', 1);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        try {
          return await new Promise((res, rej) => {
            const r = db.transaction('recovery').objectStore('recovery').get(id);
            r.onsuccess = () => res(!!r.result);
            r.onerror = () => rej(r.error);
          });
        } finally {
          db.close();
        }
      });
      if (!kept) await page.waitForTimeout(100);
    }
    check(kept, 'the recovered document keeps a recovery snapshot until it is saved');
  } catch (err) {
    check(false, `crash recovery stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 3. animation and sprite sheets ----------
async function animation() {
  console.log('\nanimation');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const index = () => page.evaluate(() => window.__maginetic.doc.frameIndex);
  const cell = (i) => page.locator(`.timeline .tl-cell[data-i="${i}"]`);
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await page.waitForSelector('.timeline:not(.hidden)');
    check(true, 'the timeline shows for a sprite');

    // Three frames: a stroke, a copy with a second stroke, and an empty frame with a third.
    await drawLine(page, 80, 40);
    const first = (await frameState(page)).pixels[0];
    await page.keyboard.press('Alt+n');
    let a = await frameState(page);
    check(a.frames === 2 && a.index === 1 && a.pixels[1] === first, `Alt+N adds a copy of the frame and goes to it (${a.frames} frames, on frame ${a.index + 1})`);
    await drawLine(page, 80, 0);
    await page.keyboard.press('Alt+Shift+n');
    a = await frameState(page);
    check(a.frames === 3 && a.index === 2 && a.pixels[2] === 0, `Alt+Shift+N adds an empty frame (${a.pixels[2]} px)`);
    await drawLine(page, 0, 80);
    a = await frameState(page);
    check(a.pixels[0] === first && a.pixels[1] > first && a.pixels[2] > 0, `painting changes only the current frame (${a.pixels.join(', ')} px)`);
    check((await page.locator('.timeline .tl-cell[data-i]').count()) === 3, 'the timeline shows the three frames');

    await page.keyboard.press(',');
    check((await index()) === 1, ', goes to the previous frame');
    await page.keyboard.press('Home');
    check((await index()) === 0, 'Home goes to the first frame');
    await page.keyboard.press('End');
    check((await index()) === 2, 'End goes to the last frame');
    await page.keyboard.press('.');
    check((await index()) === 0, '. goes to the next frame, wrapping round to the first');

    // Enter plays and Escape stops.
    await page.keyboard.press('Enter');
    await page.waitForSelector('.timeline.playing');
    await page.waitForFunction(() => window.__maginetic.doc.frameIndex !== 0, null, { timeout: 5000 });
    check(true, 'Enter plays the animation');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.timeline.playing', { state: 'detached' });
    const stopped = await index();
    await page.waitForTimeout(400);
    check((await index()) === stopped, 'Escape stops it');

    // A tag over frames 1-2: select them in the timeline, then Alt+T.
    await cell(0).click();
    await cell(1).click({ modifiers: ['Shift'] });
    await page.keyboard.press('Alt+t');
    await page.waitForSelector('.dialog');
    await page.locator('.dialog input.input:not(.num)').fill('walk');
    await page.locator('.dialog input.input:not(.num)').press('Enter');
    await page.waitForSelector('.dialog', { state: 'detached' });
    a = await frameState(page);
    check(same(a.tags, ['walk 1-2 forward']), `Alt+T tags the selected frames (${a.tags.join(', ')})`);
    check((await page.locator('.timeline .tl-tag', { hasText: 'walk' }).count()) === 1, 'the tag shows on the timeline');

    // Double-clicking a frame's duration changes it.
    await cell(2).locator('.tl-dur').dblclick();
    await page.waitForSelector('.dialog');
    await page.locator('.dialog input.num').fill('250');
    await page.locator('.dialog input.num').press('Enter');
    await page.waitForSelector('.dialog', { state: 'detached' });
    a = await frameState(page);
    check(same(a.durations, [100, 100, 250]), `the frame duration dialog sets frame 3 to 250 ms (${a.durations.join(', ')})`);

    // Dragging a run of selected frames moves the whole run; undo puts it back.
    const order = a.pixels;
    await cell(1).click();
    await cell(2).click({ modifiers: ['Shift'] });
    const grab = await cell(1).boundingBox();
    const front = await cell(0).boundingBox();
    await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
    await page.mouse.down();
    await page.mouse.move(front.x + 3, grab.y + grab.height / 2, { steps: 10 });
    await page.mouse.up();
    a = await frameState(page);
    check(same(a.pixels, [order[1], order[2], order[0]]) && same(a.durations, [100, 250, 100]) && a.index === 0, `dragging frames 2-3 to the front moves both (${a.pixels.join(', ')} px, on frame ${a.index + 1})`);
    await page.keyboard.press('Control+z');
    a = await frameState(page);
    check(same(a.pixels, order) && same(a.durations, [100, 100, 250]), 'Ctrl+Z puts the frames back in order');

    // Sprite sheet: a PNG and, next to it, the frame data a game engine reads.
    const sheet = path.join(profile, 'hero.png');
    const json = path.join(profile, 'hero.json');
    await answerSave(app, sheet);
    await page.keyboard.press('Control+Alt+e');
    await page.waitForSelector('.dialog');
    await page.locator('.dialog').getByRole('button', { name: 'Export…', exact: true }).click();
    const png = await waitForFile(page, sheet);
    const pw = png?.readUInt32BE(16);
    const ph = png?.readUInt32BE(20);
    check(png?.subarray(1, 4).toString() === 'PNG' && pw === 96 && ph === 32, `Ctrl+Alt+E exports a sprite sheet with the frames in a row (${pw} x ${ph})`);
    let data = null;
    try {
      data = JSON.parse((await waitForFile(page, json))?.toString() ?? 'null');
    } catch { /* checked below */ }
    const entries = data ? Object.values(data.frames ?? {}) : [];
    check(entries.length === 3 && same(entries.map((f) => f.frame.x), [0, 32, 64]) && same(entries.map((f) => f.duration), [100, 100, 250]), `the JSON lists each frame's place and duration (${entries.length} frames)`);
    // Phaser's createFromAseprite finds a tag's frames by number
    check(same(Object.keys(data?.frames ?? {}), ['0', '1', '2']), `the JSON names frames by number, as Phaser expects (${Object.keys(data?.frames ?? {}).join(', ')})`);
    check(data?.meta?.image === 'hero.png' && same(data?.meta?.size, { w: 96, h: 32 }), `the JSON names the image and its size (${data?.meta?.image})`);
    const tag = data?.meta?.frameTags?.[0];
    check(data?.meta?.frameTags?.length === 1 && tag.name === 'walk' && tag.from === 0 && tag.to === 1 && tag.direction === 'forward', `the JSON has the tag (${JSON.stringify(tag)})`);
    await page.waitForSelector('.dialog', { state: 'detached' });

    // Animated GIF.
    const gifFile = path.join(profile, 'hero.gif');
    await answerSave(app, gifFile);
    await page.keyboard.press('Control+Alt+g');
    await page.waitForSelector('.dialog');
    await page.locator('.dialog').getByRole('button', { name: 'Export…', exact: true }).click();
    const gif = await waitForFile(page, gifFile);
    // graphic control blocks: 21 F9 04, flags, delay (hundredths, little-endian), index, 00, then an image (2C)
    const delays = [];
    for (let i = 0; gif && i + 8 < gif.length; i++) {
      if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4 && gif[i + 7] === 0 && gif[i + 8] === 0x2c) delays.push(gif[i + 4] | (gif[i + 5] << 8));
    }
    check(gif?.subarray(0, 6).toString() === 'GIF89a' && gif.includes('NETSCAPE2.0'), 'Ctrl+Alt+G exports a looping animated GIF');
    check(same(delays, [10, 10, 25]), `the GIF has every frame with its timing (${delays.join(', ')} hundredths)`);

    // .mgn keeps the frames, durations and tags.
    const saved = await frameState(page);
    const mgn = path.join(profile, 'hero.mgn');
    await answerSave(app, mgn);
    await page.keyboard.press('Control+s');
    check((await waitForFile(page, mgn))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S saves the animation as .mgn');
    await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
    await answerOpen(app, mgn);
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.__maginetic.doc?.name === 'hero.mgn');
    const back = await frameState(page);
    check(same(back.pixels, saved.pixels) && same(back.durations, saved.durations) && same(back.tags, saved.tags), `the .mgn reopens with every frame, duration and tag (${back.frames} frames, ${back.pixels.join(', ')} px)`);

    // Importing the sheet cuts it back into the same frames.
    await answerOpen(app, sheet);
    await page.locator('.menu-btn', { hasText: 'Animation' }).click();
    await page.getByRole('menuitem', { name: /Import Sprite Sheet/ }).click();
    await page.waitForSelector('.dialog');
    const info = await page.locator('.dialog .anim-info').textContent();
    check(/3 frames of 32 × 32/.test(info ?? ''), `Import Sprite Sheet guesses the frame size (${info})`);
    await page.locator('.dialog').getByRole('button', { name: 'Import', exact: true }).click();
    await page.waitForFunction(() => window.__maginetic.doc?.name === 'hero');
    const imported = await frameState(page);
    check(same(imported.pixels, saved.pixels), `the imported frames match the originals (${imported.pixels.join(', ')} px)`);
  } catch (err) {
    check(false, `animation stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 4. game art ----------

/** Opaque pixels of the active layer on the current frame, in document coordinates: [x, y, r, g, b]. */
/** The painted pixels of the active layer, or of the layer with this name, on the current frame. */
const layerPixels = (page, name) =>
  page.evaluate((name) => {
    const d = window.__maginetic.doc;
    const l = name ? d.layers.find((x) => x.name === name) : d.activeRaster;
    const { width: w, height: h } = l.canvas;
    const px = l.ctx.getImageData(0, 0, w, h).data;
    const out = [];
    for (let i = 0; i < w * h; i++) if (px[i * 4 + 3]) out.push([l.x + (i % w), l.y + Math.floor(i / w), px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    return out;
  }, name);

const docInfo = (page) =>
  page.evaluate(() => {
    const d = window.__maginetic.doc;
    return d && { name: d.name, w: d.width, h: d.height, frames: d.frames.length, tags: d.tags.map((t) => t.name), layers: d.layers.map((l) => l.name) };
  });

/** A stroke between two document points. */
async function strokeDoc(page, x0, y0, x1, y1) {
  // Wait for the view to stop moving first: a panel or the options bar changing size shifts the canvas on screen,
  // and a stroke aimed before that would land in the wrong place.
  const where = () =>
    page.evaluate(() => {
      const r = document.querySelector('.viewport').getBoundingClientRect();
      const v = window.__maginetic.view;
      return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
    });
  // (still for three looks in a row: a tool change redraws the options bar a frame or two later)
  for (let i = 0, last = '', still = 0; i < 40; i++) {
    const now = await where();
    still = now === last ? still + 1 : 0;
    if (still >= 2) break;
    last = now;
    await page.waitForTimeout(60);
  }
  const box = await page.locator('.viewport').boundingBox();
  const at = (x, y) => page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
  const a = await at(x0, y0);
  const b = await at(x1, y1);
  await page.mouse.move(box.x + a.x, box.y + a.y);
  await page.mouse.down();
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 16 });
  await page.mouse.up();
}

/** Polls fn until it returns something truthy (or ms pass), and returns that. */
async function until(page, fn, ms = 5000) {
  let v;
  for (const end = Date.now() + ms; !(v = await fn()) && Date.now() < end; ) await page.waitForTimeout(100);
  return v;
}

async function gameArt() {
  console.log('\ngame art');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  // each part reports on its own, so one failure doesn't hide the rest
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, name) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const swatches = async () => {
    await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
    return page.locator('.swatches-panel .swatch').evaluateAll((els) => els.map((e) => e.dataset.tip));
  };
  const key = (p) => p.map(([x, y]) => `${x},${y}`).sort().join(' ');
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('the platformer template', async () => {
      await page.locator('.welcome .btn.preset', { hasText: 'Platformer hero' }).click();
      const d = await until(page, () => docInfo(page));
      check(d.w === 32 && d.h === 32 && d.frames === 18, `the Platformer hero template makes a 32 x 32 sprite with 18 frames (${d.w} x ${d.h}, ${d.frames})`);
      check(same(d.tags, ['idle', 'run', 'jump', 'fall', 'attack']) && same(d.layers, ['Body', 'Weapon']), `with a tag per move and its layers (${d.tags.join(', ')}; ${d.layers.join(', ')})`);
    });

    await part('the animation preview', async () => {
      await page.locator('.panel-tab', { hasText: 'Preview' }).click();
      const first = await page.locator('.pv-frame').textContent();
      const moved = await until(page, async () => (await page.locator('.pv-frame').textContent()) !== first, 3000);
      check(moved, `the Animation Preview panel plays the current tag (${first} → ${await page.locator('.pv-frame').textContent()})`);
    });

    await part('the dither ink', async () => {
      await page.locator('.optionsbar .dropdown', { hasText: 'Normal' }).click();
      await page.getByRole('menuitem', { name: 'Dither 50% (checker)' }).click();
      await strokeDoc(page, 4.5, 20.5, 27.5, 20.5);
      const p = await layerPixels(page);
      const parity = new Set(p.map(([x, y]) => (x + y) % 2));
      check(p.length >= 8 && p.length <= 13 && parity.size === 1, `the Dither 50% ink paints every other pixel of a line (${p.length} px of 24)`);
      await page.keyboard.press('Control+z');
      await page.locator('.optionsbar .dropdown', { hasText: 'Dither' }).click();
      await page.getByRole('menuitem', { name: 'Normal' }).click();
    });

    let stroke = [];
    await part('Offset by Half', async () => {
      await strokeDoc(page, 3.5, 3.5, 12.5, 9.5);
      stroke = await layerPixels(page);
      await menu('Pixel', 'Offset by Half (Wrap)');
      const shifted = key(stroke.map(([x, y]) => [(x + 16) % 32, (y + 16) % 32]));
      const ok = await until(page, async () => key(await layerPixels(page)) === shifted);
      check(stroke.length > 6 && ok, `Offset by Half moves the art half the canvas over, wrapping round (${stroke.length} px)`);
      stroke = await layerPixels(page);
    });

    await part('Scale2x', async () => {
      await menu('Pixel', 'Scale2x (Smooth Edges)');
      const d = await docInfo(page);
      const p = await layerPixels(page);
      check(d.w === 64 && d.h === 64 && p.length >= stroke.length * 3, `Scale2x doubles the sprite with smoothed edges (${d.w} x ${d.h}, ${p.length} px)`);
      await page.keyboard.press('Control+z');
      check((await docInfo(page)).w === 32, 'Ctrl+Z undoes it');
    });

    await part('Rotate Pixel Art', async () => {
      await menu('Pixel', 'Rotate Pixel Art…');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog input.num').first().fill('90');
      await page.locator('.dialog input.num').first().press('Tab');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const p = await until(page, async () => {
        const q = await layerPixels(page);
        return key(q) !== key(stroke) && q;
      });
      check(p && Math.abs(p.length - stroke.length) <= 2, `Rotate Pixel Art turns the art a quarter turn and keeps its pixels (${p?.length} of ${stroke.length} px)`);
      await page.keyboard.press('Control+z');
      check(key(await layerPixels(page)) === key(stroke), 'Ctrl+Z puts it back');
    });

    await part('the normal map filter', async () => {
      await menu('Pixel', 'Normal Map for 2D Lights…');
      await page.waitForSelector('.dialog');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const p = await until(page, async () => {
        const q = await layerPixels(page);
        return q.some(([, , r, g, b]) => b >= 128 && (r !== 0 || g !== 0)) && q;
      });
      check(p && p.length === stroke.length && p.every(([, , , , b]) => b >= 128), `Normal Map turns the art into normals that face the viewer (${p?.length} px, all blue >= 128)`);
      await page.keyboard.press('Control+z');
    });

    await part('Color Ramp', async () => {
      await menu('Pixel', 'Color Ramp…');
      await page.waitForSelector('.dialog');
      await dialogButton('Replace My Swatches').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const s = await swatches();
      // (a fresh profile paints in black, whose darker shades are all black: at least base and lighter ones)
      check(s.length >= 3 && new Set(s).size === s.length, `Color Ramp puts a ramp in My Swatches (${s.length} colors)`);
    });

    await part('Lospec', async () => {
      // no network in tests: the main process answers for lospec.com
      await app.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('net:lospec');
        ipcMain.handle('net:lospec', async (_e, slug) => ({ name: `Test ${slug}`, author: 'e2e', colors: ['112233', '445566', '778899', 'aabbcc'] }));
      });
      await menu('Pixel', 'Get Palette from Lospec…');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog input.input').fill('https://lospec.com/palette-list/four-test');
      await dialogButton('Look Up').click();
      await page.waitForSelector('.dialog button:has-text("Replace My Swatches"):not([disabled])');
      await dialogButton('Replace My Swatches').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const s = await swatches();
      check(same(s, ['#112233', '#445566', '#778899', '#AABBCC']), `Get Palette from Lospec loads a palette by its address (${s.join(' ')})`);
    });

    await part('Palette Swap', async () => {
      await menu('Pixel', 'Palette Swap…');
      await page.waitForSelector('.dialog');
      await dialogButton('Snap to Swatches').click();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const allowed = new Set(['17,34,51', '68,85,102', '119,136,153', '170,187,204']);
      const p = await until(page, async () => {
        const q = await layerPixels(page);
        return q.every(([, , r, g, b]) => allowed.has(`${r},${g},${b}`)) && q;
      });
      check(p && p.length === stroke.length, `Palette Swap snaps the art to the swatches (${p?.length} px)`);
    });

    await part('the Godot sprite sheet with normal maps', async () => {
      const sheet = path.join(profile, 'hero.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .dropdown', { hasText: 'JSON' }).click();
      await page.getByRole('menuitem', { name: 'Godot SpriteFrames (.tres)' }).click();
      await page.locator('.dialog label.check', { hasText: 'Normal map sheet' }).click();
      await dialogButton('Export…').click();
      const png = await waitForFile(page, sheet);
      const tres = (await waitForFile(page, path.join(profile, 'hero.tres')))?.toString() ?? '';
      const normals = await waitForFile(page, path.join(profile, 'hero_n.png'));
      check(png?.subarray(1, 4).toString() === 'PNG', 'the sprite sheet exports');
      const anims = [...tres.matchAll(/"name": &"([^"]+)"/g)].map((m) => m[1]);
      check(tres.startsWith('[gd_resource type="SpriteFrames"') && tres.includes('path="hero.png"') && same(anims, ['idle', 'run', 'jump', 'fall', 'attack']), `with a Godot SpriteFrames .tres, one animation per tag (${anims.join(', ')})`);
      check(normals?.subarray(1, 4).toString() === 'PNG' && normals.readUInt32BE(16) === png?.readUInt32BE(16), 'and a normal map sheet of the same size (_n.png)');
    });

    await part('Export Frames as PNGs', async () => {
      const dir = path.join(profile, 'frames');
      await answerOpen(app, dir);
      await menu('Animation', 'Export Frames as PNGs…');
      await page.waitForSelector('.dialog');
      await dialogButton('Choose Folder…').click();
      // 18 files take a while on a busy machine
      const names = await until(
        page,
        async () => {
          const n = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.png')) : [];
          return n.length === 18 && n;
        },
        20000,
      );
      check(names && names.includes('idle_00.png') && names.includes('attack_03.png'), `Export Frames as PNGs writes a file per frame, named by tag (${names ? `${names.length} files` : 'none'})`);
    });

    await part('the Tiled export', async () => {
      const tmx = path.join(profile, 'level.tmx');
      await answerSave(app, tmx);
      await menu('Pixel', 'Export for Tiled…');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      const map = (await waitForFile(page, tmx))?.toString() ?? '';
      const tsx = (await waitForFile(page, path.join(profile, 'level.tsx')))?.toString() ?? '';
      const tiles = await waitForFile(page, path.join(profile, 'level-tiles.png'));
      check(map.includes('<map ') && map.includes('source="level.tsx"') && /<data encoding="csv">/.test(map), 'Export for Tiled writes a Tiled map (.tmx)');
      check(tsx.includes('<tileset ') && tsx.includes('source="level-tiles.png"') && tiles?.subarray(1, 4).toString() === 'PNG', 'with its tileset (.tsx) and tile image');
    });

    await part('the bitmap font export', async () => {
      const fnt = path.join(profile, 'font.fnt');
      await answerSave(app, fnt);
      await menu('Pixel', 'Export Bitmap Font…');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      const text = (await waitForFile(page, fnt))?.toString() ?? '';
      const img = await waitForFile(page, path.join(profile, 'font.png'));
      check(text.startsWith('info face=') && text.includes('file="font.png"') && /char id=32 /.test(text) && img?.subarray(1, 4).toString() === 'PNG', 'Export Bitmap Font writes an AngelCode .fnt and its image');
    });

    await part('the Aseprite round trip', async () => {
      const saved = await frameState(page);
      // Aseprite files don't keep which layer was active, so compare the layer the art went on
      const drawnOn = await page.evaluate(() => window.__maginetic.doc.activeRaster.name);
      const file = path.join(profile, 'hero.aseprite');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await waitForFile(page, file);
      check(bytes?.readUInt16LE(4) === 0xa5e0 && bytes.readUInt16LE(6) === 18, `Save As writes an Aseprite file (${bytes ? `${bytes.length} bytes, ${bytes.readUInt16LE(6)} frames` : 'missing'})`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'hero.aseprite');
      const back = await frameState(page);
      check(same(back.pixels, saved.pixels) && same(back.durations, saved.durations) && same(back.tags, saved.tags), `the .aseprite reopens with every frame, duration and tag (${back.frames} frames, ${back.tags.length} tags)`);
      const s = await layerPixels(page, drawnOn);
      check(s.length === stroke.length, `and the same pixels on ${drawnOn} (${s.length} px)`);
    });

    await part('a seamless tile', async () => {
      await page.keyboard.press('Control+Alt+n');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .preset-item.tpl[data-tpl="tile16"]').click();
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await until(page, async () => {
        const x = await docInfo(page);
        return x?.w === 16 && x;
      });
      check(d && d.h === 16, `New from Game Template makes a seamless 16 x 16 tile (${d?.w} x ${d?.h})`);
      // in Tile Preview a stroke that runs off the right edge comes back in on the left
      await strokeDoc(page, 10.5, 8.5, 20.5, 8.5);
      const xs = new Set((await layerPixels(page)).map(([x]) => x));
      check(xs.has(15) && xs.has(0) && xs.has(3), `strokes wrap round at the tile's edges (x: ${[...xs].sort((a, b) => a - b).join(' ')})`);
    });
  } catch (err) {
    check(false, `game art stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 5. sprite tools ----------

/** The opaque pixels ("x,y", sorted) of a layer (by name, or the active one) on frame i; the playhead goes back after. */
const framePixels = (page, name, i) =>
  page.evaluate(([name, i]) => {
    const d = window.__maginetic.doc;
    const at = d.frameIndex;
    d.gotoFrame(i);
    const l = name ? d.layers.find((x) => x.name === name) : d.activeRaster;
    const { width: w, height: h } = l.canvas;
    const px = l.ctx.getImageData(0, 0, w, h).data;
    const out = [];
    for (let k = 0; k < w * h; k++) if (px[k * 4 + 3]) out.push(`${l.x + (k % w)},${l.y + Math.floor(k / w)}`);
    d.gotoFrame(at);
    return out.sort();
  }, [name, i]);

async function spriteTools() {
  console.log('\nsprite tools');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, name) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** Runs a command by typing into the command palette. */
  const palette = async (text) => {
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill(text);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cmdp-layer', { state: 'detached' });
  };
  const doc = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      if (!d) return null;
      const box = (k) => `${k.frame}:${k.x},${k.y},${k.w},${k.h}${k.pivot ? ` p${k.pivot.x},${k.pivot.y}` : ''}${k.center ? ` c${k.center.x},${k.center.y},${k.center.w},${k.center.h}` : ''}`;
      return {
        name: d.name,
        w: d.width,
        h: d.height,
        frames: d.frames.length,
        index: d.frameIndex,
        durations: d.frames.map((f) => f.duration),
        tags: d.tags.map((t) => ({ name: t.name, from: t.from, to: t.to, repeat: t.repeat ?? 0 })),
        layers: d.layers.map((l) => `${l.name}${l.reference ? ' (reference)' : ''}`),
        active: d.active?.name,
        slices: d.slices.map((s) => ({ name: s.name, keys: s.keys.map((k) => ({ frame: k.frame, x: k.x, y: k.y, w: k.w, h: k.h })), text: `${s.name} ${s.keys.map(box).join(' ')}` })),
      };
    });
  const goto = (i) => page.evaluate((i) => window.__maginetic.doc.gotoFrame(i), i);
  /** The key of a slice that applies on frame f (the last one at or before it). */
  const keyAt = (s, f) => s?.keys.filter((k) => k.frame <= f).pop();
  let attack = null;
  let swing = [];
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('the character creator', async () => {
      await page.locator('.welcome .btn', { hasText: 'New Character' }).click();
      await page.waitForSelector('.chr-dialog');
      await page.locator('.chr-dialog input.input[type="text"]').first().fill('Knight');
      await dialogButton('Next').click();
      await page.locator('.chr-dialog button', { hasText: /^Platformer$/ }).click();
      await dialogButton('Create Character').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await until(page, async () => {
        const x = await doc();
        return x?.name === 'Knight' && x;
      });
      const moves = ['idle', 'run', 'jump', 'fall', 'land', 'attack', 'hurt', 'death'];
      check(d && d.w === 32 && d.h === 32 && d.frames === 30, `New Character makes a 32 x 32 sprite with a frame for every pose (${d?.w} x ${d?.h}, ${d?.frames} frames)`);
      check(d && same(d.tags.map((t) => t.name), moves), `with a tag for each move of the Platformer set (${d?.tags.map((t) => t.name).join(', ')})`);
      const rep = Object.fromEntries((d?.tags ?? []).map((t) => [t.name, t.repeat]));
      check(rep.run === 0 && rep.attack === 1 && rep.death === 1, `run loops, and attack and death play once (repeat ${rep.run}, ${rep.attack}, ${rep.death})`);
      check(d && same([...d.layers].sort(), ['Body', 'Guides (reference)', 'Shadow']) && d.active === 'Body', `with a reference Guides layer, a Shadow and the Body, ready to draw on (${d?.layers.join(', ')}; on ${d?.active})`);
      attack = d.tags.find((t) => t.name === 'attack');
    });

    await part('the reference layer', async () => {
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.setActive(d.layers.find((l) => l.name === 'Body').id);
      });
      await strokeDoc(page, 15.5, 12.5, 15.5, 27.5);
      await strokeDoc(page, 11.5, 17.5, 19.5, 17.5);
      const r = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const opaque = (c) => {
          const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 3; i < px.length; i += 4) if (px[i]) n++;
          return n;
        };
        const g = d.layers.find((l) => l.name === 'Guides');
        const guides = opaque(g.canvas);
        const shown = opaque(d.renderFrame(0));
        g.visible = false;
        const hidden = opaque(d.renderFrame(0));
        g.visible = true;
        return { guides, shown, hidden };
      });
      check(r.guides > 0 && r.shown > 0 && r.shown === r.hidden, `frames render for export without the reference layer (${r.guides} guide px; ${r.shown} px with it shown, ${r.hidden} hidden)`);
    });

    await part('a hitbox from the command palette', async () => {
      await goto(attack.from + 2);
      await strokeDoc(page, 17.5, 13.5, 27.5, 13.5);
      swing = await framePixels(page, 'Body', attack.from + 2);
      await palette('new slice');
      await page.waitForSelector('.dialog');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await doc();
      const s = d.slices[0];
      const shown = (s?.keys ?? []).filter((k) => k.w > 0 && k.h > 0);
      check(d.slices.length === 1 && s.name.startsWith('hitbox') && shown.length === 1 && shown[0].frame === attack.from + 2, `New Slice makes a hitbox on just the strike frame (${s?.text})`);
      // fitted to the frame's own drawing: the ground shadow is the same on every frame, so it stays out
      const xs = swing.map((p) => +p.split(',')[0]);
      const ys = swing.map((p) => +p.split(',')[1]);
      const b = shown[0];
      const fits = swing.length > 0 && b && b.x === Math.min(...xs) && b.x + b.w === Math.max(...xs) + 1 && b.y === Math.min(...ys) && b.y + b.h === Math.max(...ys) + 1;
      check(fits, `fitted to what is drawn there, without the shared shadow (${b ? `${b.x},${b.y} ${b.w} x ${b.h}` : 'none'})`);
    });

    await part('Mirror Tag', async () => {
      const before = await doc();
      await goto(attack.from);
      await menu('Animation', 'Mirror Tag…');
      await page.waitForSelector('.dialog');
      await dialogButton('Mirror').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await doc();
      const copy = d.tags.find((t) => t.name !== 'attack' && t.name.startsWith('attack'));
      check(d.frames === 35 && copy && copy.from === 30 && copy.to === 34 && copy.repeat === 1 && d.index === 30, `Mirror Tag adds a mirrored attack after the last frame (${copy?.name}: frames ${copy ? `${copy.from + 1}-${copy.to + 1}` : '-'} of ${d.frames})`);
      const mirrored = await framePixels(page, 'Body', 32);
      const flipped = swing.map((p) => p.split(',').map(Number)).map(([x, y]) => `${31 - x},${y}`).sort();
      check(mirrored.length > 0 && same(mirrored, flipped), `with each pose flipped left to right (${mirrored.length} px)`);
      const a = keyAt(d.slices[0], attack.from + 2);
      const m = keyAt(d.slices[0], 32);
      check(a && m && m.w === a.w && m.x === 32 - (a.x + a.w) && m.y === a.y, `and the hitbox flipped with it (x ${a?.x} → ${m?.x})`);
      await page.keyboard.press('Control+z');
      const undone = await doc();
      check(undone.frames === 30 && same(undone.tags, before.tags) && same(undone.slices, before.slices), 'Ctrl+Z takes it all back in one step');
      await page.keyboard.press('Control+Shift+z');
      check((await doc()).frames === 35, 'and Ctrl+Shift+Z brings it back');
    });

    await part('a packed sprite sheet', async () => {
      const sheet = path.join(profile, 'knight.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .opt-group button', { hasText: /^Packed$/ }).click();
      await dialogButton('Export…').click();
      const png = await waitForFile(page, sheet);
      const json = JSON.parse((await waitForFile(page, path.join(profile, 'knight.json')))?.toString() ?? 'null');
      const frames = json ? Object.values(json.frames) : [];
      const spots = new Set(frames.map((f) => `${f.frame.x},${f.frame.y}`));
      check(png?.subarray(1, 4).toString() === 'PNG' && frames.length === 35 && spots.size < 35, `a Packed sheet stores repeated frames once (${frames.length} frames in ${spots.size} places)`);
      const f0 = frames[0];
      check(f0?.trimmed && f0.sourceSize.w === 32 && f0.spriteSourceSize.w < 32 && f0.spriteSourceSize.h < 32, `trimmed to what is drawn, leaving the reference layer out (${f0 ? `${f0.spriteSourceSize.w} x ${f0.spriteSourceSize.h} of 32 x 32` : 'missing'})`);
      const tags = Object.fromEntries((json?.meta.frameTags ?? []).map((t) => [t.name, t.repeat]));
      check(tags.attack === '1' && tags.run === undefined, `the JSON says attack plays once (repeat ${tags.attack})`);
      const hit = json?.meta.slices?.find((s) => s.name.startsWith('hitbox'));
      check(hit && hit.keys.some((k) => k.frame === attack.from + 2 && k.bounds.w > 0) && hit.keys.some((k) => k.frame === 32 && k.bounds.w > 0), `and lists the hitbox on its frames (${hit ? hit.keys.map((k) => `${k.frame + 1}${k.bounds.w ? '' : ' hidden'}`).join(', ') : 'missing'})`);
    });

    await part('a .mgn round trip', async () => {
      const before = await doc();
      const file = path.join(profile, 'knight.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      await waitForFile(page, file);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      const back = await until(page, async () => {
        const x = await doc();
        return x?.frames === 35 && x;
      });
      const text = (d) => d?.slices.map((s) => s.text);
      check(back && same(text(back), text(before)) && same(back.tags, before.tags) && same(back.layers, before.layers), `the .mgn keeps the slice, the tag repeats and the reference layer (${back?.slices.length} slice, ${back?.tags.length} tags)`);
    });

    await part('animated PNG and GIF round trips', async () => {
      const total = (await doc()).durations.reduce((a, b) => a + b, 0);
      const made = [];
      for (const [format, file] of [['Animated PNG', 'knight-anim.png'], ['GIF', 'knight-anim.gif']]) {
        const out = path.join(profile, file);
        await answerSave(app, out);
        await page.keyboard.press('Control+Alt+g');
        await page.waitForSelector('.dialog');
        await page.locator('.dialog .opt-group button', { hasText: new RegExp(`^${format}$`) }).click();
        await dialogButton('Export…').click();
        const bytes = await waitForFile(page, out);
        await page.waitForSelector('.dialog', { state: 'detached' });
        made.push([format, file, bytes]);
      }
      const [, , apng] = made[0];
      const actl = apng ? apng.indexOf('acTL') : -1;
      check(apng?.subarray(1, 4).toString() === 'PNG' && actl > 0 && apng.readUInt32BE(actl + 4) > 1, `Export Animation writes an animated PNG (${actl > 0 ? `${apng.readUInt32BE(actl + 4)} frames` : 'no animation'})`);
      check(made[1][2]?.subarray(0, 6).toString() === 'GIF89a', 'and an animated GIF');
      for (const [format, file] of made) {
        await answerOpen(app, path.join(profile, file));
        await page.keyboard.press('Control+o');
        const back = await until(page, async () => {
          const x = await doc();
          return x?.name === file && x;
        });
        const sum = back ? back.durations.reduce((a, b) => a + b, 0) : 0;
        check(back && back.frames > 1 && Math.abs(sum - total) <= back.frames * 10, `the ${format} opens again as frames with their timing (${back?.frames} frames, ${sum} of ${total} ms)`);
      }
    });

    await part('the view checks', async () => {
      const checks = () => page.evaluate(() => ({ ...window.__maginetic.view.checks }));
      await palette('flip view');
      const on = await until(page, async () => (await checks()).flip, 3000);
      await page.keyboard.press('Control+Shift+h');
      const off = await until(page, async () => !(await checks()).flip, 3000);
      check(on && off, `the Command Palette runs Flip View, and Ctrl+Shift+H turns it off (${on ? 'on' : 'not on'}, then ${off ? 'off' : 'still on'})`);
      for (const [keys, name] of [['Control+Shift+y', 'value'], ['Control+Alt+y', 'silhouette']]) {
        await page.keyboard.press(keys);
        const a = (await checks())[name];
        await page.keyboard.press(keys);
        const b = (await checks())[name];
        check(a && !b, `${keys.replace('Control', 'Ctrl').replace(/\+(\w)$/, (_, k) => `+${k.toUpperCase()}`)} turns the ${name} check on and off`);
      }
    });

    await part('Restore Pixel Size', async () => {
      const before = await frameState(page);
      await palette('scale 400%');
      const big = await until(page, async () => {
        const x = await doc();
        return x?.w === 128 && x;
      });
      check(big && big.h === 128, `Scale 400% (Hard Pixels) makes it ${big?.w} x ${big?.h}`);
      await menu('Image', 'Restore Pixel Size…');
      await page.waitForSelector('.rps-dialog');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const small = await until(page, async () => {
        const x = await doc();
        return x?.w === 32 && x;
      });
      const after = await frameState(page);
      check(small && small.h === 32 && same(after.pixels, before.pixels), `Restore Pixel Size finds the 4 px grid and shrinks every frame back (${small?.w} x ${small?.h})`);
    });

    await part('Align Frames', async () => {
      await page.keyboard.press('Home');
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await doc())?.index === 1);
      const first = await framePixels(page, null, 0);
      await page.keyboard.press('v');
      await strokeDoc(page, 15.5, 20.5, 18.5, 20.5);
      const moved = await framePixels(page, null, 1);
      check(moved.length === first.length && !same(moved, first), `the Move tool moves the copy of the first frame over (${moved.length} px)`);
      await menu('Animation', 'Align Frames…');
      await page.waitForSelector('.alf-dialog');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const aligned = await until(page, async () => {
        const p = await framePixels(page, null, 1);
        return same(p, first) && p;
      });
      check(aligned, 'Align Frames lines it up with the first frame again');
    });
  } catch (err) {
    check(false, `sprite tools stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 6. tutorials ----------

async function tutorials() {
  console.log('\ntutorials');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, name) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const doc = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      if (!d) return null;
      return {
        name: d.name,
        frames: d.frames.length,
        tags: d.tags.map((t) => `${t.name}:${t.from}-${t.to}`).join(' '),
        layers: d.layers.map((l) => `${l.name}${l.reference ? ' (reference)' : ''}`),
        slices: d.slices.map((s) => s.name),
        active: d.active?.name,
        docs: window.__maginetic.docs.length,
      };
    });
  const stepTitle = () => page.locator('.learn .learn-stitle').textContent();

  try {
    await part('the welcome screen', async () => {
      await page.locator('.welcome .preset', { hasText: 'Slime' }).waitFor();
      const names = await page.locator('.welcome .preset .preset-name').allTextContents();
      const want = ['Tutorials', 'Hero', 'Base Body', 'Slime'];
      check(want.every((n) => names.includes(n)), `the welcome screen offers the Tutorials and the starter characters (${want.filter((n) => names.includes(n)).join(', ')})`);
      await page.locator('.welcome .preset', { hasText: 'Slime' }).click();
      const d = await until(page, async () => {
        const x = await doc();
        return x?.name === 'Slime' && x;
      });
      check(d && d.frames === 4 && d.tags === 'idle:0-3' && d.active === 'Slime', `the slime opens with its idle tagged, on its own layer (${d?.frames} frames, ${d?.tags}, on ${d?.active})`);
    });

    await part('the Tutorials window', async () => {
      await page.keyboard.press('Shift+F1');
      await page.waitForSelector('.learn');
      const lessons = await page.locator('.learn .learn-lesson').count();
      check(lessons >= 13, `Shift+F1 opens the Tutorials (${lessons} lessons)`);
      const first = await stepTitle();
      const drawn = await page.evaluate(() =>
        [...document.querySelectorAll('.learn canvas.learn-px')].some((c) => {
          const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < g.length; i += 4) if (g[i]) return true;
          return false;
        }),
      );
      check(drawn, `its first step, "${first}", draws its pictures`);
      await page.locator('.learn .learn-foot .btn.primary').click();
      const second = await stepTitle();
      check(!!second && second !== first, `Next goes on to "${second}"`);
      await page.keyboard.press('ArrowLeft');
      check((await stepTitle()) === first, 'the Left arrow goes back');
    });

    await part('a lesson from the Tutorials menu', async () => {
      await menu('Tutorials', 'Attacks and hitboxes');
      await until(page, async () => (await page.locator('.learn .learn-ltitle').textContent()) === 'Attacks and hitboxes');
      await page.locator('.learn .learn-dot').nth(3).click();
      check((await stepTitle()) === 'Hitboxes and hurtboxes', 'the Tutorials menu opens a lesson, and its dots go to a step');
      const note = page.locator('.learn .learn-play').first();
      const a = await note.textContent();
      const b = await until(page, async () => {
        const t = await note.textContent();
        return t !== a && t;
      });
      check(!!b, `the attack plays in the window (${a}, then ${b})`);
      const before = (await doc())?.docs ?? 0;
      await page.locator('.learn .learn-try .btn', { hasText: 'Open the attack' }).click();
      const d = await until(page, async () => {
        const x = await doc();
        return x && x.docs > before && x;
      });
      check(d && d.frames === 6 && d.tags === 'attack:0-5' && d.slices.includes('hitbox') && d.slices.includes('hurtbox'), `Try it opens the attack as a document with its frames, tag and slices (${d?.frames} frames, ${d?.tags}, ${d?.slices.join(' and ')})`);
    });

    await part('the hero starter character', async () => {
      await page.locator('.menu-btn', { hasText: 'Tutorials' }).click();
      await page.getByRole('menuitem', { name: 'Starter Characters' }).click();
      await page.getByRole('menuitem', { name: 'Hero', exact: true }).click();
      const d = await until(page, async () => {
        const x = await doc();
        return x?.name === 'Hero' && x;
      });
      check(d && d.frames === 18 && d.tags === 'idle:0-3 walk:4-11 attack:12-17' && d.active === 'Hero', `Starter Characters › Hero has idle, walk and attack in one document (${d?.frames} frames, ${d?.tags}, on ${d?.active})`);
    });

    await part('a new character over the base body', async () => {
      await menu('File', 'New Character…');
      await page.waitForSelector('.chr-dialog');
      await page.locator('.chr-dialog [role=radio]', { hasText: 'New character' }).click();
      await page.locator('.chr-dialog .chr-sizes').getByRole('button', { name: '32', exact: true }).click();
      await page.locator('.chr-dialog [role=radio]', { hasText: 'Side' }).click();
      const base = page.locator('.chr-dialog .check', { hasText: 'Base body to draw over' });
      if (!(await base.evaluate((e) => e.classList.contains('on')))) await base.click();
      await dialogButton('Next').click();
      await dialogButton('Create Character').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await until(page, async () => {
        const x = await doc();
        return x?.layers.includes('Base Body (reference)') && x;
      });
      check(d && d.layers.indexOf('Base Body (reference)') === d.layers.indexOf('Body') - 1 && d.active === 'Body', `the character gets a see-through Base Body under Body (${d?.layers.join(', ')})`);
      const feet = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.layers.find((x) => x.name === 'Base Body');
        return d.frames.map((f) => {
          const c = l.cels.get(f.id).canvas;
          const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let low = -1;
          for (let k = 3; k < g.length; k += 4) if (g[k]) low = Math.floor((k - 3) / 4 / c.width);
          return low;
        });
      });
      check(feet.length > 0 && feet.every((y) => y === 29), `its feet stand on the ground line on all ${feet.length} frames (row ${[...new Set(feet)].join(', ')})`);
    });

    await part('the window remembers its place', async () => {
      await page.locator('.learn [aria-label="Close Tutorials"]').click();
      await page.waitForSelector('.learn', { state: 'detached' });
      await page.keyboard.press('Shift+F1');
      await page.waitForSelector('.learn');
      check((await stepTitle()) === 'Hitboxes and hurtboxes', 'closed and opened again, the Tutorials are back on the same step');
    });
  } catch (err) {
    check(false, `tutorials stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 7. drawing tools ----------

async function drawing() {
  console.log('\ndrawing tools');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, name) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const busy = () => page.evaluate(() => window.__maginetic.tool.busy);
  const set = (p) => new Set(p.map(([x, y]) => `${x},${y}`));
  /** Picks a tool of the shapes group the way a user would: U, then Shift+U until it comes round. */
  const shape = async (id) => {
    await page.keyboard.press('u');
    for (let i = 0; i < 8 && (await toolId()) !== id; i++) await page.keyboard.press('Shift+U');
    return (await toolId()) === id;
  };
  /** Ticks or clears a checkbox of the options bar. */
  const option = async (label, on) => {
    const box = page.locator('.optionsbar label.check', { hasText: label });
    if ((await box.evaluate((e) => e.classList.contains('on'))) !== on) await box.click();
  };
  /** Types into a number field of the options bar. */
  const number = async (label, v) => {
    const input = page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) }).locator('input.num');
    await input.fill(String(v));
    await input.press('Enter');
    await page.evaluate(() => document.activeElement?.blur());
  };
  /** Picks a choice from a dropdown of the options bar. */
  const choose = async (current, name) => {
    await page.locator('.optionsbar .dropdown', { hasText: current }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  /** Screen points for document points, once the view has stopped moving. */
  const screen = async (pts) => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = ''; i < 30; i++) {
      const now = await where();
      if (now === last) break;
      last = now;
      await page.waitForTimeout(60);
    }
    const box = await page.locator('.viewport').boundingBox();
    const s = await page.evaluate((pts) => pts.map(([x, y]) => window.__maginetic.view.toScreen(x, y)), pts);
    return s.map((p) => ({ x: box.x + p.x, y: box.y + p.y }));
  };
  const clickDoc = async (x, y) => {
    const [p] = await screen([[x, y]]);
    await page.mouse.click(p.x, p.y);
  };
  const dblclickDoc = async (x, y) => {
    const [p] = await screen([[x, y]]);
    await page.mouse.dblclick(p.x, p.y);
  };
  /** A freehand drag through document points. */
  const pathDoc = async (pts) => {
    const [first, ...rest] = await screen(pts);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 10 });
    await page.mouse.up();
  };
  /** Colours of the active layer at some pixels: R(ed), B(lue), K (black), ? (other) or . (empty). */
  const colours = async (keys) => {
    const px = new Map((await layerPixels(page)).map(([x, y, r, g, b]) => [`${x},${y}`, r > 200 && g < 60 && b < 60 ? 'R' : b > 200 && r < 60 && g < 60 ? 'B' : r + g + b < 30 ? 'K' : '?']));
    return keys.map((k) => px.get(k) ?? '.').join('');
  };
  /** Brushes kept in "My Brushes" of the brush library (IndexedDB). */
  const savedBrushes = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const req = indexedDB.open('maginetic-brushes');
          req.onerror = () => done(-1);
          req.onsuccess = () => {
            const db = req.result;
            try {
              const get = db.transaction('sets').objectStore('sets').get('my-brushes');
              get.onsuccess = () => done(get.result?.brushes.length ?? 0);
              get.onerror = () => done(-1);
            } catch {
              done(-1);
            } finally {
              db.close();
            }
          };
        }),
    );
  /** Pixels with a neighbour beside them and another above or below: doubled corners in a thin line. */
  const doubled = (p) => {
    const s = set(p);
    return p.filter(([x, y]) => (s.has(`${x - 1},${y}`) || s.has(`${x + 1},${y}`)) && (s.has(`${x},${y - 1}`) || s.has(`${x},${y + 1}`)));
  };
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('the polygon tool', async () => {
      check(await shape('shape-polygon'), 'Shift+U reaches the Polygon tool in the shapes group');
      await option('Anti-alias', false);
      for (const [x, y] of [
        [4, 4],
        [20, 4],
        [4, 20],
      ])
        await clickDoc(x + 0.5, y + 0.5);
      check(await busy(), 'the polygon stays open while corners are added');
      await clickDoc(4.5, 4.5);
      const p = await until(page, async () => !(await busy()) && (await layerPixels(page)));
      const inside = p && p.every(([x, y]) => x >= 4 && y >= 4 && x + y <= 24);
      check(p && p.length === 153 && inside, `clicking the first corner fills the triangle out to its edges (${p?.length} of 153 px)`);
      await page.keyboard.press('Control+z');
      check((await layerPixels(page)).length === 0, 'Ctrl+Z takes the whole polygon away');
      await page.keyboard.press('Control+Shift+z');
      check((await layerPixels(page)).length === 153, 'Ctrl+Shift+Z puts it back');
      await page.keyboard.press('Control+z');
    });

    await part('polygon outlines', async () => {
      await choose('Fill', 'Outline');
      await number('Outline', 1);
      for (const [x, y] of [
        [6, 6],
        [25, 9],
        [12, 26],
      ])
        await clickDoc(x + 0.5, y + 0.5);
      await page.keyboard.press('Enter');
      const p = await until(page, async () => !(await busy()) && (await layerPixels(page)));
      const s = set(p || []);
      check(p && p.length === 56 && !s.has('14,13') && s.has('6,6') && s.has('25,9') && s.has('12,26'), `Enter closes a 1 px outline through every corner, hollow inside (${p?.length} of 56 px)`);
      await page.keyboard.press('Control+z');
      await clickDoc(3.5, 3.5);
      await clickDoc(10.5, 3.5);
      await page.keyboard.press('Escape');
      check(!(await busy()) && (await layerPixels(page)).length === 0, 'Esc drops a polygon being drawn');
      await choose('Outline', 'Fill');
    });

    await part('rounded rectangles', async () => {
      check(await shape('shape-rect'), 'Shift+U comes round to the Rectangle tool');
      await option('Anti-alias', false);
      await number('Radius', 4);
      await strokeDoc(page, 4.5, 4.5, 19.5, 15.5);
      const p = await layerPixels(page);
      const s = set(p);
      const corner = !s.has('4,4') && !s.has('7,4') && s.has('8,4') && !s.has('5,5') && s.has('6,5') && !s.has('4,7') && s.has('4,8');
      const ends = !s.has('19,4') && s.has('15,4') && !s.has('19,15') && !s.has('4,15') && s.has('11,15');
      check(p.length === 160 && corner && ends, `a 16 x 12 rectangle with radius 4 rounds all four corners alike (${p.length} of 160 px)`);
      await page.keyboard.press('Control+z');
      await number('Radius', 0);
    });

    await part('the curve tool', async () => {
      check(await shape('shape-curve'), 'Shift+U reaches the Curve tool');
      await option('Anti-alias', false);
      await strokeDoc(page, 4.5, 24.5, 27.5, 24.5);
      check(await busy(), 'after its line is drawn the curve waits to be bent');
      await strokeDoc(page, 15.5, 4.5, 15.5, 4.5);
      check(await busy(), 'the first bend leaves it open for the second');
      await strokeDoc(page, 22.5, 6.5, 22.5, 6.5);
      const p = await until(page, async () => !(await busy()) && (await layerPixels(page)));
      const s = set(p || []);
      const top = p ? Math.min(...p.map(([, y]) => y)) : -1;
      check(p && s.has('4,24') && s.has('27,24') && top >= 8 && top <= 12, `the third drag applies a curve from end to end, bent up to row ${top}`);
      check(p && p.length > 30 && doubled(p).length === 0, `the pixel curve is 1 px thin with no doubled corners (${p?.length} px, ${p ? doubled(p).length : '?'} doubled)`);
      await page.keyboard.press('Control+z');
      check((await layerPixels(page)).length === 0, 'Ctrl+Z takes the curve away');
    });

    await part('the contour tool', async () => {
      check(await shape('shape-contour'), 'Shift+U reaches the Contour tool');
      await option('Anti-alias', false);
      await pathDoc([
        [6.5, 6.5],
        [25.5, 6.5],
        [25.5, 25.5],
        [6.5, 25.5],
      ]);
      const p = await layerPixels(page);
      check(p.length === 400 && set(p).has('15,15'), `a freehand loop is filled on release, closed back to its start (${p.length} of 400 px)`);
      await page.keyboard.press('Control+z');
    });

    await part('diagonal symmetry', async () => {
      await page.keyboard.press('b');
      check((await toolId()) === 'pencil', 'B goes back to the pencil');
      await page.locator('.optionsbar .sym-btn').click();
      await page.getByRole('menuitem', { name: 'Mirror Top Right / Bottom Left' }).click();
      await strokeDoc(page, 20.5, 3.5, 26.5, 3.5);
      let p = await layerPixels(page);
      let s = set(p);
      check(p.length === 14 && p.every(([x, y]) => s.has(`${y},${x}`)) && s.has('3,20') && s.has('3,26'), `with the \\ diagonal on, a pencil line at the top right is mirrored to the bottom left (${p.length} px)`);
      await page.keyboard.press('Control+z');
      await shape('shape-contour');
      await page.locator('.optionsbar .sym-btn').click();
      await page.getByRole('menuitem', { name: 'Mirror Top Left / Bottom Right' }).click();
      await pathDoc([
        [2.5, 2.5],
        [6.5, 2.5],
        [6.5, 6.5],
        [2.5, 6.5],
      ]);
      p = await layerPixels(page);
      s = set(p);
      check(p.length === 50 && p.every(([x, y]) => s.has(`${31 - y},${31 - x}`)) && s.has('29,29'), `shapes mirror too: a contour at the top left lands again at the bottom right (${p.length} px)`);
      await page.keyboard.press('Control+z');
      await page.locator('.optionsbar .sym-btn').click();
      await page.getByRole('menuitem', { name: 'Off', exact: true }).click();
    });

    await part('custom brushes', async () => {
      // a little two-colour pattern to make the brush from
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const tx = d.beginPixels(l, 'layer', { x: 0, y: 0, w: d.width, h: d.height }, 'Test paint');
        l.ctx.fillStyle = '#ff0000';
        l.ctx.fillRect(2 - l.x, 2 - l.y, 2, 1);
        l.ctx.fillRect(2 - l.x, 3 - l.y, 1, 1);
        l.ctx.fillStyle = '#0000ff';
        l.ctx.fillRect(4 - l.x, 2 - l.y, 1, 1);
        tx.commit();
      });
      await page.keyboard.press('m');
      await strokeDoc(page, 2.2, 2.2, 4.8, 3.8);
      await menu('Edit', 'Define Brush from Selection');
      await until(page, async () => (await toolId()) === 'pencil');
      const pick = page.locator('.optionsbar .brush-pick');
      const tip = await pick.getAttribute('data-tip');
      const sel = await page.evaluate(() => window.__maginetic.doc.selection.active);
      check(tip === 'Brush: Brush 1 (3 × 2)' && !sel && (await toolId()) === 'pencil', `Define Brush from Selection makes Brush 1 and goes to the pencil without the selection (${tip})`);
      check((await until(page, async () => (await savedBrushes()) === 1)) === true, 'the brush is kept in the brush library');

      await clickDoc(20.5, 20.5);
      let got = await colours(['19,20', '20,20', '21,20', '19,21', '20,21', '21,21']);
      check(got === 'RRBR..', `the pencil stamps the brush in its own colours (${got})`);
      await page.keyboard.press('Shift+X');
      await clickDoc(20.5, 26.5);
      got = await colours(['19,26', '20,26', '21,26', '19,27', '20,27', '21,27']);
      check(got === 'BRR..R', `Shift+X flips it horizontally (${got})`);
      await page.keyboard.press('Shift+Q');
      await clickDoc(10.5, 26.5);
      got = await colours(['10,25', '11,25', '10,26', '11,26', '10,27', '11,27']);
      check(got === '.B.RRR', `Shift+Q turns it a quarter turn clockwise (${got})`);
      check((await pick.getAttribute('data-tip')) === 'Brush: Brush 1 (2 × 3)', 'the brush picker shows it turned');

      await choose('Own colors', 'Tint');
      await clickDoc(26.5, 12.5);
      got = await colours(['26,11', '27,11', '26,12', '27,12', '26,13', '27,13']);
      check(got === '.K.KKK', `Tint paints it in the foreground colour (${got})`);
      await choose('Tint', 'Own colors');

      for (let i = 0; i < 3 && (await toolId()) !== 'brush'; i++) await page.keyboard.press('Shift+B');
      check((await toolId()) === 'brush', 'Shift+B moves to the brush, which paints with the same custom brush');
      await clickDoc(16.25, 16.25);
      got = await colours(['15,15', '16,15', '15,16', '16,16', '15,17', '16,17']);
      check(got === '.B.RRR', `the brush stamps it too (${got})`);
      await page.keyboard.press('e');
      await clickDoc(16.25, 16.25);
      got = await colours(['15,15', '16,15', '15,16', '16,16', '15,17', '16,17']);
      check(got === '......', `the eraser erases in the brush's shape (${got})`);

      await pick.click();
      await page.getByRole('menuitem', { name: 'Basic tip' }).click();
      check((await page.locator('.optionsbar .brush-pick').getAttribute('data-tip')) === 'Brush: Basic tip', 'Basic tip goes back to the round eraser');
      await page.locator('.optionsbar .brush-pick').click();
      await page.getByRole('menuitem', { name: 'Delete Brush' }).click();
      await page.locator('.menu').last().getByRole('menuitem', { name: 'My Brushes' }).click();
      await page.getByRole('menuitem', { name: 'Brush 1', exact: true }).click();
      await page.waitForSelector('.dialog');
      await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      check((await until(page, async () => (await savedBrushes()) === 0)) === true, 'Delete Brush removes it after asking');
    });

    await part('the pencil stabilizer', async () => {
      await page.keyboard.press('b');
      if ((await toolId()) !== 'pencil') await page.keyboard.press('Shift+B');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Control+d');
      await number('Smooth', 60);
      await strokeDoc(page, 2.5, 28.5, 29.5, 28.5);
      const p = await layerPixels(page);
      check(p.length === 28 && p.every(([, y]) => y === 28) && set(p).has('29,28'), `a smoothed pencil line still ends where the pointer let go (${p.length} of 28 px)`);
      await number('Smooth', 0);
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Control+d');
    });

    await part('shapes on a selection, a mask, locked transparency and a frame', async () => {
      await page.keyboard.press('m');
      await strokeDoc(page, 0.2, 0.2, 15.8, 31.8);
      await shape('shape-polygon');
      for (const [x, y] of [
        [2, 10],
        [29, 10],
        [29, 20],
      ])
        await clickDoc(x + 0.5, y + 0.5);
      await dblclickDoc(2.5, 20.5);
      let p = await until(page, async () => !(await busy()) && (await layerPixels(page)));
      check(p && p.length === 154 && p.every(([x]) => x < 16), `a polygon drawn across a selection only paints inside it, double-click finishing it (${p?.length} of 154 px)`);
      await page.keyboard.press('Control+d');

      await page.evaluate(() => {
        window.__maginetic.doc.activeRaster.alphaLocked = true;
        window.__maginetic.setFg({ r: 255, g: 0, b: 0 });
      });
      await shape('shape-contour');
      await pathDoc([
        [10.5, 5.5],
        [25.5, 5.5],
        [25.5, 25.5],
        [10.5, 25.5],
      ]);
      p = await layerPixels(page);
      const red = p.filter(([, , r, g]) => r > 200 && g < 60);
      check(p.length === 154 && red.length === 66, `with transparency locked a contour only recolours pixels already there (${red.length} of 66 recoloured, ${p.length} px)`);
      await page.keyboard.press('Control+z');
      await page.evaluate(() => {
        window.__maginetic.doc.activeRaster.alphaLocked = false;
        window.__maginetic.setFg({ r: 0, g: 0, b: 0 });
      });

      await page.locator('.menu-btn', { hasText: 'Layer' }).click();
      await page.getByRole('menuitem', { name: 'Layer Mask' }).click();
      await page.getByRole('menuitem', { name: 'Reveal All' }).click();
      await until(page, () => page.evaluate(() => !!window.__maginetic.doc.editMask));
      await shape('shape-curve');
      await strokeDoc(page, 2.5, 15.5, 13.5, 15.5);
      await page.keyboard.press('Enter');
      const m = await page.evaluate(() => {
        const l = window.__maginetic.doc.activeRaster;
        const d = l.mask.ctx.getImageData(0, 0, l.mask.canvas.width, l.mask.canvas.height).data;
        let hidden = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] === 0) hidden++;
        return hidden;
      });
      p = await layerPixels(page);
      check(m === 12 && p.length === 154, `on a layer mask a black curve hides pixels and leaves the layer alone (${m} hidden, ${p.length} px)`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      check(await page.evaluate(() => !window.__maginetic.doc.activeRaster.mask), 'Ctrl+Z takes the curve, then the mask, away');

      const before = await framePixels(page, null, 0);
      await page.evaluate(() => window.__maginetic.doc.addFrame(false));
      await shape('shape-contour');
      await pathDoc([
        [20.5, 2.5],
        [28.5, 2.5],
        [28.5, 8.5],
        [20.5, 8.5],
      ]);
      const f0 = await framePixels(page, null, 0);
      const f1 = await framePixels(page, null, 1);
      check(same(f0, before) && f1.length === 63, `on a second frame only that frame's cel changes (${f0.length} px on frame 1, ${f1.length} on frame 2)`);
    });

    await part('a pixel polygon closed at high zoom, and a locked layer', async () => {
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Control+d');
      await page.locator('.zoom-input').fill('1600');
      await page.locator('.zoom-input').press('Enter');
      await until(page, () => page.evaluate(() => window.__maginetic.view.zoom === 16));
      await page.evaluate(() => document.activeElement?.blur());
      await shape('shape-polygon');
      await option('Anti-alias', false);
      for (const [x, y] of [
        [12.5, 12.5],
        [20.5, 12.5],
        [20.5, 18.5],
      ])
        await clickDoc(x, y);
      // on the first corner's own pixel, but further from its middle than the 7 screen px a click closes by
      await clickDoc(12.08, 12.08);
      const n = await until(page, async () => !(await busy()) && (await layerPixels(page)).length);
      check(n > 0, `a click on the first corner's pixel closes a pixel polygon at 1600% (${n ? `${n} px` : 'still open'})`);
      if (await busy()) await page.keyboard.press('Escape');
      await page.evaluate(() => (window.__maginetic.doc.activeRaster.locked = true));
      for (const [x, y] of [
        [14.5, 14.5],
        [18.5, 14.5],
        [18.5, 18.5],
        [14.5, 18.5],
      ])
        await clickDoc(x, y);
      const warned = await page.locator('.toast', { hasText: 'is locked' }).count();
      await page.evaluate(() => (window.__maginetic.doc.activeRaster.locked = false));
      check(warned === 1, `corners clicked on a locked layer warn once, not once a click (${warned} shown)`);
    });

    await part('Free Transform with Pixel art (clean)', async () => {
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await page.keyboard.press('Control+d');
      // an 8 x 8 box: a black outline, red inside and a 2 x 1 blue highlight
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const fill = (c, x, y, w, h) => {
          l.ctx.fillStyle = c;
          l.ctx.fillRect(x - l.x, y - l.y, w, h);
        };
        fill('#000000', 4, 4, 8, 8);
        fill('#ff0000', 5, 5, 6, 6);
        fill('#0000ff', 6, 7, 2, 1);
        d.markPixels(null);
      });
      /** The active layer's pixels over their bounds, as rows of K(black), R(ed), B(lue), ? (another colour) and . (empty). */
      const grid = async () => {
        const p = await layerPixels(page);
        const xs = p.map(([x]) => x);
        const ys = p.map(([, y]) => y);
        const x0 = Math.min(...xs);
        const y0 = Math.min(...ys);
        const rows = Array.from({ length: Math.max(...ys) - y0 + 1 }, () => Array(Math.max(...xs) - x0 + 1).fill('.'));
        for (const [x, y, r, g, b] of p) rows[y - y0][x - x0] = r > 200 && g < 60 && b < 60 ? 'R' : b > 200 && r < 60 && g < 60 ? 'B' : r + g + b < 30 ? 'K' : '?';
        return rows.map((r) => r.join(''));
      };
      const before = await grid();
      /** Free Transform to pct % with Pixel art (clean): the live preview's size, then the result. */
      const resize = async (pct) => {
        await page.keyboard.press('Control+t');
        await until(page, async () => (await toolId()) === 'transform');
        const current = (await page.locator('.optionsbar .dropdown').filter({ hasText: /Smooth|Nearest|Pixel art/ }).first().textContent()).trim();
        if (current !== 'Pixel art (clean)') await choose(current, 'Pixel art (clean)');
        await number('W', pct);
        await number('H', pct);
        // the preview is worked out a frame after each change, so wait for the one at the new size
        const n = Math.round((8 * pct) / 100);
        const preview = await until(page, () =>
          page.evaluate((n) => {
            const r = window.__maginetic.doc.live?.result;
            return r && r.canvas.width === n && r.canvas.height === n && [n, n];
          }, n),
        );
        await page.keyboard.press('Enter');
        await until(page, async () => (await toolId()) !== 'transform');
        return { preview, after: await grid() };
      };
      const up = await resize(150);
      const g = up.after;
      const ring = g.length === 12 && g[0] === 'K'.repeat(12) && g[11] === 'K'.repeat(12) && g.slice(1, 11).every((r) => /^KR*?[RB]*R*K$/.test(r) && !r.slice(1, 11).includes('K'));
      const blue = g.join('').split('B').length - 1;
      check(same(up.preview, [12, 12]), `Pixel art (clean) shows the result while transforming (${up.preview?.join(' x ')} preview at 150%)`);
      check(ring && !g.join('').includes('?'), `at 150% the 8 x 8 box comes out 12 x 12 with its outline still one pixel wide and no new colours (${g.join(' ')})`);
      check(blue === 3 || blue === 6, `and its 2 x 1 highlight grows by half, to ${blue} px`);
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'Ctrl+Z puts the box back as it was');
      const down = await resize(50);
      const d = down.after;
      check(
        same(down.preview, [4, 4]) && d.length === 4 && d[0] === 'KKKK' && d[3] === 'KKKK' && /^K[RB]{2}K$/.test(d[1]) && /^K[RB]{2}K$/.test(d[2]) && d.join('').includes('B'),
        `at 50% it comes out 4 x 4 with the outline ring whole and the highlight kept (${d.join(' ')})`,
      );
      await page.keyboard.press('Control+z');
    });
  } catch (err) {
    check(false, `drawing tools stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 8. cels and text ----------

async function celsText() {
  console.log('\ncels and text');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** Runs a command by typing into the command palette. */
  const palette = async (text) => {
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill(text);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cmdp-layer', { state: 'detached' });
  };
  /** Types a number into a field of the options bar, by its label, and presses Enter. */
  const setOpt = async (label, v) => {
    const f = page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) }).locator('input.num');
    await f.fill(String(v));
    await f.press('Enter');
  };
  const optValue = (label) => page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) }).locator('input.num').inputValue();
  /** Picks a colour by its hex code in the colour picker the button opens. */
  const pickHex = async (button, hex) => {
    await button.click();
    await page.waitForSelector('.dialog .cp-hex');
    await page.locator('.dialog .cp-hex').fill(hex);
    await page.locator('.dialog .cp-hex').press('Enter');
    await dialogButton('OK').click();
    await page.waitForSelector('.dialog', { state: 'detached' });
  };
  /** Clicks a document pixel once the view has stopped moving. */
  const clickDoc = async (x, y) => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = ''; i < 30; i++) {
      const now = await where();
      if (now === last) break;
      last = now;
      await page.waitForTimeout(60);
    }
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x + 0.5, y + 0.5]);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  /** Waits for the on-canvas text editor to take the keyboard. */
  const editor = async () => {
    await page.waitForSelector('textarea.text-editor');
    await page.waitForFunction(() => document.activeElement?.classList.contains('text-editor'));
  };
  /** Finishes typing with Esc. */
  const commitText = async () => {
    await page.locator('textarea.text-editor').focus();
    await page.keyboard.press('Escape');
    await page.waitForSelector('textarea.text-editor', { state: 'detached' });
  };
  const typeTool = async () => {
    await page.keyboard.press('t');
    await until(page, async () => (await info())?.tool === 'text');
  };
  /** The type layer (else the active layer): its type, place, mask and cel opacity on every frame, and the slices. */
  const info = () =>
    page.evaluate(() => {
      const a = window.__maginetic;
      const d = a.doc;
      if (!d) return null;
      const l = d.layers.find((x) => x.kind === 'text') ?? d.active;
      const r = l && l.kind !== 'adjustment' ? l : null;
      const textOn = (f) => (!r ? null : f.id === d.loadedFrameId || !r.animated ? r.text : (r.cels.get(f.id)?.text ?? null));
      const box = (k) => (k.w && k.h ? [k.x, k.y, k.w, k.h] : null);
      return {
        name: d.name,
        w: d.width,
        h: d.height,
        frames: d.frames.length,
        index: d.frameIndex,
        layers: d.layers.map((x) => x.name),
        tool: a.tool.id,
        opts: { ...a.tool.opts },
        layer: l?.name,
        kind: l?.kind,
        text: r?.text ? { ...r.text, color: undefined } : null,
        outlines: d.frames.map((f) => textOn(f)?.outline ?? null),
        box: r ? [r.x, r.y, r.canvas.width, r.canvas.height] : null,
        mask: r?.mask ? [r.mask.canvas.width, r.mask.canvas.height] : null,
        cels: r ? d.frames.map((_, i) => Math.round(d.celOpacityAt(r, i) * 1000) / 1000) : [],
        slices: d.slices.map((s) => ({ name: s.name, boxes: d.frames.map((_, i) => { const k = s.keys.filter((q) => q.frame <= i).pop(); return k ? box(k) : null; }) })),
      };
    });
  /** The type layer's own pixels by colour (letters black, outline red, shadow blue), with checks of their shape. */
  const textPixels = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((x) => x.kind === 'text') ?? d.active;
      const { width: w, height: h } = l.canvas;
      const px = l.ctx.getImageData(0, 0, w, h).data;
      const r = l.text?.outline ?? 0;
      const sx = l.text?.shadow ? l.text.shadowX : 0;
      const sy = l.text?.shadow ? l.text.shadowY : 0;
      const kind = (x, y) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return '';
        const i = (y * w + x) * 4;
        if (!px[i + 3]) return '';
        const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
        return c === 0 ? 'letter' : c === 0xff0000 ? 'outline' : c === 0x0000ff ? 'shadow' : 'other';
      };
      const around = (x, y, k) => {
        const s = [];
        for (let dy = -k; dy <= k; dy++) for (let dx = -k; dx <= k; dx++) if (dx || dy) s.push(kind(x + dx, y + dy));
        return s;
      };
      const out = { letter: 0, outline: 0, shadow: 0, other: 0, partial: 0, open: 0, loose: 0, stray: 0, sample: {} };
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const k = kind(x, y);
          if (!k) continue;
          out[k]++;
          if (px[(y * w + x) * 4 + 3] !== 255) out.partial++;
          out.sample[k] ??= [l.x + x, l.y + y];
          // the outline closes round every letter and stays next to them; the shadow is the letters and outline moved
          if (k === 'letter' && r && around(x, y, 1).includes('')) out.open++;
          if (k === 'outline' && !around(x, y, r).includes('letter')) out.loose++;
          if (k === 'shadow' && !['letter', 'outline'].includes(kind(x - sx, y - sy))) out.stray++;
        }
      }
      return out;
    });
  /** Frame i flattened: the pixel at (x, y) as [r, g, b, a]. */
  const pixelAt = (i, [x, y]) => page.evaluate(([i, x, y]) => [...window.__maginetic.doc.renderFrame(i).getContext('2d').getImageData(x, y, 1, 1).data], [i, x, y]);
  const opaqueOn = (i) =>
    page.evaluate((i) => {
      const c = window.__maginetic.doc.renderFrame(i);
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let k = 3; k < px.length; k += 4) if (px[k]) n++;
      return n;
    }, i);
  const near = (a, b, d = 2) => Math.abs(a - b) <= d;
  const cell = (i) => page.locator(`.timeline .tl-cell[data-i="${i}"]`);
  const toFrame = async (i) => {
    await cell(i).click();
    await until(page, async () => (await info())?.index === i);
  };
  /** Sets the opacity in the open Cel Properties dialog and presses Enter (OK). */
  const celOpacity = async (pct) => {
    await page.waitForSelector('.dialog input.num');
    await page.locator('.dialog input.num').fill(String(pct));
    await page.locator('.dialog input.num').press('Enter');
    await page.waitForSelector('.dialog', { state: 'detached' });
  };
  let letter = null;
  let first = null;
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('a type layer with an outline', async () => {
      await page.locator('.welcome .btn.preset', { hasText: 'Sprite' }).filter({ hasText: '64×64' }).click();
      await until(page, async () => (await info())?.w === 64);
      await typeTool();
      await setOpt('Size', 16);
      await page.locator('.optionsbar label.check', { hasText: 'Smooth' }).click();
      await setOpt('Outline', 1);
      await pickHex(page.locator('.optionsbar .swatch-btn').first(), 'ff0000');
      const o = (await info()).opts;
      check(o.outline === 1 && o.outlineColor === '#ff0000' && o.antialias === false && o.size === 16, `the Type tool's options bar sets a 1 px red outline on crisp text (${o.outline} px ${o.outlineColor})`);
      await clickDoc(8, 40);
      await editor();
      await page.keyboard.type('HI');
      await commitText();
      const s = await info();
      const p = await textPixels();
      check(s.kind === 'text' && s.text?.outline === 1 && s.text?.outlineColor === '#ff0000' && s.layers.length === 2, `typing makes a type layer that keeps its outline (${s.layer}: ${s.text?.outline} px ${s.text?.outlineColor})`);
      check(p.letter > 10 && p.outline > p.letter / 2 && p.open === 0 && p.loose === 0 && p.partial === 0 && p.other === 0, `the outline goes all round the letters, outside them, with no soft pixels (${p.letter} letter px, ${p.outline} outline px)`);
      letter = p.sample.letter;
      first = p;
      await page.keyboard.press('Control+z');
      const undone = await info();
      await page.keyboard.press('Control+Shift+z');
      const redone = await info();
      const again = await textPixels();
      check(undone.layers.length === 1 && redone.kind === 'text' && again.outline === p.outline && again.letter === p.letter, 'Ctrl+Z takes the type layer away and Ctrl+Shift+Z brings it back, outline and all');
    });

    await part('a wider outline and a drop shadow', async () => {
      const before = await info();
      await clickDoc(...letter);
      await editor();
      const shown = await optValue('Outline');
      check(shown === '1', `clicking the text shows its outline in the options bar (${shown} px)`);
      await setOpt('Outline', 2);
      const wider = await info();
      check(wider.text.outline === 2 && wider.box[2] === before.box[2] + 2 && wider.box[0] === before.box[0] - 1, `a 2 px outline re-renders the text with room for it (${before.box[2]} → ${wider.box[2]} px wide)`);
      await page.locator('.optionsbar label.check', { hasText: 'Shadow' }).click();
      await pickHex(page.locator('.optionsbar .swatch-btn').nth(1), '0000ff');
      await setOpt('X', 2);
      await setOpt('Y', 2);
      await commitText();
      const s = await info();
      const p = await textPixels();
      check(s.text.shadow === true && s.text.shadowX === 2 && s.text.shadowY === 2 && s.text.shadowColor === '#0000ff', `the shadow is kept with the text (${s.text.shadowX}, ${s.text.shadowY} ${s.text.shadowColor})`);
      check(p.letter === first.letter && p.shadow > 0 && p.stray === 0 && p.open === 0 && p.loose === 0 && p.partial === 0, `the shadow is the letters and outline moved 2 px down and right, under them (${p.shadow} shadow px)`);
      await page.keyboard.press('Control+z');
      const undone = await info();
      await page.keyboard.press('Control+Shift+z');
      const redone = await info();
      check(undone.text.outline === 1 && !undone.text.shadow && same(undone.box, before.box) && redone.text.outline === 2 && redone.text.shadow, 'Ctrl+Z puts the 1 px outline back without a shadow, Ctrl+Shift+Z the new look');
    });

    await part('a type layer with a mask', async () => {
      await page.locator('.layers-foot .icon-btn').first().click();
      const masked = await until(page, async () => {
        const x = await info();
        return x.mask && x;
      });
      check(masked && masked.kind === 'text' && same(masked.mask, masked.box.slice(2)), `Add Layer Mask gives the type layer a mask (${masked?.mask?.join(' x ')})`);
      const before = await opaqueOn(0);
      await clickDoc(...letter);
      await editor();
      await page.keyboard.press('End');
      await page.keyboard.type('I');
      await commitText();
      const s = await info();
      const after = await opaqueOn(0);
      const at = (await textPixels()).sample.letter;
      check(s.text.text === 'HII' && same(s.mask, s.box.slice(2)) && after > before, `typing more keeps the mask over the whole text, so the new letter shows (${s.mask?.join(' x ')} mask; ${before} → ${after} px)`);
      check(same(at, letter), `and the text stays where it was, though the mask made its layer bigger (first letter pixel at ${at})`);
      await page.keyboard.press('Control+z');
      const undone = await info();
      const undonePx = await opaqueOn(0);
      await page.keyboard.press('Control+Shift+z');
      const redone = await info();
      check(undone.text.text === 'HI' && same(undone.mask, masked.mask) && undonePx === before && redone.text.text === 'HII' && same(redone.mask, s.mask), 'undo and redo bring back the text with its mask');
    });

    await part('an adjustment layer over outlined text', async () => {
      const p = await textPixels();
      await menu('Layer', 'New Adjustment Layer', 'Invert');
      await until(page, async () => (await info()).layers.length === 3);
      const [l, o, s] = [await pixelAt(0, p.sample.letter), await pixelAt(0, p.sample.outline), await pixelAt(0, p.sample.shadow)];
      check(same(l, [255, 255, 255, 255]) && same(o, [0, 255, 255, 255]) && same(s, [255, 255, 0, 255]), `an Invert adjustment layer inverts the letters, outline and shadow under it (${l.slice(0, 3)} / ${o.slice(0, 3)} / ${s.slice(0, 3)})`);
      await page.keyboard.press('Control+z');
      check((await info()).layers.length === 2, 'Ctrl+Z removes the adjustment layer');
    });

    await part('Free Transform of outlined text', async () => {
      const before = await textPixels();
      const s0 = await info();
      await page.keyboard.press('Control+t');
      await until(page, async () => (await info()).tool === 'transform');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      const kind = await until(page, async () => {
        const x = await page.evaluate(() => window.__maginetic.doc.active.kind);
        return x === 'raster' && x;
      });
      const toast = await page.locator('.toast', { hasText: 'converted to pixels' }).count();
      const after = await page.evaluate(() => {
        const l = window.__maginetic.doc.active;
        const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
        const n = { red: 0, blue: 0, black: 0, at: null };
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] !== 255) continue;
          const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
          if (c === 0xff0000) n.red++;
          else if (c === 0x0000ff) n.blue++;
          else if (c === 0) {
            n.black++;
            const k = i / 4;
            n.at ??= [l.x + (k % l.canvas.width), l.y + Math.floor(k / l.canvas.width)];
          }
        }
        return n;
      });
      check(kind === 'raster' && toast > 0, 'Free Transform turns the type layer into pixels, and says so');
      check(after.red === before.outline && after.blue === before.shadow && after.black === before.letter && same(after.at, [before.sample.letter[0] + 1, before.sample.letter[1]]), `with its outline and shadow, moved 1 px right (${after.red} outline px, ${after.blue} shadow px)`);
      await page.keyboard.press('Control+z');
      const back = await info();
      check(back.kind === 'text' && back.text.outline === 2 && same(back.box, s0.box), 'Ctrl+Z makes it editable type again');
    });

    await part('cel opacity', async () => {
      await page.keyboard.press('Alt+n');
      await page.keyboard.press('Alt+n');
      const s0 = await until(page, async () => {
        const x = await info();
        return x.frames === 3 && x;
      });
      check(same(s0.cels, [1, 1, 1]) && same(s0.outlines, [2, 2, 2]), `New Frame copies the outlined text onto each frame (${s0.frames} frames, outlines ${s0.outlines.join(', ')})`);
      await toFrame(1);
      await menu('Animation', 'Cel Properties…');
      await celOpacity(50);
      const s = await info();
      const alphas = [(await pixelAt(0, letter))[3], (await pixelAt(1, letter))[3], (await pixelAt(2, letter))[3]];
      check(same(s.cels, [1, 0.5, 1]), `Animation › Cel Properties sets this frame's cel to 50% (${s.cels.join(', ')})`);
      check(alphas[0] === 255 && near(alphas[1], 128) && alphas[2] === 255, `and frame 2 shows at half strength (alpha ${alphas.join(', ')})`);
      const chips = await page.locator('.tl-celrow .tl-cel').allTextContents();
      const meta = await page.evaluate(() => document.querySelector('.layer-row.active .lr-meta')?.textContent ?? '');
      check(same(chips, ['', '50%', '']) && meta.includes('Cel 50%'), `the timeline and the Layers panel show it (${chips.map((c) => c || '-').join(' ')}; "${meta}")`);
      await page.keyboard.press('Control+z');
      const undone = (await info()).cels;
      await page.keyboard.press('Control+Shift+z');
      const redone = (await info()).cels;
      check(same(undone, [1, 1, 1]) && same(redone, [1, 0.5, 1]), 'Ctrl+Z and Ctrl+Shift+Z undo and redo it');

      await page.locator('.tl-celrow .tl-cel').nth(2).dblclick();
      await celOpacity(25);
      const t = await info();
      check(same(t.cels, [1, 0.5, 0.25]) && t.index === 2, `double-clicking a cel in the timeline opens Cel Properties for it (${t.cels.join(', ')})`);

      // each frame's text is its own
      await typeTool();
      await clickDoc(...letter);
      await editor();
      await setOpt('Outline', 3);
      await commitText();
      const outlines = (await info()).outlines;
      check(same(outlines, [2, 2, 3]), `an outline changed on frame 3 stays on that frame (${outlines.join(', ')} px)`);

      await toFrame(0);
      await cell(2).click({ modifiers: ['Shift'] });
      await menu('Animation', 'Cel Properties…');
      await page.waitForSelector('.dialog .form-hint');
      const hint = await page.locator('.dialog .form-hint').textContent();
      await celOpacity(80);
      const all = (await info()).cels;
      await page.keyboard.press('Control+z');
      const back = (await info()).cels;
      check(hint.includes('frames 1–3') && same(all, [0.8, 0.8, 0.8]) && same(back, [1, 0.5, 0.25]), `with frames 1–3 selected it changes them all as one step (${all.join(', ')}, then ${back.join(', ')})`);
      await toFrame(1);
    });

    await part('cel opacity with a mask and an adjustment layer', async () => {
      await menu('Layer', 'New Adjustment Layer', 'Invert');
      await until(page, async () => (await info()).layers.length === 3);
      const [a, b] = [await pixelAt(0, letter), await pixelAt(1, letter)];
      check(same(a, [255, 255, 255, 255]) && b.slice(0, 3).every((v) => v >= 250) && near(b[3], 128), `the masked type layer at 50% on frame 2 inverts to half-strength white (${a} / ${b})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await info()).layers.length === 2);
    });

    let slices = null;
    await part('slices: new, duplicate, copy and paste boxes', async () => {
      await toFrame(1);
      const newSlice = async (kind, [x, y, w, h]) => {
        await menu('Pixel', 'Slices', 'New Slice…');
        await page.waitForSelector('.dialog .slc-xywh');
        if (kind) await page.locator('.dialog button', { hasText: new RegExp(`^${kind}$`) }).click();
        const f = page.locator('.dialog .slc-xywh input.num');
        for (const [i, v] of [x, y, w, h].entries()) {
          await f.nth(i).fill(String(v));
          await f.nth(i).press('Tab');
        }
        await dialogButton('Create').click();
        await page.waitForSelector('.dialog', { state: 'detached' });
      };
      await newSlice(null, [4, 6, 10, 8]);
      await newSlice('Hurtbox', [20, 30, 12, 16]);
      let s = await info();
      check(same(s.slices.map((x) => x.name), ['hitbox', 'hurtbox']) && same(s.slices[0].boxes, [null, [4, 6, 10, 8], null]) && same(s.slices[1].boxes[2], [20, 30, 12, 16]), `New Slice makes a hitbox on frame 2 only and a hurtbox on every frame (${s.slices.map((x) => x.name).join(', ')})`);

      // two slices and none picked yet: the command asks which
      await menu('Pixel', 'Slices', 'Duplicate Slice');
      await page.waitForSelector('.dialog .dropdown');
      await page.locator('.dialog .dropdown').click();
      await menuItem('hurtbox').click();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      s = await info();
      check(same(s.slices.map((x) => x.name), ['hitbox', 'hurtbox', 'hurtbox copy']) && same(s.slices[2].boxes, s.slices[1].boxes), `Duplicate Slice copies the hurtbox with its boxes (${s.slices.map((x) => x.name).join(', ')})`);
      await page.keyboard.press('Control+z');
      const undone = (await info()).slices.length;
      await page.keyboard.press('Control+Shift+z');
      check(undone === 2 && (await info()).slices.length === 3, 'and Ctrl+Z / Ctrl+Shift+Z undo and redo it');

      await menu('Pixel', 'Slices', 'Slices…');
      await page.waitForSelector('.slc-dlg');
      const item = (name) => page.locator('.slc-item', { has: page.locator('.slc-name', { hasText: new RegExp(`^${name}$`) }) });
      await item('hurtbox').click();
      await page.locator('.slc-list-btns button', { hasText: 'Duplicate' }).click();
      await item('hurtbox').click();
      await page.locator('.slc-props button', { hasText: 'This frame only' }).click();
      const x = page.locator('.slc-props .slc-xywh input.num').first();
      await x.fill('40');
      await x.press('Tab');
      await page.locator('.slc-props button', { hasText: 'Copy Box' }).click();
      await page.locator('.slc-nav button', { hasText: '▶' }).click();
      await page.locator('.slc-props button', { hasText: 'Paste Box' }).click();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      s = await info();
      const hurt = s.slices.find((q) => q.name === 'hurtbox');
      check(same(s.slices.map((q) => q.name), ['hitbox', 'hurtbox', 'hurtbox copy 2', 'hurtbox copy']), `the Slices dialog duplicates a slice too (${s.slices.map((q) => q.name).join(', ')})`);
      check(same(hurt?.boxes.map((b) => b?.[0]), [20, 40, 40]), `Copy Box and Paste Box carry a box from frame 2 to frame 3 (x ${hurt?.boxes.map((b) => b?.[0]).join(', ')})`);
      await page.keyboard.press('Control+z');
      const before = await info();
      await page.keyboard.press('Control+Shift+z');
      check(before.slices.length === 3 && same(before.slices[1].boxes.map((b) => b?.[0]), [20, 20, 20]) && (await info()).slices.length === 4, "the dialog's changes undo and redo as one step");

      // the commands act on the slice picked last in the dialog
      await toFrame(1);
      await menu('Pixel', 'Slices', 'Copy Slice Box');
      await toFrame(0);
      await menu('Pixel', 'Slices', 'Paste Slice Box');
      const pasted = (await info()).slices.find((q) => q.name === 'hurtbox');
      await page.keyboard.press('Control+z');
      const unpasted = (await info()).slices.find((q) => q.name === 'hurtbox');
      check(same(pasted.boxes.map((b) => b?.[0]), [40, 40, 40]) && same(unpasted.boxes.map((b) => b?.[0]), [20, 40, 40]), `Copy Slice Box and Paste Slice Box do it from the menu (x ${pasted.boxes.map((b) => b?.[0]).join(', ')}), and Ctrl+Z undoes it`);
      slices = (await info()).slices;
    });

    await part('slices follow the whole image', async () => {
      if (!slices) throw new Error('no slices to follow');
      const moved = (fn) => slices.map((s) => ({ name: s.name, boxes: s.boxes.map((b) => (b ? fn(b) : null)) }));
      const now = async () => (await info()).slices;
      const tryIt = async (what, run, fn, size) => {
        await run();
        const want = moved(fn);
        const got = await until(page, async () => {
          const x = await now();
          return same(x, want) && x;
        }, 3000);
        const d = await info();
        const shown = (got ?? d.slices).find((s) => s.name === 'hitbox').boxes.map((b) => (b ? b.join(',') : '-')).join(' ');
        check(got && (!size || (d.w === size[0] && d.h === size[1])), `${what} moves the slices with the sprite, hidden keys staying hidden (hitbox ${shown})`);
        await page.keyboard.press('Control+z');
        const back = await until(page, async () => same(await now(), slices), 3000);
        if (!back) check(false, `Ctrl+Z puts the slices back after ${what}`);
      };
      await tryIt('Flip Canvas Horizontal', () => menu('Image', 'Image Rotation', 'Flip Canvas Horizontal'), ([x, y, w, h]) => [64 - x - w, y, w, h]);
      await tryIt('Rotate 90° clockwise', () => menu('Image', 'Image Rotation', '90° Clockwise'), ([x, y, w, h]) => [64 - y - h, x, h, w]);
      await tryIt('Scale 400%', () => palette('scale 400%'), ([x, y, w, h]) => [x * 4, y * 4, w * 4, h * 4], [256, 256]);
      await tryIt(
        'Canvas Size (bottom right anchor)',
        async () => {
          await page.keyboard.press('Control+Alt+c');
          await page.waitForSelector('.dialog .anchor-grid');
          const f = page.locator('.dialog input.num');
          await f.nth(0).fill('80');
          await f.nth(0).press('Tab');
          await f.nth(1).fill('72');
          await f.nth(1).press('Tab');
          await page.locator('.dialog .anchor-grid .anchor').nth(8).click();
          await dialogButton('OK').click();
          await page.waitForSelector('.dialog', { state: 'detached' });
        },
        ([x, y, w, h]) => [x + 16, y + 8, w, h],
        [80, 72],
      );
      const trim = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        let x0 = Infinity;
        let y0 = Infinity;
        for (let i = 0; i < d.frames.length; i++) {
          const px = d.renderFrame(i).getContext('2d').getImageData(0, 0, d.width, d.height).data;
          for (let k = 0; k < d.width * d.height; k++) {
            if (!px[k * 4 + 3]) continue;
            x0 = Math.min(x0, k % d.width);
            y0 = Math.min(y0, Math.floor(k / d.width));
          }
        }
        return [x0, y0];
      });
      await tryIt('Trim', () => menu('Image', 'Trim', 'Trim Transparent Pixels'), ([x, y, w, h]) => [x - trim[0], y - trim[1], w, h]);
    });

    let saved = null;
    await part('exports draw each cel with its opacity', async () => {
      await toFrame(0);
      saved = await info();
      const sheet = path.join(profile, 'cels-sheet.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      await waitForFile(page, sheet);
      const json = JSON.parse((await waitForFile(page, path.join(profile, 'cels-sheet.json')))?.toString() ?? 'null');
      await page.waitForSelector('.dialog', { state: 'detached' });
      const frames = json ? Object.values(json.frames) : [];
      await answerOpen(app, sheet);
      await page.keyboard.press('Control+o');
      await until(page, async () => (await info())?.name === 'cels-sheet.png');
      const inSheet = [];
      for (const f of frames) inSheet.push((await pixelAt(0, [f.frame.x + letter[0] - f.spriteSourceSize.x, f.frame.y + letter[1] - f.spriteSourceSize.y]))[3]);
      check(frames.length === 3 && inSheet[0] === 255 && near(inSheet[1], 128) && near(inSheet[2], 64), `the sprite sheet draws each frame's cel at its opacity (alpha ${inSheet.join(', ')})`);
      await page.keyboard.press('Control+w');
      await until(page, async () => (await info())?.name === saved.name);

      const anim = path.join(profile, 'cels-anim.png');
      await answerSave(app, anim);
      await page.keyboard.press('Control+Alt+g');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .opt-group button', { hasText: /^Animated PNG$/ }).click();
      await dialogButton('Export…').click();
      await waitForFile(page, anim);
      await page.waitForSelector('.dialog', { state: 'detached' });
      await answerOpen(app, anim);
      await page.keyboard.press('Control+o');
      const back = await until(page, async () => {
        const x = await info();
        return x?.name === 'cels-anim.png' && x;
      });
      const inAnim = [];
      for (let i = 0; i < (back?.frames ?? 0); i++) inAnim.push((await pixelAt(i, letter))[3]);
      check(inAnim.length === 3 && inAnim[0] === 255 && near(inAnim[1], 128) && near(inAnim[2], 64), `so does the animated PNG (alpha ${inAnim.join(', ')})`);
      await page.keyboard.press('Control+w');
      await until(page, async () => (await info())?.name === saved.name);
    });

    await part('a .mgn round trip', async () => {
      const file = path.join(profile, 'cels.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      await waitForFile(page, file);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      const back = await until(page, async () => {
        const x = await info();
        return x?.name === 'cels.mgn' && x;
      });
      check(back && same(back.cels, [1, 0.5, 0.25]) && same(back.outlines, [2, 2, 3]) && back.kind === 'text' && back.text.shadow && same(back.mask, saved.mask), `the .mgn keeps the cel opacities, each frame's outline, the shadow and the mask (${back?.cels.join(', ')}; ${back?.outlines.join(', ')} px)`);
      check(back && same(back.slices, saved.slices), `and the slices (${back?.slices.map((s) => s.name).join(', ')})`);
    });

    await part('an Aseprite round trip', async () => {
      const before = [];
      for (let i = 0; i < 3; i++) before.push(await pixelAt(i, letter));
      const file = path.join(profile, 'cels.aseprite');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await waitForFile(page, file);
      check(bytes?.readUInt16LE(4) === 0xa5e0, 'Save As writes an Aseprite file');
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await until(page, async () => (await info())?.name === 'cels.aseprite');
      const back = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.layers.find((x) => x.name.startsWith('HII'));
        return l && { cels: d.frames.map((_, i) => d.celOpacityAt(l, i)) };
      });
      const after = [];
      for (let i = 0; i < 3; i++) after.push(await pixelAt(i, letter));
      check(back && near(back.cels[0], 1, 0.01) && near(back.cels[1], 0.5, 0.01) && near(back.cels[2], 0.25, 0.01), `Aseprite keeps each cel's opacity as its own (${back?.cels.map((v) => v.toFixed(3)).join(', ')})`);
      check(after.every((p, i) => near(p[3], before[i][3], 1) && same(p.slice(0, 3), before[i].slice(0, 3))), `and every frame looks the same (alpha ${after.map((p) => p[3]).join(', ')})`);
      check(same((await info()).slices.map((s) => s.name), saved.slices.map((s) => s.name)), 'with its slices');
    });

    await part('a PSD of one frame', async () => {
      await toFrame(1);
      const file = path.join(profile, 'cels.psd');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      check((await waitForFile(page, file))?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await until(page, async () => (await info())?.name === 'cels.psd');
      const l = await page.evaluate(() => {
        const x = window.__maginetic.doc.layers.find((q) => q.name.startsWith('HII'));
        return x && { opacity: x.opacity, cel: x.celOpacity };
      });
      check(l && near(l.opacity * l.cel, 0.5, 0.01), `the PSD gives the layer frame 2's cel opacity (${l ? Math.round(l.opacity * l.cel * 100) : '-'}%)`);
    });
  } catch (err) {
    check(false, `cels and text stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 9. files ----------

/** The flattened image of the active document, as Export As sees it. */
const flatPixels = (page) =>
  page.evaluate(() => {
    const d = window.__maginetic.doc;
    const c = d.renderFrame(d.frameIndex, undefined, true);
    return { w: c.width, h: c.height, px: Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data) };
  });

/**
 * How many pixels differ between two images: alpha must match, and colour too where it is opaque. Where it is
 * see-through the colour may be a step or so out, as canvases keep it multiplied by alpha.
 */
function pixelDiff(a, b) {
  if (!a || !b || a.w !== b.w || a.h !== b.h) return Infinity;
  let n = 0;
  for (let i = 0; i < a.px.length; i += 4) {
    const al = a.px[i + 3];
    if (al !== b.px[i + 3]) n++;
    else if (al) {
      const tol = al === 255 ? 0 : Math.ceil(255 / al);
      if ([0, 1, 2].some((k) => Math.abs(a.px[i + k] - b.px[i + k]) > tol)) n++;
    }
  }
  return n;
}

/** What a QOI file's header says, and whether it ends with the marker the format asks for. */
function qoiHeader(bytes) {
  if (!bytes || bytes.length < 22) return null;
  return {
    magic: bytes.subarray(0, 4).toString(),
    w: bytes.readUInt32BE(4),
    h: bytes.readUInt32BE(8),
    channels: bytes[12],
    colorspace: bytes[13],
    ends: same([...bytes.subarray(bytes.length - 8)], [0, 0, 0, 0, 0, 0, 0, 1]),
    size: bytes.length,
  };
}

async function filesWorkflow() {
  console.log('\nfiles');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  /** Opens a menu and clicks down through its submenus. */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const nums = (scope = '.dialog') => page.locator(`${scope} input.num`);
  /** Types into a number field, leaves it with a key (Tab by default) and reads back what it shows. */
  const typeIn = async (field, text, key = 'Tab') => {
    await field.fill(text);
    await field.press(key);
    return field.inputValue();
  };
  const palette = async (text) => {
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill(text);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cmdp-layer', { state: 'detached' });
  };
  const setFg = (r, g, b) => page.evaluate((c) => window.__maginetic.setFg(c), { r, g, b });
  const setTool = (id) => page.evaluate((id) => window.__maginetic.setTool(id), id);
  const colors = () => page.evaluate(() => ({ fg: { ...window.__maginetic.fg }, bg: { ...window.__maginetic.bg } }));
  const pixelAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const d = window.__maginetic.doc;
      return Array.from(d.renderFrame(d.frameIndex, undefined, true).getContext('2d').getImageData(x, y, 1, 1).data);
    }, [x, y]);
  const visible = () => page.evaluate(() => window.__maginetic.doc.layers.map((l) => (l.visible ? 1 : 0)).join(''));
  const clickDoc = async (x, y) => {
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  const named = (name) => until(page, async () => (await docInfo(page))?.name === name);
  /** File › New with the size typed into its fields (sums welcome); returns what the fields showed. */
  const newDoc = async (name, w, h, background) => {
    await page.keyboard.press('Control+n');
    await page.waitForSelector('.new-dialog');
    await page.locator('.new-dialog .input.wide').fill(name);
    const shown = [await typeIn(nums('.new-dialog').nth(0), w), await typeIn(nums('.new-dialog').nth(1), h)];
    if (background) {
      await page.locator('.new-form .dropdown').click();
      await page.getByRole('menuitem', { name: background, exact: true }).click();
    }
    await dialogButton('Create').click();
    await page.waitForSelector('.dialog', { state: 'detached' });
    await named(name);
    return shown;
  };
  const exportQOI = async (file) => {
    await answerSave(app, file);
    await page.keyboard.press('Control+Alt+Shift+w');
    await page.waitForSelector('.dialog');
    await page.locator('.dialog').getByRole('radio', { name: 'QOI', exact: true }).click();
    await dialogButton('Export…').click();
    return qoiHeader(await waitForFile(page, file));
  };
  const openFile = async (file) => {
    await answerOpen(app, file);
    await page.keyboard.press('Control+o');
    return named(path.basename(file));
  };

  // The color checks copy text, so the user's clipboard is saved first and put back at the end.
  let savedClipboard = null;
  try {
    savedClipboard = await app.evaluate(async ({ clipboard }) => {
      const out = [];
      for (const it of await clipboard.read()) {
        const entry = {};
        for (const t of it.types) entry[t] = Buffer.from(await (await it.getType(t)).arrayBuffer()).toString('base64');
        out.push(entry);
      }
      return out;
    });
  } catch {
    // unreadable now (as when the screen is locked): then the clipboard is left alone
  }
  // Windows refuses every program the clipboard while the screen is locked
  const clipboardOpen =
    !!savedClipboard &&
    (await app.evaluate(async ({ clipboard }) => {
      try {
        await clipboard.writeText('maginetic e2e');
        return (await clipboard.readText()) === 'maginetic e2e';
      } catch {
        return false;
      }
    }));
  const restoreClipboard = async () => {
    if (!savedClipboard) return;
    const items = savedClipboard;
    savedClipboard = null;
    await app.evaluate(async ({ clipboard, ClipboardItem }, items) => {
      // what was there may hold nothing readable (a format Electron has no type for): that part can't come back
      const readable = items.filter((entry) => Object.keys(entry).length);
      if (!readable.length) return clipboard.clear();
      const toBlob = ([t, b64]) => [t, new Blob([Buffer.from(b64, 'base64')], { type: t })];
      await clipboard.write(readable.map((entry) => new ClipboardItem(Object.fromEntries(Object.entries(entry).map(toBlob)))));
    }, items);
  };

  const art = path.join(profile, 'art.qoi');
  const photo = path.join(profile, 'photo.qoi');
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('a layered pixel-art document as QOI', async () => {
      await page.locator('.welcome .btn.preset').first().click();
      await until(page, async () => (await docInfo(page))?.w === 32);
      // a red line, and a blue block filled into a selection
      await setFg(220, 40, 40);
      await strokeDoc(page, 2.5, 2.5, 29.5, 2.5);
      await page.keyboard.press('m');
      await strokeDoc(page, 4, 6, 28, 22);
      await setFg(40, 80, 220);
      await page.keyboard.press('Alt+Backspace');
      // a layer mask that hides the right edge
      await strokeDoc(page, 0, 0, 26, 32);
      await menu('Layer', 'Layer Mask', 'Add Layer Mask');
      await page.keyboard.press('Control+d');
      // a half see-through layer with a green line
      await page.keyboard.press('Control+Shift+n');
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.updateProps(d.active, { opacity: 0.5 }, 'Layer Opacity');
      });
      await setTool('pencil');
      await setFg(30, 200, 90);
      await strokeDoc(page, 2.5, 26.5, 29.5, 26.5);
      // an Invert adjustment layer over the middle, and type on top
      await page.keyboard.press('m');
      await strokeDoc(page, 10, 0, 20, 32);
      await menu('Layer', 'New Adjustment Layer', 'Invert');
      await page.keyboard.press('Control+d');
      await setFg(250, 220, 60);
      await page.keyboard.press('t');
      await clickDoc(3, 14);
      const editor = page.locator('textarea.text-editor');
      await editor.pressSequentially('Hi');
      await editor.press('Escape');
      const d = await until(page, async () => {
        const x = await page.evaluate(() =>
          window.__maginetic.doc.layers.map((l) => (l.adj ? 'adjustment' : l.kind === 'text' ? 'text' : l.mask ? 'masked' : 'pixels')),
        );
        return x.includes('text') && x;
      });
      check(same(d, ['masked', 'pixels', 'adjustment', 'text']), `the document has a masked layer, a see-through one, an adjustment layer and type (${d})`);

      const before = await flatPixels(page);
      const kinds = new Set();
      for (let i = 3; i < before.px.length; i += 4) kinds.add(before.px[i] === 0 ? 'clear' : before.px[i] === 255 ? 'opaque' : 'see-through');
      const q = await exportQOI(art);
      check(
        q && q.magic === 'qoif' && q.w === 32 && q.h === 32 && q.channels === 4 && q.colorspace === 0 && q.ends && kinds.size === 3,
        `Export As › QOI writes the flattened image with its alpha (${q ? `${q.w} x ${q.h}, ${q.channels} channels, color space ${q.colorspace}, ${q.size} bytes; ${[...kinds].join(', ')} pixels` : 'no file'})`,
      );
      await openFile(art);
      const diff = pixelDiff(before, await flatPixels(page));
      check(diff === 0, `Ctrl+O opens it again with the same pixels (${diff} of 1024 differ)`);

      // dropped on the canvas, it comes in as a layer
      const layers = (await docInfo(page)).layers.length;
      await page.evaluate((b64) => {
        const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'dropped.qoi'));
        document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, fs.readFileSync(art).toString('base64'));
      const dropped = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.length === layers + 1 && x;
      });
      check(dropped && dropped.layers.at(-1) === 'dropped', `a QOI file dropped on the canvas comes in as a layer (${dropped?.layers.join(', ')})`);

      // a file in linear light keeps saying so when it is exported again
      const linear = path.join(profile, 'linear.qoi');
      const bytes = fs.readFileSync(art);
      bytes[13] = 1;
      fs.writeFileSync(linear, bytes);
      await openFile(linear);
      const again = await exportQOI(path.join(profile, 'linear-again.qoi'));
      check(again?.colorspace === 1, `a QOI file in linear light keeps its color space when exported again (${again?.colorspace})`);
    });

    await part('a photo as QOI', async () => {
      const shown = await newDoc('Photo', '128*2', '(64+32)*2');
      const d = await docInfo(page);
      check(same(shown, ['256', '192']) && d.w === 256 && d.h === 192, `File › New takes sums for the size: 128*2 and (64+32)*2 make ${d.w} x ${d.h}`);
      // smooth light with grain, like a photo
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const tx = d.beginPixels(l, 'layer', { x: 0, y: 0, w: d.width, h: d.height }, 'Test photo');
        const img = l.ctx.createImageData(d.width, d.height);
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
        for (let y = 0; y < d.height; y++) {
          for (let x = 0; x < d.width; x++) {
            const i = (y * d.width + x) * 4;
            const grain = rnd() * 24;
            img.data[i] = 60 + x * 0.6 + grain + rnd() * 6;
            img.data[i + 1] = 90 + y * 0.5 + grain + rnd() * 6;
            img.data[i + 2] = 160 - x * 0.2 + grain + rnd() * 6;
            img.data[i + 3] = 255;
          }
        }
        l.ctx.putImageData(img, -l.x, -l.y);
        tx.commit();
      });
      const before = await flatPixels(page);
      const q = await exportQOI(photo);
      const raw = 256 * 192 * 3;
      check(q && q.channels === 3 && q.w === 256 && q.h === 192 && q.ends && q.size < raw, `an opaque photo exports as QOI with three channels, smaller than its raw pixels (${q ? `${q.channels} channels, ${Math.round(q.size / 1024)} of ${Math.round(raw / 1024)} KB` : 'no file'})`);
      await openFile(photo);
      const diff = pixelDiff(before, await flatPixels(page));
      check(diff === 0, `and opens again exactly (${diff} px differ)`);
    });

    await part('sums in Image Size and Canvas Size', async () => {
      await page.keyboard.press('Control+Alt+i');
      await page.waitForSelector('.dialog');
      const a = [await typeIn(nums().nth(0), '32*2'), await nums().nth(1).inputValue()];
      const b = [await typeIn(nums().nth(0), '100/3'), await nums().nth(1).inputValue()];
      await nums().nth(0).fill('(8+8)*2');
      await nums().nth(0).press('Enter');
      await page.waitForSelector('.dialog', { state: 'detached' });
      const d = await until(page, async () => {
        const x = await docInfo(page);
        return x.w !== 256 && x;
      });
      check(same(a, ['64', '48']) && same(b, ['33', '25']), `Image Size works out 32*2 (${a[0]}, height ${a[1]} to keep proportions) and rounds 100/3 (${b[0]})`);
      check(d.w === 32 && d.h === 24, `and Enter applies (8+8)*2 (${d.w} x ${d.h})`);
      await page.keyboard.press('Control+z');

      await page.keyboard.press('Control+Alt+c');
      await page.waitForSelector('.dialog');
      const c = [await typeIn(nums().nth(0), '-8'), await typeIn(nums().nth(1), '+8'), await typeIn(nums().nth(0), 'abc')];
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const e = await until(page, async () => {
        const x = await docInfo(page);
        return x.w !== 256 && x;
      });
      check(same(c, ['248', '200', '248']) && e.w === 248 && e.h === 200, `Canvas Size takes -8 and +8 as changes to the size, and puts the number back for words (${c.join(', ')}; ${e.w} x ${e.h})`);
      await page.keyboard.press('Control+z');

      await page.keyboard.press('Control+Alt+c');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .check', { hasText: 'Relative' }).click();
      const r = await typeIn(nums().nth(0), '-4*2');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const f = await until(page, async () => {
        const x = await docInfo(page);
        return x.w !== 256 && x;
      });
      check(r === '-8' && f.w === 248 && f.h === 192, `with Relative on, -4*2 is minus eight (${r}; ${f.w} x ${f.h})`);
      await page.keyboard.press('Control+z');
    });

    await part('Image Size with Pixel art (clean)', async () => {
      // the background the dialog remembers (later parts count on it), all of it covered here
      await newDoc('Box', '8', '8');
      /** Fills rects ([colour, x, y, w, h]) on the active layer. */
      const fill = (rects) =>
        page.evaluate((rects) => {
          const d = window.__maginetic.doc;
          const l = d.activeRaster;
          for (const [c, x, y, w, h] of rects) {
            l.ctx.fillStyle = c;
            l.ctx.fillRect(x - l.x, y - l.y, w, h);
          }
          d.markPixels(null);
        }, rects);
      // an 8 x 8 box filling the picture: a black outline and red inside, and on a layer above it a 2 x 1 blue highlight
      await fill([
        ['#000000', 0, 0, 8, 8],
        ['#ff0000', 1, 1, 6, 6],
      ]);
      const layers = await page.evaluate(() => window.__maginetic.doc.layers.length);
      await page.keyboard.press('Control+Shift+n');
      await until(page, () => page.evaluate((n) => window.__maginetic.doc.layers.length === n + 1, layers));
      await fill([['#0000ff', 2, 3, 2, 1]]);
      /** The picture as rows of K(black), R(ed), B(lue), ? (another colour) and . (empty). */
      const grid = async () => {
        const f = await flatPixels(page);
        const out = [];
        for (let y = 0; y < f.h; y++) {
          let row = '';
          for (let x = 0; x < f.w; x++) {
            const [r, g, b, a] = f.px.slice((y * f.w + x) * 4, (y * f.w + x) * 4 + 4);
            row += a < 128 ? '.' : r > 200 && g < 60 && b < 60 ? 'R' : b > 200 && r < 60 && g < 60 ? 'B' : r + g + b < 30 ? 'K' : '?';
          }
          out.push(row);
        }
        return out;
      };
      const before = await grid();
      check(same(before, ['KKKKKKKK', 'KRRRRRRK', 'KRRRRRRK', 'KRBBRRRK', 'KRRRRRRK', 'KRRRRRRK', 'KRRRRRRK', 'KKKKKKKK']), `an 8 x 8 box with its highlight on a layer of its own (${before.join(' ')})`);
      /** Image Size to `width` (the height follows), with the Resample choice it offers. */
      const resize = async (width) => {
        await page.keyboard.press('Control+Alt+i');
        await page.waitForSelector('.dialog');
        const resample = (await page.locator('.dialog .dropdown').filter({ hasText: /Pixel art|Nearest|Bicubic|Bilinear/ }).first().textContent()).trim();
        await nums().nth(0).fill(String(width));
        await nums().nth(0).press('Enter');
        await page.waitForSelector('.dialog', { state: 'detached' });
        await until(page, async () => (await docInfo(page)).w === width);
        return { resample, after: await grid() };
      };
      const up = await resize(12);
      const g = up.after;
      const ring = g.length === 12 && g[0] === 'K'.repeat(12) && g[11] === 'K'.repeat(12) && g.slice(1, 11).every((r) => /^K[RB]{10}K$/.test(r));
      const blue = g.join('').split('B').length - 1;
      check(up.resample === 'Pixel art (clean)', `Image Size offers Pixel art (clean) for a small picture (${up.resample})`);
      check(ring && !g.join('').includes('?'), `at 150% the box comes out 12 x 12 with its outline one pixel wide and no new colours (${g.join(' ')})`);
      check(blue === 3 || blue === 6, `and the highlight on its own layer grows with the box, to ${blue} px`);
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'Ctrl+Z puts the 8 x 8 box back');
      const d = (await resize(4)).after;
      check(
        d.length === 4 && d[0] === 'KKKK' && d[3] === 'KKKK' && /^K[RB]{2}K$/.test(d[1]) && /^K[RB]{2}K$/.test(d[2]) && d.join('').includes('B'),
        `at 50% it comes out 4 x 4 with the outline whole and the highlight kept (${d.join(' ')})`,
      );
      await page.keyboard.press('Control+z');
    });

    await part('sums in Levels and Curves', async () => {
      const shown = await newDoc('Gray', '8*8', '8*8');
      await setFg(50, 50, 50);
      await page.keyboard.press('Alt+Backspace');
      const start = await until(page, async () => {
        const p = await pixelAt(10, 10);
        return p[0] === 50 && p;
      });
      check(same(shown, ['64', '64']) && start, `a 64 x 64 document filled with gray 50 to adjust (${shown.join(' x ')})`);

      await page.keyboard.press('Control+l');
      await page.waitForSelector('.levels-editor');
      const lv = page.locator('.levels-editor input.num');
      await until(page, async () => (await lv.nth(2).inputValue()) === '255');
      const l = [await typeIn(lv.nth(0), '(8+8)*2'), await typeIn(lv.nth(1), '1/3'), await typeIn(lv.nth(1), 'oops'), await typeIn(lv.nth(1), '0.5*2')];
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const lp = await until(page, async () => {
        const p = await pixelAt(10, 10);
        return p[0] !== 50 && p;
      });
      check(same(l, ['32', '0.33', '0.33', '1']), `Levels takes (8+8)*2 for its black point and 1/3 to two decimals, and puts the number back for words (${l.join(', ')})`);
      check(lp && Math.abs(lp[0] - 21) <= 1, `so gray 50 becomes ${lp?.[0]} (about 21)`);
      await page.keyboard.press('Control+z');

      await page.keyboard.press('Control+m');
      await page.waitForSelector('.curves-editor');
      const box = await page.locator('.curves-editor canvas.cv-canvas').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const io = page.locator('.curves-editor .cv-foot input.num');
      const c = [await typeIn(io.nth(0), '100/2'), await typeIn(io.nth(1), '64*2')];
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const cp = await until(page, async () => {
        const p = await pixelAt(10, 10);
        return p[0] !== 50 && p;
      });
      check(same(c, ['50', '128']) && cp && Math.abs(cp[0] - 128) <= 1, `Curves moves a new point to input 100/2 and output 64*2 (${c.join(', ')}), so gray 50 becomes ${cp?.[0]}`);
      await page.keyboard.press('Control+z');
    });

    await part('sums in the options bar and the zoom box', async () => {
      await setTool('pencil');
      const size = page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: /^Size$/ }) }).locator('input.num');
      const opt = () => page.evaluate(() => window.__maginetic.tool.opts.size);
      const a = [await typeIn(size, '2*3', 'Enter'), await opt()];
      const b = [await typeIn(size, '+2', 'Enter'), await opt()];
      const c = await typeIn(size, 'zz', 'Enter');
      await size.fill('99');
      await size.press('Escape');
      const e = [await size.inputValue(), await opt()];
      check(same(a, ['6', 6]) && same(b, ['8', 8]), `the pencil's Size takes 2*3, and +2 adds two (${a[0]}, then ${b[0]})`);
      check(c === '8' && same(e, ['8', 8]), `a word, or Escape, puts the size back (${c}, ${e[0]})`);
      await typeIn(size, '1', 'Enter');
      await size.press('Escape');
      // the zoom box in the status bar
      await page.locator('.zoom-input').fill('100*3');
      await page.locator('.zoom-input').press('Enter');
      const zoom = await until(page, () => page.evaluate(() => window.__maginetic.view.zoom === 3));
      check(zoom, `the zoom box takes 100*3 (${await page.locator('.zoom-input').inputValue()})`);
    });

    await part('sums and codes in the Color Picker', async () => {
      await page.locator('.toolbox .chip.fg').click();
      await page.waitForSelector('.color-dialog');
      const red = await typeIn(page.locator('.color-dialog .cp-fields input.num').nth(3), '128+64');
      const hex = page.locator('.color-dialog .cp-hex');
      const first = await hex.inputValue();
      await hex.fill('#ff000080');
      await hex.press('Enter');
      const second = await hex.inputValue();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const { fg } = await colors();
      check(red === '192' && first.startsWith('c0'), `the Color Picker's R field takes 128+64 (${red}, #${first})`);
      check(second === 'ff0000' && same(fg, { r: 255, g: 0, b: 0 }), `and its hex box takes #ff000080, leaving out the alpha (#${second})`);
    });

    await part('the Command Palette by shortcut', async () => {
      const look = async (text) => {
        await page.keyboard.press('Control+Shift+p');
        await page.locator('.cmdp-input').fill(text);
        return page.evaluate(() => {
          const row = document.querySelector('.cmdp-row');
          return [document.querySelector('.cmdp-group')?.textContent, row?.querySelector('.cmdp-label')?.textContent, row?.querySelector('kbd.hit')?.textContent].join(' | ');
        });
      };
      const save = await look('ctrl+shift+s');
      await page.keyboard.press('Escape');
      const help = await look('shift f1');
      const helpRows = await page.locator('.cmdp-row').count();
      await page.keyboard.press('Escape');
      check(save === 'Shortcut Ctrl+Shift+S | Save As | Ctrl+Shift+S', `"ctrl+shift+s" finds Save As (${save})`);
      check(help === 'Shortcut Shift+F1 | Open Tutorials | Shift+F1' && helpRows === 1, `"shift f1" finds the Tutorials, once (${help}; ${helpRows} rows)`);
      const frames = (await docInfo(page)).frames;
      const frame = await look('alt+n');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.cmdp-layer', { state: 'detached' });
      const now = await until(page, async () => (await docInfo(page)).frames === frames + 1 && frames + 1);
      check(frame === 'Shortcut Alt+N | New Frame | Alt+N' && now, `"alt+n" finds New Frame, and Enter runs it (${frame}; ${frames} → ${now || frames} frames)`);
      await page.keyboard.press('Control+z');
    });

    await part('colors as hex codes', async () => {
      if (!clipboardOpen) return skip('copying and pasting hex codes', 'the system clipboard cannot be opened now, as when the screen is locked');
      const setClip = (text) => app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text);
      const clip = () => app.evaluate(({ clipboard }) => clipboard.readText());
      const rightClick = async (target, item) => {
        await page.locator(target).click({ button: 'right' });
        await page.getByRole('menuitem', { name: item, exact: true }).click();
      };
      await setFg(0x12, 0x34, 0x56);
      await rightClick('.toolbox .chip.fg', 'Copy Hex Code');
      const copied = await until(page, async () => (await clip()) === '#123456');
      check(copied, `right-click on the foreground color › Copy Hex Code copies it (${await clip()})`);
      await setClip('#1a2b3c');
      await rightClick('.toolbox .chip.fg', 'Paste Hex Code');
      const pasted = await until(page, async () => same((await colors()).fg, { r: 0x1a, g: 0x2b, b: 0x3c }));
      await page.locator('.toolbox .chip.fg').click();
      const shown = await page.locator('.color-dialog .cp-hex').inputValue();
      await dialogButton('Cancel').click();
      check(pasted && shown === '1a2b3c', `Paste Hex Code makes #1a2b3c the foreground color, as the Color Picker shows (#${shown})`);
      await setClip('');
      await palette('copy foreground color as hex');
      check(await until(page, async () => (await clip()) === '#1a2b3c'), 'the Command Palette copies it too (Copy Foreground Color as Hex)');

      await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
      const tips = () => page.locator('.swatches-panel .swatch').evaluateAll((els) => els.map((e) => e.dataset.tip.toLowerCase()));
      await setClip('#112233, #445566');
      await page.locator('.swatches-panel').getByRole('button', { name: 'Palette options' }).click();
      await page.getByRole('menuitem', { name: 'Paste Hex Code as New Swatch', exact: true }).click();
      const all = await until(page, async () => {
        const t = await tips();
        return t.includes('#112233') && t.includes('#445566') && t;
      });
      check(all, `Paste Hex Code as New Swatch adds both codes to My Swatches (${all ? all.length : 0} swatches)`);
      const filter = page.locator('.swatches-panel .sw-filter');
      await filter.fill('#4455');
      const few = await tips();
      check(few.includes('#445566') && few.every((t) => t.startsWith('#4455')), `typing #4455 in the filter box shows only the codes that start so (${few.join(', ')})`);
      await rightClick('.swatches-panel .swatch[data-tip="#445566"]', 'Copy Hex Code');
      check(await until(page, async () => (await clip()) === '#445566'), 'a swatch copies its hex code from its menu');
      await filter.press('Escape');
      check((await tips()).length === all.length, 'Escape empties the filter box');

      await setClip('#abcdef80');
      await page.locator('.panel-tab', { hasText: /^Color$/ }).click();
      await rightClick('.cpanel-chip.bg', 'Paste Hex Code');
      const bg = await until(page, async () => same((await colors()).bg, { r: 0xab, g: 0xcd, b: 0xef }));
      const note = await page.locator('.toast', { hasText: 'alpha was left out' }).count();
      check(bg && note > 0, 'the Color panel takes #abcdef80 as the background color, and says the alpha was left out');
    });

    let ids = [];
    await part('Solo with an adjustment layer', async () => {
      await newDoc('Layers', '32', '32');
      await page.keyboard.press('Control+Shift+n');
      await setTool('pencil');
      await setFg(200, 30, 30);
      await strokeDoc(page, 4.5, 6.5, 27.5, 6.5);
      await strokeDoc(page, 4.5, 9.5, 27.5, 9.5);
      await menu('Layer', 'New Adjustment Layer', 'Invert');
      await page.keyboard.press('Control+Shift+n');
      ids = await page.evaluate(() => window.__maginetic.doc.layers.map((l) => l.id));
      const eye = (i) => page.locator(`.layer-row[data-id="${ids[i]}"] .lr-eye`);
      await eye(3).click();
      const start = await visible();
      await eye(1).click({ modifiers: ['Alt'] });
      const alone = await visible();
      await eye(1).click({ modifiers: ['Alt'] });
      const back = await visible();
      check(ids.length === 4 && start === '1110' && alone === '0100' && back === start, `Alt+click on an eye shows only that layer, and again brings back the others, a hidden one staying hidden (${start} → ${alone} → ${back})`);
      await eye(2).click({ modifiers: ['Alt'] });
      const adj = await visible();
      await eye(1).click({ modifiers: ['Alt'] });
      const moved = await visible();
      await eye(1).click({ modifiers: ['Alt'] });
      const restored = await visible();
      check(adj === '0010' && moved === '0100' && restored === start, `from the adjustment layer alone to another layer and back, the first set comes back (${adj} → ${moved} → ${restored})`);
      await page.keyboard.press('Control+z');
      const undone = await visible();
      await page.keyboard.press('Control+Shift+z');
      check(undone === '0100' && (await visible()) === start, 'Ctrl+Z and Ctrl+Shift+Z step through them');
    });

    await part('New Document from Selection', async () => {
      await page.evaluate((id) => window.__maginetic.doc.setActive(id), ids[1]);
      await page.keyboard.press('m');
      await strokeDoc(page, 2, 4, 18, 12);
      const want = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const s = d.selection.bounds;
        const l = d.activeRaster;
        const lb = l.bounds();
        const x0 = Math.max(s.x, lb.x, 0);
        const y0 = Math.max(s.y, lb.y, 0);
        const x1 = Math.min(s.x + s.w, lb.x + lb.w, d.width);
        const y1 = Math.min(s.y + s.h, lb.y + lb.h, d.height);
        const flat = d.renderFrame(d.frameIndex, undefined, true).getContext('2d');
        return {
          layer: { w: x1 - x0, h: y1 - y0, px: Array.from(l.ctx.getImageData(x0 - l.x, y0 - l.y, x1 - x0, y1 - y0).data) },
          merged: { w: s.w, h: s.h, px: Array.from(flat.getImageData(s.x, s.y, s.w, s.h).data) },
        };
      });
      await menu('Edit', 'New Document from Selection');
      const a = await named('Layers selection');
      const one = await flatPixels(page);
      check(a && pixelDiff(want.layer, one) === 0, `Edit › New Document from Selection makes a ${one.w} x ${one.h} document of the selected part of the layer`);
      await page.locator('.tab-name', { hasText: /^Layers$/ }).click();
      await named('Layers');
      const docs = await page.evaluate(() => window.__maginetic.docs.length);
      await menu('Edit', 'New Document from Selection (Merged)');
      await until(page, () => page.evaluate((n) => window.__maginetic.docs.length === n + 1, docs));
      const two = await flatPixels(page);
      const diff = pixelDiff(want.merged, two);
      check(diff === 0 && want.merged.px[3] === 255, `and the Merged one copies what shows, the Invert adjustment included (${two.w} x ${two.h}, ${diff} px differ)`);
    });

    await part('a sprite sheet without empty frames, in a power-of-two size', async () => {
      await newDoc('Walk', '32', '32', 'Transparent');
      await setTool('pencil');
      await setFg(40, 40, 40);
      await strokeDoc(page, 6.5, 10.5, 24.5, 20.5);
      await page.keyboard.press('Alt+Shift+n');
      await page.keyboard.press('Alt+Shift+n');
      await until(page, async () => (await frameState(page)).index === 2);
      await strokeDoc(page, 6.5, 20.5, 24.5, 10.5);
      await page.evaluate(() => window.__maginetic.doc.addTag(0, 2, 'walk'));
      const before = await frameState(page);
      const sheet = path.join(profile, 'walk.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .check', { hasText: 'Ignore empty frames' }).click();
      await page.locator('.dialog .check', { hasText: 'Power-of-two size' }).click();
      const spacing = page.locator('.dialog .form-row', { has: page.locator('label', { hasText: /^Spacing$/ }) });
      const border = await typeIn(spacing.locator('input.num').nth(1), '0+1');
      const info = await page.locator('.dialog .anim-info').textContent();
      check(
        before.pixels[0] > 0 && before.pixels[1] === 0 && before.pixels[2] > 0 && border === '1' && info.includes('128 × 64 px (padded from 66 × 34)') && info.includes('2 frames of 32 × 32 (1 empty left out)'),
        `Export Sprite Sheet leaves out the empty frame and pads the sheet to a power of two (${info})`,
      );
      await dialogButton('Export…').click();
      const png = await waitForFile(page, sheet);
      const json = JSON.parse((await waitForFile(page, path.join(profile, 'walk.json')))?.toString() ?? 'null');
      const size = png ? `${png.readUInt32BE(16)} x ${png.readUInt32BE(20)}` : 'no file';
      check(size === '128 x 64' && json?.meta.size.w === 128 && json.meta.size.h === 64, `the PNG is ${size}, as its JSON says`);
      const keys = json ? Object.keys(json.frames) : [];
      const tag = json?.meta.frameTags.find((t) => t.name === 'walk');
      const f1 = json?.frames['1']?.frame;
      check(same(keys, ['0', '1']) && tag?.from === 0 && tag.to === 1 && f1?.x === 33 && f1.y === 1, `the JSON numbers the frames on the sheet, and the walk tag spans both (${keys.join(', ')}; walk ${tag?.from}-${tag?.to}; frame 1 at ${f1?.x},${f1?.y})`);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      const on = await page.locator('.dialog .check.on').allTextContents();
      check(on.includes('Ignore empty frames') && on.includes('Power-of-two size'), `the dialog keeps both options for next time (${on.join(', ')})`);
      await page.keyboard.press('Escape');
    });
  } catch (err) {
    check(false, `files stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await restoreClipboard().catch((e) => console.error('could not restore the clipboard:', e.message));
    await shutdown(app);
  }

  // A file named on the command line opens at launch, as Windows does with Open with.
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  let second = null;
  try {
    if (!fs.existsSync(photo)) throw new Error('photo.qoi was not written');
    second = await launch(fresh, [photo]);
    const name = await until(second.page, () => second.page.evaluate(() => window.__maginetic?.doc?.name), 20000);
    check(name === 'photo.qoi', `a QOI file named on the command line opens at launch (${name})`);
  } catch (err) {
    check(false, `the command line stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(second?.app);
    removeDir(fresh);
    removeDir(profile);
  }
}

// ---------- 10. tilemaps ----------

async function tilemaps() {
  console.log('\ntilemaps');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** A layer's tiles (by name, or the active layer's): tile size, mode, count, uses and this frame's cells as "col,row:tile", x and y marking flips. */
  const tiles = (name) =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = name ? d.layers.find((x) => x.name === name) : d.activeRaster;
      const tm = l?.tilemap;
      if (!tm) return null;
      const g = tm.maps.get(l.animated ? d.loadedFrameId : '*');
      const cells = [];
      for (let k = 0; g && k < g.w * g.h; k++) {
        const v = g.cells[k];
        if (v & 0x1fffffff) cells.push(`${g.x + (k % g.w)},${g.y + Math.floor(k / g.w)}:${v & 0x1fffffff}${v & 0x20000000 ? 'x' : ''}${v & 0x40000000 ? 'y' : ''}`);
      }
      const uses = new Array(tm.tiles.length).fill(0);
      for (const m of tm.maps.values()) for (const v of m.cells) if (v & 0x1fffffff) uses[(v & 0x1fffffff) - 1]++;
      return { name: l.name, w: tm.tileW, h: tm.tileH, mode: tm.mode, count: tm.tiles.length, uses, cells: cells.sort() };
    }, name);
  const alphaAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const l = window.__maginetic.doc.activeRaster;
      if (x < l.x || y < l.y || x >= l.x + l.canvas.width || y >= l.y + l.canvas.height) return 0;
      return l.ctx.getImageData(x - l.x, y - l.y, 1, 1).data[3];
    }, [x, y]);
  /** Clicks a document point (with Alt held when asked). */
  const clickDoc = async (x, y, alt = false) => {
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.click(box.x + p.x, box.y + p.y);
    if (alt) await page.keyboard.up('Alt');
  };
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const stamp = () => page.evaluate(() => {
    const t = window.__maginetic.tools.get('tile-stamp');
    return { tool: window.__maginetic.tool.id, tile: t.tile, x: t.opts.flipX, y: t.opts.flipY };
  });
  const spaceKey = async (k) => {
    await page.keyboard.down('Space');
    await page.keyboard.press(k);
    await page.keyboard.up('Space');
  };
  const show = (t) => (t ? `${t.count} tiles, ${t.cells.join(' ')}` : 'no tilemap');
  let layerName = '';
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('New Tilemap Layer', async () => {
      await menu('Layer', 'New Tilemap Layer…');
      await page.waitForSelector('.dialog');
      const fields = page.locator('.dialog input.num');
      check((await fields.nth(0).inputValue()) === '16' && (await fields.nth(1).inputValue()) === '16', 'New Tilemap Layer… offers 16 x 16 px tiles with the tile grid off');
      await fields.nth(0).fill('8');
      await fields.nth(0).press('Tab');
      await fields.nth(1).fill('8');
      await fields.nth(1).press('Tab');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const t = await tiles();
      layerName = t?.name ?? '';
      check(t && t.w === 8 && t.h === 8 && t.count === 0 && t.mode === 'auto', `it makes a tilemap layer of 8 x 8 px tiles in Auto mode (${t ? `${t.name}, ${t.w} x ${t.h}, ${t.mode}` : 'none'})`);
      check(await page.locator('.tileset-panel').isVisible(), 'and shows the Tileset panel');
      // panels redraw on the next animation frame after a change
      const marked = await until(page, async () => (await page.locator('.layer-row.active .lr-flags [data-tip="Tilemap layer"]').count()) === 1);
      check(marked, 'the Layers panel marks it as a tilemap layer');
    });

    await part('tiles made as you draw', async () => {
      await strokeDoc(page, 1.5, 1.5, 5.5, 1.5);
      let t = await tiles();
      check(t?.count === 1 && same(t.cells, ['0,0:1']), `a pencil line in a cell makes tile 1 (${show(t)})`);
      await strokeDoc(page, 9.5, 1.5, 13.5, 1.5);
      t = await tiles();
      check(t?.count === 1 && same(t.cells, ['0,0:1', '1,0:1']), `the same line in the next cell reuses it (${show(t)})`);
      await strokeDoc(page, 18.5, 1.5, 22.5, 1.5);
      t = await tiles();
      check(t?.count === 1 && same(t.cells, ['0,0:1', '1,0:1', '2,0:1x']), `its mirror image reuses it flipped (${show(t)})`);
      await strokeDoc(page, 25.5, 3.5, 25.5, 6.5);
      t = await tiles();
      check(t?.count === 2 && same(t.cells, ['0,0:1', '1,0:1', '2,0:1x', '3,0:2']) && same(t.uses, [3, 1]), `a new shape makes tile 2 (${show(t)}, used ${t?.uses.join(' and ')} times)`);
      // the panel redraws on the next animation frame after a change
      let shown = [];
      await until(page, async () => {
        shown = await page.locator('.tileset-panel .ts-tile').evaluateAll((els) => els.map((e) => `${e.dataset.tile}:${e.querySelector('.ts-uses')?.textContent ?? ''}`));
        return same(shown, ['0:', '1:×3', '2:×1']);
      });
      check(same(shown, ['0:', '1:×3', '2:×1']), `the Tileset panel shows the empty tile and both tiles with their use counts (${shown.join(' ')})`);
      await page.keyboard.press('Control+z');
      t = await tiles();
      check(t?.count === 1 && t.cells.length === 3, `undo takes the stroke and its new tile back (${show(t)})`);
      await page.keyboard.press('Control+Shift+z');
      t = await tiles();
      check(t?.count === 2 && same(t.cells, ['0,0:1', '1,0:1', '2,0:1x', '3,0:2']), `redo brings them back (${show(t)})`);
    });

    await part('Manual mode', async () => {
      await page.locator('.tileset-panel .opt-group button', { hasText: 'Manual' }).click();
      check((await tiles())?.mode === 'manual', 'the Tileset panel switches the layer to Manual mode');
      const before = await steps();
      await strokeDoc(page, 3.5, 4.5, 3.5, 4.5);
      const spread = [await alphaAt(3, 4), await alphaAt(11, 4), await alphaAt(20, 4)];
      check(spread.every((a) => a === 255) && (await steps()) === before + 1, `a dot in one cell changes its tile everywhere, mirrored where it is flipped, in one step (${spread.join(' ')})`);
      await page.keyboard.press('Control+z');
      const back = [await alphaAt(3, 4), await alphaAt(11, 4), await alphaAt(20, 4)];
      check(back.every((a) => a === 0), `one undo takes it back from every cell (${back.join(' ')})`);
      await page.locator('.tileset-panel .opt-group button', { hasText: 'Auto' }).click();
      check((await tiles())?.mode === 'auto', 'and back to Auto mode');
    });

    await part('the Tile Stamp tool', async () => {
      await page.locator('.tileset-panel .ts-tile[data-tile="1"]').click();
      let s = await stamp();
      check(s.tool === 'tile-stamp' && s.tile === 1, `clicking tile 1 in the Tileset panel picks it with the Tile Stamp tool (${s.tool}, tile ${s.tile})`);
      await clickDoc(3.5, 11.5);
      let t = await tiles();
      check(t?.cells.includes('0,1:1'), `a click stamps it, snapped to the grid (${show(t)})`);
      await spaceKey('x');
      s = await stamp();
      check(s.x && !s.y, 'Space+X flips it');
      await clickDoc(11.5, 11.5);
      t = await tiles();
      check(t?.cells.includes('1,1:1x') && t.count === 2, `and it goes down flipped (${show(t)})`);
      await page.keyboard.press('Control+z');
      t = await tiles();
      check(!t?.cells.some((c) => c.startsWith('1,1:')), 'undo takes one stamp back');
      await spaceKey('x');
      const before = await steps();
      await strokeDoc(page, 3.5, 19.5, 27.5, 19.5);
      t = await tiles();
      const row = t?.cells.filter((c) => c.endsWith(',2:1')) ?? [];
      check(row.length === 4 && (await steps()) === before + 1, `a drag stamps a row of cells in one step (${row.join(' ')})`);
      await clickDoc(19.5, 1.5, true);
      s = await stamp();
      check(s.tile === 1 && s.x && !s.y, `Alt-click picks the tile under the pointer with its flip (tile ${s.tile}${s.x ? ', flipped' : ''})`);
      await spaceKey('x');
    });

    await part('frames', async () => {
      const t0 = await tiles();
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await docInfo(page))?.frames === 2);
      let t = await tiles();
      check(t && same(t.cells, t0.cells) && t.count === t0.count, `a new frame copies the cels with the same tile numbers (${show(t)})`);
      await page.keyboard.press('b');
      await strokeDoc(page, 9.5, 25.5, 13.5, 25.5);
      t = await tiles();
      check(t?.count === t0.count && t.cells.includes('1,3:1'), `drawing on frame 2 reuses the layer's tiles (${show(t)})`);
      await page.keyboard.press(',');
      const first = await tiles();
      check(first && same(first.cells, t0.cells) && first.count === t.count, `frame 1 keeps its own cells over the same tileset (${show(first)})`);
    });

    let saved = null;
    await part('a .mgn round trip', async () => {
      saved = await tiles(layerName);
      const file = path.join(profile, 'tiles.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+s');
      check((await waitForFile(page, file))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S writes a .mgn project');
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'tiles.mgn');
      const back = await tiles(layerName);
      check(back && same(back, saved), `it reopens with the tilemap layer, its tiles, mode and cells (${show(back)})`);
    });

    await part('an Aseprite round trip', async () => {
      // a tilemap cel with an opacity of its own (Cel Properties) keeps it in the file, its tiles as they are
      const celOpacities = () =>
        page.evaluate((name) => {
          const d = window.__maginetic.doc;
          const l = d.layers.find((x) => x.name === name);
          return l ? d.frames.map((_, i) => Math.round(d.celOpacityAt(l, i) * 255)) : [];
        }, layerName);
      await page.evaluate((name) => {
        const d = window.__maginetic.doc;
        d.setCelOpacity(d.layers.find((x) => x.name === name), [1], 0.5);
      }, layerName);
      const opacities = await celOpacities();
      const file = path.join(profile, 'tiles.aseprite');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await waitForFile(page, file);
      // a tileset chunk (0x2023) and a tilemap cel (cel type 3) are in the first frame
      const frame0 = bytes ? bytes.subarray(128, 128 + bytes.readUInt32LE(128)) : Buffer.alloc(0);
      let tileset = false;
      let tilemapCel = false;
      for (let o = 16; o + 6 <= frame0.length; ) {
        const size = frame0.readUInt32LE(o);
        const type = frame0.readUInt16LE(o + 4);
        if (type === 0x2023) tileset = true;
        if (type === 0x2005 && frame0.readUInt16LE(o + 6 + 7) === 3) tilemapCel = true;
        if (size < 6) break;
        o += size;
      }
      check(tileset && tilemapCel, `Save As writes an Aseprite file with a tileset and tilemap cels (${bytes ? `${bytes.length} bytes` : 'missing'})`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'tiles.aseprite');
      const back = await tiles(layerName);
      check(back && saved && same({ ...back, mode: saved.mode }, saved), `it reopens as a tilemap layer with the same tiles and cells (${show(back)})`);
      const opened = await celOpacities();
      check(same(opacities, [255, 128]) && same(opened, opacities), `and its cels keep their cel opacity (${opened.join(', ')} of 255)`);
    });

    await part('the Tiled export', async () => {
      await page.locator('.layer-row', { hasText: layerName }).click();
      const tmx = path.join(profile, 'level.tmx');
      await answerSave(app, tmx);
      await menu('Pixel', 'Export for Tiled…');
      await page.waitForSelector('.dialog');
      const picked = await page.locator('.dialog [role="radio"][aria-checked="true"]').allTextContents();
      check(picked.includes('Tilemap layer'), `Export for Tiled starts from the tilemap layer (${picked.join(', ')})`);
      await dialogButton('Export…').click();
      const map = (await waitForFile(page, tmx))?.toString() ?? '';
      const tsx = (await waitForFile(page, path.join(profile, 'level.tsx')))?.toString() ?? '';
      const csv = (map.match(/<data encoding="csv">\s*([\s\S]*?)<\/data>/)?.[1] ?? '').split(/[,\s]+/).filter(Boolean).map(Number);
      check(/tilewidth="8"/.test(map) && /width="4"/.test(map) && /tilecount="2"/.test(tsx), 'with the layer\'s own tile size and tiles');
      check(csv.length === 16 && csv[0] === 1 && csv[2] === 0x80000001 && csv[3] === 2, `and its cells, flips as Tiled's flags (${csv.slice(0, 4).join(',')}…)`);
    });

    await part('Image Size and duplicates', async () => {
      const t0 = await tiles();
      await menu('Pixel', 'Scale 200% (Hard Pixels)');
      let t = await tiles();
      check(t?.w === 16 && t.h === 16 && same(t.cells, t0.cells), `Scale 200% scales the tiles with the picture (${t?.w} x ${t?.h}, ${show(t)})`);
      await page.keyboard.press('Control+z');
      t = await tiles();
      check(t?.w === 8 && same(t.cells, t0.cells), 'undo takes the tiles back to 8 x 8');
      await menu('Layer', 'Duplicate Layer');
      t = await tiles();
      check(t && t.name !== t0.name && same(t.cells, t0.cells) && t.count === t0.count, `Duplicate Layer keeps the tilemap (${t?.name}: ${show(t)})`);
      await page.keyboard.press('Control+e');
      t = await tiles();
      const active = await page.evaluate(() => window.__maginetic.doc.active.name);
      check(t === null && active === t0.name, `Merge Down onto a tilemap layer gives a normal layer (${active}: ${show(t)})`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      t = await tiles(t0.name);
      check(t && same(t.cells, t0.cells), 'undo brings the tilemap back');
    });

    await part('converting layers', async () => {
      // the duplicate's row goes once the Layers panel redraws
      await until(page, async () => (await page.locator('.layer-row', { hasText: layerName }).count()) === 1);
      await page.locator('.layer-row', { hasText: layerName }).click();
      const t0 = await tiles();
      await menu('Layer', 'Convert to Normal Layer');
      check((await tiles()) === null, 'Layer › Convert to Normal Layer keeps the pixels as an ordinary layer');
      await page.keyboard.press('Control+z');
      const t = await tiles();
      check(t && same(t.cells, t0.cells), 'undo makes it a tilemap layer again');
      await page.locator('.menu-btn', { hasText: 'Layer' }).click();
      await page.getByRole('menuitem', { name: 'New Adjustment Layer', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Invert', exact: true }).click();
      await until(page, async () => (await page.evaluate(() => window.__maginetic.doc.active?.kind)) === 'adjustment');
      await page.keyboard.press('Control+Shift+p');
      await page.locator('.cmdp-input').fill('Convert to Tilemap');
      await page.keyboard.press('Enter');
      const note = await page.locator('.cmdp-note').textContent();
      check(/adjustment layers have no pixels/.test(note ?? ''), `Convert to Tilemap is off for an adjustment layer, and the Command Palette says why (${note})`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
    });
  } catch (err) {
    check(false, `tilemaps stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 11. ramps ----------

async function rampTools() {
  console.log('\nramps');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  /** Picks a tool the way a user would: its group's key, then Shift and the key until it comes round. */
  const pickTool = async (id, key) => {
    await page.keyboard.press(key);
    for (let i = 0; i < 4 && (await toolId()) !== id; i++) await page.keyboard.press(`Shift+${key.toUpperCase()}`);
    return (await toolId()) === id;
  };
  /** Picks a choice from a dropdown of the options bar, found by the choice it shows now. */
  const choose = async (current, name) => {
    await page.locator('.optionsbar .dropdown', { hasText: current }).click();
    await menuItem(name).click();
  };
  const optControl = (label) => page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) });
  /** The dropdown of a row of the filter dialog that is showing, by the row's label. */
  const filterSelect = (label) => page.locator('.filter-dialog .form-row:not(.hidden) > label').filter({ hasText: new RegExp(`^${label}$`) }).locator('..').locator('.dropdown');
  /** The rows of the filter dialog that are showing, by their text. */
  const filterRows = () => page.evaluate(() => [...document.querySelectorAll('.filter-dialog .filter-body > *')].filter((r) => !r.classList.contains('hidden')).map((r) => r.textContent.trim()));
  const swatch = (hex) => page.locator(`.swatches-panel .swatch[data-tip="${hex}"]`);
  /** Clicks a swatch: the foreground color, or the background with Ctrl. */
  const useSwatch = async (hex, bg = false) => {
    await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
    await swatch(hex.toUpperCase()).click(bg ? { modifiers: ['Control'] } : undefined);
  };
  /** The ramp rows of the Swatches panel: each one's name and colors. */
  const rows = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.swatches-panel .sw-ramp')].map((r) => ({
        name: r.querySelector('.sw-grip')?.dataset.tip ?? '',
        colors: [...r.querySelectorAll('.swatch')].map((s) => s.dataset.tip),
      })),
    );
  /** Chooses a palette in the Swatches panel and waits for its rows. */
  const palette = async (name) => {
    await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
    await page.locator('.swatches-panel .sw-head .dropdown').first().click();
    await menuItem(name).click();
    return until(page, async () => (await rows()).length > 0);
  };
  const paletteMenu = async (name) => {
    await page.locator('.swatches-panel [aria-label="Palette options"]').click();
    await menuItem(name).click();
  };
  /** The ramps kept in the settings, by palette. */
  const storedRamps = () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').ramps ?? {});
  /** The color of a pixel of the active layer on this frame ('' where it is clear). */
  const hexAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const l = window.__maginetic.doc.activeRaster;
      if (x < l.x || y < l.y || x >= l.x + l.canvas.width || y >= l.y + l.canvas.height) return '';
      const p = l.ctx.getImageData(x - l.x, y - l.y, 1, 1).data;
      return p[3] ? `#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}` : '';
    }, [x, y]);
  /** How many pixels of each color the active layer has on this frame. */
  const colorCounts = () =>
    page.evaluate(() => {
      const l = window.__maginetic.doc.activeRaster;
      const p = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
      const out = {};
      for (let i = 0; i < p.length; i += 4) {
        if (!p[i + 3]) continue;
        const c = `#${[p[i], p[i + 1], p[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        out[c] = (out[c] ?? 0) + 1;
      }
      return out;
    });
  /** The colors in each column of the document, on the active layer, sorted. */
  const columns = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      const l = d.activeRaster;
      const out = [];
      for (let x = 0; x < d.width; x++) {
        const seen = new Set();
        for (let y = 0; y < d.height; y++) {
          const p = l.ctx.getImageData(x - l.x, y - l.y, 1, 1).data;
          if (p[3]) seen.add(`#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
        }
        out.push([...seen].sort());
      }
      return out;
    });
  /** Clicks a document pixel once the view has stopped moving. */
  const clickDoc = async (x, y) => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = ''; i < 30; i++) {
      const now = await where();
      if (now === last) break;
      last = now;
      await page.waitForTimeout(60);
    }
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x + 0.5, y + 0.5]);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  const toastSeen = async (text) => !!(await until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0, 3000));
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const frameCount = () => page.evaluate(() => window.__maginetic.doc.frames.length);
  const hasMask = () => page.evaluate(() => !!window.__maginetic.doc.active?.mask);
  const clearLayer = async () => {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+d');
  };
  const addMask = async () => {
    await menu('Layer', 'Layer Mask', 'Reveal All');
    await until(page, hasMask);
  };
  /** Opens Pixel › Outline… from its defaults and picks a color (ticking Recolor existing outline first if asked). */
  const outline = async (color, recolor = false) => {
    await menu('Pixel', 'Outline…');
    await page.waitForSelector('.filter-dialog');
    await dialogButton('Reset').click();
    if (recolor) await page.locator('.filter-dialog label.check', { hasText: 'Recolor existing outline' }).click();
    await filterSelect('Color').click();
    await menuItem(color).click();
  };
  const ok = async () => {
    await dialogButton('OK').click();
    await page.waitForSelector('.dialog', { state: 'detached' });
  };
  /** Each frame's pixels of the active layer along row 2 (x 2–6, where the cycle's colors are, and x 8). */
  const cycleRows = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      const hex = (l, x, y) => {
        if (x < l.x || y < l.y || x >= l.x + l.canvas.width || y >= l.y + l.canvas.height) return '';
        const p = l.ctx.getImageData(x - l.x, y - l.y, 1, 1).data;
        return p[3] ? `#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}` : '';
      };
      return d.frames.map((_, i) => d.withFrame(i, () => [2, 3, 4, 5, 6, 8].map((x) => hex(d.activeRaster, x, 2)).join(' ')));
    });
  const INDIGOS = ['#323353', '#484a77', '#4d65b4', '#4d9be6', '#8fd3ff'];
  const upper = (list) => list.map((c) => c.toUpperCase());
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('ramp rows', async () => {
      await palette('Resurrect 64');
      const r = await rows();
      const indigos = r.find((x) => x.colors.includes('#4D65B4'));
      check(r.length >= 8 && same(indigos?.colors, upper(INDIGOS)), `the Swatches panel shows Resurrect 64's ramps as rows, dark to light (${r.length} rows; ${indigos?.colors.join(' ')})`);
      check(indigos?.name === 'Indigos', `each row is named for its colors (${r.slice(0, 5).map((x) => x.name).join(', ')}…)`);
      await paletteMenu('Show Ramps as Rows');
      const flat = await until(page, async () => (await rows()).length === 0);
      const cells = await page.locator('.swatches-panel .swatch').count();
      check(flat && cells === 64, `Show Ramps as Rows turns them off, back to the palette's ${cells} swatches`);
      await paletteMenu('Show Ramps as Rows');
      check(!!(await until(page, async () => (await rows()).length === r.length)), 'and on again');
    });

    await part('arranging ramps', async () => {
      // the first swatch of the second row, dragged to the start of the first (both at the top of the panel)
      const before = await rows();
      const moving = before[1].colors[0];
      const into = page.locator('.swatches-panel .sw-ramp').nth(0).locator('.swatch').first();
      await into.scrollIntoViewIfNeeded();
      const a = await swatch(moving).boundingBox();
      const b = await into.boundingBox();
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dataset?.tip ?? 'something else', [a.x + a.width / 2, a.y + a.height / 2]);
      const fg = await page.evaluate(() => ({ ...window.__maginetic.fg }));
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 4 });
      await page.mouse.move(b.x + 3, b.y + b.height / 2, { steps: 8 });
      await page.mouse.up();
      const moved = await until(page, async () => (await rows())[0]?.colors[0] === moving);
      const after = await rows();
      check(hit === moving && moved && !after[1]?.colors.includes(moving), `dragging a swatch to the start of another row moves it into that ramp (${moving} on ${hit}; ${after[0]?.name}: ${after[0]?.colors.slice(0, 3).join(' ')}…)`);
      check(same(fg, await page.evaluate(() => ({ ...window.__maginetic.fg }))), 'without picking the color');
      const kept = await until(page, async () => (await storedRamps()).resurrect64?.[0]?.colors[0] === moving.toLowerCase());
      check(!!kept, 'the arrangement is kept in the settings, for this palette');
      await paletteMenu('Find Ramps Again');
      const found = await until(page, async () => same((await rows())[0]?.colors, before[0].colors) && !(await storedRamps()).resurrect64);
      check(!!found && (await toastSeen('ramps in the palette')), 'Find Ramps Again forgets it and finds the ramps in the palette again');
    });

    await part('Color Ramp › Save as ramp', async () => {
      await useSwatch('#4D65B4');
      await menu('Pixel', 'Color Ramp…');
      await page.waitForSelector('.dialog');
      const ticked = await page.locator('.dialog label.check', { hasText: 'Save as ramp' }).evaluate((e) => e.classList.contains('on'));
      const made = await page.locator('.dialog .ramp-preview .ramp-cell').evaluateAll((els) => els.map((e) => e.dataset.tip));
      await dialogButton('Add to My Swatches').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const row = await until(page, async () => (await rows()).find((x) => same([...x.colors].sort(), [...made].sort())));
      check(ticked && made.length === 5 && !!row, `Color Ramp's Save as ramp keeps the new colors together as a row of My Swatches (${row?.name}: ${row?.colors.join(' ')})`);
      const kept = await until(page, async () => (await storedRamps()).custom?.some((r) => same([...r.colors].sort(), made.map((c) => c.toLowerCase()).sort())));
      check(!!kept && (await toastSeen('kept together as the ramp')), 'kept in the settings, and the message says so');
    });

    await part('shading along a ramp', async () => {
      check(!!(await palette('Resurrect 64')), 'back to Resurrect 64');
      check(await pickTool('pencil', 'b'), 'B picks the pencil');
      await useSwatch('#4D65B4');
      await clickDoc(10, 10);
      const painted = await hexAt(10, 10);
      await choose('Normal', 'Shade darker');
      const mode = await page.locator('.optionsbar [role="radio"][aria-checked="true"]').allTextContents();
      check(mode.includes('Ramps'), `the shading inks follow the ramps unless told otherwise (Shade: ${mode.join(', ')})`);
      const seen = [];
      for (let i = 0; i < 3; i++) {
        await clickDoc(10, 10);
        seen.push(await hexAt(10, 10));
      }
      check(painted === '#4d65b4' && same(seen, ['#484a77', '#323353', '#323353']), `Shade darker steps down the ramp a color a click and stops at its dark end (${painted} → ${seen.join(' → ')})`);
      await choose('Shade darker', 'Shade lighter');
      seen.length = 0;
      for (let i = 0; i < 5; i++) {
        await clickDoc(10, 10);
        seen.push(await hexAt(10, 10));
      }
      check(same(seen, ['#484a77', '#4d65b4', '#4d9be6', '#8fd3ff', '#8fd3ff']), `Shade lighter steps up it to the light end (${seen.join(' → ')})`);
      await page.locator('.optionsbar [role="radio"]', { hasText: 'Free' }).click();
      const labels = await page.locator('.optionsbar .opt-label').allTextContents();
      await page.locator('.optionsbar [role="radio"]', { hasText: 'Ramps' }).click();
      const back = await page.locator('.optionsbar .opt-label').allTextContents();
      check(labels.includes('Hue') && labels.includes('Value') && !back.includes('Hue'), `Shade: Free shades by a hue turn and a value step, which Ramps doesn't need (${labels.join(', ')})`);
      await addMask();
      const n = await steps();
      await clickDoc(12, 12);
      check((await toastSeen('shading inks change colors')) && (await steps()) === n, 'on a layer mask the shading inks say why they do nothing');
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => !(await hasMask()))), 'undo takes the mask away');
      await choose('Shade lighter', 'Normal');
    });

    await part('colored and selective outlines', async () => {
      await clearLayer();
      await useSwatch('#4D65B4');
      await page.keyboard.press('m');
      await until(page, async () => (await toolId()) === 'marquee-rect');
      await strokeDoc(page, 8.2, 8.2, 15.8, 15.8);
      await page.keyboard.press('Alt+Backspace');
      await page.keyboard.press('Control+d');
      check(!!(await until(page, async () => (await colorCounts())['#4d65b4'] === 64)), 'a block of the ramp\'s middle color to outline');
      const sides = async () => [await hexAt(7, 11), await hexAt(11, 7), await hexAt(16, 11), await hexAt(11, 16), (await hexAt(7, 7)) || 'clear'].join(' ');

      await outline('Colored (darkest of the ramp)');
      await ok();
      let got = await until(page, async () => (await hexAt(7, 11)) && (await sides()));
      check(got === '#323353 #323353 #323353 #323353 clear' && (await colorCounts())['#323353'] === 32, `Colored draws the outline in the darkest color of the ramp next to it (left, top, right, bottom, corner: ${got})`);
      await page.keyboard.press('Control+z');

      await outline('Selective (sel-out)');
      const shown = await filterRows();
      await ok();
      got = await until(page, async () => (await hexAt(7, 11)) && (await sides()));
      check(shown.some((t) => t.startsWith('Light from')), 'Selective asks where the light comes from');
      check(got === '#484a77 #484a77 #323353 #323353 clear', `Selective is a step lighter on the side the light falls on, from the top left (${got})`);
      await page.keyboard.press('Control+z');

      await outline('Black');
      await ok();
      check(!!(await until(page, async () => (await colorCounts())['#000000'] === 32)), 'a black outline to recolor');
      const n = await steps();
      await outline('Colored (darkest of the ramp)', true);
      const recolorRows = await filterRows();
      await ok();
      const counts = await until(page, async () => {
        const c = await colorCounts();
        return !c['#000000'] && c;
      });
      check(!recolorRows.some((t) => t.startsWith('Width')), 'Recolor existing outline needs no width');
      check(counts?.['#323353'] === 32 && counts['#4d65b4'] === 64 && (await steps()) === n + 1, `Recolor existing outline turns the black outline into the ramp's dark color, as one step (${JSON.stringify(counts)})`);

      await addMask();
      await menu('Pixel', 'Outline…');
      await page.waitForSelector('.filter-dialog');
      const maskRows = await filterRows();
      await filterSelect('Color').click();
      const choices = await page.locator('.menu .mi-label').allTextContents();
      await menuItem('Foreground color').click();
      await dialogButton('Cancel').click();
      check(!maskRows.some((t) => t.startsWith('Recolor')) && choices.includes('Black') && !choices.includes('Colored (darkest of the ramp)'), `on a mask, which has no colors, the Outline filter offers plain colors only (${choices.join(', ')})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => !(await hasMask()));
    });

    await part('ramp gradients', async () => {
      check(await pickTool('gradient', 'g'), 'G picks the gradient');
      await useSwatch('#4D65B4');
      await choose('Foreground → Background', 'Foreground’s ramp');
      const dither = (await optControl('Dither').locator('.dropdown').textContent()).trim();
      const width = await optControl('Width').locator('input.num').inputValue();
      check(dither === '4×4' && width === '50', `a ramp gradient dithers where its colors meet, 4×4 across half the way (Dither ${dither}, Width ${width})`);
      await strokeDoc(page, 0.5, 4.5, 31.5, 4.5);
      // (the gradient fills the layer: its first column is the ramp's dark end once it has landed)
      let cols = (await until(page, async () => {
        const c = await columns();
        return c[0].includes('#323353') && c;
      })) || (await columns());
      const used = [...new Set(cols.flat())];
      const mixed = cols.filter((c) => c.length === 2);
      const neighbours = mixed.every(([p, q]) => Math.abs(INDIGOS.indexOf(p) - INDIGOS.indexOf(q)) === 1);
      check(used.length === 5 && used.every((c) => INDIGOS.includes(c)), `Foreground’s ramp paints with the colors of its ramp only (${used.join(' ')})`);
      check(same(cols[0], ['#323353']) && same(cols[31], ['#8fd3ff']) && mixed.length > 0 && neighbours && cols.every((c) => c.length <= 2), `dark to light, neighbouring colors dithered where they meet (${mixed.length} dithered columns)`);
      await useSwatch('#484A77');
      await useSwatch('#8FD3FF', true);
      await choose('Foreground’s ramp', 'Foreground → Background on the ramp');
      await strokeDoc(page, 0.5, 4.5, 31.5, 4.5);
      cols = (await until(page, async () => {
        const c = await columns();
        return c[0].includes('#484a77') && c;
      })) || (await columns());
      const used2 = [...new Set(cols.flat())];
      check(same(cols[0], ['#484a77']) && same(cols[31], ['#8fd3ff']) && used2.every((c) => INDIGOS.slice(1).includes(c)), `Foreground → Background on the ramp keeps to the ramp's colors between the two (${used2.join(' ')})`);
      await addMask();
      const n = await steps();
      await strokeDoc(page, 0.5, 8.5, 31.5, 8.5);
      check((await toastSeen('A ramp gradient paints colors')) && (await steps()) === n, 'on a layer mask a ramp gradient says why it does nothing');
      await page.keyboard.press('Control+z');
      await until(page, async () => !(await hasMask()));
    });

    await part('Color Cycle', async () => {
      await clearLayer();
      await pickTool('pencil', 'b');
      for (let i = 0; i < 5; i++) {
        await useSwatch(INDIGOS[i]);
        await clickDoc(2 + i, 2);
      }
      await useSwatch('#E83B3B');
      await clickDoc(8, 2);
      const start = [...INDIGOS, '#e83b3b'].join(' ');
      check(same(await cycleRows(), [start]), 'the ramp drawn in a row, and a color of another ramp');
      const n = await steps();
      await menu('Pixel', 'Color Cycle…');
      await page.waitForSelector('.dialog');
      const pick = (await page.locator('.dialog .dropdown').first().textContent()).trim();
      const note = await page.locator('.dialog .form-hint').last().textContent();
      check(pick === 'Indigos (5 px)' && /^Frames 1–5, 4 new\. .*loops seamlessly/.test(note), `Pixel › Color Cycle… picks the ramp the layer uses most, one seamless loop long (${pick}; ${note})`);
      await ok();
      const want = [0, 1, 2, 3, 4].map((k) => [...INDIGOS.map((_, i) => INDIGOS[(i + k) % 5]), '#e83b3b'].join(' '));
      const got = await until(page, async () => (await frameCount()) === 5 && (await cycleRows()));
      check(same(got, want), `it bakes 5 frames, each turning the ramp's colors a place further, other colors kept (frame 2: ${got?.[1]})`);
      check((await steps()) === n + 1 && (await toastSeen('ramp turns over 5 frames')), 'as one undo step');
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => (await frameCount()) === 1)) && same(await cycleRows(), [start]), 'undo takes the frames away');
      await page.keyboard.press('Control+Shift+z');
      check(!!(await until(page, async () => (await frameCount()) === 5)) && same(await cycleRows(), want), 'and redo brings them back');

      await menu('Pixel', 'Color Cycle…');
      await page.waitForSelector('.dialog');
      await dialogButton('OK').click();
      const ask = await until(page, async () => (await page.locator('.dialog .message').count()) && page.locator('.dialog .message').textContent());
      const m = await steps();
      await dialogButton('Cancel').click();
      check(/^Frames 2–5 are already there/.test(ask ?? ''), `run again, it asks before replacing frames (${ask})`);
      check((await steps()) === m && same(await cycleRows(), want), 'and Cancel leaves them');

      // a layer that is the same on all frames, and a selection
      await page.keyboard.press('Control+z');
      await until(page, async () => (await frameCount()) === 1);
      await menu('Layer', 'Same on All Frames');
      await until(page, () => page.evaluate(() => !window.__maginetic.doc.activeRaster.animated));
      await page.keyboard.press('m');
      await strokeDoc(page, 2.2, 2.2, 3.8, 2.8);
      await menu('Pixel', 'Color Cycle…');
      await page.waitForSelector('.dialog');
      const pick2 = (await page.locator('.dialog .dropdown').first().textContent()).trim();
      await dialogButton('OK').click();
      const ask2 = await until(page, async () => (await page.locator('.dialog .message').count()) && page.locator('.dialog .message').textContent());
      await dialogButton('Cycle Colors').click();
      const sel = await until(page, async () => (await frameCount()) === 5 && (await cycleRows()));
      const animated = await page.evaluate(() => window.__maginetic.doc.activeRaster.animated);
      check(/is the same on all frames: it becomes different on each frame/.test(ask2 ?? '') && animated, `on a layer that is the same on all frames it asks, then makes it different on each (${ask2})`);
      check(pick2 === 'Indigos (2 px)' && sel?.[1] === '#484a77 #4d65b4 #4d65b4 #4d9be6 #8fd3ff #e83b3b', `with a selection, only the selected pixels turn (${pick2}; frame 2: ${sel?.[1]})`);
      await page.keyboard.press('Control+d');

      await addMask();
      await menu('Pixel', 'Color Cycle…');
      check(await toastSeen('Color Cycle changes colors'), 'on a layer mask Color Cycle says why it does nothing');
      await page.keyboard.press('Control+z');
      await until(page, async () => !(await hasMask()));
      await menu('Layer', 'New Tilemap Layer…');
      await page.waitForSelector('.dialog');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await menu('Pixel', 'Color Cycle…');
      check(await toastSeen('does not work on tilemap layers yet'), 'nor on a tilemap layer, which it says to convert first');
      await page.keyboard.press('Control+z');
      await until(page, () => page.evaluate(() => !window.__maginetic.doc.activeRaster?.tilemap));
    });

    await part('the bucket\'s custom brush pattern', async () => {
      await clearLayer();
      await pickTool('pencil', 'b');
      await useSwatch('#E83B3B');
      await clickDoc(0, 0);
      await clickDoc(1, 1);
      await useSwatch('#4D65B4');
      await clickDoc(1, 0);
      await page.keyboard.press('m');
      await strokeDoc(page, 0.2, 0.2, 1.8, 1.8);
      await menu('Edit', 'Define Brush from Selection');
      await until(page, async () => (await toolId()) === 'pencil');
      await clearLayer();
      check(await pickTool('bucket', 'g'), 'G and Shift+G pick the bucket');
      await choose('Solid', 'Custom brush');
      await clickDoc(10, 10);
      const at = [[4, 4], [5, 4], [4, 5], [5, 5], [10, 10], [11, 10], [31, 31]];
      const read = () => Promise.all(at.map(([x, y]) => hexAt(x, y)));
      const got = (await until(page, async () => (await hexAt(10, 10)) && read())) || (await read());
      check(same(got, ['#e83b3b', '#4d65b4', '', '#e83b3b', '#e83b3b', '#4d65b4', '#e83b3b']), `Fill: Custom brush repeats the brush across the canvas, lined up with it (${got?.map((c) => c || 'clear').join(' ')})`);
    });
  } catch (err) {
    check(false, `ramps stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 12. shading ----------

async function shading() {
  console.log('\nshading');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** Picks a choice from the dialog's dropdown that shows `current`. */
  const choose = async (current, name) => {
    await page.locator('.dialog .dropdown', { hasText: current }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  /** Test paint: rows of characters (each a color of `key`, others left alone) put on the active layer at (ox, oy). */
  const paint = (rows, key, ox, oy) =>
    page.evaluate(([rows, key, ox, oy]) => {
      const d = window.__maginetic.doc;
      const l = d.activeRaster;
      const tx = d.beginPixels(l, 'layer', { x: 0, y: 0, w: d.width, h: d.height }, 'Test paint');
      rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          if (!key[ch]) return;
          l.ctx.fillStyle = key[ch];
          l.ctx.fillRect(ox + x - l.x, oy + y - l.y, 1, 1);
        }),
      );
      tx.commit();
    }, [rows, key, ox, oy]);
  /** A layer's opaque pixels (the active one's by default) as "x,y" → hex color. */
  const colorsOf = (name) =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = name ? d.layers.find((x) => x.name === name) : d.activeRaster;
      const { width: w, height: h } = l.canvas;
      const px = l.ctx.getImageData(0, 0, w, h).data;
      const out = {};
      for (let i = 0; i < w * h; i++) if (px[i * 4 + 3]) out[`${l.x + (i % w)},${l.y + Math.floor(i / w)}`] = '#' + [0, 1, 2].map((k) => px[i * 4 + k].toString(16).padStart(2, '0')).join('');
      return out;
    }, name);
  /** The pixels that differ between two maps from colorsOf. */
  const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  const opened = () => until(page, async () => (await page.locator('.dialog').count()) === 1);
  const closed = () => page.waitForSelector('.dialog', { state: 'detached' });
  /** Runs Pixel › Shade from Light… with its settings put back to the defaults, `set` changing some, then OK. */
  const shadeOk = async (set = async () => {}) => {
    const before = await steps();
    await menu('Pixel', 'Shade from Light…');
    await opened();
    await dialogButton('Reset').click();
    await set();
    await dialogButton('OK').click();
    await closed();
    return until(page, async () => (await steps()) === before + 1, 10000);
  };

  // a red ball (Resurrect 64's #e83b3b, one step from the dark end of its ramp) with a dark outline, centered at (20, 20)
  const R = 10;
  const ball = [];
  for (let y = -R - 2; y <= R + 2; y++) {
    let row = '';
    for (let x = -R - 2; x <= R + 2; x++) {
      const inside = (a, b) => a * a + b * b <= R * R;
      row += inside(x, y) ? 'r' : inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1) ? 'o' : '.';
    }
    ball.push(row);
  }
  const KEY = { r: '#e83b3b', o: '#2e222f' };
  const REDS = ['#ae2334', '#e83b3b', '#fb6b1d', '#f79617', '#f9c22b'];
  const C = 20;
  const ballAt = (x, y) => ball[y - C + R + 2]?.[x - C + R + 2];
  let flat = {};
  let shaded = {};
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset', { hasText: 'Sprite' }).nth(1).click();
    await until(page, () => docInfo(page));

    await part('Resurrect 64 in the Swatches panel', async () => {
      await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
      await page.locator('.swatches-panel .sw-head .dropdown').click();
      await page.getByRole('menuitem', { name: 'Resurrect 64', exact: true }).click();
      const rows = await until(page, async () => (await page.locator('.swatches-panel .sw-ramp').count()) >= 10 && page.locator('.swatches-panel .sw-ramp').count());
      check(rows >= 10, `the Swatches panel shows Resurrect 64 in ramps (${rows} rows)`);
    });

    await part('Shade from Light on a ball', async () => {
      await paint(ball, KEY, C - R - 2, C - R - 2);
      flat = await colorsOf();
      const before = await steps();
      await menu('Pixel', 'Shade from Light…');
      await opened();
      const hint = await page.locator('.dialog .form-hint').first().textContent();
      check(/first pass/.test(hint ?? '') && /ramp/.test(hint ?? ''), `Pixel › Shade from Light… opens its dialog, saying it is a first pass to refine by hand (${hint})`);
      const light = page.locator('.dialog .form-row', { hasText: 'Light from' });
      check((await light.locator('input').first().inputValue()) === '135' && /0° from the right/.test((await light.getAttribute('data-tip')) ?? ''), 'its light comes from 135°, with the Outline filter\'s tooltip');
      const live = await until(page, () => page.evaluate(() => window.__maginetic.doc.live?.kind === 'replace'));
      check(live && !diff(flat, await colorsOf()).length, 'it previews on the canvas without changing the layer');
      await dialogButton('OK').click();
      await closed();
      await until(page, async () => (await steps()) === before + 1, 10000);
      shaded = await colorsOf();
      const changed = diff(flat, shaded);
      const keys = Object.keys(flat);
      const fill = keys.filter((k) => flat[k] === KEY.r);
      const outline = keys.filter((k) => flat[k] === KEY.o);
      check(changed.length > 60 && same(Object.keys(shaded).sort(), keys.sort()), `OK shades the ball in one undo step, adding and removing no pixels (${changed.length} of ${fill.length} changed, ${(await steps()) - before} step)`);
      check(fill.every((k) => REDS.includes(shaded[k])) && outline.every((k) => shaded[k] === KEY.o), 'the ball takes only colors of its ramp, and its outline stays as it is');
      const lit = shaded[`${C - 6},${C - 6}`];
      const dark = shaded[`${C + 6},${C + 6}`];
      check(REDS.indexOf(lit) > 1 && dark === REDS[0] && shaded[`${C},${C}`] === KEY.r, `lit at the top left (${lit}), shaded at the bottom right (${dark}), the base color in the middle`);
      await page.keyboard.press('Control+z');
      check(!diff(flat, await colorsOf()).length, 'Ctrl+Z takes it all back');
      await page.keyboard.press('Control+Shift+z');
      check(!diff(shaded, await colorsOf()).length, 'Ctrl+Shift+Z puts it back');
      await page.keyboard.press('Control+z');
    });

    await part('a selection', async () => {
      // the right half of the ball
      await page.keyboard.press('m');
      await strokeDoc(page, C + 0.2, 2.2, 40.8, 40.8);
      const b = await page.evaluate(() => window.__maginetic.doc.selection.bounds);
      const ok = await shadeOk();
      const now = await colorsOf();
      const changed = diff(flat, now);
      const outside = changed.filter((k) => {
        const [x, y] = k.split(',').map(Number);
        return x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h;
      });
      // the shading inside matches the whole ball's: the selection's surroundings shape it
      const same2 = changed.filter((k) => now[k] === shaded[k]);
      check(ok && changed.length > 20 && !outside.length && same2.length === changed.length, `with a selection only the selected half changes, shaded as in the whole ball (${changed.length} px, ${outside.length} outside, selection x ${b.x}–${b.x + b.w})`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+d');
    });

    await part('onto a new layer above', async () => {
      const layers0 = (await docInfo(page)).layers;
      const ok = await shadeOk(async () => {
        await choose('Round', 'Flat (lit edges)');
        await choose('In place', 'New layer above');
        await page.waitForTimeout(300);
      });
      const info = await docInfo(page);
      const active = await page.evaluate(() => window.__maginetic.doc.active.name);
      const mine = await colorsOf(layers0[layers0.length - 1]);
      const added = await colorsOf();
      const keys = Object.keys(added);
      check(ok && info.layers.length === layers0.length + 1 && /^Shading/.test(active) && !diff(flat, mine).length, `Output: New layer above adds "${active}" above, active, and leaves the ball's layer as it was (${info.layers.join(', ')})`);
      check(keys.length > 10 && keys.every((k) => flat[k] === KEY.r && REDS.includes(added[k]) && added[k] !== KEY.r), `the new layer holds only the pixels that change, in ramp colors (${keys.length} px, Flat lighting the edges)`);
      await page.keyboard.press('Control+z');
      check((await docInfo(page)).layers.length === layers0.length, 'one undo takes the new layer away');
    });

    await part('colors in no ramp', async () => {
      await paint(['ggg', 'ggg', 'ggg'], { g: '#33aa33' }, 44, 44);
      await menu('Pixel', 'Shade from Light…');
      await opened();
      const note = await until(page, async () => {
        const t = await page.locator('.dialog .form-hint', { hasText: 'no ramp' }).count();
        return t ? page.locator('.dialog .form-hint', { hasText: 'no ramp' }).textContent() : null;
      });
      check(/1 color is in no ramp/.test(note ?? ''), `the dialog counts colors it leaves alone because they are in no ramp (${note})`);
      await dialogButton('Cancel').click();
      await closed();
      check(!diff({ ...flat, '44,44': '#33aa33' }, await colorsOf()).filter((k) => !k.startsWith('4')).length, 'Cancel leaves the layer as it was');
      await page.keyboard.press('Control+z');
    });

    await part('a mask is refused', async () => {
      await menu('Layer', 'Layer Mask', 'Reveal All');
      await until(page, () => page.evaluate(() => !!window.__maginetic.doc.editMask));
      await menu('Pixel', 'Shade from Light…');
      const toast = await until(page, async () => (await page.locator('.toast', { hasText: 'not its mask' }).count()) > 0);
      check(toast && !(await page.locator('.dialog').count()), 'on a layer mask Shade from Light says it works on colors and opens no dialog');
      await menu('Pixel', 'Smooth Jaggies…');
      const toast2 = await until(page, async () => (await page.locator('.toast', { hasText: 'Smooth Jaggies works on the colors' }).count()) > 0);
      check(toast2 && !(await page.locator('.dialog').count()), 'and so does Smooth Jaggies');
      await page.keyboard.press('Control+z');
      check(!(await page.evaluate(() => window.__maginetic.doc.active.mask)), 'undo takes the mask away');
    });

    await part('all frames', async () => {
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await docInfo(page)).frames === 2);
      const before = await steps();
      await menu('Pixel', 'Shade from Light…');
      await opened();
      await dialogButton('Reset').click();
      await page.locator('.dialog label.check', { hasText: 'All 2 frames' }).click();
      await dialogButton('OK').click();
      await closed();
      await until(page, async () => (await steps()) === before + 1, 10000);
      const read = (i) =>
        page.evaluate((i) => {
          const d = window.__maginetic.doc;
          const at = d.frameIndex;
          d.gotoFrame(i);
          const l = d.activeRaster;
          const px = l.ctx.getImageData(26 - l.x, 26 - l.y, 1, 1).data;
          d.gotoFrame(at);
          return '#' + [0, 1, 2].map((k) => px[k].toString(16).padStart(2, '0')).join('');
        }, i);
      const f = [await read(0), await read(1)];
      check(f.every((c) => c === REDS[0]) && (await steps()) === before + 1, `ticking "All 2 frames" shades the ball on both frames in one step (${f.join(', ')})`);
      await page.keyboard.press('Control+z');
      const g = [await read(0), await read(1)];
      check(g.every((c) => c === KEY.r), `one undo takes both back (${g.join(', ')})`);
      // the box is remembered for the session: untick it again
      await menu('Pixel', 'Shade from Light…');
      await opened();
      await page.locator('.dialog label.check', { hasText: 'All 2 frames' }).click();
      await dialogButton('Cancel').click();
      await closed();
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).frames === 1);
    });

    await part('a tilemap layer', async () => {
      await page.keyboard.press('Control+Shift+p');
      await page.locator('.cmdp-input').fill('Convert to Tilemap');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.cmdp-layer', { state: 'detached' });
      /** The tilemap's mode, tile count and a sum over its tiles' pixels (which changes when they do). */
      const tiles = () =>
        page.evaluate(() => {
          const l = window.__maginetic.doc.activeRaster;
          if (!l.tilemap) return null;
          let sum = 0;
          for (const t of l.tilemap.tiles) for (let i = 0; i < t.length; i++) sum = (sum * 31 + t[i] * (i + 1)) % 1000000007;
          return { mode: l.tilemap.mode, count: l.tilemap.tiles.length, sum };
        });
      const t0 = await until(page, tiles);
      const ok = await shadeOk();
      const t1 = await tiles();
      const now = await colorsOf();
      check(ok && t0 && t1 && !diff(shaded, now).length && t1.sum !== t0.sum, `on a tilemap layer it shades the ball as on any layer, its tiles changing with it (${t0?.count} → ${t1?.count} tiles)`);
      await page.keyboard.press('Control+z');
      const t2 = await tiles();
      check(!diff(flat, await colorsOf()).length && t2?.count === t0.count && t2?.sum === t0.sum, 'one undo takes the pixels and tiles back');
      await menu('Layer', 'Tile Mode', 'Manual');
      await menu('Pixel', 'Shade from Light…');
      await opened();
      const warn = await page.locator('.dialog .form-hint.caution').textContent().catch(() => '');
      check(/Manual mode/.test(warn ?? '') && /every use of a tile/.test(warn ?? ''), `in Manual mode the dialog warns that changes reach every use of a tile (${warn})`);
      await dialogButton('Cancel').click();
      await closed();
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      check(!(await tiles()), 'undo makes it an ordinary layer again');
    });

    await part('Smooth Jaggies', async () => {
      // the anti-aliasing lesson's moon, before anti-aliasing, on a new layer
      const moon = [
        '..........oo', '........ooyo', '.......oyyo.', '......oyyyo.', '.....oyyyo..', '.....oyyyo..', '....oyyyyo..',
        '....oyyyyo..', '....oyyyyo..', '...oyyyyyo..', '...oyyyyyyo.', '...oyyyyyyo.', '...oyyyyyyyo', '...oyyyyyyyo',
        '...oyyyyyyyyo', '....oyyyyyyyyo', '....oyyyyyyyyyoo..........oo', '....oyyyyyyyyyyyoo......ooyo',
        '.....oyyyyyyyyyyyyooooooyyo', '.....oyyyyyyyyyyyyyyyyyyyyo', '......oyyyyyyyyyyyyyyyyyyo', '.......oyyyyyyyyyyyyyyyyo',
        '........ooyyyyyyyyyyyyoo', '..........oooyyyyyyooo', '.............oooooo',
      ];
      await page.keyboard.press('Control+Shift+n');
      await until(page, async () => (await docInfo(page)).layers.length === 2);
      await paint(moon, { o: '#45293f', y: '#f9c22b' }, 30, 30);
      const before = await colorsOf();
      const n = await steps();
      await menu('Pixel', 'Smooth Jaggies…');
      await opened();
      const hint = await page.locator('.dialog .form-hint').first().textContent();
      await dialogButton('OK').click();
      await closed();
      await until(page, async () => (await steps()) === n + 1, 10000);
      const now = await colorsOf();
      const changed = diff(before, now);
      // as in the lesson by hand: the elbow of a long step halfway (#cd683d), the pixel along it lighter (#f79617)
      const at = (x, y) => now[`${30 + x},${30 + y - 4}`];
      check(/elbow/.test(hint ?? '') && changed.length === 34 && at(5, 10) === '#cd683d' && at(5, 11) === '#f79617' && at(6, 8) === '#f79617', `Pixel › Smooth Jaggies… anti-aliases the moon as by hand (${changed.length} px; ${at(5, 10)}, ${at(5, 11)}, ${at(6, 8)})`);
      check(changed.every((k) => before[k] === '#f9c22b'), 'only the moon\'s fill changes: its outline and the see-through pixels stay');
      await page.keyboard.press('Control+z');
      check(!diff(before, await colorsOf()).length, 'one undo takes it back');
    });
  } catch (err) {
    check(false, `shading stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 19. rulers, guides and snapping; skew, distort and perspective ----------

async function guides() {
  console.log('\nrulers, guides and transforms');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  // a second profile, for the crash at the end
  let spare = null;
  let { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    // keys held for a drag are let go, and menus and dialogs closed, before the next part
    for (const k of ['Control', 'Alt', 'Shift']) await page.keyboard.up(k);
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  /** A menu item by the start of its name (items with a shortcut show it after the name). */
  const menuItem = (name) => page.getByRole('menuitem', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`) }).first();
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const setTool = (id) => page.evaluate((id) => window.__maginetic.setTool(id), id);
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const lastStep = () =>
    page.evaluate(() => {
      const h = window.__maginetic.doc.history;
      return h.entries[h.index - 1]?.label ?? null;
    });
  const guideList = () => page.evaluate(() => window.__maginetic.doc.guides.map((g) => `${g.dir}${g.pos}`).join(' '));
  /** The guides once they are `want` (or what they are after 5 s). */
  const guidesNow = async (want) => (await until(page, async () => ((await guideList()) === want ? want : null))) || guideList();
  /** Where a document point is on screen, once the view has stopped moving. */
  const screen = async (x, y) => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = '', still = 0; i < 40; i++) {
      const now = await where();
      still = now === last ? still + 1 : 0;
      if (still >= 2) break;
      last = now;
      await page.waitForTimeout(60);
    }
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    return { x: box.x + p.x, y: box.y + p.y };
  };
  /** A mouse drag between two screen points with `keys` held through it; `during` runs before letting go. */
  const dragScreen = async (a, b, keys = [], during = null) => {
    for (const k of keys) await page.keyboard.down(k);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    const seen = during ? await during() : null;
    await page.mouse.up();
    for (const k of [...keys].reverse()) await page.keyboard.up(k);
    return seen;
  };
  const dragDoc = async (x0, y0, x1, y1, keys, during) => dragScreen(await screen(x0, y0), await screen(x1, y1), keys, during);
  const ruler = (which) => page.locator(`.ruler-${which}`).boundingBox();
  /** How many device pixels of the overlay, along a line through screen point (sx, sy), are in the guide colour. */
  const guideInk = (sx, sy, across) =>
    page.evaluate(
      ([sx, sy, across]) => {
        const c = document.querySelector('.view-over');
        const r = c.getBoundingClientRect();
        const k = c.width / r.width;
        const x = Math.round((sx - r.left) * k);
        const y = Math.round((sy - r.top) * k);
        // a strip 9 device pixels long across the guide
        const px = across === 'x' ? c.getContext('2d').getImageData(x - 4, y, 9, 1).data : c.getContext('2d').getImageData(x, y - 4, 1, 9).data;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] === 0x4a && px[i + 1] === 0xff && px[i + 2] === 0xff && px[i + 3] === 255) n++;
        return { n, dpr: devicePixelRatio };
      },
      [sx, sy, across],
    );
  /** Whether a ruler shows the pointer's mark (the accent colour) at a screen position along it. */
  const marked = (which, at) =>
    page.evaluate(
      ([which, at]) => {
        const c = document.querySelector(`.ruler-${which}`);
        const r = c.getBoundingClientRect();
        const k = c.width / r.width;
        const ctx = c.getContext('2d');
        const i = Math.round((at - (which === 'top' ? r.left : r.top)) * k);
        const px = which === 'top' ? ctx.getImageData(i - 1, 0, 3, c.height).data : ctx.getImageData(0, i - 1, c.width, 3).data;
        let n = 0;
        for (let j = 0; j < px.length; j += 4) if (px[j] > 200 && px[j + 1] > 140 && px[j + 1] < 210 && px[j + 2] < 110) n++;
        return n > 0;
      },
      [which, at],
    );
  /** The active layer's pixels over their bounds, as rows of K(black), R(ed), B(lue), ? (another colour) and . (empty). */
  const grid = async () => {
    const p = await layerPixels(page);
    if (!p.length) return [];
    const xs = p.map(([x]) => x);
    const ys = p.map(([, y]) => y);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const rows = Array.from({ length: Math.max(...ys) - y0 + 1 }, () => Array(Math.max(...xs) - x0 + 1).fill('.'));
    for (const [x, y, r, g, b] of p) rows[y - y0][x - x0] = r > 200 && g < 60 && b < 60 ? 'R' : b > 200 && r < 60 && g < 60 ? 'B' : r + g + b < 30 ? 'K' : '?';
    return rows.map((r) => r.join(''));
  };
  const columns = (rows) => (rows.length ? [...rows[0]].map((_, i) => rows.map((r) => r[i]).join('')) : []);
  /**
   * Whether every row of `after` is the same row of `before`, slid sideways by whole pixels, the slides growing (or
   * shrinking) steadily from first row to last: a clean slant. Returns the slides, or null.
   */
  const slid = (before, after) => {
    if (!before.length || after.length !== before.length) return null;
    const at = before.map((row, i) => (after[i].replace(/^\.+|\.+$/g, '') === row ? after[i].search(/[^.]/) : NaN));
    if (at.some(Number.isNaN)) return null;
    const up = at.every((v, i) => !i || v >= at[i - 1]);
    const down = at.every((v, i) => !i || v <= at[i - 1]);
    return up || down ? at : null;
  };
  /** An 8 x 8 box at (12, 12) on the active layer: a black outline, red inside and a 2 x 1 blue mark. */
  const drawBox = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      const l = d.activeRaster;
      l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
      const fill = (c, x, y, w, h) => {
        l.ctx.fillStyle = c;
        l.ctx.fillRect(x - l.x, y - l.y, w, h);
      };
      fill('#000000', 12, 12, 8, 8);
      fill('#ff0000', 13, 13, 6, 6);
      fill('#0000ff', 14, 15, 2, 1);
      d.markPixels(null);
    });
  /** Types into a number field of the options bar. */
  const number = async (label, v) => {
    const input = page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) }).locator('input.num');
    await input.fill(String(v));
    await input.press('Enter');
    await page.evaluate(() => document.activeElement?.blur());
  };
  const field = (label) => page.locator('.optionsbar .opt', { has: page.locator('.opt-label', { hasText: new RegExp(`^${label}$`) }) }).locator('input.num').inputValue();
  /** Starts Free Transform with Pixel art (clean) resampling. */
  const transform = async () => {
    await page.keyboard.press('Control+t');
    await until(page, async () => (await toolId()) === 'transform');
    const current = (await page.locator('.optionsbar .dropdown').filter({ hasText: /Smooth|Nearest|Pixel art/ }).first().textContent()).trim();
    if (current !== 'Pixel art (clean)') {
      await page.locator('.optionsbar .dropdown', { hasText: current }).click();
      await page.getByRole('menuitem', { name: 'Pixel art (clean)', exact: true }).click();
    }
  };
  const apply = async () => {
    await page.keyboard.press('Enter');
    await until(page, async () => (await toolId()) !== 'transform');
  };
  /** The size of what the live preview shows while transforming (its painted pixels), or null before it has any. */
  const preview = () =>
    page.evaluate(() => {
      const c = window.__maginetic.doc.live?.result?.canvas;
      if (!c) return null;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (let i = 3; i < px.length; i += 4) {
        if (!px[i]) continue;
        const x = (i >> 2) % c.width;
        const y = Math.floor((i >> 2) / c.width);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      return x1 < 0 ? null : [x1 - x0 + 1, y1 - y0 + 1];
    });

  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('rulers', async () => {
      const before = await page.locator('.viewport').boundingBox();
      check(!(await page.locator('.ruler-top').isVisible()), 'rulers start hidden');
      await page.keyboard.press('Control+r');
      const shown = await until(page, async () => (await page.locator('.ruler-top').isVisible()) && (await page.locator('.ruler-left').isVisible()));
      const after = await until(page, async () => {
        const b = await page.locator('.viewport').boundingBox();
        return b.y > before.y && b.x > before.x && b;
      });
      check(!!shown && !!after && Math.round(after.x - before.x) === 16 && Math.round(after.y - before.y) === 16, `Ctrl+R shows rulers above and left of the canvas, which makes room for them (${after && [after.x - before.x, after.y - before.y].join(', ')})`);
      // (the settings are written a moment after a change)
      const kept = await until(page, () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').rulers === true));
      check(kept === true, 'and the choice is remembered');
      // the mark on each ruler follows the pointer
      const p = await screen(10.5, 20.5);
      await page.mouse.move(p.x, p.y);
      const both = await until(page, async () => (await marked('top', p.x)) && (await marked('left', p.y)));
      check(!!both, 'a mark on each ruler follows the pointer');
      const ticks = await page.evaluate(() => {
        const c = document.querySelector('.ruler-top');
        const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const seen = new Set();
        for (let i = 0; i < px.length; i += 4) seen.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
        return { colours: seen.size, crisp: c.width === Math.round(c.getBoundingClientRect().width * devicePixelRatio) };
      });
      check(ticks.colours >= 3 && ticks.crisp, `the rulers draw ticks and numbers on whole device pixels (${ticks.colours} colours)`);
    });

    await part('guides from the rulers', async () => {
      const s0 = await steps();
      const top = await ruler('top');
      const left = await ruler('left');
      const a = await screen(16, 8.3);
      await dragScreen({ x: a.x, y: top.y + top.height / 2 }, a);
      const b = await screen(24.3, 16);
      // while one is dragged its position shows beside the pointer
      const label = await dragScreen({ x: left.x + left.width / 2, y: b.y }, b, [], () =>
        until(page, () => page.evaluate(() => (document.querySelector('.view-cursor-label:not([hidden])')?.textContent ?? '').trim())),
      );
      const g = await guidesNow('h8 v24');
      check(g === 'h8 v24', `a guide dragged from the top ruler runs across, one from the left ruler up and down, on whole pixels (${g})`);
      check(label === 'X: 24 px', `the position of a guide being dragged shows beside the pointer (${label})`);
      check((await steps()) === s0 + 2 && (await lastStep()) === 'New Guide', 'each new guide is an undo step');
      const ink = await guideInk((await screen(24, 0)).x, b.y - 30, 'x');
      check(ink.n === Math.max(1, Math.round(ink.dpr)), `guides are drawn as crisp lines one screen pixel wide (${ink.n} device px at ${ink.dpr}x)`);
      await page.keyboard.press('Control+z');
      check((await guidesNow('h8')) === 'h8', 'Ctrl+Z takes the last guide away');
      await page.keyboard.press('Control+Shift+z');
      check((await guidesNow('h8 v24')) === 'h8 v24', 'Ctrl+Shift+Z puts it back');
      // a new guide let go over the ruler again never was
      const s1 = await steps();
      await dragScreen({ x: a.x, y: top.y + top.height / 2 }, { x: a.x + 40, y: top.y + 4 });
      check((await guideList()) === 'h8 v24' && (await steps()) === s1, 'a guide dropped back on its ruler is not made');
    });

    await part('moving and removing guides', async () => {
      await page.keyboard.press('v');
      await until(page, async () => (await toolId()) === 'move');
      const p = await screen(24, 20);
      await page.mouse.move(p.x - 3, p.y);
      await page.mouse.move(p.x, p.y);
      const cursor = await until(page, () => page.evaluate(() => getComputedStyle(document.querySelector('.view-over')).cursor === 'col-resize' && 'col-resize'));
      check(cursor === 'col-resize', 'over a guide the Move tool shows the guide cursor');
      await dragDoc(24, 20, 20.2, 22);
      let g = await guidesNow('h8 v20');
      check(g === 'h8 v20' && (await lastStep()) === 'Move Guide', `the Move tool drags a guide to a new place (${g})`);
      const offset = await page.evaluate(() => [window.__maginetic.doc.activeRaster.x, window.__maginetic.doc.activeRaster.y]);
      check(same(offset, [0, 0]), 'and moves nothing else');
      // dragged back onto its ruler, a guide goes
      const top = await ruler('top');
      const a = await screen(6, 8);
      await dragScreen(a, { x: a.x, y: top.y + top.height / 2 });
      g = await guidesNow('v20');
      check(g === 'v20' && (await lastStep()) === 'Delete Guide', `a guide dragged onto a ruler is deleted (${g})`);
      await page.keyboard.press('Control+z');
      check((await guidesNow('h8 v20')) === 'h8 v20', 'Ctrl+Z brings it back');
      // in another tool, Ctrl picks guides up instead of painting
      await setTool('pencil');
      await dragDoc(20, 4, 22.3, 4, ['Control']);
      g = await guidesNow('h8 v22');
      check(g === 'h8 v22' && (await pixelState(page)).painted === 0, `with the pencil, Ctrl-drag moves a guide and paints nothing (${g})`);
      // locked guides stay put, and the Move tool moves the layer instead
      await page.keyboard.press('Control+Alt+Semicolon');
      await until(page, () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').lockGuides === true));
      await page.keyboard.press('v');
      const s0 = await steps();
      await dragDoc(22, 26, 26, 26);
      const locked = await guideList();
      check(locked === 'h8 v22', `Lock Guides (Ctrl+Alt+;) keeps them from being moved (${locked})`);
      if ((await steps()) > s0) await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+Alt+Semicolon');
      // hidden guides can't be picked up either, and come back with Ctrl+;
      await page.keyboard.press('Control+Semicolon');
      const hidden = await until(page, async () => (await guideInk((await screen(22, 0)).x, (await screen(0, 4)).y, 'x')).n === 0);
      check(!!hidden, 'Ctrl+; hides the guides');
      await page.keyboard.press('Control+Semicolon');
      const back = await until(page, async () => (await guideInk((await screen(22, 0)).x, (await screen(0, 4)).y, 'x')).n > 0);
      check(!!back, 'and shows them again');
    });

    await part('New Guide and Clear Guides', async () => {
      await menu('View', 'Clear Guides');
      check((await guidesNow('')) === '' && (await lastStep()) === 'Clear Guides', 'View › Clear Guides takes every guide away in one step');
      await menu('View', 'New Guide…');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog').getByRole('radio', { name: 'Vertical', exact: true }).click();
      const pos = page.locator('.dialog input.num').first();
      await pos.fill('4*5');
      await pos.press('Tab');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await menu('View', 'New Guide…');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog').getByRole('radio', { name: 'Horizontal', exact: true }).click();
      await page.locator('.dialog input.num').first().fill('12/2');
      await page.locator('.dialog input.num').first().press('Tab');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const g = await guidesNow('v20 h6');
      check(g === 'v20 h6', `View › New Guide… puts one where typed, sums too (${g})`);
    });

    await part('snapping', async () => {
      // zoomed out so that snapping reaches 1.5 pixels (6 screen pixels at 400%)
      await page.evaluate(() => window.__maginetic.view.zoomAt(4));
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
        l.ctx.fillStyle = '#3050c0';
        l.ctx.fillRect(2 - l.x, 9 - l.y, 5, 5);
        d.markPixels(null);
      });
      const at = () => page.evaluate(() => {
        const l = window.__maginetic.doc.activeRaster;
        const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
        for (let i = 3; i < px.length; i += 4) if (px[i]) return [l.x + ((i >> 2) % l.canvas.width), l.y + Math.floor((i >> 2) / l.canvas.width)];
        return null;
      });
      await page.keyboard.press('v');
      await until(page, async () => (await toolId()) === 'move');
      // 17 pixels to the right would leave the box's left edge one short of the guide at 20
      await dragDoc(4.5, 11.5, 21.6, 11.6);
      const moved = await at();
      check(same(moved, [20, 9]), `a layer moved near a guide snaps onto it (box at ${moved})`);
      check((await lastStep()) === 'Move', 'in one Move step');
      await page.keyboard.press('Control+z');
      // the marquee's corners snap to guides
      await page.keyboard.press('m');
      await until(page, async () => (await toolId()) === 'marquee-rect');
      await dragDoc(20.9, 6.8, 27.3, 12.4);
      const sel = await page.evaluate(() => {
        const b = window.__maginetic.doc.selection.bounds;
        return b && [b.x, b.y, b.w, b.h];
      });
      check(same(sel, [20, 6, 7, 6]), `a marquee started near two guides starts on them (${sel})`);
      await page.keyboard.press('Control+d');
      // with View › Snap off (Ctrl+Shift+;) the same moves land where they are let go
      await page.keyboard.press('Control+Shift+Semicolon');
      await until(page, () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').snap === false));
      await dragDoc(20.9, 6.8, 27.3, 12.4);
      const free = await page.evaluate(() => {
        const b = window.__maginetic.doc.selection.bounds;
        return b && [b.x, b.y, b.w, b.h];
      });
      check(same(free, [21, 7, 6, 5]), `with Snap off a marquee starts where pressed (${free})`);
      await page.keyboard.press('Control+d');
      await page.keyboard.press('v');
      await until(page, async () => (await toolId()) === 'move');
      await dragDoc(4.5, 11.5, 21.6, 11.6);
      const loose = await at();
      check(same(loose, [19, 9]), `and a layer moves just as far as it is dragged (box at ${loose})`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+Shift+Semicolon');
      await until(page, () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').snap === true));
      await page.evaluate(() => window.__maginetic.view.fit());
    });

    await part('skew with Pixel art (clean)', async () => {
      await drawBox();
      const before = await grid();
      await transform();
      // Ctrl-dragging the bottom handle to the right slants the box: the bottom row goes 4 pixels right, the top stays
      const live = await dragDoc(16, 20, 20, 20, ['Control'], () => until(page, preview));
      check(same(live, [12, 8]), `Ctrl-dragging a side handle shows the slanted box while dragging (${live?.join(' x ')} preview)`);
      const angle = await field('Skew H');
      check(Math.abs(Number(angle) - 26.6) < 0.2, `and its slant in the Skew H field (${angle}°)`);
      await apply();
      const after = await grid();
      const rows = slid(before, after);
      const left = Math.min(...(await layerPixels(page)).map(([x]) => x));
      check(!!rows && rows[0] === 0 && rows[7] === 4 && left === 12 && !after.join('').includes('?'), `with Pixel art (clean) whole rows slide over, the top one staying put, with no new colours (${rows}: ${after.join(' ')})`);
      check((await lastStep()) === 'Free Transform', 'as one Free Transform step');
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'Ctrl+Z puts the box back');
      // the Skew V field slants it the other way round: whole columns slide up and down
      await transform();
      await number('Skew V', 45);
      const shown = await until(page, async () => {
        const p = await preview();
        return p && p[1] > 8 && p;
      });
      check(!!shown, `typing a skew angle shows it at once (${shown?.join(' x ')} preview)`);
      await apply();
      const cols = slid(columns(before), columns(await grid()));
      check(!!cols && cols[7] - cols[0] === 7 && !(await grid()).join('').includes('?'), `Skew V at 45° slides each column a pixel further than the last (${cols})`);
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'and Ctrl+Z puts it back');
    });

    await part('distort and perspective', async () => {
      const before = await grid();
      await transform();
      // Ctrl-dragging a corner moves it alone
      const live = await dragDoc(20, 12, 23, 9, ['Control'], () => until(page, preview));
      check(!!live && live[0] >= 11 && live[1] >= 11, `Ctrl-dragging a corner distorts the box while dragging (${live?.join(' x ')} preview)`);
      await apply();
      let after = await grid();
      check(after.length === 11 && after[0].length === 11 && !after.join('').includes('?'), `distort pulls one corner out, keeping the art's own colours (${after.join(' ')})`);
      check((await lastStep()) === 'Free Transform', 'in one step');
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'which Ctrl+Z undoes');
      // Ctrl+Alt+Shift-dragging a corner inwards narrows its edge at both ends: perspective
      await transform();
      await dragDoc(20, 12, 18, 12, ['Control', 'Alt', 'Shift']);
      await apply();
      after = await grid();
      const width = (r) => r.replace(/^\.+|\.+$/g, '').length;
      check(after.length === 8 && width(after[0]) === 4 && width(after[7]) === 8 && !after.join('').includes('?'), `perspective narrows the top edge to half and keeps the bottom (${after.join(' ')})`);
      await page.keyboard.press('Control+z');
      check(same(await grid(), before), 'and Ctrl+Z undoes it');
      // Edit › Transform › Perspective makes a plain corner drag do the same, and names the step after it
      await menu('Edit', 'Transform', 'Perspective');
      await until(page, async () => (await toolId()) === 'transform');
      await dragDoc(20, 20, 22, 20);
      await apply();
      after = await grid();
      check(after.length === 8 && width(after[7]) === 12 && (await lastStep()) === 'Perspective', `Edit › Transform › Perspective widens the bottom edge as one Perspective step (${after.join(' ')})`);
      await page.keyboard.press('Control+z');
    });

    await part('a selection, a masked layer and another frame', async () => {
      await drawBox();
      const before = await layerPixels(page);
      /** A row of the layer as "x:colours", from its first painted pixel. */
      const row = (pts, y) => {
        const r = pts.filter((p) => p[1] === y).sort((a, b) => a[0] - b[0]);
        return r.length ? `${r[0][0]}:${r.map(([, , R, G, B]) => (R > 200 && G < 60 && B < 60 ? 'R' : B > 200 && R < 60 && G < 60 ? 'B' : R + G + B < 30 ? 'K' : '?')).join('')}` : '';
      };
      // the selected top half of the box slants on its own
      await page.keyboard.press('m');
      await until(page, async () => (await toolId()) === 'marquee-rect');
      await dragDoc(11.6, 11.6, 20.6, 16.2);
      await transform();
      await number('Skew H', 45);
      await apply();
      const after = await layerPixels(page);
      const kept = [16, 17, 18, 19].every((y) => row(after, y) === row(before, y));
      const top = [12, 13, 14, 15].map((y) => row(after, y));
      const slides = top.map((r) => Number(r.split(':')[0]));
      const whole = top.every((r, i) => r.split(':')[1] === row(before, 12 + i).split(':')[1]);
      check(kept && whole && slides.every((x, i) => !i || x > slides[i - 1]), `skewing selected pixels slides only their rows (${top.join(' ')})`);
      await page.keyboard.press('Control+z');
      check(same(await layerPixels(page), before), 'and Ctrl+Z puts them back');
      await page.keyboard.press('Control+d');

      // a masked layer: the mask goes through the same perspective as the pixels
      await menu('Layer', 'Layer Mask', 'Reveal All');
      await until(page, () => page.evaluate(() => !!window.__maginetic.doc.active?.mask));
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.active;
        // the box's two right-hand columns hidden (a mask shows where it is opaque)
        l.mask.ctx.clearRect(18 - l.x, 0, 2, l.mask.canvas.height);
        d.markPixels(null);
      });
      await transform();
      await dragDoc(20, 12, 18, 12, ['Control', 'Alt', 'Shift']);
      await apply();
      const hidden = await page.evaluate(() => {
        const l = window.__maginetic.doc.active;
        const m = l.mask;
        const px = m.ctx.getImageData(0, 0, m.canvas.width, m.canvas.height).data;
        const at = (y) => {
          const out = [];
          for (let x = 0; x < m.canvas.width; x++) if (px[((y - l.y) * m.canvas.width + x) * 4 + 3] < 128) out.push(l.x + x);
          return out;
        };
        return { top: at(12), bottom: at(19) };
      });
      check(hidden.top.length > 0 && hidden.top.every((x) => x < 18) && same(hidden.bottom, [18, 19]), `the layer's mask leans in with the narrowed top (hidden at ${hidden.top} on top, ${hidden.bottom} below)`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      check(!(await page.evaluate(() => !!window.__maginetic.doc.active?.mask)), 'Ctrl+Z undoes the perspective, then the mask');

      // on a second frame only that frame's picture slants, and the guides stay the document's
      const guidesBefore = await guideList();
      await page.keyboard.press('Alt+n');
      await until(page, () => page.evaluate(() => window.__maginetic.doc.frameIndex === 1));
      await transform();
      await number('Skew H', -45);
      await apply();
      const frames = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const count = () => {
          const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
          let x0 = Infinity;
          let n = 0;
          for (let i = 3; i < px.length; i += 4) {
            if (!px[i]) continue;
            n++;
            x0 = Math.min(x0, l.x + ((i >> 2) % l.canvas.width));
          }
          return [n, x0];
        };
        return [d.withFrame(0, count), d.withFrame(1, count)];
      });
      check(same(frames[0], [64, 12]) && frames[1][0] === 64 && frames[1][1] < 12 && (await guideList()) === guidesBefore, `a skew on frame 2 leaves frame 1 and the guides alone (${JSON.stringify(frames)})`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      await until(page, () => page.evaluate(() => window.__maginetic.doc.frames.length === 1));
    });

    await part('guides in files', async () => {
      const want = await guideList();
      const mgn = path.join(profile, 'guides.mgn');
      await answerSave(app, mgn);
      await page.keyboard.press('Control+s');
      check((await waitForFile(page, mgn))?.subarray(0, 2).toString() === 'PK', 'the document saves as .mgn');
      await page.waitForTimeout(200);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, mgn);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'guides.mgn');
      let g = await guideList();
      check(g === want, `guides come back with the .mgn (${g})`);
      const psd = path.join(profile, 'guides.psd');
      await answerSave(app, psd);
      await page.keyboard.press('Control+Shift+s');
      check((await waitForFile(page, psd))?.subarray(0, 4).toString() === '8BPS', 'and save in a PSD');
      await page.waitForTimeout(200);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, psd);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'guides.psd');
      g = await guideList();
      check(g === want, `which opens with them too (${g})`);
    });

    /** File › New at a size, on a transparent background. */
    const newDoc = async (name, w, h) => {
      await page.keyboard.press('Control+n');
      await page.waitForSelector('.new-dialog');
      await page.locator('.new-dialog .input.wide').fill(name);
      for (const [i, v] of [w, h].entries()) {
        await page.locator('.new-dialog input.num').nth(i).fill(String(v));
        await page.locator('.new-dialog input.num').nth(i).press('Tab');
      }
      await page.locator('.new-form .dropdown').click();
      await page.getByRole('menuitem', { name: 'Transparent', exact: true }).click();
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await until(page, async () => (await docInfo(page))?.name === name);
    };

    await part('a tiny canvas', async () => {
      await newDoc('Tiny', 2, 2);
      const top = await ruler('top');
      const a = await screen(1, 1.1);
      await dragScreen({ x: a.x, y: top.y + top.height / 2 }, a);
      check((await guidesNow('h1')) === 'h1', `a guide goes between the two rows of a 2 x 2 canvas at ${await page.evaluate(() => window.__maginetic.view.zoom * 100)}% (${await guideList()})`);
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        l.ctx.fillStyle = '#000000';
        l.ctx.fillRect(-l.x, -l.y, 2, 1);
        l.ctx.fillStyle = '#ff0000';
        l.ctx.fillRect(-l.x, 1 - l.y, 2, 1);
        d.markPixels(null);
      });
      await transform();
      await number('Skew H', 45);
      await apply();
      const g = await grid();
      check(g.length === 2 && g.join('').replace(/\./g, '') === 'KKRR', `and its two rows skew apart cleanly (${g.join(' ')})`);
    });

    await part('a big photo in perspective', async () => {
      await newDoc('Photo', 3000, 2000);
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const g = l.ctx.createLinearGradient(0, 0, 3000, 2000);
        g.addColorStop(0, '#204080');
        g.addColorStop(1, '#e0a040');
        l.ctx.fillStyle = g;
        l.ctx.fillRect(-l.x, -l.y, 3000, 2000);
        d.markPixels(null);
      });
      await page.keyboard.press('Control+t');
      await until(page, async () => (await toolId()) === 'transform');
      await page.locator('.optionsbar .dropdown').filter({ hasText: /Smooth|Nearest|Pixel art/ }).first().click();
      await page.getByRole('menuitem', { name: 'Smooth', exact: true }).click();
      const t0 = Date.now();
      const live = await dragDoc(3000, 0, 2400, 0, ['Control', 'Alt', 'Shift'], () => until(page, preview, 15000));
      await apply();
      const took = Date.now() - t0;
      const edge = await page.evaluate(() => {
        const l = window.__maginetic.doc.activeRaster;
        const span = (y) => {
          const px = l.ctx.getImageData(0, y - l.y, l.canvas.width, 1).data;
          let n = 0;
          for (let i = 3; i < px.length; i += 4) if (px[i] > 127) n++;
          return n;
        };
        // pixels part see-through, all over the layer: along its slanted sides when they are smooth
        const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
        let soft = 0;
        for (let i = 3; i < px.length; i += 4) if (px[i] > 0 && px[i] < 255) soft++;
        return { top: span(0), bottom: span(1999), soft };
      });
      check(!!live && edge.top < 2000 && edge.bottom > 2900, `a 3000 x 2000 picture goes into perspective, previewed while dragging (top ${edge.top} px wide, bottom ${edge.bottom}, ${took} ms)`);
      check(edge.soft > 1000, `with Smooth its slanted sides are smooth (${edge.soft} soft pixels)`);
      check((await lastStep()) === 'Free Transform', 'in one step');
    });

    await part('guides kept by autosave', async () => {
      // A crash, as in the recovery scenario, in a profile of its own (so no earlier work is offered back): autosave
      // every 3 seconds, guides added, the app killed and started again.
      await shutdown(app);
      spare = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
      ({ app, page } = await launch(spare));
      await page.waitForSelector('.welcome', { timeout: 20000 });
      await page.addInitScript(() => {
        const key = 'maginetic.settings';
        const s = JSON.parse(localStorage.getItem(key) || '{}');
        s.autosaveMinutes = 0.05;
        localStorage.setItem(key, JSON.stringify(s));
      });
      await page.reload();
      await page.waitForSelector('.welcome', { timeout: 20000 });
      await page.locator('.welcome .btn.preset').first().click();
      await until(page, () => docInfo(page));
      for (const [dir, pos] of [['Vertical', '9'], ['Horizontal', '14']]) {
        await menu('View', 'New Guide…');
        await page.waitForSelector('.dialog');
        await page.locator('.dialog').getByRole('radio', { name: dir, exact: true }).click();
        await page.locator('.dialog input.num').first().fill(pos);
        await page.locator('.dialog input.num').first().press('Tab');
        await dialogButton('OK').click();
        await page.waitForSelector('.dialog', { state: 'detached' });
      }
      const want = await guidesNow('v9 h14');
      // autosave has caught up once its snapshot of the document is newer than the last guide
      const since = await page.evaluate(() => Date.now());
      const saved = await until(
        page,
        () =>
          page.evaluate(async (since) => {
            const id = window.__maginetic.doc.id;
            const db = await new Promise((res, rej) => {
              const r = indexedDB.open('maginetic', 1);
              r.onsuccess = () => res(r.result);
              r.onerror = () => rej(r.error);
            });
            try {
              return await new Promise((res, rej) => {
                const r = db.transaction('recovery').objectStore('recovery').get(id);
                r.onsuccess = () => res(!!r.result && r.result.time >= since);
                r.onerror = () => rej(r.error);
              });
            } finally {
              db.close();
            }
          }, since),
        15000,
      );
      check(!!saved, `autosave takes a snapshot of a document with guides (${want})`);
      const gone = app.waitForEvent('close', { timeout: 10000 }).catch(() => {});
      killTree(app);
      await gone;
      // Let Windows release the profile's files, or the new instance finds them locked.
      await new Promise((r) => setTimeout(r, 1500));
      ({ app, page } = await launch(spare));
      await page.getByText('Recover Unsaved Work').first().waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Recover All' }).click();
      await page.waitForFunction(() => window.__maginetic.docs.length === 1);
      const g = await guidesNow(want);
      check(g === want, `and after a crash the recovered document has them (${g})`);
    });
  } catch (err) {
    check(false, `guides stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
    if (spare) removeDir(spare);
  }
}

// ---------- 13. brushes ----------

/**
 * The brush library as kept (IndexedDB), in the panel's order: each set's name, pick mode, spacing, frames mode and
 * brushes ("name wxh", "×n" for an animated one). Null until the app has made it.
 */
const brushLibrary = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const req = indexedDB.open('maginetic-brushes');
        // not made yet: leave that to the app
        req.onupgradeneeded = () => req.transaction.abort();
        req.onerror = () => done(null);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const all = db.transaction('sets').objectStore('sets').getAll();
            all.onsuccess = () =>
              done(
                all.result
                  .sort((a, b) => a.order - b.order)
                  .map((s) => ({
                    name: s.name,
                    pick: s.pick,
                    spacing: s.stroke.spacing,
                    frames: s.stroke.frames,
                    brushes: s.brushes.map((b) => `${b.name} ${b.w}x${b.h}${b.frames.length > 1 ? ` ×${b.frames.length}` : ''}`),
                  })),
              );
            all.onerror = () => done(null);
          } catch {
            done(null);
          } finally {
            db.close();
          }
        };
      }),
  );

async function brushes() {
  console.log('\nbrushes');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  // the pictures to import and the set exported
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-brushes-'));
  let { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  /** A menu item by the start of its name (items with a shortcut show it after the name). */
  const menuItem = (name) => page.getByRole('menuitem', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`) }).first();
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const library = () => brushLibrary(page);
  /** A set of the library by name, once it is kept the way `ok` wants (null if it isn't within 5 s). */
  const keptSet = (name, ok = () => true) => until(page, async () => (await library())?.find((s) => s.name === name && ok(s)) ?? null);
  const lastToast = () => page.locator('.toast').last().textContent();
  /** Answers the next native open dialog with several paths: files, or a folder. */
  const answerOpenAll = (paths) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: f }); }, paths);
  /** Writes a PNG drawn from rows of characters: "." is clear, the others colors of `ink`. */
  const ink = { R: '#c83c3c', B: '#3c5ac8', G: '#3ca03c', Y: '#e8c040' };
  const writePng = async (file, rows) => {
    const b64 = await page.evaluate(
      ([rows, ink]) => {
        const c = document.createElement('canvas');
        c.width = rows[0].length;
        c.height = rows.length;
        const x = c.getContext('2d');
        rows.forEach((row, y) =>
          [...row].forEach((ch, i) => {
            if (ch === '.') return;
            x.fillStyle = ink[ch];
            x.fillRect(i, y, 1, 1);
          }),
        );
        return c.toDataURL('image/png').split(',')[1];
      },
      [rows, ink],
    );
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  };
  /** The Brushes panel: the set it shows, its menu, its brushes and the one painting. */
  const showSet = async (name) => {
    await page.locator('.brushes-panel .bp-head .dropdown').first().click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const panelMenu = async (name) => {
    await page.locator('.brushes-panel').getByRole('button', { name: 'Brush library options' }).click();
    await menuItem(name).click();
  };
  const panelBrushes = () => page.locator('.brushes-panel .bp-brush:not(.bp-basic)').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const painting = () => until(page, async () => ((await page.locator('.brushes-panel .bp-brush.on').count()) ? page.locator('.brushes-panel .bp-brush.on').getAttribute('aria-label') : null));
  /** Opaque pixels of a layer on each frame. */
  const perFrame = (name) =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((x) => x.name === name);
      return d.frames.map((_, i) =>
        d.withFrame(i, () => {
          const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
          let n = 0;
          for (let k = 3; k < px.length; k += 4) if (px[k]) n++;
          return n;
        }),
      );
    }, name);
  const clickDoc = async (x, y) => {
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('0.6.0 brushes', async () => {
      // a brush kept in the settings the way 0.6.0 kept it (RGBA pixels, deflated, in base64), the one painting
      const rgba = Buffer.from([200, 60, 60, 255, 60, 90, 200, 255, 200, 60, 60, 255]);
      const old = { id: 'e2e-old-brush', name: 'Old Brush', w: 3, h: 1, data: zlib.deflateSync(rgba).toString('base64') };
      // written before the page's own scripts run on the next load (the page saves its settings as it goes)
      await page.addInitScript((b) => {
        if (sessionStorage.getItem('e2e-old-brush')) return;
        sessionStorage.setItem('e2e-old-brush', '1');
        const s = JSON.parse(localStorage.getItem('maginetic.settings') || '{}');
        localStorage.setItem('maginetic.settings', JSON.stringify({ ...s, brushes: [b], brush: { id: b.id, orient: 0 } }));
      }, old);
      await page.reload();
      await page.waitForSelector('.welcome', { timeout: 20000 });
      const mine = await keptSet('My Brushes', (s) => s.brushes.length > 0);
      check(mine && same(mine.brushes, ['Old Brush 3x1']), `a brush 0.6.0 kept in the settings moves into My Brushes in the brush library (${mine?.brushes.join(', ')})`);
      const left = await until(page, () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').brushes?.length === 0));
      check(left, 'and out of the settings');
      const names = (await library())?.map((s) => s.name) ?? [];
      check(same(names, ['My Brushes', 'Grass', 'Leaves', 'Flowers', 'Pebbles', 'Sparkles', 'Bricks and Stone', 'Dither Textures']), `the starter sets are there too (${names.join(', ')})`);
    });

    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('the Brushes panel', async () => {
      await menu('Window', 'Brushes');
      const on = await painting();
      check(on === 'Old Brush', `Window › Brushes shows My Brushes, with the old brush still the one painting (${on})`);
      await showSet('Flowers');
      // the panel redraws on the next animation frame
      await until(page, async () => (await panelBrushes()).includes('Daisy'));
      const flowers = await panelBrushes();
      check(same(flowers, ['Daisy', 'Poppy', 'Forget-me-not', 'Buttercup', 'Pink', 'Tiny Blooms']), `the Flowers starter set shows its brushes (${flowers.join(', ')})`);
      const daisy = page.locator('.brushes-panel .bp-brush[aria-label="Daisy"]');
      const box = await daisy.locator('canvas').boundingBox();
      check(box && Math.round(box.width) === 24 && Math.round(box.height) === 24, `each as a 24 px picture (${box?.width} x ${box?.height})`);
      await daisy.click();
      const tool = await toolId();
      check(['pencil', 'brush'].includes(tool) && (await painting()) === 'Daisy', `clicking Daisy paints with it (${tool})`);
      const s0 = await steps();
      await strokeDoc(page, 2, 16, 30, 16);
      const px = await layerPixels(page);
      const colors = new Set(px.map(([, , r, g, b]) => `${r},${g},${b}`));
      check(px.length >= 20 && colors.size >= 3 && (await steps()) === s0 + 1, `a stroke strews the set's flowers in their own colors, as one step (${px.length} px in ${colors.size} colors)`);
      await page.keyboard.press('Control+z');
      check((await layerPixels(page)).length === 0, 'undo takes them back');
    });

    await part('importing pictures', async () => {
      const sheet = path.join(work, 'sheet.png');
      await writePng(sheet, ['RR..B', 'RR..B', '.....', 'GGG..']);
      const leaves = [path.join(work, '~leaf1.png'), path.join(work, '~leaf2.png')];
      await writePng(leaves[0], ['.G.', 'GGG', '.G.']);
      await writePng(leaves[1], ['GG', 'GG']);
      await answerOpenAll([sheet, ...leaves]);
      await menu('Edit', 'Import Brushes…');
      await page.waitForSelector('.dialog.brush-import');
      const info = () => page.locator('.dialog .bi-info').textContent();
      let said = await info();
      check(said.startsWith('3 brushes from 3 pictures, 1 random set among them.'), `Edit › Import Brushes… shows what comes in (${said})`);
      await page.locator('.dialog').getByRole('radio', { name: 'Each shape' }).click();
      said = await info();
      const shown = await page.locator('.dialog .bi-preview .bi-thumb').count();
      const group = await page.locator('.dialog .bi-group').textContent();
      check(said.startsWith('5 brushes from 3 pictures') && shown === 5 && group === 'Random set "leaf"', `cut into shapes, the sheet gives three, and the "~" pictures make a random set (${said} ${shown} shown; ${group})`);
      await page.locator('.dialog .bi-name').fill('Shapes');
      await dialogButton('Import').click();
      const shapes = await keptSet('Shapes');
      check(shapes && same(shapes.brushes, ['sheet 1 2x2', 'sheet 2 1x2', 'sheet 3 3x1']), `the shapes make the set "Shapes" (${shapes?.brushes.join(', ')})`);
      const leaf = await keptSet('leaf');
      check(leaf?.pick === 'random' && same(leaf.brushes, ['leaf1 3x3', 'leaf2 2x2']), `the "~" pictures a set "leaf" that picks at random (${leaf ? `${leaf.pick}: ${leaf.brushes.join(', ')}` : 'none'})`);
      const note = await lastToast();
      check(/^Imported 5 brushes into 2 sets/.test(note) && (await painting()) === 'sheet 1', `a note says what came in, and the first new brush is the one painting (${note})`);
    });

    await part('importing a folder', async () => {
      const folder = path.join(work, 'Rocks');
      fs.mkdirSync(path.join(folder, 'Stones'), { recursive: true });
      await writePng(path.join(folder, 'boulder.png'), ['.YY.', 'YYYY', 'YYYY']);
      await writePng(path.join(folder, 'Stones', 'a.png'), ['Y']);
      await writePng(path.join(folder, 'Stones', 'b.png'), ['YY']);
      await answerOpenAll([folder]);
      await panelMenu('Import Brush Folder…');
      await page.waitForSelector('.dialog.brush-import');
      const said = await page.locator('.dialog .bi-info').textContent();
      check(said.startsWith('3 brushes from 3 pictures, 1 random set among them.'), `Import Brush Folder… reads the folder and the one inside it (${said})`);
      await dialogButton('Import').click();
      const rocks = await keptSet('Rocks');
      const stones = await keptSet('Stones');
      check(rocks && same(rocks.brushes, ['boulder 4x3']) && stones?.pick === 'random' && same(stones.brushes, ['a 1x1', 'b 2x1']), `the folder makes "Rocks", and the folder inside it a random set "Stones" (${rocks?.brushes.join(', ')}; ${stones?.brushes.join(', ')})`);
    });

    await part('exporting a set', async () => {
      await showSet('Shapes');
      const zip = path.join(work, 'Shapes.zip');
      await answerSave(app, zip);
      await panelMenu('Export This Set…');
      const bytes = await waitForFile(page, zip);
      const text = bytes?.toString('latin1') ?? '';
      check(text.startsWith('PK') && text.includes('set.json') && text.includes('001 sheet 1.png') && text.includes('003 sheet 3.png'), `Export This Set… writes a zip of set.json and a PNG per brush (${bytes?.length ?? 0} bytes)`);
      await answerOpen(app, zip);
      await menu('Edit', 'Import Brushes…');
      const back = await keptSet('Shapes 2');
      check(back && same(back.brushes, (await keptSet('Shapes'))?.brushes), `importing the zip brings the set back whole, as "Shapes 2" (${back?.brushes.join(', ')})`);
    });

    await part('set options', async () => {
      await showSet('Shapes 2');
      await panelMenu('Set Options…');
      await page.waitForSelector('.dialog');
      const row = (label) => page.locator('.dialog .form-row', { has: page.locator('label', { hasText: new RegExp(`^${label}$`) }) });
      await row('Pick').locator('.dropdown').click();
      await page.getByRole('menuitem', { name: 'In order', exact: true }).click();
      await row('Spacing').locator('input').fill('3');
      await row('Spacing').locator('input').press('Tab');
      await dialogButton('OK').click();
      const set = await keptSet('Shapes 2', (s) => s.pick === 'order' && s.spacing === 3);
      check(!!set, 'Set Options… sets how the set picks and spaces its stamps, kept in the library');
      const pick = await until(page, async () => ((await page.locator('.brushes-panel .bp-pick').textContent())?.includes('In order') ? true : null));
      check(pick === true, 'the panel shows the new pick mode');
      const s0 = await steps();
      await panelMenu('Delete Set…');
      await page.waitForSelector('.dialog');
      const asked = await page.locator('.dialog').textContent();
      check(asked.includes('Delete the set "Shapes 2" and its 3 brushes?'), 'Delete Set… asks first');
      await dialogButton('Delete').click();
      const gone = await until(page, async () => ((await library())?.some((s) => s.name === 'Shapes 2') === false ? true : null));
      check(gone === true && (await steps()) === s0, 'and takes the set out of the library, which undo leaves alone');
    });

    await part('an animated brush stamped across frames', async () => {
      // a dot that grows into a line over three frames, drawn with the pencil's own tip
      await page.locator('.brushes-panel .bp-basic').click();
      await page.keyboard.press('b');
      for (let i = 0; i < 3 && (await toolId()) !== 'pencil'; i++) await page.keyboard.press('Shift+B');
      const layer = await page.evaluate(() => window.__maginetic.doc.active.name);
      await clickDoc(2.5, 2.5);
      await page.keyboard.press('Alt+Shift+N');
      await strokeDoc(page, 2.5, 2.5, 4.5, 2.5);
      await page.keyboard.press('Alt+Shift+N');
      await strokeDoc(page, 2.5, 2.5, 6.5, 2.5);
      const drawn = await perFrame(layer);
      check(same(drawn, [1, 3, 5]), `three frames drawn with the pencil (${drawn.join(', ')} px)`);
      await menu('Edit', 'Define Brush from Frames');
      const mine = await keptSet('My Brushes', (s) => s.brushes.length === 2);
      check(mine?.brushes[1] === 'Brush 2 5x1 ×3', `Edit › Define Brush from Frames makes one animated brush of them (${mine?.brushes.join(', ')})`);
      const made = await lastToast();
      check(made.startsWith('Made "Brush 2" (5 × 1) from all 3 frames.'), `and says so (${made})`);
      // its set stamps the frames across animation frames: a click on a new layer, from the second frame
      await page.locator('.optionsbar .opt', { hasText: 'Frames' }).locator('.dropdown').click();
      await page.getByRole('menuitem', { name: 'Across frames', exact: true }).click();
      check(!!(await keptSet('My Brushes', (s) => s.frames === 'frames')), 'the options bar sets My Brushes to stamp across frames');
      await page.keyboard.press('Control+Shift+n');
      const fresh = await page.evaluate(() => window.__maginetic.doc.active.name);
      await page.keyboard.press('Home');
      await page.keyboard.press('Period');
      const s0 = await steps();
      await clickDoc(10.5, 10.5);
      await page.waitForSelector('.dialog');
      const asked = (await page.locator('.dialog').textContent()) ?? '';
      check(asked.includes('"Brush 2" has 3 frames, and there are 2 frames from this one to the end. Add 1 frame at the end'), `a click asks before adding the frame the brush needs (${asked})`);
      await dialogButton('Add Frames').click();
      const got = await until(page, async () => {
        const p = await perFrame(fresh);
        return p.length === 4 ? p : null;
      });
      check(same(got, [0, 1, 3, 5]) && (await steps()) === s0 + 1, `brush frame k goes on animation frame k from this one, as one step (${got?.join(', ')} px)`);
      await page.keyboard.press('Control+z');
      const undone = await perFrame(fresh);
      check(same(undone, [0, 0, 0]), `undo takes the stamps and the added frame back (${undone.join(', ')})`);
      await page.keyboard.press('Control+Shift+z');
      const redone = await perFrame(fresh);
      check(same(redone, [0, 1, 3, 5]), `redo puts them back (${redone.join(', ')})`);
    });

    await part('after a restart', async () => {
      await shutdown(app);
      ({ app, page } = await launch(profile));
      await page.waitForSelector('.welcome', { timeout: 20000 });
      const names = (await until(page, async () => ((await library())?.length ? library() : null)))?.map((s) => s.name) ?? [];
      check(['My Brushes', 'Shapes', 'leaf', 'Rocks', 'Stones'].every((n) => names.includes(n)) && !names.includes('Shapes 2'), `the brush library is kept (${names.join(', ')})`);
      await page.locator('.welcome .btn.preset').first().click();
      await until(page, () => docInfo(page));
      await menu('Window', 'Brushes');
      const on = await painting();
      check(on === 'Brush 2', `and so is the brush painting (${on})`);
    });
  } catch (err) {
    check(false, `brushes stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
    removeDir(work);
  }
}

// ---------- 15. light preview ----------

/** A hash of the Light Preview panel's picture as drawn (the lights' handles and ring are elements over it). */
const litKey = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.lp-canvas');
    if (!c?.isConnected || !c.width || !c.height) return '';
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < px.length; i++) h = (Math.imul(h, 31) + px[i]) | 0;
    return `${c.width}x${c.height}:${h >>> 0}`;
  });

/**
 * The Light Preview panel's picture of a small document: an [r, g, b] for each of its pixels (read at the pixel's
 * middle), and how many canvas pixels a document pixel takes; null while the panel shows no picture.
 */
const litPicture = (page) =>
  page.evaluate(() => {
    const d = window.__maginetic.doc;
    const c = document.querySelector('.lp-canvas');
    if (!d || !c?.isConnected || !c.width || !c.height) return null;
    const { width: W, height: H } = c;
    const px = c.getContext('2d').getImageData(0, 0, W, H).data;
    // the picture is wherever the panel's background isn't (a checkerboard fills it under the sprite)
    const at = (x, y) => (y * W + x) * 4;
    const isBg = (i) => px[i] === px[0] && px[i + 1] === px[1] && px[i + 2] === px[2];
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (isBg(at(x, y))) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
    if (x1 < 0) return null;
    const s = (x1 - x0 + 1) / d.width;
    const out = [];
    for (let y = 0; y < d.height; y++) {
      for (let x = 0; x < d.width; x++) {
        const i = at(Math.floor(x0 + (x + 0.5) * s), Math.floor(y0 + (y + 0.5) * s));
        out.push([px[i], px[i + 1], px[i + 2]]);
      }
    }
    return { w: d.width, h: d.height, s, dpr: devicePixelRatio, px: out };
  });

async function lightPreview() {
  console.log('\nlight preview');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  // each part reports on its own, so one failure doesn't hide the rest
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  /** A menu item by the start of its name (items with a shortcut show it after the name). */
  const menuItem = (name) => page.getByRole('menuitem', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`) }).first();
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const nums = (scope = '.dialog') => page.locator(`${scope} input.num`);
  const history = () =>
    page.evaluate(() => {
      const h = window.__maginetic.doc.history;
      return { index: h.index, label: h.entries[h.index - 1]?.label ?? '' };
    });
  /** The document's lights as it keeps them (none until its lighting is first changed). */
  const lights = () =>
    page.evaluate(() => (window.__maginetic.doc?.lighting?.lights ?? []).map(({ x, y, height, radius, color, intensity, on }) => ({ x, y, height, radius, color, intensity, on })));
  const chips = () => page.locator('.lp-chip').count();
  const source = () => page.locator('.lp-source .dd-label').textContent();
  /** Every frame of the document flattened, with its layer names: what the lights must never change. */
  const artKey = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      let h = 0;
      for (let i = 0; i < d.frames.length; i++) {
        const px = d.renderFrame(i).getContext('2d').getImageData(0, 0, d.width, d.height).data;
        for (let k = 0; k < px.length; k++) h = (Math.imul(h, 31) + px[k]) | 0;
      }
      return `${d.layers.map((l) => l.name).join(',')}:${h >>> 0}`;
    });
  /** The panel's picture once it has stayed the same for a moment (drawn after the last change). */
  const settled = async () => {
    let last = '';
    for (let i = 0; i < 100; i++) {
      const k = await litKey(page);
      if (k && k === last) return k;
      last = k;
      await page.waitForTimeout(120);
    }
    return last;
  };
  /** Waits for the panel's picture to differ from `key`: the new one, or null after 15 s. */
  const changedFrom = (key) =>
    until(
      page,
      async () => {
        const k = await litKey(page);
        return k && k !== key ? k : null;
      },
      15000,
    );
  /** The mean of fn([r, g, b]) over the panel picture's pixels from (x0, y0) to (x1, y1). */
  const mean = (pic, x0, y0, x1, y1, fn) => {
    let sum = 0;
    let n = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        sum += fn(pic.px[y * pic.w + x]);
        n++;
      }
    }
    return sum / n;
  };
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  /** Drags light n (from 1) over the panel's picture by (dx, dy) document pixels. */
  const dragLight = async (n, dx, dy) => {
    const pic = await litPicture(page);
    const k = pic.s / pic.dpr;
    const b = await page.locator('.lp-light').nth(n - 1).boundingBox();
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx * k, y + dy * k, { steps: 8 });
    await page.mouse.up();
  };
  /** A filled ball on frame i of layer `name` (or the active layer), as one undo step. */
  const ball = (i, cx, cy, r, color, name) =>
    page.evaluate(
      ([i, cx, cy, r, color, name]) => {
        const d = window.__maginetic.doc;
        const l = name ? d.layers.find((x) => x.name === name) : d.activeRaster;
        d.setActive(l.id);
        d.gotoFrame(i);
        const tx = d.beginPixels(l, 'layer', { x: 0, y: 0, w: d.width, h: d.height }, 'Test ball');
        l.ctx.fillStyle = color;
        l.ctx.beginPath();
        l.ctx.arc(cx - l.x, cy - l.y, r, 0, Math.PI * 2);
        l.ctx.fill();
        tx.commit();
      },
      [i, cx, cy, r, color, name],
    );
  /** File › New, w × h, on a background chosen by name (or the one last used). */
  const newDoc = async (name, w, h, background) => {
    await page.keyboard.press('Control+n');
    await page.waitForSelector('.new-dialog');
    await page.locator('.new-dialog .input.wide').fill(name);
    for (const [k, v] of [[0, w], [1, h]]) {
      await nums('.new-dialog').nth(k).fill(String(v));
      await nums('.new-dialog').nth(k).press('Tab');
    }
    if (background) {
      await page.locator('.new-form .dropdown').click();
      await page.getByRole('menuitem', { name: background, exact: true }).click();
    }
    await dialogButton('Create').click();
    await page.waitForSelector('.dialog', { state: 'detached' });
    await until(page, async () => (await docInfo(page))?.name === name);
  };
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    let art = '';
    await part('a sprite to light', async () => {
      await page.locator('.welcome .btn.preset', { hasText: 'Platformer hero' }).click();
      await until(page, () => docInfo(page));
      await ball(1, 20, 18, 8, '#c86440', 'Body');
      await ball(0, 12, 18, 8, '#c86440', 'Body');
      const f = await frameState(page);
      check(f.index === 0 && f.pixels[0] > 150 && f.pixels[1] > 150, `a ball on each of the first two frames of a sprite (${f.pixels.slice(0, 2).join(', ')} px)`);
      art = await artKey();
    });

    let first = '';
    await part('the Light Preview panel', async () => {
      await menu('Window', 'Light Preview');
      await page.waitForSelector('.lp-panel');
      const tab = await page.locator('.panel-tab.active', { hasText: 'Light' }).count();
      const pic = await until(page, () => litPicture(page), 15000);
      first = await settled();
      check(tab === 1 && !!pic && (await chips()) === 1 && (await page.locator('.lp-light').count()) === 1, 'Window › Light Preview shows the sprite lit by a light');
      const stored = await page.evaluate(() => window.__maginetic.doc.lighting);
      check((await source()) === 'Generate from sprite' && stored === null, `with normals made from the sprite, and nothing kept in the document until a light changes (${await source()})`);
      // the light stands at the top left: that side of the ball is lit, the other in shadow
      const lit = await litPicture(page);
      const near = mean(lit, 8, 14, 10, 16, lum);
      const far = mean(lit, 14, 20, 16, 22, lum);
      check(near > far + 20, `the side of the ball facing the light is the lit one (${Math.round(near)} against ${Math.round(far)})`);
    });

    await part('normal map options', async () => {
      const h0 = await history();
      await page.locator('.lp-bar .icon-btn').click();
      await page.waitForSelector('.dialog');
      // the first number is the bevel
      await nums().first().fill('8');
      await nums().first().press('Tab');
      check(!!(await changedFrom(first)), 'the normal map options show on the panel as they change');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const h = await history();
      const bevel = await page.evaluate(() => window.__maginetic.doc.lighting?.normals.gen.bevel);
      check(h.index === h0.index + 1 && h.label === 'Normal Map Options' && bevel === 8, `OK keeps them as one undo step (${h.label}, a bevel of ${bevel})`);
    });

    let three = '';
    await part('adding lights', async () => {
      const before = await settled();
      const h0 = await history();
      await page.locator('.lp-add').click();
      await page.locator('.lp-add').click();
      // the panel draws its chips and handles after the document has the lights, so wait for both
      const rows = () => page.locator('.lp-light').count();
      const ls = await until(page, async () => {
        const l = await lights();
        return l.length === 3 && (await chips()) === 3 && (await rows()) === 3 ? l : null;
      });
      const h = await history();
      const colors = (ls ?? (await lights())).map((l) => l.color);
      check(!!ls && same(colors, ['#ffe6bf', '#6fa8ff', '#ff6a55']), `+ adds two more lights, each in a color of its own (${colors.join(', ')}; ${await chips()} chips, ${await rows()} handles)`);
      check(h.index === h0.index + 2 && h.label === 'Add Light', `one undo step each (${h.index - h0.index}: ${h.label})`);
      check(!!(await changedFrom(before)), 'and they light the sprite');
      three = await settled();
    });

    let moved = '';
    await part('moving a light', async () => {
      const pic0 = await litPicture(page);
      const h0 = await history();
      // the red light, added last and so the one chosen, goes from the top right to the bottom left
      await dragLight(3, -23, 22);
      const p = await until(page, async () => {
        const l = await lights();
        return l[2] && l[2].x < 10 ? l[2] : null;
      });
      const h = await history();
      check(p && Math.abs(p.x - 4) <= 1 && Math.abs(p.y - 28) <= 1 && h.index === h0.index + 1 && h.label === 'Move Light', `dragging a light moves it, as one undo step (to ${p?.x}, ${p?.y}: ${h.label})`);
      check(!!(await changedFrom(three)), 'and the panel shows it lighting the sprite from there');
      moved = await settled();
      const pic1 = await litPicture(page);
      const red = ([r, g]) => r - g;
      const was = mean(pic0, 8, 19, 10, 22, red);
      const now = mean(pic1, 8, 19, 10, 22, red);
      check(now > was + 10, `the side of the ball it went to turns red (${Math.round(was)} → ${Math.round(now)})`);
      check((await artKey()) === art, 'none of the lights changed a pixel of the document');
    });

    await part('undo and redo', async () => {
      await page.keyboard.press('Control+z');
      const back = await until(page, async () => {
        const l = await lights();
        return l[2]?.x === 27 ? l[2] : null;
      });
      const shown = await changedFrom(moved);
      check(back?.y === 6 && shown === three, `Ctrl+Z puts the light back, and the panel shows what it showed before (${back?.x}, ${back?.y})`);
      await page.keyboard.press('Control+y');
      const again = await until(page, async () => {
        const l = await lights();
        return l[2]?.x < 10 ? l[2] : null;
      });
      check(!!again && (await changedFrom(three)) === moved, `Ctrl+Y moves it again (${again?.x}, ${again?.y})`);
    });

    await part('painting', async () => {
      const before = await settled();
      const pic0 = await litPicture(page);
      await page.evaluate(() => {
        window.__maginetic.setTool('pencil');
        window.__maginetic.setFg({ r: 0, g: 0, b: 0 });
      });
      await strokeDoc(page, 7.5, 15.5, 17.5, 15.5);
      check(!!(await changedFrom(before)), 'painting changes the lit picture');
      await settled();
      const pic1 = await litPicture(page);
      const was = lum(pic0.px[15 * 32 + 12]);
      const now = lum(pic1.px[15 * 32 + 12]);
      check(was > 40 && now < 20, `with the black line just drawn across the ball (${Math.round(was)} → ${Math.round(now)})`);
      art = await artKey();
    });

    await part('frames and playback', async () => {
      const f0 = await settled();
      const pic0 = await litPicture(page);
      await menu('Animation', 'Next Frame');
      const f1 = await changedFrom(f0);
      await settled();
      const pic1 = await litPicture(page);
      // the ball stands further right on the second frame
      const was = lum(pic0.px[18 * 32 + 25]);
      const now = lum(pic1.px[18 * 32 + 25]);
      check(!!f1 && was - now > 40, `the panel lights the frame shown (${Math.round(was)} → ${Math.round(now)} where the second frame's ball is)`);
      await menu('Animation', 'Play');
      const seen = new Set();
      await until(
        page,
        async () => {
          seen.add(await litKey(page));
          return seen.size >= 3;
        },
        15000,
      );
      await menu('Animation', 'Stop');
      check(seen.size >= 3, `and keeps up while the animation plays (${seen.size} pictures)`);
      await menu('Animation', 'First Frame');
      await until(page, async () => (await frameState(page)).index === 0);
    });

    await part('Bake Light to New Layer', async () => {
      await settled();
      const pic = await litPicture(page);
      const h0 = await history();
      const layers0 = (await docInfo(page)).layers;
      const opaque0 = (await frameState(page)).pixels[0];
      await page.locator('.lp-bake-btn').click();
      const d = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.includes('Baked Light') ? x : null;
      });
      const h = await history();
      check(d && same(d.layers, [...layers0, 'Baked Light']) && h.index === h0.index + 1 && h.label === 'Bake Light', `Bake to New Layer puts the lit frame on a new layer at the top, as one undo step (${d?.layers.join(', ')}: ${h.label})`);
      const baked = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.layers.find((x) => x.name === 'Baked Light');
        const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
        let n = 0;
        for (let i = 3; i < px.length; i += 4) if (px[i]) n++;
        const at = (x, y) => Array.from(l.ctx.getImageData(x - l.x, y - l.y, 1, 1).data.slice(0, 3));
        return { active: d.active === l, opaque: n, px: [at(9, 20), at(14, 22), at(12, 14)] };
      });
      const want = [pic.px[20 * 32 + 9], pic.px[22 * 32 + 14], pic.px[14 * 32 + 12]];
      const off = Math.max(...baked.px.flatMap((c, k) => c.map((v, j) => Math.abs(v - want[k][j]))));
      check(baked.active && baked.opaque === opaque0 && off <= 2, `its pixels are the lit sprite the panel showed (${baked.opaque} of ${opaque0} px, off by at most ${off})`);
      check((await framePixels(page, 'Baked Light', 1)).length === 0, 'on this frame only');
      await page.keyboard.press('Control+z');
      const back = await until(page, async () => ((await docInfo(page)).layers.includes('Baked Light') ? null : true));
      check(back && (await history()).index === h0.index && (await artKey()) === art, 'Ctrl+Z takes the new layer away again');

      await page.locator('.lp-bake .dropdown').click();
      await page.getByRole('menuitem', { name: 'All frames', exact: true }).click();
      await page.locator('.lp-bake-btn').click();
      await until(page, async () => (await docInfo(page)).layers.includes('Baked Light'));
      const h2 = await history();
      const counts = [];
      for (let i = 0; i < 3; i++) counts.push((await framePixels(page, 'Baked Light', i)).length);
      check(counts[0] > 150 && counts[1] > 150 && counts[2] === 0 && h2.index === h0.index + 1 && h2.label === 'Bake Light on All Frames', `All frames bakes every frame onto the layer, as one undo step (${counts.join(', ')} px: ${h2.label})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => ((await docInfo(page)).layers.includes('Baked Light') ? null : true));
      check((await artKey()) === art, 'and Ctrl+Z takes that away too');
    });

    // (left on, so the .mgn round trip keeps them too)
    await part('light bands and snapping to the palette', async () => {
      const colorsIn = (pic) => new Set(pic.px.map((c) => c.join())).size;
      const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      await settled();
      const smooth = await litPicture(page);
      const h0 = await history();
      await page.locator('.lp-controls .dropdown', { hasText: 'Smooth' }).click();
      await page.getByRole('menuitem', { name: '2 bands', exact: true }).click();
      const banded = await until(page, async () => {
        const p = await litPicture(page);
        return p && colorsIn(p) < colorsIn(smooth) ? p : null;
      });
      const h1 = await history();
      check(!!banded && h1.index === h0.index + 1 && h1.label === 'Light Bands', `2 bands light the sprite in steps, as one undo step (${colorsIn(smooth)} → ${banded ? colorsIn(banded) : '?'} colors: ${h1.label})`);

      // the sprite has no palette of its own, so the light snaps to the Swatches panel's
      const swatches = async (name) => {
        await page.locator('.panel-tab', { hasText: 'Swatches' }).click();
        await page.locator('.swatches-panel .sw-head .dropdown').click();
        await page.getByRole('menuitem', { name, exact: true }).click();
        return page.locator('.swatches-panel .swatch').evaluateAll((els) => els.map((e) => e.dataset.tip.toLowerCase()));
      };
      const opaque = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const px = d.renderFrame(d.frameIndex).getContext('2d').getImageData(0, 0, d.width, d.height).data;
        return Array.from({ length: d.width * d.height }, (_, i) => px[i * 4 + 3] === 255);
      });
      const snappedTo = (colors) =>
        until(
          page,
          async () => {
            const p = await litPicture(page);
            return p && p.px.every((c, i) => !opaque[i] || colors.includes(hex(c))) ? p : null;
          },
          5000,
        );
      const pico = await swatches('PICO-8');
      await page.locator('.lp-controls .check', { hasText: 'Snap to palette' }).click();
      const snapped = await snappedTo(pico);
      const h2 = await history();
      check(!!snapped && h2.index === h0.index + 2 && h2.label === 'Snap Light to Palette', `Snap to palette lights the sprite in the palette's colors only (${snapped ? colorsIn(snapped) : '?'} colors: ${h2.label})`);
      // (the Swatches panel says nothing when its palette changes)
      const sweetie = await swatches('Sweetie 16');
      check(!!(await snappedTo(sweetie)), 'and follows the Swatches panel when it shows another palette');
      check((await artKey()) === art, "neither changed the sprite's pixels");
    });

    await part('a .mgn round trip', async () => {
      const want = await lights();
      const scene = () =>
        page.evaluate(() => {
          const l = window.__maginetic.doc.lighting;
          return l && { ambient: l.ambient, ambientLevel: l.ambientLevel, specular: l.specular, bands: l.bands, snap: l.snap, normals: l.normals };
        });
      const wantScene = await scene();
      const file = path.join(profile, 'light.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+s');
      // (the document counts as saved once the file is written whole)
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false, null, { timeout: 20000 });
      check((await waitForFile(page, file))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S saves the sprite as .mgn');
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'light.mgn');
      const got = await lights();
      check(got.length === 3 && same(got, want) && same(await scene(), wantScene), `it opens again with its lights where they were, in their colors, and its normal map options (${got.map((l) => `${l.color} at ${l.x},${l.y}`).join('; ')})`);
      const shown = await until(page, async () => (await chips()) === 3 && (await litPicture(page)), 15000);
      check(!!shown, 'and the panel shows them');
    });

    let orb = '';
    await part('a normal map on a layer', async () => {
      await newDoc('Orb', 32, 32, 'Transparent');
      await ball(0, 16, 16, 10, '#5a8ad0');
      await menu('Layer', 'Duplicate Layer');
      await menu('Pixel', 'Normal Map for 2D Lights…');
      await page.waitForSelector('.dialog');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.updateProps(d.active, { name: 'Orb normals', visible: false }, 'Layer Properties');
      });
      const picked = await until(page, async () => (await source()) === 'Orb normals');
      check(picked && (await chips()) === 1, `a layer named for a normal map is the one the lights use in a document never lit (${await source()})`);
      const fromLayer = await settled();
      const picLayer = await litPicture(page);
      await page.locator('.lp-source').click();
      await page.getByRole('menuitem', { name: 'Generate from sprite', exact: true }).click();
      const h = await history();
      await settled();
      const picMade = await litPicture(page);
      // (a layer keeps its colours premultiplied by alpha, so a see-through edge pixel's normal can round a level off)
      const off = Math.max(...picMade.px.map((c, i) => Math.max(...c.map((v, j) => Math.abs(v - picLayer.px[i][j])))));
      check(h.label === 'Light Normal Map' && off <= 2, `normals made from the sprite light it just as Normal Map for 2D Lights' layer does (${h.label}, off by at most ${off})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await source()) === 'Orb normals');
      // shown, the layer is still left out of the sprite the lights fall on
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.updateProps(d.layers.find((l) => l.name === 'Orb normals'), { visible: true }, 'Show Layer');
      });
      await page.waitForFunction(() => window.__maginetic.doc.layers.find((l) => l.name === 'Orb normals').visible);
      orb = await settled();
      check(orb === fromLayer, 'the normal map layer is left out of the lit sprite, even when shown');
      await page.locator('.lp-bar .icon-btn').click();
      await page.locator('.dialog .check', { hasText: 'Green points down' }).click();
      const flipped = await changedFrom(orb);
      await dialogButton('Cancel').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const after = await changedFrom(flipped);
      check(!!flipped && after === orb && (await history()).label === 'Show Layer', 'reading its green as pointing down turns the light round, and Cancel turns it back');
    });

    await part('switching documents', async () => {
      await page.locator('.tabs .tab-name', { hasText: 'light.mgn' }).click();
      const hero = await changedFrom(orb);
      const heroChips = await chips();
      await page.locator('.tabs .tab-name', { hasText: 'Orb' }).click();
      const back = await changedFrom(hero);
      check(!!hero && heroChips === 3 && back === orb && (await chips()) === 1, `each document has its own lights (${heroChips} in light.mgn, ${await chips()} in Orb)`);
    });

    await part('closing and opening the panel', async () => {
      await page.locator('.panel-tab', { hasText: /^Layers$/ }).click();
      await page.waitForSelector('.lp-panel', { state: 'detached' });
      // painted while the panel is away: it shows when the panel comes back
      await ball(0, 9, 9, 3, '#ffffff', 'Layer 1');
      await page.locator('.panel-tab', { hasText: /^Light$/ }).click();
      await page.waitForSelector('.lp-panel');
      const shown = await changedFrom(orb);
      check(!!shown && (await page.locator('.lp-light').count()) === 1, 'the panel picks up what changed while it was closed');
    });

    await part('a big photo', async () => {
      const was = await settled();
      await newDoc('Photo', 1200, 900, 'White');
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const tx = d.beginPixels(l, 'layer', { x: 0, y: 0, w: d.width, h: d.height }, 'Test photo');
        const g = l.ctx.createLinearGradient(0, 0, d.width, d.height);
        g.addColorStop(0, '#406080');
        g.addColorStop(1, '#c0a060');
        l.ctx.fillStyle = g;
        l.ctx.fillRect(-l.x, -l.y, d.width, d.height);
        tx.commit();
      });
      const shown = await changedFrom(was);
      check(!!shown, 'a 1200 x 900 photo is lit in the panel');
      const before = await settled();
      const b = await page.locator('.lp-light').first().boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + 80, b.y + 50, { steps: 6 });
      const t0 = Date.now();
      await page.mouse.up();
      const moved = await changedFrom(before);
      const ms = Date.now() - t0;
      check(!!moved && ms < 5000, `and keeps up as a light is dragged over it (${ms} ms)`);
      await page.locator('.lp-bake-btn').click();
      const baked = await until(
        page,
        () =>
          page.evaluate(() => {
            const d = window.__maginetic.doc;
            const l = d.layers.find((x) => x.name === 'Baked Light');
            if (!l) return null;
            const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
            let n = 0;
            for (let i = 3; i < px.length; i += 4) if (px[i] === 255) n++;
            return { w: l.canvas.width, h: l.canvas.height, n };
          }),
        30000,
      );
      check(baked?.w === 1200 && baked.h === 900 && baked.n === 1200 * 900, `Bake Light lights the photo at its full size (${baked?.w} x ${baked?.h}, ${baked?.n} px)`);
      await page.keyboard.press('Control+z');
    });
  } catch (err) {
    check(false, `light preview stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

async function colorWheel() {
  console.log('\ncolor wheel');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  let { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
  /** Opens the menu beside the Color panel's hex code and clicks each item in turn (a submenu opens on its click). */
  const pickerMenu = async (...names) => {
    await page.locator('.color-panel .cp-view').click();
    for (const name of names) await menuItem(name).click();
  };
  const palette = async (text) => {
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill(text);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cmdp-layer', { state: 'detached' });
  };
  const hex = (c) => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const colors = () => page.evaluate(() => ({ fg: { ...window.__maginetic.fg }, bg: { ...window.__maginetic.bg } }));
  const setFg = (code) => page.evaluate((n) => window.__maginetic.setFg({ r: n >> 16, g: (n >> 8) & 255, b: n & 255 }), parseInt(code.slice(1), 16));
  /** The foreground (or background) color once each channel is within `tol` of `want`, or as it is after waiting. */
  const colorNear = async (which, want, tol = 0) => {
    const near = (c) => Math.abs(c.r - want[0]) <= tol && Math.abs(c.g - want[1]) <= tol && Math.abs(c.b - want[2]) <= tol;
    await until(page, async () => near((await colors())[which]), 5000);
    const c = (await colors())[which];
    return { ok: near(c), hex: hex(c), c };
  };
  const pickerClass = () => page.locator('.color-panel .color-picker').getAttribute('class');
  /** The Color panel's wheel on screen, once drawn: its middle and radius. */
  const wheel = () =>
    until(
      page,
      async () => {
        const w = page.locator('.color-panel .cp-wheel');
        const b = await w.boundingBox();
        const r = Number(await w.getAttribute('data-radius'));
        return b && r > 0 ? { x: b.x + b.width / 2, y: b.y + b.height / 2, r } : null;
      },
      15000,
    );
  /** Clicks the wheel at an angle (degrees, counter-clockwise from the right) and a distance from the middle (radii). */
  const clickWheel = async (angle, dist, o = {}) => {
    const w = await wheel();
    const a = (angle * Math.PI) / 180;
    await page.mouse.click(w.x + Math.cos(a) * dist * w.r, w.y - Math.sin(a) * dist * w.r, o);
  };
  const underText = () => page.locator('.color-panel .cp-under').textContent();
  const harmonySwatches = () => page.locator('.color-panel .cp-hsw').evaluateAll((els) => els.map((e) => e.dataset.tip));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}'));
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page), 15000);

    await part('the RGB and RYB wheels', async () => {
      await setFg('#ff0000');
      await pickerMenu('RGB Wheel');
      const cls = await pickerClass();
      check(cls.includes('as-wheel') && (await page.locator('.color-panel .cp-wheel').isVisible()) && !(await page.locator('.color-panel .cp-sv').isVisible()), `the RGB wheel takes the square's place (${cls})`);
      await clickWheel(90, 1.04);
      let got = await colorNear('fg', [0, 255, 0], 8);
      check(got.ok, `the top of the RGB wheel is green (${got.hex})`);
      await clickWheel(330, 1.04);
      got = await colorNear('fg', [255, 0, 0], 8);
      check(got.ok, `red is at four o'clock (${got.hex})`);
      await clickWheel(0, 0);
      got = await colorNear('fg', [255, 255, 255]);
      check(got.ok, `the middle is white at full brightness (${got.hex})`);
      await clickWheel(0, 0.5);
      got = await colorNear('fg', [255, 191, 128], 10);
      check(got.ok, `half way to the right is a pale orange (${got.hex})`);

      await pickerMenu('Discrete Wheel');
      await clickWheel(90, 0.95);
      got = await colorNear('fg', [0, 255, 0]);
      check(got.ok, `the discrete wheel's top cell is exactly green (${got.hex})`);
      await clickWheel(180, 0.95);
      got = await colorNear('fg', [0, 128, 255]);
      check(got.ok, `its left cell is azure (${got.hex})`);
      await clickWheel(270, 0.58);
      got = await colorNear('fg', [255, 102, 255]);
      check(got.ok, `the fourth ring at the bottom is magenta at 60% saturation (${got.hex})`);
      await setFg('#ffffff');
      await page.locator('.color-panel .cp-wheel').focus();
      await page.keyboard.press('ArrowUp');
      got = await colorNear('fg', [204, 255, 204]);
      check(got.ok, `the Up arrow moves from the middle into the next cell up (${got.hex})`);
      await pickerMenu('Discrete Wheel');
      const before = (await colors()).fg;
      await page.locator('.color-panel .cp-wheel').focus();
      await page.keyboard.press('ArrowLeft');
      const moved = (await colors()).fg;
      check(hex(moved) !== hex(before), `the arrows move the marker on a smooth wheel too (${hex(before)} to ${hex(moved)})`);

      await setFg('#ff0000');
      await page.locator('.color-panel .cp-val').focus();
      await page.keyboard.press('ArrowDown');
      got = await colorNear('fg', [252, 0, 0], 1);
      check(got.ok, `the Down arrow on the brightness strip takes 1% off (${got.hex})`);

      await pickerMenu('RYB Wheel');
      await clickWheel(90, 1.04);
      got = await colorNear('fg', [255, 255, 0], 10);
      check(got.ok, `the top of the RYB wheel is yellow, the painter's way (${got.hex})`);
      await clickWheel(210, 1.04);
      got = await colorNear('fg', [0, 0, 255], 10);
      check(got.ok, `and blue is at eight o'clock (${got.hex})`);
    });

    await part('the fields, the chips and the menu', async () => {
      await pickerMenu('RGB Wheel');
      const hexField = page.locator('.color-panel .cp-hex');
      await hexField.fill('3060c0');
      await hexField.press('Enter');
      let got = await colorNear('fg', [0x30, 0x60, 0xc0]);
      check(got.ok, `a hex code typed with the wheel showing sets the foreground (${got.hex})`);
      const red = page.locator('.color-panel .cp-fields input.num').nth(3);
      await red.fill('10');
      await red.press('Enter');
      got = await colorNear('fg', [10, 0x60, 0xc0]);
      check(got.ok, `so does a channel field (${got.hex})`);
      await page.locator('.color-panel .cpanel-chip.bg').click();
      const fg = (await colors()).fg;
      await clickWheel(90, 1.04);
      const bg = await colorNear('bg', [0, 255, 0], 12);
      check(bg.ok && hex((await colors()).fg) === hex(fg), `with the background chip chosen the wheel sets the background (${bg.hex}, foreground ${hex((await colors()).fg)})`);
      await page.locator('.color-panel .cpanel-chip.fg').click();
      await palette('HSV Square');
      // (the palette runs its command once it has closed)
      const square = await until(page, async () => !(await pickerClass()).includes('as-wheel') && (await page.locator('.color-panel .cp-sv').isVisible()), 15000);
      check(square, `HSV Square from the Command Palette brings the square back (${await pickerClass()})`);
      await page.locator('.menu-btn', { hasText: 'Pixel' }).click();
      await menuItem('Color Picker').click();
      await menuItem('RYB Wheel').click();
      const model = await until(page, async () => (await pickerClass()).includes('as-wheel') && (await stored()).colorWheel?.model === 'ryb', 15000);
      check(model, `Pixel › Color Picker › RYB Wheel shows the RYB wheel (${await pickerClass()})`);
    });

    await part('harmonies', async () => {
      await setFg('#c83c3c');
      await pickerMenu('RGB Wheel');
      await pickerMenu('Harmony', 'Triadic');
      const shown = await until(page, async () => ((await harmonySwatches()).length === 3 ? harmonySwatches() : null), 15000);
      check(shown?.join() === '#C83C3C,#3CC83C,#3C3CC8', `a triadic harmony shows its colors under the wheel (${shown?.join(', ')})`);
      // the dots: the harmony's hues a third of the way round from each other, as saturated as the color (70%)
      await clickWheel(90, 0.7);
      let got = await colorNear('fg', [0x3c, 0xc8, 0x3c]);
      check(got.ok, `clicking the harmony's green dot sets the foreground (${got.hex})`);
      const still = await harmonySwatches();
      check(still.join() === '#C83C3C,#3CC83C,#3C3CC8', `and the harmony stays where it was (${still.join(', ')})`);
      await clickWheel(210, 0.7, { button: 'right' });
      got = await colorNear('bg', [0x3c, 0x3c, 0xc8]);
      const fg = hex((await colors()).fg);
      check(got.ok && fg === '#3cc83c', `right-clicking the blue dot sets the background (${got.hex}) and leaves the foreground (${fg})`);
      await page.locator('.color-panel .cp-hsw').first().click({ modifiers: ['Alt'] });
      got = await colorNear('bg', [0xc8, 0x3c, 0x3c]);
      check(got.ok, `Alt-clicking the harmony's first swatch under the wheel sets the background (${got.hex})`);

      const s0 = await steps();
      const before = await stored();
      await page.getByRole('button', { name: 'Add Harmony to Swatches' }).click();
      const after = await until(page, async () => {
        const s = await stored();
        return ['#c83c3c', '#3cc83c', '#3c3cc8'].every((c) => s.swatches?.includes(c)) ? s : null;
      }, 15000);
      const label = await page.evaluate(() => {
        const h = window.__maginetic.doc.history;
        return h.entries[h.index - 1]?.label;
      });
      check(!!after && after.palette === 'custom' && (await steps()) === s0 + 1 && label === 'Add Harmony to Swatches', `Add Harmony to Swatches adds the three colors to My Swatches as one step (${after?.swatches?.join(' ')}, ${after?.palette}, ${label})`);
      await page.locator('.panel-tab', { hasText: /^Swatches$/ }).click();
      const tips = await page.locator('.swatches-panel .swatch').evaluateAll((els) => els.map((e) => e.dataset.tip));
      check(['#C83C3C', '#3CC83C', '#3C3CC8'].every((c) => tips.includes(c)), `the Swatches panel shows them (${tips.join(' ')})`);
      await page.keyboard.press('Control+z');
      const undone = await until(page, async () => {
        const s = await stored();
        return !s.swatches?.includes('#3cc83c') ? s : null;
      }, 15000);
      check(!!undone && undone.swatches.join() === (before.swatches ?? []).join() && undone.palette === before.palette && (await steps()) === s0, `undo takes them out again and goes back to the palette before (${undone?.swatches?.join(' ')}, ${undone?.palette})`);
      await page.locator('.panel-tab', { hasText: /^Color$/ }).click();
      await page.getByRole('button', { name: 'Add Harmony to Swatches' }).click();
      await page.getByRole('button', { name: 'Add Harmony to Swatches' }).click();
      const toast = await until(page, async () => ((await page.locator('.toast', { hasText: 'already' }).count()) ? page.locator('.toast', { hasText: 'already' }).last().textContent() : null));
      check(!!toast && (await steps()) === s0 + 1, `adding the same harmony twice adds nothing the second time (${toast})`);

      // an Indexed Color document's Swatches panel shows its own palette: the colors go there, as one step
      const was = await stored();
      const orig = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const o = { mode: d.colorMode, palette: d.palette };
        d.colorMode = 'indexed';
        d.palette = ['#000000', '#ffffff'];
        return o;
      });
      const s1 = await steps();
      await page.getByRole('button', { name: 'Add Harmony to Swatches' }).click();
      const pal = await until(page, async () => {
        const p = await page.evaluate(() => window.__maginetic.doc.palette);
        return p?.length === 5 ? p : null;
      }, 15000);
      const now = await stored();
      const harmony = ['#c83c3c', '#3cc83c', '#3c3cc8'];
      check(
        !!pal && pal.slice(0, 2).join() === '#000000,#ffffff' && harmony.every((c) => pal.includes(c)) && (await steps()) === s1 + 1 && now.palette === was.palette && (now.swatches ?? []).join() === (was.swatches ?? []).join(),
        `in Indexed Color it adds them to the document's palette as one step, leaving My Swatches and the palette setting (${pal?.join(' ')}; ${now.palette})`,
      );
      await page.evaluate(() => window.__maginetic.doc.history.undo());
      const back = await page.evaluate(() => window.__maginetic.doc.palette);
      check(back?.join() === '#000000,#ffffff', `and undo takes them out of the palette again (${back?.join(' ')})`);
      await page.evaluate((o) => {
        const d = window.__maginetic.doc;
        d.colorMode = o.mode;
        d.palette = o.palette;
      }, orig);
    });

    await part('the normal map wheel', async () => {
      await pickerMenu('Normal Map Wheel');
      const cls = await pickerClass();
      check(cls.includes('as-normal') && !(await page.locator('.color-panel .cp-val').isVisible()), `the normal map wheel shows, without the brightness strip (${cls})`);
      await clickWheel(0, 0);
      let got = await colorNear('fg', [128, 128, 255]);
      check(got.ok, `its middle is the flat normal 128, 128, 255 (${got.c.r}, ${got.c.g}, ${got.c.b})`);
      let text = await underText();
      check(/Faces you/.test(text) && /Tilt 0°/.test(text), `which faces you, it says (${text})`);
      await clickWheel(0, 0.5);
      got = await colorNear('fg', [191, 128, 238], 4);
      text = await underText();
      const angle = Number(/Angle (\d+)°/.exec(text)?.[1]);
      check(got.ok && Math.min(angle, 360 - angle) <= 2 && /Tilt 30°/.test(text), `half way to the right is a normal leaning 30° to the right (${got.c.r}, ${got.c.g}, ${got.c.b}; ${text})`);
      await clickWheel(0, 1.04);
      got = await colorNear('fg', [255, 128, 128], 3);
      check(got.ok && /Tilt 90°/.test(await underText()), `the rim on the right points right, edge-on (${got.c.r}, ${got.c.g}, ${got.c.b}; ${await underText()})`);
      await clickWheel(90, 1.04);
      got = await colorNear('fg', [128, 255, 128], 3);
      check(got.ok, `the top points up, green up (${got.c.r}, ${got.c.g}, ${got.c.b})`);
      await pickerMenu('Normal Map Green Down (DirectX, Unreal)');
      await clickWheel(90, 1.04);
      got = await colorNear('fg', [128, 0, 128], 3);
      text = await underText();
      check(got.ok && /Angle 90°/.test(text), `with Green Down the top is green down, and still reads as up (${got.c.r}, ${got.c.g}, ${got.c.b}; ${text})`);
    });

    await part('the color dialog', async () => {
      await page.locator('.toolbox .chip.fg').click();
      await page.waitForSelector('.color-dialog');
      const cls = await page.locator('.color-dialog .color-picker').getAttribute('class');
      const focused = await page.evaluate(() => document.activeElement?.classList.contains('cp-hex'));
      check(cls.includes('as-wheel') && cls.includes('as-normal') && focused, `the color dialog shows the same wheel, with the hex code ready to type (${cls}, hex focused: ${focused})`);
      await page.locator('.color-dialog .cp-hex').fill('ff8000');
      await page.locator('.color-dialog .cp-hex').press('Enter');
      await page.locator('.dialog').getByRole('button', { name: 'OK', exact: true }).click();
      const got = await colorNear('fg', [255, 128, 0]);
      check(got.ok, `and its hex code still sets the color (${got.hex})`);
    });

    await part('after a restart', async () => {
      const kept = await until(page, async () => {
        const w = (await stored()).colorWheel;
        return w?.view === 'wheel' && w.model === 'normal' && w.flipY && w.harmony === 'triadic' ? w : null;
      }, 15000);
      check(!!kept, `the wheel is kept in the settings (${JSON.stringify((await stored()).colorWheel)})`);
      await shutdown(app);
      ({ app, page } = await launch(profile));
      await page.waitForSelector('.welcome', { timeout: 20000 });
      await page.locator('.welcome .btn.preset').first().click();
      await until(page, () => docInfo(page), 15000);
      const cls = await until(page, async () => {
        const c = await pickerClass();
        return c?.includes('as-normal') ? c : null;
      }, 15000);
      check(!!cls?.includes('as-wheel'), `the normal map wheel is still shown after a restart (${cls ?? await pickerClass()})`);
      await clickWheel(90, 1.04);
      const got = await colorNear('fg', [128, 0, 128], 3);
      check(got.ok, `and still paints green down (${got.c.r}, ${got.c.g}, ${got.c.b})`);
    });
  } catch (err) {
    check(false, `color wheel stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 16. keyboard shortcuts ----------
async function keymap() {
  console.log('\nkeyboard shortcuts');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  // the keymap exported
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-keys-'));
  const file = path.join(work, 'shortcuts.json');
  let { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp').count()); i++) await page.keyboard.press('Escape');
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** A menu item by the start of its name (items with a shortcut show it after the name). */
  const menuItem = (name) => page.getByRole('menuitem', { name: new RegExp(`^${esc(name)}( |$)`) }).first();
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  /** The shortcut a menu shows for an item ('' for none). */
  const menuKey = async (top, label) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    const item = page.locator('.menu .menu-item').filter({ has: page.locator('.mi-label', { hasText: new RegExp(`^${esc(label)}$`) }) }).first();
    await item.waitFor();
    const key = (await item.locator('.mi-key').count()) ? await item.locator('.mi-key').textContent() : '';
    await page.keyboard.press('Escape');
    return key;
  };
  const editor = () => page.locator('.dialog.keymap-dialog');
  const row = (id) => editor().locator(`.km-row[data-target="${id}"]`);
  const keysOf = (id) => row(id).locator('.km-key').allTextContents();
  const hint = () => editor().locator('.km-hint').textContent();
  /** A question asked over the editor, by its title. */
  const question = (title) => page.locator('.dialog', { has: page.locator('.dt-text', { hasText: new RegExp(`^${esc(title)}$`) }) });
  /** Waits for the question and answers it with one of its buttons. */
  const answer = async (title, button) => {
    const q = question(title);
    await q.waitFor({ timeout: 15000 });
    await q.getByRole('button', { name: button, exact: true }).click();
    await q.waitFor({ state: 'detached', timeout: 15000 });
  };
  const openEditor = async () => {
    await menu('Edit', 'Keyboard Shortcuts…');
    await editor().waitFor();
  };
  const closeEditor = async () => {
    await editor().getByRole('button', { name: 'Close', exact: true }).click();
    await editor().waitFor({ state: 'detached' });
  };
  const find = (text) => editor().locator('.km-search').fill(text);
  const flipped = () => page.evaluate(() => !!window.__maginetic.view.checks.flip);
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const savedKeys = () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}').keymap ?? null);
  /** Presses and lets go of a mouse side button (X1 is "back") as Chromium gets it from the system. */
  const sideButton = async (x, y, button = 'back') => {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'back' ? 8 : 16, clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 });
    } finally {
      await cdp.detach().catch(() => {});
    }
  };
  const centre = async (locator) => {
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const newSprite = async () => {
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page), 15000);
  };
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await newSprite();

    await part('rebinding a command', async () => {
      await openEditor();
      const sections = await editor().locator('.km-section').allTextContents();
      check(['Tools', 'File', 'Edit', 'View', 'Fixed keys'].every((s) => sections.includes(s)), `Edit › Keyboard Shortcuts lists the tools, the menus and the fixed keys (${sections.join(', ')})`);
      await find('flip view');
      check(same(await keysOf('view.flipView'), ['Ctrl+Shift+H']), `searching finds Flip View with its shortcut (${await keysOf('view.flipView')})`);
      await row('view.flipView').locator('.km-key').first().click();
      const waiting = await row('view.flipView').locator('.km-key.recording').textContent();
      check(waiting === 'Press keys…', `clicking the shortcut waits for new keys (${waiting})`);
      await page.keyboard.press('F8');
      await until(page, async () => same(await keysOf('view.flipView'), ['F8']), 15000);
      check(same(await keysOf('view.flipView'), ['F8']), `pressing F8 makes it the shortcut (${await keysOf('view.flipView')})`);
      check(same(await savedKeys(), { 'view.flipView': ['F8'] }), `and it is kept in the settings (${JSON.stringify(await savedKeys())})`);
      await closeEditor();

      const before = await flipped();
      await page.keyboard.press('F8');
      check((await until(page, async () => (await flipped()) !== before, 15000)) && !before, 'F8 flips the view at once');
      // the old shortcut does nothing now: had it flipped the view back, F8 would flip it again
      await page.keyboard.press('Control+Shift+H');
      await page.keyboard.press('F8');
      check(await until(page, async () => !(await flipped()), 15000), 'Ctrl+Shift+H no longer does');
      check((await menuKey('View', 'Flip View')) === 'F8', 'the View menu shows F8 for Flip View');

      await page.keyboard.press('Control+Shift+P');
      await page.locator('.cmdp-input').fill('flip view');
      const first = page.locator('.cmdp-row').first();
      check((await first.locator('.cmdp-label').textContent()) === 'Flip View' && (await first.locator('kbd').textContent()) === 'F8', 'so does the Command Palette');
      await page.keyboard.press('Escape');

      await page.keyboard.press('F1');
      const list = page.locator('.dialog.shortcuts-dialog');
      await list.waitFor();
      await list.locator('input').fill('flip');
      const f1 = list.locator('.shortcut-row', { hasText: 'Flip View' });
      check((await f1.locator('.kbd').allTextContents()).join() === 'F8', `and Help › Keyboard Shortcuts (${await f1.locator('.kbd').allTextContents()})`);
      await list.getByRole('button', { name: 'Change Shortcuts…' }).click();
      await editor().waitFor();
      check((await list.count()) === 0, 'whose Change Shortcuts button opens the editor in its place');
      await closeEditor();
    });

    await part('a shortcut in use', async () => {
      await openEditor();
      await find('flip view');
      await row('view.flipView').locator('.km-add').click();
      await page.keyboard.press('Control+j');
      await question('Shortcut in Use').waitFor({ timeout: 15000 });
      const text = await question('Shortcut in Use').locator('.message').textContent();
      check(text.includes('Ctrl+J') && text.includes('“Layer via Copy”'), `taking Ctrl+J asks first, naming the command that has it (${text})`);
      await answer('Shortcut in Use', 'Move It');
      await until(page, async () => same(await keysOf('view.flipView'), ['F8', 'Ctrl+J']), 15000);
      check(same(await keysOf('view.flipView'), ['F8', 'Ctrl+J']), `Move It adds it as a second shortcut (${await keysOf('view.flipView')})`);
      await find('layer via copy');
      check(same(await keysOf('layer.viaCopy'), []), `and Layer via Copy has none (${await keysOf('layer.viaCopy')})`);
      await row('layer.viaCopy').locator('.km-reset').click();
      await answer('Reset Shortcut', 'Reset');
      await until(page, async () => same(await keysOf('layer.viaCopy'), ['Ctrl+J']), 15000);
      check(same(await keysOf('layer.viaCopy'), ['Ctrl+J']), 'resetting it takes Ctrl+J back');
      await find('flip view');
      check(same(await keysOf('view.flipView'), ['F8']), `from Flip View (${await keysOf('view.flipView')})`);

      await row('view.flipView').locator('.km-add').click();
      await page.keyboard.press('Space');
      const why = await hint();
      check(why.includes("can't be a shortcut") && why.includes('pans'), `Space can't be given away, and the editor says why (${why})`);
      await page.keyboard.press('Escape');
      check((await editor().count()) === 1 && same(await keysOf('view.flipView'), ['F8']), 'Esc stops waiting without closing the editor or changing anything');
      await closeEditor();
    });

    await part('tool keys', async () => {
      await openEditor();
      await find('pencil');
      check(same(await keysOf('tool:pencil'), ['B']), `the Pencil shares B with its group (${await keysOf('tool:pencil')})`);
      await row('tool:pencil').locator('.km-key').first().click();
      await page.keyboard.press('p');
      await until(page, async () => same(await keysOf('tool:pencil'), ['P']), 15000);
      check(same(await keysOf('tool:pencil'), ['P']), `P picks the Pencil now (${await keysOf('tool:pencil')})`);
      await closeEditor();
      await page.keyboard.press('p');
      check((await until(page, async () => (await toolId()) === 'pencil', 15000)) === true, 'P picks the Pencil');
      await page.keyboard.press('b');
      check((await until(page, async () => (await toolId()) === 'brush', 15000)) === true, 'B picks the Brush');
      await page.keyboard.press('Shift+b');
      check((await until(page, async () => (await toolId()) === 'spray', 15000)) === true, 'Shift+B steps to the Spray');
      await page.keyboard.press('Shift+b');
      check((await until(page, async () => (await toolId()) === 'brush', 15000)) === true, 'and back to the Brush, passing over the Pencil');
      await page.keyboard.press('p');
      await until(page, async () => (await toolId()) === 'pencil', 15000);
      await page.locator('.toolbox .tool-btn.active').click({ button: 'right' });
      const fly = page.locator('.menu .menu-item');
      await fly.first().waitFor();
      const flyKeys = await fly.evaluateAll((els) => els.map((e) => `${e.querySelector('.mi-label')?.textContent}:${e.querySelector('.mi-key')?.textContent ?? ''}`));
      check(same(flyKeys, ['Brush:B', 'Pencil:P', 'Spray:B']), `the toolbox shows the tools' keys (${flyKeys.join(', ')})`);
      await page.keyboard.press('Escape');
    });

    await part('a mouse side button', async () => {
      await openEditor();
      await find('undo');
      await row('edit.undo').locator('.km-add').click();
      const at = await centre(row('edit.undo').locator('.km-add'));
      await sideButton(at.x, at.y);
      await until(page, async () => (await keysOf('edit.undo')).includes('Mouse X1'), 15000);
      check(same(await keysOf('edit.undo'), ['Ctrl+Z', 'Mouse X1']), `pressing the mouse's back button gives it to Undo (${await keysOf('edit.undo')})`);
      await closeEditor();
      const painted = () => pixelState(page).then((s) => s.painted);
      const was = await painted();
      await strokeDoc(page, 4, 4, 20, 12);
      await until(page, async () => (await painted()) > was, 15000);
      const drawn = await painted();
      const mid = await centre(page.locator('.viewport'));
      // a mark on the page, gone if the back button were to load it again
      await page.evaluate(() => (window.__e2eKeys = true));
      const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
      const before = await steps();
      await sideButton(mid.x, mid.y);
      check((await until(page, async () => (await painted()) === was, 15000)) === true && drawn > was && (await steps()) === before - 1, `the back button undoes the stroke (${drawn} pixels, then ${await painted()})`);
      check(await page.evaluate(() => window.__e2eKeys === true && !!window.__maginetic.doc), 'and the page stays as it was');
    });

    await part('export', async () => {
      await openEditor();
      await answerSave(app, file);
      await editor().getByRole('button', { name: 'Export…' }).click();
      const bytes = await waitForFile(page, file);
      const data = bytes ? JSON.parse(bytes.toString('utf8')) : null;
      check(
        data?.format === 'maginetic-keymap' && same(data.shortcuts['view.flipView'], ['F8']) && same(data.shortcuts['edit.undo'], ['Mod+Z', 'MouseX1']) && same(data.shortcuts['tool:pencil'], ['P']),
        `Export writes the changed shortcuts to a file (${JSON.stringify(data?.shortcuts)})`,
      );
      await closeEditor();
    });

    await part('after a restart', async () => {
      await shutdown(app);
      ({ app, page } = await launch(profile));
      await page.waitForSelector('.welcome', { timeout: 20000 });
      await newSprite();
      await page.keyboard.press('F8');
      check((await until(page, () => flipped(), 15000)) === true, 'F8 still flips the view after a restart');
      await openEditor();
      await find('undo');
      check(same(await keysOf('edit.undo'), ['Ctrl+Z', 'Mouse X1']), `Undo keeps the back button (${await keysOf('edit.undo')})`);
      await find('flip view');
      check(same(await keysOf('view.flipView'), ['F8']), 'Flip View keeps F8');

      await editor().getByRole('button', { name: 'Reset All', exact: true }).click();
      await answer('Reset All Shortcuts', 'Reset All');
      await until(page, async () => same(await keysOf('view.flipView'), ['Ctrl+Shift+H']), 15000);
      check(same(await keysOf('view.flipView'), ['Ctrl+Shift+H']) && same(await savedKeys(), {}), `Reset All puts every shortcut back (${await keysOf('view.flipView')}; ${JSON.stringify(await savedKeys())})`);

      await answerOpen(app, file);
      await editor().getByRole('button', { name: 'Import…' }).click();
      await until(page, async () => same(await keysOf('view.flipView'), ['F8']), 15000);
      check(same(await keysOf('view.flipView'), ['F8']), `Import brings the exported ones back (${await keysOf('view.flipView')})`);
      await find('pencil');
      check(same(await keysOf('tool:pencil'), ['P']), 'tool keys too');
      await closeEditor();
    });

    await part('Preferences search', async () => {
      await page.keyboard.press('Control+k');
      const prefs = page.locator('.dialog.prefs-dialog');
      await prefs.waitFor();
      const shown = () => prefs.locator('.form-row:visible > label, .form-row:visible .row-ctl').allTextContents();
      const sectionsShown = () => prefs.locator('.form-section:visible').allTextContents();
      await prefs.locator('.prefs-search').fill('grid');
      const rows = (await shown()).join(' | ');
      const secs = await sectionsShown();
      check(
        rows.includes('Show pixel grid when zoomed in') && rows.includes('Show tile grid') && !rows.includes('Theme') && secs.includes('Canvas') && !secs.includes('Interface'),
        `searching Preferences for "grid" leaves the grid settings and their sections (${rows}; ${secs.join(', ')})`,
      );
      await prefs.locator('.prefs-search').fill('zzzz');
      check((await prefs.locator('.form-row:visible').count()) === 0 && (await prefs.locator('.prefs-none').isVisible()), 'and finds nothing for "zzzz", and says so');
      await prefs.locator('.prefs-search').fill('');
      const all = await prefs.locator('.form-section').count();
      check((await prefs.locator('.form-section:visible').count()) === all && all >= 3 && !(await prefs.locator('.prefs-none').isVisible()), 'an empty search shows every setting');
      await prefs.locator('.prefs-search').fill('shortcuts');
      await prefs.getByRole('button', { name: 'Keyboard Shortcuts…' }).click();
      await editor().waitFor();
      check((await prefs.count()) === 0, 'searching "shortcuts" finds the button that opens the editor');
      await closeEditor();
    });
  } catch (err) {
    check(false, `keyboard shortcuts stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
    removeDir(work);
  }
}

// ---------- 17. autotile ----------

// The autotile scenario's sample art, grass on dirt. It is drawn by rule, so the test knows every tile a terrain made
// from it should have: each quarter of a tile depends only on its own side and corner neighbours, as the generator
// puts tiles together from quarters of the pieces. Blob masks: N 1, NE 2, E 4, SE 8, S 16, SW 32, W 64, NW 128.
const ART_COLOURS = {
  // dirt: shadow, dark, a shade darker, base, light
  D: [0x5a, 0x3a, 0x26],
  ',': [0x7e, 0x54, 0x33],
  m: [0x8c, 0x60, 0x3a],
  '.': [0x9a, 0x6c, 0x42],
  o: [0xb5, 0x86, 0x53],
  // grass: outline, dark, a shade darker, base, light
  e: [0x1f, 0x4a, 0x2c],
  d: [0x3b, 0x7d, 0x3a],
  n: [0x4b, 0x92, 0x3f],
  g: [0x5a, 0xa5, 0x44],
  l: [0x7f, 0xc4, 0x56],
};
const ART_DIRT = [
  '..mm.......o....',
  '.mmm...........m',
  '..m.......mm..mm',
  '.........mmmm...',
  '....oo....mm....',
  '...o.,D.........',
  '....DD.......o..',
  '.............,..',
  '.m.......o......',
  'mmm.....o.,D....',
  '.mm......DD.....',
  '...............m',
  '.....mm.........',
  '..o.mmmm....o.D.',
  '.....mm.........',
  '..........o.....',
];
const ART_GRASS = [
  'gggggggggggggggg',
  'gggggnnggggggggg',
  'ggggnnnnggggglgg',
  'ggggggnnggggldgg',
  'gglgggggggggggdg',
  'gldggggggggggggg',
  'ggdggggggnnggggg',
  'ggggggglgnnngggg',
  'gggggglddggggggg',
  'ggggggggdggggggg',
  'gnnggggggggglggg',
  'nnnnggggggggdlgg',
  'gnnggggggggggdgg',
  'ggggggglgggggggg',
  'gggggglddggnnggg',
  'ggggggggdgggnggg',
];
// where the grass's edge reaches 1 px further out, by place along each side
const ART_BUMPS = { N: [5, 6, 7, 8], S: [8, 9, 10, 11], W: [7, 8, 9, 10], E: [5, 6, 7, 8] };

/** One pixel of the sample terrain's blob tile for a mask, as a key of ART_COLOURS. */
function artPixel(tw, th, mask, x, y) {
  const a = Math.ceil(tw / 2);
  const b = Math.ceil(th / 2);
  const right = x >= a;
  const bottom = y >= b;
  const has = (bit) => (mask & bit) !== 0;
  // the quarter's side and corner neighbours
  const V = has(bottom ? 16 : 1);
  const H = has(right ? 4 : 64);
  const C = V && H && has(bottom ? (right ? 8 : 32) : right ? 2 : 128);
  const qw = right ? tw - a : a;
  const qh = bottom ? th - b : b;
  const small = tw < 12 || th < 12;
  const margin = small ? 1 : 3;
  const round = small ? 0 : 2;
  const mod = (n, m) => ((n % m) + m) % m;
  // how far in the grass starts from a side, at a place along it (tile x for the top and bottom, tile y for the others)
  const depth = (side, t) => margin - (!small && ART_BUMPS[side].includes(mod(t, side === 'N' || side === 'S' ? tw : th)) ? 1 : 0);
  const vSide = bottom ? 'S' : 'N';
  const hSide = right ? 'E' : 'W';
  // dirt at (X, Y) of the quarter turned so its outer corner is top left; X and Y may be up to 2 px past the quarter
  const dirt = (X, Y) => {
    const dv = depth(vSide, right ? tw - 1 - X : X);
    const dh = depth(hSide, bottom ? th - 1 - Y : Y);
    if (X < 0) return !H || ((!V || !C) && Y < dv);
    if (Y < 0) return !V || ((!H || !C) && X < dh);
    if (X >= qw) return !V && Y < dv;
    if (Y >= qh) return !H && X < dh;
    if (!V && !H) return Y < dv || X < dh || Y - dv + (X - dh) < round;
    if (!V) return Y < dv;
    if (!H) return X < dh;
    return !C && Y < dv && X < dh;
  };
  const X = right ? tw - 1 - x : x;
  const Y = bottom ? th - 1 - y : y;
  // a step up and a step left, in the turned quarter
  const up = bottom ? 1 : -1;
  const left = right ? 1 : -1;
  if (dirt(X, Y)) {
    // the grass's shadow falls down and to the right
    if (!dirt(X, Y + up)) return 'D';
    if (!dirt(X, Y + 2 * up) || !dirt(X + left, Y)) return ',';
    return ART_DIRT[y % 16][x % 16];
  }
  if (dirt(X - 1, Y) || dirt(X + 1, Y) || dirt(X, Y - 1) || dirt(X, Y + 1)) return 'e';
  // lit inside the outline at the top and left, shaded at the bottom and right
  if (dirt(X, Y + 2 * up) || dirt(X + 2 * left, Y)) return 'l';
  if (dirt(X, Y - 2 * up) || dirt(X - 2 * left, Y)) return 'd';
  return ART_GRASS[y % 16][x % 16];
}

/** The sample terrain's blob tile for a mask, RGBA. */
function artTile(tw, th, mask) {
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out.set([...ART_COLOURS[artPixel(tw, th, mask, x, y)], 255], (y * tw + x) * 4);
  return out;
}

/** The ground outside the terrain, RGBA. */
function artGround(tw, th) {
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out.set([...ART_COLOURS[ART_DIRT[y % 16][x % 16]], 255], (y * tw + x) * 4);
  return out;
}

/**
 * The sample terrain's corner tile for a mask (NE 1, SE 2, SW 4, NW 8): by each corner, the quarter of the blob tile
 * at that corner that faces the tile's middle, which sees the other three corners as its neighbours (or the ground,
 * when the corner is not the terrain). The tile splits into quarters the other way round from a blob tile.
 */
function artCorner(tw, th, mask) {
  const a = Math.ceil(tw / 2);
  const b = Math.ceil(th / 2);
  const on = [[mask & 8, mask & 1], [mask & 4, mask & 2]].map((r) => r.map(Boolean));
  const out = new Uint8ClampedArray(tw * th * 4);
  for (const bottom of [0, 1])
    for (const right of [0, 1]) {
      let src = artGround(tw, th);
      if (on[bottom][right]) {
        const v = on[1 - bottom][right] ? (bottom ? 1 : 16) : 0;
        const h = on[bottom][1 - right] ? (right ? 64 : 4) : 0;
        const c = on[1 - bottom][1 - right] ? (bottom ? (right ? 128 : 2) : right ? 32 : 8) : 0;
        src = artTile(tw, th, v | h | c);
      }
      const w = right ? a : tw - a;
      const sx = right ? 0 : a;
      const sy = bottom ? 0 : b;
      const dx = right ? tw - a : 0;
      const dy = bottom ? th - b : 0;
      for (let y = 0; y < (bottom ? b : th - b); y++) out.set(src.subarray(((sy + y) * tw + sx) * 4, ((sy + y) * tw + sx + w) * 4), ((dy + y) * tw + dx) * 4);
    }
  return out;
}

/** The six pieces, as Layer › New Terrain from Pieces wants them: two tiles across and three down. */
function artPieces(tw, th) {
  const width = 2 * tw;
  const data = new Uint8ClampedArray(width * 3 * th * 4);
  const put = (px, col, row) => {
    for (let y = 0; y < th; y++) data.set(px.subarray(y * tw * 4, (y + 1) * tw * 4), ((row * th + y) * width + col * tw) * 4);
  };
  // the ground outside; the inner corners; then a 2 x 2 patch with its whole border
  put(artGround(tw, th), 0, 0);
  put(artTile(tw, th, 1 | 4 | 16 | 64), 1, 0);
  put(artTile(tw, th, 4 | 8 | 16), 0, 1);
  put(artTile(tw, th, 16 | 32 | 64), 1, 1);
  put(artTile(tw, th, 1 | 2 | 4), 0, 2);
  put(artTile(tw, th, 1 | 64 | 128), 1, 2);
  return { width, height: 3 * th, data };
}

async function autotile() {
  console.log('\nautotile');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  // E2E_ART_DIR=<folder> keeps pictures of the pieces, the tiles made and the terrain painted there, to look at
  const artDir = process.env.E2E_ART_DIR;
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const selected = () => page.evaluate(() => window.__maginetic.doc.selection.active);
  const toastSeen = (text, ms = 5000) => until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0, ms);
  const pickLayer = async (name) => {
    await page.locator('.layer-row', { hasText: name }).click();
    await until(page, async () => (await page.evaluate(() => window.__maginetic.doc.active?.name)) === name);
  };
  const nameField = () => page.locator('.dialog input[aria-label="Terrain name"]');
  const dialogInfo = async () => (await page.locator('.dialog .form-hint', { hasText: 'px from the' }).textContent()) ?? '';
  /** A layer's tilemap and terrain, with this frame's cells as "col,row:mask" ("col,row:#n" for a tile not in the terrain). */
  const terrainOf = (name) =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((x) => x.name === name);
      const tm = l?.tilemap;
      if (!tm) return null;
      const t = tm.terrain;
      const g = tm.maps.get(l.animated ? d.loadedFrameId : '*');
      const cells = [];
      for (let k = 0; g && k < g.w * g.h; k++) {
        const v = g.cells[k] & 0x1fffffff;
        if (v) cells.push(`${g.x + (k % g.w)},${g.y + Math.floor(k / g.w)}:${t?.tiles.has(v) ? t.tiles.get(v) : `#${v}`}`);
      }
      const tiles = t ? [...t.tiles].sort((p, q) => p[0] - q[0]) : [];
      return { w: tm.tileW, h: tm.tileH, mode: tm.mode, count: tm.tiles.length, terrain: t && { name: t.name, color: t.color, kind: t.kind, tiles }, cells: cells.sort() };
    }, name);
  /** The masks at some cells of a terrainOf result ("-": no tile). */
  const at = (t, ...cells) => cells.map(([c, r]) => t?.cells.find((x) => x.startsWith(`${c},${r}:`))?.split(':')[1] ?? '-').join(' ');
  /** A layer's tiles as [mask, pixels]. */
  const tilesOf = (name) =>
    page.evaluate((name) => {
      const tm = window.__maginetic.doc.layers.find((x) => x.name === name).tilemap;
      return tm.tiles.map((px, i) => [tm.terrain?.tiles.get(i + 1) ?? -1, Array.from(px)]);
    }, name);
  /** How many of a terrain layer's tiles differ from the art's tile for their mask. */
  const wrongTiles = async (name, art) => (await tilesOf(name)).filter(([m, px]) => m < 0 || !same(px, Array.from(art(m)))).length;
  const colours = (list) => {
    const s = new Set();
    for (const px of list) for (let i = 0; i < px.length; i += 4) if (px[i + 3]) s.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    return s;
  };
  /** Puts pieces on the active layer at x, y in one step, as drawing them would. */
  const drawPieces = (x, y, img) =>
    page.evaluate(
      ({ x, y, w, h, px }) => {
        const d = window.__maginetic.doc;
        const l = d.activeRaster;
        const tx = d.beginPixels(l, 'layer', { x, y, w, h }, 'Draw Pieces');
        l.ctx.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), x - l.x, y - l.y);
        tx.commit();
      },
      { x, y, w: img.width, h: img.height, px: Array.from(img.data) },
    );
  const marquee = async (x, y, w, h) => {
    await page.keyboard.press('m');
    await until(page, async () => (await toolId()) === 'marquee-rect');
    // a second go when the view moved under the first (a busy machine can redraw the options bar late)
    let b = null;
    for (let i = 0; i < 2 && !same(b, { x, y, w, h }); i++) {
      await strokeDoc(page, x + 0.2, y + 0.2, x + w - 0.2, y + h - 0.2);
      b = await page.evaluate(() => window.__maginetic.doc.selection.bounds);
    }
    return b;
  };
  /** Clicks a document point, with a key held when asked. */
  const clickDoc = async (x, y, key) => {
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    if (key) await page.keyboard.down(key);
    await page.mouse.click(box.x + p.x, box.y + p.y);
    if (key) await page.keyboard.up(key);
  };
  // the middles of cells of 16 x 16 px tiles
  const clickCell = (col, row, key) => clickDoc(col * 16 + 8, row * 16 + 8, key);
  const strokeCells = (c0, r0, c1, r1) => strokeDoc(page, c0 * 16 + 8, r0 * 16 + 8, c1 * 16 + 8, r1 * 16 + 8);
  const terrainButton = () => page.locator('.tileset-panel .icon-btn[data-tip^="Paint the terrain"]');
  /** A file the app wrote, read once its toast says the writing is done (a big file may be written in pieces). */
  const written = async (file, toastText) => {
    await toastSeen(toastText, 15000);
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  };
  /** Writes a picture of layers (over the ground when asked), k times bigger, to E2E_ART_DIR. */
  const picture = async (file, names, rect, k, ground = false) => {
    const g = ground ? { w: 16, h: 16, px: Array.from(artGround(16, 16)) } : null;
    const url = await page.evaluate(
      ({ names, rect, k, g }) => {
        const d = window.__maginetic.doc;
        const c = document.createElement('canvas');
        c.width = rect.w * k;
        c.height = rect.h * k;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        if (g) {
          const tile = document.createElement('canvas');
          tile.width = g.w;
          tile.height = g.h;
          tile.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(g.px), g.w, g.h), 0, 0);
          for (let y = 0; y < rect.h; y += g.h) for (let x = 0; x < rect.w; x += g.w) ctx.drawImage(tile, x * k, y * k, g.w * k, g.h * k);
        }
        for (const name of names) {
          const l = d.layers.find((x) => x.name === name);
          ctx.drawImage(l.canvas, rect.x - l.x, rect.y - l.y, rect.w, rect.h, 0, 0, rect.w * k, rect.h * k);
        }
        return c.toDataURL('image/png');
      },
      { names, rect, k, g },
    );
    fs.mkdirSync(artDir, { recursive: true });
    fs.writeFileSync(path.join(artDir, file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  };
  const pieces = artPieces(16, 16);
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset', { hasText: 'Widescreen' }).click();
    await until(page, () => docInfo(page));

    await part('the pieces', async () => {
      const before = await steps();
      await drawPieces(0, 0, pieces);
      const px = await layerPixels(page);
      check(px.length === 32 * 48 && (await steps()) === before + 1, `the sample pieces (grass on dirt, 16 x 16 px tiles) go on the layer in one step (${px.length} px)`);
      const b = await marquee(0, 0, 32, 48);
      check(same(b, { x: 0, y: 0, w: 32, h: 48 }), `and a selection goes round them (${JSON.stringify(b)})`);
    });

    let grass = null;
    await part('New Terrain from Pieces, 47 tiles', async () => {
      await menu('Layer', 'New Terrain from Pieces…');
      await page.waitForSelector('.dialog');
      const fields = page.locator('.dialog input.num');
      const size = [await fields.nth(0).inputValue(), await fields.nth(1).inputValue()];
      const picked = await page.locator('.dialog [role="radio"][aria-checked="true"]').allTextContents();
      check(same(size, ['16', '16']) && picked.includes('47 tiles') && picked.includes('Selection'), `Layer › New Terrain from Pieces… takes 16 x 16 px tiles from the selection, 47 of them (${size.join(' x ')}; ${picked.join(', ')})`);
      const info = await dialogInfo();
      check(info.startsWith('47 tiles of 16 × 16 px from the 32 × 48 px at 0, 0 on "Layer 1"'), `and says what it will make (${info})`);
      await nameField().fill('Grass');
      const before = await steps();
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      grass = await terrainOf('Grass');
      const g = grass;
      check(g?.w === 16 && g.h === 16 && g.count === 47 && g.mode === 'manual' && g.terrain?.kind === 'blob' && g.terrain.tiles.length === 47, `Create makes a tilemap layer "Grass" of 47 tiles in Manual mode, all in its terrain (${g ? `${g.count} tiles, ${g.mode}, ${g.terrain?.kind} ${g.terrain?.tiles.length}` : 'none'})`);
      check(g?.cells.length === 47, `showing every tile once (${g?.cells.length} cells)`);
      // as Define Brush from Selection does, so the brush isn't held inside the selection
      const dropped = await until(page, async () => !(await selected()));
      check(dropped && (await steps()) === before + 2, `and it drops the selection round the pieces (steps: New Terrain from Pieces, Deselect)`);
      check(g?.terrain?.color === '#5aa544', `the terrain gets the grass's color (${g?.terrain?.color})`);
      check((await toolId()) === 'terrain' && (await page.locator('.tileset-panel').isVisible()), 'it picks the Terrain Brush and shows the Tileset panel');
      check(await toastSeen('Made the terrain "Grass"'), 'and says what it made');
      const wrong = await wrongTiles('Grass', (m) => artTile(16, 16, m));
      check(wrong === 0, `every tile is the art's tile for its neighbours, pixel for pixel, put together from quarters of the pieces (${wrong} of 47 differ)`);
      const used = colours((await tilesOf('Grass')).map(([, px]) => px));
      const drawn = colours([pieces.data]);
      check([...used].every((c) => drawn.has(c)), `the tiles bring no new colors (${used.size} colors, all from the pieces)`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      check(!(await docInfo(page)).layers.includes('Grass') && (await selected()), 'undo brings the selection back, then takes the layer away');
      await page.keyboard.press('Control+Shift+z');
      await page.keyboard.press('Control+Shift+z');
      check(same(await terrainOf('Grass'), grass) && !(await selected()), 'redo brings it back as it was');
    });

    await part('16 tiles', async () => {
      await pickLayer('Layer 1');
      await page.keyboard.press('Control+Shift+d');
      const b = await until(page, () => page.evaluate(() => window.__maginetic.doc.selection.bounds));
      check(same(b, { x: 0, y: 0, w: 32, h: 48 }), `Select › Reselect brings the selection round the pieces back (${JSON.stringify(b)})`);
      await menu('Layer', 'New Terrain from Pieces…');
      await page.waitForSelector('.dialog');
      const name = await nameField().inputValue();
      check(name === 'Grass', `the dialog keeps the last name (${name})`);
      await page.locator('.dialog [role="radio"]', { hasText: '16 tiles' }).click();
      const info = await dialogInfo();
      check(info.startsWith('16 tiles of 16 × 16 px'), `16 tiles makes a corner set, from all six pieces (${info})`);
      await nameField().fill('Meadow');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const t = await terrainOf('Meadow');
      check(t?.count === 16 && t.terrain?.kind === 'corner' && t.cells.length === 16, `it makes the layer "Meadow" with 16 tiles matched by their corners (${t ? `${t.count} tiles, ${t.terrain?.kind}` : 'none'})`);
      const wrong = await wrongTiles('Meadow', (m) => artCorner(16, 16, m));
      check(wrong === 0, `each tile has, by each corner, the middle of the blob tile there or the ground, pixel for pixel (${wrong} of 16 differ)`);
    });

    const cross = [[13, 7], [12, 8], [13, 8], [14, 8], [15, 8], [13, 9]];
    await part('the Terrain Brush', async () => {
      await pickLayer('Grass');
      check((await toolId()) === 'terrain', 'the Terrain Brush is still picked');
      let before = await steps();
      await strokeCells(12, 8, 15, 8);
      let t = await terrainOf('Grass');
      let got = at(t, [12, 8], [13, 8], [14, 8], [15, 8]);
      check(got === '4 68 68 64' && (await steps()) === before + 1, `a stroke along a row puts down two ends and a middle that join, in one step (masks ${got})`);
      await page.keyboard.press('Control+z');
      got = at(await terrainOf('Grass'), [12, 8], [13, 8], [14, 8], [15, 8]);
      check(got === '- - - -', `undo takes the stroke back (${got})`);
      await page.keyboard.press('Control+Shift+z');
      await strokeCells(13, 7, 13, 9);
      got = at(await terrainOf('Grass'), ...cross);
      check(got === '16 4 85 68 64 1', `a stroke down across it makes a crossing, and the row's ends stay ends (masks ${got})`);
      before = await steps();
      await clickCell(13, 8, 'Alt');
      got = at(await terrainOf('Grass'), ...cross);
      check(got === '0 0 - 4 64 0' && (await steps()) === before + 1, `Alt-click erases the crossing, and the cells round it lead away from it (masks ${got})`);
      await page.keyboard.press('Control+z');
      await page.locator('.optionsbar [role="radio"]', { hasText: 'Erase' }).click();
      await clickCell(15, 8);
      got = at(await terrainOf('Grass'), [14, 8], [15, 8]);
      check(got === '64 -', `with Erase picked in the options bar a click erases (masks ${got})`);
      await page.keyboard.press('Control+z');
      await page.locator('.optionsbar [role="radio"]', { hasText: 'Paint' }).click();
      got = at(await terrainOf('Grass'), ...cross);
      check(got === '16 4 85 68 64 1', `undo puts the crossing back (${got})`);
    });

    await part('Shift-click lines', async () => {
      const before = await steps();
      await clickCell(2, 10);
      await clickCell(6, 10, 'Shift');
      const got = at(await terrainOf('Grass'), [2, 10], [3, 10], [4, 10], [5, 10], [6, 10]);
      check(got === '4 68 68 68 64' && (await steps()) === before + 2, `a click then a Shift-click paints a line between them (masks ${got})`);
    });

    await part('the edges of the map', async () => {
      await strokeDoc(page, 19 * 16 + 8, 4, 19 * 16 + 8, 20);
      let got = at(await terrainOf('Grass'), [19, 0], [19, 1]);
      check(got === '16 1', `in the picture's corner the terrain gets its border at the edges (masks ${got})`);
      await clickDoc(19 * 16 + 8, 4, 'Alt');
      got = at(await terrainOf('Grass'), [19, 0], [19, 1]);
      check(got === '- 0', `erasing there leaves the cell below on its own (${got})`);
      // 180 px is 11¼ rows of 16 px, so the picture's edge cuts the last row
      await strokeDoc(page, 10 * 16 + 8, 178, 12 * 16 + 8, 178);
      got = at(await terrainOf('Grass'), [10, 11], [11, 11], [12, 11]);
      check(got === '4 68 64', `the row the picture's edge cuts through can be painted (masks ${got})`);
      await clickDoc(12 * 16 + 8, 178, 'Alt');
      got = at(await terrainOf('Grass'), [10, 11], [11, 11], [12, 11]);
      check(got === '4 64 -', `and erased (${got})`);
    });

    await part('a selection', async () => {
      await marquee(3 * 16, 7 * 16, 32, 16);
      await terrainButton().click();
      check((await toolId()) === 'terrain', 'the Tileset panel\'s terrain button picks the Terrain Brush');
      await strokeCells(2, 7, 5, 7);
      const got = at(await terrainOf('Grass'), [2, 7], [3, 7], [4, 7], [5, 7]);
      check(got === '- 4 64 -', `with a selection, only the cells in it are painted (masks ${got})`);
      await page.keyboard.press('Control+d');
    });

    await part('frames', async () => {
      const t0 = await terrainOf('Grass');
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await docInfo(page))?.frames === 2);
      let t = await terrainOf('Grass');
      check(t && same(t.cells, t0.cells), 'a new frame copies the terrain\'s cells');
      await strokeCells(10, 2, 11, 2);
      let got = at(await terrainOf('Grass'), [10, 2], [11, 2]);
      check(got === '4 64', `the brush paints frame 2 (masks ${got})`);
      await page.keyboard.press(',');
      t = await terrainOf('Grass');
      check(t && same(t.cells, t0.cells), 'frame 1 keeps its own cells');
      await page.keyboard.press('.');
      await page.keyboard.press('Control+z');
      got = at(await terrainOf('Grass'), [10, 2], [11, 2]);
      check(got === '- -', `undo on frame 2 takes the stroke back (${got})`);
      await page.keyboard.press('Control+Shift+z');
      got = at(await terrainOf('Grass'), [10, 2], [11, 2]);
      check(got === '4 64', `and redo puts it back (${got})`);
      await page.keyboard.press(',');
    });

    await part('the Terrain Brush on a corner set', async () => {
      await pickLayer('Meadow');
      const around = [[9, 5], [10, 5], [11, 5], [9, 6], [10, 6], [11, 6], [9, 7], [10, 7], [11, 7]];
      await clickCell(10, 6);
      let got = at(await terrainOf('Meadow'), ...around);
      check(got === '2 6 4 3 15 12 1 9 8', `a click puts the terrain on a cell's four corners, and the cells round it lead into it (masks ${got})`);
      await clickCell(10, 6, 'Alt');
      got = at(await terrainOf('Meadow'), ...around);
      check(got === '0 0 0 0 0 0 0 0 0', `Alt-click takes it away, leaving the ground tile there (masks ${got})`);
    });

    await part('odd, non-square tiles', async () => {
      await pickLayer('Layer 1');
      await drawPieces(150, 100, artPieces(5, 7));
      await marquee(150, 100, 10, 21);
      await menu('Layer', 'New Terrain from Pieces…');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog [role="radio"]', { hasText: '47 tiles' }).click();
      const fields = page.locator('.dialog input.num');
      const size = [await fields.nth(0).inputValue(), await fields.nth(1).inputValue()];
      check(same(size, ['5', '7']), `a 10 x 21 px selection gives 5 x 7 px tiles (${size.join(' x ')})`);
      await nameField().fill('Moss');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const t = await terrainOf('Moss');
      check(t?.count === 47 && t.w === 5 && t.h === 7, `it makes 47 tiles of 5 x 7 px (${t?.count} of ${t?.w} x ${t?.h})`);
      const wrong = await wrongTiles('Moss', (m) => artTile(5, 7, m));
      check(wrong === 0, `pixel for pixel, the middle column and row going with the left and top quarters (${wrong} of 47 differ)`);
      // 320 px is 64 columns of 5 px, and 180 px is 25 5/7 rows of 7, so the picture's edge cuts the last row
      await strokeDoc(page, 61 * 5 + 2, 177, 63 * 5 + 2, 177);
      let got = at(await terrainOf('Moss'), [61, 25], [62, 25], [63, 25]);
      check(got === '4 68 64', `the brush paints the bottom right corner of the map (masks ${got})`);
      await clickDoc(63 * 5 + 2, 177, 'Alt');
      got = at(await terrainOf('Moss'), [61, 25], [62, 25], [63, 25]);
      check(got === '4 64 -', `and erases there (${got})`);
    });

    await part('the Godot TileSet export', async () => {
      await pickLayer('Grass');
      const file = path.join(profile, 'grass.tres');
      await answerSave(app, file);
      await menu('Pixel', 'Export Godot TileSet…');
      await page.waitForSelector('.dialog');
      const said = (await page.locator('.dialog .form-hint').first().textContent()) ?? '';
      check(said.includes('47 tiles of 16 × 16 px from "Grass", and the terrain "Grass" in a terrain set that matches corners and sides'), `Pixel › Export Godot TileSet… says the terrain goes too (${said})`);
      await dialogButton('Export…').click();
      let tres = (await written(file, 'Exported grass.tres'))?.toString() ?? '';
      let png = await written(path.join(profile, 'grass-tiles.png'), 'Exported grass.tres');
      const count = (re) => tres.match(re)?.length ?? 0;
      const bits = (cell) => [...tres.matchAll(new RegExp(`^${cell}/0/terrains_peering_bit/(\\w+) = 0$`, 'gm'))].map((m) => m[1]).sort().join(' ');
      const size = (p) => (p ? `${p.readUInt32BE(16)} x ${p.readUInt32BE(20)}` : 'none');
      check(size(png) === '128 x 96' && tres.includes('path="grass-tiles.png"') && count(/^\d+:\d+\/0 = 0$/gm) === 47, `it writes a TileSet of 47 tiles and their image, laid out as the sample map (${size(png)})`);
      check(/^terrain_set_0\/mode = 0$/m.test(tres) && /^terrain_set_0\/terrain_0\/name = "Grass"$/m.test(tres) && /^terrain_set_0\/terrain_0\/color = Color\(0\.3529, 0\.6471, 0\.2667, 1\)$/m.test(tres), 'with a terrain set that matches corners and sides, holding the terrain "Grass" in its color');
      check(count(/^\d+:\d+\/0\/terrain = 0$/gm) === 47 && bits('0:0') === 'bottom_side' && bits('1:4').split(' ').length === 8, `every tile is in the terrain with the peering bits it joins on (0:0 ${bits('0:0')}; 1:4 all ${bits('1:4').split(' ').length})`);
      await pickLayer('Meadow');
      const file2 = path.join(profile, 'meadow.tres');
      await answerSave(app, file2);
      await menu('Pixel', 'Export Godot TileSet…');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      tres = (await written(file2, 'Exported meadow.tres'))?.toString() ?? '';
      png = await written(path.join(profile, 'meadow-tiles.png'), 'Exported meadow.tres');
      check(size(png) === '64 x 64' && /^terrain_set_0\/mode = 1$/m.test(tres) && count(/^\d+:\d+\/0\/terrain = 0$/gm) === 15, `a corner set goes as a terrain set that matches corners, its ground tile left out of the terrain (${size(png)}, ${count(/^\d+:\d+\/0\/terrain = 0$/gm)} tiles in it)`);
      check(bits('1:1') === 'bottom_left_corner bottom_right_corner top_left_corner top_right_corner' && bits('0:0') === 'bottom_left_corner bottom_right_corner', `with corner peering bits (1:1 ${bits('1:1')}; 0:0 ${bits('0:0')})`);
    });

    await part('the Tiled export', async () => {
      await pickLayer('Grass');
      const tmx = path.join(profile, 'grass.tmx');
      await answerSave(app, tmx);
      await menu('Pixel', 'Export for Tiled…');
      await page.waitForSelector('.dialog');
      const said = (await page.locator('.dialog').textContent()) ?? '';
      check(said.includes('the terrain "Grass" as a Wang set'), 'Pixel › Export for Tiled… says the terrain goes as a Wang set');
      await dialogButton('Export…').click();
      let tsx = (await written(path.join(profile, 'grass.tsx'), 'Exported grass.tmx'))?.toString() ?? '';
      let tiles = tsx.match(/<wangtile /g)?.length ?? 0;
      check(/columns="8"/.test(tsx) && tsx.includes('<wangset name="Grass" type="mixed" tile="33">') && tsx.includes('<wangcolor name="Grass" color="#5aa544" tile="33" probability="1"/>'), 'the tileset has a mixed Wang set of the terrain\'s color, shown by its middle tile');
      check(tiles === 46 && tsx.includes('<wangtile tileid="0" wangid="0,0,0,0,1,0,0,0"/>') && tsx.includes('<wangtile tileid="33" wangid="1,1,1,1,1,1,1,1"/>'), `with the wangids of all the tiles but the one on its own (${tiles} tiles)`);
      await pickLayer('Meadow');
      const tmx2 = path.join(profile, 'meadow.tmx');
      await answerSave(app, tmx2);
      await menu('Pixel', 'Export for Tiled…');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      tsx = (await written(path.join(profile, 'meadow.tsx'), 'Exported meadow.tmx'))?.toString() ?? '';
      tiles = tsx.match(/<wangtile /g)?.length ?? 0;
      check(tsx.includes('<wangset name="Meadow" type="corner" tile="5">') && tiles === 15 && tsx.includes('<wangtile tileid="0" wangid="0,0,0,1,0,1,0,0"/>'), `a corner set goes as a corner Wang set (${tiles} tiles)`);
    });

    await part('a .mgn round trip', async () => {
      const names = ['Grass', 'Meadow', 'Moss'];
      const saved = [];
      for (const n of names) saved.push(await terrainOf(n));
      const file = path.join(profile, 'terrain.mgn');
      await answerSave(app, file);
      const t0 = Date.now();
      await page.keyboard.press('Control+s');
      const bytes = await written(file, 'Saved terrain.mgn');
      check(bytes?.subarray(0, 2).toString() === 'PK', `Ctrl+S writes a .mgn project (${bytes ? `${bytes.length} bytes` : 'missing'}, ${Date.now() - t0} ms)`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'terrain.mgn');
      const back = [];
      for (const n of names) back.push(await terrainOf(n));
      check(saved.every((t) => t?.terrain) && same(back, saved), `it reopens with the three terrains, their tiles and cells (${back.map((t) => (t ? `${t.terrain?.name}: ${t.count} tiles, ${t.cells.length} cells` : 'none')).join('; ')})`);
      await pickLayer('Grass');
      await terrainButton().click();
      await clickCell(16, 4);
      const got = at(await terrainOf('Grass'), [16, 4]);
      check(got === '0', `and the Terrain Brush paints with the terrain as before (mask ${got})`);
    });

    await part('an Aseprite copy', async () => {
      const file = path.join(profile, 'terrain.aseprite');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await written(file, 'Saved terrain.aseprite');
      check(bytes?.subarray(4, 6).readUInt16LE() === 0xa5e0 && (await toastSeen('Terrains were left out')), 'Save As .aseprite keeps the tiles, and says the terrain rules are left out');
    });

    if (artDir)
      await part('pictures', async () => {
        await picture('pieces.png', ['Layer 1'], { x: 0, y: 0, w: 32, h: 48 }, 8);
        await picture('grass-47.png', ['Grass'], { x: 0, y: 0, w: 128, h: 96 }, 4);
        await picture('meadow-16.png', ['Meadow'], { x: 0, y: 0, w: 64, h: 64 }, 6);
        await picture('moss-5x7.png', ['Moss'], { x: 0, y: 0, w: 40, h: 42 }, 8);
        await picture('grass-painted.png', ['Grass'], { x: 0, y: 0, w: 320, h: 180 }, 3, true);
        console.log(`pictures in ${artDir}`);
      });
  } catch (err) {
    check(false, `autotile stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 18. live palette and colour modes ----------

/** The colours of a PNG's palette ('#rrggbb') and its tRNS alphas. */
function pngPalette(bytes) {
  const out = { colors: [], alphas: [] };
  for (let o = 8; bytes && o + 8 <= bytes.length; ) {
    const len = bytes.readUInt32BE(o);
    const type = bytes.subarray(o + 4, o + 8).toString();
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'PLTE') for (let i = 0; i + 2 < data.length; i += 3) out.colors.push(`#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    if (type === 'tRNS') out.alphas = [...data];
    o += 12 + len;
  }
  return out;
}

/** A GIF's global colour table ('#rrggbb') and the transparent index of its first frame (-1: none). */
function gifPalette(bytes) {
  if (!bytes || bytes.subarray(0, 6).toString() !== 'GIF89a') return null;
  const packed = bytes[10];
  const n = packed & 0x80 ? 2 << (packed & 7) : 0;
  const colors = [];
  for (let i = 0; i < n; i++) colors.push(`#${[bytes[13 + i * 3], bytes[14 + i * 3], bytes[15 + i * 3]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  const gce = bytes.indexOf(Buffer.from([0x21, 0xf9, 0x04]), 13 + n * 3);
  return { colors, transparent: gce >= 0 && bytes[gce + 3] & 1 ? bytes[gce + 6] : -1 };
}

/** An Aseprite file's color depth, transparent index and first palette chunk ('#rrggbbaa'). */
function asePalette(bytes) {
  if (!bytes || bytes.readUInt16LE(4) !== 0xa5e0) return null;
  const out = { depth: bytes.readUInt16LE(12), transparent: bytes[28], colors: [] };
  const frameEnd = 128 + bytes.readUInt32LE(128);
  for (let o = 128 + 16; o + 6 <= frameEnd; ) {
    const size = bytes.readUInt32LE(o);
    const type = bytes.readUInt16LE(o + 4);
    if (type === 0x2019) {
      const n = bytes.readUInt32LE(o + 6);
      let p = o + 6 + 20;
      for (let i = 0; i < n; i++) {
        const flags = bytes.readUInt16LE(p);
        out.colors.push(`#${[bytes[p + 2], bytes[p + 3], bytes[p + 4], bytes[p + 5]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
        p += 6;
        if (flags & 1) p += 2 + bytes.readUInt16LE(p);
      }
      break;
    }
    if (size < 6) break;
    o += size;
  }
  return out;
}

async function palette() {
  console.log('\npalette');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu').count()); i++) await page.keyboard.press('Escape');
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${esc(name)}$`) }) });
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** The dropdown of a dialog row, by the row's label. */
  const rowDropdown = (label) => page.locator('.dialog .form-row', { has: page.locator(':scope > label', { hasText: new RegExp(`^${esc(label)}$`) }) }).locator('.dropdown');
  const swatches = () => page.locator('.swatches-panel .swatch');
  const swatch = (hex) => page.locator(`.swatches-panel .swatch[data-tip="${hex.toUpperCase()}"]`);
  const showSwatches = () => page.locator('.panel-tab', { hasText: 'Swatches' }).click();
  const paletteMenu = async (name) => {
    await page.locator('.swatches-panel [aria-label="Palette options"]').click();
    await menuItem(name).click();
  };
  /** Right-clicks a swatch and picks an item of its menu. */
  const swatchMenu = async (hex, name) => {
    await showSwatches();
    await swatch(hex).first().click({ button: 'right' });
    await menuItem(name).click();
  };
  /** Swatch › Edit Color…, typing a hex code; `during` runs while the picker is open. */
  const editSwatch = async (hex, to, during) => {
    await swatchMenu(hex, 'Edit Color…');
    await page.waitForSelector('.color-dialog');
    await page.locator('.color-dialog .cp-hex').fill(to.replace('#', ''));
    await page.locator('.color-dialog .cp-hex').press('Enter');
    const seen = during ? await during() : null;
    await dialogButton('OK').click();
    await page.waitForSelector('.dialog', { state: 'detached' });
    return seen;
  };
  const toastSeen = async (text) => !!(await until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0, 3000));
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const lastStep = () => page.evaluate(() => { const h = window.__maginetic.doc.history; return h.entries[h.index - 1]?.label ?? ''; });
  const mode = () => page.evaluate(() => { const d = window.__maginetic.doc; return d && { mode: d.colorMode, palette: d.palette && [...d.palette], transparent: d.transparentIndex, name: d.name, frames: d.frames.length }; });
  const settingsNow = () => page.evaluate(() => JSON.parse(localStorage.getItem('maginetic.settings') || '{}'));
  /** Paints a rectangle on a layer of the current frame, as one step. */
  const paint = (name, hex, x, y, w, h) =>
    page.evaluate(([name, hex, x, y, w, h]) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((k) => k.name === name);
      const tx = d.beginPixels(l, 'layer', { x, y, w, h }, 'Test paint');
      l.ctx.fillStyle = hex;
      l.ctx.fillRect(x - l.x, y - l.y, w, h);
      tx.commit();
    }, [name, hex, x, y, w, h]);
  /** The colour of a layer's pixel, on a frame (the current one by default): '' when clear, '/a' after it when not solid. */
  const hexAt = (name, x, y, frame = null) =>
    page.evaluate(([name, x, y, frame]) => {
      const d = window.__maginetic.doc;
      const read = () => {
        const l = d.layers.find((k) => k.name === name);
        if (!l || x < l.x || y < l.y || x >= l.x + l.canvas.width || y >= l.y + l.canvas.height) return '';
        const p = l.canvas.getContext('2d').getImageData(x - l.x, y - l.y, 1, 1).data;
        return p[3] ? `#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}${p[3] === 255 ? '' : `/${p[3]}`}` : '';
      };
      return frame === null ? read() : d.withFrame(frame, read);
    }, [name, x, y, frame]);
  /** Every colour of the document's pixels (layers on every frame, reference layers aside), and how many are partly clear. */
  const allColors = (only = null) =>
    page.evaluate((only) => {
      const d = window.__maginetic.doc;
      const colors = {};
      let partial = 0;
      d.frames.forEach((_, i) =>
        d.withFrame(i, () => {
          for (const l of d.layers) {
            if (!l.ctx || l.reference || (only && l.name !== only) || (!l.animated && i > 0)) continue;
            const p = l.canvas.getContext('2d').getImageData(0, 0, l.canvas.width, l.canvas.height).data;
            for (let k = 0; k < p.length; k += 4) {
              if (!p[k + 3]) continue;
              if (p[k + 3] !== 255) partial++;
              const c = `#${[p[k], p[k + 1], p[k + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
              colors[c] = (colors[c] ?? 0) + 1;
            }
          }
        }),
      );
      return { colors, partial };
    }, only);
  /** A hash of each frame as it exports (reference layers left out). */
  const pictures = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      return d.frames.map((_, i) => {
        const c = d.renderFrame(i);
        const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let h = 0;
        for (let k = 0; k < p.length; k++) h = (h * 31 + p[k]) | 0;
        return h;
      });
    });
  /** The colours of a tilemap layer's tiles. */
  const tileColors = (name) =>
    page.evaluate((name) => {
      const l = window.__maginetic.doc.layers.find((k) => k.name === name);
      const out = new Set();
      for (const t of l?.tilemap?.tiles ?? []) for (let k = 0; k < t.length; k += 4) if (t[k + 3]) out.add(`#${[t[k], t[k + 1], t[k + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
      return [...out].sort();
    }, name);
  const colorsIn = (all, palette) => Object.keys(all.colors).every((c) => palette.includes(c));
  /** Whether an element has a class (a whole one: 'on' isn't the end of 'icon'). */
  const hasClass = async (loc, c) => ((await loc.getAttribute('class')) ?? '').split(/\s+/).includes(c);
  const fgHex = () => page.evaluate(() => { const c = window.__maginetic.fg; return `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`; });
  const bgHex = () => page.evaluate(() => { const c = window.__maginetic.bg; return `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`; });
  const status = () => page.locator('.statusbar').innerText();
  const SWATCHES = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080'];
  try {
    // My Swatches hold a known palette (the init script runs before the app on reload)
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.addInitScript((list) => {
      const key = 'maginetic.settings';
      const s = JSON.parse(localStorage.getItem(key) || '{}');
      if (!s.paletteTestSeeded) Object.assign(s, { swatches: list, palette: 'custom', rampRows: false, paletteTestSeeded: true });
      localStorage.setItem(key, JSON.stringify(s));
    }, SWATCHES);
    await page.reload();
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('an animation to recolor', async () => {
      await page.evaluate(() => (window.__maginetic.doc.layers[0].name = 'Body'));
      await paint('Body', '#ff0000', 2, 2, 6, 6);
      await paint('Body', '#0000ff', 10, 2, 6, 6);
      await page.keyboard.press('Control+Shift+n');
      await until(page, async () => (await docInfo(page)).layers.length === 2);
      await page.evaluate(() => (window.__maginetic.doc.activeRaster.name = 'Arm'));
      await paint('Arm', '#ff0000', 2, 10, 6, 3);
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await mode()).frames === 2);
      await paint('Arm', '#ff0000', 20, 20, 4, 4);
      await paint('Body', '#00ff00', 20, 2, 4, 4);
      // a shared layer, hidden and locked; a reference layer; the arm a tilemap layer
      for (const name of ['Shadow', 'Sketch']) {
        const n = (await docInfo(page)).layers.length;
        await page.keyboard.press('Control+Shift+n');
        await until(page, async () => (await docInfo(page)).layers.length === n + 1);
        await page.evaluate((name) => (window.__maginetic.doc.activeRaster.name = name), name);
        await paint(name, '#ff0000', name === 'Shadow' ? 26 : 0, name === 'Shadow' ? 26 : 28, 4, 4);
      }
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const by = (n) => d.layers.find((l) => l.name === n);
        d.setLayerAnimated(by('Shadow'), false);
        d.updateProps(by('Shadow'), { visible: false, locked: true }, 'Hide and Lock');
        d.updateProps(by('Sketch'), { reference: true }, 'Make Reference Layer');
        d.setActive(by('Arm').id);
      });
      await menu('Layer', 'Convert to Tilemap');
      const tiles = await until(page, async () => (await tileColors('Arm')).includes('#ff0000'));
      const info = await mode();
      check(info.frames === 2 && (await hexAt('Arm', 3, 11, 0)) === '#ff0000' && (await hexAt('Arm', 21, 21, 1)) === '#ff0000' && !!tiles, `an animation of 2 frames with red on two layers, a shared hidden and locked layer, a reference layer and a tilemap layer (${(await docInfo(page)).layers.join(', ')})`);
    });

    await part('Live Palette', async () => {
      await showSwatches();
      const toggle = page.locator('.swatches-panel [aria-label="Live Palette"]');
      const tip = await toggle.getAttribute('data-tip-sub');
      await toggle.click();
      const on = await until(page, async () => (await settingsNow()).livePalette === true);
      check(!!on && /every layer, frame and tile/.test(tip ?? '') && /Masks and reference layers are left alone/.test(tip ?? ''), 'the Swatches panel has a Live Palette toggle, kept in the settings, whose tooltip says what it does and leaves alone');
      const before = await steps();
      const preview = await editSwatch('#ff0000', '#ff8800', () => until(page, async () => (await hexAt('Body', 3, 3)) === '#ff8800' && (await hexAt('Arm', 3, 11)) === '#ff8800'));
      check(!!preview, 'the canvas shows the new color while the picker is open');
      const all = await allColors();
      check(
        (await hexAt('Body', 3, 3, 0)) === '#ff8800' && (await hexAt('Arm', 3, 11, 0)) === '#ff8800' && (await hexAt('Arm', 21, 21, 1)) === '#ff8800' && (await hexAt('Arm', 3, 11, 1)) === '#ff8800' && (await hexAt('Shadow', 27, 27)) === '#ff8800' && !all.colors['#ff0000'],
        `changing a swatch recolors its pixels on every layer and frame, the hidden, locked and shared layer too (${JSON.stringify(all.colors)})`,
      );
      check((await hexAt('Sketch', 1, 29)) === '#ff0000', 'but not the reference layer');
      check(same(await tileColors('Arm'), ['#ff8800']), `and the tilemap layer's tiles (${(await tileColors('Arm')).join(' ')})`);
      check((await swatch('#ff8800').count()) === 1 && (await swatch('#ff0000').count()) === 0, 'the swatch has the new color');
      check((await steps()) === before + 1 && (await lastStep()) === 'Edit Swatch Color', `as one undo step (${await lastStep()})`);
      await page.keyboard.press('Control+z');
      const back = await until(page, async () => (await hexAt('Arm', 21, 21, 1)) === '#ff0000' && (await swatch('#ff0000').count()) === 1);
      const allBack = await allColors();
      check(!!back && !allBack.colors['#ff8800'] && (await hexAt('Shadow', 27, 27)) === '#ff0000' && same(await tileColors('Arm'), ['#ff0000']) && (await swatch('#ff8800').count()) === 0, 'one undo puts back every pixel, the tiles and the swatch');
      await page.keyboard.press('Control+Shift+z');
      check(!!(await until(page, async () => (await hexAt('Body', 3, 3, 0)) === '#ff8800' && (await swatch('#ff8800').count()) === 1)), 'and redo does it again');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await swatch('#ff0000').count()) === 1);
      // with Live Palette off (from the Command Palette this time), a swatch changes alone
      await page.keyboard.press('Control+Shift+p');
      await page.locator('.cmdp-input').fill('Live Palette');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.cmdp-layer', { state: 'detached' });
      const off = await until(page, async () => (await settingsNow()).livePalette === false && !(await hasClass(toggle, 'on')));
      check(!!off, 'Live Palette in the Command Palette turns it off too, and the toggle shows it');
      await editSwatch('#0000ff', '#0000aa');
      check((await swatch('#0000aa').count()) === 1 && (await hexAt('Body', 11, 3)) === '#0000ff', 'with Live Palette off, changing a swatch leaves the pixels alone');
      await editSwatch('#0000aa', '#0000ff');
    });

    await part('Indexed Color', async () => {
      // the file's own palette, with red twice; and a block of a color it lacks
      await page.evaluate(() => (window.__maginetic.doc.palette = ['#000000', '#ffffff', '#ff0000', '#ff0000', '#00ff00', '#0000ff', '#808080']));
      await page.evaluate(() => window.__maginetic.doc.gotoFrame(0));
      await paint('Body', '#123456', 2, 16, 8, 8);
      await menu('Image', 'Mode', 'Indexed Color…');
      await page.waitForSelector('.dialog');
      await rowDropdown('Palette').click();
      await menuItem('This file’s palette (7 colors)').click();
      const merge = page.locator('.dialog label.check', { hasText: 'Merge duplicate colors' });
      const offered = (await merge.count()) === 1 && (await hasClass(merge, 'on'));
      const text = await page.locator('.dialog').innerText();
      check(offered, 'converting to Indexed Color offers to merge the palette’s duplicate colors');
      check(/1 color of the image is not in the palette/.test(text) && (await rowDropdown('Other colors').innerText()).includes('Map them to the nearest'), 'and to map the colors it lacks to the nearest ones');
      await rowDropdown('Dither').click();
      await menuItem('Ordered (Bayer)').click();
      await dialogButton('Convert').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const m = await until(page, async () => { const x = await mode(); return x.mode === 'indexed' && x; });
      const merged = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080'];
      check(!!m && same(m.palette, merged), `Image › Mode › Indexed Color… converts the document, with the duplicates merged (${m?.palette?.join(' ')})`);
      const all = await allColors();
      const block = await allColors('Body');
      check(colorsIn(all, merged) && all.partial === 0, `every pixel of every layer and frame is a palette color, solid or clear (${Object.keys(all.colors).join(' ')})`);
      const dithered = new Set();
      for (let y = 16; y < 24; y++) for (let x = 2; x < 10; x++) dithered.add(await hexAt('Body', x, y));
      check(dithered.size >= 2 && [...dithered].every((c) => merged.includes(c)), `the color the palette lacks is dithered from palette colors (${[...dithered].join(' ')})`);
      check((await hexAt('Sketch', 1, 29, 1)) === '#ff0000' && block.partial === 0, 'reference layers are left alone');
      await showSwatches();
      const shown = await page.locator('.swatches-panel .sw-head .dropdown').first().innerText();
      check(shown.includes('Document Palette') && (await swatches().count()) === 6, `the Swatches panel shows the document's palette (${shown.trim()}, ${await swatches().count()} swatches)`);
      check((await status()).includes('Indexed (6)'), 'the status bar says the document is in Indexed Color');
      const live = page.locator('.swatches-panel [aria-label="Live Palette"]');
      check((await live.isDisabled()) && (await hasClass(live, 'on')), 'Live Palette is always on for it');
      await page.keyboard.press('Control+z');
      const rgb = await until(page, async () => (await mode()).mode === 'rgb');
      check(!!rgb && (await hexAt('Body', 3, 17)) === '#123456', 'one undo puts RGB Color and every pixel back');
      // again, adding the color the palette lacks
      await menu('Image', 'Mode', 'Indexed Color…');
      await page.waitForSelector('.dialog');
      await rowDropdown('Palette').click();
      await menuItem('This file’s palette (7 colors)').click();
      await rowDropdown('Other colors').click();
      await menuItem('Add them to the palette (room for 250)').click();
      await rowDropdown('Dither').click();
      await menuItem('None').click();
      await dialogButton('Convert').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const added = await until(page, async () => { const x = await mode(); return x.mode === 'indexed' && x; });
      check(added && same(added.palette, [...merged, '#123456']) && (await hexAt('Body', 3, 17)) === '#123456', `or adds the colors it lacks to the palette (${added?.palette?.join(' ')})`);
      check(SWATCHES.includes(await fgHex()) || added.palette.includes(await fgHex()), `the foreground color is a palette color (${await fgHex()})`);
    });

    await part('painting keeps to the palette', async () => {
      const pal = (await mode()).palette;
      await page.evaluate(() => { const d = window.__maginetic.doc; d.setActive(d.layers.find((l) => l.name === 'Body').id); });
      // a color off the palette turns into its nearest
      await page.evaluate(() => window.__maginetic.setFg({ r: 250, g: 10, b: 20 }));
      check((await until(page, async () => (await fgHex()) === '#ff0000')) && (await hasClass(swatch('#ff0000'), 'current')), 'the foreground color snaps to the nearest palette color, its swatch marked');
      await page.evaluate(() => window.__maginetic.setBg({ r: 120, g: 120, b: 130 }));
      check((await until(page, async () => (await bgHex()) === '#808080')) && (await hasClass(swatch('#808080'), 'current-bg')), 'and so does the background color');
      // the status bar gives the palette index under the pointer
      const box = await page.locator('.viewport').boundingBox();
      const at = await page.evaluate(() => window.__maginetic.view.toScreen(3.5, 11.5));
      await page.mouse.move(box.x + at.x, box.y + at.y);
      const said = await until(page, async () => /Index 2/.test(await status()));
      check(!!said, `the status bar shows the palette index under the pointer (${(await status()).replace(/\s+/g, ' ')})`);
      await page.keyboard.press('b');
      await until(page, () => page.evaluate(() => window.__maginetic.tool.id === 'brush'));
      await page.evaluate(() => Object.assign(window.__maginetic.tool.opts, { size: 7, hardness: 0, opacity: 60 }));
      const before = (await allColors('Body')).colors['#ff0000'] ?? 0;
      await strokeDoc(page, 4, 27, 28, 27);
      const after = await allColors('Body');
      check((after.colors['#ff0000'] ?? 0) > before && colorsIn(after, pal) && after.partial === 0, `a soft brush at 60% paints only palette colors, solid (${JSON.stringify(after.colors)})`);
      await page.keyboard.press('Control+a');
      await menu('Filter', 'Blur', 'Gaussian Blur…');
      await page.waitForSelector('.filter-dialog');
      const n = await steps();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      // (the filter lands a moment after its dialog closes)
      await until(page, async () => (await steps()) > n, 10000);
      const blurred = await allColors('Body');
      await page.keyboard.press('Control+d');
      check(colorsIn(blurred, pal) && blurred.partial === 0 && JSON.stringify(blurred.colors) !== JSON.stringify(after.colors), `a blur on a selection leaves only palette colors (${JSON.stringify(blurred.colors)})`);
      await page.evaluate(() => Object.assign(window.__maginetic.tool.opts, { size: 24, hardness: 80, opacity: 100 }));
    });

    await part('exports keep the palette', async () => {
      const pal = (await mode()).palette;
      const png = path.join(profile, 'indexed.png');
      await answerSave(app, png);
      await page.keyboard.press('Control+Alt+Shift+w');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog').getByRole('radio', { name: 'PNG-8', exact: true }).click();
      const hint = await page.locator('.dialog').innerText();
      await dialogButton('Export…').click();
      const p = pngPalette(await waitForFile(page, png));
      await page.waitForSelector('.dialog', { state: 'detached' });
      check(hint.includes(`document's ${pal.length}-color palette`) && same(p.colors.slice(0, pal.length), pal) && p.colors.length === pal.length + 1 && p.alphas[pal.length] === 0, `PNG-8 writes the palette in its order, unused colors too, then a clear entry (${p.colors.join(' ')}; alpha ${p.alphas.join(' ')})`);
      const gif = path.join(profile, 'indexed.gif');
      await answerSave(app, gif);
      await page.keyboard.press('Control+Alt+g');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog .opt-group button', { hasText: /^GIF$/ }).click();
      await dialogButton('Export…').click();
      const g = gifPalette(await waitForFile(page, gif));
      await page.waitForSelector('.dialog', { state: 'detached' });
      check(g && same(g.colors.slice(0, pal.length), pal) && g.transparent === pal.length, `the GIF's color table is the palette, in its order (${g?.colors.slice(0, pal.length + 1).join(' ')}; transparent ${g?.transparent})`);
      const sheet = path.join(profile, 'indexed-sheet.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      const ticked = await hasClass(page.locator('.dialog .check', { hasText: 'Indexed PNG with the document' }), 'on');
      await dialogButton('Export…').click();
      const s = pngPalette(await waitForFile(page, sheet));
      await page.waitForSelector('.dialog', { state: 'detached' });
      check(ticked && same(s.colors.slice(0, pal.length), pal) && s.alphas[pal.length] === 0, `Export Sprite Sheet writes an indexed PNG with the palette, in its order (${s.colors.join(' ')})`);
      const pictures0 = await pictures();
      const ase = path.join(profile, 'indexed.aseprite');
      await answerSave(app, ase);
      await page.keyboard.press('Control+Shift+s');
      const a = asePalette(await waitForFile(page, ase));
      check(a?.depth === 8 && same(a.colors.slice(0, pal.length).map((c) => c.slice(0, 7)), pal) && a.transparent === pal.length && a.colors[pal.length] === '#00000000', `the Aseprite file is in Indexed Color with the palette in its order (${a?.depth} bpp, ${a?.colors.join(' ')}, transparent ${a?.transparent})`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, ase);
      await page.keyboard.press('Control+o');
      const back = await until(page, async () => { const x = await mode(); return x?.name === 'indexed.aseprite' && x; });
      check(back && back.mode === 'indexed' && same(back.palette, pal) && same(await pictures(), pictures0), `and opens again in Indexed Color with its palette and pixels (${back?.mode}, ${back?.palette?.length} colors)`);
      const mgn = path.join(profile, 'indexed.mgn');
      await answerSave(app, mgn);
      await page.keyboard.press('Control+Shift+s');
      await waitForFile(page, mgn);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false && window.__maginetic.doc?.name === 'indexed.mgn');
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, mgn);
      await page.keyboard.press('Control+o');
      const again = await until(page, async () => { const x = await mode(); return x?.name === 'indexed.mgn' && x; });
      check(again && again.mode === 'indexed' && same(again.palette, pal) && same(await pictures(), pictures0), `a .mgn keeps Indexed Color and the palette (${again?.mode}, ${again?.palette?.length} colors)`);
    });

    await part('editing the document palette', async () => {
      await showSwatches();
      const before = await steps();
      await page.evaluate(() => window.__maginetic.doc.gotoFrame(1));
      await editSwatch('#00ff00', '#44aa44');
      const pal = (await mode()).palette;
      check(pal[3] === '#44aa44' && (await hexAt('Body', 21, 3, 1)) === '#44aa44' && (await steps()) === before + 1, `editing a swatch of Indexed Color recolors its pixels on every frame, in one step (${pal.join(' ')})`);
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => (await mode()).palette[3] === '#00ff00' && (await hexAt('Body', 21, 3, 1)) === '#00ff00')), 'one undo puts the swatch and its pixels back');
      // the + picks a color to add (the foreground color is always one of the palette's), here red a second time
      await page.locator('.swatches-panel [aria-label="Add a color to the document’s palette"]').click();
      await page.waitForSelector('.color-dialog');
      await page.locator('.color-dialog .cp-hex').fill('ff0000');
      await page.locator('.color-dialog .cp-hex').press('Enter');
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const eight = await until(page, async () => { const x = (await mode()).palette; return x.length === 8 && x; });
      check(eight && eight[7] === '#ff0000' && (await lastStep()) === 'Add Swatch', `the Swatches panel's + adds a color picked for the document's palette (${eight?.join(' ')})`);
      // two swatches with one color: both change, and it says so
      await editSwatch('#ff0000', '#ee2222');
      const two = (await mode()).palette;
      check(two[2] === '#ee2222' && two[7] === '#ee2222' && (await toastSeen('2 swatches had this color')), `a swatch sharing its color with another changes with it, and the app says so (${two.join(' ')})`);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await mode()).palette.length === 7);
      // deleting a used swatch asks what its pixels become
      const blues = (await allColors()).colors['#0000ff'];
      await swatchMenu('#0000ff', 'Delete Swatch');
      await page.waitForSelector('.dialog');
      const asks = (await page.locator('.dialog').innerText()).includes('Turn them into');
      await rowDropdown('Turn them into').click();
      await menuItem('Transparent').click();
      await dialogButton('Delete').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const gone = await mode();
      check(asks && blues > 0 && !gone.palette.includes('#0000ff') && !(await allColors()).colors['#0000ff'], `deleting a used swatch asks what its ${blues} pixels turn into: clear here (${gone.palette.join(' ')})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await mode()).palette.includes('#0000ff'));
      check((await allColors()).colors['#0000ff'] === blues, 'and undo brings them back');
      // used and unused colors
      const used = Object.keys((await allColors()).colors);
      const palNow = (await mode()).palette;
      await paletteMenu('Select Used Colors');
      const selUsed = await page.locator('.swatches-panel .swatch.selected').count();
      await paletteMenu('Select Unused Colors');
      const selUnused = await page.locator('.swatches-panel .swatch.selected').count();
      check(selUsed === palNow.filter((c) => used.includes(c)).length && selUnused === palNow.length - selUsed && selUnused > 0, `Select Used Colors and Select Unused Colors select the swatches (${selUsed} used, ${selUnused} unused)`);
      const pics = await pictures();
      const n0 = await steps();
      await paletteMenu('Remove Unused Colors');
      const removed = await until(page, async () => (await mode()).palette.length === selUsed);
      check(!!removed && same(await pictures(), pics) && (await steps()) === n0 + 1, `Remove Unused Colors keeps the used ones and the picture, in one step (${(await mode()).palette.join(' ')})`);
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => same((await mode()).palette, palNow))), 'and undo puts them back');
      await paletteMenu('Sort by Brightness');
      const sorted = await until(page, async () => { const x = (await mode()).palette; return !same(x, palNow) && x; });
      check(sorted && same([...sorted].sort(), [...palNow].sort()) && same(await pictures(), pics), `sorting the palette moves the colors, not the picture (${sorted?.join(' ')})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await mode()).palette, palNow));
      // another palette picked in the Swatches panel: each pixel keeps its place in it, as in Aseprite
      // (followed on a colored pixel of the body: black keeps its place's color in PICO-8 too)
      const spot = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        return d.withFrame(0, () => {
          const l = d.layers.find((k) => k.name === 'Body');
          const w = l.canvas.width;
          const p = l.canvas.getContext('2d').getImageData(0, 0, w, l.canvas.height).data;
          for (let i = 0; i < p.length; i += 4) if (p[i + 3] && p[i] + p[i + 1] + p[i + 2]) return { x: l.x + ((i / 4) % w), y: l.y + Math.floor(i / 4 / w) };
          return { x: -1, y: -1 };
        });
      });
      const was = await hexAt('Body', spot.x, spot.y, 0);
      await page.locator('.swatches-panel .sw-head .dropdown').first().click();
      await menuItem('PICO-8').click();
      await page.waitForSelector('.dialog');
      const keeps = (await rowDropdown('The pixels').innerText()).includes('Keep their places');
      await dialogButton('Use Palette').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const swapped = await until(page, async () => { const x = (await mode()).palette; return x.length === 16 && x; });
      const k = palNow.indexOf(was);
      const now = await hexAt('Body', spot.x, spot.y, 0);
      check(keeps && swapped && k >= 0 && now === swapped[k] && now !== was, `picking another palette for it keeps each pixel's place, as in Aseprite (${was} at ${k}: ${now})`);
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => same((await mode()).palette, palNow) && (await hexAt('Body', spot.x, spot.y, 0)) === was)), 'and undo puts the palette and the pixels back');
    });

    await part('Grayscale', async () => {
      const reference = await hexAt('Sketch', 1, 29);
      await menu('Image', 'Mode', 'Grayscale');
      await until(page, async () => (await mode()).mode === 'grayscale');
      const all = await allColors();
      const grey = (c) => c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7);
      check(Object.keys(all.colors).every(grey) && (await hexAt('Arm', 3, 11, 1)) === '#363636', `Image › Mode › Grayscale turns every pixel into its gray (${Object.keys(all.colors).join(' ')})`);
      check((await hexAt('Sketch', 1, 29)) === reference, 'but not the reference layer');
      check(grey(await fgHex()) && grey(await bgHex()) && (await status()).includes('Grayscale'), `the foreground and background colors are grays (${await fgHex()}, ${await bgHex()})`);
      await page.evaluate(() => window.__maginetic.setFg({ r: 0, g: 0, b: 255 }));
      check((await until(page, async () => (await fgHex()) === '#121212')), 'a color picked becomes its gray');
      await paint('Body', '#00ff00', 26, 10, 3, 3);
      check((await hexAt('Body', 27, 11)) === '#b6b6b6', `and so does what is painted (${await hexAt('Body', 27, 11)})`);
      const pics = await pictures();
      const ase = path.join(profile, 'gray.aseprite');
      await answerSave(app, ase);
      await page.keyboard.press('Control+Shift+s');
      const a = asePalette(await waitForFile(page, ase));
      check(a?.depth === 16, `the Aseprite file is in Grayscale (${a?.depth} bpp)`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, ase);
      await page.keyboard.press('Control+o');
      const back = await until(page, async () => { const x = await mode(); return x?.name === 'gray.aseprite' && x; });
      check(back?.mode === 'grayscale' && same(await pictures(), pics), `and opens again in Grayscale (${back?.mode})`);
      const mgn = path.join(profile, 'gray.mgn');
      await answerSave(app, mgn);
      await page.keyboard.press('Control+Shift+s');
      await waitForFile(page, mgn);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false && window.__maginetic.doc?.name === 'gray.mgn');
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, mgn);
      await page.keyboard.press('Control+o');
      const again = await until(page, async () => { const x = await mode(); return x?.name === 'gray.mgn' && x; });
      check(again?.mode === 'grayscale', `a .mgn keeps Grayscale (${again?.mode})`);
      await menu('Image', 'Mode', 'RGB Color');
      await until(page, async () => (await mode()).mode === 'rgb');
      await page.evaluate(() => window.__maginetic.setFg({ r: 0, g: 0, b: 255 }));
      await paint('Body', '#00ff00', 26, 10, 3, 3);
      check((await fgHex()) === '#0000ff' && (await hexAt('Body', 27, 11)) === '#00ff00', 'RGB Color frees the colors again');
    });
  } catch (err) {
    check(false, `palette stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 20. groups ----------

async function groups() {
  console.log('\ngroups');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const setTool = (id) => page.evaluate((id) => window.__maginetic.setTool(id), id);
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const activeName = () => page.evaluate(() => window.__maginetic.doc.active?.name ?? null);
  const frameIndex = () => page.evaluate(() => window.__maginetic.doc.frameIndex);
  const toasted = async (text) => !!(await until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0, 3000));
  /** The layers bottom to top as "name<its group" ("-" at the top level), "^" marking a clipped one. */
  const tree = () => page.evaluate(() => window.__maginetic.doc.layers.map((l) => `${l.name}<${l.parent?.name ?? '-'}${l.clip ? '^' : ''}`).join(' '));
  /** Waits (up to 5 s) for the layers to be as `want` says. */
  const becomes = async (want) => !!(await until(page, async () => (await tree()) === want));
  /** What a file has to keep of the layers: kind, name, group, clipping, blend mode, and a group's opacity and fold. */
  const structure = () =>
    page.evaluate(() =>
      window.__maginetic.doc.layers
        .map((l) => `${l.kind} ${l.name}<${l.parent?.name ?? '-'}${l.clip ? '^' : ''} ${l.blend}${l.kind === 'group' ? ` ${l.opacity} ${l.collapsed ? 'shut' : 'open'}` : ''}`)
        .join(', '),
    );
  /** The picture's colour at (x, y) on the current frame. */
  const pixelAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const d = window.__maginetic.doc;
      return Array.from(d.renderFrame(d.frameIndex).getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3));
    }, [x, y]);
  const near = (a, b, t = 2) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= t);
  /** Waits (up to 5 s) for the picture to show a colour at (x, y). */
  const shows = async (x, y, want) => !!(await until(page, async () => near(await pixelAt(x, y), want)));
  /** Every frame's picture, for pixelDiff. */
  const pictures = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      return d.frames.map((_, i) => {
        const c = d.renderFrame(i);
        return { w: c.width, h: c.height, px: Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data) };
      });
    });
  const idOf = (name) => page.evaluate((n) => window.__maginetic.doc.layers.find((l) => l.name === n)?.id ?? 'none', name);
  /** A layer's row in the Layers panel, and its name in the timeline. */
  const row = async (name) => page.locator(`.layers-panel .layer-row[data-id="${await idOf(name)}"]`);
  const tlName = async (name) => page.locator(`.timeline .tl-lname[data-id="${await idOf(name)}"]`);
  const rowCount = () => page.locator('.layers-panel .layer-row').count();
  const tlCount = () => page.locator('.timeline .tl-lname').count();
  /** How far a row in the Layers panel is indented for the groups its layer is in. */
  const indentOf = async (name) => {
    const lead = (await row(name)).locator('.lr-lead, .lr-fold').first();
    return (await lead.count()) ? lead.evaluate((e) => e.style.marginLeft) : null;
  };
  /** Picks a layer by clicking its row in the Layers panel. */
  const pick = async (name) => {
    await (await row(name)).locator('.lr-name').click();
    await until(page, async () => (await activeName()) === name);
  };
  /** Fills a rectangle of a pixel layer straight onto its pixels (setting up, so no undo step). */
  const fill = (name, color, x, y, w, h) =>
    page.evaluate(([name, color, x, y, w, h]) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((q) => q.name === name);
      l.ctx.fillStyle = color;
      l.ctx.fillRect(x - l.x, y - l.y, w, h);
      l.touch();
      d.structureChanged();
    }, [name, color, x, y, w, h]);
  /** A layer's opaque pixels on this frame, and where it lies. */
  const opaque = (name) =>
    page.evaluate((n) => {
      const l = window.__maginetic.doc.layers.find((q) => q.name === n);
      const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
      let k = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) k++;
      return k;
    }, name);
  const where = (name) =>
    page.evaluate((n) => {
      const l = window.__maginetic.doc.layers.find((q) => q.name === n);
      return [l.x, l.y];
    }, name);
  const saveAs = async (file) => {
    await answerSave(app, file);
    await page.keyboard.press('Control+Shift+s');
    const bytes = await waitForFile(page, file);
    await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
    return bytes;
  };
  const closeDoc = async () => {
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
  };
  const openFile = async (file) => {
    await answerOpen(app, file);
    await page.keyboard.press('Control+o');
    await until(page, async () => (await docInfo(page))?.name === path.basename(file));
  };
  const deleteLayer = async (name) => {
    await pick(name);
    await page.locator('.layers-foot').getByRole('button', { name: 'Delete layer', exact: true }).click();
    await until(page, async () => !(await tree()).split(' ').some((x) => x.startsWith(`${name}<`)));
  };
  const BACK = [64, 128, 192];
  const RED = [200, 60, 60];
  const GREY = [128, 128, 128];
  const GREEN = [60, 160, 60];
  // the grey multiplied over BACK
  const MUL = [32, 64, 96];
  const inv = (c) => c.map((v) => 255 - v);
  const mix = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const inGroup = 'Back<- Red<Group 1 Shade<Group 1 Group 1<-';
  const nested = 'Back<- Red<Group 1 Clip<Group 1^ Invert 1<Group 1^ Shade<Group 2 Group 2<Group 1 Group 1<-';
  const withEmpty = 'Back<- Group 3<- Red<Group 1 Clip<Group 1^ Invert 1<Group 1^ Shade<Group 2 Group 2<Group 1 Group 1<-';
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));
    // Back (blue all over), Red (a square) and Shade (a grey strip set to Multiply), bottom to top
    await page.keyboard.press('Control+Shift+n');
    await page.keyboard.press('Control+Shift+n');
    await until(page, async () => (await docInfo(page))?.layers.length === 3);
    await page.evaluate(() => {
      const d = window.__maginetic.doc;
      ['Back', 'Red', 'Shade'].forEach((n, i) => (d.layers[i].name = n));
      d.layers[2].blend = 'multiply';
    });
    await fill('Back', '#4080c0', 0, 0, 32, 32);
    await fill('Red', '#c83c3c', 4, 4, 10, 10);
    await fill('Shade', '#808080', 16, 4, 12, 24);
    check(near(await pixelAt(8, 8), RED) && near(await pixelAt(20, 20), MUL), 'set up: a red square and a grey Multiply strip over a blue layer');

    await part('Group Layers', async () => {
      await pick('Red');
      await page.keyboard.press('Control+g');
      const grouped = await becomes('Back<- Red<Group 1 Group 1<- Shade<-');
      check(grouped && (await activeName()) === 'Group 1', `Ctrl+G puts the selected layer into a new group, which is then selected (${await tree()})`);
      const fold = await until(page, async () => (await (await row('Group 1')).locator('.lr-fold').count()) === 1);
      check(fold && (await indentOf('Red')) === '14px' && (await indentOf('Group 1')) === '0px', 'the Layers panel shows the group with a fold, and the layer in it indented');
      check(near(await pixelAt(8, 8), RED) && near(await pixelAt(20, 20), MUL), 'the picture stays the same');
      await page.keyboard.press('Control+z');
      const undone = await becomes('Back<- Red<- Shade<-');
      await page.keyboard.press('Control+Shift+z');
      check(undone && (await becomes('Back<- Red<Group 1 Group 1<- Shade<-')), 'Ctrl+Z takes the layer out and the group away, Ctrl+Shift+Z groups it again');
    });

    await part('dragging a layer into the group', async () => {
      const from = await (await row('Shade')).locator('.lr-name').boundingBox();
      const onto = await (await row('Group 1')).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2, onto.y + onto.height / 2, { steps: 8 });
      const lit = await page.locator('.layers-panel .layer-row.drop-into').count();
      await page.mouse.up();
      check((await becomes(inGroup)) && lit === 1, `dragging Shade onto the group's row puts it in the group, at the top (${await tree()})`);
      check(near(await pixelAt(20, 20), MUL), 'in a Pass Through group it still multiplies the blue layer below the group');
      await page.keyboard.press('Control+z');
      const undone = await becomes('Back<- Red<Group 1 Group 1<- Shade<-');
      await page.keyboard.press('Control+Shift+z');
      check(undone && (await becomes(inGroup)), 'undo and redo take it out and put it back');
      await page.keyboard.press('Control+BracketRight');
      const out = await becomes('Back<- Red<Group 1 Group 1<- Shade<-');
      await page.keyboard.press('Control+BracketLeft');
      check(out && (await becomes(inGroup)), 'Bring Forward (Ctrl+]) takes the top layer of a group out above it, and Send Backward (Ctrl+[) puts it back');
    });

    await part('hiding the group', async () => {
      await (await row('Group 1')).locator('.lr-eye').click();
      const hidden = (await shows(8, 8, BACK)) && (await shows(20, 20, BACK));
      const dimmed = await until(page, async () => ((await (await row('Red')).getAttribute('class')) ?? '').includes('in-hidden'));
      check(hidden && dimmed, 'hiding the group hides the layers in it, and the panel dims their rows');
      await pick('Red');
      await setTool('pencil');
      const before = [await opaque('Red'), await steps()];
      await strokeDoc(page, 5.5, 5.5, 12.5, 5.5);
      const said = await toasted('"Group 1" is hidden. Show it to paint on "Red".');
      check(said && same([await opaque('Red'), await steps()], before), 'painting on a layer in the hidden group is refused, naming the group');
      await page.keyboard.press('Control+z');
      const shown = await shows(8, 8, RED);
      await page.keyboard.press('Control+Shift+z');
      const again = await shows(8, 8, BACK);
      await page.keyboard.press('Control+z');
      check(shown && again && (await shows(8, 8, RED)), 'undo shows the group again and redo hides it');
    });

    await part("the group's opacity", async () => {
      await pick('Group 1');
      const field = page.locator('.layers-panel .layers-top input.num');
      await field.fill('50');
      await field.press('Enter');
      // (Escape leaves the field, so the keys after it go to the document)
      await field.press('Escape');
      const faded = (await shows(8, 8, mix(RED, BACK))) && (await shows(20, 20, mix(MUL, BACK)));
      const meta = await until(page, async () => {
        const m = (await row('Group 1')).locator('.lr-meta');
        return (await m.count()) ? m.textContent() : null;
      });
      check(faded && !!meta?.includes('50%'), `at 50% opacity the group fades all of it, the Multiply strip's result included (${meta})`);
      await page.keyboard.press('Control+z');
      const full = await shows(8, 8, RED);
      await page.keyboard.press('Control+Shift+z');
      const redone = await shows(8, 8, mix(RED, BACK));
      await page.keyboard.press('Control+z');
      check(full && redone && (await shows(8, 8, RED)), 'undo and redo set it back and forth');
    });

    await part('Pass Through and Normal', async () => {
      const blend = page.locator('.layers-panel .layers-top .dropdown');
      const label = ((await blend.textContent()) ?? '').trim();
      check(label.includes('Pass Through') && near(await pixelAt(20, 20), MUL), `a group starts as Pass Through: the Multiply strip in it multiplies the blue layer below the group (${label})`);
      await blend.click();
      await page.getByRole('menuitem', { name: 'Normal', exact: true }).click();
      const normal = await shows(20, 20, GREY);
      check(normal && near(await pixelAt(8, 8), RED), 'set to Normal, the group is put together on its own: the Multiply strip has nothing in it to multiply, so it shows grey');
      await page.keyboard.press('Control+z');
      const through = await shows(20, 20, MUL);
      await page.keyboard.press('Control+Shift+z');
      const again = await shows(20, 20, GREY);
      await page.keyboard.press('Control+z');
      check(through && again && (await shows(20, 20, MUL)), 'undo and redo switch between them');
    });

    await part('Alt+click between two layers', async () => {
      await pick('Red');
      await page.keyboard.press('Control+Shift+n');
      await until(page, async () => (await docInfo(page))?.layers.length === 5);
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.active.name = 'Clip';
        d.structureChanged();
      });
      await fill('Clip', '#3ca03c', 0, 0, 32, 16);
      const placed = await becomes('Back<- Red<Group 1 Clip<Group 1 Shade<Group 1 Group 1<-');
      check(placed && near(await pixelAt(2, 2), GREEN), `a new layer goes right above the selected one, in its group (${await tree()})`);
      const altClick = async () => {
        const r = await row('Clip');
        const b = await r.boundingBox();
        await r.click({ modifiers: ['Alt'], position: { x: b.width / 2, y: b.height - 2 } });
      };
      await altClick();
      const clipped = await becomes('Back<- Red<Group 1 Clip<Group 1^ Shade<Group 1 Group 1<-');
      const marked = await until(page, async () => (await (await row('Clip')).locator('.lr-clip').count()) === 1 && (await (await row('Red')).locator('.lr-name.lr-base').count()) === 1);
      check(clipped && marked, `Alt+click on the line between Clip and Red clips Clip to Red, marking Clip and underlining Red (${await tree()})`);
      check(near(await pixelAt(8, 8), GREEN) && near(await pixelAt(2, 2), BACK) && near(await pixelAt(20, 8), MUL), 'Clip now shows only where Red has pixels');
      await page.keyboard.press('Control+z');
      const undone = await shows(2, 2, GREEN);
      await page.keyboard.press('Control+Shift+z');
      check(undone && (await shows(2, 2, BACK)), 'undo and redo release it and clip it again');
      await altClick();
      const released = (await becomes('Back<- Red<Group 1 Clip<Group 1 Shade<Group 1 Group 1<-')) && (await shows(2, 2, GREEN));
      await page.keyboard.press('Control+z');
      check(released && (await shows(2, 2, BACK)), 'Alt+click there again releases it (and undo clips it again)');
    });

    await part('a clipped adjustment layer', async () => {
      await pick('Clip');
      await menu('Layer', 'New Adjustment Layer', 'Invert');
      const made = await becomes('Back<- Red<Group 1 Clip<Group 1^ Invert 1<Group 1 Shade<Group 1 Group 1<-');
      check(made && (await shows(2, 28, inv(BACK))), `Invert 1 goes above Clip, unclipped, and inverts everything below it (${await tree()})`);
      await menu('Layer', 'Create Clipping Mask');
      const clipped = await becomes('Back<- Red<Group 1 Clip<Group 1^ Invert 1<Group 1^ Shade<Group 1 Group 1<-');
      check(clipped && (await shows(2, 28, BACK)) && near(await pixelAt(8, 8), inv(GREEN)) && near(await pixelAt(2, 2), BACK), 'Layer › Create Clipping Mask clips it to Red: it inverts only Red and what is clipped to it');
      await page.keyboard.press('Control+z');
      const undone = await shows(2, 28, inv(BACK));
      await page.keyboard.press('Control+Shift+z');
      check(undone && (await shows(2, 28, BACK)), 'undo and redo release and clip it');
    });

    await part('a group in a group, and an empty group', async () => {
      await pick('Shade');
      await page.keyboard.press('Control+g');
      const made = await becomes(nested);
      const indent = await until(page, async () => (await indentOf('Shade')) === '28px');
      check(made && indent && (await shows(20, 20, MUL)), `Ctrl+G in a group makes a group inside it, its layer indented twice, still multiplying the blue through both Pass Through groups (${await tree()})`);
      await pick('Back');
      await page.locator('.layers-foot').getByRole('button', { name: 'New group', exact: true }).click();
      const empty = await becomes(withEmpty);
      check(empty && (await activeName()) === 'Group 3', `the New group button makes an empty group above the selected layer (${await tree()})`);
      const before = await steps();
      await page.keyboard.press('Control+t');
      const said = await toasted('"Group 3" is empty.');
      check(said && !!(await until(page, async () => (await toolId()) !== 'transform')), 'Free Transform says the group is empty');
      await setTool('move');
      await strokeDoc(page, 10.5, 10.5, 14.5, 10.5);
      check((await steps()) === before, 'and the Move tool has nothing to move, so makes no undo step');
      await page.keyboard.press('Control+z');
      const gone = await becomes(nested);
      await page.keyboard.press('Control+Shift+z');
      check(gone && (await becomes(withEmpty)), 'undo and redo take the empty group away and back');
    });

    await part('a locked group', async () => {
      const lock = page.locator('.layers-panel .layers-locks').getByRole('button', { name: 'Lock layer', exact: true });
      const isLocked = () => page.evaluate(() => window.__maginetic.doc.layers.find((l) => l.name === 'Group 1').locked);
      await pick('Group 1');
      await lock.click();
      const locked = await until(page, isLocked);
      await pick('Red');
      await setTool('pencil');
      const before = [await opaque('Red'), await steps()];
      await strokeDoc(page, 5.5, 5.5, 12.5, 5.5);
      const said = await toasted('"Group 1" is locked.');
      check(locked && said && same([await opaque('Red'), await steps()], before), 'a locked group locks the layers in it: painting on one is refused, naming the group');
      await pick('Group 1');
      await setTool('move');
      const at = await where('Red');
      await strokeDoc(page, 10.5, 10.5, 14.5, 10.5);
      check(same(await where('Red'), at) && (await steps()) === before[1], 'and the Move tool leaves the group where it is');
      await lock.click();
      check(!!(await until(page, async () => !(await isLocked()))), 'the lock button unlocks it');
    });

    await part("Ctrl+click on a group's thumbnail", async () => {
      await pick('Back');
      await (await row('Group 1')).locator('.lr-thumb').click({ modifiers: ['Control'] });
      const sel = await until(page, () =>
        page.evaluate(() => {
          const s = window.__maginetic.doc.selection;
          return s.active ? [s.bounds.x, s.bounds.y, s.bounds.w, s.bounds.h] : null;
        }),
      );
      check(same(sel, [4, 4, 24, 24]) && (await activeName()) === 'Back', `it selects the pixels of the layers in the group, not what is clipped away (${sel?.join(', ')}), and Back stays the selected layer`);
      await page.keyboard.press('Control+d');
      await until(page, () => page.evaluate(() => !window.__maginetic.doc.selection.active));
    });

    await part('moving the group with the Move tool', async () => {
      await pick('Group 1');
      await setTool('move');
      const at = { red: await where('Red'), clip: await where('Clip'), shade: await where('Shade'), back: await where('Back') };
      const by = (p) => [p[0] + 3, p[1] + 2];
      const corner = near(await pixelAt(5, 5), inv(GREEN));
      await strokeDoc(page, 10.5, 10.5, 13.5, 12.5);
      const moved = await until(page, async () => same(await where('Red'), by(at.red)));
      check(moved && same(await where('Clip'), by(at.clip)) && same(await where('Shade'), by(at.shade)) && same(await where('Back'), at.back), 'dragging the group moves every layer in it, and in the group inside it, and nothing else');
      check(corner && near(await pixelAt(5, 5), BACK) && near(await pixelAt(10, 8), inv(GREEN)), 'the picture moves with them, clipping and all');
      await page.keyboard.press('Control+z');
      const undone = await until(page, async () => same(await where('Shade'), at.shade) && same(await where('Red'), at.red));
      await page.keyboard.press('Control+Shift+z');
      check(!!undone && !!(await until(page, async () => same(await where('Shade'), by(at.shade)))), 'undo puts it all back and redo moves it again, as one step');
    });

    await part('folding the group in the panel and the timeline', async () => {
      await pick('Red');
      const before = await steps();
      await (await row('Group 1')).locator('.lr-fold').click();
      const shut = await until(page, async () => (await rowCount()) === 3 && (await tlCount()) === 3);
      check(shut && (await activeName()) === 'Group 1' && (await steps()) === before, `the panel's fold hides the group's layers there and in the timeline, and the group takes the selection, with no undo step (${await rowCount()} rows)`);
      await (await tlName('Group 1')).locator('.tl-fold').click();
      check(!!(await until(page, async () => (await rowCount()) === 8 && (await tlCount()) === 8)), "the timeline's fold opens it again, in both");
      await (await tlName('Group 1')).locator('.tl-fold').click();
      const shutAgain = await until(page, async () => (await rowCount()) === 3);
      await (await row('Group 1')).locator('.lr-fold').click();
      check(!!shutAgain && !!(await until(page, async () => (await rowCount()) === 8)), 'it shuts from the timeline too, and opens from the panel');
    });

    await part('a second frame', async () => {
      await page.keyboard.press('Alt+n');
      await until(page, async () => (await docInfo(page))?.frames === 2);
      let pics = await pictures();
      check(pics.length === 2 && pixelDiff(pics[0], pics[1]) === 0, 'Alt+N copies the frame, groups, clipping and all');
      await pick('Group 1');
      await setTool('move');
      const at = await where('Red');
      await strokeDoc(page, 12.5, 12.5, 9.5, 10.5);
      const there = [at[0] - 3, at[1] - 2];
      const moved = await until(page, async () => same(await where('Red'), there));
      pics = await pictures();
      check(!!moved && pixelDiff(pics[0], pics[1]) > 0 && near(await pixelAt(5, 5), inv(GREEN)), 'moving the group on frame 2 moves it there only');
      await page.locator('.timeline .tl-cell[data-i="0"]').click();
      await until(page, async () => (await frameIndex()) === 0);
      await page.keyboard.press('Control+z');
      const undone = await until(page, async () => (await frameIndex()) === 1 && pixelDiff(...(await pictures())) === 0);
      await page.keyboard.press('Control+Shift+z');
      check(!!undone && !!(await until(page, async () => same(await where('Red'), there))), 'undo on frame 1 goes to frame 2 to put it back, and redo moves it again');
    });

    await part('a .mgn round trip', async () => {
      await (await row('Group 2')).locator('.lr-fold').click();
      await until(page, async () => (await rowCount()) === 7);
      const before = await structure();
      const pics = await pictures();
      const file = path.join(profile, 'groups.mgn');
      await saveAs(file);
      await closeDoc();
      await openFile(file);
      const after = await structure();
      check(after === before, `the .mgn keeps the groups and what is in them, clipping, blend modes, opacity and folds (${after})`);
      const back = await pictures();
      check(back.length === 2 && pixelDiff(back[0], pics[0]) === 0 && pixelDiff(back[1], pics[1]) === 0, 'and both frames look the same');
      check(!!(await until(page, async () => (await rowCount()) === 7)), 'Group 2 is still folded in the panel');
    });

    await part('an Aseprite round trip', async () => {
      // Aseprite has no adjustment layers
      await deleteLayer('Invert 1');
      const before = await structure();
      const pics = await pictures();
      const file = path.join(profile, 'groups.aseprite');
      const bytes = await saveAs(file);
      const said = await toasted('Clipping masks were applied');
      check(bytes?.readUInt16LE(4) === 0xa5e0 && said, "Save As writes an Aseprite file, saying the clipping went into the clipped layer's pixels");
      await closeDoc();
      await openFile(file);
      const after = await structure();
      check(after === before.replace('Clip<Group 1^', 'Clip<Group 1'), `it keeps the groups and what is in them, blend modes and folds, with Clip no longer clipped (${after})`);
      const back = await pictures();
      check(back.length === 2 && pixelDiff(back[0], pics[0]) === 0 && pixelDiff(back[1], pics[1]) === 0, "and both frames look the same, Clip's pixels cut to Red's");
      await closeDoc();
    });

    await part('a PSD round trip', async () => {
      await openFile(path.join(profile, 'groups.mgn'));
      // a PSD keeps no adjustment layers
      await deleteLayer('Invert 1');
      const before = await structure();
      const pic = (await pictures())[await frameIndex()];
      const file = path.join(profile, 'groups.psd');
      const bytes = await saveAs(file);
      check(bytes?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
      await closeDoc();
      await openFile(file);
      const after = await structure();
      check(after === before, `the PSD keeps the groups and what is in them, clipping, blend modes and folds (${after})`);
      check(pixelDiff((await pictures())[0], pic) === 0, 'and the frame it saved looks the same');
    });
  } catch (err) {
    check(false, `groups stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 21. tag groups and exports ----------
async function exportsFlow() {
  console.log('\nexports');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  // the documents and everything exported
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-exports-'));
  let { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** Runs a command by typing into the command palette. */
  const palette = async (text) => {
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill(text);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cmdp-layer', { state: 'detached' });
  };
  const cell = (i) => page.locator(`.timeline .tl-cell[data-i="${i}"]`);
  const tagBar = (name) => page.locator('.timeline .tl-tag:not(.tl-group)', { hasText: name });
  const shownTags = () => page.locator('.timeline .tl-tag:not(.tl-group)').count();
  /** Each tag group: its name, whether it is folded, and its tags. */
  const groups = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      return d ? d.tagGroups.map((g) => `${g.name}${g.folded ? ' (folded)' : ''}: ${d.tags.filter((t) => t.group === g.id).map((t) => t.name).join(', ')}`) : [];
    });
  const tagRanges = () => page.evaluate(() => window.__maginetic.doc.tags.map((t) => `${t.name} ${t.from}-${t.to}`));
  const exportsOf = () => page.evaluate(() => window.__maginetic.doc.exports.map((e) => `${e.kind} ${e.path}`));
  /** The text of the last message holding `text`, once there is one (null after a minute: saving and exporting can be slow on a busy machine). */
  const toastWith = (text) => until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0 && page.locator('.toast', { hasText: text }).last().textContent(), 60000);
  // waits until a shortcut would reach the document: the stroke is in, no tool is pressed, no dialog, menu or busy work
  const readyToSave = () =>
    page
      .waitForFunction(() => {
        const a = window.__maginetic;
        return !!a.doc?.dirty && !a.tool?.pressed && !document.querySelector('.dialog, .menu') && !document.body.classList.contains('busy');
      }, null, { timeout: 15000 })
      .catch(() => {});
  const savedDoc = () => page.waitForFunction(() => window.__maginetic.doc?.dirty === false, null, { timeout: 60000 });
  const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
  const sheetDir = path.join(work, 'sheets');
  const partsDir = path.join(work, 'parts');
  const againDir = path.join(work, 'again');
  const againSheet = path.join(againDir, 'hero-sheet.png');
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('tag groups in the timeline', async () => {
      await page.locator('.welcome .btn.preset').first().click();
      await page.waitForSelector('.timeline:not(.hidden)');
      await drawLine(page, 60, 30);
      for (let i = 0; i < 5; i++) await page.keyboard.press('Alt+n');
      await until(page, async () => (await frameState(page)).frames === 6, 15000);
      for (const [a, b, name] of [
        [0, 1, 'idle-down'],
        [2, 3, 'walk-down'],
        [4, 5, 'jump'],
      ]) {
        await cell(a).click();
        await cell(b).click({ modifiers: ['Shift'] });
        await page.keyboard.press('Alt+t');
        await page.waitForSelector('.dialog');
        await page.locator('.dialog input.input:not(.num)').fill(name);
        await page.locator('.dialog input.input:not(.num)').press('Enter');
        await page.waitForSelector('.dialog', { state: 'detached' });
      }
      check(same(await tagRanges(), ['idle-down 0-1', 'walk-down 2-3', 'jump 4-5']), `three tags (${(await tagRanges()).join(', ')})`);
      // the two "down" tags: click one, Shift-click the other, and group them from the tag's menu
      await tagBar('idle-down').click();
      await tagBar('walk-down').click({ modifiers: ['Shift'] });
      await tagBar('walk-down').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /^New Tag Group…/ }).click();
      await page.waitForSelector('.dialog');
      const suggested = await page.locator('.dialog input.input').first().inputValue();
      await dialogButton('OK').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const g = await until(page, async () => (await groups()).length && groups(), 15000);
      check(same(g, ['down: idle-down, walk-down']) && suggested === 'down', `New Tag Group groups the selected tags, named after their direction (${g}; suggested "${suggested}")`);
      const groupRow = await until(page, async () => (await page.locator('.timeline .tl-group').count()) === 1 && (await shownTags()) === 3, 15000);
      check(groupRow, 'the timeline shows the group as a row over its tags');
      await page.locator('.timeline .tl-group .tl-group-fold').click();
      const folded = await until(page, async () => (await shownTags()) === 1 && (await page.locator('.timeline .tl-group.folded').count()) === 1, 15000);
      check(folded && same(await groups(), ['down (folded): idle-down, walk-down']), 'folded, the group is one bar over its tags’ frames, and its tags are hidden');
      await page.keyboard.press('Control+z');
      const undone = await until(page, async () => (await shownTags()) === 3, 15000);
      await page.keyboard.press('Control+Shift+z');
      const redone = await until(page, async () => (await shownTags()) === 1, 15000);
      check(undone && redone, 'folding is undone and redone like any change');
      await page.locator('.timeline .tl-group .tl-group-fold').click();
      check(!!(await until(page, async () => (await shownTags()) === 3, 15000)), 'and the arrow unfolds it again');
      // a frame added inside the group stretches its tag, and the group keeps both tags
      await cell(1).click();
      await page.keyboard.press('Alt+n');
      const grown = await until(page, async () => (await frameState(page)).frames === 7 && tagRanges(), 15000);
      check(same(grown, ['idle-down 0-2', 'walk-down 3-4', 'jump 5-6']) && same(await groups(), ['down: idle-down, walk-down']), `a frame added inside a grouped tag keeps the group right (${grown})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await frameState(page)).frames === 6, 15000);
    });

    await part('tag groups in a .mgn file', async () => {
      await page.locator('.timeline .tl-group .tl-group-fold').click();
      await until(page, async () => (await shownTags()) === 1, 15000);
      const mgn = path.join(work, 'groups.mgn');
      await answerSave(app, mgn);
      await page.keyboard.press('Control+s');
      // (saving waits on the save dialog's answer, which can take a while on a busy machine)
      await until(page, async () => fs.existsSync(mgn) && (await page.evaluate(() => window.__maginetic.doc?.dirty === false)), 15000);
      check((await waitForFile(page, mgn))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S saves the grouped tags as .mgn');
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, mgn);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'groups.mgn');
      const back = await groups();
      check(same(back, ['down (folded): idle-down, walk-down']) && same(await tagRanges(), ['idle-down 0-1', 'walk-down 2-3', 'jump 4-5']), `the .mgn reopens with the group, its tags and its fold (${back})`);
      check(!!(await until(page, async () => (await page.locator('.timeline .tl-group.folded').count()) === 1, 15000)), 'and the timeline shows it folded');
    });

    await part('New Character groups moves by direction', async () => {
      await page.locator('.menu-btn', { hasText: 'File' }).click();
      await page.getByRole('menuitem', { name: 'New Character…' }).click();
      await page.waitForSelector('.chr-dialog');
      await page.locator('.chr-dialog input.input[type="text"]').first().fill('Hero');
      await page.locator('.chr-dialog button', { hasText: /^Top-down 4$/ }).first().click();
      await dialogButton('Next').click();
      await dialogButton('Create Character').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'Hero');
      const g = await groups();
      const dirs = ['down', 'left', 'right', 'up'];
      const ok = g.length === 4 && dirs.every((dir) => g.some((x) => x.startsWith(`${dir}: `) && x.slice(dir.length + 2).split(', ').every((t) => t.endsWith(`-${dir}`))));
      check(ok, `a top-down character gets a tag group for each direction, holding its moves (${g.join(' / ')})`);
    });

    await part('a sprite sheet split by tag group', async () => {
      fs.mkdirSync(sheetDir, { recursive: true });
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog label.check', { hasText: 'Split by tag group' }).click();
      // this one isn't repeated on save
      await page.locator('.dialog label.check', { hasText: 'Export again when saving' }).click();
      const info = await page.locator('.dialog .anim-info').textContent();
      await answerOpen(app, sheetDir);
      await dialogButton('Export…').click();
      const want = ['Hero-down', 'Hero-left', 'Hero-right', 'Hero-up'].flatMap((n) => [`${n}.json`, `${n}.png`]);
      const got = await until(page, async () => (files(sheetDir).length >= want.length ? files(sheetDir) : null), 15000);
      check(same(got, want), `Split by tag group writes a sheet and a JSON file for each group (${got?.join(' ')}; ${info})`);
      await page.waitForTimeout(300);
      const json = JSON.parse(fs.readFileSync(path.join(sheetDir, 'Hero-left.json'), 'utf8'));
      const tags = json.meta.frameTags;
      check(tags.length > 0 && tags.every((t) => t.name.endsWith('-left') && t.group === 'left') && tags[0].from === 0 && json.meta.image === 'Hero-left.png', `each sheet's JSON has its group's tags, numbered on that sheet, with their group (${tags.map((t) => `${t.name} ${t.from}-${t.to} ${t.group}`).join(', ')})`);
      check((await exportsOf()).length === 0, 'with Export again when saving unchecked, the document remembers nothing');
    });

    await part('Export Layers, Tags and Slices', async () => {
      // the first document: three tags of two frames, two of them in the group "down"
      await page.evaluate(() => {
        const a = window.__maginetic;
        a.setDoc(a.docs.find((d) => d.name === 'groups.mgn') ?? null);
      });
      fs.mkdirSync(partsDir, { recursive: true });
      await palette('Export Layers, Tags and Slices');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog button', { hasText: /^Tags$/ }).click();
      await page.locator('.dialog button', { hasText: /^PNG per frame$/ }).click();
      await page.locator('.dialog input.parts-pattern').fill('{group}_{tag}_{frame:00}');
      await page.locator('.dialog label.check', { hasText: 'Export again when saving' }).click();
      const listed = await page.locator('.dialog .parts-names span').allTextContents();
      await answerOpen(app, partsDir);
      await dialogButton('Choose Folder…').click();
      const want = ['down_idle-down_00.png', 'down_idle-down_01.png', 'down_walk-down_00.png', 'down_walk-down_01.png', 'jump_00.png', 'jump_01.png'];
      await toastWith('Exported 6 files');
      const got = files(partsDir);
      check(same(got, want), `a PNG for each frame of each tag, named by the pattern, a token with nothing to stand for dropped (${got.join(' ')})`);
      check(same(listed, want), `the dialog lists the names it will write (${listed.join(', ')})`);
      await page.evaluate(() => {
        const a = window.__maginetic;
        a.setDoc(a.docs.find((d) => d.name === 'Hero') ?? null);
      });
    });

    await part('9-slice data', async () => {
      // a picture of one frame
      await page.keyboard.press('Control+n');
      await page.waitForSelector('.dialog');
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.addSlice({ id: 'S9', name: 'panel', color: '#3c8cff', keys: [{ frame: 0, x: 2, y: 3, w: 20, h: 12, center: { x: 4, y: 3, w: 10, h: 5 }, pivot: { x: 10, y: 12 } }] });
      });
      const nine = path.join(work, 'nine');
      fs.mkdirSync(nine);
      await palette('Export Layers, Tags and Slices');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog button', { hasText: /^Slices$/ }).click();
      await page.locator('.dialog button', { hasText: /^PNG per frame$/ }).click();
      await page.locator('.dialog input.parts-pattern').fill('{slice}');
      await page.locator('.dialog label.check', { hasText: 'Export again when saving' }).click();
      await answerOpen(app, nine);
      await dialogButton('Choose Folder…').click();
      const got = await until(page, async () => (files(nine).length >= 2 ? files(nine) : null), 15000);
      await page.waitForTimeout(300);
      const data = got ? JSON.parse(fs.readFileSync(path.join(nine, 'panel.json'), 'utf8')) : {};
      const png = got ? fs.readFileSync(path.join(nine, 'panel.png')) : null;
      check(same(got, ['panel.json', 'panel.png']) && png?.readUInt32BE(16) === 20 && png.readUInt32BE(20) === 12, `a slice exports as a PNG of its box (${got?.join(' ')}; ${png?.readUInt32BE(16)} × ${png?.readUInt32BE(20)})`);
      check(
        data.patch_margin_left === 4 && data.patch_margin_top === 3 && data.patch_margin_right === 6 && data.patch_margin_bottom === 4 && same(data.center, { x: 4, y: 3, w: 10, h: 5 }) && same(data.pivot, { x: 10, y: 12 }) && data.image === 'panel.png',
        `with its 9-slice data in a JSON file: centre, NinePatchRect margins and pivot (${JSON.stringify(data)})`,
      );
      await page.evaluate(() => window.__maginetic.doc.markSaved());
      await page.keyboard.press('Control+w');
      await page.evaluate(() => {
        const a = window.__maginetic;
        a.setDoc(a.docs.find((d) => d.name === 'Hero') ?? null);
      });
    });

    await part('exports repeated on save', async () => {
      fs.mkdirSync(againDir, { recursive: true });
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'Hero');
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      const split = page.locator('.dialog label.check', { hasText: 'Split by tag group' });
      if (await split.evaluate((el) => el.classList.contains('on'))) await split.click();
      const again = await page.locator('.dialog label.check', { hasText: 'Export again when saving' }).evaluate((el) => el.classList.contains('on'));
      await answerSave(app, againSheet);
      await dialogButton('Export…').click();
      const first = await waitForFile(page, againSheet);
      const remembered = await until(page, async () => ((await exportsOf()).length ? exportsOf() : null), 15000);
      check(again && !!first && remembered?.length === 1 && remembered[0] === `sheet ${againSheet}`, `"Export again when saving" starts checked, and the untitled document remembers the export (${remembered})`);
      const step = await page.evaluate(() => window.__maginetic.doc.history.entries.at(-1)?.label);
      check(step === 'Export Again on Save', `as an undo step (${step})`);
      // paint, save: the sheet is written again
      await page.evaluate(() => window.__maginetic.doc.gotoFrame(0));
      await strokeDoc(page, 4, 4, 27, 27);
      const mgn = path.join(work, 'hero.mgn');
      await answerSave(app, mgn);
      await readyToSave();
      await page.keyboard.press('Control+s');
      const msg = await toastWith('exported again');
      const second = fs.existsSync(againSheet) ? fs.readFileSync(againSheet) : null;
      // when there is no message, what the document and the window show says why
      const why = msg ? '' : await page.evaluate(() => `; unsaved ${window.__maginetic.doc?.dirty}, file ${window.__maginetic.doc?.filePath}, busy ${document.body.classList.contains('busy')}, last step ${window.__maginetic.doc?.history.entries.at(-1)?.label}, tool ${window.__maginetic.tool?.id}${window.__maginetic.tool?.pressed ? ' (pressed)' : ''}, focus ${document.activeElement?.tagName}.${document.activeElement?.className}, dialog "${document.querySelector('.dialog')?.textContent ?? ''}", messages "${[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')}"`);
      check(!!msg && msg.includes('Saved hero.mgn') && msg.includes('hero-sheet.png') && !!second && !second.equals(first), `Ctrl+S saves and exports the sheet again, in one message (${msg}${why})`);
      // its folder gone: the export is skipped and named, the save still happens and no folder is made
      removeDir(againDir);
      await strokeDoc(page, 27, 4, 4, 27);
      const before = fs.statSync(mgn).mtimeMs;
      await page.keyboard.press('Control+s');
      const skipped = await toastWith('Skipped');
      check(!!skipped && skipped.includes('hero-sheet.png') && /no longer exists/.test(skipped) && !fs.existsSync(againDir), `with its folder gone, the message names the skipped export and no folder is made (${skipped})`);
      await savedDoc();
      check(fs.statSync(mgn).mtimeMs > before && !(await page.locator('.toast.error').count()), 'and the document is still saved, without errors');
      // the list, with a way to remove each export (undoable)
      await palette('Exports Repeated on Save');
      await page.waitForSelector('.dialog .rx-row');
      const state = await page.locator('.dialog .rx-row .rx-state').textContent().catch(() => '');
      await page.locator('.dialog .rx-row .icon-btn').click();
      const gone = await until(page, async () => (await page.locator('.dialog .rx-row').count()) === 0 && (await exportsOf()).length === 0, 15000);
      await dialogButton('Close').click();
      await page.keyboard.press('Control+z');
      const back = await until(page, async () => (await exportsOf()).length === 1, 15000);
      check(state === 'folder missing' && gone && back, `File › Export › Exports Repeated on Save lists it (${state}) and removes it, undoably`);
      await page.keyboard.press('Control+s');
      await savedDoc();
    });

    await part('after a restart', async () => {
      await shutdown(app);
      fs.mkdirSync(againDir, { recursive: true });
      ({ app, page } = await launch(profile));
      await page.waitForSelector('.welcome', { timeout: 20000 });
      await answerOpen(app, path.join(work, 'hero.mgn'));
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'hero.mgn', null, { timeout: 30000 });
      check(same(await exportsOf(), [`sheet ${againSheet}`]), 'the .mgn remembers its repeated export');
      await page.evaluate(() => window.__maginetic.doc.gotoFrame(0));
      await strokeDoc(page, 4, 16, 27, 16);
      await readyToSave();
      await page.keyboard.press('Control+s');
      const msg = await toastWith('exported again');
      check(!!msg && fs.existsSync(againSheet) && fs.existsSync(path.join(againDir, 'hero-sheet.json')), `and repeats it after a restart, once its folder is back (${msg})`);
    });

    await part('saving while the window is never idle', async () => {
      // the page kept busy all the time, as a playing animation or a slow machine can: canvas.toBlob waits for an idle moment and,
      // finding none, gives up only after about a second for each image, so saving a document of many cels took minutes
      await strokeDoc(page, 4, 24, 27, 24);
      await readyToSave();
      const mtime = () => fs.statSync(againSheet, { throwIfNoEntry: false })?.mtimeMs ?? 0;
      const before = mtime();
      await page.evaluate(() => {
        const ch = new MessageChannel();
        window.__keepBusy = true;
        ch.port1.onmessage = () => {
          const t = performance.now();
          while (performance.now() - t < 8);
          if (window.__keepBusy) ch.port2.postMessage(0);
        };
        ch.port2.postMessage(0);
      });
      const start = Date.now();
      await page.keyboard.press('Control+s');
      const done = await until(page, async () => mtime() > before && page.evaluate(() => window.__maginetic.doc?.dirty === false && !document.body.classList.contains('busy')), 30000);
      const ms = Date.now() - start;
      await page.evaluate(() => (window.__keepBusy = false));
      check(!!done && ms < 15000, `Ctrl+S on a window that is never idle still saves and exports in seconds (${done ? `${ms} ms` : 'not done after 30 s'})`);
    });
  } catch (err) {
    check(false, `exports stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
    removeDir(work);
  }
}

// ---------- 22. linked cels ----------

/** The cel chunks of an Aseprite file: [frame, layer, cel type, and for a linked cel (type 1) the frame it shows]. */
function aseCels(bytes) {
  const out = [];
  let at = 128;
  for (let f = 0; f < bytes.readUInt16LE(6) && at + 16 <= bytes.length; f++) {
    const frame = bytes.subarray(at, at + bytes.readUInt32LE(at));
    for (let o = 16; o + 6 <= frame.length; ) {
      const size = frame.readUInt32LE(o);
      if (frame.readUInt16LE(o + 4) === 0x2005) {
        const type = frame.readUInt16LE(o + 6 + 7);
        out.push([f, frame.readUInt16LE(o + 6), type, type === 1 ? frame.readUInt16LE(o + 6 + 16) : null]);
      }
      if (size < 6) break;
      o += size;
    }
    at += frame.length;
  }
  return out;
}

/** The files of a zip (a .mgn project), by name. */
function unzip(buf) {
  const files = {};
  let end = buf.length - 22;
  while (end > 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString();
    const local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

async function linkedCels() {
  console.log('\nlinked cels');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  // The test copies an image, so the user's clipboard is saved first and put back at the end.
  let savedClipboard = null;
  let clipboardUsed = false;
  try {
    savedClipboard = await app.evaluate(async ({ clipboard }) => {
      const out = [];
      for (const it of await clipboard.read()) {
        const entry = {};
        for (const t of it.types) entry[t] = Buffer.from(await (await it.getType(t)).arrayBuffer()).toString('base64');
        out.push(entry);
      }
      return out;
    });
  } catch {
    // unreadable now (as when the screen is locked): then there is nothing to put back
  }
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const show = (v) => JSON.stringify(v);
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const toolId = () => page.evaluate(() => window.__maginetic.tool.id);
  const cell = (i) => page.locator(`.timeline .tl-cell[data-i="${i}"]`);
  const chip = (i) => page.locator(`.timeline .tl-celrow .tl-cel[data-i="${i}"]`);
  const frameIndex = () => page.evaluate(() => window.__maginetic.doc.frameIndex);
  const toFrame = async (i) => {
    await cell(i).click();
    await until(page, async () => (await frameIndex()) === i);
  };
  /** The layer the test paints on, by name. */
  let base = '';
  const layerRow = async (name) => page.locator(`.layer-row[data-id="${await page.evaluate((n) => window.__maginetic.doc.layers.find((l) => l.name === n)?.id, name)}"]`);
  /**
   * A layer (the base layer by default) frame by frame: for each frame the first frame its cel is linked with (itself
   * when it is the first, null for a cel of its own), the first frame showing the very same picture, and the cel's box.
   */
  const cels = (name = base) =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((x) => x.name === name);
      if (!l || !l.ctx) return null;
      const per = d.frames.map((_, i) => d.withFrame(i, () => ({ link: l.animated ? l.celLink : null, canvas: l.canvas, box: [l.x, l.y, l.canvas.width, l.canvas.height] })));
      return {
        frames: d.frames.length,
        index: d.frameIndex,
        continuous: !!l.continuous,
        links: per.map((p) => (p.link ? per.findIndex((q) => q.link === p.link) : null)),
        same: per.map((p) => per.findIndex((q) => q.canvas === p.canvas)),
        boxes: per.map((p) => p.box),
      };
    }, name);
  /** Pixel (x, y) of every frame, all layers: [r, g, b, a]. */
  const colorsAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const d = window.__maginetic.doc;
      return d.frames.map((_, i) => [...d.renderFrame(i).getContext('2d').getImageData(x, y, 1, 1).data]);
    }, [x, y]);
  /** Whether pixel (x, y) is painted on each frame. */
  const paintedAt = async (x, y) => (await colorsAt(x, y)).map((p) => p[3] > 0);
  /** Whether layer `name` has pixel (x, y) painted on each frame. */
  const layerPainted = (name, x, y) =>
    page.evaluate(([name, x, y]) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((q) => q.name === name);
      return l
        ? d.frames.map((_, i) =>
            d.withFrame(i, () => {
              const u = x - l.x;
              const v = y - l.y;
              return u >= 0 && v >= 0 && u < l.canvas.width && v < l.canvas.height && l.canvas.getContext('2d').getImageData(u, v, 1, 1).data[3] > 0;
            }),
          )
        : null;
    }, [name, x, y]);
  /** Every frame's painted pixels, as text. */
  const framePixels = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      return d.frames.map((_, i) => {
        const c = d.renderFrame(i);
        const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const out = [];
        for (let k = 0; k < c.width * c.height; k++) if (px[k * 4 + 3]) out.push(`${k % c.width},${Math.floor(k / c.width)}:${px.slice(k * 4, k * 4 + 4).join(',')}`);
        return out.join(' ');
      });
    });
  /** How the timeline marks each cel of the active layer. */
  const chipMarks = () => page.locator('.timeline .tl-celrow .tl-cel').evaluateAll((els) => els.map((e) => ['link', 'join-l', 'join-r', 'partner'].filter((c) => e.classList.contains(c)).join(' ')));
  const opacities = () =>
    page.evaluate((name) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((x) => x.name === name);
      return d.frames.map((_, i) => Math.round(d.celOpacityAt(l, i) * 100) / 100);
    }, base);
  /** The tool, and the last undo step, to say what a click on the canvas did. */
  const lastStep = () =>
    page.evaluate(() => {
      const a = window.__maginetic;
      const h = a.doc.history;
      return `${a.tool.id}: ${h.entries[h.index - 1]?.label ?? '-'}`;
    });
  /** Clicks a document pixel once the view has stopped moving (the same for three looks in a row). */
  const clickDoc = async (x, y) => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = '', still = 0; i < 40; i++) {
      const now = await where();
      still = now === last ? still + 1 : 0;
      if (still >= 2) break;
      last = now;
      await page.waitForTimeout(60);
    }
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x + 0.5, y + 0.5]);
    await page.mouse.click(box.x + p.x, box.y + p.y);
  };
  /** Drags from the middle of one element to the middle of another (moved dx to the right), holding Alt when asked. */
  const dragTo = async (from, to, { alt = false, ctrl = false, dx = 0 } = {}) => {
    // (the timeline draws its cels again a frame after a change, so an element can be gone for a moment)
    const a = await until(page, () => from.boundingBox());
    const b = await until(page, () => to.boundingBox());
    const key = alt ? 'Alt' : ctrl ? 'Control' : null;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    if (key) await page.keyboard.down(key);
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 12 });
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
  };
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('three frames linked from the timeline', async () => {
      await page.locator('.welcome .btn.preset').first().click();
      await page.waitForSelector('.timeline:not(.hidden)');
      base = (await docInfo(page)).layers[0];
      // the pointer off the canvas, so Alt picks no colours there
      const t = await page.locator('.timeline').boundingBox();
      await page.mouse.move(t.x + t.width - 8, t.y + 8);
      // three frames whose cels are empty, so the cel can grow as it is painted
      for (let k = 0; k < 3; k++) await page.keyboard.press('Alt+Shift+n');
      await toFrame(0);
      await page.keyboard.press('Alt+c');
      let s = await until(page, async () => {
        const x = await cels();
        return x?.frames === 3 && x;
      });
      check(s && s.boxes.every((b) => b[2] === 1 && b[3] === 1), `three frames with empty cels (${show(s?.boxes)})`);
      await cell(0).click();
      await cell(2).click({ modifiers: ['Shift'] });
      await chip(1).click({ button: 'right' });
      await menuItem('Link Cels on Frames 1–3').click();
      s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [0, 0, 0]) && x;
      });
      check(s && same(s.same, [0, 0, 0]), `Link Cels on Frames 1–3, from a cel's menu in the timeline, makes them one cel (${show(s?.links)})`);
      const marks = await until(page, async () => {
        const m = await chipMarks();
        return m[0]?.startsWith('link') && m;
      });
      check(same(marks?.map((m) => m.replace(/ ?partner/, '')), ['link join-r', 'link join-l join-r', 'link join-l']), `the timeline draws the linked cels joined (${marks?.join(' | ')})`);
    });

    await part('painting a linked cel', async () => {
      await toFrame(1);
      const marks = await chipMarks();
      check(marks[0].includes('partner') && marks[2].includes('partner') && !marks[1].includes('partner'), `going to frame 2 lights up its cel's partners on frames 1 and 3 (${marks.join(' | ')})`);
      await clickDoc(10, 10);
      const all = await until(page, async () => (await paintedAt(10, 10)).every(Boolean));
      const s = await cels();
      check(all && same(s.same, [0, 0, 0]) && s.boxes.every((b) => same(b, s.boxes[0])) && s.boxes[0][2] > 1, `a pixel painted on frame 2 shows on frames 1 and 3, and the cel grew on all three (${show(s.boxes[0])}, ${await lastStep()})`);
      await page.keyboard.press('Control+z');
      const none = await until(page, async () => (await paintedAt(10, 10)).every((v) => !v));
      check(none && same((await cels()).same, [0, 0, 0]), 'Ctrl+Z takes it off every frame');
      await page.keyboard.press('Control+Shift+z');
      check(await until(page, async () => (await paintedAt(10, 10)).every(Boolean)), 'Ctrl+Shift+Z puts it back on every frame');
    });

    await part('Unlink Cel', async () => {
      await toFrame(2);
      await menu('Animation', 'Unlink Cel');
      const s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [0, 0, null]) && x;
      });
      check(s && same(s.same, [0, 0, 2]), `Animation › Unlink Cel gives frame 3 a copy of its own (${show(s?.links)})`);
      await clickDoc(20, 10);
      const p = await until(page, async () => {
        const x = await paintedAt(20, 10);
        return x[2] && x;
      });
      check(same(p, [false, false, true]) && same(await paintedAt(10, 10), [true, true, true]), `painting it then changes frame 3 only (${show(p)}, ${await lastStep()})`);
    });

    await part('painting past a linked cel\'s edge', async () => {
      await toFrame(0);
      const before = (await cels()).boxes;
      await clickDoc(25, 20);
      const s = await until(page, async () => {
        const x = await cels();
        return x.boxes[0][2] > before[0][2] && x;
      });
      check(s && same(s.boxes[1], s.boxes[0]) && s.boxes[0][2] >= 26 && s.boxes[0][3] >= 21 && same(s.boxes[2], before[2]), `the cel grows on frames 1 and 2, which it is linked across, and not on frame 3 (${show(s?.boxes)}, ${await lastStep()})`);
      check(same(await paintedAt(25, 20), [true, true, false]), 'and the pixel shows on both');
    });

    await part('Link New Frames', async () => {
      await menu('Animation', 'Link New Frames');
      await until(page, async () => (await cels()).continuous);
      await page.keyboard.press('Alt+n');
      const s = await until(page, async () => {
        const x = await cels();
        return x.frames === 4 && x;
      });
      check(s && s.continuous && same(s.links, [0, 0, 0, null]) && s.index === 1, `with Link New Frames on, Alt+N links the new frame's cel to the one it copies (${show(s?.links)})`);
    });

    await part('deleting a linked frame', async () => {
      await toFrame(1);
      await page.keyboard.press('Alt+c');
      const s = await until(page, async () => {
        const x = await cels();
        return x.frames === 3 && x;
      });
      check(s && same(s.links, [0, 0, null]) && same(await paintedAt(25, 20), [true, true, false]), `deleting a frame of the link leaves the others linked (${show(s?.links)})`);
    });

    await part('frames reversed, inserted and moved inside a link', async () => {
      await cell(0).click();
      await cell(2).click({ modifiers: ['Shift'] });
      await menu('Animation', 'Reverse Frames');
      let s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [null, 1, 1]) && x;
      });
      check(s && same(await paintedAt(20, 10), [true, false, false]), `Reverse Frames takes the link with the cels (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
      await toFrame(0);
      await page.keyboard.press('Alt+Shift+n');
      s = await until(page, async () => {
        const x = await cels();
        return x.frames === 4 && x;
      });
      check(s && same(s.links, [0, null, 0, null]), `an empty frame inserted inside the link is a frame of its own (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await cels()).frames === 3);
      await dragTo(cell(2), cell(0));
      s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [null, 1, 1]) && x;
      });
      check(s && same(await paintedAt(20, 10), [true, false, false]), `dragging frame 3 to the front keeps the link (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
    });

    await part('Free Transform on a linked cel', async () => {
      await toFrame(0);
      await page.keyboard.press('Control+t');
      await until(page, async () => (await toolId()) === 'transform');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await until(page, async () => (await toolId()) !== 'transform');
      const moved = await until(page, async () => {
        const x = await paintedAt(11, 10);
        return x[0] && x;
      });
      check(same(moved, [true, true, false]) && same(await paintedAt(10, 10), [false, false, true]), `Free Transform moves the linked cel on frames 1 and 2 and leaves frame 3 (${show(moved)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same(await paintedAt(10, 10), [true, true, true]));
    });

    await part('a filter on all frames', async () => {
      await menu('Animation', 'Filters on All Frames');
      await page.keyboard.press('Control+i');
      const c = await until(page, async () => {
        const x = await colorsAt(10, 10);
        return x.every((p) => p[0] === 255) && x;
      });
      check(!!c, `Invert on all frames inverts the linked cel once (white on every frame, not black again: ${show(c)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await colorsAt(10, 10)).every((p) => p[0] === 0));
      await menu('Animation', 'Filters on All Frames');
    });

    await part('cel opacity on a linked cel', async () => {
      await toFrame(1);
      await menu('Animation', 'Cel Properties…');
      await page.waitForSelector('.dialog input.num');
      const hint = await page.locator('.dialog .form-hint').textContent();
      await page.locator('.dialog input.num').fill('50');
      await page.locator('.dialog input.num').press('Enter');
      await page.waitForSelector('.dialog', { state: 'detached' });
      const o = await until(page, async () => {
        const x = await opacities();
        return x[1] === 0.5 && x;
      });
      check(same(o, [0.5, 0.5, 1]) && /frame 1 changes too/.test(hint), `Cel Properties on frame 2 gives linked frame 1 the same opacity, and says so first (${o?.join(', ')}; "${hint}")`);
      check(same(await page.locator('.timeline .tl-celrow .tl-cel').allTextContents(), ['50%', '50%', '']), 'the timeline shows it on both cels');
      await page.keyboard.press('Control+z');
      await until(page, async () => same(await opacities(), [1, 1, 1]));
    });

    await part('frames and cels copied and pasted in the timeline', async () => {
      await toFrame(0);
      await page.keyboard.press('Control+c');
      await toFrame(2);
      await page.keyboard.press('Control+v');
      let s = await until(page, async () => {
        const x = await cels();
        return x.frames === 4 && x;
      });
      check(s && s.index === 3 && same(s.links, [0, 0, null, null]) && same(await paintedAt(25, 20), [true, true, false, true]), `with a frame clicked, Ctrl+C and Ctrl+V copy frame 1 after frame 3, as a frame of its own (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await cels()).frames === 3);
      await chip(2).click();
      await page.keyboard.press('Control+c');
      await chip(0).click();
      await page.keyboard.press('Control+v');
      s = await until(page, async () => {
        const x = await cels();
        return x.links[0] === null && x;
      });
      check(s && same(s.links, [null, null, null]) && same(await paintedAt(20, 10), [true, false, true]) && same(await paintedAt(25, 20), [false, true, false]), `with a cel clicked, they copy frame 3's cel over frame 1's, which leaves its link (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
      // Ctrl+X cuts the cel clicked, or the frame
      await chip(2).click();
      await page.keyboard.press('Control+x');
      const cut = await until(page, async () => {
        const x = await paintedAt(20, 10);
        return !x[2] && x;
      });
      check(same(cut, [false, false, false]) && (await cels()).frames === 3, 'Ctrl+X with a cel clicked empties that cel');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await paintedAt(20, 10))[2]);
      await toFrame(2);
      await page.keyboard.press('Control+x');
      const left = await until(page, async () => {
        const x = await cels();
        return x.frames === 2 && x;
      });
      check(left && same(left.links, [0, 0]), `Ctrl+X with a frame clicked cuts the frame (${left?.frames} frames left)`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await cels()).frames === 3);
    });

    await part('the image clipboard away from the timeline', async () => {
      // a click outside the timeline gives the keyboard back
      await (await layerRow(base)).click();
      const layers = (await docInfo(page)).layers.length;
      clipboardUsed = true;
      await page.keyboard.press('Control+c');
      await until(page, () => page.evaluate(() => !!window.__maginetic.clipboard));
      await page.keyboard.press('Control+v');
      const d = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.length === layers + 1 && x;
      });
      check(d && d.frames === 3, `Ctrl+C and Ctrl+V still copy and paste pixels, as a new layer (${d?.layers.join(', ')})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).layers.length === layers);
      // the last copy wins: with an image copied since, Ctrl+V in the timeline pastes it too
      await toFrame(0);
      await page.keyboard.press('Control+v');
      const again = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.length === layers + 1 && x;
      });
      check(again && again.frames === 3, 'an image copied after the frames is what Ctrl+V in the timeline pastes');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).layers.length === layers);
      // and so is an image copied in another app: frames copied and pasted (so the copy is done), then a picture copied
      await toFrame(0);
      await page.keyboard.press('Control+c');
      await page.keyboard.press('Control+v');
      const pasted = await until(page, async () => {
        const x = await docInfo(page);
        return x.frames === 4 && x;
      });
      check(pasted && pasted.layers.length === layers, 'frames copied after the image are what Ctrl+V in the timeline pastes then');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).frames === 3);
      await app.evaluate(async ({ clipboard, ClipboardItem, nativeImage }) => {
        const png = nativeImage.createFromBitmap(Buffer.alloc(4 * 4 * 4, 200), { width: 4, height: 4 }).toPNG();
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
      });
      await toFrame(0);
      await page.keyboard.press('Control+v');
      const outside = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.length === layers + 1 && x;
      });
      check(outside && outside.frames === 3, 'an image copied in another app after the frames is what it pastes next');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).layers.length === layers);
    });

    await part('cels dragged in the timeline', async () => {
      await dragTo(chip(1), chip(2));
      let s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [0, null, 0]) && x;
      });
      check(s && same(await paintedAt(25, 20), [true, false, true]), `dragging frame 2's cel to frame 3 moves it there, still linked with frame 1 (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
      await dragTo(chip(2), chip(1), { alt: true });
      s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [null, 1, 1]) && x;
      });
      check(s && same(await paintedAt(20, 10), [false, true, true]), `Alt+dragging frame 3's cel to frame 2 copies it, linked as the layer links new cels (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
      await dragTo(chip(2), chip(1), { ctrl: true });
      s = await until(page, async () => {
        const x = await cels();
        return same(x.links, [null, 1, 1]) && x;
      });
      check(!!s, `and so does Ctrl+dragging it, as Aseprite takes either key (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => same((await cels()).links, [0, 0, null]));
      // onto another layer in the Layers panel
      await page.keyboard.press('Control+Shift+n');
      const other = await until(page, async () => (await docInfo(page)).layers.find((n) => n !== base));
      await (await layerRow(base)).click();
      await until(page, () => page.evaluate((n) => window.__maginetic.doc.active?.name === n, base));
      await chip(2).click();
      await dragTo(chip(2), await layerRow(other));
      const moved = await until(page, async () => {
        const x = await layerPainted(other, 20, 10);
        return x?.[2] && x;
      });
      check(same(moved, [false, false, true]) && same(await layerPainted(base, 20, 10), [false, false, false]), `dragging frame 3's cel onto "${other}" in the Layers panel moves it to that layer (${show(moved)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await layerPainted(base, 20, 10))?.[2]);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).layers.length === 1);
    });

    await part('frames copied by dragging with Alt or Ctrl', async () => {
      await dragTo(cell(0), cell(2), { alt: true, dx: 24 });
      let s = await until(page, async () => {
        const x = await cels();
        return x.frames === 4 && x;
      });
      check(s && same(s.links, [0, 0, null, 0]) && s.index === 3, `Alt+dragging frame 1 past the last frame copies it there, linked as the layer links new frames (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await cels()).frames === 3);
      await dragTo(cell(2), cell(0), { ctrl: true, dx: -24 });
      s = await until(page, async () => {
        const x = await cels();
        return x.frames === 4 && x;
      });
      check(s && same(s.links, [0, 1, 1, 0]) && s.index === 0 && same(await paintedAt(20, 10), [true, false, false, true]), `Ctrl+dragging frame 3 before the first frame copies it there, linked with it (${show(s?.links)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await cels()).frames === 3);
    });

    await part('images dropped on the timeline', async () => {
      /** Drops files on the frame strip, x pixels from its left: [name, colour] a 4×4 PNG of that colour, [name, bytes] those bytes. */
      const drop = (files, x) =>
        page.evaluate(async ([files, x]) => {
          const png = async (color) => {
            const c = document.createElement('canvas');
            c.width = c.height = 4;
            const g = c.getContext('2d');
            g.fillStyle = color;
            g.fillRect(0, 0, 4, 4);
            return new Uint8Array(await (await new Promise((done) => c.toBlob(done))).arrayBuffer());
          };
          const dt = new DataTransfer();
          for (const [name, what] of files) {
            const bytes = typeof what === 'string' ? await png(what) : new Uint8Array(what);
            dt.items.add(new File([bytes], name, { type: name.endsWith('.gif') ? 'image/gif' : 'image/png' }));
          }
          const r = document.querySelector('.timeline .tl-cells').getBoundingClientRect();
          const init = { clientX: r.left + x, clientY: r.top + 20, bubbles: true, cancelable: true, dataTransfer: dt };
          const target = document.elementFromPoint(init.clientX, init.clientY);
          target.dispatchEvent(new DragEvent('dragover', init));
          target.dispatchEvent(new DragEvent('drop', init));
        }, [files, x]);
      const layers = (await docInfo(page)).layers.length;
      await drop([['walk_02.png', '#ff0000'], ['walk_01.png', '#0000ff']], 56 + 3);
      const d = await until(page, async () => {
        const x = await docInfo(page);
        return x.frames === 5 && x;
      });
      const c = (await colorsAt(15, 15)).map((p) => p.join(','));
      check(d && same(d.layers, [base, 'walk']) && same(c, ['0,0,0,0', '0,0,255,255', '255,0,0,255', '0,0,0,0', '0,0,0,0']), `two images dropped between frames 1 and 2 go in there as frames, in name order, on a new layer "walk" (${d?.layers.join(', ')}; ${c.join(' ')})`);
      check(same((await cels()).links, [0, null, null, 0, null]), 'and the linked frames around them stay linked');
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).frames === 3);
      await drop([['coin.png', '#ffcc00']], 56 + 28);
      const one = await until(page, async () => {
        const x = await docInfo(page);
        return x.layers.includes('coin') && x;
      });
      const on = await layerPainted('coin', 15, 15);
      check(one && one.frames === 3 && same(on, [false, true, false]), `one image dropped on frame 2 is a new layer, "coin", with the image on that frame (${show(on)})`);
      await page.keyboard.press('Control+z');
      await until(page, async () => (await docInfo(page)).layers.length === layers);
      // an animated GIF of one pixel, red then blue for 100 ms each, made by hand
      const gif = [
        ...[0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 255],
        ...[0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0],
        ...[0x21, 0xf9, 4, 4, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0],
        ...[0x21, 0xf9, 4, 4, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0],
        0x3b,
      ];
      await drop([['spin.gif', gif]], 3 * 56 - 3);
      const anim = await until(page, async () => {
        const x = await docInfo(page);
        return x.frames === 5 && x.layers.includes('spin') && x;
      });
      const spun = (await colorsAt(16, 16)).slice(3).map((p) => p.join(','));
      const times = await page.evaluate(() => window.__maginetic.doc.frames.slice(3).map((f) => f.duration));
      check(anim && same(spun, ['255,0,0,255', '0,0,255,255']) && same(times, [100, 100]), `an animated GIF dropped after the last frame adds its frames there, with their durations, on a new layer "spin" (${spun.join(' ')}; ${times.join(', ')} ms)`);
      await page.keyboard.press('Control+z');
      await until(page, async () => {
        const x = await docInfo(page);
        return x.frames === 3 && x.layers.length === layers;
      });
    });

    await part('Onion Skin Settings', async () => {
      /** Opens Onion Skin Settings, clicks the named checkboxes and presses OK. */
      const onionDialog = async (...names) => {
        await menu('Animation', 'Onion Skin Settings…');
        await page.waitForSelector('.dialog');
        for (const name of names) await page.locator('.dialog label.check', { hasText: name }).click();
        await dialogButton('OK').click();
        await page.waitForSelector('.dialog', { state: 'detached' });
      };
      /** The onion skin over the canvas: its alpha at (x, y), and how many frames it shows. */
      const onion = (x, y) =>
        page.evaluate(([x, y]) => {
          const v = window.__maginetic.view;
          v.requestMain();
          const c = v.onion?.canvas;
          return { alpha: c ? c.getContext('2d').getImageData(x, y, 1, 1).data[3] : -1, ghosts: v.ghosts?.size ?? 0 };
        }, [x, y]);
      await toFrame(1);
      await onionDialog('Show onion skin', 'In front of this frame');
      const front = await until(page, async () => {
        const o = await onion(10, 10);
        return o.alpha > 0 && o;
      });
      check(!!front, `In front of this frame draws the onion skin over the frame's own pixels (alpha ${front?.alpha} where frame 2 is painted)`);
      await onionDialog('In front of this frame');
      const behind = await until(page, async () => (await onion(10, 10)).alpha === 0 && (await onion(20, 10)).alpha > 0);
      check(behind, 'behind it, as before, the onion skin is cut away where the frame is painted');
      await cell(0).click();
      await cell(1).click({ modifiers: ['Shift'] });
      await page.keyboard.press('Alt+t');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog input.input:not(.num)').fill('idle');
      await page.locator('.dialog input.input:not(.num)').press('Enter');
      await page.waitForSelector('.dialog', { state: 'detached' });
      await toFrame(0);
      const plain = await until(page, async () => (await onion(0, 0)).ghosts === 1);
      await onionDialog('Loop through the current tag');
      const looped = await until(page, async () => (await onion(0, 0)).ghosts === 2);
      check(plain && looped, `Loop through the current tag shows the tag's last frame before its first one (${plain ? 1 : '?'} frame shown, then ${looped ? 2 : '?'})`);
      const kept = await until(page, () =>
        page.evaluate(() => {
          const o = JSON.parse(localStorage.getItem('maginetic.settings') ?? '{}').onion;
          return o?.loopTag === true && o.front === false && o;
        }),
      );
      check(!!kept, `the onion skin settings are kept (${show(kept)})`);
      await onionDialog('Show onion skin', 'Loop through the current tag');
      await page.keyboard.press('Control+z');
      await until(page, async () => !(await docInfo(page)).tags.length);
    });

    await part('the Animation Preview', async () => {
      await menu('Window', 'Animation Preview');
      await page.waitForSelector('.pv-frame');
      const first = await page.locator('.pv-frame').textContent();
      const moved = await until(page, async () => (await page.locator('.pv-frame').textContent()) !== first, 3000);
      check(moved, `the Animation Preview plays the frames (${first} → ${await page.locator('.pv-frame').textContent()})`);
    });

    await part('an Aseprite round trip', async () => {
      const before = await cels();
      const pixels = await framePixels();
      const file = path.join(profile, 'linked.aseprite');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await waitForFile(page, file);
      const list = bytes ? aseCels(bytes) : [];
      check(same(list.filter((c) => c[2] === 1), [[1, 0, 1, 0]]), `Save As writes frame 2's cel as an Aseprite linked cel showing frame 1's (${show(list)})`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'linked.aseprite');
      const back = await cels();
      check(back && same(back.links, before.links) && same(back.same, before.same), `it opens with frames 1 and 2 linked (${show(back?.links)})`);
      check(same(await framePixels(), pixels), 'and every frame looks the same');
    });

    await part('a .mgn round trip', async () => {
      // the Aseprite file brought Link New Frames back (Aseprite's "prefer linked cels" layer flag)
      check((await cels()).continuous === true, 'the Aseprite file keeps Link New Frames');
      const before = await cels();
      const pixels = await framePixels();
      const file = path.join(profile, 'linked.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+Shift+s');
      const bytes = await waitForFile(page, file);
      let layer = null;
      try {
        layer = JSON.parse(unzip(bytes)['document.json'].toString()).layers.find((l) => l.name === base);
      } catch {
        // checked below
      }
      const c = layer?.cels ?? [];
      check(c.length === 3 && c[0]?.link === 0 && c[1]?.link === 0 && c[2]?.link === undefined && c[0].file === c[1].file && c[2]?.file !== c[0].file && layer.continuous === true, `the .mgn stores the linked cel once, with its link (${show(c.map((x) => x && [x.file, x.link]))})`);
      await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'linked.mgn');
      const back = await cels();
      check(back && same(back.links, before.links) && same(back.same, before.same) && back.continuous, `it opens with the link and Link New Frames (${show(back?.links)})`);
      check(same(await framePixels(), pixels), 'and every frame looks the same');
    });

  } catch (err) {
    check(false, `linked cels stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    if (clipboardUsed && savedClipboard) {
      await app
        .evaluate(async ({ clipboard, ClipboardItem }, items) => {
          // what was there may hold nothing readable (a format Electron has no type for): that part can't come back
          const readable = items.filter((entry) => Object.keys(entry).length);
          if (!readable.length) return clipboard.clear();
          const toBlob = ([t, b64]) => [t, new Blob([Buffer.from(b64, 'base64')], { type: t })];
          await clipboard.write(readable.map((entry) => new ClipboardItem(Object.fromEntries(Object.entries(entry).map(toBlob)))));
        }, savedClipboard)
        .catch((e) => console.error('could not restore the clipboard:', e.message));
    }
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 24. pixel aspect ratio ----------
async function pixelRatio() {
  console.log('\npixel aspect ratio');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (const k of ['Control', 'Alt', 'Shift']) await page.keyboard.up(k);
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const lastStep = () =>
    page.evaluate(() => {
      const h = window.__maginetic.doc.history;
      return h.entries[h.index - 1]?.label ?? null;
    });
  /** The document's pixel ratio as "w:h". */
  const ratio = () =>
    page.evaluate(() => {
      const r = window.__maginetic.doc?.pixelRatio;
      return r ? `${r.w}:${r.h}` : null;
    });
  /** Waits (up to 5 s) for the ratio to be `want`. */
  const ratioIs = async (want) => (await until(page, async () => ((await ratio()) === want ? want : null))) || ratio();
  /** Waits for the view to stop moving (a panel or the options bar changing size shifts the canvas). */
  const settle = async () => {
    const where = () =>
      page.evaluate(() => {
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const v = window.__maginetic.view;
        return JSON.stringify([r.x, r.y, r.width, r.height, v.toScreen(0, 0), v.toScreen(1, 1)]);
      });
    for (let i = 0, last = '', still = 0; i < 40; i++) {
      const now = await where();
      still = now === last ? still + 1 : 0;
      if (still >= 2) break;
      last = now;
      await page.waitForTimeout(60);
    }
  };
  /** Screen pixels a document pixel takes across and down. */
  const cell = async () => {
    await settle();
    return page.evaluate(() => {
      const v = window.__maginetic.view;
      const a = v.toScreen(0, 0);
      const b = v.toScreen(1, 1);
      // (to a thousandth: the pan adds a little rounding)
      return [Math.round((b.x - a.x) * 1000) / 1000, Math.round((b.y - a.y) * 1000) / 1000];
    });
  };
  /** Waits (up to 5 s) for a document pixel to show `w` times as wide as it is high. */
  const shapeIs = async (w, h) => (await until(page, async () => {
    const [x, y] = await cell();
    return Math.abs(x * h - y * w) < 1e-6 ? [x, y] : null;
  })) || cell();
  /** Where a document point is on screen. */
  const screen = async (x, y) => {
    await settle();
    const box = await page.locator('.viewport').boundingBox();
    const p = await page.evaluate(([x, y]) => window.__maginetic.view.toScreen(x, y), [x, y]);
    return { x: box.x + p.x, y: box.y + p.y };
  };
  /** Whether a menu item shows its check. */
  const ticked = (name) => menuItem(name).locator('.mi-check svg').count().then((n) => n > 0);
  const saveAs = async (file) => {
    await answerSave(app, file);
    await page.keyboard.press('Control+Shift+s');
    const bytes = await waitForFile(page, file);
    await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
    return bytes;
  };
  const closeDoc = async () => {
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
  };
  const openFile = async (file) => {
    await answerOpen(app, file);
    await page.keyboard.press('Control+o');
    await until(page, async () => (await docInfo(page))?.name === path.basename(file));
  };
  /** A file's bytes out of a zip (a .mgn), found by its local header. */
  const zipEntry = (bytes, name) => {
    for (let i = bytes.indexOf(name); i >= 0; i = bytes.indexOf(name, i + 1)) {
      const p = i - 30;
      if (p < 0 || bytes.readUInt32LE(p) !== 0x04034b50 || bytes.readUInt16LE(p + 26) !== name.length) continue;
      const start = p + 30 + name.length + bytes.readUInt16LE(p + 28);
      const data = bytes.subarray(start, start + bytes.readUInt32LE(p + 18));
      return bytes.readUInt16LE(p + 8) === 8 ? zlib.inflateRawSync(data) : data;
    }
    return null;
  };
  const pngSize = (b) => (b?.subarray(1, 4).toString() === 'PNG' ? `${b.readUInt32BE(16)} x ${b.readUInt32BE(20)}` : 'no PNG');

  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));

    await part('the menu', async () => {
      check((await ratio()) === '1:1', 'a new sprite has square pixels');
      const [x0, y0] = await cell();
      check(x0 === y0, `and its pixels show square (${x0} x ${y0})`);
      await page.locator('.menu-btn', { hasText: 'Image' }).click();
      await menuItem('Pixel Aspect Ratio').click();
      check((await ticked('Square Pixels (1:1)')) && !(await ticked('Double-wide Pixels (2:1)')), 'Image › Pixel Aspect Ratio has a check on Square Pixels');
      const s0 = await steps();
      await menuItem('Double-wide Pixels (2:1)').click();
      check((await ratioIs('2:1')) === '2:1', 'Double-wide Pixels (2:1) sets the ratio');
      check((await steps()) === s0 + 1 && (await lastStep()) === 'Pixel Aspect Ratio', 'as one undo step');
      check(await page.evaluate(() => window.__maginetic.doc.dirty), 'which marks the document changed');
      const [x, y] = await shapeIs(2, 1);
      check(x === 2 * y, `each pixel shows twice as wide as it is high (${x} x ${y})`);
      await menu('Image', 'Pixel Aspect Ratio');
      check((await ticked('Double-wide Pixels (2:1)')) && !(await ticked('Square Pixels (1:1)')), 'and the check moves to it');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const size = (await page.locator('.statusbar').textContent()).match(/\d+ × \d+ px( · [\w: ]+ pixels)?/)?.[0] ?? '';
      check(size === '32 × 32 px · 2:1 pixels', `the status bar keeps the size in document pixels and names the ratio (${size})`);
      await page.keyboard.press('Control+z');
      check((await ratioIs('1:1')) === '1:1', 'Ctrl+Z puts square pixels back');
      const [ux, uy] = await shapeIs(1, 1);
      check(ux === uy, `and the view shows them square again (${ux} x ${uy})`);
      await page.keyboard.press('Control+Shift+z');
      check((await ratioIs('2:1')) === '2:1', 'Ctrl+Shift+Z sets 2:1 again');
    });

    await part('fit and 100%', async () => {
      await page.keyboard.press('Control+0');
      await settle();
      const fit = await page.evaluate(() => {
        const v = window.__maginetic.view;
        const d = window.__maginetic.doc;
        const r = document.querySelector('.viewport').getBoundingClientRect();
        const a = v.toScreen(0, 0);
        const b = v.toScreen(d.width, d.height);
        return { zoom: v.zoom, w: Math.round(b.x - a.x), h: Math.round(b.y - a.y), vw: r.width, vh: r.height, left: a.x, right: r.width - b.x };
      });
      // a whole zoom, the largest at which 64 x 32 screen pixels a zoom step fit inside the view's 40 px margins
      const next = (fit.zoom + 1) * 64 > fit.vw - 80 || (fit.zoom + 1) * 32 > fit.vh - 80;
      check(Number.isInteger(fit.zoom) && fit.w === 2 * fit.h && fit.w <= fit.vw - 80 && fit.h <= fit.vh - 80 && next, `Fit on Screen fits the stretched picture at a whole zoom (${fit.zoom}×, ${fit.w} x ${fit.h} in ${Math.round(fit.vw)} x ${Math.round(fit.vh)})`);
      check(Math.abs(fit.left - fit.right) <= 1, `in the middle of the view (${fit.left} | ${fit.right})`);
      await page.keyboard.press('Control+1');
      await until(page, () => page.evaluate(() => window.__maginetic.view.zoom === 1));
      const [x, y] = await cell();
      check(x === 2 && y === 1, `100% shows each pixel 2 screen pixels wide and 1 high (${x} x ${y})`);
      await page.keyboard.press('Control+0');
      await settle();
    });

    await part('drawing and the pointer', async () => {
      await page.evaluate(() => window.__maginetic.setTool('pencil'));
      const p = await screen(20.5, 10.5);
      await page.mouse.move(p.x - 4, p.y);
      await page.mouse.move(p.x, p.y);
      const pos = await until(page, async () => {
        const t = (await page.locator('.statusbar .pos').textContent()) ?? '';
        return /X 20\s+Y 10/.test(t) ? t : null;
      });
      check(!!pos, `the status bar shows the document pixel under the pointer (${pos ?? await page.locator('.statusbar .pos').textContent()})`);
      await page.mouse.down();
      await page.mouse.up();
      const px = await until(page, async () => {
        const l = await layerPixels(page);
        return l.length ? l : null;
      });
      const where = (px ?? []).map(([x, y]) => `${x},${y}`).join(' ');
      check(where === '20,10', `a click with the pencil paints the pixel under the pointer (${where || 'none'})`);
      const brush = await page.evaluate(() => {
        const c = document.querySelector('.view-over');
        return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
      });
      check(brush, 'the brush outline shows on the stretched canvas');
    });

    await part('rulers and guides', async () => {
      await page.keyboard.press('Control+r');
      await until(page, async () => (await page.locator('.ruler-left').isVisible()) && (await page.locator('.ruler-top').isVisible()));
      await settle();
      const left = await page.locator('.ruler-left').boundingBox();
      const top = await page.locator('.ruler-top').boundingBox();
      const a = await screen(12.3, 16);
      await page.mouse.move(left.x + left.width / 2, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x, a.y, { steps: 12 });
      await page.mouse.up();
      const b = await screen(16, 6.3);
      await page.mouse.move(b.x, top.y + top.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 12 });
      await page.mouse.up();
      const g = await until(page, async () => {
        const s = await page.evaluate(() => window.__maginetic.doc.guides.map((g) => `${g.dir}${g.pos}`).join(' '));
        return s === 'v12 h6' ? s : null;
      });
      check(g === 'v12 h6', `guides dragged from the rulers land on the document pixels under the pointer (${g ?? await page.evaluate(() => window.__maginetic.doc.guides.map((g) => `${g.dir}${g.pos}`).join(' '))})`);
      // the ruler along the top counts document pixels: a stretched pixel spaces its ticks out twice as far
      const sx = await page.evaluate(() => {
        const v = window.__maginetic.view;
        return [v.zx, v.zy];
      });
      check(sx[0] === 2 * sx[1], `the rulers' scales follow the ratio, twice as many screen pixels a document pixel across (${sx.join(' x ')})`);
      await page.keyboard.press('Control+r');
    });

    await part('a .mgn round trip', async () => {
      const file = path.join(profile, 'wide.mgn');
      await saveAs(file);
      await closeDoc();
      await openFile(file);
      check((await ratioIs('2:1')) === '2:1', 'the .mgn keeps the pixel ratio');
      const [x, y] = await shapeIs(2, 1);
      check(x === 2 * y, `and opens with its pixels stretched (${x} x ${y})`);
      check((await layerPixels(page)).length === 1, 'and its pixel');
    });

    await part('an Aseprite round trip', async () => {
      const file = path.join(profile, 'wide.aseprite');
      const bytes = await saveAs(file);
      check(bytes?.readUInt16LE(4) === 0xa5e0 && bytes[34] === 2 && bytes[35] === 1, `Save As writes an Aseprite file whose header has pixel width 2 and height 1 (${bytes ? `${bytes[34]}, ${bytes[35]}` : 'no file'})`);
      await closeDoc();
      await openFile(file);
      check((await ratioIs('2:1')) === '2:1', 'and opening it gives the pixel ratio back');
      const warned = await page.locator('.toast', { hasText: 'Non-square' }).count();
      check(warned === 0, 'with no warning about non-square pixels');
    });

    await part('exports', async () => {
      // Export As keeps document pixels unless Apply pixel ratio is ticked
      const plain = path.join(profile, 'plain.png');
      await answerSave(app, plain);
      await page.keyboard.press('Control+Alt+Shift+w');
      await page.waitForSelector('.dialog');
      const box = page.locator('.dialog label.check', { hasText: 'Apply pixel ratio (2:1)' });
      check((await box.count()) === 1, 'Export As offers Apply pixel ratio (2:1)');
      await dialogButton('Export…').click();
      check(pngSize(await waitForFile(page, plain)) === '32 x 32', `and keeps the document's pixels without it (${pngSize(await waitForFile(page, plain))})`);
      await page.waitForSelector('.dialog', { state: 'detached' });
      const wide = path.join(profile, 'wide.png');
      await answerSave(app, wide);
      await page.keyboard.press('Control+Alt+Shift+w');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog label.check', { hasText: 'Apply pixel ratio (2:1)' }).click();
      check(/64 × 32/.test(await page.locator('.dialog').textContent()), 'with it the size shown doubles across');
      await dialogButton('Export…').click();
      const png = await waitForFile(page, wide);
      check(pngSize(png) === '64 x 32', `and the PNG is stretched to 64 x 32 (${pngSize(png)})`);
      await page.waitForSelector('.dialog', { state: 'detached' });
      // the stretched PNG has the painted pixel twice, side by side
      await openFile(wide);
      const opened = (await layerPixels(page)).map(([x, y]) => `${x},${y}`).join(' ');
      check(opened === '40,10 41,10', `each pixel becomes two, as hard pixels (${opened})`);
      await page.keyboard.press('Control+w');
      await until(page, async () => (await docInfo(page))?.name === 'wide.aseprite');

      const gifFile = path.join(profile, 'wide.gif');
      await answerSave(app, gifFile);
      await page.keyboard.press('Control+Alt+g');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog label.check', { hasText: 'Apply pixel ratio (2:1)' }).click();
      await dialogButton('Export…').click();
      const gif = await waitForFile(page, gifFile);
      const gs = gif ? `${gif.readUInt16LE(6)} x ${gif.readUInt16LE(8)}` : 'no file';
      check(gs === '64 x 32', `Export Animation stretches the GIF too, when asked (${gs})`);
      await page.waitForSelector('.dialog', { state: 'detached' });

      const sheetFile = path.join(profile, 'wide-sheet.png');
      await answerSave(app, sheetFile);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await page.locator('.dialog label.check', { hasText: 'Apply pixel ratio (2:1)' }).click();
      await dialogButton('Export…').click();
      const sheet = await waitForFile(page, sheetFile);
      let data = null;
      try {
        data = JSON.parse((await waitForFile(page, path.join(profile, 'wide-sheet.json')))?.toString() ?? 'null');
      } catch { /* checked below */ }
      const f0 = data ? Object.values(data.frames ?? {})[0] : null;
      check(pngSize(sheet) === '64 x 32' && f0?.frame?.w === 64 && f0?.sourceSize?.w === 64 && f0?.frame?.h === 32, `Export Sprite Sheet stretches the frames and its JSON gives their stretched size, when asked (${pngSize(sheet)}, frame ${f0?.frame?.w} x ${f0?.frame?.h})`);
      await page.waitForSelector('.dialog', { state: 'detached' });
    });

    await part('double-high and square pixels', async () => {
      await menu('Image', 'Pixel Aspect Ratio', 'Double-high Pixels (1:2)');
      check((await ratioIs('1:2')) === '1:2', 'Double-high Pixels (1:2) sets the ratio');
      const [x, y] = await shapeIs(1, 2);
      check(y === 2 * x, `each pixel shows twice as high as it is wide (${x} x ${y})`);
      const p = await screen(20.5, 10.5);
      await page.mouse.move(p.x, p.y);
      const pos = await until(page, async () => {
        const t = (await page.locator('.statusbar .pos').textContent()) ?? '';
        return /X 20\s+Y 10/.test(t) ? t : null;
      });
      check(!!pos, 'the pointer still finds the right document pixel');
      await menu('Image', 'Pixel Aspect Ratio', 'Square Pixels (1:1)');
      check((await ratioIs('1:1')) === '1:1', 'Square Pixels (1:1) puts them back');
      const [sx, sy] = await shapeIs(1, 1);
      check(sx === sy, `square on screen (${sx} x ${sy})`);
      const file = path.join(profile, 'square.mgn');
      const bytes = await saveAs(file);
      const json = bytes && zipEntry(bytes, 'document.json');
      const meta = json ? JSON.parse(json.toString()) : null;
      check(!!meta && !('pixelRatio' in meta), `a .mgn with square pixels leaves pixelRatio out (${meta ? Object.keys(meta).length : 'no'} keys)`);
    });
  } catch (err) {
    check(false, `pixel aspect ratio stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

async function effects() {
  console.log('\neffects');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  /** An item of the open menus, by its whole label. */
  const menuItem = (name) => page.locator('.menu .menu-item', { has: page.locator('.mi-label', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
  /** Clicks a menu of the menu bar, then each item in turn (a submenu opens on its click). */
  const menu = async (top, ...names) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    for (const name of names) await menuItem(name).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const steps = () => page.evaluate(() => window.__maginetic.doc.history.index);
  const setTool = (id) => page.evaluate((id) => window.__maginetic.setTool(id), id);
  const activeName = () => page.evaluate(() => window.__maginetic.doc.active?.name ?? null);
  const idOf = (name) => page.evaluate((n) => window.__maginetic.doc.layers.find((l) => l.name === n)?.id ?? 'none', name);
  const row = async (name) => page.locator(`.layers-panel .layer-row[data-id="${await idOf(name)}"]`);
  const pick = async (name) => {
    await (await row(name)).locator('.lr-name').click();
    await until(page, async () => (await activeName()) === name);
  };
  /** A layer's effects as saved (null: none). */
  const fxOf = (name) => page.evaluate((n) => JSON.stringify(window.__maginetic.doc.layers.find((l) => l.name === n)?.effects ?? null), name);
  /** The picture's colour at (x, y) on the current frame, as exports make it. */
  const pixelAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const d = window.__maginetic.doc;
      return Array.from(d.renderFrame(d.frameIndex).getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3));
    }, [x, y]);
  /** The canvas view's colour at (x, y): the document's own compositor, which redraws only what changed. */
  const viewAt = (x, y) =>
    page.evaluate(([x, y]) => {
      const d = window.__maginetic.doc;
      d.compositor.render();
      return Array.from(d.compositor.canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3));
    }, [x, y]);
  const near = (a, b, t = 3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= t);
  const shows = async (x, y, want) => !!(await until(page, async () => near(await pixelAt(x, y), want)));
  /** A file's picture at (x, y), decoded by the app's browser (a GIF's first frame). */
  const fileAt = (bytes, x, y) =>
    page.evaluate(async ([b64, x, y]) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const img = await createImageBitmap(new Blob([bin]));
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 4));
    }, [bytes.toString('base64'), x, y]);
  const fill = (name, color, x, y, w, h) =>
    page.evaluate(([name, color, x, y, w, h]) => {
      const d = window.__maginetic.doc;
      const l = d.layers.find((q) => q.name === name);
      l.ctx.fillStyle = color;
      l.ctx.fillRect(x - l.x, y - l.y, w, h);
      l.touch();
      d.structureChanged();
    }, [name, color, x, y, w, h]);
  const saveAs = async (file) => {
    await answerSave(app, file);
    await page.keyboard.press('Control+Shift+s');
    const bytes = await waitForFile(page, file);
    await page.waitForFunction(() => window.__maginetic.doc?.dirty === false);
    return bytes;
  };
  const closeDoc = async () => {
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
  };
  const openFile = async (file) => {
    await answerOpen(app, file);
    await page.keyboard.press('Control+o');
    await until(page, async () => (await docInfo(page))?.name === path.basename(file));
  };
  /** Opens the Layer Effects dialog from the Layer menu. */
  const openFx = async () => {
    await menu('Layer', 'Layer Effects…');
    await page.waitForSelector('.fx-dialog');
  };
  /** Ticks or unticks an effect's box in the dialog. */
  const tick = (label) => page.locator('.fx-dialog .fx-head .check', { hasText: label }).click();
  const toasted = async (text) => !!(await until(page, async () => (await page.locator('.toast', { hasText: text }).count()) > 0, 3000));
  const BACK = [64, 128, 192];
  const RED = [200, 60, 60];
  const BLACK = [0, 0, 0];
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });
    await page.locator('.welcome .btn.preset').first().click();
    await until(page, () => docInfo(page));
    await page.keyboard.press('Control+Shift+n');
    await until(page, async () => (await docInfo(page))?.layers.length === 2);
    await page.evaluate(() => {
      const d = window.__maginetic.doc;
      ['Back', 'Art'].forEach((n, i) => (d.layers[i].name = n));
    });
    await fill('Back', '#4080c0', 0, 0, 32, 32);
    await fill('Art', '#c83c3c', 10, 10, 8, 8);
    check(near(await pixelAt(12, 12), RED) && near(await pixelAt(9, 12), BACK), 'set up: a red square over a blue layer');

    await part('the Layer Effects dialog', async () => {
      await pick('Art');
      const n = await steps();
      await openFx();
      await tick('Outline');
      const live = await shows(9, 12, BLACK);
      check(live && (await steps()) === n, 'ticking Outline shows a black outline on the canvas at once, before OK, with no undo step yet');
      await dialogButton('OK').click();
      await page.waitForSelector('.fx-dialog', { state: 'detached' });
      const badge = await until(page, async () => (await (await row('Art')).locator('.lr-fx').count()) === 1);
      check((await steps()) === n + 1 && badge && (await shows(9, 12, BLACK)) && near(await pixelAt(8, 12), BACK), 'OK makes one undo step, the row gets an fx badge, and the outline is 1 px wide');
      check(near(await pixelAt(9, 9), BLACK), 'square corners fill the diagonal');
      await page.keyboard.press('Control+z');
      const undone = await shows(9, 12, BACK);
      const noBadge = await until(page, async () => (await (await row('Art')).locator('.lr-fx').count()) === 0);
      await page.keyboard.press('Control+Shift+z');
      check(undone && noBadge && (await shows(9, 12, BLACK)), 'Ctrl+Z takes the outline and badge away, Ctrl+Shift+Z puts them back');
    });

    await part('Cancel puts back what was there', async () => {
      const n = await steps();
      await (await row('Art')).locator('.lr-fx').click();
      await page.waitForSelector('.fx-dialog');
      await tick('Drop Shadow');
      // 75% black over the blue, 2 px down and right, past the outline
      const shadow = await shows(19, 19, BACK.map((v) => Math.round(v * 0.25)));
      await dialogButton('Cancel').click();
      await page.waitForSelector('.fx-dialog', { state: 'detached' });
      check(shadow && (await shows(19, 19, BACK)) && (await steps()) === n && (await shows(9, 12, BLACK)), 'the fx badge opens the dialog; a drop shadow shows live, and Cancel takes it away without an undo step');
    });

    await part('painting keeps the effects up to date', async () => {
      await setTool('pencil');
      await page.evaluate(() => window.__maginetic.setFg({ r: 200, g: 60, b: 60 }));
      const n = await steps();
      await strokeDoc(page, 24, 4, 28, 4);
      await until(page, async () => (await steps()) > n);
      const ok = await until(page, async () => near(await viewAt(26, 3), BLACK) && near(await viewAt(26, 5), BLACK) && near(await viewAt(26, 4), RED));
      check(!!ok, `a pencil stroke gets its outline on the canvas as it lands (${await viewAt(26, 3)})`);
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => near(await viewAt(26, 3), BACK))), 'and loses it on undo');
    });

    await part('exports include the effects', async () => {
      const png = path.join(profile, 'fx.png');
      await answerSave(app, png);
      await page.keyboard.press('Control+Alt+Shift+w');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      const p = await waitForFile(page, png);
      await page.waitForSelector('.dialog', { state: 'detached' });
      const a = p ? await fileAt(p, 9, 12) : [];
      check(near(a.slice(0, 3), BLACK) && a[3] === 255, `the PNG has the outline (${a})`);
      const sheet = path.join(profile, 'fx-sheet.png');
      await answerSave(app, sheet);
      await page.keyboard.press('Control+Alt+e');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      const s = await waitForFile(page, sheet);
      await page.waitForSelector('.dialog', { state: 'detached' });
      const b = s ? await fileAt(s, 9, 12) : [];
      check(near(b.slice(0, 3), BLACK), `the sprite sheet has the outline (${b})`);
      const gif = path.join(profile, 'fx.gif');
      await answerSave(app, gif);
      await page.keyboard.press('Control+Alt+g');
      await page.waitForSelector('.dialog');
      await dialogButton('Export…').click();
      const g = await waitForFile(page, gif);
      await page.waitForSelector('.dialog', { state: 'detached' });
      const c = g ? await fileAt(g, 9, 12) : [];
      check(near(c.slice(0, 3), BLACK, 8), `the GIF has the outline (${c})`);
    });

    await part('a .mgn round trip', async () => {
      const before = await fxOf('Art');
      const file = path.join(profile, 'fx.mgn');
      await saveAs(file);
      await closeDoc();
      await openFile(file);
      check((await fxOf('Art')) === before && (await shows(9, 12, BLACK)), `the .mgn keeps the layer's effects (${await fxOf('Art')})`);
    });

    await part('an Aseprite file gets the effects in its pixels', async () => {
      const pic = await pixelAt(9, 12);
      const file = path.join(profile, 'fx.aseprite');
      const bytes = await saveAs(file);
      const said = await toasted('Layer effects were drawn into the pixels');
      check(bytes?.readUInt16LE(4) === 0xa5e0 && said, 'Save As writes an Aseprite file, saying the effects went into the pixels');
      await closeDoc();
      await openFile(file);
      check((await fxOf('Art')) === 'null' && near(await pixelAt(9, 12), pic), 'opened again, the outline is in the pixels');
      await closeDoc();
      await openFile(path.join(profile, 'fx.mgn'));
    });

    await part('a PSD round trip', async () => {
      // a drop shadow up and to the right, through Photoshop's angle and distance, and a Multiply color overlay
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const l = d.layers.find((q) => q.name === 'Art');
        l.effects = { ...l.effects, shadow: { ...l.effects.shadow, on: true, x: 3, y: -2 }, overlay: { ...l.effects.overlay, on: true, blend: 'multiply', opacity: 0.5 } };
        d.structureChanged();
      });
      const before = await fxOf('Art');
      const pic = await pixelAt(12, 12);
      const file = path.join(profile, 'fx.psd');
      const bytes = await saveAs(file);
      check(bytes?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
      await closeDoc();
      await openFile(file);
      const after = await fxOf('Art');
      check(after === before && near(await pixelAt(12, 12), pic), `the PSD keeps the outline, drop shadow and color overlay as a layer style (${after})`);
      await closeDoc();
      await openFile(path.join(profile, 'fx.mgn'));
    });

    await part('duplicating and merging', async () => {
      await pick('Art');
      await page.keyboard.press('Control+j');
      await until(page, async () => (await docInfo(page))?.layers.length === 3);
      const copy = (await docInfo(page)).layers[2];
      check((await fxOf(copy)) === (await fxOf('Art')), `the duplicate "${copy}" has the effects too`);
      const before = await pixelAt(9, 12);
      await page.keyboard.press('Control+e');
      await until(page, async () => (await docInfo(page))?.layers.length === 2);
      const baked = await page.evaluate(() => {
        const l = window.__maginetic.doc.layers.find((q) => q.name === 'Art');
        const px = l.ctx.getImageData(9 - l.x, 12 - l.y, 1, 1).data;
        return Array.from(px);
      });
      check((await fxOf('Art')) === 'null' && near(baked, [0, 0, 0, 255]) && near(await pixelAt(9, 12), before), `Merge Down bakes the outline into the pixels and the picture stays the same (${baked})`);
      await page.keyboard.press('Control+z');
      check(!!(await until(page, async () => (await docInfo(page))?.layers.length === 3)) && (await fxOf('Art')) !== 'null', 'and Ctrl+Z puts the layers and their effects back');
    });

    await part('effects on a group', async () => {
      await pick('Back');
      await page.evaluate(() => {
        const d = window.__maginetic.doc;
        d.layers = d.layers.filter((l) => l.name === 'Back' || l.name === 'Art');
        d.layers.find((l) => l.name === 'Art').effects = null;
        d.structureChanged();
      });
      await pick('Art');
      await page.keyboard.press('Control+g');
      await until(page, async () => (await activeName()) === 'Group 1');
      await openFx();
      await tick('Glow');
      await dialogButton('OK').click();
      await page.waitForSelector('.fx-dialog', { state: 'detached' });
      const fx = JSON.parse(await fxOf('Group 1'));
      const glow = await pixelAt(9, 12);
      check(fx?.glow?.on && !near(glow, BACK) && near(await pixelAt(2, 2), BACK), `a Pass Through group gets a glow around its layers (${glow})`);
    });

    await part('Grayscale keeps effects gray and hard', async () => {
      await menu('Image', 'Mode', 'Grayscale');
      await until(page, async () => (await page.evaluate(() => window.__maginetic.doc.colorMode)) === 'grayscale');
      const grey = (c) => c[0] === c[1] && c[1] === c[2];
      const ring = [];
      for (let x = 2; x < 10; x++) ring.push(await pixelAt(x, 12));
      const back = await pixelAt(1, 1);
      // the glow draws solid or not at all: each pixel is the background's gray or the glow's
      const kinds = new Set(ring.filter((c) => !near(c, back, 0) && !near(c, ring[ring.length - 1], 0)).map(String));
      check(ring.every(grey) && kinds.size <= 1, `the glow is gray and has no in-between steps (${ring.map((c) => c[0]).join(' ')})`);
    });
  } catch (err) {
    check(false, `effects stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 25. 0.8.0 lessons ----------

async function lessons08() {
  console.log('\nlessons08');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const menu = async (top, name) => {
    await page.locator('.menu-btn', { hasText: top }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  /** The document: its layers bottom first as "name", with "[group]", "^" when clipped and ":mode" for a blend mode other than Normal. */
  const doc = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      if (!d) return null;
      return {
        name: d.name,
        w: d.width,
        h: d.height,
        docs: window.__maginetic.docs.length,
        layers: d.layers.map((l) => `${l.name}${l.kind === 'group' ? ' [group]' : ''}${l.clip ? '^' : ''}${l.blend && l.blend !== 'normal' ? `:${l.blend}` : ''}`),
        active: d.active?.name ?? null,
      };
    });
  const stepTitle = () => page.locator('.learn .learn-stitle').textContent();
  /** Every picture of the step on screen has pixels. */
  const drawn = () =>
    page.evaluate(() => {
      const cs = [...document.querySelectorAll('.learn canvas.learn-px')];
      return (
        cs.length > 0 &&
        cs.every((c) => {
          if (!c.width || !c.height) return false;
          const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < g.length; i += 4) if (g[i]) return true;
          return false;
        })
      );
    });
  const tryIt = (label) => page.locator('.learn .learn-try .btn', { hasText: label }).first();
  const goTo = async (i) => {
    await page.locator('.learn .learn-dot').nth(i).click();
    return until(page, async () => (await page.locator('.learn .learn-dot').nth(i).evaluate((e) => e.classList.contains('on'))) && (await stepTitle()));
  };
  /** Opens a lesson from the Tutorials menu and goes through every step, checking each draws its pictures. */
  const walk = async (title, want) => {
    if (!(await page.locator('.learn').count())) await page.keyboard.press('Shift+F1');
    await page.waitForSelector('.learn');
    await menu('Tutorials', title);
    const opened = await until(page, async () => (await page.locator('.learn .learn-ltitle').textContent()) === title);
    check(!!opened, `the Tutorials menu opens "${title}"`);
    const n = await page.locator('.learn .learn-dot').count();
    check(n === want.length, `"${title}" has ${want.length} steps (${n})`);
    for (let i = 0; i < n; i++) {
      const t = await goTo(i);
      const pics = await page.locator('.learn canvas.learn-px').count();
      const ok = pics === 0 || !!(await until(page, drawn));
      check(t === want[i] && ok, `step ${i + 1}, "${t}", ${pics ? `draws its ${pics} picture${pics > 1 ? 's' : ''}` : 'has no pictures'}`);
    }
  };
  /** Clicks a Try it button of step i and waits for `done` to say it worked. */
  const tryOn = async (i, label, done) => {
    await goTo(i);
    await tryIt(label).click();
    return until(page, done);
  };
  const activate = async (name) => {
    const id = await page.evaluate((n) => window.__maginetic.doc.layers.find((l) => l.name === n)?.id ?? 'none', name);
    await page.locator(`.layers-panel .layer-row[data-id="${id}"]`).click();
    await until(page, async () => (await doc())?.active === name);
  };

  try {
    await part('the clipping masks and groups lesson', async () => {
      await page.locator('.welcome .preset', { hasText: 'Tutorials' }).waitFor();
      await walk('Shading with clipping masks and groups', [
        'One layer per job',
        'Clip the shading to the base',
        'Shadows on Multiply',
        'Highlights and a rim light',
        'Group the layers',
        'Pass Through or Normal',
        'Merge the group when it is done',
      ]);
    });

    await part('its Try it buttons', async () => {
      const before = (await doc())?.docs ?? 0;
      const d = await tryOn(1, 'Open it unclipped', async () => {
        const x = await doc();
        return x && x.docs > before && x;
      });
      check(d?.w === 32 && d.h === 32 && d.layers.join(', ') === 'Base, Shadow:multiply, Highlight, Rim light', `Try it opens the toadstool unclipped, its Shadow on Multiply (${d?.layers.join(', ')})`);
      for (const name of ['Shadow', 'Highlight', 'Rim light']) {
        await activate(name);
        await tryIt('Create Clipping Mask').click();
        await until(page, async () => (await doc())?.layers.includes(`${name}^${name === 'Shadow' ? ':multiply' : ''}`));
      }
      const clipped = await doc();
      check(clipped?.layers.join(', ') === 'Base, Shadow^:multiply, Highlight^, Rim light^', `Create Clipping Mask clips Shadow, Highlight and Rim light to the base (${clipped?.layers.join(', ')})`);
      // nothing of the shading shows past the base now: the composite is clear wherever Base is
      const spill = await page.evaluate(() => {
        const d = window.__maginetic.doc;
        const base = d.layers.find((l) => l.name === 'Base');
        const b = base.ctx.getImageData(0, 0, d.width, d.height).data;
        let outside = 0;
        for (const l of d.layers) {
          if (l === base) continue;
          const g = l.ctx.getImageData(0, 0, d.width, d.height).data;
          for (let i = 3; i < g.length; i += 4) if (g[i] && !b[i]) outside++;
        }
        return outside;
      });
      check(spill > 0, `the shading painted past the base (${spill} pixels) is still on its layers, only hidden by the clipping masks`);

      await goTo(4);
      await activate('Base');
      await tryIt('Group Layers').click();
      const grouped = await until(page, () =>
        page.evaluate(() => {
          const d = window.__maginetic.doc;
          const base = d.layers.find((l) => l.name === 'Base');
          return base?.parent?.kind === 'group' && d.active === base.parent ? base.parent.name : null;
        }),
      );
      check(!!grouped, `Group Layers puts the Base in a new group (${grouped})`);
      const groups = (x) => x?.layers.filter((l) => l.includes(' [group]')).length ?? 0;
      const g0 = groups(await doc());
      await tryIt('New Group').click();
      const more = await until(page, async () => groups(await doc()) > g0);
      check(!!more, 'New Group adds an empty group');

      const before2 = (await doc())?.docs ?? 0;
      const p = await tryOn(5, 'Open it on the grass', async () => {
        const x = await doc();
        return x && x.docs > before2 && x;
      });
      check(p?.layers.join(', ') === 'Ground, Cast shadow:multiply, Base, Shadow:multiply, Highlight, Rim light', `Try it opens the toadstool on the grass with its cast shadow on Multiply (${p?.layers.join(', ')})`);
      await tryIt('Group Layers').click();
      const pg = await until(page, async () => {
        const x = await doc();
        return groups(x) === 1 && x;
      });
      check(!!pg && (await page.evaluate(() => window.__maginetic.doc.active?.blend)) === 'pass-through', `and Group Layers groups it in Pass Through (${pg?.layers.join(', ')})`);
      const merged = await tryOn(6, 'Merge Group', async () => {
        const x = await doc();
        return x && groups(x) === 0 && x;
      });
      check(!!merged, `Merge Group merges the group into one layer (${merged?.layers.join(', ')})`);
    });

    await part('the autotiles lesson', async () => {
      await walk('Autotiles', ['Tiles that join by themselves', 'Draw the pieces', 'Make the terrain', '47 tiles or 16', 'Paint with the Terrain Brush', 'Into Godot and Tiled']);
    });

    await part('its Try it buttons', async () => {
      const before = (await doc())?.docs ?? 0;
      const d = await tryOn(1, 'Open the pieces', async () => {
        const x = await doc();
        return x && x.docs > before && x;
      });
      check(d?.w === 32 && d.h === 48 && d.layers.join(', ') === 'Pieces', `Try it opens the six pieces, 32 x 48 px (${d?.w} x ${d?.h}, ${d?.layers.join(', ')})`);
      const before2 = d?.docs ?? 0;
      await tryOn(2, 'Open the pieces', async () => ((await doc())?.docs ?? 0) > before2);
      await tryIt('New Terrain from Pieces…').click();
      await page.waitForSelector('.dialog');
      const info = (await page.locator('.dialog .form-hint', { hasText: 'px from the' }).textContent()) ?? '';
      check(info.startsWith('47 tiles of 16 × 16 px from the 32 × 48 px at 0, 0 on "Pieces"'), `New Terrain from Pieces makes 47 tiles from them (${info})`);
      await dialogButton('Create').click();
      await page.waitForSelector('.dialog', { state: 'detached' });
      const t = await until(page, () =>
        page.evaluate(() => {
          const l = window.__maginetic.doc.active;
          const tm = l?.tilemap;
          return tm?.terrain ? { tiles: tm.terrain.tiles.size, kind: tm.terrain.kind, tool: window.__maginetic.tool.id } : null;
        }),
      );
      check(t?.tiles === 47 && t.kind === 'blob' && t.tool === 'terrain', `Create makes the 47-tile terrain and picks the Terrain Brush (${t ? `${t.tiles} tiles, ${t.kind}, ${t.tool}` : 'none'})`);

      await goTo(5);
      for (const [label, word] of [
        ['Export Godot TileSet…', 'Godot'],
        ['Export for Tiled…', 'Tiled'],
      ]) {
        await tryIt(label).click();
        const shown = await until(page, async () => (await page.locator('.dialog', { hasText: word }).count()) > 0);
        check(shown, `${label} opens its dialog`);
        for (let i = 0; i < 4 && (await page.locator('.dialog').count()); i++) await page.keyboard.press('Escape');
        await page.waitForSelector('.dialog', { state: 'detached' });
      }
    });
  } catch (err) {
    check(false, `lessons08 stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

// ---------- 27. batch ----------

/**
 * A small Aseprite file made here: 4 frames of 8 x 6, two layers ("Back" filled on every frame, "Front" one red
 * pixel on frames 0 and 2), and two tags ("idle" frames 0-1, "walk" frames 2-3).
 */
function makeAseprite(w = 8, h = 6) {
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const str = (s) => Buffer.concat([u16(Buffer.byteLength(s)), Buffer.from(s)]);
  const chunk = (type, data) => Buffer.concat([u32(data.length + 6), u16(type), data]);
  const layer = (name) => chunk(0x2004, Buffer.concat([u16(3), u16(0), u16(0), u16(0), u16(0), u16(0), Buffer.from([255, 0, 0, 0]), str(name)]));
  const cel = (index, cw, ch, rgba) => chunk(0x2005, Buffer.concat([u16(index), u16(0), u16(0), Buffer.from([255]), u16(2), u16(0), Buffer.alloc(5), u16(cw), u16(ch), zlib.deflateSync(rgba)]));
  const tag = (from, to, name) => Buffer.concat([u16(from), u16(to), Buffer.from([0]), u16(0), Buffer.alloc(6), Buffer.from([0, 0, 0, 0]), str(name)]);
  const back = (k) => {
    const px = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) px.set([40 * k, 100, 200, 255], i * 4);
    return px;
  };
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const chunks = [];
    if (f === 0) chunks.push(layer('Back'), layer('Front'), chunk(0x2018, Buffer.concat([u16(2), Buffer.alloc(8), tag(0, 1, 'idle'), tag(2, 3, 'walk')])));
    chunks.push(cel(0, w, h, back(f)));
    if (f % 2 === 0) chunks.push(cel(1, 1, 1, Buffer.from([255, 0, 0, 255])));
    const body = Buffer.concat(chunks);
    frames.push(Buffer.concat([u32(body.length + 16), u16(0xf1fa), u16(chunks.length), u16(100), Buffer.alloc(2), u32(chunks.length), body]));
  }
  const all = Buffer.concat(frames);
  const head = Buffer.alloc(128);
  head.writeUInt32LE(128 + all.length, 0);
  head.writeUInt16LE(0xa5e0, 4);
  head.writeUInt16LE(4, 6);
  head.writeUInt16LE(w, 8);
  head.writeUInt16LE(h, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(1, 14);
  head.writeUInt16LE(100, 18);
  head[34] = 1;
  head[35] = 1;
  head.writeUInt16LE(16, 40);
  head.writeUInt16LE(16, 42);
  return Buffer.concat([head, all]);
}

async function batchExport() {
  console.log('\nbatch');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-batch-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  /** Runs the built app in batch mode in the work folder: its exit code, what it printed, and the files it says it wrote. */
  const run = (args, env = {}) => {
    const r = spawnSync(electronPath, [root, '--batch', ...args], { cwd: work, encoding: 'utf8', timeout: 120000, env: { ...process.env, MAGINETIC_USER_DATA: '', ...env } });
    const out = r.stdout ?? '';
    const wrote = out.split(/\r?\n/).filter((l) => l.startsWith('Wrote ')).map((l) => path.relative(work, l.slice(6)).replace(/\\/g, '/'));
    return { code: r.status, out, err: r.stderr ?? '', wrote };
  };
  const files = (dir) => (fs.existsSync(path.join(work, dir)) ? fs.readdirSync(path.join(work, dir)).sort() : []);
  const pngSize = (file) => {
    const b = fs.existsSync(path.join(work, file)) ? fs.readFileSync(path.join(work, file)) : null;
    return b && b.subarray(1, 4).toString() === 'PNG' ? `${b.readUInt32BE(16)} x ${b.readUInt32BE(20)}` : 'no PNG';
  };
  let app = null;
  try {
    fs.writeFileSync(path.join(work, 'hero.aseprite'), makeAseprite());

    let r = run(['hero.aseprite', '--list-tags', '--list-layers']);
    const lines = r.out.split(/\r?\n/).filter(Boolean);
    check(r.code === 0 && same(lines, ['idle', 'walk', 'Front', 'Back']), `--list-tags and --list-layers print the tags and the layers, top first (${r.code}: ${lines.join(', ')})`);

    r = run(['hero.aseprite', '--save-as', 'hero.mgn']);
    check(r.code === 0 && same(r.wrote, ['hero.mgn']) && fs.statSync(path.join(work, 'hero.mgn')).size > 0, `--save-as hero.mgn saves a Maginetic document (${r.code}: ${r.wrote.join(', ')})`);

    r = run(['hero.mgn', '--sheet', 'out/sheet.png', '--data', 'out/sheet.json', '--scale', '2']);
    const json = fs.existsSync(path.join(work, 'out/sheet.json')) ? JSON.parse(fs.readFileSync(path.join(work, 'out/sheet.json'), 'utf8')) : null;
    const tags = json?.meta?.frameTags?.map((t) => `${t.name} ${t.from}-${t.to}`) ?? [];
    check(r.code === 0 && same(r.wrote, ['out/sheet.png', 'out/sheet.json']) && pngSize('out/sheet.png') === '64 x 12', `--sheet and --data on the .mgn write a sheet of 4 frames at 2x (${r.code}: ${pngSize('out/sheet.png')}; ${r.wrote.join(', ')})`);
    check(Object.keys(json?.frames ?? {}).length === 4 && same(tags, ['idle 0-1', 'walk 2-3']) && json?.meta?.image === 'sheet.png' && json?.meta?.size?.w === 64, `the JSON lists the 4 frames and both tags (${tags.join(', ')})`);

    r = run(['hero.aseprite', '--sheet', 'rows.png', '--sheet-type', 'rows']);
    check(r.code === 0 && pngSize('rows.png') === '16 x 12', `--sheet-type rows lays the frames out in a grid (${pngSize('rows.png')})`);
    r = run(['hero.aseprite', '--sheet', 'cols.png', '--data', 'cols.json', '--sheet-type', 'columns']);
    const cols = fs.existsSync(path.join(work, 'cols.json')) ? JSON.parse(fs.readFileSync(path.join(work, 'cols.json'), 'utf8')) : null;
    const second = cols?.frames?.['1']?.frame;
    check(r.code === 0 && pngSize('cols.png') === '16 x 12' && second?.x === 0 && second?.y === 6, `--sheet-type columns goes down each column first (frame 1 at ${second?.x}, ${second?.y})`);

    r = run(['hero.mgn', '--save-as', 'split/{tag}_{frame}.png']);
    check(r.code === 0 && same(files('split'), ['idle_0.png', 'idle_1.png', 'walk_0.png', 'walk_1.png']) && r.wrote.length === 4, `--save-as {tag}_{frame}.png writes a PNG per frame of each tag, a line each (${files('split').join(', ')})`);

    r = run(['hero.aseprite', '--save-as', 'layers/{layer}.png', '--tag', 'walk']);
    check(r.code === 0 && same(files('layers'), ['Back_0.png', 'Back_1.png', 'Front_0.png', 'Front_1.png']), `{layer} with --tag walk writes each layer's frames of the tag (${files('layers').join(', ')})`);

    r = run(['hero.aseprite', '--save-as', 'anim/{tag}.gif']);
    const gif = (f) => fs.existsSync(path.join(work, 'anim', f)) && fs.readFileSync(path.join(work, 'anim', f)).subarray(0, 6).toString() === 'GIF89a';
    check(r.code === 0 && same(files('anim'), ['idle.gif', 'walk.gif']) && gif('idle.gif') && gif('walk.gif'), `--save-as {tag}.gif writes an animated GIF per tag (${files('anim').join(', ')})`);

    r = run(['hero.aseprite', '--save-as', 'svg/{tag}_{frame}.svg', '--tag', 'idle', '--layer', 'Front', '--scale', '3', '--ignore-empty']);
    const svg = fs.existsSync(path.join(work, 'svg/idle_0.svg')) ? fs.readFileSync(path.join(work, 'svg/idle_0.svg'), 'utf8') : '';
    check(r.code === 0 && same(files('svg'), ['idle_0.svg']), `--layer Front with --ignore-empty leaves its empty frame out (${files('svg').join(', ')})`);
    check(svg.includes('width="24" height="18" viewBox="0 0 8 6"') && svg.includes('shape-rendering="crispEdges"') && svg.includes('<rect x="0" y="0" width="1" height="1" fill="#ff0000"/>') && (svg.match(/<rect /g) ?? []).length === 1, 'the SVG is the one red pixel at 3x, crisp');

    r = run(['hero.aseprite', '--split-layers', '--sheet', 'parts/body.png']);
    check(r.code === 0 && same(files('parts'), ['body_Back.png', 'body_Front.png']), `--split-layers writes a sheet per layer (${files('parts').join(', ')})`);

    r = run(['missing.aseprite', '--save-as', 'x.png']);
    check(r.code === 1 && /Can't find the file .*missing\.aseprite/.test(r.err), `a missing file fails with exit code 1 and says so (${r.code}: ${r.err.trim().split(/\r?\n/).pop()})`);
    r = run(['hero.aseprite', '--bogus']);
    check(r.code === 2 && r.err.includes('Unknown option --bogus.'), `an unknown option fails with exit code 2 (${r.code})`);
    r = run(['hero.aseprite', '--save-as', 'x.jpg']);
    check(r.code === 2 && r.err.includes("can't write"), `a format it can't write fails (${r.code})`);
    r = run(['hero.aseprite', '--layer', 'Nope', '--save-as', 'x.png']);
    check(r.code === 1 && r.err.includes('no layer called "Nope"') && !fs.existsSync(path.join(work, 'x.png')), `an unknown layer fails, naming the layers (${r.code})`);
    r = run(['--help']);
    check(r.code === 0 && r.out.includes('Usage: Maginetic --batch <file>'), '--help prints the usage');

    // a window that is open (same profile, so it holds the single-instance lock) is left alone
    ({ app } = await launch(profile));
    const page = app.windows()[0];
    await page.waitForSelector('.welcome', { timeout: 20000 });
    r = run(['hero.aseprite', '--save-as', 'open/hero.png', '--tag', 'idle', '--layer', 'Back'], { MAGINETIC_USER_DATA: profile });
    await page.waitForTimeout(1500);
    const docs = await page.evaluate(() => window.__maginetic.docs.length);
    check(r.code === 0 && same(files('open'), ['hero_0.png', 'hero_1.png']) && docs === 0 && !app.process().exitCode, `with the app open, a batch run still runs and the open window isn't sent the file (${r.code}; ${files('open').join(', ')}; ${docs} documents open)`);

    // File › Export › Export as SVG… in the window, one group per layer
    await page.locator('.welcome .btn.preset').first().click();
    await page.waitForSelector('.viewport');
    await drawLine(page, 30, 10);
    const svgFile = path.join(work, 'dialog.svg');
    await answerSave(app, svgFile);
    await page.keyboard.press('Control+Shift+p');
    await page.locator('.cmdp-input').fill('Export as SVG');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dialog');
    await page.locator('.dialog').getByText('One group per layer', { exact: true }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Export…', exact: true }).click();
    const text = (await waitForFile(page, svgFile))?.toString('utf8') ?? '';
    const shown = await page.evaluate(() => {
      const d = window.__maginetic.doc;
      return { w: d.width, h: d.height, layers: d.layers.filter((l) => l.visible && !l.reference).map((l) => l.name) };
    });
    const groupCount = (text.match(/<g id="/g) ?? []).length;
    check(text.includes(`viewBox="0 0 ${shown.w} ${shown.h}"`) && groupCount === shown.layers.length && /<rect /.test(text), `File › Export › Export as SVG… writes a group per layer (${groupCount} for ${shown.layers.join(', ')})`);
  } catch (err) {
    check(false, `batch stopped: ${err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
    removeDir(work);
  }
}

async function userData() {
  console.log('\nuser data and cel z-index');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
  const { app, page } = await launch(profile);
  const part = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      check(false, `${what} stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
    }
    for (let i = 0; i < 4 && (await page.locator('.dialog, .menu, .cmdp-layer').count()); i++) await page.keyboard.press('Escape');
  };
  const show = (v) => JSON.stringify(v);
  const dialogButton = (name) => page.locator('.dialog').getByRole('button', { name, exact: true });
  const chip = (i) => page.locator(`.timeline .tl-cel[data-i="${i}"]`);
  /** The first layer's User Data, and its cels' z-indexes and User Data frame by frame. */
  const state = () =>
    page.evaluate(() => {
      const d = window.__maginetic.doc;
      const l = d.layers[0];
      return { data: l.data, z: d.frames.map((_, i) => d.celZAt(l, i)), cel: d.frames.map((_, i) => d.celDataAt(l, i) ?? null) };
    });
  try {
    await page.waitForSelector('.welcome', { timeout: 20000 });

    await part('Layer Properties', async () => {
      await page.locator('.welcome .btn.preset').first().click();
      await page.waitForSelector('.timeline:not(.hidden)');
      const t = await page.locator('.timeline').boundingBox();
      await page.mouse.move(t.x + t.width - 8, t.y + 8);
      await page.keyboard.press('Alt+Shift+n');
      await until(page, () => page.evaluate(() => window.__maginetic.doc.frames.length === 2));
      const id = await page.evaluate(() => window.__maginetic.doc.layers[0].id);
      await page.locator(`.layer-row[data-id="${id}"]`).click({ button: 'right' });
      await page.locator('.menu .menu-item', { hasText: 'Properties…' }).first().click();
      await page.locator('.dialog textarea.userdata-text').fill('hero\nfeet at the bottom');
      await page.locator('.dialog .userdata-pick button', { hasText: 'Color' }).click();
      await dialogButton('OK').click();
      let s = await until(page, async () => ((await state()).data ? state() : null));
      check(s?.data?.text === 'hero\nfeet at the bottom' && /^#[0-9a-f]{6}$/.test(s?.data?.color ?? ''), `Layer Properties keeps the text and color (${show(s?.data)})`);
      await page.keyboard.press('Control+z');
      s = await until(page, async () => ((await state()).data === null ? state() : null));
      check(s?.data === null, 'one undo takes it away');
      await page.keyboard.press('Control+Shift+z');
      s = await until(page, async () => ((await state()).data ? state() : null));
      check(s?.data?.text === 'hero\nfeet at the bottom', 'and redo brings it back');
    });

    await part('Cel Properties', async () => {
      await chip(1).dblclick();
      await page.locator('.dialog input.cel-z').fill('2');
      await page.locator('.dialog textarea.userdata-text').fill('hit frame');
      await dialogButton('OK').click();
      const s = await until(page, async () => ((await state()).z[1] === 2 ? state() : null));
      check(show(s?.z) === '[0,2]' && s?.cel[1]?.text === 'hit frame' && s?.cel[0] === null, `the cel on frame 2 gets its z-index and User Data (${show(s)})`);
      const badge = await until(page, async () => (await chip(1).locator('.tl-cel-z').count()) && chip(1).locator('.tl-cel-z').textContent());
      check(badge === '↑2', `its chip shows the badge (${badge})`);
    });

    await part('.mgn round trip', async () => {
      const file = path.join(profile, 'userdata.mgn');
      await answerSave(app, file);
      await page.keyboard.press('Control+s');
      await until(page, () => fs.existsSync(file) && page.evaluate(() => window.__maginetic.doc?.dirty === false), 15000);
      const saved = await state();
      await page.keyboard.press('Control+w');
      await page.waitForFunction(() => window.__maginetic.docs.length === 0);
      await answerOpen(app, file);
      await page.keyboard.press('Control+o');
      await page.waitForFunction(() => window.__maginetic.doc?.name === 'userdata.mgn');
      const back = await state();
      check(show(back) === show(saved), `the .mgn reopens with the User Data and z-index (${show(back)})`);
    });
  } catch (err) {
    check(false, `user data stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    removeDir(profile);
  }
}

if (!only || only === 'core') await coreFlow();
if (!only || only === 'recovery') await crashRecovery();
if (!only || only === 'animation') await animation();
if (!only || only === 'gameart') await gameArt();
if (!only || only === 'sprites') await spriteTools();
if (!only || only === 'tutorials') await tutorials();
if (!only || only === 'drawing') await drawing();
if (!only || only === 'cels') await celsText();
if (!only || only === 'files') await filesWorkflow();
if (!only || only === 'tilemaps') await tilemaps();
if (!only || only === 'ramps') await rampTools();
if (!only || only === 'shading') await shading();
if (!only || only === 'brushes') await brushes();
if (!only || only === 'light') await lightPreview();
if (!only || only === 'wheel') await colorWheel();
if (!only || only === 'keys') await keymap();
if (!only || only === 'autotile') await autotile();
if (!only || only === 'palette') await palette();
if (!only || only === 'guides') await guides();
if (!only || only === 'groups') await groups();
if (!only || only === 'exports') await exportsFlow();
if (!only || only === 'linked') await linkedCels();
if (!only || only === 'ratio') await pixelRatio();
if (!only || only === 'effects') await effects();
if (!only || only === 'lessons08') await lessons08();
if (!only || only === 'batch') await batchExport();
if (!only || only === 'userdata') await userData();

for (const e of errors) check(false, e);
console.log(failures ? `\n${failures} problem(s)` : '\nall good');
process.exit(failures ? 1 : 0);
