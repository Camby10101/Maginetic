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

/**
 * Whether stepping on from frame i (moving in direction `dir`) finishes one pass of range r, for tags that play a set
 * number of times. As in Aseprite, each run of a ping-pong counts: there is one pass, and back is another.
 */
export function endsPass(i: number, dir: number, r: { from: number; to: number; dir: string }): boolean {
  if (r.dir === 'pingpong' && r.to > r.from) return (i === r.to && dir > 0) || (i === r.from && dir < 0);
  return r.dir === 'reverse' ? i === r.from : i === r.to;
}

/** The frame a tag that plays `repeat` times (1 or more) stops on. */
export function lastPlayedFrame(r: { from: number; to: number; dir: string }, repeat: number): number {
  if (r.dir === 'pingpong') return repeat % 2 === 1 ? r.to : r.from;
  return r.dir === 'reverse' ? r.from : r.to;
}

/** Everything a tag that plays `repeat` times (1 or more) shows before it stops, in order. */
export function repeatOrder(indices: number[], dir: TagDir, repeat: number): number[] {
  const n = Math.max(1, Math.round(repeat));
  if (dir !== 'pingpong' || indices.length < 2) {
    const one = dir === 'reverse' ? [...indices].reverse() : [...indices];
    return Array.from({ length: n }, () => one).flat();
  }
  const out = [...indices];
  const back = [...indices].reverse();
  for (let k = 1; k < n; k++) out.push(...(k % 2 ? back : indices).slice(1));
  return out;
}

/** One pass of the frames in play order: reversed, or there and back for ping-pong (ends not repeated). */
export function playOrder(indices: number[], dir: TagDir): number[] {
  if (dir === 'reverse') return [...indices].reverse();
  if (dir === 'pingpong' && indices.length > 2) return [...indices, ...indices.slice(1, -1).reverse()];
  return [...indices];
}
