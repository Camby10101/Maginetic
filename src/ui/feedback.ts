// Tooltips (from data-tip attributes) and toast notifications.
import { fmtKey, h } from './dom';

let tipEl: HTMLDivElement | null = null;
let tipTimer: number | undefined;
let tipFor: HTMLElement | null = null;
let lastHide = 0;

/**
 * The shortcut a tooltip shows, from the command or tool named in data-tip-cmd or the key written in data-tip-key. The
 * keymap (app/keys.ts) sets it, as shortcuts can be changed; until then the written key is shown.
 */
let tipShortcut: (cmd: string | undefined, written: string | undefined) => string | undefined = (_cmd, written) => written;

export function setTipShortcuts(fn: (cmd: string | undefined, written: string | undefined) => string | undefined) {
  tipShortcut = fn;
}

function hideTip() {
  window.clearTimeout(tipTimer);
  tipTimer = undefined;
  if (tipEl) {
    tipEl.remove();
    tipEl = null;
    lastHide = performance.now();
  }
  tipFor = null;
}

function showTip(target: HTMLElement) {
  const text = target.dataset.tip;
  if (!text || !target.isConnected) return;
  hideTip();
  tipFor = target;
  const key = tipShortcut(target.dataset.tipCmd, target.dataset.tipKey);
  const sub = target.dataset.tipSub;
  tipEl = h('div', { class: 'tooltip' }, text, key ? h('span', { class: 'tt-key' }, fmtKey(key)) : null, sub ? h('span', { class: 'tt-sub' }, sub) : null);
  document.body.appendChild(tipEl);
  const r = target.getBoundingClientRect();
  const t = tipEl.getBoundingClientRect();
  const side = target.closest('.toolbox') ? 'right' : 'below';
  let x = side === 'right' ? r.right + 8 : r.left + r.width / 2 - t.width / 2;
  let y = side === 'right' ? r.top + r.height / 2 - t.height / 2 : r.bottom + 6;
  if (y + t.height > innerHeight - 4) y = r.top - t.height - 6;
  x = Math.max(4, Math.min(innerWidth - t.width - 4, x));
  y = Math.max(4, y);
  tipEl.style.left = `${Math.round(x)}px`;
  tipEl.style.top = `${Math.round(y)}px`;
}

export function installTooltips() {
  document.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType === 'touch') return;
    const t = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
    if (t === tipFor) return;
    hideTip();
    if (!t) return;
    tipFor = t;
    // Moving between buttons while a tip is shown switches tips instantly.
    const delay = performance.now() - lastHide < 400 ? 60 : 550;
    tipTimer = window.setTimeout(() => showTip(t), delay);
  });
  document.addEventListener('pointerdown', hideTip, true);
  document.addEventListener('wheel', hideTip, { passive: true, capture: true });
  document.addEventListener('keydown', hideTip, true);
  window.addEventListener('blur', hideTip);
}

// ---------- toasts ----------
let toastBox: HTMLDivElement | null = null;

/** Hears every message as it shows: command-line batch mode prints why a file couldn't open. */
let heard: ((message: string, kind: 'info' | 'ok' | 'error') => void) | null = null;

/** Passes every message to `fn` as well as showing it (null stops). */
export function hearToasts(fn: typeof heard) {
  heard = fn;
}

export function toast(message: string, kind: 'info' | 'ok' | 'error' = 'info', ms = 2600) {
  heard?.(message, kind);
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts' });
    document.body.appendChild(toastBox);
  }
  const life = kind === 'error' ? ms * 2 : ms;
  // the same message still up (each click on a locked layer, each corner of a polygon there) stays up, once
  const same = [...toastBox.children].find((c) => c.textContent === message && c.classList.contains(kind)) as HTMLElement | undefined;
  if (same) {
    window.clearTimeout(Number(same.dataset.timer));
    same.dataset.timer = String(window.setTimeout(() => same.remove(), life));
    return;
  }
  const el = h('div', { class: `toast ${kind}` }, message);
  toastBox.appendChild(el);
  while (toastBox.children.length > 4) toastBox.firstElementChild?.remove();
  el.dataset.timer = String(window.setTimeout(() => el.remove(), life));
}
