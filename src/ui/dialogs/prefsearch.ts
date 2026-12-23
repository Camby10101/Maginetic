// The search box of Edit › Preferences, as in Aseprite 1.3.18: typing hides the settings that don't have every word
// typed in their label, their text and tooltips or their section's name, and the sections left with none.
import '../../styles/keymap.css';
import { h } from '../dom';

/** What a setting can be found by: its text, and the tooltips and names of the controls in it. */
function textOf(el: HTMLElement): string {
  const extra: string[] = [];
  for (const x of [el, ...el.querySelectorAll<HTMLElement>('[data-tip], [aria-label], [title], [placeholder]')]) {
    for (const v of [x.dataset.tip, x.dataset.tipSub, x.getAttribute('aria-label'), x.getAttribute('title'), x.getAttribute('placeholder')]) if (v) extra.push(v);
  }
  return `${el.textContent ?? ''} ${extra.join(' ')}`;
}

/**
 * Puts a search box at the top of a settings dialog's body. The body is read as it is when the search runs: each
 * `.form-section` heading starts a section, and every other element is a setting of the section above it, so settings
 * added to the dialog later are found too. Returns the box.
 */
export function addSettingsSearch(body: HTMLElement): HTMLInputElement {
  const input = h('input', {
    class: 'input wide prefs-search',
    type: 'text',
    spellcheck: false,
    autocomplete: 'off',
    placeholder: 'Search settings…',
    'aria-label': 'Search settings',
  });
  const none = h('div', { class: 'panel-empty prefs-none prefs-out' });
  body.prepend(input);
  body.append(none);
  input.addEventListener('input', () => {
    const q = input.value.trim();
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let heading: HTMLElement | null = null;
    let headingShown = false;
    let found = 0;
    const close = () => heading?.classList.toggle('prefs-out', !headingShown);
    for (const el of [...body.children] as HTMLElement[]) {
      if (el === input || el === none) continue;
      if (el.classList.contains('form-section')) {
        close();
        heading = el;
        headingShown = false;
        continue;
      }
      const text = `${heading?.textContent ?? ''} ${textOf(el)}`.toLowerCase();
      const hit = words.every((w) => text.includes(w));
      el.classList.toggle('prefs-out', !hit);
      if (hit) {
        headingShown = true;
        found++;
      }
    }
    close();
    none.textContent = `No settings match “${q}”.`;
    none.classList.toggle('prefs-out', found > 0);
  });
  return input;
}
