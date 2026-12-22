// GIF decoder: the pictures of a GIF, animated or not, built up the way browsers show them (frame offsets,
// transparency, the disposal methods, interlacing), with each frame's delay as browsers play it. parseGIF maps
// the file out without decoding anything, so a caller can count the frames and then decode only the ones it
// keeps, one at a time (playGIF). No DOM, so it runs anywhere.
import { FrameCompositor, gifDelay, type Dispose } from './animframes';

export interface GifReadFrame {
  /** width × height × 4 bytes, straight RGBA: the whole picture as it shows at this frame. */
  rgba: Uint8ClampedArray;
  /** Display time in milliseconds. */
  delay: number;
}

export interface GifFile {
  width: number;
  height: number;
  frames: GifReadFrame[];
  /** 0 loops forever, n plays n + 1 times, -1 plays once (no loop block). */
  loop: number;
  /** Things that were wrong with the file but could be read past, as short user-facing sentences. */
  warnings: string[];
}

export interface GifReadOptions {
  /** Refuse files whose frames would hold more pixels than this in all (memory). */
  maxPixels?: number;
}

/** One image of a GIF as the file stores it, not decoded yet. */
export interface GifImage {
  /** Its box on the picture. Parts past the picture's edges don't show. */
  x: number;
  y: number;
  w: number;
  h: number;
  interlaced: boolean;
  /** RGB triples: the image's own colour table, else the file's; null when there is neither. */
  colors: Uint8Array | null;
  /** The colour index that is see-through, or -1. */
  transparent: number;
  /** The LZW minimum code size. */
  minCode: number;
  /** Where its data sub-blocks start in the file. */
  offset: number;
  /** Display time in milliseconds, as browsers play it. */
  delay: number;
  /** What happens to its box before the next image is drawn. */
  dispose: Dispose;
}

/** A GIF mapped out: its size, loop count and where each image is. */
export interface GifLayout {
  /** The picture's size: the file's logical screen, grown to hold the first image as browsers do. */
  width: number;
  height: number;
  /** 0 loops forever, n plays n + 1 times, -1 plays once (no loop block). */
  loop: number;
  images: GifImage[];
  /** Things that were wrong with the file but could be read past, as short user-facing sentences. */
  warnings: string[];
}

const damaged = () => new Error('This GIF is damaged and could not be read.');

/** Disposal methods: 2 clears the box, 3 puts back what was under it (browsers take 4 to mean 3 as well), the rest leave it. */
const DISPOSE: Dispose[] = ['keep', 'keep', 'clear', 'restore', 'restore', 'keep', 'keep', 'keep'];

/** True when the bytes start like a GIF. */
export function isGIF(b: Uint8Array): boolean {
  return b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61;
}

/**
 * Decodes GIF LZW data into at most `count` colour indices. Stops quietly at the end of the data or a bad code;
 * `count` in the result says how many indices were decoded.
 */
export function lzwDecode(data: Uint8Array, minCodeSize: number, count: number): { indices: Uint8Array; count: number; complete: boolean } {
  const out = new Uint8Array(count);
  if (minCodeSize < 1 || minCodeSize > 11) return { indices: out, count: 0, complete: count === 0 };
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const length = new Uint16Array(4096);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
    length[i] = 1;
  }
  let size = minCodeSize + 1;
  let mask = (1 << size) - 1;
  let next = clear + 2;
  let prev = -1;
  let op = 0;
  let datum = 0;
  let bits = 0;
  let pos = 0;
  while (op < count) {
    while (bits < size && pos < data.length) {
      datum |= data[pos++] << bits;
      bits += 8;
    }
    if (bits < size) break;
    const code = datum & mask;
    datum >>>= size;
    bits -= size;
    if (code === clear) {
      size = minCodeSize + 1;
      mask = (1 << size) - 1;
      next = clear + 2;
      prev = -1;
      continue;
    }
    if (code === eoi) break;
    if (prev === -1) {
      if (code >= clear) break;
      out[op++] = code;
      prev = code;
      continue;
    }
    if (code > next || (code === next && next >= 4096)) break;
    // a code not in the table yet is the previous string plus its own first colour
    const head = code < next ? first[code] : first[prev];
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = head;
      first[next] = first[prev];
      length[next] = length[prev] + 1;
      next++;
      if (next === mask + 1 && size < 12) {
        size++;
        mask = (1 << size) - 1;
      }
    }
    // write the string backwards from its end
    const n = length[code];
    let at = op + n - 1;
    for (let c = code; c >= 0 && at >= op; c = prefix[c], at--) if (at < count) out[at] = suffix[c];
    op += n;
    prev = code;
  }
  return { indices: out, count: Math.min(op, count), complete: op >= count };
}

/** Rows in the order an interlaced image stores them. */
function interlacedRows(h: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < h; y += step) rows.push(y);
  return rows;
}

/** Sub-blocks from `p` joined together, up to the empty block that ends them (or the end of the file). */
function joinBlocks(bytes: Uint8Array, p: number): { data: Uint8Array; end: number } {
  const parts: Uint8Array[] = [];
  let total = 0;
  while (p < bytes.length) {
    const n = bytes[p++];
    if (n === 0) break;
    const end = Math.min(bytes.length, p + n);
    parts.push(bytes.subarray(p, end));
    total += end - p;
    p = end;
  }
  const data = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    data.set(part, at);
    at += part.length;
  }
  return { data, end: p };
}

/** Where the sub-blocks from `p` end. */
function skipBlocks(bytes: Uint8Array, p: number): number {
  while (p < bytes.length) {
    const n = bytes[p++];
    if (n === 0) break;
    p += n;
  }
  return Math.min(p, bytes.length);
}

/**
 * Maps out a GIF without decoding its pictures: the picture size, loop count and where each image is, with its
 * delay and disposal. Throws an Error with a user-facing message for files it cannot read. A file cut short
 * keeps the images before the cut.
 */
export function parseGIF(bytes: Uint8Array): GifLayout {
  if (!isGIF(bytes)) throw new Error('This is not a GIF file.');
  let p = 6;
  const need = (n: number) => {
    if (p + n > bytes.length) throw damaged();
  };
  const u8 = () => {
    need(1);
    return bytes[p++];
  };
  const u16 = () => {
    need(2);
    const v = bytes[p] | (bytes[p + 1] << 8);
    p += 2;
    return v;
  };
  /** A colour table of the size the flags give. */
  const table = (flags: number): Uint8Array => {
    const n = 3 << ((flags & 7) + 1);
    need(n);
    p += n;
    return bytes.subarray(p - n, p);
  };

  let width = u16();
  let height = u16();
  const flags = u8();
  u8(); // background colour index: browsers show transparency instead, and so do we
  u8(); // pixel aspect ratio
  const global = flags & 0x80 ? table(flags) : null;
  const images: GifImage[] = [];
  const warnings = new Set<string>();
  let loop = -1;
  let gce = { dispose: 0, transparent: -1, delay: 0 };
  try {
    while (p < bytes.length) {
      const kind = bytes[p++];
      if (kind === 0x3b) break; // trailer
      if (kind === 0x21) {
        const label = u8();
        if (label === 0xff) {
          // application extension: the first block names it, the next ones carry its data
          const n = u8();
          const id = String.fromCharCode(...bytes.subarray(p, p + Math.min(n, 11)));
          const { data, end } = joinBlocks(bytes, p + n);
          p = end;
          if ((id === 'NETSCAPE2.0' || id === 'ANIMEXTS1.0') && data.length >= 3 && data[0] === 1) loop = data[1] | (data[2] << 8);
        } else {
          // graphic control (for the next image), comments, plain text
          const { data, end } = joinBlocks(bytes, p);
          p = end;
          if (label === 0xf9 && data.length >= 4) gce = { dispose: (data[0] >> 2) & 7, transparent: data[0] & 1 ? data[3] : -1, delay: data[1] | (data[2] << 8) };
        }
        continue;
      }
      if (kind !== 0x2c) {
        // stray bytes after the last image are common, and browsers stop there too; anything else is damage
        if (images.length) {
          warnings.add('The end of the file was damaged and was left out.');
          break;
        }
        throw damaged();
      }
      const x = u16();
      const y = u16();
      let w = u16();
      let h = u16();
      const f = u8();
      const colors = f & 0x80 ? table(f) : global;
      const minCode = u8();
      const offset = p;
      p = skipBlocks(bytes, p);
      if (!images.length) {
        // like browsers, the picture grows to hold the first image (some files give a smaller screen, or none)
        width = Math.max(width, x + w);
        height = Math.max(height, y + h);
      }
      // and an image without a size fills the picture
      if (!w || !h) {
        w = width;
        h = height;
      }
      images.push({ x, y, w, h, interlaced: !!(f & 0x40), colors, transparent: gce.transparent, minCode, offset, delay: gifDelay(gce.delay), dispose: DISPOSE[gce.dispose] });
      gce = { dispose: 0, transparent: -1, delay: 0 };
    }
  } catch (err) {
    // cut short after its first images: keep those
    if (!images.length) throw err;
    warnings.add('The end of the file was damaged and was left out.');
  }
  if (!images.length) throw new Error('This GIF has no pictures in it.');
  if (!width || !height) throw damaged();
  return { width, height, loop, images, warnings: [...warnings] };
}

/** One decoded image: its box cut to the picture, as straight RGBA, see-through where it leaves the picture as it is. */
export interface GifBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** w × h × 4 bytes; null when the image could not be decoded at all. */
  rgba: Uint8ClampedArray | null;
  /** False when the data ran out before the last pixel (the pixels after that are see-through). */
  complete: boolean;
}

/** Decodes one image of a mapped-out GIF whose picture is `width` × `height`. */
export function decodeGIFImage(bytes: Uint8Array, img: GifImage, width: number, height: number): GifBox {
  const w = Math.min(width, img.x + img.w) - img.x;
  const h = Math.min(height, img.y + img.h) - img.y;
  // nothing shows, or a box so much larger than the picture that the file must be damaged
  if (w <= 0 || h <= 0) return { x: img.x, y: img.y, w: 0, h: 0, rgba: null, complete: true };
  if (img.w * img.h > 4 * width * height) return { x: img.x, y: img.y, w, h, rgba: null, complete: false };
  const decoded = lzwDecode(joinBlocks(bytes, img.offset).data, img.minCode, img.w * img.h);
  const { indices, count } = decoded;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const colors = img.colors;
  const ncolors = colors ? colors.length / 3 : 256;
  const rows = img.interlaced ? interlacedRows(img.h) : null;
  for (let r = 0; r < img.h; r++) {
    const start = r * img.w;
    if (start >= count) break;
    const ty = rows ? rows[r] : r;
    if (ty >= h) continue;
    // the columns that were decoded and are on the picture
    const end = Math.min(w, count - start);
    let o = ty * w * 4;
    for (let c = 0; c < end; c++, o += 4) {
      const idx = indices[start + c];
      if (idx === img.transparent || idx >= ncolors) continue;
      if (colors) {
        rgba[o] = colors[idx * 3];
        rgba[o + 1] = colors[idx * 3 + 1];
        rgba[o + 2] = colors[idx * 3 + 2];
      } else rgba[o] = rgba[o + 1] = rgba[o + 2] = idx;
      rgba[o + 3] = 255;
    }
  }
  return { x: img.x, y: img.y, w, h, rgba, complete: decoded.complete };
}

/**
 * Decodes the first `count` images of a mapped-out GIF in order and calls onFrame with the whole picture after
 * each, and its delay. The picture is one buffer that the next image changes: copy what you keep. Returns the
 * file's warnings and any found while decoding.
 */
export function playGIF(bytes: Uint8Array, g: GifLayout, count: number, onFrame: (picture: Uint8ClampedArray<ArrayBuffer>, delay: number) => void): string[] {
  const comp = new FrameCompositor(g.width, g.height);
  const warnings = new Set(g.warnings);
  const n = Math.min(count, g.images.length);
  for (let i = 0; i < n; i++) {
    const img = g.images[i];
    if (!img.colors) warnings.add('Part of the GIF had no colors and was shown in grays.');
    const box = decodeGIFImage(bytes, img, g.width, g.height);
    if (!box.complete) warnings.add(box.rgba ? 'Some frames were cut short and are missing pixels.' : 'Damaged frames were left as the frame before.');
    onFrame(comp.draw({ x: box.x, y: box.y, w: box.w, h: box.h, rgba: box.rgba, blend: 'over', dispose: img.dispose }), img.delay);
  }
  return [...warnings];
}

/** Reads a GIF, animated or not, into whole pictures. Throws an Error with a user-facing message for files it cannot read. */
export function readGIF(bytes: Uint8Array, o: GifReadOptions = {}): GifFile {
  const g = parseGIF(bytes);
  const maxPixels = o.maxPixels ?? 150_000_000;
  if (g.images.length * g.width * g.height > maxPixels) {
    throw new Error(`This GIF is too large to open as frames (${g.images.length} frames of ${g.width} × ${g.height} px).`);
  }
  const frames: GifReadFrame[] = [];
  const warnings = playGIF(bytes, g, g.images.length, (picture, delay) => frames.push({ rgba: picture.slice(), delay }));
  return { width: g.width, height: g.height, frames, loop: g.loop, warnings };
}
