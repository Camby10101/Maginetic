// User Data (as in Aseprite): the section Layer, Cel, Tag and Slice Properties share, and Layer Properties itself.
import type { Doc } from '../../core/doc';
import type { Layer } from '../../core/layer';
import { cleanUserData, sameUserData, type UserData } from '../../core/userdata';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { segmented } from '../widgets';

/**
 * The User Data rows: a text box (several lines) and a color, None or one picked. value() gives what they say,
 * undefined for nothing. A see-through color from an Aseprite file keeps its alpha until another is picked.
 */
export function userDataFields(data: UserData | null | undefined, onChange?: () => void): { els: HTMLElement[]; value: () => UserData | undefined } {
  const was = cleanUserData(data);
  const text = h('textarea', { class: 'input userdata-text', rows: 3, spellcheck: false, placeholder: 'Notes for scripts and game engines' });
  text.value = was?.text ?? '';
  text.style.width = '100%';
  text.style.resize = 'vertical';
  // Enter makes a new line here, not OK
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.stopPropagation();
  });
  text.addEventListener('input', () => onChange?.());
  let on = !!was?.color;
  let color = was?.color ?? '#4fa3e0';
  const input = h('input', { class: 'userdata-color', type: 'color', value: color.slice(0, 7) });
  input.style.width = '44px';
  input.style.height = '24px';
  input.style.padding = '0';
  input.style.opacity = on ? '1' : '0.4';
  const pick = segmented<boolean>([{ value: false, label: 'None' }, { value: true, label: 'Color' }], on, (v) => {
    on = v;
    input.style.opacity = on ? '1' : '0.4';
    onChange?.();
  });
  pick.el.classList.add('userdata-pick');
  input.addEventListener('input', () => {
    color = input.value;
    if (!on) {
      on = true;
      pick.set(true);
      input.style.opacity = '1';
    }
    onChange?.();
  });
  const head = h('div', { class: 'form-section' }, 'User Data');
  head.style.cssText = 'margin:10px 0 4px;font-weight:600;opacity:.8';
  return {
    els: [head, row('Text', text), row('Color', pick.el, input)],
    value: () => cleanUserData({ text: text.value, color: on ? color : undefined }),
  };
}

/** Layer Properties: the layer's name and its User Data, changed in one undoable step. */
export async function layerPropertiesDialog(d: Doc, l: Layer) {
  const name = h('input', { class: 'input wide', type: 'text', value: l.name, spellcheck: false, maxLength: 128 });
  const ud = userDataFields(l.data);
  const dlg = new Dialog<boolean>(l.kind === 'group' ? 'Group Properties' : 'Layer Properties', { icon: 'layers', width: 420 });
  dlg.add(row('Name', name), ...ud.els);
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  const ok = await dlg.open();
  if (!ok || !d.layers.includes(l)) return;
  const v = name.value.trim() || l.name;
  const data = ud.value() ?? null;
  const p: { name?: string; data?: UserData | null } = {};
  if (v !== l.name) p.name = v;
  if (!sameUserData(l.data, data)) p.data = data;
  if (p.name === undefined && p.data === undefined) return;
  d.updateProps(l, p, p.data === undefined ? 'Rename Layer' : 'Layer Properties');
}
