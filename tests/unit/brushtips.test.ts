// 0.7.0 pixel tips and stroke options: tip shapes, seeded randomness, pen pressure as dither, the texture, picking
// among a set's brushes, scatter, pattern alignment, spray, and the pencil's plotter putting them all down.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { settings, type Symmetry } from '../../src/app/settings';
import type { Doc } from '../../src/core/doc';
import { ditherOn } from '../../src/core/palette';
import { RampLookup } from '../../src/core/ramp';
import { mirrorPixel, symmetryOrients } from '../../src/core/symmetry';
import {
  newSeed,
  orientOffsets,
  patternPixels,
  Picker,
  pixelRandom,
  pressureLevel,
  scatterOne,
  seededRandom,
  sprayPoints,
  textureStep,
  tipOffsets,
  tipOutline,
  type Offsets,
} from '../../src/core/tips';

let paint: typeof import('../../src/tools/paint');
let stamps: typeof import('../../src/tools/stamp');
beforeAll(async () => {
  // the painting tools load UI modules that listen on the window when they load
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  paint = await import('../../src/tools/paint');
  stamps = await import('../../src/tools/stamp');
});
afterAll(() => {
  vi.unstubAllGlobals();
  settings.symmetry = 'off';
});

/** A tip drawn as rows of '#' and '.'. */
function rows(cells: Offsets | null, n: number): string[] {
  const g = Array.from({ length: n }, () => Array(n).fill(cells ? '.' : '#'));
  for (const [x, y] of cells ?? []) g[y][x] = '#';
  return g.map((r) => r.join(''));
}

/** The pencil's round tip before 0.7.0, which Round keeps. */
function oldRound(n: number): Offsets {
  const out: Offsets = [];
  const c = (n - 1) / 2;
  const r2 = (n / 2) * (n / 2) + (n <= 3 ? 0.6 : 0.2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x - c) ** 2 + (y - c) ** 2 <= r2) out.push([x, y]);
  return out;
}

describe('tip shapes', () => {
  it('fills the square for the square tip and for every shape at 1 px', () => {
    for (const s of ['square', 'round', 'plus', 'diamond', 'line', 'hollow']) expect(tipOffsets(s, 1, 30)).toBeNull();
    for (const n of [2, 5, 16]) expect(tipOffsets('square', n)).toBeNull();
  });

  it('keeps the round tip as it was', () => {
    for (let n = 2; n <= 24; n++) {
      const got = tipOffsets('round', n);
      const old = n > 2 ? oldRound(n) : null;
      // a round tip that fills its square is drawn as the square
      expect(got ?? 'full', `size ${n}`).toEqual(old && old.length < n * n ? old : 'full');
    }
  });

  it('draws a plus with arms to the edges, two pixels thick at even sizes', () => {
    expect(rows(tipOffsets('plus', 5), 5)).toEqual(['..#..', '..#..', '#####', '..#..', '..#..']);
    expect(rows(tipOffsets('plus', 6), 6)).toEqual(['..##..', '..##..', '######', '######', '..##..', '..##..']);
  });

  it('draws a diamond: |dx| + |dy| ≤ ⌊n/2⌋', () => {
    expect(rows(tipOffsets('diamond', 5), 5)).toEqual(['..#..', '.###.', '#####', '.###.', '..#..']);
    expect(rows(tipOffsets('diamond', 7), 7)).toEqual(['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...']);
  });

  it('draws a hollow ring one pixel thick, with no doubled corners', () => {
    expect(rows(tipOffsets('hollow', 7), 7)).toEqual(['..###..', '.#...#.', '#.....#', '#.....#', '#.....#', '.#...#.', '..###..']);
    for (let n = 4; n <= 20; n++) {
      const cells = tipOffsets('hollow', n)!;
      const on = new Set(cells.map(([x, y]) => `${x},${y}`));
      // inside the ring, nothing; every ring pixel is on the round tip's edge
      const round = new Set((tipOffsets('round', n) ?? []).map(([x, y]) => `${x},${y}`));
      expect(cells.every(([x, y]) => round.has(`${x},${y}`))).toBe(true);
      // a thin ring: no 2 × 2 block of ring pixels
      const blocks = cells.filter(([x, y]) => on.has(`${x + 1},${y}`) && on.has(`${x},${y + 1}`) && on.has(`${x + 1},${y + 1}`));
      expect(blocks, `size ${n}`).toEqual([]);
    }
  });

  it('draws a line n pixels long at its angle', () => {
    expect(rows(tipOffsets('line', 5, 0), 5)).toEqual(['.....', '.....', '#####', '.....', '.....']);
    expect(rows(tipOffsets('line', 5, 90), 5)).toEqual(['..#..', '..#..', '..#..', '..#..', '..#..']);
    expect(rows(tipOffsets('line', 4, 45), 4)).toEqual(['...#', '..#.', '.#..', '#...']);
    expect(rows(tipOffsets('line', 4, 135), 4)).toEqual(['#...', '.#..', '..#.', '...#']);
    // 180° is 0° again
    expect(tipOffsets('line', 6, 180)).toEqual(tipOffsets('line', 6, 0));
    for (let n = 2; n <= 16; n++) for (const a of [0, 10, 30, 45, 60, 80, 90, 120, 150]) expect(tipOffsets('line', n, a)!.length, `${n} @${a}`).toBe(n);
  });

  it('turns and flips a tip with its square', () => {
    const line = tipOffsets('line', 4, 45)!;
    // flipped left to right, a line rising to the right falls to the right
    expect(rows(orientOffsets(line, 4, 4), 4)).toEqual(rows(tipOffsets('line', 4, 135), 4));
    // a quarter turn of a flat line stands it up
    expect(rows(orientOffsets(tipOffsets('line', 5, 0)!, 5, 1), 5)).toEqual(rows(tipOffsets('line', 5, 90), 5));
    // the other shapes look the same however they are turned
    for (const s of ['round', 'plus', 'diamond', 'hollow']) {
      for (const n of [4, 5, 8]) {
        const t = tipOffsets(s, n)!;
        for (let o = 0; o < 8; o++) expect(rows(orientOffsets(t, n, o), n), `${s} ${n} turned ${o}`).toEqual(rows(t, n));
      }
    }
  });

  it("outlines a tip's pixels for the cursor", () => {
    expect(tipOutline(null, 3)).toHaveLength(4);
    // a plus has 12 sides
    const plus = tipOutline(tipOffsets('plus', 3), 3);
    expect(plus).toHaveLength(12);
    const len = plus.reduce((n, [x0, y0, x1, y1]) => n + Math.abs(x1 - x0) + Math.abs(y1 - y0), 0);
    expect(len).toBe(12);
    // a ring outlines its inside too: 4 sides out and 4 in
    expect(tipOutline(tipOffsets('hollow', 3), 3)).toHaveLength(8);
  });
});

describe('seeded randomness', () => {
  it('repeats for the same seed', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const xs = Array.from({ length: 20 }, () => a());
    expect(Array.from({ length: 20 }, () => b())).toEqual(xs);
    expect(xs.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(xs).size).toBe(20);
    const s = newSeed();
    expect(Number.isInteger(s) && s >= 0).toBe(true);
  });

  it('gives each pixel its own number, the same each time', () => {
    expect(pixelRandom(7, 3, 4)).toBe(pixelRandom(7, 3, 4));
    expect(pixelRandom(7, 3, 4)).not.toBe(pixelRandom(8, 3, 4));
    expect(pixelRandom(7, 3, 4)).not.toBe(pixelRandom(7, 4, 3));
  });

  it('textures a quarter of the pixels darker, a quarter lighter and keeps half', () => {
    const counts = { '-1': 0, '0': 0, '1': 0 };
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) counts[textureStep(99, x, y)]++;
    const n = 64 * 64;
    expect(counts['-1'] / n).toBeCloseTo(0.25, 1);
    expect(counts['0'] / n).toBeCloseTo(0.5, 1);
    expect(counts['1'] / n).toBeCloseTo(0.25, 1);
  });
});

describe('pen pressure', () => {
  it('steps through the dither levels, full pressure solid', () => {
    expect([0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9, 1].map(pressureLevel)).toEqual([0, 0.125, 0.125, 0.25, 0.5, 0.75, 1, 1]);
    expect(pressureLevel(-1)).toBe(0);
    expect(pressureLevel(2)).toBe(1);
  });
});

describe('picking among a set', () => {
  const run = (mode: 'one' | 'random' | 'order' | 'pingpong', n: number, first: number, seed = 1) => {
    const p = new Picker(n, mode, first, seededRandom(seed));
    return Array.from({ length: 10 }, () => p.next());
  };

  it('keeps to one, goes round in order, or back and forth', () => {
    expect(run('one', 4, 2)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(run('order', 4, 2)).toEqual([2, 3, 0, 1, 2, 3, 0, 1, 2, 3]);
    expect(run('pingpong', 4, 2)).toEqual([2, 3, 2, 1, 0, 1, 2, 3, 2, 1]);
    expect(run('pingpong', 1, 0)).toEqual(Array(10).fill(0));
  });

  it('picks at random, never the same twice running, the same for the same seed', () => {
    const a = run('random', 5, 0, 77);
    expect(run('random', 5, 0, 77)).toEqual(a);
    expect(a.every((v) => v >= 0 && v < 5)).toBe(true);
    expect(a.every((v, i) => i === 0 || v !== a[i - 1])).toBe(true);
  });
});

describe('scatter', () => {
  it('moves stamps within the distance and turns them as asked', () => {
    const rnd = seededRandom(5);
    for (let i = 0; i < 200; i++) {
      const s = scatterOne(rnd, { amount: 6, turn: 'flip', density: 1 })!;
      expect(Math.hypot(s.dx, s.dy)).toBeLessThanOrEqual(6.75);
      expect([0, 4]).toContain(s.o);
    }
    const turns = new Set<number>();
    for (let i = 0; i < 400; i++) turns.add(scatterOne(rnd, { amount: 0, turn: 'any', density: 1 })!.o);
    expect([...turns].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(scatterOne(rnd, { amount: 0, turn: 'off', density: 1 })).toEqual({ dx: 0, dy: 0, o: 0 });
  });

  it('leaves stamps out by density, without changing the stamps after them', () => {
    const all = seededRandom(9);
    const some = seededRandom(9);
    let kept = 0;
    for (let i = 0; i < 400; i++) {
      const a = scatterOne(all, { amount: 4, turn: 'any', density: 1 })!;
      const b = scatterOne(some, { amount: 4, turn: 'any', density: 0.3 });
      if (b) {
        kept++;
        expect(b).toEqual(a);
      }
    }
    expect(kept / 400).toBeCloseTo(0.3, 1);
  });
});

describe('pattern alignment', () => {
  // a 2 × 2 brush: red, green / blue, white
  const base = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]) };
  const at = (p: { data: Uint8ClampedArray }, i: number) => [...p.data.subarray(i * 4, i * 4 + 3)].join(',');

  it('shows the brush tiled from the origin wherever the stamp lands', () => {
    // put down one pixel to the right of the origin: the green pixel comes first
    const p = patternPixels(base, 1, 0, 0, 0);
    expect([0, 1, 2, 3].map((i) => at(p, i))).toEqual(['0,255,0', '255,0,0', '255,255,255', '0,0,255']);
    // lined up with the origin: the brush as it is
    expect(patternPixels(base, 6, 4, 0, 0).data).toEqual(base.data);
    expect(patternPixels(base, -3, 7, 1, 1).data).toEqual(base.data);
  });
});

describe('spray', () => {
  it('lands dots in the circle', () => {
    const pts = sprayPoints(seededRandom(3), 10.5, 10.5, 9, 500);
    expect(pts).toHaveLength(500);
    expect(pts.every(([x, y]) => Math.hypot(x + 0.5 - 10.5, y + 0.5 - 10.5) <= 5.3)).toBe(true);
    expect(new Set(pts.map((p) => p.join(','))).size).toBeGreaterThan(40);
  });
});

// ---------- the plotter ----------

/** A stand-in 2D context that keeps each pixel's last colour. */
function colourCtx() {
  const px = new Map<string, string>();
  const ctx = {
    fillStyle: '' as unknown,
    fillRect(x: number, y: number, w: number, h: number) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px.set(`${xx},${yy}`, String(this.fillStyle));
    },
    clearRect(x: number, y: number, w: number, h: number) {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px.delete(`${xx},${yy}`);
    },
    drawImage() {
      throw new Error('the per-pixel path is expected here');
    },
  };
  return { px, ctx: ctx as unknown as CanvasRenderingContext2D };
}

const doc = (w = 32, h = 32) => ({ width: w, height: h }) as Doc;
type PlotterOpts = ConstructorParameters<typeof import('../../src/tools/paint').PixelPlotter>[1];
const plotter = (ctx: CanvasRenderingContext2D, o: Partial<PlotterOpts>, color = '#336699', d = doc()) =>
  new paint.PixelPlotter(ctx, { size: 1, shape: 'square', pixelPerfect: false, ink: 'normal', ...o }, color, d, () => {}, null);

describe('the pencil plotter', () => {
  it('puts the shaped tip down', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    plotter(ctx, { size: 5, shape: 'plus' }).point(10, 10);
    expect(px.size).toBe(9);
    expect(px.has('10,8') && px.has('12,10') && !px.has('9,9')).toBe(true);
  });

  it('leaves no gaps in a stroke of the line tip', () => {
    settings.symmetry = 'off';
    for (const angle of [0, 30, 45, 60, 90, 135]) {
      for (const [x1, y1] of [
        [20, 20],
        [20, 4],
        [4, 20],
        [20, -12],
      ]) {
        const { px, ctx } = colourCtx();
        const p = plotter(ctx, { size: 5, shape: 'line', angle }, '#000000', doc(64, 64));
        p.point(30, 30);
        p.lineTo(30 + x1, 30 + y1);
        // every pixel the straight path from start to end crosses is painted, so the band has no holes
        const holes: string[] = [];
        for (let t = 0; t <= 1; t += 0.01) {
          const x = Math.round(30 + x1 * t);
          const y = Math.round(30 + y1 * t);
          if (!px.has(`${x},${y}`)) holes.push(`${x},${y}`);
        }
        expect(holes, `${angle}° to ${x1},${y1}`).toEqual([]);
        // and seen across the stroke, painted pixels come in one run
        const mid = Math.round(30 + x1 / 2);
        const col = [...px.keys()].filter((k) => Number(k.split(',')[0]) === mid).map((k) => Number(k.split(',')[1])).sort((a, b) => a - b);
        if (Math.abs(x1) >= Math.abs(y1) && col.length) expect(col[col.length - 1] - col[0] + 1, `${angle}° column ${mid}`).toBe(col.length);
      }
    }
  });

  it('mirrors a line tip as a line, turned with its image', () => {
    for (const mode of ['vertical', 'horizontal', 'diagonal', 'eight'] as Symmetry[]) {
      settings.symmetry = mode;
      const { px, ctx } = colourCtx();
      plotter(ctx, { size: 5, shape: 'line', angle: 30 }).point(6, 9);
      for (const k of px.keys()) {
        const [x, y] = k.split(',').map(Number);
        for (const o of symmetryOrients(mode)) expect(px.has(mirrorPixel(x, y, o, 32, 32).join(',')), `${mode}: ${k}`).toBe(true);
      }
    }
    settings.symmetry = 'off';
  });

  it('thins out under light pen pressure in a dither pattern, and fills the gaps when asked', () => {
    settings.symmetry = 'off';
    const half = colourCtx();
    plotter(half.ctx, { size: 8, pressure: 'dither' }).point(10, 10, 0.5);
    expect(half.px.size).toBe(32);
    for (const k of half.px.keys()) expect(ditherOn(0.5, ...(k.split(',').map(Number) as [number, number]))).toBe(true);
    // full pressure (and the mouse) paints solid
    const full = colourCtx();
    plotter(full.ctx, { size: 8, pressure: 'dither' }).point(10, 10, 1);
    expect(full.px.size).toBe(64);
    // the gaps take the background colour
    const bg = colourCtx();
    plotter(bg.ctx, { size: 8, pressure: 'bg', color2: '#ffffff' }).point(10, 10, 0.5);
    expect(bg.px.size).toBe(64);
    expect(new Set(bg.px.values())).toEqual(new Set(['#336699', '#ffffff']));
    // or a lighter shade of the paint
    const shade = colourCtx();
    plotter(shade.ctx, { size: 8, pressure: 'shade' }).point(10, 10, 0.5);
    expect(new Set(shade.px.values()).size).toBe(2);
  });

  it('eases the pressure along a line', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    const p = plotter(ctx, { pressure: 'dither' });
    p.point(0, 0, 0);
    p.lineTo(30, 0, 1);
    const xs = [...px.keys()].map((k) => Number(k.split(',')[0]));
    // nothing at the light start, solid at the end
    expect(xs.filter((x) => x < 3)).toEqual([]);
    expect([27, 28, 29, 30].every((x) => px.has(`${x},0`))).toBe(true);
  });

  it('textures the paint with a shade lighter and darker, the same for the same seed', () => {
    settings.symmetry = 'off';
    const a = colourCtx();
    plotter(a.ctx, { size: 16, texture: true, seed: 11 }).point(10, 10);
    const b = colourCtx();
    plotter(b.ctx, { size: 16, texture: true, seed: 11 }).point(10, 10);
    expect([...a.px]).toEqual([...b.px]);
    expect(new Set(a.px.values()).size).toBe(3);
    expect([...a.px.values()].filter((c) => c === '#336699').length).toBeGreaterThan(80);
  });

  it('textures with the swatches (Use swatches)', () => {
    settings.symmetry = 'off';
    const pal = [
      { r: 0x11, g: 0x22, b: 0x44 },
      { r: 0x33, g: 0x66, b: 0x99 },
      { r: 0x88, g: 0xbb, b: 0xee },
    ];
    const { px, ctx } = colourCtx();
    plotter(ctx, { size: 16, texture: true, seed: 3, stepPalette: pal }).point(10, 10);
    expect(new Set(px.values())).toEqual(new Set(['#112244', '#336699', '#88bbee']));
    // the shading inks' own swatches are theirs alone
    const other = colourCtx();
    plotter(other.ctx, { size: 16, texture: true, seed: 3, shadePalette: pal }).point(10, 10);
    expect(new Set(other.px.values()).has('#112244')).toBe(false);
  });

  it("textures along the colour's ramp with Use swatches, and with the next swatch for a colour in none", () => {
    settings.symmetry = 'off';
    const ramps = new RampLookup([{ name: 'Blues', colors: ['#0a1020', '#2a5080', '#336699', '#99ccff'] }]);
    const pal = [
      { r: 0x11, g: 0x22, b: 0x44 },
      { r: 0x33, g: 0x66, b: 0x99 },
      { r: 0x88, g: 0xbb, b: 0xee },
    ];
    const { px, ctx } = colourCtx();
    plotter(ctx, { size: 16, texture: true, seed: 3, stepRamps: ramps, stepPalette: pal }).point(10, 10);
    expect(new Set(px.values())).toEqual(new Set(['#2a5080', '#336699', '#99ccff']));
    const off = colourCtx();
    plotter(off.ctx, { size: 16, texture: true, seed: 3, stepRamps: ramps, stepPalette: pal }, '#88bbee').point(10, 10);
    expect([...new Set(off.px.values())].every((c) => ['#336699', '#88bbee'].includes(c)), 'the lightest swatch stays as it is').toBe(true);
  });
});

describe('custom brushes along a pencil stroke', () => {
  /** A one-pixel stamp of a colour. */
  const dot = (r: number, g: number, b: number) => new stamps.Stamp({ width: 1, height: 1, data: new Uint8ClampedArray([r, g, b, 255]) });
  const stroke = (brushes: import('../../src/tools/stamp').Stamp[][], o: Partial<import('../../src/tools/stamp').StampStroke> = {}) => ({
    brushes,
    first: 0,
    pick: 'one' as const,
    spacing: 0,
    scatter: { amount: 0, turn: 'off' as const, density: 1 },
    align: 'pointer' as const,
    ...o,
  });

  it('spaces stamps out', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    // texture on: the plotter goes pixel by pixel, which the stand-in context can follow
    const p = plotter(ctx, { stroke: stroke([[dot(255, 0, 0)]], { spacing: 5 }), texture: true, seed: 1 });
    p.point(0, 0);
    p.lineTo(20, 0);
    expect([...px.keys()].sort((a, b) => Number(a.split(',')[0]) - Number(b.split(',')[0]))).toEqual(['0,0', '5,0', '10,0', '15,0', '20,0']);
  });

  it('takes the brushes of a set in order, and an animated brush frame by frame', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    const red = dot(255, 0, 0);
    const green = dot(0, 255, 0);
    const blue = dot(0, 0, 255);
    // tile mode: the plotter goes pixel by pixel, which the stand-in context can follow
    const p = plotter(ctx, { stroke: stroke([[red], [green, blue]], { pick: 'order', spacing: 2 }), wrap: { w: 32, h: 32 } });
    p.point(0, 0);
    p.lineTo(10, 0);
    const at = (x: number) => px.get(`${x},0`)?.replace(/,1\.000\)$/, ')');
    // red, the animated brush's first frame, red, its second frame…
    expect([0, 2, 4, 6, 8, 10].map(at)).toEqual(['rgba(255,0,0)', 'rgba(0,255,0)', 'rgba(255,0,0)', 'rgba(0,0,255)', 'rgba(255,0,0)', 'rgba(0,255,0)']);
  });

  it('scatters before symmetry, so the mirror image matches', () => {
    settings.symmetry = 'vertical';
    const { px, ctx } = colourCtx();
    // an L-shaped 2 × 2 stamp, so turns show
    const l = new stamps.Stamp({ width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255]) });
    const p = plotter(ctx, { stroke: stroke([[l]], { scatter: { amount: 4, turn: 'any', density: 1 }, spacing: 3 }), texture: true, seed: 5 });
    p.point(5, 5);
    p.lineTo(5, 25);
    expect(px.size).toBeGreaterThan(8);
    for (const k of px.keys()) {
      const [x, y] = k.split(',').map(Number);
      expect(px.has(`${31 - x},${y}`), k).toBe(true);
    }
    settings.symmetry = 'off';
  });

  it('paints a pattern lined up with the canvas, seamless across stamps', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    // a 2 × 1 brush: red then blue
    const rb = new stamps.Stamp({ width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]) });
    const p = plotter(ctx, { stroke: stroke([[rb]], { align: 'canvas' }), wrap: { w: 32, h: 32 } });
    p.point(3, 0);
    p.lineTo(9, 0);
    for (let x = 3; x <= 10; x++) expect(px.get(`${x},0`)?.startsWith(x % 2 ? 'rgba(0,0,255' : 'rgba(255,0,0'), `x ${x}`).toBe(true);
  });

  it('previews the stamp a random set picks first, as the stroke then puts down', () => {
    const red = dot(255, 0, 0);
    const green = dot(0, 255, 0);
    const blue = dot(0, 0, 255);
    const s = stroke([[red], [green], [blue]], { pick: 'random' });
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const first = new stamps.StampSequence(s, stamps.stampRandom(seed)).next()!.st;
      const { px, ctx } = colourCtx();
      plotter(ctx, { stroke: s, seed, wrap: { w: 32, h: 32 } }).point(4, 4);
      const want = first === red ? 'rgba(255,0,0' : first === green ? 'rgba(0,255,0' : 'rgba(0,0,255';
      expect(px.get('4,4')?.startsWith(want), `seed ${seed}`).toBe(true);
    }
  });
});

describe('the spray dot', () => {
  it('puts the tip down without spacing or corner clean-up', () => {
    settings.symmetry = 'off';
    const { px, ctx } = colourCtx();
    const p = plotter(ctx, { size: 3, shape: 'plus', pixelPerfect: true });
    p.dot(5, 5);
    p.dot(6, 5);
    expect(px.size).toBe(8);
    expect(p.last).toBeNull();
  });
});
