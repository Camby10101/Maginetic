// The 0.7.0 bug hunt's interface pass: what a brush's picture in the Brushes panel and the brush menu shows.
import { describe, expect, it } from 'vitest';
import { starterSets } from '../../src/app/starterbrushes';
import { brushPicture, type LibBrush } from '../../src/core/brushlib';
import { opaqueBounds, type BrushPixels } from '../../src/core/brushes';

const starter = (set: string, brush: string): LibBrush => {
  const b = starterSets()
    .find((s) => s.set.name === set)
    ?.set.brushes.find((x) => x.name === brush);
  if (!b) throw new Error(`no starter brush ${set} › ${brush}`);
  return b;
};

/** Opaque pixels, as "x,y" from the top left. */
const shown = (p: BrushPixels) => {
  const out: string[] = [];
  for (let i = 0; i < p.width * p.height; i++) if (p.data[i * 4 + 3]) out.push(`${i % p.width},${Math.floor(i / p.width)}`);
  return out;
};

/** A w × h brush with these frames, each a list of opaque [x, y]. */
const brush = (w: number, h: number, frames: [number, number][][]): LibBrush => ({
  id: 'b',
  name: 'B',
  w,
  h,
  frames: frames.map((px) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (const [x, y] of px) d.set([200, 60, 60, 255], (y * w + x) * 4);
    return d;
  }),
});

describe('brush pictures', () => {
  it('leave out the see-through rows a starter brush keeps above its art', () => {
    // the Sprout is 3 × 11 so its stamps stand on the same line as the tall grass; only its bottom 5 rows show
    const sprout = starter('Grass', 'Sprout');
    expect([sprout.w, sprout.h]).toEqual([3, 11]);
    const p = brushPicture(sprout);
    expect([p.width, p.height]).toEqual([3, 5]);
    expect(opaqueBounds(p)).toEqual({ x: 0, y: 0, w: 3, h: 5 });
    // the same pixels, moved up
    const whole = { width: sprout.w, height: sprout.h, data: sprout.frames[0] };
    expect(shown(p)).toEqual(shown(whole).map((s) => s.replace(/,(\d+)$/, (_, y) => `,${Number(y) - 6}`)));
  });

  it('frame the art of every padded grass and flower brush, and leave whole ones as they are', () => {
    for (const s of starterSets()) {
      for (const b of s.set.brushes) {
        const p = brushPicture(b);
        const r = opaqueBounds(p);
        // nothing see-through all along an edge
        expect(r, `${s.set.name} › ${b.name}`).toEqual({ x: 0, y: 0, w: p.width, h: p.height });
      }
    }
    const tall = starter('Grass', 'Tall Grass');
    expect(brushPicture(tall).data).toBe(tall.frames[0]);
    const poppy = brushPicture(starter('Flowers', 'Poppy'));
    expect([poppy.width, poppy.height]).toEqual([5, 7]);
  });

  it('show an animated brush at its fullest frame, its frames lined up', () => {
    // the Twinkle starts from a single dot in the middle of 7 × 7 and grows into a star
    const tw = starter('Sparkles', 'Twinkle');
    expect(tw.frames.length).toBe(4);
    const p = brushPicture(tw);
    expect([p.width, p.height]).toEqual([7, 7]);
    expect(shown(p).length).toBeGreaterThan(10);
    // a frame asked for is cut to all the frames' bounds, so the dot stays in the middle
    expect(shown(brushPicture(tw, 0))).toEqual(['3,3']);
    // frames whose art moves: the picture holds where every frame draws
    const moving = brush(6, 6, [[[1, 4]], [[2, 2], [3, 2]], [[4, 1]]]);
    const f0 = brushPicture(moving, 0);
    expect([f0.width, f0.height]).toEqual([4, 4]);
    expect(shown(f0)).toEqual(['0,3']);
    expect(shown(brushPicture(moving))).toEqual(['1,1', '2,1']);
  });

  it('keep a brush with nothing showing whole', () => {
    const empty = brush(4, 3, [[]]);
    const p = brushPicture(empty);
    expect([p.width, p.height]).toEqual([4, 3]);
  });
});
