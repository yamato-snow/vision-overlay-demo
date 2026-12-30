// 手元で開くためのサーバーです。public/_headers と同じ見出しを付けます。
import http from 'node:http'; import { createReadStream, statSync, readFileSync, existsSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png' };
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function serve(dir, port = 0) {
  const base = path.resolve(ROOT, dir), hf = path.join(base, '_headers'), extra = {};
  if (existsSync(hf)) { let on = false; for (const l of readFileSync(hf, 'utf8').split('\n')) { if (/^\S/.test(l)) on = l.trim() === '/*'; else if (on && l.includes(':')) { const k = l.indexOf(':'); extra[l.slice(0, k).trim()] = l.slice(k + 1).trim(); } } }
  const s = http.createServer((q, r) => {
    let f = path.join(base, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(base)) { r.writeHead(403).end(); return; }
    if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!existsSync(f) && existsSync(f + '.html')) f += '.html';
    if (!existsSync(f)) { r.writeHead(404, extra).end('not found'); return; }
    const size = statSync(f).size, h = { ...extra, 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' }, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
    if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1; r.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 }); createReadStream(f, { start: a, end: b }).pipe(r); } else { r.writeHead(200, { ...h, 'content-length': size }); createReadStream(f).pipe(r); }
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve('public', +(process.argv[2] ?? 8871))).url);
