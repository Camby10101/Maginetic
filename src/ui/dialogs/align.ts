// Animation › Align Frames: moves what is drawn on each frame so the frames line up (a character's feet staying on one
// spot while it walks), with a before and after preview that plays.
import { player, selectedFrames } from '../../app/animation';
import { app } from '../../app/app';
import { alignGuides, alignOffsets, alignTo, offsetStats, type AlignX, type AlignY } from '../../core/align';
import { checkerPattern, createCanvas } from '../../core/canvas';
import type { Doc } from '../../core/doc';
import type { Point, Rect } from '../../core/geom';
import { isRaster, type RasterLayer } from '../../core/layer';
import { frameBoxes, moveFrameContent, OpError, perFrameLayers, renderFrameMoved, steadyLayers } from '../../core/ops';
import '../../styles/alignframes.css';
import { Dialog, row } from '../dialog';
import { cssVar, h } from '../dom';
import { toast } from '../feedback';
import { Dropdown, segmented } from '../widgets';

type Basis = 'first' | 'canvas';
type Scope = 'layer' | 'all';

/** The choices made last time, for the next (they last while the app is open). */
const last: { ax: AlignX; ay: AlignY; basis: Basis; scope: Scope } = { ax: 'center', ay: 'bottom', basis: 'first', scope: 'all' };

const PANE_W = 236;
const PANE_H = 196;

/** Which frames to line up: all, a tag's or the run selected in the timeline. */
function frameChoices(d: Doc): { value: string; label: string; frames: number[] }[] {
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const out = [{ value: 'all', label: `All frames (${d.frames.length})`, frames: range(0, d.frames.length - 1) }];
  for (const t of d.tags) out.push({ value: `tag:${t.id}`, label: `Tag: ${t.name} (${t.to - t.from + 1})`, frames: range(t.from, t.to) });
  const sel = selectedFrames(d);
  if (sel.length > 1) out.push({ value: 'sel', label: `Selected frames ${sel[0] + 1}–${sel[sel.length - 1] + 1}`, frames: sel });
  return out;
}

/** A frame drawn to fit a preview pane. */
function fitted(src: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const c = createCanvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)));
  c.ctx.imageSmoothingEnabled = k < 1;
  c.ctx.imageSmoothingQuality = 'high';
  c.ctx.drawImage(src, 0, 0, c.canvas.width, c.canvas.height);
  return c.canvas;
}

/** Animation › Align Frames. */
export async function alignFramesDialog() {
  if (!app.doc) return;
  const d: Doc = app.doc;
  app.finishTool();
  player.stop();
  const perFrame = perFrameLayers(d);
  // a layer drawn the same on every frame (a ground shadow) is lined up already: it stays put and isn't measured
  const steady = steadyLayers(d, perFrame);
  const all = perFrame.filter((l) => !steady.has(l));
  if (!all.length) {
    toast('Every layer here is the same on all frames, so there is nothing to line up.');
    return;
  }
  const choices = frameChoices(d);
  const tag = d.tagAt();
  let choice = choices.find((c) => c.value === 'sel') ?? choices.find((c) => tag && c.value === `tag:${tag.id}`) ?? choices[0];
  const o = { ...last, basis: d.frames.length > 1 ? last.basis : ('canvas' as Basis) };

  // the layers each choice moves, and the boxes around their drawing on each frame (worked out when first needed)
  const active = d.active;
  const layersFor = (scope: Scope): RasterLayer[] => (scope === 'all' ? all : isRaster(active) && active.animated && !steady.has(active) ? [active] : []);
  // locked and reference layers stay where they are, so they are not measured either
  const movable = (l: RasterLayer) => !l.locked && !l.reference;
  const boxCache = new Map<Scope, Map<number, Rect | null>>();
  const boxes = (scope: Scope, frames: number[]): (Rect | null)[] => {
    let m = boxCache.get(scope);
    if (!m) boxCache.set(scope, (m = new Map()));
    const missing = frames.filter((i) => !m!.has(i));
    if (missing.length) {
      const layers = layersFor(scope).filter(movable);
      // hidden layers move along with the rest, but what they hold doesn't count
      const shown = layers.filter((l) => l.visible);
      frameBoxes(d, missing, shown.length ? shown : layers).forEach((b, j) => m!.set(missing[j], b));
    }
    return frames.map((i) => m!.get(i) ?? null);
  };

  /** Everything the choices lead to. */
  const plan = () => {
    const frames = choice.frames;
    const layers = layersFor(o.scope);
    const moving = layers.filter(movable);
    const locked = layers.filter((l) => l.locked);
    const refs = layers.filter((l) => l.reference && !l.locked);
    const b = moving.length ? boxes(o.scope, frames) : frames.map(() => null);
    const refAt = b.findIndex((x) => x);
    const target = o.basis === 'canvas' ? d.rect : refAt >= 0 ? b[refAt] : null;
    const offsets = o.basis === 'canvas' ? alignTo(b, target, o.ax, o.ay) : alignOffsets(b, 0, o.ax, o.ay);
    const stats = offsetStats(offsets);
    return { frames, layers, moving, locked, refs, boxes: b, refAt, target, offsets, stats };
  };

  const dlg = new Dialog<boolean>('Align Frames', { icon: 'move', width: 520, className: 'alf-dialog' });
  const framesSel = new Dropdown<string>(
    choices.map((c) => ({ value: c.value, label: c.label })),
    choice.value,
    (v) => {
      choice = choices.find((c) => c.value === v) ?? choices[0];
      refresh();
    },
    250,
  );
  const hSeg = segmented<AlignX>(
    [
      { value: 'left', label: 'Left' },
      { value: 'center', label: 'Center' },
      { value: 'right', label: 'Right' },
      { value: 'none', label: 'Off', tip: "Don't move frames sideways" },
    ],
    o.ax,
    (v) => {
      o.ax = v;
      refresh();
    },
  );
  const vSeg = segmented<AlignY>(
    [
      { value: 'top', label: 'Top' },
      { value: 'middle', label: 'Middle' },
      { value: 'bottom', label: 'Bottom' },
      { value: 'none', label: 'Off', tip: "Don't move frames up or down" },
    ],
    o.ay,
    (v) => {
      o.ay = v;
      refresh();
    },
  );
  const basisSeg = segmented<Basis>(
    [
      { value: 'first', label: 'First frame', tip: 'Line every frame up with the first of them' },
      { value: 'canvas', label: 'Canvas', tip: 'Line every frame up with the edges or middle of the canvas' },
    ],
    o.basis,
    (v) => {
      o.basis = v;
      refresh();
    },
  );
  const scopeSeg = segmented<Scope>(
    [
      { value: 'layer', label: 'Current layer', tip: isRaster(active) ? `Only "${active.name}"` : undefined },
      { value: 'all', label: 'All layers', tip: 'Every layer with its own pixels on each frame moves together' },
    ],
    o.scope,
    (v) => {
      o.scope = v;
      refresh();
    },
  );

  // the preview: the chosen frames playing, before and after, with the lines they are lined up on
  const fit = Math.min(PANE_W / d.width, PANE_H / d.height);
  const k = fit >= 1 ? Math.floor(fit) : fit;
  const paneCanvas = () => {
    const c = h('canvas', { class: 'alf-canvas' });
    const dpr = Math.max(1, devicePixelRatio || 1);
    c.width = Math.round(d.width * k * dpr);
    c.height = Math.round(d.height * k * dpr);
    c.style.width = `${Math.round(d.width * k)}px`;
    c.style.height = `${Math.round(d.height * k)}px`;
    return c;
  };
  const beforeC = paneCanvas();
  const afterC = paneCanvas();
  const counter = h('span', { class: 'alf-counter' });
  const pane = (cap: string, c: HTMLCanvasElement) =>
    h('div', { class: 'alf-pane' }, h('div', { class: 'alf-cap' }, cap), h('div', { class: 'alf-view', dataset: { tip: 'Click to pause or play' } }, c));
  const panes = h('div', { class: 'alf-panes' }, pane('Before', beforeC), pane('After', afterC));
  const summary = h('div', { class: 'alf-summary' });

  const dpr = Math.max(1, devicePixelRatio || 1);
  const scale = k * dpr;
  const beforeCache = new Map<number, HTMLCanvasElement>();
  const afterCache = new Map<string, HTMLCanvasElement>();
  const beforeOf = (i: number) => {
    let c = beforeCache.get(i);
    if (!c) beforeCache.set(i, (c = fitted(d.renderFrame(i), scale)));
    return c;
  };
  const afterOf = (i: number, by: Point, layers: RasterLayer[]) => {
    if (!by.x && !by.y) return beforeOf(i);
    const key = `${i}|${by.x},${by.y}|${layers.map((l) => l.id).join(',')}`;
    let c = afterCache.get(key);
    if (!c) afterCache.set(key, (c = fitted(renderFrameMoved(d, i, layers, by), scale)));
    return c;
  };

  let current = plan();
  let at = 0;
  let playing = d.frames.length > 1;
  let timer = 0;

  const paint = (c: HTMLCanvasElement, frame: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = checkerPattern(ctx, Math.round(6 * dpr), cssVar('--c-checker-a') || '#ccc', cssVar('--c-checker-b') || '#fff');
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(frame, 0, 0);
    const t = current.target;
    if (!t) return;
    const g = alignGuides(t, o.ax, o.ay);
    ctx.fillStyle = cssVar('--c-accent') || '#ffb23f';
    ctx.globalAlpha = 0.85;
    const line = Math.max(1, Math.round(dpr));
    if (g.x !== null) ctx.fillRect(Math.min(c.width - line, Math.round(g.x * scale)), 0, line, c.height);
    if (g.y !== null) ctx.fillRect(0, Math.min(c.height - line, Math.round(g.y * scale)), c.width, line);
    ctx.globalAlpha = 1;
  };
  const show = () => {
    const { frames, offsets, moving } = current;
    at = ((at % frames.length) + frames.length) % frames.length;
    const i = frames[at];
    paint(beforeC, beforeOf(i));
    paint(afterC, moving.length ? afterOf(i, offsets[at], moving) : beforeOf(i));
    counter.textContent = `Frame ${i + 1}${playing ? '' : ' (paused)'}`;
  };
  const tick = () => {
    window.clearTimeout(timer);
    if (!playing || !dlg.isOpen) return;
    timer = window.setTimeout(() => {
      at++;
      show();
      tick();
    }, Math.max(20, d.frames[current.frames[at]]?.duration ?? 100));
  };
  panes.addEventListener('click', () => {
    playing = !playing && current.frames.length > 1;
    show();
    tick();
  });

  let ok: HTMLButtonElement;
  function refresh() {
    current = plan();
    const { frames, layers, moving, locked, refs, boxes: b, refAt, stats } = current;
    const n = frames.length;
    let text = '';
    let can = false;
    if (!layers.length) {
      text = isRaster(active)
        ? `"${active.name}" is the same on every frame, so it can't be lined up frame by frame. Choose All layers.`
        : 'The current layer has no pixels. Choose All layers.';
    } else if (!moving.length) {
      text =
        layers.length > 1
          ? 'Every layer that changes from frame to frame is locked or a reference layer.'
          : `"${layers[0].name}" is ${layers[0].locked ? 'locked' : 'a reference layer, which stays put'}.`;
    } else if (!b.some((x) => x)) {
      text = 'Nothing is drawn on these frames.';
    } else if (o.ax === 'none' && o.ay === 'none') {
      text = 'Choose a side or middle to line the frames up on.';
    } else if (!stats.moved) {
      text = o.basis === 'first' && refAt >= 0 ? `These frames already line up with frame ${frames[refAt] + 1}.` : 'These frames already line up.';
    } else {
      can = true;
      text = `Moves ${stats.moved} of ${n} frame${n === 1 ? '' : 's'}, by up to ${stats.most} px${o.basis === 'first' && refAt >= 0 ? `, to line up with frame ${frames[refAt] + 1}` : ''}.`;
      if (locked.length) text += ` Locked layers stay put: ${locked.map((l) => `"${l.name}"`).join(', ')}.`;
      if (refs.length) text += ` Reference layers stay put: ${refs.map((l) => `"${l.name}"`).join(', ')}.`;
      if (o.scope === 'all' && steady.size) text += ` Layers drawn the same on every frame stay put: ${[...steady].map((l) => `"${l.name}"`).join(', ')}.`;
    }
    summary.textContent = text;
    summary.classList.toggle('warn', !can && !!layers.length && !(stats.moved === 0 && b.some((x) => x) && (o.ax !== 'none' || o.ay !== 'none')));
    ok.disabled = !can;
    last.ax = o.ax;
    last.ay = o.ay;
    if (d.frames.length > 1) last.basis = o.basis;
    last.scope = o.scope;
    show();
    tick();
  }

  dlg.add(
    row('Frames', framesSel.el),
    row('Horizontal', hSeg.el),
    row('Vertical', vSeg.el),
    row('Relative to', basisSeg.el),
    row('Layers', scopeSeg.el),
    panes,
    h('div', { class: 'alf-foot' }, h('span', { class: 'form-hint' }, 'Bottom and center keep a character standing on one spot.'), counter),
    summary,
  );
  dlg.button('Cancel', false);
  ok = dlg.button('OK', true, { primary: true });
  refresh();
  const res = await dlg.open();
  window.clearTimeout(timer);
  if (!res) return;
  const { frames, offsets, moving, stats } = current;
  const map = new Map<number, Point>();
  frames.forEach((i, j) => map.set(i, offsets[j]));
  try {
    if (moveFrameContent(d, map, moving)) toast(`Moved ${stats.moved} frame${stats.moved === 1 ? '' : 's'} into line.`, 'ok');
  } catch (err) {
    if (err instanceof OpError) toast(err.message);
    else throw err;
  }
}
