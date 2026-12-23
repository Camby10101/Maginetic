import { describe, expect, it } from 'vitest';
import { onionFrames } from '../../src/core/onion';

const frames = (g: ReturnType<typeof onionFrames>) => g.map((x) => `${x.side < 0 ? '-' : '+'}${x.k}:${x.i}`);

describe('onion skin frames', () => {
  it('shows the neighbours, farthest first on each side', () => {
    expect(frames(onionFrames(4, 10, 2, 1, null))).toEqual(['-2:2', '-1:3', '+1:5']);
  });

  it('leaves out frames past the ends of the animation', () => {
    expect(frames(onionFrames(0, 3, 2, 3, null))).toEqual(['+2:2', '+1:1']);
  });

  it('wraps round the current tag when looping, as Aseprite does', () => {
    // tag on frames 3–6: the first frame's previous ghost is the tag's last frame, the last frame's next is its first
    expect(frames(onionFrames(3, 10, 1, 1, { from: 3, to: 6 }))).toEqual(['-1:6', '+1:4']);
    expect(frames(onionFrames(6, 10, 1, 1, { from: 3, to: 6 }))).toEqual(['-1:5', '+1:3']);
    // without looping the ghosts are just the neighbours, inside the tag or not
    expect(frames(onionFrames(3, 10, 1, 1, null))).toEqual(['-1:2', '+1:4']);
  });

  it('wraps once, keeps out of the tag and never shows the current frame', () => {
    // a two-frame tag: one step either way is the other frame, two steps is the current frame again
    expect(frames(onionFrames(5, 10, 2, 2, { from: 5, to: 6 }))).toEqual(['-1:6', '+1:6']);
    // a step that would land outside the tag even after wrapping is left out
    expect(frames(onionFrames(2, 10, 3, 0, { from: 2, to: 3 }))).toEqual(['-1:3']);
  });
});
