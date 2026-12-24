// Central application state: open documents, the active tool and colours.
import { parseHex, toHex, type RGB } from '../core/color';
import type { Doc, DocEvents } from '../core/doc';
import { Emitter } from '../core/events';
import { hiddenBy, lockedBy } from '../core/groups';
import { isGroup, isRaster, type Layer } from '../core/layer';
import type { Tool } from '../tools/tool';
import { toast } from '../ui/feedback';
import type { CanvasView } from '../view/view';
import { saveSettings, settings } from './settings';

export interface AppEvents extends Record<string, unknown> {
  /** The active document changed. */
  doc: Doc | null;
  /** Documents were opened, closed or renamed. */
  docs: void;
  tool: void;
  colors: void;
  /** A tool option changed (payload: tool id). */
  options: string;
  /** Zoom or pan changed. */
  view: void;
  settings: void;
  /** The brush library or the custom brush being painted with changed. */
  brushes: void;
  cursor: { x: number; y: number } | null;
  status: string;
}

type Handler = (payload: any) => void;

export class App {
  events = new Emitter<AppEvents>();
  docs: Doc[] = [];
  doc: Doc | null = null;
  fg: RGB = parseHex(settings.fg) ?? { r: 0, g: 0, b: 0 };
  bg: RGB = parseHex(settings.bg) ?? { r: 255, g: 255, b: 255 };
  tools = new Map<string, Tool>();
  tool!: Tool;
  /** The tool to return to after a temporary switch (Space, Alt, Ctrl). */
  private baseTool: Tool | null = null;
  view!: CanvasView;
  /** Last tool used in each toolbox group. */
  groupTool: Record<string, string> = {};
  /** Internal clipboard: keeps the position of copied pixels for Paste in Place. */
  clipboard: { canvas: HTMLCanvasElement; x: number; y: number; stamp: number } | null = null;
  private docSubs: (() => void)[] = [];
  private docHandlers = new Map<string, Set<Handler>>();

  registerTools(list: Tool[]) {
    for (const t of list) {
      this.tools.set(t.id, t);
      if (!this.groupTool[t.group]) this.groupTool[t.group] = t.id;
    }
    const saved = settings.toolOptions.__groups as Record<string, string> | undefined;
    if (saved) for (const [g, id] of Object.entries(saved)) if (this.tools.get(id)?.group === g) this.groupTool[g] = id;
    const start = this.tools.get(settings.tool);
    this.tool = start && !start.transient ? start : this.tools.get('brush')!;
    this.groupTool[this.tool.group] = this.tool.id;
  }

  // ---------- documents ----------

  /** Subscribes to an event of whichever document is active. */
  onDoc<K extends keyof DocEvents>(type: K, fn: (p: DocEvents[K]) => void): () => void {
    let set = this.docHandlers.get(type as string);
    if (!set) {
      set = new Set();
      this.docHandlers.set(type as string, set);
      if (this.doc) this.subscribeType(this.doc, type as string, set);
    }
    set.add(fn as Handler);
    return () => set!.delete(fn as Handler);
  }

  private subscribeType(doc: Doc, type: string, set: Set<Handler>) {
    this.docSubs.push(
      doc.events.on(type as keyof DocEvents, (p: unknown) => {
        for (const fn of [...set]) fn(p);
      }),
    );
  }

  private bindDoc(doc: Doc | null) {
    for (const off of this.docSubs) off();
    this.docSubs = [];
    if (!doc) return;
    for (const [type, set] of this.docHandlers) this.subscribeType(doc, type, set);
  }

  addDoc(doc: Doc) {
    doc.history.limit = settings.historyLimit;
    this.docs.push(doc);
    this.events.emit('docs', undefined);
    this.setDoc(doc);
  }

  setDoc(doc: Doc | null) {
    if (this.doc === doc) return;
    this.finishTool();
    this.doc = doc;
    this.bindDoc(doc);
    this.events.emit('doc', doc);
    this.events.emit('docs', undefined);
  }

  /** Removes a document without asking (callers handle unsaved changes). */
  removeDoc(doc: Doc) {
    const i = this.docs.indexOf(doc);
    if (i < 0) return;
    if (this.doc === doc) this.finishTool();
    this.docs.splice(i, 1);
    if (this.doc === doc) this.setDoc(this.docs[Math.min(i, this.docs.length - 1)] ?? null);
    this.events.emit('docs', undefined);
  }

  // ---------- tools ----------

  /** Applies whatever the current tool has pending (transform, crop, text). */
  finishTool() {
    if (this.tool?.busy) this.tool.commit();
  }

  setTool(id: string) {
    const t = this.tools.get(id);
    if (!t) return;
    this.baseTool = null;
    if (t === this.tool) return;
    this.switchTo(t);
    if (t.transient) return;
    settings.tool = id;
    this.groupTool[t.group] = id;
    settings.toolOptions.__groups = { ...this.groupTool };
    saveSettings();
  }

  private switchTo(t: Tool) {
    const prev = this.tool;
    if (prev) {
      if (prev.busy) prev.commit();
      prev.pressed = false;
      prev.deactivate();
    }
    this.tool = t;
    t.activate();
    this.events.emit('tool', undefined);
    this.status(t.hint);
  }

  /** Switches to a tool while a key is held. */
  pushTempTool(id: string) {
    const t = this.tools.get(id);
    if (!t || t === this.tool || this.tool.pressed || this.tool.busy) return;
    if (!this.baseTool) this.baseTool = this.tool;
    this.switchTo(t);
  }

  popTempTool() {
    if (!this.baseTool) return;
    if (this.tool.pressed) return; // finish the drag first; popped again on pointerup
    const b = this.baseTool;
    this.baseTool = null;
    this.switchTo(b);
  }

  get hasTempTool() {
    return this.baseTool !== null;
  }

  /** The tool the user picked, ignoring a temporary Space/Alt/Ctrl switch. */
  get chosenTool(): Tool {
    return this.baseTool ?? this.tool;
  }

  // ---------- colours ----------

  setFg(c: RGB) {
    this.fg = { r: c.r, g: c.g, b: c.b };
    settings.fg = toHex(this.fg);
    saveSettings();
    this.events.emit('colors', undefined);
  }

  setBg(c: RGB) {
    this.bg = { r: c.r, g: c.g, b: c.b };
    settings.bg = toHex(this.bg);
    saveSettings();
    this.events.emit('colors', undefined);
  }

  swapColors() {
    const f = this.fg;
    this.fg = this.bg;
    this.bg = f;
    settings.fg = toHex(this.fg);
    settings.bg = toHex(this.bg);
    saveSettings();
    this.events.emit('colors', undefined);
  }

  resetColors() {
    this.fg = { r: 0, g: 0, b: 0 };
    this.bg = { r: 255, g: 255, b: 255 };
    settings.fg = '#000000';
    settings.bg = '#ffffff';
    saveSettings();
    this.events.emit('colors', undefined);
  }

  // ---------- helpers for tools ----------

  status(text: string) {
    this.events.emit('status', text);
  }

  /**
   * Resolves where painting goes: the active layer's pixels or its mask.
   * Shows a message and returns null when the layer can't be painted.
   */
  paintTarget(o: { allowText?: boolean; needPixels?: boolean } = {}): { layer: Layer; which: 'layer' | 'mask' } | null {
    const doc = this.doc;
    if (!doc) return null;
    const l = doc.active;
    if (!l) {
      toast('Select a layer first.');
      return null;
    }
    // a hidden or locked group hides or locks what's inside it
    const hid = hiddenBy(l);
    if (hid) {
      toast(`"${hid.name}" is hidden. Show it to paint on ${hid === l ? 'it' : `"${l.name}"`}.`);
      return null;
    }
    const lock = lockedBy(l);
    if (lock) {
      toast(`"${lock.name}" is locked.`);
      return null;
    }
    if (doc.editMask && l.mask && !o.needPixels) return { layer: l, which: 'mask' };
    if (isGroup(l)) {
      toast(`"${l.name}" is a group. Pick a layer inside it${l.mask ? ', or its mask' : ''} to paint on.`);
      return null;
    }
    if (!isRaster(l)) {
      toast('Adjustment layers have no pixels. Paint on the layer mask instead.');
      return null;
    }
    if (l.kind === 'text' && !o.allowText) {
      toast('This is a text layer. Use Layer › Rasterize to paint on it.');
      return null;
    }
    return { layer: l, which: 'layer' };
  }
}

export const app = new App();
