# Touchline

Football scores, tables, match stats, squads and player histories for every league and every season. Touchline is the desktop successor to the Football Hub site: same competitions, but live data instead of hand-maintained JSON, so nothing needs reworking when a new season starts.

Since 0.3 the data comes from **ESPN**, with **FotMob** on top whenever you've synced (the **Sync FotMob** button in the title bar; see Data sources).

## What it does

- **Matchday**: every match on any day, grouped by competition, with your competitions first. Live minute and score, red cards, a date strip and calendar, a filter box, a Live-only toggle, and "Your teams today" cards. Refreshes every 30 seconds while anything is live.
- **Competitions**: everything ESPN covers (about 220 competitions by country; 300+ from FotMob while synced). Star any to follow it; set their order for Matchday and the sidebar.
- **A competition**: table with qualification colours, group tables, fixtures by week, top scorers and assists (full ranked lists), and a roll of honour built from about 24 past seasons' final tables. **Any past season** from the season picker. While synced with FotMob: home/away/form/xG tables, knockout brackets, ~45 stat leader lists and honours back to the first season.
- **A match**: score, scorers, venue and attendance; timeline (goals with assists, cards, subs); lineups on a pitch with events and subs; team stats (possession, shots, passes, crosses, tackles, discipline); live text commentary; form going in; the league table with both teams highlighted. Live matches refresh every 20 seconds. While synced with FotMob: ratings, momentum, xG, shot map and head-to-head. Tabs with nothing in them are hidden.
- **A team**: next match, recent results, upcoming fixtures, mini table, top players, venue; every fixture across competitions; squad with ratings and injuries; and, from FotMob while synced, trophy cabinet, league finishes by season and managers.
- **A player**: profile, this season's numbers, recent matches, season-by-season club career with per-competition apps, goals and assists, and the **historical record from Wikidata** (every club spell with appearances and goals). While synced with FotMob: ratings, market value, deep per-season stats with percentiles and shot maps, and trophies.
- **XI Builder**: eight formations; pick from search (anyone, current or past) or a squad; save as many XIs as you like; copy as text.
- **Following**: your teams (form, last and next match), players and competitions.
- **Live widget** (⌘⇧L / Ctrl+Shift+L, or the picture-in-picture button in the title bar): a small floating window with the day's scores for your competitions and teams. Live matches first, goal flashes, All / Live / My teams filters, day arrows, pin on top. Click a match to open it in Touchline. It remembers its spot and reopens on launch.
- **Trophy art**: the Football Hub trophy images in team trophy cabinets (with a shelf of the club's major wins), player trophies and competition headers.
- **Alerts**: notifications for kick-off, goals, red cards and full-time for teams you follow.
- **Search** (⌘K / Ctrl K or /): players, teams and competitions.
- **Offline**: everything you open is saved. If the network drops, Touchline shows the saved copy and says when it's from. If a FotMob pass runs out or FotMob asks for its check again, everything carries on from ESPN.

## Why it won't need reworking each season

Football Hub stored fixtures, squads and title histories as files per competition and season, plus updater scripts with season strings and expected match counts. Touchline stores none of that:

- Competitions are ESPN slugs like `eng.1` (`store.js → DEFAULT_LEAGUES`, which keeps each one's FotMob id as `alt`). Seasons come from the competition itself, and "current" is whatever the source calls latest.
- Squads, fixtures, tables and honours are fetched when you open a page and cached with lifetimes that suit them (`src/data/index.js`).
- Promoted and relegated clubs, new formats (the 36-team Champions League, a 48-team World Cup) and new competitions simply appear.

There is no curated data left (the Hall of Fame was removed in 0.3).

## Data sources

| Source | Used for | Notes |
|---|---|---|
| ESPN (`site.api.espn.com`, `site.web.api.espn.com`) | Main source for everything | Public, no account. Mapped in `src/data/espn.js`. |
| FotMob (`www.fotmob.com/api/data/…`) | Deeper data while synced | Since Dec 2026 FotMob only answers a browser that has passed its Cloudflare check. **Sync FotMob** opens fotmob.com in a normal window (its own browser session); you pass the check there and FotMob issues a pass (cookie) for that session, good for up to 7 days. Touchline then sends FotMob requests from that session, signed as before (`src/data/fotmob-auth.js`). When the pass ends or FotMob asks again, it goes back to ESPN. Touchline never tries to pass the check itself. |
| Wikidata (`query.wikidata.org`) | Historical careers | Club and national-team spells with apps and goals. |

**IDs say where they came from**: ESPN teams, players and matches are `e123`; ESPN competitions are slugs (`eng.1`, `uefa.champions`); plain numbers are FotMob's. A FotMob page opened without a pass shows a Sync button.

## Code map

```
src/main.js            window, menu, IPC (data:*, store:*, app:*)
src/preload.js         window.tl bridge (the window has no Node or network)
src/store.js           settings.json: theme, follows, alerts, saved XIs
src/alerts.js          match notifications for followed teams
src/widget.js          the live widget window (bounds, pin, reopen on launch)
src/fotmob-pass.js     Sync with FotMob: the sync window, its session and pass
src/data/http.js       requests: timeouts, retries, per-host pacing, gzip
src/data/fotmob-auth.js  signs FotMob API requests; refreshes keys from fotmob.com
src/data/cache.js      disk cache with lifetimes and offline fallback
src/data/espn.js       ESPN payloads → Touchline shapes (main source; tested)
src/data/normalize.js  FotMob payloads → Touchline shapes (pure; tested)
src/data/index.js      the data API: routing by id, lifetimes, fallbacks, SCHEMA version
src/data/wikidata.js   career history
src/data/images.js     tl-img:// protocol: crests and photos cached on disk
src/renderer/          index.html, styles.css, ui.js (helpers), charts.js (SVG),
                       app.js (shell, router, clicks), palette.js (search),
                       views/*.js (one file per page), widget.html + widget.js,
                       trophies/*.webp, fonts/
build/icon.png         app icon (build/make-icon.py regenerates it)
test/run.js            npm test: ESPN and FotMob mapping, follows, sync pass, cache, Wikidata
test/fixtures/         saved ESPN (espn-*) and FotMob responses (gzipped)
test/e2e/              drives every page in the real window and screenshots it
```
