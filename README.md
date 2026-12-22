# Marpres

<img src="assets/brand/marpres-wordmark.svg" alt="Marpres" width="360">

**Write slides in Markdown. Refine them visually.**

Marpres combines a [Marp](https://marp.app/) template and layout system with an **optional visual editor and presenter console**. Write the entire deck in Markdown, refine it in the browser when useful, and choose how to present it. The Markdown file remains the source.

**The original template still works directly with Marp CLI.** Its bundled configuration loads the original layout plugin and theme; no Marpres editor server or presenter session is needed. The newer Marpres layouts can also be built entirely from the command line.

| Workflow | Command | What it provides |
| --- | --- | --- |
| Original template through Marp CLI | `npm run legacy:html` / `npm run legacy:pdf` | The original template example, using its retained engine and theme |
| Current layouts, Markdown only | `npm run build -- slides/my-talk.md` | HTML/PDF with Marpres layouts, cropping, styles, and cumulative reveals |
| Optional visual editing and presenting | `npm run dev -- slides/my-talk.md` | The browser editor, quick Preview, and two-screen Present |

Custom columns and grids require the layout plugin as well as the CSS. See [native Marp usage and compatibility](docs/compatibility.md) for existing decks and the distinction between Marp CLI and a stock editor preview.

## Quickstart

Install **Node.js 20 or later** and **Google Chrome**, then:

```sh
git clone https://github.com/yilu/marpres.git
cd marpres
npm ci
```

For a Markdown-only start, copy the starter, edit it in your preferred text editor, and build:

```sh
cp slides/starter.md slides/my-talk.md
npm run build -- slides/my-talk.md
```

This writes `dist/my-talk.html` and `dist/my-talk.pdf`. To try the original template through Marp CLI, run `npm run legacy:html` or `npm run legacy:pdf`; the output is `dist/legacy-demo.html` or `.pdf`.

To open the visual editor:

```sh
npm run dev
```

Open **http://127.0.0.1:3030**. The editor opens [the demo](slides/demo.md), which demonstrates the layouts and editing features. Edits are saved directly to that file.

To start your own presentation:

```sh
npm run dev -- slides/my-talk.md --port 3031
```

Keep Marpres in one Git checkout and pass the path to any talk's Markdown file, including files outside the repository. Talk folders need only their source, figures, supporting materials and exports; they do not need copies of the editor or engine. Make application changes in this repository and keep talk-specific styling in the deck source.

Open **http://127.0.0.1:3031**. Keep the terminal running; press Ctrl+C to stop the editor. If Chrome is installed at a different location, set `CHROME_PATH` to its executable before exporting or running browser tests:

```sh
CHROME_PATH=/path/to/chrome npm run build
```

## From Markdown to finished slides

1. **Write the content.** Start with `theme: marpres`. Put selectable text in `::: box id=...` blocks and images in `::: figure id=...` blocks. Give every editable object a unique ID across the deck.
2. **Arrange it visually.** Select and drag objects, resize with handles, and double-click a figure to crop. Double-click text to edit it in the inspector; **Apply text** saves the draft.
3. **Set a shared style.** Open **Theme** to preview fonts, light/dark palettes, CSS, and title/footer/page-number positions on actual slides. Ordinary titles and cover-banner titles have separate size, weight, and font controls. **Apply to deck** saves one undoable change. Presets let you reuse these settings in another deck.
4. **Rehearse, present, and export.** **Preview** rehearses inside the editor; Escape returns to editing. **Present** opens a console with previews, notes, timer, pointers, and drawing tools. Its **Start presenting** action detects displays with permission and places the audience on another screen; **Swap displays** exchanges them. On one screen, Start shows the slide fullscreen and Escape returns to the console. **Export PDF** downloads the presentation.

The [authoring guide](docs/authoring.md) covers syntax, shortcuts, and the complete workflow. The [starter deck](slides/starter.md) is a small starting point; the [demo](slides/demo.md) shows the features together.

### Layout and precise arrangement

**Insert into** defaults to **Free on slide**. Choose an existing panel to insert text or an image into its automatic layout. Selecting an object does not change that choice; changing slides resets it. Shapes remain free annotations.

Shift-click objects, or drag on empty canvas, to select several. **Arrange → Align to** chooses the bounds used by the six alignment commands:

| Target | Bounds |
| --- | --- |
| Selected objects | The combined bounds of two or more selected objects |
| Containing panel | The full shared panel, including its caption and reference tracks |
| Content area | The slide's main content region |
| Slide | The complete 1280 × 720 canvas |

**Distribute** needs at least three objects. **Equal gaps** spaces their visible edges evenly; **Equal centres** spaces their centres evenly. Both preserve the first and last objects. Alignment and distribution apply once, and each group action has one undo step.

Figure alignment uses the visible cropped frame. Double-click a figure to drag its crop edges or pan the image inside the crop; Enter applies and Escape cancels. The source image stays intact. **Fit** and **25–200%** zoom change the view; hold Space and drag to pan.

Hold **Shift while dragging** to move only horizontally or vertically. The initial movement chooses the axis, which stays locked until you release Shift. This works for single objects and multi-selections, with snapping retained along the active axis. Shift-click still adds or removes objects from the selection.

Choose **Layers** in the right inspector to select covered objects from a front-to-back list. **To front**, **Forward**, **Backward**, and **To back** change stacking order and support undo/redo. Shift-click rows for multi-selection; nested objects remain inside their parent. Switch back to **Format** to edit properties.

Click a colour control to choose from the deck's theme colours or 24 fixed swatches. Text, shape outlines, fills and theme settings share the same palette. **More colours…** retains the native custom picker; fills also offer **No fill**. Theme choices remain a preview until **Apply to deck**.

Select several text objects to change their font, size, colour, emphasis or text alignment together. Several shapes share line, fill, width and rotation controls. Fields with different values show **Mixed**; only the property you change is applied to every selected object. Each batch is one undo step, with selection, geometry and text drafts preserved.

### Source, text, and history

The horizontal toolbar formats whole text blocks. The text editor has separate buttons for formatting selected words. Math and Markdown remain in the source. Text drafts survive selection changes; Preview, Present, and PDF export save valid drafts first and stop for unresolved conflicts.

**Show source** highlights the selected object's Markdown in a read-only pane. Click a source line to select its object, or use **Open in VS Code** to open that file location. Save external Markdown edits, then use **Reload source** when the editor detects the change.

Undo/redo belongs to the running editor server and survives a browser refresh. It resets when the server restarts or the source changes externally. Use Git for durable project history.

### Image files

**Image** copies a selected file into `figures/imported/` beside the deck's Markdown, then inserts a relative reference. Content-based filenames avoid collisions and reuse identical images. The original stays untouched; crop and layout settings live in Markdown. Imported files remain after object deletion so undo/redo can restore them. Keep each talk in its own folder if you want separate asset collections. See [image management](docs/assets.md) for folder examples and sharing.

## Build HTML and PDF

```sh
npm run build
npm run build -- slides/my-talk.md
```

The first command writes `dist/demo.html` and `dist/demo.pdf`; the second writes `dist/my-talk.html` and `dist/my-talk.pdf`. HTML exports keep original image bytes in a shared `dist/assets/` folder. Copy that folder alongside the HTML when sharing; PDF files remain self-contained. For a single portable HTML file, use `npm run build -- slides/my-talk.md --embed-images`. For local output that links the original figures without copying them, use `--link-images`; preserve their relative folder layout. The two options are mutually exclusive. Neither command requires the GUI or a running editor server. Exports use the current Marpres renderer without editing guides or selection handles. For the original template, use the [Marp CLI configuration](docs/compatibility.md#build-an-existing-legacy-deck).

Reveals are cumulative: stage 0 appears first, followed by each used positive stage. PDF contains one page per stage; exported HTML provides stage navigation. Slides without reveals export as one page each. The [authoring guide](docs/authoring.md#reveal-stages-and-playback) explains the details.

## Scope and compatibility

Marpres currently provides a local, single-user editor and 16:9 HTML/PDF output. Editable PowerPoint/Keynote export, attached diagram connectors, and automatic collision avoidance are not implemented. Remote images can display in Markdown; crop figures require local image files.

For two-screen talks, see the [presenter guide](docs/presenter.md). Add hidden Markdown notes with **Notes** in the editor. Resize the console's notes column with its divider, or hide notes/next preview to give the other card more room. Presentations use a fixed snapshot; live pointers, slide annotations, and the whiteboard do not change your deck or exports. Chrome normally requires one additional **Enter audience fullscreen** click after opening the audience. In Safari or when detection is unavailable, choose manual **Audience window** placement or explicit **Present here**; Start will not silently fullscreen the current display. Text, equations, and SVG remain vector-rendered; bitmap figures retain their source resolution.

Existing decks have a retained legacy rendering path. See [compatibility and migration](docs/compatibility.md) before moving a deck between renderers.

## MCP server

`editor/mcp.mjs` is a local stdio server. It edits whichever deck the editor already has open, so start the editor first and leave it running:

```sh
npm run dev
```

The harness launches the server itself. In Cursor, add this entry to the project's `.cursor/mcp.json` or to the user MCP config (`~/.cursor/mcp.json`, or `%USERPROFILE%\.cursor\mcp.json` on Windows), and set `cwd` to this checkout. Other MCP clients take the same command, arguments, and environment. `node` must be Node.js 20 or newer on the PATH the harness uses. `MARPRES_URL` defaults to `http://127.0.0.1:3030`; change it when the editor was started with `--port`.

```json
{
  "mcpServers": {
    "marpres": {
      "command": "node",
      "args": ["editor/mcp.mjs"],
      "cwd": "/absolute/path/to/marpres",
      "env": {
        "MARPRES_URL": "http://127.0.0.1:3030"
      }
    }
  }
}
```

If `node` is not on that PATH, set `command` to the absolute path of the Node executable. Reload MCP servers in Cursor after saving the config. `npm run mcp` is the same process for a manual stdio session; Cursor does not need that terminal left open.

The slide is 1280 by 720. Y grows downward. `dx` and `dy` are the top-left of the object, and `rotate` is clockwise degrees for shapes. Figures have no height. The open browser treats a saved change like any outside edit and asks to reload.

The tools are `get_deck`, `edit_objects`, `set_text`, `insert_text`, `insert_shape`, `insert_image`, `delete_object`, `edit_slide`, `set_notes`, `set_theme`, `set_appearance`, `undo`, and `redo`.

## Project structure

| Path | Purpose |
| --- | --- |
| `slides/demo.md`, `slides/starter.md` | Feature showcase and a small starting deck |
| `editor/server.mjs` | Local editor server |
| `editor/mcp.mjs` | Stdio MCP server for an AI harness |
| `editor/source-store.mjs` | Markdown mapping, guarded writes, and undo/redo |
| `editor/web/` | Browser editor, source pane, and theme preview |
| `presenter/` | Dual-window console, audience view, navigation, pointers, and live ink |
| `engine/layout.mjs` | Presentation layout and editable-object rendering |
| `marp.config.mjs`, `engine/layout-engine.mjs` | Original template's direct Marp CLI configuration and layout plugin |
| `engine/`, `themes/` | Shared validation, shapes, design settings, and themes |
| `scripts/` | HTML/PDF rendering and export |
| `test/` | Source, rendering, compatibility, and browser checks |
| `assets/brand/` | Marpres identity assets and their licensing information |

## Testing

```sh
npm test
npm run test:browser
```

For feature-level browser checks:

```sh
npm run test:gui
npm run test:arrangement
npm run test:theme-preview
npm run test:presenter
```

Feature browser checks use temporary decks; layout checks render the demo and fixtures without editing them. All use installed Chrome. Set `CHROME_PATH` when needed. See the [development guide](docs/development.md) for release checks and the current dependency baseline, and `package.json` for all focused checks.

## License

Marpres code and documentation are licensed under the [MIT License](LICENSE), copyright © 2026 Yi Lu and Marpres contributors. Third-party dependencies, the Outfit font, and retained institutional-logo fixtures have their own terms; see [third-party notices](THIRD_PARTY_NOTICES.md). The software license does not change ownership of presentations or images you create or import.

Performance characteristics and verification are recorded in [the editor performance audit](docs/performance.md).
