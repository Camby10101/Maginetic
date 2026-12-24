// Checks the Tutorials (src/learn/lessons.ts): every picture, frame, tag and command a lesson points at exists.
import { describe, expect, it } from 'vitest';
import { LESSONS, lessonArt } from '../../src/learn/lessons';
import { STARTERS } from '../../src/learn/starters';

interface Art {
  w: number;
  h: number;
  frames?: { ms: number }[];
  layers: { name: string }[];
  tags?: { name: string }[];
  slices?: unknown[];
}

const arts = Object.fromEntries(
  Object.entries(import.meta.glob('../../src/learn/art/*.json', { eager: true, import: 'default' }) as Record<string, Art>).map(([p, a]) => [p.split('/').pop()!.replace(/\.json$/, ''), a]),
);
// the commands are defined in code that needs a browser, so their ids are looked up in the source
const source = import.meta.glob(['../../src/app/actions.ts', '../../src/app/terrain.ts', '../../src/core/filters.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const actions = source['../../src/app/actions.ts'] + source['../../src/app/terrain.ts'];
const filters = source['../../src/core/filters.ts'];
const commandExists = (id: string) =>
  id.startsWith('filter.') ? filters.includes(`id: '${id.slice('filter.'.length)}'`) : actions.includes(`id: '${id}'`);

describe('tutorials', () => {
  it('have lessons with unique ids, kept together by group', () => {
    expect(LESSONS.length).toBeGreaterThan(5);
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    const groups = LESSONS.map((l) => l.group).filter((g, i, all) => i === 0 || all[i - 1] !== g);
    expect(new Set(groups).size, 'each group in one run').toBe(groups.length);
  });

  for (const l of LESSONS) {
    it(`"${l.title}" points only at pictures, frames, tags and commands that exist`, () => {
      expect(l.steps.length, 'at least two steps').toBeGreaterThan(1);
      expect(l.blurb.length).toBeGreaterThan(10);
      for (const [i, s] of l.steps.entries()) {
        const where = `step ${i + 1} (${s.title})`;
        expect(s.text.length, `${where} has text`).toBeGreaterThan(0);
        for (const p of s.text) {
          expect((p.match(/\*\*/g) ?? []).length % 2, `${where}: ** in pairs`).toBe(0);
          expect((p.match(/`/g) ?? []).length % 2, `${where}: \` in pairs`).toBe(0);
        }
        for (const f of s.figures ?? []) {
          const a = arts[f.art];
          expect(a, `${where}: picture "${f.art}"`).toBeTruthy();
          if (!a) continue;
          const n = a.frames?.length ?? 1;
          if (Array.isArray(f.strip)) for (const fr of f.strip) expect(fr >= 0 && fr < n, `${where}: frame ${fr} of "${f.art}"`).toBe(true);
          if (f.frame !== undefined) expect(f.frame >= 0 && f.frame < n, `${where}: frame ${f.frame} of "${f.art}"`).toBe(true);
          if (typeof f.play === 'string') expect(a.tags?.some((t) => t.name === f.play), `${where}: tag "${f.play}" in "${f.art}"`).toBe(true);
          if (f.play || f.strip === true) expect(n, `${where}: "${f.art}" has frames to play`).toBeGreaterThan(1);
          for (const name of [...(f.only ?? []), ...(f.hide ?? [])]) expect(a.layers.some((x) => x.name === name), `${where}: layer "${name}" in "${f.art}"`).toBe(true);
          if (f.slices) expect(a.slices?.length, `${where}: "${f.art}" has slices`).toBeGreaterThan(0);
        }
        for (const t of s.try ?? []) {
          expect([t.open, t.starter, t.command].filter(Boolean).length, `${where}: "${t.label}" opens a picture or a starter, or runs a command`).toBe(1);
          if (t.open) expect(arts[t.open], `${where}: picture "${t.open}"`).toBeTruthy();
          if (t.starter) expect(STARTERS.some((x) => x.id === t.starter), `${where}: starter "${t.starter}"`).toBe(true);
          if (t.command) expect(commandExists(t.command), `${where}: command "${t.command}"`).toBe(true);
        }
      }
    });
  }

  it('use every tutorial picture', () => {
    const used = lessonArt();
    const unused = Object.keys(arts).filter((a) => !used.has(a));
    expect(unused, 'pictures no lesson shows').toEqual([]);
  });
});
