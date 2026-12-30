// 最初に表示する「前もって計算した結果」を、公開する画面と同じ処理で作ります。
import { chromium } from 'playwright-core'; import { writeFileSync } from 'node:fs'; import { serve } from './serve.mjs';
const s = await serve('public'), b = await chromium.launch({ channel: 'chrome' });
for (const key of ['nano', 'tiny']) { // 速さも測るので、並べずに1つずつ動かします
  const p = await b.newPage(); p.on('pageerror', (e) => console.error(e)); await p.goto(`${s.url}/robots.txt`);
  const r = await p.evaluate(async ({ key, base }) => {
    const [{ Detector }, { analyze }] = await Promise.all([import(`${base}/js/detector.js`), import(`${base}/js/frames.js`)]);
    const scene = await (await fetch(`${base}/sample/scene.json`)).json(), v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(await (await fetch(`${base}/sample/drive.mp4`)).blob()); await new Promise((k) => v.addEventListener('loadeddata', k, { once: true }));
    const d = new Detector(); d.worker = null; const realLoad = d.load.bind(d); Object.defineProperty(document, 'baseURI', { value: `${base}/` }); const t = performance.now(); await realLoad(key); const loadMs = performance.now() - t;
    const frames = Array(scene.frames).fill(null); const stat = await analyze({ video: v, detector: d, fps: scene.fps, count: scene.frames, onframe: (i, x) => { frames[i] = x; } });
    return { frames, stat, loadMs, threads: d.threads };
  }, { key, base: s.url });
  writeFileSync(`public/sample/result-${key}.json`, JSON.stringify({ model: key, stat: { ...r.stat, loadMs: r.loadMs, threads: r.threads }, frames: r.frames }));
  console.log(key, JSON.stringify(r.stat), Math.round(r.loadMs), r.threads); await p.close();
}
await b.close(); s.close();
