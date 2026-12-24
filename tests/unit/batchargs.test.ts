import { describe, expect, it } from 'vitest';
import { BATCH_USAGE, isBatch, parseBatchArgs, type BatchJob } from '../../electron/batchargs';
import { layoutSheet } from '../../src/io/spritesheet';

const exe = ['C:\\Maginetic\\Maginetic.exe'];
const resolve = (p: string) => `/work/${p}`;
const job = (args: string[]): BatchJob => {
  const r = parseBatchArgs([...exe, ...args], resolve);
  if (!r.batch || !('job' in r)) throw new Error(`no job: ${JSON.stringify(r)}`);
  return r.job;
};
const error = (args: string[]): string => {
  const r = parseBatchArgs([...exe, ...args], resolve);
  if (!r.batch || !('error' in r)) throw new Error(`no error: ${JSON.stringify(r)}`);
  return r.error;
};

describe('batch mode command line', () => {
  it('is only a batch run with --batch or -b', () => {
    expect(isBatch([...exe, 'hero.aseprite'])).toBe(false);
    expect(isBatch([...exe, '--batch', 'hero.aseprite'])).toBe(true);
    expect(isBatch([...exe, '-b', 'hero.aseprite'])).toBe(true);
    expect(parseBatchArgs([...exe, 'hero.png'])).toEqual({ batch: false });
  });

  it('reads the file and the outputs, resolving their paths', () => {
    const j = job(['--batch', 'hero.aseprite', '--save-as', '{tag}_{frame}.png', '--sheet', 'out/sheet.png', '--data', 'out/sheet.json']);
    expect(j.input).toBe('/work/hero.aseprite');
    expect(j.saveAs).toBe('/work/{tag}_{frame}.png');
    expect(j.sheet).toBe('/work/out/sheet.png');
    expect(j.data).toBe('/work/out/sheet.json');
    expect(j.sheetType).toBe('horizontal');
    expect(j.scale).toBe(1);
  });

  it('reads the options and flags, as --option value or --option=value', () => {
    const j = job(['-b', 'a.mgn', '--sheet=s.png', '--sheet-type', 'packed', '--scale=3', '--split-layers', '--split-tags', '--tag', 'walk', '--layer', 'Body', '--ignore-empty', '--list-tags', '--list-layers']);
    expect(j).toMatchObject({ sheet: '/work/s.png', sheetType: 'packed', scale: 3, splitLayers: true, splitTags: true, tag: 'walk', layer: 'Body', ignoreEmpty: true, listTags: true, listLayers: true });
  });

  it('only reads what comes after --batch', () => {
    const j = job(['dist-electron/main.cjs', '--batch', 'a.png', '--list-tags']);
    expect(j.input).toBe('/work/a.png');
  });

  it('takes every save format by its extension', () => {
    for (const ext of ['png', 'gif', 'apng', 'qoi', 'svg', 'mgn', 'aseprite', 'psd']) expect(job(['--batch', 'a.mgn', '--save-as', `out.${ext.toUpperCase()}`]).saveAs).toBe(`/work/out.${ext.toUpperCase()}`);
  });

  it('says what is wrong with a command line it cannot run', () => {
    expect(error(['--batch', 'a.mgn', '--save-as', 'out.jpg'])).toMatch(/can't write "out\.jpg"/);
    expect(error(['--batch', 'a.mgn', '--bogus'])).toBe('Unknown option --bogus.');
    expect(error(['--batch', 'a.mgn', '--save-as'])).toBe('--save-as needs a value.');
    expect(error(['--batch', 'a.mgn', '--save-as', '--list-tags'])).toBe('--save-as needs a value.');
    expect(error(['--batch', '--save-as', 'x.png'])).toMatch(/No file to open/);
    expect(error(['--batch', 'a.mgn', 'b.mgn', '--list-tags'])).toMatch(/Only one file/);
    expect(error(['--batch', 'a.mgn'])).toMatch(/Nothing to do/);
    expect(error(['--batch', 'a.mgn', '--sheet', 's.gif'])).toMatch(/writes a PNG/);
    expect(error(['--batch', 'a.mgn', '--sheet', 's.png', '--data', 'd.txt'])).toMatch(/writes JSON/);
    expect(error(['--batch', 'a.mgn', '--data', 'd.json'])).toBe('--data goes with --sheet.');
    expect(error(['--batch', 'a.mgn', '--sheet', 's.png', '--sheet-type', 'diagonal'])).toMatch(/--sheet-type is one of/);
    for (const n of ['0', '11', '2.5', 'two']) expect(error(['--batch', 'a.mgn', '--sheet', 's.png', '--scale', n])).toMatch(/whole number from 1 to 10/);
  });

  it('asks for help', () => {
    expect(parseBatchArgs([...exe, '--batch', '--help'])).toEqual({ batch: true, help: true });
    expect(parseBatchArgs([...exe, '-b', 'a.mgn', '-h'])).toEqual({ batch: true, help: true });
    expect(BATCH_USAGE).toContain('--save-as');
    expect(BATCH_USAGE).toContain('--sheet-type');
  });
});

describe('batch mode sheet types', () => {
  const at = (byColumns: boolean) =>
    layoutSheet([0, 1, 2, 3, 4], 8, 6, { layout: 'grid', columns: 0, spacing: 0, border: 0, scale: 1, byColumns }).frames.map((f) => `${f.index}@${f.x / 8},${f.y / 6}`).sort();

  it('lays rows out along each row, and columns down each column', () => {
    expect(at(false)).toEqual(['0@0,0', '1@1,0', '2@2,0', '3@0,1', '4@1,1']);
    expect(at(true)).toEqual(['0@0,0', '1@0,1', '2@1,0', '3@1,1', '4@2,0']);
    // listed in frame order either way, as the data file numbers them
    const plan = layoutSheet([0, 1, 2, 3, 4], 8, 6, { layout: 'grid', columns: 0, spacing: 0, border: 0, scale: 1, byColumns: true });
    expect(plan.frames.map((f) => f.index)).toEqual([0, 1, 2, 3, 4]);
    expect([plan.width, plan.height]).toEqual([24, 12]);
  });
});
