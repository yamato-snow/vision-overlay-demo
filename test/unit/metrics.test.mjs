import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import * as M from '../../public/js/metrics.js'; import * as Y from '../../public/js/yolox.js'; import { frameAt, middleOf } from '../../public/js/frame-time.js';
import { SENSOR_OFFSET, leadDistance } from '../../tools/scene/motion.mjs';
const read = (f) => readFileSync(new URL(`../../public/sample/${f}`, import.meta.url), 'utf8');
const scene = JSON.parse(read('scene.json')), rows = M.parseSensor(read('sensor.csv')), res = Object.fromEntries(['nano', 'tiny'].map((k) => [k, JSON.parse(read(`result-${k}.json`)).frames]));
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} と ${b} の差が ${e} を超えました`);

test('枠の重なりを計算できる', () => { near(Y.iou([0, 0, 10, 10], [5, 0, 10, 10]), 50 / 150); assert.equal(Y.iou([0, 0, 1, 1], [5, 5, 1, 1]), 0); });
test('車とトラックとして二重に出た枠は、確信度の高い1つに絞る', () => { const r = Y.nms([[7, 0.5, 0, 0, 10, 10], [2, 0.9, 1, 0, 10, 10], [0, 0.4, 0, 0, 10, 10]]); assert.deepEqual(r.map((d) => d[0]), [2, 0]); });
test('画素を BGR の順に並べる', () => assert.deepEqual([...Y.toTensor(new Uint8ClampedArray([10, 20, 30, 255]), 1)], [30, 20, 10]));
test('モデルの出力を元の映像の座標に戻す', () => {
  const d = new Float32Array(3549 * 85), o = (10 * 52 + 20) * 85; d.set([0.5, 0.5, Math.log(4), Math.log(2), 0.8], o); d[o + 5 + 2] = 1;
  const [r] = Y.decode(d, 0.325, 1280, 720); assert.equal(r[0], 2); near(r[1], 0.8, 1e-6); near(r[2], (164 - 16) / 0.325, 1e-3); near(r[3], (84 - 8) / 0.325, 1e-3); near(r[4], 32 / 0.325, 1e-3); near(r[5], 16 / 0.325, 1e-3);
});
test('コマの番号と時刻を往復しても同じ番号になる', () => { for (let i = 0; i < 600; i++) { assert.equal(frameAt(i / 30, 30, 600), i); assert.equal(frameAt(Math.floor(i / 30 * 1e6) / 1e6, 30, 600), i); assert.equal(frameAt(middleOf(i, 30), 30, 600), i); } });
test('計測値を補間し、長く欠けた所は埋めない', () => { const r = [[0, 10], [0.1, 20], [0.5, 30]]; near(M.sampleAt(r, 0.05), 15); assert.equal(M.sampleAt(r, 0.3), null); assert.equal(M.sampleAt(r, 0.5), 30); assert.equal(M.sampleAt(r, -1), null); assert.equal(M.sampleAt([], 0), null); });
test('正しいずれを入れると、計測値は作ったときの距離に戻る', () => { const e = []; for (let i = 0; i < 600; i++) { const v = M.sampleAt(rows, i / 30 + SENSOR_OFFSET); if (v !== null) e.push(Math.abs(v - leadDistance(i / 30))); } assert.ok(e.length > 550); assert.ok(M.quantile(e.sort((a, b) => a - b), 0.95) < 0.3); });
for (const k of ['nano', 'tiny']) for (const s of [0.3, 0.4, 0.5]) test(`${k} 確信度 ${s} で、時計のずれを0.03秒以内で当てる`, () => near(M.findOffset(rows, M.leadPoints(res[k], scene, s)).offset, SENSOR_OFFSET, 0.03));
test('比べられるコマが足りなければ、ずれを決めない', () => assert.equal(M.findOffset(rows, [[1, 20]]), null));
test('正解の枠をそのまま入れると、検出率100%、誤差は計測のばらつきだけになる', () => { const f = scene.truth.map((t) => t.map((b) => [2, 1, ...b.slice(0, 4)])); const s = M.summarize(M.compare({ frames: f, rows, scene, offset: SENSOR_OFFSET, minScore: 0.3 })); assert.equal(s.recall, 1); assert.equal(s.precision, 1); assert.equal(s.missed, 0); assert.ok(s.mae < 0.2, `${s.mae}`); });
test('未解析のコマは、見逃しに数えない', () => { const f = Array(600).fill(null); f[0] = []; const s = M.summarize(M.compare({ frames: f, rows, scene, offset: 0.35, minScore: 0.3 })); assert.equal(s.frames, 1); assert.equal(s.missed, 1); });
test('続いたコマを1つの区間にまとめ、いちばん悪いコマを選ぶ', () => { const t = [0, 2, 3, 0, 0, 0, 0, 0, 0, 0, -4].map((error, frame) => ({ frame, error, cond: '晴れ', status: '比較できた' })); const s = M.worstSpans(t, 1); assert.deepEqual(s.map((x) => [x.from, x.to, x.peak.frame]), [[1, 2, 2], [10, 10, 10]]); });
test('CSV から画面の集計を計算し直せる', () => { const t = M.compare({ frames: res.tiny, rows, scene, offset: 0.35, minScore: 0.3 }), csv = M.toCsv(t); assert.ok(csv.startsWith('\ufeffframe,')); const l = csv.trim().split('\r\n'); assert.equal(l.length, 601); const e = l.slice(1).map((x) => x.split(',')).filter((c) => c[5] !== '').map((c) => Math.abs(+c[5])); near(e.reduce((a, b) => a + b, 0) / e.length, M.summarize(t).mae, 1e-3); });
test('コマ番号の帯を読み、壊れていれば読まない', () => { const bits = (n) => { const b = [1, 0]; for (let k = 9; k >= 0; k--) b.push(n >> k & 1); b.push(b.slice(2).reduce((a, c) => a ^ c, 0)); return b; }; const px = (b) => (x) => b[(x - 20) / 16] * 255; assert.equal(M.readBurnedFrame(px(bits(599))), 599); const bad = bits(37); bad[5] ^= 1; assert.equal(M.readBurnedFrame(px(bad)), null); });
