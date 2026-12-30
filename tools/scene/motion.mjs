// サンプルの映像の動きと条件の定義です。映像、正解の枠、計測値はすべてここから作ります。
export const FPS = 30, FRAMES = 600, W = 1280, H = 720, FOCAL = 1100, CAR_W = 1.8;
export const SECTIONS = [
  { name: '晴れ', from: 0, to: 149 },
  { name: '逆光', from: 150, to: 299 },
  { name: '霧', from: 300, to: 449 },
  { name: '夜', from: 450, to: 599 },
];
const TAU = Math.PI * 2;
/** 先行車の後ろの面までの距離（m） */
export const leadDistance = (t) => 20 + 7.5 * Math.sin(TAU * t / 6.7 + 0.4) + 3.2 * Math.sin(TAU * t / 2.9 + 1.1);
export const leadLateral = (t) => 0.22 * Math.sin(TAU * t / 5.3);
export const egoTravel = (t) => 14 * t; // 自分の車が進んだ距離（m）
/** 隣の車線の車。kind は形、z は後ろの面までの距離（m） */
export function others(t) {
  const list = [];
  const add = (kind, color, t0, t1, z0, z1) => {
    if (t >= t0 && t < t1) list.push({ kind, color, x: 3.55, z: z0 + (z1 - z0) * (t - t0) / (t1 - t0) });
  };
  add('sedan', 0xb3202a, 0.4, 5.6, 5, 58);
  add('truck', 0xe8e8e4, 5.8, 11.4, 46, 9);
  add('sedan', 0x2f6b4f, 11.8, 15.4, 9, 40);
  add('sedan', 0xc9ccd1, 15.6, 20, 6, 44);
  return list;
}
export function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** 架空の距離計の値。時計は映像より SENSOR_OFFSET 秒だけ進んでいます */
export const SENSOR_OFFSET = 0.35, SENSOR_HZ = 20;
export function sensorRows() {
  const rnd = mulberry32(20261230), rows = [];
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd());
  for (let k = 0; k <= FRAMES / FPS * SENSOR_HZ; k++) {
    const t = k / SENSOR_HZ + (rnd() - 0.5) * 0.006, noise = gauss() * 0.12, drop = rnd() < 0.015;
    if (t < 0 || drop || (t > 12.3 && t < 12.9)) continue; // 12.3〜12.9秒は欠けの見本です
    rows.push([t + SENSOR_OFFSET, leadDistance(t) + noise]);
  }
  return rows;
}
