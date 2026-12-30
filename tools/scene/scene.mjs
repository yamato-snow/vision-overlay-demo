import * as THREE from '/node_modules/three/build/three.module.js';
import { FPS, FRAMES, W, H, FOCAL, CAR_W, SECTIONS, leadDistance, leadLateral, egoTravel, others, mulberry32 } from './motion.mjs';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(2 * Math.atan(H / 2 / FOCAL) * 180 / Math.PI, W / H, 0.3, 900);
camera.position.set(0, 1.45, 0);
const out = document.querySelector('canvas'); out.width = W; out.height = H;
const g = out.getContext('2d');

// 条件ごとの値。区間の境目は 12 コマで滑らかに替えます
const COND = [
  { top: [70, 128, 196], low: [196, 219, 236], fog: 0.0022, sun: 3.0, amb: 1.25, exp: 0.95, glare: 0, night: 0, grain: 1.5 },
  { top: [196, 140, 98], low: [255, 226, 176], fog: 0.006, sun: 0.7, amb: 0.33, exp: 0.95, glare: 1, night: 0, grain: 2 },
  { top: [186, 191, 195], low: [198, 202, 205], fog: 0.078, sun: 0.35, amb: 1.2, exp: 0.9, glare: 0, night: 0, grain: 1.5 },
  { top: [16, 24, 48], low: [58, 66, 92], fog: 0.008, sun: 0.05, amb: 0.3, exp: 1.0, glare: 0, night: 1, grain: 5 },
];
const mix = (a, b, k) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
function condAt(i) {
  const s = SECTIONS.findIndex((x) => i <= x.to), into = i - SECTIONS[s].from;
  if (s === 0 || into >= 12) return COND[s];
  return Object.fromEntries(Object.keys(COND[s]).map((k) => [k, mix(COND[s - 1][k], COND[s][k], (into + 1) / 13)]));
}

// 空と環境の映り込み
const skyC = document.createElement('canvas'); skyC.width = 512; skyC.height = 256;
const skyT = new THREE.CanvasTexture(skyC); skyT.colorSpace = THREE.SRGBColorSpace; skyT.mapping = THREE.EquirectangularReflectionMapping;
function drawSky(c) {
  const x = skyC.getContext('2d'), rgb = (a) => `rgb(${a.map((v) => v | 0).join()})`;
  const gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, rgb(c.top)); gr.addColorStop(1, rgb(c.low));
  x.fillStyle = gr; x.fillRect(0, 0, 512, 129); x.fillStyle = rgb(c.low.map((v) => v * 0.42)); x.fillRect(0, 129, 512, 127);
  skyT.needsUpdate = true;
}
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 24), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, vertexColors: true, toneMapped: false }));
skyDome.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(skyDome.geometry.attributes.position.count * 3), 3));
scene.add(skyDome);
function paintDome(c) {
  const p = skyDome.geometry.attributes.position, col = skyDome.geometry.attributes.color, t = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const k = Math.min(1, Math.max(0, p.getY(i) / 420)); const v = mix(c.low, c.top, k); t.setRGB(v[0] / 255, v[1] / 255, v[2] / 255, THREE.SRGBColorSpace); col.setXYZ(i, t.r, t.g, t.b); }
  col.needsUpdate = true;
}
scene.fog = new THREE.FogExp2(0xffffff, 0.002);
const pmrem = new THREE.PMREMGenerator(renderer);
const amb = new THREE.HemisphereLight(0xdfeaf6, 0x55524a, 1); scene.add(amb);
const sun = new THREE.DirectionalLight(0xfff2dc, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 45, bottom: -45, near: 1, far: 140 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const heads = [-0.6, 0.6].map((x) => { const l = new THREE.SpotLight(0xfff4e0, 0, 75, 0.42, 0.75, 1.35); l.position.set(x, 0.75, 0); l.target.position.set(x * 1.5, 0.1, -26); scene.add(l, l.target); return l; });

// 路面
const rnd = mulberry32(7);
function noiseTex(base, spread, size = 512, rep = [4, 100]) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), im = x.createImageData(size, size);
  for (let i = 0; i < im.data.length; i += 4) { const n = (rnd() - 0.5) * spread; for (let k = 0; k < 3; k++) im.data[i + k] = base[k] + n; im.data[i + 3] = 255; }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 8; return t;
}
const LEN = 480;
const roadT = noiseTex([92, 93, 96], 46, 512, [4, LEN / 3]), grassT = noiseTex([92, 118, 62], 62, 512, [40, LEN / 6]);
const road = new THREE.Mesh(new THREE.PlaneGeometry(10.4, LEN), new THREE.MeshStandardMaterial({ map: roadT, roughness: 0.93 }));
road.rotation.x = -Math.PI / 2; road.position.set(1.75, 0, -LEN / 2 + 10); road.receiveShadow = true; scene.add(road);
const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, LEN), new THREE.MeshStandardMaterial({ map: grassT, roughness: 1 }));
grass.rotation.x = -Math.PI / 2; grass.position.set(0, -0.04, -LEN / 2 + 10); grass.receiveShadow = true; scene.add(grass);
const paint = new THREE.MeshStandardMaterial({ color: 0xf1f1ea, roughness: 0.7 });
const strip = (x, z, w, l, parent) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), paint); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.receiveShadow = true; parent.add(m); };
strip(-1.75, -LEN / 2 + 10, 0.15, LEN, scene); strip(5.3, -LEN / 2 + 10, 0.15, LEN, scene);
const dashes = new THREE.Group(); for (let z = 10; z > -300; z -= 10) strip(1.78, z, 0.15, 5, dashes); scene.add(dashes);

// 道の脇：ガードレール、街灯、木、遠くの山
const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.45, metalness: 0.5 });
const box = (w, h, d, mat, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
for (const x of [-3.2, 6.8]) { box(0.06, 0.32, LEN, metal, x, 0.68, -LEN / 2 + 10, scene); }
const posts = new THREE.Group(); for (let z = 10; z > -200; z -= 4) for (const x of [-3.25, 6.85]) box(0.1, 0.8, 0.1, metal, x, 0.4, z, posts); scene.add(posts);
const lamps = new THREE.Group(); const bulb = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe3b0, emissiveIntensity: 0 });
for (let z = 0; z > -330; z -= 30) { box(0.14, 7, 0.14, metal, -4, 3.5, z, lamps); box(1.9, 0.1, 0.12, metal, -3.1, 7, z, lamps); box(0.6, 0.08, 0.24, bulb, -2.3, 6.93, z, lamps); } scene.add(lamps);
const lampLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffdca8, 0, 34, 1.6); scene.add(l); return l; });
const trees = new THREE.Group(); const trunk = new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 1 });
const leafs = [0x3f6a35, 0x4c7a3c, 0x587f3a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
const TREE_LOOP = 240;
for (let n = 0; n < 74; n++) {
  const side = n % 2 ? 1 : -1, x = side * (8 + rnd() * 26) + (side > 0 ? 4 : 0), z = -rnd() * TREE_LOOP, h = 3 + rnd() * 3.5;
  for (const zz of [z, z - TREE_LOOP]) {
    const t = new THREE.Group(); box(0.26, h * 0.5, 0.26, trunk, 0, h * 0.25, 0, t);
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(h * (0.2 + 0.05 * k % 0.12), 2), leafs[(n + k) % 3]); const p = m.geometry.attributes.position; for (let v = 0; v < p.count; v++) { const s = 0.9 + 0.2 * Math.abs(Math.sin(p.getX(v) * 9 + p.getY(v) * 7 + n)); p.setXYZ(v, p.getX(v) * s, p.getY(v) * s, p.getZ(v) * s); } m.geometry.computeVertexNormals(); m.position.set(Math.sin(k * 2.1 + n) * h * 0.14, h * (0.5 + 0.13 * k), Math.cos(k * 1.7 + n) * h * 0.14); m.castShadow = true; t.add(m); }
    t.position.set(x, 0, zz); trees.add(t);
  }
}
scene.add(trees);
for (let n = 0; n < 9; n++) { const m = new THREE.Mesh(new THREE.ConeGeometry(95 + 30 * rnd(), 34 + 24 * rnd(), 28, 6), new THREE.MeshStandardMaterial({ color: 0x5c7a68, roughness: 1 })); m.position.set(-420 + n * 105, 8, -430); scene.add(m); }

// 車。後ろの面を z=0、前を −z にします
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, roughness: 0.08, metalness: 0.2, clearcoat: 1 });
const rubber = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9 }), trim = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.6 });
const plate = new THREE.MeshStandardMaterial({ color: 0xf4f4ef, roughness: 0.6 }), chrome = new THREE.MeshStandardMaterial({ color: 0xd8dadd, metalness: 0.9, roughness: 0.2 });
const tail = new THREE.MeshPhysicalMaterial({ color: 0xa80d12, emissive: 0xff1a10, emissiveIntensity: 0.15, roughness: 0.2, clearcoat: 1 });
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), q = x.createRadialGradient(64, 64, 18, 64, 64, 64); q.addColorStop(0, 'rgba(0,0,0,.85)'); q.addColorStop(0.6, 'rgba(0,0,0,.6)'); q.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = q; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
function extrude(pts, width, mat, taper) { // 横から見た形 [z,y] を幅の向きに伸ばし、高さに応じて幅を絞ります
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y)); s.closePath();
  const b = 0.07, geo = new THREE.ExtrudeGeometry(s, { depth: width - 2 * b, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4, steps: 10, curveSegments: 8 });
  geo.translate(0, 0, -(width - 2 * b) / 2); geo.rotateY(-Math.PI / 2);
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * taper(p.getY(i), p.getZ(i))); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m;
}
function wheels(car, xs, zs, r) { for (const x of xs) for (const z of zs) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.22, 28), rubber); m.rotation.z = Math.PI / 2; m.position.set(x, r, z); m.castShadow = true; car.add(m); } }
function blob(car, w, l) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(0, 0.02, -l / 2 + 0.45); m.userData.skip = true; car.add(m); }
function sedan(color) {
  const car = new THREE.Group(), body = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
  car.add(extrude([[0, 0.34], [0, 0.62], [-0.05, 0.98], [-0.35, 1.03], [-3.2, 0.98], [-4.25, 0.8], [-4.4, 0.5], [-4.35, 0.26], [-0.12, 0.24]], CAR_W, body, (y) => 1 - Math.max(0, y - 0.72) * 0.18));
  const cab = (y) => 0.965 - Math.max(0, y - 0.95) * 0.42;
  car.add(extrude([[-0.28, 0.95], [-0.92, 1.42], [-1.2, 1.48], [-2.3, 1.46], [-3.2, 0.95]], CAR_W - 0.06, body, cab));
  const quad = (pts, mat) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([...pts[0], ...pts[1], ...pts[2], ...pts[0], ...pts[2], ...pts[3]], 3)); geo.computeVertexNormals(); const mm = mat.clone(); mm.side = THREE.DoubleSide; const m = new THREE.Mesh(geo, mm); car.add(m); };
  quad([[-0.68, 1.03, -0.36], [0.68, 1.03, -0.36], [0.56, 1.4, -0.86], [-0.56, 1.4, -0.86]], glass); // 後ろの窓
  for (const s of [-1, 1]) quad([[s * 0.835, 1.03, -0.62], [s * 0.72, 1.39, -1.08], [s * 0.72, 1.39, -2.25], [s * 0.835, 1.03, -2.95]], glass);
  for (const s of [-1, 1]) { const l = box(0.4, 0.17, 0.08, tail, s * 0.65, 0.83, -0.02, car); l.rotation.y = -s * 0.1; box(0.16, 0.06, 0.05, new THREE.MeshStandardMaterial({ color: 0xffb35c, roughness: 0.3 }), s * 0.72, 0.71, 0.0, car); box(0.17, 0.11, 0.1, body, s * 0.9, 1.0, -2.75, car); }
  box(0.92, 0.035, 0.03, chrome, 0, 0.9, 0.0, car); box(0.34, 0.17, 0.02, plate, 0, 0.72, 0.012, car);
  box(1.62, 0.19, 0.08, trim, 0, 0.35, -0.02, car); box(0.12, 0.04, 0.02, tail, -0.55, 0.47, 0.012, car); box(0.12, 0.04, 0.02, tail, 0.55, 0.47, 0.012, car);
  box(1.5, 0.3, 3.9, trim, 0, 0.3, -2.2, car);
  wheels(car, [-0.78, 0.78], [-0.85, -3.5], 0.33); blob(car, 2.3, 5.2); return car;
}
function truck(color) {
  const car = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 }), cabm = new THREE.MeshPhysicalMaterial({ color: 0x2b5c9e, roughness: 0.35, clearcoat: 1 });
  box(2.2, 2.2, 4.6, body, 0, 2.0, -2.3, car); box(2.1, 0.16, 4.8, trim, 0, 0.82, -2.35, car); box(2.05, 1.9, 1.6, cabm, 0, 1.5, -5.5, car);
  box(0.03, 2.05, 0.03, trim, 0, 2.0, 0.01, car); for (const s of [-1, 1]) { box(0.05, 2.1, 0.03, chrome, s * 1.05, 2.0, 0.01, car); box(0.34, 0.13, 0.05, tail, s * 0.86, 0.78, 0.03, car); for (const y of [1.3, 2.0, 2.7]) box(0.09, 0.05, 0.05, chrome, s * 0.4, y, 0.02, car); }
  box(2.05, 0.1, 0.08, chrome, 0, 0.5, 0, car); box(0.42, 0.2, 0.02, plate, 0, 0.66, 0.05, car);
  wheels(car, [-0.88, 0.88], [-1.1, -5.4], 0.42); blob(car, 2.8, 7.4); return car;
}
const lead = sedan(0xdfe3e8); scene.add(lead);
const pool = new Map();
const getCar = (o) => { const k = o.kind + o.color; if (!pool.has(k)) { const c = o.kind === 'truck' ? truck(o.color) : sedan(o.color); scene.add(c); pool.set(k, c); } return pool.get(k); };

const v3 = new THREE.Vector3();
function boxOf(car) { // 見えている形の頂点をすべて画面に投影して、枠を求めます
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; car.updateMatrixWorld(true);
  car.traverse((m) => { if (!m.isMesh || m.userData.skip) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v3.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); if (v3.z > -0.5) continue; const x = W / 2 + FOCAL * v3.x / -v3.z, y = H / 2 - FOCAL * (v3.y - camera.position.y) / -v3.z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
  const full = (x1 - x0) * (y1 - y0); x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  return x1 > x0 && y1 > y0 && (x1 - x0) * (y1 - y0) > 0.35 * full && x1 - x0 > 14 ? [x0, y0, x1 - x0, y1 - y0].map((v) => +v.toFixed(1)) : null;
}

let envKey = '', env = null; const grainRnd = mulberry32(99);
window.renderFrame = (i) => {
  const t = i / FPS, c = condAt(i), s = egoTravel(t), key = JSON.stringify(c);
  if (key !== envKey) { drawSky(c); paintDome(c); env?.dispose(); env = pmrem.fromEquirectangular(skyT); scene.environment = env.texture; envKey = key; }
  scene.environmentIntensity = 0.2 + 0.55 * (1 - c.night) - 0.3 * c.glare;
  if (c.night) scene.environmentIntensity = Math.max(0.12, scene.environmentIntensity);
  scene.fog.color.setRGB(...c.low.map((v) => v / 255), THREE.SRGBColorSpace); scene.fog.density = c.fog;
  amb.intensity = c.amb; sun.intensity = c.sun; renderer.toneMappingExposure = c.exp;
  sun.position.set(c.glare > 0.5 ? 6 : -16, c.glare > 0.5 ? 15 : 34, c.glare > 0.5 ? -80 : 6); sun.target.position.set(1, 0, -24);
  heads.forEach((l) => { l.intensity = 85 * c.night; }); bulb.emissiveIntensity = 5 * c.night; tail.emissiveIntensity = 0.15 + 1.6 * c.night;
  dashes.position.z = s % 10; posts.position.z = s % 4; lamps.position.z = s % 30; trees.position.z = s % TREE_LOOP;
  lampLights.forEach((l, k) => { l.position.set(-2.3, 6.6, -30 * k - 6 + s % 30); l.intensity = 60 * c.night; });
  roadT.offset.y = s / 3 % 1; grassT.offset.y = s / 6 % 1;
  const bob = 0.008 * Math.sin(t * 9); lead.position.set(leadLateral(t), 0, -leadDistance(t)); lead.rotation.z = bob * 0.3;
  pool.forEach((m) => { m.visible = false; }); const truth = [];
  const lb = boxOf(lead); if (lb) truth.push([...lb, 1, +leadDistance(t).toFixed(3)]);
  for (const o of others(t)) { const m = getCar(o); m.visible = true; m.position.set(o.x, 0, -o.z); const b = boxOf(m); if (b) truth.push([...b, 0, +o.z.toFixed(3)]); }
  renderer.render(scene, camera); g.drawImage(renderer.domElement, 0, 0);
  if (c.glare > 0) { // 逆光のにじみ
    g.globalCompositeOperation = 'screen';
    for (const [x, y, r, a] of [[730, 250, 520, 0.95], [730, 250, 170, 1], [560, 470, 90, 0.16], [470, 590, 130, 0.12]]) { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(255,236,196,${a * c.glare})`); q.addColorStop(0.35, `rgba(255,206,140,${a * 0.42 * c.glare})`); q.addColorStop(1, 'rgba(255,190,120,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); }
    g.globalCompositeOperation = 'source-over';
  }
  const im = g.getImageData(0, 0, W, H), d = im.data; // 撮像のざらつき
  for (let k = 0; k < d.length; k += 4) { const n = (grainRnd() - 0.5) * 2 * c.grain; d[k] += n; d[k + 1] += n; d[k + 2] += n; } g.putImageData(im, 0, 0);
  // コマ番号の帯：左から、白、黒、10桁の2進数、偶数パリティ。1ますは16画素です
  const bits = [1, 0]; for (let b = 9; b >= 0; b--) bits.push(i >> b & 1); bits.push(bits.slice(2).reduce((a, b) => a ^ b, 0));
  g.fillStyle = '#808080'; g.fillRect(8, 688, 16 * 13 + 8, 24); bits.forEach((b, k) => { g.fillStyle = b ? '#fff' : '#000'; g.fillRect(12 + 16 * k, 692, 16, 16); });
  g.font = 'bold 18px monospace'; g.fillStyle = '#000a'; g.fillRect(1018, 686, 254, 28); g.fillStyle = '#fff'; g.fillText(`SAMPLE CG  ${String(i).padStart(4, '0')}`, 1034, 706);
  return truth;
};
window.frameJpeg = (i, q = 0.97) => { const truth = window.renderFrame(i); return { truth, data: out.toDataURL('image/jpeg', q) }; };
window.ready = true;
