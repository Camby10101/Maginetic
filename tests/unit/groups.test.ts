// Layer groups and clipping masks: the tree kept in the flat layer list (src/core/groups.ts), and the operations on it
// (src/core/groupops.ts) as undoable steps. Leaves are adjustment layers, which need no canvas; the operations run on
// a document with a stand-in canvas that draws nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../../src/core/doc';
import {
  arrangeLayer,
  createClippingMask,
  dropLayer,
  groupLayers,
  newGroup,
  releaseClippingMask,
  revealLayer,
  setCollapsed,
  toggleClip,
  ungroupLayers,
} from '../../src/core/groupops';
import {
  ancestorsOf,
  blockOf,
  blockRange,
  childIndex,
  childrenOf,
  clipBase,
  clippedOn,
  depthOf,
  descendantsOf,
  duplicateBlock,
  hasTree,
  hiddenBy,
  insertIndex,
  isClipped,
  isShown,
  landsInClip,
  lockedBy,
  moveBlock,
  normalizeTree,
  placeAbove,
  rendersIn,
  siblingAbove,
  siblingBelow,
  stepTarget,
  visibleRows,
} from '../../src/core/groups';
import { AdjustmentLayer, GroupLayer, type Layer } from '../../src/core/layer';
import { OpError } from '../../src/core/ops';
import { readAseprite, writeAseprite, type AseWriteInput } from '../../src/io/aseprite';

// ---------- building layer lists ----------

const leaf = (name: string) => new AdjustmentLayer(name, { type: 'invert', params: {} });

/** A layer, or a group with its layers (bottom to top). */
type Spec = string | [string, Spec[]];

/** The flat, bottom-to-top list for a nested spec: each group's layers directly below it. */
function build(spec: Spec[], parent: GroupLayer | null = null, out: Layer[] = []): Layer[] {
  for (const s of spec) {
    if (typeof s === 'string') {
      const l = leaf(s);
      l.parent = parent;
      out.push(l);
    } else {
      const g = new GroupLayer(s[0]);
      g.parent = parent;
      build(s[1], g, out);
      out.push(g);
    }
  }
  return out;
}

const names = (ls: readonly Layer[]) => ls.map((l) => l.name);
const byName = (ls: readonly Layer[], n: string) => {
  const l = ls.find((x) => x.name === n);
  if (!l) throw new Error(`no layer ${n}`);
  return l;
};
/** The list bottom to top as "name<parent" (parent "-" at the top level), to compare whole trees. */
const tree = (ls: readonly Layer[]) => ls.map((l) => `${l.name}<${l.parent?.name ?? '-'}${l.clip ? '^' : ''}`).join(' ');

// a  G[ b  H[ c ]  d ]  e    (bottom to top)
const sample = () => build(['a', ['G', ['b', ['H', ['c']], 'd']], 'e']);

// ---------- the tree in a flat list ----------

describe('the tree in the flat list', () => {
  it('keeps each group with everything inside it directly below its own entry', () => {
    const ls = sample();
    expect(names(ls)).toEqual(['a', 'b', 'c', 'H', 'd', 'G', 'e']);
    const G = byName(ls, 'G') as GroupLayer;
    const H = byName(ls, 'H');
    expect(blockRange(ls, G)).toEqual({ from: 1, to: 5 });
    expect(names(blockOf(ls, H))).toEqual(['c', 'H']);
    expect(names(blockOf(ls, byName(ls, 'a')))).toEqual(['a']);
    expect(names(descendantsOf(ls, G))).toEqual(['b', 'c', 'H', 'd']);
    expect(names(childrenOf(ls, G))).toEqual(['b', 'H', 'd']);
    expect(names(childrenOf(ls, null))).toEqual(['a', 'G', 'e']);
    expect(depthOf(byName(ls, 'c'))).toBe(2);
    expect(names(ancestorsOf(byName(ls, 'c')))).toEqual(['H', 'G']);
    expect(childIndex(ls, H)).toBe(1);
  });

  it('finds the neighbours in the same group, a group counting as one', () => {
    const ls = sample();
    const [a, b, , H, d, G, e] = ls;
    expect(siblingBelow(ls, G)).toBe(a);
    expect(siblingBelow(ls, e)).toBe(G);
    expect(siblingBelow(ls, d)).toBe(H);
    expect(siblingBelow(ls, b)).toBeNull();
    expect(siblingAbove(ls, a)).toBe(G);
    expect(siblingAbove(ls, H)).toBe(d);
    expect(siblingAbove(ls, d)).toBeNull();
    expect(siblingAbove(ls, e)).toBeNull();
  });

  it('hides and locks what is inside a hidden or locked group', () => {
    const ls = sample();
    const G = byName(ls, 'G');
    const H = byName(ls, 'H');
    const c = byName(ls, 'c');
    expect(isShown(c)).toBe(true);
    G.visible = false;
    expect(isShown(c)).toBe(false);
    expect(hiddenBy(c)).toBe(G);
    expect(isShown(byName(ls, 'e'))).toBe(true);
    H.locked = true;
    expect(lockedBy(c)).toBe(H);
    expect(lockedBy(byName(ls, 'b'))).toBeNull();
  });

  it('clips a layer onto the nearest unclipped layer below it in its group', () => {
    const ls = build(['a', 'b', 'c', 'd', ['G', ['x', 'y']]]);
    const [a, b, c, d, x, y] = ls;
    b.clip = c.clip = true;
    expect(clipBase(ls, c)).toBe(a);
    expect(clipBase(ls, b)).toBe(a);
    expect(clipBase(ls, d)).toBeNull();
    expect(names(clippedOn(ls, a))).toEqual(['b', 'c']);
    expect(clippedOn(ls, b)).toEqual([]);
    // the bottom layer of a group has nothing in the group to clip onto, so it draws as it is
    x.clip = true;
    expect(clipBase(ls, x)).toBeNull();
    expect(isClipped(ls, x)).toBe(false);
    y.clip = true;
    expect(clipBase(ls, y)).toBeNull();
    // a hidden base hides what's clipped onto it
    expect(rendersIn(ls, c)).toBe(true);
    a.visible = false;
    expect(rendersIn(ls, c)).toBe(false);
    expect(rendersIn(ls, d)).toBe(true);
  });

  it('says where a new layer lands inside a clipping mask', () => {
    const ls = build(['a', 'b', 'c']);
    ls[1].clip = true;
    expect(landsInClip(ls, 1, null)).toBe(true);
    expect(landsInClip(ls, 2, null)).toBe(false);
    expect(landsInClip(ls, 3, null)).toBe(false);
  });

  it('places a new layer above the active one, into an open group and inside a clipping mask, as Photoshop does', () => {
    const ls = sample();
    const G = byName(ls, 'G') as GroupLayer;
    expect(placeAbove(ls, G)).toEqual({ index: ls.indexOf(G), parent: G, clip: false });
    G.collapsed = true;
    expect(placeAbove(ls, G)).toEqual({ index: ls.indexOf(G) + 1, parent: null, clip: false });
    expect(placeAbove(ls, byName(ls, 'c'))).toEqual({ index: ls.indexOf(byName(ls, 'c')) + 1, parent: byName(ls, 'H'), clip: false });
    byName(ls, 'G').clip = true;
    expect(placeAbove(ls, byName(ls, 'a')).clip).toBe(true);
    expect(placeAbove(ls, null)).toEqual({ index: ls.length, parent: null, clip: false });
  });

  it('counts positions among a group’s children for inserting and moving blocks', () => {
    const ls = sample();
    const G = byName(ls, 'G') as GroupLayer;
    const H = byName(ls, 'H') as GroupLayer;
    expect(insertIndex(ls, G, 0)).toBe(1);
    expect(insertIndex(ls, G, 2)).toBe(4);
    expect(insertIndex(ls, G, 3)).toBe(5);
    expect(insertIndex(ls, null, 3)).toBe(7);
    // e to the bottom of G
    expect(moveBlock(ls, byName(ls, 'e'), G, 0)).toBe(true);
    expect(tree(ls)).toBe('a<- e<G b<G c<H H<G d<G G<-');
    // H with c in it out to the top level, at the top
    expect(moveBlock(ls, H, null, 2)).toBe(true);
    expect(tree(ls)).toBe('a<- e<G b<G d<G G<- c<H H<-');
    // a group can't go inside itself
    expect(moveBlock(ls, G, G, 0)).toBe(false);
    moveBlock(ls, G, null, 0);
    expect(moveBlock(ls, H, H, 0)).toBe(false);
    expect(tree(ls)).toBe('e<G b<G d<G G<- a<- c<H H<-');
  });

  it('steps a layer one row up or down the panel, into open groups and out at their edges', () => {
    const ls = build(['a', ['G', ['b']], 'e']);
    const [, b, G, e] = ls;
    expect(stepTarget(ls, e, -1)).toEqual({ parent: G, pos: Infinity });
    (G as GroupLayer).collapsed = true;
    expect(stepTarget(ls, e, -1)).toEqual({ parent: null, pos: 1 });
    expect(stepTarget(ls, b, 1)).toEqual({ parent: null, pos: 2 });
    expect(stepTarget(ls, b, -1)).toEqual({ parent: null, pos: 1 });
    expect(stepTarget(ls, e, 1)).toBeNull();
    expect(stepTarget(ls, ls[0], -1)).toBeNull();
  });

  it('puts a list built from a file in order, dropping parents that are not groups in it and loops', () => {
    const b = leaf('b');
    const G = new GroupLayer('G');
    b.parent = G;
    // the group's entry first: its layer belongs below it
    expect(names(normalizeTree([G, b]))).toEqual(['b', 'G']);
    const stray = leaf('s');
    stray.parent = new GroupLayer('elsewhere');
    expect(normalizeTree([stray])[0].parent).toBeNull();
    // two groups inside each other: the loop is cut where it is found, and nothing is lost
    const X = new GroupLayer('X');
    const Y = new GroupLayer('Y');
    X.parent = Y;
    Y.parent = X;
    const out = normalizeTree([X, Y]);
    expect(X.parent).toBeNull();
    expect(Y.parent).toBe(X);
    expect(names(out)).toEqual(['Y', 'X']);
    // a valid list comes back as it was
    const ls = sample();
    expect(normalizeTree(ls).every((l, i) => l === ls[i])).toBe(true);
  });

  it('lists the panel rows top to bottom, leaving out what is inside closed groups', () => {
    const ls = sample();
    expect(names(visibleRows(ls))).toEqual(['e', 'G', 'd', 'H', 'c', 'b', 'a']);
    (byName(ls, 'H') as GroupLayer).collapsed = true;
    expect(names(visibleRows(ls))).toEqual(['e', 'G', 'd', 'H', 'b', 'a']);
    (byName(ls, 'G') as GroupLayer).collapsed = true;
    expect(names(visibleRows(ls))).toEqual(['e', 'G', 'a']);
  });

  it('copies a group with everything inside it, the copies pointing at the copied groups', () => {
    const ls = sample();
    const G = byName(ls, 'G');
    const copies = duplicateBlock(ls, G);
    expect(names(copies)).toEqual(['b', 'c', 'H', 'd', 'G copy']);
    const [cb, cc, cH, , cG] = copies;
    expect(cG.parent).toBeNull();
    expect(cb.parent).toBe(cG);
    expect(cc.parent).toBe(cH);
    expect(cH.parent).toBe(cG);
    expect(copies.every((c) => !ls.includes(c))).toBe(true);
  });

  it('knows a document that uses no groups or clipping', () => {
    const ls = build(['a', 'b']);
    expect(hasTree(ls)).toBe(false);
    ls[1].clip = true;
    expect(hasTree(ls)).toBe(true);
    expect(hasTree(sample())).toBe(true);
  });
});

// ---------- operations on a document ----------

/** A stand-in canvas that draws nothing: the operations here move layers about, never pixels. */
class NullContext {
  fillStyle = '#000';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  imageSmoothingEnabled = true;
  constructor(readonly canvas: NullCanvas) {}
  getImageData(_x: number, _y: number, w: number, h: number) {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }
  putImageData() {}
  fillRect() {}
  clearRect() {}
  drawImage() {}
  setTransform() {}
  save() {}
  restore() {}
}
class NullCanvas {
  width = 300;
  height = 150;
  private ctx = new NullContext(this);
  getContext() {
    return this.ctx;
  }
}
const g = globalThis as unknown as Record<string, unknown>;
const saved = g.document;
beforeAll(() => {
  g.document = { createElement: () => new NullCanvas() };
});
afterAll(() => {
  g.document = saved;
});

function docOf(spec: Spec[], active: string) {
  const doc = new Doc('Groups', 16, 16);
  doc.layers = build(spec);
  doc.activeId = byName(doc.layers, active).id;
  return doc;
}

describe('group and clipping operations', () => {
  it('Group Layers puts the active layer into a new group in its place, one undo step', () => {
    const doc = docOf(['a', 'b', 'c'], 'b');
    doc.layers[1].clip = true;
    const g = groupLayers(doc);
    expect(g.name).toBe('Group 1');
    expect(tree(doc.layers)).toBe('a<- b<Group 1 Group 1<-^ c<-');
    expect(doc.activeId).toBe(g.id);
    doc.history.undo();
    expect(tree(doc.layers)).toBe('a<- b<-^ c<-');
    expect(doc.active?.name).toBe('b');
    doc.history.redo();
    expect(tree(doc.layers)).toBe('a<- b<Group 1 Group 1<-^ c<-');
    // the history step isn't tied to a frame
    expect(doc.history.entries[doc.history.index - 1].frame).toBeNull();
  });

  it('New Group goes inside an open group at its top, and numbers groups on', () => {
    const doc = docOf(['a', ['Group 1', ['b']]], 'Group 1');
    const g = newGroup(doc);
    expect(g.name).toBe('Group 2');
    expect(tree(doc.layers)).toBe('a<- b<Group 1 Group 2<Group 1 Group 1<-');
    doc.activeId = byName(doc.layers, 'a').id;
    newGroup(doc);
    expect(tree(doc.layers)).toBe('a<- Group 3<- b<Group 1 Group 2<Group 1 Group 1<-');
  });

  it('Ungroup Layers puts the layers in the group’s place; a clipped group’s layers stay clipped', () => {
    const doc = docOf(['a', ['G', ['b', 'c']], 'd'], 'G');
    byName(doc.layers, 'G').clip = true;
    ungroupLayers(doc);
    expect(tree(doc.layers)).toBe('a<- b<-^ c<-^ d<-');
    expect(doc.active?.name).toBe('c');
    doc.history.undo();
    expect(tree(doc.layers)).toBe('a<- b<G c<G G<-^ d<-');
    expect(doc.active?.name).toBe('G');
    expect(() => {
      doc.activeId = byName(doc.layers, 'a').id;
      ungroupLayers(doc);
    }).toThrow(OpError);
  });

  it('creates and releases clipping masks, releasing the rest of the mask above', () => {
    const doc = docOf(['a', 'b', 'c', ['G', ['x']]], 'b');
    const [a, b, c, x] = doc.layers;
    createClippingMask(doc, b);
    toggleClip(doc, c);
    expect(names(clippedOn(doc.layers, a))).toEqual(['b', 'c']);
    // nothing below in its group to clip onto
    expect(() => createClippingMask(doc, x)).toThrow(OpError);
    expect(() => createClippingMask(doc, c)).toThrow(OpError);
    releaseClippingMask(doc, b);
    expect([b.clip, c.clip]).toEqual([false, false]);
    doc.history.undo();
    expect([b.clip, c.clip]).toEqual([true, true]);
    expect(() => releaseClippingMask(doc, a)).toThrow(OpError);
  });

  it('Bring Forward and Send Backward go into open groups, past closed ones and out at the edges', () => {
    const doc = docOf(['a', ['G', ['b']], 'e'], 'a');
    const [a, , G] = doc.layers;
    arrangeLayer(doc, a, 'forward', 'Bring Forward');
    expect(tree(doc.layers)).toBe('a<G b<G G<- e<-');
    arrangeLayer(doc, a, 'forward', 'Bring Forward');
    expect(tree(doc.layers)).toBe('b<G a<G G<- e<-');
    arrangeLayer(doc, a, 'forward', 'Bring Forward');
    expect(tree(doc.layers)).toBe('b<G G<- a<- e<-');
    (G as GroupLayer).collapsed = true;
    arrangeLayer(doc, a, 'backward', 'Send Backward');
    expect(tree(doc.layers)).toBe('a<- b<G G<- e<-');
    arrangeLayer(doc, a, 'front', 'Bring to Front');
    expect(tree(doc.layers)).toBe('b<G G<- e<- a<-');
    doc.history.undo();
    doc.history.undo();
    expect(tree(doc.layers)).toBe('b<G G<- a<- e<-');
  });

  it('drops a dragged layer into a group, clipped when it lands inside a clipping mask', () => {
    const doc = docOf(['a', ['G', ['b', 'c']], 'e'], 'e');
    const [, b, c, G, e] = doc.layers;
    c.clip = true;
    // between b and its clipped layer: clipped too
    expect(dropLayer(doc, e, G as GroupLayer, 1)).toBe(true);
    expect(tree(doc.layers)).toBe('a<- b<G e<G^ c<G^ G<-');
    // out again to the top level, at the top: no longer clipped
    expect(dropLayer(doc, e, null, 2)).toBe(true);
    expect(tree(doc.layers)).toBe('a<- b<G c<G^ G<- e<-');
    // the same place, or a group into itself: nothing
    expect(dropLayer(doc, e, null, 2)).toBe(false);
    expect(dropLayer(doc, G, G as GroupLayer, 0)).toBe(false);
    expect(b.parent).toBe(G);
  });

  it('folding a group away hands the selection to it, and revealing a layer opens its groups', () => {
    const doc = docOf(['a', ['G', [['H', ['c']]]]], 'c');
    const G = byName(doc.layers, 'G') as GroupLayer;
    const H = byName(doc.layers, 'H') as GroupLayer;
    const steps = doc.history.index;
    setCollapsed(doc, G, true);
    expect(doc.active).toBe(G);
    expect(doc.history.index).toBe(steps);
    H.collapsed = true;
    revealLayer(doc, byName(doc.layers, 'c'));
    expect([G.collapsed, H.collapsed]).toEqual([false, false]);
  });

  it('deletes a group with everything in it, and undo puts it all back', () => {
    const doc = docOf(['a', ['G', ['b', ['H', ['c']]]], 'e'], 'G');
    const before = tree(doc.layers);
    doc.removeLayer(doc.active!, 'Delete Group');
    expect(tree(doc.layers)).toBe('a<- e<-');
    doc.history.undo();
    expect(tree(doc.layers)).toBe(before);
  });
});

// ---------- Aseprite files ----------

describe('groups in Aseprite files', () => {
  const input = (groupsSeparate: boolean): AseWriteInput => ({
    width: 2,
    height: 2,
    frames: [{ duration: 100 }],
    layers: [
      { name: 'Back', visible: true, opacity: 255, blend: 0 },
      { name: 'G', visible: true, opacity: 128, blend: 1, group: true, collapsed: true, childLevel: 0 },
      { name: 'In', visible: true, opacity: 255, blend: 0, childLevel: 1 },
    ],
    cels: [],
    tags: [],
    groupsSeparate,
  });

  it('writes a group before its layers, them a level deeper, folded shut, and reads it back', () => {
    const file = readAseprite(writeAseprite(input(true)));
    expect(file.groupsSeparate).toBe(true);
    expect(file.layers.map((l) => [l.name, l.type, l.childLevel, !!l.collapsed, l.blend, l.opacity])).toEqual([
      ['Back', 0, 0, false, 0, 255],
      ['G', 1, 0, true, 1, 128],
      ['In', 0, 1, false, 0, 255],
    ]);
  });

  it('leaves header flag 2 off for groups that only gather layers (Pass Through), so their blend mode and opacity are not read', () => {
    const file = readAseprite(writeAseprite(input(false)));
    expect(file.groupsSeparate).toBeUndefined();
    expect([file.layers[1].blend, file.layers[1].opacity]).toEqual([0, 255]);
  });
});
