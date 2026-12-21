<p align="center"><img src="build/icon.png" width="96" height="96" alt="" style="image-rendering: pixelated"></p>

# Maginetic

A photo editor for Windows with a neat pixel-styled interface. It covers the Photoshop basics (layers, masks, adjustments, retouching, text and transform) and adds a full toolkit for pixel art.

## Features

**Editing**
- Layers with opacity, 17 blend modes, locks and drag-to-reorder.
- Layer masks: paint, invert, disable, apply, or make one from a selection.
- Non-destructive adjustment layers: Brightness/Contrast, Levels, Curves, Exposure, Vibrance, Hue/Saturation, Color Balance, Black & White, Photo Filter, Invert, Posterize, Threshold and Gradient Map. Each can also be applied directly from the Image menu.
- Live histogram, Auto Tone and Auto Contrast.
- Text layers that stay editable until you rasterize them.
- Free Transform (scale, rotate, flip) and Crop.
- Selections: rectangle, ellipse, lasso, polygon lasso and magic wand. Add, subtract, feather, expand, contract, border, smooth and invert.
- Filters: blur, sharpen, noise, pixelate, stylize, distort and render effects, with live previews.

**Tools**
Move, Marquee, Lasso, Magic Wand, Crop, Eyedropper, Spot Healing, Healing Brush, Brush, Pencil, Clone Stamp, Eraser, Gradient, Paint Bucket, Blur, Sharpen, Smudge, Dodge, Burn, Sponge, Text, Shapes, Hand and Zoom.

**Pixel art**
- Pencil with a pixel-perfect mode that removes doubled corners.
- Pixel grid and tile grid overlays.
- Mirror and four-way symmetry painting.
- Palette presets (PICO-8, DawnBringer 16/32, Sweetie 16, Endesga 32, Game Boy, CGA and more), plus import and export of GIMP `.gpl` and hex palettes.
- Reduce Colors with ordered or Floyd–Steinberg dithering, Outline, Hard Shadow and Clean Edges filters.
- Hard-pixel scaling (×2, ×3, ×4, ½) and scaled export.
- Indexed PNG-8 export.
- New small documents switch on the pixel grid and pick the Pencil.

**Files**
- Opens PNG, JPEG, WebP, GIF, BMP, ICO, AVIF and PSD.
- Saves `.mgn` projects with every layer, mask and adjustment.
- PSD import and export.
- Export to PNG, PNG-8, JPEG or WebP at any scale.
- Autosave with crash recovery.
- Drag and drop files onto the window.

**Interface**
- Four themes: Studio (dark, default), Retro, Mono and Neon.
- Dockable panels: Color, Swatches, Navigator, Histogram, Layers and History.
- Familiar Photoshop-style shortcuts. Press **F1** in the app for the full list.

## Install

1. Download `Maginetic-Setup-<version>.exe` from [Releases](https://github.com/Camby10101/Maginetic/releases).
2. Run it and follow the wizard. You can install for just yourself (no administrator rights needed) or for everyone on the PC.

The installer isn't code-signed yet, so Windows SmartScreen may say it "protected your PC". Click **More info**, then **Run anyway**.

The installer adds Start menu and desktop shortcuts, makes Maginetic the app for `.mgn` projects, and adds it to the **Open with** menu for images.

### Uninstall

Use **Help → Uninstall Maginetic…** inside the app. You can choose to keep or delete your settings, swatches and recovery data. You can also uninstall from **Windows Settings → Apps**.

## Handy shortcuts

| Keys | Action |
| --- | --- |
| `V M L W C I J B S E G R O T U H Z` | Pick a tool (Shift+key cycles through a tool group) |
| `[` / `]` | Brush size smaller / larger |
| `1`–`0` | Brush opacity 10–100% |
| `X` / `D` | Swap / reset colours |
| Hold `Space` | Pan |
| Hold `Alt` | Pick a colour with painting tools |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+T` | Free Transform |
| `Ctrl+J` | Layer via Copy |
| `Ctrl+L` / `Ctrl+M` / `Ctrl+U` | Levels / Curves / Hue/Saturation |
| `Ctrl+'` | Pixel grid |
| `Tab` | Hide panels |

## Building from source

You need Node.js 22 or later.

```sh
npm ci
npm run dev        # the editor in a browser at http://localhost:5173
npm run dev:app    # the editor in Electron, with hot reload
npm test           # unit tests
npm run typecheck
npm run build && npm run test:e2e   # launches the built app and walks through the core flow
npm run dist       # builds the Windows installer into release/
```

`npm run assets` regenerates the icons and installer artwork in `build/` from the pixel art in `scripts/gen-assets.mjs`.

### Project layout

| Path | What lives there |
| --- | --- |
| `src/core` | The engine: documents, layers, selections, history, compositing, adjustments, filters, palettes. No UI. |
| `src/tools` | Canvas tools. |
| `src/ui` | The interface: shell, panels, dialogs, menus, widgets and pixel icons. |
| `src/app` | App state, commands, menus, shortcuts, files, clipboard and settings. |
| `src/io` | File formats (`.mgn`, PSD, PNG-8) and autosave. |
| `electron` | The Electron main process and preload bridge. |
| `build` | Installer resources (icons, wizard artwork, NSIS script). |
| `tests` | Unit tests (Vitest) and the Electron smoke test. |

### Releasing

Push a version tag (for example `v0.1.0`) that matches `version` in `package.json`. The **Release** workflow builds the installer on Windows and attaches it to a GitHub release for that tag. Running the workflow by hand builds the installer as a downloadable artifact without publishing anything.
