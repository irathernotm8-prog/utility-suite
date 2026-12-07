# Slipway: handoff for the Slipway chat

Slipway publishes Utility Suite updates from any Mac. It's a window over `./utility check`, `sync` and `publish`: it shows what's ready, bumps versions, writes "What's new" notes, runs the safety checks and publishes with a live log. It lives in `apps/slipway` inside `~/Downloads/Utility Package`. **Mac only** (`"platforms": ["mac"]` in `suite.json`), because Mac builds need a Mac.

## Working on it

```bash
cd ~/Downloads/Utility\ Package/apps/slipway
npm install
npm start
npm test
```

To ship a change, bump `version` in `package.json` (or use Slipway itself), then `./utility note slipway "what changed"` and `./utility publish`. Pull before starting work. Stay inside `apps/slipway`.

## The safety rules live in the build tool, not in Slipway

`tools/utility.mjs` (owned by the Utility Package chat) does every check, so the Terminal and Slipway behave the same. Slipway only reads `./utility check --json` and runs the commands. **Don't re-implement a check in the app**; ask the Utility Package chat to change the tool. What `publish` does before building anything:

1. **Sync:** fetches GitHub. Only behind → fast-forward. Both sides have commits and nothing is uncommitted → rebase this Mac's commits on top; on a conflict it aborts and changes nothing. Behind with uncommitted edits to the same files → stops and lists them.
2. **Checks:** Node, npm, git, GitHub sign-in, repo connected, and per app: `behind` (GitHub has a newer version than this Mac), `clash` (this version is already published for the other OS from different source), `unbumped` (source changed since the published version but the version didn't go up; warning only), missing "What's new" note (warning).
3. **Lock:** writes `publish-lock.json` on the `packages` release (machine, user, apps, start time, a random token), re-reads it to make sure it won, and deletes it when done (even on failure). A lock from another Mac blocks publishing; one older than 3 hours is stale and gets replaced. `./utility unlock` (Slipway's **Clear lock…**) removes one left by a crash.
4. **After uploading:** commits and pushes. A rejected push retries once after `git pull --rebase --autostash`, then fails loudly instead of silently.

Source fingerprints: each catalog entry now carries `source`, a 16-character hash of the app's files (git-tracked plus untracked-but-not-ignored, minus the suite excludes). Entries published before this change have none, so `unbumped` and `clash` start working from each app's next publish.

## Code map

- `src/repo.js`: finds the folder (saved choice, else `~/Downloads/Utility Package`), borrows the login shell's PATH (Finder-launched apps don't get Homebrew), runs the tool with `NO_COLOR=1`, edits versions (`package.json` by regex so formatting stays; `package-lock.json` top-level and `packages[""]`), reads `CHANGELOG.md` notes, publish history from `git log --grep=^Publish:`, clones the repo for a new Mac.
- `src/main.js`: window and IPC. One tool run at a time; closing during a publish asks first.
- `src/renderer/`: Concourse's look, a departures board. `board.css` and `flap.js` are **copies of Concourse's** (`apps/concourse/src/renderer/`), so keep them in step by hand; `app.css` is Slipway's layout and `icons.js` its line icons. Rail (Board, Log, Sync, Folder), a split-flap clock, a hero that says READY n/n, HOLD or NO DEPARTURES with Dry run and Publish, the **Departures** board (tick boxes choose `--apps`; status flaps READY, NEW, PUBLISHED, EDITED, NOT BUMPED, BEHIND, CLASH), **Pre-flight** (lamp dots with fix buttons: Sync now, Set up GitHub, Clear lock…, Commit when both sides have commits and there are edits), the **Gate** for one app (versions per OS, bump, notes, uncommitted files), a FINAL CALL sheet before publishing, a run board that slides up with the live log, and a ticker along the bottom. Re-checks when the window gets focus if the last check is over a minute old.
- Settings: `settings.json` in its app-data folder (just the chosen folder).

## State at first release (0.1.0)

- Built and driven on Linux under Xvfb against the real repo and against a fake two-Mac setup (bare git remote + `--local` feed folder): first publish, a stale Mac with overlapping uncommitted edits (stopped), diverged with a conflict (aborted cleanly), diverged without a conflict (combined), a fresh foreign lock (blocked), a stale lock (cleared), a version clash (blocked) and a rejected push (loud failure). `npm test`: version bump/set, lockfile, changelog parsing.
- **Not yet run on a real Mac.** Check first: the login-shell PATH lookup finds `node`, `npm` and `gh`; **Set up GitHub** opens `Set Up GitHub.command` in Terminal; a real `publish` takes and releases the lock on GitHub (`gh release download --output -` and `gh release delete-asset`).
