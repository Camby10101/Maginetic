// Light Preview panel (Window › Light Preview): the current frame lit by up to eight coloured point lights through its
// normal map, redrawn as you draw and as the animation plays. Lights are dragged on the picture and set up below it.
// The lighting is saved with the document, but only Bake Light to New Layer ever puts light into pixels.
import '../../styles/light.css';
import type { App } from '../../app/app';
import { runCommand } from '../../app/commands';
import { commitLighting, lightColors, lightingOf, normalLayerOf, previewSize, spriteImage, spriteNormals } from '../../app/lighting';
import { saveSettings, settings } from '../../app/settings';
import { checkerPattern, createCanvas, type CanvasPair } from '../../core/canvas';
import { luma, parseHex, toHex, type RGB } from '../../core/color';
import type { Doc } from '../../core/doc';
import { isRaster } from '../../core/layer';
import { cloneLighting, lightImage, MAX_LIGHTS, nextLight, type Lighting, type PointLight } from '../../core/lighting';
import { toRGBs } from '../../core/palette';
import { pickColor } from '../colorpicker';
import { Dialog } from '../dialog';
import { panelVisible, type PanelContent } from '../dock';
import { cssVar, drag, h } from '../dom';
import { toast } from '../feedback';
import { contextMenu } from '../menu';
import { button, checkbox, Dropdown, iconButton, numberControl, sliderField, type Choice } from '../widgets';

/** A frame's sprite and normals, kept until what they were made from changes. */
interface Inputs {
  spriteKey: string;
  normalsKey: string;
  sprite: ImageData;
  normals: Float32Array | null;
}

/** Frames' sprites and normals are kept while they add up to at most this many pixels, so playback reuses them. */
const CACHE_PIXELS = 2_000_000;

const ZOOMS: Choice<number>[] = [
  { value: 0, label: 'Fit' },
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 3, label: '3×' },
  { value: 4, label: '4×' },
  { value: 6, label: '6×' },
  { value: 8, label: '8×' },
];

const BANDS: Choice<number>[] = [
  { value: 0, label: 'Smooth' },
  { value: 1, label: '1 band' },
  { value: 2, label: '2 bands' },
  { value: 3, label: '3 bands' },
  { value: 4, label: '4 bands' },
  { value: 5, label: '5 bands' },
  { value: 6, label: '6 bands' },
  { value: 8, label: '8 bands' },
];

/** CSS px of room round the picture in Fit, so a light at its edge can still be taken. */
const MARGIN = 14;

const WHITE: RGB = { r: 255, g: 255, b: 255 };

export class LightPanel implements PanelContent {
  el: HTMLDivElement;
  private view: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private handles: HTMLDivElement;
  private ring: HTMLDivElement;
  private empty: HTMLDivElement;
  private hint: HTMLDivElement;
  private bar: HTMLDivElement;
  private source: Dropdown<string>;
  private controls: HTMLDivElement;
  /** The lit picture, at the size it is lit at. */
  private lit: CanvasPair | null = null;
  /** Where the picture is on the panel: its top-left corner and CSS px per document pixel. */
  /** Where the picture shows in the panel: its corner, and CSS pixels a document pixel takes across and down (the pixel ratio stretches one). */
  private box = { x: 0, y: 0, sx: 1, sy: 1 };
  /** The light being set up below the picture. */
  private selected: string | null = null;
  private handleIds = '';
  private cache = new Map<string, Inputs>();
  private cacheDoc: Doc | null = null;
  /** The current frame's pixels changed since its sprite was last read. */
  private pixelsDirty = true;
  private queued = false;
  /** How long the last picture took to light, and when it was done: a slow one leaves as much time again to drawing. */
  private cost = 0;
  private done = 0;
  /** The colours the picture's light last snapped to, joined (null when it didn't snap). */
  private snapKey: string | null = null;
  /** A change being made (a slider being dragged): one undo step from `before` when it ends. */
  private gesture: { doc: Doc; before: Lighting | null; label: string; key?: string } | null = null;
  /** The controls for the chosen light and the scene, built for the document's size. */
  private ui: ReturnType<LightPanel['buildControls']> | null = null;
  private builtFor = '';

  constructor(private app: App) {
    this.canvas = h('canvas', { class: 'lp-canvas' });
    this.handles = h('div', { class: 'lp-handles' });
    this.ring = h('div', { class: 'lp-ring hidden' });
    this.empty = h('div', { class: 'panel-empty lp-empty' }, 'No document open');
    this.hint = h('div', { class: 'lp-hint hidden' }, 'No lights: double-click to add one');
    this.view = h('div', { class: 'lp-view' }, this.canvas, this.ring, this.handles, this.hint, this.empty);
    this.view.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.lp-light')) return;
      this.addLight(this.toDoc(e));
    });
    this.view.addEventListener('contextmenu', (e) => {
      const d = this.doc;
      if ((e.target as HTMLElement).closest('.lp-light') || !d) return;
      const at = this.toDoc(e);
      contextMenu(e, [{ label: 'Add Light Here', icon: 'plus', disabled: lightingOf(d).lights.length >= MAX_LIGHTS, action: () => this.addLight(at) }]);
    });
    this.source = new Dropdown<string>([], '', (v) => this.edit('Light Normal Map', undefined, (l) => (l.normals.layer = v || null), true));
    this.source.el.classList.add('lp-source');
    this.source.el.dataset.tip = 'Normal map';
    this.source.el.dataset.tipSub = 'Where the surface directions come from: worked out from the sprite, or a layer holding a normal map (left out of the lit sprite).';
    const options = iconButton('gear', 'Normal map options', () => void this.normalOptions());
    const zoom = new Dropdown<number>(
      ZOOMS,
      ZOOMS.some((z) => z.value === settings.lightZoom) ? settings.lightZoom : 0,
      (v) => {
        settings.lightZoom = v;
        saveSettings();
        this.queue();
      },
      50,
    );
    zoom.el.dataset.tip = 'Light Preview zoom';
    this.bar = h('div', { class: 'lp-bar' }, h('span', { class: 'lp-label' }, 'Normals'), this.source.el, options, h('span', { class: 'grow' }), zoom.el);
    this.controls = h('div', { class: 'lp-controls' });
    this.el = h('div', { class: 'lp-panel' }, this.view, this.bar, this.controls);
    new ResizeObserver(() => this.queue()).observe(this.view);
    app.events.on('doc', () => {
      this.endGesture();
      this.selected = null;
      this.sync();
    });
    app.onDoc('pixels', () => {
      // a frame being loaded (playback) is no edit: its sprite may be known already
      if (!this.doc?.switchingFrame) this.pixelsDirty = true;
      this.queue();
    });
    app.onDoc('frame', () => this.queue());
    app.onDoc('frames', () => this.sync());
    app.onDoc('layers', () => this.sync());
    // undo and redo of light changes come this way too
    app.onDoc('history', () => this.sync());
    app.onDoc('resize', () => this.sync());
    app.onDoc('pixelRatio', () => this.sync());
    // the palette lit colours snap to may have changed
    app.events.on('settings', () => this.queue());
    // The Swatches panel changes its colours without an event, so while the light snaps to them the panel looks twice
    // a second for a change.
    window.setInterval(() => {
      const d = this.doc;
      if (this.snapKey !== null && d && panelVisible('light') && lightColors(d).join() !== this.snapKey) this.queue();
    }, 500);
  }

  shown() {
    this.sync();
  }

  // ---------- the document's lighting ----------

  private get doc() {
    return this.app.doc;
  }

  private current(): Lighting | null {
    const d = this.doc;
    return d ? lightingOf(d) : null;
  }

  private light(l: Lighting | null = this.current()): PointLight | null {
    return l?.lights.find((p) => p.id === this.selected) ?? null;
  }

  /**
   * Shows a change to the lighting straight away. `final` makes it one undo step, from where the change began (a
   * slider is dragged through many values: the step holds the whole drag). `key` folds repeats into one step.
   */
  private edit(label: string, key: string | undefined, fn: (l: Lighting) => void, final: boolean) {
    const d = this.doc;
    if (!d) return;
    const g = this.gesture;
    if (g && (g.doc !== d || g.label !== label || g.key !== key)) this.endGesture();
    if (!this.gesture) this.gesture = { doc: d, before: cloneLighting(d.lighting), label, key };
    const next = cloneLighting(lightingOf(d));
    fn(next);
    d.lighting = next;
    if (final) this.endGesture();
    else this.queue();
  }

  /** Records the change being made, if any, as one undo step. */
  private endGesture() {
    const g = this.gesture;
    this.gesture = null;
    if (!g) return;
    commitLighting(g.doc, g.before, g.label, g.key);
    this.sync();
  }

  /** Changes the chosen light. */
  private editLight(label: string, fn: (p: PointLight) => void, final: boolean) {
    const id = this.selected;
    if (!id) return;
    this.edit(
      label,
      `${label}:${id}`,
      (l) => {
        const p = l.lights.find((q) => q.id === id);
        if (p) fn(p);
      },
      final,
    );
  }

  private addLight(at?: { x: number; y: number }) {
    const d = this.doc;
    if (!d) return;
    const p = nextLight(lightingOf(d), d.width, d.height, at);
    if (!p) {
      toast(`A document has at most ${MAX_LIGHTS} lights.`);
      return;
    }
    this.selected = p.id;
    this.edit('Add Light', undefined, (l) => l.lights.push(p), true);
  }

  private removeLight(id = this.selected) {
    const l = this.current();
    const at = l?.lights.findIndex((p) => p.id === id) ?? -1;
    if (!l || at < 0) return;
    // the next light along is chosen instead
    this.selected = (l.lights[at + 1] ?? l.lights[at - 1])?.id ?? null;
    this.edit('Delete Light', undefined, (n) => (n.lights = n.lights.filter((p) => p.id !== id)), true);
  }

  private toggleLight(id = this.selected) {
    const p = this.current()?.lights.find((q) => q.id === id);
    if (!p) return;
    this.edit(
      p.on ? 'Turn Light Off' : 'Turn Light On',
      undefined,
      (l) => {
        const q = l.lights.find((x) => x.id === id);
        if (q) q.on = !q.on;
      },
      true,
    );
  }

  private async lightColor(id = this.selected) {
    const p = this.current()?.lights.find((q) => q.id === id);
    if (!p) return;
    this.select(p.id);
    const set = (c: RGB, final: boolean) => this.editLight('Light Color', (q) => (q.color = toHex(c)), final);
    const c = await pickColor(parseHex(p.color) ?? WHITE, 'Light Color', (live) => set(live, false));
    // (Cancel has put the colour back already)
    if (c) set(c, true);
    else this.endGesture();
  }

  private async ambientColor() {
    const l = this.current();
    if (!l) return;
    const set = (c: RGB, final: boolean) => this.edit('Ambient Light', 'ambient', (n) => (n.ambient = toHex(c)), final);
    const c = await pickColor(parseHex(l.ambient) ?? WHITE, 'Ambient Light', (live) => set(live, false));
    if (c) set(c, true);
    else this.endGesture();
  }

  private select(id: string | null) {
    if (this.selected === id) return;
    this.selected = id;
    this.sync();
  }

  /** Normal map options: how normals are worked out from the sprite, or which way the layer's green points. Shown live. */
  private async normalOptions() {
    const d = this.doc;
    if (!d) return;
    this.endGesture();
    const before = cloneLighting(d.lighting);
    const start = lightingOf(d);
    const layer = normalLayerOf(d, start);
    const dlg = new Dialog<boolean>('Normal Map', { icon: 'light', width: 360, dim: false });
    const preview = (fn: (l: Lighting) => void) => {
      const next = cloneLighting(lightingOf(d));
      fn(next);
      d.lighting = next;
      this.queue();
    };
    if (layer) {
      dlg.add(
        h('div', { class: 'form-hint' }, `The normals come from the layer "${layer.name}". To work them out from the sprite instead, choose Generate from sprite in the panel.`),
        checkbox('Green points down (DirectX, Unreal)', start.normals.flipY, (v) => preview((l) => (l.normals.flipY = v)), 'For a normal map whose green channel points down. Godot and Unity point it up.').el,
      );
    } else {
      const g = start.normals.gen;
      const shape = new Dropdown<'bevel' | 'brightness' | 'both'>(
        [
          { value: 'bevel', label: 'Edges (a bevel)' },
          { value: 'brightness', label: 'Brightness' },
          { value: 'both', label: 'Edges and brightness' },
        ],
        g.source,
        (v) => preview((l) => (l.normals.gen.source = v)),
        180,
      );
      const slide = (label: string, key: 'bevel' | 'strength' | 'smooth', min: number, max: number, unit = '') =>
        sliderField(label, { min, max, step: 1, value: g[key], unit, onInput: (v) => preview((l) => (l.normals.gen[key] = v)) }).el;
      dlg.add(
        h('div', { class: 'form-hint' }, 'Worked out from the sprite as Filter › Pixel Art › Normal Map for 2D Lights does it. To light with a normal map of your own, put it on a layer and choose that layer in the panel.'),
        h('div', { class: 'form-row' }, h('label', {}, 'Shape from'), shape.el),
        slide('Bevel', 'bevel', 1, 32, 'px'),
        slide('Strength', 'strength', 1, 20),
        slide('Smooth', 'smooth', 0, 4, 'px'),
      );
    }
    dlg.button('Cancel', null);
    dlg.button('OK', true, { primary: true });
    const ok = await dlg.open();
    if (ok) commitLighting(d, before, 'Normal Map Options');
    else d.lighting = before;
    this.sync();
  }

  // ---------- controls ----------

  /** The controls below the picture; their ranges suit a document whose longer side is `s`. */
  private buildControls(s: number) {
    const chips = h('div', { class: 'lp-chips' });
    const add = iconButton('plus', 'Add a light (or double-click the picture)', () => this.addLight());
    add.classList.add('lp-add');
    const onOff = iconButton('eye', 'Turn the light off', () => this.toggleLight());
    const remove = iconButton('trash', 'Delete the light', () => this.removeLight());
    const color = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: 'Light color' } });
    color.addEventListener('click', () => void this.lightColor());
    const hexText = h('span', { class: 'lp-hex' });
    const num = (label: string, o: { min: number; max: number; step?: number; log?: boolean; unit: string; tip: string; set: (v: number, final: boolean) => void }) =>
      numberControl(label, { min: o.min, max: o.max, step: o.step ?? 1, log: o.log, value: o.min, unit: o.unit, tip: o.tip, onInput: (v) => o.set(v, false), onChange: (v) => o.set(v, true) });
    const prop = (label: string, key: 'intensity' | 'radius' | 'height', k = 1) => (v: number, final: boolean) => this.editLight(label, (p) => (p[key] = v / k), final);
    const intensity = num('Intensity', { min: 0, max: 400, step: 5, unit: '%', tip: 'How bright the light is', set: prop('Light Intensity', 'intensity', 100) });
    const radius = num('Radius', { min: 1, max: Math.max(64, Math.ceil(s * 4)), log: true, unit: 'px', tip: 'How far the light reaches: it fades to nothing there', set: prop('Light Radius', 'radius') });
    const height = num('Height', { min: 0, max: Math.max(32, Math.ceil(s * 2)), unit: 'px', tip: 'How high the light stands over the picture: a low light grazes the surface and brings out its bumps', set: prop('Light Height', 'height') });
    const ambColor = h('button', { class: 'swatch-btn', type: 'button', dataset: { tip: 'Ambient light color' } });
    ambColor.addEventListener('click', () => void this.ambientColor());
    const ambient = num('Ambient', { min: 0, max: 100, unit: '%', tip: 'The light that reaches everywhere, even where no light shines', set: (v, f) => this.edit('Ambient Level', 'ambient-level', (l) => (l.ambientLevel = v / 100), f) });
    ambient.el.insertBefore(ambColor, ambient.el.children[1]);
    const specular = num('Specular', { min: 0, max: 100, unit: '%', tip: 'Shiny highlights where a surface faces between the light and you', set: (v, f) => this.edit('Specular', 'specular', (l) => (l.specular = v / 100), f) });
    const bands = new Dropdown<number>(BANDS, 0, (v) => this.edit('Light Bands', undefined, (l) => (l.bands = v), true), 82);
    bands.el.dataset.tip = 'Light bands';
    bands.el.dataset.tipSub = 'Steps each light falls off in, as pixel art lights are drawn, rather than a smooth fade';
    const snap = checkbox('Snap to palette', false, (v) => this.edit(v ? 'Snap Light to Palette' : 'Free Light Colors', undefined, (l) => (l.snap = v), true), 'Lit colors snap to the nearest color of the palette (the file’s, or the Swatches panel’s)');
    const scope = new Dropdown<'frame' | 'all'>(
      [
        { value: 'frame', label: 'This frame' },
        { value: 'all', label: 'All frames' },
      ],
      'frame',
      () => {},
      96,
    );
    scope.el.dataset.tip = 'Bake the current frame, or every frame of the animation';
    const bake = button('Bake to New Layer', () => void runCommand(scope.value === 'all' && (this.doc?.frames.length ?? 0) > 1 ? 'light.bakeAll' : 'light.bake'), {
      small: true,
      icon: 'light',
      tip: 'Bake Light to New Layer: the lit sprite as pixels on a new layer. Nothing else here changes your pixels.',
    });
    bake.classList.add('lp-bake-btn');
    const lightGrid = h('div', { class: 'lp-grid' }, h('div', { class: 'opt' }, color, hexText), intensity.el, radius.el, height.el);
    this.controls.replaceChildren(
      h('div', { class: 'lp-lights' }, chips, h('span', { class: 'grow' }), add, onOff, remove),
      lightGrid,
      h('div', { class: 'lp-sep' }),
      h('div', { class: 'lp-grid' }, ambient.el, specular.el, h('div', { class: 'opt' }, h('span', { class: 'opt-label' }, 'Bands'), bands.el), snap.el),
      h('div', { class: 'lp-bake' }, bake, scope.el),
    );
    return { chips, chipIds: '', add, onOff, remove, color, hexText, intensity, radius, height, lightGrid, ambColor, ambient, bands, snap, specular, scope };
  }

  /** Brings everything up to date with the document: the controls now, the picture on the next frame. */
  private sync() {
    if (!panelVisible('light')) return;
    const d = this.doc;
    const l = this.current();
    this.empty.classList.toggle('hidden', !!d);
    this.bar.classList.toggle('hidden', !d);
    this.controls.classList.toggle('hidden', !d);
    if (!d || !l) {
      this.queue();
      return;
    }
    const size = `${d.id}|${d.width}x${d.height}`;
    if (!this.ui || this.builtFor !== size) {
      this.ui = this.buildControls(Math.max(d.width, d.height));
      this.builtFor = size;
    }
    const ui = this.ui;
    if (!l.lights.some((p) => p.id === this.selected)) this.selected = l.lights[0]?.id ?? null;
    const p = this.light(l);
    this.syncChips(l);
    ui.add.disabled = l.lights.length >= MAX_LIGHTS;
    ui.onOff.disabled = !p;
    ui.remove.disabled = !p;
    ui.onOff.classList.toggle('on', !!p && !p.on);
    ui.onOff.dataset.tip = p && !p.on ? 'Turn the light on' : 'Turn the light off';
    ui.lightGrid.classList.toggle('off', !p);
    if (p) {
      ui.color.style.background = p.color;
      ui.hexText.textContent = p.color.toUpperCase();
      ui.intensity.set(Math.round(p.intensity * 100));
      ui.radius.set(p.radius);
      ui.height.set(p.height);
    } else {
      ui.color.style.background = 'transparent';
      ui.hexText.textContent = '';
    }
    ui.ambColor.style.background = l.ambient;
    ui.ambient.set(Math.round(l.ambientLevel * 100));
    ui.bands.set(l.bands);
    ui.snap.set(l.snap);
    ui.specular.set(Math.round(l.specular * 100));
    ui.scope.el.classList.toggle('hidden', d.frames.length < 2);
    this.syncSource(d, l);
    this.queue();
  }

  /** The lights as chips to choose them by (made again only when lights come or go, so a double-click lands on one). */
  private syncChips(l: Lighting) {
    const ui = this.ui!;
    const ids = l.lights.map((q) => q.id).join(',');
    if (ids !== ui.chipIds) {
      ui.chipIds = ids;
      ui.chips.replaceChildren(
        ...l.lights.map((q, i) => {
          const chip = h('button', { class: 'lp-chip', type: 'button', tabIndex: -1, dataset: { id: q.id } }, String(i + 1));
          chip.addEventListener('click', () => this.select(q.id));
          chip.addEventListener('dblclick', () => void this.lightColor(q.id));
          chip.addEventListener('contextmenu', (e) => this.lightMenu(e, q.id));
          return chip;
        }),
      );
    }
    l.lights.forEach((q, i) => {
      const chip = ui.chips.children[i] as HTMLButtonElement;
      chip.style.background = q.color;
      chip.style.color = luma(parseHex(q.color) ?? WHITE) > 140 ? '#000' : '#fff';
      chip.classList.toggle('on', q.id === this.selected);
      chip.classList.toggle('off', !q.on);
      chip.dataset.tip = `Light ${i + 1}${q.on ? '' : ' (off)'}`;
      chip.dataset.tipSub = 'Click to set it up, double-click for its color. Drag it on the picture.';
    });
  }

  /** The normal map choices: worked out from the sprite, or any layer with pixels (top first, as the Layers panel lists them). */
  private syncSource(d: Doc, l: Lighting) {
    const choices: Choice<string>[] = [{ value: '', label: 'Generate from sprite' }];
    d.layers
      .filter(isRaster)
      .reverse()
      .forEach((x, i) => choices.push({ value: x.id, label: x.name || 'Layer', sep: i === 0 }));
    this.source.setChoices(choices);
    // a layer that was deleted counts as none (undoing the delete brings it back)
    this.source.set(normalLayerOf(d, l)?.id ?? '');
  }

  private lightMenu(e: MouseEvent, id: string) {
    const p = this.current()?.lights.find((q) => q.id === id);
    if (!p) return;
    this.select(id);
    contextMenu(e, [
      { label: 'Light Color…', icon: 'color', action: () => void this.lightColor(id) },
      { label: p.on ? 'Turn Off' : 'Turn On', icon: p.on ? 'eye-off' : 'eye', action: () => this.toggleLight(id) },
      { sep: true },
      { label: 'Delete Light', icon: 'trash', action: () => this.removeLight(id) },
    ]);
  }

  // ---------- the picture ----------

  /** Draws the picture again on the next animation frame (later after a slow one: see `cost`). */
  private queue() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      const wait = this.done + this.cost - performance.now();
      if (wait > 4) window.setTimeout(() => this.renderNow(), wait);
      else this.renderNow();
    });
  }

  private renderNow() {
    this.queued = false;
    const t0 = performance.now();
    this.render();
    this.done = performance.now();
    this.cost = this.done - t0;
  }

  /** The current frame's sprite and normals: kept while nothing they come from changes (lights moving, playback). */
  private inputs(d: Doc, l: Lighting): Inputs {
    if (this.cacheDoc !== d) {
      this.cache.clear();
      this.cacheDoc = d;
      this.pixelsDirty = true;
    }
    const i = d.frameIndex;
    const f = d.frames[i];
    const { w, h } = previewSize(d);
    const nl = normalLayerOf(d, l);
    const spriteKey = `${d.frameStamp(f.id)}|${w}x${h}|${nl?.id ?? ''}`;
    const normalsKey = nl ? `${nl.id}|${l.normals.flipY}` : JSON.stringify(l.normals.gen);
    let e = this.cache.get(f.id);
    this.cache.delete(f.id);
    if (!e || e.spriteKey !== spriteKey || this.pixelsDirty) {
      e = { spriteKey, normalsKey: '', sprite: spriteImage(d, i, l, w, h, true), normals: null };
      this.pixelsDirty = false;
    }
    if (e.normalsKey !== normalsKey) {
      e.normals = spriteNormals(d, i, l, e.sprite);
      e.normalsKey = normalsKey;
    }
    // the most recently used go last, and the oldest go first when there are too many
    this.cache.set(f.id, e);
    let total = 0;
    for (const x of this.cache.values()) total += x.sprite.width * x.sprite.height;
    for (const [id, x] of this.cache) {
      if (total <= CACHE_PIXELS || id === f.id) break;
      total -= x.sprite.width * x.sprite.height;
      this.cache.delete(id);
    }
    return e;
  }

  private render() {
    if (!panelVisible('light') || !this.view.clientWidth) return;
    const d = this.doc;
    if (!d) {
      this.cache.clear();
      this.cacheDoc = null;
      this.lit = null;
      this.paint(null, null);
      return;
    }
    const l = lightingOf(d);
    const { sprite, normals } = this.inputs(d, l);
    const { width: w, height: h } = sprite;
    const colors = l.snap ? lightColors(d) : null;
    this.snapKey = colors ? colors.join() : null;
    const img = lightImage(sprite, normals, l, { kx: w / d.width, ky: h / d.height, palette: colors ? toRGBs(colors) : null });
    if (!this.lit || this.lit.canvas.width !== w || this.lit.canvas.height !== h) this.lit = createCanvas(w, h);
    this.lit.ctx.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    this.paint(d, l);
  }

  private paint(d: Doc | null, l: Lighting | null) {
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const W = Math.round(c.clientWidth * dpr);
    const H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cssVar('--c-bg0') || '#111';
    ctx.fillRect(0, 0, W, H);
    if (!d || !l || !this.lit) {
      this.placeHandles(null);
      return;
    }
    // each pixel stretched by the document's pixel ratio, as on the canvas
    const rw = d.pixelRatio.w;
    const rh = d.pixelRatio.h;
    const fit = Math.min((W - 2 * MARGIN * dpr) / (d.width * rw), (H - 2 * MARGIN * dpr) / (d.height * rh));
    const z = settings.lightZoom;
    // whole device pixels per image pixel keep pixel art crisp
    const s = z > 0 ? Math.max(1, Math.round(z * dpr)) : fit >= 1 ? Math.floor(fit) : Math.max(fit, 0.01);
    const dw = Math.max(1, Math.round(d.width * s * rw));
    const dh = Math.max(1, Math.round(d.height * s * rh));
    const ox = Math.round((W - dw) / 2);
    const oy = Math.round((H - dh) / 2);
    ctx.fillStyle = checkerPattern(ctx, Math.max(4, Math.round(4 * dpr)), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(ox, oy, dw, dh);
    // a reduced copy of a big picture is smoothed back up; pixel art at its own size stays crisp
    ctx.imageSmoothingEnabled = s * Math.min(rw, rh) < 1 || this.lit.canvas.width !== d.width;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.lit.canvas, ox, oy, dw, dh);
    this.box = { x: ox / dpr, y: oy / dpr, sx: (s * rw) / dpr, sy: (s * rh) / dpr };
    this.placeHandles(l);
  }

  /**
   * The handles lights are dragged by, over the picture (kept inside the panel when a light stands beyond it), and a
   * ring round the chosen light where its light ends. They are elements over the picture, so it shows just the light.
   */
  private placeHandles(l: Lighting | null) {
    const lights = l?.lights ?? [];
    this.hint.classList.toggle('hidden', !l || lights.length > 0);
    const p = this.light(l);
    this.ring.classList.toggle('hidden', !p?.on);
    if (p?.on) {
      // the light's reach in document pixels: an ellipse when pixels aren't square
      const rx = Math.max(1, p.radius * this.box.sx);
      const ry = Math.max(1, p.radius * this.box.sy);
      this.ring.style.left = `${Math.round(this.box.x + p.x * this.box.sx - rx)}px`;
      this.ring.style.top = `${Math.round(this.box.y + p.y * this.box.sy - ry)}px`;
      this.ring.style.width = `${Math.round(2 * rx)}px`;
      this.ring.style.height = `${Math.round(2 * ry)}px`;
      this.ring.style.borderColor = p.color;
    }
    const ids = lights.map((p) => p.id).join(',');
    if (ids !== this.handleIds) {
      this.handleIds = ids;
      this.handles.replaceChildren(
        ...lights.map((p) => {
          const b = h('button', { class: 'lp-light', type: 'button', tabIndex: -1, dataset: { id: p.id } });
          b.addEventListener('pointerdown', (e) => this.grab(e, p.id));
          b.addEventListener('dblclick', () => void this.lightColor(p.id));
          b.addEventListener('contextmenu', (e) => this.lightMenu(e, p.id));
          return b;
        }),
      );
    }
    const W = this.view.clientWidth;
    const H = this.view.clientHeight;
    lights.forEach((p, i) => {
      const b = this.handles.children[i] as HTMLButtonElement;
      const x = Math.min(W - 6, Math.max(6, this.box.x + p.x * this.box.sx));
      const y = Math.min(H - 6, Math.max(6, this.box.y + p.y * this.box.sy));
      b.style.left = `${Math.round(x)}px`;
      b.style.top = `${Math.round(y)}px`;
      b.style.background = p.color;
      b.classList.toggle('sel', p.id === this.selected);
      b.classList.toggle('off', !p.on);
      b.dataset.tip = `Light ${i + 1}${p.on ? '' : ' (off)'}`;
      b.dataset.tipSub = 'Drag to move it, double-click for its color';
    });
  }

  /** A point of the panel's picture in document pixels. */
  private toDoc(e: MouseEvent): { x: number; y: number } {
    const r = this.view.getBoundingClientRect();
    return { x: Math.round((e.clientX - r.left - this.box.x) / this.box.sx), y: Math.round((e.clientY - r.top - this.box.y) / this.box.sy) };
  }

  /** Drags a light on the picture: one undo step for the whole drag. */
  private grab(e: PointerEvent, id: string) {
    const d = this.doc;
    if (e.button !== 0 || !d) return;
    e.preventDefault();
    e.stopPropagation();
    this.endGesture();
    this.select(id);
    const p0 = lightingOf(d).lights.find((p) => p.id === id);
    if (!p0) return;
    const before = cloneLighting(d.lighting);
    const r = this.view.getBoundingClientRect();
    // where on the handle it was taken, so it doesn't jump to the pointer
    const offX = e.clientX - r.left - (this.box.x + p0.x * this.box.sx);
    const offY = e.clientY - r.top - (this.box.y + p0.y * this.box.sy);
    const handle = e.currentTarget as HTMLElement;
    handle.classList.add('dragging');
    drag(
      e,
      (ev) => {
        // the light stays where it can be seen and taken again
        const cx = Math.min(r.width - 6, Math.max(6, ev.clientX - r.left - offX));
        const cy = Math.min(r.height - 6, Math.max(6, ev.clientY - r.top - offY));
        const x = Math.round((cx - this.box.x) / this.box.sx);
        const y = Math.round((cy - this.box.y) / this.box.sy);
        const next = cloneLighting(lightingOf(d));
        const p = next.lights.find((q) => q.id === id);
        if (!p || (p.x === x && p.y === y)) return;
        p.x = x;
        p.y = y;
        d.lighting = next;
        this.queue();
      },
      () => {
        handle.classList.remove('dragging');
        commitLighting(d, before, 'Move Light');
        this.sync();
      },
    );
  }
}
