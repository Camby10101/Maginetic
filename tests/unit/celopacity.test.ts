import { describe, expect, it } from 'vitest';
import { celOpacityFromByte, celOpacityToByte } from '../../src/io/asedoc';
import { readAseprite, writeAseprite, type AseWriteInput } from '../../src/io/aseprite';

const fill = (w: number, h: number, c: number[]) => {
  const d = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(c, i * 4);
  return d;
};

const sprite = (o: Partial<AseWriteInput> = {}): AseWriteInput => ({
  width: 8,
  height: 8,
  frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
  layers: [{ name: 'Body', visible: true, opacity: 255, blend: 0 }],
  cels: [],
  tags: [],
  ...o,
});

describe('cel opacity in Aseprite files', () => {
  it('keeps each cel its own opacity, apart from the layer opacity and the pixels', () => {
    const red = fill(2, 2, [255, 0, 0, 255]);
    const back = readAseprite(
      writeAseprite(
        sprite({
          layers: [{ name: 'Body', visible: true, opacity: 200, blend: 0 }],
          cels: [
            { layer: 0, frame: 0, x: 1, y: 1, width: 2, height: 2, rgba: red, opacity: 255 },
            { layer: 0, frame: 1, x: 1, y: 1, width: 2, height: 2, rgba: red, opacity: 128 },
            { layer: 0, frame: 2, x: 1, y: 1, width: 2, height: 2, rgba: red, opacity: 0 },
          ],
        }),
      ),
    );
    expect(back.layers[0].opacity).toBe(200);
    expect(back.cels.map((c) => c.opacity)).toEqual([255, 128, 0]);
    // the pixels themselves stay fully opaque: the opacity is the cel's, not baked in
    expect([...back.cels[1].rgba.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
  });

  it('gives linked cels the opacity of the cel they share, as Aseprite does', () => {
    const back = readAseprite(
      writeAseprite(
        sprite({
          cels: [
            { layer: 0, frame: 0, x: 0, y: 0, width: 2, height: 2, rgba: fill(2, 2, [0, 0, 255, 255]), opacity: 64 },
            { layer: 0, frame: 1, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0, opacity: 64 },
            { layer: 0, frame: 2, x: 0, y: 0, width: 0, height: 0, rgba: new Uint8Array(0), linkTo: 0, opacity: 64 },
          ],
        }),
      ),
    );
    expect(back.cels.map((c) => [c.frame, c.opacity, c.linkedFrame])).toEqual([
      [0, 64, undefined],
      [1, 64, 0],
      [2, 64, 0],
    ]);
  });

  it('writes fully opaque cels when no opacity is given', () => {
    const back = readAseprite(writeAseprite(sprite({ cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 1, height: 1, rgba: fill(1, 1, [1, 2, 3, 255]) }] })));
    expect(back.cels[0].opacity).toBe(255);
  });

  it('turns opacity bytes into 0–1 and back without drift', () => {
    for (let b = 0; b <= 255; b++) expect(celOpacityToByte(celOpacityFromByte(b))).toBe(b);
    expect(celOpacityFromByte(255)).toBe(1);
    expect(celOpacityFromByte(0)).toBe(0);
    expect(celOpacityFromByte(Number.NaN)).toBe(1);
    expect(celOpacityToByte(undefined)).toBe(255);
    expect(celOpacityToByte(0.5)).toBe(128);
    expect(celOpacityToByte(2)).toBe(255);
    expect(celOpacityToByte(-1)).toBe(0);
  });
});
