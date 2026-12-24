// Slices: named boxes on the sprite that a game reads back, such as hitboxes, hurtboxes, a pivot or the
// stretchable middle of a 9-slice panel. Like Aseprite's, a slice has keys: a key on a frame sets the box
// from that frame on, until the next key, so an attack hitbox can appear on one frame and go on the next.
// Pure: no DOM.
import { apply, boundsOfPoints, type Mat, type Point, type Rect } from './geom';
import { cleanUserData, userColorJSON, type UserData } from './userdata';

export interface SliceKey {
  /** The key applies from this frame until the next key. */
  frame: number;
  x: number;
  y: number;
  /** 0 × 0: the slice is hidden from this frame. */
  w: number;
  h: number;
  /** The 9-slice middle, relative to the box. */
  center?: Rect;
  /** The pivot: a point on the pixel grid, relative to the box (0 … w, 0 … h), as engines read it. */
  pivot?: Point;
}

export interface Slice {
  id: string;
  name: string;
  color: string;
  /** Sorted by frame, one per frame at most. */
  keys: SliceKey[];
  /** User Data (the slice dialog): a note and a color for scripts and game engines. Never changed in place. */
  data?: UserData;
}

export type SliceKind = 'box' | 'hitbox' | 'hurtbox' | 'pivot' | 'nine';

/** Starting names and colours for the kinds of slice games use most. */
export const SLICE_KINDS: Record<SliceKind, { name: string; color: string; label: string }> = {
  hitbox: { name: 'hitbox', color: '#e0565b', label: 'Hitbox (deals damage)' },
  hurtbox: { name: 'hurtbox', color: '#5fcf80', label: 'Hurtbox (takes damage)' },
  pivot: { name: 'pivot', color: '#f7e26b', label: 'Pivot or origin point' },
  nine: { name: 'panel', color: '#4fa3e0', label: '9-slice (stretchable panel)' },
  box: { name: 'slice', color: '#9a6bd8', label: 'Plain box' },
};

/** The box a slice has on a frame, or null when it has none there. */
export function sliceAt(s: Slice, frame: number): SliceKey | null {
  let found: SliceKey | null = null;
  for (const k of s.keys) {
    if (k.frame > frame) break;
    found = k;
  }
  return found && found.w > 0 && found.h > 0 ? found : null;
}

function sorted(keys: SliceKey[]): SliceKey[] {
  const byFrame = new Map<number, SliceKey>();
  for (const k of keys) byFrame.set(k.frame, k);
  const out = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  // a key that changes nothing is dropped
  return out.filter((k, i) => i === 0 || !sameBox(k, out[i - 1]));
}

function sameBox(a: SliceKey, b: SliceKey): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.w === b.w &&
    a.h === b.h &&
    JSON.stringify(a.center ?? null) === JSON.stringify(b.center ?? null) &&
    JSON.stringify(a.pivot ?? null) === JSON.stringify(b.pivot ?? null)
  );
}

export type KeyScope = 'all' | 'from' | 'only';

/**
 * Sets a slice's box on a frame. 'all': the same box on every frame; 'from': from this frame until the
 * next key; 'only': this frame alone (the frame after keeps what it had).
 */
export function setSliceKey(s: Slice, frame: number, box: Omit<SliceKey, 'frame'>, scope: KeyScope, frameCount: number): Slice {
  const key: SliceKey = { ...box, frame: scope === 'all' ? 0 : frame };
  if (scope === 'all') return { ...s, keys: [key] };
  const keys = s.keys.filter((k) => k.frame !== frame);
  if (scope === 'only' && frame + 1 < frameCount && !s.keys.some((k) => k.frame === frame + 1)) {
    const before = sliceAtRaw(s, frame + 1);
    keys.push(before ? { ...before, frame: frame + 1 } : { frame: frame + 1, x: 0, y: 0, w: 0, h: 0 });
  }
  keys.push(key);
  return { ...s, keys: sorted(keys) };
}

/** The key in effect on a frame, hidden ones included. */
function sliceAtRaw(s: Slice, frame: number): SliceKey | null {
  let found: SliceKey | null = null;
  for (const k of s.keys) {
    if (k.frame > frame) break;
    found = k;
  }
  return found;
}

/** Hides a slice from a frame on ('from') or on that frame alone ('only'). */
export function hideSliceOn(s: Slice, frame: number, scope: Exclude<KeyScope, 'all'>, frameCount: number): Slice {
  return setSliceKey(s, frame, { x: 0, y: 0, w: 0, h: 0 }, scope, frameCount);
}

/** Slices after a frame is inserted right after index `after` (-1: at the start). The new frame shows what the frame before it showed. */
export function slicesAfterInsert(slices: Slice[], after: number): Slice[] {
  return slices.map((s) => ({ ...s, keys: s.keys.map((k) => (k.frame > after ? { ...k, frame: k.frame + 1 } : { ...k })) }));
}

/** Slices after frame `i` is deleted from `frameCount` frames (the count before; leave it out when unknown). */
export function slicesAfterDelete(slices: Slice[], i: number, frameCount = Infinity): Slice[] {
  const left = frameCount - 1;
  return slices.map((s) => {
    const keys: SliceKey[] = [];
    for (const k of s.keys) {
      if (k.frame < i) keys.push({ ...k });
      else if (k.frame === i) {
        // its box carries on to the next frame unless that frame had its own key (or there is no next frame)
        if (i < left && !s.keys.some((o) => o.frame === i + 1)) keys.push({ ...k });
      } else keys.push({ ...k, frame: k.frame - 1 });
    }
    // no key may sit past the last frame; a slice keeps at least one key
    const kept = sorted(keys.filter((k) => k.frame < left));
    return { ...s, keys: kept.length ? kept : [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }] };
  });
}

/**
 * Slices after the frames are rearranged: new frame i shows what old frame order[i] showed (-1: a new
 * frame, which shows what the frame before it shows). Handles moving, reversing, inserting and deleting.
 */
export function remapSlices(slices: Slice[], order: number[]): Slice[] {
  return slices.map((s) => {
    const keys: SliceKey[] = [];
    let prev: SliceKey | null = null;
    order.forEach((old, i) => {
      const k = old >= 0 ? sliceAtRaw(s, old) : prev;
      const box: SliceKey = k ? { ...k, frame: i } : { frame: i, x: 0, y: 0, w: 0, h: 0 };
      keys.push(box);
      prev = box;
    });
    const clean = sorted(keys);
    // leading hidden keys say nothing a missing key does not
    while (clean.length > 1 && !(clean[0].w && clean[0].h)) clean.shift();
    if (clean.length && clean[0].frame > 0 && !(clean[0].w && clean[0].h)) clean.shift();
    return { ...s, keys: clean.length ? clean : [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }] };
  });
}

/** Moves every slice box, for a canvas that was cropped or grown. */
export function offsetSlices(slices: Slice[], dx: number, dy: number): Slice[] {
  return slices.map((s) => ({ ...s, keys: s.keys.map((k) => (k.w && k.h ? { ...k, x: k.x + dx, y: k.y + dy } : { ...k })) }));
}

/** Scales every slice box, for a sprite that was resized. */
export function scaleSlices(slices: Slice[], sx: number, sy: number): Slice[] {
  const r = (v: number, f: number) => Math.round(v * f);
  return slices.map((s) => ({
    ...s,
    keys: s.keys.map((k) => ({
      ...k,
      x: r(k.x, sx),
      y: r(k.y, sy),
      w: k.w ? Math.max(1, r(k.w, sx)) : 0,
      h: k.h ? Math.max(1, r(k.h, sy)) : 0,
      center: k.center && { x: r(k.center.x, sx), y: r(k.center.y, sy), w: Math.max(1, r(k.center.w, sx)), h: Math.max(1, r(k.center.h, sy)) },
      pivot: k.pivot && { x: r(k.pivot.x, sx), y: r(k.pivot.y, sy) },
    })),
  }));
}

/**
 * Slices through a whole-image transform (scale, rotate, flip, crop): each box becomes the whole-pixel box
 * around its corners through m, and its 9-slice middle and pivot follow.
 */
export function transformSlices(slices: Slice[], m: Mat): Slice[] {
  const through = (r: Rect): Rect => {
    const b = boundsOfPoints([apply(m, { x: r.x, y: r.y }), apply(m, { x: r.x + r.w, y: r.y }), apply(m, { x: r.x, y: r.y + r.h }), apply(m, { x: r.x + r.w, y: r.y + r.h })]);
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    return { x, y, w: Math.max(1, Math.round(b.x + b.w) - x), h: Math.max(1, Math.round(b.y + b.h) - y) };
  };
  return slices.map((s) => ({
    ...s,
    keys: s.keys.map((k) => {
      if (!k.w || !k.h) return { ...k };
      const box = through(k);
      const out: SliceKey = { frame: k.frame, ...box };
      if (k.center) {
        const c = through({ x: k.x + k.center.x, y: k.y + k.center.y, w: k.center.w, h: k.center.h });
        out.center = { x: c.x - box.x, y: c.y - box.y, w: c.w, h: c.h };
      }
      if (k.pivot) {
        const p = apply(m, { x: k.x + k.pivot.x, y: k.y + k.pivot.y });
        out.pivot = { x: Math.round(p.x) - box.x, y: Math.round(p.y) - box.y };
      }
      return out;
    }),
  }));
}

/** Which frames a slice shows on, for people: "all frames", "frame 3", "frames 3–4, 7" or "no frames" (counted from 1). */
export function shownFramesText(s: Slice, frameCount: number): string {
  const runs: [number, number][] = [];
  for (let i = 0; i < frameCount; i++) {
    if (!sliceAt(s, i)) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  if (!runs.length) return 'no frames';
  if (runs.length === 1 && runs[0][0] === 0 && runs[0][1] === frameCount - 1) return frameCount > 1 ? 'all frames' : 'shown';
  const one = runs.length === 1 && runs[0][0] === runs[0][1];
  return `${one ? 'frame' : 'frames'} ${runs.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}–${b + 1}`)).join(', ')}`;
}

/** The box a new slice of this kind starts with, from a box on the sprite: a pivot at the feet, a 9-slice's middle. */
export function newSliceKey(kind: SliceKind, box: Rect): Omit<SliceKey, 'frame'> {
  const key: Omit<SliceKey, 'frame'> = { x: box.x, y: box.y, w: Math.max(1, box.w), h: Math.max(1, box.h) };
  if (kind === 'pivot') key.pivot = { x: Math.floor(key.w / 2), y: key.h };
  if (kind === 'nine') key.center = defaultCenter(key.w, key.h);
  return key;
}

/** A key mirrored across a canvas w × h ('h': left to right), on frame `frame`. */
function mirrorKey(k: SliceKey, frame: number, axis: 'h' | 'v', w: number, h: number): SliceKey {
  if (!k.w || !k.h) return { frame, x: 0, y: 0, w: 0, h: 0 };
  const out: SliceKey = { frame, x: k.x, y: k.y, w: k.w, h: k.h };
  if (axis === 'h') out.x = w - (k.x + k.w);
  else out.y = h - (k.y + k.h);
  if (k.center) {
    const c = { ...k.center };
    if (axis === 'h') c.x = k.w - (c.x + c.w);
    else c.y = k.h - (c.y + c.h);
    out.center = c;
  }
  if (k.pivot) out.pivot = axis === 'h' ? { x: k.w - k.pivot.x, y: k.pivot.y } : { x: k.pivot.x, y: k.h - k.pivot.y };
  return out;
}

/**
 * Slices for frames from..to copied to frame `at` on, mirrored across a canvas w × h: a hitbox in front of a
 * character facing right is in front of it facing left on the copies.
 */
export function mirrorSliceFrames(slices: Slice[], from: number, to: number, at: number, axis: 'h' | 'v', w: number, h: number): Slice[] {
  return slices.map((s) => {
    const keys = s.keys.filter((k) => k.frame < at).map((k) => ({ ...k }));
    for (let i = from; i <= to; i++) {
      const k = sliceAtRaw(s, i);
      keys.push(k ? mirrorKey(k, at + i - from, axis, w, h) : { frame: at + i - from, x: 0, y: 0, w: 0, h: 0 });
    }
    return { ...s, keys: sorted(keys) };
  });
}

/** A name not used yet: "hitbox", then "hitbox 2"… */
export function uniqueSliceName(slices: Slice[], base: string): string {
  const taken = new Set(slices.map((s) => s.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** A copy of a slice, its boxes on the same frames, under a new name: "hitbox copy", then "hitbox copy 2"… */
export function duplicateSlice(s: Slice, slices: Slice[], id: string): Slice {
  return {
    ...s,
    id,
    name: uniqueSliceName(slices, `${s.name} copy`),
    keys: s.keys.map((k) => ({ ...k, center: k.center && { ...k.center }, pivot: k.pivot && { ...k.pivot } })),
  };
}

/** A 9-slice middle made to fit in a w × h box. */
export function fitCenter(c: Rect, w: number, h: number): Rect {
  const x = Math.max(0, Math.min(w - 1, c.x));
  const y = Math.max(0, Math.min(h - 1, c.y));
  return { x, y, w: Math.max(1, Math.min(w - x, c.w)), h: Math.max(1, Math.min(h - y, c.h)) };
}

/**
 * Puts a copied box (its place and size) on a frame of a slice, as setSliceKey's scope says. The slice keeps its
 * own 9-slice middle and pivot, which are the same on every frame; the middle is fitted to the new box.
 */
export function pasteBoxInto(s: Slice, frame: number, box: Rect, scope: KeyScope, frameCount: number): Slice {
  const own = s.keys.find((k) => k.w && k.h);
  const key: Omit<SliceKey, 'frame'> = { x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)) };
  if (own?.center) key.center = fitCenter(own.center, key.w, key.h);
  if (own?.pivot) key.pivot = { ...own.pivot };
  return setSliceKey(s, frame, key, scope, frameCount);
}

/** The 9-slice middle a new panel starts with: a quarter in from each side. */
export function defaultCenter(w: number, h: number): Rect {
  const bx = Math.max(1, Math.floor(w / 4));
  const by = Math.max(1, Math.floor(h / 4));
  return { x: bx, y: by, w: Math.max(1, w - bx * 2), h: Math.max(1, h - by * 2) };
}

/** Slices as Aseprite writes them in a sprite sheet's JSON (meta.slices), which engines and importers read. */
export function slicesJSON(slices: Slice[]): unknown[] {
  return slices.map((s) => ({
    name: s.name,
    // User Data, as Aseprite writes it: its color stands for the slice's, and its text goes in "data"
    color: s.data?.color ? userColorJSON(s.data.color) : `${s.color.slice(0, 7).toLowerCase()}ff`,
    ...(s.data?.text ? { data: s.data.text } : {}),
    keys: s.keys.map((k) => {
      const out: Record<string, unknown> = { frame: k.frame, bounds: { x: k.x, y: k.y, w: k.w, h: k.h } };
      if (k.center) out.center = { ...k.center };
      if (k.pivot) out.pivot = { ...k.pivot };
      return out;
    }),
  }));
}

/** Checks and cleans slices read from a file. */
export function validSlices(v: unknown): Slice[] {
  if (!Array.isArray(v)) return [];
  const num = (n: unknown, min = -1e6) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(1e6, Math.round(n))) : 0);
  const out: Slice[] = [];
  for (const s of v) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    if (!Array.isArray(o.keys)) continue;
    const keys: SliceKey[] = [];
    for (const k of o.keys) {
      if (!k || typeof k !== 'object') continue;
      const q = k as Record<string, unknown>;
      const key: SliceKey = { frame: num(q.frame, 0), x: num(q.x), y: num(q.y), w: num(q.w, 0), h: num(q.h, 0) };
      const c = q.center as Record<string, unknown> | undefined;
      if (c && typeof c === 'object') key.center = { x: num(c.x), y: num(c.y), w: num(c.w, 1), h: num(c.h, 1) };
      const p = q.pivot as Record<string, unknown> | undefined;
      if (p && typeof p === 'object') key.pivot = { x: num(p.x), y: num(p.y) };
      keys.push(key);
    }
    if (!keys.length) continue;
    const sl: Slice = {
      id: typeof o.id === 'string' && o.id ? o.id : `s${Math.random().toString(36).slice(2, 9)}`,
      name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 100) : 'slice',
      color: typeof o.color === 'string' && /^#[0-9a-f]{6}/i.test(o.color) ? o.color.slice(0, 7) : SLICE_KINDS.box.color,
      keys: sorted(keys),
    };
    const data = cleanUserData(o.data);
    if (data) sl.data = data;
    out.push(sl);
  }
  return out;
}
