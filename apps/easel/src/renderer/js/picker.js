// Easel — the colour picker: saturation/value square, hue bar, hex, recent colours and palettes.
'use strict';

const Picker = (() => {
  const PALETTES = {
    'Cartoon': ['#1b1a22', '#ffffff', '#ff5a5f', '#ffb400', '#ffe066', '#3ec46d', '#2a9df4', '#7b5cff', '#ff7ab8', '#8b5a2b'],
    'Skin tones': ['#fde0cc', '#f6cba5', '#eab38c', '#d99a6c', '#c68a63', '#a86b47', '#8d5a3b', '#6b4029', '#4a2c1d', '#f2b8a0'],
    'Shading': ['#8a7fa8', '#6c6390', '#b4a7d6', '#ffe9b8', '#fff6e0', '#3a2f4a', '#e3d5ff', '#ffd2a8'],
    'Pastel': ['#ffd6e0', '#ffefc2', '#d5f5e3', '#cde7ff', '#e5d9ff', '#ffe0cc', '#c8f0f0', '#f6f1e7'],
    'Inks': ['#1b1a22', '#2a1f2d', '#1f2a3a', '#3a2416', '#3b1f3f', '#0f3b3a', '#5a5560', '#ffffff'],
    'Earth': ['#5b3a29', '#8c5e3c', '#c28f5c', '#e3c08d', '#7a8450', '#4f6b3a', '#a3a380', '#d6ce93'],
  };
  let hsv = [0, 0, 0.1], root, sv, hue, svK, hueK, hex, cur, recentEl, palEl, palName = 'Cartoon';

  function build(el) {
    root = el; el.innerHTML = `<div class="pk-sv"><canvas width="256" height="150"></canvas><div class="pk-knob"></div></div>
      <div class="pk-hue"><canvas width="256" height="14"></canvas><div class="pk-knob"></div></div>
      <div class="pk-row"><div class="pk-cur"></div><input type="text" spellcheck="false" maxlength="9"><span class="grow"></span><button class="icon-btn" id="pkPick" title="Pick from the canvas (I)" data-icon="pipette"></button></div>
      <div class="swatches" id="pkRecent"></div>
      <div class="pal-name"><select id="pkPal">${Object.keys(PALETTES).map((n) => `<option>${n}</option>`).join('')}</select></div>
      <div class="swatches" id="pkPalette"></div>`;
    sv = el.querySelector('.pk-sv'); hue = el.querySelector('.pk-hue'); svK = sv.querySelector('.pk-knob'); hueK = hue.querySelector('.pk-knob');
    hex = el.querySelector('input'); cur = el.querySelector('.pk-cur'); recentEl = el.querySelector('#pkRecent'); palEl = el.querySelector('#pkPalette');
    drawHue(); hydrateIcons(el);
    const dragIn = (box, fn) => box.addEventListener('pointerdown', (e) => { box.setPointerCapture(e.pointerId); const mv = (ev) => { const r = box.getBoundingClientRect(); fn(Core.clamp((ev.clientX - r.left) / r.width, 0, 1), Core.clamp((ev.clientY - r.top) / r.height, 0, 1)); }; mv(e); const up = () => { box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); commit(); }; box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up); });
    dragIn(sv, (x, y) => { hsv[1] = x; hsv[2] = 1 - y; show(true); });
    dragIn(hue, (x) => { hsv[0] = x * 360; show(true); });
    hex.addEventListener('change', () => { const v = hex.value.trim(); try { const c = Core.parseColor(v[0] === '#' ? v : '#' + v); set(Core.toHex(c[0], c[1], c[2])); commit(); } catch {} });
    el.querySelector('#pkPick').onclick = () => setTool('pick');
    el.querySelector('#pkPal').onchange = (e) => { palName = e.target.value; swatches(); };
    swatches();
  }
  function drawHue() { const g = hue.querySelector('canvas').getContext('2d'); const gr = g.createLinearGradient(0, 0, 256, 0); for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, `hsl(${i * 60},100%,50%)`); g.fillStyle = gr; g.fillRect(0, 0, 256, 14); }
  function drawSV() { const g = sv.querySelector('canvas').getContext('2d'); g.fillStyle = `hsl(${hsv[0]},100%,50%)`; g.fillRect(0, 0, 256, 150); let gr = g.createLinearGradient(0, 0, 256, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 150); gr = g.createLinearGradient(0, 0, 0, 150); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 256, 150); }
  function show(live) {
    drawSV(); svK.style.left = hsv[1] * 100 + '%'; svK.style.top = (1 - hsv[2]) * 100 + '%'; hueK.style.left = hsv[0] / 3.6 + '%';
    const c = hsvToHex(hsv); cur.style.background = c; svK.style.background = c; if (document.activeElement !== hex) hex.value = c;
    if (live) { S.color = c; $('#swatchFill').style.background = c; }
  }
  function commit() { setColor(hsvToHex(hsv)); }
  function set(c) { if (!root) return; const [r, g, b] = Core.parseColor(c); const n = rgbToHsv(r, g, b); if (n[1] < 0.01) n[0] = hsv[0]; hsv = n; show(false); }
  function swatches() {
    const recent = (S.settings.recentColors || []).slice(0, 18);
    recentEl.innerHTML = recent.map((c) => `<div class="sw" title="${c}" style="background:${c}" data-c="${c}"></div>`).join('');
    palEl.innerHTML = PALETTES[palName].map((c) => `<div class="sw" title="${c}" style="background:${c}" data-c="${c}"></div>`).join('');
    root.querySelectorAll('.sw').forEach((s) => (s.onclick = () => { set(s.dataset.c); setColor(s.dataset.c); }));
  }
  function hsvToHex([h, s, v]) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return Core.toHex(f(5) * 255, f(3) * 255, f(1) * 255); }
  function rgbToHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0; if (d) { if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; } return [hh, mx ? d / mx : 0, mx]; }
  return { build, set, swatches, PALETTES };
})();
