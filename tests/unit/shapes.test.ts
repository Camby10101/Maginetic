import { describe, expect, it } from 'vitest';
import {
  bezierPixels,
  contourOutline,
  cornerInsets,
  fillOutline,
  pixelPerfect,
  polygonSpans,
  polylinePixels,
  roundRectRing,
  roundRectSpans,
  spanArea,
  type Px,
  type Span,
} from '../../src/core/shapes';

/** The pixels of some spans as "x,y" keys. */
function cells(spans: Span[]): Set<string> {
  const s = new Set<string>();
  for (const sp of spans) for (let x = sp.x0; x < sp.x1; x++) s.add(`${x},${sp.y}`);
  return s;
}

const has = (s: Set<string>, x: number, y: number) => s.has(`${x},${y}`);

/** Pixels of a thin outline that have a neighbour both beside and above or below them: doubled corners. */
function lCorners(s: Set<string>): string[] {
  const out: string[] = [];
  for (const k of s) {
    const [x, y] = k.split(',').map(Number);
    if ((has(s, x - 1, y) || has(s, x + 1, y)) && (has(s, x, y - 1) || has(s, x, y + 1))) out.push(k);
  }
  return out;
}

/** Whether every pixel of a path touches the next (sideways or diagonally). */
function unbroken(pts: Px[]): boolean {
  for (let i = 1; i < pts.length; i++) if (Math.max(Math.abs(pts[i][0] - pts[i - 1][0]), Math.abs(pts[i][1] - pts[i - 1][1])) !== 1) return false;
  return true;
}

/** Pixel-perfect paths never turn a corner through a pixel tucked between two diagonal neighbours. */
function hasDoubledCorner(pts: Px[]): boolean {
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    if ((a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1]) return true;
  }
  return false;
}

describe('rounded rectangles', () => {
  it('cuts the corners deeper as the radius grows, and never past the radius', () => {
    expect(cornerInsets(0)).toEqual([]);
    expect(cornerInsets(1)).toEqual([1]);
    expect(cornerInsets(2)).toEqual([2, 1]);
    expect(cornerInsets(4)).toEqual([4, 2, 1, 1]);
    for (let r = 1; r <= 60; r++) {
      const ins = cornerInsets(r);
      expect(ins.length).toBe(r);
      expect(ins[0]).toBe(r);
      for (let i = 1; i < r; i++) expect(ins[i]).toBeLessThanOrEqual(ins[i - 1]);
      expect(ins[r - 1]).toBeGreaterThanOrEqual(1);
      // every radius looks different from the one before
      if (r > 1) expect(ins).not.toEqual(cornerInsets(r - 1));
    }
  });

  it('makes corners that read the same down a column as along a row', () => {
    for (let r = 1; r <= 60; r++) {
      const s = cells(roundRectSpans(2 * r + 6, 2 * r + 6, r));
      for (let y = 0; y < r; y++) for (let x = 0; x < r; x++) expect(has(s, x, y)).toBe(has(s, y, x));
    }
  });

  it('is the same on all four corners', () => {
    const w = 23;
    const h = 17;
    const s = cells(roundRectSpans(w, h, 6));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        expect(has(s, x, y)).toBe(has(s, w - 1 - x, y));
        expect(has(s, x, y)).toBe(has(s, x, h - 1 - y));
      }
    }
  });

  it('is a plain rectangle at radius 0 and fits the radius to small boxes', () => {
    expect(spanArea(roundRectSpans(7, 5, 0))).toBe(35);
    const tiny = roundRectSpans(5, 3, 40);
    expect(tiny.map((s) => [s.x0, s.x1])).toEqual([
      [1, 4],
      [0, 5],
      [1, 4],
    ]);
  });

  it('draws 1 px outlines with no doubled pixels', () => {
    for (let r = 1; r <= 40; r++) {
      const ring = cells(roundRectRing(2 * r + 9, 2 * r + 5, r, 1));
      expect(lCorners(ring)).toEqual([]);
      // every outline pixel is on the edge of the filled shape
      const fill = cells(roundRectSpans(2 * r + 9, 2 * r + 5, r));
      for (const k of ring) expect(fill.has(k)).toBe(true);
    }
  });

  it('keeps thick outlines inside the shape and leaves the middle empty', () => {
    const fill = cells(roundRectSpans(30, 20, 8));
    const ring = cells(roundRectRing(30, 20, 8, 3));
    for (const k of ring) expect(fill.has(k)).toBe(true);
    expect(has(ring, 15, 10)).toBe(false);
    expect(has(ring, 15, 0) && has(ring, 15, 2) && !has(ring, 15, 3)).toBe(true);
    expect(has(ring, 0, 10) && has(ring, 2, 10) && !has(ring, 3, 10)).toBe(true);
  });
});

describe('polygons', () => {
  it('joins the corners with pixel lines and closes the outline', () => {
    const out = polylinePixels(
      [
        [0, 0],
        [6, 0],
        [6, 4],
      ],
      true,
    );
    const s = new Set(out.map(([x, y]) => `${x},${y}`));
    expect(s.size).toBe(out.length);
    for (const [x, y] of [
      [0, 0],
      [6, 0],
      [6, 4],
      [3, 2],
    ])
      expect(has(s, x, y)).toBe(true);
    expect(unbroken([...out, out[0]])).toBe(true);
  });

  it('fills a triangle out to its outline', () => {
    const tri: Px[] = [
      [2, 2],
      [12, 2],
      [2, 12],
    ];
    const fill = cells(polygonSpans(tri));
    const edge = polylinePixels(tri, true);
    for (const [x, y] of edge) expect(has(fill, x, y)).toBe(true);
    // the right angle's 11 + 10 + … + 1 pixels: everything on or under the hypotenuse
    expect(fill.size).toBe(66);
    expect(has(fill, 4, 4)).toBe(true);
    expect(has(fill, 9, 9)).toBe(false);
    expect(has(fill, 1, 2)).toBe(false);
  });

  it('fills a rectangle exactly and a self-crossing star with its middle', () => {
    expect(
      spanArea(
        polygonSpans([
          [1, 1],
          [8, 1],
          [8, 5],
          [1, 5],
        ]),
      ),
    ).toBe(40);
    const star: Px[] = [];
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      star.push([Math.round(20 + 18 * Math.cos(a)), Math.round(20 + 18 * Math.sin(a))]);
    }
    const fill = cells(polygonSpans(star));
    expect(has(fill, 20, 20)).toBe(true);
    expect(has(fill, 20, 3)).toBe(true);
    expect(has(fill, 2, 2)).toBe(false);
  });
});

describe('contours', () => {
  it('closes a freehand path and fills what it encloses', () => {
    // a rough circle drawn as pointer samples, with gaps between them
    const pts: Px[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      pts.push([Math.round(16 + 10 * Math.cos(a)), Math.round(16 + 10 * Math.sin(a))]);
    }
    const outline = contourOutline(pts);
    expect(unbroken([...outline, outline[0]])).toBe(true);
    const fill = cells(fillOutline(outline));
    expect(has(fill, 16, 16)).toBe(true);
    expect(has(fill, 26, 16)).toBe(true);
    expect(has(fill, 28, 16)).toBe(false);
    expect(has(fill, 5, 5)).toBe(false);
    // about the area of the circle (π · 10.5²)
    expect(fill.size).toBeGreaterThan(300);
    expect(fill.size).toBeLessThan(400);
  });

  it('closes an open stroke with a straight line', () => {
    const fill = cells(
      fillOutline(
        contourOutline([
          [0, 0],
          [10, 0],
          [10, 10],
        ]),
      ),
    );
    // the triangle under the diagonal from (10, 10) back to (0, 0)
    expect(has(fill, 8, 2)).toBe(true);
    expect(has(fill, 2, 8)).toBe(false);
    expect(fill.size).toBe(66);
  });
});

describe('Bézier curves', () => {
  const curves: [Px, Px, Px, Px][] = [
    [
      [0, 0],
      [0, 0],
      [20, 7],
      [20, 7],
    ],
    [
      [0, 20],
      [5, 0],
      [15, 0],
      [20, 20],
    ],
    [
      [0, 0],
      [30, 0],
      [-10, 25],
      [20, 25],
    ],
    [
      [3, 3],
      [40, 3],
      [40, 3],
      [40, 40],
    ],
    [
      [0, 0],
      [2, 9],
      [7, -3],
      [9, 6],
    ],
  ];

  it('runs from end to end in one unbroken line with no doubled pixels', () => {
    for (const [a, b, c, d] of curves) {
      const px = bezierPixels(a, b, c, d);
      expect(px[0]).toEqual(a);
      expect(px[px.length - 1]).toEqual(d);
      expect(unbroken(px)).toBe(true);
      expect(hasDoubledCorner(px)).toBe(false);
      expect(new Set(px.map(([x, y]) => `${x},${y}`)).size).toBe(px.length);
    }
  });

  it('bends toward its control points', () => {
    const arc = bezierPixels([0, 20], [5, 0], [15, 0], [20, 20]);
    const top = Math.min(...arc.map(([, y]) => y));
    // the middle of this curve is at y = 20 - 0.75 · 20 = 5
    expect(top).toBe(5);
    expect(arc.some(([x, y]) => x === 10 && y === 5)).toBe(true);
  });

  it('drops L-shaped corners but keeps the ends', () => {
    expect(
      pixelPerfect([
        [0, 0],
        [1, 0],
        [1, 1],
        [2, 1],
        [2, 2],
      ]),
    ).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(pixelPerfect([[4, 4]])).toEqual([[4, 4]]);
  });
});
