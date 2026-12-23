// Form controls drawn in the pixel style: sliders, number fields, dropdowns, checkboxes.
import { clamp } from '../core/geom';
import { readNumber } from '../core/numexpr';
import { drag, h } from './dom';
import { icon } from './icons';
import { openMenu, type MenuItem } from './menu';

export interface RangeOpts {
  min: number;
  max: number;
  step?: number;
  /** Logarithmic mapping for wide ranges such as brush size. */
  log?: boolean;
  value: number;
  decimals?: number;
  unit?: string;
  /** Called while dragging/typing. */
  onInput?: (v: number) => void;
  /** Called when the change is final (pointer released, Enter, blur). */
  onChange?: (v: number) => void;
}

const roundTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);
const fixFloat = (v: number) => Math.round(v * 1e6) / 1e6;

function toPos(o: RangeOpts, v: number) {
  if (o.log && o.min > 0) return Math.log(v / o.min) / Math.log(o.max / o.min);
  return (v - o.min) / (o.max - o.min || 1);
}
function fromPos(o: RangeOpts, t: number) {
  t = clamp(t, 0, 1);
  let v = o.log && o.min > 0 ? o.min * Math.pow(o.max / o.min, t) : o.min + t * (o.max - o.min);
  const step = o.step ?? (o.log ? 1 : 0);
  if (o.log && v > 100) v = Math.round(v);
  return fixFloat(clamp(roundTo(v, step), o.min, o.max));
}

export class Slider {
  el: HTMLDivElement;
  private fill: HTMLDivElement;
  private thumb: HTMLDivElement;
  value: number;

  constructor(private o: RangeOpts) {
    this.value = o.value;
    this.fill = h('div', { class: 'fill' });
    this.thumb = h('div', { class: 'thumb' });
    this.el = h('div', { class: 'slider', tabIndex: 0 }, h('div', { class: 'track' }), this.fill, this.thumb);
    if (this.zero > 0) {
      // ranges like -100..100 fill outwards from a notch at zero
      this.el.classList.add('bipolar');
      this.el.style.setProperty('--zero', `${this.zero * 100}%`);
    }
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.focus();
      this.el.classList.add('dragging');
      const r = this.el.getBoundingClientRect();
      const upd = (ev: PointerEvent) => this.input(fromPos(this.o, (ev.clientX - r.left) / r.width));
      upd(e);
      drag(e, upd, () => {
        this.el.classList.remove('dragging');
        this.o.onChange?.(this.value);
      });
    });
    this.el.addEventListener('keydown', (e) => {
      const step = (this.o.step ?? 1) * (e.shiftKey ? 10 : 1);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') this.input(clamp(fixFloat(this.value - step), this.o.min, this.o.max));
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') this.input(clamp(fixFloat(this.value + step), this.o.min, this.o.max));
      else return;
      e.preventDefault();
      e.stopPropagation();
      this.o.onChange?.(this.value);
    });
    this.render();
  }

  private input(v: number) {
    if (v === this.value) return;
    this.value = v;
    this.render();
    this.o.onInput?.(v);
  }

  set(v: number) {
    this.value = v;
    this.render();
  }

  /** Where zero sits along the track, for ranges that run from negative to positive (else 0). */
  private get zero() {
    const o = this.o;
    return !o.log && o.min < 0 && o.max > 0 ? toPos(o, 0) : 0;
  }

  private render() {
    const t = clamp(toPos(this.o, this.value), 0, 1);
    const z = this.zero;
    this.fill.style.left = `${Math.min(z, t) * 100}%`;
    this.fill.style.width = `${Math.abs(t - z) * 100}%`;
    this.thumb.style.left = `${t * 100}%`;
  }
}

export class NumberField {
  el: HTMLInputElement;
  value: number;

  constructor(private o: RangeOpts & { width?: number }) {
    this.value = o.value;
    this.el = h('input', { class: 'input num', type: 'text', spellcheck: false, inputMode: 'decimal' });
    if (o.width) this.el.style.width = `${o.width}px`;
    this.show();
    this.el.addEventListener('focus', () => {
      this.el.select();
      window.addEventListener('pointerdown', this.pressElsewhere, true);
    });
    this.el.addEventListener('keydown', (e) => {
      // Inside a dialog, Enter and Escape go on to it (OK / Cancel) once the field has its value.
      const inDialog = (e.key === 'Enter' || e.key === 'Escape') && !!this.el.closest('.dialog');
      if (!inDialog) e.stopPropagation();
      if (e.key === 'Enter') {
        this.commit();
        if (inDialog) return;
        this.el.select();
        e.preventDefault();
      } else if (e.key === 'Escape') {
        this.show();
        if (inDialog) return;
        this.el.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.stepBy((this.o.step ?? 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1));
        this.el.select();
      }
    });
    this.el.addEventListener('blur', () => {
      window.removeEventListener('pointerdown', this.pressElsewhere, true);
      this.commit();
    });
    this.el.addEventListener('wheel', (e) => {
      if (document.activeElement !== this.el) return;
      e.preventDefault();
      this.stepBy((this.o.step ?? 1) * (e.shiftKey ? 10 : 1) * (e.deltaY < 0 ? 1 : -1));
    }, { passive: false });
  }

  /**
   * A press anywhere else leaves the field first, so what was typed goes to what it was typed for. Graphs, handles,
   * scrub labels and layer rows act on the press itself, before the focus would move on (some keep it here): without
   * this they would pick another point, colour or layer first, and leaving the field afterwards would give the typed
   * number to that one, or undo what was dragged.
   */
  private pressElsewhere = (e: PointerEvent) => {
    if (document.activeElement !== this.el) {
      window.removeEventListener('pointerdown', this.pressElsewhere, true);
      return;
    }
    if (!(e.target instanceof Node && this.el.contains(e.target))) this.el.blur();
  };

  /** How many decimals the field shows. */
  private decimals() {
    return this.o.decimals ?? (this.o.step && this.o.step < 1 ? String(this.o.step).split('.')[1]?.length ?? 0 : 0);
  }

  private text() {
    return Number(this.value.toFixed(this.decimals())).toString();
  }

  private show() {
    this.el.value = this.text();
  }

  /**
   * What the box holds as a number: what was typed (a number or a sum such as 32*2, or +8 / -8 to change the value, see
   * readNumber), rounded as the field shows it, so 100/3 in a whole-number field is 33. Null when the text is no number.
   */
  private typed(): number | null {
    if (this.el.value === this.text()) return this.value;
    const v = readNumber(this.el.value, { current: this.value, negatives: this.o.min < 0 });
    if (v === null) return null;
    const k = 10 ** this.decimals();
    return Math.round(v * k) / k;
  }

  /** Applies what was typed; text that is no number gives the old value back. */
  private commit() {
    if (this.el.value === this.text()) return;
    const v = this.typed();
    if (v === null) return this.show();
    this.apply(v, true);
  }

  /** The arrow keys and the wheel step from what was typed, not from the value before it: 20 then Up gives 21. */
  private stepBy(step: number) {
    this.apply((this.typed() ?? this.value) + step, true);
  }

  /** Changes the range the value is kept in (the value itself changes on the next set or edit). */
  setRange(min: number, max: number) {
    this.o.min = min;
    this.o.max = max;
  }

  apply(v: number, final: boolean) {
    v = fixFloat(clamp(v, this.o.min, this.o.max));
    const changed = v !== this.value;
    this.value = v;
    this.show();
    if (changed) this.o.onInput?.(v);
    if (final && changed) this.o.onChange?.(v);
  }

  set(v: number) {
    // While the box has focus, what the user has typed into it wins; if they haven't typed, it follows the new value
    // (otherwise the old number would stay on show and be committed when the box loses focus).
    const focused = document.activeElement === this.el;
    if (focused && this.el.value !== this.text()) {
      this.value = v;
      return;
    }
    this.value = v;
    this.show();
    if (focused) this.el.select();
  }
}

/** Makes a label scrub its field horizontally (drag left/right to change the value). */
function scrubby(label: HTMLElement, getV: () => number, setV: (v: number, final: boolean) => void, o: RangeOpts) {
  label.classList.add('scrub');
  label.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = getV();
    const range = o.max - o.min;
    drag(
      e,
      (ev) => {
        const dx = ev.clientX - x0;
        let v: number;
        if (o.log && o.min > 0) v = fromPos(o, toPos(o, v0) + dx / 300);
        else v = v0 + dx * Math.max(o.step ?? 1, range / 400) * (ev.shiftKey ? 0.1 : 1);
        setV(fixFloat(clamp(roundTo(v, o.step ?? 0), o.min, o.max)), false);
      },
      () => setV(getV(), true),
    );
  });
}

/** Label + slider + number box, for dialogs and panels. */
export function sliderField(label: string, o: RangeOpts & { inputWidth?: number }) {
  let value = o.value;
  const slider = new Slider({
    ...o,
    onInput: (v) => {
      value = v;
      num.set(v);
      o.onInput?.(v);
    },
    onChange: (v) => o.onChange?.(v),
  });
  const num = new NumberField({
    ...o,
    width: o.inputWidth,
    onInput: (v) => {
      value = v;
      slider.set(v);
      o.onInput?.(v);
    },
    onChange: (v) => o.onChange?.(v),
  });
  const lab = h('label', {}, label);
  scrubby(lab, () => value, (v, final) => {
    if (v !== value) {
      value = v;
      slider.set(v);
      num.set(v);
      o.onInput?.(v);
    }
    if (final) o.onChange?.(value);
  }, o);
  // The unit slot is always there, so sliders line up between rows with and without a unit.
  const el = h('div', { class: 'form-row' }, lab, h('div', { class: 'slider-field' }, slider.el, num.el, h('span', { class: 'unit' }, o.unit ?? '')));
  return {
    el,
    get value() {
      return value;
    },
    set(v: number) {
      value = v;
      slider.set(v);
      num.set(v);
    },
  };
}

/** Compact control for the options bar: scrubby label, number box and a popup slider. */
export function numberControl(label: string, o: RangeOpts & { tip?: string; inputWidth?: number }) {
  let value = o.value;
  const num = new NumberField({
    ...o,
    width: o.inputWidth ?? 40,
    onInput: (v) => {
      value = v;
      o.onInput?.(v);
    },
    onChange: (v) => o.onChange?.(v),
  });
  const lab = h('span', { class: 'opt-label' }, label);
  scrubby(lab, () => value, (v, final) => {
    if (v !== value) {
      value = v;
      num.set(v);
      o.onInput?.(v);
    }
    if (final) o.onChange?.(value);
  }, o);
  const pop = h('button', { class: 'icon-btn opt-pop', tabIndex: -1 }, icon('chevron-down'));
  pop.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = num.el.getBoundingClientRect();
    const s = new Slider({
      ...o,
      value,
      onInput: (v) => {
        value = v;
        num.set(v);
        o.onInput?.(v);
      },
      onChange: (v) => o.onChange?.(v),
    });
    const box = h('div', { class: 'slider-pop' }, s.el);
    document.body.appendChild(box);
    box.style.left = `${Math.round(Math.min(innerWidth - 200, r.left - 10))}px`;
    box.style.top = `${Math.round(r.bottom + 4)}px`;
    const close = (ev: PointerEvent) => {
      if (box.contains(ev.target as Node)) return;
      box.remove();
      window.removeEventListener('pointerdown', close, true);
    };
    window.setTimeout(() => window.addEventListener('pointerdown', close, true));
  });
  const el = h('div', { class: 'opt', dataset: o.tip ? { tip: o.tip } : {} }, lab, num.el, o.unit ? h('span', { class: 'unit' }, o.unit) : null, pop);
  return {
    el,
    set(v: number) {
      value = v;
      num.set(v);
    },
  };
}

export interface Choice<T> {
  value: T;
  label: string;
  icon?: string;
  sep?: boolean;
  swatch?: string;
}

export class Dropdown<T> {
  el: HTMLButtonElement;
  private labelEl: HTMLSpanElement;
  value: T;

  constructor(private choices: Choice<T>[], value: T, private onChange: (v: T) => void, width?: number) {
    this.value = value;
    this.labelEl = h('span', { class: 'dd-label' });
    this.el = h('button', { class: 'dropdown', type: 'button' }, this.labelEl, icon('chevron-down'));
    if (width) this.el.style.width = `${width}px`;
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.open();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.open();
      }
    });
    this.render();
  }

  setChoices(choices: Choice<T>[]) {
    this.choices = choices;
    this.render();
  }

  private open() {
    const r = this.el.getBoundingClientRect();
    const items: MenuItem[] = [];
    let activeIndex = 0;
    for (const c of this.choices) {
      if (c.sep) items.push({ sep: true });
      if (c.value === this.value) activeIndex = items.length;
      items.push({ label: c.label, icon: c.icon, swatch: c.swatch, checked: c.value === this.value, action: () => this.pick(c.value) });
    }
    openMenu(items, r.left, r.bottom + 1, { minWidth: r.width, owner: this.el, activeIndex });
  }

  private pick(v: T) {
    this.value = v;
    this.render();
    this.onChange(v);
  }

  set(v: T) {
    this.value = v;
    this.render();
  }

  private render() {
    const c = this.choices.find((c) => c.value === this.value);
    this.labelEl.textContent = c ? c.label : String(this.value);
  }
}

export function checkbox(label: string, value: boolean, onChange: (v: boolean) => void, tip?: string) {
  let v = value;
  let off = false;
  const box = h('span', { class: 'box' });
  const el = h('label', { class: 'check', tabIndex: 0, dataset: tip ? { tip } : {} }, box, label);
  const render = () => {
    el.classList.toggle('on', v);
    box.replaceChildren(...(v ? [icon('check')] : []));
  };
  const toggle = () => {
    if (off) return;
    v = !v;
    render();
    onChange(v);
  };
  el.addEventListener('click', (e) => {
    e.preventDefault();
    toggle();
  });
  // Space toggles; Enter is left to the dialog (it means OK, and must not flip the box on the way)
  el.addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });
  render();
  return {
    el,
    set(nv: boolean) {
      v = nv;
      render();
    },
    /** Greys the box out (or brings it back): it can't be changed, and Tab passes over it. */
    disable(d = true) {
      off = d;
      el.classList.toggle('disabled', d);
      el.tabIndex = d ? -1 : 0;
      el.setAttribute('aria-disabled', String(d));
    },
  };
}

/**
 * A row of choices, one picked: a group of radio buttons. Tab reaches the picked choice and the arrow keys, Home and
 * End pick another, passing over disabled ones. Outside dialogs a click hands the keyboard straight back to the app's
 * shortcuts.
 */
export function segmented<T>(choices: { value: T; label?: string; icon?: string; tip?: string; key?: string }[], value: T, onChange: (v: T) => void) {
  let v = value;
  const pick = (i: number) => {
    v = choices[i].value;
    render();
    onChange(v);
  };
  const btns = choices.map((c, i) => {
    const b = h('button', { class: `btn small${c.icon && !c.label ? ' icon' : ''}`, type: 'button', role: 'radio', tabIndex: -1, dataset: c.tip ? { tip: c.tip, ...(c.key ? { tipKey: c.key } : {}) } : {} }, c.icon ? icon(c.icon) : null, c.label ?? null);
    if (c.icon && !c.label && c.tip) b.setAttribute('aria-label', c.tip);
    b.addEventListener('click', (e) => {
      pick(i);
      // arrows nudge and letters pick tools again, rather than moving between these choices
      if (e.detail > 0 && !el.closest('.dialog')) b.blur();
    });
    return b;
  });
  const el = h('div', { class: 'opt-group', role: 'radiogroup' }, btns);
  el.addEventListener('keydown', (e) => {
    const i = btns.indexOf(e.target as HTMLButtonElement);
    if (i < 0 || e.ctrlKey || e.altKey || e.metaKey) return;
    const n = btns.length;
    const k = e.key;
    const step = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
    if (!step && k !== 'Home' && k !== 'End') return;
    e.preventDefault();
    e.stopPropagation();
    // the choices to try, nearest first: arrows go round from this one, Home from the start and End from the end
    const all = [...btns.keys()];
    const order = step ? all.slice(1).map((d) => (i + step * d + n) % n) : k === 'Home' ? all : all.reverse();
    const j = order.find((t) => !btns[t].disabled);
    if (j === undefined) return;
    btns[j].focus();
    if (choices[j].value !== v) pick(j);
  });
  const render = () => {
    const at = choices.findIndex((c) => c.value === v);
    // one Tab stop for the whole group: the picked choice, or else the first one that can be picked
    const stop = at >= 0 && !btns[at].disabled ? at : Math.max(0, btns.findIndex((b) => !b.disabled));
    choices.forEach((_, i) => {
      btns[i].classList.toggle('on', i === at);
      btns[i].setAttribute('aria-checked', String(i === at));
      btns[i].tabIndex = i === stop ? 0 : -1;
    });
  };
  render();
  return {
    el,
    set(nv: T) {
      v = nv;
      render();
    },
    /** Greys out a choice (or brings it back): clicks, Tab and the arrow keys pass over it. */
    disable(value: T, off = true) {
      const i = choices.findIndex((c) => c.value === value);
      if (i >= 0) btns[i].disabled = off;
      render();
    },
  };
}

/** A toggle button with an icon. */
export function toggleButton(iconName: string, value: boolean, onChange: (v: boolean) => void, tip: string, key?: string) {
  let v = value;
  const el = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1, dataset: { tip, ...(key ? { tipKey: key } : {}) } }, icon(iconName));
  const render = () => el.classList.toggle('on', v);
  el.addEventListener('click', () => {
    v = !v;
    render();
    onChange(v);
  });
  render();
  return {
    el,
    set(nv: boolean) {
      v = nv;
      render();
    },
  };
}

export function button(label: string, onClick: () => void, opts: { primary?: boolean; danger?: boolean; small?: boolean; icon?: string; tip?: string } = {}) {
  const cls = ['btn', opts.primary && 'primary', opts.danger && 'danger', opts.small && 'small'].filter(Boolean).join(' ');
  const b = h('button', { class: cls, type: 'button', dataset: opts.tip ? { tip: opts.tip } : {} }, opts.icon ? icon(opts.icon) : null, label || null);
  b.addEventListener('click', onClick);
  return b;
}

export function iconButton(name: string, tip: string, onClick: (e: MouseEvent) => void, key?: string) {
  // the tip names it for screen readers too, as it has no words of its own
  const b = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1, 'aria-label': tip, dataset: { tip, ...(key ? { tipKey: key } : {}) } }, icon(name));
  b.addEventListener('click', onClick);
  return b;
}
