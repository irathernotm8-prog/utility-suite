# Cel: handoff for the Cel chat

Cel is the Utility Package's 2D asset studio. It covers pictures from any image model on fal.ai (one key, one balance) or Kiln, character sheets, animations from video models or sprite strips, a slicer for sheets and clips, a background remover, exports for engines, and a Claude/Codex plugin. It lives in `apps/cel` inside `~/Downloads/Utility Package`. `README.md` has the feature list, code map and data folders. 3D stays in Facet, music in Mixer, pixel art in Dither, drawing in Easel.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/cel
npm install
npm start
npm test                 # 15 Node checks, no window, no network
npm run e2e              # real window + stand-in fal.ai; needs ffmpeg (and xvfb-run on Linux); screenshots in test/e2e-out
CEL_E2E_AI=<folder with isnet-anime/model.onnx> npm run e2e   # also runs the on-device cut-out with the real model
```

To ship a change, bump `version` in `package.json`, then from the Utility Package folder:

```bash
./utility note cel "what changed"
./utility publish
```

Pull before starting work. Stay inside `apps/cel`. `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at first release (0.1.0)

Built and tested on Linux (Electron 44.7.0 under Xvfb, CPU only).

- **`npm test` covers:**
  - keying: white background with white eyes kept, and a noisy green screen with no spill left;
  - finding figures in reading order, including loose arms;
  - guessing the grid, cutting by grid, lining frames up (feet, union, into a cell) and packing;
  - finding a loop;
  - sheet JSON, Godot `.tres`, GIF and PNG;
  - `buildInput` against **real saved fal.ai schemas** in `test/fixtures/schemas`: aspect enums, `image_size` objects, exact sizes, `num_images`, see-through, reference arrays, start and end frames, duration clamps and enums, audio off, cheapest resolution;
  - results parsing, models, projects on disk (one object per folder), spending, and the tool list against the handlers;
  - the MCP server over stdio against a stand-in bridge, and the build config.
- **`npm run e2e` covers:**
  - the full pipeline through `handle()`, the same path the plugin uses, against `test/fake-fal.js` (queue, schemas, prices, balance, search);
  - see-through generation, both natively and keyed after;
  - models without `num_images` (parallel calls), any `fal:` endpoint, references, the key and BiRefNet cut-outs;
  - turnaround and expressions sheets cut into 4, and one-per-view mode;
  - a 6-frame strip animation, and a video animation from a real H.264 clip read by the window, with the green keyed out;
  - a video model without an end frame, which is noted;
  - slicing by figure and by grid, a clip with its loop found, and editing an animation;
  - exporting the sheet, JSON, `.tres`, GIF and frames;
  - the per-call limit for plugins;
  - every view in light and dark, the model picker, Settings and Export, and the Generate button clicked in the UI;
  - with `CEL_E2E_AI`, the real IS-Net anime cut-out on a busy background (about 18 s on 2 CPU cores).

### Not yet run against the real fal.ai or on a Mac/PC. Check these first

1. **First real generation.** Add the key in Settings › fal.ai. Then check:
   - the balance shows (the key needs Billing or Full access);
   - prices appear in the model picker (`/v1/models/pricing`);
   - Nano Banana 3 returns pictures.

   If a model id changed, the picker says so. Swap the id in `src/models.js` or add it under "Any fal.ai model".
2. **Data URIs for references.** Pictures go to fal as PNG data URIs (shrunk to 1536 px; 1024 for video). If a model rejects big inputs, add fal storage upload in `hub.js` (initiate + PUT) and use the returned URL.
3. **Video models.** Kling 4 Flash is the default. Check that `end_image_url` loops close and that the clip reads in the window. Clips are H.264 MP4. If a model sends H.265 or `.mov`, the `<video>` element may not decode it, so set `codec: H264` in that model's extra settings.
4. **Cut-out models.** These are downloaded on first use from GitHub (IS-Net) or Hugging Face (ORMBG), unless RO2 already has them in its app-data `Models/`. WebGPU should be used on the Mac.
5. **Kiln.** "Kiln (local)" finds Forge, A1111 or ComfyUI on the usual ports, or uses the address set in Settings › Models.
6. **Plugin install.** This works the same way as Easel (Claude Desktop config, `claude mcp add`, Codex `config.toml`).
7. **Title bar.** Mac uses `hiddenInset` with 84 px of left padding. Windows uses `titleBarOverlay` with 150 px of right padding.

## 0.2.0: new look (the light table), the viewer, filters by source, new icon

- **Look**: the animator's light table.
  - The desk is ink (`--ink`), panels are acetate (`--acetate*`), and the stage where the work sits has a lamp glow. The light theme is animation paper with a blue-pencil grid (`--stage-bg`).
  - Blue pencil (`--blue`) is for everything you act on. Red pencil (`--red`) is only for selection, keys, slicer cuts and warnings.
  - Bricolage Grotesque is bundled in `src/renderer/fonts` (OFL, about 130 KB) and used for names and numbers. The system font is used for controls. Labels are sentence case.
  - The old variable names (`--panel`, `--acc`…) still map onto the new ones, so older markup keeps working.
- **Rail** on the left (`#rail`, with peg-bar marks) instead of top tabs. The title bar shows the project name, its counts, and the balance "$x on fal.ai".
- **Justified grid** (`js/grid.js`): every picture is shown at its own shape (aspect clamped to 0.3–4), and rows fill the width. Pictures are grouped by day. Jobs show as a "Working on it" group. On a progress tick only the bars update (`Grid.tick`); the grid is redrawn on resize via a `ResizeObserver` throttled with rAF.
- **Source** (`Grid.source`):
  - `gen`: generate, edit or video;
  - `imp`: import;
  - `made`: cut-outs, pieces cut from sheets, sheets, animations.

  Generate filters by source (it starts on Generated and switches to Imported after an import). Library filters by type and source, with counts.
- **Viewer** (`js/viewer.js`) replaces the detail drawer.
  - It shows the whole picture: fit, 100%, zoom at the cursor, drag, double-click, and backgrounds (checkerboard, light table, white, black).
  - ← → step through the list it was opened from.
  - The side panel has an editable name, a source badge, the prompt, details and actions.
  - Clips play, and animations open the player.
- **Composer** in Generate: a floating panel with the prompt and chips for model, shape (popover), count, background, style, references and More settings (seed, avoid, the model's own fields). `popover()` is in `ui.js`.
- **Player**: the frame strip is laid out like an exposure sheet (numbered cells; frames left out are marked), plus onion skin (previous frame tinted blue, next frame red).
- **Projects**: shown as stacks of cels.
- **Icon**: the light-table disc with a peg bar and a blue/red pencil figure.
- e2e adds: the viewer fits a 4:1 strip and steps with arrow keys, the composer's shape popover, the Imported filter, equal heights in justified rows, and an import. 48 checks.

## How it fits together

- **Everything goes through `Pipeline`.** The IPC handlers (`pipe:*`) and the plugin tools (`handle()` in `main.js`) call the same methods. Each long action is a **job** with progress, a Stop that cancels the fal request, a cost, and `by` (you or the plugin's client name). Jobs stream to the window (`jobs` event), and the window reloads the project when one ends.
- **Model fields come from the model.** `hub.schema()` reads fal's OpenAPI for the endpoint (cached for a week). `buildInput()` maps Cel's request onto whatever fields exist:
  - the prompt;
  - `image_urls`, `image_url` or `start_image_url`, and the end frame;
  - `aspect_ratio` (nearest, with a note), `image_size` (an object or a named size), or `width`/`height`;
  - the count, seed, PNG output, transparent background, duration and resolution, with audio turned off.

  Anything else the model has appears under *More settings*, and the user's values pass through `extra`.
- **Costs** are estimated from `/v1/models/pricing` before a job (`hub.estimate`), checked against the monthly budget and the plugin limits (`Pipeline.guard`), and logged in `spend.json`. The live balance comes from `/v1/account/billing?expand=credits`. Top up opens `fal.ai/dashboard/billing`, because fal has no API to buy credits.
- **The window does the browser-only work** through `helper:call` and `helper:reply`:
  - decoding WebP, AVIF and other formats;
  - reading frames from video and GIFs (a `<video>` seek or `ImageDecoder`);
  - the AI cut-out in `cutout.worker.js` (onnxruntime-web from RO2, with a guided-filter edge).

  Models are served at `cel://app/@models/<id>/model.onnx`, from Cel's or RO2's `Models/`.
- **Projects**: `Library.load` keeps **one `Project` object per folder** and only re-reads `cel.json` when someone else changed it. Two jobs running side by side would otherwise overwrite each other's saves; this happened and is now covered by a test.

## Rules specific to Cel

- New features go in `Pipeline` first, then get a plugin tool and a UI control. Every tool that makes pixels returns a picture (`pipe.preview`).
- Don't hard-code model fields. Teach `buildInput` the new name, and add the schema to `test/fixtures/schemas` with a check in `npm test`.
- Spending always goes through `guard()` and `charge()`. Plugins can never get around the per-call and per-day limits.
- The fal key is never sent to the window (`settings:get` strips it).
- No runtime npm dependencies. The MCP server stays dependency-free.

## Ideas for next versions

- Inpaint or redo one frame of an animation; onion skin in the player.
- Send to Dither (pixelize), Easel (paint over), Facet (picture → 3D), RO2 (place in a design).
- More fal tools: upscalers, Nano Banana 3 layer decomposition and SVG layering, outpainting.
- Tilesets and scene backgrounds (parallax layers) as a fourth asset kind.
- fal storage uploads for big references; webhooks instead of polling for long video jobs.
