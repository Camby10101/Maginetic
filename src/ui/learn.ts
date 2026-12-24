// The Tutorials window: short lessons on pixel art for games, each a few steps with pictures drawn for them,
// animations that play, and buttons that open the example as a document or open the tool being talked about.
// It floats over the editor and stays open while you draw, so you can follow along.
import '../styles/learn.css';
import { app } from '../app/app';
import { commands, isEnabled, runCommand } from '../app/commands';
import { saveSettings, settings } from '../app/settings';
import { playOrder } from '../core/playback';
import { ARTS, artToDoc, frameCount, frameMs, renderArt, type Art } from '../learn/art';
import { LESSONS, type Figure, type Lesson, type Step, type TryIt } from '../learn/lessons';
import { starterArt, starterById } from '../learn/starters';
import { h, replace } from './dom';
import { toast } from './feedback';
import { icon } from './icons';
import { button, iconButton } from './widgets';

// ---------- what you have done, kept between sessions ----------

const STORE = 'maginetic.learn';
interface Saved {
  done: string[];
  lesson?: string;
  step?: number;
  box?: { x: number; y: number; w: number; h: number };
}
const saved: Saved = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (v && Array.isArray(v.done)) return v as Saved;
  } catch {
    // start afresh
  }
  return { done: [] };
})();
const store = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // not kept this time
  }
};

export const isLessonDone = (id: string) => saved.done.includes(id);

// ---------- examples ----------

/** Opens a picture as a new document, with its layers, frames, tags and slices, ready to draw over. */
function openArt(a: Art, message: string) {
  const doc = artToDoc(a);
  if (frameCount(a) > 1) doc.view.timeline = true;
  app.addDoc(doc);
  if (app.chosenTool.id === 'brush') app.setTool('pencil');
  if (a.slices?.length && !settings.showSlices) {
    settings.showSlices = true;
    saveSettings();
    app.events.emit('settings', undefined);
  }
  toast(message, 'info', 3600);
}

/** Opens a tutorial picture as a new document. */
export function openExample(id: string) {
  const a = ARTS[id];
  if (!a) return;
  openArt(a, `Opened “${a.title}”${frameCount(a) > 1 ? ' with its frames and tags' : ''} as a new document. Change it as much as you like.`);
}

/** Opens a starter character as a new document: all its moves, each a tagged animation. */
export function openStarter(id: string) {
  const s = starterById(id);
  if (!s) return;
  const a = starterArt(s);
  const moves = (a.tags ?? []).map((t) => t.name);
  const list = moves.length > 1 ? `${moves.slice(0, -1).join(', ')} and ${moves[moves.length - 1]}` : moves[0];
  openArt(a, `Opened the ${s.label.toLowerCase()} starter character${list ? `: ${list}, each tagged in the timeline` : ''}. Make it your own.`);
}

// ---------- drawing the pictures ----------

const GAP = 6; // between the frames of a strip, in screen pixels
const FIG_GAP = 18; // between figures
const PAD = 6; // inside a figure's frame

/** One luma value per pixel (Rec. 709, as the Value Check and Black & White use). */
function toGrey(c: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** The slices that apply on a frame, drawn as boxes (and pivots) at scale s. */
function drawSlices(ctx: CanvasRenderingContext2D, a: Art, frame: number, s: number) {
  const lw = Math.max(1, Math.floor(s / 3));
  for (const sl of a.slices ?? []) {
    const k = sl.keys.filter((q) => q.frame <= frame).pop();
    if (!k || k.w <= 0 || k.h <= 0) continue;
    ctx.fillStyle = sl.color;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(k.x * s, k.y * s, k.w * s, k.h * s);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = sl.color;
    ctx.lineWidth = lw;
    ctx.strokeRect(k.x * s + lw / 2, k.y * s + lw / 2, k.w * s - lw, k.h * s - lw);
    if (k.pivot) {
      const px = (k.x + k.pivot.x) * s;
      const py = (k.y + k.pivot.y) * s;
      ctx.fillRect(px - 3 * lw, py - lw / 2, 6 * lw, lw);
      ctx.fillRect(px - lw / 2, py - 3 * lw, lw, 6 * lw);
    }
  }
}

/** The frames a figure shows: a still, a strip, or the order an animation plays in. */
function figureFrames(a: Art, f: Figure): number[] {
  const n = frameCount(a);
  const all = Array.from({ length: n }, (_, i) => i);
  if (f.strip) return f.strip === true ? all : f.strip.filter((i) => i >= 0 && i < n);
  if (f.play) {
    const tag = typeof f.play === 'string' ? a.tags?.find((t) => t.name === f.play) : a.tags?.length === 1 && a.tags[0].from === 0 && a.tags[0].to === n - 1 ? a.tags[0] : undefined;
    if (tag) return playOrder(all.slice(tag.from, tag.to + 1), tag.dir ?? 'forward');
    return all;
  }
  return [Math.min(n - 1, Math.max(0, f.frame ?? 0))];
}

/** Whether a played figure's animation is meant to play once: it then rests on its last frame before starting over. */
function playsOnce(a: Art, f: Figure): boolean {
  const tag = typeof f.play === 'string' ? a.tags?.find((t) => t.name === f.play) : a.tags?.[0];
  return !!tag?.repeat;
}

/** The size a figure takes at scale s, without the frame round it. */
function figureSize(a: Art, f: Figure) {
  const t = f.tile ?? 1;
  const k = f.strip ? figureFrames(a, f).length : 1;
  return { w: a.w * t * k, h: a.h * t, extra: f.strip ? (k - 1) * GAP : 0 };
}

interface Anim {
  frames: number[];
  at: number;
  due: number;
  rest: number;
  paused: boolean;
  art: Art;
  paint: (frame: number) => void;
  note: HTMLElement;
}

// ---------- rich text ----------

/** **bold** and `keys` in lesson text. */
function rich(text: string): (string | HTMLElement)[] {
  const out: (string | HTMLElement)[] = [];
  const re = /\*\*(.+?)\*\*|`(.+?)`/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined ? h('strong', null, m[1]) : h('kbd', null, m[2]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// ---------- the window ----------

const DEFAULT_W = 780;
const DEFAULT_H = 560;

class TutorialsWindow {
  readonly el: HTMLElement;
  private nav = h('nav', { class: 'learn-nav', 'aria-label': 'Lessons' });
  private main = h('div', { class: 'learn-main' });
  private lesson: Lesson = LESSONS[0];
  private step = 0;
  private anims: Anim[] = [];
  private raf = 0;
  private ro: ResizeObserver;
  private width = 0;
  private offDocs: () => void;

  constructor() {
    const min = iconButton('chevron-down', 'Fold away', () => this.fold());
    const close = iconButton('close', 'Close Tutorials', () => this.close());
    min.classList.add('learn-fold');
    const head = h('div', { class: 'learn-head' }, icon('book'), h('span', { class: 'learn-title' }, 'Tutorials'), min, close);
    // it can hold the keyboard itself (tabIndex -1), so the arrow keys and Escape still reach it after a page change
    this.el = h('section', { class: 'learn', role: 'dialog', tabIndex: -1, 'aria-label': 'Tutorials', 'aria-modal': 'false' }, head, h('div', { class: 'learn-body' }, this.nav, this.main));
    head.addEventListener('dblclick', (e) => {
      if (!(e.target as HTMLElement).closest('button')) this.fold();
    });
    this.dragBy(head);
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    // going back to the canvas gives the keys back to the editor
    const away = (e: PointerEvent) => {
      if (!this.el.contains(e.target as Node) && this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur?.();
    };
    document.addEventListener('pointerdown', away, true);
    this.offDocs = () => document.removeEventListener('pointerdown', away, true);
    document.body.append(this.el);
    const b = saved.box;
    const w = Math.min(b?.w ?? DEFAULT_W, innerWidth - 16);
    const hh = Math.min(b?.h ?? DEFAULT_H, innerHeight - 16);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${hh}px`;
    this.place(b?.x ?? Math.round((innerWidth - w) / 2), b?.y ?? Math.max(40, Math.round((innerHeight - hh) / 2)));
    this.ro = new ResizeObserver(() => {
      if (this.el.classList.contains('min')) return;
      const r = this.el.getBoundingClientRect();
      saved.box = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      store();
      // a new width changes how big the pictures can be
      const mw = this.main.clientWidth;
      if (Math.abs(mw - this.width) > 24) this.draw();
    });
    this.ro.observe(this.el);
  }

  show(id: string, step: number) {
    this.lesson = LESSONS.find((l) => l.id === id) ?? LESSONS[0];
    this.step = Math.max(0, Math.min(this.lesson.steps.length - 1, step));
    this.el.classList.remove('min');
    saved.lesson = this.lesson.id;
    saved.step = this.step;
    store();
    this.drawNav();
    this.draw();
    this.el.focus({ preventScroll: true });
  }

  close() {
    this.stop();
    this.ro.disconnect();
    this.offDocs();
    this.el.remove();
    win = null;
  }

  private fold() {
    const folded = this.el.classList.toggle('min');
    if (folded) this.stop();
    else this.draw();
  }

  private place(x: number, y: number) {
    const r = this.el.getBoundingClientRect();
    const w = r.width || DEFAULT_W;
    // keep the title bar on screen, so the window can always be moved back
    const cx = Math.max(120 - w, Math.min(innerWidth - 120, x));
    const cy = Math.max(0, Math.min(innerHeight - 32, y));
    this.el.style.left = `${cx}px`;
    this.el.style.top = `${cy}px`;
  }

  private dragBy(head: HTMLElement) {
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const r = this.el.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => this.place(ev.clientX - dx, ev.clientY - dy);
      const up = () => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
        const q = this.el.getBoundingClientRect();
        saved.box = { x: Math.round(q.left), y: Math.round(q.top), w: saved.box?.w ?? Math.round(q.width), h: saved.box?.h ?? Math.round(q.height) };
        store();
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'ArrowRight') this.next();
      else this.back();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  }

  private get index() {
    return LESSONS.indexOf(this.lesson);
  }

  private go(step: number) {
    this.show(this.lesson.id, step);
  }

  private back() {
    if (this.step > 0) this.go(this.step - 1);
    else if (this.index > 0) {
      const prev = LESSONS[this.index - 1];
      this.show(prev.id, prev.steps.length - 1);
    }
  }

  private next() {
    if (this.step < this.lesson.steps.length - 1) return this.go(this.step + 1);
    if (!saved.done.includes(this.lesson.id)) saved.done.push(this.lesson.id);
    store();
    const after = LESSONS[this.index + 1];
    if (after) this.show(after.id, 0);
    else {
      this.drawNav();
      this.draw();
      toast('That’s every lesson. Have fun making your game!', 'info', 3600);
    }
  }

  private drawNav() {
    const els: HTMLElement[] = [];
    let group = '';
    LESSONS.forEach((l, i) => {
      if (l.group !== group) {
        group = l.group;
        els.push(h('div', { class: 'learn-group' }, group));
      }
      const done = isLessonDone(l.id);
      const b = h(
        'button',
        { class: `learn-lesson${l === this.lesson ? ' on' : ''}${done ? ' done' : ''}`, type: 'button', dataset: { tip: l.title, tipSub: l.blurb }, 'aria-current': l === this.lesson ? 'true' : null },
        h('span', { class: 'learn-num' }, done ? icon('check') : String(i + 1)),
        h('span', { class: 'learn-name' }, l.title),
      );
      b.addEventListener('click', () => this.show(l.id, 0));
      els.push(b);
    });
    replace(this.nav, ...els);
  }

  private draw() {
    this.stop();
    const l = this.lesson;
    const s = l.steps[this.step];
    const n = l.steps.length;
    const dots = h(
      'div',
      { class: 'learn-dots' },
      ...l.steps.map((st, i) => {
        const d = h('button', { class: `learn-dot${i === this.step ? ' on' : i < this.step ? ' past' : ''}`, type: 'button', 'aria-label': `Step ${i + 1}: ${st.title}`, dataset: { tip: st.title } });
        d.addEventListener('click', () => this.go(i));
        return d;
      }),
    );
    const top = h('div', { class: 'learn-top' }, h('div', { class: 'learn-ltitle' }, l.title), h('div', { class: 'learn-count' }, `Step ${this.step + 1} of ${n}`), dots);
    const body = h('div', { class: 'learn-step' });
    const first = this.index === 0 && this.step === 0;
    const last = this.step === n - 1;
    const after = LESSONS[this.index + 1];
    const back = button('Back', () => this.back(), { icon: 'frame-prev' });
    back.disabled = first;
    const nextLabel = !last ? 'Next' : after ? `Next: ${after.title}` : isLessonDone(l.id) ? 'All done' : 'Finish';
    const next = button(nextLabel, () => this.next(), { primary: true });
    next.append(icon('frame-next'));
    const foot = h('div', { class: 'learn-foot' }, back, h('span', { class: 'learn-grow' }), next);
    replace(this.main, top, body, foot);
    this.width = this.main.clientWidth;
    replace(body, h('h3', { class: 'learn-stitle' }, s.title), this.figures(s, body), h('div', { class: 'learn-text' }, ...s.text.map((p) => h('p', null, ...rich(p)))), this.tries(s));
    body.scrollTop = 0;
    this.start();
  }

  /** The step's pictures, all at one scale that fits the window (unless a figure sets its own). */
  private figures(s: Step, body: HTMLElement): HTMLElement | null {
    const figs = (s.figures ?? []).filter((f) => ARTS[f.art]);
    if (!figs.length) return null;
    const availW = Math.max(200, (body.clientWidth || this.main.clientWidth || 560) - 40);
    const availH = Math.max(120, Math.min(260, ((body.clientHeight || 400) * 0.5) | 0));
    let artW = 0;
    let extraW = (figs.length - 1) * FIG_GAP;
    let maxH = 0;
    for (const f of figs) {
      const a = ARTS[f.art];
      if (f.palette) {
        extraW += 6 * 18 + PAD * 2;
        continue;
      }
      const z = figureSize(a, f);
      extraW += z.extra + PAD * 2 + 2;
      if (f.scale) extraW += z.w * f.scale;
      else {
        artW += z.w;
        maxH = Math.max(maxH, z.h);
      }
    }
    const fit = artW ? Math.floor(Math.min((availW - extraW) / artW, availH / Math.max(1, maxH))) : 1;
    const scale = Math.max(1, Math.min(12, fit));
    return h('div', { class: 'learn-figs' }, ...figs.map((f) => this.figure(f, f.scale ?? scale)));
  }

  private figure(f: Figure, s: number): HTMLElement {
    const a = ARTS[f.art];
    const cap = f.caption
      ? h('figcaption', { class: `learn-cap${f.mark ? ` ${f.mark}` : ''}` }, f.mark ? icon(f.mark === 'good' ? 'check' : 'close') : null, f.caption)
      : null;
    if (f.palette) {
      const cols = Object.values(a.palette);
      return h('figure', { class: 'learn-fig' }, h('div', { class: 'learn-frame learn-swatches' }, ...cols.map((c) => h('span', { class: 'learn-swatch', style: { background: c }, dataset: { tip: c.toUpperCase() } }))), cap);
    }
    const cache = new Map<number, HTMLCanvasElement>();
    const picture = (frame: number) => {
      let c = cache.get(frame);
      if (!c) {
        c = renderArt(a, frame, f);
        if (f.grey) toGrey(c);
        cache.set(frame, c);
      }
      return c;
    };
    const t = f.tile ?? 1;
    const paintOn = (canvas: HTMLCanvasElement, frame: number) => {
      canvas.width = a.w * t * s;
      canvas.height = a.h * t * s;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const src = picture(frame);
      for (let ty = 0; ty < t; ty++) for (let tx = 0; tx < t; tx++) ctx.drawImage(src, tx * a.w * s, ty * a.h * s, a.w * s, a.h * s);
      if (f.slices) drawSlices(ctx, a, frame, s);
    };
    const frames = figureFrames(a, f);
    const label = (f.caption ?? a.title) + (f.mark === 'bad' ? ' (the way not to)' : '');
    if (f.strip) {
      const cells = frames.map((fr) => {
        const c = h('canvas', { class: 'learn-px' });
        paintOn(c, fr);
        return h('div', { class: 'learn-cell' }, c, h('span', { class: 'learn-n' }, String(fr + 1)));
      });
      return h('figure', { class: 'learn-fig', 'aria-label': label }, h('div', { class: 'learn-frame learn-strip' }, ...cells), cap);
    }
    const c = h('canvas', { class: 'learn-px', role: 'img', 'aria-label': label });
    paintOn(c, frames[0]);
    const frame = h('div', { class: 'learn-frame' }, c);
    if (frames.length > 1) {
      const note = h('span', { class: 'learn-play' }, `1 / ${frames.length}`);
      const an: Anim = { frames, at: 0, due: 0, rest: playsOnce(a, f) ? 700 : 0, paused: false, art: a, paint: (fr) => paintOn(c, fr), note };
      this.anims.push(an);
      frame.classList.add('anim');
      frame.dataset.tip = 'Click to pause';
      frame.addEventListener('click', () => {
        an.paused = !an.paused;
        frame.classList.toggle('paused', an.paused);
        frame.dataset.tip = an.paused ? 'Click to play' : 'Click to pause';
        an.due = 0;
      });
      frame.append(note);
    }
    return h('figure', { class: 'learn-fig', 'aria-label': label }, frame, cap);
  }

  private tries(s: Step): HTMLElement | null {
    if (!s.try?.length) return null;
    const opener = s.try.find((t) => t.open || t.starter);
    const els = s.try.map((t) => this.tryButton(t, opener));
    return h('div', { class: 'learn-try' }, h('span', { class: 'learn-try-label' }, 'Try it'), ...els);
  }

  private tryButton(t: TryIt, opener: TryIt | undefined): HTMLElement {
    const c = t.command ? commands.get(t.command) : undefined;
    const opens = !!(t.open || t.starter);
    const b = button(t.label, () => {
      if (t.open) return openExample(t.open);
      if (t.starter) return openStarter(t.starter);
      if (!t.command || !c) return;
      if (!isEnabled(t.command)) {
        // with a document open, what's missing is in it (a tilemap to export, say): the steps before set it up
        const why = app.doc
          ? `“${t.label}” needs something this document doesn’t have yet, such as the layer it works on selected. The steps before this one set it up.`
          : opener && opener !== t
            ? `Open a document first: “${opener.label}” gives you one to try it on.`
            : 'Open a document first.';
        toast(why, 'info', app.doc ? 5000 : 3200);
        return;
      }
      void runCommand(t.command).then(() => sync());
    }, { small: true, icon: opens ? 'open' : c?.icon ?? 'play', tip: opens ? 'Opens it as a new document' : undefined });
    // the command's shortcut as it is when the tip shows, as shortcuts can be changed
    if (c && t.command) b.dataset.tipCmd = t.command;
    // toggles (Value Check, Onion Skin, Tile Preview) show whether they are on
    const sync = () => {
      if (c?.checked) b.classList.toggle('on', !!c.checked());
    };
    sync();
    return b;
  }

  // ---------- playing ----------

  private start() {
    if (!this.anims.length) return;
    const tick = (now: number) => {
      for (const an of this.anims) {
        if (an.paused) continue;
        if (!an.due) an.due = now + frameMs(an.art, an.frames[an.at]);
        if (now < an.due) continue;
        an.at = (an.at + 1) % an.frames.length;
        an.paint(an.frames[an.at]);
        an.note.textContent = `${an.at + 1} / ${an.frames.length}`;
        // an animation that plays once rests on its last frame before it starts again
        an.due = now + frameMs(an.art, an.frames[an.at]) + (an.at === an.frames.length - 1 ? an.rest : 0);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.anims = [];
  }
}

let win: TutorialsWindow | null = null;

/** Opens the Tutorials window (or brings it back) on a lesson, or where you left off. */
export function openTutorials(lesson?: string, step?: number) {
  if (!win) win = new TutorialsWindow();
  if (lesson) win.show(lesson, step ?? 0);
  else win.show(saved.lesson ?? LESSONS[0].id, saved.step ?? 0);
}

export const tutorialsOpen = () => !!win;

export function closeTutorials() {
  win?.close();
}
