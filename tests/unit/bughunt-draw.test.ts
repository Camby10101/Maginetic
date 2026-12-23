// Bugs found in the 0.6.0 drawing tools bug hunt, kept from coming back.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { settings, toolOptions, type Symmetry } from '../../src/app/settings';
import type { Doc } from '../../src/core/doc';
import { mirrorArea, mirrorPixel, symmetryOrients } from '../../src/core/symmetry';

// the painting tools load UI modules that listen on the window when they load
let paint: typeof import('../../src/tools/paint');
let stamps: typeof import('../../src/tools/stamp');
beforeAll(async () => {
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
  paint = await import('../../src/tools/paint');
  stamps = await import('../../src/tools/stamp');
});
afterAll(() => {
  vi.unstubAllGlobals();
  settings.symmetry = 'off';
});

/** A stand-in 2D context that keeps the set of pixels filled. */
function pixelCtx() {
  const px = new Set<string>();
  const each = (x: number, y: number, w: number, h: number, fn: (k: string) => void) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) fn(`${xx},${yy}`);
  };
  const ctx = {
    fillStyle: '',
    fillRect: (x: number, y: number, w: number, h: number) => each(x, y, w, h, (k) => px.add(k)),
    clearRect: (x: number, y: number, w: number, h: number) => each(x, y, w, h, (k) => px.delete(k)),
  };
  return { px, ctx: ctx as unknown as CanvasRenderingContext2D };
}

describe('pencil symmetry', () => {
  it('mirrors tips of every size exactly, even ones', () => {
    for (const [W, H] of [
      [32, 32],
      [33, 33],
      [32, 20],
      [31, 21],
    ]) {
      for (const mode of ['vertical', 'horizontal', 'both', 'diagonal', 'antidiagonal', 'diagonals', 'eight'] as Symmetry[]) {
        settings.symmetry = mode;
        for (const size of [1, 2, 3, 4]) {
          for (const shape of ['square', 'round']) {
            const { px, ctx } = pixelCtx();
            const p = new paint.PixelPlotter(ctx, { size, shape, pixelPerfect: false, ink: 'normal' }, '#000000', { width: W, height: H } as Doc, () => {}, null);
            p.point(3, 2);
            p.lineTo(9, 6);
            const missing: string[] = [];
            for (const k of px) {
              const [x, y] = k.split(',').map(Number);
              for (const o of symmetryOrients(mode)) {
                const [mx, my] = mirrorPixel(x, y, o, W, H);
                if (mx >= 0 && my >= 0 && mx < W && my < H && !px.has(`${mx},${my}`)) missing.push(`${k}->${mx},${my}`);
              }
            }
            expect(missing, `${W}x${H} ${mode} size ${size} ${shape}`).toEqual([]);
          }
        }
      }
    }
  });

  it('puts an even tip on the mirrored pixels: a 2 px tip at the left edge lands at the right edge', () => {
    settings.symmetry = 'vertical';
    const { px, ctx } = pixelCtx();
    new paint.PixelPlotter(ctx, { size: 2, shape: 'square', pixelPerfect: false, ink: 'normal' }, '#000000', { width: 16, height: 16 } as Doc, () => {}, null).point(0, 0);
    expect([...px].sort()).toEqual(['0,0', '0,1', '1,0', '1,1', '14,0', '14,1', '15,0', '15,1']);
  });
});

describe('pencil inks with a custom brush', () => {
  it('keeps the brush alpha on the background colour of the two-colour dither', () => {
    settings.symmetry = 'off';
    // a 2 × 1 brush: an opaque pixel, then a half-transparent one
    const st = new stamps.Stamp({ width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 128]) });
    const styles = new Map<string, string>();
    const ctx = {
      fillStyle: '',
      fillRect(x: number, y: number) {
        styles.set(`${x},${y}`, this.fillStyle);
      },
    };
    const p = new paint.PixelPlotter(ctx as unknown as CanvasRenderingContext2D, { size: 1, shape: 'square', pixelPerfect: false, ink: 'dither2', color2: '#00ff00', stamp: st }, '#0000ff', { width: 16, height: 16 } as Doc, () => {}, null);
    // both cells of the checker: the brush's second pixel lands on one, then on the other
    p.point(4, 4);
    p.point(4, 6);
    p.point(5, 8);
    const alphaOf = (s: string | undefined) => Number(/rgba\(.*,([\d.]+)\)$/.exec(s ?? '')?.[1] ?? 1);
    for (const k of ['5,4', '5,6', '6,8']) expect(alphaOf(styles.get(k)), `${k}: ${styles.get(k)}`).toBeCloseTo(128 / 255, 2);
    for (const k of ['4,4', '4,6', '5,8']) expect(alphaOf(styles.get(k)), `${k}: ${styles.get(k)}`).toBe(1);
    // and both colours are there
    const colours = new Set([...styles.values()].map((s) => s.replace(/,[\d.]+\)$/, ')')));
    expect(colours).toEqual(new Set(['rgba(255,0,0)', 'rgba(0,255,0)']));
  });
});

describe('tool options kept in the settings', () => {
  it('gives a tool built again inside another the same options object', () => {
    // the pattern of the real tools: the eraser is a brush underneath (the brush's field asks for 'brush' options
    // again) and its pixel mode is a second pencil (asking for 'pencil' options again)
    class Pencil {
      opts = toolOptions('bh-pencil', { size: 1, smoothing: 0 });
    }
    class Brush {
      opts: Record<string, unknown> = toolOptions('bh-brush', { size: 24 });
    }
    class Eraser extends Brush {
      opts: Record<string, unknown> = toolOptions('bh-eraser', { size: 40, mode: 'brush' });
      pencil = new Pencil();
    }
    const brush = new Brush();
    const pencil = new Pencil();
    const eraser = new Eraser();
    pencil.opts.size = 5;
    pencil.opts.smoothing = 40;
    brush.opts.size = 77;
    eraser.opts.size = 33;
    // what gets saved is what the real tools changed
    expect(settings.toolOptions['bh-pencil']).toBe(pencil.opts);
    expect(settings.toolOptions['bh-brush']).toBe(brush.opts);
    expect(settings.toolOptions['bh-eraser']).toBe(eraser.opts);
    const saved = JSON.parse(JSON.stringify(settings.toolOptions));
    expect(saved['bh-pencil']).toEqual({ size: 5, smoothing: 40 });
    expect(saved['bh-brush']).toEqual({ size: 77 });
    expect(saved['bh-eraser']).toEqual({ size: 33, mode: 'brush' });
  });

  it('still merges stored values over the defaults, and survives damaged entries', () => {
    settings.toolOptions['bh-stored'] = { size: 9, gone: true };
    const o = toolOptions('bh-stored', { size: 1, shape: 'square' });
    expect(o).toEqual({ size: 9, shape: 'square' });
    // a later version's extra option joins the same object
    const again = toolOptions('bh-stored', { size: 1, shape: 'square', tint: false });
    expect(again).toBe(o);
    expect(again).toEqual({ size: 9, shape: 'square', tint: false });
    // settings replaced wholesale (or damaged) start afresh rather than reusing a stale object
    (settings.toolOptions as Record<string, unknown>)['bh-stored'] = 7;
    const fresh = toolOptions('bh-stored', { size: 1 });
    expect(fresh).not.toBe(o);
    expect(fresh).toEqual({ size: 1 });
  });
});

describe('shape symmetry off the canvas', () => {
  it('draws shapes over all that their turned images bring onto a canvas that is not square', () => {
    // a square canvas, or the straight mirrors on any canvas, only ever need the canvas itself
    expect(mirrorArea('eight', 32, 32)).toEqual({ x: 0, y: 0, w: 32, h: 32 });
    expect(mirrorArea('both', 48, 16)).toEqual({ x: 0, y: 0, w: 48, h: 16 });
    // 48 × 16 with the \ diagonal through (24, 8): a shape up to 16 px above or below the canvas lands on it turned
    expect(mirrorArea('diagonal', 48, 16)).toEqual({ x: 0, y: -16, w: 48, h: 48 });
    expect(mirrorArea('eight', 16, 48)).toEqual({ x: -16, y: 0, w: 48, h: 48 });
    // every pixel any image puts on the canvas comes from inside the area
    for (const [W, H] of [
      [48, 16],
      [33, 20],
      [20, 33],
      [31, 21],
    ]) {
      for (const mode of ['diagonal', 'antidiagonal', 'diagonals', 'eight']) {
        const a = mirrorArea(mode, W, H);
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            for (const o of symmetryOrients(mode)) {
              const [sx, sy] = mirrorPixel(x, y, o, W, H);
              expect(sx >= a.x && sy >= a.y && sx < a.x + a.w && sy < a.y + a.h, `${W}x${H} ${mode}: ${x},${y} from ${sx},${sy}`).toBe(true);
            }
          }
        }
      }
    }
  });
});
