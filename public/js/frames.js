// 映像のコマの番号と時刻の対応、コマへの移動、サンプルの解析です。
import { readBurnedFrame } from './metrics.js';

import { frameAt, middleOf } from './frame-time.js';
export { frameAt, middleOf };

export function seekFrame(video, frame, fps) {
  return new Promise((ok, no) => {
    const target = middleOf(frame, fps);
    if (!video.seeking && Math.abs(video.currentTime - target) < 1e-4 && video.readyState >= 2) { ok(); return; }
    const timer = setTimeout(() => { off(); no(new Error(`コマ ${frame} へ移れませんでした`)); }, 10000);
    const done = () => { off(); ok(); }, off = () => { clearTimeout(timer); video.removeEventListener('seeked', done); };
    video.addEventListener('seeked', done); video.currentTime = target;
  });
}

const probe = new OffscreenCanvas(224, 32), pctx = probe.getContext('2d', { willReadFrequently: true });
/** 描いた画像の左下から、焼き込んだコマ番号を読みます */
export function burnedFrame(source) {
  pctx.drawImage(source, 0, 688, 224, 32, 0, 0, 224, 32);
  const d = pctx.getImageData(0, 0, 224, 32).data;
  return readBurnedFrame((x, y) => { const i = ((y - 688) * 224 + x) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3; });
}

/** 全コマを順に検出します。検出を待つ間に次のコマを取り出して、時間を縮めます */
export async function analyze({ video, detector, fps, count, signal, onframe }) {
  const ms = [], t0 = performance.now(); let before = Promise.resolve(), mismatch = 0;
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) break;
    await seekFrame(video, i, fps);
    const bitmap = await createImageBitmap(video); if (burnedFrame(bitmap) !== i) mismatch++;
    await before; if (signal?.aborted) { bitmap.close(); break; }
    before = detector.detect(bitmap, { minScore: 0.2 }).then((r) => { ms.push(r.ms); onframe(i, r.boxes.map((b) => [b[0], +b[1].toFixed(3), ...b.slice(2).map((v) => +v.toFixed(1))]), r.ms); });
    before.catch(() => {});
  }
  await before;
  const mid = (k) => { const a = ms.map((m) => m[k]).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
  return { frames: ms.length, seconds: (performance.now() - t0) / 1000, mismatch, median: { pre: mid('pre'), infer: mid('infer'), post: mid('post') } };
}
