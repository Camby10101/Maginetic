// Layer groups and clipping masks as undoable document operations: New Group, Group and Ungroup Layers, clipping
// masks, Merge Group, arranging layers among groups, and moving, transforming, flipping or rotating a whole group.
import { alphaBounds, cloneCanvas, createCanvas, readPixels } from './canvas';
import { Compositor } from './compositor';
import type { Doc } from './doc';
import { apply, boundsOfPoints, multiply, union, type Mat, type Rect } from './geom';
import {
  blockOf,
  blockRange,
  childrenOf,
  clipBase,
  clippedOn,
  descendantsOf,
  hiddenBy,
  isInside,
  lockedBy,
  moveBlock,
  placeAbove,
  siblingAbove,
  siblingBelow,
  stepTarget,
} from './groups';
import type { HistoryEntry } from './history';
import { createMask, GroupLayer, isGroup, isRaster, RasterLayer, type Layer, type LayerMask } from './layer';
import { OpError, renderThrough, shiftDocMask, transformedBounds, transformMask, type Interp } from './ops';

const fail = (msg: string): never => {
  throw new OpError(msg);
};

/** "Group 1", "Group 2"…: one more than the highest such number in the document, as Photoshop numbers groups. */
function nextGroupName(doc: Doc): string {
  let n = 0;
  for (const l of doc.layers) {
    const m = isGroup(l) ? /^Group (\d+)$/.exec(l.name) : null;
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `Group ${n + 1}`;
}

/** Layer › New Group: an empty group just above the active layer (inside it, at the top, when it's an open group). */
export function newGroup(doc: Doc): GroupLayer {
  const g = new GroupLayer(nextGroupName(doc));
  doc.rearrange(
    'New Group',
    () => {
      const p = placeAbove(doc.layers, doc.active);
      g.parent = p.parent;
      g.clip = p.clip;
      doc.layers.splice(p.index, 0, g);
      doc.activeId = g.id;
      doc.editMask = false;
    },
    'folder-add',
  );
  return g;
}

/**
 * Layer › Group Layers (Ctrl+G): puts the active layer (a group with everything in it) into a new group that takes
 * its place, its clipping included.
 */
export function groupLayers(doc: Doc): GroupLayer {
  const l = doc.active;
  if (!l) fail('Select a layer first.');
  const layer = l!;
  const g = new GroupLayer(nextGroupName(doc));
  doc.rearrange(
    'Group Layers',
    () => {
      const { to } = blockRange(doc.layers, layer);
      g.parent = layer.parent;
      g.clip = layer.clip;
      layer.clip = false;
      doc.layers.splice(to + 1, 0, g);
      layer.parent = g;
      doc.activeId = g.id;
      doc.editMask = false;
    },
    'folder-add',
  );
  return g;
}

/**
 * Layer › Ungroup Layers (Shift+Ctrl+G): the active group's layers take its place, and the group goes (its opacity,
 * blend mode and mask with it, as in Photoshop). Layers of a clipped group stay clipped.
 */
export function ungroupLayers(doc: Doc) {
  const g = doc.active;
  if (!isGroup(g)) fail('Select a group to ungroup.');
  const group = g as GroupLayer;
  const kids = childrenOf(doc.layers, group);
  doc.rearrange(
    'Ungroup Layers',
    () => {
      const at = doc.indexOf(group);
      for (const k of kids) {
        k.parent = group.parent;
        if (group.clip) k.clip = true;
      }
      doc.layers.splice(at, 1);
      const next = kids[kids.length - 1] ?? doc.layers[at - 1] ?? doc.layers[at] ?? null;
      doc.activeId = next ? next.id : null;
      doc.editMask = false;
    },
    'folder',
  );
}

/**
 * Layer › Create Clipping Mask: clips the layer onto the one below it in its group, so it shows only where that one
 * has pixels.
 */
export function createClippingMask(doc: Doc, l: Layer) {
  if (l.clip && clipBase(doc.layers, l)) fail(`"${l.name}" is already clipped.`);
  const below = siblingBelow(doc.layers, l);
  if (!below) fail(`There is no layer below "${l.name}" in its group to clip it to.`);
  doc.rearrange('Create Clipping Mask', () => (l.clip = true), 'clip');
}

/**
 * Layer › Release Clipping Mask: the layer, and the clipped layers above it, stop being clipped (Photoshop releases
 * the rest of the clipping mask from that layer up).
 */
export function releaseClippingMask(doc: Doc, l: Layer) {
  if (!l.clip) fail(`"${l.name}" isn't clipped.`);
  doc.rearrange(
    'Release Clipping Mask',
    () => {
      for (let x: Layer | null = l; x && x.clip; x = siblingAbove(doc.layers, x)) x.clip = false;
    },
    'clip',
  );
}

/** Alt+click on the line between two layers in the Layers panel: clips the upper one onto the lower, or releases it. */
export function toggleClip(doc: Doc, upper: Layer) {
  if (upper.clip) releaseClippingMask(doc, upper);
  else createClippingMask(doc, upper);
}

/**
 * Folds a group shut or open in the Layers panel and the timeline. That's how the document is shown rather than a
 * change to it, so it's no undo step (as in Photoshop and Aseprite), but files keep it. A layer folded away hands
 * the selection to its group.
 */
export function setCollapsed(doc: Doc, g: GroupLayer, collapsed: boolean) {
  if (g.collapsed === collapsed) return;
  g.collapsed = collapsed;
  const a = doc.active;
  if (collapsed && a && isInside(a, g)) doc.setActive(g.id);
  doc.events.emit('layers', undefined);
}

/** Opens the groups around a layer, so the panel shows it (as Photoshop does when a tool picks a layer inside one). */
export function revealLayer(doc: Doc, l: Layer) {
  let opened = false;
  for (let p = l.parent; p; p = p.parent) {
    if (p.collapsed) opened = true;
    p.collapsed = false;
  }
  if (opened) doc.events.emit('layers', undefined);
}

/**
 * A layer drawn on its own, with everything inside it, its mask and cel opacity but not its own opacity, blend mode
 * or clipping: a document-sized canvas, shared by the compositor (copy it).
 */
export function renderAlone(comp: Compositor, l: Layer): HTMLCanvasElement {
  const keep = { opacity: l.opacity, blend: l.blend, clip: l.clip, visible: l.visible };
  l.opacity = 1;
  l.blend = 'normal';
  l.clip = false;
  l.visible = true;
  try {
    return comp.renderList([l]);
  } finally {
    Object.assign(l, keep);
  }
}

/**
 * Layer › Merge Group: the group becomes one pixel layer that looks the same on its own: its layers put together,
 * with its mask, and the group's opacity, blend mode (Normal for Pass Through) and clipping. Hidden layers go, as in
 * Photoshop; reference layers never export, so they stay, just under the result. Per frame when anything in it is
 * animated.
 */
export function mergeGroup(doc: Doc) {
  const a = doc.active;
  if (!isGroup(a)) fail('Select a group to merge.');
  const g = a as GroupLayer;
  const hid = hiddenBy(g);
  if (hid) fail(`"${hid.name}" is hidden. Show it before merging.`);
  const inside = descendantsOf(doc.layers, g);
  const lock = lockedBy(g) ?? inside.find((l) => l.locked);
  if (lock) fail(`"${lock.name}" is locked.`);
  if (!inside.some((l) => !isGroup(l))) fail(`"${g.name}" is empty: there is nothing to merge.`);
  const refs = inside.filter((l) => l.reference && !isGroup(l));
  const comp = new Compositor(doc, { live: false, refs: false });
  const r = new RasterLayer(g.name, doc.width, doc.height);
  r.animated = inside.some((l) => isRaster(l) && l.animated);
  if (r.animated && doc.frames.length > 1) {
    doc.frames.forEach((f, i) => {
      const c = cloneCanvas(doc.withFrame(i, () => renderAlone(comp, g))).canvas;
      r.cels.set(f.id, { canvas: c, x: 0, y: 0, mask: null, kind: 'raster', text: null });
    });
    r.setCanvas(r.cels.get(doc.frame.id)!.canvas, 0, 0, null);
  } else {
    r.setCanvas(cloneCanvas(renderAlone(comp, g)).canvas, 0, 0, null);
  }
  r.opacity = g.opacity;
  r.blend = g.blend === 'pass-through' ? 'normal' : g.blend;
  r.clip = g.clip;
  r.parent = g.parent;
  doc.structural(
    'Merge Group',
    () => {
      const { from, to } = blockRange(doc.layers, g);
      for (const x of refs) {
        x.parent = g.parent;
        x.clip = false;
      }
      doc.layers.splice(from, to - from + 1, ...refs, r);
      doc.activeId = r.id;
      doc.editMask = false;
    },
    'merge',
  );
}

/**
 * Bring Forward / Send Backward (one row up or down in the Layers panel, into and out of groups as Photoshop does),
 * Bring to Front / Send to Back (the top or bottom of the layer's own group). A group moves with everything in it.
 */
export function arrangeLayer(doc: Doc, l: Layer, where: 'front' | 'forward' | 'backward' | 'back', label: string) {
  let to: { parent: GroupLayer | null; pos: number } | null;
  if (where === 'forward' || where === 'backward') to = stepTarget(doc.layers, l, where === 'forward' ? 1 : -1);
  else {
    const kids = childrenOf(doc.layers, l.parent);
    const i = kids.indexOf(l);
    to = (where === 'front' && i < kids.length - 1) || (where === 'back' && i > 0) ? { parent: l.parent, pos: where === 'front' ? kids.length : 0 } : null;
  }
  if (!to) return;
  const t = to;
  doc.rearrange(label, () => moveBlock(doc.layers, l, t.parent, t.pos), 'layers');
}

/**
 * Drops a layer (a group with everything in it) at child position `pos` of `parent`, as dragging in the Layers panel
 * does. Dropped among clipped layers it's clipped too; anywhere else it isn't.
 */
export function dropLayer(doc: Doc, l: Layer, parent: GroupLayer | null, pos: number): boolean {
  if (parent && (parent === l || descendantsOf(doc.layers, l).includes(parent))) return false;
  const kids = childrenOf(doc.layers, parent);
  const at = kids.indexOf(l);
  // the same place (positions count without the layer itself)
  if (at >= 0 && (pos === at || pos === at + 1)) return false;
  doc.rearrange('Move Layer', () => {
    moveBlock(doc.layers, l, parent, pos > at && at >= 0 ? pos - 1 : pos);
    const above = siblingAbove(doc.layers, l);
    l.clip = !!above?.clip;
  });
  return true;
}

// ---------- moving and transforming a whole group ----------

/**
 * Moves everything in a group by (dx, dy): its pixel layers (this frame's pixels, as for a single layer) and every
 * mask in it, the group's own included. One undo step; nudges in a row (same mergeKey) fold into one.
 */
export function moveGroup(doc: Doc, g: GroupLayer, dx: number, dy: number, label = 'Move', mergeKey?: string) {
  if (!dx && !dy) return;
  const block = blockOf(doc.layers, g);
  const lock = lockedBy(g) ?? block.find((l) => l.locked);
  if (lock) fail(`"${lock.name}" is locked.`);
  const rasters = block.filter(isRaster);
  // adjustment layers' and groups' masks cover the document, at 0,0
  const docMasked = block.filter((l) => !isRaster(l) && l.mask);
  // an empty group: nothing moves, so there's no undo step either
  if (!rasters.length && !docMasked.length) return;
  type State = { pos: { x: number; y: number }[]; masks: (LayerMask | null)[] };
  const read = (): State => ({ pos: rasters.map((l) => ({ x: l.x, y: l.y })), masks: docMasked.map((l) => l.mask) });
  const write = (s: State) => {
    rasters.forEach((l, i) => {
      l.x = s.pos[i].x;
      l.y = s.pos[i].y;
      l.touch();
    });
    docMasked.forEach((l, i) => {
      l.mask = s.masks[i];
      l.touch();
    });
    doc.structureChanged();
  };
  const before = read();
  const after: State = {
    pos: before.pos.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    masks: docMasked.map((l) => shiftDocMask(l.mask!, doc.width, doc.height, dx, dy)),
  };
  write(after);
  const entry: HistoryEntry & { after: State } = {
    label,
    bytes: docMasked.length * doc.width * doc.height * 4,
    icon: 'move',
    after,
    mergeKey: mergeKey ? `${mergeKey}:${g.id}` : undefined,
    undo() {
      write(before);
    },
    redo() {
      write(this.after);
    },
    mergeWith(next: HistoryEntry) {
      this.after = (next as typeof entry).after;
      return true;
    },
  };
  doc.history.push(entry);
}

/** The box around what shows of a group's pixel layers on this frame, or null when they're all empty. */
export function groupContentBounds(doc: Doc, g: GroupLayer): Rect | null {
  let b: Rect | null = null;
  for (const l of descendantsOf(doc.layers, g)) {
    if (!isRaster(l)) continue;
    const data = readPixels(l.ctx, { x: 0, y: 0, w: l.canvas.width, h: l.canvas.height });
    b = union(b, data ? alphaBounds(data, 0, l.x, l.y) : null);
  }
  return b;
}

/** A pixel layer's pixels (this frame's) and mask through m, cut to their content first when there's no mask. */
function transformPixels(doc: Doc, l: RasterLayer, m: Mat, interp: Interp | boolean) {
  let src = l.canvas;
  let sx = l.x;
  let sy = l.y;
  if (!l.mask) {
    const data = readPixels(l.ctx, { x: 0, y: 0, w: l.canvas.width, h: l.canvas.height });
    const ab = data ? alphaBounds(data, 0, l.x, l.y) : null;
    // nothing there: nothing to move
    if (!ab) return;
    if (ab.w < l.canvas.width || ab.h < l.canvas.height) {
      const c = createCanvas(ab.w, ab.h);
      c.ctx.drawImage(l.canvas, l.x - ab.x, l.y - ab.y);
      src = c.canvas;
      sx = ab.x;
      sy = ab.y;
    }
  }
  const ml = multiply(m, [1, 0, 0, 1, sx, sy]);
  const out = transformedBounds(doc, ml, src.width, src.height);
  // type turns into pixels, as when a single type layer is transformed
  l.kind = 'raster';
  l.text = null;
  if (!out) {
    l.setCanvas(createCanvas(1, 1).canvas, 0, 0, l.mask ? createMask(1, 1, true) : null);
    return;
  }
  l.setCanvas(renderThrough(src, ml, out, interp), out.x, out.y, l.mask ? transformMask(l.mask, ml, out, interp) : null);
}

/**
 * Free Transform, Flip or Rotate on a group: every pixel layer inside (this frame's pixels) and every mask go
 * through matrix m (doc to doc coords) together, as one undo step. Pixel art (clean) works as Nearest here.
 */
export function transformGroup(doc: Doc, g: GroupLayer, m: Mat, interp: Interp | boolean, label: string, icon = 'transform') {
  const block = blockOf(doc.layers, g);
  const lock = lockedBy(g) ?? block.find((l) => l.locked);
  if (lock) fail(`"${lock.name}" is locked.`);
  const how = interp === 'pixel' ? 'nearest' : interp;
  const W = doc.width;
  const H = doc.height;
  doc.structural(
    label,
    () => {
      for (const l of block) {
        if (isRaster(l)) transformPixels(doc, l, m, how);
        else if (l.mask) {
          l.mask = transformMask(l.mask, m, { x: 0, y: 0, w: W, h: H }, how);
          l.touch();
        }
      }
    },
    icon,
  );
}

const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];

/** Layer › Transform › Flip on a group: around the middle of what shows in it. */
export function flipGroup(doc: Doc, g: GroupLayer, axis: 'h' | 'v') {
  const r = groupContentBounds(doc, g);
  if (!r) fail(`"${g.name}" is empty on this frame.`);
  const m: Mat = axis === 'h' ? [-1, 0, 0, 1, 2 * r!.x + r!.w, 0] : [1, 0, 0, -1, 0, 2 * r!.y + r!.h];
  transformGroup(doc, g, m, false, axis === 'h' ? 'Flip Horizontal' : 'Flip Vertical', axis === 'h' ? 'flip-h' : 'flip-v');
}

/** Layer › Transform › Rotate on a group: around the middle of what shows in it, landing on whole pixels. */
export function rotateGroup(doc: Doc, g: GroupLayer, degrees: 90 | -90 | 180) {
  const r = groupContentBounds(doc, g);
  if (!r) fail(`"${g.name}" is empty on this frame.`);
  const cx = r!.x + r!.w / 2;
  const cy = r!.y + r!.h / 2;
  const [c, s] = degrees === 90 ? [0, 1] : degrees === -90 ? [0, -1] : [-1, 0];
  let m: Mat = multiply(multiply(translate(cx, cy), [c, s, -s, c, 0, 0]), translate(-cx, -cy));
  const b = boundsOfPoints([apply(m, { x: r!.x, y: r!.y }), apply(m, { x: r!.x + r!.w, y: r!.y + r!.h })]);
  m = [m[0], m[1], m[2], m[3], m[4] + Math.round(b.x) - b.x, m[5] + Math.round(b.y) - b.y];
  transformGroup(doc, g, m, false, degrees === 180 ? 'Rotate 180°' : degrees === 90 ? 'Rotate 90° CW' : 'Rotate 90° CCW', degrees === -90 ? 'rotate-ccw' : 'rotate-cw');
}

/** The layers clipped onto `base` that show, for menus: whether Merge Down will merge a clipping mask. */
export const visibleClipped = (doc: Doc, base: Layer) => clippedOn(doc.layers, base).filter((l) => l.visible && !l.reference);
