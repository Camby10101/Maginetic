// Linked cels, as in Aseprite: one layer's cel shown on several frames, so painting it on any of them paints them all.
// Cels of a layer with the same `link` (see Cel.link) are linked. The document keeps them in step: Doc.stash gives the
// current cel's partners its pixels, and whole-document changes meet a linked cel once (Doc.linkOnce). This file has the
// bookkeeping that needs no document, and the changes Link Cels, Unlink Cel and Continuous make.
import type { Doc } from './doc';
import { uid } from './events';
import { applyCel, cloneCel, emptyCel, isRaster, type Cel, type Layer, type RasterLayer } from './layer';
import { OpError } from './ops';

/** Each frame's link, or nothing for a cel of its own. */
export type Links = readonly (string | null | undefined)[];

/** Each frame's link when it joins the frame's cel with another frame's, else null (a link left on one frame is none). */
export function sharedLinks(links: Links): (string | null)[] {
  const n = new Map<string, number>();
  for (const k of links) if (k) n.set(k, (n.get(k) ?? 0) + 1);
  return links.map((k) => (k && (n.get(k) ?? 0) > 1 ? k : null));
}

/** For each frame, the first frame of the link its cel shares (itself when it is the first), or null for a cel of its own. */
export function linkFirsts(links: Links): (number | null)[] {
  const first = new Map<string, number>();
  return sharedLinks(links).map((k, i) => {
    if (!k) return null;
    const f = first.get(k);
    if (f !== undefined) return f;
    first.set(k, i);
    return i;
  });
}

/** How the timeline shows a linked cel: its link, the frames it is on and whether the frames either side show it too. */
export interface LinkMark {
  link: string;
  frames: number[];
  left: boolean;
  right: boolean;
}

/** Each frame's LinkMark, or null for a cel of its own. */
export function linkMarks(links: Links): (LinkMark | null)[] {
  const s = sharedLinks(links);
  const frames = new Map<string, number[]>();
  s.forEach((k, i) => {
    if (!k) return;
    const list = frames.get(k);
    if (list) list.push(i);
    else frames.set(k, [i]);
  });
  return s.map((k, i) => (k ? { link: k, frames: frames.get(k)!, left: s[i - 1] === k, right: s[i + 1] === k } : null));
}

/** A layer's links, frame by frame (the current frame's from the layer itself, which is the truth for it). */
export function layerLinks(doc: Doc, l: RasterLayer): (string | null)[] {
  if (!l.animated) return doc.frames.map(() => null);
  return doc.frames.map((f) => (f.id === doc.loadedFrameId ? l.celLink : (l.cels.get(f.id)?.link ?? null)));
}

/** Whether any of a layer's cels are linked. */
export function hasLinkedCels(doc: Doc, l: Layer | null | undefined): boolean {
  return isRaster(l) && sharedLinks(layerLinks(doc, l)).some((k) => k !== null);
}

/** Whether a cel shows anything: type, or a pixel that is not see-through. */
export function celHasContent(c: Cel): boolean {
  if (c.kind === 'text' && c.text?.text) return true;
  const { width: w, height: h } = c.canvas;
  if (w < 1 || h < 1) return false;
  const px = c.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  for (let i = 3; i < px.length; i += 4) if (px[i]) return true;
  return false;
}

/**
 * Frame numbers as people type them ("1, 3-5", counting from 1) as sorted frame indices, or null when the text is not a
 * list of frames 1 to `count`.
 */
export function parseFrameList(text: string, count: number): number[] | null {
  const parts = text
    .replace(/[\u2012-\u2015]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (!parts.length) return null;
  const out = new Set<number>();
  for (const p of parts) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(p);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (lo < 1 || hi > count) return null;
    for (let i = lo; i <= hi; i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

/** Frame indices as people read them, counting from 1: "1–3, 5". */
export function formatFrameList(indices: readonly number[]): string {
  const s = [...new Set(indices)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    if (j === i) runs.push(`${s[i] + 1}`);
    else if (j === i + 1) runs.push(`${s[i] + 1}, ${s[j] + 1}`);
    else runs.push(`${s[i] + 1}–${s[j] + 1}`);
    i = j + 1;
  }
  return runs.join(', ');
}

/** "frame 2", "frames 1 and 3", "frames 1–3", "frames 1, 3 and 5". */
export function framesPhrase(indices: readonly number[]): string {
  const n = new Set(indices).size;
  const list = formatFrameList(indices);
  if (n === 1) return `frame ${list}`;
  const k = list.lastIndexOf(', ');
  return `frames ${k < 0 ? list : `${list.slice(0, k)} and ${list.slice(k + 2)}`}`;
}

/** Why a layer's cels can't be linked, or null when they can. */
export function linkWhy(doc: Doc, l: Layer | null | undefined): string | null {
  if (!l) return 'Select a layer first.';
  if (!isRaster(l)) return 'Only pixel and type layers have cels to link.';
  if (doc.frames.length < 2) return 'Linking cels needs two or more frames: add a frame first (Animation › New Frame).';
  if (!l.animated) return `"${l.name}" is the same on all frames, so its one cel already shows on every frame.`;
  if (l.tilemap) return `"${l.name}" is a tilemap layer, and tilemap cels can't be linked. Convert it to a normal layer to link its cels.`;
  if (l.locked) return `"${l.name}" is locked.`;
  return null;
}

/**
 * Link Cels: makes layer l's cels on the given frames one cel, as one undo step. As in Aseprite, the first of them with
 * something on it is the one they all become, unless `source` names the frame to take. A frame linked with others
 * leaves that link. Returns false when the cels are linked already.
 */
export function linkCels(doc: Doc, l: RasterLayer, frames: readonly number[], source?: number): boolean {
  const why = linkWhy(doc, l);
  if (why) throw new OpError(why);
  const list = [...new Set(source === undefined ? frames : [...frames, source])].filter((i) => !!doc.frames[i]).sort((a, b) => a - b);
  if (list.length < 2) throw new OpError('Pick two or more frames to link their cels.');
  doc.stash();
  const celAt = (i: number): Cel => l.cels.get(doc.frames[i].id) ?? emptyCel();
  const src = source !== undefined && doc.frames[source] ? source : (list.find((i) => celHasContent(celAt(i))) ?? list[0]);
  const s = celAt(src);
  if (s.link && list.every((i) => celAt(i).link === s.link)) return false;
  doc.structural(
    'Link Cels',
    () => {
      // (structural has stashed again: the cels are as the layer shows them)
      const base = celAt(src);
      // cels are never changed in place: history states share them
      const k: Cel = base.link ? base : { ...base, link: uid('K') };
      for (const i of list) l.cels.set(doc.frames[i].id, k);
      if (list.some((i) => doc.frames[i].id === doc.loadedFrameId)) applyCel(l, k);
      l.touch();
    },
    'link',
    0,
  );
  return true;
}

/**
 * Unlink Cel: the given frames' linked cels on layer l get pixels of their own, copies, as one undo step. As in
 * Aseprite, the last cel left of a link keeps its pixels. Returns false when none of them is linked.
 */
export function unlinkCels(doc: Doc, l: RasterLayer, frames: readonly number[]): boolean {
  if (l.locked) throw new OpError(`"${l.name}" is locked.`);
  doc.stash();
  const links = sharedLinks(layerLinks(doc, l));
  const list = [...new Set(frames)].filter((i) => !!links[i]).sort((a, b) => a - b);
  if (!list.length) return false;
  const left = new Map<string, number>();
  for (const k of links) if (k) left.set(k, (left.get(k) ?? 0) + 1);
  const copies = list.filter((i) => {
    const k = links[i]!;
    const n = left.get(k)!;
    if (n < 2) return false;
    left.set(k, n - 1);
    return true;
  });
  let bytes = 0;
  for (const i of copies) {
    const c = l.cels.get(doc.frames[i].id);
    if (c) bytes += (c.canvas.width * c.canvas.height + (c.mask ? c.mask.canvas.width * c.mask.canvas.height : 0)) * 4;
  }
  doc.structural(
    list.length > 1 ? 'Unlink Cels' : 'Unlink Cel',
    () => {
      for (const i of copies) {
        const id = doc.frames[i].id;
        const own = cloneCel(l.cels.get(id) ?? emptyCel());
        l.cels.set(id, own);
        if (id === doc.loadedFrameId) applyCel(l, own);
      }
      // (the last cel of a link becomes a cel of its own when the document prunes the link)
      l.touch();
    },
    'unlink',
    bytes,
  );
  return true;
}

/** Why a layer can't be made continuous, or null when it can. */
export function continuousWhy(l: Layer | null | undefined): string | null {
  if (!l) return 'Select a layer first.';
  if (!isRaster(l)) return 'Only pixel and type layers have cels to link.';
  if (l.tilemap) return `"${l.name}" is a tilemap layer, and tilemap cels can't be linked.`;
  if (!l.animated) return `"${l.name}" is the same on all frames, so new frames already show its one cel.`;
  return null;
}

/** Continuous: whether New Frame links layer l's new cel to the one it copies (see RasterLayer.continuous). Undoable. */
export function setContinuous(doc: Doc, l: RasterLayer, on: boolean) {
  if (l.continuous === on) return;
  doc.updateProps(l, { continuous: on }, on ? 'Link New Frames' : "Don't Link New Frames");
}
