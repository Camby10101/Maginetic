<p align="center"><img src="build/icon.png" width="96" height="96" alt="" style="image-rendering: pixelated"></p>

# Maginetic

A photo editor for Windows with a neat pixel-styled interface. It covers the Photoshop basics (layers, masks, adjustments, retouching, text and transform) and adds a full toolkit for making game art: characters, tiles, backgrounds, fonts and effects, animated on a timeline and exported straight into Godot, Tiled, Phaser, Unity, LÖVE and other engines.

## Features

**Editing**
- Layers with opacity, 17 blend modes, locks and drag-to-reorder.
- Layer masks: paint, invert, disable, apply, or make one from a selection.
- **Layer groups** (**Layer → New Group**, or `Ctrl+G` to put a layer in one): folders in the Layers panel and the timeline that hide, fade, blend, mask, move and transform together. Drag layers into and out of them; `Ctrl+Shift+G` ungroups. As in Photoshop a group is **Pass Through** at first, so the layers inside blend with everything under it as if there were no group; any other blend mode, Normal included, puts the group together on its own first. **Merge Group** (`Ctrl+E` on a group) makes it one layer that looks the same.
- **Clipping masks**: `Alt`+click the line between two layers (or **Layer → Create Clipping Mask**) and the upper one shows only where the layer under it has pixels: shading that stays inside a sprite, or an adjustment layer that changes just that layer. Groups and clipping masks are kept in `.mgn` and PSD files; Aseprite files keep the groups, with clipping applied to the pixels.
- **Layer effects** (**Layer → Layer Effects…**, the **fx** button under the Layers panel, or a layer's right-click menu): a hard pixel **Outline** (outside, inside or centred, 1–4 px, square or round corners), a **Drop Shadow** moved by whole pixels with an optional spread, a soft **Glow** and a **Color Overlay** (Normal, Multiply, Screen or Overlay), shown live while you set them. They're made from the layer's pixels every time it draws, so they follow as you paint, on pixel and type layers and on groups, and keep to the layer's opacity, blend mode and mask. An **fx** badge marks layers that have them (click it to change them). Exports include them; Merge Down, Merge Group and Flatten Image draw them into the pixels. In Indexed Color and Grayscale documents they keep to the palette. They're kept in `.mgn` files and saved to PSD as Photoshop layer styles (Stroke, Drop Shadow, Outer Glow, Color Overlay); Aseprite files get them drawn into the pixels.
- **Alt+click** a layer's eye to see that layer alone, adjustment layers included, and Alt+click it again to bring the others back as they were, as in Photoshop.
- Non-destructive adjustment layers: Brightness/Contrast, Levels, Curves, Exposure, Vibrance, Hue/Saturation, Color Balance, Black & White, Photo Filter, Channel Mixer, Invert, Posterize, Threshold and Gradient Map. Each can also be applied directly from the Image menu.
- Live histogram, Auto Tone and Auto Contrast.
- Text layers that stay editable until you rasterize them.
- Text can have a crisp outline (1–4 px) and a drop shadow, each in its own colour, from the Type tool's options bar. Both stay editable with the text, and suit pixel fonts with **Smooth** off.
- Free Transform (scale, rotate, flip) and Crop.
- **Skew**, **Distort** and **Perspective** in Free Transform: `Ctrl`+drag a side handle to skew or a corner to distort, or `Ctrl+Alt+Shift`+drag a corner for perspective, as in Photoshop, or choose them from **Edit → Transform**. The options bar has **Skew H** and **Skew V** fields. With **Pixel art (clean)** a skew shifts whole rows or columns of pixels in even steps, so lines stay crisp; distort and perspective copy the nearest pixels unless you choose **Smooth**. A layer group scales, turns and skews as one; Distort and Perspective work on one layer at a time.
- **Rulers** (**View → Rulers**, `Ctrl+R`) in pixels along the canvas, with a mark that follows the pointer. Drag a **guide** out of a ruler (`Alt` turns it, `Shift` puts it on a ruler tick), move it with the Move tool, or with `Ctrl` held in other tools, and drag it back onto a ruler to remove it. **New Guide…**, **Show Guides** (`Ctrl+;`), **Lock Guides** (`Ctrl+Alt+;`) and **Clear Guides** are in the View menu. Guides belong to the document rather than a frame, and are saved in `.mgn` and PSD files.
- **Pixel Aspect Ratio** (**Image → Pixel Aspect Ratio**): **Double-wide** (2:1) or **Double-high** (1:2) pixels, as in Aseprite, for art made for screens whose pixels weren't square. The canvas, rulers, guides, grids, the Navigator, Animation Preview and Light Preview show each pixel stretched, while the image, the status bar's coordinates and exports keep the document's own pixels; tick **Apply pixel ratio** in **Export As**, **Export Animation** or **Export Sprite Sheet** to stretch them there too. It is one undo step, and is saved in `.mgn` and Aseprite files.
- **Snap** (`Ctrl+Shift+;`): moving a layer or a selection, marquees, shapes, the crop box and Free Transform's handles snap to guides, the canvas edges and centre, and slices, and to the pixel or tile grid if you tick **Grid** in **View → Snap To**.
- Selections: rectangle, ellipse, lasso, polygon lasso and magic wand. Add, subtract, feather, expand, contract, border, smooth and invert.
- Filters: blur, sharpen, noise, pixelate, stylize, distort and render effects (including Vignette), with live previews.

**Tools**
Move, Marquee, Lasso, Magic Wand, Crop, Eyedropper, Spot Healing, Healing Brush, Brush, Pencil, Spray, Clone Stamp, Tile Stamp, Terrain Brush, Eraser, Gradient, Paint Bucket, Blur, Sharpen, Smudge, Dodge, Burn, Sponge, Text, Shapes (rectangle, rounded rectangle, ellipse, line, polygon, curve and contour), Hand and Zoom.

**Pixel art**
- Pencil with a pixel-perfect mode that removes doubled corners.
- Hold **Shift** to draw a straight line on from the last point. Lines are laid in even steps, and the cursor shows their ratio (1:1, 2:1, 3:1 …). Add **Ctrl** to snap to the nearest clean ratio. Line shapes are laid the same way.
- Pencil inks: ordered dither at 12.5, 25, 50 or 75% (or between the foreground and background colours), and Shade lighter / darker, which lighten or darken the pixels you draw over, one step per stroke. **Shade: Ramps** moves each colour exactly one place along its ramp and leaves the ends alone, **Swatches** moves it to the next colour of your swatches, and **Free** makes a new colour, by a hue turn and a value step you set. The Paint Bucket can fill with the same dither patterns, or with the custom brush repeated across the canvas.
- **Pixel tips** for the Pencil and Spray: square, round, plus, diamond, hollow, or a line at any angle. **Texture** shades pixels a step lighter or darker at random, and pen **Pressure** thins strokes out in a dither pattern.
- The **Spray** tool (`Shift+B` from the Pencil) sprays dots, tips or custom brushes at the rate you set.
- **Custom brushes**: select some pixels and choose **Edit → Define Brush from Selection** (`Ctrl+Alt+B`). The Brush, Pencil, Spray and Eraser then paint with it, and the Pencil's inks work with it. `Shift+X` and `Shift+Y` flip it and `Shift+Q` turns it a quarter turn.
- **Brush library**: the **Brushes** panel (**Window → Brushes**) keeps brushes in sets; click one to paint with it. Each set has its own way of picking a brush for each stamp (the one you clicked, at random, in order or back and forth), colour (the brushes' own, tinted with the foreground colour, or **Ramp**: their shades moved onto the foreground colour's ramp, so a grass brush paints in your palette's greens), spacing, scatter and alignment (with the canvas, so bricks and tiles join seamlessly). Starter sets of grass, leaves, flowers, pebbles, sparkles, bricks and stone, and dither textures are included. Library changes are kept, not undone.
- **Import Brushes…** makes brushes of pictures (whole, each separate shape, or grid cells); pictures named with a `~` in front, or in a folder of their own (**Import Brush Folder…**), make a random set. **Export Brush Set…** saves a set as one `.zip` to share. **Define Brushes from Grid…** and **Define Brushes from Tiles** make brushes of the canvas or of a tilemap layer's tiles.
- **Animated brushes** (**Edit → Define Brush from Frames**): their frames take turns along a stroke, or, set to **Across frames**, a click puts the first frame on this animation frame, the second on the next and so on, in one undo step.
- Pixel-clean shapes: **Radius** rounds the Rectangle's corners, **Polygon** joins the corners you click, **Curve** bends a line with two more drags and **Contour** fills a freehand loop. With anti-aliasing off they are pixel-crisp, and 1 px lines have no doubled corners.
- The Pencil has a **Smooth** option, like the Brush, that steadies wobbly strokes.
- Pixel grid and tile grid overlays. The tile grid can also be drawn as isometric diamonds the size of your tiles (**Pixel → Isometric Tile Grid**).
- **Value Check** shows the art in greys, **Silhouette Check** as one flat shape and **Flip View** mirrored, to check contrast, readable poses and lopsided drawing. They change only the view, never the pixels.
- Mirror, four-way, diagonal and eight-way symmetry painting, with guides on the canvas. Shapes are mirrored too.
- 22 palette presets, from PICO-8, NES, Game Boy, Commodore 64 and ZX Spectrum to DawnBringer, Endesga, AAP-64, Resurrect 64 and small mood palettes such as SLSO8 and Nyx8. Import and export GIMP `.gpl` and hex palettes.
- **Get Palette from Lospec** loads any palette from lospec.com by its name or address.
- **Color Ramp** builds a shading ramp from one colour, with hue shifting (shadows lean cool, highlights warm), or blends two colours. **Save as ramp** keeps the new colours together as a ramp.
- **Colour ramps**: the Swatches panel shows a palette's ramps as rows, dark to light, found in its colours automatically. Drag a swatch to another row, or to a new one, to arrange them, drag a row by its handle to move it, and right-click to rename or ungroup a ramp; **Find Ramps Again** goes back to the ones found. The shading inks, the Outline filter, ramp gradients and Color Cycle all follow them.
- **Gradient** along a ramp: **Foreground's ramp** or **Foreground → Background on the ramp** paints with the ramp's own colours only, with an ordered dither (2×2, 4×4 or 8×8) where they meet, as wide as you like.
- **Color Cycle** (**Pixel → Color Cycle…**) bakes a ramp's colours turning round into frames, like the waterfalls and lava of old games: forward, backward or ping-pong, so many places a frame, one seamless loop long by default. It keeps to the selection, asks before replacing frames, and is one undo step.
- **Palette Swap** recolours a sprite: pick a new colour for each one it uses, shift them all, or snap them to your swatches, with a live preview. Handy for enemy variants and team colours.
- **Colour wheels**: the menu beside the hex code of the Color panel (or **Pixel → Color Picker**) swaps the HSV square for an **RGB** or **RYB** (painter's) wheel with a brightness strip. **Harmony** draws complementary, monochromatic, analogous, split complementary, triadic, tetradic or square colours as linked dots: click one for the foreground colour, Alt-click or right-click for the background, and **Add Harmony to Swatches** puts them in My Swatches in one undo step. **Discrete Wheel** keeps to 12 hues and 6 rings. The **Normal Map Wheel** paints normal maps by hand: the middle is flat (128, 128, 255), the rim lies edge-on and the directions match **Normal Map for 2D Lights**, with **Green Down** for DirectX and Unreal.
- **Live Palette** (the button at the top of the Swatches panel): change a swatch's colour and every pixel of that colour changes with it, on every layer, frame and tile, as one undo step, previewed while you pick. Masks and reference layers are left alone.
- **Color modes** (**Image → Mode**), as in Aseprite. **Indexed Color** keeps the picture to the document's own palette of up to 256 colours: converting merges duplicate colours and maps the others to the nearest swatch, with ordered or Floyd–Steinberg dithering if you like, or adds them to the palette. From then on painting, filters and everything else that adds colours keep to it, the status bar shows the palette index under the pointer, and editing, reordering or deleting swatches keeps the picture in step. **Grayscale** turns every colour into its grey. `.mgn` files keep the mode, PNG-8, GIF and indexed sprite sheets are written with the palette in order, and Aseprite files open and save in their indexed and grayscale colour depths. The Swatches menu also selects the used or unused colours and removes the unused ones.
- Reduce Colors with ordered or Floyd–Steinberg dithering, Outline, Hard Shadow and Clean Edges filters.
- **Outline** can be **coloured**, in the darkest colour of the ramp next to each pixel, or **selective** (sel-out), a step lighter where the light falls, from the side you choose. **Recolor existing outline** recolours the outline a sprite already has, and the lines joined to it, instead of drawing a new one.
- **Shade from Light** (**Pixel → Shade from Light…**) gives art in flat colours a first pass of light and shadow from the side you choose. Each colour steps along its ramp (a row of the Swatches panel) and each part is shaded as a round, chiselled or flat form joined to the whole silhouette, while the outline and small details stay as they are. A highlight, contact shadows, rim light, sel-out and dithering are options; it can take the forms from all visible layers and put its shading on a layer of its own. It is a start to refine by hand, not finished shading.
- **Smooth Jaggies** (**Pixel → Smooth Jaggies…**) anti-aliases stepped edges as you would by hand: the pixel in the elbow of each step takes a colour between the two, and long steps get a lighter one beside it, while clean diagonals and one-pixel bumps stay as they are. Like Shade from Light, it keeps to the art's own colours and its ramps unless you tick **Allow new colors**.
- **Rotate Pixel Art** (RotSprite) turns sprites to any angle without breaking up their lines.
- **Free Transform** has a **Pixel art (clean)** resample for resizing a sprite or a selection to any size. Growing, outlines and one-pixel lines keep their width while flat areas take up the difference. Shrinking, thin lines, outlines and small details such as eyes and highlights are kept rather than dropped. Turning works the RotSprite way, and art that mirrors stays symmetrical. It uses only the art's own colours, and the preview shows the result as it will be. **Image › Image Size** offers it too, resizing every layer, mask and frame of a sprite or animation the same way so they stay in line. Art over 512 × 512 pixels is resampled as Nearest.
- **Scale2x** and **Scale3x** enlarge sprites with smoothed diagonals. Hard-pixel scaling (×2, ×3, ×4, ½) and scaled export are there too.
- **Normal Map for 2D Lights** works out a normal map from a sprite's edges or brightness.
- **Restore Pixel Size** finds the pixel grid of enlarged pixel art, such as a screenshot or a scaled-up reference, and shrinks it back to one pixel per art pixel, with a before and after preview. Each pixel takes the middle colour of its block, and **Merge near colours** cleans up what JPEG noise leaves, so a blurry reference comes back with its real palette.
- **Offset by Half** wraps the image round by half its size, to check the middle of a seamless tile.
- Tile Preview repeats the image around itself so you can check that tiles and textures join without seams. It is set per document, and the seamless tile templates switch it on. With **Wrap Strokes at Tile Edges** on, strokes and bucket fills that run off one edge come back in on the other.
- Indexed PNG-8 export.
- New small documents switch on the pixel grid and pick the Pencil.

**Game art**
- **Game templates** set up the document for you, from the welcome screen or **File → New from Game Template** (`Ctrl+Alt+N`): characters with tagged animations (a 4-way top-down walk, a platformer hero with idle, run, jump, fall and attack, enemies, a boss and dialogue portraits), item icons, pickups, explosions, seamless tiles, tilesets, level mock-ups, parallax layers, a bitmap font sheet and a 9-slice UI panel, plus classic screens (Game Boy, NES, PICO-8, SNES, Game Boy Advance and Commodore 64) with their palettes and grids.
- **New Character** (on the welcome screen and in the File menu) sets up a character in two steps: its name, size, palette and layers (body, a weapon, a ground shadow, guides and, for side views, a base body to draw over), the view (side, top-down in 4 or 8 directions, or front-facing), then its moves. Pick from 22 moves, such as idle, walk, run, jump, attack, cast, hurt and death, or a set for a platformer, RPG, action game, shooter or NPC. Each move becomes a tagged animation with a suggested number of frames and timing, one per direction where it matters. **Animation → Add Character Moves…** adds more later.
- **Slices** (**Pixel → Slices**) mark hitboxes, hurtboxes, pivots and 9-slice panels, on every frame or just some. They show over the canvas, keep up when frames are added, moved or mirrored, and are saved in `.mgn` and Aseprite files and in the sprite sheet JSON (`meta.slices`), keyed to the exported frames.
- **Duplicate Slice** copies a slice with its boxes on every frame, and **Copy Slice Box** / **Paste Slice Box** carry a slice's box from one frame to another (the Slices dialog has both too). Slices move with the sprite when you change its image or canvas size, crop, trim, rotate or flip it.
- **Reference layers** (**Layer → Reference Layer**) hold a sketch, a photo or a size guide that shows while you draw but is left out of exports, sprite sheets and flattening. Merging leaves them as they are, under the merged art.
- The **Animation Preview** panel plays the animation at its real speed and size while you draw: the current tag, all frames or one tag, at 1–8× or fitted. With Tile Preview on, it shows the tile repeated.
- The **Light Preview** panel (**Window → Light Preview**) shows the current frame lit by up to eight coloured point lights, as 2D lights in a game engine would light it, and keeps up as you draw and as the animation plays. The light falls on a normal map from a layer (one with "normal" in its name is picked for you) or on one worked out from the sprite. Drag the lights on the picture and set each one's colour, intensity, radius and height, with ambient light, specular shine, **Bands** for stepped pixel-art light and **Snap to palette**. The lights never change your pixels: **Pixel → Bake Light to New Layer** puts the lit frame, or every frame, on a new layer as one undo step. The lights are saved in `.mgn` files.
- **Godot**: sprite sheets can come with a SpriteFrames resource (`.tres`), with one animation per tag, ready for AnimatedSprite2D.
- **Phaser and other engines**: sprite sheets come with a JSON file in the Aseprite format, with each frame's place and duration and the tags. Phaser reads it directly, and importers for LÖVE, GameMaker, Unity and others understand it.
- **Aseprite**: open and save `.aseprite` / `.ase` files, with their layers, frames, durations, tags, cel positions and palette. Unity's Aseprite Importer package reads them directly.
- **Normal map sheets** (`_n.png`) can be exported next to a sprite sheet, in the same layout, for lit sprites.
- **Export for Tiled** turns a level or tileset image into a Tiled map (`.tmx`), its tileset (`.tsx`) and a tile image. Repeated tiles are stored once, mirrored copies can reuse the same tile, and each layer can become a map layer.
- **Tilemap layers** (**Layer → New Tilemap Layer…** or **Convert to Tilemap**) keep a tileset as you draw, as in Aseprite: cells of the layer's grid that match, or mirror each other, share a tile. In **Auto** mode edits make new tiles or reuse matching ones, and tiles no longer used drop out; in **Manual** mode an edit to a cell changes its tile everywhere it is used. The **Tileset** panel shows the tiles with their numbers and how often each is used. Pick one there to stamp whole tiles with the **Tile Stamp** tool (`Shift+S` from the Clone Stamp): `Alt`-click picks the tile under the pointer and `Space+X` / `Space+Y` flip it. The pixels stay the truth, so every tool, filter, transform and undo step works as on any layer, and every frame shares the layer's tileset. Tilemap layers are kept in `.mgn` files, open and save as Aseprite tilemaps, and **Export for Tiled** can write one with its own tiles and numbers.
- **Terrains** (**Layer → New Terrain from Pieces…**) make a whole autotile set from six small pieces drawn in RPG Maker's layout, two tiles across and three down: the ground, the inner corners and a 2 × 2 patch with its border. The tiles are put together from quarters of the pieces, so they join without seams and bring no new colours: 47 tiles that match on their sides and corners, or 16 that match on their corners. The new tilemap layer shows every tile once, and the **Terrain Brush** (beside the Tile Stamp) paints with them: each cell gets the tile that joins its neighbours, `Alt`-drag erases and `Shift`-click draws a line from the last cell.
- Terrains are kept in `.mgn` files and go to game engines with their tiles: **Export Godot TileSet…** writes a Godot 4 TileSet (`.tres`) with a terrain set (Match Corners and Sides, or Match Corners) and each tile's peering bits, and **Export for Tiled** adds a Wang set (mixed, or corner). Aseprite files keep the tiles but not the terrain.
- **Export Bitmap Font** cuts a grid of letters into an AngelCode BMFont (`.fnt` text or XML) and its image, for Godot, LÖVE, libGDX, MonoGame and Phaser. Letters can be proportional or monospaced, and a live sample shows how text will look.
- **Export Frames as PNGs** writes one image per frame, named by tag (`run_00.png`, `run_01.png` …) or numbered, into a folder.
- **Export Layers, Tags and Slices** (**File → Export**) writes each layer, layer group, tag or slice, or each layer of each tag, as PNGs of its own: one per frame or one sheet per part, scaled and trimmed if you like, named by a pattern such as `{layer}_{tag}_{frame:00}` (tokens `{name}`, `{layer}`, `{group}`, `{tag}`, `{slice}` and `{frame}`). The dialog lists the first file names and warns when two would clash. Slices with a 9-slice middle also get a JSON file with the centre, the margins (named as Godot's NinePatchRect names them) and the pivot.
- **Export as SVG** (**File → Export**) writes the current frame as crisp pixel squares for the web or a vector program: pixels of one colour side by side become one rectangle, see-through pixels keep their opacity, and the picture can show up to 20 times larger. **One group per layer** makes each visible layer a group of its own, named after it, with layer groups nested.
- **Export again when saving**: the sprite sheet, frames, animation, Tiled, Godot TileSet, bitmap font and layers, tags and slices exports can be remembered by the document (and kept in its `.mgn` file), and run again each time you save. If an export's folder has gone, the message after saving says so and that export is skipped; folders are never made for you. **File → Export → Exports Repeated on Save…** lists them, and removes any you no longer want. (Desktop app.)

**Animation and sprite sheets**
- A timeline under the canvas with frame thumbnails. It opens by itself for small sprites, or from **Window → Timeline**.
- Add, copy, delete, reorder (drag) and reverse frames, each with its own duration.
- Tags name ranges of frames (walk, idle, jump…) and play forward, in reverse or ping-pong, on a loop or a set number of times (an attack plays once). Playback can loop the current tag. The Animation Preview, the sprite sheet JSON and the Godot resource follow the repeat count too.
- **Mirror Tag** copies an animation flipped left to right or top to bottom, and names the copy for you: `walk-right` becomes `walk-left`.
- **Tag groups** gather tags into one row of the timeline that folds, as in Aseprite 1.3.18: folded, it shows one bar over its tags' frames. Make one from the selected tags (**Animation → Tag Group**, or a tag's right-click menu), and name, colour, fold or delete it there or in **Tag Properties**. **New Character** groups each direction's moves, and **Mirror Tag** puts the copy in the mirrored direction's group. Sprite sheets can be split into one sheet (and data file) per group, and the JSON names each tag's group. `.mgn` files keep the groups; Aseprite files don't document them, so they keep the tags without their groups.
- **Align Frames** lines a sprite up across frames, by default by its feet and middle, against the first frame or the canvas, so it stops jittering. Layers drawn the same on every frame, such as a ground shadow, stay where they are.
- Onion skin shows the frames before and after, tinted red and blue, behind what you draw.
- Layers can have their own pixels on each frame, or show the same pixels on every frame (**Layer → Same on All Frames**), which suits backgrounds.
- The timeline lists the layers beside the frames, as Aseprite does, with each layer's cels under the frames; groups are folders that fold away the layers in them.
- **Cel opacity** (**Animation → Cel Properties…**, or double-click a cel in the timeline) fades a layer on the chosen frames, on top of the layer's own opacity, as in Aseprite. The timeline shows it under the frames. The Animation Preview, onion skin, sprite sheets and GIF and PNG animations use it, and `.mgn` and Aseprite files keep it.
- **Linked cels** (**Animation → Link Cels**, or right-click a cel in the timeline) show one cel on several frames of a layer, as in Aseprite: painting, filters, transforms, masks, type and cel opacity on any of them change them all. The timeline joins them, and the current cel's partners light up. **Unlink Cel** gives a frame its own copy, and **Link New Frames** makes new frames link the layer's cel instead of copying it (Aseprite's continuous layers). `.mgn` files store a linked cel once, and Aseprite files keep their links.
- **Cel z-index** (**Cel Properties**, −99 to 99) moves a layer up or down among the layers in its group on that frame only, as in Aseprite 1.3: a layer that goes behind its neighbour on one frame of a walk, say. The timeline badges the cel (↑2, ↓1). Layers in a clipping mask keep their places. Exports, onion skins and the Animation Preview follow it, and `.mgn` and Aseprite files keep it (each frame of a linked cel its own).
- **User Data**, as in Aseprite: a note and a color on a layer or group (**Layer Properties…**), a cel (**Cel Properties**), a tag (**Tag Properties**) or a slice (the **Slices** dialog), for scripts and game engines to read. Tooltips in the Layers panel and the timeline show it. `.mgn` and Aseprite files keep it (a tag's or slice's color in an Aseprite file is its own), and sprite sheet data writes `color` and `data` on frameTags and slices as Aseprite does.
- With the timeline clicked, `Ctrl+C`, `Ctrl+X` and `Ctrl+V` copy, cut and paste the selected frames or cels, between documents too (also in the timeline's right-click menus). Drag cels to other frames, or onto a layer in the Layers panel; hold `Alt` or `Ctrl` as you drop them to copy them instead, and the same goes for frames. Images dropped on the timeline land where you drop them: one image as a new layer, several images or an animated GIF or PNG as frames.
- **Onion Skin Settings** can loop through the current tag, so the first frame of a cycle shows its last, and draw the onion skin in front of the frame.
- Filters and adjustments can be applied to a layer on every frame at once.
- **Export Sprite Sheet** lays the frames out in a row, a column, a grid, one row per tag, or **packed** close together: trimmed to what is drawn, with repeated frames stored once and edges extruded, so a game that smooths the sheet doesn't pick up colours from the next frame. Any whole-number scale, with spacing and borders. A data file comes with it: JSON in the Aseprite format, or a Godot SpriteFrames resource (see **Game art**).
- **Ignore empty frames** leaves frames with nothing visible off the sheet. The data file then numbers only the frames on the sheet (`0`, `1`, `2` …, in order), and each tag spans the frames it has left. **Power-of-two size** pads the sheet to widths and heights such as 64, 128 or 256 px for engines and older graphics cards that need them; the extra space is left empty, and the data file gives the padded size. Both work with every layout, and the dialog keeps them for next time.
- **Export Animation** as an animated GIF or an animated PNG (full transparency and every colour), with a preview, looping forever or played once.
- **Import Sprite Sheet** cuts a sheet into frames, and animated GIFs and PNGs open as frames with their timings.

**Learn pixel art**
- **Tutorials** (the **Tutorials** menu, or `Shift+F1`): 15 short lessons on pixel art for games, step by step, each illustrated with original pixel art drawn for it. They cover clean lines and curves, colour ramps and hue shifting, light and shading (and the pillow shading to avoid), black, coloured and selective outlines, anti-aliasing and dithering, the shading helpers as a first pass to finish by hand, a character from silhouette to final polish, idle and walk cycles, squash and stretch, attacks with smears and hitboxes, items, seamless and animated tiles, parallax backgrounds, brushes for grass, flowers, stones and stars, and getting art into a game engine.
- Animations play in the window, and the wrong way sits beside the right way. **Try it** opens the example as a document to take apart, or the tool the step is about. The window floats over the editor while you draw, remembers where you were and ticks off finished lessons.
- **Starter characters** open from the welcome screen or **Tutorials → Starter Characters** with every move tagged: a hero with idle, walk and an attack (a hurtbox on every move, a hitbox on the strike), a plain base body with idle and walk, and a slime with a squash-and-stretch idle.
- **New Character** can put the **base body** under a side-view character, posed for idle and walk and standing for every other move, feet on the ground line, to draw over. It sits on a locked reference layer, so it never exports.

**Files**
- Opens PNG, JPEG, WebP, GIF, BMP, ICO, AVIF, QOI, PSD and Aseprite files. Animated GIFs and PNGs open with all their frames.
- Saves `.mgn` projects with every layer, mask, adjustment, frame, tag and slice.
- PSD and Aseprite import and export.
- Export to PNG, PNG-8, JPEG, WebP or QOI at any scale.
- **QOI** (the Quite OK Image format) is lossless, keeps transparency and loads quickly in games and tools that read it. Opaque images are saved with three channels, others with four, and a QOI file in linear light stays marked as linear when you export it again.
- **Edit → New Document from Selection** makes a new document from the selected part of the current layer, or with **(Merged)** from everything that shows.
- Autosave with crash recovery.
- Drag and drop files onto the window.

**Interface**
- Four themes: Studio (dark, default), Retro, Mono and Neon.
- Dockable panels: Color, Swatches, Navigator, Animation Preview, Histogram, Layers, History and Light Preview.
- **Command Palette** (`Ctrl+Shift+P`) runs any menu command by typing part of its name.
- The Command Palette also finds commands by their shortcut: type `ctrl+shift+s`, `shift f1` or `alt+n`, or just `ctrl+shift` to see every shortcut with those keys.
- Number fields, the zoom box included, take sums: type `32*2`, `100/3` or `(8+8)*2`, or `+8` and `-8` to add to or take from the value. Enter or leaving the field applies it, rounded as the field shows numbers; Escape, or anything that isn't a number, puts the value back. Curves has Input and Output fields for the selected point.
- Colours as hex codes: right-click the foreground or background colour, in the toolbox or the Color panel, to copy its hex code or paste one such as `#1a2b3c` (an alpha part, as in `#1a2b3c80`, is left out). Swatches copy their code from their menu, **Paste Hex Code as New Swatch** in the Swatches menu adds every code on the clipboard to My Swatches, and the filter box finds swatches by their code (`#1a` for codes that start with 1a). The Command Palette has the same commands.
- Familiar Photoshop-style shortcuts. Press **F1** in the app for the full list, or **Shift+F1** for the Tutorials.
- **Edit → Keyboard Shortcuts…** (`Ctrl+Alt+Shift+K`) changes them: search for a command or tool (or type a shortcut such as `ctrl+shift+h`), click its shortcut and press the new keys, **+** to add a second one, **×** to remove one, or the arrow to put back the default. A key another command has is moved to the new one after you say yes. Tools can share a key, as each toolbox group does (`Shift` with the key steps between them). The mouse's side buttons can be given to commands too, with or without `Ctrl`, `Alt` and `Shift`; like Aseprite, they do nothing until you give them something. The menus, tooltips, the Command Palette and the F1 list show the new keys at once, and they are kept for next time. **Export…** and **Import…** save and load them as a JSON file, and **Reset All** puts every shortcut back. Keys that are part of how the tools work (`Space`, `Alt`, `Ctrl`, `Esc`, the number keys, Shift-click lines) stay as they are.
- **Edit → Preferences** has a search box: type part of a setting's name, or of its section's, to see only those settings.

## Install

1. Download `Maginetic-Setup-<version>.exe` from [Releases](https://github.com/Camby10101/Maginetic/releases).
2. Run it and follow the wizard. You can install for just yourself (no administrator rights needed) or for everyone on the PC.

The installer isn't code-signed yet, so Windows SmartScreen may say it "protected your PC". Click **More info**, then **Run anyway**.

The installer adds Start menu and desktop shortcuts, makes Maginetic the app for `.mgn` projects, and adds it to the **Open with** menu for images, PSD and Aseprite files.

### Uninstall

Use **Help → Uninstall Maginetic…** inside the app. You can choose to keep or delete your settings, swatches and recovery data. You can also uninstall from **Windows Settings → Apps**.

## Command line

Like Aseprite's `aseprite -b`, Maginetic can export without opening a window, for build scripts and game pipelines. Run `Maginetic.exe --batch <file> [options]` (or `-b`); paths are relative to the folder you run it in.

```bat
:: a sprite sheet at 2x with its JSON data (Aseprite's format), the frames packed close together
Maginetic.exe --batch hero.aseprite --sheet hero.png --data hero.json --sheet-type packed --scale 2

:: a PNG per frame of each tag: idle_0.png, idle_1.png, walk_0.png …
Maginetic.exe -b hero.mgn --save-as frames/{tag}_{frame}.png

:: an animated GIF per tag, only the Body layer's walk frames as SVGs, and the file saved as Aseprite
Maginetic.exe -b hero.mgn --save-as {tag}.gif
Maginetic.exe -b hero.mgn --save-as body/{frame}.svg --layer Body --tag walk
Maginetic.exe -b hero.mgn --save-as hero.aseprite

:: what is in the file
Maginetic.exe -b hero.mgn --list-tags --list-layers
```

- `--save-as <out>` writes `png`, `gif`, `apng`, `qoi`, `svg`, `mgn`, `aseprite` or `psd`, by the extension. `{frame}` (counting from 0 in each tag; `{frame:000}` pads it), `{tag}` and `{layer}` in the name write a file per frame, tag or layer; a picture format gets `_{frame}` added when there is more than one frame. `mgn`, `aseprite` and `psd` save the whole document.
- `--sheet <out.png>` writes a sprite sheet, with `--data <out.json>` its frames and tags, and `--sheet-type horizontal`, `vertical`, `rows`, `columns` or `packed`.
- `--scale <n>` (1 to 10), `--split-layers` and `--split-tags` (a file or sheet per layer or tag), `--tag <name>` and `--layer <name>` (only that tag's frames, only that layer), `--ignore-empty` (leaves empty frames out), `--list-tags`, `--list-layers` and `--help`.
- Each file written prints a line. The exit code is 0 when everything was written; otherwise the reason goes to stderr, with exit code 1 (a file that can't be found or opened, a tag or layer it doesn't have) or 2 (an unknown option or format). A Maginetic window that is open is left alone.
- Windows doesn't wait for a windowed app such as Maginetic to finish when you type its name in a console. In a script, wait for it and its exit code with `start "" /wait Maginetic.exe --batch …` (cmd) or `Start-Process Maginetic.exe -ArgumentList '--batch', … -Wait -PassThru` (PowerShell); build tools that run a program and wait for it, such as Node's `child_process`, see its output and exit code as they are.

## Handy shortcuts

| Keys | Action |
| --- | --- |
| `V M L W C I J B S E G R O T U H Z` | Pick a tool (Shift+key cycles through a tool group) |
| `[` / `]` | Brush size smaller / larger |
| `Ctrl+Alt+B` | Define Brush from Selection |
| `Shift+X` / `Shift+Y` / `Shift+Q` | Flip the custom brush horizontally / vertically, turn it 90° |
| `1`–`0` | Brush opacity 10–100% |
| `X` / `D` | Swap / reset colours |
| Hold `Space` | Pan |
| Hold `Alt` | Pick a colour with painting tools |
| `Space+X` / `Space+Y`, `Alt`-click | Tile Stamp: flip the tile, pick the tile under the pointer |
| `Alt`-drag, `Shift`-click | Terrain Brush: erase, paint a line from the last cell |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+T` | Free Transform |
| `Ctrl+J` | Layer via Copy |
| `Ctrl+L` / `Ctrl+M` / `Ctrl+U` | Levels / Curves / Hue/Saturation |
| `Ctrl+'` | Pixel grid |
| `Ctrl+Alt+N` | New from Game Template |
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+Shift+Y` / `Ctrl+Alt+Y` | Value Check / Silhouette Check |
| `Ctrl+Shift+H` | Flip View |
| `Tab` | Hide panels |
| `F1` / `Shift+F1` | Keyboard shortcuts / Tutorials |
| `Ctrl+Alt+Shift+K` | Change the keyboard shortcuts |

**Animation**

| Keys | Action |
| --- | --- |
| `Enter` | Play / stop |
| `,` / `.` | Previous / next frame |
| `Home` / `End` | First / last frame |
| `Alt+N` / `Alt+Shift+N` | New frame (a copy) / new empty frame |
| `Alt+C` | Delete frame |
| `Alt+T` | New tag |
| `F3` | Onion skin |
| `Ctrl+Alt+E` | Export sprite sheet |
| `Ctrl+Alt+G` | Export animation (GIF or PNG) |
| `Ctrl+Shift+R` | Replace Color |
| `Ctrl+Shift+T` | Tile Preview |

## Building from source

You need Node.js 22 or later.

```sh
npm ci
npm run dev        # the editor in a browser at http://localhost:5173
npm run dev:app    # the editor in Electron, with hot reload
npm test           # unit tests
npm run typecheck
npm run build && npm run test:e2e   # launches the built app: core flow, crash recovery, animation, game art, sprite tools, tutorials, drawing tools, cels and text, files and tilemaps
npm run dist       # builds the Windows installer into release/
```

`npm run assets` regenerates the icons and installer artwork in `build/` from the pixel art in `scripts/gen-assets.mjs`. `node scripts/render-learn-art.mjs <folder> [name …]` draws the tutorial pictures to PNG files, enlarged, to check them.

### Project layout

| Path | What lives there |
| --- | --- |
| `src/core` | The engine: documents, layers, selections, history, compositing, adjustments, filters, palettes. No UI. |
| `src/tools` | Canvas tools. |
| `src/ui` | The interface: shell, panels, dialogs, menus, widgets and pixel icons. |
| `src/app` | App state, commands, menus, shortcuts, files, clipboard and settings. |
| `src/learn` | The Tutorials: the lessons, their pixel art (`art/*.json`, in the Resurrect 64 palette) and the starter characters. |
| `src/io` | File formats (`.mgn`, PSD, Aseprite, PNG-8, QOI, GIF and animated PNG, sprite sheets, Godot, Tiled and BMFont) and autosave. |
| `electron` | The Electron main process and preload bridge. |
| `build` | Installer resources (icons, wizard artwork, NSIS script). |
| `tests` | Unit tests (Vitest) and the Electron smoke test. |

### Releasing

Push a version tag (for example `v0.7.0`) that matches `version` in `package.json`. The **Release** workflow builds the installer on Windows and attaches it to a GitHub release for that tag. Running the workflow by hand builds the installer as a downloadable artifact without publishing anything.
