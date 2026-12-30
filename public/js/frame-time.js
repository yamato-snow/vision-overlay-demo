// 映像の時刻とコマの番号の対応です。
export const frameAt = (mediaTime, fps, count) => Math.max(0, Math.min(count - 1, Math.floor(mediaTime * fps + 0.01)));
/** コマの真ん中の時刻。境目の時刻を指定すると、ブラウザの丸めで隣のコマになることがあります */
export const middleOf = (frame, fps) => (frame + 0.5) / fps;
