// The Tutorials: short lessons on pixel art for games, step by step, each step with pictures from
// src/learn/art. Text can use **bold** and `keys`. Pure data: the Tutorials window (src/ui/learn.ts) draws it.

export interface Figure {
  /** A picture's file name in src/learn/art, without ".json". */
  art: string;
  caption?: string;
  /** A tick or a cross beside the caption: the way to do it, or the way not to. */
  mark?: 'good' | 'bad';
  /** A still of this frame (default the first). */
  frame?: number;
  /** Plays the animation: all frames, or the frames of the tag with this name. */
  play?: true | string;
  /** Frames side by side, numbered: all of them, or these (0-based). */
  strip?: true | number[];
  /** Repeats the picture n × n, as tiles join up in a level. */
  tile?: number;
  /** Shows only these layers, or leaves these out. */
  only?: string[];
  hide?: string[];
  /** Draws the slices (hitboxes, pivots) over it. */
  slices?: boolean;
  /** Draws it in greys, as View › Value Check does. */
  grey?: boolean;
  /** Its colours as swatches instead of the picture. */
  palette?: boolean;
  /** A fixed size (1 = actual size); otherwise every figure of a step shares the largest size that fits. */
  scale?: number;
}

export interface TryIt {
  label: string;
  /** Opens a picture as a document to look at and draw over. */
  open?: string;
  /** Opens a starter character (src/learn/starters.ts) with all its moves. */
  starter?: string;
  /** Runs a command (by its id), such as a dialog the step talks about. */
  command?: string;
}

export interface Step {
  title: string;
  text: string[];
  figures?: Figure[];
  try?: TryIt[];
}

export interface Lesson {
  id: string;
  group: string;
  title: string;
  /** One line for the lesson list. */
  blurb: string;
  steps: Step[];
}

export const LESSONS: Lesson[] = [
  {
    id: 'basics',
    group: 'Getting started',
    title: 'Pixel art basics',
    blurb: 'What pixel art is, what size to draw at and which tools to use.',
    steps: [
      {
        title: 'One pixel at a time',
        text: [
          'Pixel art is drawn small, one pixel at a time, and shown enlarged with hard square edges. Every pixel is a choice: a single highlight or a missing corner can change how the whole picture reads.',
          'The heart on the left is its real size. The one on the right is the same picture zoomed in, the way you will see it while you draw.',
        ],
        figures: [
          { art: 'item-heart', scale: 1, caption: 'Actual size' },
          { art: 'item-heart', caption: 'Zoomed in' },
        ],
      },
      {
        title: 'Start small',
        text: [
          'Game sprites are small: **16 × 16** for items, icons and tiles, **32 × 32** for a character, 48 or 64 for a boss. A small canvas is quicker to draw and easier to keep consistent.',
          'Pick one size for each kind of thing and stick to it, so everything in the game looks like it belongs together. Game templates set the size, grid and frames up for you.',
        ],
        figures: [
          { art: 'item-sword', caption: '16 × 16 item' },
          { art: 'hero-stage-5-final', caption: '32 × 32 hero' },
        ],
        try: [{ label: 'New from Game Template…', command: 'file.newTemplate' }],
      },
      {
        title: 'Draw with the Pencil',
        text: [
          'Use the **Pencil** (`B`, or `Shift+B` to cycle to it) rather than the Brush: it puts down whole pixels with no soft edges. New small documents pick it for you.',
          'Quick strokes leave **doubled corners**: an extra pixel wherever the line steps, which makes it look thick and lumpy. Turn on **Pixel Perfect** in the options bar and the Pencil removes them as you draw.',
        ],
        figures: [
          { art: 'line-doubles', mark: 'bad', caption: 'Doubled corners' },
          { art: 'line-perfect', mark: 'good', caption: 'Pixel perfect' },
        ],
      },
      {
        title: 'Use few colours',
        text: [
          'Work from a small palette: a few **ramps** of 3 to 6 colours, one ramp for each material (skin, hair, cloth, metal). Fewer colours make a sprite read clearly and keep a whole game looking like one world.',
          'These are all the colours in the hero, each row running from dark to light. Swatches has ready-made palettes such as Resurrect 64, which these tutorials use, and you can load any palette from Lospec.',
        ],
        figures: [
          { art: 'hero-stage-5-final', caption: 'The hero' },
          { art: 'hero-stage-5-final', palette: true, caption: 'Its colours' },
        ],
        try: [{ label: 'Get Palette from Lospec…', command: 'pixel.lospec' }],
      },
    ],
  },
  {
    id: 'lines',
    group: 'Getting started',
    title: 'Clean lines and curves',
    blurb: 'Even steps, no jaggies and curves that flow.',
    steps: [
      {
        title: 'Look for jaggies',
        text: [
          'A pixel line is a row of steps. When one step is much longer or shorter than its neighbours, it breaks the pattern and the eye catches it as a bump. Pixel artists call these bumps **jaggies**.',
          'Both lines go the same distance. The one on the right repeats the same step all the way along.',
        ],
        figures: [
          { art: 'line-jaggy', mark: 'bad', caption: 'Uneven steps' },
          { art: 'line-clean', mark: 'good', caption: 'Even 2:1 steps' },
        ],
      },
      {
        title: 'Lines with even steps',
        text: [
          'The cleanest slopes repeat one step: **1:1** (a diagonal), **2:1**, **3:1** and their steep turns, **1:2** and **1:3**. Use them for edges, swords, buildings and anything straight.',
          'With the Pencil, click once, then hold `Shift` and click again to draw a straight line from the last point. The cursor shows the line’s ratio, and holding `Ctrl` as well snaps it to the nearest clean one.',
        ],
        figures: [{ art: 'line-ratios', caption: '1:2, 1:1, 2:1 and 3:1' }],
      },
      {
        title: 'Curves that flow',
        text: [
          'In a curve the steps should grow or shrink steadily, such as 1, 1, 1, 2, 2, 3, 4, 6, never jump about such as 1, 2, 1, 1, 3, 2, 6, 4. Draw the curve freely, then look along it and fix the steps that break the pattern.',
          'Changing one or two pixels is usually enough. Zoom out now and then: jaggies are easier to spot at the size the player sees.',
        ],
        figures: [
          { art: 'curve-bumpy', mark: 'bad', caption: 'Steps jump about' },
          { art: 'curve-smooth', mark: 'good', caption: 'Steps grow steadily' },
        ],
      },
    ],
  },
  {
    id: 'colour',
    group: 'Getting started',
    title: 'Colour ramps',
    blurb: 'Ramps for each material, hue shifting and checking contrast.',
    steps: [
      {
        title: 'A ramp for each material',
        text: [
          'A ramp is a row of colours from dark to light that you shade one material with. Three to five colours is plenty for a sprite: a shadow, a base, a light and maybe a deep shadow and a highlight.',
          'Each row here is a ramp from Resurrect 64.',
        ],
        figures: [{ art: 'ramps', caption: 'Reds, greens, blues and purples' }],
      },
      {
        title: 'Shift the hue',
        text: [
          'A ramp that only gets darker and lighter looks dull and muddy. Instead, turn the shadows towards cool colours (blue and purple) and the lights towards warm ones (yellow), as each ramp above does. This is called **hue shifting**, and it is what makes pixel art look rich.',
          '**Pixel › Color Ramp** builds a hue-shifted ramp from any colour.',
        ],
        figures: [{ art: 'shade-sphere-good', caption: 'Shadows lean purple, lights lean yellow' }],
        try: [{ label: 'Color Ramp…', command: 'pixel.colorRamp' }],
      },
      {
        title: 'Check the contrast',
        text: [
          'Two colours of different hues but the same brightness blur together in a small sprite. What separates the parts is **value**: how light or dark each colour is.',
          '**View › Value Check** (`Ctrl+Shift+Y`) shows your art in greys while you keep drawing in colour. If parts merge in grey, make one of them lighter or darker.',
        ],
        figures: [
          { art: 'hero-stage-5-final', caption: 'In colour' },
          { art: 'hero-stage-5-final', grey: true, caption: 'Values only' },
        ],
        try: [
          { label: 'Open the hero', open: 'hero-stage-5-final' },
          { label: 'Value Check', command: 'view.valueCheck' },
        ],
      },
    ],
  },
  {
    id: 'shading',
    group: 'Light and form',
    title: 'Shading',
    blurb: 'Pick a light source, avoid pillow shading and shade the form.',
    steps: [
      {
        title: 'Pick a light source',
        text: [
          'Before shading anything, decide where the light comes from. **Top left** is the usual choice in games, and everything in a scene should share it, or the scene stops looking like one place.',
          'Start from flat colours: the shape filled with the base colour of each ramp.',
        ],
        figures: [{ art: 'shade-sphere-flat', caption: 'Flat: no light yet' }],
      },
      {
        title: 'Avoid pillow shading',
        text: [
          '**Pillow shading** puts the dark colour all round the outline and the light colour in the middle, whatever the light. It is the most common beginner mistake: the shape looks puffy and flat at the same time.',
        ],
        figures: [
          { art: 'shade-sphere-pillow', mark: 'bad', caption: 'Pillow shaded' },
          { art: 'shade-crate-pillow', mark: 'bad', caption: 'Pillow shaded' },
        ],
      },
      {
        title: 'Shade the form',
        text: [
          'Think of the object in 3D. The side facing the light is light, the far side is in shadow, and the shadow is darkest where the form turns away. Light bouncing off the ground can lift the bottom edge a little.',
          'Finish with a small, bright highlight where the light hits hardest. On flat faces like a crate’s, give each face one value: lit top, mid front, dark side.',
        ],
        figures: [
          { art: 'shade-sphere-good', mark: 'good', caption: 'Lit from the top left' },
          { art: 'shade-crate-good', mark: 'good', caption: 'One value per face' },
        ],
      },
      {
        title: 'On a character',
        text: [
          'The same rules hold on a character, part by part: the head, the body and each limb are shapes lit from the same side. Shadows under the hair and the arms tie the parts together.',
        ],
        figures: [
          { art: 'hero-bad-pillow', mark: 'bad', caption: 'Pillow shaded' },
          { art: 'hero-stage-5-final', mark: 'good', caption: 'Lit from the top left' },
        ],
      },
    ],
  },
  {
    id: 'outlines',
    group: 'Light and form',
    title: 'Outlines',
    blurb: 'Black, coloured and selective outlines, and when to use each.',
    steps: [
      {
        title: 'Why outline',
        text: [
          'An outline separates a sprite from whatever is behind it, so the player can read it at a glance in a busy scene. Most game sprites have one.',
          'A **black outline** is the boldest: strong and readable on any background, with a cartoon look.',
        ],
        figures: [{ art: 'hero-outline-black', caption: 'Black outline' }],
      },
      {
        title: 'Coloured outlines',
        text: [
          'A **coloured outline** uses the darkest colour of each part’s ramp instead of black: dark brown round the hair, dark blue round the clothes. It looks softer and more detailed, and still reads well.',
        ],
        figures: [
          { art: 'hero-outline-black', caption: 'Black' },
          { art: 'hero-outline-color', caption: 'Coloured' },
        ],
      },
      {
        title: 'Selective outlines',
        text: [
          'A **selective outline** (“sel-out”) goes one step further: the outline is lighter on the lit side and darker on the shadow side, as if the light reached the edge too.',
          'Inside the sprite, use darker colours of the ramp rather than outline colour to separate parts, such as an arm in front of the body.',
        ],
        figures: [
          { art: 'hero-outline-color', caption: 'Coloured' },
          { art: 'hero-outline-selout', caption: 'Selective' },
        ],
      },
      {
        title: 'Outline a layer in one go',
        text: [
          '**Pixel › Outline** draws a clean 1-pixel outline round everything on a layer, in the foreground colour. Leave **Include corners** off, or the diagonals come out doubled.',
          'To keep the outline on its own layer, duplicate the layer, outline the copy and move it underneath. Then recolour parts of it by hand.',
        ],
        figures: [
          { art: 'hero-no-outline', caption: 'Before' },
          { art: 'hero-filter-outline', caption: 'Pixel › Outline' },
        ],
        try: [
          { label: 'Open it without an outline', open: 'hero-no-outline' },
          { label: 'Outline…', command: 'filter.outline' },
        ],
      },
      {
        title: 'Recolour an outline',
        text: [
          'Pixel › Outline can colour an outline for you from the ramps in Swatches. **Colored** uses the darkest colour of the ramp next to each outline pixel. **Selective** goes a step lighter where the light falls, from the side set in **Light from**. Tick **Recolor existing outline** to recolour the outline a sprite already has instead of drawing a new one.',
          'Look the result over: a ramp’s darkest colour is not always the best outline. Here the skin’s ramp ends in a dark magenta, where the outlines coloured by hand earlier in this lesson use a warm brown round the face. The orange hilt’s ramp ends in a bright red, which leaves a red blot under the hand.',
        ],
        figures: [
          { art: 'hero-outline-black', caption: 'Drawn in black' },
          { art: 'hero-outline-auto-color', caption: 'Recolored: Colored' },
          { art: 'hero-outline-auto-selout', caption: 'Recolored: Selective' },
        ],
        try: [
          { label: 'Open it with a black outline', open: 'hero-outline-black' },
          { label: 'Outline…', command: 'filter.outline' },
        ],
      },
    ],
  },
  {
    id: 'aa',
    group: 'Light and form',
    title: 'Anti-aliasing and dithering',
    blurb: 'Soften steps by hand and fake extra colours with patterns.',
    steps: [
      {
        title: 'Anti-aliasing by hand',
        text: [
          'Anti-aliasing puts in-between colours at the steps of a line or curve, so it looks smoother from a distance. In pixel art you place them by hand, only where a step looks harsh: a few per step, more on longer steps, fading from the outline colour into the fill.',
        ],
        figures: [
          { art: 'aa-curve-none', caption: 'Without' },
          { art: 'aa-curve-manual', caption: 'With hand anti-aliasing' },
        ],
      },
      {
        title: 'Keep the outer edge crisp',
        text: [
          'Don’t anti-alias the outside edge of a sprite. The in-between colours are blended with one background colour, so on any other background they show as a fuzzy halo. Keep anti-aliasing inside the sprite, between its own colours.',
          'Use it sparingly: too much makes pixel art look blurry, and small sprites often look best with none.',
        ],
        figures: [{ art: 'aa-curve-manual', caption: 'In-between colours sit inside the shape' }],
      },
      {
        title: 'Dithering',
        text: [
          '**Dithering** mixes two colours in a pattern, often a checkerboard, so they read as a colour in between. It softens the edges between bands and fakes in-between colours without adding any, which suits skies, big backgrounds and retro looks.',
          'In small sprites it usually just looks noisy. The Pencil’s **Dither** inks in the options bar paint the patterns for you.',
        ],
        figures: [
          { art: 'sky-banded', caption: 'Bands' },
          { art: 'sky-dithered', caption: 'Dithered' },
        ],
      },
    ],
  },
  {
    id: 'autoshade',
    group: 'Light and form',
    title: 'Shading helpers',
    blurb: 'Let the app shade and smooth a first pass, then finish it by hand.',
    steps: [
      {
        title: 'Ramps first',
        text: [
          'The helpers in this lesson work along **ramps**: the rows of the Swatches panel, each running from dark to light. Swatches finds the ramps in a palette for you. If a colour lands in the wrong row, drag it to the right one.',
          'With ramps in place, the Pencil’s **Shade lighter** and **Shade darker** inks, set to **Shade: Ramps**, move each colour you draw over exactly one step along its ramp. You can shade by hand without picking a single colour.',
        ],
        figures: [{ art: 'ramps', caption: 'Each row is one ramp' }],
      },
      {
        title: 'A first pass from the light',
        text: [
          'Start from flat colours, as in the Shading lesson. **Pixel › Shade from Light** then shades each colour along its ramp as if a light shone from the side you choose: lighter where the form faces the light, darker where it turns away, with a small highlight where the light hits hardest.',
          'It can only guess the form from the outline, so choose **Round**, **Chisel** or **Flat** to match what you drew. A ball comes out round, but plainer than one shaded by hand, which adds light reflected up from the ground and a shadow under the ball.',
        ],
        figures: [
          { art: 'shade-sphere-flat', caption: 'Flat colours' },
          { art: 'shade-sphere-auto', caption: 'Shade from Light' },
          { art: 'shade-sphere-good', caption: 'Shaded by hand' },
        ],
        try: [
          { label: 'Open the flat sphere', open: 'shade-sphere-flat' },
          { label: 'Shade from Light…', command: 'filter.shade-light' },
        ],
      },
      {
        title: 'On a character',
        text: [
          'On a character, each part is shaded as a form of its own, joined to the form of the whole body: the hair, the face, the scarf, the tunic and the boots, all lit from the top left. **Contact shadows** darken a part where another part stands beside it towards the light, as the hair shades the face.',
          'It does not know that the hair is in strands or which leg is nearer, and it leaves odd pixels. Here there is a lone highlight on the edge of the hair, a streak down the face and blotchy boots.',
        ],
        figures: [
          { art: 'hero-stage-3-flats', caption: 'Flat colours' },
          { art: 'hero-shade-auto', caption: 'Shade from Light' },
        ],
        try: [
          { label: 'Open the flat hero', open: 'hero-stage-3-flats' },
          { label: 'Shade from Light…', command: 'filter.shade-light' },
        ],
      },
      {
        title: 'Finish it by hand',
        text: [
          'Treat the result as a first pass and go over it with the Pencil and the Shade inks. Remove stray single pixels, straighten shadow edges that wobble, and keep each part to a few clear shapes of light and shadow.',
          'Here the lone highlight became a short shine across the crown, and the face lost its streak and got a clean shadow along the hair and under the chin. The hair got a shadow underneath, the arm and hand are lit along the top, and the far leg and boot went darker than the near ones, which pushes them back.',
        ],
        figures: [
          { art: 'hero-shade-auto', caption: 'First pass' },
          { art: 'hero-shade-fixed', mark: 'good', caption: 'Fixed by hand' },
        ],
      },
      {
        title: 'Smooth the jaggies',
        text: [
          '**Pixel › Smooth Jaggies** anti-aliases stepped edges the way the Anti-aliasing lesson does by hand. The pixel in the elbow of each step takes a colour between the two, and long steps get a lighter one beside it. Clean diagonals and one-pixel bumps stay as they are.',
          'It leaves the outer edge alone unless you ask, so the sprite stays crisp on any background. It only uses colours already in the art and its ramps, unless you tick **Allow new colors**. Then compare it with what you would do by hand: here the two differ only at the tips, which the filter leaves bright and the hand-made curve darkens so each one tapers to a point.',
        ],
        figures: [
          { art: 'aa-curve-none', caption: 'Without' },
          { art: 'aa-curve-auto', caption: 'Smooth Jaggies' },
          { art: 'aa-curve-manual', caption: 'By hand' },
        ],
        try: [
          { label: 'Open the curve', open: 'aa-curve-none' },
          { label: 'Smooth Jaggies…', command: 'filter.smooth-jaggies' },
        ],
      },
    ],
  },
  {
    id: 'clipping',
    group: 'Light and form',
    title: 'Shading with clipping masks and groups',
    blurb: 'Shade on layers clipped to the base, and move, hide and fade them as one group.',
    steps: [
      {
        title: 'One layer per job',
        text: [
          'Instead of shading on the layer with the colours, give each job a layer of its own: **Base** holds the flat colours and the outline, **Shadow** the shadows, **Highlight** the lit side and **Rim light** a thin, cool edge on the far side. You can change one without touching the others, and try another light in seconds.',
          'The light comes from the top left, as in the Shading lesson.',
        ],
        figures: [
          { art: 'clip-toadstool', only: ['Base'], caption: 'Base: flat colours' },
          { art: 'clip-toadstool', caption: 'All four layers' },
        ],
      },
      {
        title: 'Clip the shading to the base',
        text: [
          'Painted loosely on layers of their own, shadows and highlights spill past the outline. A **clipping mask** stops that: a clipped layer shows only where the layer under it has pixels, so the shading stays inside the base however you paint it.',
          'In the Layers panel, hold `Alt` and click the line between two layer rows to clip the upper one to the lower, or pick the layer and choose **Layer › Create Clipping Mask**. Clip Shadow, then Highlight, then Rim light: each one clips to the nearest unclipped layer below it, the Base.',
        ],
        figures: [
          { art: 'clip-toadstool-spill', mark: 'bad', caption: 'Not clipped' },
          { art: 'clip-toadstool', mark: 'good', caption: 'Clipped to the base' },
        ],
        try: [
          { label: 'Open it unclipped', open: 'clip-toadstool-spill' },
          { label: 'Create Clipping Mask', command: 'layer.clip' },
        ],
      },
      {
        title: 'Shadows on Multiply',
        text: [
          'Set the Shadow layer’s blend mode to **Multiply** and paint it in a light, cool colour such as lavender. Multiply darkens whatever is under it, so one colour shades the red cap, the pale spots and the stem at once, and the shadows lean towards purple: the same hue shift a ramp’s darker colours give.',
          'Paint a second, deeper colour where hardly any light reaches, such as under the cap. Multiply makes colours that aren’t in the palette: if the game needs the palette, merge the group when it is finished and use **Image › Mode › Indexed Color**.',
        ],
        figures: [
          { art: 'clip-toadstool', only: ['Shadow'], caption: 'What the Shadow layer holds' },
          { art: 'clip-toadstool', hide: ['Highlight', 'Rim light'], caption: 'Base and Shadow' },
        ],
      },
      {
        title: 'Highlights and a rim light',
        text: [
          'The Highlight layer stays on **Normal**: paint the lit side in the ramps’ lighter colours, with a small, bright highlight where the light hits hardest. Keep it off the outline.',
          'A **rim light** is a thin line of a cool colour just inside the outline on the shadow side, as if a second light shone from behind. It lifts the shape off a dark background. Keep it one pixel wide, or it eats the outline.',
        ],
        figures: [
          { art: 'clip-toadstool', hide: ['Rim light'], caption: 'No rim light' },
          { art: 'clip-toadstool', caption: 'With a rim light' },
        ],
      },
      {
        title: 'Group the layers',
        text: [
          'Pick the Base layer and press `Ctrl+G` (**Layer › Group Layers**) to put it in a new group, then drag the Shadow, Highlight and Rim light rows into the group, above the Base. **Layer › New Group** makes an empty group to drag layers into.',
          'The group moves, hides and fades as one: drag it with the Move tool, click its eye or lower its opacity, and every layer in it follows, clipping masks too. Fading the group fades the finished toadstool, where fading each layer on its own would let the layers show through one another.',
        ],
        figures: [{ art: 'clip-toadstool', caption: 'Four layers, one group' }],
        try: [
          { label: 'Group Layers', command: 'layer.group' },
          { label: 'New Group', command: 'layer.newGroup' },
        ],
      },
      {
        title: 'Pass Through or Normal',
        text: [
          'A group’s blend mode starts as **Pass Through**: the layers in it blend with everything below the group, as if there were no group. Here the cast shadow, on Multiply in the group, darkens the grass under the toadstool.',
          'Set the group to **Normal** and its layers are put together on their own first, then laid over what is below as one picture. The cast shadow has nothing under it to darken and shows as flat paint. Clipped layers look the same either way: use Normal when a group must not change the layers below it.',
        ],
        figures: [
          { art: 'clip-toadstool-pass', mark: 'good', caption: 'Pass Through' },
          { art: 'clip-toadstool-normal', mark: 'bad', caption: 'Normal' },
        ],
        try: [
          { label: 'Open it on the grass', open: 'clip-toadstool-pass' },
          { label: 'Group Layers', command: 'layer.group' },
        ],
      },
      {
        title: 'Merge the group when it is done',
        text: [
          'For animation or export the shading can go back into one layer: select the group and choose **Layer › Merge Group** (`Ctrl+E`). The group becomes one layer that looks just the same, with the blend modes and clipping masks applied.',
          'Save the layered version first if you might want to change the light later.',
        ],
        figures: [{ art: 'clip-toadstool', caption: 'One layer, the same picture' }],
        try: [{ label: 'Merge Group', command: 'layer.mergeDown' }],
      },
    ],
  },
  {
    id: 'character',
    group: 'Characters',
    title: 'A character, step by step',
    blurb: 'From a rough shape to a finished hero, in five passes.',
    steps: [
      {
        title: 'Block in the shape',
        text: [
          'Start with the silhouette in one flat colour: the big shapes of the head, body, arms and legs. A good silhouette reads on its own, so check it before adding any detail.',
          'Game characters are often “chibi”: a big head, here about two-thirds the height of the body, which leaves room for a readable face.',
        ],
        figures: [{ art: 'hero-stage-1-silhouette', caption: 'The silhouette' }],
        try: [{ label: 'New Character…', command: 'file.newCharacter' }],
      },
      {
        title: 'Or start from a base body',
        text: [
          'A plain mannequin with the proportions you want saves the first pass, and its idle and walk give every character you draw over it the same timing.',
          'Draw on a new layer above it, then hide or delete the base when the character stands on its own.',
        ],
        figures: [
          { art: 'base-body-idle', play: true, caption: 'Base body: idle' },
          { art: 'base-body-walk', play: true, caption: 'Base body: walk' },
        ],
        try: [{ label: 'Open the base body', starter: 'base-body' }],
      },
      {
        title: 'Clean lines',
        text: [
          'Draw the lines over the silhouette: the outer edge, then the lines between parts, such as the hair against the face and the arm against the body. Use the clean slopes from **Clean lines and curves**, and no doubled pixels.',
        ],
        figures: [
          { art: 'hero-stage-1-silhouette', caption: 'Before' },
          { art: 'hero-stage-2-lines', caption: 'Line art' },
        ],
      },
      {
        title: 'Flat colours',
        text: [
          'Fill each part with the base colour of its ramp: skin, hair, clothes, boots. Keep parts that touch clearly different in value, so they stay apart when the sprite is small.',
          'Add the details that make the character now, while they are easy to change: the eye, a belt, the sword’s guard. Every detail should be readable at actual size; if it isn’t, leave it out.',
        ],
        figures: [
          { art: 'hero-stage-2-lines', caption: 'Before' },
          { art: 'hero-stage-3-flats', caption: 'Flat colours' },
        ],
      },
      {
        title: 'Shade it',
        text: [
          'With the light at the top left, add each ramp’s shadow colour on the right and underneath of every part: under the hair, under the arms, the back leg.',
        ],
        figures: [
          { art: 'hero-stage-3-flats', caption: 'Before' },
          { art: 'hero-stage-4-shadows', caption: 'Shaded' },
        ],
      },
      {
        title: 'Highlights and polish',
        text: [
          'Last, add the highlights (a shine on the hair and the blade), deepen the darkest shadows, soften the outline where the light hits it, put a soft shadow on the ground and clean up any jaggies or stray pixels. Then look at it at actual size and in the Value Check once more.',
        ],
        figures: [
          { art: 'hero-stage-4-shadows', caption: 'Before' },
          { art: 'hero-stage-5-final', caption: 'Finished' },
          { art: 'hero-stage-5-final', scale: 1, caption: 'Actual size' },
        ],
        try: [{ label: 'Open the hero', open: 'hero-stage-5-final' }],
      },
    ],
  },
  {
    id: 'animation',
    group: 'Characters',
    title: 'Idle and walk cycles',
    blurb: 'How frames and timing make a sprite move.',
    steps: [
      {
        title: 'Frames and timing',
        text: [
          'An animation is a few pictures, **frames**, shown one after another. Each frame shows for a set time: about 100 to 200 milliseconds for most game sprites. Fewer, well-chosen frames often look better than many.',
          'In Maginetic each frame has its own time, set by double-clicking it in the timeline, and **tags** name the animations (idle, walk, attack).',
        ],
        figures: [
          { art: 'hero-idle', play: true, caption: 'Idle, playing' },
          { art: 'hero-idle', strip: true, caption: 'Its frames' },
        ],
      },
      {
        title: 'Idle: alive while standing',
        text: [
          'Even standing still, a character should breathe. The body moves down a pixel and back, and the hair or scarf follows a frame later, which makes it look loose and alive.',
          'Move as little as possible. One pixel is a lot at this size.',
        ],
        figures: [{ art: 'hero-idle', play: true, caption: 'A four-frame idle' }],
      },
      {
        title: 'Squash and stretch',
        text: [
          'Soft things change shape as they move. This slime **squashes** wide and low as its weight settles, then **stretches** tall and thin as it springs back up. Keep the amount of slime about the same: wider means lower, taller means narrower.',
          'The eyes and the shine ride along with the body. Timing helps too: the slime rests longest (180 ms) and springs up fastest (120 ms).',
        ],
        figures: [
          { art: 'slime-idle', play: true, caption: 'A bouncing slime' },
          { art: 'slime-idle', strip: true, caption: 'Rest, squash, stretch, settle' },
        ],
        try: [{ label: 'Open the slime', open: 'slime-idle' }],
      },
      {
        title: 'Walk: the key poses',
        text: [
          'A step has four key poses: **contact** (the front foot touches down), **down** (the weight lands, the body is lowest), **passing** (one leg passes the other) and **up** (pushing off, the body is highest). Do them for one step, then again with the legs swapped.',
        ],
        figures: [{ art: 'hero-walk', strip: true, caption: 'Eight frames: two steps' }],
      },
      {
        title: 'Play it',
        text: [
          'Play the walk and watch the head bob: lowest on the down frames, highest on the up frames. Arms swing against the legs.',
          '**Onion skin** (`F3`) shows the frames before and after, tinted, behind the one you are drawing, so you can space the poses evenly.',
        ],
        figures: [{ art: 'hero-walk', play: true, caption: 'The walk cycle' }],
        try: [
          { label: 'Open the walk', open: 'hero-walk' },
          { label: 'Onion Skin', command: 'anim.onion' },
        ],
      },
    ],
  },
  {
    id: 'attack',
    group: 'Characters',
    title: 'Attacks and hitboxes',
    blurb: 'Anticipation, smears, recovery, and boxes the game can check.',
    steps: [
      {
        title: 'Anticipation',
        text: [
          'Before a big move, the character winds up the other way: the sword goes back, the body leans. This **anticipation** tells the player what is coming and makes the strike feel powerful.',
        ],
        figures: [{ art: 'hero-attack', strip: [0, 1], caption: 'Wind-up' }],
      },
      {
        title: 'The strike and the smear',
        text: [
          'The strike itself is fast, often a single frame. A **smear**, an arc of colour along the swing, stands in for the motion between frames, so the eye sees a slash instead of a jump.',
        ],
        figures: [{ art: 'hero-attack', strip: [2, 3], caption: 'The strike, with a smear' }],
      },
      {
        title: 'Recovery',
        text: [
          'Then the character settles back to standing. A longer recovery makes a weapon feel heavy; a short one makes it feel quick.',
        ],
        figures: [
          { art: 'hero-attack', strip: [4, 5], caption: 'Recovery' },
          { art: 'hero-attack', play: true, caption: 'The whole attack' },
        ],
      },
      {
        title: 'Hitboxes and hurtboxes',
        text: [
          'A game checks boxes, not pixels. A **hitbox** marks what the attack can hit, and only appears on the strike frames. A **hurtbox** marks where the hero can be hit.',
          'In Maginetic these are **slices** (**Pixel › Slices**). They are saved with the sprite and written into the sprite sheet’s data for the game to read.',
        ],
        figures: [{ art: 'hero-attack', play: true, slices: true, caption: 'Hitbox on the strike, hurtbox on the body' }],
        try: [
          { label: 'Open the attack', open: 'hero-attack' },
          { label: 'Slices…', command: 'slice.manage' },
        ],
      },
      {
        title: 'Play it once',
        text: [
          'An attack plays once, then the game goes back to idle. In **Tag Properties**, set **Repeat** to Once: the preview, the sprite sheet’s data and Godot all follow it.',
        ],
        figures: [{ art: 'hero-attack', play: true, caption: 'The attack tag repeats once' }],
        try: [{ label: 'Tag Properties…', command: 'anim.tagProps' }],
      },
    ],
  },
  {
    id: 'items',
    group: 'The world',
    title: 'Items and icons',
    blurb: 'Pickups and icons that read at a glance, and a spinning coin.',
    steps: [
      {
        title: 'Read at a glance',
        text: [
          'Items are tiny and seen in a hurry, so make each one unmistakable: a bold silhouette, a dark outline, a clear light source and one bright highlight.',
          'Give each kind of item its own main colour, so players learn them by colour alone: red for health, blue for magic, green for gems and gold for coins.',
        ],
        figures: [
          { art: 'item-sword', caption: 'Sword' },
          { art: 'item-potion', caption: 'Potion' },
          { art: 'item-gem', caption: 'Gem' },
          { art: 'item-heart', caption: 'Heart' },
        ],
      },
      {
        title: 'A spinning coin',
        text: [
          'A spin is a few frames of the coin getting narrower, edge-on and wider again. Keep the highlight in the same place on each frame that shows the face, so the coin seems to turn under a still light.',
        ],
        figures: [
          { art: 'item-coin', play: true, caption: 'Spinning' },
          { art: 'item-coin', strip: true, caption: 'Its frames' },
        ],
        try: [{ label: 'Open the coin', open: 'item-coin' }],
      },
    ],
  },
  {
    id: 'tiles',
    group: 'The world',
    title: 'Tiles that repeat',
    blurb: 'Seamless tiles, fixing seams and breaking up the grid.',
    steps: [
      {
        title: 'Seamless tiles',
        text: [
          'Levels are built from **tiles**: small squares, often 16 × 16, that join up with copies of themselves on every side. A handful of good tiles can make a whole world.',
        ],
        figures: [
          { art: 'tile-grass', caption: 'One tile' },
          { art: 'tile-grass', tile: 3, caption: 'Repeated' },
        ],
      },
      {
        title: 'Fix the seams',
        text: [
          'Where the edges don’t match, a grid of lines shows up. **Pixel › Offset by Half** moves the edges to the middle of the tile, where you can paint the seams out; offset again to put it back.',
          '**Tile Preview** (`Ctrl+Shift+T`) repeats the tile round itself while you draw.',
        ],
        figures: [{ art: 'tile-stone', tile: 3, caption: 'No seams show' }],
        try: [
          { label: 'Open a tile', open: 'tile-stone' },
          { label: 'Tile Preview', command: 'view.tilePreview' },
          { label: 'Offset by Half', command: 'filter.offset-half' },
        ],
      },
      {
        title: 'Break the pattern',
        text: [
          'One tile repeated too often makes the grid obvious. Draw a few variants of the same tile, with flowers, stones or cracks, and mix them in now and then.',
          'Keep single bright details out of the main tile: repeated, they make a pattern the eye picks up straight away.',
        ],
        figures: [
          { art: 'tile-grass', caption: 'Grass' },
          { art: 'tile-grass-flowers', caption: 'A variant' },
          { art: 'tile-dirt', caption: 'Another tile' },
        ],
      },
      {
        title: 'Tiles that move',
        text: [
          'Water, lava and torches are **animated tiles**: a few frames that loop. Every frame must still join up with its neighbours, and the last frame must lead back into the first, so the loop never jumps.',
          'Keep the motion small and out of step: ripples that swell and fade at different times look like water, while ones that all move together look like a pattern.',
        ],
        figures: [
          { art: 'tile-water', play: true, caption: 'One tile' },
          { art: 'tile-water', play: true, tile: 3, caption: 'Repeated' },
        ],
        try: [{ label: 'Open the water', open: 'tile-water' }],
      },
    ],
  },
  {
    id: 'autotiles',
    group: 'The world',
    title: 'Autotiles',
    blurb: 'Draw six pieces, get every tile of a terrain and paint it with the Terrain Brush.',
    steps: [
      {
        title: 'Tiles that join by themselves',
        text: [
          'A patch of grass on dirt needs a different tile for every edge, corner and inside corner: 47 of them to cover every way its neighbours can fall. **Autotiles** make them from six pieces you draw, and the **Terrain Brush** picks the right tile as you paint.',
        ],
        figures: [{ art: 'autotile-map', caption: 'Painted with one brush' }],
      },
      {
        title: 'Draw the pieces',
        text: [
          'Draw the pieces in a block two tiles wide and three high: 32 × 48 px for 16 × 16 tiles. The **bottom four** tiles are a 2 × 2 patch of grass with its whole border round it. **Top right** is the inner corners: grass filling the tile, with a notch cut into each corner where the border turns inwards. **Top left** is the ground outside, which only the 16-tile set uses; leave it clear to lay the terrain over another layer.',
          'Each tile is put together from quarters of these, so draw the middle of the patch to repeat, keep the border the same all the way along, and cut the notches as deep as the border.',
        ],
        figures: [{ art: 'autotile-pieces', caption: 'The six pieces' }],
        try: [{ label: 'Open the pieces', open: 'autotile-pieces' }],
      },
      {
        title: 'Make the terrain',
        text: [
          'Select the layer the pieces are on and choose **Layer › New Terrain from Pieces…**. Pick **47 tiles**, check the tile size, and the preview shows every tile before you create them.',
          'The tiles go on a new tilemap layer in Manual tile mode, so touching up a tile changes it everywhere it is used.',
        ],
        figures: [{ art: 'autotile-blob', caption: '47 tiles from six pieces' }],
        try: [
          { label: 'Open the pieces', open: 'autotile-pieces' },
          { label: 'New Terrain from Pieces…', command: 'layer.newTerrain' },
        ],
      },
      {
        title: '47 tiles or 16',
        text: [
          'The **47-tile** set matches tiles on their sides and corners, so paths one tile wide and inner corners come out right. The **16-tile** set matches on corners only: fewer tiles, made with the Outside piece too, but a strip of terrain must be at least two tiles wide.',
        ],
        figures: [
          { art: 'autotile-blob', caption: '47 tiles' },
          { art: 'autotile-corner', caption: '16 tiles' },
        ],
      },
      {
        title: 'Paint with the Terrain Brush',
        text: [
          'New Terrain from Pieces picks the **Terrain Brush** for you. Paint on the tilemap layer and it lays the terrain a cell at a time, changing the tiles round each one so the borders join. Hold `Alt` to erase, and `Shift`-click to paint a straight line from the last cell.',
          'Keep the ground on a layer below, here dirt, so the terrain layer holds only the grass.',
        ],
        figures: [{ art: 'autotile-map', caption: 'Grass on its own layer over the dirt' }],
      },
      {
        title: 'Into Godot and Tiled',
        text: [
          '**Pixel › Export Godot TileSet…** writes a Godot 4 TileSet with the terrain set up: Match Corners and Sides for the 47-tile set, Match Corners for the 16-tile one, ready to paint with in Godot’s TileMap editor.',
          '**Pixel › Export for Tiled…** writes the map, its tileset and the terrain as a Wang set, so Tiled’s Terrain Brush paints with it too.',
        ],
        try: [
          { label: 'Export Godot TileSet…', command: 'pixel.exportGodotTiles' },
          { label: 'Export for Tiled…', command: 'pixel.exportTiled' },
        ],
      },
    ],
  },
  {
    id: 'backgrounds',
    group: 'The world',
    title: 'Backgrounds and parallax',
    blurb: 'Depth with layers that fade into the distance.',
    steps: [
      {
        title: 'Layers of depth',
        text: [
          'A side-scrolling background is a few layers that scroll at different speeds: **parallax**. The far layers move slowest, so the scene seems deep.',
          'Air between you and far things makes them paler, bluer, lower in contrast and less detailed. Near things have more contrast and sharper detail, and the nearest layer the strongest colour.',
        ],
        figures: [
          { art: 'scene-forest', only: ['Sky', 'Far hills'], caption: 'The far layers' },
          { art: 'scene-forest', caption: 'All the layers' },
        ],
      },
      {
        title: 'Skies',
        text: [
          'A sky is a big, quiet gradient. Dithering between the bands keeps it smooth with few colours, and keeps the eye on the game in front of it.',
        ],
        figures: [{ art: 'sky-dithered', caption: 'A dithered sky' }],
        try: [{ label: 'Open the forest', open: 'scene-forest' }],
      },
    ],
  },
  {
    id: 'brushes',
    group: 'The world',
    title: 'Brushes for ground cover',
    blurb: 'Grass, flowers, stones and stars, a stroke at a time.',
    steps: [
      {
        title: 'A brush is a picture',
        text: [
          'Draw a tuft of grass, select it and choose **Edit › Define Brush from Selection** (`Ctrl+Alt+B`). The Pencil, Brush, Spray and Eraser then paint with it, and `Shift+X` flips it.',
          'A brush paints in its own colours. With **Color** in the options bar, a set of brushes can paint in the foreground colour instead (**Tint**), or move their shades onto the foreground colour’s ramp (**Ramp**), so one tuft makes spring or autumn grass.',
        ],
        figures: [{ art: 'brush-tuft', caption: 'Its own colours, Tint and Ramp' }],
        try: [{ label: 'Open the tufts', open: 'brush-tuft' }],
      },
      {
        title: 'Sets that pick at random',
        text: [
          'One brush stamped again and again reads as a pattern, and nothing in nature repeats like that. A **brush set** holds several brushes and can pick one at random for each stamp, flipping some and scattering them a little, so one stroke lays a strip of ground cover that looks grown.',
          'The **Brushes** panel (**Window › Brushes**) has starter sets of grass, leaves, flowers, pebbles, sparkles, bricks and stone, and dither textures. A set’s **Set Options…**, in the panel’s menu, say how it picks, colours, spaces and scatters its stamps.',
        ],
        figures: [
          { art: 'brush-ground-one', mark: 'bad', caption: 'One tuft, again and again' },
          { art: 'brush-ground-set', mark: 'good', caption: 'The Grass set: picked at random, flipped, scattered' },
        ],
      },
      {
        title: 'A stroke for each layer',
        text: [
          'Build a patch of ground a stroke at a time, each on a layer of its own: grass, then flowers, then a few stones in front. Keep the tall and bright things few, so they stand out and the patch stays calm enough to play in front of.',
        ],
        figures: [{ art: 'brush-meadow', caption: 'Grass, flowers and stones, a stroke each' }],
        try: [{ label: 'Open the meadow', open: 'brush-meadow' }],
      },
      {
        title: 'Specks and stars with the Spray',
        text: [
          'The **Spray** (`Shift+B` from the Pencil) sprinkles dots over a circle for as long as you hold the button down: stars, snow, dust and gravel. Given a brush it sprays that instead, so a quick click with the Sparkles set adds a few bright stars among the dots.',
        ],
        figures: [{ art: 'brush-stars', caption: 'Dots from the Spray, then a few sparkles' }],
        try: [{ label: 'Open the night sky', open: 'brush-stars' }],
      },
      {
        title: 'Bring your own',
        text: [
          '**Edit › Import Brushes…** makes brushes of pictures: whole, each separate shape, or the cells of a grid. Pictures named with a `~` in front, such as “~grass1.png” and “~grass2.png”, make a set that picks at random, and **Import Brush Folder…** makes a set of each folder. **Export Brush Set…** saves a set as one .zip to share, and **Import Brushes…** opens it again.',
        ],
        try: [{ label: 'Import Brushes…', command: 'edit.importBrushes' }],
      },
    ],
  },
  {
    id: 'export',
    group: 'Into your game',
    title: 'Getting art into a game',
    blurb: 'Sprite sheets, their data files and game engines.',
    steps: [
      {
        title: 'Sprite sheets',
        text: [
          'Games load animations from a **sprite sheet**: every frame in one image, and a data file saying where each frame is, how long it shows and which tag it belongs to.',
          '**Animation › Export Sprite Sheet** lays the frames out in a row, a grid, a row per tag, or **packed** tight with empty space trimmed and repeated frames stored once.',
        ],
        figures: [{ art: 'hero-walk', strip: true, caption: 'A walk as a row of frames' }],
        try: [
          { label: 'Open the walk', open: 'hero-walk' },
          { label: 'Export Sprite Sheet…', command: 'anim.exportSheet' },
        ],
      },
      {
        title: 'Into the engine',
        text: [
          '**Godot**: export the sheet with a SpriteFrames file (.tres) for AnimatedSprite2D. **Phaser**, **LÖVE**, **GameMaker** and others read the JSON data file. **Unity** reads .aseprite files directly with its Aseprite Importer.',
          'Tile levels go to **Tiled** with Pixel › Export for Tiled, and pixel fonts with Export Bitmap Font.',
        ],
      },
      {
        title: 'Hitboxes and pivots go too',
        text: [
          'Slices travel with the sprite: they are in the sheet’s JSON (meta.slices), keyed to the frames in the file, and in .aseprite files. A pivot at the feet lets the game line a character up with the ground.',
        ],
        figures: [{ art: 'hero-attack', frame: 2, slices: true, caption: 'Slices are exported with the frames' }],
      },
    ],
  },
];

/** Every picture a lesson uses. */
export function lessonArt(): Set<string> {
  const out = new Set<string>();
  for (const l of LESSONS) for (const s of l.steps) {
    for (const f of s.figures ?? []) out.add(f.art);
    for (const t of s.try ?? []) if (t.open) out.add(t.open);
  }
  return out;
}
