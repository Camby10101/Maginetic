// Exports repeated on save: the document's list (replacing an export to the same place, forgetting one, reading it
// back from a file), the settings read back safely, folders that have gone, and the one message after saving.
import { describe, expect, it } from 'vitest';
import {
  exportLabel,
  folderOf,
  forgetExport,
  lastPart,
  MAX_REPEATED,
  readExports,
  rememberExport,
  repeatMessage,
  samePath,
  settingsFrom,
  sortOutExports,
  type RememberedExport,
} from '../../src/core/repeatexports';

const sheet: RememberedExport = { kind: 'sheet', path: 'C:\\art\\hero.png', folder: false, settings: { scale: 2 } };
const frames: RememberedExport = { kind: 'frames', path: 'C:\\art\\frames', folder: true, settings: {} };
const font: RememberedExport = { kind: 'font', path: '/home/me/font.fnt', folder: false, settings: {} };

describe('the list of repeated exports', () => {
  it('adds an export, and an export of the same kind to the same place takes the old one’s place', () => {
    let list = rememberExport([], sheet);
    list = rememberExport(list, frames);
    list = rememberExport(list, { ...sheet, path: 'c:/ART/HERO.png'.replace(/\//g, '\\'), settings: { scale: 4 } });
    expect(list.map((e) => [e.kind, e.settings.scale])).toEqual([
      ['sheet', 4],
      ['frames', undefined],
    ]);
    // another kind to the same place is another export
    expect(rememberExport(list, { ...sheet, kind: 'animation' })).toHaveLength(3);
  });

  it('forgets one export, and keeps at most MAX_REPEATED', () => {
    expect(forgetExport([sheet, frames, font], 'frames', 'C:\\art\\frames\\')).toEqual([sheet, font]);
    let list: RememberedExport[] = [];
    for (let i = 0; i < MAX_REPEATED + 5; i++) list = rememberExport(list, { ...font, path: `/out/${i}.fnt` });
    expect(list).toHaveLength(MAX_REPEATED);
    expect(list[0].path).toBe('/out/5.fnt');
  });

  it('reads the list back from a file, dropping what is malformed', () => {
    const raw = [sheet, { kind: 'nope', path: 'x' }, { kind: 'tiled', path: '' }, { kind: 'tiled', path: '/a.tmx', settings: [1] }, 'junk', null, { ...frames, folder: 'yes' }];
    const list = readExports(raw);
    expect(list.map((e) => [e.kind, e.folder, e.settings])).toEqual([
      ['sheet', false, { scale: 2 }],
      ['tiled', false, {}],
      ['frames', false, {}],
    ]);
    expect(list[0].settings).not.toBe(sheet.settings);
    expect(readExports(undefined)).toEqual([]);
    expect(readExports({})).toEqual([]);
  });

  it('compares paths without letter case or a slash at the end, and names their parts', () => {
    expect(samePath('C:\\Art\\Out\\', 'c:\\art\\out')).toBe(true);
    expect(samePath('/a/b', '/a/c')).toBe(false);
    expect(lastPart('C:\\art\\hero.png')).toBe('hero.png');
    expect(lastPart('/home/me/out/')).toBe('out');
    expect(folderOf(sheet)).toBe('C:\\art');
    expect(folderOf(frames)).toBe('C:\\art\\frames');
    expect(folderOf({ path: 'C:\\hero.png', folder: false })).toBe('C:\\');
    expect(folderOf({ path: '/hero.png', folder: false })).toBe('/');
    expect(exportLabel(sheet)).toBe('hero.png');
    expect(exportLabel(frames)).toBe('frames as PNGs in frames');
  });
});

describe('settings read back', () => {
  const defaults = { scale: 1, layout: 'horizontal', trim: true, base: 'sprite' };

  it('takes values of the right type, inside their limits and among their choices', () => {
    const s = settingsFrom({ scale: 3.6, layout: 'grid', trim: false, base: 'hero', extra: 1 }, defaults, { scale: [1, 10] }, { layout: ['horizontal', 'grid'] });
    expect(s).toEqual({ scale: 4, layout: 'grid', trim: false, base: 'hero' });
  });

  it('keeps the default for anything else', () => {
    const s = settingsFrom({ scale: 1e9, layout: 'spiral', trim: 'yes', base: 7 }, defaults, { scale: [1, 10] }, { layout: ['horizontal', 'grid'] });
    expect(s).toEqual({ scale: 10, layout: 'horizontal', trim: true, base: 'sprite' });
    expect(settingsFrom({ scale: Number.NaN, layout: null }, defaults)).toEqual(defaults);
  });
});

describe('running them again', () => {
  it('skips exports whose folder has gone or may not be written, and runs the rest', () => {
    const { run, skipped } = sortOutExports([sheet, frames, font], ['ok', 'missing', 'denied']);
    expect(run).toEqual([sheet]);
    expect(skipped.map((o) => [o.e.kind, o.reason])).toEqual([
      ['frames', 'missing'],
      ['font', 'denied'],
    ]);
    // a list of states too short counts as not allowed
    expect(sortOutExports([sheet, frames], ['ok']).skipped.map((o) => o.reason)).toEqual(['denied']);
  });

  it('says it all in one message: what was saved, exported again and skipped, and why', () => {
    expect(repeatMessage('hero.mgn', [{ e: sheet, done: true }])).toBe('Saved hero.mgn, and exported again: hero.png.');
    const text = repeatMessage('hero.mgn', [
      { e: sheet, done: true },
      { e: frames, done: false, reason: 'missing' },
      { e: font, done: false, reason: 'failed', detail: 'its frame 3 is gone' },
    ]);
    expect(text).toBe('Saved hero.mgn, and exported again: hero.png. Skipped frames as PNGs in frames: its folder C:\\art\\frames no longer exists. Skipped font.fnt: its frame 3 is gone.');
    expect(repeatMessage('hero.mgn', [{ e: font, done: false, reason: 'missing' }])).toBe('Saved hero.mgn. Skipped font.fnt: its folder /home/me no longer exists.');
  });
});
