// Maginetic: renderer entry point.
import '@fontsource/silkscreen/400.css';
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/500.css';
import './styles/themes.css';
import './styles/ui.css';
import { registerCommands } from './app/actions';
import { app } from './app/app';
import { applyAppearance, applyScale, trackTitlebar } from './app/appearance';
import { loadBrushLibrary } from './app/brushes';
import { installColorModes } from './app/colormode';
import { runBatch } from './app/batch';
import { closeAll, openPath, pendingRecovery, startAutosave } from './app/files';
import { saveSettingsNow } from './app/settings';
import { installShortcuts } from './app/shortcuts';
import { installAdjustHook } from './core/adjust';
import { batch, isBatchRun, isElectron, platform } from './platform';
import { createTools } from './tools/index';
import { recoveryDialog } from './ui/dialogs/misc';
import { installTooltips } from './ui/feedback';
import { buildShell } from './ui/shell';

declare global {
  interface Window {
    /** Debug handle for the console and automated checks. */
    __maginetic?: typeof app;
  }
}

/**
 * The hidden window of a command-line batch run (Maginetic --batch): just enough of the app to open and export files,
 * then the job, then quit. No welcome screen, autosave or recovery.
 */
async function bootBatch() {
  installAdjustHook();
  installColorModes(app);
  app.registerTools(createTools(app));
  window.__maginetic = app;
  batch.done(await runBatch(await batch.job()));
}

async function boot() {
  if (isBatchRun) return bootBatch();
  applyAppearance();
  trackTitlebar();
  installTooltips();
  installAdjustHook();
  installColorModes(app);
  app.registerTools(createTools(app));
  registerCommands();
  buildShell(app, document.getElementById('app')!);
  // the brush library is read in the background: until then the tools paint with their own tips
  void loadBrushLibrary(app);
  installShortcuts();
  app.tool.activate();
  window.__maginetic = app;

  // Display scale can change when the window moves between monitors.
  matchMedia('(resolution: 1dppx)').addEventListener?.('change', () => applyScale());
  window.addEventListener('resize', () => applyScale());

  // Closing: ask about unsaved documents first.
  let closing = false;
  platform.onCloseRequest(async () => {
    if (closing) return;
    closing = true;
    try {
      if (await closeAll()) {
        saveSettingsNow();
        platform.confirmClose();
      }
    } finally {
      closing = false;
    }
  });
  if (!isElectron) {
    window.addEventListener('beforeunload', (e) => {
      saveSettingsNow();
      if (app.docs.some((d) => d.dirty)) e.preventDefault();
    });
  }
  window.addEventListener('pagehide', () => saveSettingsNow());

  // Files passed on the command line, by double-click, or to a second instance.
  platform.onOpenFiles((paths) => {
    void (async () => {
      for (const p of paths) await openPath(p);
    })();
  });
  for (const p of await platform.pendingFiles()) await openPath(p);

  startAutosave();

  // Offer to restore work from a crash or forced quit.
  const recover = await pendingRecovery();
  if (recover.length) void recoveryDialog(recover);
}

void boot().catch((err) => {
  console.error(err);
  if (isBatchRun) {
    batch.print(`Maginetic could not start: ${err instanceof Error ? err.message : String(err)}`, true);
    batch.done(1);
    return;
  }
  const pre = document.createElement('pre');
  pre.className = 'boot-error';
  pre.textContent = `Maginetic could not start:\n\n${err instanceof Error ? err.stack ?? err.message : String(err)}`;
  document.body.replaceChildren(pre);
});
