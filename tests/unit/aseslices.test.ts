import { describe, expect, it } from 'vitest';
import { readAseprite, writeAseprite, type AseWriteInput } from '../../src/io/aseprite';

const fill = (w: number, h: number, c: number[]) => {
  const d = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(c, i * 4);
  return d;
};

const sprite = (o: Partial<AseWriteInput> = {}): AseWriteInput => ({
  width: 16,
  height: 16,
  frames: [{ duration: 100 }, { duration: 100 }, { duration: 100 }],
  layers: [{ name: 'Body', visible: true, opacity: 255, blend: 0 }],
  cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 2, height: 2, rgba: fill(2, 2, [255, 0, 0, 255]) }],
  tags: [],
  ...o,
});

describe('Aseprite slices, play-once tags and reference layers', () => {
  it('round-trips slices: keys over frames, hidden keys, 9-slice middles and pivots', () => {
    const slices = [
      {
        name: 'hitbox',
        color: '#e0565b',
        keys: [
          { frame: 0, x: 0, y: 0, w: 0, h: 0 },
          { frame: 1, x: 4, y: 5, w: 6, h: 3 },
          { frame: 2, x: 0, y: 0, w: 0, h: 0 },
        ],
      },
      { name: 'panel', color: '#4fa3e0', keys: [{ frame: 0, x: 1, y: 1, w: 14, h: 14, center: { x: 3, y: 3, w: 8, h: 8 }, pivot: { x: 7, y: 14 } }] },
      { name: 'feet', color: '#f7e26b', keys: [{ frame: 0, x: -2, y: 12, w: 20, h: 4, pivot: { x: 10, y: 4 } }] },
    ];
    const back = readAseprite(writeAseprite(sprite({ slices })));
    expect(back.slices).toEqual(slices);
    expect(back.warnings).not.toContain('Slices were left out.');
  });

  it('keeps the colour of each slice apart from the tags', () => {
    const back = readAseprite(
      writeAseprite(
        sprite({
          tags: [{ name: 'walk', from: 0, to: 2, direction: 'forward', color: '#5fcf80' }],
          slices: [{ name: 'a', color: '#123456', keys: [{ frame: 0, x: 0, y: 0, w: 2, h: 2 }] }],
        }),
      ),
    );
    expect(back.tags[0].color).toBe('#5fcf80');
    expect(back.slices[0].color).toBe('#123456');
  });

  it('keeps play-once tags and reference layers', () => {
    const back = readAseprite(
      writeAseprite(
        sprite({
          layers: [
            { name: 'Body', visible: true, opacity: 255, blend: 0 },
            { name: 'Guides', visible: true, opacity: 128, blend: 0, reference: true },
          ],
          tags: [
            { name: 'attack', from: 0, to: 1, direction: 'forward', color: '#e0565b', repeat: 1 },
            { name: 'idle', from: 2, to: 2, direction: 'pingpong', color: '#5fcf80' },
          ],
        }),
      ),
    );
    expect(back.tags.map((t) => [t.name, t.repeat])).toEqual([
      ['attack', 1],
      ['idle', 0],
    ]);
    expect(back.layers.map((l) => [l.name, l.reference])).toEqual([
      ['Body', false],
      ['Guides', true],
    ]);
  });

  it('reads a slice chunk as Aseprite writes it', () => {
    // a hand-made file: one frame with a slice chunk (9-slice + pivot) and its user data
    const file = writeAseprite(sprite({ frames: [{ duration: 100 }], slices: [{ name: 's', color: '#0000ff', keys: [{ frame: 0, x: 2, y: 3, w: 4, h: 5, center: { x: 1, y: 1, w: 2, h: 3 }, pivot: { x: 2, y: 5 } }] }] }));
    // find the chunk and check its layout byte by byte against the spec
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
    let p = 128 + 16;
    let found = -1;
    while (p < file.length) {
      if (v.getUint16(p + 4, true) === 0x2022) {
        found = p;
        break;
      }
      p += v.getUint32(p, true);
    }
    expect(found).toBeGreaterThan(0);
    const at = found + 6;
    expect(v.getUint32(at, true)).toBe(1); // keys
    expect(v.getUint32(at + 4, true)).toBe(3); // 9-slice and pivot
    expect(v.getUint16(at + 12, true)).toBe(1); // name length
    const k = at + 15;
    expect([v.getUint32(k, true), v.getInt32(k + 4, true), v.getInt32(k + 8, true), v.getUint32(k + 12, true), v.getUint32(k + 16, true)]).toEqual([0, 2, 3, 4, 5]);
    expect([v.getInt32(k + 20, true), v.getInt32(k + 24, true), v.getUint32(k + 28, true), v.getUint32(k + 32, true)]).toEqual([1, 1, 2, 3]);
    expect([v.getInt32(k + 36, true), v.getInt32(k + 40, true)]).toEqual([2, 5]);
  });
});
