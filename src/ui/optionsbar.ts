// The options bar: shows the active tool's settings, built from its OptSpec list.
import type { App } from '../app/app';
import { saveSettings, settings, type Symmetry } from '../app/settings';
import type { OptSpec, Tool } from '../tools/tool';
import { h, replace } from './dom';
import { icon } from './icons';
import { openMenu } from './menu';
import { checkbox, Dropdown, numberControl, segmented, toggleButton } from './widgets';

const SYMMETRY: { value: Symmetry; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'vertical', label: 'Mirror Left / Right' },
  { value: 'horizontal', label: 'Mirror Top / Bottom' },
  { value: 'both', label: 'Four-way' },
  { value: 'diagonal', label: 'Mirror Top Right / Bottom Left' },
  { value: 'antidiagonal', label: 'Mirror Top Left / Bottom Right' },
  { value: 'diagonals', label: 'Both Diagonals' },
  { value: 'eight', label: 'Eight-way' },
];

export class OptionsBar {
  el: HTMLDivElement;
  private setters = new Map<string, (v: any) => void>();
  private signature = '';
  private symmetry: HTMLButtonElement | null = null;

  constructor(private app: App) {
    this.el = h('div', { class: 'optionsbar' });
    // narrow windows: the bar scrolls sideways with the wheel and fades at the cut edge
    this.el.addEventListener(
      'wheel',
      (e) => {
        if (this.el.scrollWidth <= this.el.clientWidth || (e.target as HTMLElement).closest('input')) return;
        e.preventDefault();
        this.el.scrollLeft += e.deltaY || e.deltaX;
      },
      { passive: false },
    );
    this.el.addEventListener('scroll', () => this.markOverflow());
    new ResizeObserver(() => this.markOverflow()).observe(this.el);
    app.events.on('tool', () => this.render());
    app.events.on('options', (id) => {
      if (id !== this.app.tool.id) return;
      // options can change shape (a select that shows other fields): rebuild then
      if (this.sig(this.app.tool) !== this.signature) this.render();
      else this.sync();
    });
    app.events.on('doc', () => this.render());
    app.events.on('settings', () => this.syncSymmetry());
    this.render();
  }

  private sig(t: Tool) {
    return t.id + '|' + t.options().map((o) => o.type + ('key' in o ? `:${o.key}` : '')).join(',');
  }

  private sync() {
    const t = this.app.tool;
    for (const [k, set] of this.setters) set(t.opts[k]);
    this.syncSymmetry();
  }

  private syncSymmetry() {
    const b = this.symmetry;
    if (!b) return;
    const on = settings.symmetry !== 'off';
    b.classList.toggle('on', on);
    b.dataset.tip = `Symmetry: ${SYMMETRY.find((m) => m.value === settings.symmetry)?.label ?? 'Off'}`;
    b.dataset.tipSub = 'Mirror strokes across the canvas center';
  }

  private change(t: Tool, key: string, v: unknown) {
    if (t.opts[key] === v) return;
    t.opts[key] = v;
    t.optionChanged(key);
    saveSettings();
    this.app.events.emit('options', t.id);
  }

  render() {
    const t = this.app.tool;
    if (!t) return;
    this.setters.clear();
    this.signature = this.sig(t);
    const badge = h('div', { class: 'tool-badge' }, icon(t.icon), h('span', {}, t.name));
    const parts: HTMLElement[] = [badge];
    for (const o of t.options()) {
      const el = this.control(t, o);
      if (el) parts.push(el);
    }
    if (t.paints) {
      const btn = h('button', { class: 'icon-btn sym-btn', type: 'button', tabIndex: -1 }, icon('symmetry'), icon('chevron-down'));
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const r = btn.getBoundingClientRect();
        openMenu(
          SYMMETRY.map((m) => ({
            label: m.label,
            checked: settings.symmetry === m.value,
            action: () => {
              settings.symmetry = m.value;
              saveSettings();
              this.app.events.emit('settings', undefined);
              this.app.events.emit('options', t.id);
            },
          })),
          Math.min(r.left, innerWidth - 220),
          r.bottom + 1,
          { owner: btn, minWidth: 200 },
        );
      });
      this.symmetry = btn;
      this.syncSymmetry();
      parts.push(h('div', { class: 'opt-spacer' }), btn);
    } else this.symmetry = null;
    replace(this.el, parts);
    this.el.scrollLeft = 0;
    this.markOverflow();
  }

  private markOverflow() {
    const e = this.el;
    e.classList.toggle('cut-right', e.scrollLeft + e.clientWidth < e.scrollWidth - 1);
    e.classList.toggle('cut-left', e.scrollLeft > 0);
  }

  private control(t: Tool, o: OptSpec): HTMLElement | null {
    switch (o.type) {
      case 'sep':
        return h('div', { class: 'opt-sep' });
      case 'spacer':
        return h('div', { class: 'opt-spacer' });
      case 'custom':
        return o.render();
      case 'number': {
        const c = numberControl(o.label, {
          min: o.min,
          max: o.max,
          step: o.step,
          log: o.log,
          unit: o.unit,
          tip: o.tip,
          inputWidth: o.width,
          value: Number(t.opts[o.key] ?? o.min),
          onInput: (v) => this.change(t, o.key, v),
        });
        this.setters.set(o.key, (v) => c.set(Number(v)));
        return c.el;
      }
      case 'check': {
        const c = checkbox(o.label, !!t.opts[o.key], (v) => this.change(t, o.key, v), o.tip);
        this.setters.set(o.key, (v) => c.set(!!v));
        return c.el;
      }
      case 'toggle': {
        const c = toggleButton(o.icon, !!t.opts[o.key], (v) => this.change(t, o.key, v), o.tip);
        this.setters.set(o.key, (v) => c.set(!!v));
        return c.el;
      }
      case 'select': {
        const d = new Dropdown<string>(o.options.map((x) => ({ value: x.value, label: x.label, sep: x.sep })), String(t.opts[o.key]), (v) => this.change(t, o.key, v), o.width);
        this.setters.set(o.key, (v) => d.set(String(v)));
        return h('div', { class: 'opt', dataset: o.tip ? { tip: o.tip } : {} }, o.label ? h('span', { class: 'opt-label' }, o.label) : null, d.el);
      }
      case 'seg': {
        const s = segmented(o.options, t.opts[o.key], (v) => this.change(t, o.key, v));
        this.setters.set(o.key, (v) => s.set(v));
        return h('div', { class: 'opt' }, o.label ? h('span', { class: 'opt-label' }, o.label) : null, s.el);
      }
    }
  }
}
