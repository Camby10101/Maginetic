// Animation › Link Cels, Link Cel with Frames…, Unlink Cel and Link New Frames, and copying, cutting and pasting frames
// and cels (Animation › Frames and Cels, and Mod+C / Mod+X / Mod+V while the timeline has focus). The document changes
// themselves are in core/cellinks.ts and core/celedit.ts.
import { clearCels, copyCels, copyFrames, pasteCels, pasteFrames, type TimelineClip } from '../core/celedit';
import { continuousWhy, framesPhrase, layerLinks, linkCels, linkWhy, parseFrameList, setContinuous, sharedLinks, unlinkCels } from '../core/cellinks';
import type { Doc } from '../core/doc';
import { isRaster, type RasterLayer } from '../core/layer';
import { OpError } from '../core/ops';
import { platform } from '../platform';
import { Dialog, row } from '../ui/dialog';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { player, selectedFrames, selectFrames } from './animation';
import { app } from './app';
import { isEnabled, item, runCommand, type Command } from './commands';

/** Finishes the current tool, then runs fn, showing OpError messages (as op in actions.ts). */
function run(fn: (d: Doc) => unknown) {
  return async () => {
    const d = app.doc;
    if (!d) return;
    app.finishTool();
    try {
      await fn(d);
    } catch (err) {
      if (err instanceof OpError) toast(err.message);
      else throw err;
    }
  };
}

const activeRaster = (d: Doc | null): RasterLayer | null => (d && isRaster(d.active) ? d.active : null);

/** The active layer, ready to link: refuses with the reason it can't be. */
function linkLayer(d: Doc): RasterLayer {
  const l = activeRaster(d);
  const why = linkWhy(d, l);
  if (why || !l) throw new OpError(why ?? 'Select a pixel layer first.');
  return l;
}

/** Whether any of the selected frames' cels on the active layer are linked. */
function selectionLinked(d: Doc | null): boolean {
  const l = activeRaster(d);
  if (!d || !l || !l.animated) return false;
  const links = sharedLinks(layerLinks(d, l));
  return selectedFrames(d).some((i) => links[i] !== null);
}

const runText = (sel: number[]) => `${sel[0] + 1}–${sel[sel.length - 1] + 1}`;

function linkSelected(d: Doc) {
  const l = linkLayer(d);
  const sel = selectedFrames(d);
  if (sel.length < 2) throw new OpError('Select two or more frames in the timeline (Shift+click) to link their cels, or use Link Cel with Frames….');
  player.stop();
  if (!linkCels(d, l, sel)) toast(`The cels on ${framesPhrase(sel)} are linked already.`);
  else toast(`"${l.name}" shows one cel on ${framesPhrase(sel)}: painting any of them paints them all.`, 'info', 3200);
}

/** Link Cel with Frames…: links the current frame's cel with the frames typed. */
async function linkWithDialog(d: Doc) {
  const l = linkLayer(d);
  const n = d.frames.length;
  const here = d.frameIndex;
  // the frames it is linked with already, or the next one
  const links = sharedLinks(layerLinks(d, l));
  const now = links[here] ? links.map((k, i) => (k === links[here] && i !== here ? i : -1)).filter((i) => i >= 0) : [here + 1 < n ? here + 1 : here - 1];
  const input = h('input', { class: 'input wide', type: 'text', spellcheck: false, value: now.map((i) => i + 1).join(', ') });
  const hint = h('div', { class: 'form-hint' }, `Frame numbers from 1 to ${n}, such as 2, 4-6. Painting any of the linked frames paints them all.`);
  const dlg = new Dialog<boolean>('Link Cel with Frames', { icon: 'link', width: 400 });
  dlg.add(row('Layer', h('span', {}, l.name)), row(`Link frame ${here + 1} with`, input), hint);
  let frames: number[] = [];
  dlg.beforeClose = (ok) => {
    if (!ok) return true;
    const list = parseFrameList(input.value, n);
    if (!list || !list.some((i) => i !== here)) {
      hint.classList.add('warn');
      hint.textContent = `Type the frames to link with, from 1 to ${n}, such as 2, 4-6.`;
      input.focus();
      return false;
    }
    frames = list;
    return true;
  };
  dlg.button('Cancel', false);
  dlg.button('Link', true, { primary: true });
  if (!(await dlg.open())) return;
  // the document may have changed while the dialog was open
  if (app.doc !== d || d.active !== l || d.frames.length !== n || d.frameIndex !== here) return;
  player.stop();
  const all = [...new Set([here, ...frames])].sort((a, b) => a - b);
  if (!linkCels(d, l, all, here)) toast(`The cels on ${framesPhrase(all)} are linked already.`);
  else toast(`"${l.name}" shows frame ${here + 1}'s cel on ${framesPhrase(all)}.`, 'info', 3200);
}

function unlinkSelected(d: Doc) {
  const l = activeRaster(d);
  if (!l) throw new OpError('Select a pixel layer first.');
  const sel = selectedFrames(d);
  if (!unlinkCels(d, l, sel)) toast(sel.length > 1 ? 'None of the selected cels are linked.' : 'This cel is not linked.');
}

function toggleContinuous(d: Doc) {
  const l = activeRaster(d);
  if (!l) throw new OpError('Select a pixel layer first.');
  const on = !l.continuous;
  const why = on ? continuousWhy(l) : null;
  if (why) throw new OpError(why);
  setContinuous(d, l, on);
  toast(on ? `New frames link "${l.name}"'s cel to the frame they copy, as Aseprite's continuous layers do.` : `New frames copy "${l.name}"'s cel again.`, 'info', 3200);
}

// ---------- frames and cels on the timeline's clipboard ----------

/** What Copy Frames or Copy Cels last took, kept apart from the image clipboard. */
let clip: TimelineClip | null = null;
/**
 * The image clipboard's stamp when the frames or cels were copied. Aseprite has one clipboard, so the last copy wins:
 * an image copied since is what Mod+V in the timeline pastes.
 */
let clipStamp = 0;
/** The image on the system clipboard when the frames or cels were copied (see systemImage), to tell a later one. */
let clipSystem: Promise<string> = Promise.resolve('');

/**
 * A fingerprint of the image on the system clipboard ('' when it holds none), so an image copied in another app after
 * the frames or cels is found too. Only the bytes' length and a hash are kept, and the hash takes about a million of a
 * big image's bytes, so a screenshot on the clipboard doesn't hold up the app.
 */
async function systemImage(): Promise<string> {
  try {
    const blob = await platform.clipboardReadImage();
    if (!blob) return '';
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const step = Math.max(1, Math.floor(bytes.length / 1_000_000));
    let hash = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i += step) hash = Math.imul(hash ^ bytes[i], 0x01000193);
    return `${bytes.length}:${hash >>> 0}`;
  } catch {
    return '';
  }
}

function keep(c: TimelineClip) {
  clip = c;
  clipStamp = app.clipboard?.stamp ?? 0;
  clipSystem = systemImage();
}

/** Whether an image was copied after the frames or cels, here or in another app, or nothing was copied here at all. */
async function imageCopiedSince(): Promise<boolean> {
  if (!clip || (app.clipboard?.stamp ?? 0) !== clipStamp) return true;
  // copying text elsewhere since leaves no image, and pastes the frames or cels still
  const now = await systemImage();
  return !!now && now !== (await clipSystem);
}

function copyFramesCmd(d: Doc, cut: boolean) {
  const sel = selectedFrames(d);
  if (cut && sel.length >= d.frames.length) throw new OpError('An animation needs at least one frame: copy the frames instead, or add one first.');
  player.stop();
  keep(copyFrames(d, sel));
  const what = sel.length > 1 ? `${sel.length} frames` : 'the frame';
  if (cut) {
    d.deleteFrames(sel);
    selectFrames(d, d.frameIndex, d.frameIndex);
  }
  app.status(`${cut ? 'Cut' : 'Copied'} ${what}: Paste in the timeline puts them after the current frame.`);
}

function copyCelsCmd(d: Doc, cut: boolean) {
  const l = activeRaster(d);
  if (!l) throw new OpError('Select a pixel layer to copy its cels.');
  const sel = selectedFrames(d);
  player.stop();
  keep(copyCels(d, l, sel));
  if (cut) clearCels(d, l, sel);
  app.status(`${cut ? 'Cut' : 'Copied'} ${sel.length > 1 ? `${sel.length} cels` : 'the cel'} of "${l.name}": Paste puts them on the current frame and layer.`);
}

function pasteCmd(d: Doc) {
  if (!clip) throw new OpError('Copy frames or cels in the timeline first.');
  player.stop();
  if (clip.kind === 'frames') {
    const made = pasteFrames(d, clip, d.frameIndex);
    selectFrames(d, made[0], made[made.length - 1]);
    return;
  }
  const l = activeRaster(d);
  if (!l) throw new OpError('Select a pixel layer to paste the cels on.');
  const on = pasteCels(d, clip, l, d.frameIndex);
  selectFrames(d, on[0], on[on.length - 1]);
}

/** Whether the timeline's clipboard holds frames or cels to paste. */
export const timelineClip = (): TimelineClip['kind'] | null => clip?.kind ?? null;

// ---------- commands and menus ----------

const linkable = () => !!app.doc && !linkWhy(app.doc, activeRaster(app.doc));

export function celLinkCommands(): Command[] {
  return [
    { id: 'anim.linkCels', label: 'Link Cels', icon: 'link', enabled: () => linkable() && selectedFrames(app.doc!).length > 1, run: run(linkSelected) },
    { id: 'anim.linkCelWith', label: 'Link Cel with Frames…', icon: 'link', enabled: linkable, run: run(linkWithDialog) },
    { id: 'anim.unlinkCel', label: 'Unlink Cel', icon: 'unlink', enabled: () => selectionLinked(app.doc), run: run(unlinkSelected) },
    {
      id: 'anim.continuous',
      label: 'Link New Frames',
      enabled: () => !!activeRaster(app.doc),
      checked: () => !!activeRaster(app.doc)?.continuous,
      run: run(toggleContinuous),
    },
    { id: 'anim.copyFrames', label: 'Copy Frames', icon: 'copy', enabled: () => !!app.doc, run: run((d) => copyFramesCmd(d, false)) },
    { id: 'anim.cutFrames', label: 'Cut Frames', icon: 'cut', enabled: () => (app.doc?.frames.length ?? 0) > 1, run: run((d) => copyFramesCmd(d, true)) },
    { id: 'anim.copyCels', label: 'Copy Cels', icon: 'copy', enabled: () => !!activeRaster(app.doc), run: run((d) => copyCelsCmd(d, false)) },
    { id: 'anim.cutCels', label: 'Cut Cels', icon: 'cut', enabled: () => !!activeRaster(app.doc) && !activeRaster(app.doc)!.locked, run: run((d) => copyCelsCmd(d, true)) },
    { id: 'anim.pasteFrames', label: 'Paste Frames or Cels', icon: 'paste', enabled: () => !!app.doc && !!clip, run: run(pasteCmd) },
  ];
}

/** Link Cels, Link Cel with Frames…, Unlink Cel and Link New Frames, labelled for the frames selected. */
export function celLinkItems(): MenuItem[] {
  const d = app.doc;
  const sel = d ? selectedFrames(d) : [];
  const many = sel.length > 1;
  return [
    item('anim.linkCels', many ? { label: `Link Cels on Frames ${runText(sel)}` } : {}),
    item('anim.linkCelWith'),
    item('anim.unlinkCel', many ? { label: `Unlink Cels on Frames ${runText(sel)}` } : {}),
    item('anim.continuous'),
  ];
}

/** Copy, Cut and Paste for frames (`what` 'frames') or the active layer's cels, labelled for the selection. */
export function timelineClipItems(what: 'frames' | 'cels'): MenuItem[] {
  const d = app.doc;
  const n = d ? selectedFrames(d).length : 1;
  const paste = clip?.kind === 'cels' ? 'Paste Cels' : clip?.kind === 'frames' ? 'Paste Frames' : 'Paste';
  return what === 'frames'
    ? [
        item('anim.copyFrames', { label: n > 1 ? `Copy ${n} Frames` : 'Copy Frame', key: 'Mod+C' }),
        item('anim.cutFrames', { label: n > 1 ? `Cut ${n} Frames` : 'Cut Frame', key: 'Mod+X' }),
        item('anim.pasteFrames', { label: paste, key: 'Mod+V' }),
      ]
    : [
        item('anim.copyCels', { label: n > 1 ? `Copy ${n} Cels` : 'Copy Cel', key: 'Mod+C' }),
        item('anim.cutCels', { label: n > 1 ? `Cut ${n} Cels` : 'Cut Cel', key: 'Mod+X' }),
        item('anim.pasteFrames', { label: paste, key: 'Mod+V' }),
      ];
}

/** Animation › Frames and Cels: the timeline's copy and paste. */
export function framesAndCelsMenu(): MenuItem {
  return {
    label: 'Frames and Cels',
    icon: 'copy',
    submenu: () => [item('anim.copyFrames'), item('anim.cutFrames'), item('anim.copyCels'), item('anim.cutCels'), item('anim.pasteFrames')],
  };
}

/** Mod+V in the timeline: the frames or cels copied there, or an image copied after them (the last copy wins). */
async function timelinePaste() {
  const id = (await imageCopiedSince()) ? 'edit.paste' : 'anim.pasteFrames';
  if (isEnabled(id)) await runCommand(id);
}

/**
 * Runs the timeline's Copy, Cut or Paste for a Mod+C / Mod+X / Mod+V pressed while it has focus on frames or cels.
 * Mod+V pastes an image instead when nothing was copied in the timeline, or an image was copied after it, here or in
 * another app.
 */
export function timelineKey(combo: string, what: 'frames' | 'cels'): boolean {
  if (combo === 'Mod+V') {
    void timelinePaste();
    return true;
  }
  const id =
    combo === 'Mod+C' ? (what === 'frames' ? 'anim.copyFrames' : 'anim.copyCels')
    : combo === 'Mod+X' ? (what === 'frames' ? 'anim.cutFrames' : 'anim.cutCels')
    : null;
  if (!id) return false;
  if (isEnabled(id)) void runCommand(id);
  return true;
}
