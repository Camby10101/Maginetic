// Tag groups: tidying, the timeline's rows, default names, and the document operations with frame inserts and
// deletes, Mirror Tag and undo. The documents run on a small stand-in for the browser's canvas (the pixels don't
// matter here, only frames and tags).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultPick, MOVES, planAnimations } from '../../src/app/character';
import { templateFrames } from '../../src/app/templates';
import { createDocument, settleTagGroups, type Doc, type Tag, type TagGroup } from '../../src/core/doc';
import {
  addToTagGroup,
  deleteTagGroup,
  foldTagGroup,
  groupName,
  layoutTagStrip,
  newTagGroup,
  removeFromTagGroup,
  tagRuns,
  tagsInRange,
  updateTagGroup,
} from '../../src/core/taggroups';

// ---------- a stand-in canvas: every drawing call does nothing ----------

class FakeImageData {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

class FakeCanvas {
  width = 300;
  height = 150;
  private ctx: unknown = new Proxy(
    {
      canvas: this,
      getImageData: (_x: number, _y: number, w: number, h: number) => new FakeImageData(w, h),
      createImageData: (w: number, h: number) => new FakeImageData(w, h),
    } as Record<string | symbol, unknown>,
    {
      get: (t, p) => (p in t ? t[p] : () => undefined),
      set: (t, p, v) => ((t[p] = v), true),
    },
  );
  getContext() {
    return this.ctx;
  }
}

const g = globalThis as unknown as Record<string, unknown>;
const saved = { document: g.document, ImageData: g.ImageData };
beforeAll(() => {
  g.document = { createElement: () => new FakeCanvas() };
  g.ImageData = FakeImageData;
});
afterAll(() => {
  g.document = saved.document;
  g.ImageData = saved.ImageData;
});

/** A document of `n` frames. */
function docOf(n: number): Doc {
  const d = createDocument('Test', 8, 8, 'transparent');
  for (let i = 1; i < n; i++) d.addFrame(false);
  d.history.clear('New');
  return d;
}

const tag = (id: string, from: number, to: number, group?: string): Tag => ({ id, name: id, from, to, color: '#e0565b', dir: 'forward', ...(group ? { group } : {}) });
const grp = (id: string, folded = false): TagGroup => ({ id, name: id, color: '#4fa3e0', folded });
/** The label of the step undo would take back. */
const lastStep = (d: Doc) => d.history.entries[d.history.index - 1]?.label;
const names = (d: Doc) => d.tags.map((t) => `${t.name}:${t.from}-${t.to}${t.group ? `@${d.tagGroups.find((x) => x.id === t.group)?.name}` : ''}`);

describe('tidying tag groups', () => {
  it('drops a group with no tags and a tag’s group that is gone', () => {
    const s = settleTagGroups([tag('a', 0, 1, 'G1'), tag('b', 2, 3, 'gone')], [grp('G1'), grp('G2')]);
    expect(s.groups.map((x) => x.id)).toEqual(['G1']);
    expect(s.tags[1]).not.toHaveProperty('group');
    expect(s.tags[0].group).toBe('G1');
  });
});

describe('the timeline’s tag rows', () => {
  it('lays tags out as before when there are no groups', () => {
    const l = layoutTagStrip([tag('a', 0, 3), tag('b', 2, 5), tag('c', 4, 6)], []);
    const row = (id: string) => l.items.find((it) => it.kind === 'tag' && it.tag.id === id)!.row;
    expect([row('a'), row('b'), row('c')]).toEqual([0, 1, 0]);
    expect(l.rows).toBe(2);
  });

  it('shows a folded group as one row, one bar per run of its frames', () => {
    const tags = [tag('walk', 0, 3, 'G'), tag('run', 4, 7, 'G'), tag('hit', 12, 13, 'G'), tag('idle', 8, 11)];
    const l = layoutTagStrip(tags, [grp('G', true)]);
    expect(l.rows).toBe(1);
    const head = l.items.find((it) => it.kind === 'group');
    expect(head && head.kind === 'group' && head.runs).toEqual([
      { from: 0, to: 7 },
      { from: 12, to: 13 },
    ]);
    // the group's tags are hidden; the tag in no group shares the row in the gap
    expect(l.items.filter((it) => it.kind === 'tag').map((it) => it.kind === 'tag' && it.tag.id)).toEqual(['idle']);
  });

  it('shows an unfolded group with its tags in the rows under it', () => {
    const l = layoutTagStrip([tag('walk', 0, 3, 'G'), tag('run', 4, 7, 'G'), tag('blink', 1, 2, 'G')], [grp('G')]);
    expect(l.rows).toBe(3);
    const rows = Object.fromEntries(l.items.map((it) => [it.kind === 'tag' ? it.tag.id : 'head', it.row]));
    expect(rows).toEqual({ head: 0, walk: 1, run: 1, blink: 2 });
  });

  it('lets groups whose frames take turns share rows', () => {
    // as New Character makes them: walk-down, walk-up, attack-down, attack-up
    const tags = [tag('walk-down', 0, 3, 'D'), tag('walk-up', 4, 7, 'U'), tag('attack-down', 8, 10, 'D'), tag('attack-up', 11, 13, 'U')];
    expect(layoutTagStrip(tags, [grp('D'), grp('U')]).rows).toBe(2);
    expect(layoutTagStrip(tags, [grp('D', true), grp('U', true)]).rows).toBe(1);
  });

  it('joins runs that touch or overlap', () => {
    expect(tagRuns([{ from: 4, to: 6 }, { from: 0, to: 3 }, { from: 9, to: 9 }, { from: 5, to: 8 }])).toEqual([{ from: 0, to: 9 }]);
    expect(tagRuns([{ from: 0, to: 1 }, { from: 3, to: 4 }])).toHaveLength(2);
  });
});

describe('names for new groups', () => {
  it('takes the direction the tags share', () => {
    expect(groupName([{ name: 'walk-down' }, { name: 'attack-down' }], [])).toBe('down');
    expect(groupName([{ name: 'idle-up-left' }, { name: 'walk-up-left' }], [])).toBe('up-left');
    expect(groupName([{ name: 'walk-down' }], [{ name: 'Down' }])).toBe('down 2');
  });

  it('numbers groups otherwise', () => {
    expect(groupName([{ name: 'idle' }, { name: 'walk' }], [])).toBe('Group 1');
    expect(groupName([{ name: 'walk-down' }, { name: 'walk-up' }], [{ name: 'Group 1' }])).toBe('Group 2');
  });

  it('finds the tags inside a run of frames', () => {
    const tags = [tag('a', 0, 3), tag('b', 2, 6), tag('c', 4, 5)];
    expect(tagsInRange(tags, 6, 0).map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(tagsInRange(tags, 0, 4).map((t) => t.id)).toEqual(['a']);
  });
});

describe('tag group operations', () => {
  function walkDoc() {
    const d = docOf(12);
    d.addTag(0, 3, 'walk-down');
    d.addTag(4, 7, 'walk-up');
    d.addTag(8, 11, 'attack-down');
    d.history.clear('New');
    return d;
  }
  const ids = (d: Doc, ...n: string[]) => n.map((x) => d.tags.find((t) => t.name === x)!.id);

  it('groups tags in one undo step, and undo and redo bring it back', () => {
    const d = walkDoc();
    const made = newTagGroup(d, ids(d, 'walk-down', 'attack-down'))!;
    expect(made.name).toBe('down');
    expect(names(d)).toEqual(['walk-down:0-3@down', 'walk-up:4-7', 'attack-down:8-11@down']);
    expect(lastStep(d)).toBe('New Tag Group');
    d.history.undo();
    expect(d.tagGroups).toHaveLength(0);
    expect(names(d)).toEqual(['walk-down:0-3', 'walk-up:4-7', 'attack-down:8-11']);
    d.history.redo();
    expect(names(d)).toEqual(['walk-down:0-3@down', 'walk-up:4-7', 'attack-down:8-11@down']);
  });

  it('moves tags between groups, and drops a group left empty', () => {
    const d = walkDoc();
    const down = newTagGroup(d, ids(d, 'walk-down'))!;
    const up = newTagGroup(d, ids(d, 'walk-up'))!;
    addToTagGroup(d, ids(d, 'walk-up', 'attack-down'), down.id);
    expect(d.tagGroups.map((x) => x.id)).toEqual([down.id]);
    expect(names(d)).toEqual(['walk-down:0-3@down', 'walk-up:4-7@down', 'attack-down:8-11@down']);
    d.history.undo();
    expect(d.tagGroups.map((x) => x.id)).toEqual([down.id, up.id]);
    removeFromTagGroup(d, ids(d, 'walk-down'));
    expect(d.tagGroups.map((x) => x.id)).toEqual([up.id]);
  });

  it('renames, recolours and folds a group, each as one step', () => {
    const d = walkDoc();
    const g1 = newTagGroup(d, ids(d, 'walk-down'))!;
    updateTagGroup(d, g1.id, { name: 'South', color: '#5fcf80' });
    foldTagGroup(d, g1.id, true);
    expect(d.tagGroups[0]).toMatchObject({ name: 'South', color: '#5fcf80', folded: true });
    expect(lastStep(d)).toBe('Fold Tag Group');
    d.history.undo();
    expect(d.tagGroups[0].folded).toBe(false);
    // a blank name keeps the old one, and nothing changed makes no step
    const before = lastStep(d);
    updateTagGroup(d, g1.id, { name: '  ' });
    expect(d.tagGroups[0].name).toBe('South');
    expect(lastStep(d)).toBe(before);
  });

  it('deletes a group but keeps its tags', () => {
    const d = walkDoc();
    const g1 = newTagGroup(d, ids(d, 'walk-down', 'walk-up'))!;
    deleteTagGroup(d, g1.id);
    expect(d.tagGroups).toHaveLength(0);
    expect(d.tags).toHaveLength(3);
    expect(d.tags.every((t) => !t.group)).toBe(true);
    d.history.undo();
    expect(names(d)).toEqual(['walk-down:0-3@Group 1', 'walk-up:4-7@Group 1', 'attack-down:8-11']);
  });

  it('keeps groups right when frames are inserted inside a grouped tag', () => {
    const d = walkDoc();
    newTagGroup(d, ids(d, 'walk-down', 'attack-down'));
    d.gotoFrame(1);
    d.addFrame();
    expect(names(d)).toEqual(['walk-down:0-4@down', 'walk-up:5-8', 'attack-down:9-12@down']);
    d.history.undo();
    expect(names(d)).toEqual(['walk-down:0-3@down', 'walk-up:4-7', 'attack-down:8-11@down']);
  });

  it('drops a group when deleting frames takes all its tags, and undo brings it back', () => {
    const d = walkDoc();
    newTagGroup(d, ids(d, 'walk-up'));
    d.deleteFrames([4, 5, 6, 7]);
    expect(d.tagGroups).toHaveLength(0);
    expect(names(d)).toEqual(['walk-down:0-3', 'attack-down:4-7']);
    d.history.undo();
    expect(names(d)).toEqual(['walk-down:0-3', 'walk-up:4-7@up', 'attack-down:8-11']);
  });

  it('drops a group when its last tag is deleted or leaves it in Tag Properties', () => {
    const d = walkDoc();
    const g1 = newTagGroup(d, ids(d, 'walk-up'))!;
    d.updateTag(ids(d, 'walk-up')[0], { group: undefined });
    expect(d.tagGroups).toHaveLength(0);
    d.history.undo();
    expect(d.tagGroups.map((x) => x.id)).toEqual([g1.id]);
    d.removeTag(ids(d, 'walk-up')[0]);
    expect(d.tagGroups).toHaveLength(0);
  });

  it('puts a tag into a new group in the same step as its other changes', () => {
    const d = walkDoc();
    const fresh: TagGroup = { id: 'Gnew', name: 'moves', color: '#f2a541', folded: false };
    d.updateTag(ids(d, 'walk-up')[0], { name: 'walk-north', group: fresh.id }, 'Tag Properties', fresh);
    expect(names(d)).toContain('walk-north:4-7@moves');
    d.history.undo();
    expect(d.tagGroups).toHaveLength(0);
    const t = d.addTag(0, 1, 'blink', { group: fresh.id }, { ...fresh });
    expect(t.group).toBe('Gnew');
    expect(d.tagGroups.map((x) => x.name)).toEqual(['moves']);
  });

  it('mirrors a tag into its own group, or into the group asked for', () => {
    const d = walkDoc();
    const down = newTagGroup(d, ids(d, 'walk-down'))!;
    const same = d.mirrorTag(ids(d, 'walk-down')[0], 'walk-down-mirrored')!;
    expect(same.group).toBe(down.id);
    const other = d.mirrorTag(ids(d, 'walk-down')[0], 'walk-down-2', 'h', { name: 'flipped' })!;
    expect(d.tagGroups.map((x) => x.name)).toEqual(['down', 'flipped']);
    expect(other.group).toBe(d.tagGroups[1].id);
    const none = d.mirrorTag(ids(d, 'walk-up')[0], 'walk-up-2', 'v', null)!;
    expect(none.group).toBeUndefined();
    d.history.undo();
    d.history.undo();
    expect(d.tagGroups.map((x) => x.name)).toEqual(['down']);
  });

  it('adds character moves into groups by name, making the ones missing', () => {
    const d = walkDoc();
    d.appendAnimations([
      { name: 'hurt-down', frames: 2, ms: 100, group: 'down' },
      { name: 'hurt-up', frames: 2, ms: 100, group: 'up' },
      { name: 'death', frames: 3, ms: 100 },
    ]);
    d.appendAnimations([{ name: 'dash-down', frames: 2, ms: 100, group: 'down' }]);
    expect(d.tagGroups.map((x) => x.name)).toEqual(['down', 'up']);
    expect(names(d).slice(3)).toEqual(['hurt-down:12-13@down', 'hurt-up:14-15@up', 'death:16-18', 'dash-down:19-20@down']);
    d.history.undo();
    d.history.undo();
    expect(d.tagGroups).toHaveLength(0);
  });
});

describe('New Character’s groups', () => {
  const move = (id: string) => MOVES.find((m) => m.id === id)!;

  it('puts each direction’s moves in a group named after it, and the rest in none', () => {
    const anims = planAnimations('top4', [defaultPick(move('walk'), 'top4'), defaultPick(move('death'), 'top4')]);
    expect(anims.map((a) => a.facing)).toEqual(['down', 'left', 'right', 'up', undefined]);
    expect(planAnimations('top8', [defaultPick(move('idle'), 'top8')])[1].facing).toBe('down-left');
    // side view and front-facing characters draw one direction: no groups
    expect(planAnimations('side', [defaultPick(move('walk'), 'side')])[0].facing).toBeUndefined();
  });

  it('makes a template’s groups with its tags', () => {
    const { tags, groups } = templateFrames({
      id: 'x',
      group: 'Characters',
      label: 'x',
      w: 8,
      h: 8,
      note: '',
      tags: [
        { name: 'walk-down', frames: 2, ms: 100, group: 'down' },
        { name: 'walk-up', frames: 2, ms: 100, group: 'up' },
        { name: 'attack-down', frames: 1, ms: 100, group: 'down' },
        { name: 'death', frames: 1, ms: 100 },
      ],
    });
    expect(groups.map((x) => x.name)).toEqual(['down', 'up']);
    expect(tags.map((t) => groups.find((x) => x.id === t.group)?.name)).toEqual(['down', 'up', 'down', undefined]);
  });
});
