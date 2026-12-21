// Node has no ImageData; the engine only reads width, height and data.
export function image(w: number, h: number, fill: [number, number, number, number] = [0, 0, 0, 0]): ImageData {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  return { width: w, height: h, data, colorSpace: 'srgb' } as unknown as ImageData;
}

export function setPixel(img: ImageData, x: number, y: number, rgba: [number, number, number, number]) {
  img.data.set(rgba, (y * img.width + x) * 4);
}

export function pixel(img: ImageData, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4;
  return [...img.data.subarray(i, i + 4)];
}
