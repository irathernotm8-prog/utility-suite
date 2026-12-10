// Desktops and Split View during a switch (macOS). Runs after the ordinary placing step:
//   1. make sure every display has as many desktops as the scene uses,
//   2. move each window onto its desktop, then visit that desktop to put it in place,
//   3. join Split View pairs (falling back to side by side if macOS won't join them),
//   4. go back to the desktop each display was showing when the scene was saved.
// Everything is checked against what WindowServer reports afterwards; nothing here is assumed to have worked.
'use strict';
const P = require('./plan');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} c
 *   platform, scene, plan, step(id,label,status,detail), snapshot() -> engine snapshot,
 *   assigned: Map(rule.id -> live window) from the placing step, place(ops) -> results,
 *   label(displayId) -> display name
 * @returns {{ moved, added, split, kept, problems: string[], homes: object }}
 */
async function arrangeSpaces(c) {
  const { platform, scene, plan, step } = c;
  const out = { moved: 0, added: 0, split: 0, kept: 0, problems: [] };
  const items = [];
  for (const a of scene.apps || []) for (const r of a.windows || []) items.push({ app: a, rule: r });
  const deskItems = items.filter((x) => x.rule.space && x.rule.space.n && x.rule.state !== 'minimized' && !(x.rule.group && x.rule.group.kind === 'split'));
  const groups = new Map();
  for (const x of items) if (x.rule.group && x.rule.group.kind === 'split') { if (!groups.has(x.rule.group.id)) groups.set(x.rule.group.id, []); groups.get(x.rule.group.id).push(x); }
  const splits = [...groups.values()].filter((g) => g.length >= 2);
  if (!deskItems.length && !splits.length) return null;

  step('spaces', 'Arranging desktops', 'run');
  let snap = await c.snapshot();
  if (!snap.spaces || !snap.spaces.length) { step('spaces', 'Couldn’t read your desktops', 'warn', 'Windows were placed on the desktop you’re on'); return out; }
  const primary = () => snap.displays.find((d) => d.primary) || snap.displays[0];
  const dispOf = (rule) => String((plan.displayMap[rule.display] || primary()).id);
  const ent = (d) => snap.spaces.find((e) => String(e.display) === String(d)) || (snap.spaces.length === 1 && snap.spaces[0].shared ? snap.spaces[0] : null);
  const desks = (d) => { const e = ent(d); return e ? e.spaces.filter((s) => s.kind === 'desktop') : []; };
  const fresh = (win) => (win && win.wid && snap.windows.find((w) => w.wid === win.wid)) || null;
  const label = (d) => (c.label ? c.label(d) : `display ${d}`);
  const touched = new Set();

  // 1. enough desktops on each display
  const need = {};
  for (const x of deskItems) { const d = dispOf(x.rule); need[d] = Math.max(need[d] || 0, x.rule.space.n); }
  for (const [d, n] of Object.entries(need)) {
    const have = desks(d).length; if (!have || have >= n) continue;
    step('spaces', `Adding ${n - have} desktop${n - have === 1 ? '' : 's'} on ${label(d)}`, 'run');
    const r = await platform.addDesktops(d, n - have);
    snap = await c.snapshot();
    const now = desks(d).length;
    out.added += Math.max(0, now - have);
    if (now < n) out.problems.push(`${label(d)} has ${now} desktop${now === 1 ? '' : 's'}; the scene uses ${n}${r && r.error ? ` (${r.error})` : ''}`);
  }

  // 2. move windows onto their desktops
  const visit = new Map();   // `${display}|${spaceId}` -> [{ x, win }]
  for (const x of deskItems) {
    const d = dispOf(x.rule); const ds = desks(d); if (!ds.length) continue;
    const target = ds[Math.min(x.rule.space.n, ds.length) - 1];
    let win = fresh(c.assigned.get(x.rule.id));
    if (!win) continue;   // not open: reported by the placing step already
    if (!win.space || win.space.id !== target.id) {
      step('spaces', `Moving ${x.app.name} to Desktop ${target.n}${ds.length > 1 && Object.keys(need).length > 1 ? ` on ${label(d)}` : ''}`, 'run');
      if (win.state === 'fullscreen' && !win.away) { await c.place([{ win, rect: win.bounds, state: 'normal' }]); await wait(900); snap = await c.snapshot(); win = fresh(win) || win; }
      const r = await platform.moveToSpace(win, target.id, d);
      if (r.ok) { out.moved++; touched.add(d); } else out.problems.push(`${x.app.name} stayed where it was (${r.error || 'not moved'})`);
      snap = await c.snapshot(); win = fresh(win) || win;
    }
    const k = `${d}|${target.id}`; if (!visit.has(k)) visit.set(k, []); visit.get(k).push({ x, win, d, target });
  }

  // 3. visit each desktop that has windows Scene couldn't place yet (macOS only lets apps move windows on screen)
  for (const [, list] of visit) {
    const pending = list.filter((v) => { const w = fresh(v.win); return !w || w.away || v.win.away; });
    if (!pending.length) continue;
    const { d, target } = pending[0];
    const sw = await platform.switchDesktop(d, target.id); touched.add(d);
    if (!sw.ok) { out.problems.push(`couldn’t switch to Desktop ${target.n} on ${label(d)}`); continue; }
    await wait(400); snap = await c.snapshot();
    const ops = [];
    for (const v of pending) {
      const w = fresh(v.win); if (!w || w.away) continue;
      const pl = plan.placements.find((p) => p.rule.id === v.x.rule.id);
      ops.push({ win: w, rect: pl.rect, state: v.x.rule.state || 'normal' });
    }
    if (ops.length) await c.place(ops);
  }

  // 4. Split View pairs
  for (const g of splits) {
    g.sort((a, b) => (a.rule.group.pos === 'left' ? -1 : 1) - (b.rule.group.pos === 'left' ? -1 : 1));
    const [L, R] = g; const d = dispOf(L.rule);
    const names = `${L.app.name} and ${R.app.name}`;
    let wl = fresh(c.assigned.get(L.rule.id)), wr = fresh(c.assigned.get(R.rule.id));
    if (!wl || !wr) { out.problems.push(`Split View: ${!wl ? L.app.name : R.app.name} isn’t open`); continue; }
    if (wl.tile && wr.tile && wl.tile.space === wr.tile.space) { out.split++; continue; }   // already joined
    step('spaces', `Joining ${names} in Split View`, 'run');
    // both onto the scene's desktop for that display, as ordinary windows side by side
    const ds = desks(d); const home = ds[Math.min((L.rule.space && (L.rule.space.after || L.rule.space.n)) || 1, Math.max(1, ds.length)) - 1];
    for (const w of [wl, wr]) {
      if (w.away && w.space && w.space.full) { await platform.switchDesktop(w.space.display || d, w.space.id); await wait(400); snap = await c.snapshot(); }
      const cur = fresh(w) || w;
      if (cur.state === 'fullscreen' && !cur.away) { await c.place([{ win: cur, rect: cur.bounds, state: 'normal' }]); await wait(1200); snap = await c.snapshot(); }
    }
    wl = fresh(wl) || wl; wr = fresh(wr) || wr;
    if (home) for (const w of [wl, wr]) if (!w.space || w.space.id !== home.id) { await platform.moveToSpace(w, home.id, d); }
    if (home) { await platform.switchDesktop(d, home.id); touched.add(d); }
    await wait(400); snap = await c.snapshot(); wl = fresh(wl) || wl; wr = fresh(wr) || wr;
    const disp = snap.displays.find((x) => String(x.id) === d) || primary();
    const r0 = L.rule.group.ratio || 0.5;
    const halves = [{ win: wl, rect: P.fromFrac({ x: 0, y: 0, w: r0, h: 1 }, disp), state: 'normal' }, { win: wr, rect: P.fromFrac({ x: r0, y: 0, w: 1 - r0, h: 1 }, disp), state: 'normal' }];
    if (wl.away || wr.away) { out.problems.push(`Split View: couldn’t bring ${names} onto one desktop`); continue; }
    await c.place(halves); await wait(300);
    const keep = (c.keepPids || []);
    const res = await platform.splitView(wl, wr, d, keep);
    snap = await c.snapshot();
    if (res.ok) out.split++;
    else { out.kept++; out.problems.push(`${names} are side by side; macOS didn’t join them in Split View (${res.error || 'no reason given'})`); await c.place(halves); }
  }

  // 5. back to the desktop each display showed when the scene was saved
  const homes = scene.desktops || {};
  for (const d of touched) {
    const sceneDisp = Object.keys(plan.displayMap).find((k) => String(plan.displayMap[k].id) === String(d));
    const want = homes[sceneDisp] && homes[sceneDisp].home; const ds = desks(d);
    if (want && ds[want - 1]) await platform.switchDesktop(d, ds[want - 1].id);
  }
  const bits = [];
  if (out.added) bits.push(`added ${out.added} desktop${out.added === 1 ? '' : 's'}`);
  if (out.moved) bits.push(`moved ${out.moved} window${out.moved === 1 ? '' : 's'} between desktops`);
  if (out.split) bits.push(`${out.split} Split View${out.split === 1 ? '' : 's'}`);
  step('spaces', bits.length ? 'Desktops: ' + bits.join(', ') : 'Desktops already in place', out.problems.length ? 'warn' : 'ok', out.problems.join(' · '));
  return out;
}

module.exports = { arrangeSpaces };
