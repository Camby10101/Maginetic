// End-to-end smoke test for the built Electron app, run with throwaway profiles.
//   1. Core flow: new sprite, paint, undo/redo, a menu, a dialog, clipboard, layers,
//      .mgn and PSD round trips, and the unsaved-changes prompt on close.
//   2. Crash recovery: autosave, kill the app, relaunch, recover.
// Needs a build first: `npm run build && npm run test:e2e`.
// `node tests/e2e/smoke.mjs core` or `... recovery` runs one scenario.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

async function launch(profile) {
  const app = await electron.launch({ executablePath: electronPath, args: [root], cwd: root, env: { ...process.env, MAGINETIC_USER_DATA: profile } });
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
  const savedClipboard = await app.evaluate(async ({ clipboard }) => {
    const out = [];
    for (const it of await clipboard.read()) {
      const entry = {};
      for (const t of it.types) entry[t] = Buffer.from(await (await it.getType(t)).arrayBuffer()).toString('base64');
      out.push(entry);
    }
    return out;
  });
  let clipboardRestored = false;
  const restoreClipboard = async () => {
    if (clipboardRestored) return;
    clipboardRestored = true;
    await app.evaluate(async ({ clipboard, ClipboardItem }, items) => {
      if (!items.length) return clipboard.clear();
      const toBlob = ([t, b64]) => [t, new Blob([Buffer.from(b64, 'base64')], { type: t })];
      await clipboard.write(items.map((entry) => new ClipboardItem(Object.fromEntries(Object.entries(entry).map(toBlob)))));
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

    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.waitForTimeout(400);
    const types = await app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap((i) => i.types));
    check(types.some((t) => t.startsWith('image/')), `copy puts an image on the system clipboard (${types.join(', ')})`);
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
    const answerSave = (file) => app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
    const answerOpen = (file) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
    const waitForFile = async (file) => {
      for (let i = 0; i < 50 && !fs.existsSync(file); i++) await page.waitForTimeout(100);
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    };
    const saved = await pixelState(page);
    const mgn = path.join(profile, 'sprite.mgn');
    await answerSave(mgn);
    await page.keyboard.press('Control+s');
    check((await waitForFile(mgn))?.subarray(0, 2).toString() === 'PK', 'Ctrl+S writes a .mgn project');
    await page.waitForTimeout(200);
    check((await pixelState(page)).dirty === false, 'the document is clean after saving');

    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
    check(true, 'Ctrl+W closes a saved document without asking');

    await answerOpen(mgn);
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.__maginetic.doc?.name === 'sprite.mgn');
    let back = await pixelState(page);
    check(back.layers === saved.layers && back.total === saved.total, `.mgn reopens with the same layers and pixels (${back.layers}/${saved.layers} layers, ${back.total}/${saved.total} px)`);

    const psd = path.join(profile, 'sprite.psd');
    await answerSave(psd);
    await page.keyboard.press('Control+Shift+s');
    check((await waitForFile(psd))?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
    // Opening a file that is already open only switches to it, so close it first.
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+w');
    await page.waitForFunction(() => window.__maginetic.docs.length === 0);
    await answerOpen(psd);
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
    fs.rmSync(profile, { recursive: true, force: true });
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
    // Paint through the app (this scenario is about autosave, not mouse input).
    await page.evaluate(() => {
      const doc = window.__maginetic.doc;
      const layer = doc.activeRaster;
      const tx = doc.beginPixels(layer, 'layer', { x: 0, y: 0, w: doc.width, h: doc.height }, 'Test paint');
      layer.ctx.fillStyle = '#ff0000';
      layer.ctx.fillRect(4 - layer.x, 4 - layer.y, 6, 3);
      tx.commit();
    });
    const before = (await pixelState(page)).painted;
    check(before > 0, `painted before the crash (${before} px)`);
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
    const after = (await pixelState(page)).painted;
    check(after === before, `the recovered document has the painting (${after}/${before} px)`);
  } catch (err) {
    check(false, `crash recovery stopped: ${process.env.E2E_VERBOSE ? err.message : err.message.split('\n')[0]}`);
  } finally {
    await shutdown(app);
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

if (!only || only === 'core') await coreFlow();
if (!only || only === 'recovery') await crashRecovery();

for (const e of errors) check(false, e);
console.log(failures ? `\n${failures} problem(s)` : '\nall good');
process.exit(failures ? 1 : 0);
