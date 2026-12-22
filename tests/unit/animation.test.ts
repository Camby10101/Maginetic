import { describe, expect, it } from 'vitest';
import { tagsAfterDelete, tagsAfterInsert, type Tag } from '../../src/core/doc';
import { History, type HistoryEntry } from '../../src/core/history';
import { nextFrame, playOrder } from '../../src/core/playback';

describe('playback order', () => {
  const walk = (from: number, to: number, dir: string, start: number, startDir: number, steps: number) => {
    const out: number[] = [];
    let s = { i: start, dir: startDir };
    for (let k = 0; k < steps; k++) {
      s = nextFrame(s.i, s.dir, { from, to, dir });
      out.push(s.i);
    }
    return out;
  };

  it('loops forward inside a range', () => {
    expect(walk(2, 4, 'forward', 2, 1, 5)).toEqual([3, 4, 2, 3, 4]);
  });

  it('loops backward when playing in reverse', () => {
    expect(walk(2, 4, 'reverse', 4, -1, 5)).toEqual([3, 2, 4, 3, 2]);
  });

  it('goes there and back for ping-pong without repeating the ends', () => {
    expect(walk(0, 3, 'pingpong', 0, 1, 8)).toEqual([1, 2, 3, 2, 1, 0, 1, 2]);
  });

  it('stays put on a one-frame range', () => {
    expect(walk(5, 5, 'forward', 5, 1, 3)).toEqual([5, 5, 5]);
    expect(walk(5, 5, 'pingpong', 5, 1, 3)).toEqual([5, 5, 5]);
  });

  it('lists one pass of frames for exports', () => {
    expect(playOrder([1, 2, 3], 'forward')).toEqual([1, 2, 3]);
    expect(playOrder([1, 2, 3], 'reverse')).toEqual([3, 2, 1]);
    expect(playOrder([1, 2, 3, 4], 'pingpong')).toEqual([1, 2, 3, 4, 3, 2]);
    expect(playOrder([1, 2], 'pingpong')).toEqual([1, 2]);
    expect(playOrder([7], 'pingpong')).toEqual([7]);
  });
});

describe('tags when frames come and go', () => {
  const tag = (name: string, from: number, to: number): Tag => ({ id: name, name, from, to, color: '#e0565b', dir: 'forward' });
  const span = (tags: Tag[]) => tags.map((t) => `${t.name}:${t.from}-${t.to}`);

  it('a frame added inside a tag makes it longer; tags after it move along', () => {
    const tags = [tag('idle', 0, 1), tag('walk', 2, 4), tag('jump', 5, 5)];
    expect(span(tagsAfterInsert(tags, 3))).toEqual(['idle:0-1', 'walk:2-5', 'jump:6-6']);
    // after the last frame of a tag: the new frame joins it
    expect(span(tagsAfterInsert(tags, 1))).toEqual(['idle:0-2', 'walk:3-5', 'jump:6-6']);
  });

  it('a deleted frame shortens its tag, and a tag left empty goes', () => {
    const tags = [tag('idle', 0, 1), tag('walk', 2, 4), tag('jump', 5, 5)];
    expect(span(tagsAfterDelete(tags, 3))).toEqual(['idle:0-1', 'walk:2-3', 'jump:4-4']);
    expect(span(tagsAfterDelete(tags, 5))).toEqual(['idle:0-1', 'walk:2-4']);
    expect(span(tagsAfterDelete(tags, 0))).toEqual(['idle:0-0', 'walk:1-3', 'jump:4-4']);
  });

  it('does not change the tags it was given', () => {
    const tags = [tag('walk', 2, 4)];
    tagsAfterInsert(tags, 2);
    tagsAfterDelete(tags, 2);
    expect(span(tags)).toEqual(['walk:2-4']);
  });
});

describe('history on animation frames', () => {
  /** A history wired to a fake frame cursor, logging where each undo and redo happens. */
  function setup() {
    let current = 'A';
    const log: string[] = [];
    const h = new History('Open');
    h.frameOf = () => current;
    h.gotoFrame = (id) => {
      current = id;
    };
    const entry = (label: string, mergeKey?: string): HistoryEntry => ({
      label,
      bytes: 0,
      mergeKey,
      mergeWith: () => true,
      undo: () => log.push(`undo ${label} on ${current}`),
      redo: () => log.push(`redo ${label} on ${current}`),
    });
    return { h, log, entry, go: (id: string) => (current = id), at: () => current };
  }

  it('stamps each change with the frame it was made on', () => {
    const { h, entry, go } = setup();
    const a = entry('paint');
    h.push(a);
    go('B');
    const b = entry('paint');
    h.push(b);
    expect([a.frame, b.frame]).toEqual(['A', 'B']);
  });

  it('undo and redo go back to the change\'s frame first', () => {
    const { h, log, entry, go, at } = setup();
    h.push(entry('one'));
    go('B');
    h.push(entry('two'));
    go('C');
    h.undo();
    h.undo();
    expect(log).toEqual(['undo two on B', 'undo one on A']);
    go('C');
    h.redo();
    expect(log.at(-1)).toBe('redo one on A');
    expect(at()).toBe('A');
    h.jumpTo(2);
    expect(log.at(-1)).toBe('redo two on B');
  });

  it('changes not tied to a frame stay where you are', () => {
    const { h, log, entry, go, at } = setup();
    const e = entry('new frame');
    e.frame = null;
    h.push(e);
    go('B');
    h.undo();
    expect(at()).toBe('B');
    expect(log).toEqual(['undo new frame on B']);
  });

  it('only merges small edits made on the same frame', () => {
    const { h, entry, go } = setup();
    h.push(entry('nudge', 'nudge'));
    h.push(entry('nudge', 'nudge'));
    expect(h.entries.length).toBe(1);
    go('B');
    h.push(entry('nudge', 'nudge'));
    expect(h.entries.length).toBe(2);
  });
});
