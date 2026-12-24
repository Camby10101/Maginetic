// Image › Pixel Aspect Ratio: Square, Double-wide or Double-high pixels, as in Aseprite's Sprite Properties. Changing
// it is one undo step (Doc.setPixelRatio); the view, rulers and Light Preview stretch each pixel to match, while the
// image keeps its own pixels (see core/pixelratio.ts).
import { PIXEL_RATIOS, sameRatio } from '../core/pixelratio';
import { toast } from '../ui/feedback';
import type { MenuItem } from '../ui/menu';
import { app } from './app';
import { item, type Command } from './commands';

/** Image › Pixel Aspect Ratio's commands, one a ratio, with a check on the document's. */
export function pixelRatioCommands(): Command[] {
  return PIXEL_RATIOS.map(
    (p): Command => ({
      id: `image.pixelRatio.${p.id}`,
      label: p.label,
      enabled: () => !!app.doc,
      checked: () => !!app.doc && sameRatio(app.doc.pixelRatio, p.ratio),
      run: () => {
        const d = app.doc;
        if (!d || sameRatio(d.pixelRatio, p.ratio)) return;
        app.finishTool();
        d.setPixelRatio(p.ratio);
        if (p.id !== 'square') toast(`${p.label}: each pixel shows stretched. The image keeps its own pixels.`, 'ok');
      },
    }),
  );
}

/** The items of Image › Pixel Aspect Ratio. */
export function pixelRatioItems(): MenuItem[] {
  return PIXEL_RATIOS.map((p) => item(`image.pixelRatio.${p.id}`));
}
