# Cel

A 2D asset studio for you and your AI, part of the Utility Package. One fal.ai key reaches every image and video model; Cel turns their output into game-ready 2D: characters, sheets, animations and sprite sheets.

## What it does

- **Generate**: a prompt, any model, any aspect ratio (1:1 to 8:1 strips, or an exact size), 1–4 at a time, see-through backgrounds (natively when the model can, otherwise cut out after), reference pictures to keep a character consistent, style chips, and every extra setting the model itself offers (read from its schema).
- **Models**: Nano Banana 3 and Pro, GPT Image 2.6 and 2, Seedream 5.5, FLUX 2 Pro and Flash, FLUX Kontext, Qwen Image 3 Edit, plus Kiln (the local Stable Diffusion, free). Video: Kling 4.0 (and Flash), Seedance 2.6 (and Flash), Wan 3.0, Hailuo 2.3 Fast. **Any other fal.ai model** works by searching the catalogue or pasting its endpoint id. Its settings come from its own schema, so new models need no update.
- **Credits**: your fal.ai balance in the title bar, **Top up** (opens fal's billing page), prices per model, an estimate before each job, spending by month, day and model, a monthly budget, and per-call / per-day limits for AI plugins.
- **Projects**: each one is a folder of pictures, clips and animations; Library filters (pictures, cut-outs, sheets, clips, animations), search, multi-select, and a detail panel with every next step.
- **Characters**: one picture → a turnaround (front, ¾, side, back), expressions or poses, as one sheet cut into views automatically, or one picture per view. "Animation from views" makes a quick spin.
- **Animate**: a character → an animation.
  - *Video model*: the character on a green screen; for loops the same first and last frame when the model takes an end frame; the clip is read, keyed, the cycle found, evenly spaced frames kept and lined up (the motion is kept, so jumps still rise).
  - *Sprite strip*: an image model draws every frame in one row or grid, and Cel cuts it apart with the feet on one line.
- **Slicer**: sheets cut by figure (loose bits join their figure; reading order) or by grid (with a guess), clips at a frame rate with start/end and loop finding, into an animation or separate pictures, with a live preview of the cuts.
- **Player**: speed, ping-pong, background, leave frames out, drag to reorder, save.
- **Background remover**: flat-colour key (keeps white eyes on white backgrounds, unmixes edges, takes green spill off), on-device AI (IS-Net anime for drawn characters, ORMBG, IS-Net general; WebGPU or every CPU core; shares RO2's downloaded models), or BiRefNet on fal.ai.
- **Export**: sprite sheet PNG, JSON (TexturePacker hash: Phaser, PixiJS, most engines; with the animation and speed), Godot 4 SpriteFrames `.tres`, GIF, frame PNGs, any scale.
- **Claude / Codex plugin**: 17 tools: generate, cut out, sheets, animate, split, edit animations, view, export, import, jobs, balance. Every tool that makes pixels returns a picture. Ask Claude inside the app.

## Code map

```
src/main.js          window, settings + encrypted fal.ai key, IPC, plugin tools (handle), cut-out model downloads, cel:// protocol
src/pipeline.js      generate, removeBackground, characterSheet, animate, clipToAnimation, split, editAnimation, export, import, preview
src/hub.js           fal.ai: schemas → fields, buildInput (aspect/size/count/refs/end frame/duration…), queue run, prices, balance, search
src/models.js        the named models, aspect-ratio helpers
src/local.js         Kiln / Forge / A1111 / ComfyUI on this computer
src/library.js       projects on disk (one object per folder)
src/ledger.js        spending
src/core/img.js      key, components, grid, normalize, loopEnd, pack, sheet JSON, Godot .tres, contact sheets, staging on a green screen
src/core/png.js gif.js   from Dither
src/renderer/        the window (plain scripts): ui, helper (decode, video frames, cut-out worker), player, pickers, one file per view
mcp/                 the stdio MCP server and tool list (no dependencies)
test/run.js          npm test (15 checks, no window, no network)
test/e2e-run.js      npm run e2e: real app + stand-in fal.ai (test/fake-fal.js), 40+ checks, screenshots in test/e2e-out
```

## Data

- Projects: `~/Documents/Cel/<Project>/` with `cel.json`, `images/`, `clips/`, `anims/<id>/`, `exports/` (change in Settings › General).
- App data: `settings.json` (the fal.ai key is encrypted with the system keychain), `spend.json`, `cache/` (model schemas and prices), `Models/` (cut-out models, ~176 MB each), `bridge.json` and `mcp/` (the plugin).
