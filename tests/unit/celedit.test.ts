import { describe, expect, it } from 'vitest';
import { createCanvas } from '../../src/core/canvas';
import { addPictures, clearCels, copyCels, copyFrames, copyFramesTo, moveCels, pasteCels, pasteFrames, runTarget } from '../../src/core/celedit';
import { layerLinks, linkCels, setContinuous, sharedLinks } from '../../src/core/cellinks';
import { Doc } from '../../src/core/doc';
import { RasterLayer } from '../../src/core/layer';
import { standInCanvas } from './standin';

const RED = '#ff0000';
const BLUE = '#0000ff';
const GREEN = '#00ff00';

/** A document 4 × 1 px with the named layers (bottom first) and n frames of 100 ms, on the first frame. */
function animDoc(n: number, ...names: string[]) {
  const doc = new Doc('Test', 4, 1);
  const layers = (names.length ? names : ['Art']).map((name) => new RasterLayer(name, 4, 1));
  doc.layers.push(...layers);
  doc.activeId = layers[0].id;
  doc.initFrames([...Array(n).keys()].map((i) => ({ id: `F${i}`, duration: 100 })), 0, []);
  return { doc, layers };
}

/** Paints pixel x of a layer on frame i, as one undo step. */
function paint(doc: Doc, l: RasterLayer, i: number, x: number, color: string) {
  doc.gotoFrame(i);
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

/** Pixel x of a layer on every frame. */
const row = (doc: Doc, l: RasterLayer, x: number) => doc.frames.map((_, i) => colorAt(doc, l, i, x));

const linked = (doc: Doc, l: RasterLayer) => sharedLinks(layerLinks(doc, l)).map((k) => k !== null);

/** A picture w × 1 px of one colour. */
function picture(w: number, color: string) {
  const c = createCanvas(w, 1);
  c.ctx.fillStyle = color;
  c.ctx.fillRect(0, 0, w, 1);
  return c.canvas;
}

describe('runs of frames dropped in the timeline', () => {
  it('stay inside the animation', () => {
    expect(runTarget(5, 2, 4)).toBe(3);
    expect(runTarget(5, 2, -1)).toBe(0);
    expect(runTarget(5, 2, 2)).toBe(2);
  });
});

describe('copying and pasting frames', () => {
  standInCanvas();

  it('pastes them after the current frame with every layer and their durations, as one undo step', () => {
    const { doc, layers } = animDoc(2, 'Body', 'Sky');
    const [body, sky] = layers;
    sky.animated = false;
    paint(doc, body, 0, 0, RED);
    paint(doc, body, 1, 0, BLUE);
    doc.setFrameDuration([1], 250);
    const clip = copyFrames(doc, [1]);
    doc.gotoFrame(0);
    expect(pasteFrames(doc, clip, 0)).toEqual([1]);
    expect(doc.frames.map((f) => f.duration)).toEqual([100, 250, 250]);
    expect(doc.frameIndex).toBe(1);
    expect(row(doc, body, 0)).toEqual([RED, BLUE, BLUE]);
    expect(sky.animated).toBe(false);
    // the paste is a copy: painting it leaves the frame it came from alone
    paint(doc, body, 1, 1, GREEN);
    expect(row(doc, body, 1)).toEqual(['', GREEN, '']);
    doc.history.undo();
    doc.history.undo();
    expect(doc.frames.length).toBe(2);
  });

  it('pastes them into another document, making the layers it lacks', () => {
    const { doc, layers } = animDoc(2, 'Body', 'Hat');
    paint(doc, layers[0], 1, 0, RED);
    paint(doc, layers[1], 1, 1, BLUE);
    const clip = copyFrames(doc, [0, 1]);
    const other = animDoc(1, 'Mine');
    pasteFrames(other.doc, clip, 0);
    expect(other.doc.frames.length).toBe(3);
    const made = other.doc.layers[1] as RasterLayer;
    expect(made.name).toBe('Hat');
    expect(row(other.doc, other.layers[0], 0)).toEqual(['', '', RED]);
    expect(row(other.doc, made, 1)).toEqual(['', '', BLUE]);
  });
});

describe('copying, cutting and pasting cels', () => {
  standInCanvas();

  it('pastes cels from the current frame on, adding frames as needed', () => {
    const { doc, layers } = animDoc(2);
    const [l] = layers;
    paint(doc, l, 0, 0, RED);
    paint(doc, l, 1, 0, BLUE);
    const clip = copyCels(doc, l, [0, 1]);
    expect(pasteCels(doc, clip, l, 1)).toEqual([1, 2]);
    expect(row(doc, l, 0)).toEqual([RED, RED, BLUE]);
    doc.history.undo();
    expect(row(doc, l, 0)).toEqual([RED, BLUE]);
  });

  it('cuts cels: they empty, and paste back elsewhere', () => {
    const { doc, layers } = animDoc(3);
    const [l] = layers;
    paint(doc, l, 1, 0, RED);
    const clip = copyCels(doc, l, [1]);
    clearCels(doc, l, [1]);
    expect(row(doc, l, 0)).toEqual(['', '', '']);
    pasteCels(doc, clip, l, 2);
    expect(row(doc, l, 0)).toEqual(['', '', RED]);
  });
});

describe('dragging cels and frames', () => {
  standInCanvas();

  it('moves cels along their layer, keeping their links, and copies them with Alt', () => {
    const { doc, layers } = animDoc(4);
    const [l] = layers;
    paint(doc, l, 0, 0, RED);
    linkCels(doc, l, [0, 1]);
    expect(moveCels(doc, l, 1, 1, 3, false)).toEqual([3]);
    expect(row(doc, l, 0)).toEqual([RED, '', '', RED]);
    expect(linked(doc, l)).toEqual([true, false, false, true]);
    paint(doc, l, 3, 1, BLUE);
    expect(row(doc, l, 1)).toEqual([BLUE, '', '', BLUE]);
    moveCels(doc, l, 0, 0, 2, true);
    expect(row(doc, l, 0)).toEqual([RED, '', RED, RED]);
    expect(linked(doc, l)).toEqual([true, false, false, true]);
  });

  it('moves cels to another layer', () => {
    const { doc, layers } = animDoc(2, 'Body', 'Arm');
    const [body, arm] = layers;
    paint(doc, body, 1, 0, RED);
    moveCels(doc, body, 1, 1, 1, false, arm);
    expect(row(doc, body, 0)).toEqual(['', '']);
    expect(row(doc, arm, 0)).toEqual(['', RED]);
    doc.history.undo();
    expect(row(doc, body, 0)).toEqual(['', RED]);
    expect(row(doc, arm, 0)).toEqual(['', '']);
  });

  it('copies frames with Alt+drag, linking the cels of a continuous layer', () => {
    const { doc, layers } = animDoc(2, 'Body', 'Cape');
    const [body, cape] = layers;
    paint(doc, body, 0, 0, RED);
    paint(doc, cape, 0, 1, BLUE);
    setContinuous(doc, cape, true);
    expect(copyFramesTo(doc, 0, 0, 2)).toEqual([2]);
    expect(doc.frameIndex).toBe(2);
    expect(row(doc, body, 0)).toEqual([RED, '', RED]);
    expect(linked(doc, body)).toEqual([false, false, false]);
    expect(linked(doc, cape)).toEqual([true, false, true]);
  });
});

describe('pictures dropped on the timeline', () => {
  standInCanvas();

  it('one becomes a new layer with the picture on the frame it was dropped on', () => {
    const { doc } = animDoc(3);
    const l = addPictures(doc, 'Sword', [{ canvas: picture(2, RED) }], 1);
    expect(doc.layers.indexOf(l)).toBe(1);
    expect(doc.active).toBe(l);
    expect(row(doc, l, 1)).toEqual(['', RED, '']);
    doc.history.undo();
    expect(doc.layers.length).toBe(1);
  });

  it('several are inserted as frames there, on a new layer', () => {
    const { doc, layers } = animDoc(2);
    paint(doc, layers[0], 1, 0, GREEN);
    const l = addPictures(doc, 'Run', [{ canvas: picture(4, RED), duration: 80 }, { canvas: picture(4, BLUE), duration: 120 }], 1);
    expect(doc.frames.map((f) => f.duration)).toEqual([100, 80, 120, 100]);
    expect(row(doc, l, 0)).toEqual(['', RED, BLUE, '']);
    expect(row(doc, layers[0], 0)).toEqual(['', '', '', GREEN]);
  });
});
