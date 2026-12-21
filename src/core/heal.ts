// Healing maths, CPU side: a push-pull membrane fill and a seamless clone built on it.

/**
 * Fills unknown pixels (known = 0) from the known ones with a push-pull pyramid:
 * smooth, boundary-driven and fast. `vals` holds `ch` channels per pixel.
 */
export function pushPull(vals: Float32Array, known: Float32Array, w: number, h: number, ch: number): Float32Array {
  // Level 0: weighted values (value * weight) and weights capped at 1.
  const levels: { v: Float32Array; wt: Float32Array; w: number; h: number }[] = [];
  let v = new Float32Array(w * h * ch);
  let wt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const k = known[i];
    wt[i] = k;
    for (let c = 0; c < ch; c++) v[i * ch + c] = vals[i * ch + c] * k;
  }
  levels.push({ v, wt, w, h });
  let cw = w;
  let chh = h;
  while (cw > 1 || chh > 1) {
    const nw = Math.max(1, (cw + 1) >> 1);
    const nh = Math.max(1, (chh + 1) >> 1);
    const nv = new Float32Array(nw * nh * ch);
    const nwt = new Float32Array(nw * nh);
    for (let y = 0; y < chh; y++) {
      const ny = y >> 1;
      for (let x = 0; x < cw; x++) {
        const nx = x >> 1;
        const si = y * cw + x;
        const di = ny * nw + nx;
        nwt[di] += wt[si];
        for (let c = 0; c < ch; c++) nv[di * ch + c] += v[si * ch + c];
      }
    }
    // normalise: keep the average, cap the weight at 1
    for (let i = 0; i < nw * nh; i++) {
      const s = nwt[i];
      if (s > 1) {
        for (let c = 0; c < ch; c++) nv[i * ch + c] /= s;
        nwt[i] = 1;
      }
    }
    v = nv;
    wt = nwt;
    cw = nw;
    chh = nh;
    levels.push({ v, wt, w: cw, h: chh });
  }
  // Pull: fill each level's gaps from the coarser level (bilinear upsampling).
  for (let l = levels.length - 2; l >= 0; l--) {
    const fine = levels[l];
    const coarse = levels[l + 1];
    const avgC = (i: number, c: number) => (coarse.wt[i] > 0 ? coarse.v[i * ch + c] / coarse.wt[i] : 0);
    for (let y = 0; y < fine.h; y++) {
      const fy = Math.min(coarse.h - 1, Math.max(0, (y - 0.5) / 2));
      const y0 = Math.floor(fy);
      const y1 = Math.min(coarse.h - 1, y0 + 1);
      const ty = fy - y0;
      for (let x = 0; x < fine.w; x++) {
        const i = y * fine.w + x;
        const wf = fine.wt[i];
        if (wf >= 1) continue;
        const fx = Math.min(coarse.w - 1, Math.max(0, (x - 0.5) / 2));
        const x0 = Math.floor(fx);
        const x1 = Math.min(coarse.w - 1, x0 + 1);
        const tx = fx - x0;
        const i00 = y0 * coarse.w + x0;
        const i01 = y0 * coarse.w + x1;
        const i10 = y1 * coarse.w + x0;
        const i11 = y1 * coarse.w + x1;
        for (let c = 0; c < ch; c++) {
          const up =
            (avgC(i00, c) * (1 - tx) + avgC(i01, c) * tx) * (1 - ty) + (avgC(i10, c) * (1 - tx) + avgC(i11, c) * tx) * ty;
          fine.v[i * ch + c] = fine.v[i * ch + c] + (1 - wf) * up;
        }
        fine.wt[i] = 1;
      }
    }
  }
  return levels[0].v;
}

/**
 * Seamless clone: inside the mask, result = src + smooth(dst - src) where the smooth
 * correction is interpolated from the pixels just outside the mask.
 * All arrays are RGBA bytes of a w x h region; mask is 0..1 per pixel.
 */
export function seamlessClone(dst: Uint8ClampedArray, src: Uint8ClampedArray, mask: Float32Array, w: number, h: number): Uint8ClampedArray {
  const n = w * h;
  const diff = new Float32Array(n * 4);
  const known = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (mask[i] > 0.02) continue;
    known[i] = 1;
    for (let c = 0; c < 4; c++) diff[i * 4 + c] = dst[i * 4 + c] - src[i * 4 + c];
  }
  const fill = pushPull(diff, known, w, h, 4);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 4; c++) out[i * 4 + c] = src[i * 4 + c] + fill[i * 4 + c];
  }
  return out;
}

/**
 * Picks a source offset for spot healing: the nearby patch whose surroundings best
 * match the surroundings of the hole. `img` is RGBA for the region (rw x rh).
 */
export function bestPatchOffset(
  img: Uint8ClampedArray,
  rw: number,
  rh: number,
  hole: { x: number; y: number; w: number; h: number },
  mask: (x: number, y: number) => number,
): { dx: number; dy: number } {
  const ring: number[] = [];
  const pad = 4;
  for (let y = hole.y - pad; y < hole.y + hole.h + pad; y++)
    for (let x = hole.x - pad; x < hole.x + hole.w + pad; x++) {
      if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
      if (mask(x, y) > 0.02) continue;
      let near = false;
      for (let dy = -pad; dy <= pad && !near; dy += 2) for (let dx = -pad; dx <= pad; dx += 2) if (mask(x + dx, y + dy) > 0.02) near = true;
      if (near) ring.push(x, y);
    }
  const size = Math.max(hole.w, hole.h);
  let best = { dx: size + 2, dy: 0 };
  let bestScore = Infinity;
  for (const dist of [1.1, 1.6, 2.2]) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const dx = Math.round(Math.cos(ang) * size * dist);
      const dy = Math.round(Math.sin(ang) * size * dist);
      // the source patch must lie inside the region and avoid the hole
      if (hole.x + dx - pad < 0 || hole.y + dy - pad < 0 || hole.x + hole.w + dx + pad > rw || hole.y + hole.h + dy + pad > rh) continue;
      let score = 0;
      let count = 0;
      for (let k = 0; k < ring.length; k += 2) {
        const x = ring[k];
        const y = ring[k + 1];
        const sx = x + dx;
        const sy = y + dy;
        if (mask(sx, sy) > 0.02) {
          score += 1e5;
          continue;
        }
        const i = (y * rw + x) * 4;
        const j = (sy * rw + sx) * 4;
        const dr = img[i] - img[j];
        const dg = img[i + 1] - img[j + 1];
        const db = img[i + 2] - img[j + 2];
        score += dr * dr + dg * dg + db * db;
        count++;
      }
      if (!count) continue;
      score /= count;
      // prefer closer patches slightly
      score *= 1 + dist * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = { dx, dy };
      }
    }
  }
  return best;
}
