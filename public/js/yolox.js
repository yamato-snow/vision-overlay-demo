// YOLOX の前処理と後処理です。画面からもテストからも使えるように、DOM に触れない関数だけを置きます。
export const INPUT = 416;
export const VEHICLES = new Set([2, 5, 7]); // COCO の car / bus / truck
export const COCO = 'person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush'.split(',');
export const JA = { 0: '人', 1: '自転車', 2: '車', 3: 'バイク', 5: 'バス', 7: 'トラック', 9: '信号', 15: '猫', 16: '犬', 24: 'リュック', 25: '傘', 26: 'バッグ', 39: 'ボトル', 41: 'カップ', 45: 'ボウル', 46: 'バナナ', 47: 'りんご', 49: 'オレンジ', 56: '椅子', 57: 'ソファ', 58: '鉢植え', 59: 'ベッド', 60: 'テーブル', 62: '画面', 63: 'ノートPC', 64: 'マウス', 65: 'リモコン', 66: 'キーボード', 67: 'スマートフォン', 73: '本', 74: '時計', 75: '花瓶', 77: 'ぬいぐるみ' };
export const nameOf = (c) => JA[c] ?? COCO[c] ?? `#${c}`;

/** 縦横比を保って 416×416 に収める倍率。左上に寄せ、余りは灰色 114 で埋めます */
export const fitRatio = (w, h, size = INPUT) => Math.min(size / w, size / h);

/** RGBA の画素を、YOLOX が学習したときと同じ「BGR、0〜255、CHW」の並びに替えます */
export function toTensor(rgba, size = INPUT, out = new Float32Array(3 * size * size)) {
  const n = size * size;
  for (let i = 0, p = 0; i < n; i++, p += 4) { out[i] = rgba[p + 2]; out[n + i] = rgba[p + 1]; out[2 * n + i] = rgba[p]; }
  return out;
}

export function iou(a, b) { // [x, y, w, h]
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a[2] * a[3] + b[2] * b[3] - w * h);
}

/** 重なった枠を、確信度の高い順に1つへ絞ります。乗り物どうしは種類が違っても同じ物とみなします */
export function nms(dets, limit = 0.45) {
  const kind = (c) => VEHICLES.has(c) ? 'vehicle' : c, keep = [];
  for (const d of [...dets].sort((a, b) => b[1] - a[1])) {
    if (!keep.some((k) => kind(k[0]) === kind(d[0]) && iou(k.slice(2), d.slice(2)) > limit)) keep.push(d);
  }
  return keep;
}

/** 出力 [3549 × 85] を [種類, 確信度, x, y, w, h]（元の映像の画素）に戻します */
export function decode(data, ratio, width, height, minScore = 0.25, size = INPUT) {
  const found = []; let o = 0;
  for (const stride of [8, 16, 32]) {
    const g = size / stride;
    for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++, o += 85) {
      const obj = data[o + 4]; if (obj < minScore) continue;
      let best = 0, cls = 0;
      for (let c = 0; c < 80; c++) if (data[o + 5 + c] > best) { best = data[o + 5 + c]; cls = c; }
      const score = obj * best; if (score < minScore) continue;
      const cx = (data[o] + gx) * stride, cy = (data[o + 1] + gy) * stride, w = Math.exp(data[o + 2]) * stride, h = Math.exp(data[o + 3]) * stride;
      const x0 = Math.max(0, (cx - w / 2) / ratio), y0 = Math.max(0, (cy - h / 2) / ratio);
      const x1 = Math.min(width, (cx + w / 2) / ratio), y1 = Math.min(height, (cy + h / 2) / ratio);
      if (x1 > x0 && y1 > y0) found.push([cls, score, x0, y0, x1 - x0, y1 - y0]);
    }
  }
  return nms(found);
}
