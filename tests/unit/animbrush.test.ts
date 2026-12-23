// 0.7.0 animated brushes: where a click across animation frames puts each of the brush's frames, and frames that
// have to be added (or are left out) at the end; frames taking turns along a stroke are in brushtips.test.ts.
import { describe, expect, it } from 'vitest';
import { acrossFrames, brushFrame, type LibBrush } from '../../src/core/brushlib';

describe('stamping an animated brush across frames', () => {
  it('puts brush frame k on animation frame k from the current one', () => {
    expect(acrossFrames(0, 4, 3, true)).toEqual({ targets: [0, 1, 2], add: 0 });
    expect(acrossFrames(1, 4, 3, false)).toEqual({ targets: [1, 2, 3], add: 0 });
  });

  it('adds the frames that are missing at the end, when asked to', () => {
    expect(acrossFrames(2, 4, 4, true)).toEqual({ targets: [2, 3, 4, 5], add: 2 });
    expect(acrossFrames(0, 1, 6, true)).toEqual({ targets: [0, 1, 2, 3, 4, 5], add: 5 });
  });

  it('stamps only the frames there are, when frames are not to be added', () => {
    expect(acrossFrames(2, 4, 4, false)).toEqual({ targets: [2, 3], add: 0 });
    expect(acrossFrames(3, 4, 2, false)).toEqual({ targets: [3], add: 0 });
  });
});

describe('an animated brush', () => {
  const b: LibBrush = { id: 'a', name: 'Flame', w: 1, h: 1, frames: [0, 1, 2].map((v) => Uint8ClampedArray.from([v, 0, 0, 255])) };

  it('goes round its frames, forwards and back', () => {
    expect([0, 1, 2, 3, 4, -1].map((k) => brushFrame(b, k).data[0])).toEqual([0, 1, 2, 0, 1, 2]);
  });
});
