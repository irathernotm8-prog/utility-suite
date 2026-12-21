# Droid: handoff for the Droid chat

Droid is the Utility Package's virtual Android app: saved phones and tablets (Pixel-, Galaxy-, Island-style, tablet, custom) that run real Android through Google's Android Emulator, several at once, each in its own phone window, with drag-and-drop installs, F-Droid search, Play Store / Aurora Store, and APK sites in a built-in browser. It lives in `apps/droid` inside `~/Downloads/Utility Package`. `apps/droid/README.md` has the feature list, code map and where data lives.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/droid
npm install
npm start          # npm run demo runs on a pretend emulator (no downloads)
npm test
```

To ship a change, bump `version` in `package.json`, then from the Utility Package folder:

```bash
./utility note droid "what changed"
./utility publish
```

Pull before starting work. Stay inside `apps/droid`; `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at first release (0.1.0)

- `npm test` runs 22 Node checks: repository parsing (per-host archives, stable filter), device validation, stale discovery files, AVD config, emulator flags, error explanations, touch mapping in every rotation, toybox `ls` parsing, APK manifest + XAPK/APKM bundles with OBB, simulated movement, and a full start → boot → stream → rotate → install → stop against `src/demo/fake-emulator.js`.
- `test/e2e/shots.js` (demo) screenshots every screen. `test/e2e/real.js` drives a **real** emulator end to end: it was run on Linux with emulator 37.2.12 and an Android 9 x86 image under software emulation (boot, live frames, swipe, Esc = Back, drop an APK and a file, files panel, F-Droid install, apps panel, manual GPS, screenshot, rotation, named snapshot, dashboard thumbnail, turn off with Quick Boot save): 15/15 pass. That run caught and fixed two real issues: a stale discovery file from an earlier emulator on the same port (wrong gRPC token), and snapshot names with spaces.
- **Not yet run on a real Mac or Windows PC.** Check these first:
  1. **First device on the Mac** downloads the emulator (~420 MB), adb (~16 MB) and the Android version (~1.9 GB for Android 16 Google Play arm64) into `~/Library/Application Support/Droid/sdk`. Downloads resume; unpacking uses `ditto` (keeps the emulator's symlinks and exec bits).
  2. **`-qt-hide-window`** keeps Google's emulator window hidden; a "qemu-system-aarch64" Dock icon may still appear while a device runs. Settings › Phone windows can switch to headless (`-no-window`) or show Google's window too.
  3. **Windows** needs Windows Hypervisor Platform turned on (Windows Features). Android versions › Hardware acceleration › Check runs `emulator -accel-check`; failures to start are translated by `explainFailure()` in `core/emulator.js`.
  4. **Discovery file**: the emulator writes `pid_<pid>.ini` (gRPC port + token). Droid reads the path from the emulator's "Advertising in:" log line and falls back to the known folders in `discoveryDirs()`; it matches by `port.serial`, because on Windows the PID is the qemu child's.
  5. **adb auth**: Google Play images need adb keys. Droid leaves `~/.android` alone (only `ANDROID_AVD_HOME` is redirected), so the emulator and adb share the usual key.
  6. **Sharpness and size (0.1.1)**: the phone window is fixed-size. `layout()` in `renderer/device.js` draws the screen so one screen pixel shows exactly `V.n` device pixels (`STEPS`), on whole pixels, and asks the emulator for full-resolution frames, which WebGL2 shrinks once with mipmaps. If big devices (1440p, tablets) feel heavy, request frames at `2 × canvas` size instead of full resolution there.
  7. **Clicks (0.1.1)**: nothing with `-webkit-app-region: drag` may overlap the screen canvas: macOS can swallow clicks under a drag region even where a child says no-drag. The window drags by four bezel strips (`#grab`) and the toolbar. Input goes down one ordered `streamInputEvent` stream (unary calls could arrive out of order and lose taps); errors surface as a toast instead of failing silently.

## 0.2.0: AI plugin for Claude and GPT

Claude and GPT can drive the phones: start them, look at the screen, tap and type, install apps, and look inside apps and games. It follows the suite's plugin pattern (Bench, Atrium, RO2).

- **Tools** are listed once in `mcp/tools.js` (29 tools + `GUIDE`) and written once in `src/mcp-handlers.js`. The MCP server, the in-app Claude Code / Codex route and the API-key models all use them. Every handler gets a `device` (name or id) or falls back to the focused phone window, then the only running device.
- **Plugin**: `mcp/droid-mcp.js` (stdio, no dependencies) forwards calls to the running app over `src/connectors.js`'s bridge: 127.0.0.1, random port, token in app-data `bridge.json` (mode 600). If Droid isn't running, the server starts it with `--hidden` (no dashboard). AI › Connect writes the Claude app's config (every copy, MSIX included), Claude Code (`claude mcp add` or `~/.claude.json`) and Codex (`~/.codex/config.toml`), backing each file up first as `*.droid-backup`.
- **AI tab** (`renderer/ai.js`): uses `src/ai.js` to find Claude Code and Codex where they really are (Terminal's PATH, then inside the Claude app and ChatGPT.app, as Lumen 0.8.1 learned), or Anthropic / OpenAI API keys (`src/llm.js`, encrypted with `safeStorage`).
- **What the AI sees**:
  - Screenshots are JPEG, longest side 1024 by default. Each one states the factor from picture pixels to device pixels.
  - `ui_elements` is uiautomator, so it's empty for games and video.
  - Coordinates are device pixels as displayed. Handlers map them to the panel's natural orientation (`toNatural`, the same maths as `Frames.toDevice`), and touches go down the ordered input stream.
- **Game files** (`inspect_app`):
  - Pulls the base and split APKs and summarises them with `summariseZip`.
  - Guesses the engine with `detectEngine`, from file-name signatures in `ENGINES`.
  - Lists OBB, external data and private data, and writes `report.json`.
  - Everything copied lands in `~/Downloads/Droid/<device>/<what> <time>/`, never over a file.
- **Root**:
  - Google APIs and Pure Android images use `adb root` (or `su`). Google Play images can't root.
  - `/data/app` (APKs) is readable without root.
  - `root()` caches the mode per serial.
- **Activity**: every acting tool calls `activity()` → `ai:activity`. The phone window shows a pill ("Claude · tapping "Display"") for 20 s after the last action.
- **Tested here (Linux, real emulator 37.2, Android 9 x86 under software emulation)**: `test/e2e/ai.js` drives the real `droid-mcp.js` over stdio → bridge → app → emulator. It covers:
  - start_device;
  - screenshot scale;
  - open_app by part of a name;
  - ui_elements, a tap by text that really opens Settings › Display, and the pill;
  - back and swipe;
  - F-Droid install and list_apps;
  - inspect_app (APKs copied, report, private data via root);
  - list_files and read_file (text and binary);
  - copy_from_device, shell and root shell;
  - logcat and set_location;
  - a helpful error;
  - the AI tab against a stand-in Anthropic server (tool calls run, screenshot returned to the model, guide and tools sent);
  - stop_device.

  `npm test` adds 4 checks: every tool has a handler, engine detection, APK summaries, and the stdio server against a stand-in bridge.
- **Not yet run on the Mac.** Check these first:
  1. AI › Connect › Claude app, then quit and reopen Claude. "droid" should appear under the connectors, and Claude should be able to call `list_devices`.
  2. The AI tab with "Automatic" should find Claude Code inside the Claude app and Codex inside ChatGPT.app.
  3. `ui_elements` on Android 15/16 arm64.
  4. `inspect_app` on a Play Store game, to see how it reports a Unity or Unreal title and its OBB.
- Fixed in 0.2.0: `view:prefs`, `ai:key`, `catalog:images` and `device:start` were handed the IPC event as their optional last argument (the `h()` wrapper appends it). New handlers with optional arguments must check for that, or callers must pass `null`.

## Rules specific to Droid

- **Windows never run commands.** Everything goes through `window.droid.call(...)` → `ipcMain` handlers in `main.js` → `src/core/*`.
- **Touches use the panel's natural orientation.** The emulator sends rotated frames (`Rotation` in each image); `Frames.toDevice()` maps a point on the displayed frame back. This was verified on a real emulator: keep the test in `test/run.js` passing.
- **Never `fs.rm` outside Droid's own folders.** System images are removed only through `sdk.removeImage()` (it checks the path is under `<sdk>/system-images`), and only when no device uses them. Device files are removed only as `<data>/avd/droid_<id>.avd`.
- **AVDs are rewritten before every start** from the device record (`writeAvd`), keeping lines the emulator added. Changing a device's Android version deletes its userdata (the old data won't boot).
- **Pure core modules** (`repo`, `avd`, `catalog`, `devices.normalize`, `emulator.buildArgs`, `apk`) have no Electron imports so `npm test` covers them. Add a check when you change one.
- If you add an emulator gRPC call, add it to `src/demo/fake-emulator.js` too so the demo and tests keep working. The bundled `src/proto/*.proto` are the emulator's own (Apache 2.0); the installed emulator's copies in `<sdk>/emulator/lib` are preferred when present.
- AI tools: add a tool to `mcp/tools.js` and `src/mcp-handlers.js` together (`npm test` checks they match); acting tools call `activity()`; never write over a file on the computer; anything destructive (uninstall, delete) only when the user asked.
- Devices, settings and window positions are JSON in the app-data folder; the app library is `<data>/apks`; captures go to `~/Pictures/Droid`.

## 0.2.1–0.2.2: the plugin actually starts in Claude

Problem: the AI tab said "Connected" (it only checked that the Claude settings file pointed at Droid), but Claude never listed the plugin. On a Mac the entry ran Droid's own program in Node mode. When Droid runs from its source folder (`npm start` in `~/Downloads/Utility Package/apps/droid`), that program is in `~/Downloads`, a folder macOS doesn't let the Claude app open, so the plugin was refused before it started.

Fix (`src/connectors.js`):
- `runtime()`: if Droid's program sits in a Mac-guarded folder (Downloads, Desktop, Documents, iCloud Drive, other drives), the entry uses Node.js (≥18) if found (PATH, Homebrew, /usr/local, nvm, fnm, Volta) and drops `ELECTRON_RUN_AS_NODE`. If there's no Node, the AI tab says so and points to installing Droid from Utility Hub. Installed copies in /Applications keep using Droid's own program, as before.
- `verify()`: starts the plugin with the exact command, arguments and settings the AI apps get, sends initialize + tools/list, and reports the result. Runs after every Connect, when the AI tab opens, and on "Check again". The tab shows "Added" plus "Plugin works: … 29 tools" or the actual error, instead of a bare "Connected".
- An entry now counts as current only if its command, script and bridge file all match; `refreshInstalled()` rewrites stale entries at startup, so updating Droid fixes existing connections without a click.
- Claude reads its settings only at launch: the toast and tab now say to quit it completely (⌘Q) and reopen.
- Test: `plugin check: …` (27 tests).

0.2.2 (reported on Windows: still not listed in Claude after 0.2.1):
- **Claude extension** (`buildExtension()` in connectors.js): the AI tab's "Claude extension › Install" writes `Droid.mcpb` to Droid's app-data folder (manifest 0.2, `server.type: node`, `command: node`, so Claude runs it with its own built-in Node.js; env carries DROID_BRIDGE and DROID_LAUNCH) and opens it, so Claude shows its own Install dialog. The settings-file entry is removed at the same time so Droid isn't listed twice. Independent of which claude_desktop_config.json Claude reads (MSIX/Store vs regular install) and of ELECTRON_RUN_AS_NODE. Validated with `npx @anthropic-ai/mcpb validate`. Zip is written by a small built-in writer (deflate, zlib.crc32).
- **Details** (`diagnose()`): Droid version/platform, the plugin check, every Claude settings file with its servers and Droid's command (flags a missing program or script), whether the extension is installed, and Claude's own logs (`mcp.log` lines about Droid, `mcp-server-droid.log`) from `~/Library/Logs/Claude` or each Windows Claude `logs` folder. "Copy details" puts it on the clipboard to paste into a chat.
- Test extended (zip + manifest).
