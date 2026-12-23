// Tag group commands, for Animation › Tag Group, the Command Palette and the timeline's menus: New Tag Group, Add to
// Group, Remove from Group, Tag Group Properties, Fold and Delete Group. The groups themselves: core/taggroups.ts.
import type { Doc, Tag, TagGroup } from '../core/doc';
import { OpError } from '../core/ops';
import { deleteTagGroup, foldTagGroup, removeFromTagGroup, tagsInRange } from '../core/taggroups';
import { addToGroupDialog, tagGroupDialog } from '../ui/dialogs/taggroups';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { selectedFrames } from './animation';
import { app } from './app';
import { item, type Command } from './commands';

/**
 * The tags a group command works on. With a run of frames selected: the tags wholly inside it, or `clicked` alone when
 * it was right-clicked outside them. Otherwise `clicked`, or the tag on the current frame.
 */
export function tagsForGrouping(d: Doc, clicked?: Tag | null): Tag[] {
  const sel = selectedFrames(d);
  if (sel.length > 1) {
    const inside = tagsInRange(d.tags, sel[0], sel[sel.length - 1]);
    if (clicked && !inside.some((t) => t.id === clicked.id)) return [clicked];
    if (inside.length) return inside;
  }
  const t = clicked ?? d.tagAt();
  return t ? [t] : [];
}

/** The group of the innermost tag on the current frame that is in one. */
export function currentGroup(d: Doc): TagGroup | null {
  const here = d.tags.filter((t) => t.group && d.frameIndex >= t.from && d.frameIndex <= t.to).sort((a, b) => a.to - a.from - (b.to - b.from));
  for (const t of here) {
    const g = d.tagGroups.find((x) => x.id === t.group);
    if (g) return g;
  }
  return null;
}

/** Why a tag group command is greyed out, for the Command Palette (see whyOff in actions.ts). */
export function tagGroupWhyOff(d: Doc, e: { label: string; path: string }): string | null {
  if (!/tag group/i.test(`${e.label} ${e.path}`)) return null;
  if (!d.tags.length) return 'make a tag first (Animation › New Tag).';
  if (/New Tag Group|Add to/.test(e.label) && !tagsForGrouping(d).length) return 'go to a tag’s frames, or select the frames of the tags to group.';
  if (/Add to/.test(e.label) && !d.tagGroups.length) return 'make a tag group first (New Tag Group).';
  if (/Remove from/.test(e.label)) return 'none of these tags is in a group.';
  if (!currentGroup(d)) return 'go to the frames of a tag in a group first.';
  return null;
}

/** Finishes the current tool, then runs fn, showing OpError messages (as op in actions.ts). */
function run(fn: (d: Doc) => unknown) {
  return async () => {
    const d = app.doc;
    if (!d) return;
    app.finishTool();
    try {
      await fn(d);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  };
}

const ids = (tags: Tag[]) => tags.map((t) => t.id);
const grouping = () => (app.doc ? tagsForGrouping(app.doc) : []);

export function tagGroupCommands(): Command[] {
  return [
    {
      id: 'anim.newTagGroup',
      label: 'New Tag Group…',
      icon: 'tag-group',
      enabled: () => grouping().length > 0,
      run: run((d) => tagGroupDialog(d, null, ids(tagsForGrouping(d)))),
    },
    {
      id: 'anim.addToTagGroup',
      label: 'Add to Tag Group…',
      enabled: () => !!app.doc?.tagGroups.length && grouping().length > 0,
      run: run((d) => addToGroupDialog(d, ids(tagsForGrouping(d)))),
    },
    {
      id: 'anim.removeFromTagGroup',
      label: 'Remove from Tag Group',
      enabled: () => grouping().some((t) => t.group),
      run: run((d) => removeFromTagGroup(d, ids(tagsForGrouping(d)))),
    },
    {
      id: 'anim.tagGroupProps',
      label: 'Tag Group Properties…',
      enabled: () => !!app.doc && !!currentGroup(app.doc),
      run: run((d) => {
        const g = currentGroup(d);
        return g && tagGroupDialog(d, g);
      }),
    },
    {
      id: 'anim.foldTagGroup',
      label: 'Fold Tag Group',
      enabled: () => !!app.doc && !!currentGroup(app.doc),
      checked: () => !!app.doc && !!currentGroup(app.doc)?.folded,
      run: run((d) => {
        const g = currentGroup(d);
        if (g) foldTagGroup(d, g.id, !g.folded);
      }),
    },
    {
      id: 'anim.deleteTagGroup',
      label: 'Delete Tag Group',
      enabled: () => !!app.doc && !!currentGroup(app.doc),
      run: run((d) => {
        const g = currentGroup(d);
        if (g) deleteTagGroup(d, g.id);
      }),
    },
  ];
}

/** Animation › Tag Group. */
export const tagGroupItems = (): MenuItem[] => [
  item('anim.newTagGroup'),
  item('anim.addToTagGroup'),
  item('anim.removeFromTagGroup'),
  { sep: true },
  item('anim.tagGroupProps'),
  item('anim.foldTagGroup'),
  item('anim.deleteTagGroup', { label: 'Delete Tag Group (keeps its tags)' }),
];
