// Animation timeline under the canvas: playback controls, frame thumbnails, tags and onion skin.
import { goFrame, player, selectedFrames, selectFrames, stepFrame, timelineShown } from '../app/animation';
import type { App } from '../app/app';
import { item, runCommand } from '../app/commands';
import { saveSettings, settings } from '../app/settings';
import { checkerPattern } from '../core/canvas';
import type { Doc, Tag } from '../core/doc';
import { isRaster } from '../core/layer';
import { frameDurationDialog, onionDialog, spriteSheetDialog, tagDialog } from './dialogs/animation';
import { mirrorTagDialog } from './dialogs/character';
import { cssVar, drag, h } from './dom';
import { icon } from './icons';
import { contextMenu, type MenuItem } from './menu';
import { celChipMenu, celLinkMarks, copyFramesDrop, copyKey, dragCels, focusTimeline, frameClipItems, installTimelineDrop, installTimelineKeys, markLinkedCel, showLinkPartners } from './timelinecels';
import { iconButton, toggleButton } from './widgets';

/** Width of one frame cell, gap included. */
const CELL = 56;
const THUMB_W = 46;
const THUMB_H = 34;
const TAG_ROW = 16;

interface Thumb {
  stamp: string;
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const DIR_NAME: Record<Tag['dir'], string> = { forward: 'plays forward', reverse: 'plays in reverse', pingpong: 'plays ping-pong' };

/** Which way a tag plays, as small arrowheads: ▸ forward, ◂ reverse, ◂▸ ping-pong. */
const dirMark = (dir: Tag['dir']) =>
  h('span', { class: 'tl-tag-dir' }, ...(dir === 'forward' ? ['r'] : dir === 'reverse' ? ['l'] : ['l', 'r']).map((k) => h('i', { class: k })));

export class Timeline {
  el: HTMLDivElement;
  private strip: HTMLDivElement;
  private track: HTMLDivElement;
  private tagRow: HTMLDivElement;
  private cellRow: HTMLDivElement;
  /** The active layer's cels, under the frames. */
  private celRow: HTMLDivElement;
  private celSig = '';
  private info: HTMLSpanElement;
  private playBtn: HTMLButtonElement;
  private onion: ReturnType<typeof toggleButton>;
  private loop: ReturnType<typeof toggleButton>;
  private thumbs = new Map<string, Thumb>();
  private renderQueued = false;
  private thumbTimer = 0;
  private shown = false;
  private builtFor: Doc | null = null;

  constructor(private app: App) {
    this.playBtn = iconButton('play', 'Play', () => player.toggle(), 'Enter');
    this.onion = toggleButton('onion', settings.onion.on, (v) => {
      settings.onion.on = v;
      saveSettings();
      app.events.emit('settings', undefined);
      app.view?.requestMain();
    }, 'Onion skin: see the frames before and after', 'F3');
    this.onion.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      void onionDialog();
    });
    const onionMore = iconButton('chevron-down', 'Onion skin settings', () => void onionDialog());
    onionMore.classList.add('tl-more');
    this.loop = toggleButton('loop', settings.playTag, (v) => {
      settings.playTag = v;
      saveSettings();
      app.events.emit('settings', undefined);
    }, 'Loop the current tag: play only the tag this frame is in');
    this.info = h('span', { class: 'tl-info' });
    const sep = () => h('span', { class: 'tl-sep' });
    const cmd = (name: string, tip: string, id: string, key?: string) => iconButton(name, tip, () => void runCommand(id), key);
    const head = h(
      'div',
      { class: 'tl-head' },
      h('span', { class: 'tl-title' }, icon('film'), 'Timeline'),
      iconButton('frame-first', 'First frame', () => goFrame(0), 'Home'),
      iconButton('frame-prev', 'Previous frame', () => stepFrame(-1), ','),
      this.playBtn,
      iconButton('frame-next', 'Next frame', () => stepFrame(1), '.'),
      iconButton('frame-last', 'Last frame', () => goFrame((this.app.doc?.frames.length ?? 1) - 1), 'End'),
      sep(),
      this.loop.el,
      this.onion.el,
      onionMore,
      sep(),
      this.info,
      h('span', { class: 'grow' }),
      cmd('frame-add', 'New frame (a copy of this one)', 'anim.newFrame', 'Alt+N'),
      cmd('frame-empty', 'New empty frame', 'anim.newEmptyFrame', 'Alt+Shift+N'),
      cmd('trash', 'Delete frame', 'anim.deleteFrame', 'Alt+C'),
      cmd('tag', 'New tag from the selected frames', 'anim.newTag', 'Alt+T'),
      sep(),
      cmd('sheet', 'Export sprite sheet…', 'anim.exportSheet', 'Mod+Alt+E'),
      cmd('gif', 'Export animation (GIF or PNG)…', 'anim.exportGif', 'Mod+Alt+G'),
      sep(),
      iconButton('close', 'Hide the timeline (Animation › Timeline brings it back)', () => void runCommand('anim.timeline')),
    );
    this.tagRow = h('div', { class: 'tl-tags' });
    this.cellRow = h('div', { class: 'tl-cells' });
    this.celRow = h('div', { class: 'tl-celrow' });
    this.track = h('div', { class: 'tl-track' }, this.tagRow, this.cellRow, this.celRow);
    this.strip = h('div', { class: 'tl-strip' }, this.track);
    // copy and paste of frames and cels while the timeline has focus, and image files dropped on it
    installTimelineKeys(this.strip);
    installTimelineDrop(this.strip, this.cellRow, this.track);
    // the mouse wheel scrolls sideways
    this.strip.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.ctrlKey) {
        this.strip.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
    this.strip.addEventListener('contextmenu', (e) => {
      // frames, tags and cel chips open their own menus, which this one would replace
      if ((e.target as HTMLElement).closest('.tl-cell, .tl-tag, .tl-cel')) return;
      contextMenu(e, [item('anim.newFrame'), item('anim.newEmptyFrame'), { sep: true }, item('anim.importSheet')]);
    });
    this.el = h('div', { class: 'timeline hidden' }, head, this.strip);

    const all = () => this.queueRender();
    // at once, so a new document is fitted to the space left under the timeline
    app.events.on('doc', () => this.render());
    app.onDoc('frames', all);
    app.onDoc('resize', () => {
      this.thumbs.clear();
      all();
    });
    app.onDoc('frame', () => this.updateCurrent());
    app.onDoc('pixels', () => this.queueThumbs());
    app.onDoc('layers', () => this.queueThumbs());
    app.onDoc('layers', () => this.renderCels());
    app.onDoc('active', () => this.renderCels());
    app.events.on('settings', () => {
      this.onion.set(settings.onion.on);
      this.loop.set(settings.playTag);
      this.thumbs.clear();
      this.queueThumbs();
    });
    player.events.on('change', () => this.updatePlay());
    // the info line picks its long or short form by the room it has
    let lastWidth = 0;
    new ResizeObserver(() => {
      // messages (toasts) sit above the timeline, not over its frames
      document.documentElement.style.setProperty('--timeline-h', `${this.el.offsetHeight}px`);
      const w = this.el.clientWidth;
      if (w === lastWidth) return;
      lastWidth = w;
      this.updateCurrent();
    }).observe(this.el);
    this.render();
  }

  // ---------- building ----------

  private queueRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  /** Rebuilds the cells and tags (frames added, removed, moved; another document). */
  render() {
    const d = this.app.doc;
    const show = timelineShown(d);
    if (show !== this.shown) {
      this.shown = show;
      this.el.classList.toggle('hidden', !show);
    }
    if (!d || !show) {
      this.builtFor = null;
      return;
    }
    if (this.builtFor !== d) this.thumbs.clear();
    this.builtFor = d;
    const ids = new Set(d.frames.map((f) => f.id));
    for (const k of this.thumbs.keys()) if (!ids.has(k)) this.thumbs.delete(k);

    const cells = d.frames.map((f, i) => this.cell(d, i));
    const add = h('div', { class: 'tl-cell tl-add', dataset: { tip: 'New frame', tipKey: 'Alt+N' } }, icon('plus'));
    add.addEventListener('click', () => void runCommand('anim.newFrame'));
    this.cellRow.replaceChildren(...cells, add);
    this.track.style.width = `${(d.frames.length + 1) * CELL}px`;
    this.renderTags(d);
    this.renderCels(true);
    this.updateCurrent();
    this.updatePlay();
    this.queueThumbs(0);
  }

  /**
   * The active layer's cel on each frame, as a chip under it: a see-through cel shows its opacity,
   * and double-clicking a chip opens Cel Properties. A layer with one image for every frame shows one long chip.
   */
  private renderCels(force = false) {
    const d = this.app.doc;
    if (!d || !this.shown || d !== this.builtFor) return;
    const l = isRaster(d.active) ? d.active : null;
    const linked = !!l && (!l.animated || d.frames.length === 1);
    const values = l ? d.frames.map((_, i) => d.celOpacityAt(l, i)) : [];
    const marks = l ? celLinkMarks(d, l) : [];
    const sig = l ? `${l.id}|${l.name}|${linked}|${values.join(',')}|${marks.map((m) => m?.link ?? '').join(',')}` : '';
    if (!force && sig === this.celSig) return;
    this.celSig = sig;
    this.celRow.classList.toggle('empty', !l);
    if (!l) {
      this.celRow.replaceChildren();
      return;
    }
    const chips = values.map((v, i) => {
      const pct = Math.round(v * 100);
      const tip = linked ? `"${l.name}" shows one image on every frame, at ${pct}% opacity` : `"${l.name}" on frame ${i + 1}: ${pct}% opacity`;
      const chip = h('div', { class: `tl-cel${linked ? ' linked' : ''}${v < 1 ? ' faded' : ''}`, dataset: { i: String(i), tip, tipSub: 'Double-click: Cel Properties' } }, v < 1 ? `${pct}%` : '');
      chip.style.setProperty('--cel', String(v));
      markLinkedCel(chip, marks[i]);
      chip.addEventListener('pointerdown', (e) => {
        focusTimeline(this.strip, 'cels');
        if (e.button !== 0) return;
        // inside a run of selected frames the run stays, so Cel Properties changes them all
        const sel = selectedFrames(d);
        if (e.shiftKey) selectFrames(d, sel.includes(d.frameIndex) ? (d.frameIndex === sel[0] ? sel[0] : sel[sel.length - 1]) : d.frameIndex, i);
        else if (!sel.includes(i)) selectFrames(d, i, i);
        goFrame(i);
        this.updateCurrent();
        // dragged, the selected cels move to other frames or onto a layer in the Layers panel
        dragCels(e, d, this.celRow, this.track, this.strip, () => this.updateCurrent());
      });
      chip.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        void runCommand('anim.celProps');
      });
      chip.addEventListener('contextmenu', (e) => {
        if (!selectedFrames(d).includes(i)) {
          selectFrames(d, i, i);
          goFrame(i);
        }
        contextMenu(e, celChipMenu());
      });
      return chip;
    });
    chips[d.frameIndex]?.classList.add('current');
    this.celRow.replaceChildren(...chips);
  }

  private cell(d: Doc, i: number): HTMLElement {
    const f = d.frames[i];
    const thumb = h('div', { class: 'tl-thumb' });
    const t = this.thumbs.get(f.id);
    if (t) thumb.appendChild(t.canvas);
    const dur = h('div', { class: 'tl-dur', dataset: { tip: 'Frame duration', tipSub: 'Double-click to change' } }, `${f.duration}`);
    const c = h('div', { class: 'tl-cell', dataset: { i: String(i) } }, h('div', { class: 'tl-num' }, String(i + 1)), thumb, dur);
    c.addEventListener('pointerdown', (e) => this.onCellDown(e, d, i));
    c.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      void frameDurationDialog(d, selectedFrames(d));
    });
    c.addEventListener('contextmenu', (e) => {
      if (!selectedFrames(d).includes(i)) {
        selectFrames(d, i, i);
        goFrame(i);
      }
      contextMenu(e, this.cellMenu(d));
    });
    return c;
  }

  private cellMenu(d: Doc): MenuItem[] {
    const sel = selectedFrames(d);
    const many = sel.length > 1;
    return [
      item('anim.newFrame'),
      item('anim.newEmptyFrame'),
      item('anim.deleteFrame', { label: many ? `Delete ${sel.length} Frames` : 'Delete Frame' }),
      { sep: true },
      ...frameClipItems(),
      { sep: true },
      item('anim.duration', { label: many ? `Frame Duration (${sel.length} frames)…` : 'Frame Duration…' }),
      item('anim.celProps'),
      item('anim.reverse', { disabled: !many }),
      item('anim.alignFrames'),
      { sep: true },
      item('anim.newTag', { label: many ? `New Tag from Frames ${sel[0] + 1}–${sel[sel.length - 1] + 1}…` : 'New Tag…' }),
      { sep: true },
      item('anim.exportSheet'),
      item('anim.exportGif'),
    ];
  }

  /** Tags as bars over their frames; overlapping tags take extra rows. */
  private renderTags(d: Doc) {
    const rows: number[] = [];
    const bars: HTMLElement[] = [];
    for (const t of [...d.tags].sort((a, b) => a.from - b.from || b.to - a.to)) {
      let r = rows.findIndex((end) => end < t.from);
      if (r < 0) {
        r = rows.length;
        rows.push(-1);
      }
      rows[r] = t.to;
      const bar = h(
        'div',
        {
          class: 'tl-tag',
          dataset: {
            tip: `Tag "${t.name}": frames ${t.from + 1}–${t.to + 1}, ${DIR_NAME[t.dir]}${t.repeat ? `, ${t.repeat === 1 ? 'once' : `${t.repeat} times`}` : ''}`,
            tipSub: 'Click: select · Double-click: properties',
          },
        },
        h('span', { class: 'tl-tag-name' }, t.name),
        t.repeat ? h('span', { class: 'tl-tag-rep' }, `${t.repeat}×`) : null,
        dirMark(t.dir),
      );
      bar.style.left = `${t.from * CELL + 1}px`;
      bar.style.width = `${(t.to - t.from + 1) * CELL - 3}px`;
      bar.style.top = `${r * TAG_ROW}px`;
      bar.style.setProperty('--tag', t.color);
      bar.addEventListener('click', () => {
        selectFrames(d, t.from, t.to);
        if (d.frameIndex < t.from || d.frameIndex > t.to) goFrame(t.from);
        else this.updateCurrent();
      });
      bar.addEventListener('dblclick', () => void tagDialog(d, t));
      bar.addEventListener('contextmenu', (e) =>
        contextMenu(e, [
          { label: 'Tag Properties…', icon: 'tag', action: () => void tagDialog(d, t) },
          { label: `Export "${t.name}" as Sprite Sheet…`, icon: 'sheet', action: () => void spriteSheetDialog(d, { kind: 'tag', id: t.id }) },
          { label: 'Mirror Tag…', icon: 'flip-h', action: () => void mirrorTagDialog(d, t) },
          { sep: true },
          { label: 'Delete Tag', icon: 'trash', action: () => d.removeTag(t.id) },
        ]),
      );
      bars.push(bar);
    }
    this.tagRow.replaceChildren(...bars);
    this.tagRow.style.height = `${Math.max(1, rows.length) * TAG_ROW}px`;
    this.tagRow.classList.toggle('empty', !rows.length);
  }

  // ---------- state ----------

  /** Current frame, selection and info text (cheap: runs on every frame change while playing). */
  private updateCurrent() {
    const d = this.app.doc;
    if (!d || !this.shown) return;
    if (this.cellRow.childElementCount !== d.frames.length + 1) {
      this.queueRender();
      return;
    }
    const sel = new Set(selectedFrames(d));
    const cells = this.cellRow.children;
    for (let i = 0; i < d.frames.length; i++) {
      const c = cells[i] as HTMLElement;
      c.classList.toggle('current', i === d.frameIndex);
      c.classList.toggle('sel', sel.size > 1 && sel.has(i));
    }
    const chips = this.celRow.children;
    for (let i = 0; i < chips.length; i++) chips[i].classList.toggle('current', i === d.frameIndex);
    showLinkPartners(this.celRow, d.frameIndex);
    const f = d.frame;
    const tag = d.tagAt();
    const fps = 1000 / f.duration;
    const tagText = tag ? ` · ${tag.name}` : '';
    const full = `Frame ${d.frameIndex + 1} of ${d.frames.length} · ${f.duration} ms (${fps >= 10 ? Math.round(fps) : fps.toFixed(1)} fps)${tagText}`;
    this.info.textContent = full;
    // a narrow window gets the short form, with the whole line on hover
    const short = this.info.scrollWidth > this.info.clientWidth;
    if (short) this.info.textContent = `${d.frameIndex + 1}/${d.frames.length} · ${f.duration} ms${tagText}`;
    if (short) this.info.dataset.tip = full;
    else delete this.info.dataset.tip;
    // keep the current frame in view
    const x = d.frameIndex * CELL;
    const s = this.strip;
    if (x < s.scrollLeft) s.scrollLeft = x - 8;
    else if (x + CELL > s.scrollLeft + s.clientWidth) s.scrollLeft = x + CELL - s.clientWidth + 8;
  }

  private updatePlay() {
    const on = player.playing;
    this.playBtn.replaceChildren(icon(on ? 'stop' : 'play'));
    this.playBtn.dataset.tip = on ? 'Stop' : 'Play';
    this.playBtn.classList.toggle('on', on);
    this.el.classList.toggle('playing', on);
  }

  // ---------- thumbnails ----------

  private queueThumbs(delay = 140) {
    if (this.thumbTimer || !this.shown) return;
    this.thumbTimer = window.setTimeout(() => {
      this.thumbTimer = 0;
      this.drawThumbs();
    }, delay);
  }

  private box(d: Doc) {
    const dpr = Math.max(1, Math.round(devicePixelRatio || 1));
    const s = Math.min(THUMB_W / d.width, THUMB_H / d.height);
    return { dpr, s, w: Math.max(1, Math.round(d.width * s)), h: Math.max(1, Math.round(d.height * s)) };
  }

  /** Redraws stale thumbnails, the current frame first, a few milliseconds at a time. */
  private drawThumbs() {
    const d = this.app.doc;
    if (!d || !this.shown || d !== this.builtFor) return;
    // not in the middle of a stroke or a transform
    if (d.live || this.app.tool.pressed) {
      this.queueThumbs(300);
      return;
    }
    const box = this.box(d);
    const first = Math.max(0, Math.floor(this.strip.scrollLeft / CELL));
    const last = Math.min(d.frames.length - 1, Math.ceil((this.strip.scrollLeft + this.strip.clientWidth) / CELL));
    const order = [d.frameIndex];
    for (let i = first; i <= last; i++) if (i !== d.frameIndex) order.push(i);
    for (let i = 0; i < d.frames.length; i++) if (i < first || i > last) order.push(i);
    const t0 = performance.now();
    for (const i of order) {
      const f = d.frames[i];
      const stamp = d.frameStamp(f.id);
      let t = this.thumbs.get(f.id);
      const holder = this.cellRow.children[i]?.querySelector('.tl-thumb');
      if (!t || t.stamp !== stamp || t.w !== box.w || t.h !== box.h) {
        if (performance.now() - t0 > 10) {
          // the rest next time round, so playing and painting stay smooth
          this.queueThumbs(30);
          return;
        }
        t = this.drawThumb(d, i, stamp, box, t);
        this.thumbs.set(f.id, t);
      }
      if (holder && holder.firstChild !== t.canvas) holder.replaceChildren(t.canvas);
    }
  }

  private drawThumb(d: Doc, i: number, stamp: string, box: ReturnType<Timeline['box']>, old?: Thumb): Thumb {
    const reuse = old && old.w === box.w && old.h === box.h;
    const c = reuse ? old.canvas : h('canvas');
    if (!reuse) {
      c.width = box.w * box.dpr;
      c.height = box.h * box.dpr;
      c.style.width = `${box.w}px`;
      c.style.height = `${box.h}px`;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, 3 * box.dpr, cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(0, 0, c.width, c.height);
    const k = box.s * box.dpr;
    ctx.imageSmoothingEnabled = k < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(d.renderFrame(i), 0, 0, d.width, d.height, 0, 0, c.width, c.height);
    return { stamp, canvas: c, w: box.w, h: box.h };
  }

  // ---------- pointer ----------

  private onCellDown(e: PointerEvent, d: Doc, i: number) {
    focusTimeline(this.strip, 'frames');
    if (e.button !== 0) return;
    const onDur = !!(e.target as HTMLElement).closest('.tl-dur');
    if (onDur && e.detail > 1) return;
    const sel = selectedFrames(d);
    // pressing inside a run of selected frames keeps the run, so it can be dragged as one
    const inRun = !e.shiftKey && sel.length > 1 && sel.includes(i);
    if (e.shiftKey) {
      const anchor = sel.includes(d.frameIndex) ? (d.frameIndex === sel[0] ? sel[0] : sel[sel.length - 1]) : d.frameIndex;
      selectFrames(d, anchor, i);
    } else if (!inRun) {
      selectFrames(d, i, i);
    }
    goFrame(i);
    this.updateCurrent();
    const run = selectedFrames(d);
    const a = run[0];
    const b = run[run.length - 1];
    const cells = [...this.cellRow.querySelectorAll<HTMLElement>('.tl-cell[data-i]')].filter((c) => {
      const k = Number(c.dataset.i);
      return k >= a && k <= b;
    });
    const x0 = e.clientX;
    let dragging = false;
    let target = -1;
    const marker = h('div', { class: 'tl-drop' });
    drag(
      e,
      (ev) => {
        if (!dragging && Math.abs(ev.clientX - x0) > 5 && !e.shiftKey) {
          dragging = true;
          for (const c of cells) c.classList.add('dragging');
          this.track.appendChild(marker);
        }
        if (!dragging) return;
        const r = this.cellRow.getBoundingClientRect();
        target = Math.max(0, Math.min(d.frames.length, Math.round((ev.clientX - r.left) / CELL)));
        marker.style.left = `${target * CELL - 2}px`;
        marker.classList.toggle('copy', copyKey(ev));
        const sr = this.strip.getBoundingClientRect();
        if (ev.clientX < sr.left + 20) this.strip.scrollLeft -= 10;
        else if (ev.clientX > sr.right - 20) this.strip.scrollLeft += 10;
      },
      (ev) => {
        marker.remove();
        for (const c of cells) c.classList.remove('dragging');
        if (dragging && copyKey(ev)) {
          // Alt or Ctrl copies the frames to the gap instead, as in Aseprite (inside the run too)
          if (target >= 0) copyFramesDrop(d, a, b, target);
          return;
        }
        if (!dragging) {
          // A plain click in the run picks just that frame. On a duration it keeps the run, so a
          // double-click there changes the duration of every selected frame.
          if (inRun && !onDur) {
            selectFrames(d, i, i);
            this.updateCurrent();
          }
          return;
        }
        // target is the gap the run is dropped into (0 = before the first frame)
        if (target < 0 || (target >= a && target <= b + 1)) return;
        const start = target < a ? target : target - (b - a + 1);
        d.moveFrames(a, b, start);
        selectFrames(d, start, start + (b - a));
      },
    );
  }
}
