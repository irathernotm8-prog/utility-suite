// Cel e2e — makes a green-screen test clip (ffmpeg), starts the stand-in fal.ai, and runs the real app with test/e2e.js.
// Linux: needs xvfb-run. Usage: npm run e2e  (screenshots in test/e2e-out)
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-fal');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-e2e-'));
  const clip = path.join(tmp, 'clip.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=512x512:d=3:r=24', '-vf', "drawbox=x='206+30*sin(2*PI*t)':y=200:w=100:h=180:color=0xc84040:t=fill,drawbox=x='231+30*sin(2*PI*t)':y=140:w=50:h=55:color=0xf0c8aa:t=fill,drawbox=x=216:y=380:w=30:h=70:color=0x7a2828:t=fill,drawbox=x=266:y=380:w=30:h=70:color=0x7a2828:t=fill", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
  const srv = await fake.start({ clip });
  const base = `http://127.0.0.1:${srv.port}`;
  const env = { ...process.env, CEL_E2E: path.join(__dirname, 'e2e.js'), CEL_USER_DATA: path.join(tmp, 'user'), CEL_PROJECTS: path.join(tmp, 'projects'), CEL_FAL_KEY: 'test-key', CEL_FAL_QUEUE: base + '/queue', CEL_FAL_API: base + '/v1', CEL_FAL_SCHEMA: base + '/schema?endpoint_id=', CEL_E2E_OUT: process.env.CEL_E2E_OUT || path.join(__dirname, 'e2e-out') };
  if (process.env.CEL_E2E_AI) { const dst = path.join(tmp, 'user', 'Models', 'isnet-anime'); fs.mkdirSync(dst, { recursive: true }); fs.copyFileSync(path.join(process.env.CEL_E2E_AI, 'isnet-anime', 'model.onnx'), path.join(dst, 'model.onnx')); }
  const electron = require('electron');
  const args = [electron, path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu-sandbox'];
  const cmd = process.platform === 'linux' && !process.env.DISPLAY ? 'xvfb-run' : args.shift();
  const p = spawn(cmd, process.platform === 'linux' && !process.env.DISPLAY ? ['-a', '-s', '-screen 0 1600x1000x24', ...args] : args, { env, stdio: 'inherit' });
  p.on('exit', (code) => { srv.close(); console.log('requests to fal:', srv.log.length, '· output in', tmp); process.exit(code || 0); });
})();
