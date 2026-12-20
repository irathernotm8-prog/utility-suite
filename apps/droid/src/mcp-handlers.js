// Droid — every AI tool, implemented once. Used by the MCP bridge (Claude app / Claude Code / Codex) and by the
// in-app AI tab (Claude Code / Codex sign-ins or API keys). Results are MCP content: JSON text, plus pictures
// of the screen where the AI needs eyes.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GUIDE } = require('../mcp/tools');
const apkLib = require('./core/apk');
const { q } = require('./core/adb');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CAP = 30000;
const cap = (s, n = CAP) => (s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters cut)` : s);
const fmt = (n) => (n == null ? null : n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
const stampNow = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`; };
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'device';

// ───────────────────────── engine detection from file names (APK entries, OBB and data listings)
const ENGINES = [
  { name: 'Unity (IL2CPP)', test: (n) => n.some((f) => /libil2cpp\.so$/.test(f)), hint: 'Game code is compiled into lib/<abi>/libil2cpp.so; class/method names are in assets/bin/Data/Managed/Metadata/global-metadata.dat. Assets are in assets/bin/Data (data.unity3d, sharedassets*, level*, *.resS) and often downloaded asset bundles (assets/aa/…, Android/data/<pkg>/files).' },
  { name: 'Unity (Mono)', test: (n) => n.some((f) => /libunity\.so$/.test(f)) && n.some((f) => /Managed\/[^/]+\.dll$/.test(f)), hint: 'Game code is in assets/bin/Data/Managed/*.dll (.NET assemblies, readable with a .NET decompiler). Assets are in assets/bin/Data.' },
  { name: 'Unity', test: (n) => n.some((f) => /libunity\.so$/.test(f) || /assets\/bin\/Data\//.test(f)), hint: 'Assets are in assets/bin/Data; extra content usually comes as asset bundles downloaded to Android/data/<pkg>/files.' },
  { name: 'Unreal Engine', test: (n) => n.some((f) => /lib(UE4|Unreal)[^/]*\.so$/i.test(f) || /\.(pak|utoc|ucas)$/i.test(f)), hint: 'Content is in .pak (and .utoc/.ucas) archives, usually inside the OBB (Android/obb/<pkg>/main.<ver>.<pkg>.obb) or downloaded to Android/data/<pkg>.' },
  { name: 'Godot', test: (n) => n.some((f) => /libgodot[^/]*\.so$/.test(f) || /\.pck$/.test(f)), hint: 'Game data is a .pck package (assets/*.pck or inside the APK).' },
  { name: 'Cocos2d-x / Cocos Creator', test: (n) => n.some((f) => /libcocos[^/]*\.so$/i.test(f)), hint: 'Scripts and assets are under assets/ (res/, src/, or assets/ for Cocos Creator; .jsc files are encrypted JavaScript).' },
  { name: 'GameMaker', test: (n) => n.some((f) => /libyoyo\.so$/.test(f)), hint: 'Game data is assets/game.droid.' },
  { name: 'Defold', test: (n) => n.some((f) => /libdmengine[^/]*\.so$/.test(f)), hint: 'Game data is in assets/game.arcd / game.arci / game.dmanifest.' },
  { name: 'libGDX', test: (n) => n.some((f) => /libgdx\.so$/.test(f)), hint: 'Assets are plain files under assets/.' },
  { name: 'Solar2D (Corona)', test: (n) => n.some((f) => /libcorona\.so$/.test(f)), hint: 'Lua scripts are in assets/resource.car.' },
  { name: 'LÖVE', test: (n) => n.some((f) => /liblove\.so$/.test(f)), hint: 'Game is a .love archive under assets/.' },
  { name: 'Flutter', test: (n) => n.some((f) => /libflutter\.so$/.test(f)), hint: 'Dart code is compiled into lib/<abi>/libapp.so; assets are in assets/flutter_assets.' },
  { name: 'React Native', test: (n) => n.some((f) => /libreactnativejni\.so$|index\.android\.bundle$/.test(f)), hint: 'JavaScript is in assets/index.android.bundle (Hermes bytecode if libhermes.so is present).' },
  { name: 'Xamarin / .NET MAUI', test: (n) => n.some((f) => /libmonodroid\.so$|libxamarin-app\.so$/.test(f)), hint: '.NET assemblies are in assemblies/ (or compressed into libassemblies.*.blob.so).' },
  { name: 'Cordova / Capacitor (web app)', test: (n) => n.some((f) => /assets\/(www|public)\/index\.html$/.test(f)), hint: 'The app is a web page under assets/www or assets/public.' },
];
function detectEngine(names) {
  const hits = ENGINES.filter((e) => e.test(names));
  if (!hits.length) return { engine: 'Native Android (Java/Kotlin) or unknown', hint: 'No game-engine signatures found. Code is in classes*.dex; resources in res/ and resources.arsc.' };
  return { engine: hits[0].name, hint: hits[0].hint, also: hits.slice(1).map((h) => h.name) };
}

// Summarises an APK's contents for a person (and an AI): top folders, asset folders, native libs, biggest files.
function summariseZip(file, maxEntries = 40) {
  const z = apkLib.openZip(file);
  try {
    const entries = z.entries.filter((e) => !e.name.endsWith('/'));
    const tops = {}, assets = {}, libs = {}, exts = {};
    for (const e of entries) {
      const parts = e.name.split('/');
      const top = parts.length > 1 ? parts[0] + '/' : parts[0];
      tops[top] = (tops[top] || 0) + e.usize;
      if (parts[0] === 'assets' && parts.length > 2) { const k = parts.slice(0, Math.min(parts.length - 1, 4)).join('/') + '/'; assets[k] = (assets[k] || 0) + e.usize; }
      if (parts[0] === 'lib' && parts.length === 3) (libs[parts[1]] = libs[parts[1]] || []).push(parts[2]);
      const ext = (path.extname(e.name) || '(none)').toLowerCase();
      exts[ext] = exts[ext] || { files: 0, bytes: 0 }; exts[ext].files++; exts[ext].bytes += e.usize;
    }
    const sortObj = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ path: k, size: fmt(v) }));
    return {
      files: entries.length,
      unpackedSize: fmt(entries.reduce((a, e) => a + e.usize, 0)),
      topFolders: sortObj(tops, 20),
      assetFolders: sortObj(assets, 25),
      nativeLibraries: libs,
      fileTypes: Object.entries(exts).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 15).map(([k, v]) => ({ ext: k, files: v.files, size: fmt(v.bytes) })),
      biggest: entries.slice().sort((a, b) => b.usize - a.usize).slice(0, maxEntries).map((e) => ({ path: e.name, size: fmt(e.usize) })),
      names: entries.map((e) => e.name),
    };
  } finally { z.close(); }
}

function makeHandlers(deps) {
  const { store, runner, adb, client, startDevice, stopDevice, installFile, installFromFdroid, sources, catalogImages, focusedId, rotationOf, nativeImage, downloadsDir, broadcast, download, apksDir, cities } = deps;
  const ok = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }] });
  const withImage = (o, img) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }, ...(img ? [{ type: 'image', data: img.data, mimeType: 'image/jpeg' }] : [])] });
  let who = 'AI';
  const activity = (id, text) => broadcast('ai:activity', { id, who, text, at: Date.now() });

  // ── which device
  function findDevice(ref) {
    const all = store.all();
    if (ref) {
      const r = String(ref).toLowerCase();
      const d = all.find((x) => x.id === ref) || all.find((x) => x.name.toLowerCase() === r) || all.find((x) => x.name.toLowerCase().includes(r));
      if (!d) throw new Error(`No device called "${ref}". Devices: ${all.map((x) => x.name).join(', ') || 'none yet (use create_device)'}.`);
      return d;
    }
    const live = runner.list().filter((s) => s.state !== 'stopped');
    const f = focusedId(); if (f && live.some((s) => s.id === f)) return store.get(f);
    if (live.length === 1) return store.get(live[0].id);
    if (live.length > 1) throw new Error(`Several devices are running (${live.map((s) => store.get(s.id)?.name).join(', ')}). Say which one with "device".`);
    if (all.length === 1) return all[0];
    throw new Error(all.length ? `No device is running. Start one with start_device (devices: ${all.map((x) => x.name).join(', ')}).` : 'There are no devices yet. Make one with create_device.');
  }
  function live(ref) {
    const d = findDevice(ref);
    const s = runner.session(d.id);
    if (!s || s.state !== 'running') throw new Error(`${d.name} is ${s ? s.state : 'off'}. ${s ? 'Wait for it to finish starting (try wait).' : 'Start it with start_device.'}`);
    return { d, s, c: client(d.id) };
  }

  // ── root, the way this device allows it: adbd as root (Google APIs / Pure Android), su, or none (Google Play)
  const rootMode = new Map();
  async function root(serial, d) {
    if (rootMode.has(serial)) return rootMode.get(serial);
    let mode = 'none';
    if (d.image.tag !== 'google_apis_playstore') {
      const out = await adb.s(serial, ['root'], { timeout: 20000 }).catch((e) => e.message);
      if (/restarting adbd as root|already running as root/i.test(out)) {
        await adb.s(serial, ['wait-for-device'], { timeout: 30000 }).catch(() => {});
        for (let i = 0; i < 20; i++) { const id = await adb.shell(serial, 'id -u', { timeout: 5000 }).catch(() => ''); if (id.trim() === '0') { mode = 'adbd'; break; } await sleep(500); }
      }
      if (mode === 'none') { const id = await adb.shell(serial, 'su 0 id -u 2>/dev/null', { timeout: 8000 }).catch(() => ''); if (id.trim() === '0') mode = 'su'; }
    }
    rootMode.set(serial, mode);
    return mode;
  }
  async function sh(serial, cmd, { asRoot = false, d, timeout = 60000 } = {}) {
    if (!asRoot) return adb.shell(serial, cmd, { timeout });
    const m = await root(serial, d);
    if (m === 'adbd') return adb.shell(serial, cmd, { timeout });
    if (m === 'su') return adb.shell(serial, `su 0 sh -c ${q(cmd)}`, { timeout });
    throw new Error(`${d.name} doesn't allow root (it's a Google Play device; Android blocks root there). Private app data needs a "Google APIs" or "Pure Android" device. Shared storage, OBB and APKs are readable without root.`);
  }
  const needsRoot = (p) => /^\/data\//.test(p) && !/^\/data\/(local\/tmp|app)(\/|$)/.test(p);   // APKs in /data/app are readable without root
  // ls one folder, with root when the path needs it
  async function ls(serial, d, dir) {
    const dd = dir.endsWith('/') ? dir : dir + '/';
    const out = await sh(serial, `ls -lA ${q(dd)} 2>&1`, { asRoot: needsRoot(dd), d, timeout: 20000 });
    if (/Permission denied/.test(out) && !needsRoot(dd)) return { error: 'Permission denied' };
    if (/No such file/.test(out)) return { error: 'No such folder' };
    return { items: require('./core/adb').parseLs(out, dd) };
  }
  async function du(serial, d, p) {
    const out = await sh(serial, `du -sk ${q(p)} 2>/dev/null`, { asRoot: needsRoot(p), d, timeout: 60000 }).catch(() => '');
    const k = parseInt(out.trim().split(/\s+/)[0], 10);
    return Number.isFinite(k) ? k * 1024 : null;
  }
  async function exists(serial, d, p) { const o = await sh(serial, `[ -e ${q(p)} ] && echo yes`, { asRoot: needsRoot(p), d, timeout: 10000 }).catch(() => ''); return o.trim() === 'yes'; }

  // ── screen
  async function shot(c, maxSize = 1024) {
    const s = await c.screenshotPng();
    const img = nativeImage.createFromBuffer(Buffer.from(s.data));
    const { width: W, height: H } = img.getSize();
    const k = Math.min(1, Math.min(2048, Math.max(256, maxSize)) / Math.max(W, H));
    const small = k < 1 ? img.resize({ width: Math.round(W * k), height: Math.round(H * k), quality: 'best' }) : img;
    const sz = small.getSize();
    return { data: small.toJPEG(82).toString('base64'), W, H, w: sz.width, h: sz.height, factor: +(W / sz.width).toFixed(3) };
  }
  async function front(serial) {
    const o = await adb.shell(serial, 'dumpsys window 2>/dev/null | grep -m1 -E "mCurrentFocus|mFocusedApp"', { timeout: 8000 }).catch(() => '');
    const m = o.match(/\{[^}]*\s([\w.]+\/[\w.$]+)\}/) || o.match(/([\w.]+\/[\w.$]+)/);
    return m ? m[1] : null;
  }
  async function screenResult(ctx, note, maxSize) {
    const [img, app] = await Promise.all([shot(ctx.c, maxSize), front(ctx.s.serial)]);
    const text = `${note ? note + '\n' : ''}Screen ${img.W}×${img.H}${img.W > img.H ? ' (landscape)' : ''}. Picture ${img.w}×${img.h}: device px = picture px × ${img.factor}.${app ? ` In front: ${app}.` : ''}`;
    return withImage(text, img);
  }
  const after = async (ctx, note, a) => (a.look === false ? ok(note) : (await sleep(a.settle ?? 700), screenResult(ctx, note)));

  // ── touches, in the displayed orientation, mapped to the panel's natural orientation
  async function toNatural(ctx, x, y) {
    const W = ctx.d.screen.w, H = ctx.d.screen.h;
    const rot = await rotationOf(ctx.d.id);
    const turned = rot === 'LANDSCAPE' || rot === 'REVERSE_LANDSCAPE';
    const RW = turned ? H : W, RH = turned ? W : H;
    const u = Math.min(1, Math.max(0, x / RW)), v = Math.min(1, Math.max(0, y / RH));
    let p;
    if (rot === 'LANDSCAPE') p = { x: W - v * W, y: u * H };
    else if (rot === 'REVERSE_PORTRAIT') p = { x: W - u * W, y: H - v * H };
    else if (rot === 'REVERSE_LANDSCAPE') p = { x: v * W, y: H - u * H };
    else p = { x: u * W, y: v * H };
    return { x: Math.round(Math.min(W - 1, p.x)), y: Math.round(Math.min(H - 1, p.y)) };
  }
  const touch = (c, p, down) => c.touch([{ x: p.x, y: p.y, identifier: 0, pressure: down ? 1 : 0 }]);

  // ── on-screen elements (uiautomator)
  async function elements(serial, all = false) {
    let xml = '';
    for (let i = 0; i < 2 && !/<hierarchy/.test(xml); i++) {
      xml = String(await adb.s(serial, ['exec-out', 'uiautomator', 'dump', '/dev/tty'], { timeout: 30000 }).catch((e) => e.message));
      if (!/<hierarchy/.test(xml)) {
        await adb.shell(serial, 'uiautomator dump /sdcard/.droid-ui.xml >/dev/null 2>&1', { timeout: 30000 }).catch(() => {});
        xml = await adb.shell(serial, 'cat /sdcard/.droid-ui.xml 2>/dev/null; rm -f /sdcard/.droid-ui.xml', { timeout: 10000 }).catch(() => '');
      }
    }
    if (!/<hierarchy/.test(xml)) return { error: 'Android could not read the screen’s elements (common while a game, video or animation is playing). Use screenshot instead.' };
    const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;/g, ' ').replace(/&amp;/g, '&');
    const out = [];
    for (const m of xml.matchAll(/<node ([^>]*?)\/?>/g)) {
      const a = {}; for (const kv of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[kv[1]] = dec(kv[2]);
      const b = (a.bounds || '').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/); if (!b) continue;
      const [x1, y1, x2, y2] = b.slice(1).map(Number); if (x2 <= x1 || y2 <= y1) continue;
      const el = { text: a.text || '', desc: a['content-desc'] || '', id: (a['resource-id'] || '').replace(/^[\w.]+:id\//, ''), fullId: a['resource-id'] || '', cls: (a.class || '').split('.').pop(), pkg: a.package, clickable: a.clickable === 'true', scrollable: a.scrollable === 'true', checked: a.checked === 'true', enabled: a.enabled !== 'false', focused: a.focused === 'true', center: [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)], bounds: [x1, y1, x2, y2] };
      if (!all && !el.text && !el.desc && !el.clickable && !el.scrollable && !/EditText/.test(el.cls)) continue;
      out.push(el);
    }
    return { elements: out };
  }
  async function resolveTarget(ctx, a) {
    if (Number.isFinite(+a.x) && Number.isFinite(+a.y) && a.x !== undefined && a.y !== undefined && !(a.text || a.id || a.desc)) return { x: +a.x, y: +a.y, label: `(${Math.round(a.x)}, ${Math.round(a.y)})` };
    if (!(a.text || a.id || a.desc)) throw new Error('Give x and y, or text / id / desc of an element.');
    const r = await elements(ctx.s.serial, true);
    if (r.error) throw new Error(r.error);
    const lc = (s) => String(s || '').toLowerCase();
    let list = r.elements;
    const pick = (key, want) => { const w = lc(want); const exact = list.filter((e) => lc(key(e)) === w); return exact.length ? exact : list.filter((e) => lc(key(e)).includes(w)); };
    if (a.id) list = list.filter((e) => lc(e.fullId) === lc(a.id) || lc(e.id) === lc(a.id) || lc(e.fullId).endsWith('/' + lc(a.id)));
    if (a.text) list = pick((e) => e.text, a.text);
    if (a.desc) list = pick((e) => e.desc, a.desc);
    if (!list.length) throw new Error(`Nothing on screen matches ${JSON.stringify({ text: a.text, id: a.id, desc: a.desc })}. Call ui_elements or screenshot to see what’s there.`);
    // prefer something clickable
    list.sort((x, y) => (y.clickable - x.clickable));
    const e = list[Math.min(list.length - 1, Math.max(0, +a.index || 0))];
    return { x: e.center[0], y: e.center[1], label: `"${e.text || e.desc || e.id}" at (${e.center[0]}, ${e.center[1]})${list.length > 1 ? ` (${list.length} matches)` : ''}` };
  }

  const KEYS = { back: 'GoBack', home: 'GoHome', recents: 'AppSwitch', enter: 'Enter', delete: 'Backspace', backspace: 'Backspace', tab: 'Tab', escape: 'Escape', power: 'Power', volume_up: 'AudioVolumeUp', volume_down: 'AudioVolumeDown', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
  const KEYEVENTS = { menu: 82, search: 84, camera: 27, play_pause: 85, app_switch: 187, brightness_up: 221, brightness_down: 220, sleep: 223, wakeup: 224 };

  // ── apps
  async function packages(serial, all) {
    const out = await adb.shell(serial, `pm list packages ${all ? '' : '-3'} --show-versioncode 2>/dev/null`, { timeout: 30000 });
    return out.split('\n').map((l) => l.match(/^package:(\S+)(?:\s+versionCode:(\d+))?/)).filter(Boolean).map((m) => ({ package: m[1], versionCode: m[2] ? +m[2] : null })).sort((a, b) => a.package.localeCompare(b.package));
  }
  async function resolvePackage(serial, ref) {
    const list = await packages(serial, true);
    if (list.some((p) => p.package === ref)) return ref;
    const r = String(ref).toLowerCase().replace(/\s+/g, '');
    let hit = list.filter((p) => p.package.toLowerCase().includes(r));
    if (hit.length > 1) {
      // "settings" → com.android.settings rather than com.android.providers.settings
      const last = hit.filter((p) => p.package.toLowerCase().split('.').pop() === r);
      if (last.length === 1) return last[0].package;
      // then apps you can actually open from the home screen
      const out = await adb.shell(serial, 'cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER 2>/dev/null', { timeout: 15000 }).catch(() => '');
      const launchable = new Set(out.split('\n').map((l) => l.trim().split('/')[0]).filter(Boolean));
      const open = hit.filter((p) => launchable.has(p.package));
      if (open.length === 1) return open[0].package;
      if (open.length) hit = open;
      const third = (await packages(serial, false)).filter((p) => hit.some((h) => h.package === p.package));
      if (third.length === 1) return third[0].package;
    }
    if (hit.length === 1) return hit[0].package;
    if (hit.length > 1) throw new Error(`Several apps match "${ref}": ${hit.slice(0, 12).map((p) => p.package).join(', ')}`);
    throw new Error(`No installed app matches "${ref}". list_apps shows what's installed.`);
  }
  async function apkPaths(serial, pkg) {
    const out = await adb.shell(serial, `pm path ${q(pkg)}`, { timeout: 15000 });
    return out.split('\n').map((l) => l.replace(/^package:/, '').trim()).filter(Boolean);
  }
  async function appDetails(ctx, pkg) {
    const serial = ctx.s.serial;
    const dump = await adb.shell(serial, `dumpsys package ${q(pkg)}`, { timeout: 30000 });
    const g = (re) => (dump.match(re) || [])[1] || null;
    const perms = [...new Set([...dump.matchAll(/^\s+(android\.permission\.[A-Z_]+|[\w.]+\.permission\.[\w_]+)(?::\s*granted=(true|false))?/gm)].map((m) => m[1] + (m[2] === 'true' ? ' (granted)' : '')))].slice(0, 60);
    const apks = await apkPaths(serial, pkg);
    const sizes = {};
    for (const a of apks) { const s = await adb.shell(serial, `stat -c %s ${q(a)} 2>/dev/null`, { timeout: 8000 }).catch(() => ''); sizes[a] = +s.trim() || null; }
    const launcher = (await adb.shell(serial, `cmd package resolve-activity --brief ${q(pkg)} 2>/dev/null | tail -n 1`, { timeout: 10000 }).catch(() => '')).trim();
    const dirs = {
      obb: `/sdcard/Android/obb/${pkg}`,
      externalData: `/sdcard/Android/data/${pkg}`,
      privateData: `/data/data/${pkg}`,
    };
    const folders = {};
    for (const [k, p] of Object.entries(dirs)) {
      if (k === 'privateData') {
        const m = await root(serial, ctx.d);
        if (m === 'none') { folders[k] = { path: p, readable: false, note: 'Needs root (not available on Google Play devices).' }; continue; }
      }
      const has = await exists(serial, ctx.d, p);
      folders[k] = { path: p, exists: has, size: has ? fmt(await du(serial, ctx.d, p)) : null };
    }
    return {
      package: pkg,
      versionName: g(/versionName=(\S+)/), versionCode: g(/versionCode=(\d+)/), minSdk: g(/minSdk=(\d+)/), targetSdk: g(/targetSdk=(\d+)/),
      firstInstalled: g(/firstInstallTime=([^\n]+)/), lastUpdated: g(/lastUpdateTime=([^\n]+)/), installer: g(/installerPackageName=(\S+)/),
      debuggable: /flags=\[[^\]]*DEBUGGABLE/.test(dump),
      launchActivity: /\//.test(launcher) ? launcher : null,
      apks: apks.map((a) => ({ path: a, size: fmt(sizes[a]) })),
      folders, permissions: perms,
    };
  }
  async function outDirFor(d, sub) {
    const dir = path.join(downloadsDir(), 'Droid', safeName(d.name), safeName(sub ? `${sub} ${stampNow()}` : stampNow()));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  // pulls a device path (file or folder) to a local folder; uses a root copy through /sdcard when adbd isn't root
  async function pull(ctx, remote, localDir) {
    const serial = ctx.s.serial;
    if (needsRoot(remote)) {
      const m = await root(serial, ctx.d);
      if (m === 'su') {
        const tmp = `/sdcard/.droid-pull-${Date.now()}`;
        await sh(serial, `mkdir -p ${q(tmp)} && cp -r ${q(remote)} ${q(tmp)}/ && chmod -R a+r ${q(tmp)}`, { asRoot: true, d: ctx.d, timeout: 600000 });
        try { await adb.pull(serial, `${tmp}/${path.posix.basename(remote)}`, localDir); }
        finally { await sh(serial, `rm -rf ${q(tmp)}`, { asRoot: true, d: ctx.d }).catch(() => {}); }
        return path.join(localDir, path.posix.basename(remote));
      }
      if (m === 'none') throw new Error(`${remote} needs root, which ${ctx.d.name} doesn't allow (Google Play device).`);
    }
    await adb.pull(serial, remote, localDir);
    return path.join(localDir, path.posix.basename(remote.replace(/\/+$/, '')));
  }

  const H = {
    async droid_guide() { return ok(GUIDE); },

    async list_devices() {
      const f = focusedId();
      return ok({
        devices: store.all().map((d) => {
          const s = runner.session(d.id);
          return { id: d.id, name: d.name, state: s ? s.state : 'off', android: d.image.name, flavour: d.image.tagName, root: d.image.tag === 'google_apis_playstore' ? 'no (Google Play image)' : 'yes', screen: `${d.screen.w}×${d.screen.h} @ ${d.screen.dpi} dpi`, memory: `${Math.round(d.ramMB / 1024 * 10) / 10} GB`, cores: d.cores, storage: `${d.storageGB} GB`, style: d.style, network: d.network.mode, userIsLooking: d.id === f };
        }),
      });
    },

    async create_device(a) {
      const imgs = await catalogImages();
      const tag = { play: 'google_apis_playstore', google: 'google_apis', pure: 'default' }[String(a.flavour || 'play').toLowerCase()] || 'google_apis_playstore';
      const want = a.android ? String(a.android).replace(/^android\s*/i, '') : null;
      const pool = imgs.images.filter((i) => i.tag === tag);
      const img = want ? pool.find((i) => i.name === `Android ${want}` || i.name.startsWith(`Android ${want} `) || i.api === want) : (pool.find((i) => i.path === imgs.recommended) || pool.find((i) => i.apiNum <= 36) || pool[0]);
      if (!img) throw new Error(`No ${a.flavour || 'play'} image for Android ${want} on this computer. Available: ${[...new Set(pool.map((i) => i.name))].join(', ')}`);
      const style = ['pixel', 'galaxy', 'tablet', 'island', 'custom'].includes(a.style) ? a.style : 'pixel';
      const d = store.create({ name: a.name, style, image: { path: img.path, api: img.api, tag: img.tag, tagName: img.tagName, abi: img.abi, name: img.name }, ramMB: Math.round((+a.ram_gb || 4) * 1024), storageGB: +a.storage_gb || 64, cores: 4 });
      broadcast('devices:changed', null);
      return ok({ created: { id: d.id, name: d.name, android: d.image.name, flavour: d.image.tagName, root: tag !== 'google_apis_playstore' }, next: 'start_device to turn it on (the first start downloads Android, about 1–2 GB).' });
    },

    async start_device(a) {
      const d = findDevice(a.device);
      activity(d.id, `starting ${d.name}`);
      const p = startDevice(d.id, { coldBoot: !!a.cold_boot });
      if (a.wait === false) { p.catch(() => {}); return ok(`Starting ${d.name}. Call wait or screenshot in a little while.`); }
      await p;
      const t0 = Date.now();
      while (Date.now() - t0 < 15 * 60000) {
        const s = runner.session(d.id);
        if (!s) throw new Error(`${d.name} stopped while starting. The user may see why in its window.`);
        if (s.state === 'running') break;
        await sleep(1000);
      }
      const ctx = live(d.id);
      await sleep(1500);
      return screenResult(ctx, `${d.name} is on (${d.image.name}, ${d.image.tagName}).`);
    },

    async stop_device(a) {
      const d = findDevice(a.device);
      activity(d.id, 'turning off');
      await stopDevice(d.id);
      return ok(`${d.name} is off; its state was saved.`);
    },

    async screenshot(a) { const ctx = live(a.device); activity(ctx.d.id, 'looking at the screen'); return screenResult(ctx, null, +a.max_size || 1024); },

    async ui_elements(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'reading the screen');
      const r = await elements(ctx.s.serial, !!a.all);
      if (r.error) return ok(r.error);
      const lines = r.elements.map((e, i) => `${i}. ${e.cls}${e.text ? ` "${e.text}"` : ''}${e.desc ? ` desc="${e.desc}"` : ''}${e.id ? ` id=${e.id}` : ''} @(${e.center.join(',')})${e.clickable ? ' clickable' : ''}${e.scrollable ? ' scrollable' : ''}${e.checked ? ' checked' : ''}${e.focused ? ' focused' : ''}${!e.enabled ? ' disabled' : ''}`);
      return ok(cap(`${r.elements.length} elements (centre points in device pixels, as on the screenshot):\n${lines.join('\n') || '(none: this screen is drawn by the app itself, e.g. a game. Use screenshot.)'}`));
    },

    async tap(a) {
      const ctx = live(a.device);
      const t = await resolveTarget(ctx, a);
      activity(ctx.d.id, `tapping ${t.label}`);
      const p = await toNatural(ctx, t.x, t.y);
      touch(ctx.c, p, true); await sleep(70); touch(ctx.c, p, false);
      return after(ctx, `Tapped ${t.label}.`, a);
    },

    async long_press(a) {
      const ctx = live(a.device);
      const t = await resolveTarget(ctx, a);
      activity(ctx.d.id, `holding ${t.label}`);
      const p = await toNatural(ctx, t.x, t.y);
      touch(ctx.c, p, true); await sleep(Math.min(5000, Math.max(300, +a.ms || 800))); touch(ctx.c, p, false);
      return after(ctx, `Held ${t.label}.`, a);
    },

    async swipe(a) {
      const ctx = live(a.device);
      const rot = await rotationOf(ctx.d.id);
      const turned = rot === 'LANDSCAPE' || rot === 'REVERSE_LANDSCAPE';
      const W = turned ? ctx.d.screen.h : ctx.d.screen.w, Hh = turned ? ctx.d.screen.w : ctx.d.screen.h;
      let { x1, y1, x2, y2 } = a;
      if (a.direction) {
        const cx = W / 2, cy = Hh / 2, dx = W * 0.3, dy = Hh * 0.3;
        ({ x1, y1, x2, y2 } = { up: { x1: cx, y1: cy + dy, x2: cx, y2: cy - dy }, down: { x1: cx, y1: cy - dy, x2: cx, y2: cy + dy }, left: { x1: cx + dx, y1: cy, x2: cx - dx, y2: cy }, right: { x1: cx - dx, y1: cy, x2: cx + dx, y2: cy } }[String(a.direction).toLowerCase()] || {});
      }
      if (![x1, y1, x2, y2].every((v) => Number.isFinite(+v))) throw new Error('Give x1, y1, x2, y2 or a direction (up, down, left, right).');
      activity(ctx.d.id, a.direction ? `swiping ${a.direction}` : 'swiping');
      const ms = Math.min(5000, Math.max(80, +a.ms || 350)), steps = Math.max(6, Math.round(ms / 16));
      touch(ctx.c, await toNatural(ctx, +x1, +y1), true);
      for (let i = 1; i <= steps; i++) { const k = i / steps; touch(ctx.c, await toNatural(ctx, +x1 + (x2 - x1) * k, +y1 + (y2 - y1) * k), true); await sleep(ms / steps); }
      touch(ctx.c, await toNatural(ctx, +x2, +y2), false);
      return after(ctx, `Swiped from (${Math.round(x1)}, ${Math.round(y1)}) to (${Math.round(x2)}, ${Math.round(y2)}).`, a);
    },

    async type_text(a) {
      const ctx = live(a.device);
      const text = String(a.text || '');
      activity(ctx.d.id, `typing "${text.length > 24 ? text.slice(0, 24) + '…' : text}"`);
      for (let i = 0; i < text.length; i += 24) { ctx.c.text(text.slice(i, i + 24)); await sleep(60); }
      if (a.enter) { await sleep(100); ctx.c.key('Enter'); }
      return after(ctx, `Typed ${text.length} characters${a.enter ? ' and pressed Enter' : ''}.`, a);
    },

    async press_key(a) {
      const ctx = live(a.device);
      const k = String(a.key || '').toLowerCase().replace(/[\s-]+/g, '_');
      activity(ctx.d.id, `pressing ${k}`);
      if (KEYS[k]) ctx.c.key(KEYS[k]);
      else if (KEYEVENTS[k]) await adb.shell(ctx.s.serial, `input keyevent ${KEYEVENTS[k]}`);
      else if (/^(keycode_)?[a-z0-9_]+$/i.test(k)) await adb.shell(ctx.s.serial, `input keyevent ${k.toUpperCase().startsWith('KEYCODE_') ? k.toUpperCase() : 'KEYCODE_' + k.toUpperCase()}`);
      else throw new Error(`Unknown key "${a.key}". Try back, home, recents, enter, delete, power, volume_up, volume_down, menu, search.`);
      return after(ctx, `Pressed ${k}.`, a);
    },

    async wait(a) {
      const ctx = live(a.device);
      const s = Math.min(60, Math.max(0.2, +a.seconds || 3));
      activity(ctx.d.id, `waiting ${s} s`);
      await sleep(s * 1000);
      return a.look === false ? ok(`Waited ${s} s.`) : screenResult(ctx, `Waited ${s} s.`);
    },

    async list_apps(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'listing apps');
      const list = await packages(ctx.s.serial, !!a.all);
      return ok({ device: ctx.d.name, count: list.length, apps: list });
    },

    async open_app(a) {
      const ctx = live(a.device);
      const pkg = await resolvePackage(ctx.s.serial, a.package);
      activity(ctx.d.id, `opening ${pkg}`);
      const comp = (await adb.shell(ctx.s.serial, `cmd package resolve-activity --brief ${q(pkg)} 2>/dev/null | tail -n 1`).catch(() => '')).trim();
      if (/\//.test(comp)) await adb.shell(ctx.s.serial, `am start -n ${q(comp)} >/dev/null 2>&1`);
      else await adb.launch(ctx.s.serial, pkg);
      return after(ctx, `Opened ${pkg}. Apps (especially games) can take a while to load: use wait if the screen is still blank.`, { ...a, settle: 2500 });
    },

    async app_info(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'reading app details');
      const pkg = await resolvePackage(ctx.s.serial, a.package);
      return ok(await appDetails(ctx, pkg));
    },

    async install_app(a) {
      const d = findDevice(a.device);
      const src = String(a.source || '').trim();
      const local = src.replace(/^~(?=$|[\\/])/, os.homedir());
      activity(d.id, `installing ${path.basename(src)}`);
      if (fs.existsSync(local)) {
        if (!apkLib.isAppFile(local)) throw new Error('That file isn’t an app (.apk, .apkm, .xapk or .apks).');
        const r = await installFile(d.id, local);
        return ok(`Installed ${r.package || path.basename(local)} on ${d.name}.`);
      }
      if (/^https?:\/\//i.test(src)) {
        let name = decodeURIComponent(new URL(src).pathname.split('/').pop() || 'download.apk');
        if (!apkLib.isAppFile(name)) name += '.apk';
        const file = path.join(apksDir(), `${Date.now()}-${safeName(name)}`);
        await download(src, file, {});
        const info = apkLib.inspect(file);
        if (info.broken || info.kind === 'other') throw new Error('The link didn’t give an app file (it may be a web page; find the direct download link).');
        broadcast('library:changed', null);
        const r = await installFile(d.id, file);
        return ok(`Downloaded and installed ${r.package || name} on ${d.name}. A copy is in Droid's app library.`);
      }
      if (/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(src)) {
        await installFromFdroid(src, d.id);
        return ok(`Installed ${src} from F-Droid on ${d.name}.`);
      }
      throw new Error('Give a file path on the computer, an https link to an APK, or an F-Droid package id.');
    },

    async search_apps(a) { return ok({ source: 'F-Droid', results: (await sources.fdroidSearch(a.query)).slice(0, 20).map((r) => ({ package: r.id, name: r.name, summary: r.summary })) }); },

    async open_play_store(a) {
      const ctx = live(a.device);
      if (ctx.d.image.tag !== 'google_apis_playstore') throw new Error(`${ctx.d.name} has no Play Store (it's a ${ctx.d.image.tagName} device). Use install_app with Aurora Store (F-Droid id com.aurora.store) or an APK, or use a Google Play device.`);
      const url = a.package ? `market://details?id=${a.package}` : `market://search?q=${encodeURIComponent(a.query || '')}`;
      activity(ctx.d.id, 'opening the Play Store');
      await adb.openUrl(ctx.s.serial, url);
      return after(ctx, 'Opened the Play Store. If it asks the user to sign in, ask them to do it in the phone window.', { ...a, settle: 2500 });
    },

    async open_url(a) {
      const ctx = live(a.device);
      if (!/^https?:\/\//i.test(a.url || '')) throw new Error('Give an http(s) address.');
      activity(ctx.d.id, `opening ${a.url}`);
      await adb.openUrl(ctx.s.serial, a.url);
      return after(ctx, `Opened ${a.url}.`, { ...a, settle: 2500 });
    },

    async uninstall_app(a) {
      const ctx = live(a.device);
      const pkg = await resolvePackage(ctx.s.serial, a.package);
      activity(ctx.d.id, `uninstalling ${pkg}`);
      await adb.uninstall(ctx.s.serial, pkg);
      broadcast('apps:changed', { id: ctx.d.id });
      return ok(`Uninstalled ${pkg}.`);
    },

    async inspect_app(a) {
      const ctx = live(a.device);
      const pkg = await resolvePackage(ctx.s.serial, a.package);
      activity(ctx.d.id, `looking inside ${pkg}`);
      const info = await appDetails(ctx, pkg);
      const out = await outDirFor(ctx.d, pkg);
      const apkDir = path.join(out, 'apks'); fs.mkdirSync(apkDir, { recursive: true });
      const apks = [];
      for (const p of info.apks) {
        const local = await pull(ctx, p.path, apkDir);
        // splits all arrive as base.apk / split_*.apk in different folders on the device; keep their own names
        let sum = null; try { sum = summariseZip(local, +a.max_entries || 40); } catch (e) { sum = { error: e.message }; }
        apks.push({ device: p.path, computer: local, size: p.size, contents: sum });
      }
      const names = apks.flatMap((x) => (x.contents && x.contents.names) || []);
      // data folders
      const listing = async (dir) => {
        const r = await ls(ctx.s.serial, ctx.d, dir).catch((e) => ({ error: e.message }));
        return r.error ? { error: r.error } : r.items.slice(0, 80).map((i) => `${i.dir ? '[dir] ' : ''}${i.name}${i.dir ? '' : ` (${fmt(i.size)})`}`);
      };
      const data = {};
      for (const [k, f] of Object.entries(info.folders)) {
        if (f.readable === false) { data[k] = f; continue; }
        data[k] = { path: f.path, exists: f.exists, size: f.size, contents: f.exists ? await listing(f.path) : null };
        if (f.exists && Array.isArray(data[k].contents)) names.push(...data[k].contents.map((n) => `${k}/${n.replace(/^\[dir\] | \(.*\)$/g, '')}`));
      }
      const engine = detectEngine(names);
      const copied = {};
      if (a.copy_data) {
        for (const k of ['obb', 'externalData']) if (info.folders[k] && info.folders[k].exists) { activity(ctx.d.id, `copying ${k === 'obb' ? 'OBB' : 'data'} for ${pkg}`); const dst = path.join(out, k); fs.mkdirSync(dst, { recursive: true }); copied[k] = await pull(ctx, info.folders[k].path, dst).catch((e) => `failed: ${e.message}`); }
      }
      for (const x of apks) if (x.contents) delete x.contents.names;
      fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ app: info, engine, apks, data }, null, 2));
      return ok(cap(JSON.stringify({
        package: pkg, version: info.versionName, engine,
        copiedToComputer: { folder: out, apks: apks.map((x) => x.computer), ...copied, report: path.join(out, 'report.json') },
        apks: apks.map((x) => ({ device: x.device, size: x.size, contents: x.contents })),
        dataFolders: data,
        next: 'list_files / read_file to dig into a folder; copy_from_device for anything else; copy_data:true copies the OBB and external data.',
      }, null, 2), 60000));
    },

    async list_files(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'browsing files');
      const depth = Math.min(3, Math.max(1, +a.depth || 1));
      const lines = []; let count = 0;
      const walk = async (dir, level) => {
        const r = await ls(ctx.s.serial, ctx.d, dir);
        if (r.error) { lines.push(`${'  '.repeat(level)}(${r.error}: ${dir})`); return; }
        for (const i of r.items) {
          if (++count > 800) return;
          lines.push(`${'  '.repeat(level)}${i.dir ? i.name + '/' : `${i.name}  ${fmt(i.size)}`}  ${i.mtime}${i.link ? ` → ${i.link}` : ''}`);
          if (i.dir && !i.link && level + 1 < depth) await walk(i.path, level + 1);
        }
      };
      await walk(a.path, 0);
      return ok(cap(`${a.path}${count > 800 ? ' (first 800 entries)' : ''}\n${lines.join('\n') || '(empty)'}`));
    },

    async read_file(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'reading a file');
      const max = Math.min(1e6, Math.max(1, +a.max_bytes || 65536));
      const asRoot = needsRoot(a.path);
      const size = +(await sh(ctx.s.serial, `stat -c %s ${q(a.path)} 2>&1`, { asRoot, d: ctx.d })).trim();
      if (!Number.isFinite(size)) throw new Error(`Can't read ${a.path} (missing, a folder, or no permission).`);
      const b64 = (await sh(ctx.s.serial, `head -c ${max} ${q(a.path)} | base64`, { asRoot, d: ctx.d, timeout: 120000 })).replace(/\s+/g, '');
      const buf = Buffer.from(b64, 'base64');
      const nonText = buf.slice(0, 4096).filter((c) => c === 0 || (c < 9) || (c > 13 && c < 32)).length;
      if (nonText < 8) return ok(`${a.path} (${fmt(size)}${size > max ? `, first ${fmt(max)} shown` : ''}):\n\n${buf.toString('utf8')}`);
      const magic = buf.slice(0, 8).toString('hex');
      const kind = /^504b0304/.test(magic) ? 'zip archive (APK/OBB/asset bundle?)' : /^89504e47/.test(magic) ? 'PNG image' : /^ffd8ff/.test(magic) ? 'JPEG image' : /^53514c69/.test(magic) ? 'SQLite database' : /^7f454c46/.test(magic) ? 'ELF native library' : /^556e6974/.test(magic) ? 'Unity asset bundle (UnityFS)' : /^1f8b/.test(magic) ? 'gzip' : 'binary';
      const strings = (buf.toString('latin1').match(/[\x20-\x7e]{5,}/g) || []).slice(0, 80);
      return ok(`${a.path}: ${kind}, ${fmt(size)}. First bytes: ${buf.slice(0, 64).toString('hex').replace(/(..)/g, '$1 ').trim()}\nReadable strings:\n${strings.join('\n')}\n\n(Use copy_from_device to get the whole file onto the computer.)`);
    },

    async copy_from_device(a) {
      const ctx = live(a.device);
      const paths = Array.isArray(a.paths) ? a.paths : [a.paths].filter(Boolean);
      if (!paths.length) throw new Error('Give one or more device paths.');
      let dir = a.to ? String(a.to).replace(/^~(?=$|[\\/])/, os.homedir()) : await outDirFor(ctx.d, 'files');
      fs.mkdirSync(dir, { recursive: true });
      const done = [];
      for (const p of paths) { activity(ctx.d.id, `copying ${path.posix.basename(p)} to the computer`); done.push({ device: p, computer: await pull(ctx, p, dir) }); }
      return ok({ copied: done, folder: dir });
    },

    async copy_to_device(a) {
      const ctx = live(a.device);
      const local = String(a.local_path || '').replace(/^~(?=$|[\\/])/, os.homedir());
      if (!fs.existsSync(local)) throw new Error(`No such file on the computer: ${local}`);
      const to = a.to || '/sdcard/Download/';
      activity(ctx.d.id, `copying ${path.basename(local)} onto the device`);
      await adb.push(ctx.s.serial, local, to);
      await adb.scan(ctx.s.serial, to.endsWith('/') ? to + path.basename(local) : to);
      broadcast('files:changed', { id: ctx.d.id });
      return ok(`Copied ${path.basename(local)} to ${to} on ${ctx.d.name}.`);
    },

    async shell(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, `running: ${String(a.command).slice(0, 40)}`);
      const t = Math.min(600, Math.max(1, +a.timeout || 60)) * 1000;
      const out = await sh(ctx.s.serial, `${a.command} 2>&1`, { asRoot: !!a.root, d: ctx.d, timeout: t });
      return ok(cap(out || '(no output)'));
    },

    async logcat(a) {
      const ctx = live(a.device);
      activity(ctx.d.id, 'reading the log');
      if (a.clear) { await adb.shell(ctx.s.serial, 'logcat -c'); return ok('Log cleared. Reproduce the problem, then call logcat again.'); }
      const n = Math.min(2000, Math.max(10, +a.lines || 200));
      let filter = '';
      if (a.package) { const pkg = await resolvePackage(ctx.s.serial, a.package); const pid = (await adb.shell(ctx.s.serial, `pidof ${q(pkg)}`).catch(() => '')).trim().split(/\s+/)[0]; if (!pid) return ok(`${pkg} isn't running right now. Open it (open_app) and call logcat again.`); filter = ` --pid=${pid}`; }
      const lvl = /^[VDIWEF]$/i.test(a.level || '') ? ` *:${a.level.toUpperCase()}` : '';
      return ok(cap(await adb.shell(ctx.s.serial, `logcat -d -v time -t ${n}${filter}${lvl}`, { timeout: 30000 }) || '(empty)'));
    },

    async set_location(a) {
      const ctx = live(a.device);
      let lat = +a.lat, lng = +a.lng, label = `${lat}, ${lng}`;
      if (a.city) { const c = cities.find((x) => x.name.toLowerCase() === String(a.city).toLowerCase() || x.id === a.city); if (!c) throw new Error(`Unknown city. Droid knows: ${cities.map((x) => x.name).join(', ')}. Or give lat/lng.`); lat = c.lat; lng = c.lng; label = c.name; }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('Give lat and lng, or a city.');
      activity(ctx.d.id, `moving GPS to ${label}`);
      await ctx.c.setGps({ lat, lng });
      return ok(`GPS set to ${label} (until the device restarts; change it for good in the device's Location panel).`);
    },
  };

  async function handle(name, args, client) {
    const fn = H[name];
    if (!fn) return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
    who = /codex|gpt|openai/i.test(client || '') ? 'Codex' : /claude|anthropic/i.test(client || '') ? 'Claude' : (client || 'AI');
    try { return await fn(args || {}); }
    catch (e) { return { content: [{ type: 'text', text: 'Error: ' + (e.message || e) }], isError: true }; }
  }
  return { handle, H };
}

module.exports = { makeHandlers, detectEngine, summariseZip, ENGINES };
