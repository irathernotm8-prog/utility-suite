# Scene: handoff for the Scene chat

Scene is the Utility Package's workspace app: it saves and restores whole setups (apps, window positions on each display, links and files to open, what happens to other apps, volume, appearance, wallpaper, keep-awake, Shortcuts/commands) and switches between them from the window, global shortcuts, a quick switcher, the menu bar / tray, or triggers (display plugged in, time of day, app opens). It lives in `apps/scene` inside `~/Downloads/Utility Package`. `apps/scene/README.md` has the feature list, where everything comes from on Mac and Windows, and the code map.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/scene
npm install
npm start          # SCENE_DEMO=1 npm start runs on a pretend computer
npm test
```

To ship a change, bump `version` in `package.json`, then from the Utility Package folder:

```bash
./utility note scene "what changed"
./utility publish
```

Pull before starting work. Stay inside `apps/scene`; `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at first release (0.1.0)

- Built and tested on Linux (Electron 44 under Xvfb) against `src/platform/demo.js`. `npm test` runs 38 Node checks (29 at first release): display matching, fractions, app identity across both systems, window matching, capture, the switch plan, triggers, accelerators, templates, fixtures of the Mac System Events listing and the Windows helper output, and a full switch + restore on the pretend computer. With `SCENE_PWSH=/path/to/pwsh` it also compiles the Windows C# helper through the real PowerShell runner (it does, on PowerShell 7).
- `test/e2e/run.sh` drives the real window (41 checks as of 0.2.0): templates, capture, clicking/dragging/resizing/double-clicking windows in the editor, hotkey recording, every tab, a real switch, Desktop snapping, Automations, History, Restore previous, the quick switcher and its HUD.
- **Not yet run on a real Mac or Windows PC.** Check these first:
  1. **Mac Accessibility.** Reading and moving windows goes through System Events, so Scene needs System Settings › Privacy & Security › Accessibility (the banner's Open Settings button prompts and opens the pane), and the first switch asks to let Scene control System Events. Without it apps still launch; placing is skipped and the switch says why. If moving windows fails, run `LIST_JXA` from `src/platform/mac.js` with `osascript -l JavaScript` in Terminal to see System Events' answer.
  2. **Mac full screen** uses `AXFullScreen`; leaving full screen waits ~1 s for the animation. Windows on other Spaces aren't listed by System Events (no public API), so a scene only sees windows on the current Space plus full-screen ones.
  3. **Windows helper.** The C# in `win.js` is compiled once per PowerShell session by Add-Type (Windows PowerShell 5.1 uses C# 5, so keep it free of newer syntax). If the window list is empty, run `[SceneWin]::List()` after the `PRELUDE` in a PowerShell window.
  4. **Windows DPI.** The helper runs per-monitor DPI aware and returns physical pixels; `main.js` converts with `screen.screenToDipRect` / `dipToScreenRect`. Mixed-scale setups (laptop at 150 %, monitor at 100 %) are the thing to test: `Place` calls `SetWindowPos` twice because crossing to another scale makes the window resize itself.
  5. **Windows Store apps** launch through `shell:AppsFolder\<AUMID>`; their windows belong to `ApplicationFrameHost`, so the helper reports the real app process instead.
  6. **Volume on Windows** uses Core Audio through the same helper (`SceneAudio`).

## Desktops and Split View (0.2.0)

Scene now remembers which desktop (Space) each window is on, full-screen apps, and windows joined together, and rebuilds them when it switches. Mac only for desktops and Split View; side-by-side pairs work on Windows too.

- **Reading** (`SPACES_JXA` in `src/platform/mac.js`) uses private WindowServer calls through JXA: `CGSCopyManagedDisplaySpaces` (each display's desktops and full-screen spaces in Mission Control order, plus Split View tiles with window ids and widths), `CGSCopySpacesForWindows` and `CGWindowListCopyWindowInfo` (every window on every desktop). No permission needed. **Checked on Bilal's Mac mini (macOS 27.2, three displays with separate Spaces)**: it read Desktop 1 on each display, Slipway and Spotify full screen, and the Outlook + Teams Split View with its 1344/1204 split. `mergeSpaces()` joins this with the System Events list (titles, current desktop only); `test/run.js` has that real reading as a fixture.
- **Pairs** (`findGroups` in `src/core/plan.js`): a Split View is two windows sharing one full-screen space; "side by side" is two ordinary windows that share an edge and together fill a display (left/right or top/bottom). Captured pairs are snapped so the halves meet exactly. In the editor, **Pair…** joins any two windows by hand; dragging one half moves the divider.
- **Switching** (`src/core/spaces.js`, after the normal placing step): adds desktops if a display has too few (Mission Control's add-desktop button, found through the Dock's accessibility tree), moves each window to its desktop (first the direct `CGSMoveWindowsToManagedSpace` call, which recent macOS usually ignores for other apps' windows, then a drag of its thumbnail onto the desktop in Mission Control), visits each desktop to put windows in place (Control-arrow, the default shortcut), joins Split Views, then returns each display to the desktop it showed when the scene was saved. Every step is checked against WindowServer afterwards and reported; nothing is assumed.
- **Split View** (`SPLIT_JXA`): both windows go onto one desktop as halves, every other app is hidden for a moment, the left one gets *Window › Full Screen Tile › Left of Screen*, and Scene clicks the partner in the chooser at 75 % across / 70 % down the display. **Checked by hand on the Mac mini with TextEdit + Notes: the menu path exists on macOS 27.2 and that click spot joins them.** If they don't join, Scene presses Escape (which cancels the chooser cleanly, also checked) and leaves them side by side.
- **Still to check on a real Mac:** adding desktops through Mission Control, and moving a window to another desktop. The Mission Control element names (`Desktop 2`, `add desktop`) are what macOS has used before but weren't read on 27.2 yet; `mcTargets()` is where to adjust them. Run a scene with two desktops and look at the Desktops step in History.
- Per scene: **System › Put apps back on their desktops** (on by default for captured scenes). `scene.desktops` stores each display's desktop count and which one it showed.

## Rules specific to Scene

- **Never assume a desktop or Split View step worked.** Read the spaces again (`readSpaces`) and report what actually happened.
- **The window never runs commands.** Everything goes through `window.scene.call(...)` → `ipcMain` handlers in `main.js` → `src/core/engine.js` / `src/platform/*`.
- **Planning stays pure** in `src/core/plan.js` with checks in `test/run.js`. The engine only orders steps and calls the platform.
- **Every platform module has the same shape** (`snapshot, runningApps, listApps, launch, place, quit, hide, focus, getVolume, setVolume, setMute, getAppearance, setAppearance, setWallpaper, listShortcuts, runShortcut, runCommand, supports`). Add a function to `demo.js` too so the e2e test keeps working.
- **Never call `app.getFileIcon` on macOS** (crashes Electron 44). Mac icons come from `plutil` + `sips`, cached in `userData/app-icons`.
- **Quitting is always the polite kind** (apps can still ask to save). System apps (`PROTECTED` in plan.js) and the user's keep-open list are never hidden or quit.
- **Triggers wait 20 s after any switch** and never re-fire for the active scene, so automations can't loop.
- Scenes, settings, state (active scene, the "previous" layout) and history are JSON in `app.getPath('userData')`.

## Utility Suite link (0.1.2)

Scene now offers a few things to other suite apps (Atoll's add-ons) over the **Utility Suite link**: `src/suitelink.js`, a copy of `tools/suitelink.js` in the Utility Package. Keep it identical to that file; the Utility Package chat owns it. It's a Unix socket in `~/Library/Application Support/Utility Suite/link` (mode 0600) on a Mac and a per-user named pipe on Windows, so only this user's apps can reach it. Everything is in `src/main.js` under "Utility Suite link".

- Offers: `list`, `activate(id)`, `previous`, `open`; event `switched`.
- Nothing changes when no other app is connected: events are only sent while something is listening.
- If you rename or remove one of these, tell the Utility Package chat so Atoll keeps working.
