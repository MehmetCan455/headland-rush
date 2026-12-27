// Everything around the cars: sky, terrain, sea, road, trees and buildings. All of it is generated.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from './track.js';
import { smooth, clamp, lerp } from './track.js';

let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const range = (a, b) => a + rnd() * (b - a);
const hash = (x, y) => { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b);
}
const fbm = (x, y, o = 4) => { let n = 0, a = .5; for (; o--; a /= 2, x = x * 2 + 17, y = y * 2 + 31) n += a * noise(x, y); return n; };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmp = V();
export const SUN = V(.62, .50, -.34).normalize();
const HAZE = new THREE.Color(.60, .73, .86);

function canvas(w, h, draw, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; return t;
}
function speckle(g, w, h, amount, size = 1) {
  const im = g.getImageData(0, 0, w, h), d = im.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = (hash((x / size) | 0, (y / size) | 0) - .5) * amount, i = (y * w + x) * 4;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(im, 0, 0);
}

/* ---------- sky ---------- */
function sky(scene, renderer, high) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: SUN }, haze: { value: HAZE } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun, haze;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fb(vec2 p){ float s=0., a=.5; for(int i=0;i<6;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
      void main(){
        vec3 v = normalize(d); float y = max(v.y, 0.), m = max(dot(v,sun),0.);
        vec3 c = mix(haze, vec3(.09,.25,.62), pow(y,.52));
        c = mix(c, vec3(1.0,.86,.66), pow(m,5.)*.42*(1.-y));
        c += vec3(1.,.82,.55)*(pow(m,60.)*.5 + pow(m,900.)*4.) + vec3(1.,.93,.8)*smoothstep(.9996,.9998,m)*45.;
        vec2 p = v.xz/(y+.13);
        float a = fb(p*1.15+3.7), b = fb((p+sun.xz*.10)*1.15+3.7), k = smoothstep(.50,.74,a)*smoothstep(.015,.16,y);
        vec3 cl = mix(vec3(.62,.68,.78), vec3(1.25,1.2,1.12), clamp(.62+(a-b)*5.,0.,1.));
        c = mix(c, cl + pow(m,8.)*.5, k*.9);
        c = mix(c, vec3(.17,.20,.14), smoothstep(-.02,-.12,v.y));
        gl_FragColor = vec4(c,1.); }`
  });
  const s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), mat));
  const rt = new THREE.WebGLCubeRenderTarget(high ? 1024 : 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new THREE.CubeCamera(.1, 20, rt).update(renderer, s);
  scene.background = rt.texture;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromCubemap(rt.texture).texture; scene.environmentIntensity = .75; pm.dispose();
  scene.fog = new THREE.FogExp2(HAZE, .00125);
}
function farHills() {
  const g = new THREE.Group();
  for (const [r, h, f, tone, sd] of [[2300, 330, 5, .80, 3], [1750, 170, 9, .62, 40]]) {
    const pos = [], col = [], idx = [], n = 220;
    for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
      const y = h * (.12 + 1.5 * Math.max(0, fbm(x * f + sd, z * f + sd, 5) - .28)) * (.55 + .45 * smooth(-.9, .3, x));
      const top = HAZE.clone().lerp(new THREE.Color(.10, .19, .22), 1 - tone);
      pos.push(x * r, -30, z * r, x * r, y, z * r); col.push(HAZE.r, HAZE.g, HAZE.b, top.r, top.g, top.b);
      if (i < n) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    }
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); b.setIndex(idx);
    const m = new THREE.Mesh(b, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; g.add(m);
  }
  return g;
}

/* ---------- terrain ---------- */
const CELL = 14, REACH = 640;
let gx0, gz0, gw, gh, heights;
function groundAt(x, z, info) {
  const { s, dist, side } = T.nearest(x, z), road = T.sample(T.Y, s);
  const b = T.onBridge(s), c = T.onCoast(s) * smooth(12, 40, dist) , sea = side === T.SEA_SIDE;
  const big = fbm(x * .0042, z * .0042, 5), small = fbm(x * .03, z * .03, 3) - .45;
  const town = smooth(T.TOWN[0], T.TOWN[0] + 300, s);
  let far = road + (big - .34) * lerp(150, 26, town) * smooth(20, 330, dist) + small * 7 * smooth(20, 60, dist);
  far = Math.max(far, 4 + big * 12);
  const shore = sea ? lerp(road - 2, -16, smooth(18, 86, dist + small * 34)) : road + 34 * smooth(18, 95, dist + small * 30) + big * 46 * smooth(50, 330, dist) + small * 9 * smooth(20, 60, dist);
  far = lerp(far, shore, c);
  let y = lerp(road - 1.3, far, smooth(19, 62, dist));
  y = lerp(y, -13 + small * 8 + 60 * smooth(330, 640, dist) * big, b);
  if (info) { info.s = s; info.dist = dist; info.sea = sea; info.coast = c; }
  return y;
}
function terrain(scene) {
  let x0 = 1e9, x1 = -1e9; for (const x of T.X) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  gx0 = x0 - REACH; gz0 = -REACH; gw = Math.ceil((x1 - x0 + 2 * REACH) / CELL) + 1; gh = Math.ceil((T.Z[T.N - 1] + 2 * REACH) / CELL) + 1;
  heights = new Float32Array(gw * gh).fill(NaN);
  const near = new Float32Array(gw * gh), coast = new Uint8Array(gw * gh), info = {};
  for (let j = 0; j < gh; j++) {
    const z = gz0 + j * CELL;
    for (let i = 0; i < gw; i++) {
      const q = j * gw + i, x = gx0 + i * CELL;
      heights[q] = groundAt(x, z, info); near[q] = info.dist; coast[q] = info.coast > .3 ? 1 : 0;
    }
  }
  const detail = canvas(512, 512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const wrap = (f, o) => { const u = x / w, v = y / h; return lerp(lerp(fbm(u * f, v * f, o), fbm((u - 1) * f, v * f, o), smooth(.8, 1, u)), lerp(fbm(u * f, (v - 1) * f, o), fbm((u - 1) * f, (v - 1) * f, o), smooth(.8, 1, u)), smooth(.8, 1, v)); };
      const n = 118 + wrap(9, 3) * 120 + (hash(x, y) - .5) * 74 + (hash(x >> 1, y >> 1) - .5) * 40, i = (y * w + x) * 4;
      im.data[i] = n; im.data[i + 1] = n; im.data[i + 2] = n * .95; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  });
  const mat = new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 1, envMapIntensity: .55 });
  const grass = new THREE.Color(0x5d7a30), dry = new THREE.Color(0x96924a), rock = new THREE.Color(0x8f8478), sand = new THREE.Color(0xd8c596), dark = new THREE.Color(0x3d5a28), c = new THREE.Color();
  const at = (i, j) => heights[clamp(j, 0, gh - 1) * gw + clamp(i, 0, gw - 1)], S = 24;
  for (let cj = 0; cj < gh - 1; cj += S) for (let ci = 0; ci < gw - 1; ci += S) {
    const w = Math.min(S, gw - 1 - ci), h = Math.min(S, gh - 1 - cj); let close = 1e9;
    const pos = [], nor = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const a = ci + i, b = cj + j, q = b * gw + a, y = heights[q], x = gx0 + a * CELL, z = gz0 + b * CELL;
      close = Math.min(close, near[q]);
      tmp.set(at(a - 1, b) - at(a + 1, b), 2 * CELL, at(a, b - 1) - at(a, b + 1)).normalize();
      pos.push(x, y, z); nor.push(tmp.x, tmp.y, tmp.z); uv.push(x / 11, z / 11);
      const n = fbm(x * .012, z * .012, 3);
      c.copy(grass).lerp(dry, smooth(.38, .66, n)).lerp(dark, smooth(.45, .2, n) * .7);
      c.lerp(rock, smooth(.90, .74, tmp.y + (n - .45) * .12));
      if (coast[q] || y < 6) c.lerp(sand, smooth(4.5, 1.2, y + n * 2) * .9);
      if (y < -1) c.lerp(dark, .4);
      col.push(c.r, c.g, c.b);
      if (i < w && j < h) { const e = j * (w + 1) + i, f = e + w + 1; idx.push(e, f, e + 1, e + 1, f, f + 1); }
    }
    if (close > REACH - 60) continue;
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    g.setIndex(idx); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  }
}
function groundY(x, z) {
  const u = (x - gx0) / CELL, v = (z - gz0) / CELL, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, q = j * gw + i;
  const p = heights[q], r = heights[q + 1], s = heights[q + gw], t = heights[q + gw + 1];
  return a + b < 1 ? p + (r - p) * a + (s - p) * b : t + (s - t) * (1 - a) + (r - t) * (1 - b);
}

/* ---------- strips that follow the track ---------- */
// profile: list of [d, height, u]; each may be a function of s.
function strip(s0, s1, profile, { step = 4, vLen = 28, flip = false } = {}) {
  const n = Math.max(1, Math.round((s1 - s0) / step)), pos = [], uv = [], idx = [], m = profile.length, val = (q, s) => typeof q === 'function' ? q(s) : q;
  for (let i = 0; i <= n; i++) {
    const s = lerp(s0, s1, i / n);
    for (const [d, y, u] of profile) { T.world(s, val(d, s), val(y, s), tmp); pos.push(tmp.x, tmp.y, tmp.z); uv.push(u, s / vLen); }
    if (i < n) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; flip ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function pieces(scene, mat, profile, opt = {}, from = 0, to = T.LEN - 8, size = 320) {
  for (let s = from; s < to; s += size) {
    const m = new THREE.Mesh(strip(s, Math.min(to, s + size), profile, opt), mat);
    m.receiveShadow = opt.receive !== false; m.castShadow = !!opt.cast; scene.add(m);
  }
}
function road(scene, high) {
  const W = high ? 1024 : 512, Hh = W * 2, px = W / 14;
  const map = canvas(W, Hh, (g, w, h) => {
    g.fillStyle = '#56575a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) { const l = rnd() < .5; g.fillStyle = `rgba(${l ? '150,150,150' : '25,25,28'},${range(.015, .05)})`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, range(20, 120), range(40, 260), 0, 0, 7); g.fill(); }
    for (const x of [-3.9, -2.4, 2.4, 3.9]) { const a = g.createLinearGradient((7 + x - .75) * px, 0, (7 + x + .75) * px, 0); a.addColorStop(0, 'rgba(18,18,20,0)'); a.addColorStop(.5, 'rgba(18,18,20,.30)'); a.addColorStop(1, 'rgba(18,18,20,0)'); g.fillStyle = a; g.fillRect((7 + x - .75) * px, 0, 1.5 * px, h); }
    speckle(g, w, h, 34); speckle(g, w, h, 12, 3);
    g.strokeStyle = 'rgba(20,20,22,.55)'; g.lineWidth = w / 400;
    for (let i = 0; i < 7; i++) { let x = rnd() * w, y = rnd() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo(x += range(-26, 26), y += range(8, 40)); g.stroke(); }
    g.fillStyle = 'rgba(238,238,232,.93)';
    g.fillRect(.32 * px, 0, .2 * px, h); g.fillRect(w - .52 * px, 0, .2 * px, h);
    for (const y of [0, .5]) g.fillRect(w / 2 - .075 * px, y * h, .15 * px, h * .2);
    const im = g.getImageData(0, 0, w, h); for (let i = 0; i < im.data.length; i += 4) if (im.data[i] > 190 && rnd() < .10) im.data[i] = im.data[i + 1] = im.data[i + 2] = 120; g.putImageData(im, 0, 0);
  }, { aniso: 16 });
  const bump = canvas(256, 256, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); speckle(g, w, h, 150); speckle(g, w, h, 60, 2); }, { srgb: false });
  bump.repeat.set(5, 10);
  pieces(scene, new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: high ? .6 : 0, roughness: .84, envMapIntensity: .8 }),
    [[-7, 0, 0], [-3.5, .015, .25], [0, .03, .5], [3.5, .015, .75], [7, 0, 1]].reverse());

  // verge: gravel fading into grass
  const verge = canvas(512, 512, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, n = fbm(u * 8, y / h * 8, 3) * (1 - Math.abs(y / h - .5) * .2), k = smooth(.10, .34, u + (n - .45) * .5), e = (hash(x, y) - .5) * 60, i = (y * w + x) * 4;
      im.data[i] = lerp(150, 98 + n * 40, k) + e; im.data[i + 1] = lerp(140, 118 + n * 34, k) + e; im.data[i + 2] = lerp(122, 52 + n * 20, k) + e * .8; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  });
  const vm = new THREE.MeshStandardMaterial({ map: verge, roughness: 1, envMapIntensity: .5 });
  const [b0, b1] = T.BRIDGE;
  for (const [a, b] of [[0, b0 + 12], [b1 - 12, T.LEN - 8]]) for (const e of [-1, 1])
    pieces(scene, vm, [[e * 6.95, -.015, 0], [e * 8.4, -.05, .12], [e * 11, -.12, .4], [e * 15, -.55, .7], [e * 20, -1.7, 1], [e * 30, -7, 1.6]], { flip: e > 0, vLen: 12 }, a, b);

  // kerbs in the bends
  const kerb = canvas(8, 64, (g) => { g.fillStyle = '#e9e6df'; g.fillRect(0, 0, 8, 64); g.fillStyle = '#c0261c'; g.fillRect(0, 0, 8, 32); }, { aniso: 8 });
  const km = new THREE.MeshStandardMaterial({ map: kerb, roughness: .7 });
  for (let i = 0; i < T.N;) {
    if (Math.abs(T.K[i]) < .0032) { i++; continue; }
    let j = i; while (j < T.N - 1 && Math.abs(T.K[j]) >= .0032) j++;
    for (const e of [-1, 1]) scene.add(Object.assign(new THREE.Mesh(strip(i * 4 - 12, j * 4 + 12, [[e * 6.9, .02, 0], [e * 7.5, .075, .5], [e * 8.05, .03, 1], [e * 8.1, -.08, 1]], { flip: e > 0, vLen: 3 }), km), { receiveShadow: true }));
    i = j + 1;
  }

  // crash barriers with posts
  const steel = new THREE.MeshStandardMaterial({ color: 0xaab0b4, roughness: .42, metalness: .75, side: THREE.DoubleSide });
  const rail = e => [[0, .34], [-.07, .42], [-.07, .50], [0, .57], [-.07, .64], [-.07, .72], [0, .80]].map(([o, y], i) => [s => e * (T.wall(s) + o), y, i / 6]);
  for (const e of [-1, 1]) pieces(scene, steel, rail(e), { flip: e > 0, cast: high }, 0, T.LEN - 8, 400);
  scatter(scene, new THREE.BoxGeometry(.1, .95, .12), steel, (() => { const l = []; for (let s = 2; s < T.LEN - 10; s += 4) for (const e of [-1, 1]) l.push({ s, d: e * (T.wall(s) + .1), up: .32 }); return l; })());

  // checkered lines
  const check = canvas(256, 32, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f2f2ee'; g.fillRect(x * 16, y * 16, 16, 16); } });
  const cm = new THREE.MeshStandardMaterial({ map: check, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const s of [T.START, T.FINISH]) { const m = new THREE.Mesh(strip(s, s + 2, [[7, .022, 0], [0, .052, .5], [-7, .022, 1]], { step: 2, vLen: 2 }), cm); m.receiveShadow = true; scene.add(m); }
}

/* ---------- instancing, in chunks along the track so that far ones are culled ---------- */
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = V(), S3 = V();
function scatter(scene, geo, mat, list, { cast = false, size = 300, tint = false } = {}) {
  const bins = new Map();
  for (const o of list) { const k = Math.floor(o.s / size); bins.has(k) ? bins.get(k).push(o) : bins.set(k, [o]); }
  const c = new THREE.Color();
  for (const l of bins.values()) {
    const m = new THREE.InstancedMesh(geo, mat, l.length);
    l.forEach((o, i) => {
      if (o.p) P.copy(o.p); else T.world(o.s, o.d, o.up || 0, P);
      E.set(0, o.yaw ?? T.sample(T.H, o.s), 0); const k = o.k || 1;
      m.setMatrixAt(i, M4.compose(P, Q.setFromEuler(E), S3.set(o.sx || k, o.sy || k, o.sz || k)));
      if (tint) m.setColorAt(i, c.set(o.c));
    });
    m.castShadow = cast; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m);
  }
}

/* ---------- plants ---------- */
function leafMaterial(map, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: .42, side: THREE.DoubleSide, roughness: .9, vertexColors: true, envMapIntensity: .7, ...extra });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); };
  return m;
}
class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  quad(a, b, c, d, n, col, uv = [0, 0, 1, 0, 1, 1, 0, 1]) {
    for (const [v, i] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]]) {
      this.p.push(v.x, v.y, v.z); const q = Array.isArray(n) ? n[i] : n; this.n.push(q.x, q.y, q.z); this.u.push(uv[i * 2], uv[i * 2 + 1]); this.c.push(col, col, col);
    }
  }
  tube(path, radii, seg = 6, col = 1) {              // bark uses the opaque corner of the leaf texture
    for (let i = 0; i < path.length - 1; i++) for (let j = 0; j < seg; j++) {
      const f = (k, a) => { const t = a / seg * Math.PI * 2, n = V(Math.cos(t), 0, Math.sin(t)); return [path[k].clone().addScaledVector(n, radii[k]), n]; };
      const [a, na] = f(i, j), [b, nb] = f(i, j + 1), [c, nc] = f(i + 1, j + 1), [d, nd] = f(i + 1, j);
      this.quad(a, b, c, d, [na, nb, nc, nd], col, [.012, .012, .03, .012, .03, .03, .012, .03]);
    }
  }
  geo() { const g = new THREE.BufferGeometry(); for (const [k, v, n] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n)); return g; }
}
const bark = (g, w, h, c) => { g.fillStyle = c; g.fillRect(0, h * .955, w * .045, h * .045); };
function plants(scene, high) {
  const needles = canvas(256, 256, (g, w, h) => {
    g.lineCap = 'round';
    const twig = (x, y, a, l, d) => {
      const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; g.strokeStyle = '#4a3a28'; g.lineWidth = d ? 2 : 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      for (let i = 0; i < l / 1.7; i++) { const t = i / (l / 1.7), px = lerp(x, x2, t), py = lerp(y, y2, t), k = 15 * (1 - t * .5); for (const e of [-1, 1]) { const b = a + e * range(.5, 1.1); g.strokeStyle = `hsl(${range(92, 128)},${range(26, 42)}%,${range(17, 36)}%)`; g.lineWidth = 2.4; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * k, py + Math.sin(b) * k); g.stroke(); } }
      if (!d) for (let i = 1; i < 9; i++) for (const e of [-1, 1]) { const t = i / 9.5; twig(lerp(x, x2, t), lerp(y, y2, t), a + e * .85, (1 - t) * l * .52 + 14, 1); }
    };
    twig(w / 2, h - 4, -Math.PI / 2, h * .88, 0); bark(g, w, h, '#5b4632');
  }, { repeat: false, aniso: 4 });
  const leaves = canvas(256, 256, (g, w, h) => {
    for (let i = 0; i < 520; i++) {
      const a = rnd() * 7, r = Math.sqrt(rnd()) * 112, x = w / 2 + Math.cos(a) * r * (.8 + .2 * Math.sin(a * 5)), y = h / 2 + Math.sin(a) * r * (.8 + .2 * Math.cos(a * 4));
      g.fillStyle = `hsl(${range(74, 104)},${range(34, 54)}%,${range(18, 42)}%)`; g.save(); g.translate(x, y); g.rotate(rnd() * 7); g.beginPath(); g.ellipse(0, 0, range(6, 11), range(3.5, 6), 0, 0, 7); g.fill(); g.restore();
    }
    bark(g, w, h, '#6a5a48');
  }, { repeat: false, aniso: 4 });
  const frond = canvas(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 58; i++) { const t = i / 58, y = h - 6 - t * (h - 22), l = 58 * Math.sin(Math.PI * Math.min(1, t * .86 + .16)); for (const e of [-1, 1]) { g.strokeStyle = `hsl(${range(76, 100)},${range(36, 50)}%,${range(22, 40)}%)`; g.lineWidth = 3.4; g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + e * l * .5, y - 12, w / 2 + e * l, y - 6 + range(-3, 6)); g.stroke(); } }
    g.strokeStyle = '#8f8a4a'; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 14); g.stroke(); bark(g, w, h, '#8a7458');
  }, { repeat: false, aniso: 4 });
  const blades = canvas(256, 128, (g, w, h) => {
    for (let i = 0; i < 190; i++) { const x = range(12, w - 12), t = range(.35, 1) * h * .92 * Math.sin(Math.PI * clamp(x / w, .12, .88)); g.strokeStyle = `hsl(${range(56, 92)},${range(30, 48)}%,${range(28, 50)}%)`; g.lineWidth = range(1.6, 3.4); g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + range(-6, 6), h - t * .6, x + range(-20, 20), h - t); g.stroke(); }
  }, { repeat: false, aniso: 2 });

  const pine = () => {
    const k = new Cards(); k.tube([V(0, -.8, 0), V(0, 9.6, 0)], [.24, .04], 5);
    const L = high ? 10 : 7;
    for (let i = 0; i < L; i++) {
      const t = i / L, y = 1.5 + t * 8.4, r = lerp(2.75, .55, Math.pow(t, .85)) * range(.88, 1.1), n = high ? 6 : 5, off = rnd() * 6;
      for (let j = 0; j < n; j++) {
        const a = off + j / n * Math.PI * 2 + range(-.2, .2), dx = Math.cos(a), dz = Math.sin(a), w = r * .62, drop = r * range(.22, .42);
        const q = (o, e, yy) => V(dx * o - dz * e * w, yy, dz * o + dx * e * w), nn = V(dx * .75, .75, dz * .75).normalize(), ni = V(dx * .25, .9, dz * .25).normalize();
        k.quad(q(0, -1, y + .2), q(0, 1, y + .2), q(r, 1, y - drop), q(r, -1, y - drop), [ni, ni, nn, nn], .62 + t * .5);
      }
    }
    const top = V(0, 1, 0); for (const a of [0, 1.57]) { const c = Math.cos(a) * .6, s = Math.sin(a) * .6; k.quad(V(-c, 8.9, -s), V(c, 8.9, s), V(c, 11, s), V(-c, 11, -s), top, 1.1); }
    return k.geo();
  };
  const broad = () => {
    const k = new Cards(); k.tube([V(0, -.8, 0), V(.1, 2.4, 0), V(-.1, 4.6, .1)], [.26, .19, .10], 6);
    const blobs = Array.from({ length: 5 }, (_, i) => i ? V(range(-1.7, 1.7), range(3.4, 5.6), range(-1.7, 1.7)) : V(0, 5, 0)), n = high ? 11 : 7;
    for (const b of blobs) for (let i = 0; i < n; i++) {
      const o = V(range(-1, 1), range(-.7, 1), range(-1, 1)).normalize(), c = b.clone().addScaledVector(o, range(.6, 1.25)), nrm = c.clone().sub(V(0, 3.4, 0)).normalize();
      const u = V(range(-1, 1), range(-1, 1), range(-1, 1)).cross(o).normalize(), v = o.clone().cross(u), r = range(.95, 1.45);
      const q = (a, e) => c.clone().addScaledVector(u, a * r).addScaledVector(v, e * r);
      k.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), nrm, .55 + .5 * smooth(2.6, 6.4, c.y));
    }
    return k.geo();
  };
  const palm = () => {
    const k = new Cards(), lean = range(.4, 1.3), path = Array.from({ length: 7 }, (_, i) => V(lean * (i / 6) ** 2, -.6 + i * 1.35, 0)), top = path[6];
    k.tube(path, [.26, .21, .18, .165, .155, .15, .16], 7);
    for (let i = 0; i < 15; i++) {
      const a = i / 15 * Math.PI * 2 * 2.03, up = i < 6 ? range(.7, 1.1) : range(.05, .5), dx = Math.cos(a), dz = Math.sin(a), seg = 4, len = range(2.9, 3.6);
      let px = top.x, py = top.y, pz = top.z, ang = up;
      for (let j = 0; j < seg; j++) {
        const l = len / seg, nx = px + dx * Math.cos(ang) * l, ny = py + Math.sin(ang) * l, nz = pz + dz * Math.cos(ang) * l, w = .72, n = V(-dx * Math.sin(ang), Math.cos(ang), -dz * Math.sin(ang));
        k.quad(V(px + dz * w, py - .12, pz - dx * w), V(px - dz * w, py - .12, pz + dx * w), V(nx - dz * w, ny - .12, nz + dx * w), V(nx + dz * w, ny - .12, nz - dx * w), n, .8 + up * .25, [0, j / seg, 1, j / seg, 1, (j + 1) / seg, 0, (j + 1) / seg]);
        px = nx; py = ny; pz = nz; ang -= .42;
      }
    }
    return k.geo();
  };
  const tuft = new Cards(); for (const a of [.3, 1.9]) { const c = Math.cos(a) * .85, s = Math.sin(a) * .85; tuft.quad(V(-c, -.06, -s), V(c, -.06, s), V(c, .72, s), V(-c, .72, -s), V(0, 1, 0), 1.05); }

  const lists = { pineA: [], pineB: [], broadA: [], broadB: [], palm: [], grass: [], rock: [] }, thin = high ? 1 : .55;
  const put = (to, s, d, k, extra) => {
    T.world(s, d, 0, tmp); const n = T.nearest(tmp.x, tmp.z); if (n.dist < Math.abs(d) - 4) return;
    const y = groundY(tmp.x, tmp.z); if (y < 2.4) return;
    to.push({ s, p: V(tmp.x, y - .15, tmp.z), yaw: rnd() * 6.28, k, ...extra });
  };
  for (let s = 0; s < T.LEN - 10; s += 5) for (const e of [-1, 1]) {
    const br = T.onBridge(s), co = T.onCoast(s), town = smooth(T.TOWN[0] - 150, T.TOWN[0] + 250, s), sea = e === T.SEA_SIDE;
    const clear = s < 420 || s > T.FINISH - 330 || (s > T.GALLERY[0] - 20 && s < T.GALLERY[1] + 20);
    const wood = (1 - br) * (1 - co) * (1 - town) * (fbm(s * .006, e * 9 + 4, 2) > .32 ? 1 : .35), n = wood * 3.4 * thin;
    for (let i = 0; i < n; i++) if (rnd() < n - i) {
      const d = e * ((clear ? 46 : 16.5) + rnd() ** 1.7 * 125), autumn = smooth(5600, 6200, s), t = rnd();
      if (t < lerp(.80, .34, autumn)) put(rnd() < .5 ? lists.pineA : lists.pineB, s + range(0, 5), d, range(.85, 1.75), { c: new THREE.Color().setHSL(.27, .15, range(.62, .95)) });
      else put(rnd() < .5 ? lists.broadA : lists.broadB, s + range(0, 5), d, range(.85, 1.5), { c: new THREE.Color().setHSL(lerp(.24, range(.09, .2), autumn), lerp(.2, .55, autumn), range(.66, .92)) });
    }
    const pal = Math.max(co * .30, town * .22) * (1 - br);
    if (!clear && rnd() < pal) put(lists.palm, s, e * range(15, sea && co > .5 ? 24 : 40), range(.85, 1.25), { c: new THREE.Color(1, 1, 1) });
    if (co > .4 && !sea && rnd() < .5 * thin) put(lists.broadA, s, e * range(26, 170), range(.45, .85), { c: new THREE.Color(.85, .9, .7) });
    if (co > .2 && rnd() < .34) put(lists.rock, s, e * range(17, 62), range(.7, 3.4), { sy: range(.6, 2.2), c: new THREE.Color().setScalar(range(.75, 1.1)) });
    if (br < .02) for (let i = 0; i < (high ? 5 : 2); i++) { const d = e * range(11.4, 18.5); T.world(s + range(0, 5), d, -.1 - Math.max(0, Math.abs(d) - 11) * .11 - Math.max(0, Math.abs(d) - 15) * .13, tmp); lists.grass.push({ s, p: tmp.clone(), yaw: rnd() * 6, k: range(.55, 1.15), c: new THREE.Color().setHSL(range(.17, .25), .25, range(.65, .95)) }); }
  }
  const o = { cast: true, tint: true }, pm = leafMaterial(needles), bm = leafMaterial(leaves);
  scatter(scene, pine(), pm, lists.pineA, o); scatter(scene, pine(), pm, lists.pineB, o);
  scatter(scene, broad(), bm, lists.broadA, o); scatter(scene, broad(), bm, lists.broadB, o);
  scatter(scene, palm(), leafMaterial(frond), lists.palm, o);
  scatter(scene, tuft.geo(), leafMaterial(blades, { alphaTest: .35 }), lists.grass, { tint: true, size: 160 });
  const rock = new THREE.IcosahedronGeometry(1, 2), rp = rock.attributes.position;
  for (let i = 0; i < rp.count; i++) { P.fromBufferAttribute(rp, i); P.multiplyScalar(.7 + .6 * fbm(P.x * 1.7 + 5, P.y * 1.7 + P.z * 2.3 + 5, 3)); rp.setXYZ(i, P.x, P.y, P.z); }
  rock.computeVertexNormals();
  scatter(scene, rock, new THREE.MeshStandardMaterial({ color: 0x9a8f82, roughness: .95 }), lists.rock, o);
}

/* ---------- sea ---------- */
function sea(scene) {
  const map = canvas(256, 256, (g, w, h) => {
    const im = g.createImageData(w, h), f = (x, y) => { let v = 0; for (const [a, b, p, m] of [[3, 1, 0, 1], [-2, 4, 1, .8], [5, -3, 2, .5], [1, 7, 4, .4], [-8, 5, 3, .3], [11, 6, 1, .22], [-7, -12, 5, .18]]) v += Math.sin((x * a + y * b) / w * Math.PI * 2 + p) * m; return v; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; im.data[i] = 128 + (f(x - 1, y) - f(x + 1, y)) * 110; im.data[i + 1] = 128 + (f(x, y - 1) - f(x, y + 1)) * 110; im.data[i + 2] = 255; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }, { srgb: false });
  map.repeat.set(170, 170);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c4c63, roughness: .16, metalness: .1, normalMap: map, normalScale: new THREE.Vector2(.42, .42), envMapIntensity: 1.1 }));
  m.frustumCulled = false; scene.add(m);
  return (x, z, t) => { m.position.set(x, 0, z); map.offset.set(x / 6000 * 170 + t * .012, -z / 6000 * 170 + t * .018); };
}

/* ---------- structures ---------- */
function place(o, s, d, up = 0, yaw = 0) { T.world(s, d, up, o.position); o.rotation.y = T.sample(T.H, s) + yaw; return o; }
const cube = (w, h, l, x, y, z) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);
function banner(text, bg, fg, w = 1024, h = 128) {
  return canvas(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `italic 800 ${h * .74}px "Saira Condensed","Arial Narrow",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h * .54, w * .94); }, { repeat: false });
}
function structures(scene, high) {
  const conc = new THREE.MeshStandardMaterial({ map: canvas(256, 256, (g, w, h) => { g.fillStyle = '#b9b5ac'; g.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(70,66,60,${range(.02, .07)})`; g.fillRect(rnd() * w, 0, range(3, 26), range(60, h)); } speckle(g, w, h, 22); }), roughness: .9, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: .5, metalness: .6 }), white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: .5 });
  const solid = (g, m, s, d, up, yaw) => { const o = place(new THREE.Mesh(g, m), s, d, up, yaw); o.castShadow = o.receiveShadow = true; scene.add(o); return o; };

  // bridge deck, pylons and stays
  const [b0, b1] = T.BRIDGE;
  for (const e of [-1, 1]) pieces(scene, conc, [[e * 6.95, -.01, 0], [e * 7.05, .12, .05], [e * 9.6, .12, .3], [e * 9.6, -1.5, .6], [e * 5, -2.6, 1]], { flip: e > 0, vLen: 8, cast: true }, b0 - 8, b1 + 8);
  pieces(scene, conc, [[-5, -2.6, 0], [5, -2.6, 1]], { vLen: 8 }, b0 - 8, b1 + 8);
  const cable = [];
  for (const s of [b0 + 170, b1 - 170]) {
    const g = [];
    for (const e of [-1, 1]) { g.push(cube(2, 46, 3, e * 11.4, -6, 0), new THREE.BoxGeometry(1.8, 38, 2.6).translate(0, 19, 0).rotateZ(e * .17).translate(e * 11.4, 16, 0)); }
    g.push(cube(22, 1.8, 3.6, 0, -3.6, 0), cube(14, 1.6, 2, 0, 38, 0));
    solid(mergeGeometries(g), conc, s, 0, 0);
    for (const e of [-1, 1]) for (let i = 1; i <= 9; i++) for (const f of [-1, 1]) {
      const a = T.world(s, e * lerp(9.2, 5.6, i / 9), 25 + i * 2.7, V()), b = T.world(s + f * i * 16.5, e * 9.3, .1, V()), l = a.distanceTo(b);
      cable.push(new THREE.CylinderGeometry(.07, .07, l, 5, 1, true).rotateX(Math.PI / 2).applyMatrix4(new THREE.Matrix4().lookAt(a, b, V(0, 1, 0)).setPosition(a.clone().add(b).multiplyScalar(.5))));
    }
  }
  const cables = new THREE.Mesh(mergeGeometries(cable), white); cables.castShadow = high; scene.add(cables);

  // open-sided gallery along the cliff
  const [g0, g1] = T.GALLERY, e = -T.SEA_SIDE;
  pieces(scene, conc, [[e * 9.6, -.4, 0], [e * 9.6, 6.2, .8], [-e * 10.2, 6.2, 2.4], [-e * 10.2, 7.1, 2.5], [e * 13, 8.6, 4.6], [e * 26, 9.4, 6]], { vLen: 8, cast: true, flip: e < 0 }, g0, g1);
  scatter(scene, new THREE.BoxGeometry(.7, 6.4, .9), conc, Array.from({ length: Math.floor((g1 - g0) / 8) + 1 }, (_, i) => ({ s: g0 + .5 + i * 8, d: -e * 9.7, up: 3 })), { cast: true });
  scatter(scene, new THREE.BoxGeometry(.25, .1, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.9, 2.3) }), Array.from({ length: Math.floor((g1 - g0) / 10) }, (_, i) => ({ s: g0 + 5 + i * 10, d: e * 3, up: 6.1 })));

  // gantries
  const gantry = (s, text, bg, fg) => {
    const g = []; for (const q of [-1, 1]) g.push(cube(.5, 8.4, .5, q * 11.6, 3.8, 0), cube(.5, 8.4, .5, q * 11.6, 3.8, 1.4), cube(.3, .3, 1.4, q * 11.6, 5, .7));
    g.push(cube(23.6, .22, .22, 0, 8, 0), cube(23.6, .22, .22, 0, 6, 0), cube(23.6, .22, .22, 0, 8, 1.4), cube(23.6, .22, .22, 0, 6, 1.4));
    solid(mergeGeometries(g), metal, s, 0, 0);
    const face = new THREE.MeshStandardMaterial({ map: banner(text, bg, fg), roughness: .6 });
    solid(new THREE.PlaneGeometry(22, 2.4), face, s - .15, 0, 7, Math.PI); solid(new THREE.PlaneGeometry(22, 2.4), face, s + 1.6, 0, 7);
  };
  gantry(T.START + 6, 'HEADLAND RUSH', '#f2f2ee', '#15181b'); gantry(T.FINISH, 'FINISH', '#d8281c', '#ffffff');
  for (const km of [2, 4, 6, 8]) gantry(T.START + km * 1000, `${((T.FINISH - T.START) / 1000 - km).toFixed(0)} KM TO GO`, '#1d5c3f', '#ffffff');
  const lamps = [0, 1, 2].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(.42, 18, 12), new THREE.MeshBasicMaterial({ color: 0x220403 })); place(m, T.START + 5.4, (i - 1) * 1.5, 5.2); scene.add(m); return m; });
  solid(cube(5, 1.2, .3, 0, 0, 0), metal, T.START + 5.9, 0, 5.2);

  // grandstands
  const tiers = new THREE.MeshStandardMaterial({ map: canvas(64, 512, (g, w, h) => { for (let r = 0; r < 12; r++) { const y = r * h / 12; g.fillStyle = '#7d8288'; g.fillRect(0, y, w, h / 12); g.fillStyle = '#3c4147'; g.fillRect(0, y + h / 18, w, h / 36); } }), roughness: 1, side: THREE.DoubleSide }), fans = [];
  const stand = (s, side, len) => {
    const g = new THREE.Group(), h = 9, dep = 13, face = new THREE.PlaneGeometry(len, Math.hypot(h, dep)); 
    for (let q = 0; q < 12; q++) for (let x = -len / 2 + .6; x < len / 2 - .5; x += high ? .72 : 1.3) if (rnd() < .82) {
      const t = (q + .4) / 12, a = side * (15.5 + t * dep), b = s + side * -x + range(-.12, .12); fans.push({ s: b, d: a, up: 1.35 + t * h, yaw: T.sample(T.H, s) + side * Math.PI / 2 + range(-.4, .4), k: range(.9, 1.12), c: ['#c4170c', '#0b4fa8', '#f0a800', '#e9e8e2', '#23272c', '#7d8a94', '#0f7f9c', '#d9774a', '#f2f2ee'][rnd() * 9 | 0] });
    }
    const add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; g.add(o); };
    add(face.rotateX(-Math.atan2(dep, h)).translate(0, 1.6 + h / 2, -dep / 2), tiers);
    add(mergeGeometries([cube(len, 2.6, .3, 0, .3, .1), cube(len, 14, .3, 0, 5.4, -dep - .1), ...[-1, 1].map(q => cube(.3, 12, dep, q * len / 2, 4, -dep / 2))]), conc);
    const posts = [cube(len + 2, .3, dep + 4, 0, 14.6, -dep / 2 + 1)]; for (let x = -len / 2; x <= len / 2; x += 12) posts.push(cube(.25, 14, .25, x, 7.4, -dep + .4));
    add(mergeGeometries(posts), white); scene.add(place(g, s, side * 15.5, -.2, side * Math.PI / 2));
  };
  stand(150, 1, 72); stand(150, -1, 72); stand(240, 1, 60); stand(T.FINISH - 60, 1, 84); stand(T.FINISH - 60, -1, 84); stand(T.FINISH + 40, 1, 72); stand(T.FINISH + 40, -1, 72);
  const torso = new THREE.CylinderGeometry(.17, .24, .78, 5, 1).translate(0, .36, 0), head = new THREE.IcosahedronGeometry(.135, 0).translate(0, .93, 0);
  scatter(scene, torso, new THREE.MeshStandardMaterial({ roughness: .9 }), fans, { tint: true, size: 90 });
  scatter(scene, head, new THREE.MeshStandardMaterial({ roughness: .8 }), fans.map((f, i) => ({ ...f, c: ['#e0b08c', '#8a5a3c', '#c98f68', '#4a3022', '#3a2a20', '#d8b46a'][i % 6] })), { tint: true, size: 90 });

  // trackside boards with made-up sponsors
  const ads = [['CORVID TYRES', '#f0c419', '#15181b'], ['LUMEN OIL', '#d8281c', '#fff'], ['PELICAN AIR', '#0f6f8c', '#fff'], ['ATLAS BRAKES', '#15181b', '#fff'], ['SALTMARSH RADIO', '#f2f2ee', '#b3261c']].map(a => new THREE.MeshStandardMaterial({ map: banner(...a, 1024, 160), roughness: .7, side: THREE.DoubleSide }));
  const boards = ads.map(() => []);
  for (let i = 60, n = 0; i < T.N - 60; i++) {
    const s = i * 4, k = T.K[i]; if (Math.abs(k) < .004 || T.onBridge(s) > 0 || (s > g0 - 30 && s < g1 + 30)) continue;
    boards[(n >> 2) % ads.length].push({ s, d: -Math.sign(k) * (T.wall(s) + 1.3), up: .85, yaw: T.sample(T.H, s) + (k > 0 ? 1 : -1) * Math.PI / 2 }); n++; i++;
  }
  boards.forEach((l, i) => scatter(scene, new THREE.PlaneGeometry(8, 1.25).rotateY(Math.PI), ads[i], l, { cast: high }));

  // braking markers
  for (let i = 100; i < T.N - 220; i++) if (T.VMAX[i] > 70 && T.VMAX[i + 45] < 55) {
    for (const [m, o] of [[150, 0], [100, 50], [50, 100]]) { const s = i * 4 + 20 + o; if (T.onBridge(s) > 0) continue; for (const q of [-1, 1]) { solid(new THREE.PlaneGeometry(1.5, 1), new THREE.MeshStandardMaterial({ map: banner(String(m), '#f2f2ee', '#15181b', 192, 128), roughness: .6, side: THREE.DoubleSide }), s, q * (T.wall(s) + 1), 1.9, Math.PI); solid(cube(.08, 2, .08, 0, 0, .06), metal, s, q * (T.wall(s) + 1), .8); } }
    i += 110;
  }

  // houses on the coast, blocks in town
  const wall = (base, glass, cols, rows) => canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h); speckle(g, w, h, 12, 2);
    for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) { const a = w / cols, b = h / rows, q = g.createLinearGradient(0, y * b, 0, y * b + b); q.addColorStop(0, glass); q.addColorStop(1, '#2a3742'); g.fillStyle = q; g.fillRect(x * a + a * .2, y * b + b * .2, a * .6, b * .58); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x * a + a * .16, y * b + b * .78, a * .68, b * .05); }
  });
  const house = mergeGeometries([cube(9, 7, 8, 0, 1.5, 0)]), roof = new THREE.ConeGeometry(7.4, 2.8, 4).rotateY(Math.PI / 4).scale(1, 1, .92).translate(0, 6.3, 0), hl = [], bl = [[], [], []];
  const free = (s, d, up) => { T.world(s, d, 0, P); return T.nearest(P.x, P.z).dist > Math.abs(d) - 4 ? V(P.x, groundY(P.x, P.z) + up, P.z) : null; };
  for (let s = 3800; s < 5550; s += 24) if (rnd() < .62 && (s < g0 - 40 || s > g1 + 40)) { const p = free(s, e * range(40, 150), 0); if (p) hl.push({ s, p, yaw: T.sample(T.H, s) + range(-.3, .3), k: range(.8, 1.25), c: ['#fff', '#fbeed6', '#f4d9c0', '#e6eef0'][rnd() * 4 | 0] }); }
  for (let s = T.TOWN[0]; s < T.LEN - 60; s += 17) for (const q of [-1, 1]) for (const row of [0, 1, 2]) if (rnd() < .72) {
    const near = s > T.FINISH - 130 && s < T.FINISH + 110, p = free(s, q * ((near ? 48 : 34) + row * 34 + range(0, 12)), -3); if (!p) continue;
    const floors = Math.round(range(3, 7) + row * range(1, 7)); bl[rnd() * 3 | 0].push({ s, p, yaw: T.sample(T.H, s), sx: range(12, 19), sz: range(12, 17), sy: floors * 3.4, c: ['#fff', '#f6e7d2', '#dfe6ea', '#f0d6c4'][rnd() * 4 | 0] });
  }
  scatter(scene, house, new THREE.MeshStandardMaterial({ map: wall('#eee9df', '#5f7d8c', 3, 2), roughness: .9 }), hl, { cast: true, tint: true });
  scatter(scene, roof, new THREE.MeshStandardMaterial({ color: 0xa8553a, roughness: .9 }), hl.map(h => ({ ...h, c: '#fff' })), { cast: true });
  [['#e9e3d8', '#6d8794', 5, 5], ['#d5c3ae', '#4f6874', 6, 6], ['#c9d0d3', '#7fa0b0', 8, 6]].forEach((a, i) => scatter(scene, new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshStandardMaterial({ map: wall(...a), roughness: .75 }), bl[i], { cast: true, tint: true }));

  // flags at the start and finish
  const flag = new THREE.PlaneGeometry(.95, 3.6, 6, 1), fp = flag.attributes.position; for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fp.getX(i) * 5) * .14); flag.translate(.5, 4.2, 0); flag.computeVertexNormals();
  const fl = []; for (const [a, b] of [[T.START - 60, T.START + 260], [T.FINISH - 240, T.FINISH + 120]]) for (let s = a; s < b; s += 11) for (const q of [-1, 1]) fl.push({ s, d: q * (T.wall(s) + 1.4), yaw: T.sample(T.H, s) + 2.6, c: ['#d8281c', '#f2f2ee', '#f0c419', '#0f6f8c'][(s / 11 | 0) % 4] });
  scatter(scene, flag, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .8 }), fl, { cast: true, tint: true });
  scatter(scene, new THREE.CylinderGeometry(.035, .05, 6.4, 6).translate(0, 3, 0), white, fl);
  return lamps;
}

export async function buildWorld(scene, renderer, high, step) {
  await step('Mixing the sky'); sky(scene, renderer, high);
  const hills = farHills(); scene.add(hills);
  const sun = new THREE.DirectionalLight(0xffe3bd, 3.6), fill = new THREE.HemisphereLight(0xbcd6f2, 0x77736a, .6);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(high ? 2048 : 1024); sun.shadow.bias = -.0005; sun.shadow.normalBias = .05;
  const R = high ? 62 : 42; Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 420 });
  scene.add(sun, sun.target, fill);
  await step('Raising the hills'); terrain(scene);
  await step('Laying the asphalt'); road(scene, high);
  await step('Planting the forest'); plants(scene, high);
  await step('Building the bridge'); const lamps = structures(scene, high), moveSea = sea(scene);
  const right = V().crossVectors(V(0, 1, 0), SUN).normalize(), up = V().crossVectors(SUN, right), texel = R * 2 / (high ? 2048 : 1024), f = V();
  return {
    lamps, sun,
    follow(focus, eye, t) {
      const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
      f.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(SUN, focus.dot(SUN));
      sun.target.position.copy(f); sun.position.copy(f).addScaledVector(SUN, 210);
      hills.position.set(eye.x, 0, eye.z); moveSea(eye.x, eye.z, t);
    }
  };
}
