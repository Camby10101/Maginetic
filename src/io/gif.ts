// Animated GIF encoder: one shared palette, transparency, per-frame delays and looping.
import { medianCut, quantize, type Dither } from '../core/palette';
import { packRGB } from '../core/color';
import { indexPixels, planIndexed } from '../core/indexed';

export interface GifFrame {
  /** RGBA pixels, width x height. */
  data: Uint8ClampedArray;
  /** Display time in milliseconds. */
  delay: number;
}

export interface GifOptions {
  /** 0 loops forever, n repeats n more times, -1 plays once (no loop block). */
  loop?: number;
  /** Used when the frames have more than 255 colours. */
  dither?: Dither;
  /** Alpha below this is transparent. */
  alphaThreshold?: number;
  /**
   * A palette to write exactly as the colour table (Indexed Color): every colour in its place, colours not in it
   * mapped to the nearest, and clear pixels at a place of their own (see planIndexed). `hint`: the transparent index
   * to use when no solid pixel needs it.
   */
  palette?: { colors: string[]; hint?: number | null };
}

/** Indexes frames with a palette exactly (GifOptions.palette); null when it has no room for transparency. */
function paletteFrames(frames: GifFrame[], w: number, h: number, p: NonNullable<GifOptions['palette']>) {
  const images = frames.map((f) => ({ width: w, height: h, data: f.data }));
  const plan = planIndexed(p.colors, images, { hint: p.hint });
  if (!plan) return null;
  let bits = 1;
  while (1 << bits < Math.max(2, plan.colors.length)) bits++;
  return { palette: plan.colors.map(packRGB), tIndex: plan.transparent, bits, indexed: images.map((img) => indexPixels(img, plan)) };
}

/** Builds a palette (at most 255 colours plus a transparent slot) and indexes every frame with it. */
function indexFrames(frames: GifFrame[], w: number, h: number, o: GifOptions) {
  const own = o.palette && paletteFrames(frames, w, h, o.palette);
  if (own) return own;
  const at = o.alphaThreshold ?? 128;
  const colors = new Map<number, number>();
  let transparent = false;
  let exact = true;
  // Every frame is looked at for transparency, even once there are too many colours to count.
  for (const f of frames) {
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < at) {
        transparent = true;
        continue;
      }
      if (!exact) continue;
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      if (!colors.has(c)) {
        if (colors.size >= 255) exact = false;
        else colors.set(c, colors.size);
      }
    }
  }

  let palette: number[];
  let frameData = frames.map((f) => f.data);
  if (exact) {
    palette = [...colors.keys()];
  } else {
    // Too many colours: one median-cut palette from all frames, then map each frame to it.
    const all = new Uint8ClampedArray(frames.length * w * h * 4);
    frames.forEach((f, i) => all.set(f.data, i * w * h * 4));
    const pal = medianCut({ data: all, width: w, height: h * frames.length } as unknown as ImageData, 255);
    palette = pal.map((c) => (c.r << 16) | (c.g << 8) | c.b);
    frameData = frames.map((f) => {
      const copy = new Uint8ClampedArray(f.data);
      quantize({ data: copy, width: w, height: h } as unknown as ImageData, pal, { dither: o.dither ?? 'none', alphaThreshold: at });
      return copy;
    });
    colors.clear();
    palette.forEach((c, i) => colors.set(c, i));
  }

  const tIndex = transparent ? palette.length : -1;
  const count = palette.length + (transparent ? 1 : 0);
  let bits = 1;
  while (1 << bits < Math.max(2, count)) bits++;

  const indexed = frameData.map((d) => {
    const out = new Uint8Array(w * h);
    for (let p = 0, i = 0; p < out.length; p++, i += 4) {
      if (d[i + 3] < at) out[p] = tIndex >= 0 ? tIndex : 0;
      else out[p] = colors.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) ?? 0;
    }
    return out;
  });
  return { palette, tIndex, bits, indexed };
}

/** GIF flavour of LZW: variable code width from minCodeSize+1 up to 12 bits, packed LSB first. */
export function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const out: number[] = [];
  let cur = 0;
  let curBits = 0;
  let codeSize = minCodeSize + 1;
  const emit = (code: number) => {
    cur |= code << curBits;
    curBits += codeSize;
    while (curBits >= 8) {
      out.push(cur & 255);
      cur >>>= 8;
      curBits -= 8;
    }
  };

  let dict = new Map<number, number>();
  let next = eoi + 1;
  emit(clear);
  if (!indices.length) {
    emit(eoi);
    if (curBits > 0) out.push(cur & 255);
    return Uint8Array.from(out);
  }
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      // The decoder widens one code later than the encoder adds the entry, hence ">".
      if (next > 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      codeSize = minCodeSize + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (curBits > 0) out.push(cur & 255);
  return Uint8Array.from(out);
}

class ByteWriter {
  private parts: number[] = [];
  byte(b: number) {
    this.parts.push(b & 255);
  }
  word(v: number) {
    this.byte(v);
    this.byte(v >> 8);
  }
  bytes(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.parts.push(b[i]);
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  /** Data split into sub-blocks of at most 255 bytes, then the zero terminator. */
  blocks(data: Uint8Array) {
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      this.byte(n);
      this.bytes(data.subarray(i, i + n));
    }
    this.byte(0);
  }
  result() {
    return Uint8Array.from(this.parts);
  }
}

/** Encodes frames of the same size as an animated GIF. */
export function encodeGIF(frames: GifFrame[], w: number, h: number, o: GifOptions = {}): Uint8Array {
  if (!frames.length) throw new Error('No frames to encode.');
  const { palette, tIndex, bits, indexed } = indexFrames(frames, w, h, o);
  const out = new ByteWriter();
  out.ascii('GIF89a');
  out.word(w);
  out.word(h);
  out.byte(0x80 | 0x70 | (bits - 1)); // global colour table, 8-bit colour resolution, table size
  out.byte(0); // background colour index
  out.byte(0); // pixel aspect ratio
  for (let i = 0; i < 1 << bits; i++) {
    const c = palette[i] ?? 0;
    out.byte(c >> 16);
    out.byte(c >> 8);
    out.byte(c);
  }
  if (frames.length > 1 && (o.loop ?? 0) >= 0) {
    out.bytes([0x21, 0xff, 0x0b]);
    out.ascii('NETSCAPE2.0');
    out.bytes([0x03, 0x01]);
    out.word(o.loop ?? 0);
    out.byte(0);
  }
  const minCode = Math.max(2, bits);
  frames.forEach((f, i) => {
    // Graphic control: restore to background between frames, so transparent areas stay clear.
    out.bytes([0x21, 0xf9, 0x04]);
    out.byte((2 << 2) | (tIndex >= 0 ? 1 : 0));
    out.word(Math.max(2, Math.round(f.delay / 10)));
    out.byte(tIndex >= 0 ? tIndex : 0);
    out.byte(0);
    // Image descriptor: the whole canvas, no local colour table.
    out.byte(0x2c);
    out.word(0);
    out.word(0);
    out.word(w);
    out.word(h);
    out.byte(0);
    out.byte(minCode);
    out.blocks(lzwEncode(indexed[i], minCode));
  });
  out.byte(0x3b);
  return out.result();
}
