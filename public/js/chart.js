// 距離と誤差の2段のグラフです。横軸はコマで、2段で共通です。
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs, text) => { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
const css = (v) => `var(--${v})`;

export class Chart {
  constructor(root, { onpick }) {
    this.root = root; this.frame = 0;
    this.tip = document.createElement('div'); this.tip.className = 'tip'; this.tip.hidden = true;
    const at = (e) => { const r = root.getBoundingClientRect(); return Math.max(0, Math.min(this.table.length - 1, Math.round((e.clientX - r.left - this.left) / this.plot * (this.table.length - 1)))); };
    root.addEventListener('pointermove', (e) => { if (this.table && e.pointerType === 'mouse') this.hover(at(e)); });
    root.addEventListener('pointerleave', () => this.hover(null));
    root.addEventListener('click', (e) => this.table && onpick(at(e)));
    new ResizeObserver(() => { const w = root.clientWidth; if (this.table && w && w !== this.width) this.draw(this.table, this.scene, this.limit); }).observe(root);
  }
  x(i) { return this.left + this.plot * i / (this.table.length - 1); }
  draw(table, scene, limit) {
    Object.assign(this, { table, scene, limit, left: 44, width: this.root.clientWidth }); if (!this.width) return;
    this.plot = this.width - this.left - 10;
    const top = 26, h1 = 170, gap = 34, h2 = 110, H = top + h1 + gap + h2 + 26, y2 = top + h1 + gap;
    const vals = table.flatMap((r) => [r.measured, r.estimated]).filter((v) => v !== null);
    const max = Math.ceil(Math.max(10, ...vals) / 10) * 10, e = Math.max(2, Math.ceil(Math.max(...table.map((r) => Math.abs(r.error ?? 0)))));
    const yd = (v) => top + h1 - h1 * v / max, ye = (v) => y2 + h2 / 2 - h2 / 2 * v / e;
    const svg = el('svg', { viewBox: `0 0 ${this.width} ${H}`, height: H, role: 'img', 'aria-label': '前の車までの距離と、認識の誤差の時間の変化' });
    for (let v = 0; v <= max; v += 10) { svg.append(el('line', { x1: this.left, x2: this.width - 10, y1: yd(v), y2: yd(v), stroke: '#e2e8eb' }), el('text', { x: this.left - 6, y: yd(v) + 4, 'text-anchor': 'end' }, v)); }
    svg.append(el('text', { x: this.left - 6, y: top - 9, 'text-anchor': 'end' }, 'm'));
    for (const v of [e, 0, -e]) svg.append(el('line', { x1: this.left, x2: this.width - 10, y1: ye(v), y2: ye(v), stroke: v ? '#e2e8eb' : '#8a9aa3' }), el('text', { x: this.left - 6, y: ye(v) + 4, 'text-anchor': 'end' }, v > 0 ? `+${v}` : v));
    for (const v of [limit, -limit]) if (limit < e) svg.append(el('line', { x1: this.left, x2: this.width - 10, y1: ye(v), y2: ye(v), stroke: '#8a9aa3', 'stroke-dasharray': '4 4' }));
    svg.append(el('text', { x: this.left, y: y2 - 9 }, '誤差（認識 − 計測値、m）'));
    for (const s of scene.sections) { const a = this.x(s.from), b = this.x(s.to); if (s.from) svg.append(el('line', { x1: a, x2: a, y1: 6, y2: y2 + h2, stroke: '#b9c5cb' })); svg.append(el('text', { x: a + 6, y: 16, class: 'cond' }, s.name)); void b; }
    let from = null; // 見逃しの続いた所
    table.forEach((r, i) => { const miss = r.status === '先行車を見逃し'; if (miss && from === null) from = i; if (from !== null && (!miss || i === table.length - 1)) { const a = this.x(from), w = Math.max(1, this.x(miss ? i : i - 1) - a + 1); for (const [y, h] of [[top + h1 - 8, 8], [y2 + h2 / 2 - 4, 8]]) svg.append(el('rect', { x: a, width: w, y, height: h, fill: css('miss') })); from = null; } });
    const path = (key, y, color) => { let d = '', pen = false; table.forEach((r, i) => { const v = r[key]; if (v === null) { pen = false; return; } const single = !pen && (table[i + 1]?.[key] ?? null) === null; d += `${pen ? 'L' : 'M'}${this.x(i).toFixed(1)} ${y(v).toFixed(1)}`; if (single) d += 'h.01'; pen = true; }); svg.append(el('path', { d, fill: 'none', stroke: css(color), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); };
    path('measured', yd, 'mea'); path('estimated', yd, 'rec'); path('error', ye, 'rec');
    const step = this.width < 600 ? 5 : 2; for (let s = 0; s <= table.length / scene.fps; s += step) { const i = Math.min(table.length - 1, s * scene.fps); svg.append(el('text', { x: this.x(i), y: H - 8, 'text-anchor': s === 0 ? 'start' : s * scene.fps >= table.length ? 'end' : 'middle' }, `${s}秒`)); }
    this.cross = el('line', { y1: 22, y2: y2 + h2, stroke: '#8a9aa3', visibility: 'hidden' });
    this.head = el('g', {}); this.head.append(el('line', { x1: 0, x2: 0, y1: 22, y2: y2 + h2, stroke: css('ink'), 'stroke-width': 2 }), el('path', { d: 'M-6 20h12l-6 8z', fill: css('ink') }));
    svg.append(this.cross, this.head); this.root.replaceChildren(svg, this.tip); this.seek(this.frame);
  }
  seek(i) { this.frame = i; if (this.head) this.head.setAttribute('transform', `translate(${this.x(i)} 0)`); }
  hover(i) {
    this.tip.hidden = i === null; if (!this.cross) return; this.cross.setAttribute('visibility', i === null ? 'hidden' : 'visible'); if (i === null) return;
    const r = this.table[i], x = this.x(i), m = (v) => v === null ? '－' : `${v.toFixed(1)}m`;
    this.cross.setAttribute('x1', x); this.cross.setAttribute('x2', x);
    this.tip.innerHTML = `${r.t.toFixed(2)}秒（コマ ${i}）<br>計測値 ${m(r.measured)}<br>認識 ${m(r.estimated)}<br>誤差 ${r.error === null ? '－' : (r.error > 0 ? '+' : '') + r.error.toFixed(2) + 'm'}`;
    this.tip.style.left = `${x > this.width / 2 ? x - this.tip.offsetWidth - 10 : x + 10}px`;
  }
}
