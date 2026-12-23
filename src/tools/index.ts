// Creates every tool and describes the toolbox layout (groups, order and shortcut keys).
import type { App } from '../app/app';
import { BucketTool, GradientTool, ShapeTool } from './fill';
import { MoveTool } from './move';
import { EyedropperTool, HandTool, ZoomTool } from './nav';
import { BrushTool, CloneTool, EraserTool, HealTool, PencilTool, SpotHealTool, SprayTool } from './paint';
import { BlurTool, BurnTool, DodgeTool, SharpenTool, SmudgeTool, SpongeTool } from './retouch';
import { LassoTool, MarqueeTool, WandTool } from './select';
import { ContourTool, CurveTool, PolygonTool } from './shapes';
import { TerrainTool } from './terrain';
import { TextTool } from './text';
import { TileStampTool } from './tiles';
import type { Tool } from './tool';
import { CropTool, TransformTool } from './transform';

export interface ToolGroup {
  id: string;
  /** Single-letter shortcut (Shift+letter cycles through the group). */
  key: string;
  tools: string[];
}

/** Toolbox order; `null` draws a separator. */
export const TOOLBOX: (ToolGroup | null)[] = [
  { id: 'move', key: 'V', tools: ['move'] },
  { id: 'marquee', key: 'M', tools: ['marquee-rect', 'marquee-ellipse'] },
  { id: 'lasso', key: 'L', tools: ['lasso', 'lasso-poly'] },
  { id: 'wand', key: 'W', tools: ['wand'] },
  { id: 'crop', key: 'C', tools: ['crop'] },
  { id: 'eyedropper', key: 'I', tools: ['eyedropper'] },
  null,
  { id: 'heal', key: 'J', tools: ['heal-spot', 'heal'] },
  { id: 'brush', key: 'B', tools: ['brush', 'pencil', 'spray'] },
  { id: 'clone', key: 'S', tools: ['clone', 'tile-stamp', 'terrain'] },
  { id: 'eraser', key: 'E', tools: ['eraser'] },
  { id: 'fill', key: 'G', tools: ['gradient', 'bucket'] },
  { id: 'blur', key: 'R', tools: ['blur', 'sharpen', 'smudge'] },
  { id: 'dodge', key: 'O', tools: ['dodge', 'burn', 'sponge'] },
  null,
  { id: 'text', key: 'T', tools: ['text'] },
  { id: 'shape', key: 'U', tools: ['shape-rect', 'shape-ellipse', 'shape-line', 'shape-polygon', 'shape-curve', 'shape-contour'] },
  null,
  { id: 'hand', key: 'H', tools: ['hand'] },
  { id: 'zoom', key: 'Z', tools: ['zoom'] },
];

export const TOOL_GROUPS = TOOLBOX.filter((g): g is ToolGroup => g !== null);

export function groupOf(toolId: string): ToolGroup | undefined {
  return TOOL_GROUPS.find((g) => g.tools.includes(toolId));
}

export function createTools(app: App): Tool[] {
  return [
    new MoveTool(app),
    new MarqueeTool(app, 'rect'),
    new MarqueeTool(app, 'ellipse'),
    new LassoTool(app, false),
    new LassoTool(app, true),
    new WandTool(app),
    new CropTool(app),
    new EyedropperTool(app),
    new SpotHealTool(app),
    new HealTool(app),
    new BrushTool(app),
    new PencilTool(app),
    new SprayTool(app),
    new CloneTool(app),
    new TileStampTool(app),
    new TerrainTool(app),
    new EraserTool(app),
    new GradientTool(app),
    new BucketTool(app),
    new BlurTool(app),
    new SharpenTool(app),
    new SmudgeTool(app),
    new DodgeTool(app),
    new BurnTool(app),
    new SpongeTool(app),
    new TextTool(app),
    new ShapeTool(app, 'rect'),
    new ShapeTool(app, 'ellipse'),
    new ShapeTool(app, 'line'),
    new PolygonTool(app),
    new CurveTool(app),
    new ContourTool(app),
    new HandTool(app),
    new ZoomTool(app),
    new TransformTool(app),
  ];
}
