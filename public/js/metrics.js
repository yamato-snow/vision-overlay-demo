// 時刻合わせ、距離の計算、集計です。DOM に触れない関数だけを置き、node --test で確かめます。
import { VEHICLES, iou } from './yolox.js';

export const MAX_GAP = 0.15; // これより長く欠けた所は補間しません（秒）

export function parseSensor(text) {
  return text.trim().split(/\r?\n/).slice(1).map((l) => l.split(',').map(Number)).filter((r) => r.length >= 2 && r.every(Number.isFinite)).sort((a, b) => a[0] - b[0]);
}

/** 時刻 t の計測値を直線で補間します。前後が離れすぎているときは null を返します */
export function sampleAt(rows, t, maxGap = MAX_GAP) {
  let lo = 0, hi = rows.length - 1;
  if (hi < 0 || t < rows[0][0] || t > rows[hi][0]) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m][0] <= t) lo = m; else hi = m; }
  const [t0, v0] = rows[lo], [t1, v1] = rows[hi];
  if (t === t0) return v0; if (t === t1) return v1;
  if (t1 - t0 > maxGap) return null;
  return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
}

/** 先行車を選びます。自分の車線の範囲に底辺の中央が入る乗り物のうち、いちばん手前の1台です。正解は使いません */
export function pickLead(dets, scene, minScore) {
  const cx = scene.width / 2, horizon = scene.height / 2; let best = null;
  for (const d of dets) {
    const [cls, score, x, y, w, h] = d; if (!VEHICLES.has(cls) || score < minScore) continue;
    const bottom = y + h, half = Math.max(24, (bottom - horizon) * 1.2); // 手前ほど車線は広く写ります（1.75m ÷ カメラの高さ 1.45m）
    if (Math.abs(x + w / 2 - cx) > half) continue;
    if (!best || bottom > best[3] + best[5]) best = d;
  }
  return best;
}
export const boxDistance = (w, camera) => camera.focalPx * camera.vehicleWidthM / w;

/** 認識の距離と計測値の時計のずれを求めます。差のばらつき（標準偏差）が最も小さいずれを選びます */
export function findOffset(rows, points, { from = -1, to = 1, step = 0.01 } = {}) {
  let best = null; const curve = [];
  const n = Math.round((to - from) / step);
  for (let k = 0; k <= n; k++) {
    const off = +(from + k * step).toFixed(4), diffs = [];
    for (const [t, d] of points) { const m = sampleAt(rows, t + off); if (m !== null) diffs.push((d - m) / m); }
    if (diffs.length < Math.max(20, points.length * 0.5)) { curve.push([off, null]); continue; }
    diffs.sort((a, b) => a - b); // 大きく外れたコマに引っ張られないよう、両端の1割を外します
    const cut = Math.floor(diffs.length * 0.1), mid = diffs.slice(cut, diffs.length - cut), mean = mid.reduce((a, b) => a + b, 0) / mid.length;
    const sd = Math.sqrt(mid.reduce((a, b) => a + (b - mean) ** 2, 0) / mid.length);
    curve.push([off, sd]); if (!best || sd < best.sd) best = { offset: off, sd };
  }
  return best && { ...best, curve };
}
export const leadPoints = (frames, scene, minScore) => frames.flatMap((dets, i) => { const d = dets && pickLead(dets, scene, minScore); return d ? [[i / scene.fps, boxDistance(d[4], scene.camera)]] : []; });

/** 1コマごとの比較表を作ります */
export function compare({ frames, rows, scene, offset, minScore }) {
  return Array.from({ length: scene.frames }, (_, i) => {
    const t = i / scene.fps, dets = frames[i], truth = scene.truth[i], lead = truth.find((b) => b[4]);
    const measured = sampleAt(rows, t + offset), cond = scene.sections.find((s) => i >= s.from && i <= s.to)?.name ?? '';
    const base = { frame: i, t, cond, measured, estimated: null, error: null, iou: null, score: null, tp: 0, fp: 0, fn: 0 };
    if (!dets) return { ...base, status: '未解析' };
    const used = dets.filter((d) => VEHICLES.has(d[0]) && d[1] >= minScore), rest = new Set(truth.keys());
    let tp = 0; // 確信度の高い順に、まだ相手のいない正解と組にします
    for (const d of used) { let hit = -1, top = 0.5; for (const k of rest) { const v = iou(d.slice(2), truth[k]); if (v >= top) { top = v; hit = k; } } if (hit >= 0) { rest.delete(hit); tp++; } }
    const pick = pickLead(used, scene, minScore), estimated = pick ? boxDistance(pick[4], scene.camera) : null;
    const error = estimated !== null && measured !== null ? estimated - measured : null;
    return { ...base, estimated, error, iou: pick && lead ? iou(pick.slice(2), lead) : null, score: pick ? pick[1] : null, tp, fp: used.length - tp, fn: rest.size, status: !pick ? '先行車を見逃し' : measured === null ? '計測値が欠け' : '比較できた' };
  });
}

export const quantile = (sorted, q) => { if (!sorted.length) return null; const p = (sorted.length - 1) * q, i = Math.floor(p); return sorted[i] + ((sorted[i + 1] ?? sorted[i]) - sorted[i]) * (p - i); };

export function summarize(table) {
  const done = table.filter((r) => r.status !== '未解析'), errs = done.filter((r) => r.error !== null).map((r) => r.error), abs = errs.map(Math.abs).sort((a, b) => a - b);
  const sum = (k) => done.reduce((a, r) => a + r[k], 0), tp = sum('tp'), fp = sum('fp'), fn = sum('fn'), ious = done.filter((r) => r.iou !== null);
  const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  return {
    frames: done.length, compared: errs.length, mae: avg(abs), bias: avg(errs), rmse: errs.length ? Math.sqrt(avg(errs.map((e) => e * e))) : null,
    p95: quantile(abs, 0.95), max: abs.length ? abs[abs.length - 1] : null, missed: done.filter((r) => r.status === '先行車を見逃し').length,
    precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, iou: avg(ious.map((r) => r.iou)), tp, fp, fn,
  };
}

/** 誤差の大きいコマを、近いコマどうしで1つの区間にまとめて並べます。見逃しの続いた区間も出します */
export function worstSpans(table, limit, { gap = 5 } = {}) {
  const spans = [];
  const collect = (kind, test, weight) => {
    let cur = null;
    for (const r of table) {
      if (!test(r)) continue;
      if (cur && r.frame - cur.to <= gap && r.cond === cur.cond) { cur.to = r.frame; cur.count++; if (weight(r) > weight(cur.peak)) cur.peak = r; } else spans.push(cur = { kind, cond: r.cond, from: r.frame, to: r.frame, count: 1, peak: r });
    }
  };
  collect('誤差', (r) => r.error !== null && Math.abs(r.error) >= limit, (r) => Math.abs(r.error));
  collect('見逃し', (r) => r.status === '先行車を見逃し', () => 0);
  return spans;
}

const fix = (v, n) => v === null ? '' : v.toFixed(n);
export function toCsv(table) {
  const head = 'frame,time_s,condition,measured_m,estimated_m,error_m,iou,score,status';
  return '\ufeff' + [head, ...table.map((r) => [r.frame, r.t.toFixed(4), r.cond, fix(r.measured, 3), fix(r.estimated, 3), fix(r.error, 3), fix(r.iou, 3), fix(r.score, 3), r.status].join(','))].join('\r\n') + '\r\n';
}

/** 映像の左下に焼き込んだコマ番号の帯を読みます。読めなければ null を返します */
export function readBurnedFrame(getPixel) { // getPixel(x, y) は明るさ 0〜255
  const bits = Array.from({ length: 13 }, (_, k) => getPixel(20 + 16 * k, 700) > 128 ? 1 : 0);
  if (bits[0] !== 1 || bits[1] !== 0 || bits.slice(2, 12).reduce((a, b) => a ^ b, 0) !== bits[12]) return null;
  return bits.slice(2, 12).reduce((a, b) => a * 2 + b, 0);
}
