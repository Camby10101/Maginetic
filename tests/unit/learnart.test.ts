// Checks the tutorial art (src/learn/art/*.json): well-formed pictures in the Resurrect 64 palette.
import { describe, expect, it } from 'vitest';
import { PRESET_PALETTES } from '../../src/core/palette';

interface Art {
  title: string;
  w: number;
  h: number;
  palette: Record<string, string>;
  frames?: { ms: number }[];
  layers: { name: string; opacity?: number; shared?: boolean; visible?: boolean; cels: (string[] | null)[] }[];
  tags?: { name: string; from: number; to: number; dir?: string; repeat?: number }[];
  slices?: { name: string; color: string; keys: { frame: number; x: number; y: number; w: number; h: number }[] }[];
}

const arts = import.meta.glob('../../src/learn/art/*.json', { eager: true, import: 'default' }) as Record<string, Art>;
const R64 = new Set(PRESET_PALETTES.find((p) => p.id === 'resurrect64')!.colors);

describe('tutorial art', () => {
  it('the palette it uses is built in', () => {
    expect(R64.size).toBe(64);
  });

  for (const [path, art] of Object.entries(arts)) {
    const name = path.split('/').pop();
    it(`${name} is a well-formed picture in Resurrect 64`, () => {
      expect(typeof art.title === 'string' && art.title.trim().length > 0, 'a title').toBe(true);
      expect(Number.isInteger(art.w) && art.w >= 1 && art.w <= 256, 'width 1–256').toBe(true);
      expect(Number.isInteger(art.h) && art.h >= 1 && art.h <= 256, 'height 1–256').toBe(true);
      for (const [ch, c] of Object.entries(art.palette)) {
        expect(ch.length === 1 && ch !== '.', `palette key "${ch}" is one character and not "."`).toBe(true);
        expect(R64.has(c.toLowerCase()), `${c} (key "${ch}") is a Resurrect 64 colour`).toBe(true);
      }
      const frames = art.frames?.length ?? 1;
      for (const f of art.frames ?? []) expect(f.ms >= 10 && f.ms <= 65_000, `frame time ${f.ms} ms`).toBe(true);
      expect(art.layers.length, 'at least one layer').toBeGreaterThan(0);
      const used = new Set<string>();
      for (const l of art.layers) {
        expect(l.cels.length, `layer "${l.name}" has ${l.shared ? 'one shared cel' : 'a cel per frame'}`).toBe(l.shared ? 1 : frames);
        if (l.opacity !== undefined) expect(l.opacity > 0 && l.opacity <= 1, `layer "${l.name}" opacity`).toBe(true);
        l.cels.forEach((cel, i) => {
          if (!cel) return;
          expect(cel.length, `layer "${l.name}" frame ${i + 1}: ${art.h} rows`).toBe(art.h);
          cel.forEach((row, y) => {
            expect(row.length, `layer "${l.name}" frame ${i + 1} row ${y + 1}: ${art.w} characters`).toBe(art.w);
            for (const ch of row) {
              if (ch === '.') continue;
              expect(ch in art.palette, `layer "${l.name}" frame ${i + 1} row ${y + 1}: "${ch}" is in the palette`).toBe(true);
              used.add(ch);
            }
          });
        });
      }
      for (const ch of Object.keys(art.palette)) expect(used.has(ch), `palette key "${ch}" is used`).toBe(true);
      for (const t of art.tags ?? []) {
        expect(t.from >= 0 && t.from <= t.to && t.to < frames, `tag "${t.name}" is within the frames`).toBe(true);
        expect(['forward', 'reverse', 'pingpong', undefined].includes(t.dir), `tag "${t.name}" direction`).toBe(true);
      }
      for (const s of art.slices ?? []) {
        for (const k of s.keys) expect(k.frame >= 0 && k.frame < frames && k.w >= 0 && k.h >= 0, `slice "${s.name}" key on frame ${k.frame}`).toBe(true);
      }
    });
  }
});
