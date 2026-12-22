// Type tool: click to add text, click a type layer to edit it. Text is edited in place
// through a transparent textarea laid exactly over the rendered layer.
import type { App } from '../app/app';
import { toolOptions } from '../app/settings';
import type { Doc } from '../core/doc';
import { FnEntry } from '../core/history';
import { isRaster, RasterLayer, type TextStyle } from '../core/layer';
import { ensureFont, fontString, FONTS, layoutText, renderText, textAnchor } from '../core/text';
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
}

const snapshot = (l: RasterLayer): TextState => ({ name: l.name, canvas: l.canvas, x: l.x, y: l.y, kind: l.kind, text: l.text ? { ...l.text, color: { ...l.text.color } } : null });

function restore(doc: Doc, l: RasterLayer, s: TextState) {
  l.name = s.name;
  l.setCanvas(s.canvas, s.x, s.y, l.mask);
  l.kind = s.kind;
  l.text = s.text ? { ...s.text, color: { ...s.text.color } } : null;
  doc.structureChanged();
}

const IDLE_HINT = 'Click to add text, or click a type layer to edit it. Esc or Ctrl+Enter finishes.';
const TYPING_HINT = 'Typing. Esc or Ctrl+Enter finishes; clicking outside the text also commits it.';

export class TextTool extends Tool {
  readonly id = 'text';
  readonly name = 'Type';
  readonly icon = 'text';
  readonly group = 'text';
  hint = IDLE_HINT;
  cursor = 'text';
  opts: Record<string, any> = toolOptions('text', { font: 'Arial', size: 48, bold: false, italic: false, align: 'left' as 'left' | 'center' | 'right', antialias: true, lineHeight: 1.2, letterSpacing: 0 });
  private edit: { doc: Doc; layer: RasterLayer; before: TextState | null; anchor: { x: number; y: number }; index: number } | null = null;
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
    ];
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
      if (!isRaster(l) || l.kind !== 'text' || !l.text || !l.visible) continue;
      const b = l.bounds();
      if (p.x >= b.x && p.y >= b.y && p.x < b.x + b.w && p.y < b.y + b.h) {
        if (l.locked) return;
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
    const at = doc.active ? doc.indexOf(doc.active) + 1 : doc.layers.length;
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
    this.app.events.emit('options', this.id);
    this.edit = {
      doc,
      layer,
      before: isNew ? null : snapshot(layer),
      anchor: anchor ?? textAnchor(s, layer.x, layer.y),
      index: doc.indexOf(layer),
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
    e.layer.setCanvas(r.canvas, r.x, r.y, e.layer.mask);
    e.layer.name = s.text.trim() ? s.text.trim().split('\n')[0].slice(0, 32) : 'Text';
    e.doc.structureChanged();
    this.place();
  }

  /** Positions the textarea over the text in screen space. */
  private place() {
    const e = this.edit;
    const a = this.area;
    if (!e || !a) return;
    const s = e.layer.text!;
    const z = this.view.zoom;
    const L = layoutText(s);
    const left = s.align === 'left' ? e.anchor.x : s.align === 'center' ? e.anchor.x - L.width / 2 : e.anchor.x - L.width;
    const p = this.view.toScreen(left, e.anchor.y);
    a.style.font = fontString(s, z);
    a.style.lineHeight = `${s.size * s.lineHeight * z}px`;
    a.style.letterSpacing = `${s.letterSpacing * z}px`;
    a.style.textAlign = s.align;
    a.style.left = `${Math.round(p.x) - 2}px`;
    a.style.top = `${Math.round(p.y)}px`;
    a.style.width = `${Math.ceil(L.width * z) + Math.max(12, s.size * z * 0.6)}px`;
    a.style.height = `${Math.ceil(L.height * z) + 2}px`;
    if (s.align !== 'left') {
      const extra = Math.max(12, s.size * z * 0.6);
      a.style.left = `${Math.round(p.x) - 2 - (s.align === 'center' ? extra / 2 : extra)}px`;
    }
  }

  optionChanged(key: string) {
    const e = this.edit;
    if (!e) return;
    const s = e.layer.text!;
    (s as unknown as Record<string, unknown>)[key] = this.opts[key];
    if (key === 'align') {
      // keep the text where it is when the alignment changes
      const L = layoutText(s);
      const left = e.layer.x + L.pad;
      e.anchor.x = s.align === 'left' ? left : s.align === 'center' ? left + L.width / 2 : left + L.width;
    }
    void ensureFont(s).then(() => this.rerender());
    this.rerender();
    this.area?.focus();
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
