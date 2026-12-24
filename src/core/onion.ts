// Which frames the onion skin shows, chosen as Aseprite chooses them.

/** One onion skin ghost: frame i, k frames before (side -1) or after (side 1) the current one. */
export interface OnionGhost {
  i: number;
  k: number;
  side: -1 | 1;
}

/**
 * The ghosts around frame `at` of `count` frames: `before` frames before it, then `after` frames after it, farthest
 * first on each side so nearer ghosts are drawn over farther ones. With `loop` (the tag the current frame is in) an
 * offset past one end of the tag wraps round to the other end once, as Aseprite's "Loop through tag frames" does, so the
 * first frame of a walk cycle shows its last; frames still outside the tag are left out. The current frame never is a
 * ghost of itself.
 */
export function onionFrames(at: number, count: number, before: number, after: number, loop: { from: number; to: number } | null): OnionGhost[] {
  const out: OnionGhost[] = [];
  const add = (k: number, side: -1 | 1) => {
    let i = at + side * k;
    if (loop) {
      if (i < loop.from) i = loop.to - (loop.from - i - 1);
      else if (i > loop.to) i = loop.from + (i - loop.to - 1);
      if (i < loop.from || i > loop.to) return;
    }
    if (i < 0 || i >= count || i === at) return;
    out.push({ i, k, side });
  };
  for (let k = before; k >= 1; k--) add(k, -1);
  for (let k = after; k >= 1; k--) add(k, 1);
  return out;
}
