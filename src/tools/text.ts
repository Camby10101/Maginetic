// Type tool: click to add text, click a type layer to edit it. Text is edited in place
// through a transparent textarea laid exactly over the rendered layer.
import type { App } from '../app/app';
import { saveSettings, toolOptions } from '../app/settings';
import { createCanvas } from '../core/canvas';
import { parseHex, toHex } from '../core/color';
import type { Doc } from '../core/doc';
import { isShown, lockedBy, placeAbove } from '../core/groups';
import { FnEntry } from '../core/history';
import { isRaster, RasterLayer, type LayerMask, type TextStyle } from '../core/layer';
import { ensureFont, fontString, FONTS, layerTextAnchor, layoutText, renderText } from '../core/text';
import { MAX_OUTLINE, MAX_SHADOW_OFFSET } from '../core/textfx';
import { pickColor } from '../ui/colorpicker';
import { h } from '../ui/dom';
import type { CanvasView } from '../view/view';
import { Tool, type OptSpec, type ToolPointer } from './tool';

interface TextState {
  name: string;
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  kind: 'raster' | 'text';
  text: TextStyle | null;
  /** The mask moves with the text's canvas (an outline makes it bigger), so it is part of the state. */
  mask: LayerMask | null;
}

const snapshot = (l: RasterLayer): TextState => ({ name: l.name, canvas: l.canvas, x: l.x, y: l.y, kind: l.kind, text: l.text ? { ...l.text, color: { ...l.text.color } } : null, mask: l.mask });

function restore(doc: Doc, l: RasterLayer, s: TextState) {
  l.name = s.name;
  l.setCanvas(s.canvas, s.x, s.y, s.mask);
  l.kind = s.kind;
  l.text = s.text ? { ...s.text, color: { ...s.text.color } } : null;
  doc.structureChanged();
}

/** The outline and shadow settings: they go onto the layer together, so it gets the colours the bar shows. */
const FX_KEYS = ['outline', 'outlineColor', 'shadow', 'shadowX', 'shadowY', 'shadowColor'];

const IDLE_HINT = 'Click to add text, or click a type layer to edit it. Esc or Ctrl+Enter finishes.';
const TYPING_HINT = 'Typing. Esc or Ctrl+Enter finishes; clicking outside the text also commits it.';

export class TextTool extends Tool {
  readonly id = 'text';
  readonly name = 'Type';
  readonly icon = 'text';
  readonly group = 'text';
  hint = IDLE_HINT;
  cursor = 'text';
  opts: Record<string, any> = toolOptions('text', { font: 'Arial', size: 48, bold: false, italic: false, align: 'left' as 'left' | 'center' | 'right', antialias: true, lineHeight: 1.2, letterSpacing: 0, outline: 0, outlineColor: '#000000', shadow: false, shadowX: 1, shadowY: 1, shadowColor: '#000000' });
  private edit: { doc: Doc; layer: RasterLayer; before: TextState | null; anchor: { x: number; y: number }; index: number; mask: { mask: LayerMask; x: number; y: number } | null } | null = null;
  private swatches = new Map<string, HTMLButtonElement>();
  private area: HTMLTextAreaElement | null = null;
  private offView: (() => void) | null = null;
  private offColors: (() => void) | null = null;

  constructor(app: App) {
    super(app);
  }

  options(): OptSpec[] {
    return [
      { type: 'select', key: 'font', options: FONTS.map((f) => ({ value: f, label: f })), width: 150, tip: 'Font' },
      { type: 'number', key: 'size', label: 'Size', min: 1, max: 1000, unit: 'px', log: true },
      { type: 'toggle', key: 'bold', icon: 'bold', tip: 'Bold' },
      { type: 'toggle', key: 'italic', icon: 'italic', tip: 'Italic' },
      { type: 'seg', key: 'align', options: [
        { value: 'left', icon: 'align-left', tip: 'Align left' },
        { value: 'center', icon: 'align-center', tip: 'Center' },
        { value: 'right', icon: 'align-right', tip: 'Align right' },
      ] },
      { type: 'sep' },
      { type: 'number', key: 'lineHeight', label: 'Leading', min: 0.5, max: 4, step: 0.05 },
      { type: 'number', key: 'letterSpacing', label: 'Tracking', min: -50, max: 200, unit: 'px' },
      { type: 'check', key: 'antialias', label: 'Smooth', tip: 'Turn off for crisp pixel text' },
      { type: 'sep' },
      { type: 'number', key: 'outline', label: 'Outline', min: 0, max: MAX_OUTLINE, unit: 'px', tip: 'Draw an outline this wide around the letters (0 for none)' },
      { type: 'custom', render: () => this.swatch('outlineColor', 'Outline Color', 'Pick the outline color') },
      { type: 'check', key: 'shadow', label: 'Shadow', tip: 'Add a drop shadow under the letters' },
      ...(this.opts.shadow
        ? ([
            { type: 'custom', render: () => this.swatch('shadowColor', 'Shadow Color', 'Pick the shadow color') },
            { type: 'number', key: 'shadowX', label: 'X', min: -MAX_SHADOW_OFFSET, max: MAX_SHADOW_OFFSET, unit: 'px', tip: 'Move the shadow left or right' },
            { type: 'number', key: 'shadowY', label: 'Y', min: -MAX_SHADOW_OFFSET, max: MAX_SHADOW_OFFSET, unit: 'px', tip: 'Move the shadow up or down' },
          ] as OptSpec[])
        : []),
    ];
  }

  /** A colour button for the outline or shadow, in the options bar. */
  private swatch(key: 'outlineColor' | 'shadowColor', title: string, tip: string): HTMLElement {
    const b = h('button', { class: 'swatch-btn', type: 'button', tabIndex: -1, dataset: { tip } });
    b.style.background = this.opts[key];
    b.addEventListener('click', async () => {
      const before = String(this.opts[key]);
      const c = await pickColor(parseHex(before) ?? { r: 0, g: 0, b: 0 }, title, (live) => this.setColor(key, toHex(live)));
      this.setColor(key, c ? toHex(c) : before);
      this.area?.focus();
    });
    this.swatches.set(key, b);
    return h('div', { class: 'opt' }, b);
  }

  private setColor(key: 'outlineColor' | 'shadowColor', v: string) {
    if (this.opts[key] !== v) {
      this.opts[key] = v;
      saveSettings();
      this.applyOption(key);
    }
    this.paintSwatches();
  }

  private paintSwatches() {
    for (const [k, b] of this.swatches) b.style.background = this.opts[k];
  }

  get busy() {
    return this.edit !== null;
  }

  private styleFromOpts(): TextStyle {
    const o = this.opts;
    return {
      text: '',
      font: o.font,
      size: o.size,
      bold: o.bold,
      italic: o.italic,
      color: { ...this.app.fg },
      align: o.align,
      lineHeight: o.lineHeight,
      letterSpacing: o.letterSpacing,
      antialias: o.antialias,
      outline: o.outline,
      outlineColor: o.outlineColor,
      shadow: o.shadow,
      shadowX: o.shadowX,
      shadowY: o.shadowY,
      shadowColor: o.shadowColor,
    };
  }

  down(p: ToolPointer) {
    const doc = this.doc;
    if (!doc) return;
    this.pressed = false;
    if (this.edit) {
      this.commit();
      return;
    }
    // edit an existing type layer under the pointer
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const l = doc.layers[i];
      if (!isRaster(l) || l.kind !== 'text' || !l.text || !isShown(l)) continue;
      const b = l.bounds();
      if (p.x >= b.x && p.y >= b.y && p.x < b.x + b.w && p.y < b.y + b.h) {
        if (lockedBy(l)) return;
        doc.setActive(l.id);
        this.startEdit(doc, l, false);
        return;
      }
    }
    const style = this.styleFromOpts();
    const layer = new RasterLayer('Text', 1, 1);
    layer.kind = 'text';
    layer.text = style;
    const anchorY = p.y - (style.size * style.lineHeight) / 2;
    const r = renderText(style, p.x, anchorY);
    layer.setCanvas(r.canvas, r.x, r.y, null);
    // just above the active layer, as a new layer goes (into an open group, inside a clipping mask)
    const place = placeAbove(doc.layers, doc.active);
    layer.parent = place.parent;
    layer.clip = place.clip;
    const at = place.index;
    doc.layers.splice(at, 0, layer);
    doc.activeId = layer.id;
    doc.editMask = false;
    doc.structureChanged();
    doc.events.emit('active', undefined);
    this.startEdit(doc, layer, true, { x: p.x, y: anchorY });
  }

  private startEdit(doc: Doc, layer: RasterLayer, isNew: boolean, anchor?: { x: number; y: number }) {
    const s = layer.text!;
    // the options bar shows the layer's settings while editing
    Object.assign(this.opts, { font: s.font, size: s.size, bold: s.bold, italic: s.italic, align: s.align, antialias: s.antialias, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing });
    // a layer without an outline or shadow keeps the bar's colours, ready for when one is turned on
    const o = this.opts;
    Object.assign(o, { outline: s.outline ?? 0, outlineColor: s.outlineColor ?? o.outlineColor, shadow: !!s.shadow, shadowX: s.shadowX ?? o.shadowX, shadowY: s.shadowY ?? o.shadowY, shadowColor: s.shadowColor ?? o.shadowColor });
    this.app.events.emit('options', this.id);
    this.paintSwatches();
    this.edit = {
      doc,
      layer,
      before: isNew ? null : snapshot(layer),
      anchor: anchor ?? layerTextAnchor(s, layer.canvas, layer.x, layer.y),
      index: doc.indexOf(layer),
      mask: layer.mask ? { mask: layer.mask, x: layer.x, y: layer.y } : null,
    };
    const area = h('textarea', { class: 'text-editor', spellcheck: false, wrap: 'off' });
    area.value = s.text;
    area.addEventListener('input', () => this.rerender());
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        this.commit();
      }
    });
    area.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.view.layerHost.appendChild(area);
    this.area = area;
    this.place();
    this.offView = this.app.events.on('view', () => this.place());
    this.offColors = this.app.events.on('colors', () => {
      if (!this.edit) return;
      this.edit.layer.text!.color = { ...this.app.fg };
      this.rerender();
    });
    void ensureFont(s).then(() => this.rerender());
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });
    this.hint = TYPING_HINT;
    this.app.status(this.hint);
  }

  /** Re-renders the layer from the textarea and current options. */
  private rerender() {
    const e = this.edit;
    if (!e || !this.area) return;
    const s = e.layer.text!;
    s.text = this.area.value;
    const r = renderText(s, e.anchor.x, e.anchor.y);
    e.layer.setCanvas(r.canvas, r.x, r.y, this.movedMask(r.canvas, r.x, r.y));
    e.layer.name = s.text.trim() ? s.text.trim().split('\n')[0].slice(0, 32) : 'Text';
    e.doc.structureChanged();
    this.place();
  }

  /**
   * The mask as it was when editing began, laid onto the text's new canvas: it stays where it was
   * on the page, and room the text has grown into is revealed, as when a layer grows.
   */
  private movedMask(c: HTMLCanvasElement, x: number, y: number): LayerMask | null {
    const e = this.edit!;
    const cur = e.layer.mask;
    const b = e.mask;
    if (!b || !cur) return cur;
    const fits = (m: LayerMask, mx: number, my: number) => mx === x && my === y && m.canvas.width === c.width && m.canvas.height === c.height;
    if (fits(b.mask, b.x, b.y)) return b.mask;
    if (fits(cur, e.layer.x, e.layer.y)) return cur;
    const m = createCanvas(c.width, c.height);
    m.ctx.fillStyle = '#000';
    m.ctx.fillRect(0, 0, c.width, c.height);
    m.ctx.clearRect(b.x - x, b.y - y, b.mask.canvas.width, b.mask.canvas.height);
    m.ctx.drawImage(b.mask.canvas, b.x - x, b.y - y);
    return { canvas: m.canvas, ctx: m.ctx, enabled: cur.enabled };
  }

  /** Positions the textarea over the text in screen space. */
  private place() {
    const e = this.edit;
    const a = this.area;
    if (!e || !a) return;
    const s = e.layer.text!;
    // sized by the height a pixel shows at, then stretched across to the pixel ratio's width
    const z = this.view.zy;
    const L = layoutText(s);
    const left = s.align === 'left' ? e.anchor.x : s.align === 'center' ? e.anchor.x - L.width / 2 : e.anchor.x - L.width;
    const p = this.view.toScreen(left, e.anchor.y);
    a.style.font = fontString(s, z);
    a.style.lineHeight = `${s.size * s.lineHeight * z}px`;
    a.style.letterSpacing = `${s.letterSpacing * z}px`;
    a.style.textAlign = s.align;
    a.style.left = `${Math.round(p.x) - 2}px`;
    a.style.top = `${Math.round(p.y)}px`;
    const stretch = this.view.zx / z;
    a.style.transformOrigin = '0 0';
    a.style.transform = stretch === 1 ? '' : `scaleX(${stretch})`;
    a.style.width = `${Math.ceil(L.width * z) + Math.max(12, s.size * z * 0.6)}px`;
    a.style.height = `${Math.ceil(L.height * z) + 2}px`;
    if (s.align !== 'left') {
      const extra = Math.max(12, s.size * z * 0.6) * stretch;
      a.style.left = `${Math.round(p.x) - 2 - (s.align === 'center' ? extra / 2 : extra)}px`;
    }
  }

  optionChanged(key: string) {
    this.applyOption(key);
    this.area?.focus();
  }

  /** Puts a changed option onto the layer being edited. */
  private applyOption(key: string) {
    const e = this.edit;
    if (!e) return;
    const s = e.layer.text!;
    (s as unknown as Record<string, unknown>)[key] = this.opts[key];
    if (FX_KEYS.includes(key)) for (const k of FX_KEYS) (s as unknown as Record<string, unknown>)[k] = this.opts[k];
    if (key === 'align') {
      // keep the text where it is when the alignment changes
      const L = layoutText(s);
      const left = e.layer.x + L.pad;
      e.anchor.x = s.align === 'left' ? left : s.align === 'center' ? left + L.width / 2 : left + L.width;
    }
    void ensureFont(s).then(() => this.rerender());
    this.rerender();
  }

  overlay(ctx: CanvasRenderingContext2D, view: CanvasView) {
    const e = this.edit;
    if (!e) return;
    const b = view.docRectToScreen(e.layer.bounds());
    ctx.save();
    ctx.strokeStyle = 'rgba(120,160,255,0.9)';
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w), Math.round(b.h));
    ctx.restore();
  }

  private teardown() {
    this.hint = IDLE_HINT;
    this.area?.remove();
    this.area = null;
    this.offView?.();
    this.offColors?.();
    this.offView = null;
    this.offColors = null;
    this.edit = null;
    this.view.requestOverlay();
  }

  commit(): boolean {
    const e = this.edit;
    if (!e) return false;
    this.rerender();
    const { doc, layer, before } = e;
    this.teardown();
    const empty = !layer.text!.text.trim();
    if (empty) {
      // an empty new layer disappears; an emptied old one keeps its history
      if (!before) {
        const i = doc.indexOf(layer);
        if (i >= 0) doc.layers.splice(i, 1);
        doc.activeId = doc.layers[Math.max(0, i - 1)]?.id ?? null;
        doc.structureChanged();
        doc.events.emit('active', undefined);
        return true;
      }
    }
    const after = snapshot(layer);
    if (!before) {
      const index = doc.indexOf(layer);
      doc.history.push(
        new FnEntry(
          'Type Layer',
          () => {
            const i = doc.indexOf(layer);
            if (i >= 0) doc.layers.splice(i, 1);
            if (doc.activeId === layer.id) doc.activeId = doc.layers[Math.max(0, i - 1)]?.id ?? null;
            doc.structureChanged();
            doc.events.emit('active', undefined);
          },
          () => {
            doc.layers.splice(Math.min(index, doc.layers.length), 0, layer);
            restore(doc, layer, after);
            doc.activeId = layer.id;
            doc.events.emit('active', undefined);
          },
          0,
          'text',
        ),
      );
    } else if (before.text?.text !== after.text?.text || JSON.stringify(before.text) !== JSON.stringify(after.text) || before.x !== after.x || before.y !== after.y) {
      doc.history.push(new FnEntry('Edit Type', () => restore(doc, layer, before), () => restore(doc, layer, after), 0, 'text'));
    }
    return true;
  }

  cancel(): boolean {
    const e = this.edit;
    if (!e) return false;
    const { doc, layer, before } = e;
    this.teardown();
    if (!before) {
      const i = doc.indexOf(layer);
      if (i >= 0) doc.layers.splice(i, 1);
      doc.activeId = doc.layers[Math.max(0, i - 1)]?.id ?? null;
      doc.events.emit('active', undefined);
      doc.structureChanged();
    } else restore(doc, layer, before);
    return true;
  }

  deactivate() {
    this.commit();
  }
}
