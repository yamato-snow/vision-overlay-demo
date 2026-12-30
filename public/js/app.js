import { Detector, MODELS } from './detector.js';
import { analyze, burnedFrame, frameAt, middleOf } from './frames.js';
import { parseSensor, compare, summarize, worstSpans, findOffset, leadPoints, pickLead, toCsv } from './metrics.js';
import { drawBoxes, drawTruth } from './overlay.js';
import { Chart } from './chart.js';
import { setupCamera } from './camera.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), canvas = $('view'), ctx = canvas.getContext('2d');
const S = { model: 'tiny', results: {}, offset: 0, minScore: 0.3, limit: 1, frame: 0, table: [], scene: null, rows: [], job: null, checked: 0, wrong: 0 };
const detector = new Detector(), camDetector = new Detector();
const m = (v, n = 2) => v === null ? '－' : `${v.toFixed(n)}m`, pc = (v) => v === null ? '－' : `${(v * 100).toFixed(0)}%`, signed = (v) => v === null ? '－' : `${v > 0 ? '+' : ''}${v.toFixed(2)}m`;
const span = (s) => { const a = (s.from / S.scene.fps).toFixed(1), b = (s.to / S.scene.fps).toFixed(1); return a === b ? `${a}秒` : `${a}〜${b}秒`; };
const tableOf = (key) => compare({ frames: S.results[key].frames, rows: S.rows, scene: S.scene, offset: S.offset, minScore: S.minScore });

// ---- 映像の描画 ----
function paint(source, frame) {
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const burned = burnedFrame(source), scale = canvas.width / Math.max(200, canvas.clientWidth), dets = S.results[S.model]?.frames[frame], row = S.table[frame];
  if ($('show-truth').checked) drawTruth(ctx, S.scene.truth[frame], scale);
  if ($('show-rec').checked && dets) { const use = dets.filter((d) => d[1] >= S.minScore), lead = pickLead(use, S.scene, S.minScore); drawBoxes(ctx, use, { scale, lead: lead ?? undefined, distance: row?.estimated ?? null }); }
  S.frame = frame; S.checked++; if (burned !== frame) S.wrong++;
  $('seek').value = frame; $('seek').setAttribute('aria-valuetext', `${(frame / S.scene.fps).toFixed(2)}秒`); chart.seek(frame);
  $('now').textContent = `${(frame / S.scene.fps).toFixed(2)}秒　計測値 ${m(row?.measured ?? null, 1)}　認識 ${row?.status === '先行車を見逃し' ? '見逃し' : m(row?.estimated ?? null, 1)}　誤差 ${signed(row?.error ?? null)}`;
  $('sync').textContent = `映像のコマ ${burned ?? '読めません'}　枠のコマ ${frame}　${burned === frame ? '一致' : '不一致'}`;
  canvas.dataset.frame = frame; canvas.dataset.burned = burned; canvas.dataset.wrong = S.wrong; canvas.dataset.checked = S.checked;
  document.querySelectorAll('#spans button').forEach((b) => b.setAttribute('aria-current', frame >= +b.dataset.from && frame <= +b.dataset.to));
}
/** VideoFrame は画像と時刻を1つの物として持つので、取り出した後に映像が進んでも番号がずれません */
function grab(meta) {
  if (video.readyState < 2) return;
  if ('VideoFrame' in window) { try { const f = new VideoFrame(video); try { paint(f, frameAt(f.timestamp / 1e6, S.scene.fps, S.scene.frames)); } finally { f.close(); } return; } catch { /* 取り出せないブラウザでは下の方法を使います */ } }
  paint(video, frameAt(meta?.mediaTime ?? video.currentTime, S.scene.fps, S.scene.frames));
}
function loop(_, meta) { grab(meta); if (!video.paused) nextFrame(); }
const nextFrame = () => 'requestVideoFrameCallback' in video ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(() => loop());
let target = 0, busy = false;
async function go(frame) { // 続けて押されたときは、最後に指定されたコマだけへ移ります
  target = Math.max(0, Math.min(S.scene.frames - 1, frame)); video.pause(); if (busy) return; busy = true;
  try { while (true) { const to = target; if (Math.abs(video.currentTime - middleOf(to, S.scene.fps)) > 1e-4) { await new Promise((k) => { video.addEventListener('seeked', k, { once: true }); video.currentTime = middleOf(to, S.scene.fps); }); } grab(); if (to === target) break; } } finally { busy = false; }
}
const step = (d) => go((busy ? target : S.frame) + d);
async function toggle() { if (!video.paused) { video.pause(); return; } if (S.frame >= S.scene.frames - 1) await go(0); video.play().catch(() => {}); }
video.addEventListener('play', () => { $('play').textContent = '一時停止'; nextFrame(); });
video.addEventListener('pause', () => { $('play').textContent = '再生'; if (!busy) requestAnimationFrame(() => grab()); });

// ---- 集計 ----
const chart = new Chart($('chart'), { onpick: go });
function refresh() {
  S.table = tableOf(S.model); chart.draw(S.table, S.scene, S.limit);
  $('models').replaceChildren(...Object.entries(MODELS).map(([key, v]) => {
    const s = summarize(tableOf(key)), tr = document.createElement('tr'), st = S.results[key].stat;
    tr.innerHTML = `<td>${v.name}</td><td class="num">${m(s.mae)}</td><td class="num">${s.frames ? pc(s.missed / s.frames) : '－'}</td><td class="num">${st ? (st.median.pre + st.median.infer + st.median.post).toFixed(0) + 'ms' : '－'}</td>`;
    tr.tabIndex = 0; tr.setAttribute('role', 'button'); tr.setAttribute('aria-pressed', key === S.model); tr.dataset.model = key; return tr;
  }));
  const rows = [['全体', S.table], ...S.scene.sections.map((s) => [s.name, S.table.filter((r) => r.cond === s.name)])];
  $('cond').innerHTML = `<thead><tr><th>条件</th><th>誤差</th><th>偏り</th><th>95%</th><th>最大</th><th>見逃し</th><th>検出率</th><th>誤検出</th><th>重なり</th></tr></thead><tbody>${rows.map(([n, t]) => { const s = summarize(t); return `<tr><th>${n}</th>${[m(s.mae), signed(s.bias), m(s.p95), m(s.max), `${s.missed}コマ`, pc(s.recall), `${s.fp}件`, pc(s.iou)].map((v) => `<td class="num">${v}</td>`).join('')}</tr>`; }).join('')}</tbody>`;
  const spans = worstSpans(S.table, S.limit).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === '誤差' ? -1 : 1) || Math.abs(b.peak.error ?? 0) - Math.abs(a.peak.error ?? 0) || b.count - a.count);
  $('spans').innerHTML = spans.length ? spans.map((s, i) => `<li><button data-from="${s.from}" data-to="${s.to}" data-go="${s.peak.frame}"><i>${i + 1}</i><span>${s.cond}</span><span class="num">${span(s)}</span><b class="num">${s.kind === '誤差' ? signed(s.peak.error) : `見逃し ${s.count}コマ`}</b></button></li>`).join('') : '<li style="padding:14px">この条件に当たるコマはありません。</li>';
  $('spans-n').textContent = `${spans.length}件`;
  $('score-v').textContent = S.minScore.toFixed(2); $('offset-v').textContent = `${S.offset > 0 ? '+' : ''}${S.offset.toFixed(2)}秒`;
  const r = S.results[S.model]; $('origin').textContent = r.here ? `この端末で解析した結果です。${r.stat ? `${r.stat.frames}コマを${r.stat.seconds.toFixed(1)}秒で処理しました。` : ''}` : '前もって計算した結果を表示しています。同じモデルを、この端末で動かして確かめられます。';
  if (!busy && video.readyState >= 2 && video.paused) grab();
}
function auto() {
  const r = findOffset(S.rows, leadPoints(S.results[S.model].frames, S.scene, S.minScore));
  if (r) { S.offset = r.offset; $('offset').value = r.offset; $('auto-v').textContent = `${r.offset.toFixed(2)}秒に合わせました。`; } else $('auto-v').textContent = '比べられるコマが足りません。確信度の下限を下げてください。';
  refresh();
}
async function run() {
  const key = S.model, before = S.results[key], ctrl = new AbortController(), scan = $('scan'); S.job = ctrl; camera.stop();
  $('run').disabled = true; $('stop').hidden = false; $('run-err').textContent = ''; $('bar').hidden = false; $('bar').value = 0;
  try {
    $('origin').textContent = 'モデルを読み込んでいます。'; await detector.load(key); if (ctrl.signal.aborted) return;
    if (!scan.src) scan.src = video.src; if (scan.readyState < 2) await new Promise((ok, no) => { scan.addEventListener('loadeddata', ok, { once: true }); scan.addEventListener('error', () => no(new Error('映像を読み込めませんでした。')), { once: true }); scan.load(); });
    const frames = Array(S.scene.frames).fill(null); S.results[key] = { frames, stat: null, here: true }; let last = 0;
    const stat = await analyze({ video: scan, detector, fps: S.scene.fps, count: S.scene.frames, signal: ctrl.signal, onframe: (i, boxes, ms) => {
      frames[i] = boxes; $('bar').value = i + 1; if (performance.now() - last > 500) { last = performance.now(); refresh(); $('origin').textContent = `${i + 1} / ${S.scene.frames}コマ　1コマ ${(ms.pre + ms.infer + ms.post).toFixed(0)}ミリ秒`; }
    } });
    if (!ctrl.signal.aborted) S.results[key] = { frames, stat, here: true }; window.lastStat = stat;
  } catch (e) { ctrl.abort(); $('run-err').textContent = `解析できませんでした。${e.message}`; } finally {
    if (ctrl.signal.aborted) S.results[key] = before;
    S.job = null; $('run').disabled = false; $('stop').hidden = true; $('bar').hidden = true; refresh();
  }
}
function csv() {
  const url = URL.createObjectURL(new Blob([toCsv(S.table)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = `sample-${S.model}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); $('csv-v').textContent = `${S.table.length}行を書き出しました。`;
}

// ---- 操作 ----
$('play').onclick = toggle; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('seek').oninput = (e) => go(+e.target.value); $('rate').onchange = (e) => { video.playbackRate = +e.target.value; };
$('show-rec').onchange = $('show-truth').onchange = () => { if (video.paused) grab(); };
$('score').oninput = (e) => { S.minScore = +e.target.value; refresh(); };
$('offset').oninput = (e) => { S.offset = +e.target.value; $('auto-v').textContent = ''; refresh(); };
$('auto').onclick = auto; $('run').onclick = run; $('stop').onclick = () => S.job?.abort(); $('csv').onclick = csv;
$('limit').onchange = (e) => { S.limit = +e.target.value; refresh(); };
$('spans').onclick = (e) => { const b = e.target.closest('button'); if (b) { go(+b.dataset.go); if (innerWidth <= 1080) canvas.scrollIntoView({ block: 'start' }); } };
const choose = (e) => { const tr = e.target.closest('tr[data-model]'); if (!tr || S.job) return; S.model = tr.dataset.model; refresh(); $('models').querySelector('[aria-pressed=true]').focus({ preventScroll: true }); };
$('models').onclick = choose; $('models').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(e); } };
addEventListener('keydown', (e) => {
  if ($('p-sample').hidden || !S.scene || e.target.closest?.('button,select,input,tr,a')) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
});
const camera = setupCamera(camDetector), tabs = ['sample', 'camera'];
function tab(name) { for (const t of tabs) { const on = t === name; $(`p-${t}`).hidden = !on; $(`tab-${t}`).setAttribute('aria-selected', on); $(`tab-${t}`).tabIndex = on ? 0 : -1; } if (name === 'camera') { video.pause(); S.job?.abort(); } else { camera.stop(); if (S.scene) refresh(); } }
tabs.forEach((t, i) => { $(`tab-${t}`).onclick = () => tab(t); $(`tab-${t}`).onkeydown = (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[1 - i]; tab(n); $(`tab-${n}`).focus(); } }; });

// ---- 始まり ----
try {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; };
  const movie = get('sample/drive.mp4').then((r) => r.blob()); movie.catch(() => {});
  const [scene, sensor, nano, tiny] = await Promise.all([get('sample/scene.json').then((r) => r.json()), get('sample/sensor.csv').then((r) => r.text()), get('sample/result-nano.json').then((r) => r.json()), get('sample/result-tiny.json').then((r) => r.json())]);
  Object.assign(S, { scene, rows: parseSensor(sensor), results: { nano, tiny } });
  // 配信元が途中からの読み出し（Range）に応じないと、シークが先頭に戻ります。先に全部を読み込んでから開きます
  const loaded = new Promise((ok, no) => { video.addEventListener('loadeddata', ok, { once: true }); video.addEventListener('error', () => no(new Error('映像')), { once: true }); });
  video.src = URL.createObjectURL(await movie); video.load(); await loaded; $('loading').hidden = true;
  S.offset = findOffset(S.rows, leadPoints(tiny.frames, scene, S.minScore)).offset; $('offset').value = S.offset;
  $('auto-v').textContent = '自動で合わせた値です。'; await go(45); refresh(); document.body.dataset.ready = '1';
} catch (e) { $('loading').hidden = true; $('run-err').textContent = `サンプルを読み込めませんでした（${e.message}）。画面を読み込み直してください。`; }
