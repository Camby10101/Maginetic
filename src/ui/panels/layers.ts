// Layers panel: thumbnails, visibility, masks, blend mode, opacity, locks, rename and drag reordering.
import type { App } from '../../app/app';
import { item, runCommand } from '../../app/commands';
import { ADJ_DEFS, ADJ_ORDER } from '../../core/adjust';
import { userDataTip } from '../../core/userdata';
import { checkerPattern } from '../../core/canvas';
import type { Doc } from '../../core/doc';
import { dropLayer, setCollapsed, toggleClip, visibleClipped } from '../../core/groupops';
import { ancestorsOf, childIndex, childrenOf, clipBase, depthOf, descendantsOf, hasTree, isInside, isShown, siblingAbove, siblingBelow, visibleRows } from '../../core/groups';
import { BLEND_MODES, GROUP_BLEND_MODES, isGroup, isRaster, maskOrigin, type BlendMode, type GroupLayer, type Layer } from '../../core/layer';
import { OpError, selectionFromLayer, toggleMask } from '../../core/ops';
import { anyEffect } from '../../core/effects';
import { editAdjustmentLayer } from '../dialogs/adjust';
import { layerEffectsDialog } from '../dialogs/effects';
import type { PanelContent } from '../dock';
import { cssVar, drag, h, reveal } from '../dom';
import { toast } from '../feedback';
import { icon } from '../icons';
import { contextMenu, openMenu, type MenuItem } from '../menu';
import { Dropdown, iconButton, numberControl } from '../widgets';
import { tilemapItems } from '../../app/tilemaps';
import { tilemapBadge } from './tileset';
import '../../styles/groups.css';

const TW = 36;
const TH = 28;
/** How far each level of groups indents the layers in it, in pixels. */
const INDENT = 14;
/** Where a row's indent starts: its padding, the eye and the gap after it. */
const LEAD = 33;
/** How near the line between two rows Alt+click clips (or releases) the upper layer, in pixels. */
const EDGE = 5;

const LAYER_BLENDS = BLEND_MODES.map((m) => ({ value: m.id, label: m.label, sep: m.sepBefore }));
const GROUP_BLENDS = GROUP_BLEND_MODES.map((m) => ({ value: m.id, label: m.label, sep: m.sepBefore }));

interface ThumbCache {
  version: number;
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
}

/** Where a layer dragged in the list lands: child position `pos` of `parent`, counted with the layer (dropLayer's way). */
interface Drop {
  parent: GroupLayer | null;
  pos: number;
  /** The group row it goes into (at the top), highlighted in place of a line. */
  into?: HTMLElement;
  /** The line: its height on screen, and where it starts in the list (indented to the level it drops at). */
  y: number;
  x: number;
}

/** A layer shown alone with Alt+click, per document, and the layers that were visible before (shown again after). */
type SoloRecord = { id: string; visible: Set<string> };
const soloed = new WeakMap<Doc, SoloRecord>();

/**
 * Ties what Alt+click recorded to the history step it just made: undoing the step puts back the record from before
 * it, and redoing it the one after. So after Ctrl+Z goes back to a layer shown alone, Alt+click on it still shows the
 * layers that were visible before, not all of them.
 */
function keepSoloWithHistory(doc: Doc, before: SoloRecord | undefined) {
  const after = soloed.get(doc);
  const entry = doc.history.entries[doc.history.index - 1];
  if (!entry || before === after) return;
  const put = (r: SoloRecord | undefined) => (r ? soloed.set(doc, r) : soloed.delete(doc));
  (entry.riders ??= []).push({ undo: () => put(before), redo: () => put(after), bytes: 0 });
}

/**
 * What showing a layer alone leaves alone: the layer with the groups around it (which must show for it to), and
 * what's inside it when it's a group (which keeps its own visibility).
 */
function soloParts(doc: Doc, l: Layer) {
  return { keep: new Set<Layer>([l, ...ancestorsOf(l)]), inner: new Set(descendantsOf(doc.layers, l)) };
}

export class LayersPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private list: HTMLDivElement;
  private blend: Dropdown<BlendMode>;
  /** Whether the blend list holds a group's modes (Pass Through first) right now. */
  private groupBlends = false;
  private opacity: ReturnType<typeof numberControl>;
  private lockBtn: HTMLButtonElement;
  private alphaBtn: HTMLButtonElement;
  private thumbs = new Map<string, ThumbCache>();
  private maskThumbs = new Map<string, ThumbCache>();
  private renderQueued = false;
  private thumbTimer = 0;
  private opacitySession = 0;
  private renaming = false;

  constructor(private app: App) {
    this.blend = new Dropdown<BlendMode>(
      LAYER_BLENDS,
      'normal',
      (v) => {
        const l = this.layer();
        if (l && l.blend !== v) this.doc()!.updateProps(l, { blend: v }, 'Blend Mode');
      },
      118,
    );
    this.blend.el.dataset.tip = 'Blend mode';
    this.opacity = numberControl('Opacity', {
      min: 0,
      max: 100,
      value: 100,
      unit: '%',
      inputWidth: 38,
      onInput: (v) => {
        const l = this.layer();
        if (l) this.doc()!.updateProps(l, { opacity: v / 100 }, 'Opacity', `opacity-${this.opacitySession}`);
      },
      onChange: () => {
        this.opacitySession++;
      },
    });
    this.lockBtn = iconButton('lock', 'Lock layer', () => {
      const l = this.layer();
      if (l) this.doc()!.updateProps(l, { locked: !l.locked }, l.locked ? 'Unlock Layer' : 'Lock Layer');
    });
    this.alphaBtn = iconButton('alpha', 'Lock transparent pixels', () => {
      const l = this.layer();
      if (l && isRaster(l)) this.doc()!.updateProps(l, { alphaLocked: !l.alphaLocked }, 'Lock Transparency');
    }, '/');
    const top = h('div', { class: 'layers-top' }, this.blend.el, this.opacity.el);
    const locks = h('div', { class: 'layers-locks' }, h('span', { class: 'opt-label' }, 'Lock'), this.lockBtn, this.alphaBtn);
    this.list = h('div', { class: 'layer-list', tabIndex: -1 });
    this.list.addEventListener('contextmenu', (e) => {
      if (e.target === this.list) contextMenu(e, [item('layer.new'), item('layer.newGroup'), item('layer.mergeVisible'), item('image.flatten')]);
    });
    // with Alt held over the line between two layers, the pointer shows that a click there clips the upper one
    this.list.addEventListener('pointermove', (e) => {
      const doc = this.doc();
      const pair = e.altKey && doc ? this.edgePair(doc, e) : null;
      this.list.classList.toggle('clip-edge', !!pair && siblingBelow(doc!.layers, pair.upper) === pair.lower);
    });
    this.list.addEventListener('pointerleave', () => this.list.classList.remove('clip-edge'));

    const adjBtn = iconButton('adjust', 'New adjustment layer', (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(this.adjMenu(), r.left, r.top - 4 - 22 * ADJ_ORDER.length, { minWidth: 200 });
    });
    const foot = h(
      'div',
      { class: 'layers-foot' },
      iconButton('mask', 'Add layer mask (from the selection if there is one)', () => void runCommand('layer.mask.auto')),
      adjBtn,
      iconButton('fx', 'Layer effects: outline, drop shadow, glow, color overlay', () => void runCommand('layer.effects')),
      h('span', { class: 'grow' }),
      iconButton('merge', 'Merge down', () => void runCommand('layer.mergeDown'), 'Mod+E'),
      iconButton('duplicate', 'Duplicate layer', () => void runCommand('layer.duplicate')),
      iconButton('folder-add', 'New group', () => void runCommand('layer.newGroup')),
      iconButton('plus', 'New layer', () => void runCommand('layer.new'), 'Mod+Shift+N'),
      iconButton('trash', 'Delete layer', () => void runCommand('layer.delete')),
    );
    this.el = h('div', { class: 'layers-panel' }, top, locks, this.list, foot);
    this.tools = [];

    const queue = () => this.queueRender();
    app.events.on('doc', queue);
    app.onDoc('layers', queue);
    app.onDoc('active', queue);
    app.onDoc('history', queue);
    // each frame has its own pixels, type and masks
    app.onDoc('frame', queue);
    app.onDoc('frames', queue);
    app.onDoc('pixels', () => this.queueThumbs());
    app.events.on('settings', () => {
      this.thumbs.clear();
      queue();
    });
    this.render();
  }

  private doc(): Doc | null {
    return this.app.doc;
  }

  private layer(): Layer | null {
    return this.app.doc?.active ?? null;
  }

  shown() {
    this.render();
  }

  private adjMenu(): MenuItem[] {
    return ADJ_ORDER.map((t) => item(`layer.adj.${t}`, { label: ADJ_DEFS[t].label.replace(/…$/, '') + '…', key: undefined }));
  }

  private queueRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (!this.renaming) this.render();
    });
  }

  private queueThumbs() {
    if (this.thumbTimer) return;
    this.thumbTimer = window.setTimeout(() => {
      this.thumbTimer = 0;
      this.refreshThumbs();
    }, 180);
  }

  /** Redraws thumbnails whose layer changed since they were drawn. */
  private refreshThumbs() {
    const doc = this.doc();
    if (!doc) return;
    for (const row of this.list.querySelectorAll<HTMLElement>('.layer-row')) {
      const l = doc.layerById(row.dataset.id ?? null);
      if (!l) continue;
      const t = row.querySelector<HTMLElement>('.lr-thumb');
      const m = row.querySelector<HTMLElement>('.lr-mask');
      if (t && isRaster(l)) {
        const c = this.thumb(doc, l);
        if (t.firstChild !== c) t.replaceChildren(c);
      }
      if (m && l.mask) {
        const c = this.maskThumb(doc, l);
        if (m.firstChild !== c) m.replaceChildren(c);
      }
    }
  }

  private thumbBox(doc: Doc) {
    const dpr = Math.max(1, Math.round(devicePixelRatio || 1));
    const s = Math.min(TW / doc.width, TH / doc.height);
    const w = Math.max(1, Math.round(doc.width * s));
    const hh = Math.max(1, Math.round(doc.height * s));
    return { dpr, s, w, h: hh };
  }

  private newThumbCanvas(w: number, hh: number, dpr: number) {
    const c = h('canvas');
    c.width = w * dpr;
    c.height = hh * dpr;
    c.style.width = `${w}px`;
    c.style.height = `${hh}px`;
    return c;
  }

  private thumb(doc: Doc, l: Layer & { canvas: HTMLCanvasElement; x: number; y: number }): HTMLCanvasElement {
    const box = this.thumbBox(doc);
    const hit = this.thumbs.get(l.id);
    if (hit && hit.version === l.version && hit.w === box.w && hit.h === box.h) return hit.canvas;
    const c = hit && hit.w === box.w && hit.h === box.h ? hit.canvas : this.newThumbCanvas(box.w, box.h, box.dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, 3 * box.dpr, cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(0, 0, c.width, c.height);
    const k = box.s * box.dpr;
    ctx.imageSmoothingEnabled = k < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.drawImage(l.canvas, l.x, l.y);
    this.thumbs.set(l.id, { version: l.version, w: box.w, h: box.h, canvas: c });
    return c;
  }

  private maskThumb(doc: Doc, l: Layer): HTMLCanvasElement {
    const box = this.thumbBox(doc);
    const hit = this.maskThumbs.get(l.id);
    if (hit && hit.version === l.version && hit.w === box.w && hit.h === box.h) return hit.canvas;
    const c = hit && hit.w === box.w && hit.h === box.h ? hit.canvas : this.newThumbCanvas(box.w, box.h, box.dpr);
    const ctx = c.getContext('2d')!;
    const m = l.mask!;
    const o = maskOrigin(l);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    const k = box.s * box.dpr;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(o.x, o.y, m.canvas.width, m.canvas.height);
    ctx.imageSmoothingEnabled = k < 1;
    ctx.filter = 'invert(1)';
    ctx.drawImage(m.canvas, o.x, o.y);
    ctx.filter = 'none';
    this.maskThumbs.set(l.id, { version: l.version, w: box.w, h: box.h, canvas: c });
    return c;
  }

  render() {
    const doc = this.doc();
    const l = this.layer();
    const on = !!(doc && l);
    this.el.classList.toggle('disabled', !doc);
    // a group's blend modes start with Pass Through
    if (isGroup(l) !== this.groupBlends) {
      this.groupBlends = isGroup(l);
      this.blend.setChoices(this.groupBlends ? GROUP_BLENDS : LAYER_BLENDS);
    }
    this.blend.set(l?.blend ?? 'normal');
    this.opacity.set(Math.round((l?.opacity ?? 1) * 100));
    this.lockBtn.classList.toggle('on', !!l?.locked);
    this.lockBtn.replaceChildren(icon(l?.locked ? 'lock' : 'unlock'));
    this.alphaBtn.classList.toggle('on', !!(l && isRaster(l) && l.alphaLocked));
    this.lockBtn.disabled = !on;
    this.alphaBtn.disabled = !on || !isRaster(l);
    if (!doc) {
      this.list.replaceChildren(h('div', { class: 'panel-empty' }, 'No document open'));
      return;
    }
    // forget thumbnails of layers that no longer exist
    const ids = new Set(doc.layers.map((x) => x.id));
    for (const k of this.thumbs.keys()) if (!ids.has(k)) this.thumbs.delete(k);
    for (const k of this.maskThumbs.keys()) if (!ids.has(k)) this.maskThumbs.delete(k);
    // top to bottom, leaving out what's inside closed groups; documents without groups or clipping keep plain rows
    const tree = hasTree(doc.layers);
    this.list.replaceChildren(...visibleRows(doc.layers).map((x) => this.row(doc, x, tree)));
    reveal(this.list.querySelector('.layer-row.active, .layer-row.holds-active'));
  }

  private row(doc: Doc, l: Layer, tree: boolean): HTMLElement {
    const active = doc.activeId === l.id;
    const group = isGroup(l);
    const eye = h('button', { class: `lr-eye${l.visible ? '' : ' off'}`, type: 'button', tabIndex: -1, dataset: { tip: l.visible ? 'Hide layer' : 'Show layer', tipSub: 'Alt+click: show only this layer (again: show the others)' } }, icon(l.visible ? 'eye' : 'eye-off'));
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.altKey) this.solo(doc, l);
      else doc.updateProps(l, { visible: !l.visible }, l.visible ? 'Hide Layer' : 'Show Layer');
    });
    const thumb = h('div', { class: `lr-thumb${active && !doc.editMask ? ' target' : ''}${group ? ' group' : ''}` });
    if (isRaster(l)) thumb.appendChild(this.thumb(doc, l));
    else thumb.append(icon(group ? 'folder' : 'adjust'));
    // clicks on the thumbnail and mask are handled in onRowDown: the row captures the pointer
    thumb.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (l.kind === 'adjustment') void editAdjustmentLayer(l);
    });
    let maskEl: HTMLElement | null = null;
    if (l.mask) {
      maskEl = h('div', {
        class: `lr-mask${active && doc.editMask ? ' target' : ''}${l.mask.enabled ? '' : ' off'}`,
        dataset: { tip: 'Layer mask', tipSub: 'Click to paint on the mask · Shift+click to turn it off/on' },
      }, this.maskThumb(doc, l));
    }
    // with groups about, every row gets a lead (a group's fold triangle), indented one step per group it's in,
    // and a clipped layer a ↳ mark on top
    let lead: HTMLElement | null = null;
    let clipMark: HTMLElement | null = null;
    if (tree) {
      lead = group ? this.fold(doc, l) : h('span', { class: 'lr-lead' });
      lead.style.marginLeft = `${depthOf(l) * INDENT}px`;
      const base = clipBase(doc.layers, l);
      if (base) clipMark = h('span', { class: 'lr-clip', dataset: { tip: `Clipped to "${base.name}"`, tipSub: 'Alt+click the line under it to release it' } }, icon('clip'));
    }
    // a clipping mask's base has its name underlined, as in Photoshop
    const isBase = tree && !l.clip && !!siblingAbove(doc.layers, l)?.clip;
    const name = h('div', { class: `lr-name${isBase ? ' lr-base' : ''}` }, l.name);
    name.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.rename(doc, l, name);
    });
    const flags = h('div', { class: 'lr-flags' });
    if (l.kind === 'text') flags.append(icon('text'));
    if (isRaster(l) && l.tilemap) flags.append(tilemapBadge(l));
    if (isRaster(l) && !l.animated && doc.frames.length > 1) {
      const pin = icon('pin');
      pin.classList.add('shared');
      pin.dataset.tip = 'Same on all frames';
      flags.append(pin);
    }
    if (isRaster(l) && l.alphaLocked) flags.append(icon('alpha'));
    if (l.reference) flags.append(h('span', { class: 'lr-ref', dataset: { tip: 'Reference layer', tipSub: 'Shows while you draw, never exports' } }, 'Ref'));
    if (l.locked) flags.append(icon('lock'));
    if (anyEffect(l.effects) && l.kind !== 'adjustment') {
      const fx = h('button', { class: 'lr-fx', type: 'button', tabIndex: -1, dataset: { tip: 'Layer effects', tipSub: 'Click to change them' } }, 'fx');
      fx.addEventListener('pointerdown', (e) => e.stopPropagation());
      fx.addEventListener('click', (e) => {
        e.stopPropagation();
        void layerEffectsDialog(l);
      });
      flags.append(fx);
    }
    const meta: string[] = [];
    // a group's own blend mode is Pass Through; anything else is worth showing
    if (l.blend !== (group ? 'pass-through' : 'normal')) meta.push((group ? GROUP_BLEND_MODES : BLEND_MODES).find((b) => b.id === l.blend)?.label ?? l.blend);
    if (l.opacity < 1) meta.push(`${Math.round(l.opacity * 100)}%`);
    if (isRaster(l) && l.celOpacity < 1) meta.push(`Cel ${Math.round(l.celOpacity * 100)}%`);
    const nameBox = h('div', { class: 'lr-text' }, name, meta.length ? h('div', { class: 'lr-meta' }, meta.join(' · ')) : null);
    // User Data shows in the tooltip, and its color as a stripe by the name
    const ud = userDataTip(l.data);
    if (ud) {
      nameBox.dataset.tip = l.name;
      nameBox.dataset.tipSub = ud;
    }
    if (l.data?.color) nameBox.style.boxShadow = `inset 3px 0 0 ${l.data.color.slice(0, 7)}`;
    const cls = ['layer-row'];
    if (active) cls.push('active');
    if (!l.visible) cls.push('hidden-layer');
    // a group around it is hidden: it doesn't show either
    else if (!isShown(l)) cls.push('in-hidden');
    if (group) cls.push('group-row');
    // the selected layer is folded away inside this group
    if (!active && group && l.collapsed && doc.active && isInside(doc.active, l)) cls.push('holds-active');
    const row = h('div', { class: cls.join(' '), dataset: { id: l.id } }, eye, lead, clipMark, thumb, maskEl, nameBox, flags);
    row.addEventListener('pointerdown', (e) => this.onRowDown(e, doc, l, row));
    row.addEventListener('contextmenu', (e) => {
      this.activate(doc, l, doc.editMask && !!l.mask);
      contextMenu(e, this.rowMenu(doc, l));
    });
    row.addEventListener('dblclick', () => {
      if (l.kind === 'adjustment') void editAdjustmentLayer(l);
      else this.rename(doc, l, name);
    });
    return row;
  }

  /** A group's disclosure triangle: shows or hides the layers in it (the group stays selected or not as it was). */
  private fold(doc: Doc, g: GroupLayer): HTMLElement {
    const b = h('button', { class: 'lr-fold', type: 'button', tabIndex: -1, dataset: { tip: g.collapsed ? 'Expand group' : 'Collapse group' } }, icon(g.collapsed ? 'chevron-right' : 'chevron-down'));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      setCollapsed(doc, g, !g.collapsed);
    });
    b.addEventListener('dblclick', (e) => e.stopPropagation());
    return b;
  }

  private activate(doc: Doc, l: Layer, mask: boolean) {
    doc.setActive(l.id);
    const want = mask && !!l.mask;
    if (doc.editMask !== want) {
      doc.editMask = want;
      doc.events.emit('active', undefined);
    }
    this.app.events.emit('options', this.app.tool.id);
  }

  /**
   * Alt+click on an eye, as in Photoshop: shows only this layer, and Alt+click on it again shows the layers that were
   * visible before. From one layer shown alone to another, the first state is kept. With no other layer visible to begin
   * with, it shows them all. The groups around the layer show with it, and a group's own layers keep their visibility.
   */
  private solo(doc: Doc, l: Layer) {
    const { keep, inner } = soloParts(doc, l);
    const others = doc.layers.filter((x) => !keep.has(x) && !inner.has(x));
    const anyOther = others.some((x) => x.visible);
    // what Alt+click recorded holds while the layer it showed alone is still the only one shown
    const rec = soloed.get(doc);
    const recLayer = rec ? doc.layerById(rec.id) : null;
    const recParts = recLayer ? soloParts(doc, recLayer) : null;
    const alone = rec && recParts && doc.layers.every((x) => recParts.inner.has(x) || x.visible === recParts.keep.has(x)) ? rec : null;
    if (alone?.id === l.id) {
      soloed.delete(doc);
      doc.structural('Show Other Layers', () => {
        for (const x of doc.layers) if (x !== l && !inner.has(x)) x.visible = alone.visible.has(x.id);
      }, 'eye');
      keepSoloWithHistory(doc, rec);
      return;
    }
    if (!alone && !anyOther) {
      soloed.delete(doc);
      // (a layer on its own in the document: nothing to show or hide)
      if (doc.layers.every((x) => x.visible)) return;
      doc.structural('Show All Layers', () => {
        for (const x of doc.layers) x.visible = true;
      }, 'eye');
      keepSoloWithHistory(doc, rec);
      return;
    }
    soloed.set(doc, { id: l.id, visible: alone?.visible ?? new Set(doc.layers.filter((x) => x.visible).map((x) => x.id)) });
    doc.structural('Show Only This Layer', () => {
      for (const x of others) x.visible = false;
      for (const x of keep) x.visible = true;
    }, 'eye');
    keepSoloWithHistory(doc, rec);
  }

  private rename(doc: Doc, l: Layer, nameEl: HTMLElement) {
    if (this.renaming) return;
    this.renaming = true;
    const input = h('input', { class: 'input lr-rename', type: 'text', value: l.name, spellcheck: false });
    nameEl.replaceChildren(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      this.renaming = false;
      const v = input.value.trim();
      if (ok && v && v !== l.name) doc.updateProps(l, { name: v }, 'Rename Layer');
      else this.render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** The two layers whose rows meet within EDGE pixels of the pointer, the upper one first. */
  private edgePair(doc: Doc, e: MouseEvent): { upper: Layer; lower: Layer } | null {
    const rows = [...this.list.querySelectorAll<HTMLElement>('.layer-row')];
    for (let i = 0; i + 1 < rows.length; i++) {
      if (Math.abs(e.clientY - rows[i].getBoundingClientRect().bottom) > EDGE) continue;
      const upper = doc.layerById(rows[i].dataset.id ?? null);
      const lower = doc.layerById(rows[i + 1].dataset.id ?? null);
      return upper && lower ? { upper, lower } : null;
    }
    return null;
  }

  /** Alt+click on the line between two layers, as in Photoshop: clips the upper one onto the lower, or releases it. */
  private clipAt(doc: Doc, { upper, lower }: { upper: Layer; lower: Layer }) {
    this.app.finishTool();
    if (siblingBelow(doc.layers, upper) !== lower) {
      toast('A layer clips onto the layer right below it in the same group.');
      return;
    }
    try {
      toggleClip(doc, upper);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  }

  /** Ctrl+click on a thumbnail, as in Photoshop: selects the layer's pixels (a group's: all of theirs), or its mask's. */
  private loadSelection(doc: Doc, l: Layer, mask: boolean) {
    this.app.finishTool();
    try {
      selectionFromLayer(doc, l, mask);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  }

  /**
   * Where the dragged layer `l` would land with the pointer at `ev`: on the line between two rows, at one of the
   * levels of groups that line runs between (picked by how far right the pointer is), or into a group when over the
   * middle of its row. null when that's inside the dragged group itself.
   */
  private dropAt(doc: Doc, l: Layer, ev: PointerEvent): Drop | null {
    const rows = [...this.list.querySelectorAll<HTMLElement>('.layer-row')];
    const layerOf = (r: HTMLElement) => doc.layerById(r.dataset.id ?? null);
    const inDragged = (g: Layer | null) => !!g && (g === l || isInside(g, l));
    let gap = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (ev.clientY >= r.bottom) continue;
      const g = layerOf(rows[i]);
      // a group's row: the middle half drops into it, the quarters above and below on the lines
      const band = isGroup(g) ? r.height / 4 : r.height / 2;
      if (isGroup(g) && ev.clientY >= r.top + band && ev.clientY < r.bottom - band) {
        return inDragged(g) ? null : { parent: g, pos: childrenOf(doc.layers, g).length, into: rows[i], y: 0, x: 0 };
      }
      gap = ev.clientY < r.top + band ? i : i + 1;
      break;
    }
    if (!rows.length) return null;
    const above = gap > 0 ? layerOf(rows[gap - 1]) : null;
    const below = gap < rows.length ? layerOf(rows[gap]) : null;
    const y = gap < rows.length ? rows[gap].getBoundingClientRect().top : rows[rows.length - 1].getBoundingClientRect().bottom;
    const at = (level: number) => (level > 0 ? LEAD + level * INDENT : 0);
    if (!above) return { parent: null, pos: childrenOf(doc.layers, null).length, y, x: 0 };
    // right under an open group's own row: the top of the group
    if (isGroup(above) && !above.collapsed && below?.parent === above) {
      return inDragged(above) ? null : { parent: above, pos: childrenOf(doc.layers, above).length, y, x: at(depthOf(above) + 1) };
    }
    const deep = depthOf(above);
    const level = Math.max(below ? depthOf(below) : 0, Math.min(deep, Math.floor((ev.clientX - this.list.getBoundingClientRect().left - LEAD) / INDENT)));
    // just below the row above, or below the group it's in at that level
    let x: Layer = above;
    for (let d = deep; d > level && x.parent; d--) x = x.parent;
    if (inDragged(x.parent)) return null;
    return { parent: x.parent, pos: childIndex(doc.layers, x), y, x: at(level) };
  }

  private onRowDown(e: PointerEvent, doc: Doc, l: Layer, row: HTMLElement) {
    if (e.button !== 0 || this.renaming) return;
    const downOn = e.target as HTMLElement;
    if (downOn.closest('.lr-eye, .lr-fold, input')) return;
    if (e.altKey) {
      const pair = this.edgePair(doc, e);
      if (pair) {
        e.preventDefault();
        this.clipAt(doc, pair);
        return;
      }
    }
    const startY = e.clientY;
    let dragging = false;
    let drop: Drop | null = null;
    let into: HTMLElement | null = null;
    const marker = h('div', { class: 'layer-drop' });
    const onMask = !!downOn.closest('.lr-mask');
    const onThumb = !onMask && !!downOn.closest('.lr-thumb');
    const shift = e.shiftKey;
    const mod = e.ctrlKey || e.metaKey;
    if (!onMask && !onThumb) this.activate(doc, l, doc.editMask && !!l.mask);
    drag(
      e,
      (ev) => {
        if (!dragging && Math.abs(ev.clientY - startY) > 4) {
          dragging = true;
          row.classList.add('dragging');
          this.list.appendChild(marker);
        }
        if (!dragging) return;
        drop = this.dropAt(doc, l, ev);
        if (into !== (drop?.into ?? null)) {
          into?.classList.remove('drop-into');
          into = drop?.into ?? null;
          into?.classList.add('drop-into');
        }
        const lr = this.list.getBoundingClientRect();
        marker.hidden = !drop || !!drop.into;
        if (drop && !drop.into) {
          marker.style.top = `${Math.round(drop.y - lr.top + this.list.scrollTop - 1)}px`;
          marker.style.left = `${drop.x}px`;
        }
        // scroll while dragging near the edges
        if (ev.clientY < lr.top + 16) this.list.scrollTop -= 8;
        else if (ev.clientY > lr.bottom - 16) this.list.scrollTop += 8;
      },
      () => {
        marker.remove();
        into?.classList.remove('drop-into');
        row.classList.remove('dragging');
        if (!dragging) {
          // a plain click: the thumbnail targets the layer, the mask targets the mask
          if (mod && (onThumb || onMask)) this.loadSelection(doc, l, onMask);
          else if (onMask && shift) toggleMask(doc, l);
          else if (onMask) this.activate(doc, l, true);
          else if (onThumb) this.activate(doc, l, false);
          return;
        }
        if (drop) dropLayer(doc, l, drop.parent, drop.pos);
      },
    );
  }

  private rowMenu(doc: Doc, l: Layer): MenuItem[] {
    const raster = isRaster(l);
    const group = isGroup(l);
    const items: MenuItem[] = [
      item('layer.properties', { label: 'Properties…' }),
      item('layer.duplicate', group ? { label: 'Duplicate Group' } : {}),
      item('layer.delete', group ? { label: 'Delete Group' } : {}),
      { sep: true },
    ];
    if (l.kind === 'adjustment') items.push(item('layer.editAdjustment'), { sep: true });
    else items.push(item('layer.effects'), { sep: true });
    items.push(item('layer.group'));
    if (group) items.push(item('layer.ungroup'));
    items.push(l.clip ? item('layer.unclip') : item('layer.clip'), { sep: true });
    if (l.mask) {
      items.push(
        item('layer.mask.toggle', { label: l.mask.enabled ? 'Disable Layer Mask' : 'Enable Layer Mask' }),
        item('layer.mask.invert'),
        item('layer.mask.apply'),
        item('layer.mask.delete'),
      );
    } else {
      items.push({
        label: 'Add Layer Mask',
        icon: 'mask',
        submenu: [item('layer.mask.reveal'), item('layer.mask.hide'), item('layer.mask.selection')],
      });
    }
    items.push({ sep: true }, item('layer.selectPixels'));
    if (raster && l.kind === 'text') items.push(item('layer.rasterize'));
    if (raster) items.push(item('anim.shared'), item('layer.reference'));
    if (raster) items.push(...tilemapItems());
    const merge = group ? 'Merge Group' : visibleClipped(doc, l).length ? 'Merge Clipping Mask' : 'Merge Down';
    items.push({ sep: true }, item('layer.mergeDown', { label: merge }), item('layer.mergeVisible'), item('image.flatten'));
    return items;
  }
}
