// Popup menus with submenus and keyboard navigation (menubar, dropdowns, context menus).
import { fmtKey, h, reveal } from './dom';
import { icon } from './icons';

export interface MenuItem {
  label?: string;
  key?: string;
  /** The command the item runs, when item() made it from one (Edit › Keyboard Shortcuts files commands by their menus). */
  command?: string;
  icon?: string;
  swatch?: string;
  /**
   * A picture shown in a bigger box in place of the check (brushes): a checked item keeps its picture, ringed, and
   * shows its check at the end of the row.
   */
  thumb?: () => HTMLElement;
  checked?: boolean | (() => boolean);
  disabled?: boolean | (() => boolean);
  hidden?: boolean | (() => boolean);
  action?: () => void;
  submenu?: MenuItem[] | (() => MenuItem[]);
  sep?: boolean;
}

export interface MenuOptions {
  minWidth?: number;
  onClose?: () => void;
  /** Called with -1/+1 when left/right is pressed on a root item without a submenu (menubar switching). */
  onNavigate?: (dir: number) => void;
  /** Element whose mousedown should not close the menu (the button that opened it). */
  owner?: HTMLElement;
  /** Index of the item to highlight first (dropdowns highlight the current value). */
  activeIndex?: number;
}

const val = <T,>(v: T | (() => T) | undefined, d: T): T => (v === undefined ? d : typeof v === 'function' ? (v as () => T)() : v);

let root: Popup | null = null;

class Popup {
  el: HTMLDivElement;
  rows: (HTMLElement | null)[] = [];
  items: MenuItem[];
  active = -1;
  child: Popup | null = null;
  private hoverTimer: number | undefined;

  /**
   * Rows act on pointerup only once the pointer has moved or been pressed in the menu: a list that opens over
   * the button that opened it (a long dropdown) must not take the release of that same click as a choice.
   */
  private armed = false;
  private start: { x: number; y: number } | null = null;

  constructor(items: MenuItem[], public parent: Popup | null, private opts: MenuOptions) {
    this.items = items.filter((it) => !val(it.hidden, false));
    // collapse leading, trailing and doubled separators
    this.items = this.items.filter((it, i, arr) => !it.sep || (i > 0 && i < arr.length - 1 && !arr[i - 1].sep));
    this.el = h('div', { class: 'menu', role: 'menu' });
    if (opts.minWidth) this.el.style.minWidth = `${opts.minWidth}px`;
    this.items.forEach((it, i) => {
      if (it.sep) {
        this.el.appendChild(h('div', { class: 'menu-sep' }));
        this.rows.push(null);
        return;
      }
      const disabled = val(it.disabled, false);
      const checked = val(it.checked, false);
      const row = h(
        'div',
        { class: `menu-item${disabled ? ' disabled' : ''}${it.thumb ? ' has-thumb' : ''}`, role: 'menuitem' },
        it.thumb
          ? h('span', { class: `mi-thumb${checked ? ' on' : ''}` }, it.thumb())
          : h('span', { class: 'mi-check' }, checked ? icon('check') : it.icon ? icon(it.icon) : it.swatch ? h('span', { class: 'mi-swatch', style: { background: it.swatch } }) : null),
        h('span', { class: 'mi-label' }, it.label ?? ''),
        it.thumb && checked ? h('span', { class: 'mi-current' }, icon('check')) : null,
        it.key ? h('span', { class: 'mi-key' }, fmtKey(it.key)) : null,
        it.submenu ? h('span', { class: 'mi-arrow' }, icon('chevron-right')) : null,
      );
      if (it.thumb && checked) row.setAttribute('aria-current', 'true');
      row.addEventListener('pointerenter', () => {
        this.setActive(i);
        window.clearTimeout(this.hoverTimer);
        if (it.submenu && !disabled) this.hoverTimer = window.setTimeout(() => this.openChild(i), 140);
        else this.hoverTimer = window.setTimeout(() => this.closeChild(), 200);
      });
      row.addEventListener('pointerup', (e) => {
        if (e.button !== 0 || !this.armed) return;
        this.activate(i);
      });
      this.el.appendChild(row);
      this.rows.push(row);
    });
    this.el.addEventListener('pointerdown', () => (this.armed = true));
    this.el.addEventListener('pointermove', (e) => {
      if (this.armed) return;
      if (!this.start) this.start = { x: e.clientX, y: e.clientY };
      else if (Math.abs(e.clientX - this.start.x) + Math.abs(e.clientY - this.start.y) > 4) this.armed = true;
    });
    document.body.appendChild(this.el);
    if (opts.activeIndex !== undefined) this.setActive(Math.min(opts.activeIndex, this.items.length - 1));
  }

  place(x: number, y: number, flipFrom?: DOMRect) {
    const r = this.el.getBoundingClientRect();
    let px = x;
    let py = y;
    if (px + r.width > innerWidth - 4) px = flipFrom ? flipFrom.left - r.width + 2 : innerWidth - r.width - 4;
    if (py + r.height > innerHeight - 4) py = Math.max(4, innerHeight - r.height - 4);
    this.el.style.left = `${Math.max(2, Math.round(px))}px`;
    this.el.style.top = `${Math.max(2, Math.round(py))}px`;
  }

  setActive(i: number) {
    if (this.active >= 0) this.rows[this.active]?.classList.remove('active');
    this.active = i;
    const row = this.rows[i];
    if (row) {
      row.classList.add('active');
      reveal(row);
    }
  }

  move(dir: number) {
    const n = this.items.length;
    if (!n) return;
    let i = this.active;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      const it = this.items[i];
      if (!it.sep && !val(it.disabled, false)) break;
    }
    this.setActive(i);
  }

  openChild(i: number) {
    const it = this.items[i];
    if (!it?.submenu) return;
    if (this.child && this.child.anchorIndex === i) return;
    this.closeChild();
    const sub = val(it.submenu, [] as MenuItem[]);
    const child = new Popup(sub, this, { minWidth: 190 });
    child.anchorIndex = i;
    const rr = this.rows[i]!.getBoundingClientRect();
    child.place(rr.right - 2, rr.top - 4, this.el.getBoundingClientRect());
    this.child = child;
  }
  anchorIndex = -1;

  closeChild() {
    if (this.child) {
      this.child.destroy();
      this.child = null;
    }
  }

  activate(i: number) {
    const it = this.items[i];
    if (!it || it.sep || val(it.disabled, false)) return;
    if (it.submenu) {
      this.openChild(i);
      this.child?.move(1);
      return;
    }
    closeMenus();
    it.action?.();
  }

  destroy() {
    window.clearTimeout(this.hoverTimer);
    this.closeChild();
    this.el.remove();
  }

  /** Deepest open popup (keyboard input goes there). */
  leaf(): Popup {
    return this.child ? this.child.leaf() : this;
  }

  get options() {
    return this.opts;
  }
}

function onKey(e: KeyboardEvent) {
  if (!root) return;
  const p = root.leaf();
  const handled = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter', 'Escape', ' '].includes(e.key);
  if (!handled) {
    // letter keys jump to the next item starting with that letter
    if (e.key.length === 1 && /\w/.test(e.key)) {
      const k = e.key.toLowerCase();
      const n = p.items.length;
      for (let s = 1; s <= n; s++) {
        const i = (p.active + s) % n;
        if (p.items[i].label?.toLowerCase().startsWith(k) && !val(p.items[i].disabled, false)) {
          p.setActive(i);
          break;
        }
      }
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'ArrowDown') p.move(1);
  else if (e.key === 'ArrowUp') p.move(-1);
  else if (e.key === 'ArrowRight') {
    const it = p.items[p.active];
    if (it?.submenu && !val(it.disabled, false)) {
      p.openChild(p.active);
      p.child?.move(1);
    } else root.options.onNavigate?.(1);
  } else if (e.key === 'ArrowLeft') {
    if (p.parent) p.parent.closeChild();
    else root.options.onNavigate?.(-1);
  } else if (e.key === 'Enter' || e.key === ' ') {
    if (p.active >= 0) p.activate(p.active);
  } else if (e.key === 'Escape') {
    if (p.parent) p.parent.closeChild();
    else closeMenus();
  }
}

function onDown(e: PointerEvent) {
  if (!root) return;
  const t = e.target as Node;
  for (let p: Popup | null = root; p; p = p.child) if (p.el.contains(t)) return;
  if (root.options.owner?.contains(t)) return;
  closeMenus();
}

let listening = false;
function ensureListeners() {
  if (listening) return;
  listening = true;
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('blur', () => closeMenus());
  window.addEventListener('resize', () => closeMenus());
}

/** Opens a menu at (x, y). Any open menu is closed first. */
export function openMenu(items: MenuItem[], x: number, y: number, opts: MenuOptions = {}) {
  closeMenus();
  ensureListeners();
  root = new Popup(items, null, opts);
  root.place(x, y);
  return root;
}

export function closeMenus() {
  if (!root) return;
  const r = root;
  root = null;
  r.destroy();
  r.options.onClose?.();
}

export const menuOpen = () => root !== null;

/** Opens a context menu at the pointer position. */
export function contextMenu(e: MouseEvent, items: MenuItem[]) {
  e.preventDefault();
  openMenu(items, e.clientX + 1, e.clientY + 1);
}
