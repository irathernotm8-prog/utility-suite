# Easel

A paint and drawing studio for you and your AI. Draw with pressure-sensitive brushes, keep line art editable, colour it in, and let Claude or Codex draw with you stroke by stroke: cartoon characters, mascots, caricatures from a photo, inking and colouring your sketches.

## What it does

- **Brushes:** pencil (grainy, light under light pressure), ink pen (crisp taper), brush (expressive, slightly rough), marker (flat, see-through), airbrush (soft build-up), watercolour (wet edges that pool and multiply), smudge (drags paint) and eraser. Pen pressure and tilt from tablets, Sidecar and Surface pens; with a mouse, speed sets the pressure. Smoothing (a lazy brush) for steady lines, and the line always finishes where you lifted the pen.
- **Two kinds of layers:**
  - **Ink layers** keep every stroke as its own line. The Select tool (V) picks lines to move, recolour, resize or delete at any time.
  - **Paint layers** are pixels: fills, shading, airbrush, watercolour, smudge.
  - Both have blend modes and opacity, and any layer can **clip** to the layer below it, so shading stays inside a shape. Layers can also be hidden, locked, duplicated, merged down and reordered by dragging.
- **Fill** (G): flood fill over everything you can see, closing gaps in the line art up to N px, painted onto the paint layer under the ink.
- **Mirror drawing** (M) for faces and symmetrical characters.
- **References:** drop photos onto the window, trace them (a see-through tracing layer that's never exported), pick colours from them, or find the face in them.
- **Characters:** save a drawing as a character (a description, a palette and a picture) so Claude can draw it again on model in any drawing.
- **Timelapse:** every operation is logged, so Easel can replay the drawing being made, stroke by stroke, as a WebM video.
- **Export** PNG, JPG or WebP at 50/100/200%, transparent or not, or copy to the clipboard.
- **Saving:** everything autosaves into `~/Documents/Easel`. Undo/redo (60 steps) covers strokes, fills, line edits and layer changes.
- **Light and dark**, same look as the rest of the suite.

## Drawing with Claude and Codex

Claude tab → **Add** to Claude Desktop, Claude Code or Codex. You can also ask right in the Claude tab, which runs Claude Code or Codex on this computer with only Easel's tools.

- **What you see while it works:**
  - Claude draws live on the canvas while a pill says what it's doing.
  - The **AI changes** chip has *Hold to compare*, which shows the drawing before Claude started, and *Undo AI changes* (with Redo).
- **Tools (26):** `easel_guide`, `get_state`, `list_drawings`, `new_drawing`, `open_drawing`, `set_canvas`, `add_layer`, `update_layer`, `delete_layer`, `clear_layer`, `draw_strokes`, `draw_svg`, `fill`, `list_strokes`, `edit_strokes`, `undo`, `look`, `list_references`, `add_reference`, `view_reference`, `place_reference`, `face_landmarks`, `save_character`, `get_character`, `export`, `timelapse`.
- **draw_svg** is how Claude draws clean art fast:
  - **Strokes:** it writes SVG, and every stroked shape is redrawn as brush strokes on an ink layer, with a little hand wobble and tapered ends.
  - **Fills:** filled shapes become flat colour on a paint layer below.
  - **Layer pairs:** `new_layers: "Head"` makes a fresh colour + ink pair, so parts drawn back to front hide the lines behind them.
- **face_landmarks** runs MediaPipe's Face Landmarker on this computer and returns:
  - named points (eyes, brows, nose, mouth, jaw, chin, face outline), in canvas px when the photo is placed for tracing;
  - face proportions compared with a rough average face (for example, "mouth 25% wider than average");
  - head tilt and turn.

  These are what a caricature should exaggerate.
- Every drawing call returns a picture, so Claude checks its own work. `look` takes a region and an optional coordinate grid.

## Code map

| File | What's in it |
|---|---|
| `src/main.js` | Window, `easel://` protocol (app files, and drawing files at `easel://app/@file/…` so pictures stay same-origin), settings, IPC, forwards plugin calls to the window one at a time, Ask Claude |
| `src/library.js` | Drawings and characters on disk |
| `src/guide.js` | The guide Claude reads (`easel_guide`) |
| `src/connectors.js`, `src/ai.js` | Install the MCP server into Claude Desktop / Claude Code / Codex, the local bridge, finding the CLIs (from Dither) |
| `mcp/easel-mcp.js`, `mcp/tools.js` | The stdio MCP server (no dependencies) and the tool list + instructions |
| `src/renderer/js/core.js` | The engine: brushes and stroke rendering, layers, compositing (blend, clip), fill, SVG → strokes, hit-testing, saving |
| `src/renderer/js/app.js` | State, the view (pan/zoom, overlays), pointer input and tools, undo, autosave, layer operations (`Ops`), AI change checkpoints |
| `src/renderer/js/agent.js` | The plugin's tools, run in the window (live drawing) |
| `src/renderer/js/panels.js`, `picker.js` | Tool rail, brush bar, layers, references & characters, Claude tab, colour picker |
| `src/renderer/js/face.js` | Face Landmarker + caricature proportions |
| `src/renderer/js/timelapse.js` | Replays the operation log into a WebM |
| `src/vendor/mediapipe/` | MediaPipe Tasks Vision (same build as Dither) + `face_landmarker.task` |

## Data

- `~/Documents/Easel/<drawing name>/`:
  - `easel.json`: layers, ink strokes and references
  - `layers/<id>.png`: paint layers
  - `refs/`: reference pictures
  - `thumb.png`
  - `timelapse.json`: the operation log
- `~/Documents/Easel/Characters/<name>/`: `character.json` and `sheet.png`
- App-data folder:
  - `settings.json`
  - `bridge.json`: the plugin's private connection
  - `mcp/`: the installed plugin script
  - `ask/`: Ask Claude's scratch folder

## Tests

```bash
npm test                       # 8 Node checks: tools ↔ handlers, schemas, guide, library, characters, MCP over stdio, files, build config
npm i --no-save playwright-core
xvfb-run -a node test/e2e.js   # 43 checks through the real window and the real MCP server; screenshots in test/e2e-out
```
