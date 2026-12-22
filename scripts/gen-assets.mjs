// Generates the packaging artwork from the logo's pixel art:
//   build/icon.ico, icon.png     application icon (the compass-rose pencil)
//   build/mgn.ico                icon for .mgn project files
//   build/installerSidebar.bmp   164x314 wizard sidebar (welcome and finish pages)
//   build/installerHeader.bmp    150x57 wizard header
//   public/favicon.png           page icon for the browser build
// The logo is drawn in src/ui/logo-art.json (16, 24 and 32 px), which the app's own icons share.
// Pure Node, no dependencies: run `npm run assets` after changing the art.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build');
fs.mkdirSync(out, { recursive: true });

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 255];

// ---------- palette and art ----------
const LOGO = JSON.parse(fs.readFileSync(path.join(root, 'src', 'ui', 'logo-art.json'), 'utf8'));
// The logo's own colours, plus W for the page of the file icon.
const PAL = { ...Object.fromEntries(Object.entries(LOGO.palette).map(([k, v]) => [k, hex(v)])), W: [255, 255, 255, 255] };

// .mgn file icon, 16x16: a page with a folded corner and a small rainbow compass star.
const FILE16 = [
  '..kkkkkkkk......',
  '..kWWWWWWkk.....',
  '..kWWWWWWkgk....',
  '..kWWWWWWkggk...',
  '..kWWWWWWkkkkk..',
  '..kWWWWWWWWWWk..',
  '..kWWWWWWWWWWk..',
  '..kWWWWWkWWWWk..',
  '..kWWWWkrkWWWk..',
  '..kWWWkcrakWWk..',
  '..kWWkGGwYYkWk..',
  '..kWWWkebCkWWk..',
  '..kWWWWkbkWWWk..',
  '..kWWWWWkWWWWk..',
  '..kWWWWWWWWWWk..',
  '..kkkkkkkkkkkk..',
];

/** 32x32 file icon: page outline drawn in code, the 16px logo stamped on it. */
function file32() {
  const n = 32;
  const g = Array.from({ length: n }, () => Array(n).fill('.'));
  const x0 = 5, x1 = 26, y0 = 1, y1 = 30, F = 8;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y][x] = 'W';
  // Cut the folded corner away, then draw the fold.
  for (let i = 0; i <= F; i++) for (let x = x1 - F + i + 1; x <= x1; x++) g[y0 + i][x] = '.';
  for (let y = y0; y <= y1; y++) { g[y][x0] = 'k'; if (y >= y0 + F) g[y][x1] = 'k'; }
  for (let x = x0; x <= x1; x++) { g[y1][x] = 'k'; if (x <= x1 - F) g[y0][x] = 'k'; }
  for (let i = 0; i <= F; i++) g[y0 + i][x1 - F + i] = 'k';
  for (let i = 1; i < F; i++) {
    g[y0 + i][x1 - F] = 'k';
    for (let x = x1 - F + 1; x < x1 - F + i; x++) g[y0 + i][x] = 'g';
  }
  for (let x = x1 - F; x <= x1; x++) g[y0 + F][x] = 'k';
  const ox = 8, oy = 12;
  LOGO.art16.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') g[oy + y][ox + x] = c; }));
  return g.map((r) => r.join(''));
}

// ---------- raster helpers ----------
function canvas(w, h, fill = [0, 0, 0, 0]) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  return { w, h, data };
}
function setPx(img, x, y, rgba) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  img.data.set(rgba, (y * img.w + x) * 4);
}
function rect(img, x, y, w, h, rgba) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) setPx(img, x + i, y + j, rgba);
}
function stamp(img, art, ox, oy, scale, pal = PAL) {
  art.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = pal[row[x]];
      if (col) rect(img, ox + x * scale, oy + y * scale, scale, scale, col);
    }
  });
}
/** Art scaled by a whole number and centred in a size x size square. */
function iconImage(art, size) {
  const n = art.length;
  const scale = Math.max(1, Math.floor(size / n));
  const img = canvas(size, size);
  const off = Math.floor((size - n * scale) / 2);
  stamp(img, art, off, off, scale);
  return img;
}

// ---------- 5x7 pixel font ----------
const FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
const textWidth = (s, scale) => (s.length * 6 - 1) * scale;
function text(img, s, x, y, scale, rgba) {
  [...s].forEach((ch, i) => {
    const glyph = FONT[ch];
    if (!glyph) throw new Error(`gen-assets: no glyph for "${ch}"`);
    glyph.forEach((row, gy) => {
      for (let gx = 0; gx < 5; gx++) if (row[gx] === '#') rect(img, x + (i * 6 + gx) * scale, y + gy * scale, scale, scale, rgba);
    });
  });
}
function textCentered(img, s, y, scale, rgba) {
  text(img, s, Math.floor((img.w - textWidth(s, scale)) / 2), y, scale, rgba);
}

// ---------- encoders ----------
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function png(img) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) {
    raw[y * (img.w * 4 + 1)] = 0;
    Buffer.from(img.data.buffer, y * img.w * 4, img.w * 4).copy(raw, y * (img.w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** Classic 32-bit DIB icon entry (colour + AND mask), the most compatible form. */
function dibEntry(img) {
  const { w, h } = img;
  const maskStride = Math.ceil(w / 32) * 4;
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0);
  head.writeInt32LE(w, 4);
  head.writeInt32LE(h * 2, 8);
  head.writeUInt16LE(1, 12);
  head.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(w * h * 4);
  const mask = Buffer.alloc(maskStride * h);
  for (let y = 0; y < h; y++) {
    const row = h - 1 - y; // bottom-up
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = (row * w + x) * 4;
      pixels[d] = img.data[s + 2];
      pixels[d + 1] = img.data[s + 1];
      pixels[d + 2] = img.data[s];
      pixels[d + 3] = img.data[s + 3];
      if (img.data[s + 3] === 0) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([head, pixels, mask]);
}
function ico(images) {
  const dir = Buffer.alloc(6 + images.length * 16);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(images.length, 4);
  const blobs = images.map((img) => (img.w >= 128 ? png(img) : dibEntry(img)));
  let offset = dir.length;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    dir[e] = img.w >= 256 ? 0 : img.w;
    dir[e + 1] = img.h >= 256 ? 0 : img.h;
    dir.writeUInt16LE(1, e + 4);
    dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(blobs[i].length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += blobs[i].length;
  });
  return Buffer.concat([dir, ...blobs]);
}
/** 24-bit bottom-up BMP, the format the NSIS wizard expects. */
function bmp(img) {
  const stride = Math.ceil((img.w * 3) / 4) * 4;
  const size = 54 + stride * img.h;
  const b = Buffer.alloc(size);
  b.write('BM', 0, 'ascii');
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(img.w, 18);
  b.writeInt32LE(img.h, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(stride * img.h, 34);
  b.writeInt32LE(2835, 38);
  b.writeInt32LE(2835, 42);
  for (let y = 0; y < img.h; y++) {
    const row = 54 + (img.h - 1 - y) * stride;
    for (let x = 0; x < img.w; x++) {
      const s = (y * img.w + x) * 4;
      b[row + x * 3] = img.data[s + 2];
      b[row + x * 3 + 1] = img.data[s + 1];
      b[row + x * 3 + 2] = img.data[s];
    }
  }
  return b;
}

// ---------- artwork ----------
const { art16, art24, art32 } = LOGO;
const fileArt32 = file32();

// Each size uses the closest hand-drawn art at a whole-number scale, so every pixel stays square.
const APP_SIZES = [[art16, 16], [art24, 24], [art32, 32], [art24, 48], [art32, 64], [art32, 96], [art32, 128], [art32, 256]];
const FILE_SIZES = [[FILE16, 16], [fileArt32, 32], [FILE16, 48], [fileArt32, 64], [fileArt32, 128], [fileArt32, 256]];

const appIcon = () => ico(APP_SIZES.map(([art, size]) => iconImage(art, size)));
const fileIcon = () => ico(FILE_SIZES.map(([art, size]) => iconImage(art, size)));

/** Ordered (Bayer) dither between two colours, top to bottom: a pixel-art gradient. */
function ditherFill(img, top, bottom) {
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < img.h; y++) {
    const t = (y / (img.h - 1)) * 16;
    for (let x = 0; x < img.w; x++) setPx(img, x, y, bayer[(y & 3) * 4 + (x & 3)] < t ? bottom : top);
  }
}

function sidebar() {
  const img = canvas(164, 314);
  ditherFill(img, hex('#24262f'), hex('#121318'));
  const scale = 3;
  stamp(img, art32, Math.floor((164 - 32 * scale) / 2), 34, scale);
  textCentered(img, 'MAGINETIC', 150, 2, hex('#ffffff'));
  textCentered(img, 'PHOTO EDITING', 178, 1, hex('#9094a8'));
  textCentered(img, '& PIXEL ART', 189, 1, hex('#9094a8'));
  // A little palette strip, like the swatches panel.
  const sw = ['#ffb23f', '#ff6161', '#ff4fd8', '#c77dff', '#5aa9ff', '#62e08f', '#ffd84d', '#dfe1ea'];
  const size = 10;
  const gap = 4;
  const total = sw.length * size + (sw.length - 1) * gap;
  sw.forEach((c, i) => {
    const x = Math.floor((164 - total) / 2) + i * (size + gap);
    rect(img, x - 1, 271, size + 2, size + 2, hex('#07080b'));
    rect(img, x, 272, size, size, hex(c));
  });
  return img;
}

function header() {
  const img = canvas(150, 57, [255, 255, 255, 255]);
  const scale = 2;
  const ox = 150 - 24 * scale - 2;
  const oy = Math.floor((57 - 24 * scale) / 2);
  stamp(img, art24, ox, oy, scale);
  const label = 'MAGINETIC';
  text(img, label, ox - textWidth(label, 1) - 4, 25, 1, hex('#1c1d24'));
  return img;
}

const side = sidebar();
const head = header();
const files = {
  'icon.ico': appIcon(),
  'icon.png': png(iconImage(art32, 256)),
  'mgn.ico': fileIcon(),
  'installerSidebar.bmp': bmp(side),
  'installerHeader.bmp': bmp(head),
};
for (const [name, data] of Object.entries(files)) {
  fs.writeFileSync(path.join(out, name), data);
  console.log(`build/${name}  ${data.length.toLocaleString()} bytes`);
}
const favicon = png(iconImage(art32, 32));
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
fs.writeFileSync(path.join(root, 'public', 'favicon.png'), favicon);
console.log(`public/favicon.png  ${favicon.length.toLocaleString()} bytes`);

// `node scripts/gen-assets.mjs --preview <dir>` also writes PNG previews for checking the art.
const pi = process.argv.indexOf('--preview');
if (pi > 0 && process.argv[pi + 1]) {
  const dir = path.resolve(process.argv[pi + 1]);
  fs.mkdirSync(dir, { recursive: true });
  const sheet = canvas(16 + 24 + 32 + 48 + 64 + 96 + 128 + 256 + 9 * 8, 256 * 2 + 24, [120, 124, 140, 255]);
  let x = 8;
  // Top row: the app icon at each size. Bottom row: the file icon, where it has that size.
  for (const [art, size] of APP_SIZES) {
    const fileArt = FILE_SIZES.find(([, s]) => s === size)?.[0];
    const shown = [[iconImage(art, size), 8]];
    if (fileArt) shown.push([iconImage(fileArt, size), 256 + 16]);
    for (const [src, oy] of shown) {
      for (let y = 0; y < size; y++) for (let j = 0; j < size; j++) {
        const s = (y * size + j) * 4;
        if (src.data[s + 3]) setPx(sheet, x + j, oy + y, src.data.subarray(s, s + 4));
      }
    }
    x += size + 8;
  }
  fs.writeFileSync(path.join(dir, 'icons.png'), png(sheet));
  fs.writeFileSync(path.join(dir, 'sidebar.png'), png(side));
  fs.writeFileSync(path.join(dir, 'header.png'), png(head));
  console.log(`previews in ${dir}`);
}
