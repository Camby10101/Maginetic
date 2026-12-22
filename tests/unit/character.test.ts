import { describe, expect, it } from 'vitest';
import { animName, baseBodyFrames, defaultPick, DIRECTIONS, mirroredName, MOVE_SETS, MOVES, planAnimations, planTotals, suggestedMoves, type MovePick } from '../../src/app/character';

const move = (id: string) => MOVES.find((m) => m.id === id)!;

describe('character creator', () => {
  it('has a unique id for every move, and every quick set names real moves', () => {
    expect(new Set(MOVES.map((m) => m.id)).size).toBe(MOVES.length);
    for (const s of MOVE_SETS) for (const id of s.moves) expect(MOVES.some((m) => m.id === id)).toBe(true);
  });

  it('suggests the usual moves for each view', () => {
    expect(suggestedMoves('side').map((m) => m.id)).toEqual(['idle', 'walk', 'run', 'jump', 'fall', 'attack', 'hurt', 'death']);
    expect(suggestedMoves('top4').map((m) => m.id)).toEqual(['idle', 'walk', 'attack', 'hurt']);
    expect(suggestedMoves('front').map((m) => m.id)).toContain('idle');
  });

  it('uses fewer frames for top-down walks', () => {
    expect(defaultPick(move('walk'), 'side').frames).toBe(8);
    expect(defaultPick(move('walk'), 'top4').frames).toBe(4);
    expect(defaultPick(move('jump'), 'top8').frames).toBe(3);
  });

  it('makes one animation per move in side view', () => {
    const anims = planAnimations('side', [defaultPick(move('idle'), 'side'), defaultPick(move('attack'), 'side')]);
    expect(anims.map((a) => a.name)).toEqual(['idle', 'attack']);
    // idle loops, attack plays once
    expect(anims.map((a) => a.repeat)).toEqual([0, 1]);
  });

  it('makes one animation per direction for directional moves in top-down views', () => {
    const picks = [defaultPick(move('walk'), 'top4'), defaultPick(move('death'), 'top4')];
    const anims = planAnimations('top4', picks);
    expect(anims.map((a) => a.name)).toEqual(['walk-down', 'walk-left', 'walk-right', 'walk-up', 'death']);
    expect(planAnimations('top8', [defaultPick(move('idle'), 'top8')]).length).toBe(8);
    expect(DIRECTIONS.top8).toContain('up-left');
  });

  it('keeps names unique, also against tags already in the document', () => {
    const p: MovePick = { id: 'custom', name: 'Attack', frames: 3, ms: 80, loop: false, directional: false };
    const anims = planAnimations('side', [p, p], ['attack']);
    expect(anims.map((a) => a.name)).toEqual(['attack-2', 'attack-3']);
  });

  it('turns names into engine-friendly ones', () => {
    expect(animName('  Big Swing! ')).toBe('big-swing');
    expect(animName('Dodge roll')).toBe('dodge-roll');
    expect(animName('???')).toBe('move');
  });

  it('keeps frame counts and speeds in range', () => {
    const p: MovePick = { id: 'x', name: 'x', frames: 900, ms: 1, loop: true, directional: false };
    const [a] = planAnimations('side', [p]);
    expect(a.frames).toBe(64);
    expect(a.ms).toBe(10);
    const [b] = planAnimations('side', [{ ...p, frames: 0, ms: Number.NaN }]);
    expect(b.frames).toBe(1);
    expect(b.ms).toBe(10);
  });

  it('adds up the totals', () => {
    const anims = planAnimations('top4', [defaultPick(move('walk'), 'top4')]);
    expect(planTotals(anims)).toEqual({ animations: 4, frames: 16, ms: 16 * 100 });
  });
});

describe('mirrored animation names', () => {
  it('swaps left and right, keeping the letter case', () => {
    expect(mirroredName('walk-right', 'h')).toBe('walk-left');
    expect(mirroredName('Attack_Left', 'h')).toBe('Attack_Right');
    expect(mirroredName('RunRIGHT', 'h')).toBe('RunLEFT');
    expect(mirroredName('walk-down-left', 'h')).toBe('walk-down-right');
    expect(mirroredName('face east', 'h')).toBe('face west');
  });

  it('swaps up and down when flipping top to bottom', () => {
    expect(mirroredName('JumpUp', 'v')).toBe('JumpDown');
    expect(mirroredName('walk-up-left', 'v')).toBe('walk-down-left');
  });

  it('leaves words that only contain a side alone, and adds a suffix instead', () => {
    expect(mirroredName('bright-flash', 'h')).toBe('bright-flash-mirrored');
    expect(mirroredName('pickup', 'v')).toBe('pickup-flipped');
    expect(mirroredName('upper-cut', 'v')).toBe('upper-cut-flipped');
  });

  it('makes the name unique', () => {
    expect(mirroredName('walk-right', 'h', ['walk-right', 'Walk-Left'])).toBe('walk-left-2');
    expect(mirroredName('idle', 'h', ['idle-mirrored', 'idle-mirrored-2'])).toBe('idle-mirrored-3');
  });
});

describe('drawing over the base body', () => {
  const anim = (move: string, frames: number) => ({ name: move, frames, ms: 100, repeat: 0, dir: 'forward' as const, move });

  it('uses its idle and walk for those moves, frame for frame', () => {
    const out = baseBodyFrames([anim('idle', 4), anim('walk', 8)], 4, 8);
    expect(out).toHaveLength(12);
    expect(out.slice(0, 4)).toEqual([0, 1, 2, 3].map((frame) => ({ cycle: 'idle', frame })));
    expect(out.slice(4)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((frame) => ({ cycle: 'walk', frame })));
  });

  it('retimes the walk for a run and stretches a cycle over more frames', () => {
    expect(baseBodyFrames([anim('run', 6)], 4, 8).map((f) => f.frame)).toEqual([0, 1, 2, 4, 5, 6]);
    expect(baseBodyFrames([anim('idle', 6)], 4, 8).map((f) => f.frame)).toEqual([0, 0, 1, 2, 2, 3]);
  });

  it('starts every other move from the first standing pose', () => {
    const out = baseBodyFrames([anim('attack', 5), anim('jump', 3), anim('my-move', 2)], 4, 8);
    expect(out).toHaveLength(10);
    expect(out.every((f) => f.cycle === 'idle' && f.frame === 0)).toBe(true);
  });
});
