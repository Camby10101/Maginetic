// Layers panel: thumbnails, visibility, masks, blend mode, opacity, locks, rename and drag reordering.
import type { App } from '../../app/app';
import { item, runCommand } from '../../app/commands';
import { ADJ_DEFS, ADJ_ORDER } from '../../core/adjust';
import { checkerPattern } from '../../core/canvas';
import type { Doc } from '../../core/doc';
import { BLEND_MODES, isRaster, maskOrigin, type BlendMode, type Layer } from '../../core/layer';
import { toggleMask } from '../../core/ops';
import { editAdjustmentLayer } from '../dialogs/adjust';
import type { PanelContent } from '../dock';
import { cssVar, drag, h, reveal } from '../dom';
import { icon } from '../icons';
import { contextMenu, openMenu, type MenuItem } from '../menu';
import { Dropdown, iconButton, numberControl } from '../widgets';
import { tilemapItems } from '../../app/tilemaps';
import { tilemapBadge } from './tileset';

const TW = 36;
const TH = 28;

interface ThumbCache {
  version: number;
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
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

export class LayersPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private list: HTMLDivElement;
  private blend: Dropdown<BlendMode>;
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
      BLEND_MODES.map((m) => ({ value: m.id, label: m.label, sep: m.sepBefore })),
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
      if (e.target === this.list) contextMenu(e, [item('layer.new'), item('layer.mergeVisible'), item('image.flatten')]);
    });

    const adjBtn = iconButton('adjust', 'New adjustment layer', (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(this.adjMenu(), r.left, r.top - 4 - 22 * ADJ_ORDER.length, { minWidth: 200 });
    });
    const foot = h(
      'div',
      { class: 'layers-foot' },
      iconButton('mask', 'Add layer mask (from the selection if there is one)', () => void runCommand('layer.mask.auto')),
      adjBtn,
      h('span', { class: 'grow' }),
      iconButton('merge', 'Merge down', () => void runCommand('layer.mergeDown'), 'Mod+E'),
      iconButton('duplicate', 'Duplicate layer', () => void runCommand('layer.duplicate')),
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
    const rows: HTMLElement[] = [];
    for (let i = doc.layers.length - 1; i >= 0; i--) rows.push(this.row(doc, doc.layers[i], i));
    this.list.replaceChildren(...rows);
    reveal(this.list.querySelector('.layer-row.active'));
  }

  private row(doc: Doc, l: Layer, index: number): HTMLElement {
    const active = doc.activeId === l.id;
    const eye = h('button', { class: `lr-eye${l.visible ? '' : ' off'}`, type: 'button', tabIndex: -1, dataset: { tip: l.visible ? 'Hide layer' : 'Show layer', tipSub: 'Alt+click: show only this layer (again: show the others)' } }, icon(l.visible ? 'eye' : 'eye-off'));
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.altKey) this.solo(doc, l);
      else doc.updateProps(l, { visible: !l.visible }, l.visible ? 'Hide Layer' : 'Show Layer');
    });
    const thumb = h('div', { class: `lr-thumb${active && !doc.editMask ? ' target' : ''}` });
    if (isRaster(l)) thumb.appendChild(this.thumb(doc, l));
    else thumb.append(icon('adjust'));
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
    const name = h('div', { class: 'lr-name' }, l.name);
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
    const meta: string[] = [];
    if (l.blend !== 'normal') meta.push(BLEND_MODES.find((b) => b.id === l.blend)?.label ?? l.blend);
    if (l.opacity < 1) meta.push(`${Math.round(l.opacity * 100)}%`);
    if (isRaster(l) && l.celOpacity < 1) meta.push(`Cel ${Math.round(l.celOpacity * 100)}%`);
    const nameBox = h('div', { class: 'lr-text' }, name, meta.length ? h('div', { class: 'lr-meta' }, meta.join(' · ')) : null);
    const row = h('div', { class: `layer-row${active ? ' active' : ''}${l.visible ? '' : ' hidden-layer'}`, dataset: { id: l.id } }, eye, thumb, maskEl, nameBox, flags);
    row.addEventListener('pointerdown', (e) => this.onRowDown(e, doc, l, index, row));
    row.addEventListener('contextmenu', (e) => {
      this.activate(doc, l, doc.editMask && !!l.mask);
      contextMenu(e, this.rowMenu(l));
    });
    row.addEventListener('dblclick', () => {
      if (l.kind === 'adjustment') void editAdjustmentLayer(l);
      else this.rename(doc, l, name);
    });
    return row;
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
   * with, it shows them all.
   */
  private solo(doc: Doc, l: Layer) {
    const others = doc.layers.filter((x) => x !== l);
    const anyOther = others.some((x) => x.visible);
    // what Alt+click recorded holds while the layer it showed alone is still the only one shown
    const rec = soloed.get(doc);
    const alone = rec && !doc.layers.some((x) => x.visible !== (x.id === rec.id)) ? rec : null;
    if (alone?.id === l.id) {
      soloed.delete(doc);
      doc.structural('Show Other Layers', () => {
        for (const x of others) x.visible = alone.visible.has(x.id);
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
      l.visible = true;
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

  private onRowDown(e: PointerEvent, doc: Doc, l: Layer, index: number, row: HTMLElement) {
    if (e.button !== 0 || this.renaming) return;
    if ((e.target as HTMLElement).closest('.lr-eye, input')) return;
    const startY = e.clientY;
    let dragging = false;
    let target = -1;
    const n = doc.layers.length;
    const fromDisplay = n - 1 - index;
    const marker = h('div', { class: 'layer-drop' });
    const rowsNow = () => [...this.list.querySelectorAll<HTMLElement>('.layer-row')];
    const downOn = e.target as HTMLElement;
    const onMask = !!downOn.closest('.lr-mask');
    const onThumb = !onMask && !!downOn.closest('.lr-thumb');
    const shift = e.shiftKey;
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
        const rows = rowsNow();
        const lr = this.list.getBoundingClientRect();
        let p = rows.length;
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i].getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) {
            p = i;
            break;
          }
        }
        target = p;
        const ref = rows[Math.min(p, rows.length - 1)].getBoundingClientRect();
        const y = p < rows.length ? ref.top : ref.bottom;
        marker.style.top = `${Math.round(y - lr.top + this.list.scrollTop - 1)}px`;
        // scroll while dragging near the edges
        if (ev.clientY < lr.top + 16) this.list.scrollTop -= 8;
        else if (ev.clientY > lr.bottom - 16) this.list.scrollTop += 8;
      },
      () => {
        marker.remove();
        row.classList.remove('dragging');
        if (!dragging) {
          // a plain click: the thumbnail targets the layer, the mask targets the mask
          if (onMask && shift) toggleMask(doc, l);
          else if (onMask) this.activate(doc, l, true);
          else if (onThumb) this.activate(doc, l, false);
          return;
        }
        if (target < 0) return;
        const finalDisplay = target > fromDisplay ? target - 1 : target;
        const to = n - 1 - finalDisplay;
        if (to !== index) doc.moveLayer(l, to);
      },
    );
  }

  private rowMenu(l: Layer): MenuItem[] {
    const raster = isRaster(l);
    const items: MenuItem[] = [
      item('layer.properties', { label: 'Rename…' }),
      item('layer.duplicate'),
      item('layer.delete'),
      { sep: true },
    ];
    if (!raster) items.push(item('layer.editAdjustment'), { sep: true });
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
    items.push({ sep: true }, item('layer.mergeDown'), item('layer.mergeVisible'), item('image.flatten'));
    return items;
  }
}
