# Easel: handoff for the Easel chat

Easel is the Utility Package's paint and drawing studio, made for drawing with Claude and Codex. It has pressure brushes, editable ink layers, paint layers with blend modes and clipping, a gap-closing fill, mirror drawing, references and tracing, saved characters, timelapse videos, and a plugin that draws stroke by stroke and finds faces for caricatures. It lives in `apps/easel` inside `~/Downloads/Utility Package`. `README.md` has the feature list, tools, code map and data folders.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/easel
npm install
npm start
npm test                                        # 8 Node checks, no window
npm i --no-save playwright-core && xvfb-run -a node test/e2e.js   # 43 checks, real window + real MCP server, screenshots in test/e2e-out
```

The e2e caricature step needs a photo with a face. It uses `EASEL_FACE`, falling back to `/tmp/astronaut.png` (scikit-image's public-domain astronaut photo). Without one, the step is skipped.

To ship a change, bump `version` in `package.json`, then from the Utility Package folder:

```bash
./utility note easel "what changed"
./utility publish
```

Pull before starting work. Stay inside `apps/easel`. `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at first release (0.1.0)

Built and tested on Linux (Electron 44.7.0 under Xvfb, CPU only).

- **`npm test` covers:**
  - every tool has a handler, and the schemas are well formed;
  - the guide;
  - drawings on disk: save, load, layer PNGs, the timelapse log, rename, references, and path safety;
  - characters;
  - the stdio MCP server against a stand-in bridge: forwarding, the client name, unknown tools and a wrong token;
  - bundled files and the build config.
- **The e2e run covers the UI:** new drawing sheet, mouse strokes on ink, the fill tool inside a closed shape (and not outside), mirror, brush/airbrush/watercolour/smudge on paint, select → drag → Delete, undo/redo, layer panel add and hide, saving to disk.
- **The e2e run covers the plugin, through the real MCP server → bridge → window path:**
  - initialize, tools/list, guide, get_state;
  - new_drawing, then a cartoon fox drawn part by part with draw_svg new_layers, while a screenshot is taken mid-draw;
  - clipped multiply shading layers, with a check that they don't spill;
  - airbrush blush;
  - look with region and grid, list_strokes, edit_strokes, fill, undo;
  - save/get character, export PNG, timelapse WebM (frames checked);
  - add_reference, place_reference and face_landmarks on a real photo, then drawing from the points.
- **The e2e run also covers:** Undo AI changes, the Claude tab, dark theme, home, and reopening after a restart with all layers, lines and clipping intact.

### Not yet run on a real Mac or Windows PC. Check these first

1. **Pen pressure.** With a Wacom, iPad Sidecar or Surface pen, `pointerType` should be `pen` and `pressure` should vary (`app.js → pointerPressure`). With a mouse, speed sets the pressure. If a tablet reports 0.5 constantly, it's being treated as a mouse.
2. **Smoothness on big canvases.** The view composites every layer per frame. While a stroke is wet, the active layer is copied into a scratch canvas each frame (`wetCanvas`). If 4K+ canvases feel slow, cache the layers below and above the active one into two canvases.
3. **Face finding** uses MediaPipe on the CPU (`delegate: 'CPU'`) with the bundled `face_landmarker.task`, served from `easel://app/vendor/mediapipe`. It's the same Tasks Vision build Dither ships. A "TensorFlow Lite XNNPACK" INFO line in the console is normal.
4. **Plugin install** works the same way as Dither's:
   - Claude Desktop config (keeps a `.easel-backup`);
   - Claude Code with `claude mcp add easel --scope user …`, or `~/.claude.json`;
   - Codex `[mcp_servers.easel]`;
   - the script is copied to the app-data `mcp/` folder.

   Ask Claude in the app runs `claude -p` with `--strict-mcp-config` and only `mcp__easel`.
5. **Timelapse** records in real time with MediaRecorder (VP9 WebM), so a 15 s video takes 15 s.
6. **Title bar:** Mac `hiddenInset` with the traffic lights at 16,15 (84 px left padding); Windows `titleBarOverlay` (150 px right padding).

## How it fits together

- **The engine is `core.js`.** Plain functions over a document object `{ w, h, background, layers[], refs[] }`. The studio, the AI tools and the timelapse replay all use it.
- **Strokes** are `{ id, brush, color, size, opacity, points: [[x, y, p]…], pressure?, seed }`. They're rendered by `strokeMask`:
  - Catmull-Rom resampling;
  - capsules (circles + hull quads, wound the same way so overlaps never cancel);
  - the pencil's grain, the airbrush's soft dabs, the watercolour's blur and pooled edge.

  Each mask is composited once per stroke, so there's no build-up where a stroke crosses itself. Points without pressure get a preset shape (`taper`, `start`, `end`, `even`, `swell`).
- **Ink layers** are redrawn from their strokes (`redrawLayer`). **Paint layers** are pixels, saved as PNGs.
- **Clipping:** `clip` shows a layer only where the nearest unclipped layer below has paint (`Core.clipBase` / `clipped`). It's used both in the view and in `composite`.
- **Undo:** `record(ids)` snapshots the layer list and the touched layers' content (stroke arrays, or a copy of the pixels) before a change. `undo()` swaps that with the current state.
- **AI changes:** `aiWillChange` keeps a checkpoint per burst. A new burst starts after 2 minutes without AI changes, or if the user changed something in between. *Undo AI changes* undoes back to that depth.
- **Timelapse log:** every change appends an operation to `S.logPending` (`stroke`, `fill`, `poly`, `ink`, `px`, `clear`, `layers`), and autosave writes it to `timelapse.json`. `timelapse.js` replays the log on a copy of the document, drawing long strokes across several frames.
- **Plugin calls** go stdio → `easel-mcp.js` → the bridge (127.0.0.1 + token in `bridge.json`) → `main.js handle()` → `agent:call` to the window → `agent.js`. Calls run one at a time. `easel_guide` and `list_drawings` are answered in main.
- **draw_svg** (`Core.svgToStrokes`):
  - It renders the SVG in a hidden div. A viewBox is pinned to its own size, so the CTM maps viewBox units to px.
  - Each stroked subpath is sampled with `getPointAtLength` into a hand-wobbled brush stroke.
  - Each fill keeps its path `d` and CTM, and is painted with `Path2D` onto the paint layer (`fillPolygon`).

## Rules specific to Easel

- **Drawing files are served same-origin** (`easel://app/@file/<path>`, only under the drawings folder or app-data), so canvases with reference pictures stay readable (no tainted canvas). Don't move them to another host.
- **Pointer handling:** stage pointerdown only starts drawing when the target is the canvas itself. Overlays inside the stage (the AI chip, zoom box) must keep working.
- **Undo before changing:** every change goes through `record()` first, then `logOp()` for the timelapse, then `changed()` for redraw and autosave. AI changes pass `by: 'ai'`.
- **Lines stay lines:** keep ink layers as strokes. Never bake them into pixels except through Merge down, which the user asks for.
- **No runtime npm dependencies.** MediaPipe is vendored. Keep the MCP server dependency-free (`npm test` checks this).

## Ideas for next versions

- Frame-by-frame animation with onion skin, exported as GIF/MP4. The timelapse replay already has the rendering loop.
- Lasso selection and transform for paint layers, and a liquify/warp tool (useful for caricatures).
- Rotate the canvas view.
- Kiln: "finish my sketch" with img2img on the local Stable Diffusion.
- Send to Facet (picture → 3D), Dither (pixelize), RO2 (place in a design), Mural (wallpaper).
- Brand kits shared with RO2 in the colour picker.
- In-app Ask with an API key (RO2's `llm.js` loop) for people without Claude Code or Codex.
