/**
 * User Data, as in Aseprite: a note and a color the user attaches to a layer, cel, tag or slice. Maginetic only keeps
 * them, for scripts and game engines to read from the files and sprite sheet data.
 */
export interface UserData {
  /** Any text, several lines allowed. */
  text?: string;
  /** '#rrggbb', or '#rrggbbaa' when see-through (as read from an Aseprite file). Missing: no color. */
  color?: string;
}

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

/** User data with nothing in it is none: undefined. Text is kept as typed; a color must be '#rrggbb' or '#rrggbbaa'. */
export function cleanUserData(v: unknown): UserData | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: UserData = {};
  if (typeof o.text === 'string' && o.text.length) out.text = o.text.slice(0, 65_000);
  if (typeof o.color === 'string' && HEX.test(o.color)) out.color = o.color.toLowerCase();
  return out.text !== undefined || out.color !== undefined ? out : undefined;
}

/** True when the two say the same (none and empty are the same). */
export function sameUserData(a: UserData | null | undefined, b: UserData | null | undefined): boolean {
  const x = cleanUserData(a);
  const y = cleanUserData(b);
  return x?.text === y?.text && x?.color === y?.color;
}

/** The color as [r, g, b, a] bytes. */
export function userColorBytes(c: string): [number, number, number, number] {
  const v = (i: number) => parseInt(c.slice(i, i + 2), 16);
  return [v(1), v(3), v(5), c.length === 9 ? v(7) : 255];
}

/** RGBA bytes as a color: '#rrggbb', or '#rrggbbaa' when not solid. */
export function userColorOf(r: number, g: number, b: number, a: number): string {
  const x = (n: number) => (n & 255).toString(16).padStart(2, '0');
  return `#${x(r)}${x(g)}${x(b)}${a === 255 ? '' : x(a)}`;
}

/** The color as Aseprite's sprite sheet data writes it: '#rrggbbaa'. */
export const userColorJSON = (c: string) => (c.length === 9 ? c : `${c}ff`);

/** A line for tooltips ("User data: …"), or '' when there is none. Long text is cut. */
export function userDataTip(d: UserData | null | undefined): string {
  const u = cleanUserData(d);
  if (!u) return '';
  const text = u.text ? u.text.replace(/\s+/g, ' ').trim() : '';
  const cut = text.length > 80 ? `${text.slice(0, 79)}…` : text;
  return `User data: ${[cut && `"${cut}"`, u.color && `color ${u.color}`].filter(Boolean).join(', ')}`;
}

/** Sprite sheet data fields for user data, as Aseprite writes them: "color" and "data", each only when set. */
export function userDataJSON(d: UserData | null | undefined): { color?: string; data?: string } {
  const u = cleanUserData(d);
  const out: { color?: string; data?: string } = {};
  if (u?.color) out.color = userColorJSON(u.color);
  if (u?.text) out.data = u.text;
  return out;
}
