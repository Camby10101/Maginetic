// End-to-end smoke test: launches the built Electron app with a throwaway profile and walks the
// core flow (new sprite, paint, undo/redo, menus, a dialog, clipboard, layers, close prompt).
// Needs a build first: `npm run build && npm run test:e2e`.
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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'maginetic-e2e-'));
const errors = [];
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};

const app = await electron.launch({
  executablePath: electronPath,
  args: [root],
  cwd: root,
  env: { ...process.env, MAGINETIC_USER_DATA: profile },
});

// The test copies an image, so the user's clipboard is saved first and put back right after.
const savedClipboard = await app.evaluate(async ({ clipboard }) => {
  const items = await clipboard.read();
  const out = [];
  for (const it of items) {
    const entry = {};
    for (const t of it.types) entry[t] = Buffer.from(await (await it.getType(t)).arrayBuffer()).toString('base64');
    out.push(entry);
  }
  return out;
});

let clipboardRestored = false;
async function restoreClipboard() {
  if (clipboardRestored) return;
  clipboardRestored = true;
  await app.evaluate(async ({ clipboard, ClipboardItem }, items) => {
    if (!items.length) return clipboard.clear();
    const toBlob = ([t, b64]) => [t, new Blob([Buffer.from(b64, 'base64')], { type: t })];
    await clipboard.write(items.map((entry) => new ClipboardItem(Object.fromEntries(Object.entries(entry).map(toBlob)))));
  }, savedClipboard);
}

try {
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.waitForSelector('.welcome', { timeout: 20000 });
  check(true, 'window opens on the welcome screen');

  const state = () =>
    page.evaluate(() => {
      const a = window.__maginetic;
      const d = a.doc;
      const l = d?.activeRaster;
      let painted = 0;
      if (l) {
        const px = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
        for (let i = 3; i < px.length; i += 4) if (px[i]) painted++;
      }
      let total = 0;
      for (const layer of d?.layers ?? []) {
        if (!layer.ctx) continue;
        const px = layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height).data;
        for (let i = 3; i < px.length; i += 4) if (px[i]) total++;
      }
      return { w: d?.width, h: d?.height, tool: a.tool.id, layers: d?.layers.length ?? 0, painted, total, dirty: d?.dirty, docs: a.docs.length };
    });

  await page.locator('.welcome .btn.preset').first().click();
  let s = await state();
  check(s.w === 32 && s.h === 32, `Sprite preset makes a 32x32 document (${s.w}x${s.h})`);
  check(s.tool === 'pencil', `pixel documents start with the pencil (${s.tool})`);

  const box = await page.locator('.viewport').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - 80, cy - 40);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy + 40, { steps: 12 });
  await page.mouse.up();
  s = await state();
  const painted = s.painted;
  check(painted > 4, `pencil stroke paints pixels (${painted})`);

  await page.keyboard.press('Control+z');
  check((await state()).painted === 0, 'Ctrl+Z undoes the stroke');
  await page.keyboard.press('Control+Shift+z');
  check((await state()).painted === painted, 'Ctrl+Shift+Z redoes it');

  await page.locator('.menu-btn', { hasText: 'Filter' }).click();
  check(await page.locator('.menu').first().isVisible(), 'Filter menu opens');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+m');
  await page.waitForSelector('.dialog', { timeout: 5000 });
  check(true, 'Ctrl+M opens Curves');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 });

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(400);
  const types = await app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap((i) => i.types));
  check(types.some((t) => t.startsWith('image/')), `copy puts an image on the system clipboard (${types.join(', ')})`);
  const before = (await state()).layers;
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(400);
  check((await state()).layers === before + 1, 'paste adds a layer');
  await restoreClipboard();

  await page.keyboard.press('Control+Shift+n');
  check((await state()).layers === before + 2, 'Ctrl+Shift+N adds a layer');

  const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
  check(/Untitled-1 \*/.test(title), `window title shows the unsaved document (${title})`);

  // Files: native dialogs are stubbed in the main process to answer with paths in the temp profile.
  const answerSave = (file) => app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
  const answerOpen = (file) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  const waitForFile = async (file) => {
    for (let i = 0; i < 50 && !fs.existsSync(file); i++) await page.waitForTimeout(100);
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  };
  const saved = await state();
  const mgn = path.join(profile, 'sprite.mgn');
  await answerSave(mgn);
  await page.keyboard.press('Control+s');
  const mgnBytes = await waitForFile(mgn);
  check(mgnBytes?.subarray(0, 2).toString() === 'PK', 'Ctrl+S writes a .mgn project');
  await page.waitForTimeout(200);
  check((await state()).dirty === false, 'the document is clean after saving');

  await page.keyboard.press('Control+w');
  await page.waitForTimeout(300);
  check((await state()).docs === 0, 'Ctrl+W closes a saved document without asking');

  await answerOpen(mgn);
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.__maginetic.docs.length === 1, null, { timeout: 5000 });
  let back = await state();
  check(back.layers === saved.layers && back.total === saved.total, `.mgn reopens with the same layers and pixels (${back.layers}/${saved.layers} layers, ${back.total}/${saved.total} px)`);

  const psd = path.join(profile, 'sprite.psd');
  await answerSave(psd);
  await page.keyboard.press('Control+Shift+s');
  const psdBytes = await waitForFile(psd);
  check(psdBytes?.subarray(0, 4).toString() === '8BPS', 'Save As writes a PSD');
  // Opening a file that is already open only switches to it, so close it first.
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => window.__maginetic.docs.length === 0, null, { timeout: 5000 });
  await answerOpen(psd);
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.__maginetic.doc?.name === 'sprite.psd', null, { timeout: 5000 });
  back = await state();
  check(back.total === saved.total, `the PSD reopens with the same pixels (${back.layers} layers, ${back.total}/${saved.total} px)`);
  await page.keyboard.press('Control+Shift+n');

  // Closing with unsaved changes asks first; "Don't Save" then quits.
  const closed = app.waitForEvent('close', { timeout: 15000 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.getByRole('button', { name: "Don't Save" }).click({ timeout: 5000 });
  check(true, 'closing asks about unsaved changes');
  await closed;
  check(true, 'app quits after "Don\'t Save"');
} catch (err) {
  failures++;
  console.error('FAIL', err.message);
} finally {
  await restoreClipboard().catch((e) => console.error('could not restore the clipboard:', e.message));
  await app.close().catch(() => {});
  fs.rmSync(profile, { recursive: true, force: true });
}

for (const e of errors) console.log(`FAIL ${e}`);
failures += errors.length;
console.log(failures ? `\n${failures} problem(s)` : '\nall good');
process.exit(failures ? 1 : 0);
