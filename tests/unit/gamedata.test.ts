import { describe, expect, it } from 'vitest';
import type { Img } from '../../src/core/pixelscale';
import { FLIP_H, FLIP_V, godotSpriteFrames, splitTiles, tiledMap, tiledTileset, tilesetImage, type TileSplit } from '../../src/io/gamedata';
import { image, setPixel } from './helpers';

type RGBA = [number, number, number, number];

const INK: Record<string, RGBA> = {
  '.': [0, 0, 0, 0],
  a: [230, 40, 40, 255],
  b: [40, 90, 230, 255],
  c: [250, 210, 60, 255],
  d: [30, 30, 30, 255],
};

/** An image from rows of INK letters. */
function art(rows: string[]): Img {
  const img = image(rows[0].length, rows.length);
  rows.forEach((r, y) => [...r].forEach((ch, x) => setPixel(img, x, y, INK[ch])));
  return img;
}

/** The image as rows of INK letters: any fully transparent pixel reads ".", an unknown colour "?". */
function rows(img: Img): string[] {
  const out: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let r = '';
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      const p = [...img.data.subarray(i, i + 4)];
      r += p[3] === 0 ? '.' : (Object.keys(INK).find((k) => INK[k].every((v, j) => v === p[j])) ?? '?');
    }
    out.push(r);
  }
  return out;
}

const regions = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i * 16, y: 0, w: 16, h: 16 }));

describe('godotSpriteFrames', () => {
  it('writes a SpriteFrames resource the way Godot 4 saves one', () => {
    const text = godotSpriteFrames({
      image: 'hero.png',
      regions: [{ x: 0, y: 0, w: 32, h: 32 }, { x: 32, y: 0, w: 32, h: 32 }],
      animations: [{ name: 'walk', frames: [0, 1], durations: [100, 200], loop: true }],
    });
    expect(text).toBe(`[gd_resource type="SpriteFrames" load_steps=4 format=3]

[ext_resource type="Texture2D" path="hero.png" id="1_sheet"]

[sub_resource type="AtlasTexture" id="AtlasTexture_0"]
atlas = ExtResource("1_sheet")
region = Rect2(0, 0, 32, 32)

[sub_resource type="AtlasTexture" id="AtlasTexture_1"]
atlas = ExtResource("1_sheet")
region = Rect2(32, 0, 32, 32)

[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_0")
}, {
"duration": 2.0,
"texture": SubResource("AtlasTexture_1")
}],
"loop": true,
"name": &"walk",
"speed": 10.0
}]
`);
  });

  it('shares regions between animations, and escapes and de-duplicates names', () => {
    const text = godotSpriteFrames({
      image: 'art\\hero "v2".png',
      regions: regions(4),
      animations: [
        { name: 'run', frames: [0, 1, 0], durations: [100, 150, 100], loop: true },
        { name: 'run', frames: [1, 2], durations: [80, 120], loop: false },
        { name: 'say "hi" \\ bye', frames: [2], durations: [30], loop: false },
      ],
    });
    // regions 0, 1 and 2 are used (1 by two animations); 3 is not
    expect(text.split('\n')[0]).toBe('[gd_resource type="SpriteFrames" load_steps=5 format=3]');
    expect(text).toContain(String.raw`[ext_resource type="Texture2D" path="art\\hero \"v2\".png" id="1_sheet"]`);
    expect(text.match(/\[sub_resource type="AtlasTexture" id="AtlasTexture_\d+"\]/g)).toEqual([
      '[sub_resource type="AtlasTexture" id="AtlasTexture_0"]',
      '[sub_resource type="AtlasTexture" id="AtlasTexture_1"]',
      '[sub_resource type="AtlasTexture" id="AtlasTexture_2"]',
    ]);
    expect(text).toContain('id="AtlasTexture_2"]\natlas = ExtResource("1_sheet")\nregion = Rect2(32, 0, 16, 16)\n');
    expect(text.slice(text.indexOf('[resource]'))).toBe(String.raw`[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_0")
}, {
"duration": 1.5,
"texture": SubResource("AtlasTexture_1")
}, {
"duration": 1.0,
"texture": SubResource("AtlasTexture_0")
}],
"loop": true,
"name": &"run",
"speed": 10.0
}, {
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_1")
}, {
"duration": 1.5,
"texture": SubResource("AtlasTexture_2")
}],
"loop": false,
"name": &"run_2",
"speed": 12.5
}, {
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_2")
}],
"loop": false,
"name": &"say \"hi\" \\ bye",
"speed": 33.3333
}]
`);
  });

  it('rounds to 4 decimals, skips frames with no region and defaults missing durations', () => {
    const text = godotSpriteFrames({
      image: 'a.png',
      regions: regions(2),
      animations: [
        { name: 'odd', frames: [0, 1], durations: [70, 100], loop: true },
        { name: 'gaps', frames: [0, 9, -1, 1], durations: [50, 50, 50], loop: true },
      ],
    });
    expect(text).toContain('"duration": 1.4286,'); // 100 / 70
    expect(text).toContain('"speed": 14.2857\n'); // 1000 / 70
    // frames 9 and -1 point at nothing; the last frame has no duration, so 100 ms
    const gaps = text.slice(text.indexOf('}, {\n"frames"'));
    expect(gaps.match(/"duration": [\d.]+/g)).toEqual(['"duration": 1.0', '"duration": 2.0']);
    expect(gaps).toContain('"speed": 20.0\n');
  });

  it('suffixes repeated names with the first free number', () => {
    const text = godotSpriteFrames({
      image: 'a.png',
      regions: regions(1),
      animations: ['a', 'a', 'a_2', '', 'a'].map((name) => ({ name, frames: [0], durations: [100], loop: true })),
    });
    expect(text.match(/"name": &"[^"]*"/g)).toEqual(['"name": &"a"', '"name": &"a_3"', '"name": &"a_2"', '"name": &"default"', '"name": &"a_4"']);
  });

  it('writes margins for trimmed frames, and one texture for identical regions', () => {
    const text = godotSpriteFrames({
      image: 'hero.png',
      regions: [
        { x: 0, y: 0, w: 10, h: 12, margin: { x: 3, y: 4, w: 22, h: 20 } },
        // a merged frame in the same place: the same texture
        { x: 0, y: 0, w: 10, h: 12, margin: { x: 3, y: 4, w: 22, h: 20 } },
        // the same piece placed elsewhere in its frame: a texture of its own
        { x: 0, y: 0, w: 10, h: 12, margin: { x: 5, y: 4, w: 20, h: 20 } },
        // an all-zero margin is left out, as Godot leaves out default values
        { x: 10, y: 0, w: 32, h: 32, margin: { x: 0, y: 0, w: 0, h: 0 } },
        { x: 10, y: 0, w: 32, h: 32 },
      ],
      animations: [{ name: 'run', frames: [0, 1, 2, 3, 4], durations: [100, 100, 100, 100, 100], loop: false }],
    });
    expect(text).toBe(`[gd_resource type="SpriteFrames" load_steps=5 format=3]

[ext_resource type="Texture2D" path="hero.png" id="1_sheet"]

[sub_resource type="AtlasTexture" id="AtlasTexture_0"]
atlas = ExtResource("1_sheet")
region = Rect2(0, 0, 10, 12)
margin = Rect2(3, 4, 22, 20)

[sub_resource type="AtlasTexture" id="AtlasTexture_2"]
atlas = ExtResource("1_sheet")
region = Rect2(0, 0, 10, 12)
margin = Rect2(5, 4, 20, 20)

[sub_resource type="AtlasTexture" id="AtlasTexture_3"]
atlas = ExtResource("1_sheet")
region = Rect2(10, 0, 32, 32)

[resource]
animations = [{
"frames": [{
"duration": 1.0,
"texture": SubResource("AtlasTexture_0")
}, {
"duration": 1.0,
"texture": SubResource("AtlasTexture_0")
}, {
"duration": 1.0,
"texture": SubResource("AtlasTexture_2")
}, {
"duration": 1.0,
"texture": SubResource("AtlasTexture_3")
}, {
"duration": 1.0,
"texture": SubResource("AtlasTexture_3")
}],
"loop": false,
"name": &"run",
"speed": 10.0
}]
`);
  });

  it('writes a valid resource without animations, and animations without frames', () => {
    expect(godotSpriteFrames({ image: 'a.png', regions: regions(2), animations: [] })).toBe(`[gd_resource type="SpriteFrames" load_steps=2 format=3]

[ext_resource type="Texture2D" path="a.png" id="1_sheet"]

[resource]
animations = []
`);
    const text = godotSpriteFrames({ image: 'a.png', regions: regions(2), animations: [{ name: 'idle', frames: [], durations: [], loop: false }] });
    expect(text).toContain('load_steps=2 ');
    expect(text).toContain('animations = [{\n"frames": [],\n"loop": false,\n"name": &"idle",\n"speed": 5.0\n}]\n');
  });
});

/** Rebuilds the image a TileSplit describes, applying the flip bits. */
function rebuild(s: TileSplit, tw: number, th: number): Img {
  const out = image(s.columns * tw, s.rows * th);
  s.cells.forEach((cell, i) => {
    if (!cell) return;
    const t = s.tiles[(cell & 0x1fffffff) - 1];
    const [fh, fv] = [(cell & FLIP_H) !== 0, (cell & FLIP_V) !== 0];
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const k = ((fv ? th - 1 - y : y) * tw + (fh ? tw - 1 - x : x)) * 4;
        setPixel(out, (i % s.columns) * tw + x, Math.floor(i / s.columns) * th + y, [...t.data.subarray(k, k + 4)] as RGBA);
      }
    }
  });
  return out;
}

describe('splitTiles', () => {
  // tile P = ab/cd in a 4 × 2 grid: P, P, P mirrored, empty / P flipped, P turned over, another tile, P
  const sheet = art([
    'ababba..',
    'cdcddc..',
    'cddcaaab',
    'abbaa.cd',
  ]);

  it('keeps one copy of each distinct tile and marks empty cells 0', () => {
    const s = splitTiles(sheet, 2, 2);
    expect([s.columns, s.rows]).toEqual([4, 2]);
    expect(s.tiles.map(rows)).toEqual([['ab', 'cd'], ['ba', 'dc'], ['cd', 'ab'], ['dc', 'ba'], ['aa', 'a.']]);
    expect(s.cells).toEqual([1, 1, 2, 0, 3, 4, 5, 1]);
  });

  it('reuses mirrored tiles with the right flip bits when asked', () => {
    const s = splitTiles(sheet, 2, 2, { flips: true });
    expect(s.tiles.map(rows)).toEqual([['ab', 'cd'], ['aa', 'a.']]);
    expect(s.cells).toEqual([1, 1, (1 | FLIP_H) >>> 0, 0, (1 | FLIP_V) >>> 0, (1 | FLIP_H | FLIP_V) >>> 0, 2, 1]);
    // unsigned, as Tiled writes them
    expect(s.cells.slice(2, 6)).toEqual([2147483649, 0, 1073741825, 3221225473]);
  });

  it('gives a symmetric tile the fewest flip bits', () => {
    // ab/ab is its own vertical mirror; ba/ba is its horizontal mirror (and its half turn)
    const s = splitTiles(art(['ababba', 'ababba']), 2, 2, { flips: true });
    expect(s.tiles).toHaveLength(1);
    expect(s.cells).toEqual([1, 1, (1 | FLIP_H) >>> 0]);
  });

  it('pads partial cells at the right and bottom edges', () => {
    const s = splitTiles(art(['a.ab.', '..bba', 'a.a..']), 2, 2);
    expect([s.columns, s.rows]).toEqual([3, 2]);
    // the cut-off cells along the bottom match the full a./.. tile once padded
    expect(s.tiles.map(rows)).toEqual([['a.', '..'], ['ab', 'bb'], ['..', 'a.']]);
    expect(s.cells).toEqual([1, 2, 3, 1, 1, 0]);
  });

  it('ignores the RGB of transparent pixels', () => {
    const img = image(6, 2);
    setPixel(img, 0, 0, INK.a);
    setPixel(img, 2, 0, INK.a);
    setPixel(img, 3, 0, [9, 9, 9, 0]);
    setPixel(img, 2, 1, [1, 2, 3, 0]);
    setPixel(img, 4, 1, [7, 7, 7, 0]);
    const s = splitTiles(img, 2, 2);
    expect(s.cells).toEqual([1, 1, 0]);
    expect([...s.tiles[0].data]).toEqual([...art(['a.', '..']).data]);
  });

  it('describes the image exactly, with or without flips', () => {
    let seed = 42;
    const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const inks = [INK['.'], INK.a, INK.b];
    for (let n = 0; n < 40; n++) {
      const [w, h, tw, th] = [1 + Math.floor(rand() * 9), 1 + Math.floor(rand() * 9), 1 + Math.floor(rand() * 3), 1 + Math.floor(rand() * 3)];
      const img = image(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(img, x, y, inks[Math.floor(rand() * inks.length)]);
      const padded = image(Math.ceil(w / tw) * tw, Math.ceil(h / th) * th);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(padded, x, y, [...img.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)] as RGBA);
      const plain = splitTiles(img, tw, th);
      const flipped = splitTiles(img, tw, th, { flips: true });
      expect(rows(rebuild(plain, tw, th))).toEqual(rows(padded));
      expect(rows(rebuild(flipped, tw, th))).toEqual(rows(padded));
      expect(flipped.tiles.length).toBeLessThanOrEqual(plain.tiles.length);
      expect(plain.cells.every((c) => c <= plain.tiles.length)).toBe(true);
    }
  });

  it('returns nothing for a tile size below 1', () => {
    expect(splitTiles(sheet, 0, 2)).toEqual({ tiles: [], columns: 0, rows: 0, cells: [] });
  });
});

describe('tilesetImage', () => {
  const tiles = [art(['aa', 'aa']), art(['bb', 'bb']), art(['cc', 'cc']), art(['dd', 'dd']), art(['ab', 'cd'])];

  it('lays tiles out in a near-square grid', () => {
    const { image: img, columns } = tilesetImage(tiles, 2, 2);
    expect(columns).toBe(3);
    expect([img.width, img.height]).toEqual([6, 4]);
    expect(rows(img)).toEqual(['aabbcc', 'aabbcc', 'ddab..', 'ddcd..']);
  });

  it('uses the given column count', () => {
    const { image: img, columns } = tilesetImage(tiles, 2, 2, 2);
    expect(columns).toBe(2);
    expect(rows(img)).toEqual(['aabb', 'aabb', 'ccdd', 'ccdd', 'ab..', 'cd..']);
  });

  it('is empty without tiles', () => {
    const { image: img, columns } = tilesetImage([], 16, 16);
    expect([img.width, img.height, img.data.length, columns]).toEqual([0, 0, 0, 0]);
  });
});

describe('Tiled files', () => {
  it('writes a tileset', () => {
    expect(tiledTileset({ name: 'dungeon', image: 'dungeon.png', imageW: 48, imageH: 32, tileW: 16, tileH: 16, count: 5, columns: 3 })).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<tileset version="1.10" tiledversion="1.10.2" name="dungeon" tilewidth="16" tileheight="16" tilecount="5" columns="3">',
        ' <image source="dungeon.png" width="48" height="32"/>',
        '</tileset>',
        '',
      ].join('\n'),
    );
  });

  it('escapes attribute values', () => {
    const text = tiledTileset({ name: `Tom & Jerry's <"map">`, image: 'a&b.png', imageW: 16, imageH: 16, tileW: 16, tileH: 16, count: 1, columns: 1 });
    expect(text).toContain(' name="Tom &amp; Jerry&apos;s &lt;&quot;map&quot;&gt;" ');
    expect(text).toContain('<image source="a&amp;b.png" ');
  });

  it('writes a map with one CSV layer', () => {
    const text = tiledMap({ columns: 3, rows: 2, tileW: 16, tileH: 16, tileset: 'dungeon.tsx', layerName: 'Ground & walls', cells: [1, 2, 0, (1 | FLIP_H) >>> 0, 3, 1] });
    expect(text).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<map version="1.10" tiledversion="1.10.2" orientation="orthogonal" renderorder="right-down" width="3" height="2" tilewidth="16" tileheight="16" infinite="0" nextlayerid="2" nextobjectid="1">',
        ' <tileset firstgid="1" source="dungeon.tsx"/>',
        ' <layer id="1" name="Ground &amp; walls" width="3" height="2">',
        '  <data encoding="csv">',
        '1,2,0,',
        '2147483649,3,1',
        '</data>',
        ' </layer>',
        '</map>',
        '',
      ].join('\n'),
    );
  });

  it('writes flip bits unsigned even when given as signed numbers', () => {
    const text = tiledMap({ columns: 2, rows: 1, tileW: 8, tileH: 8, tileset: 't.tsx', layerName: 'L', cells: [FLIP_V | 2, FLIP_H | FLIP_V | 1] });
    expect(text).toContain('<data encoding="csv">\n1073741826,3221225473\n</data>');
  });

  it('fits together with splitTiles and tilesetImage', () => {
    const s = splitTiles(art(['ababba..', 'cdcddc..', 'cddcaaab', 'abbaa.cd']), 2, 2, { flips: true });
    const { image: sheet, columns } = tilesetImage(s.tiles, 2, 2);
    const tsx = tiledTileset({ name: 'tiles', image: 'tiles.png', imageW: sheet.width, imageH: sheet.height, tileW: 2, tileH: 2, count: s.tiles.length, columns });
    expect(tsx).toContain('tilecount="2" columns="2">\n <image source="tiles.png" width="4" height="2"/>');
    const tmx = tiledMap({ columns: s.columns, rows: s.rows, tileW: 2, tileH: 2, tileset: 'tiles.tsx', layerName: 'Tiles', cells: s.cells });
    expect(tmx).toContain('<data encoding="csv">\n1,1,2147483649,0,\n1073741825,3221225473,2,1\n</data>');
  });
});
