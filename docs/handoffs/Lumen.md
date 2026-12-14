# Lumen — handoff

**What it is:** Electron (Mac + Windows) personal ads and analytics dashboard, part of the Utility Package. v0.9.0.

## State at first commit
- Built and unit-tested in a Linux VM on Node 22 (6 tests, `npm test`). The Electron window has NOT been launched yet.
- Meta connector is written against the Graph API insights docs but has never seen a live token.
- Ask Lumen is untested against the real Anthropic API.
- `node:sqlite` is used for storage; confirm Electron 44's bundled Node has it on first launch. If not, swap `src/db.js` for better-sqlite3 (same API surface used).

## First-launch checklist
1. `cd apps/lumen && npm install && npm start` — demo workspace should show KPIs, chart, campaign table.
2. Toggle theme in Settings; check light and dark, and the Windows title bar overlay colour (fixed dark, not theme-aware yet).
3. Sources → connect Meta with a real token; compare spend with Ads Manager for the same dates.
4. Settings → add Anthropic key; open Ask and try a question.

## Design decisions
- Renderer has no network (CSP `connect-src 'none'`); all calls happen in main.
- Secrets encrypted with safeStorage; renderer only sees "saved / not saved".
- Facts table keyed (workspace, source, campaign, date), so re-syncing is idempotent.
- Deltas compare the window with the equal-length window just before it.

## Roadmap
GA4, Google Ads, YouTube, Salesforce reports and Marketing Cloud; AI-assisted campaign drafts created PAUSED with explicit approval; GPT image generation; theme-aware Windows title bar.

## Shipping
Bump `version` in package.json, then `./utility publish` per PORTING docs.


## 0.2.0 (this pass)
- Meta pinned to Graph API v26.0 (`API_VERSION` in `src/connectors/meta.js`; bump when Meta ships a new one). Fixes the "deprecated version" warning.
- New connectors, all unit-tested with mocked HTTP only and NOT yet run against live accounts: Google Ads (REST/GAQL, default v24), GA4 (Data API v1beta), YouTube (Data + Analytics APIs), Salesforce reports (client-credentials flow, picks the newest API version itself).
- Google sign-in (`src/google-auth.js`): PKCE + loopback listener on 127.0.0.1 with a client the user creates once; refresh token stored encrypted. One sign-in covers GA4, Google Ads and YouTube.
- AI providers (`src/ai.js`): Anthropic key, signed-in Claude Code CLI, signed-in Codex CLI. CLIs run through a login shell with read-only flags and the prompt on stdin. Subscription logins are never handled by Lumen itself.
- Storage: `series` (daily metric by dimension) and `snapshots` (latest report tables) beside `facts`. Overview totals only count ad sources (`AD_SOURCES` in `src/db.js`), so GA4/YouTube/Salesforce never inflate spend or conversions.
- UI: Analytics view (GA4, YouTube, Salesforce, plus GA4-vs-ad-platform campaign check), Guide (tutorials in `src/renderer/guide.js`), Edit button on sources, Sync all, AI provider settings.

## Unverified in 0.2.0
- Every live API call (Google Ads version number, GA4 metric names, YouTube Analytics metrics, Salesforce report parsing for matrix reports).
- `claude -p` / `codex exec` flags: written from memory of the CLIs; if a CLI rejects a flag, adjust `askCli` in `src/ai.js`.
- Google OAuth consent screen must be set to Production or the sign-in dies after 7 days.

## Next
Post and ad management (approval queue, paused drafts), social calendar, SFMC.


## 0.3.0 (posting + calendar)
- Calendar tab: month view, composer, drafts / scheduled / posted / needs-attention lists, AI caption drafts (3 options, never auto-posted).
- `src/publisher.js`: Facebook Page posts (text, link, photo), Instagram single-photo posts (container → status poll → publish), Page-token discovery, native scheduling, cancel, verify.
- `src/posts.js`: lifecycle + minute scheduler. Facebook posts 10 min to 30 days ahead are handed to Meta (published even if Lumen is closed). Everything else is held by Lumen; more than an hour overdue is marked Missed rather than posting late.
- New source: "Facebook & Instagram posting" (`meta-pages`): Page ID + a token with pages_manage_posts, pages_read_engagement, pages_show_list, instagram_basic, instagram_content_publish.
- Google and Salesforce sources are tucked under "More sources" in Sources (advanced setup). Code unchanged.
- Local photos are converted to JPEG and stored in the app's media folder; for Instagram a hidden unpublished copy is uploaded to the Page to get a public URL (best-effort; a public image URL field is the fallback).

## Unverified in 0.3.0
- Every live posting call. Test with a throwaway post (Facebook first, then Instagram) before relying on it.
- Instagram image URL via the Page-hosted copy (`images[0].source`).
- Whether Meta's photo-node `is_published` check works for scheduled photo posts; if not the post shows "due, check Facebook" after 30 minutes.
- Instagram scheduling is Lumen-side only (the API has no scheduling parameter). Lumen must be open at post time.

## Next
Ad management (approval queue, paused drafts, budget/pause), videos/Reels/Stories, carousels, post insights, SFMC.

## 0.4.0 (date range, rename fix, ads manager)
- Date range: shared picker (presets + custom) on Overview, Analytics and Ads; `localToday()` is the local calendar day; `summary()` returns `earliestData`.
- Workspace rename: Electron has no `window.prompt()`, so rename is now inline in Settings.
- Ads manager (`src/ads.js` API calls, `src/adsmgr.js` rules): campaign/ad set/ad tree with insights, on/off, rename, daily budget, end date, duplicate (paused), archive, Activity log with Undo, New campaign wizard (Traffic, Leads with Pixel, Awareness) with AI draft.
- Safety: nothing is created active; turning on needs confirmation; daily budget ceiling (Settings, default 500); typed confirm for large budget jumps; every change logged with before/after.
- Needs the Meta token to have `ads_management`, and the system user to have "Manage campaigns" on the ad account.
- Not supported: lifetime budgets, bid caps, saved audiences, lead forms, video/carousel creatives, other objectives.

## Unverified in 0.4.0
- All live Meta write calls (campaign/ad set/creative/ad creation payloads, `/copies`, adimages, status/budget updates) are tested only against mocks. Try a throwaway paused campaign first.
- Zero-decimal currency list (JPY, KRW, VND, CLP, PYG, ISK, UGX) is from memory.
- UI verified in a mocked browser only, not in Electron on Windows.

## 0.4.1 (preview and edit existing ads)
- Click an ad (or ⋯ → Preview & edit): Facebook/Instagram mockup that updates as you type; edit text, headline, description, link, button, photo. Meta creatives are immutable, so a save creates a new creative and repoints the ad (back into review). Undo in Activity repoints to the old creative.
- "Meta's exact preview" uses `/{ad}/previews` and opens the returned URL in the browser (the app CSP blocks iframes).
- Read-only (with explanation): boosted-post ads, flexible/dynamic creative, carousels, video.
- Unverified live: creative edit payload (object_story_spec round-trip), `/previews` response shape, image CDN fetch for the mockup.

## 0.5.0 (Overview: Meta ads in depth)
- New section on Overview (shown when a Meta source exists): up to 22 metric tiles with previous-period deltas and sparklines (spend, impressions, reach, frequency, link clicks, CTR, CPC, CPM, results, cost/result, result rate, landing page views, engagement, reactions/comments/shares/saves, video views), a trend chart with pickable bars/line metrics, and breakdown tabs: age×gender heat grid, placement, device, region, time of day, campaigns, ads (sortable, "Copy table" as TSV).
- Live from Meta Insights (`src/insights.js`, read-only, 60s cache, Refresh button). Needs only ads_read. A failing breakdown degrades to a warning, not an error.
- Unverified live: breakdown combinations (`publisher_platform,platform_position`, hourly breakdown), action-type names for engagement/landing views, "Results" follows the Meta source's result-actions setting.

## 0.6.0 (Overview: wide layout + more data)
- Overview uses the full window width (`.wrap.xl`, max 1760px) with a right sidebar that stacks under 1280px: Funnel (impressions → link clicks → landing views → results), Video retention (plays, 25/50/75/95%, ThruPlays), Top ads, Page & Instagram (followers, recent posts with engagement, `src/organic.js`), and After the click (GA4 sessions/key events/revenue + channels, YouTube views/watch hours from synced data).
- New breakdown tabs: Day of week, Ad sets, Conversions (every Meta action type with count, cost, value), Ad quality (quality/engagement/conversion rankings).
- Insights now also request unique/outbound clicks and video fields; rankings are a separate query so a failure only warns.
- Unverified live: organic needs `pages_read_engagement` (+ `instagram_basic`) on the posting token; ranking fields only appear after ~500 impressions; video field names; IG media thumbnails via cdninstagram.
- Google Ads / Salesforce live detail not expanded; they still feed the existing source totals and Analytics.

## 0.7.0 (GA4 in depth, top ads by any metric)
- New Overview section "Website traffic · Google Analytics" (live, `src/ga4live.js`, read-only, 2 min cache): tiles with deltas (sessions, users, new users, new share, engaged, engagement rate, key events, key event rate, revenue, page views, avg session, bounce), trend with pickable metrics, new-vs-returning bar, and tabs for Channels, Cities, Regions, Source/medium, Campaigns, Landing pages, Devices, Key events (by event name and by channel). "All traffic / New users" switch changes the columns; for channels it uses `newVsReturning` to show new-visitor sessions and key events.
- Sidebar channel list now shows new vs returning sessions, new users and key events per channel.
- Top ads can be ranked by 16 metrics (clicks, CPC, CTR, CPM, cost/result…); lower-is-better metrics ignore ads under 500 impressions.
- Live GA4 reports do not depend on Sync. Needs the Google sign-in (analytics.readonly) already used by the GA4 source.
- Unverified live: GA4 dimension/metric combinations (`city,region`, `sessionDefaultChannelGroup,newVsReturning`, key-event metric filter), revenue shown in $ regardless of property currency.

## 0.8.0 (Inbox: Messenger + Instagram DMs, approve before send)
- New **Inbox** tab (rail, between Calendar and Analytics) with a red badge counting people waiting on a reply. Conversation list (All / Messenger / Instagram, Everything / Needs reply, Load more), thread view, composer, "Open in Meta ↗" to Business Suite's inbox.
- **Nothing is ever sent automatically.** The only send path is the "Approve & send" button → a confirm sheet showing the recipient and exact text → `inbox:send`, which refuses unless `approved: true`. AI only fills the text box. No scheduler, poller or plugin can send.
- `src/inbox.js` (Graph API, injected fetch): `GET /{page}/conversations?platform=messenger|instagram` (fields `participants,updated_time,messages.limit(1){…}`), `GET /{conversation}?fields=participants,messages.limit(20){…}` (Meta only returns details of the latest 20; retries without `attachments` if that field is rejected), `POST /{page}/messages`.
- Reply windows (`windowState`): under 24h after the customer's last message → `messaging_type=RESPONSE`; 24h–7 days → `MESSAGE_TAG` + `HUMAN_AGENT` (allowed because a person approves every reply); after 7 days Lumen refuses and the composer is disabled. `inbox:send` re-reads the thread right before sending, so the window and recipient are always fresh. Length checks: Messenger 2,000 characters, Instagram 1,000 UTF-8 bytes.
- AI drafts (`ai.replyDraft`): uses the workspace's **Reply notes** (Inbox → Reply notes, setting `inbox.notes.<ws>`) and the last 12 messages only; returns `{reply, needsHuman, reason}`. Flags anything the notes don't cover, plus billing, outages, cancellations, complaints. Customer text is treated as untrusted data in the prompt. Works with all three AI providers (API key, Claude CLI, Codex CLI). Optional per-draft "note for the AI".
- Storage: `inbox_drafts` (one draft per conversation, autosaved as you type) and `inbox_sent` (every send, including refused ones with Meta's error); both removed with the workspace. Inbox → Sent shows the log.
- Background check every 2 minutes for the active workspace while Lumen is open (15 min back-off after an error); list cache 30 s, Page context cache 10 min (cleared when a source is edited).
- Token: the existing "Facebook & Instagram posting" source, re-generated with `pages_messaging`, `pages_manage_metadata`, `instagram_manage_messages` added (Guide → Inbox). The system user needs the Messages task on the Page, and the Instagram account needs Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages.
- 7 new tests (36 total). UI checked in a mocked browser (dark and light, confirm sheet, closed window).

## Unverified in 0.8.0
- Every live messaging call. Test by messaging the Page from a personal account, then reply from Lumen (Messenger first, then Instagram).
- Whether HUMAN_AGENT sends need the Human Agent feature approved in App Review for this app; in Development mode with your own Page it may just work. If Meta rejects tagged sends, replies within 24h still work.
- `messages.limit(1){…}` nested field on the Instagram conversations list, and IG participants returning `username`.
- Business Suite inbox deep link (`/latest/inbox/all?asset_id=`).
- Not supported: photos/attachments in replies, story replies content, comments (only DMs), webhooks (Lumen must be open to notice new messages), Click-to-Messenger ads' longer 7-day standard window (treated as the normal 24h + Human Agent).

## Next
Claude/Codex plugin (MCP) that can read the inbox and write drafts into Lumen for approval (never send); saved reply snippets; comment replies.

## 0.8.1 (AI CLIs found where they really are)
- Fix: "isn't installed on your computer" when Claude/Codex were installed. Lumen used to run `claude`/`codex` by name through a login shell, so it only found them on the login PATH. On Bilal's MacBook Air neither is on PATH: Codex lives inside the ChatGPT app (`/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`, signed in through the app, `~/.codex/auth.json` auth_mode chatgpt) and Claude Code only inside the Claude app (`~/Library/Application Support/Claude/claude-code/<ver>/<build>/claude.app/Contents/MacOS/claude`), which answers "Not logged in · Please run /login" to other apps.
- `resolveCli` (src/ai.js) looks in order: a path set in Settings → AI ("Where it is"), Terminal's PATH (read once from `$SHELL -ilc`, so .zshrc counts), the usual install folders (~/.local/bin, ~/.claude/local, ~/.npm-global/bin, ~/.bun/bin, ~/.volta/bin, ~/Library/pnpm, Homebrew, /usr/local/bin, nvm), then the copy inside the ChatGPT/Codex app, then the newest copy inside the Claude app. A real install beats an app copy. The binary is run directly by full path, with its own folder on PATH (for `#!/usr/bin/env node` installs).
- Check install now says where it found the CLI and shows the real error (not signed in, needs Node, failed with output) instead of always "not installed". Claude's not-signed-in message gives the one-time fix: `curl -fsSL https://claude.ai/install.sh | bash`, then `claude` to sign in.
- Settings → AI: new optional "Where it is" path (`cliPath.<provider>` setting). Guide → AI rewritten.
- 1 new test (37 total).
- Unverified: Windows locations of the app-bundled CLIs (ChatGPT/Codex under %LOCALAPPDATA%\Programs, Claude under %APPDATA%\Claude\claude-code) are guesses; the Settings path covers it if they're wrong.

## 0.8.2 (Claude "not logged in" when it is)
- Reported on the Mac mini: Lumen said Claude Code wasn't signed in although it was. Two causes this release covers: (1) Lumen used the first copy it found, which can be the Claude app's own copy (signed in only for the app) instead of your signed-in install; (2) CLIs launched from an app opened from the Dock miss everything exported in .zshrc/.zprofile (a token, CLAUDE_CONFIG_DIR, API keys).
- `resolveAll` lists every copy (Settings path, Terminal PATH, install folders, newest copy inside the ChatGPT/Claude app; same file via a symlink listed once). `askCli` tries them in order and falls through when one isn't signed in or can't run; if all fail, the error lists each copy tried and why.
- The CLI now gets the whole Terminal environment (`$SHELL -ilc 'env -0'`, read once, minus shell bookkeeping vars), not just PATH.
- Check install lists every copy found. Only the newest version folder inside the Claude app is considered.
- Not diagnosed live on the Mac mini (only the MacBook Air was linked to the session). If it still fails, the error now says which copy was used; run `claude -p "say OK"` in Terminal on that Mac to compare.

## 0.8.3 (sending blocked until App Review → Copy & open in Meta)
- Live finding: sending to a real customer fails with "Cannot message users who are not admins, developers or testers of the app until pages_messaging permission is reviewed and the app is live." Lumen's Meta app is in Development mode, so Meta only allows messages to people with a role on the app. Reading conversations and AI drafts work; sending to the public needs App Review of `pages_messaging` (+ `instagram_manage_messages`, and the Human Agent feature for 24h–7d replies), Business Verification, and the app switched to Live.
- `inbox.js` turns that refusal into a plain message (`err.review`). After it happens once, the workspace's `inbox.copyMode.<ws>` setting makes **Copy & open in Meta** the main button (Approve & send stays as a secondary button; a successful send turns copy mode off).
- **Copy & open in Meta** (`inbox:copyOpen`): copies the approved reply to the clipboard (main process `clipboard`) and opens Business Suite's inbox for that conversation (`/latest/inbox/messenger|instagram_direct?asset_id=…&selected_item_id=<customer id>&mailbox_id=…&thread_type=…`; the conversation deep link is best effort, the Page inbox always opens). Logged in Sent as "copied to Meta".
- Guide → Inbox explains App Review. 1 new test (38 total).
- Unverified: whether Business Suite honours `selected_item_id` with a PSID/IGSID.

## 0.9.0 (real conversions, full width, customizable Overview, Google reviews, PDF, sturdier syncing)
**Conversions are now real conversions (`src/conversions.js`, new Conversions page in the rail).**
- Meta: action types are classified into conversion *families* (lead, registration, purchase, application, contact, schedule, subscribe, trial, custom conversion `custom:<id>`, custom pixel events) or non-conversions (clicks, landing page views, engagement, video, funnel steps like view_content/add_to_cart, messaging). Each family counts once per row: the roll-up type when Meta gives one, otherwise on-Meta + website (`familyCount`), so a lead reported as `lead`, `offsite_conversion.fb_pixel_lead` and `onsite_conversion.lead_grouped` is never double counted. Old behaviour took the max across *all* types, which under-counted mixed goals.
- Which families count (`metaPlan`): the connection's `resultActions` (family keys or action types; set on the Conversions page) wins; otherwise automatic = every conversion family an active/paused ad set optimizes for (`optimization_goal` + `promoted_object.custom_event_type` / `custom_conversion_id`), else the biggest conversion family seen. Plan cached 15 min (`fetchMetaPlan`, one `/adsets` call). Used by sync (facts), Overview insights and the Ads tree.
- Checks (`metaCheck`): two counted families of nearly equal size (same sign-up firing Lead + CompleteRegistration), conversions above link clicks or >60% of landing page views (event firing on page load), active ad sets optimizing for clicks/views/funnel steps, conversion families reported but not counted.
- GA4: key events from the Admin API (`analyticsadmin…/keyEvents`, cached 30 min). Automatic = key events minus browsing events (page_view, session_start, first_visit, user_engagement, scroll, click, file_download, form_start, video_*, view_item…), and generic `form_submit` only when nothing more specific exists. When filtering is needed, every keyEvents number (totals, daily, channels, cities…, and the synced series) is replaced by a second report filtered on `eventName` in the counted list (`patchKeyEvents` in connectors/ga4.js). Custom list = `countEvents`. Checks: browsing events marked as key events, an event firing in >50% of sessions, several counted events added up, once-per-event lead events.
- Google Ads: conversion actions via GAQL (`conversion_action`), per-action stats from `customer` segmented by `segments.conversion_action`. Primary actions in PAGE_VIEW / ENGAGEMENT / OUTBOUND_CLICK / GET_DIRECTIONS / ADD_TO_CART / BEGIN_CHECKOUT / DOWNLOAD / STORE_VISIT are subtracted from synced conversions (per campaign and day). `excludeActions`: blank = automatic, `none` = count every primary action, else IDs. Checks: such primaries, lead-type actions counting every conversion per click.
- `conv:set` writes the connection setting, clears caches and re-syncs that source in the background so stored history follows the new rule.

**Layout.** `.wrap` is fluid up to 2600px on every data page (Guide keeps `.wrap.narrow`); KPI rows and tile grids auto-fit; the sidebar is `clamp(340px,24vw,460px)`; Sources cards auto-fill. Charts redraw on window resize (`dailyChart` registry).

**Customize (Overview → Customize, `layout:get/set`, per workspace).** Show/hide and reorder main sections (headline numbers, daily trend + by source, Meta, GA4, Google reviews, campaigns) and sidebar cards (funnel, video, top ads, Page & Instagram, after the click); sidebar right/below/hidden; pick the headline numbers (10 to choose from incl. cost per click, conversion rate, value, ROAS) and the Meta and GA4 tiles (none ticked = automatic).

**Google reviews (`connectors/google-reviews.js`, category `reviews`, “Reputation” on Sources).** Places API (New) with an API key: names are resolved with `places:searchText`, details give rating, `userRatingCount` and up to 5 reviews. Each sync stores `review_rating`/`review_count` per location for the day (series) and the place as a snapshot. Overview card: average rating, total, new in the window (needs a stored count from before the window), per-location table, latest reviews. Business Profile API (all reviews, replies) needs Google's approval: not built.

**PDF export** (Overview, Analytics, Conversions → Export PDF): `report:pdf` → save dialog → `webContents.printToPDF` (Letter, landscape, footer with title and page numbers) → opens the file. Print CSS forces light colours, hides chrome, buttons and unselected tabs, stacks the sidebar under the main column, avoids breaking tiles/charts.

**More data.** Meta tiles: outbound clicks, unique clicks, cost per unique click, landing view rate, hook rate, hold rate, ThruPlays, cost per ThruPlay, cost per 1,000 reached. By source shows conversions and cost per conversion. Campaigns table: Copy table.

**Robustness.** `src/net.js` wraps every API call made from main: 45 s timeout, up to 3 retries with back-off (honours Retry-After) on network errors, 429/5xx and Meta transient codes (4, 17, 32, 613, 80000-series, `is_transient`). Only GETs and report POSTs (GA4 runReport, Google Ads search) retry; anything that changes something never does. Background sync of the active workspace every 30 min for sources older than 6 h (Settings → Syncing to turn off). Sources → Data health: last sync, errors, Meta token validity and expiry (`debug_token`), Google sign-in.
- 6 new tests (44 total). UI checked in a mocked browser at 1366 and 2200 px, light and dark, plus the print layout.

## Unverified in 0.9.0
- Live: `/adsets?fields=…promoted_object` plan and custom conversion names (`?ids=`), GA4 Admin `keyEvents` with the analytics.readonly scope, the `eventName` inListFilter report, Google Ads `primary_for_goal`/`counting_type` fields and `segments.conversion_action` on `campaign`, Places API (New) responses and billing, `debug_token` with a system-user token, Electron `printToPDF` footer template.
- Meta action-type names Lumen hasn't seen can land in “Other” (never counted). If a real conversion shows up there on the Conversions page, add its pattern to `classifyMeta`.
