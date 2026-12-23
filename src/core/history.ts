import type { Ctx } from './canvas';
import type { Rect } from './geom';

export interface HistoryEntry {
  label: string;
  icon?: string;
  /** Approximate memory held by this entry, used to cap total history size. */
  bytes: number;
  undo(): void;
  redo(): void;
  /** Lets consecutive tiny edits (like arrow-key nudges) fold into one entry. */
  mergeKey?: string;
  mergeWith?(next: HistoryEntry): boolean;
  /**
   * The animation frame (id) the change was made on: undo and redo go back to that frame first,
   * because layers hold that frame's pixels only while it is current. null: not tied to a frame.
   * Set by History.push when left undefined.
   */
  frame?: string | null;
  /** Changes made in step with this one (tilemaps keeping up with pixels): undone before it, redone after it. */
  riders?: HistoryRider[];
}

export interface HistoryRider {
  undo(): void;
  redo(): void;
  bytes: number;
}

const undoRiders = (e: HistoryEntry) => {
  if (e.riders) for (let i = e.riders.length - 1; i >= 0; i--) e.riders[i].undo();
};
const redoRiders = (e: HistoryEntry) => {
  if (e.riders) for (const r of e.riders) r.redo();
};
const sizeOf = (e: HistoryEntry) => e.bytes + (e.riders?.reduce((s, r) => s + r.bytes, 0) ?? 0);

export class FnEntry implements HistoryEntry {
  frame?: string | null;
  constructor(
    public label: string,
    private undoFn: () => void,
    private redoFn: () => void,
    public bytes = 0,
    public icon?: string,
  ) {}
  undo() {
    this.undoFn();
  }
  redo() {
    this.redoFn();
  }
}

export class CompoundEntry implements HistoryEntry {
  frame?: string | null;
  constructor(public label: string, public parts: HistoryEntry[], public icon?: string) {}
  get bytes() {
    return this.parts.reduce((s, p) => s + p.bytes, 0);
  }
  undo() {
    for (let i = this.parts.length - 1; i >= 0; i--) this.parts[i].undo();
  }
  redo() {
    for (const p of this.parts) p.redo();
  }
}

/** Something whose pixels can be read and written in doc coordinates. */
export interface PixelTarget {
  ctx(): Ctx;
  origin(): { x: number; y: number };
  changed(rect: Rect): void;
  /** Grows the target so it covers rect (layers can have been swapped for smaller canvases by undo). */
  ensure?(rect: Rect): void;
}

export class PixelEntry implements HistoryEntry {
  bytes: number;
  frame?: string | null;
  constructor(
    public label: string,
    readonly target: PixelTarget,
    readonly rect: Rect,
    private before: ImageData,
    private after: ImageData,
    public icon?: string,
  ) {
    this.bytes = before.data.length + after.data.length;
  }
  private put(img: ImageData) {
    this.target.ensure?.(this.rect);
    const o = this.target.origin();
    this.target.ctx().putImageData(img, this.rect.x - o.x, this.rect.y - o.y);
    this.target.changed(this.rect);
  }
  undo() {
    this.put(this.before);
  }
  redo() {
    this.put(this.after);
  }
  /** Reads the pixels after the edit again, once something settled them (Indexed Color puts them on the palette). */
  retake() {
    this.after = capturePixels(this.target, this.rect);
  }
}

/** Reads the pixels of `rect` (doc coords) from a target; rect must lie within the target canvas. */
export function capturePixels(target: PixelTarget, rect: Rect): ImageData {
  const o = target.origin();
  return target.ctx().getImageData(rect.x - o.x, rect.y - o.y, rect.w, rect.h);
}

export class History {
  entries: HistoryEntry[] = [];
  /** Number of entries currently applied. */
  index = 0;
  /** True once old entries were dropped to respect the limits. */
  trimmed = false;
  limit = 60;
  byteLimit = 1024 * 1024 * 1024;
  onChange: () => void = () => {};
  /** The current frame id, used to stamp new entries (set by the document). */
  frameOf?: () => string | null;
  /** Makes a frame current before an entry made on it is undone or redone. */
  gotoFrame?: (id: string) => void;
  /** Runs after an entry is pushed (merged: folded into the last one), to add riders keeping other state in step. */
  settle?: (e: HistoryEntry, merged: boolean) => void;

  constructor(public baseLabel: string) {}

  get canUndo() {
    return this.index > 0;
  }
  get canRedo() {
    return this.index < this.entries.length;
  }

  push(e: HistoryEntry) {
    if (e.frame === undefined) e.frame = this.frameOf?.() ?? null;
    // Drop the redo branch.
    this.entries.length = this.index;
    const last = this.entries[this.index - 1];
    if (last && e.mergeKey && last.mergeKey === e.mergeKey && last.frame === e.frame && last.mergeWith?.(e)) {
      this.settle?.(last, true);
      this.onChange();
      return;
    }
    this.entries.push(e);
    this.index++;
    this.settle?.(e, false);
    this.trim();
    this.onChange();
  }

  private visit(e: HistoryEntry) {
    if (e.frame && this.gotoFrame) this.gotoFrame(e.frame);
  }

  undo() {
    if (!this.canUndo) return;
    this.index--;
    const e = this.entries[this.index];
    this.visit(e);
    undoRiders(e);
    e.undo();
    this.onChange();
  }

  redo() {
    if (!this.canRedo) return;
    const e = this.entries[this.index];
    this.visit(e);
    e.redo();
    redoRiders(e);
    this.index++;
    this.onChange();
  }

  jumpTo(i: number) {
    i = Math.max(0, Math.min(this.entries.length, i));
    while (this.index > i) {
      this.index--;
      const e = this.entries[this.index];
      this.visit(e);
      undoRiders(e);
      e.undo();
    }
    while (this.index < i) {
      const e = this.entries[this.index];
      this.visit(e);
      e.redo();
      redoRiders(e);
      this.index++;
    }
    this.onChange();
  }

  private trim() {
    let total = this.entries.reduce((s, e) => s + sizeOf(e), 0);
    while (this.entries.length > 1 && (this.entries.length > this.limit || total > this.byteLimit)) {
      const dropped = this.entries.shift()!;
      total -= sizeOf(dropped);
      this.index--;
      this.trimmed = true;
    }
  }

  clear(baseLabel?: string) {
    this.entries = [];
    this.index = 0;
    this.trimmed = false;
    if (baseLabel) this.baseLabel = baseLabel;
    this.onChange();
  }
}
