// Character creator (File › New Character… and Animation › Add Character Moves…). Page 1 sets up the
// character: a new document (name, size, view, layers, palette) or the open one. Page 2 picks its moves
// (idle, walk, attack…), each with its frames, speed and whether it loops, plus quick sets for common
// kinds of game. Every move becomes a tagged animation (one per direction in top-down views), ready to draw.
import { app } from '../../app/app';
import {
  DIRECTIONS,
  MAX_FRAMES,
  MOVE_SETS,
  MOVES,
  VIEWS,
  defaultPick,
  mirroredName,
  planAnimations,
  planTotals,
  suggestedMoves,
  type CharacterView,
  type MoveGroup,
  type MovePick,
  type PlannedAnim,
} from '../../app/character';
import { saveSettings, settings } from '../../app/settings';
import type { GameTemplate } from '../../app/templates';
import { TAG_COLORS, type Doc, type Tag } from '../../core/doc';
import { PRESET_PALETTES, PRESET_GROUP_STARTS } from '../../core/palette';
import { groupOf } from '../../core/taggroups';
import { Dialog, row } from '../dialog';
import { h } from '../dom';
import { toast } from '../feedback';
import { checkbox, Dropdown, iconButton, NumberField, segmented } from '../widgets';
import { addGroundShadow, addGuides, createFromTemplate, groundRow } from './document';
import { addBaseBody, baseBodyFits } from '../../learn/basebody';

type Target = 'new' | 'add';

interface Row {
  pick: MovePick;
  on: boolean;
  /** A move the user added and named. */
  custom: boolean;
  label: string;
  hint: string;
  group: MoveGroup | 'Your moves';
}

const SIZES = [16, 24, 32, 48, 64, 96];

/** Whether frame i of the document has anything drawn on it. */
function frameHasArt(d: Doc, i: number): boolean {
  const c = d.renderFrame(i);
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  for (let k = 3; k < px.length; k += 4) if (px[k]) return true;
  return false;
}

/** A strip like the timeline: one coloured block per animation, as wide as its frames. */
function planStrip(anims: PlannedAnim[], taken: number): HTMLElement {
  const total = anims.reduce((s, a) => s + a.frames, 0) || 1;
  const strip = h('div', { class: 'chr-strip' });
  anims.forEach((a, k) => {
    const b = h('div', { class: 'chr-block', dataset: { tip: a.name, tipSub: `${a.frames} frame${a.frames === 1 ? '' : 's'} × ${a.ms} ms${a.repeat ? ', plays once' : ', loops'}` } });
    b.style.flexGrow = String(a.frames / total);
    b.style.background = TAG_COLORS[(taken + k) % TAG_COLORS.length];
    strip.appendChild(b);
  });
  return strip;
}

export async function characterDialog(start: Target = 'new'): Promise<void> {
  const doc = app.doc;
  let target: Target = start === 'add' && doc ? 'add' : 'new';
  let view: CharacterView = settings.character.view;
  let name = 'Hero';
  let w = settings.character.w;
  let hh = settings.character.h;
  let weapon = settings.character.weapon;
  let shadow = settings.character.shadow;
  let guides = settings.character.guides;
  let baseBody = !!settings.character.baseBody;
  let palette = 'keep';
  let copyBase = !!doc && target === 'add' && frameHasArt(doc, doc.frameIndex);

  const rows: Row[] = [];
  const resetRows = (ids: string[] | null) => {
    const keep = rows.filter((r) => r.custom);
    rows.length = 0;
    const picks = ids ? null : suggestedMoves(view);
    for (const m of MOVES) {
      const on = ids ? ids.includes(m.id) : !!picks!.some((p) => p.id === m.id);
      rows.push({ pick: defaultPick(m, view), on, custom: false, label: m.label, hint: m.hint, group: m.group });
    }
    rows.push(...keep);
  };
  resetRows(null);

  const dlg = new Dialog<'create'>('Character Creator', { icon: 'sheet', width: 560, className: 'chr-dialog' });
  let page = 1;

  // ---------- page 1: the character ----------
  const steps = h('div', { class: 'chr-steps' }, h('span', { class: 'chr-step on' }, '1  Character'), h('span', { class: 'chr-step' }, '2  Moves'));
  const targetSeg = segmented<Target>(
    [
      { value: 'new', label: 'New character', tip: 'A new document set up for the character' },
      { value: 'add', label: doc ? `Add to “${doc.name}”` : 'Add to open document', tip: 'Adds the moves as new frames and tags after the last frame' },
    ],
    target,
    (v) => {
      target = v;
      if (v === 'add' && doc) copyBase = frameHasArt(doc, doc.frameIndex);
      copyBox.set(copyBase);
      syncPage1();
    },
  );
  if (!doc) targetSeg.disable('add');

  const nameIn = h('input', { class: 'input', type: 'text', value: name, spellcheck: false, maxLength: 60 });
  nameIn.style.width = '180px';
  nameIn.addEventListener('input', () => (name = nameIn.value));
  const wF = new NumberField({ min: 4, max: 512, value: w, width: 52, onChange: (v) => ((w = v), syncSize()) });
  const hF = new NumberField({ min: 4, max: 512, value: hh, width: 52, onChange: (v) => ((hh = v), syncSize()) });
  const sizeBtns = SIZES.map((s) => {
    const b = h('button', { class: 'btn small', type: 'button', tabIndex: -1 }, String(s));
    b.addEventListener('click', () => {
      w = hh = s;
      wF.set(s);
      hF.set(s);
      syncSize();
    });
    return b;
  });
  const syncSize = () => {
    SIZES.forEach((s, i) => sizeBtns[i].classList.toggle('on', w === s && hh === s));
    syncBase();
  };

  const viewNote = h('div', { class: 'form-hint chr-view-note' });
  const viewSeg = segmented<CharacterView>(
    VIEWS.map((v) => ({ value: v.id, label: v.id === 'side' ? 'Side' : v.id === 'top4' ? 'Top-down 4' : v.id === 'top8' ? 'Top-down 8' : 'Front', tip: v.label })),
    view,
    (v) => {
      // the suggested moves and frame counts follow the view; picks the user made (against the suggestions of the
      // view they were made for) stay
      const was = suggestedMoves(view);
      const touched = rows.some((r) => !r.custom && r.on !== was.some((p) => p.id === r.pick.id));
      const picked = new Set(rows.filter((r) => r.on && !r.custom).map((r) => r.pick.id));
      view = v;
      resetRows(touched ? [...picked] : null);
      syncPage1();
    },
  );

  const weaponBox = checkbox('Weapon or held item', weapon, (v) => (weapon = v), 'A layer above the body for a sword, gun or tool, so it can be redrawn or swapped on its own');
  const shadowBox = checkbox('Ground shadow', shadow, (v) => (shadow = v), 'A layer under the body that shows the same shadow on every frame');
  const guidesBox = checkbox('Guides', guides, (v) => (guides = v), 'A reference layer with a ground line and a centre line, to keep the character in place from frame to frame. Reference layers never export.');
  const BASE_TIP = 'A see-through body on a locked reference layer, posed for idle and walk (and standing for the other moves), to draw your character over. It never exports.';
  const baseBox = checkbox('Base body to draw over', baseBody, (v) => (baseBody = v), BASE_TIP);
  /** The base body is a side view, and needs room to stand in. */
  const baseOK = () => view === 'side' && baseBodyFits(w, hh, groundRow(hh));
  function syncBase() {
    const ok = baseOK();
    baseBox.disable(!ok);
    baseBox.set(baseBody && ok);
    baseBox.el.dataset.tip = ok ? BASE_TIP : view !== 'side' ? 'For side-view characters: the base body is drawn from the side.' : 'The canvas is too small for the base body to stand in.';
  }
  syncSize();
  const palDd = new Dropdown<string>(
    [{ value: 'keep', label: 'Keep my palette' }, ...PRESET_PALETTES.filter((p) => p.id !== 'default').map((p) => ({ value: p.id, label: p.name, sep: PRESET_GROUP_STARTS.has(p.id) }))],
    palette,
    (v) => (palette = v),
    180,
  );
  const copyBox = checkbox('Start each new frame from the current frame’s drawing', copyBase, (v) => (copyBase = v), 'Each move starts as a copy of the pose on the current frame, ready to change');

  const newOnly = h(
    'div',
    { class: 'chr-new' },
    row('Name', nameIn),
    row('Size', wF.el, h('span', { class: 'opt-label' }, '×'), hF.el, h('span', { class: 'opt-label' }, 'px'), h('div', { class: 'opt-group chr-sizes' }, sizeBtns)),
    row('Layers', h('div', { class: 'chr-checks' }, weaponBox.el, shadowBox.el, guidesBox.el, baseBox.el)),
    row('Palette', palDd.el),
  );
  const addOnly = h('div', { class: 'chr-add' }, row('', copyBox.el), h('div', { class: 'form-hint' }, 'The moves go after the last frame, each with a tag of its own. Undo takes them all away again.'));
  const page1 = h('div', { class: 'chr-page' }, row('Make', targetSeg.el), newOnly, addOnly, row('View', viewSeg.el), row('', viewNote));

  // ---------- page 2: the moves ----------
  const list = h('div', { class: 'chr-moves' });
  const summary = h('div', { class: 'chr-summary' });
  const stripBox = h('div', { class: 'chr-strip-box' });
  const sets = h(
    'div',
    { class: 'opt-group chr-sets' },
    ...MOVE_SETS.map((s) => {
      const b = h('button', { class: 'btn small', type: 'button', tabIndex: -1, dataset: { tip: `${s.label} moves`, tipSub: s.moves.map((id) => MOVES.find((m) => m.id === id)!.label).join(', ') } }, s.label);
      b.addEventListener('click', () => {
        resetRows(s.moves);
        renderMoves();
      });
      return b;
    }),
  );
  const none = h('button', { class: 'btn small', type: 'button', tabIndex: -1 }, 'None');
  none.addEventListener('click', () => {
    for (const r of rows) r.on = false;
    renderMoves();
  });
  sets.appendChild(none);
  const addMove = h('button', { class: 'link-btn', type: 'button' }, '+ Add your own move');
  addMove.addEventListener('click', () => {
    const n = rows.filter((r) => r.custom).length + 1;
    rows.push({ pick: { id: `custom${n}`, name: `move-${n}`, frames: 4, ms: 100, loop: true, directional: true }, on: true, custom: true, label: '', hint: '', group: 'Your moves' });
    renderMoves();
    list.querySelector<HTMLInputElement>('.chr-row:last-child input.chr-name')?.focus();
  });
  const page2 = h('div', { class: 'chr-page' }, row('Quick sets', sets), list, h('div', { class: 'chr-foot' }, addMove), stripBox, summary);

  const takenNames = () => (target === 'add' && doc ? doc.tags.map((t) => t.name) : []);
  const plan = () =>
    planAnimations(
      view,
      rows.filter((r) => r.on).map((r) => r.pick),
      takenNames(),
    );

  const renderSummary = () => {
    const anims = plan();
    const t = planTotals(anims);
    const existing = target === 'add' && doc ? doc.frames.length : 0;
    const tooMany = t.frames + existing > MAX_FRAMES;
    stripBox.replaceChildren(anims.length ? planStrip(anims, target === 'add' && doc ? doc.tags.length : 0) : h('div', { class: 'chr-strip empty' }, 'No moves picked'));
    summary.textContent = anims.length
      ? `${t.animations} animation${t.animations === 1 ? '' : 's'} · ${t.frames} frame${t.frames === 1 ? '' : 's'} · ${(t.ms / 1000).toFixed(1)} s in all` +
        (tooMany ? ` · too many frames (up to ${MAX_FRAMES} in a document)` : '')
      : 'Pick at least one move.';
    summary.classList.toggle('warn', tooMany);
    primary.disabled = page === 2 && (!anims.length || tooMany);
  };

  const renderMoves = () => {
    list.replaceChildren();
    const dirs = DIRECTIONS[view].length;
    let group = '';
    for (const r of rows) {
      if (r.group !== group) {
        group = r.group;
        list.appendChild(h('div', { class: 'chr-group' }, group));
      }
      const p = r.pick;
      const on = checkbox(r.custom ? '' : r.label, r.on, (v) => {
        r.on = v;
        line.classList.toggle('off', !v);
        renderSummary();
      }, r.hint || undefined);
      const nameCtl = r.custom ? h('input', { class: 'input chr-name', type: 'text', value: p.name, spellcheck: false, maxLength: 40 }) : null;
      nameCtl?.addEventListener('input', () => {
        p.name = nameCtl.value;
        renderSummary();
      });
      const frames = new NumberField({ min: 1, max: 64, value: p.frames, width: 40, onChange: (v) => ((p.frames = v), renderSummary()) });
      const ms = new NumberField({ min: 10, max: 2000, value: p.ms, width: 48, onChange: (v) => ((p.ms = v), renderSummary()) });
      const loop = segmented<boolean>(
        [
          { value: true, label: 'Loop', tip: 'Plays over and over (walk, idle)' },
          { value: false, label: 'Once', tip: 'Plays once and stops on its last frame (attack, death)' },
        ],
        p.loop,
        (v) => ((p.loop = v), renderSummary()),
      );
      const dirCtl =
        dirs && r.custom
          ? checkbox(`× ${dirs}`, p.directional, (v) => ((p.directional = v), renderSummary()), `One animation per direction (${DIRECTIONS[view].join(', ')})`).el
          : h('span', { class: 'chr-dirs', dataset: dirs && p.directional ? { tip: `One animation per direction: ${DIRECTIONS[view].join(', ')}` } : {} }, dirs && p.directional ? `× ${dirs}` : '');
      // your own moves can be taken out again
      const drop = r.custom
        ? iconButton('close', 'Remove this move', () => {
            rows.splice(rows.indexOf(r), 1);
            renderMoves();
          })
        : null;
      const line = h(
        'div',
        { class: `chr-row${r.on ? '' : ' off'}` },
        h('div', { class: 'chr-move' }, on.el, nameCtl, drop),
        h('div', { class: 'chr-num' }, frames.el, h('span', { class: 'opt-label' }, 'frames')),
        h('div', { class: 'chr-num' }, ms.el, h('span', { class: 'opt-label' }, 'ms')),
        loop.el,
        dirCtl,
      );
      list.appendChild(line);
    }
    renderSummary();
  };

  const syncPage1 = () => {
    newOnly.style.display = target === 'new' ? '' : 'none';
    addOnly.style.display = target === 'add' ? '' : 'none';
    viewNote.textContent = VIEWS.find((v) => v.id === view)!.note;
    viewSeg.set(view);
    targetSeg.set(target);
    syncBase();
  };

  const show = (n: number) => {
    page = n;
    page1.style.display = n === 1 ? '' : 'none';
    page2.style.display = n === 2 ? '' : 'none';
    steps.children[0].classList.toggle('on', n === 1);
    steps.children[1].classList.toggle('on', n === 2);
    back.style.visibility = n === 2 ? 'visible' : 'hidden';
    primary.textContent = n === 1 ? 'Next' : target === 'new' ? 'Create Character' : 'Add Moves';
    if (n === 2) renderMoves();
    else primary.disabled = false;
  };

  dlg.add(steps, page1, page2);
  // the keyboard goes to the new page's first control, rather than being left on a button that has gone
  const back = dlg.button('Back', null, { left: true, onClick: () => (show(1), dlg.focusFirst(page1), false) });
  dlg.button('Cancel', null);
  const primary = dlg.button('Next', 'create', {
    primary: true,
    onClick: () => {
      if (page === 1) {
        show(2);
        dlg.focusFirst(page2);
        return false;
      }
      return !primary.disabled;
    },
  });
  syncPage1();
  show(1);
  if ((await dlg.open()) !== 'create') return;

  const anims = plan();
  if (!anims.length) return;
  settings.character = { view, w, h: hh, weapon, shadow, guides, baseBody };
  saveSettings();
  if (target === 'add' && doc && app.docs.includes(doc)) {
    app.setDoc(doc);
    const before = doc.frames.length;
    doc.appendAnimations(anims.map((a) => ({ name: a.name, frames: a.frames, ms: a.ms, dir: a.dir, repeat: a.repeat, group: a.facing })), copyBase ? doc.frameIndex : null);
    if (doc.view.timeline === false) doc.view.timeline = true;
    doc.events.emit('frames', undefined);
    const t = planTotals(anims);
    toast(`Added ${t.animations} animation${t.animations === 1 ? '' : 's'} (${t.frames} frames) after frame ${before}. Each move has its own tag on the timeline.`, 'ok', 4200);
    return;
  }
  const layers = [...(shadow ? ['Shadow'] : []), 'Body', ...(weapon ? ['Weapon'] : [])];
  const t: GameTemplate = {
    id: 'character',
    group: 'Characters',
    label: name.trim() || 'Character',
    w,
    h: hh,
    note: '',
    tags: anims.map((a) => ({ name: a.name, frames: a.frames, ms: a.ms, dir: a.dir, repeat: a.repeat, group: a.facing })),
    layers,
    shared: shadow ? ['Shadow'] : [],
    palette: palette === 'keep' ? undefined : palette,
  };
  const made = createFromTemplate(t, { name: t.label, quiet: true });
  if (shadow) addGroundShadow(made);
  if (guides) addGuides(made);
  const based = baseBody && baseOK() && addBaseBody(made, anims, groundRow(hh));
  // start on the body, the layer drawn first
  const body = made.layers.find((l) => l.name === 'Body');
  if (body) made.setActive(body.id);
  const tt = planTotals(anims);
  toast(
    `${t.label} is ready: ${tt.animations} animation${tt.animations === 1 ? '' : 's'} over ${tt.frames} frames, each with its own tag. Draw the first pose on Body` +
      (based ? ', over the see-through Base Body' : '') +
      (guides || based ? `; ${[guides && 'Guides', based && 'Base Body'].filter(Boolean).join(' and ')} ${guides && based ? 'are' : 'is'} only there to help and never ${guides && based ? 'export' : 'exports'}.` : '.'),
    'ok',
    5200,
  );
}

/**
 * Mirror Tag (Animation menu, and a tag's right-click menu): a mirrored copy of a tag's frames under a new tag, so a
 * character drawn facing right also walks left. The name swaps left and right (or up and down) by itself.
 */
export async function mirrorTagDialog(d: Doc, tag: Tag): Promise<void> {
  let axis: 'h' | 'v' = 'h';
  let named = false;
  const others = () => d.tags.map((t) => t.name);
  const dlg = new Dialog<boolean>('Mirror Tag', { icon: 'flip-h', width: 420 });
  const name = h('input', { class: 'input wide', type: 'text', spellcheck: false, maxLength: 64, value: mirroredName(tag.name, axis, others()) });
  name.addEventListener('input', () => (named = name.value.trim() !== ''));
  const shared = d.layers.some((l) => l.visible && 'animated' in l && l.animated === false && !l.reference);
  const frames = tag.to - tag.from + 1;
  const group = h('div', { class: 'form-hint' });
  const showGroup = () => {
    const g = mirrorGroup(d, tag, axis);
    const name = g === undefined ? groupOf(d, tag)?.name : typeof g === 'string' ? d.tagGroups.find((x) => x.id === g)?.name : g?.name;
    group.textContent = name ? `The new tag goes into the tag group "${name}".` : '';
    group.style.display = name ? '' : 'none';
  };
  showGroup();
  dlg.add(
    h('div', { class: 'message' }, `Copies the ${frames} frame${frames === 1 ? '' : 's'} of "${tag.name}" to the end of the animation, mirrored, under a new tag that plays the same way.`),
    row(
      'Flip',
      segmented(
        [
          { value: 'h' as const, label: 'Left to right', icon: 'flip-h' },
          { value: 'v' as const, label: 'Top to bottom', icon: 'flip-v' },
        ],
        axis,
        (v) => {
          axis = v;
          if (!named) name.value = mirroredName(tag.name, axis, others());
          showGroup();
        },
      ).el,
    ),
    row('New tag', name),
    group,
    shared ? h('div', { class: 'chr-note' }, 'Layers that are the same on all frames (a background, say) are not flipped.') : null,
  );
  dlg.button('Cancel', null);
  dlg.button('Mirror', true, { primary: true });
  if (!(await dlg.open())) return;
  const wanted = name.value.trim() || mirroredName(tag.name, axis, others());
  const taken = new Set(others().map((n) => n.toLowerCase()));
  let final = wanted.slice(0, 64);
  for (let n = 2; taken.has(final.toLowerCase()); n++) final = `${wanted.slice(0, 60)}-${n}`;
  const made = d.mirrorTag(tag.id, final, axis, mirrorGroup(d, tag, axis));
  if (made) toast(`Made "${made.name}": frames ${made.from + 1}–${made.to + 1}, mirrored from "${tag.name}".`, 'ok', 3600);
}

/**
 * The tag group a mirrored copy of `tag` goes into: a group named for a side swaps too, so walk-right in "right" makes
 * walk-left in "left" (made if there is none). Otherwise undefined, for the tag's own group.
 */
function mirrorGroup(d: Doc, tag: Tag, axis: 'h' | 'v'): string | { name: string } | undefined {
  const g = groupOf(d, tag);
  if (!g) return undefined;
  const swapped = mirroredName(g.name, axis);
  // mirroredName adds an ending when there is no side to swap
  if (swapped === `${g.name}-${axis === 'h' ? 'mirrored' : 'flipped'}`) return undefined;
  return d.tagGroups.find((x) => x.name.toLowerCase() === swapped.toLowerCase())?.id ?? { name: swapped };
}
