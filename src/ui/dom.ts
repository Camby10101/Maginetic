// Minimal DOM helpers: h() builds elements from props and children.

export type Child = Node | string | number | null | undefined | false | Child[];

export interface Props {
  class?: string;
  style?: string | Partial<Record<string, string | number>>;
  dataset?: Record<string, string>;
  tip?: string;
  tipKey?: string;
  tipSub?: string;
  [key: string]: unknown;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) applyProps(el, props);
  append(el, ...children);
  return el;
}

export function applyProps(el: HTMLElement, props: Props) {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style') {
      if (typeof v === 'string') el.style.cssText = v;
      else for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        if (sv === undefined) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
        else (el.style as unknown as Record<string, unknown>)[sk] = typeof sv === 'number' && !/opacity|zIndex|flex/.test(sk) ? `${sv}px` : sv;
      }
    } else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'tip') el.dataset.tip = String(v);
    else if (k === 'tipKey') el.dataset.tipKey = String(v);
    else if (k === 'tipSub') el.dataset.tipSub = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function append(el: Node, ...children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, ...c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: Element) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function replace(el: Element, ...children: Child[]) {
  clear(el);
  append(el, ...children);
}

/** Adds a listener and returns a function that removes it. */
export function listen<K extends keyof WindowEventMap>(
  target: Window | Document | HTMLElement,
  type: K | string,
  fn: (e: any) => void,
  opts?: AddEventListenerOptions | boolean,
): () => void {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

/** Tracks a pointer drag from a pointerdown event until release. */
export function drag(
  e: PointerEvent,
  move: (ev: PointerEvent) => void,
  up?: (ev: PointerEvent) => void,
) {
  const target = e.currentTarget as HTMLElement | null;
  const id = e.pointerId;
  try {
    target?.setPointerCapture(id);
  } catch {
    /* element may be detached */
  }
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId === id) move(ev);
  };
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    up?.(ev);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

export const cssVar = (name: string, el: Element = document.documentElement) =>
  getComputedStyle(el).getPropertyValue(name).trim();

/** True when keyboard focus is in a text field, so shortcuts should not fire. */
export function isTyping(): boolean {
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  if (a instanceof HTMLTextAreaElement) return true;
  if (a instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button'].includes(a.type);
  return a.isContentEditable;
}

export const isMac = /Mac/.test(navigator.platform);

/** Key names shown in words, where the character alone is too small to see in the pixel font, and the mouse's side buttons. */
const KEY_WORDS: Record<string, string> = { ',': 'Comma', '.': 'Period', MouseX1: 'Mouse X1', MouseX2: 'Mouse X2' };

/** Formats a shortcut like "Ctrl+Shift+S" for display. */
export function fmtKey(k: string): string {
  return k
    .split('+')
    .map((p) => (p === 'Mod' ? (isMac ? '⌘' : 'Ctrl') : KEY_WORDS[p] ?? p))
    .join('+');
}

/** A file or memory size as people read it: "312 bytes", "4 KB", "1.5 MB", "2.0 GB". */
export function fmtBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
}

/**
 * Scrolls the nearest scrolling box around `el` just enough to show it. Unlike scrollIntoView it
 * never scrolls anything further out: the window itself must stay put.
 */
export function reveal(el: Element | null | undefined) {
  if (!el) return;
  let box = el.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box || box === document.body || box === document.documentElement) return;
  const top = box.getBoundingClientRect().top + box.clientTop;
  const bottom = top + box.clientHeight;
  const r = el.getBoundingClientRect();
  if (r.top < top) box.scrollTop -= top - r.top;
  else if (r.bottom > bottom) box.scrollTop += Math.min(r.bottom - bottom, r.top - top);
}
