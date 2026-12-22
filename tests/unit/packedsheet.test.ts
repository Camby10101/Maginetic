import { describe, expect, it } from 'vitest';
import type { Img } from '../../src/core/pixelscale';
import { godotSpriteFrames } from '../../src/io/gamedata';
import {
  drawSheet,
  godotAnimations,
  godotRegions,
  layoutSheet,
  packSheet,
  sheetData,
  tagPlay,
  type SheetOptions,
  type SheetPlan,
  type SheetTag,
} from '../../src/io/spritesheet';
import { image, pixel, setPixel } from './helpers';

type RGBA = [number, number, number, number];
const RED: RGBA = [220, 40, 40, 255];
const GREEN: RGBA = [40, 200, 90, 255];
const GLASS: RGBA = [90, 140, 250, 128];

/** An 8 × 8 frame with a filled box of `ink` at x, y (w × h), plus extra dots. */
function frame(box: [number, number, number, number] | null, ink: RGBA = RED, dots: [number, number, RGBA][] = []): ImageData {
  const img = image(8, 8);
  if (box) {
    const [x0, y0, w, h] = box;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setPixel(img, x, y, ink);
  }
  for (const [x, y, c] of dots) setPixel(img, x, y, c);
  return img;
}

// 0: a red 3 × 2 box with a dot · 1: the same drawing lower right · 2: empty · 3: frame 0 again
// 4: green with a see-through pixel · 5: empty again
const FRAMES = [
  frame([1, 1, 3, 2], RED, [[2, 3, GREEN]]),
  frame([4, 5, 3, 2], RED, [[5, 7, GREEN]]),
  frame(null),
  frame([1, 1, 3, 2], RED, [[2, 3, GREEN]]),
  frame([0, 0, 2, 4], GREEN, [[1, 3, GLASS]]),
  frame(null),
];
const ALL = FRAMES.map((_, i) => i);
const px = (i: number) => FRAMES[i];
const lay = (o: Partial<SheetOptions> = {}): SheetOptions => ({ layout: 'packed', columns: 0, spacing: 0, border: 0, scale: 1, ...o });
const pack = (o: Partial<SheetOptions> & Partial<{ trim: boolean; merge: boolean; extrude: number }> = {}) =>
  packSheet(ALL, px, { trim: true, merge: true, extrude: 0, ...lay(o), ...o });

/** A frame scaled up by whole pixels. */
function scaled(img: ImageData, k: number): Img {
  const out = image(img.width * k, img.height * k);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) setPixel(out, x, y, pixel(img, Math.floor(x / k), Math.floor(y / k)) as RGBA);
  return out;
}

const rows = (img: Img) => Array.from({ length: img.height }, (_, y) => Array.from({ length: img.width }, (_, x) => pixel(img as ImageData, x, y).join('.')).join(' '));

/** A frame put back together from the sheet and its JSON entry, as an engine does. */
function fromJson(sheet: Img, e: { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }): Img {
  const out = image(e.sourceSize.w, e.sourceSize.h);
  for (let y = 0; y < e.frame.h; y++) {
    for (let x = 0; x < e.frame.w; x++) setPixel(out, e.spriteSourceSize.x + x, e.spriteSourceSize.y + y, pixel(sheet as ImageData, e.frame.x + x, e.frame.y + y) as RGBA);
  }
  return out;
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('packSheet', () => {
  it('trims frames, stores repeats once and keeps the frame order', () => {
    const plan = pack();
    expect(plan.frames.map((f) => f.index)).toEqual(ALL);
    expect(plan.frames.map((f) => f.src)).toEqual([
      { x: 1, y: 1, w: 3, h: 3 },
      { x: 4, y: 5, w: 3, h: 3 },
      // an empty frame keeps a 1 × 1 corner, as Aseprite does
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 1, y: 1, w: 3, h: 3 },
      { x: 0, y: 0, w: 2, h: 4 },
      { x: 0, y: 0, w: 1, h: 1 },
    ]);
    // the same drawing in another place, the same frame again, and the second empty frame
    expect(plan.frames.map((f) => f.sameAs)).toEqual([undefined, 0, undefined, 0, undefined, 2]);
    const at = (i: number) => {
      const f = plan.frames[i];
      return [f.x, f.y, f.w, f.h];
    };
    expect(at(1)).toEqual(at(0));
    expect(at(3)).toEqual(at(0));
    expect(at(5)).toEqual(at(2));
    // three pieces: 3 × 3, 1 × 1 and 2 × 4, far less than six whole frames
    expect(plan.width * plan.height).toBeLessThanOrEqual(6 * 4);
    expect(plan.extrude).toBeUndefined();
  });

  it('keeps whole frames without trimming and every frame without merging', () => {
    const whole = pack({ trim: false });
    expect(whole.frames.every((f) => f.w === 8 && f.h === 8)).toBe(true);
    // frame 1 is a different picture once it isn't trimmed; frames 3 and 5 still repeat 0 and 2
    expect(whole.frames.map((f) => f.sameAs)).toEqual([undefined, undefined, undefined, 0, undefined, 2]);
    const all = pack({ merge: false });
    expect(all.frames.some((f) => f.sameAs !== undefined)).toBe(false);
    const placed = all.frames;
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) expect(overlaps(placed[i], placed[j])).toBe(false);
  });

  it('leaves room for spacing, the border and extrusion, scaled', () => {
    const plan = pack({ scale: 2, spacing: 1, border: 3, extrude: 2 });
    expect(plan.extrude).toBe(2);
    const stored = plan.frames.filter((f) => f.sameAs === undefined);
    for (const f of stored) {
      expect([f.w, f.h]).toEqual([f.src!.w * 2, f.src!.h * 2]);
      // the piece and its extrusion stay inside the border
      expect(f.x - 2).toBeGreaterThanOrEqual(3);
      expect(f.y - 2).toBeGreaterThanOrEqual(3);
      expect(f.x + f.w + 2).toBeLessThanOrEqual(plan.width - 3);
      expect(f.y + f.h + 2).toBeLessThanOrEqual(plan.height - 3);
    }
    // extruded pieces never touch, and keep the spacing between them
    const grow = (f: { x: number; y: number; w: number; h: number }) => ({ x: f.x - 2, y: f.y - 2, w: f.w + 4 + 1, h: f.h + 4 + 1 });
    for (let i = 0; i < stored.length; i++) for (let j = i + 1; j < stored.length; j++) expect(overlaps(grow(stored[i]), grow(stored[j]))).toBe(false);
  });

  it('is empty without frames', () => {
    expect(packSheet([], px, { ...lay(), trim: true, merge: true, extrude: 1 })).toEqual({ width: 0, height: 0, frames: [], extrude: 1 });
  });

  it('falls back to a grid of whole frames when there are no pixels to pack', () => {
    const plan = layoutSheet(ALL, 8, 8, lay());
    expect([plan.width, plan.height]).toEqual([24, 16]);
    expect(plan.frames.every((f) => f.src === undefined && f.w === 8)).toBe(true);
  });
});

describe('drawSheet', () => {
  it('puts each piece where the plan says, scaled, and draws merged frames once', () => {
    const plan = pack({ scale: 3, spacing: 2, border: 1 });
    const sheet = drawSheet(plan, px, 3);
    expect([sheet.width, sheet.height]).toEqual([plan.width, plan.height]);
    for (const f of plan.frames) {
      const want = scaled(FRAMES[f.index], 3);
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) expect(pixel(sheet as ImageData, f.x + x, f.y + y)).toEqual(pixel(want as ImageData, f.src!.x * 3 + x, f.src!.y * 3 + y));
    }
    // everything outside the pieces is transparent
    const inside = (x: number, y: number) => plan.frames.some((f) => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
    for (let y = 0; y < sheet.height; y++) for (let x = 0; x < sheet.width; x++) if (!inside(x, y)) expect(pixel(sheet as ImageData, x, y)[3]).toBe(0);
  });

  it('extrudes the edges of every piece', () => {
    const plan = pack({ extrude: 1, border: 1 });
    const sheet = drawSheet(plan, px, 1) as ImageData;
    const f = plan.frames[4]; // the green piece: 2 × 4, a see-through pixel at its bottom right
    expect(pixel(sheet, f.x - 1, f.y - 1)).toEqual(GREEN);
    expect(pixel(sheet, f.x + f.w, f.y)).toEqual(GREEN);
    expect(pixel(sheet, f.x + f.w, f.y + f.h)).toEqual(GLASS);
    expect(pixel(sheet, f.x, f.y + f.h)).toEqual(GREEN);
  });

  it('draws the plain layouts too', () => {
    const plan = layoutSheet([0, 4], 8, 8, { ...lay(), layout: 'horizontal', spacing: 1, scale: 2 });
    const sheet = drawSheet(plan, px, 2);
    expect([sheet.width, sheet.height]).toEqual([33, 16]);
    const second = image(16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) setPixel(second, x, y, pixel(sheet as ImageData, 17 + x, y) as RGBA);
    expect(rows(second)).toEqual(rows(scaled(FRAMES[4], 2)));
  });
});

const base = { image: 'hero.png', frameW: 8, frameH: 8, durations: [100, 110, 120, 130, 140, 150], tags: [] as SheetTag[], appVersion: '0.4.0' };

describe('sheet data for packed sheets', () => {
  it('writes trimmed frames the way Aseprite and TexturePacker do', () => {
    const plan = pack({ scale: 2 });
    const data = sheetData(plan, { ...base, format: 'hash', scale: 2 }) as any;
    expect(Object.keys(data.frames)).toEqual(['0', '1', '2', '3', '4', '5']);
    const f0 = plan.frames[0];
    expect(data.frames['0']).toEqual({
      frame: { x: f0.x, y: f0.y, w: 6, h: 6 },
      rotated: false,
      trimmed: true,
      spriteSourceSize: { x: 2, y: 2, w: 6, h: 6 },
      sourceSize: { w: 16, h: 16 },
      duration: 100,
    });
    // the same piece of the sheet, placed lower right in the frame
    expect(data.frames['1'].frame).toEqual(data.frames['0'].frame);
    expect(data.frames['1'].spriteSourceSize).toEqual({ x: 8, y: 10, w: 6, h: 6 });
    expect(data.frames['1'].duration).toBe(110);
    expect(data.frames['5'].frame).toEqual(data.frames['2'].frame);
    expect(data.meta.size).toEqual({ w: plan.width, h: plan.height });
  });

  it('says a frame is not trimmed when its piece is the whole frame', () => {
    const data = sheetData(pack({ trim: false }), { ...base, format: 'array', scale: 1 }) as any;
    expect(data.frames.map((f: any) => f.trimmed)).toEqual([false, false, false, false, false, false]);
    expect(data.frames[3].spriteSourceSize).toEqual({ x: 0, y: 0, w: 8, h: 8 });
    expect(data.frames[3].sourceSize).toEqual({ w: 8, h: 8 });
  });

  it('gives back every frame exactly, with any options', () => {
    for (const trim of [true, false]) {
      for (const merge of [true, false]) {
        for (const [scale, spacing, border, extrude] of [[1, 0, 0, 0], [2, 1, 2, 1], [3, 2, 0, 2]]) {
          const plan = pack({ trim, merge, scale, spacing, border, extrude });
          const sheet = drawSheet(plan, px, scale);
          const data = sheetData(plan, { ...base, format: 'array', scale }) as any;
          data.frames.forEach((e: any, k: number) => {
            expect(e.sourceSize).toEqual({ w: 8 * scale, h: 8 * scale });
            expect(rows(fromJson(sheet, e))).toEqual(rows(scaled(FRAMES[k], scale)));
          });
        }
      }
    }
  });

  it('keeps tags on the right frames', () => {
    const tags: SheetTag[] = [{ name: 'hit', from: 3, to: 5, direction: 'forward' }];
    const plan = packSheet([1, 3, 4, 5], px, { ...lay(), trim: true, merge: true, extrude: 0 });
    const data = sheetData(plan, { ...base, format: 'hash', scale: 1, tags }) as any;
    expect(data.meta.frameTags).toEqual([{ name: 'hit', from: 1, to: 3, direction: 'forward', color: '#000000ff' }]);
    expect(Object.values(data.frames).map((f: any) => f.duration)).toEqual([110, 130, 140, 150]);
  });
});

describe('tag repeat', () => {
  const plan: SheetPlan = layoutSheet([0, 1, 2, 3], 8, 8, { ...lay(), layout: 'horizontal' });
  const tags: SheetTag[] = [
    { name: 'idle', from: 0, to: 1, direction: 'forward' },
    { name: 'attack', from: 1, to: 3, direction: 'pingpong', repeat: 1, color: '#e0565b' },
    { name: 'blink', from: 2, to: 3, direction: 'reverse', repeat: 3 },
    { name: 'wave', from: 0, to: 2, direction: 'forward', repeat: 0 },
  ];

  it('writes "repeat" as Aseprite 1.3 does: a string, only when it plays a set number of times', () => {
    const data = sheetData(plan, { ...base, format: 'hash', scale: 1, tags }) as any;
    expect(data.meta.frameTags).toEqual([
      { name: 'idle', from: 0, to: 1, direction: 'forward', color: '#000000ff' },
      { name: 'attack', from: 1, to: 3, direction: 'pingpong', repeat: '1', color: '#e0565bff' },
      { name: 'blink', from: 2, to: 3, direction: 'reverse', repeat: '3', color: '#000000ff' },
      { name: 'wave', from: 0, to: 2, direction: 'forward', color: '#000000ff' },
    ]);
    // in Aseprite's order: after the direction, before the colour
    expect(Object.keys(data.meta.frameTags[1])).toEqual(['name', 'from', 'to', 'direction', 'repeat', 'color']);
  });

  it('spells out the passes of a tag that plays a set number of times', () => {
    expect(tagPlay([0, 1, 2], 'forward')).toEqual([0, 1, 2]);
    expect(tagPlay([0, 1, 2], 'forward', 2)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(tagPlay([0, 1, 2], 'reverse', 2)).toEqual([2, 1, 0, 2, 1, 0]);
    // looping ping-pong: one cycle, there and back
    expect(tagPlay([0, 1, 2], 'pingpong')).toEqual([0, 1, 2, 1]);
    // ping-pong played n times: n passes, one way each, the turning frame shown once
    expect(tagPlay([0, 1, 2], 'pingpong', 1)).toEqual([0, 1, 2]);
    expect(tagPlay([0, 1, 2], 'pingpong', 2)).toEqual([0, 1, 2, 1, 0]);
    expect(tagPlay([0, 1, 2], 'pingpong', 3)).toEqual([0, 1, 2, 1, 0, 1, 2]);
    // a one-frame tag shows its frame once a pass, as the app's player does
    expect(tagPlay([5], 'pingpong', 4)).toEqual([5, 5, 5, 5]);
  });

  it('stops Godot animations that play a set number of times', () => {
    const anims = godotAnimations(plan, tags, [100, 100, 100, 100]);
    expect(anims.map((a) => [a.name, a.loop, a.frames])).toEqual([
      ['idle', true, [0, 1]],
      ['attack', false, [1, 2, 3]],
      ['blink', false, [3, 2, 3, 2, 3, 2]],
      ['wave', true, [0, 1, 2]],
    ]);
    const tres = godotSpriteFrames({ image: 'hero.png', regions: godotRegions(plan, 8, 8, 1), animations: anims });
    expect(tres.match(/"loop": \w+/g)).toEqual(['"loop": true', '"loop": false', '"loop": false', '"loop": true']);
  });
});

describe('Godot data for packed sheets', () => {
  it('gives trimmed frames a margin that keeps them in place', () => {
    const plan = pack({ scale: 2 });
    const regions = godotRegions(plan, 8, 8, 2);
    expect(regions[0]).toEqual({ x: plan.frames[0].x, y: plan.frames[0].y, w: 6, h: 6, margin: { x: 2, y: 2, w: 10, h: 10 } });
    expect(regions[1].margin).toEqual({ x: 8, y: 10, w: 10, h: 10 });
    // as Godot draws an AtlasTexture: the region at the margin's corner, in a texture the size of the whole frame
    const sheet = drawSheet(plan, px, 2);
    regions.forEach((r, k) => {
      const m = r.margin ?? { x: 0, y: 0, w: 0, h: 0 };
      expect([r.w + m.w, r.h + m.h]).toEqual([16, 16]);
      const e = { frame: r, spriteSourceSize: m, sourceSize: { w: r.w + m.w, h: r.h + m.h } };
      expect(rows(fromJson(sheet, e))).toEqual(rows(scaled(FRAMES[k], 2)));
    });
    expect(godotRegions(pack({ trim: false }), 8, 8, 1).every((r) => r.margin === undefined)).toBe(true);
  });

  it('writes margins and shares one texture between identical frames', () => {
    const plan = pack();
    const tags: SheetTag[] = [{ name: 'all', from: 0, to: 5, direction: 'forward' }];
    const tres = godotSpriteFrames({ image: 'hero.png', regions: godotRegions(plan, 8, 8, 1), animations: godotAnimations(plan, tags, base.durations) });
    const f0 = plan.frames[0];
    expect(tres).toContain(`[sub_resource type="AtlasTexture" id="AtlasTexture_0"]\natlas = ExtResource("1_sheet")\nregion = Rect2(${f0.x}, ${f0.y}, 3, 3)\nmargin = Rect2(1, 1, 5, 5)\n`);
    // frames 0 and 3 are the same piece in the same place: one texture; frame 1 is the same piece moved: its own
    // margin; the two empty frames share theirs
    expect(tres.match(/\[sub_resource type="AtlasTexture" id="AtlasTexture_(\d+)"\]/g)).toHaveLength(4);
    const textures = [...tres.matchAll(/SubResource\("AtlasTexture_(\d+)"\)/g)].map((m) => Number(m[1]));
    expect(textures).toEqual([0, 1, 2, 0, 4, 2]);
    expect(tres.split('\n')[0]).toBe('[gd_resource type="SpriteFrames" load_steps=6 format=3]');
  });
});
