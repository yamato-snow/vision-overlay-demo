# 映像認識の評価ツール（見本）

物体検出の枠を映像に重ね、計測値との誤差を調べるツールの見本です。技術の見本として、2026-12-30 に作りました。

- 公開先：https://vision-overlay-demo.pages.dev （Cloudflare Pages、`noindex`）
- 映像は自作のCG、計測値は架空です。物体検出は、ブラウザの中で本物のモデル（YOLOX、Apache-2.0）が動きます
- 映像はサーバーへ送りません。`public/_headers` の CSP で、通信先を自分のサイトだけに限っています
- 仕様は `docs/shiyou.md`、技術の説明は `public/about.html`、ライセンスの全文は `public/licenses.txt` です

## 手元で開く・確かめる

```bash
npm install
npm run serve      # http://127.0.0.1:8871
npm test           # 計算の確かめ
npm run test:e2e   # 画面の確かめ（Chrome と ffmpeg が要ります。後ろに URL を付けると公開先を確かめます）
```

## サンプルを作り直す

映像の動きと条件は `tools/scene/motion.mjs`、見た目は `tools/scene/scene.mjs` にあります。映像を作り直したら、前もって計算した結果も作り直し、`public/about.html` の数字を直します。

```bash
npm run render && node tools/precompute.mjs
```

## 配備

```bash
wrangler pages deploy --branch main --commit-dirty=true
```

プロジェクトは `wrangler pages project create vision-overlay-demo --production-branch main --force` で作りました。
