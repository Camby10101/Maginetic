// Animated brushes stamped across animation frames (a set's Frames: "Across frames"): a click puts the brush's first
// frame on this animation frame, its second on the next one, and so on, as one undo step. When the brush has more
// frames than are left, frames are added at the end (after asking: they start as copies of the last frame); a layer
// that is the same on every frame is made different on each (after asking) so each frame can hold its own picture.
import type { App } from '../app/app';
import { acrossFrames } from '../core/brushlib';
import { createCanvas } from '../core/canvas';
import { applyStroke } from '../core/compositor';
import type { Doc, Frame, StrokeLive } from '../core/doc';
import { uid } from '../core/events';
import { intersect, snapOut, type Rect } from '../core/geom';
import { applyCel, celOf, cloneCel, isRaster } from '../core/layer';
import { confirmDialog } from '../ui/dialog';
import { toast } from '../ui/feedback';

export interface FrameStampJob {
  app: App;
  doc: Doc;
  /** The brush's name, for the questions. */
  name: string;
  /** How many frames the brush has. */
  frames: number;
  /** The undo step's name and icon. */
  label: string;
  icon: string;
  mode: 'paint' | 'erase';
  opacity: number;
  /** For masks: the grey the colour paints (see StrokeLive). */
  maskValue: number;
  /** Draws brush frame k into a clear canvas the size of the document; returns what it touched. */
  draw: (ctx: CanvasRenderingContext2D, k: number, which: 'layer' | 'mask') => Rect | null;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Adds `n` frames at the end, copies of the last one (inside a structural edit). */
function addFrames(doc: Doc, n: number) {
  const last = doc.frames[doc.frames.length - 1];
  for (let i = 0; i < n; i++) {
    const f: Frame = { id: uid('F'), duration: last.duration };
    for (const l of doc.layers) {
      if (!isRaster(l) || !l.animated) continue;
      const c = last.id === doc.loadedFrameId ? celOf(l) : l.cels.get(last.id);
      if (c) l.cels.set(f.id, cloneCel(c));
    }
    doc.frames.push(f);
  }
}

/**
 * Stamps an animated brush's frames on this animation frame and the ones after it. Asks first when frames would
 * have to be added, or the layer made different on each frame. Returns whether anything was stamped.
 */
export async function stampAcrossFrames(job: FrameStampJob): Promise<boolean> {
  const { app, doc } = job;
  const t = app.paintTarget();
  if (!t) return false;
  const layer = t.layer;
  if (!isRaster(layer)) {
    toast(`Stamping across frames needs a pixel layer: ${layer.kind === 'group' ? "a group's mask is" : 'adjustment layers are'} the same on every frame.`);
    return false;
  }
  if (t.which === 'layer' && layer.alphaLocked && job.mode === 'erase') {
    toast('Transparency is locked on this layer.');
    return false;
  }
  // where the stamps land, tried before asking anything: a click whose stamps all miss the canvas changes nothing
  const buf = createCanvas(doc.width, doc.height);
  const lands = (k: number) => {
    buf.ctx.clearRect(0, 0, buf.canvas.width, buf.canvas.height);
    const r = job.draw(buf.ctx, k, t.which);
    return r ? intersect(snapOut(r), doc.rect) : null;
  };
  if (!Array.from({ length: job.frames }, (_, k) => lands(k)).some(Boolean)) return false;
  const at = doc.frameIndex;
  const count = doc.frames.length;
  let grow = true;
  const missing = acrossFrames(at, count, job.frames, true).add;
  if (missing) {
    const left = count - at;
    const r = await confirmDialog({
      title: 'Add Frames',
      message: `"${job.name}" has ${job.frames} frames, and there ${left === 1 ? 'is 1 frame' : `are ${left} frames`} from this one to the end. Add ${plural(missing, 'frame')} at the end for the rest? They start as copies of the last frame.`,
      ok: 'Add Frames',
      extra: "Don't Add",
      icon: 'film',
    });
    if (r === 'cancel') return false;
    grow = r === 'ok';
  }
  const plan = acrossFrames(at, count, job.frames, grow);
  if (!plan.targets.length) return false;
  if (!layer.animated && plan.targets.length > 1) {
    const r = await confirmDialog({
      title: 'Different on Each Frame',
      message: `"${layer.name}" is the same on every frame, so it can't show a different brush frame on each. Make it different on each frame, then stamp?`,
      ok: 'Make It Different',
      icon: 'film',
    });
    if (r !== 'ok') return false;
  }
  // the document may have changed while the questions were open
  if (app.doc !== doc || doc.active !== layer || doc.frameIndex !== at || doc.frames.length !== count || doc.live) return false;
  let mode: StrokeLive['mode'] = job.mode;
  if (t.which === 'mask') mode = 'mask';
  else if (mode === 'paint' && layer.alphaLocked) mode = 'paint-atop';
  const live: StrokeLive = { kind: 'stroke', layer, target: t.which, buffer: buf.canvas, mode, opacity: job.opacity, maskValue: job.maskValue, clip: doc.selection.active };
  const first = plan.targets[0];
  let stamped = 0;
  doc.structural(
    job.label,
    () => {
      if (plan.add) addFrames(doc, plan.add);
      if (!layer.animated && plan.targets.length > 1) doc.makeAnimated(layer, true);
      doc.eachFrame((i) => {
        const k = i - first;
        if (k < 0 || k >= plan.targets.length) return;
        const b = lands(k);
        if (!b) return;
        // fresh pixels for this frame: the step before keeps the old ones for undo
        applyCel(layer, cloneCel(celOf(layer)));
        layer.ensureCovers(b);
        const target = t.which === 'mask' ? layer.mask : layer;
        if (!target) return;
        const ctx = target.ctx;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, -layer.x, -layer.y);
        applyStroke(ctx, live, b, doc.selection);
        ctx.restore();
        stamped++;
      });
      doc.touchFrames();
    },
    job.icon,
  );
  app.status(`Stamped ${plural(stamped, 'frame')} of "${job.name}"${plan.add ? `, adding ${plural(plan.add, 'frame')}` : ''}.`);
  return true;
}
