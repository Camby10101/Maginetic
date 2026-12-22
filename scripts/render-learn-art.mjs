// Renders the tutorial art (src/learn/art/*.json) to PNG contact sheets for checking by eye:
//   node scripts/render-learn-art.mjs <out folder> [name …]
// Each picture gets <name>.png: every frame side by side, enlarged, on a grey checkerboard, with the 1:1 strip
// above it. Layers are drawn bottom first with their opacity; shared layers show on every frame.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zlibSync } from 'fflate';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const artDir = join(root, 'src/learn/art');
const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/render-learn-art.mjs <out folder> [name …]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const only = new Set(process.argv.slice(3).map((n) => n.replace(/\.json$/, '')));

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(w, h, rgba) {
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length);
    const v = new DataView(b.buffer);
    v.setUint32(0, data.length);
    b.set(Buffer.from(type, 'ascii'), 4);
    b.set(data, 8);
    v.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length)));
    return b;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))]);
}

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** One frame of a picture as straight RGBA. */
function frameRGBA(art, f) {
  const { w, h } = art;
  const px = new Float32Array(w * h * 4);
  for (const layer of art.layers) {
    if (layer.visible === false) continue;
    const cel = layer.shared ? layer.cels[0] : layer.cels[f];
    if (!cel) continue;
    const op = layer.opacity ?? 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = cel[y]?.[x] ?? '.';
        if (ch === '.') continue;
        const [r, g, b] = hex(art.palette[ch]);
        const i = (y * w + x) * 4;
        const a = op;
        const da = px[i + 3];
        const oa = a + da * (1 - a);
        px[i] = (r * a + px[i] * da * (1 - a)) / oa;
        px[i + 1] = (g * a + px[i + 1] * da * (1 - a)) / oa;
        px[i + 2] = (b * a + px[i + 2] * da * (1 - a)) / oa;
        px[i + 3] = oa;
      }
    }
  }
  return px;
}

const files = readdirSync(artDir).filter((f) => f.endsWith('.json') && (!only.size || only.has(basename(f, '.json'))));
for (const file of files) {
  const art = JSON.parse(readFileSync(join(artDir, file), 'utf8'));
  const n = Math.max(1, art.frames?.length ?? 1);
  const k = art.w <= 24 && art.h <= 24 ? 10 : art.w <= 48 && art.h <= 48 ? 8 : art.w <= 96 ? 4 : 3;
  const gap = 8;
  const W = n * (art.w * k + gap) + gap;
  const H = art.h + gap * 2 + art.h * k + gap;
  const img = new Uint8Array(W * H * 4);
  // checkerboard
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const v = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 0x8a : 0x9c;
      img.set([v, v, v, 255], i);
    }
  }
  const put = (px, ox, oy, scale) => {
    for (let y = 0; y < art.h; y++) {
      for (let x = 0; x < art.w; x++) {
        const i = (y * art.w + x) * 4;
        const a = px[i + 3];
        if (!a) continue;
        for (let yy = 0; yy < scale; yy++) {
          for (let xx = 0; xx < scale; xx++) {
            const j = ((oy + y * scale + yy) * W + ox + x * scale + xx) * 4;
            for (let c = 0; c < 3; c++) img[j + c] = Math.round(px[i + c] * a + img[j + c] * (1 - a));
          }
        }
      }
    }
  };
  for (let f = 0; f < n; f++) {
    const px = frameRGBA(art, f);
    put(px, gap + f * (art.w + gap), gap, 1);
    put(px, gap + f * (art.w * k + gap), art.h + gap * 2, k);
  }
  const name = basename(file, '.json');
  writeFileSync(join(out, `${name}.png`), png(W, H, img));
  console.log(`${name}.png  ${art.w}×${art.h}, ${n} frame${n === 1 ? '' : 's'}, ×${k}`);
}
