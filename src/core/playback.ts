// Frame order for playback and exports: how a range of frames plays forward, in reverse or ping-pong.
import type { TagDir } from './doc';

/** The frame after `i` when playing range r in direction `dir` (1 or -1). */
export function nextFrame(i: number, dir: number, r: { from: number; to: number; dir: string }): { i: number; dir: number } {
  let n = i + dir;
  if (r.dir === 'pingpong') {
    if (n > r.to) return { i: Math.max(r.from, r.to - 1), dir: -1 };
    if (n < r.from) return { i: Math.min(r.to, r.from + 1), dir: 1 };
    return { i: n, dir };
  }
  if (n > r.to) n = r.from;
  else if (n < r.from) n = r.to;
  return { i: n, dir };
}

/** One pass of the frames in play order: reversed, or there and back for ping-pong (ends not repeated). */
export function playOrder(indices: number[], dir: TagDir): number[] {
  if (dir === 'reverse') return [...indices].reverse();
  if (dir === 'pingpong' && indices.length > 2) return [...indices, ...indices.slice(1, -1).reverse()];
  return [...indices];
}
