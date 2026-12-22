import { describe, expect, it } from 'vitest';
import { GAME_TEMPLATES, templateById, templateFrames, templateSummary } from '../../src/app/templates';
import { luma, rgbToHsv, type RGB } from '../../src/core/color';
import { ditherOn, lospecSlug, paletteById, PRESET_PALETTES } from '../../src/core/palette';
import { blendRamp, colorRamp, paletteShade } from '../../src/core/ramp';
import { cutTiles, FLIP_H, tiledMap } from '../../src/io/gamedata';
import { godotAnimations, layoutSheet, sequenceNames } from '../../src/io/spritesheet';
import { image, setPixel } from './helpers';

const rgb = (r: number, g: number, b: number): RGB => ({ r, g, b });

describe('color ramps', () => {
  it('runs from dark to light with the base colour in the middle', () => {
    const base = rgb(200, 60, 60);
    const ramp = colorRamp({ base, steps: 7, hueShift: 20, contrast: 0.8, saturation: 0.5 });
    expect(ramp).toHaveLength(7);
    for (let i = 1; i < ramp.length; i++) expect(luma(ramp[i])).toBeGreaterThan(luma(ramp[i - 1]));
    expect(ramp[3]).toEqual(base);
  });

  it('cools the shadows and warms the highlights', () => {
    const ramp = colorRamp({ base: rgb(60, 170, 60), steps: 5, hueShift: 30, contrast: 0.7, saturation: 0.3 });
    const hue = (c: RGB) => rgbToHsv(c).h;
    // green (120°): shadows turn towards blue (235°), highlights towards yellow (55°)
    expect(hue(ramp[0])).toBeGreaterThan(hue(ramp[2]));
    expect(hue(ramp[4])).toBeLessThan(hue(ramp[2]));
  });

  it('clamps the number of colours', () => {
    expect(colorRamp({ base: rgb(1, 2, 3), steps: 1, hueShift: 0, contrast: 0.5, saturation: 0 })).toHaveLength(2);
    expect(colorRamp({ base: rgb(1, 2, 3), steps: 99, hueShift: 0, contrast: 0.5, saturation: 0 })).toHaveLength(16);
  });

  it('blends between two colours keeping both ends exact', () => {
    const a = rgb(20, 30, 90);
    const b = rgb(250, 220, 120);
    const ramp = blendRamp(a, b, 6);
    expect(ramp).toHaveLength(6);
    expect(ramp[0]).toEqual(a);
    expect(ramp[5]).toEqual(b);
    for (let i = 1; i < ramp.length; i++) expect(luma(ramp[i])).toBeGreaterThan(luma(ramp[i - 1]));
  });

  it('shades along a palette, or gives null past its ends', () => {
    const pal = [rgb(10, 10, 10), rgb(90, 40, 40), rgb(200, 80, 80), rgb(250, 200, 200)];
    const shade = (c: RGB, dir: 1 | -1) => (dir < 0 ? rgb(c.r * 0.5, c.g * 0.5, c.b * 0.5) : rgb(Math.min(255, c.r + 50), Math.min(255, c.g + 120), Math.min(255, c.b + 120)));
    expect(paletteShade(pal[2], -1, pal, shade)).toEqual(pal[1]);
    expect(paletteShade(pal[2], 1, pal, shade)).toEqual(pal[3]);
    expect(paletteShade(pal[0], -1, pal, shade)).toBeNull();
    expect(paletteShade(pal[3], 1, pal, shade)).toBeNull();
  });
});

describe('dither patterns', () => {
  const count = (level: number) => {
    let n = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (ditherOn(level, x, y)) n++;
    return n;
  };

  it('covers the share of pixels asked for', () => {
    expect(count(0)).toBe(0);
    expect(count(0.125)).toBe(2);
    expect(count(0.25)).toBe(4);
    expect(count(0.5)).toBe(8);
    expect(count(0.75)).toBe(12);
    expect(count(1)).toBe(16);
  });

  it('makes a checkerboard at 50%', () => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) expect(ditherOn(0.5, x, y)).toBe((x + y) % 2 === 0);
  });

  it('repeats every 4 pixels', () => {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(ditherOn(0.25, x + 8, y + 4)).toBe(ditherOn(0.25, x, y));
  });
});

describe('palettes', () => {
  it('has unique ids and well-formed colours', () => {
    const ids = PRESET_PALETTES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PRESET_PALETTES) {
      expect(p.colors.length).toBeGreaterThan(1);
      for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('includes the console and Lospec palettes at their sizes', () => {
    const sizes: Record<string, number> = { 'gb-bgb': 4, nes: 55, c64: 16, zx: 15, aap64: 64, resurrect64: 64, slso8: 8, nyx8: 8, ammo8: 8, oil6: 6, twilight5: 5, hollow: 4, demichrome: 4 };
    for (const [id, n] of Object.entries(sizes)) expect(paletteById(id)?.colors.length, id).toBe(n);
  });

  it('reads Lospec palette names and addresses', () => {
    expect(lospecSlug('slso8')).toBe('slso8');
    expect(lospecSlug('  Endesga 32 ')).toBe('endesga-32');
    expect(lospecSlug('https://lospec.com/palette-list/resurrect-64')).toBe('resurrect-64');
    expect(lospecSlug('lospec.com/palette-list/oil-6.json')).toBe('oil-6');
    expect(lospecSlug('')).toBeNull();
    expect(lospecSlug('../etc/passwd')).toBeNull();
  });
});

describe('game templates', () => {
  it('are all well formed', () => {
    const ids = GAME_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of GAME_TEMPLATES) {
      expect(t.w).toBeGreaterThan(0);
      expect(t.h).toBeGreaterThan(0);
      if (t.palette) expect(paletteById(t.palette), `${t.id} palette`).toBeTruthy();
      if (t.grid) expect(t.grid).toBeGreaterThan(0);
    }
  });

  it('lays out tagged animations one after another', () => {
    const t = templateById('platformer-hero')!;
    const { frames, tags } = templateFrames(t);
    const total = t.tags!.reduce((s, a) => s + a.frames, 0);
    expect(frames).toHaveLength(total);
    expect(tags.map((g) => g.name)).toEqual(t.tags!.map((a) => a.name));
    let next = 0;
    for (const [k, g] of tags.entries()) {
      expect(g.from).toBe(next);
      expect(g.to - g.from + 1).toBe(t.tags![k].frames);
      for (let i = g.from; i <= g.to; i++) expect(frames[i].duration).toBe(t.tags![k].ms);
      next = g.to + 1;
    }
  });

  it('gives an untagged template a single frame', () => {
    const { frames, tags } = templateFrames(templateById('tile16')!);
    expect(frames).toHaveLength(1);
    expect(tags).toHaveLength(0);
  });

  it('sums up what a template sets up', () => {
    expect(templateSummary(templateById('topdown-hero')!)).toBe('16 frames in 4 tags (walk-down, walk-left, walk-right, walk-up), 2 layers');
    // The grid and Tile Preview are mentioned when the template is applied, so a plain tile has nothing to sum up.
    expect(templateSummary(templateById('tile16')!)).toBe('');
  });
});

describe('PNG sequence names', () => {
  const doc = { tags: [{ name: 'walk', from: 0, to: 3 }, { name: 'jump/fall', from: 4, to: 5 }] };

  it('counts each tag from the start', () => {
    expect(sequenceNames(doc, [0, 1, 2, 3, 4, 5, 6], 'hero', 'tag', 0)).toEqual([
      'walk_00.png',
      'walk_01.png',
      'walk_02.png',
      'walk_03.png',
      'jump_fall_00.png',
      'jump_fall_01.png',
      'hero_06.png',
    ]);
  });

  it('numbers through every frame, from 1 if asked', () => {
    expect(sequenceNames(doc, [2, 3, 4], 'my hero.png', 'number', 1)).toEqual(['my_hero_png_01.png', 'my_hero_png_02.png', 'my_hero_png_03.png']);
  });

  it('keeps names unique', () => {
    const twice = { tags: [{ name: 'idle', from: 0, to: 0 }, { name: 'idle', from: 1, to: 1 }] };
    expect(sequenceNames(twice, [0, 1], 's', 'tag', 0)).toEqual(['idle_00.png', 'idle_00-2.png']);
  });
});

describe('Godot animations', () => {
  const tags = [
    { name: 'walk', from: 0, to: 3, direction: 'forward' as const },
    { name: 'bob', from: 4, to: 6, direction: 'pingpong' as const },
    { name: 'back', from: 0, to: 2, direction: 'reverse' as const },
  ];
  const durations = [100, 100, 100, 100, 80, 80, 160];

  it('spells out ping-pong and reverse on a strip', () => {
    const plan = layoutSheet([0, 1, 2, 3, 4, 5, 6], 16, 16, { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1 }, tags);
    const anims = godotAnimations(plan, tags, durations);
    expect(anims.map((a) => a.name)).toEqual(['walk', 'bob', 'back']);
    expect(anims[0].frames).toEqual([0, 1, 2, 3]);
    expect(anims[1].frames).toEqual([4, 5, 6, 5]);
    expect(anims[1].durations).toEqual([80, 80, 160, 80]);
    expect(anims[2].frames).toEqual([2, 1, 0]);
  });

  it('uses each tag’s own row on a row-per-tag sheet', () => {
    const plan = layoutSheet([0, 1, 2, 3, 4, 5, 6], 16, 16, { layout: 'tags', columns: 0, spacing: 0, border: 0, scale: 1 }, tags);
    const anims = godotAnimations(plan, tags, durations);
    // "back" shares frames 0–2 with "walk" but has a row of its own
    const back = anims.find((a) => a.name === 'back')!;
    const walk = anims.find((a) => a.name === 'walk')!;
    for (const p of back.frames) expect(walk.frames).not.toContain(p);
    expect(back.frames.map((p) => plan.frames[p].index)).toEqual([2, 1, 0]);
  });

  it('makes one default animation when there are no tags', () => {
    const plan = layoutSheet([0, 1, 2], 8, 8, { layout: 'horizontal', columns: 0, spacing: 0, border: 0, scale: 1 }, []);
    expect(godotAnimations(plan, [], [50, 60, 70])).toEqual([{ name: 'default', frames: [0, 1, 2], durations: [50, 60, 70], loop: true }]);
  });
});

describe('Tiled maps from pictures', () => {
  // 4 × 2 tiles of 2 × 2: a red tile, its mirror image, an empty cell, and the red tile again
  const picture = () => {
    const img = image(8, 2);
    setPixel(img, 0, 0, [255, 0, 0, 255]);
    setPixel(img, 3, 0, [255, 0, 0, 255]);
    setPixel(img, 6, 0, [255, 0, 0, 255]);
    return img;
  };

  it('stores each distinct tile once and reuses mirrored copies', () => {
    const cut = cutTiles([{ name: 'ground', img: picture() }], 2, 2, true);
    if (typeof cut === 'string') throw new Error(cut);
    expect(cut.tiles).toBe(1);
    expect(cut.columns).toBe(4);
    expect(cut.rows).toBe(1);
    expect(cut.layers[0].cells.map((c) => c >>> 0)).toEqual([1, (1 | FLIP_H) >>> 0, 0, 1]);
    expect(cut.mirrored).toBe(1);
    expect(cut.empty).toBe(1);
  });

  it('keeps mirrored tiles apart without flips', () => {
    const cut = cutTiles([{ name: 'ground', img: picture() }], 2, 2, false);
    if (typeof cut === 'string') throw new Error(cut);
    expect(cut.tiles).toBe(2);
    expect(cut.layers[0].cells).toEqual([1, 2, 0, 1]);
  });

  it('shares one tileset between layers and pads partial tiles', () => {
    const top = image(5, 2);
    setPixel(top, 0, 0, [255, 0, 0, 255]);
    const bottom = image(5, 2);
    setPixel(bottom, 2, 0, [255, 0, 0, 255]);
    setPixel(bottom, 4, 1, [0, 0, 255, 255]);
    const cut = cutTiles(
      [
        { name: 'back', img: bottom },
        { name: 'front', img: top },
      ],
      2,
      2,
      true,
    );
    if (typeof cut === 'string') throw new Error(cut);
    expect(cut.columns).toBe(3);
    expect(cut.tiles).toBe(2);
    expect(cut.layers.map((l) => l.name)).toEqual(['back', 'front']);
    expect(cut.layers[0].cells).toEqual([0, 1, 2]);
    expect(cut.layers[1].cells).toEqual([1, 0, 0]);
  });

  it('writes several layers into one map', () => {
    const tmx = tiledMap({
      columns: 2,
      rows: 1,
      tileW: 8,
      tileH: 8,
      tileset: 'level.tsx',
      layers: [
        { name: 'Back', cells: [1, 2] },
        { name: 'Front & Props', cells: [0, (1 | FLIP_H) >>> 0], visible: false },
      ],
    });
    expect(tmx.match(/<layer /g)).toHaveLength(2);
    expect(tmx).toContain('nextlayerid="3"');
    expect(tmx).toContain('<layer id="2" name="Front &amp; Props" width="2" height="1" visible="0">');
    expect(tmx).toContain('0,2147483649');
  });

  it('says why when there is nothing to cut', () => {
    expect(typeof cutTiles([], 8, 8, true)).toBe('string');
  });
});
