// カメラの映像をその場で検出します。検出に使った画像そのものに枠を描くので、動きが速くても枠がずれません。
import { drawBoxes } from './overlay.js';
import { nameOf } from './yolox.js';
const $ = (id) => document.getElementById(id);
const REASON = {
  NotAllowedError: 'カメラの使用が許可されていません。ブラウザのアドレス欄の近くにあるカメラの設定で許可してから、もう一度押してください。',
  NotFoundError: 'カメラが見つかりません。カメラをつないでから、もう一度押してください。',
  NotReadableError: 'カメラを開けませんでした。ほかのアプリがカメラを使っていれば、閉じてから押してください。',
};
export function setupCamera(detector) {
  const video = $('cam-video'), canvas = $('cam-view'), ctx = canvas.getContext('2d'); let run = 0, stream = null;
  const cover = (msg) => { $('cam-msg').textContent = msg; $('cam-cover').hidden = false; };
  function stop(msg = 'カメラを止めました。') {
    run++; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height); $('cam-stop').disabled = true; $('cam-start').disabled = false; cover(msg);
    $('cam-found').textContent = 'まだありません'; $('cam-fps').textContent = $('cam-ms').textContent = '－';
  }
  async function start() {
    const me = ++run; $('cam-start').disabled = true; stream?.getTracks().forEach((t) => t.stop()); stream = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('このブラウザではカメラを使えません。');
      cover('カメラの許可を待っています。');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: $('cam-face').value, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (me !== run) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; $('cam-stop').disabled = false; video.srcObject = s; await video.play();
      s.getVideoTracks()[0].addEventListener('ended', () => me === run && stop('カメラの接続が切れました。'));
      cover('モデルを読み込んでいます。'); detector.onprogress = (g, t) => { if (me === run) $('cam-msg').textContent = `モデルを読み込んでいます。${t ? Math.min(100, Math.round(g / t * 100)) + '%' : ''}`; };
      const model = $('cam-model').value; await detector.load(model); if (me !== run) return;
      $('cam-cover').hidden = true; const times = []; let shown = 0;
      while (me === run) {
        const bitmap = await createImageBitmap(video), r = await detector.detect(bitmap, { minScore: 0.4, keep: true });
        if (me !== run) { r.bitmap.close(); return; }
        const { width: w, height: h } = r.bitmap; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        const mirror = $('cam-face').value === 'user';
        ctx.save(); if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); } ctx.drawImage(r.bitmap, 0, 0); ctx.restore(); r.bitmap.close();
        const box = canvas.getBoundingClientRect(); drawBoxes(ctx, r.boxes, { scale: 1 / Math.max(0.05, Math.min(box.width / w, box.height / h)), mirror: mirror ? w : 0 });
        const now = performance.now(); times.push([now, r.ms.pre + r.ms.infer + r.ms.post]); if (times.length > 30) times.shift();
        if (now - shown > 400 && times.length > 2) { // 数字は読める速さで替えます
          shown = now; const c = new Map(); r.boxes.forEach((b) => c.set(nameOf(b[0]), (c.get(nameOf(b[0])) ?? 0) + 1));
          $('cam-found').textContent = [...c].map(([k, n]) => `${k} ${n}`).join('、') || '見つかっていません';
          $('cam-fps').textContent = `毎秒 ${((times.length - 1) * 1000 / (now - times[0][0])).toFixed(1)}回`; $('cam-ms').textContent = `${(times.reduce((a, t) => a + t[1], 0) / times.length).toFixed(0)}ミリ秒`;
        }
        await new Promise((k) => requestAnimationFrame(k));
      }
    } catch (e) { if (me === run) stop(REASON[e.name] ?? `始められませんでした。${e.message}`); }
  }
  $('cam-start').onclick = start; $('cam-stop').onclick = () => stop();
  for (const id of ['cam-model', 'cam-face']) $(id).onchange = () => { if (stream) start(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stop('画面が隠れたので、カメラを止めました。'); });
  return { stop: () => { if (stream || $('cam-start').disabled) stop(); } };
}
