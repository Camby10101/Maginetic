import { describe, expect, it } from 'vitest';
import {
  bandLevel,
  cloneLighting,
  decodeNormals,
  defaultLighting,
  LIGHT_COLORS,
  lightImage,
  lightingFromJSON,
  lightingToJSON,
  makeLight,
  MAX_LIGHTS,
  nextLight,
  sameLighting,
  type Lighting,
  type PointLight,
} from '../../src/core/lighting';
import { normalMap } from '../../src/core/normalmap';
import { image, pixel, setPixel } from './helpers';

/** A scene with no ambient light, lit by the given lights (white, intensity 1, at the middle unless said otherwise). */
function scene(lights: Partial<PointLight>[], o: Partial<Lighting> = {}): Lighting {
  return { ...defaultLighting(16, 16, null), ambientLevel: 0, ...o, lights: lights.map((p, i) => ({ ...makeLight(16, 16, 8, 8, '#ffffff', `L${i}`), ...p })) };
}

/** A w × h image filled with one opaque grey. */
const grey = (w: number, h: number, v = 200) => image(w, h, [v, v, v, 255]);

/** A w × h image with an opaque rectangle. */
function block(w: number, h: number, x0: number, y0: number, x1: number, y1: number, rgba: [number, number, number, number] = [200, 200, 200, 255]) {
  const img = image(w, h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPixel(img, x, y, rgba);
  return img;
}

const red = (img: { width: number; data: Uint8ClampedArray }, x: number, y: number) => img.data[(y * img.width + x) * 4];

describe('decoding normal maps', () => {
  const sprite = block(24, 24, 4, 4, 19, 19);
  const map = normalMap(sprite, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: false });
  const n = decodeNormals(map);
  const at = (v: Float32Array, x: number, y: number) => [...v.subarray((y * 24 + x) * 3, (y * 24 + x) * 3 + 3)];

  it('reads the flat middle as facing the viewer', () => {
    const [x, y, z] = at(n, 12, 12);
    expect(Math.abs(x)).toBeLessThan(0.01);
    expect(Math.abs(y)).toBeLessThan(0.01);
    expect(z).toBeGreaterThan(0.99);
  });

  it('reads the bevelled edges as facing out, with green up meaning up on screen', () => {
    expect(at(n, 5, 12)[0]).toBeLessThan(-0.1); // the left edge faces left
    expect(at(n, 18, 12)[0]).toBeGreaterThan(0.1); // the right edge faces right
    expect(at(n, 12, 5)[1]).toBeLessThan(-0.1); // the top edge faces up the picture (y runs down)
    expect(at(n, 12, 18)[1]).toBeGreaterThan(0.1); // the bottom edge faces down
  });

  it('gives unit vectors, and transparent pixels face the viewer', () => {
    for (let i = 0; i < 24 * 24; i++) expect(Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2])).toBeCloseTo(1, 4);
    expect(at(n, 0, 0)).toEqual([0, 0, 1]);
  });

  it('reads a DirectX map (green down) the same way when told to', () => {
    const dx = decodeNormals(normalMap(sprite, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: true }), true);
    for (let i = 0; i < n.length; i++) expect(dx[i]).toBeCloseTo(n[i], 1);
  });
});

describe('lighting a sprite', () => {
  it('lights a surface facing a light overhead fully, fading with distance to nothing at the radius', () => {
    const lit = lightImage(grey(16, 16), null, scene([{ x: 8, y: 8, height: 100, radius: 1000 }]));
    expect(Math.abs(red(lit, 8, 8) - 200)).toBeLessThanOrEqual(1);
    const near = lightImage(grey(16, 16), null, scene([{ x: 8, y: 8, height: 4, radius: 6 }]));
    expect(red(near, 8, 8)).toBeGreaterThan(red(near, 10, 8));
    expect(red(near, 10, 8)).toBeGreaterThan(red(near, 12, 8));
    expect(red(near, 15, 8)).toBe(0); // 7.5 px away, outside the radius
    expect(red(near, 8, 15)).toBe(0);
  });

  it('adds the ambient light everywhere', () => {
    const lit = lightImage(grey(4, 4), null, scene([], { ambient: '#808080', ambientLevel: 1 }));
    expect(pixel(lit as unknown as ImageData, 2, 2)).toEqual([100, 100, 100, 255]);
    const half = lightImage(grey(4, 4), null, scene([], { ambient: '#ffffff', ambientLevel: 0.5 }));
    expect(red(half, 0, 0)).toBe(100);
  });

  it('tints by the light colour and scales by its intensity', () => {
    const lit = lightImage(grey(16, 16), null, scene([{ color: '#ff0000', height: 100, radius: 1000 }]));
    expect(pixel(lit as unknown as ImageData, 8, 8).slice(1, 3)).toEqual([0, 0]);
    expect(red(lit, 8, 8)).toBeGreaterThan(190);
    const dim = lightImage(grey(16, 16), null, scene([{ intensity: 0.5, height: 100, radius: 1000 }]));
    expect(Math.abs(red(dim, 8, 8) - 100)).toBeLessThanOrEqual(1);
  });

  it('gives no light from lights turned off', () => {
    const lit = lightImage(grey(8, 8), null, scene([{ on: false }]));
    expect(red(lit, 4, 4)).toBe(0);
  });

  it('keeps alpha, and transparent pixels stay transparent', () => {
    const img = grey(4, 1);
    setPixel(img, 1, 0, [200, 200, 200, 128]);
    setPixel(img, 2, 0, [0, 0, 0, 0]);
    const lit = lightImage(img, null, scene([{ x: 2, y: 0, height: 10, radius: 100 }]));
    expect(lit.data[1 * 4 + 3]).toBe(128);
    expect(pixel(lit as unknown as ImageData, 2, 0)).toEqual([0, 0, 0, 0]);
  });

  it('lights the side of a bump that faces the light', () => {
    const sprite = block(24, 24, 4, 4, 19, 19);
    const n = decodeNormals(normalMap(sprite, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: false }));
    // a low light far off to the left: the left edge faces it, the right edge faces away
    const lit = lightImage(sprite, n, scene([{ x: -20, y: 12, height: 6, radius: 200 }]));
    expect(red(lit, 5, 12)).toBeGreaterThan(red(lit, 12, 12));
    expect(red(lit, 12, 12)).toBeGreaterThan(red(lit, 18, 12));
    // the same with the map's green flipped and decoded as DirectX: the top edge faces a light above
    const dx = decodeNormals(normalMap(sprite, { source: 'bevel', bevel: 4, strength: 6, smooth: 0, flipY: true }), true);
    const above = lightImage(sprite, dx, scene([{ x: 12, y: -20, height: 6, radius: 200 }]));
    expect(red(above, 12, 5)).toBeGreaterThan(red(above, 12, 18));
  });

  it('steps each light into bands for pixel art', () => {
    expect(bandLevel(0.3, 0)).toBe(0.3);
    expect(bandLevel(0.74, 2)).toBe(0.5);
    expect(bandLevel(0.76, 2)).toBe(1);
    expect(bandLevel(0.2, 1)).toBe(0);
    const lit = lightImage(grey(32, 1), null, scene([{ x: 0, y: 0, height: 2, radius: 30 }], { bands: 2 }));
    const levels = new Set<number>();
    for (let x = 0; x < 32; x++) levels.add(red(lit, x, 0));
    expect([...levels].sort((a, b) => a - b)).toEqual([0, 100, 200]);
  });

  it('adds a highlight with specular, even on black', () => {
    const black = image(16, 16, [0, 0, 0, 255]);
    const dull = lightImage(black, null, scene([{ height: 6, radius: 40 }]));
    const shiny = lightImage(black, null, scene([{ height: 6, radius: 40 }], { specular: 1 }));
    expect(red(dull, 8, 8)).toBe(0);
    expect(red(shiny, 8, 8)).toBeGreaterThan(150);
    // the highlight is a spot: it falls off faster than the light does
    expect(red(shiny, 8, 8)).toBeGreaterThan(red(shiny, 12, 8));
  });

  it('snaps lit colours to the palette', () => {
    const pal = [
      { r: 0, g: 0, b: 0 },
      { r: 90, g: 60, b: 40 },
      { r: 200, g: 120, b: 80 },
      { r: 255, g: 230, b: 200 },
    ];
    const sprite = block(16, 16, 0, 0, 15, 15, [200, 120, 80, 255]);
    const l = scene([{ x: 4, y: 4, height: 5, radius: 14, color: '#ffe6bf' }], { snap: true, ambientLevel: 0.2 });
    const lit = lightImage(sprite, null, l, { palette: pal });
    const allowed = new Set(pal.map((c) => `${c.r},${c.g},${c.b}`));
    const seen = new Set<string>();
    for (let i = 0; i < 256; i++) seen.add(`${lit.data[i * 4]},${lit.data[i * 4 + 1]},${lit.data[i * 4 + 2]}`);
    expect([...seen].every((c) => allowed.has(c))).toBe(true);
    expect(seen.size).toBeGreaterThan(1);
    // no palette (or snapping off) leaves the colours free
    const free = lightImage(sprite, null, { ...l, snap: false }, { palette: pal });
    const freeSeen = new Set<string>();
    for (let i = 0; i < 256; i++) freeSeen.add(`${free.data[i * 4]},${free.data[i * 4 + 1]},${free.data[i * 4 + 2]}`);
    expect([...freeSeen].some((c) => !allowed.has(c))).toBe(true);
    expect(lightImage(sprite, null, l, { palette: [] }).data).toEqual(free.data);
  });

  it('lights a reduced copy with the lights moved and shrunk to match', () => {
    const l: Lighting = { ...scene([{ x: 16, y: 16, height: 4, radius: 8 }]) };
    const full = lightImage(grey(32, 32), null, l);
    const half = lightImage(grey(16, 16), null, l, { kx: 0.5, ky: 0.5 });
    // 11.5 px from the light: outside its radius of 8 in the full picture...
    expect(red(full, 27, 16)).toBe(0);
    // ...and 5.5 px from it, outside its radius of 4, in the half-size copy
    expect(red(half, 13, 8)).toBe(0);
    expect(red(half, 8, 8)).toBeGreaterThan(100);
    expect(Math.abs(red(half, 9, 8) - red(full, 18, 16))).toBeLessThan(30);
  });
});

describe('lights', () => {
  it('starts a document with one warm light at the top left', () => {
    const l = defaultLighting(32, 16, 'layer-7');
    expect(l.lights).toHaveLength(1);
    expect(l.lights[0]).toMatchObject({ x: 6, y: 3, color: LIGHT_COLORS[0], intensity: 1, on: true });
    expect(l.lights[0].radius).toBeGreaterThan(32);
    expect(l.normals.layer).toBe('layer-7');
  });

  it('adds lights in colours not used yet, round the sprite, up to eight', () => {
    let l = defaultLighting(16, 16, null);
    const second = nextLight(l, 16, 16)!;
    expect(second.color).toBe(LIGHT_COLORS[1]);
    expect(second.id).not.toBe(l.lights[0].id);
    expect(nextLight(l, 16, 16, { x: 3, y: 9 })).toMatchObject({ x: 3, y: 9 });
    while (l.lights.length < MAX_LIGHTS) l = { ...l, lights: [...l.lights, nextLight(l, 16, 16)!] };
    expect(new Set(l.lights.map((p) => p.color)).size).toBe(MAX_LIGHTS);
    expect(nextLight(l, 16, 16)).toBeNull();
  });

  it('copies lighting deeply', () => {
    const a = defaultLighting(16, 16, null);
    const b = cloneLighting(a);
    b.lights[0].x = 99;
    b.normals.gen.bevel = 9;
    expect(a.lights[0].x).not.toBe(99);
    expect(a.normals.gen.bevel).not.toBe(9);
    expect(sameLighting(a, cloneLighting(a))).toBe(true);
    expect(sameLighting(a, b)).toBe(false);
    expect(cloneLighting(null)).toBeNull();
  });
});

describe('lighting in .mgn files', () => {
  const ids = ['bg', 'sprite', 'normals'];
  const l: Lighting = {
    lights: [makeLight(16, 16, 2, 3, '#ff8800', 'a'), { ...makeLight(16, 16, -4, 20, '#00ff00', 'b'), on: false, intensity: 2.5, height: 7, radius: 30 }],
    ambient: '#102030',
    ambientLevel: 0.25,
    specular: 0.4,
    bands: 3,
    snap: true,
    normals: { layer: 'normals', flipY: true, gen: { source: 'both', bevel: 5, strength: 7, smooth: 1 } },
  };

  it('keeps everything through a round trip, the normal map layer by its place', () => {
    const json = JSON.parse(JSON.stringify(lightingToJSON(l, ids)));
    expect(json.normalLayer).toBe(2);
    const back = lightingFromJSON(json, ['x', 'y', 'z'], 16, 16)!;
    const strip = (v: Lighting) => ({ ...v, lights: v.lights.map(({ id: _, ...p }) => p) });
    expect(strip(back)).toEqual(strip({ ...l, normals: { ...l.normals, layer: 'z' } }));
    expect(new Set(back.lights.map((p) => p.id)).size).toBe(2);
  });

  it('leaves out what is at its default', () => {
    const json = lightingToJSON({ ...l, lights: [l.lights[0]], normals: { ...l.normals, layer: null, flipY: false } }, ids);
    expect(json.normalLayer).toBeUndefined();
    expect(json.flipY).toBeUndefined();
    expect(json.lights[0].on).toBeUndefined();
    // a layer that is gone is no layer
    expect(lightingToJSON({ ...l, normals: { ...l.normals, layer: 'deleted' } }, ids).normalLayer).toBeUndefined();
  });

  it('reads files without lighting, or with lighting it cannot use, safely', () => {
    expect(lightingFromJSON(undefined, ids, 16, 16)).toBeNull();
    expect(lightingFromJSON('lights', ids, 16, 16)).toBeNull();
    const odd = lightingFromJSON(
      {
        lights: [...Array(12)].map((_, i) => ({ x: i === 0 ? 1e9 : i, y: 'up', height: -5, radius: 0, color: 'red', intensity: 99 })),
        ambient: 7,
        ambientLevel: 3,
        specular: -1,
        bands: 40.6,
        snap: 'yes',
        normalLayer: 9,
        normalGen: { source: 'magic', bevel: 1000, strength: -3, smooth: 'lots' },
      },
      ids,
      16,
      16,
    )!;
    expect(odd.lights).toHaveLength(MAX_LIGHTS);
    expect(odd.lights[0].x).toBe(16 * 16);
    expect(odd.lights[0]).toMatchObject({ height: 0, radius: 1, color: LIGHT_COLORS[0], intensity: 16, on: true });
    expect(Number.isFinite(odd.lights[0].y)).toBe(true);
    expect(odd).toMatchObject({ ambient: '#ffffff', ambientLevel: 1, specular: 0, bands: 16, snap: false });
    expect(odd.normals).toEqual({ layer: null, flipY: false, gen: { source: 'bevel', bevel: 64, strength: 0, smooth: 0 } });
  });
});
