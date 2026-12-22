// Checks the starter characters (src/learn/starters.ts) and combineArts, which joins a character's animations.
import { describe, expect, it } from 'vitest';
import { ARTS, combineArts, type Art } from '../../src/learn/art';
import { STARTERS, starterArt, starterSize } from '../../src/learn/starters';
import { PRESET_PALETTES } from '../../src/core/palette';

const R64 = new Set(PRESET_PALETTES.find((p) => p.id === 'resurrect64')!.colors.map((c) => c.toLowerCase()));

const tiny = (o: Partial<Art> & Pick<Art, 'layers'>): Art => ({ title: 't', w: 2, h: 1, palette: { a: '#ff0000', b: '#0000ff' }, ...o });

describe('combineArts', () => {
  it('puts the parts’ frames one after another and moves their tags along', () => {
    const idle = tiny({ frames: [{ ms: 200 }, { ms: 150 }], layers: [{ name: 'Body', cels: [['ab'], ['ba']] }], tags: [{ name: 'idle', from: 0, to: 1 }] });
    const hit = tiny({ frames: [{ ms: 80 }, { ms: 60 }, { ms: 90 }], layers: [{ name: 'Body', cels: [['aa'], ['bb'], ['a.']] }], tags: [{ name: 'hit', from: 0, to: 2, repeat: 1 }] });
    const c = combineArts('Both', [idle, hit]);
    expect(c.title).toBe('Both');
    expect(c.frames!.map((f) => f.ms)).toEqual([200, 150, 80, 60, 90]);
    expect(c.tags).toEqual([
      { name: 'idle', from: 0, to: 1 },
      { name: 'hit', from: 2, to: 4, repeat: 1 },
    ]);
    expect(c.layers[0].cels).toEqual([['ab'], ['ba'], ['aa'], ['bb'], ['a.']]);
  });

  it('gives a letter that means another colour in a later part a spare letter', () => {
    const one = tiny({ layers: [{ name: 'L', cels: [['ab']] }] });
    // here "a" is green and "b" is the same red as one's "a"
    const two = tiny({ palette: { a: '#00ff00', b: '#ff0000' }, layers: [{ name: 'L', cels: [['ab']] }] });
    const c = combineArts('c', [one, two]);
    const colourAt = (frame: number, x: number) => c.palette[c.layers[0].cels[frame]![0][x]];
    expect([colourAt(0, 0), colourAt(0, 1)]).toEqual(['#ff0000', '#0000ff']);
    expect([colourAt(1, 0), colourAt(1, 1)]).toEqual(['#00ff00', '#ff0000']);
    expect(new Set(Object.values(c.palette)).size).toBe(Object.keys(c.palette).length);
  });

  it('keeps every layer in order, empty on the frames of parts without it', () => {
    const walk = tiny({ layers: [{ name: 'Shadow', cels: [['bb']] }, { name: 'Body', cels: [['a.']] }] });
    const attack = tiny({ layers: [{ name: 'Shadow', cels: [['bb']] }, { name: 'Body', cels: [['.a']] }, { name: 'Smear', cels: [['b.']] }] });
    const c = combineArts('c', [walk, attack]);
    expect(c.layers.map((l) => l.name)).toEqual(['Shadow', 'Body', 'Smear']);
    expect(c.layers[2].cels).toEqual([null, ['b.']]);
    const back = tiny({ layers: [{ name: 'Cape', cels: [['b.']] }, { name: 'Body', cels: [['a.']] }] });
    expect(combineArts('c', [walk, back]).layers.map((l) => l.name)).toEqual(['Shadow', 'Cape', 'Body']);
  });

  it('keeps a layer shared when it is the same on every part', () => {
    const one = tiny({ frames: [{ ms: 100 }, { ms: 100 }], layers: [{ name: 'Shadow', shared: true, cels: [['bb']] }, { name: 'Body', cels: [['a.'], ['.a']] }] });
    const two = tiny({ frames: [{ ms: 100 }], layers: [{ name: 'Shadow', shared: true, cels: [['bb']] }, { name: 'Body', cels: [['aa']] }] });
    const c = combineArts('c', [one, two]);
    expect(c.layers[0]).toMatchObject({ name: 'Shadow', shared: true, cels: [['bb']] });
    const moved = tiny({ frames: [{ ms: 100 }], layers: [{ name: 'Shadow', shared: true, cels: [['b.']] }, { name: 'Body', cels: [['aa']] }] });
    const d = combineArts('d', [one, moved]);
    expect(d.layers[0].shared).toBeFalsy();
    expect(d.layers[0].cels).toEqual([['bb'], ['bb'], ['b.']]);
  });

  it('moves slices along and hides them on the frames of parts without them', () => {
    const idle = tiny({ frames: [{ ms: 100 }, { ms: 100 }], layers: [{ name: 'Body', cels: [['a.'], ['.a']] }], slices: [{ name: 'hurtbox', color: '#00ff00', keys: [{ frame: 0, x: 0, y: 0, w: 2, h: 1 }] }] });
    const attack = tiny({ frames: [{ ms: 100 }, { ms: 100 }], layers: [{ name: 'Body', cels: [['aa'], ['aa']] }], slices: [{ name: 'hitbox', color: '#ff0000', keys: [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }, { frame: 1, x: 1, y: 0, w: 1, h: 1 }] }] });
    const c = combineArts('c', [idle, attack]);
    const keys = (name: string) => c.slices!.find((s) => s.name === name)!.keys;
    expect(keys('hurtbox')).toEqual([
      { frame: 0, x: 0, y: 0, w: 2, h: 1 },
      { frame: 2, x: 0, y: 0, w: 0, h: 0 },
    ]);
    expect(keys('hitbox')).toEqual([
      { frame: 2, x: 0, y: 0, w: 0, h: 0 },
      { frame: 3, x: 1, y: 0, w: 1, h: 1 },
    ]);
  });

  it('refuses parts of different sizes', () => {
    expect(() => combineArts('c', [tiny({ layers: [] }), tiny({ w: 3, layers: [] })])).toThrow(/same size/);
  });
});

describe('starter characters', () => {
  it('are made of pictures that exist, all the same size', () => {
    expect(STARTERS.length).toBeGreaterThan(0);
    expect(new Set(STARTERS.map((s) => s.id)).size).toBe(STARTERS.length);
    for (const s of STARTERS) {
      for (const p of s.parts) expect(ARTS[p], `${s.id}: picture "${p}"`).toBeTruthy();
      const sizes = new Set(s.parts.map((p) => `${ARTS[p].w}×${ARTS[p].h}`));
      expect(sizes.size, `${s.id}: one size`).toBe(1);
    }
  });

  for (const s of STARTERS) {
    it(`${s.label}: one tagged animation per part, every pixel a Resurrect 64 colour`, () => {
      const a = starterArt(s);
      const n = s.parts.reduce((sum, p) => sum + (ARTS[p].frames?.length ?? 1), 0);
      expect(a.frames).toHaveLength(n);
      expect(starterSize(s)).toBe(`${a.w}×${a.h} · ${n} frames`);
      expect(a.tags!.map((t) => t.name)).toEqual(s.parts.flatMap((p) => (ARTS[p].tags ?? []).map((t) => t.name)));
      // tags cover the frames end to end
      let next = 0;
      for (const t of a.tags!) {
        expect(t.from).toBe(next);
        next = t.to + 1;
      }
      expect(next).toBe(n);
      for (const hex of Object.values(a.palette)) expect(R64.has(hex.toLowerCase()), hex).toBe(true);
      for (const l of a.layers) {
        expect(l.cels.length).toBe(l.shared ? 1 : n);
        for (const rows of l.cels) for (const r of rows ?? []) for (const ch of r) expect(ch === '.' || ch in a.palette, `${l.name}: "${ch}"`).toBe(true);
      }
    });
  }

  it('the hero keeps its attack’s hitbox on the strike frames only', () => {
    const a = starterArt(STARTERS.find((s) => s.id === 'hero')!);
    const at = a.tags!.find((t) => t.name === 'attack')!;
    expect(at.repeat).toBe(1);
    const hitbox = a.slices!.find((s) => s.name === 'hitbox')!;
    const shown = (f: number) => {
      const k = [...hitbox.keys].reverse().find((x) => x.frame <= f);
      return !!k && k.w > 0 && k.h > 0;
    };
    const frames = Array.from({ length: a.frames!.length }, (_, f) => f).filter(shown);
    const own = ARTS['hero-attack'].slices!.find((s) => s.name === 'hitbox')!;
    const ownShown = Array.from({ length: ARTS['hero-attack'].frames!.length }, (_, f) => f).filter((f) => {
      const k = [...own.keys].reverse().find((x) => x.frame <= f);
      return !!k && k.w > 0 && k.h > 0;
    });
    expect(frames).toEqual(ownShown.map((f) => f + at.from));
  });

  it('the hero has a hurtbox on its body on every frame of every move', () => {
    const a = starterArt(STARTERS.find((s) => s.id === 'hero')!);
    const hurtbox = a.slices!.find((s) => s.name === 'hurtbox')!;
    const body = a.layers.find((l) => l.name === 'Hero')!;
    for (let f = 0; f < a.frames!.length; f++) {
      const k = [...hurtbox.keys].reverse().find((x) => x.frame <= f)!;
      expect(k && k.w > 0 && k.h > 0, `frame ${f}`).toBe(true);
      const rows = body.cels[f]!;
      const top = rows.findIndex((r) => /[^.]/.test(r));
      const bottom = rows.length - 1 - [...rows].reverse().findIndex((r) => /[^.]/.test(r));
      expect(k.y, `frame ${f}`).toBeGreaterThan(top);
      expect(k.y + k.h - 1, `frame ${f}`).toBe(bottom);
    }
  });
});
