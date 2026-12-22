// Starter characters: the tutorials' characters with all their moves in one document, tagged and ready to play,
// to open from the welcome screen or the Tutorials menu and make your own.
import { ARTS, combineArts, frameCount, type Art } from './art';

export interface Starter {
  id: string;
  label: string;
  /** The pictures in src/learn/art its frames come from, in order: one per animation. */
  parts: string[];
  note: string;
}

export const STARTERS: Starter[] = [
  { id: 'hero', label: 'Hero', parts: ['hero-idle', 'hero-walk', 'hero-attack'], note: 'A sword fighter: idle, walk, and an attack with its hitbox and hurtbox' },
  { id: 'base-body', label: 'Base Body', parts: ['base-body-idle', 'base-body-walk'], note: 'A plain body to dress as your own character: idle and walk' },
  { id: 'slime', label: 'Slime', parts: ['slime-idle'], note: 'A bouncing slime enemy, all squash and stretch' },
];

export const starterById = (id: string) => STARTERS.find((s) => s.id === id);

/** The starter as one picture: its animations one after another, each with its tag. */
export function starterArt(s: Starter): Art {
  return combineArts(s.label, s.parts.map((p) => ARTS[p]));
}

/** "32×32 · 18 frames", for buttons. */
export function starterSize(s: Starter): string {
  const parts = s.parts.map((p) => ARTS[p]);
  const n = parts.reduce((sum, a) => sum + frameCount(a), 0);
  return `${parts[0].w}×${parts[0].h} · ${n} frames`;
}
