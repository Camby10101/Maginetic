import { duplicateLayer, isGroup, type GroupLayer, type Layer } from './layer';

/*
 * Layer groups live in the flat, bottom-to-top Doc.layers list, as they do in a Photoshop file: every layer
 * points at its group (`parent`), and a group's layers, at any depth, sit together directly below the
 * group's own entry. A layer and everything inside it (its "block") is therefore one run of the list, which
 * is what lets the compositor, the files and the history keep treating layers as a plain list.
 *
 * A flat position alone can't say which group a layer belongs to (just below a group's entry is both "the
 * top of the group" and "above the layer under the group"), so everything here that places a layer takes
 * the group and the position among its children instead.
 */

/** Is `l` inside group `g`, at any depth? */
export function isInside(l: Layer, g: Layer): boolean {
  for (let p = l.parent; p; p = p.parent) if (p === g) return true;
  return false;
}

/** How deep the layer sits: 0 at the top level, 1 inside one group, and so on. */
export function depthOf(l: Layer): number {
  let d = 0;
  for (let p = l.parent; p; p = p.parent) d++;
  return d;
}

/** The groups around the layer, innermost first. */
export function ancestorsOf(l: Layer): GroupLayer[] {
  const out: GroupLayer[] = [];
  for (let p = l.parent; p; p = p.parent) out.push(p);
  return out;
}

/** The layers directly inside `g` (null: the top level), bottom to top. */
export function childrenOf(layers: readonly Layer[], g: GroupLayer | null): Layer[] {
  return layers.filter((l) => l.parent === g);
}

/**
 * The run of the list a layer covers with everything inside it: `from` is the bottom of the block, `to` the
 * layer's own index. Both are -1 when the layer is not in the list.
 */
export function blockRange(layers: readonly Layer[], l: Layer): { from: number; to: number } {
  const to = layers.indexOf(l);
  if (to < 0) return { from: -1, to: -1 };
  let from = to;
  if (isGroup(l)) while (from > 0 && isInside(layers[from - 1], l)) from--;
  return { from, to };
}

/** The layer with everything inside it, bottom to top (just the layer, for anything but a group). */
export function blockOf(layers: readonly Layer[], l: Layer): Layer[] {
  const { from, to } = blockRange(layers, l);
  return from < 0 ? [] : layers.slice(from, to + 1);
}

/** The layers inside a group at any depth, bottom to top. */
export function descendantsOf(layers: readonly Layer[], g: Layer): Layer[] {
  return blockOf(layers, g).slice(0, -1);
}

/** Visible, with every group around it visible too. */
export function isShown(l: Layer): boolean {
  for (let p: Layer | null = l; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** The layer, or the group around it, that hides it; null when it shows. */
export function hiddenBy(l: Layer): Layer | null {
  for (let p: Layer | null = l; p; p = p.parent) if (!p.visible) return p;
  return null;
}

/** The layer, or the group around it, that locks it (a locked group locks everything inside); null when free. */
export function lockedBy(l: Layer): Layer | null {
  for (let p: Layer | null = l; p; p = p.parent) if (p.locked) return p;
  return null;
}

/** The next layer down in the same group (a group counting as one), or null at the bottom of the group. */
export function siblingBelow(layers: readonly Layer[], l: Layer): Layer | null {
  const { from } = blockRange(layers, l);
  const b = from > 0 ? layers[from - 1] : null;
  // just below a block sits either a sibling (or the top of a sibling's block, whose own entry it is) or,
  // at the bottom of the group, the layer under the group's whole block
  return b && b.parent === l.parent ? b : null;
}

/** The next layer up in the same group (a group counting as one), or null at the top of the group. */
export function siblingAbove(layers: readonly Layer[], l: Layer): Layer | null {
  const i = layers.indexOf(l);
  if (i < 0) return null;
  for (let j = i + 1; j < layers.length; j++) {
    const a = layers[j];
    if (a.parent === l.parent) return a;
    // above the top of a group comes the group's own entry: l was its top layer
    if (a === l.parent) return null;
  }
  return null;
}

/** A clipped layer's base: the nearest unclipped layer below it in the same group. null when it isn't clipped or has none. */
export function clipBase(layers: readonly Layer[], l: Layer): Layer | null {
  if (!l.clip) return null;
  for (let b = siblingBelow(layers, l); b; b = siblingBelow(layers, b)) if (!b.clip) return b;
  return null;
}

/** The clipped layers resting on `base`, bottom to top. Empty when base is itself clipped. */
export function clippedOn(layers: readonly Layer[], base: Layer): Layer[] {
  const out: Layer[] = [];
  if (base.clip) return out;
  for (let a = siblingAbove(layers, base); a && a.clip; a = siblingAbove(layers, a)) out.push(a);
  return out;
}

/** Does the layer show up in the picture: visible, in visible groups, and on a visible base when clipped? */
export function rendersIn(layers: readonly Layer[], l: Layer): boolean {
  if (!isShown(l)) return false;
  const b = clipBase(layers, l);
  return !b || b.visible;
}

/** Is the layer clipped onto a base (and not just flagged, with nothing under it)? */
export function isClipped(layers: readonly Layer[], l: Layer): boolean {
  return clipBase(layers, l) !== null;
}

/**
 * The flat index where a block goes to become child number `pos` of `parent` (0: the bottom; the child count
 * or more: the top). Counted on the list as it is, without the block being placed.
 */
export function insertIndex(layers: readonly Layer[], parent: GroupLayer | null, pos: number): number {
  const kids = childrenOf(layers, parent);
  if (pos < kids.length) return blockRange(layers, kids[Math.max(0, pos)]).from;
  // the top of a group is just below its own entry; the top of the document is the end of the list
  return parent ? layers.indexOf(parent) : layers.length;
}

/** The layer's position among its group's children (0: the bottom). */
export function childIndex(layers: readonly Layer[], l: Layer): number {
  return childrenOf(layers, l.parent).indexOf(l);
}

/**
 * Whether a layer put in at flat index `index` of group `parent` lands inside a clipping mask (a clipped layer just
 * above it), so that it has to be clipped too, as Photoshop does, or it would take over as their base.
 */
export function landsInClip(layers: readonly Layer[], index: number, parent: GroupLayer | null): boolean {
  for (let j = index; j < layers.length; j++) {
    const a = layers[j];
    if (a.parent === parent) return a.clip;
    if (a === parent) return false;
  }
  return false;
}

/**
 * Where a new layer goes to sit just above the active one, as in Photoshop: into an open group, at its top;
 * otherwise right above the layer (or the closed group), beside it, and clipped when that's inside a clipping mask.
 */
export function placeAbove(layers: readonly Layer[], active: Layer | null): { index: number; parent: GroupLayer | null; clip: boolean } {
  if (!active || !layers.includes(active)) return { index: layers.length, parent: null, clip: false };
  const place =
    isGroup(active) && !active.collapsed ? { index: layers.indexOf(active), parent: active } : { index: layers.indexOf(active) + 1, parent: active.parent };
  return { ...place, clip: landsInClip(layers, place.index, place.parent) };
}

/**
 * Copies of a layer and everything inside it, bottom to top, for putting in right above it: the copies inside the
 * copied group point at it, the top one at the original's group.
 */
export function duplicateBlock(layers: readonly Layer[], l: Layer): Layer[] {
  const copies = new Map<Layer, Layer>();
  const out = blockOf(layers, l).map((x) => {
    const c = duplicateLayer(x);
    copies.set(x, c);
    return c;
  });
  for (const c of out) if (c.parent && copies.has(c.parent)) c.parent = copies.get(c.parent) as GroupLayer;
  // only the top copy is named "... copy", as Photoshop names a duplicated group
  blockOf(layers, l)
    .slice(0, -1)
    .forEach((x, i) => (out[i].name = x.name));
  return out;
}

/**
 * Moves a layer, with everything inside it, to be child number `pos` of `parent` (counted without it).
 * Returns false, changing nothing, when that would put a group inside itself.
 */
export function moveBlock(layers: Layer[], l: Layer, parent: GroupLayer | null, pos: number): boolean {
  if (parent && (parent === l || isInside(parent, l))) return false;
  const { from, to } = blockRange(layers, l);
  if (from < 0) return false;
  const block = layers.splice(from, to - from + 1);
  layers.splice(insertIndex(layers, parent, pos), 0, ...block);
  l.parent = parent;
  return true;
}

/** Puts a new block (a layer with everything inside it, bottom to top) in as child number `pos` of `parent`. */
export function insertBlock(layers: Layer[], block: Layer[], parent: GroupLayer | null, pos: number) {
  const top = block[block.length - 1];
  layers.splice(insertIndex(layers, parent, pos), 0, ...block);
  top.parent = parent;
}

/**
 * Where the panel's rows go in the layer's order when it moves one row up (+1) or down (-1), as Photoshop's
 * Bring Forward and Send Backward do: past a sibling (a closed group counting as one row), into an open group
 * next to it, or out of its own group at the group's edge. null when it can't go further.
 */
export function stepTarget(layers: readonly Layer[], l: Layer, dir: 1 | -1): { parent: GroupLayer | null; pos: number } | null {
  const kids = childrenOf(layers, l.parent);
  const i = kids.indexOf(l);
  if (i < 0) return null;
  const next = kids[i + dir];
  if (next) {
    // into an open group: at its bottom going up, at its top going down
    if (isGroup(next) && !next.collapsed) return { parent: next, pos: dir > 0 ? 0 : Infinity };
    // past the sibling: positions are counted without l, so going up lands on i + 1 - 1 + 1
    return { parent: l.parent, pos: dir > 0 ? i + 1 : i - 1 };
  }
  const p = l.parent;
  if (!p) return null;
  const pi = childIndex(layers, p);
  return { parent: p.parent, pos: dir > 0 ? pi + 1 : pi };
}

/**
 * Groups and their layers in a valid order: parents that are not groups in the list are dropped (the layer
 * goes up a level), and each group's layers are brought together below it, keeping their order. A list
 * that is already valid comes back unchanged. For files from elsewhere and anything built by hand.
 */
export function normalizeTree(layers: readonly Layer[]): Layer[] {
  const groups = new Set(layers.filter(isGroup));
  for (const l of layers) {
    // a parent outside the list, or a loop of parents, drops to the top level
    const seen = new Set<Layer>([l]);
    for (let p = l.parent; p; p = p.parent) {
      if (!groups.has(p) || seen.has(p)) {
        l.parent = null;
        break;
      }
      seen.add(p);
    }
  }
  const kids = new Map<GroupLayer | null, Layer[]>();
  for (const l of layers) {
    const k = kids.get(l.parent);
    if (k) k.push(l);
    else kids.set(l.parent, [l]);
  }
  const out: Layer[] = [];
  const emit = (g: GroupLayer | null) => {
    for (const l of kids.get(g) ?? []) {
      if (isGroup(l)) emit(l);
      out.push(l);
    }
  };
  emit(null);
  return out;
}

/** The layers as the panel lists them, top to bottom, leaving out what's inside closed groups. */
export function visibleRows(layers: readonly Layer[]): Layer[] {
  const out: Layer[] = [];
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (ancestorsOf(l).some((g) => g.collapsed)) continue;
    out.push(l);
  }
  return out;
}

/** Does the document use groups or clipping at all? (When not, the compositor takes its plain, faster path.) */
export function hasTree(layers: readonly Layer[]): boolean {
  for (const l of layers) if (l.parent || l.clip || isGroup(l)) return true;
  return false;
}
