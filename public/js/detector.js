// 画面の側から worker を呼ぶ窓口です。
export const MODELS = {
  nano: { name: 'YOLOX-Nano', url: 'models/yolox_nano.onnx', bytes: 3659407, note: '軽い' },
  tiny: { name: 'YOLOX-Tiny', url: 'models/yolox_tiny.onnx', bytes: 20219662, note: '大きい' },
};
export class Detector {
  constructor() { this.wait = new Map(); this.id = 0; this.model = null; this.threads = 0; }
  #start() {
    if (this.worker) return;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'progress') { this.onprogress?.(data.got, data.total); return; }
      const w = this.wait.get(data.id); this.wait.delete(data.id); if (w) data.ok ? w[0](data) : w[1](new Error(data.error));
    };
    this.worker.onerror = (e) => { const err = new Error(e.message || '検出の処理を始められませんでした'); for (const [, no] of this.wait.values()) no(err); this.wait.clear(); this.worker = null; this.model = null; this.loading = null; };
  }
  #ask(msg, transfer = []) { this.#start(); return new Promise((ok, no) => { const id = ++this.id; this.wait.set(id, [ok, no]); this.worker.postMessage({ ...msg, id }, transfer); }); }
  /** 同じモデルを重ねて読み込まず、違うモデルの読み込みは前のものが終わってから始めます */
  load(key) {
    const run = async () => { if (this.model === key) return; this.model = null; const r = await this.#ask({ type: 'load', url: new URL(MODELS[key].url, document.baseURI).href }); this.threads = r.threads; this.model = key; };
    return this.loading = (this.loading ?? Promise.resolve()).catch(() => {}).then(run);
  }
  detect(bitmap, { minScore = 0.25, keep = false } = {}) { return this.#ask({ type: 'detect', bitmap, minScore, keep }, [bitmap]); }
}
