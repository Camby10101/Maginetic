import { describe, expect, it } from 'vitest';
import { pixelRects, svgDocument } from '../../src/io/svgexport';
import { image, setPixel } from './helpers';

describe('SVG export rectangles', () => {
  it('merges runs of one color along a row', () => {
    const img = image(4, 1);
    for (let x = 0; x < 3; x++) setPixel(img, x, 0, [255, 0, 0, 255]);
    setPixel(img, 3, 0, [0, 0, 255, 255]);
    expect(pixelRects(img.data, 4, 1)).toEqual([
      { x: 0, y: 0, w: 3, h: 1, rgb: 0xff0000, a: 255 },
      { x: 3, y: 0, w: 1, h: 1, rgb: 0x0000ff, a: 255 },
    ]);
  });

  it('stacks equal runs in the rows below into one rectangle', () => {
    const img = image(3, 3, [10, 20, 30, 255]);
    expect(pixelRects(img.data, 3, 3)).toEqual([{ x: 0, y: 0, w: 3, h: 3, rgb: 0x0a141e, a: 255 }]);
  });

  it('starts a new rectangle where a run changes width, place or color', () => {
    const img = image(3, 3);
    setPixel(img, 0, 0, [0, 255, 0, 255]);
    setPixel(img, 1, 0, [0, 255, 0, 255]);
    setPixel(img, 0, 1, [0, 255, 0, 255]);
    setPixel(img, 1, 1, [0, 255, 0, 255]);
    setPixel(img, 0, 2, [0, 255, 0, 255]);
    setPixel(img, 2, 2, [0, 255, 0, 128]);
    const rects = pixelRects(img.data, 3, 3);
    expect(rects).toEqual([
      { x: 0, y: 0, w: 2, h: 2, rgb: 0x00ff00, a: 255 },
      { x: 0, y: 2, w: 1, h: 1, rgb: 0x00ff00, a: 255 },
      { x: 2, y: 2, w: 1, h: 1, rgb: 0x00ff00, a: 128 },
    ]);
    // every drawn pixel is covered exactly once
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    expect(area).toBe(6);
  });

  it('leaves see-through pixels out', () => {
    expect(pixelRects(image(5, 5).data, 5, 5)).toEqual([]);
  });
});

describe('SVG export text', () => {
  const rects = [
    { x: 0, y: 0, w: 2, h: 1, rgb: 0xff8000, a: 255 },
    { x: 1, y: 1, w: 1, h: 1, rgb: 0x000000, a: 128 },
  ];

  it('writes crisp rectangles with a viewBox in document pixels and a scaled size', () => {
    const svg = svgDocument({ width: 4, height: 3, scale: 5, rects });
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="15" viewBox="0 0 4 3" shape-rendering="crispEdges">');
    expect(svg).toContain('<rect x="0" y="0" width="2" height="1" fill="#ff8000"/>');
    expect(svg).toContain('<rect x="1" y="1" width="1" height="1" fill="#000000" fill-opacity="0.502"/>');
    expect(svg.trim().endsWith('</svg>')).toBe(true);
  });

  it('keeps the scale between 1 and 20', () => {
    expect(svgDocument({ width: 2, height: 2, scale: 99, rects: [] })).toContain('width="40" height="40"');
    expect(svgDocument({ width: 2, height: 2, scale: 0, rects: [] })).toContain('width="2" height="2"');
  });

  it('writes one group per layer, groups nested, with safe unique ids', () => {
    const svg = svgDocument({
      width: 2,
      height: 2,
      scale: 1,
      layers: [
        { name: 'Back ground', rects: [rects[0]], children: [] },
        { name: 'Body', rects: [], children: [{ name: 'Arm <L>', rects: [rects[1]], children: [] }, { name: 'Body', rects: [], children: [] }] },
      ],
    });
    expect(svg).toContain('<g id="Back_ground">');
    expect(svg).toContain('<g id="Body">');
    expect(svg).toContain('<g id="Arm_L">');
    expect(svg).toContain('<g id="Body-2">');
    // the arm's group is inside the body's
    expect(svg.indexOf('id="Body"')).toBeLessThan(svg.indexOf('id="Arm_L"'));
    expect(svg.match(/<g /g)?.length).toBe(4);
    expect(svg.match(/<\/g>/g)?.length).toBe(4);
  });
});
