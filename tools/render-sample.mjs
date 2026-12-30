// サンプルの映像、正解の枠、架空の計測値を作ります。 node tools/render-sample.mjs [--still 0,200]
import { chromium } from 'playwright-core'; import { spawn } from 'node:child_process'; import { writeFileSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs'; import { FPS, FRAMES, W, H, FOCAL, CAR_W, SECTIONS, sensorRows } from './scene/motion.mjs';
const still = process.argv[2] === '--still' ? process.argv[3].split(',').map(Number) : null;
const s = await serve('.'), b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), p = await b.newPage();
p.on('pageerror', (e) => { console.error(e); process.exitCode = 1; }); p.on('console', (m) => m.type() === 'error' && console.error(m.text()));
await p.goto(`${s.url}/tools/scene/index.html`); await p.waitForFunction('window.ready', null, { timeout: 60000 }); mkdirSync('.work', { recursive: true });
const shot = (i) => p.evaluate((n) => window.frameJpeg(n), i), buf = (r) => Buffer.from(r.data.split(',')[1], 'base64');
if (still) for (const i of still) { const r = await shot(i); writeFileSync(`.work/still-${i}.jpg`, buf(r)); console.log(i, JSON.stringify(r.truth)); }
else {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-g', '15', '-bf', '0', '-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', 'public/sample/drive.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const truth = []; for (let i = 0; i < FRAMES; i++) { const r = await shot(i); truth.push(r.truth); if (!ff.stdin.write(buf(r))) await new Promise((k) => ff.stdin.once('drain', k)); if (i % 100 === 0) console.log(i); }
  ff.stdin.end(); await new Promise((k) => ff.on('close', k));
  writeFileSync('public/sample/scene.json', JSON.stringify({ note: '架空のサンプルです', fps: FPS, frames: FRAMES, width: W, height: H, camera: { focalPx: FOCAL, vehicleWidthM: CAR_W }, sections: SECTIONS, truth }));
  writeFileSync('public/sample/sensor.csv', 'sensor_time_s,distance_m\n' + sensorRows().map(([t, d]) => `${t.toFixed(3)},${d.toFixed(2)}`).join('\n') + '\n');
}
await b.close(); s.close();
