import type { App } from '../app/app';
import type { Doc } from '../core/doc';
import type { Rect } from '../core/geom';
import type { CanvasView } from '../view/view';

/** A pointer sample in document coordinates. */
export interface ToolPointer {
  /** Document coordinates (fractional). */
  x: number;
  y: number;
  /** Viewport coordinates in CSS pixels. */
  sx: number;
  sy: number;
  pressure: number;
  button: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  pointerType: string;
  time: number;
}

export type OptSpec =
  | { type: 'number'; key: string; label: string; min: number; max: number; step?: number; unit?: string; log?: boolean; tip?: string; width?: number }
  | { type: 'check'; key: string; label: string; tip?: string }
  | { type: 'toggle'; key: string; icon: string; tip: string }
  | { type: 'select'; key: string; label?: string; options: { value: string; label: string; sep?: boolean }[]; width?: number; tip?: string }
  | { type: 'seg'; key: string; label?: string; options: { value: string; icon?: string; label?: string; tip?: string }[] }
  | { type: 'sep' }
  | { type: 'spacer' }
  | { type: 'custom'; render: () => HTMLElement };

export abstract class Tool {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly icon: string;
  /** Toolbox group id; tools in a group share a button and a shortcut. */
  abstract readonly group: string;
  /** Status bar hint while the tool is active. */
  hint = '';
  /** CSS cursor over the canvas. */
  cursor = 'crosshair';
  /** Draw a brush outline that follows the pointer. */
  brushCursor = false;
  /** Paint tools show the symmetry guides. */
  paints = false;
  /** Holding Alt switches to the eyedropper. */
  altPicks = false;
  /** Hide marching ants while this tool shows its own overlay (transform). */
  get hidesSelection(): boolean {
    return false;
  }
  pressed = false;
  /** Transient tools (free transform) are entered by a command and never remembered as the current tool. */
  readonly transient: boolean = false;
  /** Options the options bar edits; tools define their own shape. */
  opts: Record<string, any> = {};

  constructor(protected app: App) {}

  get doc(): Doc | null {
    return this.app.doc;
  }

  get view(): CanvasView {
    return this.app.view;
  }

  options(): OptSpec[] {
    return [];
  }

  down(_p: ToolPointer) {}
  move(_p: ToolPointer) {}
  up(_p: ToolPointer) {}
  hover(_p: ToolPointer) {}
  /** Double click on the canvas. */
  dblclick(_p: ToolPointer) {}

  /** Draws tool UI on the overlay. The context is in viewport CSS pixels. */
  overlay(_ctx: CanvasRenderingContext2D, _view: CanvasView) {}

  /** Return true when the key was handled. */
  keyDown(_e: KeyboardEvent): boolean {
    return false;
  }
  keyUp(_e: KeyboardEvent): boolean {
    return false;
  }

  activate() {}
  deactivate() {}

  /** True while the tool holds an uncommitted operation (crop box, transform, text editing). */
  get busy(): boolean {
    return false;
  }
  /** Enter: apply a pending operation. */
  commit(): boolean {
    return false;
  }
  /** Escape: abandon a pending operation. */
  cancel(): boolean {
    return false;
  }

  /** Brush diameter in document pixels for the cursor outline. */
  brushSize(): number {
    return 0;
  }
  /** Pixel tools show a square, pixel-aligned cursor. */
  brushSquare(): boolean {
    return false;
  }
  /** Where a custom brush would land for a pointer at (x, y), outlined in place of the round or square cursor. */
  brushRect(_x: number, _y: number): Rect | null {
    return null;
  }
  /**
   * A pixel tip that doesn't fill its square (round, plus, line…): its outline as edges [x0, y0, x1, y1] in pixels
   * of the square, which the cursor draws in place of the square. Null draws the square.
   */
  brushEdges(): [number, number, number, number][] | null {
    return null;
  }

  /** Called when an option changed from the options bar. */
  optionChanged(_key: string) {}
}
