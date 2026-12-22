// Touchline — Settings: look, start page, alerts, saved data and sources.
(() => {
  const { esc } = UI;
  const Views = (window.Views = window.Views || {});

  Views.settings = {
    async render(el, _p, ctx) {
      const s = UI.store;
      const sw = (key, on) => `<button class="switch ${on ? 'on' : ''}" data-alert="${key}" aria-pressed="${on}"></button>`;
      el.innerHTML = `
        <h1 style="margin-bottom:18px">Settings</h1>
        <div class="card" style="margin-bottom:16px">
          <div class="set-row"><div class="grow"><b>Appearance</b><small>Night is the default. System follows your computer.</small></div>${UI.seg([['dark', 'Night'], ['light', 'Day'], ['system', 'System']], s.theme, 'theme')}</div>
          <div class="set-row"><div class="grow"><b>Open to</b><small>The page Touchline shows when it starts.</small></div>${UI.seg([['today', 'Matchday'], ['following', 'Following'], ['leagues', 'Competitions']], s.startPage, 'start')}</div>
        </div>
        <h2 style="margin:22px 0 10px">Match alerts</h2>
        <div class="card" style="margin-bottom:16px">
          <div class="set-row"><div class="grow"><b>Alerts for teams you follow</b><small>Checks every minute while one of your teams is playing. ${s.following.teams.length ? `${s.following.teams.length} team${s.following.teams.length > 1 ? 's' : ''} followed.` : 'Follow a team to get alerts.'}</small></div>${sw('enabled', s.alerts.enabled)}</div>
          <div class="set-row"><div class="grow"><b>Kick-off</b></div>${sw('kickoff', s.alerts.kickoff)}</div>
          <div class="set-row"><div class="grow"><b>Goals</b></div>${sw('goals', s.alerts.goals)}</div>
          <div class="set-row"><div class="grow"><b>Red cards</b></div>${sw('redCards', s.alerts.redCards)}</div>
          <div class="set-row"><div class="grow"><b>Full-time</b></div>${sw('fulltime', s.alerts.fulltime)}</div>
        </div>
        <h2 style="margin:22px 0 10px">Saved data</h2>
        <div class="card" style="margin-bottom:16px">
          <div class="set-row"><div class="grow"><b>Offline copy</b><small id="cache-size">Everything you've opened is kept so it loads instantly and works offline. Finished matches and past seasons are kept for weeks; live data refreshes every 20–30 seconds.</small></div><button class="btn" id="clear">${icon('trash', 15)}Clear</button></div>
        </div>
        <h2 style="margin:22px 0 10px">Where the data comes from</h2>
        <div class="card" style="margin-bottom:16px">
          <div class="set-row"><div class="grow"><b>ESPN</b><small>The main source: scores and live events, lineups, match stats and commentary, tables and every past season's table, fixtures, squads, player careers and top scorers. Free and public.</small></div><span class="chip">Main source</span></div>
          <div class="set-row" id="fm-row"><div class="grow"><b>FotMob</b><small id="fm-text">Deeper data on top: shot maps with xG, player ratings, momentum, head-to-head and trophy cabinets. FotMob only answers a browser that has passed its check, so Sync opens fotmob.com in a normal window for you to pass it once. The pass lasts up to a week; Touchline then goes back to ESPN until you sync again.</small></div><span class="row" style="gap:8px;flex-shrink:0" id="fm-actions"></span></div>
          <div class="set-row"><div class="grow"><b>Wikidata</b><small>Historical club and international careers with appearances and goals, for players the other sources cover only partly.</small></div><span class="chip">History</span></div>
        </div>
        <p class="muted small">Touchline ${esc(UI.info.version)} · times shown in ${esc(UI.info.tz)}</p>`;

      UI.onSeg(el, 'theme', async (v) => { UI.store = await window.tl.store.set({ theme: v }); const info = await window.tl.app.info(); UI.applyTheme(info.dark); });
      UI.onSeg(el, 'start', async (v) => { UI.store = await window.tl.store.set({ startPage: v }); });
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-alert]');
        if (!a) return;
        const k = a.dataset.alert;
        const alerts = { ...UI.store.alerts, [k]: !UI.store.alerts[k] };
        UI.store = await window.tl.store.set({ alerts });
        a.classList.toggle('on', alerts[k]);
      });
      UI.$('#clear', el).onclick = async () => { await window.tl.data.cacheClear(); UI.toast('Cleared saved data'); size(); };
      const size = async () => {
        const c = await window.tl.data.cacheInfo();
        if (!ctx.alive()) return;
        UI.$('#cache-size', el).textContent = `${(c.bytes / 1048576).toFixed(1)} MB saved (${c.data.files.toLocaleString()} pages, ${c.images.files.toLocaleString()} images). Finished matches and past seasons are kept for weeks; live data refreshes every 20–30 seconds.`;
      };
      size();
      const fmRow = async () => {
        const st = await window.tl.fotmob.status();
        if (!ctx.alive()) return;
        const box = UI.$('#fm-actions', el);
        const until = st.valid ? new Date(st.expiresAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
        box.innerHTML = st.valid
          ? `<span class="chip on">Synced · until ${esc(until)}</span><button class="btn" data-sync>${icon('sync', 15)}Sync again</button><button class="btn" id="fm-off">Disconnect</button>`
          : `<span class="chip">${st.rejected ? 'FotMob asked again' : 'Not synced'}</span><button class="btn primary" data-sync>${icon('sync', 15)}Sync with FotMob</button>`;
        const off = UI.$('#fm-off', box);
        if (off) off.onclick = async () => { await window.tl.fotmob.disconnect(); UI.toast('Disconnected from FotMob · using ESPN'); fmRow(); };
      };
      fmRow();
      ctx.onCleanup(window.tl.fotmob.onChange(() => fmRow()));
    }
  };
})();
