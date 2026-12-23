// The timeline's tag groups: a group's bars in the tag rows (one over each run of its frames, with a fold arrow), and
// the group items of a tag's right-click menu. The rows themselves come from layoutTagStrip (core/taggroups.ts).
import { goFrame, selectedFrames, selectFrames } from '../app/animation';
import { tagsForGrouping } from '../app/taggroups';
import type { Doc, Tag } from '../core/doc';
import { addToTagGroup, deleteTagGroup, foldTagGroup, groupOf, removeFromTagGroup, type StripItem } from '../core/taggroups';
import { framesText, tagGroupDialog, tagList } from './dialogs/taggroups';
import { h } from './dom';
import { contextMenu, type MenuItem } from './menu';

import '../styles/taggroups.css';

/** Selects frames a..b, or with Shift adds them to the selected run, and makes sure the current frame is in it. */
export function selectRun(d: Doc, a: number, b: number, extend: boolean) {
  if (extend) {
    const sel = selectedFrames(d);
    a = Math.min(a, sel[0]);
    b = Math.max(b, sel[sel.length - 1]);
  }
  selectFrames(d, a, b);
  if (d.frameIndex < a || d.frameIndex > b) goFrame(a);
}

/** A group's bars: one over each run of its tags' frames, on the group's row. */
export function groupBars(d: Doc, it: Extract<StripItem, { kind: 'group' }>, cell: number, rowH: number, changed: () => void): HTMLElement[] {
  const g = it.group;
  const tip = `Tag group "${g.name}": ${tagList(it.tags)}, over ${framesText(it.tags)}${g.folded ? ' (folded)' : ''}`;
  return it.runs.map((run) => {
    // folded, a bar counts the tags it stands for (when it is more than one)
    const inRun = it.tags.filter((t) => t.from >= run.from && t.to <= run.to).length;
    // an arrowhead drawn like the tags' play marks: right when folded, down when open
    const fold = h('span', { class: 'tl-group-fold', dataset: { tip: g.folded ? 'Unfold: show the group’s tags' : 'Fold: one bar for the group' } }, h('i', { class: g.folded ? 'r' : 'd' }));
    const bar = h(
      'div',
      { class: `tl-tag tl-group${g.folded ? ' folded' : ''}`, dataset: { tip, tipSub: 'Click: select · Double-click: properties · Arrow: fold or unfold' } },
      fold,
      h('span', { class: 'tl-tag-name' }, g.name),
      g.folded && inRun > 1 ? h('span', { class: 'tl-group-count' }, `${inRun}`) : null,
    );
    bar.style.left = `${run.from * cell + 1}px`;
    bar.style.width = `${(run.to - run.from + 1) * cell - 3}px`;
    bar.style.top = `${it.row * rowH}px`;
    bar.style.setProperty('--tag', g.color);
    fold.addEventListener('click', (e) => {
      e.stopPropagation();
      foldTagGroup(d, g.id, !g.folded);
    });
    // a double-click on the arrow folds twice; it doesn't open the properties
    fold.addEventListener('dblclick', (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      selectRun(d, run.from, run.to, e.shiftKey);
      changed();
    });
    bar.addEventListener('dblclick', () => void tagGroupDialog(d, g));
    bar.addEventListener('contextmenu', (e) =>
      contextMenu(e, [
        { label: g.folded ? 'Unfold Tag Group' : 'Fold Tag Group', icon: g.folded ? 'chevron-down' : 'chevron-right', action: () => foldTagGroup(d, g.id, !g.folded) },
        { label: 'Tag Group Properties…', icon: 'tag-group', action: () => void tagGroupDialog(d, g) },
        { label: 'Select the Group’s Frames', action: () => (selectRun(d, it.runs[0].from, it.runs[it.runs.length - 1].to, false), changed()) },
        { sep: true },
        { label: 'Delete Group (keeps its tags)', icon: 'trash', action: () => deleteTagGroup(d, g.id) },
      ]),
    );
    return bar;
  });
}

/** The tag group items of a tag's right-click menu. */
export function tagGroupMenu(d: Doc, t: Tag): MenuItem[] {
  const tags = tagsForGrouping(d, t);
  const ids = tags.map((x) => x.id);
  const many = tags.length > 1 ? ` (${tags.length} tags)` : '';
  const own = groupOf(d, t);
  const others = d.tagGroups.filter((g) => tags.some((x) => x.group !== g.id));
  return [
    { sep: true },
    { label: `New Tag Group…${many}`, icon: 'tag-group', action: () => void tagGroupDialog(d, null, ids) },
    {
      label: `Add to Group${many}`,
      disabled: !others.length,
      submenu: () => others.map((g) => ({ label: g.name, swatch: g.color, action: () => addToTagGroup(d, ids, g.id) })),
    },
    { label: own ? `Remove from "${own.name}"` : 'Remove from Group', disabled: !tags.some((x) => x.group), action: () => removeFromTagGroup(d, ids) },
  ];
}
