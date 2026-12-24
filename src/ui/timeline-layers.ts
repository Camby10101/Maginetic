// The timeline's layer rows, as in Aseprite: every layer top to bottom with its name beside the frames and a cel chip
// for each frame under them. Groups are folders that fold their layers away, and have no cels of their own.
import { goFrame, selectedFrames, selectFrames } from '../app/animation';
import type { App } from '../app/app';
import { runCommand } from '../app/commands';
import type { Doc } from '../core/doc';
import { setCollapsed } from '../core/groupops';
import { clipBase, depthOf, isInside, isShown, visibleRows } from '../core/groups';
import { isGroup, isRaster, type GroupLayer, type Layer, type RasterLayer } from '../core/layer';
import { userDataTip } from '../core/userdata';
import { zBadge } from '../core/zindex';
import { h } from './dom';
import { icon } from './icons';
import { contextMenu } from './menu';
import { celChipMenu, celLinkMarks, dragCels, focusTimeline, markLinkedCel, showLinkPartners } from './timelinecels';
import '../styles/groups.css';

/** How far each level of groups indents the names of the layers in it, in pixels. */
const INDENT = 10;

export class TimelineLayers {
  /** The names column, to the left of the frames: a corner beside the frames, then one name per row. */
  side: HTMLDivElement;
  /** The cel rows, under the frames: the active layer's row is also `.tl-celrow`. */
  rows: HTMLDivElement;
  private corner: HTMLDivElement;
  private names: HTMLDivElement;
  private sig = '';

  /**
   * `strip` is the frames' scroller (the rows line up under its frames), `cell` the width of one frame, and `picked`
   * is called after a click on a cel moves to its frame. Dragged cels show where they will land in `track`.
   */
  constructor(private app: App, private strip: HTMLElement, private cell: number, private picked: () => void, private track: HTMLElement) {
    this.corner = h('div', { class: 'tl-corner' }, 'Layers');
    this.names = h('div', { class: 'tl-names' });
    this.side = h('div', { class: 'tl-side' }, this.corner, this.names);
    this.rows = h('div', { class: 'tl-lrows' });
  }

  /** Rebuilds the rows when the layers, their names or their cels changed (or always, with force). */
  render(d: Doc, force = false) {
    const list = visibleRows(d.layers);
    const one = (l: Layer) => {
      const cels = isRaster(l)
        ? `${!l.animated || d.frames.length === 1}:${d.frames.map((_, i) => d.celOpacityAt(l, i)).join(',')}:${celLinkMarks(d, l).map((m) => m?.link ?? '').join(',')}:${d.frames.map((_, i) => `${d.celZAt(l, i)}${userDataTip(d.celDataAt(l, i))}`).join(',')}`
        : '';
      return `${l.id}|${l.name}|${l.kind}|${depthOf(l)}|${isGroup(l) && l.collapsed}|${isShown(l)}|${l.clip}|${cels}|${userDataTip(l.data)}`;
    };
    const sig = `${d.activeId}#${d.frames.length}#${list.map(one).join('/')}`;
    if (!force && sig === this.sig) return;
    this.sig = sig;
    this.names.replaceChildren(...list.map((l) => this.name(d, l)));
    this.rows.replaceChildren(...list.map((l) => this.row(d, l)));
    this.markCurrent(d.frameIndex);
    this.align();
  }

  /** Marks the current frame's cel in every row. */
  markCurrent(frame: number) {
    for (const row of this.rows.children) {
      const chips = row.children;
      for (let i = 0; i < chips.length; i++) chips[i].classList.toggle('current', i === frame);
      // the current cel's linked partners light up on the active layer's row
      if (row.classList.contains('tl-celrow')) showLinkPartners(row as HTMLElement, frame);
    }
  }

  /** Lines the names up with the rows: the corner beside the tags and frames is as tall as they are. */
  align() {
    const s = this.strip.getBoundingClientRect();
    if (!s.height) return;
    const top = Math.max(0, Math.round(this.rows.getBoundingClientRect().top - s.top));
    if (this.corner.style.height !== `${top}px`) this.corner.style.height = `${top}px`;
  }

  forget() {
    this.sig = '';
    this.names.replaceChildren();
    this.rows.replaceChildren();
  }

  private name(d: Doc, l: Layer): HTMLElement {
    const active = d.activeId === l.id;
    const group = isGroup(l);
    let lead: HTMLElement;
    if (group) {
      const g = l as GroupLayer;
      lead = h('button', { class: 'tl-fold', type: 'button', tabIndex: -1, dataset: { tip: g.collapsed ? 'Expand group' : 'Collapse group' } }, icon(g.collapsed ? 'chevron-right' : 'chevron-down'));
      lead.addEventListener('pointerdown', (e) => e.stopPropagation());
      lead.addEventListener('click', (e) => {
        e.stopPropagation();
        setCollapsed(d, g, !g.collapsed);
      });
    } else {
      lead = h('span', { class: 'tl-lead' });
    }
    lead.style.marginLeft = `${depthOf(l) * INDENT}px`;
    const base = clipBase(d.layers, l);
    const kind = group ? icon('folder') : base ? icon('clip') : l.kind === 'adjustment' ? icon('adjust') : null;
    const cls = ['tl-lname'];
    if (active) cls.push('active');
    if (!isShown(l)) cls.push('off');
    if (group) cls.push('group');
    // the selected layer is folded away inside this group
    if (!active && group && (l as GroupLayer).collapsed && d.active && isInside(d.active, l)) cls.push('holds-active');
    const tip = group ? `Group "${l.name}"` : base ? `"${l.name}", clipped to "${base.name}"` : `"${l.name}"`;
    const el = h('div', { class: cls.join(' '), dataset: { id: l.id, tip, tipSub: [userDataTip(l.data), 'Click to select'].filter(Boolean).join(' · ') } }, lead, kind, h('span', { class: 'tl-lname-text' }, l.name));
    if (l.data?.color) el.style.boxShadow = `inset 3px 0 0 ${l.data.color.slice(0, 7)}`;
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.select(d, l);
    });
    return el;
  }

  private select(d: Doc, l: Layer) {
    d.setActive(l.id);
    this.app.events.emit('options', this.app.tool.id);
  }

  /**
   * A layer's cels as chips, one under each frame: a see-through cel is paler and shows its opacity, and
   * double-clicking a chip opens Cel Properties. A layer with one image for every frame shows one long chip.
   * Groups and adjustment layers have no cels.
   */
  private row(d: Doc, l: Layer): HTMLElement {
    const active = d.activeId === l.id;
    const row = h('div', { class: `tl-lrow${active ? ' tl-celrow' : ''}${isGroup(l) ? ' group' : ''}${isShown(l) ? '' : ' off'}`, dataset: { id: l.id } });
    if (!isRaster(l)) {
      // nothing to pick on a frame: a click selects the layer
      row.addEventListener('pointerdown', (e) => {
        if (e.button === 0) this.select(d, l);
      });
      if (isGroup(l)) {
        const bar = h('div', { class: 'tl-gbar' });
        bar.style.width = `${d.frames.length * this.cell - 4}px`;
        row.append(bar);
      }
      return row;
    }
    row.append(...this.chips(d, l, row));
    return row;
  }

  private chips(d: Doc, l: RasterLayer, row: HTMLElement): HTMLElement[] {
    const linked = !l.animated || d.frames.length === 1;
    const marks = celLinkMarks(d, l);
    return d.frames.map((_, i) => {
      const v = d.celOpacityAt(l, i);
      const pct = Math.round(v * 100);
      const z = d.celZAt(l, i);
      const tip = (linked ? `"${l.name}" shows one image on every frame, at ${pct}% opacity` : `"${l.name}" on frame ${i + 1}: ${pct}% opacity`) + (z ? `, z-index ${z}` : '');
      const sub = [userDataTip(d.celDataAt(l, i)), 'Double-click: Cel Properties'].filter(Boolean).join(' · ');
      // a z-index shows as a small badge: ↑2 draws two places higher on this frame, ↓1 one lower
      const badge = z ? h('span', { class: 'tl-cel-z' }, zBadge(z)) : null;
      const chip = h('div', { class: `tl-cel${linked ? ' linked' : ''}${v < 1 ? ' faded' : ''}${z ? ' has-z' : ''}`, dataset: { i: String(i), tip, tipSub: sub } }, v < 1 ? `${pct}%` : '', badge);
      chip.style.setProperty('--cel', String(v));
      markLinkedCel(chip, marks[i]);
      chip.addEventListener('pointerdown', (e) => {
        focusTimeline(this.strip, 'cels');
        if (e.button !== 0) return;
        if (d.activeId !== l.id) this.select(d, l);
        // inside a run of selected frames the run stays, so Cel Properties changes them all
        const sel = selectedFrames(d);
        if (e.shiftKey) selectFrames(d, sel.includes(d.frameIndex) ? (d.frameIndex === sel[0] ? sel[0] : sel[sel.length - 1]) : d.frameIndex, i);
        else if (!sel.includes(i)) selectFrames(d, i, i);
        goFrame(i);
        this.picked();
        // dragged, the selected cels move to other frames or onto a layer in the Layers panel
        dragCels(e, d, row, this.track, this.strip, this.picked);
      });
      chip.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        void runCommand('anim.celProps');
      });
      chip.addEventListener('contextmenu', (e) => {
        if (d.activeId !== l.id) this.select(d, l);
        if (!selectedFrames(d).includes(i)) {
          selectFrames(d, i, i);
          goFrame(i);
        }
        contextMenu(e, celChipMenu());
      });
      return chip;
    });
  }
}
