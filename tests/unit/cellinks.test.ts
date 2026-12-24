import { describe, expect, it } from 'vitest';
import {
  continuousWhy,
  formatFrameList,
  framesPhrase,
  hasLinkedCels,
  layerLinks,
  linkCels,
  linkFirsts,
  linkMarks,
  linkWhy,
  parseFrameList,
  setContinuous,
  sharedLinks,
  unlinkCels,
} from '../../src/core/cellinks';
import { Doc } from '../../src/core/doc';
import { duplicateLayer, RasterLayer } from '../../src/core/layer';
import { addMask, canvasSize, deleteMask } from '../../src/core/ops';
import { defaultTextStyle } from '../../src/core/text';
import { exportAseprite, importAseprite } from '../../src/io/asedoc';
import { readAseprite } from '../../src/io/aseprite';
import { standInCanvas } from './standin';

const RED = '#ff0000';
const BLUE = '#0000ff';

/** A document 4 × 1 px with one layer and n frames, on the first frame. */
function animDoc(n: number) {
  const doc = new Doc('Test', 4, 1);
  const l = new RasterLayer('Art', 4, 1);
  doc.layers.push(l);
  doc.activeId = l.id;
  doc.initFrames([...Array(n).keys()].map((i) => ({ id: `F${i}`, duration: 100 })), 0, []);
  return { doc, l };
}

/** Paints pixel x of a layer on the current frame as one undo step, as a stroke does. */
function paint(doc: Doc, l: RasterLayer, x: number, color: string) {
  const tx = doc.beginPixels(l, 'layer', { x, y: 0, w: 1, h: 1 }, 'Pencil')!;
  l.ctx.fillStyle = color;
  l.ctx.fillRect(x - l.x, -l.y, 1, 1);
  tx.commit();
}

/** The colour of pixel x of a layer on frame i, '' where nothing is drawn. */
function colorAt(doc: Doc, l: RasterLayer, i: number, x: number): string {
  return doc.withFrame(i, () => {
    const d = l.ctx.getImageData(x - l.x, -l.y, 1, 1).data;
    return d[3] ? `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}` : '';
  });
}

/** Which frames of a layer are linked with another frame. */
const linked = (doc: Doc, l: RasterLayer) => sharedLinks(layerLinks(doc, l)).map((k) => k !== null);

describe('link bookkeeping', () => {
  it('counts a link only where it joins two or more frames', () => {
    expect(sharedLinks(['a', null, 'a', 'b', undefined])).toEqual(['a', null, 'a', null, null]);
  });

  it('points each linked frame at the first frame of its link', () => {
    expect(linkFirsts(['a', 'b', 'a', 'b', 'c', null])).toEqual([0, 1, 0, 1, null, null]);
  });

  it('joins neighbouring frames of the same link for the timeline', () => {
    const m = linkMarks(['a', 'a', null, 'a', 'b']);
    expect(m.map((x) => x && [x.left, x.right])).toEqual([[false, true], [true, false], null, [false, false], null]);
    expect(m[3]!.frames).toEqual([0, 1, 3]);
  });

  it('reads and writes frame lists counting from 1', () => {
    expect(parseFrameList('1, 3-5', 6)).toEqual([0, 2, 3, 4]);
    expect(parseFrameList('5 – 3; 1', 6)).toEqual([0, 2, 3, 4]);
    expect(parseFrameList('7', 6)).toBeNull();
    expect(parseFrameList('two', 6)).toBeNull();
    expect(parseFrameList(' ', 6)).toBeNull();
    expect(formatFrameList([4, 0, 1, 2, 6, 7])).toBe('1–3, 5, 7, 8');
    expect(framesPhrase([2])).toBe('frame 3');
    expect(framesPhrase([0, 1])).toBe('frames 1 and 2');
    expect(framesPhrase([0, 1, 2])).toBe('frames 1–3');
    expect(framesPhrase([0, 2, 4])).toBe('frames 1, 3 and 5');
  });
});

describe('linked cels', () => {
  standInCanvas();

  it('become the first cel with something on it, and painting one paints them all, undoably', () => {
    const { doc, l } = animDoc(3);
    doc.gotoFrame(1);
    paint(doc, l, 0, RED);
    expect(linkCels(doc, l, [0, 1, 2])).toBe(true);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 0))).toEqual([RED, RED, RED]);
    expect(linkCels(doc, l, [0, 2])).toBe(false);
    doc.gotoFrame(2);
    paint(doc, l, 1, BLUE);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 1))).toEqual([BLUE, BLUE, BLUE]);
    doc.history.undo();
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 1))).toEqual(['', '', '']);
    doc.history.redo();
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 1))).toEqual([BLUE, BLUE, BLUE]);
    // undoing the link gives each frame its own cel back
    doc.history.undo();
    doc.history.undo();
    expect(linked(doc, l)).toEqual([false, false, false]);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 0))).toEqual(['', RED, '']);
  });

  it('all grow when painting past the edge of their canvas', () => {
    const { doc, l } = animDoc(3);
    doc.gotoFrame(1);
    linkCels(doc, l, [1, 2]);
    expect(l.canvas.width).toBe(1);
    paint(doc, l, 3, RED);
    expect(l.canvas.width).toBe(4);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 3))).toEqual(['', RED, RED]);
    doc.stash();
    expect(l.cels.get('F2')!.canvas).toBe(l.canvas);
    doc.history.undo();
    expect([1, 2].map((i) => colorAt(doc, l, i, 3))).toEqual(['', '']);
  });

  it('come apart with Unlink Cel: the frame gets pixels of its own', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1, 2]);
    expect(unlinkCels(doc, l, [2])).toBe(true);
    expect(linked(doc, l)).toEqual([true, true, false]);
    doc.gotoFrame(2);
    paint(doc, l, 1, BLUE);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 1))).toEqual(['', '', BLUE]);
    doc.gotoFrame(0);
    paint(doc, l, 2, RED);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 2))).toEqual([RED, RED, '']);
    expect(unlinkCels(doc, l, [2])).toBe(false);
    // the last two of a link: the first gets a copy, the other keeps the pixels
    expect(unlinkCels(doc, l, [0, 1])).toBe(true);
    expect(hasLinkedCels(doc, l)).toBe(false);
  });

  it('stay linked when frames move or reverse, and a deleted frame leaves its link', () => {
    const { doc, l } = animDoc(4);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1]);
    doc.moveFrames(0, 0, 3);
    expect(linked(doc, l)).toEqual([true, false, false, true]);
    doc.reverseFrames(0, 3);
    expect(linked(doc, l)).toEqual([true, false, false, true]);
    doc.addFrame(false);
    expect(doc.frames.length).toBe(5);
    linkCels(doc, l, [0, 2]);
    expect(linked(doc, l)).toEqual([true, false, true, false, true]);
    doc.deleteFrames([0]);
    expect(linked(doc, l)).toEqual([false, true, false, true]);
    doc.deleteFrames([3]);
    // a link left on one frame is none
    expect(hasLinkedCels(doc, l)).toBe(false);
    doc.history.undo();
    expect(linked(doc, l)).toEqual([false, true, false, true]);
  });

  it('come from New Frame on a continuous layer; elsewhere New Frame copies', () => {
    const { doc, l } = animDoc(1);
    paint(doc, l, 0, RED);
    doc.addFrame(true);
    expect(hasLinkedCels(doc, l)).toBe(false);
    setContinuous(doc, l, true);
    doc.addFrame(true);
    expect(linked(doc, l)).toEqual([false, true, true]);
    paint(doc, l, 1, BLUE);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 1))).toEqual(['', BLUE, BLUE]);
    doc.history.undo();
    doc.history.undo();
    doc.history.undo();
    expect(l.continuous).toBe(false);
  });

  it('change once in whole-document changes', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1, 2]);
    let n = 0;
    doc.structural('Count', () => doc.forEachCel(() => n++));
    expect(n).toBe(1);
    canvasSize(doc, 6, 1, 1, 0, null);
    expect([0, 1, 2].map((i) => doc.withFrame(i, () => l.x))).toEqual([2, 2, 2]);
    expect([0, 1, 2].map((i) => colorAt(doc, l, i, 2))).toEqual([RED, RED, RED]);
  });

  it('have one opacity', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [1, 2]);
    doc.setCelOpacity(l, [2], 0.5);
    expect([0, 1, 2].map((i) => doc.celOpacityAt(l, i))).toEqual([1, 0.5, 0.5]);
    doc.gotoFrame(1);
    expect(l.celOpacity).toBe(0.5);
    doc.setCelOpacity(l, [1], 0.25);
    expect([0, 1, 2].map((i) => doc.celOpacityAt(l, i))).toEqual([1, 0.25, 0.25]);
  });

  it('share a layer mask and type on every frame of their link', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1]);
    // one mask for the linked frames, so painting it on either shows on both
    addMask(doc, l, 'reveal');
    const masks = [0, 1, 2].map((i) => doc.withFrame(i, () => l.mask));
    expect(masks[0]).not.toBeNull();
    expect(masks[1]).toBe(masks[0]);
    expect(masks[2]).not.toBeNull();
    expect(masks[2]).not.toBe(masks[0]);
    deleteMask(doc, l);
    expect([0, 1, 2].map((i) => doc.withFrame(i, () => l.mask))).toEqual([null, null, null]);
    // type set on frame 2 is on frame 1 too, and undoing it takes it off both
    doc.gotoFrame(1);
    doc.structural('Type', () => {
      l.kind = 'text';
      l.text = { ...defaultTextStyle(), text: 'Hi' };
    });
    const typed = () => [0, 1, 2].map((i) => doc.withFrame(i, () => l.text?.text ?? null));
    expect(typed()).toEqual(['Hi', 'Hi', null]);
    doc.history.undo();
    expect(typed()).toEqual([null, null, null]);
    doc.history.redo();
    expect(typed()).toEqual(['Hi', 'Hi', null]);
  });

  it('stay linked in a duplicated layer, under links of its own', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 2]);
    const d = duplicateLayer(l) as RasterLayer;
    doc.addLayer(d);
    expect(linked(doc, d)).toEqual([true, false, true]);
    expect(layerLinks(doc, d)[0]).not.toBe(layerLinks(doc, l)[0]);
    paint(doc, d, 3, BLUE);
    expect([0, 1, 2].map((i) => colorAt(doc, d, i, 3))).toEqual([BLUE, '', BLUE]);
    expect(colorAt(doc, l, 0, 3)).toBe('');
  });

  it("can't be made on a layer that is the same on all frames, or on a tilemap layer", () => {
    const { doc, l } = animDoc(2);
    l.animated = false;
    expect(linkWhy(doc, l)).toMatch(/same on all frames/);
    expect(() => linkCels(doc, l, [0, 1])).toThrow(/same on all frames/);
    // tilemap cels keep a tileset each in step with their pixels, so they are refused, and so is linking new frames
    l.animated = true;
    l.tilemap = {} as RasterLayer['tilemap'];
    expect(linkWhy(doc, l)).toMatch(/tilemap cels can't be linked/);
    expect(continuousWhy(l)).toMatch(/tilemap cels can't be linked/);
    expect(() => linkCels(doc, l, [0, 1])).toThrow(/tilemap/);
  });
});

describe('linked cels in Aseprite files', () => {
  standInCanvas();

  it('are written once, the later frames pointing at the first, and open linked', () => {
    const { doc, l } = animDoc(4);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1, 3]);
    const { bytes } = exportAseprite(doc, { palette: [] });
    const mine = readAseprite(bytes)
      .cels.filter((c) => c.layer === 0)
      .sort((a, b) => a.frame - b.frame);
    expect(mine.map((c) => [c.frame, c.linkedFrame ?? null])).toEqual([
      [0, null],
      [1, 0],
      [3, 0],
    ]);
    const back = importAseprite(bytes, 'back').doc;
    const bl = back.layers[0] as RasterLayer;
    expect(linked(back, bl)).toEqual([true, true, false, true]);
    expect([0, 1, 2, 3].map((i) => colorAt(back, bl, i, 0))).toEqual([RED, RED, '', RED]);
    back.gotoFrame(1);
    paint(back, bl, 2, BLUE);
    expect([0, 1, 2, 3].map((i) => colorAt(back, bl, i, 2))).toEqual([BLUE, BLUE, '', BLUE]);
  });

  it('linked on every frame open linked on every frame, and can be unlinked', () => {
    const { doc, l } = animDoc(3);
    const other = new RasterLayer('Other', 4, 1);
    doc.layers.unshift(other);
    paint(doc, l, 0, RED);
    linkCels(doc, l, [0, 1, 2]);
    const back = importAseprite(exportAseprite(doc, { palette: [] }).bytes, 'back').doc;
    const bl = back.layers.find((x) => x.name === 'Art') as RasterLayer;
    expect(bl.animated).toBe(true);
    expect(bl.continuous).toBe(false);
    expect(linked(back, bl)).toEqual([true, true, true]);
    // one picture shared by the three frames
    const canvases = [0, 1, 2].map((i) => back.withFrame(i, () => bl.canvas));
    expect(new Set(canvases).size).toBe(1);
    expect([0, 1, 2].map((i) => colorAt(back, bl, i, 0))).toEqual([RED, RED, RED]);
    // without Link New Frames a new empty frame has nothing on the layer
    back.gotoFrame(2);
    back.addFrame(false);
    expect(colorAt(back, bl, 3, 0)).toBe('');
    back.history.undo();
    expect(unlinkCels(back, bl, [2])).toBe(true);
    expect(linked(back, bl)).toEqual([true, true, false]);
    back.gotoFrame(2);
    paint(back, bl, 1, BLUE);
    expect([0, 1, 2].map((i) => colorAt(back, bl, i, 1))).toEqual(['', '', BLUE]);
  });

  it('keep Link New Frames, and a layer that is the same on all frames goes on linking new frames', () => {
    const { doc, l } = animDoc(3);
    paint(doc, l, 0, RED);
    setContinuous(doc, l, true);
    linkCels(doc, l, [0, 1, 2]);
    const shared = new RasterLayer('Shared', 4, 1);
    shared.animated = false;
    shared.ctx.fillStyle = BLUE;
    shared.ctx.fillRect(1, 0, 1, 1);
    doc.layers.unshift(shared);
    const back = importAseprite(exportAseprite(doc, { palette: [] }).bytes, 'back').doc;
    for (const name of ['Art', 'Shared']) {
      const bl = back.layers.find((x) => x.name === name) as RasterLayer;
      expect(bl.animated).toBe(true);
      expect(bl.continuous).toBe(true);
      expect(linked(back, bl)).toEqual([true, true, true]);
      back.gotoFrame(2);
      back.addFrame(true);
      expect(linked(back, bl)).toEqual([true, true, true, true]);
      back.history.undo();
    }
    const bs = back.layers.find((x) => x.name === 'Shared') as RasterLayer;
    expect([0, 1, 2].map((i) => colorAt(back, bs, i, 1))).toEqual([BLUE, BLUE, BLUE]);
  });
});
