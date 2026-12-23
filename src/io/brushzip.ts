// A brush set as one .zip file, to keep or share: set.json says how the set works and lists each brush's frames, and
// every frame is a PNG beside it, so the pictures open in any program. A zip of loose pictures (a brush pack made
// elsewhere) is read too: its pictures come back with the folder each was in, to be imported like a folder's.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { MAX_BRUSH_SIDE, type BrushPixels } from '../core/brushes';
import { sameSize } from '../core/brushcut';
import { cleanName, COLOR_MODES, MAX_BRUSH_FRAMES, PICK_MODES, validStroke, type BrushSet, type ColorMode, type StrokeSettings } from '../core/brushlib';
import type { PickMode } from '../core/tips';
import { decodePNGPixels, encodePNGPixels } from './apng';

export const BRUSH_ZIP_FORMAT = 'maginetic-brushes';
export const BRUSH_ZIP_VERSION = 1;

/** Pictures a zip may hold (the rest of its files are left alone). */
const PICTURE_EXT = /\.(png|apng|gif|webp|bmp|jpe?g|qoi|aseprite|ase)$/i;

/** A zip is read up to this many pictures, this big each and this much in all, so a damaged or hostile one can't exhaust memory. */
const MAX_ENTRIES = 2000;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;

/** A set as read from a zip, before it gets ids and a place in the library. */
export interface ZipSet {
  name: string;
  pick: PickMode;
  color: ColorMode;
  stroke: StrokeSettings;
  brushes: { name: string; frames: BrushPixels[] }[];
}

/** A picture found in a zip with no set.json, and the folder it was in (null: the top of the zip). */
export interface ZipPicture {
  name: string;
  folder: string | null;
  data: Uint8Array;
}

export interface BrushZip {
  /** The set, when the zip has a set.json. */
  set: ZipSet | null;
  /** Otherwise its pictures, in name order. */
  pictures: ZipPicture[];
  /** Brushes or pictures that could not be read (or went past the limits). */
  skipped: number;
}

/** A file name made of a brush's name: nothing a file system refuses, not too long. */
function fileStem(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 40);
  return safe || 'Brush';
}

const pngOf = (p: BrushPixels) => encodePNGPixels(p.data, p.width, p.height);

/**
 * A set as a zip: set.json first, then a PNG for each brush ("001 Grass.png"), or for each frame of an animated one
 * ("002 Flame-1.png", "002 Flame-2.png"). The numbers keep the brushes in order and the names apart.
 */
export function packBrushSet(set: BrushSet, png: (p: BrushPixels) => Uint8Array = pngOf): Uint8Array {
  const pictures: [string, Uint8Array][] = [];
  const brushes = set.brushes.map((b, i) => {
    const stem = `${String(i + 1).padStart(3, '0')} ${fileStem(b.name)}`;
    const frames = b.frames.map((data, k) => {
      const file = b.frames.length > 1 ? `${stem}-${k + 1}.png` : `${stem}.png`;
      pictures.push([file, png({ width: b.w, height: b.h, data })]);
      return file;
    });
    return { name: b.name, frames };
  });
  const json = { format: BRUSH_ZIP_FORMAT, version: BRUSH_ZIP_VERSION, name: set.name, pick: set.pick, color: set.color, stroke: set.stroke, brushes };
  const files: Zippable = { 'set.json': strToU8(JSON.stringify(json, null, 2)) };
  // PNGs are compressed already: stored as they are
  for (const [file, data] of pictures) files[file] = [data, { level: 0 }];
  return zipSync(files, { level: 6 });
}

const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** Folders of a path inside a zip, without the file's name. */
const foldersOf = (name: string) => name.split('/').slice(0, -1);

/**
 * Reads a brush zip: the set its set.json describes, or (with none) the pictures in it. PNG frames are read here
 * exactly; `decode` reads any other kind (in the app, the browser's decoder). Throws an Error with a message for
 * the user when the file is not a zip at all.
 */
export async function readBrushZip(bytes: Uint8Array, decode: (png: Uint8Array) => Promise<BrushPixels | null> = async () => null): Promise<BrushZip> {
  let entries: Record<string, Uint8Array>;
  let count = 0;
  let total = 0;
  let skipped = 0;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(f.name)) return false;
        const want = /(^|\/)set\.json$/i.test(f.name) || PICTURE_EXT.test(f.name);
        if (!want) return false;
        if (count >= MAX_ENTRIES || f.originalSize > MAX_ENTRY_BYTES || total + f.originalSize > MAX_TOTAL_BYTES) {
          skipped++;
          return false;
        }
        count++;
        total += f.originalSize;
        return true;
      },
    });
  } catch {
    throw new Error('This file is not a zip that can be read.');
  }
  const names = Object.keys(entries).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  // the set.json nearest the top (a zipped folder has it one level down)
  const json = names.filter((n) => /(^|\/)set\.json$/i.test(n)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (json) {
    let meta: Record<string, unknown> | null = null;
    try {
      meta = JSON.parse(strFromU8(entries[json])) as Record<string, unknown>;
    } catch {
      meta = null;
    }
    if (meta && meta.format === BRUSH_ZIP_FORMAT) return readSet(meta, json.slice(0, json.length - 'set.json'.length), entries, decode, skipped);
  }
  // loose pictures: a folder wrapping everything (a zipped folder) doesn't count as a set of its own
  const pictures = names.filter((n) => PICTURE_EXT.test(n));
  const top = pictures.length ? foldersOf(pictures[0])[0] : undefined;
  const wrapped = top !== undefined && pictures.every((n) => foldersOf(n)[0] === top);
  return {
    set: null,
    pictures: pictures.map((n) => {
      const folders = foldersOf(n).slice(wrapped ? 1 : 0);
      return { name: n.split('/').pop()!, folder: folders[0] ?? null, data: entries[n] };
    }),
    skipped,
  };
}

async function readSet(
  meta: Record<string, unknown>,
  dir: string,
  entries: Record<string, Uint8Array>,
  decode: (png: Uint8Array) => Promise<BrushPixels | null>,
  skipped: number,
): Promise<BrushZip> {
  const set: ZipSet = {
    name: cleanName(meta.name, 'Brushes'),
    pick: oneOf(meta.pick, PICK_MODES.map((m) => m.value), 'one'),
    color: oneOf(meta.color, COLOR_MODES.map((m) => m.value), 'own'),
    stroke: validStroke(meta.stroke),
    brushes: [],
  };
  const list = Array.isArray(meta.brushes) ? meta.brushes : [];
  for (const raw of list) {
    const b = (raw && typeof raw === 'object' ? raw : {}) as { name?: unknown; frames?: unknown };
    const files = Array.isArray(b.frames) ? b.frames.filter((f): f is string => typeof f === 'string').slice(0, MAX_BRUSH_FRAMES) : [];
    const frames: BrushPixels[] = [];
    for (const f of files) {
      const data = entries[dir + f];
      if (!data) continue;
      const p = decodePNGPixels(data) ?? (await decode(data));
      if (p && p.width <= MAX_BRUSH_SIDE && p.height <= MAX_BRUSH_SIDE) frames.push(p);
    }
    if (!frames.length) {
      skipped++;
      continue;
    }
    set.brushes.push({ name: cleanName(b.name, 'Brush'), frames: sameSize(frames) });
  }
  return { set, pictures: [], skipped };
}
