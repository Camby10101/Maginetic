// Character creator: the moves a game character needs (idle, walk, attack…) as tagged animations with
// sensible frame counts and speeds, for a new character or added to the open document. No DOM.
import type { TagDir } from '../core/doc';

export type CharacterView = 'side' | 'top4' | 'top8' | 'front';

export const VIEWS: { id: CharacterView; label: string; note: string }[] = [
  { id: 'side', label: 'Side view', note: 'Platformers and side-scrollers. Draw it facing right; games flip it to face left.' },
  { id: 'top4', label: 'Top-down, 4 directions', note: 'RPGs and adventure games: each directional move faces down, left, right and up.' },
  { id: 'top8', label: 'Top-down, 8 directions', note: 'Action games and twin-stick shooters: each directional move faces eight ways.' },
  { id: 'front', label: 'Front-facing', note: 'Fighters seen head-on, card and puzzle games, portraits and NPCs that face the player.' },
];

/** Directions a directional move is drawn in, per view (side view and front-facing draw one). */
export const DIRECTIONS: Record<CharacterView, string[]> = {
  side: [],
  front: [],
  top4: ['down', 'left', 'right', 'up'],
  top8: ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'],
};

export type MoveGroup = 'Basics' | 'Movement' | 'Combat' | 'Reactions' | 'Extras';

export interface MoveDef {
  id: string;
  label: string;
  group: MoveGroup;
  /** Suggested frames, and for top-down views (which usually animate with fewer). */
  frames: number;
  topFrames?: number;
  /** Milliseconds per frame. */
  ms: number;
  /** Plays over and over in the game (walk), or once and stops (attack). */
  loop: boolean;
  dir?: TagDir;
  /** Drawn once per direction in top-down views. */
  directional: boolean;
  /** Views it's ticked for at the start. */
  suggested: CharacterView[];
  /** How the move usually breaks down, as a hint for drawing it. */
  hint: string;
}

const ALL: CharacterView[] = ['side', 'top4', 'top8', 'front'];

export const MOVES: MoveDef[] = [
  { id: 'idle', label: 'Idle', group: 'Basics', frames: 4, ms: 180, loop: true, directional: true, suggested: ALL, hint: 'Standing still but alive: breathing, a blink or a small bob.' },
  { id: 'walk', label: 'Walk', group: 'Basics', frames: 8, topFrames: 4, ms: 100, loop: true, directional: true, suggested: ['side', 'top4', 'top8'], hint: 'Contact, down, passing and up poses for each step.' },
  { id: 'run', label: 'Run', group: 'Movement', frames: 6, topFrames: 4, ms: 80, loop: true, directional: true, suggested: ['side'], hint: 'Longer strides with both feet off the ground in the middle of each.' },
  { id: 'jump', label: 'Jump', group: 'Movement', frames: 3, ms: 90, loop: false, directional: false, suggested: ['side'], hint: 'Crouch, push off, rise. Hold the last frame while going up.' },
  { id: 'fall', label: 'Fall', group: 'Movement', frames: 2, ms: 120, loop: true, directional: false, suggested: ['side'], hint: 'Arms up and a flutter of hair or clothes while dropping.' },
  { id: 'land', label: 'Land', group: 'Movement', frames: 2, ms: 80, loop: false, directional: false, suggested: [], hint: 'A squash on touching down, then back to standing.' },
  { id: 'crouch', label: 'Crouch', group: 'Movement', frames: 2, ms: 90, loop: false, directional: false, suggested: [], hint: 'Bend down, hold the last frame.' },
  { id: 'dash', label: 'Dash', group: 'Movement', frames: 4, ms: 60, loop: false, directional: true, suggested: [], hint: 'A lean forward, a long stretched pose and a skid to a stop.' },
  { id: 'roll', label: 'Dodge roll', group: 'Movement', frames: 6, ms: 60, loop: false, directional: true, suggested: [], hint: 'Tuck, roll through and come up ready.' },
  { id: 'climb', label: 'Climb', group: 'Movement', frames: 4, ms: 120, loop: true, directional: false, suggested: [], hint: 'Seen from behind, reaching up with one hand then the other.' },
  { id: 'swim', label: 'Swim', group: 'Movement', frames: 6, ms: 120, loop: true, directional: true, suggested: [], hint: 'Strokes with the arms, kicks with the legs.' },
  { id: 'attack', label: 'Attack', group: 'Combat', frames: 5, ms: 70, loop: false, directional: true, suggested: ALL, hint: 'Anticipation (wind-up), a fast strike with a smear, then recovery.' },
  { id: 'attack2', label: 'Second attack', group: 'Combat', frames: 5, ms: 70, loop: false, directional: true, suggested: [], hint: 'A follow-up swing for a combo, starting where the first one ends.' },
  { id: 'shoot', label: 'Shoot', group: 'Combat', frames: 3, ms: 70, loop: false, directional: true, suggested: [], hint: 'Aim, a muzzle flash or release, and a recoil.' },
  { id: 'cast', label: 'Cast spell', group: 'Combat', frames: 5, ms: 90, loop: false, directional: true, suggested: [], hint: 'Gather energy, thrust the hands out, glow.' },
  { id: 'block', label: 'Block', group: 'Combat', frames: 2, ms: 80, loop: false, directional: true, suggested: [], hint: 'Raise the shield or arms, hold the last frame.' },
  { id: 'hurt', label: 'Hurt', group: 'Reactions', frames: 2, ms: 100, loop: false, directional: true, suggested: ['side', 'top4', 'top8', 'front'], hint: 'Knocked back with a pained face. A white flash frame reads well in games.' },
  { id: 'death', label: 'Death', group: 'Reactions', frames: 6, ms: 110, loop: false, directional: false, suggested: ['side', 'front'], hint: 'Stagger, fall, and lie still on the last frame.' },
  { id: 'victory', label: 'Victory', group: 'Reactions', frames: 4, ms: 140, loop: true, directional: false, suggested: [], hint: 'A cheer, a fist pump or a weapon held up.' },
  { id: 'talk', label: 'Talk', group: 'Extras', frames: 2, ms: 160, loop: true, directional: false, suggested: [], hint: 'Mouth open and closed; works for dialogue portraits too.' },
  { id: 'interact', label: 'Interact', group: 'Extras', frames: 3, ms: 100, loop: false, directional: true, suggested: [], hint: 'Reach out to open a door, pull a lever or pick something up.' },
  { id: 'sleep', label: 'Sleep', group: 'Extras', frames: 2, ms: 400, loop: true, directional: false, suggested: [], hint: 'Slow breathing with a floating Z.' },
];

/** A move as picked in the creator: a known one, or one the user named. */
export interface MovePick {
  id: string;
  name: string;
  frames: number;
  ms: number;
  loop: boolean;
  directional: boolean;
  dir?: TagDir;
}

/** One animation to make: a tag over `frames` new frames. `repeat` 0 loops, 1 plays once. */
export interface PlannedAnim {
  name: string;
  frames: number;
  ms: number;
  repeat: number;
  dir: TagDir;
  /** The move it belongs to, for grouping its directions. */
  move: string;
  /** The way a directional move faces in a top-down view ("down", "up-left"…): its tag group. Missing for the rest. */
  facing?: string;
}

/** A move's starting settings for a view. */
export function defaultPick(m: MoveDef, view: CharacterView): MovePick {
  const top = view === 'top4' || view === 'top8';
  return { id: m.id, name: m.id === 'attack2' ? 'attack-2' : m.id, frames: top && m.topFrames ? m.topFrames : m.frames, ms: m.ms, loop: m.loop, directional: m.directional, dir: m.dir };
}

/** The moves ticked at the start for a view. */
export function suggestedMoves(view: CharacterView): MovePick[] {
  return MOVES.filter((m) => m.suggested.includes(view)).map((m) => defaultPick(m, view));
}

/** Tag names are kept short and safe for game engines: lower-case words joined by dashes. */
export function animName(s: string): string {
  return (
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'move'
  );
}

const SIDES: Record<'h' | 'v', [string, string][]> = {
  h: [['left', 'right'], ['east', 'west']],
  v: [['up', 'down'], ['top', 'bottom'], ['north', 'south']],
};

/** `s` in the letter case of `like` ("Left" → "Right", "LEFT" → "RIGHT"). */
const inCaseOf = (like: string, s: string) =>
  like === like.toUpperCase() ? s.toUpperCase() : like[0] === like[0].toUpperCase() ? s[0].toUpperCase() + s.slice(1) : s;

/**
 * The name for a mirrored copy of an animation: left and right swap ('h'), or up and down ('v'), as whole words
 * or camelCase parts ("walk-right" → "walk-left", "JumpUp" → "JumpDown"); otherwise "-mirrored" goes on the end.
 * Made unique against `taken`.
 */
export function mirroredName(name: string, axis: 'h' | 'v', taken: string[] = []): string {
  const pairs = SIDES[axis];
  const re = new RegExp(`(${pairs.flat().join('|')})`, 'gi');
  let swapped = false;
  let out = name.replace(re, (m: string, _w: string, at: number) => {
    const before = name[at - 1];
    const after = name[at + m.length];
    // a word of its own, or a camelCase part: not the middle of "pickup" or "upper"
    const starts = at === 0 || !/[a-z]/i.test(before) || (/[A-Z]/.test(m[0]) && /[a-z]/.test(before));
    const ends = after === undefined || !/[a-z]/.test(after);
    if (!starts || !ends) return m;
    const lower = m.toLowerCase();
    const pair = pairs.find((p) => p.includes(lower))!;
    swapped = true;
    return inCaseOf(m, pair[0] === lower ? pair[1] : pair[0]);
  });
  if (!swapped) out = `${name}-${axis === 'h' ? 'mirrored' : 'flipped'}`;
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(out.toLowerCase())) return out;
  for (let n = 2; ; n++) if (!used.has(`${out}-${n}`.toLowerCase())) return `${out}-${n}`;
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));

/**
 * The animations for the picked moves: one per move, or one per direction for directional moves in
 * top-down views. Names are made unique (a second "attack" becomes "attack-2"), as are names already
 * in the document (`taken`).
 */
export function planAnimations(view: CharacterView, picks: MovePick[], taken: string[] = []): PlannedAnim[] {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  const unique = (n: string) => {
    let out = n;
    for (let k = 2; used.has(out); k++) out = `${n}-${k}`;
    used.add(out);
    return out;
  };
  const out: PlannedAnim[] = [];
  for (const p of picks) {
    const base = animName(p.name);
    const frames = clampInt(p.frames, 1, 64);
    const ms = clampInt(p.ms, 10, 2000);
    const dirs = p.directional ? DIRECTIONS[view] : [];
    const names = dirs.length ? dirs.map((d) => `${base}-${d}`) : [base];
    names.forEach((n, k) => {
      const a: PlannedAnim = { name: unique(n), frames, ms, repeat: p.loop ? 0 : 1, dir: p.dir ?? 'forward', move: p.id };
      // each direction's moves go in a tag group named after it
      if (dirs.length) a.facing = dirs[k];
      out.push(a);
    });
  }
  return out;
}

/**
 * Drawing over the base body (side view): which of its frames goes under each new frame, in order. Idle and walk use
 * its own idle and walk cycles, a run is the walk retimed to the run's frames, and every other move starts from the
 * first standing pose, to be posed by hand.
 */
export function baseBodyFrames(anims: PlannedAnim[], idleFrames: number, walkFrames: number): { cycle: 'idle' | 'walk'; frame: number }[] {
  const out: { cycle: 'idle' | 'walk'; frame: number }[] = [];
  for (const a of anims) {
    const cycle = a.move === 'walk' || a.move === 'run' ? 'walk' : 'idle';
    const n = Math.max(1, cycle === 'walk' ? walkFrames : idleFrames);
    const own = cycle === 'walk' || a.move === 'idle';
    for (let i = 0; i < a.frames; i++) out.push({ cycle, frame: own ? Math.floor((i * n) / a.frames) % n : 0 });
  }
  return out;
}

/** Totals for the summary line. */
export function planTotals(anims: PlannedAnim[]): { animations: number; frames: number; ms: number } {
  return {
    animations: anims.length,
    frames: anims.reduce((s, a) => s + a.frames, 0),
    ms: anims.reduce((s, a) => s + a.frames * a.ms, 0),
  };
}

/** Frames a document may hold: the creator refuses plans past this. */
export const MAX_FRAMES = 1000;

/** Quick sets of moves for common kinds of game. */
export const MOVE_SETS: { id: string; label: string; moves: string[] }[] = [
  { id: 'platformer', label: 'Platformer', moves: ['idle', 'run', 'jump', 'fall', 'land', 'attack', 'hurt', 'death'] },
  { id: 'rpg', label: 'RPG', moves: ['idle', 'walk', 'attack', 'cast', 'hurt', 'death', 'victory'] },
  { id: 'action', label: 'Action', moves: ['idle', 'run', 'dash', 'roll', 'attack', 'attack2', 'hurt', 'death'] },
  { id: 'shooter', label: 'Shooter', moves: ['idle', 'run', 'shoot', 'hurt', 'death'] },
  { id: 'npc', label: 'NPC', moves: ['idle', 'walk', 'talk', 'interact'] },
];
