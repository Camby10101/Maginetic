// QOI ("Quite OK Image") reading and writing, from the QOI specification (qoiformat.org).
// Pure: no DOM, so the tests run it directly.

export interface QOIImage {
  width: number;
  height: number;
  /** What the file says it holds: 3 = RGB, 4 = RGBA. */
  channels: 3 | 4;
  /** 0 = sRGB with linear alpha, 1 = all channels linear. Only a note for readers: the pixels are never converted. */
  colorspace: 0 | 1;
  /** RGBA pixels, row by row (alpha is 255 in files with 3 channels). */
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** Up to this many pixels a side, the same as other documents Maginetic opens. */
export const QOI_MAX_SIDE = 30000;
/** Up to this many pixels in all. */
export const QOI_MAX_PIXELS = 200_000_000;

const HEADER = 14;
const END = [0, 0, 0, 0, 0, 0, 0, 1];

const OP_INDEX = 0x00; // 00xxxxxx
const OP_DIFF = 0x40; // 01xxxxxx
const OP_LUMA = 0x80; // 10xxxxxx
const OP_RUN = 0xc0; // 11xxxxxx
const OP_RGB = 0xfe;
const OP_RGBA = 0xff;
const MASK = 0xc0;

/** Where a colour goes in the table of the 64 colours seen last. */
export const qoiHash = (r: number, g: number, b: number, a: number) => (r * 3 + g * 5 + b * 7 + a * 11) % 64;

/** The file starts with "qoif". */
export function isQOI(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x71 && bytes[1] === 0x6f && bytes[2] === 0x69 && bytes[3] === 0x66;
}

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
/** Wraps a difference to a signed byte (-128 to 127), as the format does. */
const s8 = (v: number) => (v << 24) >> 24;

export function decodeQOI(bytes: Uint8Array): QOIImage {
  if (!isQOI(bytes)) throw new Error('This is not a QOI image.');
  if (bytes.length < HEADER + END.length) throw new Error('This QOI file is cut short.');
  const width = u32(bytes, 4);
  const height = u32(bytes, 8);
  const channels = bytes[12];
  const colorspace = bytes[13];
  if (channels !== 3 && channels !== 4) throw new Error(`This QOI file gives an unknown number of channels (${channels}).`);
  if (colorspace > 1) throw new Error(`This QOI file gives an unknown color space (${colorspace}).`);
  if (!width || !height) throw new Error('This QOI image has no pixels.');
  if (width > QOI_MAX_SIDE || height > QOI_MAX_SIDE || width * height > QOI_MAX_PIXELS) {
    throw new Error(`This QOI image is ${width} × ${height} px, too large to open (up to ${QOI_MAX_SIDE} px a side and ${QOI_MAX_PIXELS / 1e6} megapixels).`);
  }
  const end = bytes.length - END.length;
  // one byte covers at most 62 pixels, so a header that asks for more than the data can hold is a damaged file
  if (width * height > (end - HEADER) * 62) throw new Error('This QOI file is cut short.');
  const n = width * height * 4;
  const out = new Uint8ClampedArray(n);
  const index = new Uint8Array(64 * 4);
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 255;
  let run = 0;
  let p = HEADER;
  const cut = () => new Error('This QOI file is cut short.');
  for (let o = 0; o < n; o += 4) {
    if (run > 0) run--;
    else {
      if (p >= end) throw cut();
      const b1 = bytes[p++];
      if (b1 === OP_RGB) {
        if (p + 3 > end) throw cut();
        r = bytes[p++];
        g = bytes[p++];
        b = bytes[p++];
      } else if (b1 === OP_RGBA) {
        if (p + 4 > end) throw cut();
        r = bytes[p++];
        g = bytes[p++];
        b = bytes[p++];
        a = bytes[p++];
      } else {
        const op = b1 & MASK;
        if (op === OP_INDEX) {
          const i = b1 * 4;
          r = index[i];
          g = index[i + 1];
          b = index[i + 2];
          a = index[i + 3];
        } else if (op === OP_DIFF) {
          r = (r + ((b1 >> 4) & 3) - 2) & 255;
          g = (g + ((b1 >> 2) & 3) - 2) & 255;
          b = (b + (b1 & 3) - 2) & 255;
        } else if (op === OP_LUMA) {
          if (p + 1 > end) throw cut();
          const b2 = bytes[p++];
          const dg = (b1 & 0x3f) - 32;
          r = (r + dg - 8 + ((b2 >> 4) & 0x0f)) & 255;
          g = (g + dg) & 255;
          b = (b + dg - 8 + (b2 & 0x0f)) & 255;
        } else run = b1 & 0x3f; // OP_RUN: this pixel and up to 61 more repeat the last one
      }
      const i = qoiHash(r, g, b, a) * 4;
      index[i] = r;
      index[i + 1] = g;
      index[i + 2] = b;
      index[i + 3] = a;
    }
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = channels === 3 ? 255 : a;
  }
  return { width, height, channels, colorspace: colorspace as 0 | 1, data: out };
}

/** True when every pixel is fully opaque. */
export function isOpaque(data: ArrayLike<number>): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

export interface QOIWriteOptions {
  /** 3 drops alpha (every pixel is written opaque). Default: 3 when every pixel is opaque, else 4. */
  channels?: 3 | 4;
  /** Written into the header as a note for readers (default 0, sRGB). */
  colorspace?: 0 | 1;
}

export function encodeQOI(img: { width: number; height: number; data: ArrayLike<number> }, o: QOIWriteOptions = {}): Uint8Array {
  const { width, height, data } = img;
  if (!(width > 0 && height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) throw new Error('The image has no pixels.');
  if (width > 0xffffffff || height > 0xffffffff) throw new Error('The image is too large for QOI.');
  const n = width * height * 4;
  if (data.length < n) throw new Error('The image data is shorter than its size.');
  const channels = o.channels ?? (isOpaque(data) ? 3 : 4);
  // grows when needed: a pixel takes at most 6 bytes (a run that ends, then a full RGBA chunk)
  let out = new Uint8Array(Math.min(HEADER + (n / 4) * (channels + 1) + END.length, Math.max(1024, n / 2)));
  let p = 0;
  const room = (k: number) => {
    if (p + k <= out.length) return;
    const bigger = new Uint8Array(Math.max(out.length * 2, p + k));
    bigger.set(out.subarray(0, p));
    out = bigger;
  };
  room(HEADER);
  out.set([0x71, 0x6f, 0x69, 0x66], 0);
  out[4] = width >>> 24;
  out[5] = (width >>> 16) & 255;
  out[6] = (width >>> 8) & 255;
  out[7] = width & 255;
  out[8] = height >>> 24;
  out[9] = (height >>> 16) & 255;
  out[10] = (height >>> 8) & 255;
  out[11] = height & 255;
  out[12] = channels;
  out[13] = o.colorspace ?? 0;
  p = HEADER;
  const index = new Uint8Array(64 * 4);
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let pa = 255;
  let run = 0;
  const last = n - 4;
  for (let i = 0; i < n; i += 4) {
    room(6);
    const r = data[i] & 255;
    const g = data[i + 1] & 255;
    const b = data[i + 2] & 255;
    const a = channels === 4 ? data[i + 3] & 255 : 255;
    if (r === pr && g === pg && b === pb && a === pa) {
      run++;
      if (run === 62 || i === last) {
        out[p++] = OP_RUN | (run - 1);
        run = 0;
      }
      continue;
    }
    if (run > 0) {
      out[p++] = OP_RUN | (run - 1);
      run = 0;
    }
    const k = qoiHash(r, g, b, a);
    const x = k * 4;
    if (index[x] === r && index[x + 1] === g && index[x + 2] === b && index[x + 3] === a) {
      out[p++] = OP_INDEX | k;
    } else {
      index[x] = r;
      index[x + 1] = g;
      index[x + 2] = b;
      index[x + 3] = a;
      if (a === pa) {
        const vr = s8(r - pr);
        const vg = s8(g - pg);
        const vb = s8(b - pb);
        const vgr = s8(vr - vg);
        const vgb = s8(vb - vg);
        if (vr > -3 && vr < 2 && vg > -3 && vg < 2 && vb > -3 && vb < 2) {
          out[p++] = OP_DIFF | ((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2);
        } else if (vgr > -9 && vgr < 8 && vg > -33 && vg < 32 && vgb > -9 && vgb < 8) {
          out[p++] = OP_LUMA | (vg + 32);
          out[p++] = ((vgr + 8) << 4) | (vgb + 8);
        } else {
          out[p++] = OP_RGB;
          out[p++] = r;
          out[p++] = g;
          out[p++] = b;
        }
      } else {
        out[p++] = OP_RGBA;
        out[p++] = r;
        out[p++] = g;
        out[p++] = b;
        out[p++] = a;
      }
    }
    pr = r;
    pg = g;
    pb = b;
    pa = a;
  }
  room(END.length);
  out.set(END, p);
  p += END.length;
  return out.slice(0, p);
}
