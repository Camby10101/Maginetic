// The colour ramps of the palette shown in the Swatches panel. They are found in the palette automatically
// (detectRamps) until the user arranges them by hand, by dragging swatches between rows or saving a ramp from the
// Color Ramp dialog; then that arrangement is kept in settings.ramps under the palette's id ('custom' for My
// Swatches). Documents don't carry ramps: a file's palette gets its ramps found again when it is used.
import { parseHex, toHex, type RGB } from '../core/color';
import { detectRamps, RampLookup, rampName, toOklab, type Ramp } from '../core/ramp';
import { currentPaletteKey, currentSwatches, saveSettings, settings } from './settings';

const norm = (c: string) => {
  const rgb = parseHex(c);
  return rgb ? toHex(rgb) : null;
};

/** The ramps stored for a palette, repaired if the settings were damaged; undefined when none are stored. */
function stored(key: string): Ramp[] | undefined {
  const all = settings.ramps;
  if (!all || typeof all !== 'object' || Array.isArray(all)) {
    settings.ramps = {};
    return undefined;
  }
  const list = all[key];
  if (!Array.isArray(list)) return undefined;
  return list
    .filter((r): r is Ramp => !!r && typeof r === 'object' && Array.isArray((r as Ramp).colors))
    .map((r) => ({ name: typeof r.name === 'string' && r.name ? r.name : 'Ramp', colors: r.colors.map((c) => (typeof c === 'string' ? norm(c) : null)).filter((c): c is string => !!c) }));
}

/**
 * Keeps a set of ramps to a palette's colours: colours not in the palette are left out, each colour stays in its
 * first ramp only, and ramps left empty go.
 */
export function fitRamps(ramps: Ramp[], colors: string[]): Ramp[] {
  const have = new Set(colors.map(norm).filter(Boolean));
  const used = new Set<string>();
  const out: Ramp[] = [];
  for (const r of ramps) {
    const cols = r.colors.filter((c) => {
      if (!have.has(c) || used.has(c)) return false;
      used.add(c);
      return true;
    });
    if (cols.length) out.push({ name: r.name, colors: cols });
  }
  return out;
}

/** The ramps of a palette: as the user arranged them, or found in its colours. */
export function rampsFor(key: string, colors: string[]): Ramp[] {
  const s = stored(key);
  return s ? fitRamps(s, colors) : detectRamps(colors);
}

let cache: { sig: string; ramps: Ramp[]; lookup: RampLookup | null } | null = null;

/** The ramps of the palette shown in the Swatches panel, darkest colour first. */
export function currentRamps(): Ramp[] {
  const key = currentPaletteKey();
  const colors = currentSwatches();
  const sig = `${key}|${colors.join(',')}|${JSON.stringify(settings.ramps?.[key] ?? null)}`;
  if (cache?.sig !== sig) cache = { sig, ramps: rampsFor(key, colors), lookup: null };
  return cache.ramps;
}

/** A lookup of colour → (ramp, place) for the current ramps (see RampLookup). */
export function currentRampLookup(): RampLookup {
  const ramps = currentRamps();
  if (!cache!.lookup) cache!.lookup = new RampLookup(ramps);
  return cache!.lookup;
}

/** Whether the user has arranged this palette's ramps by hand (otherwise they are found automatically). */
export function rampsArranged(key = currentPaletteKey()): boolean {
  return !!stored(key);
}

/** Keeps an arrangement of ramps for a palette. */
export function setRamps(key: string, ramps: Ramp[]) {
  if (!settings.ramps || typeof settings.ramps !== 'object') settings.ramps = {};
  settings.ramps = { ...settings.ramps, [key]: ramps.map((r) => ({ name: r.name, colors: [...r.colors] })) };
  saveSettings();
}

/** Forgets the arrangement of a palette's ramps: they are found in its colours again. */
export function resetRamps(key: string) {
  if (!settings.ramps?.[key]) return;
  const next = { ...settings.ramps };
  delete next[key];
  settings.ramps = next;
  saveSettings();
}

/** Colours sorted dark to light (OKLab lightness), duplicates left out. */
export function darkToLight(colors: string[]): string[] {
  const list = [...new Set(colors.map(norm).filter((c): c is string => !!c))];
  const L = new Map(list.map((c) => [c, toOklab(parseHex(c)!)[0]]));
  return list.sort((a, b) => L.get(a)! - L.get(b)!);
}

/** A name for a new ramp of these colours that no ramp in the list has yet ("Reds", "Reds 2"…). */
export function newRampName(colors: string[], ramps: Ramp[]): string {
  const base = rampName(colors.map((c) => parseHex(c)).filter((c): c is RGB => !!c));
  let name = base;
  for (let n = 2; ramps.some((r) => r.name === name); n++) name = `${base} ${n}`;
  return name;
}

/**
 * Keeps colours of My Swatches together as a ramp (Color Ramp › Save as ramp): they leave any ramp they were in, and
 * the new ramp goes last. The colours must already be in My Swatches. Returns the ramp's name.
 */
export function saveRamp(colors: string[]): string {
  const cols = darkToLight(colors);
  const swatches = settings.swatches;
  const ramps = rampsFor('custom', swatches).map((r) => ({ ...r, colors: r.colors.filter((c) => !cols.includes(c)) })).filter((r) => r.colors.length);
  const name = newRampName(cols, ramps);
  setRamps('custom', fitRamps([...ramps, { name, colors: cols }], swatches));
  return name;
}

/**
 * Colours were just added to My Swatches. When its ramps were arranged by hand, ramps found among the new colours
 * join the arrangement (colours already there keep their places, and ones put outside a ramp on purpose stay out).
 */
export function swatchesAdded(colors: string[]) {
  const s = stored('custom');
  if (!s) return;
  const inRamps = new Set(s.flatMap((r) => r.colors));
  const fresh = colors.map(norm).filter((c): c is string => !!c && !inRamps.has(c));
  const found = detectRamps(fresh);
  if (!found.length) return;
  const all = [...s];
  for (const r of found) all.push({ ...r, name: newRampName(r.colors, all) });
  setRamps('custom', all);
}

/** My Swatches were replaced (a palette imported, colours from an image…): their ramps are found afresh. */
export function swatchesReplaced() {
  resetRamps('custom');
}

/** A swatch was deleted from My Swatches: it leaves its ramp too. */
export function swatchRemoved(color: string) {
  const s = stored('custom');
  const c = norm(color);
  if (s && c && s.some((r) => r.colors.includes(c))) setRamps('custom', fitRamps(s, settings.swatches));
}

/**
 * Puts a colour in place i of My Swatches (Replace with Foreground). They hold each colour once, as a second one would
 * hide behind the first in the ramp rows: a colour already there moves to this place. It takes the old colour's place
 * in its ramp too.
 */
export function replaceSwatch(i: number, color: string) {
  const list = [...settings.swatches];
  const old = list[i];
  const hex = norm(color);
  if (old === undefined || !hex) return;
  const had = list.findIndex((s, k) => k !== i && norm(s) === hex);
  list[i] = hex;
  if (had >= 0) list.splice(had, 1);
  settings.swatches = list;
  swatchChanged(old, hex);
}

/** A swatch of My Swatches was changed to another colour: the new colour takes the old one's place in its ramp. */
export function swatchChanged(from: string, to: string) {
  const s = stored('custom');
  const a = norm(from);
  const b = norm(to);
  if (!s || !a || !b || a === b) return;
  setRamps(
    'custom',
    s.map((r) => ({ ...r, colors: r.colors.filter((c) => c !== b).map((c) => (c === a ? b : c)) })).filter((r) => r.colors.length),
  );
}
