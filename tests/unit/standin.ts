// A stand-in for the browser's 2D canvas (straight RGBA, no scaling or blending), enough for documents whose frames,
// cels and history are tested in Node. Colours are #rrggbb fills; drawImage copies opaque pixels over others.
import { beforeAll, vi } from 'vitest';
import { parseHex } from '../../src/core/color';

export class StandInImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    }
  }
}

class StandInContext {
  fillStyle = '#000000';
  globalCompositeOperation = 'source-over';
  globalAlpha = 1;
  imageSmoothingEnabled = false;
  constructor(readonly canvas: StandInCanvas) {}
  private at(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.canvas.width && y < this.canvas.height ? (y * this.canvas.width + x) * 4 : -1;
  }
  private each(x: number, y: number, w: number, h: number, fn: (k: number, i: number, j: number) => void) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = this.at(x + i, y + j);
        if (k >= 0) fn(k, i, j);
      }
    }
  }
  getImageData(x: number, y: number, w: number, h: number) {
    const out = new StandInImageData(w, h);
    this.each(x, y, w, h, (k, i, j) => out.data.set(this.canvas.px.subarray(k, k + 4), (j * w + i) * 4));
    return out;
  }
  putImageData(img: StandInImageData, x: number, y: number) {
    this.each(x, y, img.width, img.height, (k, i, j) => this.canvas.px.set(img.data.subarray((j * img.width + i) * 4, (j * img.width + i) * 4 + 4), k));
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const c = parseHex(String(this.fillStyle))!;
    this.each(x, y, w, h, (k) => this.canvas.px.set([c.r, c.g, c.b, 255], k));
  }
  clearRect(x: number, y: number, w: number, h: number) {
    this.each(x, y, w, h, (k) => this.canvas.px.fill(0, k, k + 4));
  }
  /** A whole image at (x, y), or a part of one at the same size. */
  drawImage(src: StandInCanvas, ...a: number[]) {
    if (a.length !== 2 && !(a.length === 8 && a[2] === a[6] && a[3] === a[7])) throw new Error('the stand-in canvas does not scale');
    const [sx, sy, w, h, x, y] = a.length === 2 ? [0, 0, src.width, src.height, a[0], a[1]] : a;
    const op = this.globalCompositeOperation;
    this.each(x, y, w, h, (k, i, j) => {
      const inside = sx + i >= 0 && sy + j >= 0 && sx + i < src.width && sy + j < src.height;
      const s = ((sy + j) * src.width + sx + i) * 4;
      const alpha = inside ? src.px[s + 3] : 0;
      if (op === 'destination-in') this.canvas.px[k + 3] = Math.round((this.canvas.px[k + 3] * alpha) / 255);
      else if (op === 'destination-out') this.canvas.px[k + 3] = Math.round((this.canvas.px[k + 3] * (255 - alpha)) / 255);
      else if (op === 'copy') this.canvas.px.set(inside ? src.px.subarray(s, s + 4) : [0, 0, 0, 0], k);
      else if (alpha) this.canvas.px.set(src.px.subarray(s, s + 4), k);
    });
  }
  setTransform() {}
  save() {}
  restore() {}
}

export class StandInCanvas {
  private w = 1;
  private h = 1;
  px = new Uint8ClampedArray(4);
  private ctx = new StandInContext(this);
  get width() {
    return this.w;
  }
  set width(v: number) {
    this.w = v;
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
  }
  get height() {
    return this.h;
  }
  set height(v: number) {
    this.h = v;
    this.px = new Uint8ClampedArray(this.w * this.h * 4);
  }
  getContext() {
    return this.ctx;
  }
}

/** Puts the stand-in canvas in place for a describe block's tests. */
export function standInCanvas() {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => new StandInCanvas() });
    vi.stubGlobal('ImageData', StandInImageData);
  });
}
