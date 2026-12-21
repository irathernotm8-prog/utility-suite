# How app updates ship

> Porting is retired. Every app now lives in `~/Downloads/Utility Package/apps/<id>` and is developed there directly. Each app's chat has its own handoff README in `docs/handoffs/`; give that file to the chat.

## The loop

1. Work in `apps/<id>` (`npm install`, `npm start`).
2. Bump `version` in `apps/<id>/package.json`. The hub only offers an update when it goes up.
3. `./utility note <id> "what changed"`. This becomes "What's new" in Utility Hub.
4. `./utility publish` builds the changed apps for Mac and Windows, posts them to GitHub and pushes the source.
5. Every computer's Utility Hub sees the update online (on launch, every 15 minutes, or **Check for updates**) and installs just that app.
6. Pull before starting work, so you build on the latest source (`./utility sync`, or open Slipway). `publish` also pulls and checks first, takes a publish lock so two Macs never publish at once, and refuses to reuse a version number for different code. (`./utility suite` still makes offline downloads for USB/AirDrop.)

## Rules for every app

- Stay inside `apps/<id>`. `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.
- No personal data or secrets in the source tree. `.env`, `node_modules`, `dist` and `releases` are ignored by git.
- User data lives outside the app, in `app.getPath('userData')` or the app's data folder (Relay Files, Onward Files, Slate's Statements).
- Keep `productName`, `build.appId` and `build/icon.png` stable, `electron-builder` in `devDependencies`, and `package-lock.json` current.
- `build/icon.png` (1024px) is the app's only icon. The Windows `.ico` is made from it at build time, so there's no need to keep an `icon.ico` or Windows icon settings; to change the icon, replace `icon.png` and bump the version.
- Native modules are fine; tell the Utility Package chat when you add a new one so Windows cross-builds get checked.
- `src/suitelink.js` (Atoll, Docket, Scene, Beam, Vitals, Relay, Vantage) is a copy of `tools/suitelink.js`, the Utility Suite link that lets apps talk to each other. Don't edit the copy; ask the Utility Package chat, which changes `tools/suitelink.js` and copies it to every app. Each app's handoff lists what it offers on the link.

## Apps and their handoffs

| App | Folder | Handoff |
|---|---|---|
| Assist | `apps/assist` | `docs/handoffs/Assist.md` |
| Atoll | `apps/atoll` | `docs/handoffs/Atoll.md` (vendors Touchline's data layer: `npm run sync-touchline`; no native modules) |
| Atrium | `apps/atrium` | `docs/handoffs/Atrium.md` (MCP plugin for Claude/Codex; one pure-JS dependency, `qrcode-generator`; no native modules; the live preview is a local server on 127.0.0.1, and phone preview needs Private-network firewall access on Windows) |
| Beam | `apps/beam` | `docs/handoffs/Beam.md` (no native modules; needs Local Network on Mac and Private-network firewall access on Windows) |
| Vantage | `apps/vantage` | `docs/handoffs/Vantage.md` (no native modules; downloads wireproxy at runtime for the VPN) |
| Waypoint | `apps/waypoint` | `docs/handoffs/Waypoint.md` (no native modules; phone hand-off needs Private-network firewall access on Windows) |
| Bench | `apps/bench` | `docs/handoffs/Bench.md` (MCP plugin for Claude/Codex; ssh2 is pure JS, `.npmrc` omits its optional native parts; downloads Tart at runtime on Apple Silicon) |
| Cadence | `apps/cadence` | `docs/handoffs/Cadence.md` (MCP plugin for Claude/Codex; no native modules) |
| Cel | `apps/cel` | `docs/handoffs/Cel.md` (MCP plugin for Claude/Codex; no runtime dependencies, no native modules; onnxruntime-web vendored from RO2 for the on-device cut-out; image and video models on fal.ai with the user's key) |
| Crate | `apps/crate` | `docs/handoffs/Crate.md` |
| Datum | `apps/datum` | `docs/handoffs/Datum.md` |
| Dither | `apps/dither` | `docs/handoffs/Dither.md` (MCP plugin for Claude/Codex; no dependencies at all, no native modules; effect code runs in a sandboxed hidden window; the local model is Kiln's running Stable Diffusion engine) |
| Docket | `apps/docket` | `docs/handoffs/Docket.md` |
| Droid | `apps/droid` | `docs/handoffs/Droid.md` (downloads Google's Android Emulator at runtime; no native modules) |
| Fresh Desk | `apps/fresh-desk` (after `./utility adopt fresh-desk`) | `docs/handoffs/Fresh Desk.md` |
| Glean | `apps/glean` | `docs/handoffs/Glean.md` |
| Kiln | `apps/kiln` | `docs/handoffs/Kiln.md` |
| Lumen | `apps/lumen` | `docs/handoffs/Lumen.md` |
| Mixer | `apps/mixer` | `docs/handoffs/Mixer.md` (MCP plugin for Claude/Codex; no dependencies, no native modules; MP3 encoder vendored in `src/vendor/lamejs`; audio engine runs in a hidden window) |
| Mural | `apps/mural` | `docs/handoffs/Mural.md` (MCP plugin for Claude/Codex; no dependencies, no native modules; the Windows desktop helper is C# compiled by PowerShell at runtime, the Mac one is JXA) |
| Onward | `apps/onward` | `docs/handoffs/Onward.md` |
| RO3 | `apps/ro3` | `docs/handoffs/RO3.md` |
| Relay | `apps/relay` | `docs/handoffs/Relay.md` |
| Scene | `apps/scene` | `docs/handoffs/Scene.md` |
| Sideby | `apps/sideby` | `docs/handoffs/Sideby.md` |
| Slate | `apps/slate` | `docs/handoffs/Slate.md` |
| Trace | `apps/trace` | `docs/handoffs/Trace.md` |
| Vitals | `apps/vitals` | `docs/handoffs/Vitals.md` (native module: optional `macos-temperature-sensor`, Mac arm64 only; Windows cross-builds skip it) |
| Slipway | `apps/slipway` | `docs/handoffs/Slipway.md` (Mac only; its checks live in `tools/utility.mjs`) |
| Utility Hub | `apps/hub` | maintained in the Utility Package chat (`cd apps/hub && npm test`) |

Old project folders were moved to `~/Downloads/Old app folders (safe to delete)`. `./utility port <id> --from-old` pulls any late edits from there until that folder is trashed.
