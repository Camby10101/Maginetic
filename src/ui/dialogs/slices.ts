// Slices (Pixel › Slices): named boxes on the sprite for the game to read back. Hitboxes and hurtboxes that
// come and go with the frames, a pivot at the feet, the stretchable middle of a 9-slice panel. New Slice makes
// one from the selection (or from what is drawn); the Slices dialog renames, recolours and reshapes them frame
// by frame, as one undoable step.
import { saveSettings, settings } from '../../app/settings';
import { cloneSlices, type Doc } from '../../core/doc';
import { uid } from '../../core/events';
import type { Rect } from '../../core/geom';
import { isShown } from '../../core/groups';
import { isRaster, type RasterLayer } from '../../core/layer';
import { frameBoxes, steadyLayers } from '../../core/ops';
import {
  duplicateSlice,
  hideSliceOn,
  newSliceKey,
  pasteBoxInto,
  setSliceKey,
  shownFramesText,
  SLICE_KINDS,
  sliceAt,
  uniqueSliceName,
  type KeyScope,
  type Slice,
  type SliceKey,
  type SliceKind,
} from '../../core/slices';
import '../../styles/slices.css';
import { highlightSlice } from '../../view/sliceoverlay';
import { Dialog, row } from '../dialog';
import { h, replace as fill } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, NumberField, segmented } from '../widgets';
import { userDataFields } from './userdata';

const KIND_ORDER: SliceKind[] = ['hitbox', 'hurtbox', 'pivot', 'nine', 'box'];
const KIND_SHORT: Record<SliceKind, string> = { hitbox: 'Hitbox', hurtbox: 'Hurtbox', pivot: 'Pivot', nine: '9-Slice', box: 'Box' };
const KIND_HINT: Record<SliceKind, string> = {
  hitbox: 'Where an attack hurts. It usually shows on the active frames only: pick This frame only, or hide it later from the frame where the swing ends.',
  hurtbox: 'Where the character can be hit. Usually the same on every frame, a little smaller than the body.',
  pivot: 'The point the game places and turns the sprite around: it starts at the feet, the bottom middle of the box.',
  nine: 'A panel or button that stretches: the corners stay as drawn and the middle stretches. The dashed lines mark the middle.',
  box: 'Any other named box your game reads, such as a spawn point or a trigger area.',
};
const SCOPE_CHOICES: { value: KeyScope; label: string; tip: string }[] = [
  { value: 'all', label: 'All frames', tip: 'The same box on every frame' },
  { value: 'from', label: 'From here on', tip: 'From this frame until the next frame where the box changes' },
  { value: 'only', label: 'This frame only', tip: 'This frame alone; the next frame keeps what it had' },
];
const SWATCHES = ['#e0565b', '#f28c3a', '#f7e26b', '#5fcf80', '#4fa3e0', '#9a6bd8', '#e86bb5', '#ffffff'];

/** Where a new slice starts: the selection, else what is drawn on this frame, else the whole canvas. */
function startBox(d: Doc): { box: Rect; from: string } {
  const sel = d.selection.active ? d.selection.bounds : null;
  if (sel && sel.w > 0 && sel.h > 0) return { box: { ...sel }, from: 'the selection' };
  const layers = d.layers.filter((l): l is RasterLayer => isRaster(l) && isShown(l) && !l.reference);
  // What this frame has of its own comes first: a background or a ground shadow that is the same on every frame is
  // rarely part of a hitbox, whether it is one shared picture or drawn again on each frame. The rest count only when
  // nothing else is drawn here.
  const steady = steadyLayers(d, layers);
  const own = layers.filter((l) => l.animated && !steady.has(l));
  const drawn = (own.length ? frameBoxes(d, [d.frameIndex], own)[0] : null) ?? frameBoxes(d, [d.frameIndex], layers)[0];
  const canvas = { x: 0, y: 0, w: d.width, h: d.height };
  if (drawn) {
    const x = Math.max(0, drawn.x);
    const y = Math.max(0, drawn.y);
    const w = Math.min(d.width, drawn.x + drawn.w) - x;
    const h = Math.min(d.height, drawn.y + drawn.h) - y;
    if (w > 0 && h > 0) return { box: { x, y, w, h }, from: 'what is drawn on this frame' };
  }
  return { box: canvas, from: 'the whole canvas' };
}

const fieldOpts = (value: number, min: number, onChange: (v: number) => void) => ({ value, min, max: 99_999, step: 1, width: 54, onChange });

/** The slice picked last in the Slices dialog, per document: the slice commands act on it. */
const lastPicked = new WeakMap<Doc, string>();
/** A slice's box on one frame, copied to paste on another (Copy Box and Paste Box). */
let boxClip: { slice: string; name: string; box: Rect } | null = null;

const boxText = (b: Rect) => `X ${b.x}, Y ${b.y}, ${b.w} × ${b.h}`;

/**
 * The New Slice dialog. With `into`, the slice is only made and handed back (the Slices dialog adds it to its own
 * list); otherwise it goes into the document as one undoable step.
 */
export async function newSliceDialog(d: Doc, into?: Slice[]): Promise<Slice | null> {
  const n = d.frames.length;
  const start = startBox(d);
  let kind: SliceKind = 'hitbox';
  let named = false;
  let scope: KeyScope = n > 1 ? 'only' : 'all';
  const box = { ...start.box };
  const existing = into ?? d.slices;

  const dlg = new Dialog<boolean>('New Slice', { icon: 'slice', width: 470, className: 'slc-new' });
  const name = h('input', { class: 'input wide', type: 'text', spellcheck: false, maxLength: 100 });
  name.value = uniqueSliceName(existing, SLICE_KINDS[kind].name);
  name.addEventListener('input', () => (named = name.value.trim() !== ''));
  const hint = h('div', { class: 'slc-hint' });
  const scopeSeg = segmented(SCOPE_CHOICES, scope, (v) => (scope = v));
  const pickKind = (k: SliceKind) => {
    kind = k;
    if (!named) name.value = uniqueSliceName(existing, SLICE_KINDS[k].name);
    hint.textContent = KIND_HINT[k];
    // hitboxes come and go; the rest are usually there throughout
    if (n > 1) {
      scope = k === 'hitbox' ? 'only' : 'all';
      scopeSeg.set(scope);
    }
  };
  const kinds = segmented(
    KIND_ORDER.map((k) => ({ value: k, label: KIND_SHORT[k], tip: SLICE_KINDS[k].label })),
    kind,
    (k) => pickKind(k),
  );
  // a box that misses the canvas would never show: say so, and don't make it
  const outside = h('div', { class: 'slc-warn', hidden: true }, 'This box is outside the canvas, so it would never show. Move it so part of it is on the sprite.');
  let make: HTMLButtonElement | null = null;
  const check = () => {
    const off = box.x >= d.width || box.y >= d.height || box.x + box.w <= 0 || box.y + box.h <= 0;
    outside.hidden = !off;
    if (make) make.disabled = off;
  };
  const set = (k: keyof Rect) => (v: number) => ((box[k] = v), check());
  const fx = new NumberField(fieldOpts(box.x, -99_999, set('x')));
  const fy = new NumberField(fieldOpts(box.y, -99_999, set('y')));
  const fw = new NumberField(fieldOpts(box.w, 1, set('w')));
  const fh = new NumberField(fieldOpts(box.h, 1, set('h')));
  const fromSel = start.from === 'the selection';
  dlg.add(
    row('Kind', kinds.el),
    hint,
    row('Name', name),
    row('Box', h('div', { class: 'slc-xywh' }, 'X', fx.el, 'Y', fy.el, 'W', fw.el, 'H', fh.el)),
    outside,
    h('div', { class: 'slc-note' }, fromSel ? 'Starts from the selection.' : `Starts from ${start.from}. Make a selection first to start from that instead.`),
    n > 1 ? row('Frames', scopeSeg.el) : null,
    n > 1 ? h('div', { class: 'slc-note' }, `On frame ${d.frameIndex + 1} of ${n}. Pick another frame on the timeline before making a slice that starts there.`) : null,
  );
  hint.textContent = KIND_HINT[kind];
  dlg.button('Cancel', null);
  make = dlg.button(into ? 'Add' : 'Create', true, { primary: true });
  // Enter in a field also reaches the primary button: it must not make a box that was just found to be off the sprite
  dlg.beforeClose = (v) => !(v && make?.disabled);
  check();
  if (!(await dlg.open())) return null;

  const slice: Slice = {
    id: uid('S'),
    name: uniqueSliceName(existing, name.value.trim() || SLICE_KINDS[kind].name),
    color: SLICE_KINDS[kind].color,
    keys: [],
  };
  const key = newSliceKey(kind, box);
  let made = setSliceKey(slice, d.frameIndex, key, scope, n);
  // a slice that starts on a later frame is hidden before it
  if (scope !== 'all' && d.frameIndex > 0) made = { ...made, keys: [{ frame: 0, x: 0, y: 0, w: 0, h: 0 }, ...made.keys] };
  if (into) return made;
  d.addSlice(made);
  if (!settings.showSlices) {
    settings.showSlices = true;
    saveSettings();
  }
  toast(`Made the slice "${made.name}" (${shownFramesText(made, n)}). Pixel › Slices › Slices… changes it, and sprite sheet JSON and Aseprite files keep it.`, 'ok', 4600);
  return made;
}

/** The Slices dialog: every slice of the document, and the one picked to change. OK keeps the changes as one step. */
export async function slicesDialog(d: Doc): Promise<void> {
  const original = d.slices;
  let work = cloneSlices(d.slices);
  let picked = work[0]?.id ?? null;
  const startFrame = d.frameIndex;
  // per slice: where changes go (kept once shown or picked), and the last box it showed, for Show Here
  const scopes = new Map<string, KeyScope>();
  const seen = new Map<string, Omit<SliceKey, 'frame'>>();
  const n = () => d.frames.length;
  const preview = () => {
    d.slices = work;
    highlightSlice(picked);
    d.events.emit('slices', undefined);
  };

  const dlg = new Dialog<boolean>('Slices', { icon: 'slice', width: 664, className: 'slc-dlg' });
  const list = h('div', { class: 'slc-list', tabIndex: 0 });
  const props = h('div', { class: 'slc-props' });
  const frameLabel = h('span', { class: 'slc-frame' });
  const prevBtn = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Previous frame' } }, '◀');
  const nextBtn = h('button', { class: 'btn small', type: 'button', dataset: { tip: 'Next frame' } }, '▶');
  const go = (i: number) => {
    if (d.gotoFrame(((i % n()) + n()) % n())) render();
  };
  prevBtn.addEventListener('click', () => go(d.frameIndex - 1));
  nextBtn.addEventListener('click', () => go(d.frameIndex + 1));
  const newBtn = h('button', { class: 'btn', type: 'button' }, '+ New Slice…');
  newBtn.addEventListener('click', async () => {
    const s = await newSliceDialog(d, work);
    if (!s) return;
    work = [...work, s];
    picked = s.id;
    render();
  });
  const dupBtn = h('button', { class: 'btn', type: 'button', dataset: { tip: 'Make a copy of the slice, with the same boxes on the same frames' } }, 'Duplicate');
  dupBtn.addEventListener('click', () => {
    const s = work.find((x) => x.id === picked);
    if (!s) return;
    const copy = duplicateSlice(s, work, uid('S'));
    const i = work.indexOf(s);
    work = [...work.slice(0, i + 1), copy, ...work.slice(i + 1)];
    picked = copy.id;
    render();
  });
  const delBtn = h('button', { class: 'btn danger', type: 'button' }, 'Delete');
  delBtn.addEventListener('click', () => {
    if (!picked) return;
    const i = work.findIndex((s) => s.id === picked);
    work = work.filter((s) => s.id !== picked);
    picked = work[Math.min(i, work.length - 1)]?.id ?? null;
    render();
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = work.findIndex((s) => s.id === picked);
    const next = work[Math.max(0, Math.min(work.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      picked = next.id;
      render();
    }
  });

  const replace = (s: Slice) => {
    work = work.map((x) => (x.id === s.id ? s : x));
    preview();
  };

  const renderList = () => {
    fill(
      list,
      ...work.map((s) =>
        h(
          'div',
          { class: `slc-item${s.id === picked ? ' on' : ''}`, onclick: () => ((picked = s.id), render()) },
          h('span', { class: 'slc-chip', style: { background: s.color } }),
          h('span', { class: 'slc-name' }, s.name),
          h('span', { class: 'slc-when' }, shownFramesText(s, n())),
        ),
      ),
      work.length ? null : h('div', { class: 'slc-empty' }, 'No slices yet. Select an area on the canvas, then press New Slice.'),
    );
    delBtn.disabled = dupBtn.disabled = !picked;
  };

  const renderProps = () => {
    const s = work.find((x) => x.id === picked);
    frameLabel.textContent = `Frame ${d.frameIndex + 1} of ${n()}`;
    if (!s) {
      fill(props, h('div', { class: 'slc-empty' }, 'Pick a slice on the left to change it.'));
      return;
    }
    const frame = d.frameIndex;
    const key = sliceAt(s, frame);
    if (!scopes.has(s.id)) scopes.set(s.id, s.keys.length > 1 ? 'from' : 'all');
    const scope = scopes.get(s.id)!;
    if (key) seen.set(s.id, stripFrame(key));

    const name = h('input', { class: 'input wide', type: 'text', spellcheck: false, maxLength: 100, value: s.name });
    name.addEventListener('change', () => {
      const v = name.value.trim();
      if (!v) return void (name.value = latest().name);
      const unique = uniqueSliceName(work.filter((x) => x.id !== s.id), v);
      name.value = unique;
      replace({ ...latest(), name: unique });
      renderList();
    });
    const chips = h(
      'div',
      { class: 'slc-swatches' },
      ...SWATCHES.map((c) =>
        h('button', {
          class: `slc-swatch${c === s.color ? ' on' : ''}`,
          type: 'button',
          tabIndex: -1,
          style: { background: c },
          dataset: { tip: c },
          onclick: () => (replace({ ...latest(), color: c }), render()),
        }),
      ),
    );

    // the box on this frame, or the one it last had, to show again
    const remembered = seen.get(s.id);
    const shown = key ?? lastBox(s, frame) ?? (remembered ? { ...remembered, frame } : null);
    const latest = () => work.find((x) => x.id === s.id) ?? s;
    const when = h('span', { class: 'slc-when' }, ` · shows on ${shownFramesText(s, n())}`);
    /** A change that leaves the fields as they are, so Tab still moves on between them. */
    const quiet = (next: Slice) => {
      replace(next);
      renderList();
      when.textContent = ` · shows on ${shownFramesText(next, n())}`;
    };
    const put = (patch: Partial<Rect>) => {
      const cur = sliceAt(latest(), frame) ?? shown;
      if (!cur) return;
      quiet(setSliceKey(latest(), frame, { ...stripFrame(cur), ...patch }, scopes.get(s.id) ?? scope, n()));
    };
    const boxRow = h('div', { class: 'slc-xywh' });
    if (shown) {
      const fx = new NumberField(fieldOpts(shown.x, -99_999, (v) => put({ x: v })));
      const fy = new NumberField(fieldOpts(shown.y, -99_999, (v) => put({ y: v })));
      const fw = new NumberField(fieldOpts(shown.w, 1, (v) => put({ w: v })));
      const fh = new NumberField(fieldOpts(shown.h, 1, (v) => put({ h: v })));
      for (const f of [fx, fy, fw, fh]) f.el.disabled = !key;
      boxRow.append('X', fx.el, 'Y', fy.el, 'W', fw.el, 'H', fh.el);
    }
    const sel = d.selection.active ? d.selection.bounds : null;
    const useSel = h('button', { class: 'btn small', type: 'button', disabled: !sel, dataset: { keep: 'use-sel', tip: sel ? 'Make the box the selection’s box' : 'Select an area on the canvas first' } }, 'Use Selection');
    useSel.addEventListener('click', () => {
      if (!sel) return;
      const cur = sliceAt(latest(), frame) ?? shown;
      const next = { ...(cur ? stripFrame(cur) : {}), x: sel.x, y: sel.y, w: sel.w, h: sel.h };
      replace(setSliceKey(latest(), frame, next, scopes.get(s.id) ?? scope, n()));
      render();
    });
    // hiding goes by "Changes go to", but never further than every frame but this one's neighbours: with All
    // frames it hides the slice on this frame only (Delete is for a slice that should go everywhere)
    const hideScope = (sc: KeyScope): Exclude<KeyScope, 'all'> => (sc === 'all' ? 'only' : sc);
    const hideShow = h(
      'button',
      { class: 'btn small', type: 'button', dataset: { keep: 'hide-show', tip: key ? (scope === 'from' ? 'Hide it from this frame on' : 'Hide it on this frame only') : 'Show its last box here again' } },
      key ? 'Hide Here' : 'Show Here',
    );
    hideShow.disabled = !key && !shown;
    hideShow.addEventListener('click', () => {
      const sc = scopes.get(s.id) ?? scope;
      const cur = latest();
      if (key) replace(hideSliceOn(cur, frame, hideScope(sc), n()));
      else if (shown) replace(setSliceKey(cur, frame, stripFrame(shown), sc, n()));
      render();
    });
    // a box copied on one frame and pasted on another (or into another slice), where "Changes go to" says
    const copyBox = h('button', { class: 'btn small', type: 'button', dataset: { keep: 'copy-box', tip: key ? 'Copy the box on this frame, to paste on another frame' : 'It has no box on this frame to copy' } }, 'Copy Box');
    copyBox.disabled = !key;
    copyBox.addEventListener('click', () => {
      // the box as it is now: the fields may have changed it since the panel was drawn
      const k = sliceAt(latest(), frame);
      if (!k) return;
      boxClip = { slice: s.id, name: latest().name, box: { x: k.x, y: k.y, w: k.w, h: k.h } };
      render();
    });
    const clip = boxClip;
    const pasteBox = h('button', { class: 'btn small', type: 'button', dataset: { keep: 'paste-box', tip: clip ? `Put the box copied from "${clip.name}" here (${boxText(clip.box)})` : 'Copy a box first' } }, 'Paste Box');
    pasteBox.disabled = !clip;
    pasteBox.addEventListener('click', () => {
      if (!clip) return;
      replace(pasteBoxInto(latest(), frame, clip.box, scopes.get(s.id) ?? scope, n()));
      render();
    });
    const scopeSeg = segmented(SCOPE_CHOICES, scope, (v) => scopes.set(s.id, v));

    // the 9-slice middle and the pivot are the same on every frame, inside each frame's box
    const any = s.keys.find((k) => k.w && k.h) ?? null;
    const center = any?.center ?? null;
    const pivot = any?.pivot ?? null;
    /** Changes every shown key; `rebuild` when rows come or go (a box ticked), not while typing in a field. */
    const everyKey = (fn: (k: SliceKey) => SliceKey, rebuild = true) => {
      const cur = latest();
      const next = { ...cur, keys: cur.keys.map((k) => (k.w && k.h ? fn({ ...k }) : k)) };
      if (rebuild) {
        replace(next);
        render();
      } else quiet(next);
    };
    const clampCenter = (k: SliceKey, c: Rect): Rect => {
      const x = Math.max(0, Math.min(k.w - 1, c.x));
      const y = Math.max(0, Math.min(k.h - 1, c.y));
      return { x, y, w: Math.max(1, Math.min(k.w - x, c.w)), h: Math.max(1, Math.min(k.h - y, c.h)) };
    };
    const nineBox = checkbox('9-slice middle', !!center, (on) =>
      everyKey((k) => {
        if (on) k.center = clampCenter(k, { x: Math.floor(k.w / 4), y: Math.floor(k.h / 4), w: k.w - 2 * Math.floor(k.w / 4), h: k.h - 2 * Math.floor(k.h / 4) });
        else delete k.center;
        return k;
      }),
    );
    const centerRow = h('div', { class: 'slc-xywh' });
    if (center) {
      const cf: NumberField[] = [];
      // the middle has to fit in the box: the fields show what it was clamped to
      const setC = (patch: Partial<Rect>) => {
        everyKey((k) => ((k.center = clampCenter(k, { ...(k.center ?? center), ...patch })), k), false);
        const c = latest().keys.find((k) => k.w && k.h && k.center)?.center;
        if (c) [c.x, c.y, c.w, c.h].forEach((v, i) => cf[i].set(v));
      };
      cf.push(
        new NumberField(fieldOpts(center.x, 0, (v) => setC({ x: v }))),
        new NumberField(fieldOpts(center.y, 0, (v) => setC({ y: v }))),
        new NumberField(fieldOpts(center.w, 1, (v) => setC({ w: v }))),
        new NumberField(fieldOpts(center.h, 1, (v) => setC({ h: v }))),
      );
      centerRow.append('X', cf[0].el, 'Y', cf[1].el, 'W', cf[2].el, 'H', cf[3].el);
    }
    const pivotBox = checkbox('Pivot', !!pivot, (on) =>
      everyKey((k) => {
        if (on) k.pivot = { x: Math.floor(k.w / 2), y: k.h };
        else delete k.pivot;
        return k;
      }),
    );
    nineBox.el.dataset.keep = 'nine';
    pivotBox.el.dataset.keep = 'pivot';
    const pivotRow = h('div', { class: 'slc-xywh' });
    if (pivot) {
      const setP = (p: Partial<{ x: number; y: number }>) => everyKey((k) => ((k.pivot = { ...(k.pivot ?? pivot), ...p }), k), false);
      const feet = h('button', { class: 'btn small', type: 'button', dataset: { keep: 'feet', tip: 'The bottom middle of the box' } }, 'Feet');
      feet.addEventListener('click', () => everyKey((k) => ((k.pivot = { x: Math.floor(k.w / 2), y: k.h }), k)));
      const mid = h('button', { class: 'btn small', type: 'button', dataset: { keep: 'middle', tip: 'The middle of the box' } }, 'Middle');
      mid.addEventListener('click', () => everyKey((k) => ((k.pivot = { x: Math.floor(k.w / 2), y: Math.floor(k.h / 2) }), k)));
      pivotRow.append(
        'X', new NumberField(fieldOpts(pivot.x, -99_999, (v) => setP({ x: v }))).el,
        'Y', new NumberField(fieldOpts(pivot.y, -99_999, (v) => setP({ y: v }))).el,
        feet,
        mid,
      );
    }

    const ud = userDataFields(s.data, () => {
      const next: Slice = { ...latest() };
      const v = ud.value();
      if (v) next.data = v;
      else delete next.data;
      replace(next);
    });
    fill(
      props,
      row('Name', name),
      row('Color', chips),
      h('div', { class: 'slc-sub' }, key ? `Box on frame ${frame + 1}` : `Hidden on frame ${frame + 1}`, when),
      shown ? boxRow : null,
      h('div', { class: 'slc-actions' }, useSel, hideShow, copyBox, pasteBox),
      n() > 1 ? row('Changes go to', scopeSeg.el) : null,
      h('div', { class: 'slc-sub' }, 'Middle and pivot'),
      h('div', { class: 'slc-toggle' }, nineBox.el),
      center ? centerRow : null,
      h('div', { class: 'slc-toggle' }, pivotBox.el),
      pivot ? pivotRow : null,
      h('div', { class: 'slc-note' }, 'The middle and the pivot are measured from the box’s top-left corner and are the same on every frame. The pivot is a point between pixels: Feet puts it on the bottom edge.'),
      ...ud.els,
    );
  };

  const render = () => {
    // a control that rebuilds the panel keeps the keyboard: its new copy takes the focus back
    const keep = (document.activeElement as HTMLElement | null)?.dataset?.keep;
    if (picked) lastPicked.set(d, picked);
    renderList();
    renderProps();
    prevBtn.disabled = nextBtn.disabled = n() < 2;
    preview();
    if (keep) {
      const again = props.querySelector<HTMLButtonElement>(`[data-keep="${keep}"]`);
      if (again && !again.disabled) again.focus();
      else dlg.focusFirst(props);
    }
  };

  dlg.add(
    h(
      'div',
      { class: 'slc-main' },
      h('div', { class: 'slc-left' }, list, h('div', { class: 'slc-list-btns' }, newBtn, dupBtn, delBtn)),
      h('div', { class: 'slc-right' }, h('div', { class: 'slc-nav' }, prevBtn, frameLabel, nextBtn), props),
    ),
  );
  dlg.button('Cancel', null);
  dlg.button('OK', true, { primary: true });
  render();
  const ok = await dlg.open();
  highlightSlice(null);
  d.slices = original;
  // Cancel puts everything back, the frame picked with the arrows included
  if (!ok && d.frameIndex !== startFrame && startFrame < d.frames.length) d.gotoFrame(startFrame);
  if (ok && JSON.stringify(work) !== JSON.stringify(original)) {
    const next = work;
    d.structural('Edit Slices', () => (d.slices = next), 'slice', 0);
  } else d.events.emit('slices', undefined);
}

// ---------- slice commands (Pixel › Slices) ----------

/**
 * The slice a command acts on: the one picked last in the Slices dialog, else the only one; with several and
 * none picked yet, the user picks it.
 */
async function commandSlice(d: Doc, title: string, what: string): Promise<Slice | null> {
  if (!d.slices.length) {
    toast('This sprite has no slices yet. Pixel › Slices › New Slice makes one.');
    return null;
  }
  const last = d.slices.find((s) => s.id === lastPicked.get(d));
  if (last) return last;
  if (d.slices.length === 1) return d.slices[0];
  let id = d.slices[0].id;
  const dlg = new Dialog<boolean>(title, { icon: 'slice', width: 380 });
  const dd = new Dropdown<string>(d.slices.map((s) => ({ value: s.id, label: s.name })), id, (v) => (id = v), 220);
  dlg.add(row('Slice', dd.el), h('div', { class: 'form-hint' }, `Pick the slice ${what}. The slice you pick in the Slices dialog is used next time.`));
  dlg.button('Cancel', false);
  dlg.button('OK', true, { primary: true });
  if (!(await dlg.open())) return null;
  lastPicked.set(d, id);
  return d.slices.find((s) => s.id === id) ?? null;
}

/** Duplicate Slice: a copy with the same boxes on the same frames, as one undoable step. */
export async function duplicateSliceCommand(d: Doc) {
  const s = await commandSlice(d, 'Duplicate Slice', 'to duplicate');
  if (!s) return;
  const copy = duplicateSlice(s, d.slices, uid('S'));
  d.structural('Duplicate Slice', () => d.slices.splice(d.slices.indexOf(s) + 1, 0, copy), 'slice', 0);
  lastPicked.set(d, copy.id);
  if (!settings.showSlices) {
    settings.showSlices = true;
    saveSettings();
  }
  toast(`Made "${copy.name}", a copy of "${s.name}". Pixel › Slices › Slices… changes it.`, 'ok');
}

/** Copy Slice Box: the slice's box on this frame, to paste on another frame. */
export async function copySliceBoxCommand(d: Doc) {
  const s = await commandSlice(d, 'Copy Slice Box', 'whose box to copy');
  if (!s) return;
  const k = sliceAt(s, d.frameIndex);
  if (!k) {
    toast(`"${s.name}" has no box on frame ${d.frameIndex + 1}. Go to a frame where it shows, then copy.`);
    return;
  }
  boxClip = { slice: s.id, name: s.name, box: { x: k.x, y: k.y, w: k.w, h: k.h } };
  toast(`Copied the box of "${s.name}" on frame ${d.frameIndex + 1} (${boxText(boxClip.box)}). Go to another frame and use Paste Slice Box.`, 'ok');
}

export const sliceBoxCopied = () => boxClip !== null;

/** Paste Slice Box: the copied box on this frame only, in the slice it came from (one undoable step). */
export function pasteSliceBoxCommand(d: Doc) {
  const clip = boxClip;
  if (!clip) return;
  const s = d.slices.find((x) => x.id === clip.slice);
  if (!s) {
    toast(`The slice "${clip.name}" isn't in this sprite. To put the box into another slice, use Paste Box in Pixel › Slices › Slices….`);
    return;
  }
  const before = JSON.stringify(s);
  d.updateSlice(s.id, (x) => pasteBoxInto(x, d.frameIndex, clip.box, 'only', d.frames.length), 'Paste Slice Box');
  const after = d.slices.find((x) => x.id === s.id);
  if (JSON.stringify(after) === before) toast(`"${s.name}" already has that box on frame ${d.frameIndex + 1}.`);
  else toast(`Pasted the box into "${s.name}" on frame ${d.frameIndex + 1}.`, 'ok');
}

const stripFrame = (k: SliceKey): Omit<SliceKey, 'frame'> => {
  const { frame: _f, ...rest } = k;
  return rest;
};

/** The box a slice last showed before `frame` (or first shows after it), for Show Here. */
function lastBox(s: Slice, frame: number): SliceKey | null {
  let found: SliceKey | null = null;
  for (const k of s.keys) {
    if (k.frame > frame) break;
    if (k.w && k.h) found = k;
  }
  return found ?? s.keys.find((k) => k.w && k.h) ?? null;
}
