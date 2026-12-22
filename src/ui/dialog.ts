// Modal dialogs: draggable pixel windows with Enter/Escape handling.
import { drag, h, type Child } from './dom';
import { icon } from './icons';
import { closeMenus, menuOpen } from './menu';

const stack: Dialog<any>[] = [];

export const dialogOpen = () => stack.length > 0;

export interface DialogOptions {
  width?: number;
  icon?: string;
  /** Darken the app behind the dialog (default true). */
  dim?: boolean;
  /** Extra class for the dialog box. */
  className?: string;
}

export class Dialog<T = string> {
  layer: HTMLDivElement;
  el: HTMLDivElement;
  body: HTMLDivElement;
  foot: HTMLDivElement;
  footLeft: HTMLDivElement;
  private resolve!: (v: T | null) => void;
  private done = false;
  private sizeWatch: ResizeObserver | null = null;
  readonly result: Promise<T | null>;
  /** Runs before the dialog closes; return false to keep it open. */
  beforeClose?: (v: T | null) => boolean | void;

  constructor(title: string, opts: DialogOptions = {}) {
    this.result = new Promise((r) => (this.resolve = r));
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1, dataset: { tip: 'Close' } }, icon('close'));
    closeBtn.addEventListener('click', () => this.close(null));
    const titleBar = h('div', { class: 'dialog-title' }, opts.icon ? icon(opts.icon) : null, h('span', { class: 'dt-text' }, title), closeBtn);
    this.body = h('div', { class: 'dialog-body' });
    this.footLeft = h('div', { class: 'left' });
    this.foot = h('div', { class: 'dialog-foot' }, this.footLeft);
    this.el = h('div', { class: `dialog ${opts.className ?? ''}`, role: 'dialog' }, titleBar, this.body, this.foot);
    if (opts.width) this.el.style.width = `${opts.width}px`;
    this.layer = h('div', { class: `modal-layer${opts.dim === false ? '' : ' dim'}` }, this.el);
    titleBar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button') || e.button !== 0) return;
      const r = this.el.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      drag(e, (ev) => {
        const x = Math.max(-r.width + 80, Math.min(innerWidth - 80, ev.clientX - dx));
        const y = Math.max(0, Math.min(innerHeight - 30, ev.clientY - dy));
        this.el.style.left = `${Math.round(x)}px`;
        this.el.style.top = `${Math.round(y)}px`;
      });
    });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  add(...children: Child[]) {
    for (const c of children) {
      if (c instanceof Node) this.body.appendChild(c);
      else if (c !== null && c !== undefined && c !== false) this.body.append(String(c));
    }
    return this;
  }

  /** Adds a footer button. Clicking closes with `value` unless `onClick` returns false. */
  button(label: string, value: T | null, o: { primary?: boolean; danger?: boolean; left?: boolean; onClick?: () => boolean | void } = {}) {
    const cls = ['btn', o.primary && 'primary', o.danger && 'danger'].filter(Boolean).join(' ');
    const b = h('button', { class: cls, type: 'button' }, label);
    if (o.primary) b.dataset.primary = '1';
    b.addEventListener('click', () => {
      if (o.onClick && o.onClick() === false) return;
      this.close(value);
    });
    (o.left ? this.footLeft : this.foot).appendChild(b);
    return b;
  }

  open(): Promise<T | null> {
    closeMenus();
    document.body.appendChild(this.layer);
    stack.push(this);
    const r = this.el.getBoundingClientRect();
    this.el.style.left = `${Math.round(Math.max(10, (innerWidth - r.width) / 2))}px`;
    this.el.style.top = `${Math.round(Math.max(10, (innerHeight - r.height) / 2.4))}px`;
    // a dialog whose content grows (the next page of a wizard, more fields) moves up rather than off the bottom
    this.sizeWatch = new ResizeObserver(() => this.keepInView());
    this.sizeWatch.observe(this.el);
    if (!this.focusFirst()) {
      this.el.tabIndex = -1;
      this.el.focus();
    }
    return this.result;
  }

  /**
   * Focuses the first field in `within` (default the whole body), otherwise the primary button (a choice in a group of
   * radio buttons is not a field), otherwise, when that is greyed out, the first group of choices. A wizard calls it when
   * it changes page. Returns false when there was nothing to focus.
   */
  focusFirst(within: HTMLElement = this.body): boolean {
    const usable = (el: HTMLElement) => !(el as HTMLInputElement).disabled && el.offsetParent !== null;
    const first = [...within.querySelectorAll<HTMLElement>('input:not([type=hidden]), textarea, [tabindex="0"]:not([role=radio])')].find(usable);
    const primary = this.foot.querySelector<HTMLButtonElement>('[data-primary]');
    const choice = [...within.querySelectorAll<HTMLElement>('[role=radio][tabindex="0"]')].find(usable);
    const target = first ?? (primary && !primary.disabled ? primary : null) ?? choice;
    target?.focus();
    return !!target;
  }

  close(v: T | null) {
    if (this.done) return;
    if (this.beforeClose && this.beforeClose(v) === false) return;
    this.done = true;
    this.sizeWatch?.disconnect();
    this.layer.remove();
    const i = stack.indexOf(this);
    if (i >= 0) stack.splice(i, 1);
    this.resolve(v);
  }

  get isOpen() {
    return !this.done;
  }

  /** Moves the dialog up when its bottom has gone past the window's (it never moves above the top). */
  private keepInView() {
    if (this.done) return;
    const r = this.el.getBoundingClientRect();
    if (r.bottom <= innerHeight - 10) return;
    this.el.style.top = `${Math.round(Math.max(10, innerHeight - 10 - r.height))}px`;
  }

  /** The dialog's controls that Tab can reach, in order. */
  private focusables(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')].filter(
      (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden',
    );
  }

  /** Keeps Tab and Shift+Tab inside the dialog. */
  trapTab(e: KeyboardEvent) {
    const items = this.focusables();
    e.preventDefault();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    items[next].focus();
  }

  private onKey(e: KeyboardEvent) {
    // Keys typed inside dialogs never reach the app's shortcuts.
    e.stopPropagation();
    if (stack[stack.length - 1] !== this) return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      this.trapTab(e);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.close(null);
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement && e.target.tabIndex >= 0 && e.target.getAttribute('role') !== 'radio')) {
      // mouse-only buttons (color chips, presets: tabIndex -1) keep focus after a click; Enter still means OK there,
      // and on a choice of a group of radio buttons, as in any form
      this.pressPrimary(e);
    }
  }

  /** Enter: the primary button, if it can be pressed. */
  pressPrimary(e: KeyboardEvent) {
    const primary = this.foot.querySelector<HTMLButtonElement>('[data-primary]');
    if (!primary || primary.disabled) return;
    e.preventDefault();
    // let a focused number field commit its value first
    (document.activeElement as HTMLElement | null)?.blur?.();
    primary.click();
  }
}

// Escape and Tab for dialogs whose focus left the dialog element.
window.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (!top.el.contains(e.target as Node)) {
    if (e.key === 'Escape') {
      e.preventDefault();
      top.close(null);
    } else if (e.key === 'Tab') top.trapTab(e);
    else if (e.key === 'Enter' && !menuOpen() && (e.target === document.body || e.target === document.documentElement)) top.pressPrimary(e);
    e.stopPropagation();
  }
}, true);

export async function confirmDialog(o: {
  title: string;
  message: string;
  ok?: string;
  cancel?: string;
  extra?: string;
  danger?: boolean;
  icon?: string;
}): Promise<'ok' | 'cancel' | 'extra'> {
  const d = new Dialog<'ok' | 'cancel' | 'extra'>(o.title, { icon: o.icon ?? 'warning' });
  d.add(h('div', { class: 'message' }, o.message));
  if (o.extra) d.button(o.extra, 'extra', { left: true });
  d.button(o.cancel ?? 'Cancel', 'cancel');
  d.button(o.ok ?? 'OK', 'ok', { primary: true, danger: o.danger });
  return (await d.open()) ?? 'cancel';
}

export async function alertDialog(title: string, message: string | Node, iconName = 'info') {
  const d = new Dialog<boolean>(title, { icon: iconName });
  d.add(typeof message === 'string' ? h('div', { class: 'message' }, message) : message);
  d.button('OK', true, { primary: true });
  await d.open();
}

export async function promptDialog(title: string, label: string, value: string, okLabel = 'OK'): Promise<string | null> {
  const d = new Dialog<string>(title, { width: 360 });
  const input = h('input', { class: 'input wide', type: 'text', value, spellcheck: false });
  d.add(h('div', { class: 'form-row' }, h('label', {}, label), input));
  d.button('Cancel', null);
  d.button(okLabel, '', { primary: true });
  const r = await d.open();
  return r === null ? null : input.value;
}

/** A labelled row for dialogs. */
export const row = (label: string, ...control: Child[]) => h('div', { class: 'form-row' }, h('label', {}, label), h('div', { class: 'row-ctl' }, ...control));
