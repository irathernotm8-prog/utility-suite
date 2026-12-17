# Mural: handoff for the Mural chat

Mural is the Utility Package's live-wallpaper app for Mac and Windows. It lives in `apps/mural`; `README.md` there has the
features, how it stays light, where windows go on each system, the format and the code map.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/mural
npm install
npm start
npm test
```
Ship: bump `version` in `package.json`, then `./utility note mural "what changed"` and `./utility publish`. Stay inside
`apps/mural`; `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at first release (0.1.0)

- Built and tested on Linux (Electron 44 under Xvfb, WebGL through SwiftShader). `npm test`: 11 checks (sun maths
  against Houston's real sunrise/sunset, format defaults and traits, pause rules, quality and the governor, display
  lookup, zip round trip and unsafe paths, library import/save/export, settings, the MCP server answering, the helper
  scripts, built-in shaders). `test/e2e/render.js` renders all 21 built-ins in real wallpaper windows; `ui.js` drives the
  app (24 checks: thumbnails, apply, hover preview, Studio scene and shader, save-as-copy, compile errors, Performance,
  Settings, pause/freeze, covered, every plugin handler); `bridge.js` runs the MCP server against the app's bridge.
- A packaged Linux build ran, including copying built-ins out of `app.asar` (don't use `fs.cpSync` on built-ins: it
  fails inside asar; `library.js` has `copyDir`).
- **Not yet run on a real Mac or Windows PC.** Check these first:
  1. **Mac window level.** Electron's `type: 'desktop'` puts the window at the desktop picture's level. It should sit
     above macOS's own wallpaper and below the icons. If you see the normal wallpaper instead, the helper's `behind` check
     (CGWindowList order) calls `moveTop()`; if that doesn't help, it's the level itself (`src/platform/mac.js`).
  2. **Mac clicks.** The JXA helper polls `NSEvent.pressedMouseButtons` at 25 Hz only while the wallpaper reacts to clicks.
     Check a click on the bare desktop ripples and a click in Finder windows/apps doesn't.
  3. **Windows WorkerW / 24H2.** `src/platform/win.js` → `Host()`. Classic layout: child of the WorkerW behind the icons.
     24H2+: child of Progman, z-ordered just below `SHELLDLL_DefView`. If the wallpaper covers the icons or is invisible,
     that's the place. The helper compiles with Add-Type on first run (a second or two); errors go to `mural.log`.
  4. **Windows painting.** `CalculateNativeWinOcclusion` is disabled so Chromium keeps painting a window that lives behind
     the icons. If the wallpaper freezes on its first frame, check that switch first.
  5. **Freezing.** Pausing attaches the DevTools protocol to the wallpaper page and sets it `frozen`. Check CPU drops to ~0
     in Activity Monitor / Task Manager when a full-screen window is up, and that it resumes instantly.
  6. **Free memory after a pause** (off by default) sets a still frame as the system wallpaper (System Events on Mac:
     needs Automation permission; SPI on Windows) and restores the original on quit or when turned off.
  7. **Plugin.** Settings › Claude & Codex. Then ask Claude for a wallpaper and check `preview` returns pictures.

## 0.2.0: widgets and the resolution fix

- **Resolution fix.** Bilal saw the edges cut off (system wallpaper showing) at some resolutions. On his MacBook Air at
  1470×956 the window matched; the bug was that Mural only re-placed a window when Electron's display bounds changed, so
  a window macOS shrank during a resolution switch could stay short. Now `host.fit()` compares the real window bounds every
  5 s and on every display/move/resize event, re-places it, and on a Mac recreates the window after repeated misses
  (logged as "wallpaper not covering its display" in `mural.log`; `status.displays[].fit` shows it). Windows: the helper
  snaps to the monitor's real pixel rectangle and maps into the parent with `MapWindowPoints`. The renderer also redraws
  when only the pixel density changes. **Check on the Mac:** switch Displays › resolution back and forth with Mural on.
- **Widgets.** See README. **Check first on a real Mac:** that `setAlwaysOnTop(true, 'normal', -1)` puts the layer under
  app windows but over desktop icons, that clicking a widget lets you type (notes, to-do) and that clicks elsewhere on the
  desktop still select icons. If the layer sits above apps, the fallback is `setAlwaysOnTop(false)` in
  `widget-host.js → placeLevel()`. **On Windows:** `own`/`bottom` in the helper (owner = Progman, HWND_BOTTOM on blur);
  check Win+D keeps widgets and that they drop under apps after use.
- Tests: `npm test` 12 checks (adds the widget core); `test/e2e/ui.js` now 42 checks (adds the fit watchdog, widgets
  layer, click-through, storage, permissions, settings, arrange, pausing, editor and every widget plugin tool).
- Utility Suite link: `mural` also offers `arrangeWidgets(on)`. The Scenes widget calls Scene's `list` / `activate`.

## 0.3.0: widgets without the wallpaper, and the grid

- `settings.enabled` is now only Mural's live wallpaper; `settings.widgetsEnabled` and `settings.widgetGrid`
  (small|medium|large|off) are new. With the wallpaper off the widgets layer follows `host.reasonFor(displayKey)` (cover
  state is now kept per display in `host.coverByKey`, not per wallpaper window) and `host.needsCover()` keeps the desktop
  helper watching. `host.placedOnce` makes sure Mural only refreshes Explorer's wallpaper / restores the desktop if it had
  actually placed one — important next to Wallpaper Engine. **Check on Windows with Wallpaper Engine running:** turn
  Mural's wallpaper off, add widgets, and make sure Wallpaper Engine keeps playing underneath.
- Grid maths are pure in `core/widgets.js` (`gridFor`, `snapToGrid`, `nearestFree`, `Widgets.arrange`); the layer page
  only previews (ghost) and main decides the final cells. `npm test` 13 checks; `ui.js` 54.

## 0.4.0: lines up with macOS's own widgets, upgraded widgets, Concourse's look

- **"Match macOS" grid** (`widgetGrid: 'macos'`, the default on a Mac; existing Macs on Medium were switched once,
  `gridMacos` marks it). It copies the grid macOS uses for its desktop widgets: each native widget is a 180 pt window
  owned by Notification Center (CG layer −2147483601 on macOS 27) with 8 pt of margin all round, so the widget itself is
  164 × 164 / 344 × 164 / 344 × 344 / 704 × 344, 16 pt apart, ~28 pt corners, and the first one sits 16 pt in from the
  top-left of the work area. Sources: an AeroSpace report listing the real window frames (8,41 180×180 etc. on a
  1512 × 982 Mac) and two app projects that measured 164/344 widget sizes on macOS 27. Only those four sizes exist on this
  grid (`fitFamily`); the maths is pure in `core/widgets.js` and `npm test` checks it against that real layout.
- **Detecting macOS's widgets.** The Mac helper (`platform/mac.js`, JXA) already reads the window list every 1.5 s; it now
  also reports Notification Center windows below the normal level that are 120–1000 × 120–600 pt (`native` on the
  `cover` event; window bounds need no permission). `WidgetLayer.nativeOn(display)` turns them into visible rects (minus
  the 8 pt margin). `Widgets.arrange(…, native)` lines the grid up with the first one (`anchor`, so freely placed ones
  from 14.1+ work too), counts their cells as taken (`cellsUnder`) and never puts a Mural widget on them. Arranging shows
  them hatched as "macOS widget". **Check first on a real Mac:** add a couple of native widgets, then Mural ones, and
  check they share the same lines and gaps; `list_widgets` reports `nativeWidgets`. If macOS changes the owner name or
  sizes, the filter in the JXA is the place.
- **Widgets.** The SDK sets `mural.family` / `<html data-family>` (small, medium, large, xl, from the size) and
  `widget-base.css` has 16 pt padding, rounded numerals and `.only-small` / `.only-medium` / `.only-large` / `.not-small`.
  Every built-in has its own small / medium / large layout and starts at a native size: Clock (world clocks), Calendar
  (big date / date + month / month with week numbers), Weather (sky backgrounds by condition and time of day, next six
  hours, the week with range bars), To-do (Reminders-like, big count), Notes (last edited, word count), System (CPU history
  in large, uptime, load), Focus timer (15/25/50 presets, today's sessions), Countdown (more countdowns, hours and minutes
  in the last two days), Shortcuts (app-style tiles, optional emoji), Scenes (Next scene in small). Settings keys are
  unchanged, so widgets already on the desktop keep theirs; Claude's `widget_guide` explains the sizes.
- **Look.** The app is Concourse's dark hall in Mural's violet lamp (`src/renderer/hall.css` over `app.css`; `flap.js` is
  a copy of Concourse's): split-flap page titles, a slim rail, and a ticker along the bottom with what's on the desktop and
  Pause (`#now` and `#pauseBtn` moved there). Arranging widgets uses the same look. Wallpapers and widgets keep their own
  colours.
- Tests: `npm test` 14 (adds the macOS grid against the real layout). `test/e2e/ui.js` 54 checks; the click-through
  checks now compare against where the pointer is, since bigger default widgets can sit under it. Three shader checks
  fail under Xvfb's SwiftShader in this container (they did before 0.4.0 too).

## 0.4.1: widgets crept left after Spaces / full-screen apps (Mac)

- **Bug.** Switching to a full-screen app and back moved widgets a little further left each time. Cause: every report of
  macOS's own widgets (and every work-area change) re-ran `Widgets.arrange()`, which *saved* the result. During a Space
  switch those Notification Center windows slide past and the menu bar / Dock disappear, so Mural saw them in passing
  spots, bumped its widgets to the nearest free cells and stored that as their place, cumulatively.
- **Fix.** `inst.g` is now a widget's home and only changes when the user places it (`moved`), when it's new, or when the
  grid setting changes. Dodging native widgets or a smaller area only sets `inst.view` (never saved; `save()` drops it).
  The layer shows `view`. Native widget positions are taken only after holding still for 2 s (`NATIVE_SETTLE_MS`), layers
  hidden behind a full-screen app don't lay out (they re-layout on thaw), and on a Mac `areaOf()` keeps the work area last
  seen with the menu bar showing. Regression test in `npm test` (fails on 0.4.0), 15 checks; `ui.js` 54 pass.
- Widgets that already drifted keep their drifted spot (their old place wasn't kept); drag them back once.

## Rules specific to Mural

- **The runtime is shared.** `src/renderer/runtime/*` runs on the desktop, in the Studio, on Library cards and in
  offscreen previews. Change it once; it's ES modules (`runtime/package.json` says so).
- **Pages never touch the disk.** The app window calls `window.mural.call(name, …)` → `API` in `main.js`. Wallpaper
  windows only receive `wp:*` messages and report stats/errors.
- **Every wallpaper must be cheap when still.** A layer that isn't animated must be paintable by a `PAINT` function and
  cacheable (`paintKey` says when it changed). Particles and per-frame work belong in `drawLive`.
- **Sizes follow the screen, not pixels** (particles use min(W,H)/1000), so previews and thumbnails match the desktop.
- **Shader traits come from the code**: Mural only feeds the cursor if the source mentions `iMouse`/`iPointer`, clicks if
  it mentions `iClick`.
- **Built-ins are read-only**; saving one makes `user/<slug>` (Studio and the plugin both do this).
- **The Windows helper is C# 5** (Windows PowerShell's Add-Type): no `$""`, no `?.`, no `out var`, no lambdas; keep
  P/Invoke callbacks local and `GC.KeepAlive` them. `npm test` checks the obvious ones.
- **Widgets can only do what they declared.** Add new SDK calls in `WidgetLayer.call()` behind a permission, and keep the
  CSP in `main.js` (mural://widget) in step with `network`.
- **Only the user moves widgets.** Never save a placement that came from the environment (native widgets, work area,
  transitions) — compute it into `inst.view`.
- **No widgets, no window.** `WidgetLayer.sync()` closes a display's layer when it has none (except while arranging).
- `src/suitelink.js` is a copy of `tools/suitelink.js` — don't edit it here.

## Utility Suite link

Mural serves `mural`: `list`, `current`, `apply(id, displayKey?)`, `pause`, `resume`, `open(page?)`; event `changed`.
Nobody uses it yet. Natural next steps (other chats): Scene could switch the live wallpaper per scene, and Atoll could
offer pause/next from the island.

## Data

Your wallpapers: `~/Documents/Mural` (one folder each). App-data folder: `settings.json`, `state.json` (the original
wallpaper while Eco's still frame is in use), `thumbs/`, `still-*.png`, `bridge.json` (plugin's private connection),
`mcp/` (the installed MCP script), `ask/` (Ask Claude scratch), `widgets.json` (placed widgets), `widget-data/` (each
widget's saved data), your own widgets in `~/Documents/Mural/Widgets`, `mural-desktop.ps1` (Windows helper), `mural.log`.
