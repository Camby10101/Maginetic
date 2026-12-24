// Game templates: documents set up for a kind of game art, with frames, tags, layers, a palette
// and a tile grid ready, so a walk cycle or a tileset starts with the right shape.
import { createDocument, TAG_COLORS, type Doc, type Frame, type Tag, type TagDir, type TagGroup } from '../core/doc';
import { uid } from '../core/events';
import type { RGB } from '../core/color';
import { RasterLayer } from '../core/layer';
import { saveSettings, settings } from './settings';

export interface TemplateTag {
  name: string;
  /** Frames in the tag. */
  frames: number;
  /** Milliseconds per frame. */
  ms: number;
  dir?: TagDir;
  /** Plays this many times and stops (1 = once); loops when missing. */
  repeat?: number;
  /** The tag group it goes in, by name (the character creator groups moves by the way they face). */
  group?: string;
}

export interface GameTemplate {
  id: string;
  group: string;
  label: string;
  w: number;
  h: number;
  /** One line about what it sets up. */
  note: string;
  /** Animations, one after another; none for a still image. */
  tags?: TemplateTag[];
  /** Layer names, bottom to top (default: one layer). */
  layers?: string[];
  /** Layers that show the same pixels on every frame (a shadow, a backdrop). */
  shared?: string[];
  /** A palette for the Swatches panel. */
  palette?: string;
  /** Tile grid size, turned on. */
  grid?: number;
  /** Tile Preview (seamless tiles): the image repeats around itself and strokes wrap. */
  tile?: boolean;
}

const walk = (dir: string): TemplateTag => ({ name: `walk-${dir}`, frames: 4, ms: 140 });

export const GAME_TEMPLATES: GameTemplate[] = [
  // characters
  {
    id: 'topdown-hero',
    group: 'Characters',
    label: 'Top-down hero',
    w: 32,
    h: 32,
    note: '4-way walk cycle: walk-down, walk-left, walk-right and walk-up, 4 frames each.',
    tags: [walk('down'), walk('left'), walk('right'), walk('up')],
    layers: ['Shadow', 'Body'],
    shared: ['Shadow'],
  },
  {
    id: 'platformer-hero',
    group: 'Characters',
    label: 'Platformer hero',
    w: 32,
    h: 32,
    note: 'Side-view animations: idle, run, jump, fall and attack.',
    tags: [
      { name: 'idle', frames: 4, ms: 160 },
      { name: 'run', frames: 6, ms: 90 },
      { name: 'jump', frames: 2, ms: 120 },
      { name: 'fall', frames: 2, ms: 120 },
      { name: 'attack', frames: 4, ms: 70 },
    ],
    layers: ['Body', 'Weapon'],
  },
  {
    id: 'enemy',
    group: 'Characters',
    label: 'Enemy',
    w: 24,
    h: 24,
    note: 'Idle, move, hurt and die animations.',
    tags: [
      { name: 'idle', frames: 4, ms: 150 },
      { name: 'move', frames: 4, ms: 110 },
      { name: 'hurt', frames: 2, ms: 90 },
      { name: 'die', frames: 5, ms: 100 },
    ],
  },
  {
    id: 'boss',
    group: 'Characters',
    label: 'Boss',
    w: 64,
    h: 64,
    note: 'A big sprite with idle, attack and hit animations.',
    tags: [
      { name: 'idle', frames: 4, ms: 180 },
      { name: 'attack', frames: 6, ms: 90 },
      { name: 'hit', frames: 2, ms: 100 },
    ],
  },
  {
    id: 'portrait',
    group: 'Characters',
    label: 'Dialogue portrait',
    w: 48,
    h: 48,
    note: 'Talk and blink animations for a dialogue box.',
    tags: [
      { name: 'talk', frames: 3, ms: 120, dir: 'pingpong' },
      { name: 'blink', frames: 3, ms: 70 },
    ],
  },
  // items and effects
  { id: 'item16', group: 'Items & effects', label: 'Item icon', w: 16, h: 16, note: 'One 16 × 16 icon for an inventory or a pickup.' },
  { id: 'item32', group: 'Items & effects', label: 'Large item icon', w: 32, h: 32, note: 'One 32 × 32 icon.' },
  { id: 'coin', group: 'Items & effects', label: 'Spinning pickup', w: 16, h: 16, note: 'A looping 6-frame spin, for coins and gems.', tags: [{ name: 'spin', frames: 6, ms: 90 }] },
  { id: 'explosion', group: 'Items & effects', label: 'Explosion', w: 32, h: 32, note: 'A one-shot 8-frame effect.', tags: [{ name: 'explode', frames: 8, ms: 60 }] },
  {
    id: 'font8',
    group: 'Items & effects',
    label: 'Bitmap font 8 × 8',
    w: 128,
    h: 48,
    note: 'A 16 × 6 grid of 8 × 8 cells for the printable ASCII characters, space first. Pixel › Export Bitmap Font turns it into a font for game engines.',
    grid: 8,
  },
  { id: 'nineslice', group: 'Items & effects', label: 'UI panel (9-slice)', w: 24, h: 24, note: 'A 3 × 3 grid of 8 × 8 corners and edges for stretchable panels.', grid: 8 },
  // tiles and levels
  { id: 'tile16', group: 'Tiles & levels', label: 'Seamless tile 16', w: 16, h: 16, note: 'Tile Preview on: the tile repeats around itself and strokes wrap at the edges.', grid: 16, tile: true },
  { id: 'tile32', group: 'Tiles & levels', label: 'Seamless tile 32', w: 32, h: 32, note: 'A larger repeating tile, with Tile Preview on.', grid: 32, tile: true },
  { id: 'tileset', group: 'Tiles & levels', label: 'Tileset', w: 128, h: 128, note: 'Room for 64 tiles of 16 × 16, with the tile grid on. Pixel › Export for Tiled turns art into a tileset and map.', grid: 16 },
  {
    id: 'level',
    group: 'Tiles & levels',
    label: 'Level mock-up',
    w: 320,
    h: 180,
    note: 'Background, Midground, Tiles and Props layers on a 16 × 16 grid.',
    layers: ['Background', 'Midground', 'Tiles', 'Props'],
    grid: 16,
  },
  { id: 'parallax', group: 'Tiles & levels', label: 'Parallax background', w: 384, h: 216, note: 'Sky, Far, Mid and Near layers to export one by one.', layers: ['Sky', 'Far', 'Mid', 'Near'] },
  // classic screens with their palettes
  { id: 'gameboy', group: 'Classic screens', label: 'Game Boy', w: 160, h: 144, note: 'The 4-shade Game Boy palette and an 8 × 8 tile grid.', palette: 'gameboy', grid: 8 },
  { id: 'nes', group: 'Classic screens', label: 'NES', w: 256, h: 240, note: 'The NES palette and an 8 × 8 tile grid.', palette: 'nes', grid: 8 },
  { id: 'pico8', group: 'Classic screens', label: 'PICO-8', w: 128, h: 128, note: 'The 16-color PICO-8 palette and 8 × 8 sprites.', palette: 'pico8', grid: 8 },
  { id: 'snes', group: 'Classic screens', label: 'SNES', w: 256, h: 224, note: 'An 8 × 8 tile grid.', grid: 8 },
  { id: 'gba', group: 'Classic screens', label: 'Game Boy Advance', w: 240, h: 160, note: 'An 8 × 8 tile grid.', grid: 8 },
  { id: 'c64', group: 'Classic screens', label: 'Commodore 64', w: 320, h: 200, note: 'The 16-color C64 palette and 8 × 8 character cells.', palette: 'c64', grid: 8 },
];

export const templateById = (id: string) => GAME_TEMPLATES.find((t) => t.id === id);

/** Frames, durations, tags and tag groups for a template's animations. */
export function templateFrames(t: GameTemplate): { frames: Frame[]; tags: Tag[]; groups: TagGroup[] } {
  const frames: Frame[] = [];
  const tags: Tag[] = [];
  const groups: TagGroup[] = [];
  for (const [k, a] of (t.tags ?? []).entries()) {
    const from = frames.length;
    for (let i = 0; i < a.frames; i++) frames.push({ id: uid('F'), duration: a.ms });
    const tag: Tag = { id: uid('T'), name: a.name, from, to: frames.length - 1, color: TAG_COLORS[k % TAG_COLORS.length], dir: a.dir ?? 'forward' };
    if (a.repeat && a.repeat > 0) tag.repeat = a.repeat;
    if (a.group) {
      let g = groups.find((x) => x.name === a.group);
      if (!g) groups.push((g = { id: uid('G'), name: a.group, color: TAG_COLORS[groups.length % TAG_COLORS.length], folded: false }));
      tag.group = g.id;
    }
    tags.push(tag);
  }
  if (!frames.length) frames.push({ id: uid('F'), duration: 100 });
  return { frames, tags, groups };
}

/** Frames, tags and layers of a template, in words ("18 frames in 5 tags (idle, run…), 2 layers"); the note covers the rest. */
export function templateSummary(t: GameTemplate): string {
  const tags = t.tags ?? [];
  const n = tags.reduce((s, a) => s + a.frames, 0);
  const parts: string[] = [];
  if (n) parts.push(`${n} frames in ${tags.length} tag${tags.length === 1 ? '' : 's'} (${tags.map((a) => a.name).join(', ')})`);
  if (t.layers && t.layers.length > 1) parts.push(`${t.layers.length} layers`);
  return parts.join(', ');
}

/**
 * A document set up from a template, at size w × h (the template's own size by default). A background colour goes on a
 * layer of its own at the bottom, shared by every frame.
 */
export function documentFromTemplate(t: GameTemplate, name: string, w = t.w, h = t.h, background: RGB | 'transparent' = 'transparent'): Doc {
  const doc = createDocument(name, w, h, 'transparent');
  const { frames, tags, groups } = templateFrames(t);
  doc.initFrames(frames, 0, tags, groups);
  const names = t.layers?.length ? t.layers : ['Sprite'];
  doc.layers[0].name = names[0];
  for (const n of names.slice(1)) doc.layers.push(new RasterLayer(n, w, h));
  for (const l of doc.layers) if (t.shared?.includes(l.name) && l instanceof RasterLayer) l.animated = false;
  doc.layerCounter = names.length;
  // start on the body of a character, otherwise on the top layer
  doc.activeId = (doc.layers.find((l) => l.name === 'Body') ?? doc.layers[doc.layers.length - 1]).id;
  if (t.tile) doc.view.tilePreview = true;
  if (background !== 'transparent') {
    const bg = new RasterLayer('Background', w, h);
    bg.ctx.fillStyle = `rgb(${background.r},${background.g},${background.b})`;
    bg.ctx.fillRect(0, 0, w, h);
    bg.animated = false;
    doc.layers.unshift(bg);
  }
  doc.history.clear('New');
  doc.compositor.invalidate(null);
  return doc;
}

/**
 * Applies a template's palette and tile grid (shown when the template has one, hidden when it has none, so
 * one template's grid doesn't follow you into the next). Returns what changed, in words for a message.
 */
export function applyTemplateSettings(t: GameTemplate): string[] {
  const said: string[] = [];
  if (t.palette && settings.palette !== t.palette) {
    settings.palette = t.palette;
    said.push('its palette in Swatches');
  }
  if (t.grid) {
    if (!settings.tileGrid || settings.tileW !== t.grid || settings.tileH !== t.grid) said.push(`a ${t.grid} × ${t.grid} tile grid`);
    settings.tileW = settings.tileH = t.grid;
    settings.tileGrid = true;
  } else if (settings.tileGrid) {
    settings.tileGrid = false;
  }
  if (t.tile) said.push('Tile Preview');
  saveSettings();
  return said;
}
