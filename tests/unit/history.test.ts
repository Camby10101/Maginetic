import { describe, expect, it, vi } from 'vitest';
import { CompoundEntry, FnEntry, History, PixelEntry, type HistoryEntry } from '../../src/core/history';

function counter() {
  const state = { value: 0 };
  const step = (label: string, by: number, bytes = 0) =>
    new FnEntry(label, () => (state.value -= by), () => (state.value += by), bytes);
  return { state, step };
}

describe('History', () => {
  it('undoes and redoes in order', () => {
    const h = new History('Open');
    const { state, step } = counter();
    for (const n of [1, 2, 3]) {
      state.value += n;
      h.push(step(`+${n}`, n));
    }
    expect(state.value).toBe(6);
    h.undo();
    h.undo();
    expect(state.value).toBe(1);
    expect(h.canRedo).toBe(true);
    h.redo();
    expect(state.value).toBe(3);
    h.jumpTo(0);
    expect(state.value).toBe(0);
    h.jumpTo(3);
    expect(state.value).toBe(6);
  });

  it('drops the redo branch on a new edit', () => {
    const h = new History('Open');
    const { state, step } = counter();
    state.value += 1;
    h.push(step('a', 1));
    state.value += 2;
    h.push(step('b', 2));
    h.undo();
    state.value += 10;
    h.push(step('c', 10));
    expect(h.entries.map((e) => e.label)).toEqual(['a', 'c']);
    expect(h.canRedo).toBe(false);
  });

  it('trims to the step limit and the byte limit', () => {
    const h = new History('Open');
    h.limit = 3;
    const { step } = counter();
    for (let i = 0; i < 5; i++) h.push(step(String(i), 1));
    expect(h.entries.map((e) => e.label)).toEqual(['2', '3', '4']);
    expect(h.index).toBe(3);
    expect(h.trimmed).toBe(true);

    const b = new History('Open');
    b.byteLimit = 100;
    for (let i = 0; i < 4; i++) b.push(step(String(i), 1, 40));
    expect(b.entries.map((e) => e.label)).toEqual(['2', '3']);
  });

  it('merges entries that share a merge key', () => {
    const h = new History('Open');
    let moved = 0;
    const nudge = (): HistoryEntry => ({
      label: 'Nudge',
      bytes: 0,
      mergeKey: 'nudge',
      undo: () => (moved -= 1),
      redo: () => (moved += 1),
      mergeWith: () => true,
    });
    h.push(nudge());
    h.push(nudge());
    expect(h.entries.length).toBe(1);
    void moved;
  });

  it('notifies on change', () => {
    const h = new History('Open');
    const spy = vi.fn();
    h.onChange = spy;
    h.push(new FnEntry('x', () => {}, () => {}));
    h.undo();
    h.redo();
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

describe('CompoundEntry', () => {
  it('undoes its parts in reverse order', () => {
    const log: string[] = [];
    const part = (n: string) => new FnEntry(n, () => log.push(`undo ${n}`), () => log.push(`redo ${n}`), 5);
    const c = new CompoundEntry('Both', [part('a'), part('b')]);
    c.undo();
    c.redo();
    expect(log).toEqual(['undo b', 'undo a', 'redo a', 'redo b']);
    expect(c.bytes).toBe(10);
  });
});

describe('PixelEntry', () => {
  it('grows the target before writing, so redo works after a structural undo', () => {
    const calls: string[] = [];
    const target = {
      ensure: () => calls.push('ensure'),
      origin: () => ({ x: 10, y: 20 }),
      ctx: () => ({ putImageData: (_img: unknown, x: number, y: number) => calls.push(`put ${x},${y}`) }) as never,
      changed: () => calls.push('changed'),
    };
    const fake = (n: number) => ({ data: new Uint8ClampedArray(n) }) as unknown as ImageData;
    const e = new PixelEntry('Brush', target, { x: 15, y: 25, w: 2, h: 2 }, fake(16), fake(16));
    expect(e.bytes).toBe(32);
    e.undo();
    e.redo();
    expect(calls).toEqual(['ensure', 'put 5,5', 'changed', 'ensure', 'put 5,5', 'changed']);
  });
});
