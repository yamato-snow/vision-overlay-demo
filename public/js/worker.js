// 物体検出を画面と別のスレッドで行います。映像はこの中だけで使い、どこにも送りません。
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { INPUT, fitRatio, toTensor, decode } from './yolox.js';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
ort.env.logLevel = 'error';

const canvas = new OffscreenCanvas(INPUT, INPUT);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
ctx.imageSmoothingQuality = 'medium';
const input = new Float32Array(3 * INPUT * INPUT);
let session = null;

async function load(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`モデルを読み込めませんでした（${res.status}）`);
  const total = +res.headers.get('content-length') || 0, parts = []; let got = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); got += value.length; self.postMessage({ type: 'progress', got, total });
  }
  const bytes = new Uint8Array(got); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
  await session?.release();
  session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input.fill(114), [1, 3, INPUT, INPUT]) }); // 1回目は遅いので、先に空の画像で動かします
}

async function detect(bitmap, minScore) {
  const t0 = performance.now(), { width, height } = bitmap, r = fitRatio(width, height);
  ctx.fillStyle = 'rgb(114,114,114)'; ctx.fillRect(0, 0, INPUT, INPUT);
  ctx.drawImage(bitmap, 0, 0, Math.round(width * r), Math.round(height * r));
  toTensor(ctx.getImageData(0, 0, INPUT, INPUT).data, INPUT, input);
  const t1 = performance.now();
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, INPUT, INPUT]) });
  const t2 = performance.now(), tensor = out[session.outputNames[0]];
  const boxes = decode(tensor.data, r, width, height, minScore); tensor.dispose?.();
  return { boxes, ms: { pre: t1 - t0, infer: t2 - t1, post: performance.now() - t2 } };
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') { await load(m.url); self.postMessage({ id: m.id, ok: true, threads: ort.env.wasm.numThreads }); }
    else if (m.type === 'detect') {
      const r = await detect(m.bitmap, m.minScore);
      // 検出に使った画像をそのまま返します。画面はこの画像と枠を一緒に描くので、両者がずれません
      self.postMessage({ id: m.id, ok: true, ...r, bitmap: m.keep ? m.bitmap : null }, m.keep ? [m.bitmap] : []);
      if (!m.keep) m.bitmap.close();
    }
  } catch (e) { self.postMessage({ id: m.id, ok: false, error: String(e?.message ?? e) }); }
};
