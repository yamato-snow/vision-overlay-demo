// 画面の主な操作を本物の Chrome で確かめます。 node test/e2e.mjs [公開先の URL]
import { chromium } from 'playwright-core'; import { spawnSync } from 'node:child_process'; import { existsSync, mkdirSync, readFileSync } from 'node:fs'; import { serve } from '../tools/serve.mjs';
const remote = process.argv[2], s = remote ? null : await serve('public'), base = remote ?? s.url; let bad = 0;
const ok = (name, pass, detail = '') => { if (!pass) bad++; console.log(`${pass ? '合格' : '不合格'}　${name}${detail !== '' ? `　${detail}` : ''}`); };
mkdirSync('.work', { recursive: true }); const fake = '.work/fake.mjpeg';
if (!existsSync(fake)) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-t', '4', '-i', 'public/sample/drive.mp4', '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', fake]);
const launch = (args = []) => chromium.launch({ channel: 'chrome', args });
async function open(b, opt = {}) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...opt }), p = await c.newPage(), log = { errors: [], out: [], posts: [] };
  p.on('pageerror', (e) => log.errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && log.errors.push(m.text()));
  p.on('request', (r) => { const u = r.url(); if (!u.startsWith(base) && !/^(blob|data):/.test(u)) log.out.push(u); if (r.method() !== 'GET') log.posts.push(u); });
  const res = await p.goto(`${base}/`); await p.waitForSelector('body[data-ready]', { timeout: 60000 }); return { c, p, log, res };
}
const view = (p) => p.$eval('#view', (e) => ({ ...e.dataset }));
const same = async (p, n) => { await p.waitForFunction((k) => document.querySelector('#view').dataset.frame === String(k), n, { timeout: 8000 }).catch(() => {}); const v = await view(p); return +v.frame === n && +v.burned === n; };

async function player() {
  const b = await launch(), { p, log, res } = await open(b);
  const h = res.headers(); ok('noindex の見出しと CSP が付く', /noindex/.test(h['x-robots-tag']) && /connect-src 'self'/.test(h['content-security-policy'])); ok('別スレッドの並列計算が使える', await p.evaluate('crossOriginIsolated'));
  await p.click('#next'); ok('1コマ進める', await same(p, 46)); await p.click('#prev'); await p.click('#prev'); ok('1コマ戻す（続けて2回）', await same(p, 44));
  const hits = []; for (const n of [0, 149, 150, 333, 598, 599]) { await p.$eval('#seek', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, n); hits.push(await same(p, n)); } ok('シーク（端と条件の境目を含む6か所）', hits.every(Boolean), hits.join());
  await p.$eval('#seek', (e) => { e.value = 0; e.dispatchEvent(new Event('input')); }); await same(p, 0);
  for (const rate of ['1', '2']) { const a = await view(p); await p.selectOption('#rate', rate); await p.click('#play'); await p.waitForTimeout(4000); await p.click('#play'); await p.waitForTimeout(300); const z = await view(p); ok(`${rate}倍の再生で、映像と枠のコマ番号が一致する`, z.wrong === a.wrong && z.checked - a.checked > 60 && z.frame === z.burned, `${z.checked - a.checked}回描いて不一致${z.wrong - a.wrong}回`); }
  await p.selectOption('#rate', '1');
  await p.locator('#spans button').first().click(); ok('誤差の一覧から移る', await same(p, +(await p.locator('#spans button').first().getAttribute('data-go'))));
  const box = await p.locator('#chart').boundingBox(); await p.mouse.click(box.x + 44 + (box.width - 54) * 300 / 599, box.y + 90); ok('グラフから移る', await same(p, 300), `コマ ${(await view(p)).frame}`);
  await p.$eval('#offset', (e) => { e.value = -0.2; e.dispatchEvent(new Event('input')); }); const off = await p.textContent('#models tr:nth-child(2) td:nth-child(2)'); await p.click('#auto'); const on = await p.textContent('#models tr:nth-child(2) td:nth-child(2)'); ok('自動の時刻合わせ', Math.abs(parseFloat(await p.textContent('#offset-v')) - 0.35) <= 0.03 && parseFloat(on) < parseFloat(off), `誤差 ${off} → ${on}`);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]), csv = readFileSync(await d.path(), 'utf8').trim().split('\r\n'), e = csv.slice(1).map((l) => l.split(',')[5]).filter(Boolean).map((v) => Math.abs(+v)); const mae = (e.reduce((a, v) => a + v, 0) / e.length).toFixed(2); ok('CSV の行数と、計算し直した誤差が画面と合う', csv.length === 601 && `${mae}m` === on, `${csv.length - 1}行、${mae}m`);
  await p.click('#models tr:nth-child(1)'); ok('モデルを切り替える', (await p.getAttribute('#models tr:nth-child(1)', 'aria-pressed')) === 'true');
  ok('画面の誤りが0件、外への通信が0件', !log.errors.length && !log.out.length && !log.posts.length, [...log.errors, ...log.out, ...log.posts].join(' ')); await b.close();
}
async function analysis() {
  const b = await launch(), { p, log } = await open(b); await p.click('#models tr:nth-child(1)'); const before = await p.textContent('#models tr:nth-child(1) td:nth-child(2)');
  await p.click('#run'); await p.waitForFunction(() => document.querySelector('#bar').value > 20, null, { timeout: 60000 }); await p.click('#stop'); await p.waitForSelector('#stop', { state: 'hidden' }); ok('解析を途中で止めると、前の結果に戻る', /前もって/.test(await p.textContent('#origin')));
  await p.click('#run'); await p.waitForFunction(() => window.lastStat?.frames === 600, null, { timeout: 240000 }); await p.waitForSelector('#stop', { state: 'hidden' }); const st = await p.evaluate('lastStat'), after = await p.textContent('#models tr:nth-child(1) td:nth-child(2)');
  ok('600コマをブラウザの中で解析し、番号のずれが0件', st.mismatch === 0, `${st.seconds.toFixed(1)}秒、検出の中央値 ${st.median.infer.toFixed(1)}ミリ秒`); ok('解析し直した誤差が、前もって計算した結果と合う', Math.abs(parseFloat(before) - parseFloat(after)) <= 0.02, `${before} と ${after}`);
  ok('解析の間、外への通信が0件', !log.errors.length && !log.out.length && !log.posts.length, [...log.errors, ...log.out].join(' ')); await b.close();
}
async function camera() {
  const b = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${process.cwd()}/${fake}`]), { p, log } = await open(b); await p.click('#tab-camera'); await p.selectOption('#cam-face', 'environment'); await p.click('#cam-start');
  await p.waitForFunction(() => /車/.test(document.querySelector('#cam-found').textContent), null, { timeout: 60000 }).catch(() => {}); ok('カメラの入力（映像ファイルで代用）で車を検出する', /車/.test(await p.textContent('#cam-found')), `${await p.textContent('#cam-found')}、${await p.textContent('#cam-fps')}、${await p.textContent('#cam-ms')}`);
  await p.screenshot({ path: '.work/cam.png', fullPage: true }); await p.click('#cam-stop'); await p.waitForTimeout(500); ok('止めるとカメラも止まる', await p.$eval('#cam-video', (v) => v.srcObject === null) && await p.isVisible('#cam-start')); ok('カメラの間、外への通信が0件', !log.errors.length && !log.out.length && !log.posts.length, [...log.errors, ...log.out].join(' ')); await b.close();
}
async function denied() { const b = await launch(['--deny-permission-prompts', '--use-fake-device-for-media-stream']), { p } = await open(b, { viewport: { width: 390, height: 844 } }); await p.click('#tab-camera'); await p.click('#cam-start'); await p.waitForFunction(() => /許可されていません|見つかりません/.test(document.querySelector('#cam-msg').textContent), null, { timeout: 10000 }).catch(() => {}); ok('カメラを許可しないとき、理由と直し方が出る', /許可されていません|見つかりません/.test(await p.textContent('#cam-msg')), (await p.textContent('#cam-msg')).slice(0, 24)); await p.screenshot({ path: '.work/denied.png' }); ok('幅390px で横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= 390)); await b.close(); }
await player(); await Promise.all([analysis(), camera(), denied()]); s?.close(); console.log(bad ? `不合格 ${bad}件` : 'すべて合格'); process.exit(bad ? 1 : 0);
