// The application window: menu bar, options bar, toolbox, document tabs, canvas,
// welcome screen, dock panels and status bar.
import { canvasMenu, MENUS, shellHooks } from '../app/actions';
import type { App } from '../app/app';
import { closeDoc, openFile, openPath, pendingRecovery } from '../app/files';
import { placeImage } from '../app/clipboard';
import { modeLabel, paletteIndexAt } from '../app/colormode';
import { saveSettings, settings } from '../app/settings';
import { runCommand } from '../app/commands';
import { decodeImage } from '../io/formats';
import { readNumber } from '../core/numexpr';
import { isSquare, ratioLabel } from '../core/pixelratio';
import { baseName, extOf, isElectron, platform } from '../platform';
import { CanvasView } from '../view/view';
import { Rulers } from '../view/rulers';
import { DOC_PRESETS, createFromPreset, createFromTemplate } from './dialogs/document';
import { templateById } from '../app/templates';
import { LESSONS } from '../learn/lessons';
import { STARTERS, starterSize } from '../learn/starters';
import { openStarter, openTutorials } from './learn';
import { recoveryDialog } from './dialogs/misc';
import { PanelGroup } from './dock';
import { h } from './dom';
import { toast } from './feedback';
import { drawIcon, icon } from './icons';
import { closeMenus, contextMenu, openMenu } from './menu';
import { OptionsBar } from './optionsbar';
import { ColorPanel, SwatchesPanel } from './panels/color';
import { HistoryPanel } from './panels/history';
import { LayersPanel } from './panels/layers';
import { LightPanel } from './panels/light';
import { HistogramPanel, NavigatorPanel } from './panels/navigator';
import { PreviewPanel } from './panels/preview';
import { BrushesPanel } from './panels/brushes';
import { TilesetPanel } from './panels/tileset';
import { Toolbox } from './toolbox';
import { Timeline } from './timeline';

// ---------- menu bar ----------

class MenuBar {
  el: HTMLDivElement;
  private menus: HTMLDivElement;
  private buttons: HTMLDivElement[] = [];
  private open = -1;
  private title: HTMLDivElement;

  constructor(private app: App) {
    this.menus = h('div', { class: 'menus' });
    MENUS.forEach((m, i) => {
      const b = h('div', { class: 'menu-btn', role: 'menuitem' }, m.label);
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (this.open === i) closeMenus();
        else this.openAt(i);
      });
      b.addEventListener('pointerenter', () => {
        if (this.open >= 0 && this.open !== i) this.openAt(i);
      });
      this.buttons.push(b);
      this.menus.appendChild(b);
    });
    this.title = h('div', { class: 'doc-title' });
    this.el = h('div', { class: 'menubar' }, h('div', { class: 'logo' }, icon('logo'), h('span', { class: 'logo-name' }, 'Maginetic')), this.menus, this.title);
    app.events.on('doc', () => this.updateTitle());
    app.events.on('docs', () => this.updateTitle());
    app.events.on('view', () => this.updateTitle());
    app.onDoc('dirty', () => this.updateTitle());
    app.onDoc('active', () => this.updateTitle());
    this.updateTitle();
  }

  private openAt(i: number) {
    const b = this.buttons[i];
    const r = b.getBoundingClientRect();
    openMenu(MENUS[i].items(), r.left, r.bottom, {
      owner: this.menus,
      minWidth: 210,
      onClose: () => {
        if (this.open === i) this.mark(-1);
      },
      onNavigate: (dir) => this.openAt((i + dir + MENUS.length) % MENUS.length),
    });
    this.mark(i);
  }

  private mark(i: number) {
    this.open = i;
    this.buttons.forEach((b, j) => b.classList.toggle('open', j === i));
  }

  private updateTitle() {
    const d = this.app.doc;
    if (!d) {
      this.title.textContent = '';
      platform.setTitle('Maginetic');
      return;
    }
    const z = this.app.view ? fmtZoom(this.app.view.zoom) : '';
    const layer = d.active ? ` (${d.active.name}${d.editMask && d.active.mask ? ', Mask' : ''})` : '';
    this.title.textContent = `${d.name}${d.dirty ? ' *' : ''} @ ${z}${layer}`;
    platform.setTitle(`${d.name}${d.dirty ? ' *' : ''} - Maginetic`);
  }
}

function fmtZoom(z: number) {
  const p = z * 100;
  return `${p >= 10 ? Math.round(p * 10) / 10 : Math.round(p * 100) / 100}%`;
}

// ---------- document tabs ----------

class Tabs {
  el: HTMLDivElement;

  constructor(private app: App) {
    this.el = h('div', { class: 'tabs' });
    app.events.on('docs', () => this.render());
    app.events.on('doc', () => this.render());
    app.onDoc('dirty', () => this.render());
    this.render();
  }

  private render() {
    const app = this.app;
    this.el.replaceChildren(
      ...app.docs.map((d) => {
        const close = h('button', { class: 'tab-close', type: 'button', tabIndex: -1, dataset: { tip: 'Close', tipKey: 'Mod+W' } }, icon('close'));
        close.addEventListener('pointerdown', (e) => e.stopPropagation());
        close.addEventListener('click', (e) => {
          e.stopPropagation();
          void closeDoc(d);
        });
        const tab = h(
          'div',
          { class: `tab${d === app.doc ? ' active' : ''}`, dataset: { tip: d.filePath ?? d.name } },
          d.dirty ? h('span', { class: 'dirty' }) : null,
          h('span', { class: 'tab-name' }, d.name),
          close,
        );
        tab.addEventListener('pointerdown', (e) => {
          if (e.button === 0) app.setDoc(d);
        });
        tab.addEventListener('auxclick', (e) => {
          if (e.button === 1) void closeDoc(d);
        });
        tab.addEventListener('contextmenu', (e) =>
          contextMenu(e, [
            { label: 'Close', action: () => void closeDoc(d) },
            {
              label: 'Close Others',
              disabled: app.docs.length < 2,
              action: async () => {
                for (const o of [...app.docs]) if (o !== d && !(await closeDoc(o))) return;
              },
            },
            { sep: true },
            { label: 'Show in Folder', hidden: !isElectron, disabled: !d.filePath, action: () => d.filePath && platform.showItemInFolder(d.filePath) },
          ]),
        );
        return tab;
      }),
    );
  }
}

// ---------- welcome screen ----------

class Welcome {
  el: HTMLDivElement;
  private logo: HTMLCanvasElement;
  private recent: HTMLDivElement;
  private recover: HTMLDivElement;

  constructor(private app: App) {
    this.logo = h('canvas', { width: 128, height: 128 });
    this.recent = h('div', { class: 'welcome-section' });
    this.recover = h('div', { class: 'welcome-section' });
    const btn = (label: string, iconName: string, run: () => void, primary = false) => {
      const b = h('button', { class: `btn${primary ? ' primary' : ''}`, type: 'button' }, icon(iconName), label);
      b.addEventListener('click', run);
      return b;
    };
    const presets = ['Sprite 32 × 32', 'Sprite 64 × 64', 'Widescreen 320 × 180', 'Full HD 1920 × 1080'].map((label) => {
      const p = DOC_PRESETS.find((x) => x.label === label)!;
      const b = h('button', { class: 'btn small preset', type: 'button', dataset: { tip: p.pixel ? 'Transparent pixel-art canvas' : 'White canvas' } }, h('span', { class: 'preset-name' }, label.replace(/ \d+ × \d+$/, '')), h('span', { class: 'dim' }, `${p.w}×${p.h}`));
      b.addEventListener('click', () => {
        createFromPreset(p);
      });
      return b;
    });
    const games = (
      [
        ['topdown-hero', 'Top-down hero'],
        ['platformer-hero', 'Platformer hero'],
        ['tile16', 'Seamless tile'],
        ['gameboy', 'Game Boy screen'],
      ] as const
    ).map(([id, label]) => {
      const t = templateById(id)!;
      const n = (t.tags ?? []).reduce((s, a) => s + a.frames, 0);
      const b = h(
        'button',
        { class: 'btn small preset', type: 'button', dataset: { tip: t.label, tipSub: t.note } },
        h('span', { class: 'preset-name' }, label),
        h('span', { class: 'dim' }, n ? `${t.w}×${t.h} · ${n} frames` : `${t.w}×${t.h}`),
      );
      b.addEventListener('click', () => {
        createFromTemplate(t);
      });
      return b;
    });
    const more = h('button', { class: 'link-btn', type: 'button' }, 'All game templates…');
    more.addEventListener('click', () => void runCommand('file.newTemplate'));
    // the Tutorials, and their characters ready to open with every move tagged
    const learn = [
      { label: 'Tutorials', sub: `${LESSONS.length} lessons`, tip: 'Pixel art step by step', tipSub: 'Lines, color, shading, outlines, animation, tiles and getting art into a game', run: () => openTutorials() },
      ...STARTERS.map((s) => ({ label: s.label, sub: starterSize(s), tip: `Starter character: ${s.label}`, tipSub: s.note, run: () => openStarter(s.id) })),
    ].map((x) => {
      const b = h('button', { class: 'btn small preset', type: 'button', dataset: { tip: x.tip, tipSub: x.tipSub } }, h('span', { class: 'preset-name' }, x.label), h('span', { class: 'dim' }, x.sub));
      b.addEventListener('click', x.run);
      return b;
    });
    this.el = h(
      'div',
      { class: 'welcome' },
      h(
        'div',
        { class: 'welcome-card' },
        h('div', { class: 'welcome-hero' }, this.logo, h('div', { class: 'wordmark' }, 'Maginetic'), h('div', { class: 'tagline' }, 'Photo editing and pixel art'), h('div', { class: 'welcome-ver' }, `v${__APP_VERSION__}`)),
        h(
          'div',
          { class: 'welcome-actions' },
          h('h3', {}, 'Start'),
          h(
            'div',
            { class: 'welcome-row' },
            btn('New…', 'new-file', () => void runCommand('file.new'), true),
            btn('Open…', 'open', () => void runCommand('file.open')),
            // its own line: three buttons don't fit the card's width
            Object.assign(btn('New Character…', 'character', () => void runCommand('file.newCharacter')), { className: 'btn wide' }),
          ),
          h('h3', {}, 'Quick canvas'),
          h('div', { class: 'preset-grid' }, ...presets),
          h('h3', {}, 'Game art', more),
          h('div', { class: 'preset-grid' }, ...games),
          h('h3', {}, 'Learn pixel art'),
          h('div', { class: 'preset-grid' }, ...learn),
          this.recover,
          this.recent,
          h('div', { class: 'welcome-hint' }, 'Drop images here to open them. ', h('span', { class: 'kbd' }, 'F1'), ' lists every shortcut, ', h('span', { class: 'kbd' }, 'Shift+F1'), ' opens the Tutorials.'),
        ),
      ),
    );
    app.events.on('docs', () => this.update());
    this.drawLogo();
    this.update();
  }

  /** The logo keeps its own colours in every theme, so it is drawn once. */
  private drawLogo() {
    const ctx = this.logo.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    drawIcon(ctx, 'logo-32', 0, 0, 4);
  }

  private update() {
    const show = this.app.docs.length === 0;
    this.el.classList.toggle('hidden', !show);
    if (!show) return;
    if (isElectron && settings.recent.length) {
      this.recent.replaceChildren(
        h('h3', {}, 'Recent'),
        h(
          'div',
          { class: 'recent-list' },
          ...settings.recent.slice(0, 6).map((r) => {
            const it = h('div', { class: 'recent-item', dataset: { tip: r.path } }, icon('image'), h('span', { class: 'recent-name' }, r.name), h('span', { class: 'path' }, dirOf(r.path)));
            it.addEventListener('click', () => void openPath(r.path));
            return it;
          }),
        ),
      );
    } else this.recent.replaceChildren();
    void pendingRecovery().then((list) => {
      if (!list.length || this.app.docs.length) {
        this.recover.replaceChildren();
        return;
      }
      const b = h('button', { class: 'btn recover-btn', type: 'button' }, icon('history'), `Recover unsaved work (${list.length})`);
      b.addEventListener('click', () => void recoveryDialog());
      this.recover.replaceChildren(h('h3', {}, 'Recovery'), b);
    });
  }
}

const dirOf = (p: string) => {
  const name = baseName(p);
  return p.slice(0, Math.max(0, p.length - name.length - 1));
};

// ---------- status bar ----------

class StatusBar {
  el: HTMLDivElement;
  private zoom: HTMLInputElement;
  private size: HTMLDivElement;
  private pos: HTMLDivElement;
  private sel: HTMLDivElement;
  private hint: HTMLDivElement;

  constructor(private app: App) {
    this.zoom = h('input', { class: 'input zoom-input', type: 'text', spellcheck: false, dataset: { tip: 'Zoom level', tipSub: 'Type a value and press Enter' } });
    this.zoom.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        // a percentage, or a sum as in number fields ("200*2", "+100")
        const v = readNumber(this.zoom.value, { current: app.view.zoom * 100 });
        if (v !== null && v > 0 && app.doc) app.view.zoomAt(v / 100);
        this.zoom.blur();
      } else if (e.key === 'Escape') this.zoom.blur();
      e.stopPropagation();
    });
    this.zoom.addEventListener('focus', () => this.zoom.select());
    this.zoom.addEventListener('blur', () => this.update());
    this.size = h('div', { class: 'seg', dataset: { tip: 'Document size' } });
    this.pos = h('div', { class: 'seg pos' });
    this.sel = h('div', { class: 'seg' });
    this.hint = h('div', { class: 'seg grow' });
    this.el = h('div', { class: 'statusbar' }, h('div', { class: 'seg' }, this.zoom), this.size, this.pos, this.sel, this.hint);
    app.events.on('view', () => this.update());
    app.events.on('doc', () => this.update());
    app.onDoc('resize', () => this.update());
    // (the colour mode, and an Indexed Color palette's size, change with history)
    app.onDoc('history', () => this.update());
    app.onDoc('selection', () => this.updateSel());
    app.events.on('cursor', (p) => {
      this.pos.textContent = p ? `X ${Math.floor(p.x)}  Y ${Math.floor(p.y)}${this.indexAt(p)}` : '';
      this.pos.classList.toggle('hidden', !p);
    });
    app.events.on('status', (t) => this.message(t));
    app.events.on('tool', () => this.showHint());
    app.events.on('doc', () => this.showHint());
    this.showHint();
    this.pos.classList.add('hidden');
    this.update();
  }

  private revertTimer = 0;

  /** The active tool's hint; nothing while no document is open. */
  private showHint() {
    window.clearTimeout(this.revertTimer);
    this.hint.textContent = this.app.doc ? (this.app.tool?.hint ?? '') : '';
  }

  /** A passing message (a marquee size, a picked color): it gives way to the hint once things go quiet. */
  private message(text: string) {
    if (!text) return this.showHint();
    window.clearTimeout(this.revertTimer);
    this.hint.textContent = text;
    const later = () => {
      if (this.app.view?.busy) this.revertTimer = window.setTimeout(later, 500);
      else this.showHint();
    };
    this.revertTimer = window.setTimeout(later, 2500);
  }

  private update() {
    const d = this.app.doc;
    this.zoom.disabled = !d;
    if (document.activeElement !== this.zoom) this.zoom.value = d ? fmtZoom(this.app.view.zoom) : '';
    this.size.textContent = d ? `${d.width} × ${d.height} px` : 'No document';
    const mode = d ? modeLabel(d) : '';
    if (mode) this.size.textContent += ` · ${mode}`;
    // non-square pixels: the size stays in document pixels, with the ratio they show at
    if (d && !isSquare(d.pixelRatio)) this.size.textContent += ` · ${ratioLabel(d.pixelRatio)} pixels`;
    this.updateSel();
  }

  /** In Indexed Color, the palette place of the colour under the pointer. */
  private indexAt(p: { x: number; y: number }): string {
    const d = this.app.doc;
    const i = d ? paletteIndexAt(d, p.x, p.y) : null;
    return i === null ? '' : i < 0 ? '  Clear' : `  Index ${i}`;
  }

  private updateSel() {
    const b = this.app.doc?.selection.bounds;
    this.sel.textContent = b ? `Selection ${b.w} × ${b.h}` : '';
    this.sel.classList.toggle('hidden', !b);
  }
}

// ---------- the shell ----------

export function buildShell(app: App, root: HTMLElement) {
  const view = new CanvasView(app);
  app.view = view;
  const menubar = new MenuBar(app);
  const options = new OptionsBar(app);
  const toolbox = new Toolbox(app);
  const tabs = new Tabs(app);
  const welcome = new Welcome(app);
  view.el.appendChild(welcome.el);

  const groups = [
    new PanelGroup(
      'top',
      [
        { id: 'color', title: 'Color', create: () => new ColorPanel(app) },
        { id: 'swatches', title: 'Swatches', create: () => new SwatchesPanel(app) },
        { id: 'brushes', title: 'Brushes', create: () => new BrushesPanel(app) },
        { id: 'tileset', title: 'Tileset', create: () => new TilesetPanel(app) },
      ],
      { height: 136 },
    ),
    new PanelGroup(
      'mid',
      [
        { id: 'navigator', title: 'Navigator', create: () => new NavigatorPanel(app) },
        { id: 'preview', title: 'Preview', create: () => new PreviewPanel(app) },
        { id: 'histogram', title: 'Histogram', create: () => new HistogramPanel(app) },
      ],
      { height: 150 },
    ),
    new PanelGroup(
      'bottom',
      [
        { id: 'layers', title: 'Layers', create: () => new LayersPanel(app) },
        { id: 'history', title: 'History', create: () => new HistoryPanel(app) },
        // (here rather than beside Preview: the lit picture and its lights' settings need the room this group has)
        { id: 'light', title: 'Light', create: () => new LightPanel(app) },
      ],
      { grow: true },
    ),
  ];
  const dock = h('div', { class: 'dock' }, ...groups.map((g) => g.el));
  const timeline = new Timeline(app);
  // the canvas view with its rulers
  const rulers = new Rulers(app, view);
  const center = h('div', { class: 'center' }, tabs.el, rulers.el, timeline.el);
  const status = new StatusBar(app);
  const shell = h('div', { class: 'shell' }, menubar.el, options.el, h('div', { class: 'main' }, toolbox.el, center, dock), status.el);
  root.replaceChildren(shell);

  const setPanelsHidden = (v: boolean) => {
    shell.classList.toggle('panels-hidden', v);
    document.documentElement.classList.toggle('panels-hidden', v);
  };
  shellHooks.panelsHidden = () => shell.classList.contains('panels-hidden');
  shellHooks.togglePanels = () => setPanelsHidden(!shellHooks.panelsHidden());
  shellHooks.showPanel = (id) => {
    setPanelsHidden(false);
    groups.find((g) => g.has(id))?.show(id);
  };
  shellHooks.resetLayout = () => {
    setPanelsHidden(false);
    for (const g of groups) g.reset();
    saveSettings();
  };

  view.contextMenu = (e) => openMenu(canvasMenu(), e.clientX + 1, e.clientY + 1);
  installDrop(app, view);
  return { view };
}

// ---------- drag and drop ----------

function installDrop(app: App, view: CanvasView) {
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let depth = 0;
  const mark = (on: boolean) => view.el.classList.toggle('drop-target', on);
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    mark(true);
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) mark(false);
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    // images dropped on the timeline are added there (ui/timelinecels.ts), which marks the drop as taken
    const taken = e.defaultPrevented;
    e.preventDefault();
    depth = 0;
    mark(false);
    if (taken) return;
    const files = [...(e.dataTransfer?.files ?? [])];
    const doc = app.doc;
    // dropping onto an open canvas places images as layers; anywhere else opens them
    const place = !!doc && view.el.contains(e.target as Node);
    for (const f of files) {
      const ext = extOf(f.name);
      try {
        if (place && doc && !['mgn', 'psd', 'aseprite', 'ase'].includes(ext)) {
          const c = await decodeImage(new Uint8Array(await f.arrayBuffer()), f.type);
          placeImage(doc, f.name, c);
          continue;
        }
        const path = platform.pathForFile(f);
        if (path) await openPath(path);
        else await openFile({ name: f.name, path: null, data: new Uint8Array(await f.arrayBuffer()) });
      } catch (err) {
        toast(`Could not open "${f.name}": ${(err as Error).message}`, 'error');
      }
    }
  });
}
