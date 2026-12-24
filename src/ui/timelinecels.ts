// The timeline's cels and frames as Aseprite has them: linked cels drawn joined (their partners light up with the
// current one), copy, cut and paste of frames and cels while the timeline has focus, cels dragged to other frames or
// onto a layer in the Layers panel (Alt or Ctrl copies), frames copied by dragging them with Alt or Ctrl, and image
// files dropped on the timeline.
import '../styles/cellinks.css';
import { player, selectedFrames, selectFrames } from '../app/animation';
import { app } from '../app/app';
import { celLinkItems, timelineClipItems, timelineKey } from '../app/cellinks';
import { comboOf, item } from '../app/commands';
import { addPictures, copyFramesTo, moveCels, runTarget } from '../core/celedit';
import { framesPhrase, layerLinks, linkMarks, type LinkMark } from '../core/cellinks';
import type { Doc } from '../core/doc';
import { emptyCel, isRaster, type RasterLayer } from '../core/layer';
import { OpError } from '../core/ops';
import { importAnimation } from '../io/animimport';
import { decodeImage } from '../io/formats';
import { extOf, stripExt } from '../platform';
import { dialogOpen } from './dialog';
import { drag, h } from './dom';
import { toast } from './feedback';
import { menuOpen, type MenuItem } from './menu';

/** Width of one frame cell, gap included (as in timeline.ts). */
const CELL = 56;

/** Runs a timeline edit, showing OpError messages. */
function attempt(fn: () => void) {
  try {
    fn();
  } catch (err) {
    if (err instanceof OpError) toast(err.message);
    else throw err;
  }
}

// ---------- linked cels ----------

/** How each frame's cel of layer l shows its link (none for a layer that is the same on all frames). */
export function celLinkMarks(d: Doc, l: RasterLayer): (LinkMark | null)[] {
  return l.animated && d.frames.length > 1 ? linkMarks(layerLinks(d, l)) : d.frames.map(() => null);
}

/** Draws a cel chip as linked: a dot, joined to the chips either side that show the same cel. */
export function markLinkedCel(chip: HTMLElement, m: LinkMark | null) {
  if (!m) return;
  chip.classList.add('link');
  chip.classList.toggle('join-l', m.left);
  chip.classList.toggle('join-r', m.right);
  chip.dataset.link = m.link;
  const i = Number(chip.dataset.i);
  chip.dataset.tip = `${chip.dataset.tip ?? ''} · linked with ${framesPhrase(m.frames.filter((f) => f !== i))}`;
}

/** Lights up the chips that show the same cel as the current frame's. */
export function showLinkPartners(row: HTMLElement, current: number) {
  const chips = row.children;
  const link = (chips[current] as HTMLElement | undefined)?.dataset.link;
  for (let i = 0; i < chips.length; i++) {
    const c = chips[i] as HTMLElement;
    c.classList.toggle('partner', !!link && i !== current && c.dataset.link === link);
  }
}

/** The cel chips' context menu. */
export function celChipMenu(): MenuItem[] {
  return [item('anim.celProps'), { sep: true }, ...celLinkItems(), { sep: true }, ...timelineClipItems('cels')];
}

/** Copy, Cut and Paste for the frame cells' context menu. */
export const frameClipItems = (): MenuItem[] => timelineClipItems('frames');

// ---------- focus and keys ----------

/** What the timeline's Mod+C / Mod+X / Mod+V act on: the frames or the active layer's cels, last clicked. */
let focusOn: 'frames' | 'cels' = 'frames';

/** Gives the timeline the keyboard (its copy and paste) after a click on its frames or cels. */
export function focusTimeline(strip: HTMLElement, what: 'frames' | 'cels') {
  focusOn = what;
  if (document.activeElement !== strip) strip.focus({ preventScroll: true });
}

/**
 * Makes the frame strip take the keyboard: while it has focus, Mod+C, Mod+X and Mod+V copy, cut and paste frames or
 * cels instead of pixels. A click anywhere else gives the keyboard back, so the canvas's copy and paste work as before.
 */
export function installTimelineKeys(strip: HTMLElement) {
  strip.tabIndex = -1;
  strip.addEventListener('keydown', (e) => {
    if (menuOpen() || dialogOpen() || !app.doc || app.tool.pressed) return;
    const combo = comboOf(e);
    if (combo !== 'Mod+C' && combo !== 'Mod+X' && combo !== 'Mod+V') return;
    e.preventDefault();
    e.stopPropagation();
    timelineKey(combo, focusOn);
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (document.activeElement === strip && !strip.contains(e.target as Node)) strip.blur();
    },
    true,
  );
}

// ---------- dragging ----------

/**
 * Whether frames or cels dragged in the timeline are copied rather than moved: Alt or Ctrl held as they drop (Cmd too
 * on a Mac). Aseprite takes either key, since Ctrl is the usual one on Windows and Alt on a Mac.
 */
export const copyKey = (e: MouseEvent) => e.altKey || e.ctrlKey || e.metaKey;

/** The layer row of the Layers panel under the pointer, if any. */
function layerUnder(d: Doc, x: number, y: number): RasterLayer | null {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('.layer-row[data-id]');
  const l = row ? d.layerById(row.dataset.id ?? null) : null;
  return isRaster(l) ? l : null;
}

/**
 * Dragging the active layer's cel chips: along the row they move the selected run of cels to other frames, and onto a
 * layer in the Layers panel they move them to that layer. Holding Alt or Ctrl when they drop copies them instead.
 */
export function dragCels(e: PointerEvent, d: Doc, row: HTMLElement, track: HTMLElement, strip: HTMLElement, done: () => void) {
  if (e.button !== 0 || e.shiftKey) return;
  const l = d.active;
  // a layer that is the same on all frames has one cel, shown everywhere already
  if (!isRaster(l) || !l.animated || d.frames.length < 2) return;
  const run = selectedFrames(d);
  const a = run[0];
  const b = run[run.length - 1];
  const n = b - a + 1;
  const i = Number((e.currentTarget as HTMLElement).dataset.i);
  const grab = i - a;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let dragging = false;
  let to = a;
  let onto: RasterLayer | null = null;
  const marker = h('div', { class: 'tl-celdrop' });
  let hovered: HTMLElement | null = null;
  const hover = (el: HTMLElement | null) => {
    if (hovered === el) return;
    hovered?.classList.remove('cel-drop-target');
    hovered = el;
    hovered?.classList.add('cel-drop-target');
  };
  drag(
    e,
    (ev) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 5) {
        dragging = true;
        row.classList.add('dragging');
        track.appendChild(marker);
      }
      if (!dragging) return;
      onto = layerUnder(d, ev.clientX, ev.clientY);
      hover(onto && onto !== l ? (document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.layer-row') ?? null) : null);
      const r = row.getBoundingClientRect();
      to = runTarget(d.frames.length, n, Math.floor((ev.clientX - r.left) / CELL) - grab);
      marker.style.left = `${to * CELL}px`;
      marker.style.width = `${n * CELL - 4}px`;
      marker.style.top = `${row.offsetTop}px`;
      marker.classList.toggle('copy', copyKey(ev));
      marker.classList.toggle('away', !!onto && onto !== l);
      const sr = strip.getBoundingClientRect();
      if (ev.clientX < sr.left + 20 && ev.clientY > sr.top) strip.scrollLeft -= 10;
      else if (ev.clientX > sr.right - 20 && ev.clientY > sr.top) strip.scrollLeft += 10;
    },
    (ev) => {
      marker.remove();
      row.classList.remove('dragging');
      hover(null);
      if (!dragging) return;
      const dest = onto && onto !== l ? onto : l;
      if (dest === l && to === a) return;
      player.stop();
      app.finishTool();
      attempt(() => {
        const copy = copyKey(ev);
        const landed = dest === l ? moveCels(d, l, a, b, to, copy) : moveCels(d, l, a, b, a, copy, dest);
        if (!landed.length) return;
        if (dest !== l) d.setActive(dest.id);
        selectFrames(d, landed[0], landed[landed.length - 1]);
        d.gotoFrame(landed[0] + Math.min(grab, landed.length - 1));
      });
      done();
    },
  );
}

/** Frames a..b dropped with Alt or Ctrl at gap `gap`: copies of them there (Aseprite's copy on drop). */
export function copyFramesDrop(d: Doc, a: number, b: number, gap: number) {
  player.stop();
  app.finishTool();
  attempt(() => {
    const made = copyFramesTo(d, a, b, gap);
    if (made.length) selectFrames(d, made[0], made[made.length - 1]);
  });
}

// ---------- image files dropped on the timeline ----------

const OPENED = new Set(['mgn', 'psd', 'aseprite', 'ase']);

/** A picture to add, and how long its frame shows (animations). */
type Picture = { canvas: HTMLCanvasElement; x?: number; y?: number; duration?: number };

/** The pictures in a dropped file: an animation's frames (placed as in the animation, centred), or one image. */
async function picturesOf(d: Doc, f: File): Promise<Picture[]> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  const anim = await importAnimation(bytes, f.name);
  if (anim && anim.doc.frames.length > 1) {
    const a = anim.doc;
    const l = a.layers.find(isRaster)!;
    a.stash();
    const dx = Math.round((d.width - a.width) / 2);
    const dy = Math.round((d.height - a.height) / 2);
    return a.frames.map((fr) => {
      const c = l.cels.get(fr.id) ?? emptyCel();
      return { canvas: c.canvas, x: c.x + dx, y: c.y + dy, duration: fr.duration };
    });
  }
  return [{ canvas: await decodeImage(bytes, f.type) }];
}

/** "walk_03.png" → "walk": the name of the layer pictures go on. */
const layerName = (file: string) => stripExt(file).replace(/[\s_-]*\d+$/, '') || stripExt(file) || 'Layer';

/**
 * Takes image files dropped on the frame strip: one image becomes a new layer with the picture on the frame it lands
 * on; several images (in name order) or an animated GIF or PNG are inserted as frames where they land, on a new layer.
 * Documents (.mgn, .psd, .aseprite) are left to open as usual. `marker` shows where they would land.
 */
export function installTimelineDrop(strip: HTMLElement, cells: HTMLElement, track: HTMLElement) {
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const marker = h('div', { class: 'tl-drop tl-filedrop' });
  const place = (e: DragEvent, d: Doc) => {
    const x = e.clientX - cells.getBoundingClientRect().left;
    return { gap: Math.max(0, Math.min(d.frames.length, Math.round(x / CELL))), frame: Math.max(0, Math.min(d.frames.length - 1, Math.floor(x / CELL))) };
  };
  strip.addEventListener('dragover', (e) => {
    const d = app.doc;
    if (!d || !hasFiles(e)) return;
    marker.style.left = `${place(e, d).gap * CELL - 2}px`;
    if (!marker.isConnected) track.appendChild(marker);
  });
  strip.addEventListener('dragleave', (e) => {
    if (!strip.contains(e.relatedTarget as Node | null)) marker.remove();
  });
  strip.addEventListener('drop', (e) => {
    marker.remove();
    const d = app.doc;
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!d || !hasFiles(e) || !files.length || files.some((f) => OPENED.has(extOf(f.name)))) return;
    // taken here: the window's own drop handler (which opens files) leaves it
    e.preventDefault();
    const at = place(e, d);
    void (async () => {
      try {
        files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const pictures: Picture[] = [];
        for (const f of files) pictures.push(...(await picturesOf(d, f)));
        if (app.doc !== d || !pictures.length) return;
        player.stop();
        app.finishTool();
        const many = pictures.length > 1;
        const l = addPictures(d, layerName(files[0].name), pictures, many ? at.gap : at.frame);
        if (many) selectFrames(d, at.gap, at.gap + pictures.length - 1);
        toast(many ? `Added ${pictures.length} frames on a new layer, "${l.name}".` : `Added "${l.name}" as a new layer on frame ${at.frame + 1}.`, 'info');
      } catch (err) {
        toast(err instanceof Error ? `Could not add the dropped files: ${err.message}` : 'Could not add the dropped files.', 'error');
      }
    })();
  });
}
