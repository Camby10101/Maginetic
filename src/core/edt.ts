/**
 * Exact squared Euclidean distance transform (Felzenszwalb & Huttenlocher).
 * Returns, for every pixel, the squared distance to the nearest pixel where src === target.
 */
export function distanceTransform(src: Uint8Array, w: number, h: number, target = 1): Float32Array {
  const INF = 1e20;
  const n = w * h;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = src[i] === target ? 0 : INF;

  const size = Math.max(w, h);
  const f = new Float64Array(size);
  const dd = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);

  const dt1d = (len: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const dq = q - v[k];
      dd[q] = dq * dq + f[v[k]];
    }
  };

  // columns
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = out[y * w + x];
    dt1d(h);
    for (let y = 0; y < h; y++) out[y * w + x] = dd[y];
  }
  // rows
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = out[row + x];
    dt1d(w);
    for (let x = 0; x < w; x++) out[row + x] = dd[x];
  }
  return out;
}
