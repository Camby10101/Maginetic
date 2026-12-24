// The rulers' tick spacing: numbered ticks far enough apart to read at any zoom, on round numbers of pixels (1, 2 or 5
// times a power of ten), with smaller ticks between them when there is room. Pure, so it can be tested without a canvas.

export interface RulerScale {
  /** Pixels between numbered ticks. */
  major: number;
  /** Pixels between small ticks (0: none). */
  minor: number;
}

/** Round steps of whole pixels, smallest first. */
function* steps(): Generator<number> {
  for (let p = 1; ; p *= 10) {
    yield p;
    yield 2 * p;
    yield 5 * p;
  }
}

/**
 * The spacing for a ruler at `zoom` (screen pixels per image pixel): numbered ticks at least `labelGap` screen pixels
 * apart, small ticks at least `tickGap` apart, splitting each numbered step into 10, 5 or 2 (or 1 pixel apart at most).
 */
export function rulerScale(zoom: number, labelGap = 50, tickGap = 5): RulerScale {
  const z = zoom > 0 && Number.isFinite(zoom) ? zoom : 1;
  let major = 1;
  for (const s of steps()) {
    major = s;
    if (s * z >= labelGap || s >= 1e9) break;
  }
  let minor = 0;
  for (const parts of [10, 5, 2]) {
    const m = major / parts;
    if (Number.isInteger(m) && m * z >= tickGap) {
      minor = m;
      break;
    }
  }
  return { major, minor };
}
