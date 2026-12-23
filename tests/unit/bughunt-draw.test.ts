// Bugs found in the 0.6.0 drawing tools bug hunt, kept from coming back.
import { describe, expect, it } from 'vitest';
import { settings, toolOptions } from '../../src/app/settings';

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
