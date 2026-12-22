// Align Frames: shifts what is drawn on each frame so it lines up with one frame, for animations drawn
// a pixel or two adrift (a character's feet sliding while it walks on the spot). Pure: no DOM.
import type { Point, Rect } from './geom';

export type AlignX = 'none' | 'left' | 'center' | 'right';
export type AlignY = 'none' | 'top' | 'middle' | 'bottom';

function anchor(r: Rect, ax: AlignX, ay: AlignY): Point {
  return {
    x: ax === 'left' ? r.x : ax === 'right' ? r.x + r.w : ax === 'center' ? r.x + (r.w >> 1) : 0,
    y: ay === 'top' ? r.y : ay === 'bottom' ? r.y + r.h : ay === 'middle' ? r.y + (r.h >> 1) : 0,
  };
}

/**
 * How far to move each frame's drawing so its box lines up with `target` (another frame's box, or the canvas): by the
 * chosen edge or middle on each axis ('none' leaves that axis alone). Frames with nothing drawn stay put, and so does
 * everything when there is no target.
 */
export function alignTo(boxes: (Rect | null)[], target: Rect | null, ax: AlignX, ay: AlignY): Point[] {
  const want = target ? anchor(target, ax, ay) : null;
  return boxes.map((b) => {
    if (!b || !want) return { x: 0, y: 0 };
    const have = anchor(b, ax, ay);
    return { x: ax === 'none' ? 0 : want.x - have.x, y: ay === 'none' ? 0 : want.y - have.y };
  });
}

/**
 * How far to move each frame's drawing so its box lines up with the reference frame's: by the chosen edge or
 * middle on each axis ('none' leaves that axis alone). Frames with nothing drawn stay put; if the
 * reference frame is empty, the first frame with a drawing is used.
 */
export function alignOffsets(boxes: (Rect | null)[], ref: number, ax: AlignX, ay: AlignY): Point[] {
  return alignTo(boxes, boxes[ref] ?? boxes.find((b) => b) ?? null, ax, ay);
}

/**
 * Where to draw the guides that show what frames line up on: a vertical line for the horizontal choice and a horizontal
 * line for the vertical one (null for 'none'). Middles fall on the true middle of the box, half a pixel in for odd sizes.
 */
export function alignGuides(r: Rect, ax: AlignX, ay: AlignY): { x: number | null; y: number | null } {
  return {
    x: ax === 'left' ? r.x : ax === 'right' ? r.x + r.w : ax === 'center' ? r.x + r.w / 2 : null,
    y: ay === 'top' ? r.y : ay === 'bottom' ? r.y + r.h : ay === 'middle' ? r.y + r.h / 2 : null,
  };
}

/** How many of the offsets move anything, and the longest move along either axis, in pixels. */
export function offsetStats(offsets: Point[]): { moved: number; most: number } {
  let moved = 0;
  let most = 0;
  for (const o of offsets) {
    if (!o.x && !o.y) continue;
    moved++;
    most = Math.max(most, Math.abs(o.x), Math.abs(o.y));
  }
  return { moved, most };
}
