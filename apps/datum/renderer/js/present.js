// Datum - Present: dashboards full screen and live, for a TV on the wall or a meeting. Optionally rotates through
// several dashboards; online sources behind them refresh at least every 5 minutes while presenting.
(function () {
  const P = (D.present = { on: false });
  const h = D.h;
  let st = null;

  P.sourceIds = () => (st ? [...new Set(st.ids.flatMap((id) => ((D.sheet(id) || {}).sources || [])))] : []);

  P.start = (sheet) => {
    const dashes = D.project().sheets.filter((s) => s.type === 'dash');
    const pick = new Set([sheet.id]);
    let every = 0, live = true;
    const list = h('div', { class: 'dash-checks col' }, dashes.map((d) => {
      const c = h('input', { type: 'checkbox' }); c.checked = pick.has(d.id);
      c.addEventListener('change', () => { if (c.checked) pick.add(d.id); else pick.delete(d.id); });
      return h('label', { class: 'chk' }, c, h('span', null, d.name));
    }));
    const sel = h('select', { class: 'input' }, [[0, 'Stay on one'], [20, 'Every 20 seconds'], [30, 'Every 30 seconds'], [60, 'Every minute'], [120, 'Every 2 minutes'], [300, 'Every 5 minutes']].map(([v, l]) => h('option', { value: v }, l)));
    sel.addEventListener('change', () => { every = +sel.value; });
    const lv = h('input', { type: 'checkbox' }); lv.checked = true; lv.addEventListener('change', () => { live = lv.checked; });
    D.modal({ title: 'Present', width: 520,
      body: h('div', { class: 'src-dlg' },
        h('p', { class: 'muted small' }, 'Full screen with nothing but the dashboards. Press Esc to stop. On a TV: leave Datum presenting on the computer plugged into it.'),
        h('div', { class: 'field' }, h('label', null, 'Dashboards'), list),
        h('div', { class: 'row2' }, h('div', { class: 'field' }, h('label', null, 'Switch'), sel), h('div', { class: 'field' }, h('label', null, 'Data'), h('label', { class: 'chk' }, lv, h('span', null, 'Keep it live (refresh web, API and Lumen sources at least every 5 minutes)'))))),
      actions: [{ label: 'Cancel' }, { label: 'Start', primary: true, onClick: () => { const ids = dashes.filter((d) => pick.has(d.id)).map((d) => d.id); if (!ids.length) return false; setTimeout(() => enter(ids, every, live), 0); } }] });
  };

  function enter(ids, every, live) {
    st = { ids, every, live, i: Math.max(0, ids.indexOf(D.active() && D.active().id)), prev: D.active() && D.active().id };
    P.on = live;
    document.body.classList.add('presenting');
    if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    const dots = h('div', { class: 'pres-dots' });
    const clock = h('span', { class: 'pres-clock' });
    const bar = h('div', { class: 'pres-bar' }, dots, clock, h('button', { class: 'icon-btn ghost', title: 'Stop presenting (Esc)', html: D.icon('x', 16), onclick: () => P.stop() }));
    const prog = h('div', { class: 'pres-prog' }, h('i'));
    document.body.append(bar, prog);
    st.bar = bar; st.prog = prog;
    const show = () => {
      D.app.activate(ids[st.i], true);
      dots.innerHTML = '';
      if (ids.length > 1) ids.forEach((id, k) => dots.append(h('button', { class: k === st.i ? 'on' : '', title: (D.sheet(id) || {}).name, onclick: () => { st.i = k; show(); restart(); } })));
      dots.append(h('span', null, (D.sheet(ids[st.i]) || {}).name));
    };
    const restart = () => {
      clearInterval(st.rot);
      prog.firstChild.style.transition = 'none'; prog.firstChild.style.width = '0';
      if (!every || ids.length < 2) return;
      requestAnimationFrame(() => { prog.firstChild.style.transition = `width ${every}s linear`; prog.firstChild.style.width = '100%'; });
      st.rot = setInterval(() => { st.i = (st.i + 1) % ids.length; show(); restart(); }, every * 1000);
    };
    const tickClock = () => { clock.textContent = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
    tickClock(); st.clock = setInterval(tickClock, 15000);
    // the bar shows while the mouse moves, then gets out of the way
    st.move = () => { bar.classList.add('show'); clearTimeout(st.hide); st.hide = setTimeout(() => bar.classList.remove('show'), 2500); };
    st.key = (e) => { if (e.key === 'Escape') { e.preventDefault(); P.stop(); } if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { st.i = (st.i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length; show(); restart(); } };
    st.fs = () => { if (!document.fullscreenElement && st) P.stop(); };
    document.addEventListener('mousemove', st.move);
    document.addEventListener('keydown', st.key, true);
    setTimeout(() => document.addEventListener('fullscreenchange', st.fs), 800);
    // a dashboard taller than the screen drifts slowly down and back up, pausing at each end
    let dir = 1, hold = 80;
    st.scroll = setInterval(() => {
      const sc = document.querySelector('.db-scroll');
      if (!sc || sc.scrollHeight - sc.clientHeight < 8) return;
      if (hold > 0) { hold--; return; }
      sc.scrollTop += dir * 1.2;
      if ((dir > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1) || (dir < 0 && sc.scrollTop <= 0)) { dir = -dir; hold = 80; }
    }, 40);
    show(); restart(); st.move();
    if (live) setTimeout(() => D.sources.tick(true), 300);
  }

  P.stop = () => {
    if (!st) return;
    clearInterval(st.rot); clearInterval(st.clock); clearInterval(st.scroll); clearTimeout(st.hide);
    document.removeEventListener('mousemove', st.move);
    document.removeEventListener('keydown', st.key, true);
    document.removeEventListener('fullscreenchange', st.fs);
    st.bar.remove(); st.prog.remove();
    document.body.classList.remove('presenting');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    st = null; P.on = false;
    D.app.renderAll();
  };
})();
