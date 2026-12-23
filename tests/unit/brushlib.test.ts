// 0.7.0 brush library: cutting pictures into brushes (whole, each shape, grid cells, too-big pictures), grouping
// imported files into random sets, planning an import, brush set zips both ways, exact PNG pixels, the library's
// data checks, and the starter sets' art.
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { BRUSH_ARTS, setFromArt, starterSets } from '../../src/app/starterbrushes';
import { cutPicture, groupOf, nameFromFile, planImport, sameSize, splitBig, splitGrid, splitShapes, trimPixels, unionBounds, type PictureSource } from '../../src/core/brushcut';
import { brushFrame, brushPaint, cleanName, DEFAULT_STROKE, MAX_BRUSH_FRAMES, uniqueName, validSet, validStroke, type BrushSet } from '../../src/core/brushlib';
import { MAX_BRUSH_SIDE, type BrushPixels } from '../../src/core/brushes';
import { decodePNGPixels, encodePNGPixels } from '../../src/io/apng';
import { BRUSH_ZIP_FORMAT, packBrushSet, readBrushZip } from '../../src/io/brushzip';

/** A picture from rows: '#' opaque red, '+' opaque green, '.' clear. */
function pic(rows: string[]): BrushPixels {
  const h = rows.length;
  const w = rows[0].length;
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((r, y) => {
    for (let x = 0; x < w; x++) {
      if (r[x] === '.') continue;
      data.set(r[x] === '+' ? [0, 255, 0, 255] : [255, 0, 0, 255], (y * w + x) * 4);
    }
  });
  return { width: w, height: h, data };
}

/** A picture back as rows (alpha only, with '+' for green). */
function rowsOf(p: BrushPixels): string[] {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let r = '';
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      r += p.data[i + 3] === 0 ? '.' : p.data[i + 1] === 255 ? '+' : '#';
    }
    out.push(r);
  }
  return out;
}

/** A solid picture of a size. */
function solid(w: number, h: number): BrushPixels {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
}

describe('cutting pictures into brushes', () => {
  it('trims to what shows', () => {
    expect(rowsOf(trimPixels(pic(['....', '.#..', '..#.', '....']))!)).toEqual(['#.', '.#']);
    expect(trimPixels(pic(['..', '..']))).toBeNull();
  });

  it('cuts grid cells, leaving empty ones out and trimming when asked', () => {
    const p = pic(['#...+.', '......', '......', '...##.', '....#.']);
    const trimmed = splitGrid(p, 3, 3, true);
    expect(trimmed.map(rowsOf)).toEqual([['#'], ['+'], ['##', '.#']]);
    const whole = splitGrid(p, 3, 3, false);
    // the bottom row of cells is cut off by the picture's edge (2 high), and its empty cell is left out
    expect(whole.map((c) => [c.width, c.height])).toEqual([[3, 3], [3, 3], [3, 2]]);
    // a cell cut off by the edge keeps what there is
    expect(splitGrid(pic(['#####']), 2, 1, false).map((c) => c.width)).toEqual([2, 2, 1]);
  });

  it('finds separate shapes (touching at corners counts), top to bottom then left to right', () => {
    const p = pic(['#..+', '.#.+', '....', '##..']);
    const shapes = splitShapes(p);
    expect(shapes.map(rowsOf)).toEqual([['#.', '.#'], ['+', '+'], ['##']]);
  });

  it("keeps other shapes out of a shape's box", () => {
    const p = pic(['###', '#+.', '###']);
    // the green pixel touches the red ring at its corners and sides: one shape
    expect(splitShapes(p)).toHaveLength(1);
    const q = pic(['###.', '#..#', '#.+#', '####']);
    expect(splitShapes(q)).toHaveLength(1);
    const apart = pic(['#####', '#...#', '#.+.#', '#...#', '#####']);
    const two = splitShapes(apart);
    expect(two).toHaveLength(2);
    expect(rowsOf(two[0])[2]).toBe('#...#');
  });

  it('splits a picture too big for a brush into cells, and leaves out shapes that are too big', () => {
    const big = solid(MAX_BRUSH_SIDE + 44, 20);
    const whole = cutPicture(big, 'whole');
    expect(whole.split).toBe(true);
    expect(whole.pieces).toHaveLength(2);
    expect(whole.pieces.every((p) => p.width <= MAX_BRUSH_SIDE)).toBe(true);
    expect(whole.pieces.reduce((n, p) => n + p.width, 0)).toBe(MAX_BRUSH_SIDE + 44);
    const shapes = cutPicture(big, 'shapes');
    expect(shapes).toMatchObject({ pieces: [], tooBig: 1 });
    expect(splitBig(solid(600, 600)).length).toBe(9);
  });

  it('makes frames the same size, centred', () => {
    const [a, b] = sameSize([pic(['#']), pic(['###', '###', '###'])]);
    expect(rowsOf(a)).toEqual(['...', '.#.', '...']);
    expect(rowsOf(b)).toEqual(['###', '###', '###']);
  });

  it('finds what shows on any of several frames', () => {
    expect(unionBounds([pic(['#...', '....']), pic(['....', '..#.'])])).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(unionBounds([pic(['..'])])).toBeNull();
  });
});

describe('names and random sets of imported files', () => {
  it('names a brush after its file', () => {
    expect(nameFromFile('C:\\brushes\\~Grass 2.png')).toBe('Grass 2');
    expect(nameFromFile('pack/leaf.png')).toBe('leaf');
    expect(nameFromFile('.png')).toBe('Brush');
  });

  it('groups files named with a "~" by the rest of their name, and files in folders by the folder', () => {
    expect(groupOf('~grass1.png')).toBe('grass');
    expect(groupOf('~grass_2.png')).toBe('grass');
    expect(groupOf('~grass-10.png')).toBe('grass');
    expect(groupOf('~Big Leaf 3.png')).toBe('Big Leaf');
    expect(groupOf('leaf.png')).toBeNull();
    expect(groupOf('leaf.png', 'Leaves')).toBe('Leaves');
    expect(groupOf('~7.png')).toBe('Random');
  });
});

describe('planning an import', () => {
  const src = (name: string, frames: BrushPixels[], group: string | null = null): PictureSource => ({ name, group, frames });

  it('makes a brush of each picture, and random sets of grouped ones', () => {
    const plan = planImport([src('a.png', [pic(['#.'])]), src('~g1.png', [pic(['+'])], 'g'), src('~g2.png', [pic(['++'])], 'g'), src('b.png', [pic(['..'])])], { cut: 'whole', animate: false });
    expect(plan.groups.map((g) => [g.group, g.brushes.map((b) => b.name)])).toEqual([
      [null, ['a']],
      ['g', ['~g1', '~g2'].map((n) => nameFromFile(n))],
    ]);
    expect(plan.empty).toEqual(['b.png']);
  });

  it('keeps an animation one brush, its frames trimmed together so they stay lined up', () => {
    const anim = src('fire.gif', [pic(['....', '.#..', '....']), pic(['....', '....', '..#.'])]);
    const plan = planImport([anim], { cut: 'whole', animate: false });
    const b = plan.groups[0].brushes[0];
    expect(b.frames.map(rowsOf)).toEqual([
      ['#.', '..'],
      ['..', '.#'],
    ]);
  });

  it('refuses an animation too big for a brush, rather than cutting it up', () => {
    const plan = planImport([src('big.gif', [solid(300, 10), solid(300, 10)])], { cut: 'whole', animate: false });
    expect(plan.groups).toEqual([]);
    expect(plan.tooBig).toBe(1);
  });

  it('cuts grid cells into one animated brush of frames when asked', () => {
    const sheet = pic(['#..+', '....']);
    const plan = planImport([src('sheet.png', [sheet])], { cut: 'grid', cellW: 2, cellH: 2, trim: false, animate: true });
    expect(plan.groups).toHaveLength(1);
    const b = plan.groups[0].brushes[0];
    expect(b.name).toBe('sheet');
    expect(b.frames.map(rowsOf)).toEqual([
      ['#.', '..'],
      ['.+', '..'],
    ]);
  });

  it('names the pieces of a picture by number and stops at the limit', () => {
    const p = pic(['#.#.#']);
    const plan = planImport([src('dots.png', [p])], { cut: 'shapes', animate: false }, 2);
    expect(plan.groups[0].brushes.map((b) => b.name)).toEqual(['dots 1', 'dots 2']);
    expect(plan.cutOff).toBe(1);
  });

  it('keeps animated brushes to the frame limit', () => {
    const frames = Array.from({ length: MAX_BRUSH_FRAMES + 3 }, () => pic(['#']));
    const plan = planImport([src('long.gif', frames)], { cut: 'whole', animate: false });
    expect(plan.groups[0].brushes[0].frames).toHaveLength(MAX_BRUSH_FRAMES);
    expect(plan.cutOff).toBe(3);
  });
});

describe('PNG pixels', () => {
  it('encodes and decodes straight RGBA exactly, soft edges and all', () => {
    const w = 7;
    const h = 5;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 3) * 11) & 255;
    const back = decodePNGPixels(encodePNGPixels(data, w, h))!;
    expect(back.width).toBe(w);
    expect(back.height).toBe(h);
    expect([...back.data]).toEqual([...data]);
  });

  it('leaves what it does not read to the browser', () => {
    expect(decodePNGPixels(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

function sampleSet(): BrushSet {
  const one = pic(['#+', '+.']);
  return {
    id: 'set-1',
    name: 'Grass: "Tufts"',
    pick: 'random',
    color: 'tint',
    stroke: { ...DEFAULT_STROKE, spacing: 5, scatter: 2, turn: 'flip', align: 'canvas', frames: 'frames' },
    brushes: [
      { id: 'b1', name: 'Tuft/one', w: 2, h: 2, frames: [one.data] },
      { id: 'b2', name: 'Flame', w: 1, h: 2, frames: [pic(['#', '.']).data, pic(['.', '+']).data] },
    ],
    order: 3,
  };
}

describe('brush set zips', () => {
  it('reads back what it wrote: settings, names, frames and pixels', async () => {
    const set = sampleSet();
    const z = await readBrushZip(packBrushSet(set));
    expect(z.skipped).toBe(0);
    expect(z.set).toMatchObject({ name: set.name, pick: 'random', color: 'tint', stroke: set.stroke });
    expect(z.set!.brushes.map((b) => b.name)).toEqual(['Tuft/one', 'Flame']);
    expect(z.set!.brushes[1].frames.map(rowsOf)).toEqual([['#', '.'], ['.', '+']]);
    expect([...z.set!.brushes[0].frames[0].data]).toEqual([...set.brushes[0].frames[0]]);
  });

  it('names its files after the brushes, numbered, with nothing a file system refuses', async () => {
    const { unzipSync } = await import('fflate');
    const names = Object.keys(unzipSync(packBrushSet(sampleSet())));
    expect(names).toEqual(['set.json', '001 Tuft_one.png', '002 Flame-1.png', '002 Flame-2.png']);
  });

  it('reads a set zipped inside a folder', async () => {
    const png = encodePNGPixels(pic(['#']).data, 1, 1);
    const json = { format: BRUSH_ZIP_FORMAT, version: 1, name: 'Dots', pick: 'nonsense', brushes: [{ name: 'Dot', frames: ['dot.png'] }, { name: 'Gone', frames: ['missing.png'] }] };
    const z = await readBrushZip(zipSync({ 'Dots/set.json': strToU8(JSON.stringify(json)), 'Dots/dot.png': png }));
    expect(z.set!.name).toBe('Dots');
    expect(z.set!.pick).toBe('one');
    expect(z.set!.stroke).toEqual(DEFAULT_STROKE);
    expect(z.set!.brushes.map((b) => b.name)).toEqual(['Dot']);
    expect(z.skipped).toBe(1);
  });

  it('reads a zip of loose pictures with the folder each was in (a folder wrapping everything left out)', async () => {
    const png = encodePNGPixels(pic(['#']).data, 1, 1);
    const z = await readBrushZip(zipSync({ 'Pack/a.png': png, 'Pack/Grass/~g1.png': png, 'Pack/Grass/g2.png': png, 'Pack/notes.txt': strToU8('hi'), '__MACOSX/Pack/._a.png': png }));
    expect(z.set).toBeNull();
    expect(z.pictures.map((p) => [p.name, p.folder])).toEqual([
      ['a.png', null],
      ['~g1.png', 'Grass'],
      ['g2.png', 'Grass'],
    ]);
  });

  it('says so when the file is not a zip', async () => {
    await expect(readBrushZip(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/not a zip/);
  });
});

describe('library data', () => {
  it('repairs stroke settings', () => {
    expect(validStroke({ spacing: -4, scatter: 9999, turn: 'spin', density: 0, align: 'canvas', frames: 'frames' })).toEqual({
      spacing: 0,
      scatter: MAX_BRUSH_SIDE,
      turn: 'off',
      density: 1,
      align: 'canvas',
      frames: 'frames',
    });
    expect(validStroke(null)).toEqual(DEFAULT_STROKE);
  });

  it('drops brushes whose pixels do not fit, and keeps the rest of a set', () => {
    const s = sampleSet();
    const raw = { ...s, color: 'ramp?', brushes: [...s.brushes, { id: 'bad', name: 'Bad', w: 4, h: 4, frames: [new Uint8ClampedArray(3)] }] };
    const v = validSet(raw)!;
    expect(v.brushes.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(v.color).toBe('own');
    expect(validSet({ name: 'no id' })).toBeNull();
  });

  it('finds a name not yet used', () => {
    expect(uniqueName('Grass', ['grass', 'Grass 2'])).toBe('Grass 3');
    expect(uniqueName('Leaves', ['Grass'])).toBe('Leaves');
    expect(cleanName('  ', 'Brush')).toBe('Brush');
    expect(cleanName('x'.repeat(100), 'Brush')).toHaveLength(60);
  });

  it('goes round an animated brush\'s frames, and tints in the foreground color', () => {
    const b = sampleSet().brushes[1];
    expect(rowsOf(brushFrame(b, 3))).toEqual(['.', '+']);
    expect(rowsOf(brushFrame(b, -2))).toEqual(['#', '.']);
    const t = brushPaint(pic(['#+']), 'tint', { r: 1, g: 2, b: 3 });
    expect([...t.data]).toEqual([1, 2, 3, 255, 1, 2, 3, 255]);
  });
});

describe('starter brush art', () => {
  it('has the sets the plan asks for, each with brushes', () => {
    const keys = BRUSH_ARTS.map((a) => a.key);
    expect(keys).toEqual(['grass', 'leaves', 'flowers', 'pebbles', 'sparkles', 'bricks', 'dither']);
    for (const a of BRUSH_ARTS) expect(a.brushes.length).toBeGreaterThanOrEqual(3);
  });

  it('is drawn with its own palette, in rows of one width, frames of one size', () => {
    for (const a of BRUSH_ARTS) {
      for (const hex of Object.values(a.palette)) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      for (const b of a.brushes) {
        const frames = b.frames ?? [b.rows!];
        const w = frames[0][0].length;
        const h = frames[0].length;
        expect(w).toBeLessThanOrEqual(MAX_BRUSH_SIDE);
        for (const f of frames) {
          expect(f).toHaveLength(h);
          for (const r of f) {
            expect(r, `${a.key}/${b.name}`).toHaveLength(w);
            for (const ch of r) if (ch !== '.') expect(a.palette[ch], `${a.key}/${b.name} "${ch}"`).toBeDefined();
          }
        }
      }
    }
  });

  it('makes valid sets: every brush has something to show, patterns tile and textures tint', () => {
    for (const s of starterSets()) {
      const set = validSet({ ...s.set, id: 'x', order: 0 })!;
      expect(set.brushes).toHaveLength(s.set.brushes.length);
      for (const b of set.brushes) expect(trimPixels(brushFrame(b, 0))).not.toBeNull();
    }
    const byKey = Object.fromEntries(starterSets().map((s) => [s.starter, s.set]));
    expect(byKey.bricks.stroke.align).toBe('canvas');
    expect(byKey.dither).toMatchObject({ color: 'tint', stroke: { align: 'canvas' } });
    expect(byKey.grass.pick).toBe('random');
    // the sparkles have an animated brush, for stamping across animation frames
    expect(byKey.sparkles.brushes.some((b) => b.frames.length > 1)).toBe(true);
  });

  it('turns rows into pixels', () => {
    const s = setFromArt({ name: 'T', key: 't', palette: { a: '#ff0000' }, brushes: [{ name: 'A', rows: ['a.', '.a'] }] });
    expect(rowsOf({ width: 2, height: 2, data: s.brushes[0].frames[0] })).toEqual(['#.', '.#']);
  });
});
