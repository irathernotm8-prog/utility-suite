# Touchline: handoff for the Touchline chat

Touchline is the Utility Package's football app: scores, tables, match stats, squads and player careers, for every league and every season. It replaces the Football Hub site (github.com/irathernotm8-prog/Football). This file goes in `docs/handoffs/Touchline.md` in the Utility Package. README.md has the feature list and code map.

## Bringing it into the Utility Package (one time, on the Mac)

1. Unzip `touchline-source.zip` somewhere (it has no `node_modules`).
2. In Terminal:
   ```bash
   cd ~/Downloads/Utility\ Package
   ./utility add /path/to/touchline-source
   cp apps/touchline/HANDOFF.md docs/handoffs/Touchline.md
   ./utility note touchline "First release: live scores, tables, match stats, squads, player careers for every season, Hall of Fame, XI Builder and match alerts"
   ./utility publish
   ```
3. In `suite.json`, Touchline can be `"macArch": "arm64"`. It has no native modules and no runtime npm dependencies.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/touchline
npm install
npm start
npm test
```

To ship a change, bump `version` in `package.json`, then from the Utility Package folder:

```bash
./utility note touchline "what changed"
./utility publish
```

Pull before starting work. Stay inside `apps/touchline`; `tools/`, `suite.json` and `apps/hub` belong to the Utility Package chat.

## State at 0.3.0 (Dec 22, 2026)

- **Why 0.3**: FotMob put its whole API behind a Cloudflare Turnstile check (403 `{"code":"TURNSTILE_SILENT"}`; the site's own browser gets a `turnstile_verified` cookie after passing it). The `x-mas` signing from 0.2.2 still works but isn't enough on its own.
- **ESPN is now the main source** (`src/data/espn.js`) for Matchday, competitions, matches, teams, players and search. **FotMob is used only while synced**: the **Sync FotMob** button in the title bar (also View › Sync with FotMob…, Settings, and on any FotMob page) opens fotmob.com in a normal visible window with its own session (`persist:fotmob`, Chrome user-agent). The person passes the check there; when the pass cookie appears the window closes itself and FotMob data flows until it expires (FotMob sets up to 7 days) or FotMob asks again (then it drops back to ESPN with a toast). Touchline never automates or works around the check. Settings has Sync again and Disconnect.
- **Legends removed**: the Legends page, Hall of Fame data and photos, club Legends tab, XI Builder Legends source and Legends search results are gone. XIs saved with legends keep the names; their bundled photos are dropped.
- **Follows**: competitions moved to ESPN slugs at first launch (FotMob id kept as `alt`); followed teams and players get their ESPN id in the background by name search. Competitions ESPN doesn't have (Croatia's HNL) keep their FotMob id and open when synced.
- **Tests**: `npm test` 20/20 (8 new: ESPN mapping against saved responses, follow migration, pass cookie lifetime, FotMob calls blocked until synced). The E2E run went through every page on live ESPN data with no console errors. The sync plumbing was checked by putting a pass cookie in the sync session (no FotMob request was made) and by Disconnect. **Passing FotMob's check itself was not tested from here**; check it on the Mac and Windows first.

## Earlier state (0.1.0)

- Built and tested on Linux (Electron 44 under Xvfb) against live data. `npm test` runs 12 checks on saved FotMob responses. `test/e2e/drive.js` opens every page and tab in the real window (Matchday, competitions, a table in every view, matches, stats with the full leader list, roll of honour, a 2022 World Cup bracket and group tables, a match on every tab, a team on every tab, a player on every tab, Henry's career with the Wikidata record, legends, Following, XI Builder, search, Settings, and the Day theme): 36 screenshots, no console errors. A run with FotMob switched off (`TOUCHLINE_FOTMOB_OFF=1`) showed ESPN scores and tables with the backup notice.
- A packaged Linux build started and loaded data, so the `build` config is right.
- **Not yet run on a Mac or Windows.** Check these first:
  1. **Notifications** on macOS: the first alert asks permission. Ad-hoc signed builds may need it allowed in System Settings › Notifications.
  2. **Title bar**: traffic lights at 16,18 with 86px left padding; on Windows the overlay buttons need the 150px right padding and follow the theme (`chrome()` in `main.js`).
  3. **Live widget**: on macOS it floats over full-screen apps when pinned (`setVisibleOnAllWorkspaces`). Check it can be dragged by its header and resized from the edges on both systems.
4. **Times** use the computer's time zone (shown at the bottom of Settings).

## Rules specific to Touchline

- **Never store seasons or squads in the source.** Competitions are ESPN slugs in `store.js → DEFAULT_LEAGUES` (FotMob id as `alt`); everything else is fetched. That's what keeps season rollover free.
- **ESPN shapes go through `src/data/espn.js` and FotMob shapes through `src/data/normalize.js`**; both produce the same shapes and are tested against `test/fixtures/`. If a source changes a field, fix it there and refresh the fixture (save the raw response gzipped).
- **IDs carry their source**: `e123` = ESPN team/player/match, `eng.1` = ESPN competition, plain number = FotMob. `src/data/index.js` routes by id. Compare ids as strings everywhere (follows have `id` and `alt`).
- **Bump `SCHEMA` in `src/data/index.js`** whenever a normalizer's output shape changes. The cache folder is `cache/data-v<SCHEMA>`, so saved copies from older versions are dropped instead of breaking a page.
- **Cache lifetimes live in `src/data/index.js`**: live matches 20–25 s, today 2 min, finished matches and past seasons weeks. Network failures serve the saved copy marked stale.
- **The window never touches the network or disk.** Everything goes through `window.tl` (preload) → IPC → `src/data`. Images use `tl-img://`, which only fetches from FotMob, ESPN and Wikimedia hosts and keeps them on disk.
- **Be polite to the free sources.** `http.js` paces FotMob (120 ms) and Wikidata (1.1 s), backs off on 429, and Wikidata gets a descriptive user-agent. Don't add bulk prefetching.
- **FotMob requests are signed** (since Dec 2026). Every `www.fotmob.com/api/…` call carries an `x-mas` header built in `src/data/fotmob-auth.js`: base64 of `{ body: { url, code, foo, buildTime }, signature }`, where the signature is uppercase MD5 of the body JSON plus a secret. `foo`, `buildTime` and the secret come from FotMob's own web-app JavaScript and change when they deploy, so Touchline reads them from fotmob.com at runtime, saves them to `fotmob-keys.json` in the app-data folder, and re-reads them when FotMob answers 401 with `x-mas-rejected: bad-signature` or `build-too-old` (at most every 5 minutes). `code-expired` means the computer's clock is off by about a day or more; it corrects for that from the server's `Date` header. `SEED` in that file holds the last known good keys and is only used until the first read.
- **If FotMob starts refusing synced requests**, Touchline drops back to ESPN. Check the `x-mas-rejected` header first. If the keys can't be found, FotMob probably renamed something in its bundle: look for `x-mas` in `https://www.fotmob.com/_next/static/chunks/pages/_app-*.js` and update the regex in `fotmob-auth.js → extract`. A 403 with a `TURNSTILE_*` code means FotMob wants its browser check again: that's what Sync is for (`src/fotmob-pass.js`); `http.js` sends synced requests through that session. Don't try to automate the check.
- **Trophy art** lives in `src/renderer/trophies/<key>.webp` and is mapped by FotMob competition id and ESPN slug in `ui.js → TROPHY`. Map by id, not name (FotMob's "Bundesliga" id 38 is Austria's). Competitions without art get a gold cup icon.
- **The live widget** is `src/widget.js` (window) and `src/renderer/widget.js` (page). It uses the same `data:day` call and cache as Matchday, so it costs no extra requests while the main window is open. Its state (open, pinned, filter, position) is `widget` in settings.json.
- No native modules and no runtime npm dependencies, so nothing special for Windows cross-builds.

## Testing

- `npm test`: quick Node checks, no network.
- `TOUCHLINE_USER_DATA=/tmp/tl-test npm start` gives a clean settings and cache folder.
- `TOUCHLINE_FOTMOB_OFF=1` keeps everything on ESPN even when synced (the E2E run uses it).
- Screenshots of every page (Linux): `TOUCHLINE_E2E=/tmp/shots TOUCHLINE_USER_DATA=/tmp/tl-e2e xvfb-run -a -s "-screen 0 1440x960x24" npx electron . --no-sandbox`. `TOUCHLINE_E2E_ONLY=<regex>` limits it to some steps. On a Mac, the same command without `xvfb-run` works.

- **Atoll uses this data layer too.** `apps/atoll/src/touchline/vendor` is a copy of `http.js`, `cache.js`, `normalize.js`, `espn.js` and `fotmob-auth.js`. After changing any of them, run `npm run sync-touchline` in `apps/atoll` and bump Atoll's version (Atoll's `npm test` fails while the copies differ), or tell the Utility Package chat. Since Atoll 0.2.4 its live match reads ESPN through `espn.js`, so a change to ESPN shapes reaches it too.
