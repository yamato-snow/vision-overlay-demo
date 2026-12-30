// 映像と枠を、1回の処理で同じ canvas に描きます。
import { VEHICLES, nameOf } from './yolox.js';
export function drawBoxes(ctx, boxes, { scale, lead = null, distance = null, mirror = 0 }) {
  const font = Math.round(13 * scale); ctx.font = `700 ${font}px "Hiragino Sans","Noto Sans JP",sans-serif`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const b of boxes) {
    const [cls, score, x0, y, w, h] = b, x = mirror ? mirror - x0 - w : x0, main = b === lead;
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = (main ? 5 : 4) * scale; ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = '#ff6a2b'; ctx.lineWidth = (main ? 3 : 1.6) * scale; ctx.strokeRect(x, y, w, h);
    const text = `${VEHICLES.has(cls) && lead !== null ? '車' : nameOf(cls)} ${Math.round(score * 100)}%${main && distance ? `　${distance.toFixed(1)}m` : ''}`;
    if (lead && !main) continue; // 前の車だけに名前を付けて、枠どうしの文字が重ならないようにします
    const tw = ctx.measureText(text).width + 12 * scale, th = 22 * scale, tx = Math.max(0, Math.min(ctx.canvas.width - tw, x - 1.5 * scale)), ty = y - th - 2 * scale < 0 ? y + 2 * scale : y - th - 2 * scale;
    ctx.fillStyle = '#c2410c'; ctx.fillRect(tx, ty, tw, th); ctx.fillStyle = '#fff'; ctx.fillText(text, tx + 6 * scale, ty + th / 2 + scale);
  }
}
export function drawTruth(ctx, truth, scale) {
  ctx.save(); ctx.setLineDash([7 * scale, 5 * scale]);
  for (const [x, y, w, h] of truth) { ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 4 * scale; ctx.strokeRect(x, y, w, h); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * scale; ctx.strokeRect(x, y, w, h); }
  ctx.restore();
}
