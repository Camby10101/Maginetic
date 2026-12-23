// Tag group dialogs: New Tag Group and Tag Group Properties (name, colour, folded), Add to Group, and the Group choice
// in Tag Properties.
import { TAG_COLORS, type Doc, type Tag, type TagGroup } from '../../core/doc';
import { uid } from '../../core/events';
import { addToTagGroup, deleteTagGroup, groupColor, groupName, newTagGroup, tagRuns, tagsOfGroup, updateTagGroup } from '../../core/taggroups';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { checkbox, Dropdown } from '../widgets';

/** Colour chips to pick from, as in Tag Properties. */
function colorChips(value: string, onPick: (c: string) => void): HTMLElement {
  let on = value;
  const chips = h('div', { class: 'tag-colors' });
  const render = () =>
    chips.replaceChildren(
      ...TAG_COLORS.map((c) => {
        const b = h('button', { class: `tag-chip${c === on ? ' on' : ''}`, type: 'button', tabIndex: -1 });
        b.style.background = c;
        b.addEventListener('click', () => {
          on = c;
          onPick(c);
          render();
        });
        return b;
      }),
    );
  render();
  return chips;
}

/** "frames 1–4, 9–12" for a set of tags. */
export function framesText(tags: Tag[]): string {
  const runs = tagRuns(tags).map((r) => (r.from === r.to ? `${r.from + 1}` : `${r.from + 1}–${r.to + 1}`));
  return `frame${runs.length === 1 && !runs[0].includes('–') ? '' : 's'} ${runs.join(', ')}`;
}

/** The tags' names in a list for a sentence: "walk-down, attack-down and 2 more". */
export function tagList(tags: Tag[], most = 4): string {
  const n = tags.map((t) => `"${t.name}"`);
  if (n.length <= 1) return n.join('');
  if (n.length <= most) return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `${n.slice(0, most - 1).join(', ')} and ${n.length - most + 1} more`;
}

/**
 * Tag Group Properties for `group`; with no group, New Tag Group for the tags `ids`. Changes are one undo step; Delete
 * Group keeps the tags.
 */
export async function tagGroupDialog(d: Doc, group: TagGroup | null, ids: string[] = []): Promise<void> {
  const tags = group ? tagsOfGroup(d, group.id) : d.tags.filter((t) => ids.includes(t.id));
  if (!tags.length) return;
  const o = { name: group?.name ?? groupName(tags, d.tagGroups), color: group?.color ?? groupColor(d.tagGroups), folded: group?.folded ?? false };
  const dlg = new Dialog<'ok' | 'delete'>(group ? 'Tag Group Properties' : 'New Tag Group', { icon: 'tag-group', width: 400 });
  const name = h('input', { class: 'input', type: 'text', value: o.name, placeholder: 'down, left, attacks…', spellcheck: false, maxLength: 64 });
  name.style.width = '200px';
  const folded = checkbox('Folded', o.folded, (v) => (o.folded = v), 'Folded, the timeline shows one bar over the group’s frames in place of its tags.');
  dlg.add(
    row('Name', name),
    row('Color', colorChips(o.color, (c) => (o.color = c))),
    row('', folded.el),
    h('div', { class: 'form-hint' }, `${tags.length === 1 ? 'Tag' : `${tags.length} tags`}: ${tagList(tags)}, over ${framesText(tags)}.`),
  );
  if (group) dlg.button('Delete Group', 'delete', { left: true, danger: true });
  dlg.button('Cancel', null);
  dlg.button('OK', 'ok', { primary: true });
  const r = await dlg.open();
  if (!r) return;
  if (r === 'delete' && group) {
    deleteTagGroup(d, group.id);
    return;
  }
  const nm = name.value.trim() || o.name;
  if (!group) {
    newTagGroup(d, tags.map((t) => t.id), nm, o.color, o.folded);
    return;
  }
  updateTagGroup(d, group.id, { name: nm, color: o.color, folded: o.folded });
}

/** Add to Group: picks one of the document's groups for the tags `ids`. */
export async function addToGroupDialog(d: Doc, ids: string[]): Promise<void> {
  const tags = d.tags.filter((t) => ids.includes(t.id));
  if (!tags.length || !d.tagGroups.length) return;
  let pick = d.tagGroups.find((g) => tags.some((t) => t.group !== g.id))?.id ?? d.tagGroups[0].id;
  const dlg = new Dialog<boolean>('Add to Tag Group', { icon: 'tag-group', width: 380 });
  const which = new Dropdown<string>(d.tagGroups.map((g) => ({ value: g.id, label: g.name, swatch: g.color })), pick, (v) => (pick = v), 200);
  dlg.add(row('Group', which.el), h('div', { class: 'form-hint' }, `Moves ${tagList(tags)} into the group (out of any other).`));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return;
  addToTagGroup(d, ids, pick);
}

/** What the Group choice in Tag Properties decided: a group by id (none: undefined), and a group to make for it. */
export interface GroupChoice {
  group: string | undefined;
  newGroup?: TagGroup;
}

/**
 * The Group choice in Tag Properties: None, one of the document's groups, or New Group… with a name for it. `value()`
 * reads it when the dialog closes.
 */
export function groupPicker(d: Doc, tag: Tag | null): { el: HTMLElement; value: (tagName: string) => GroupChoice } {
  const NEW = '+new';
  let pick = tag?.group && d.tagGroups.some((g) => g.id === tag.group) ? tag.group : '';
  // the new group's name box is only there while New Group is picked, so the dialog's other text boxes stay its only ones
  const name = h('input', { class: 'input', type: 'text', spellcheck: false, maxLength: 64, placeholder: 'Group name' });
  name.style.width = '120px';
  let typed = false;
  name.addEventListener('input', () => (typed = true));
  const which = new Dropdown<string>(
    [{ value: '', label: 'None' }, ...d.tagGroups.map((g) => ({ value: g.id, label: g.name, swatch: g.color })), { value: NEW, label: 'New Group…', sep: true }],
    pick,
    (v) => {
      pick = v;
      if (v !== NEW) name.remove();
      else {
        el.append(name);
        if (!typed) name.value = groupName(tag ? [tag] : [], d.tagGroups);
        name.focus();
        name.select();
      }
    },
    150,
  );
  const el = h('span', { class: 'inline-group' }, which.el);
  which.el.dataset.tip = 'Tag group';
  which.el.dataset.tipSub = 'Groups fold into one row of the timeline, and sprite sheets can be split by them.';
  return {
    el,
    value: (tagName) => {
      if (pick !== NEW) return { group: pick || undefined };
      const g: TagGroup = { id: uid('G'), name: name.value.trim() || groupName([{ name: tagName }], d.tagGroups), color: groupColor(d.tagGroups), folded: false };
      return { group: g.id, newGroup: g };
    },
  };
}
