// Frames and cels edited in the timeline as Aseprite does: copied, cut and pasted (whole frames, every layer's cels with
// their durations, or one layer's cels), dragged to other frames or layers, and copied by dragging. A copy keeps its own
// pixels, so it can be pasted after the document changes, or into another document, whose layers are matched by their
// place in the stack. Every change is one undo step.
import { tagsAfterInsert, type Doc, type Frame } from './doc';
import { uid } from './events';
import { applyCel, celOf, cloneCel, emptyCel, isRaster, RasterLayer, type Cel } from './layer';
import { OpError } from './ops';
import { slicesAfterInsert } from './slices';

/** One layer of copied frames: its name, and its cel on each frame (one cel when it is the same on all frames). */
export interface ClipLayer {
  name: string;
  animated: boolean;
  cels: Cel[];
}

/** Copied frames: every pixel layer, bottom to top, and how long each frame shows. */
export interface FrameClip {
  kind: 'frames';
  durations: number[];
  layers: ClipLayer[];
}

/** Copied cels of one layer, frame by frame. */
export interface CelClip {
  kind: 'cels';
  cels: Cel[];
}

export type TimelineClip = FrameClip | CelClip;

const fail = (msg: string): never => {
  throw new OpError(msg);
};

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** Frame indices as a sorted list of real frames, each once. */
function frameList(doc: Doc, frames: readonly number[]): number[] {
  return [...new Set(frames)].filter((i) => !!doc.frames[i]).sort((a, b) => a - b);
}

/** A layer's cel on frame i as it is now (stash first). */
function celAt(doc: Doc, l: RasterLayer, i: number): Cel {
  const id = doc.frames[i].id;
  if (!l.animated || id === doc.loadedFrameId) return celOf(l);
  return l.cels.get(id) ?? emptyCel();
}

/** A cel's bytes, for the undo memory count. */
const celBytes = (c: Cel) => (c.canvas.width * c.canvas.height + (c.mask ? c.mask.canvas.width * c.mask.canvas.height : 0)) * 4;

/** Copies of the given frames: every pixel layer's cels on them, and their durations. */
export function copyFrames(doc: Doc, frames: readonly number[]): FrameClip {
  const list = frameList(doc, frames);
  if (!list.length) fail('Select the frames to copy first.');
  doc.stash();
  return {
    kind: 'frames',
    durations: list.map((i) => doc.frames[i].duration),
    layers: doc.layers.filter(isRaster).map((l) => ({
      name: l.name,
      animated: l.animated,
      cels: l.animated ? list.map((i) => cloneCel(celAt(doc, l, i))) : [cloneCel(celOf(l))],
    })),
  };
}

/** Copies of one layer's cels on the given frames. */
export function copyCels(doc: Doc, l: RasterLayer, frames: readonly number[]): CelClip {
  const list = frameList(doc, frames);
  if (!list.length) fail('Select the cels to copy first.');
  doc.stash();
  return { kind: 'cels', cels: list.map((i) => cloneCel(celAt(doc, l, i))) };
}

/**
 * Inserts empty frames before index `at` (inside structural), shown for `durations` each: animated layers get empty
 * cels there, tags holding the place grow and slice boxes carry on. Returns the new frames' ids.
 */
function insertFrames(doc: Doc, at: number, durations: readonly number[]): string[] {
  const ids: string[] = [];
  durations.forEach((ms, j) => {
    const f: Frame = { id: uid('F'), duration: Math.max(10, Math.min(65_000, Math.round(ms))) };
    for (const l of doc.layers) if (isRaster(l) && l.animated) l.cels.set(f.id, emptyCel());
    doc.tags = tagsAfterInsert(doc.tags, at + j - 1);
    doc.slices = slicesAfterInsert(doc.slices, at + j - 1);
    doc.frames.splice(at + j, 0, f);
    ids.push(f.id);
  });
  return ids;
}

/**
 * Paste Frames: inserts copied frames after frame `after`, as one undo step, and goes to the first of them. The copy's
 * layers land on this document's pixel layers in the same places in the stack, and layers it lacks are made on top. A
 * layer that is the same on all frames keeps its picture unless the copy's layer has its own on each frame.
 */
export function pasteFrames(doc: Doc, clip: FrameClip, after: number): number[] {
  const n = clip.durations.length;
  if (!n) fail('There are no frames to paste.');
  after = Math.max(-1, Math.min(doc.frames.length - 1, after));
  doc.stash();
  let bytes = 0;
  for (const cl of clip.layers) for (const c of cl.cels) bytes += celBytes(c) * (cl.animated ? 1 : n);
  doc.structural(
    n > 1 ? 'Paste Frames' : 'Paste Frame',
    () => {
      const raster = doc.layers.filter(isRaster);
      const targets = clip.layers.map((cl, k) => {
        let t = raster[k];
        if (!t) {
          t = new RasterLayer(cl.name, 1, 1);
          t.animated = cl.animated;
          if (!cl.animated) applyCel(t, cloneCel(cl.cels[0]));
          doc.layers.push(t);
        }
        return t;
      });
      const ids = insertFrames(doc, after + 1, clip.durations);
      clip.layers.forEach((cl, k) => {
        const t = targets[k];
        if (cl.animated && !t.animated) doc.makeAnimated(t, true);
        if (!t.animated) return;
        ids.forEach((id, j) => t.cels.set(id, cloneCel(cl.animated ? cl.cels[j] : cl.cels[0])));
      });
      doc.gotoFrame(after + 1);
    },
    'paste',
    bytes,
  );
  return [...Array(n).keys()].map((j) => after + 1 + j);
}

/** Makes layer l able to hold a cel of its own on each frame (inside structural). */
function ownCels(doc: Doc, l: RasterLayer) {
  if (!l.animated && doc.frames.length > 1) doc.makeAnimated(l, true);
}

/** Puts cel c on frame id of layer l (inside structural), loading it when it is the current frame's. */
function putCel(doc: Doc, l: RasterLayer, id: string, c: Cel) {
  if (l.animated) l.cels.set(id, c);
  if (!l.animated || id === doc.loadedFrameId) applyCel(l, c);
}

/** Why cels can't be put on layer l, or null. */
function celTargetWhy(l: RasterLayer | null | undefined): string | null {
  if (!isRaster(l)) return 'Select a pixel layer to paste the cels on.';
  if (l.locked) return `"${l.name}" is locked.`;
  return null;
}

/**
 * Paste Cels: puts copied cels on layer l from frame `at` on, replacing what is there, as one undo step. Frames are
 * added at the end when there are not enough. Returns the frames pasted on.
 */
export function pasteCels(doc: Doc, clip: CelClip, l: RasterLayer, at: number): number[] {
  const why = celTargetWhy(l);
  if (why) fail(why);
  const n = clip.cels.length;
  if (!n) fail('There are no cels to paste.');
  at = Math.max(0, Math.min(doc.frames.length - 1, at));
  let bytes = 0;
  for (const c of clip.cels) bytes += celBytes(c);
  doc.structural(
    n > 1 ? 'Paste Cels' : 'Paste Cel',
    () => {
      const more = at + n - doc.frames.length;
      if (more > 0) insertFrames(doc, doc.frames.length, Array(more).fill(doc.frames[doc.frames.length - 1].duration));
      if (n > 1 || doc.frames.length > 1) ownCels(doc, l);
      clip.cels.forEach((c, j) => putCel(doc, l, doc.frames[at + j].id, cloneCel(c)));
      l.touch();
    },
    'paste',
    bytes,
  );
  return [...Array(n).keys()].map((j) => at + j);
}

/** Clear Cels (what Cut leaves): layer l's cels on the given frames become empty, as one undo step. */
export function clearCels(doc: Doc, l: RasterLayer, frames: readonly number[], label = 'Cut Cels') {
  const why = celTargetWhy(l);
  if (why) fail(why);
  const list = frameList(doc, frames);
  if (!list.length) return;
  doc.structural(
    list.length > 1 ? label : label.replace(/s$/, ''),
    () => {
      if (list.length < doc.frames.length) ownCels(doc, l);
      for (const i of list) putCel(doc, l, doc.frames[i].id, emptyCel());
      l.touch();
    },
    'cut',
    0,
  );
}

/** Where a run of `n` frames starting at `a` lands when dropped at frame `to`: kept inside the animation. */
export function runTarget(frameCount: number, n: number, to: number): number {
  return Math.max(0, Math.min(frameCount - n, to));
}

/**
 * Moves layer l's cels on frames a..b so they start at frame `to` on layer `dest` (l itself by default), as one undo
 * step, as dragging cels in Aseprite's timeline does: what was on the target frames goes, and the frames left behind
 * are empty. With `copy` the cels stay where they were and copies land (on a continuous layer, linked cels: see
 * Doc.celCopy). A linked cel keeps its link when it moves along its own layer. Returns the frames it landed on.
 */
export function moveCels(doc: Doc, l: RasterLayer, a: number, b: number, to: number, copy: boolean, dest: RasterLayer = l): number[] {
  if (a > b) [a, b] = [b, a];
  if (!doc.frames[a] || !doc.frames[b]) return [];
  const n = b - a + 1;
  to = runTarget(doc.frames.length, n, to);
  const landed = [...Array(n).keys()].map((j) => to + j);
  if (dest === l && to === a) return [];
  for (const x of dest === l ? [l] : [l, dest]) {
    const why = celTargetWhy(x);
    if (why) fail(why);
  }
  if (dest === l && !l.animated) fail(`"${l.name}" is the same on all frames, so its cel shows on every frame already.`);
  doc.stash();
  let bytes = 0;
  if (copy || dest !== l) for (let i = a; i <= b; i++) bytes += celBytes(celAt(doc, l, i));
  const what = n > 1 ? 'Cels' : 'Cel';
  doc.structural(
    copy ? `Copy ${what}` : `Move ${what}`,
    () => {
      const ids = doc.frames.map((f) => f.id);
      const src = landed.map((_, j) => ids[a + j]);
      // what lands, taken before anything is overwritten
      const moving = src.map((id, j) => {
        if (dest !== l) return cloneCel(celAt(doc, l, a + j));
        return copy ? doc.celCopy(l, id) : (l.cels.get(id) ?? emptyCel());
      });
      if (dest !== l) ownCels(doc, dest);
      if (!copy) {
        if (dest !== l) ownCels(doc, l);
        for (let i = a; i <= b; i++) if (dest !== l || i < to || i > to + n - 1) putCel(doc, l, ids[i], emptyCel());
      }
      moving.forEach((c, j) => putCel(doc, dest, ids[to + j], c));
      l.touch();
      dest.touch();
    },
    copy ? 'copy' : 'move',
    bytes,
  );
  return landed;
}

/**
 * Copies frames a..b to the gap before frame `gap` (0 to the frame count), as one undo step, as dragging frames with Alt
 * or Ctrl in Aseprite's timeline does, and goes to the first copy. Each layer's new cel is a copy of the one it comes
 * from, or on a continuous layer the same cel, linked (see Doc.celCopy). Returns the frames made.
 */
export function copyFramesTo(doc: Doc, a: number, b: number, gap: number): number[] {
  if (a > b) [a, b] = [b, a];
  if (!doc.frames[a] || !doc.frames[b]) return [];
  const n = b - a + 1;
  gap = Math.max(0, Math.min(doc.frames.length, gap));
  doc.stash();
  let bytes = 0;
  for (const l of doc.layers) if (isRaster(l) && l.animated && !l.continuous) for (let i = a; i <= b; i++) bytes += celBytes(celAt(doc, l, i));
  doc.structural(
    `Copy ${n} ${plural(n, 'Frame')}`,
    () => {
      const src = doc.frames.slice(a, b + 1);
      const ids = insertFrames(doc, gap, src.map((f) => f.duration));
      for (const l of doc.layers) {
        if (!isRaster(l) || !l.animated) continue;
        src.forEach((f, j) => l.cels.set(ids[j], doc.celCopy(l, f.id)));
      }
      doc.gotoFrame(gap);
    },
    'copy',
    bytes,
  );
  return [...Array(n).keys()].map((j) => gap + j);
}

/**
 * Adds pictures to the document at frame `at`, as one undo step, as dropping images on Aseprite's timeline does: one
 * picture becomes a new layer with the picture on that frame; several (or an animation's frames) are inserted as new
 * frames there, on a new layer. Pictures are centred on the canvas. Returns the new layer.
 */
export function addPictures(doc: Doc, name: string, pictures: readonly { canvas: HTMLCanvasElement; x?: number; y?: number; duration?: number }[], at: number): RasterLayer {
  if (!pictures.length) fail('There is nothing to add.');
  at = Math.max(0, Math.min(doc.frames.length, at));
  const l = new RasterLayer(name, 1, 1);
  const cels: Cel[] = pictures.map((p) => ({
    canvas: p.canvas,
    x: p.x ?? Math.round((doc.width - p.canvas.width) / 2),
    y: p.y ?? Math.round((doc.height - p.canvas.height) / 2),
    mask: null,
    kind: 'raster',
    text: null,
  }));
  let bytes = 0;
  for (const c of cels) bytes += celBytes(c);
  const many = pictures.length > 1;
  doc.stash();
  doc.structural(
    many ? 'Add Frames' : 'Add Layer',
    () => {
      const active = doc.active;
      const place = active ? doc.layers.indexOf(active) + 1 : doc.layers.length;
      // a single picture goes on the frame it was dropped on (the last, past the end)
      const frame = Math.min(at, doc.frames.length - 1);
      const ids = many ? insertFrames(doc, at, pictures.map((p) => p.duration ?? doc.frames[Math.min(at, doc.frames.length - 1)].duration)) : [doc.frames[frame].id];
      doc.layers.splice(place, 0, l);
      for (const f of doc.frames) l.cels.set(f.id, emptyCel());
      ids.forEach((id, j) => l.cels.set(id, cels[j]));
      doc.activeId = l.id;
      doc.editMask = false;
      // the layer shows its cel for the frame the document holds
      applyCel(l, l.cels.get(doc.loadedFrameId) ?? emptyCel());
      doc.gotoFrame(many ? at : frame);
    },
    'layer-add',
    bytes,
  );
  return l;
}
