// Animation playback and frame navigation, shared by the timeline, the menus and the shortcuts.
import type { Doc } from '../core/doc';
import { Emitter } from '../core/events';
import { endsPass, lastPlayedFrame, nextFrame } from '../core/playback';
import { app } from './app';
import { settings } from './settings';

/**
 * Frames played: the current frame's tag (when looping a tag), otherwise all of them. `repeat` is how many
 * times the tag plays before playback stops (0 loops).
 */
export function playRange(d: Doc): { from: number; to: number; dir: 'forward' | 'reverse' | 'pingpong'; repeat: number } {
  const t = settings.playTag ? d.tagAt() : null;
  if (t) return { from: t.from, to: t.to, dir: t.dir, repeat: t.repeat ?? 0 };
  return { from: 0, to: d.frames.length - 1, dir: 'forward', repeat: 0 };
}

class Player {
  playing = false;
  readonly events = new Emitter<{ change: void }>();
  private doc: Doc | null = null;
  private timer = 0;
  private dir = 1;
  /** When the next frame is due (performance.now). */
  private due = 0;
  /** Passes through a tag that plays a set number of times. */
  private passes = 0;

  private hooked = false;

  /** Editing, or switching documents, stops playback. */
  private hook() {
    if (this.hooked) return;
    this.hooked = true;
    app.events.on('doc', () => this.stop());
    app.onDoc('history', () => this.stop());
  }

  toggle() {
    if (this.playing) this.stop();
    else this.play();
  }

  play() {
    const d = app.doc;
    if (!d || d.frames.length < 2 || this.playing) return;
    this.hook();
    app.finishTool();
    if (d.live) return;
    const r = playRange(d);
    const start = r.dir === 'reverse' ? r.to : r.from;
    // a tag that plays a set number of times starts over from the top when it already stands where it stops
    if (d.frameIndex < r.from || d.frameIndex > r.to || (r.repeat && d.frameIndex === lastPlayedFrame(r, r.repeat))) d.gotoFrame(start);
    this.doc = d;
    this.playing = true;
    this.passes = 0;
    this.dir = r.dir === 'reverse' ? -1 : 1;
    this.due = performance.now() + d.frame.duration;
    this.schedule();
    this.events.emit('change', undefined);
    app.view?.requestMain();
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.doc = null;
    this.events.emit('change', undefined);
    // onion skins are hidden while playing
    app.view?.requestMain();
  }

  private schedule() {
    this.timer = window.setTimeout(() => this.tick(), Math.max(0, this.due - performance.now()));
  }

  private tick() {
    const d = this.doc;
    if (!this.playing || !d || d !== app.doc) return this.stop();
    const r = playRange(d);
    const n = nextFrame(d.frameIndex, this.dir, r);
    // a tag set to play a number of times stops on its last frame once it has
    if (r.repeat && endsPass(d.frameIndex, this.dir, r) && ++this.passes >= r.repeat) return this.stop();
    this.dir = n.dir;
    // refused while a stroke is being painted: try again next tick
    d.gotoFrame(n.i);
    const now = performance.now();
    this.due += d.frame.duration;
    // a stall (a slow frame, a hidden window) restarts the clock instead of racing to catch up
    if (this.due < now - 250) this.due = now + d.frame.duration;
    this.schedule();
  }
}

export const player = new Player();

/** Goes to frame i: commits the current tool's pending work and stops playback first. */
export function goFrame(i: number) {
  const d = app.doc;
  if (!d) return;
  player.stop();
  app.finishTool();
  d.gotoFrame(i);
}

/** Steps through frames, wrapping around at the ends. */
export function stepFrame(delta: number) {
  const d = app.doc;
  if (!d) return;
  const n = d.frames.length;
  goFrame((((d.frameIndex + delta) % n) + n) % n);
}

/** Whether the timeline shows for a document: chosen per document, else for animations and pixel art. */
export function timelineShown(d: Doc | null): boolean {
  if (!d) return false;
  if (d.view.timeline !== undefined) return d.view.timeline;
  return d.frames.length > 1 || Math.max(d.width, d.height) <= 256;
}

/** The run of frames selected in the timeline. It always holds the current frame. */
const frameSel = { doc: null as Doc | null, a: 0, b: 0 };

export function selectFrames(d: Doc, a: number, b: number) {
  frameSel.doc = d;
  frameSel.a = Math.max(0, Math.min(a, b));
  frameSel.b = Math.min(d.frames.length - 1, Math.max(a, b));
}

/** Selected frame indices, in order: the timeline's run, or just the current frame. */
export function selectedFrames(d: Doc): number[] {
  let a = d.frameIndex;
  let b = d.frameIndex;
  if (frameSel.doc === d && frameSel.a <= d.frameIndex && d.frameIndex <= frameSel.b && frameSel.b < d.frames.length) {
    a = frameSel.a;
    b = frameSel.b;
  }
  const out: number[] = [];
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}

export { nextFrame, playOrder } from '../core/playback';
