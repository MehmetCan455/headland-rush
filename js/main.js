import * as THREE from 'three';
import * as T from './track.js';
import { smooth, clamp, lerp, sample } from './track.js';
import { buildWorld } from './world.js';
import { buildCar } from './car.js';
import * as A from './audio.js';
import * as C from './controls.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('headland.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('headland.' + k, JSON.stringify(v)); } catch { } } };
const TOP = 81, GRIP = 17.5, CAR_L = 4.55, CAR_W = 1.98, DIST = T.FINISH - T.START;
const PAINTS = [['Rosso', '#c4170c', '#f4f1ea'], ['Marine', '#0b4fa8', '#f4f1ea'], ['Saffron', '#f0a800', '#15181b'], ['Fern', '#0c6b3f', '#f0d23c'], ['Chalk', '#e9e8e2', '#c4170c'], ['Graphite', '#23272c', '#f0a800']];
const RIVALS = [['Vega', '#e9e8e2', '#0b4fa8', 11], ['Okoro', '#f0a800', '#15181b', 27], ['Lindqvist', '#0f7f9c', '#f4f1ea', 4], ['Marchetti', '#8c1010', '#f0a800', 63], ['Tanaka', '#23272c', '#e8452a', 88], ['Duarte', '#0c6b3f', '#f4f1ea', 19], ['Kowalski', '#5a2a82', '#f0d23c', 35]];
const LEVELS = { easy: [.66, .13], medium: [.85, .10], hard: [.94, .08] };
const opt = { paint: store.get('paint', 0) % PAINTS.length, level: store.get('level', 'medium'), mode: store.get('mode', 'tilt'), sense: store.get('sense', 5), muted: store.get('muted', false), assist: store.get('assist', C.isTouch) };
if (!LEVELS[opt.level]) opt.level = 'medium';
document.body.classList.toggle('touch', C.isTouch);

let renderer, scene, camera, world3d, cars = [], me, state = 'load', view = 0, clock = 0, race = 0, count = 0, shake = 0, order = [], orbit = 0;
const high = !C.isTouch;

const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const ord = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
const show = v => { document.body.dataset.view = v; };
const step = async t => { $('loadText').textContent = t; $('loadBar').style.width = (parseFloat($('loadBar').style.width) || 6) + 15 + '%'; await new Promise(r => setTimeout(r, 30)); };

/* ---------- set-up ---------- */
async function init() {
  try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); }
  catch { $('loadText').textContent = 'This game needs WebGL, which this browser has turned off.'; return; }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .92;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = high ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, .25, 3600);
  try { await Promise.race([Promise.all([document.fonts.load('800 40px "Saira Condensed"'), document.fonts.load('600 20px "Saira Condensed"')]), new Promise(r => setTimeout(r, 2500))]); } catch { }
  world3d = await buildWorld(scene, renderer, high, step);
  await step('Rolling out the cars');
  const p = PAINTS[opt.paint];
  cars = RIVALS.map((r, i) => makeCar(r[0], r[1], r[2], r[3], i % 2 === 0, i)); me = makeCar('You', p[1], p[2], 7, true, 7); me.human = true; cars.push(me);
  fx(); grid(); resize(); addEventListener('resize', resize); menu(); C.bindPads(); C.prepare(); A.mute(opt.muted);
  renderer.compile(scene, camera); $('loadBar').style.width = '100%';
  state = 'menu'; show('menu'); shift(); let last = performance.now();
  renderer.setAnimationLoop(now => { const dt = Math.min(.1, (now - last) / 1000); last = now; tune(dt); frame(dt); });
}
function makeCar(name, color, stripe, number, wing, i) { const m = buildCar({ color, stripe, number, wing }); scene.add(m.root); return { name, color, m, i, pos: V() }; }
function grid() {
  const [base, spread] = LEVELS[opt.level];
  cars.forEach((c, i) => Object.assign(c, {
    s: T.START - 7 - i * 8.2, d: i % 2 ? 2.7 : -2.7, v: 0, vl: 0, psi: 0, r: 0, steer: 0, spin: 0, ax: 0, lat: 0, dodge: 0, slip: 0, off: false, braking: true, gas: 0, tow: 0,
    done: 0, skill: base + spread * (1 - i / 6) - (i % 2) * .012, react: .15 + Math.random() * .4, wob: i * 1.7, auto: c !== me, stuck: 0, gear: 1, rpm: .15
  }));
  me.skill = .86; order = [...cars]; race = 0; count = 0;
}
let ratio = 1, slow = 0, quick = 0;
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, high ? 2 : 1.75) * ratio); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix(); shift();
}
function shift() {                              // keep the car clear of the menu panel
  const w = innerWidth, h = innerHeight;
  if (state === 'menu' || state === 'load') w > h ? camera.setViewOffset(w, h, -$('panel').offsetWidth / 2, 0, w, h) : camera.setViewOffset(w, h, 0, h * .27, w, h);
  else if (!$('result').hidden) w > h ? camera.setViewOffset(w, h, $('result').offsetWidth / 2, 0, w, h) : camera.setViewOffset(w, h, 0, h * .3, w, h); else if (C.isTouch) camera.setViewOffset(w, h, 0, h * (w > h ? .13 : .08), w, h); else camera.clearViewOffset();
}
function tune(dt) {                             // trade resolution for a steady frame rate
  if (document.hidden || dt >= .1) return;
  dt > .0225 ? slow++ : slow = Math.max(0, slow - 1); dt < .0145 ? quick++ : quick = Math.max(0, quick - 3);
  if (slow > 45 && ratio > .55) { ratio = Math.max(.55, ratio - .12); slow = quick = 0; resize(); }
  else if (slow > 90 && world3d.sun.castShadow) { world3d.sun.castShadow = false; slow = 0; }
  else if (quick > 900 && ratio < 1) { ratio = Math.min(1, ratio + .06); slow = quick = 0; resize(); }
}

/* ---------- driving ---------- */
const pull = v => 11.5 * Math.max(0, 1 - Math.pow(Math.max(0, v) / TOP, 1.8));
function drive(c, q, dt) {
  const k = sample(T.K, c.s), off = Math.abs(c.d) > T.ROAD + 1; c.off = off;
  let mu = off ? 10.5 : GRIP; if (q.hand) mu *= .6; else if (q.brake && c.v > 5) mu *= .9;
  c.steer += clamp(q.steer - c.steer, -9 * dt, 9 * dt);
  let ax = q.gas * (pull(c.v) * (off ? .72 : 1) + c.tow * 2);
  if (q.brake) ax -= c.v > .4 ? 21 * (off ? .55 : 1) : c.v > -8 ? 5 : 0;
  if (q.hand && c.v > 0) ax -= 7;
  if (!q.gas) ax -= Math.sign(c.v) * Math.min(Math.abs(c.v) * 2, 1.1 + Math.abs(c.v) * .022);
  if (off) ax -= clamp(c.v * .17, -5, 7.5);
  ax -= 9.81 * .5 * sample(T.G, c.s);
  const lim = 1.13 * GRIP / Math.max(Math.abs(c.v), 1), kmax = Math.min(.15, 1.13 * GRIP / (c.v * c.v + 1));
  let r = c.v * c.steer * kmax * (q.hand ? 1.35 : 1);
  if (opt.assist && c.v > 8) r = clamp(r + (k * c.v * .6 - c.psi * 1.3 * (1 - .6 * Math.abs(c.steer))), -lim, lim);
  c.r += (r - c.r) * Math.min(1, 10 * dt);
  const fy = clamp(-c.vl * 9, -mu, mu);
  c.vl += (fy - c.v * c.r) * dt; c.v += (ax + c.vl * c.r * .55) * dt; c.ax += (ax - c.ax) * Math.min(1, 8 * dt); c.lat = fy;
  if (!q.gas && !q.brake && Math.abs(c.v) < .15) c.v = 0;
  const cs = Math.cos(c.psi), sn = Math.sin(c.psi), ds = (c.v * cs - c.vl * sn) / (1 - k * c.d);
  c.s = clamp(c.s + ds * dt, 6, T.LEN - 40); const dd = c.v * sn + c.vl * cs; c.d += dd * dt; c.psi += (c.r - k * ds) * dt;
  c.psi = Math.atan2(Math.sin(c.psi), Math.cos(c.psi));
  c.slip = clamp((Math.abs(c.vl) - 2.3) / 4, 0, 1); if (q.brake && c.v > 12) c.slip = Math.max(c.slip, .28);
  c.gas = q.gas; c.braking = q.brake > 0 && c.v > -.5;
  const w = T.wall(c.s) - 1.02;
  if (Math.abs(c.d) > w) {
    const e = Math.sign(c.d), hit = dd * e; c.d = e * w;
    if (hit > 0) {
      if (hit > 1.2) bump(hit / 14, c, e); 
      c.v *= 1 - Math.min(.45, hit * .028); c.vl *= -.15; if (Math.cos(c.psi) > 0 && Math.sin(c.psi) * e > 0) c.psi *= .35;
      sparks(c, e);
    }
    c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 5 * dt);
  }
  // facing the wrong way or wedged: put the car back
  c.stuck = (Math.abs(c.psi) > 1.9 || (Math.abs(c.v) < 1.5 && q.gas)) && state === 'race' ? c.stuck + dt : 0; if (c.stuck > 2.6) respawn(c);
}
function respawn(c) { c.d = T.LINE[Math.round(c.s / T.DS)] || 0; c.v = 12; c.vl = c.psi = c.r = c.stuck = 0; }

function robot(c, dt) {
  if (state === 'race' && race < c.react && !c.done) return;
  const k = sample(T.K, c.s), gap = c.s - me.s; let want;
  if (c.done) want = Math.sqrt(2 * 5.5 * Math.max(0, T.FINISH + 480 - c.done * 26 - c.s));
  else {
    const even = c === me ? 1 : 1 - clamp((Math.abs(gap) < 90 ? 0 : gap - Math.sign(gap) * 90) / 1500, -.05, opt.level === 'hard' ? .015 : .05);
    want = Math.min(sample(T.VMAX, c.s) * lerp(1, c.skill, .82), TOP * lerp(1, c.skill, .75)) * even;
  }
  let line = sample(T.LINE, c.s + c.v * .4) + Math.sin(c.s * .004 + c.wob) * .7; if (c.done) line = (c.i % 2 ? 1 : -1) * 3.6;
  let free = true;
  for (const o of cars) {
    if (o === c) continue; const ds = o.s - c.s, dd = o.d - c.d;
    if (ds > 0 && ds < 9 + Math.max(0, c.v - o.v) * 2.2 + c.v * .16 && Math.abs(o.d - lerp(c.d, line, .5)) < 2.5) {
      free = false; const room = o.d > 0 ? -1 : 1, side = Math.abs(dd) > .9 ? -Math.sign(dd) : room, to = o.d + side * 2.8;
      c.dodge += clamp((Math.abs(to) < T.ROAD - .9 ? to : o.d + room * 2.8) - line - c.dodge, -5 * dt, 5 * dt);
      if (ds < 8.5 && Math.abs(dd) < 1.9) want = Math.min(want, o.v - .5 + (ds - 6) * .8);
    } else if (Math.abs(ds) < 5.4 && Math.abs(dd) < 2.7) { free = false; c.dodge -= Math.sign(dd || 1) * 3.2 * dt; }
  }
  if (free) c.dodge *= Math.exp(-dt * .9);
  const tgt = clamp(line + c.dodge, -T.ROAD + 1, T.ROAD - 1), a = c.v < want ? Math.min(pull(c.v) + c.tow * 2, (want - c.v) * 4) : Math.max(-17, (want - c.v) * 3.5);
  c.v = Math.max(0, c.v + a * dt); c.ax += (a - c.ax) * Math.min(1, 8 * dt); c.gas = a > .5 ? 1 : 0; c.braking = a < -3.5 || (c.done && c.v < 1);
  const cap = Math.min(4.2, c.v * .13); c.vl += (clamp((tgt - c.d) * 1.25, -cap, cap) - c.vl) * Math.min(1, 4.5 * dt);
  c.d = clamp(c.d + c.vl * dt, -T.wall(c.s) + 1.05, T.wall(c.s) - 1.05); c.s = Math.min(T.LEN - 45, c.s + c.v / (1 - k * c.d) * dt);
  const p = Math.atan2(c.vl, Math.max(c.v, 7)); c.psi += (p - c.psi) * Math.min(1, 10 * dt); c.lat = c.v * c.v * k;
  c.steer = clamp(k * 28 + c.vl * .05, -1, 1); c.slip = 0; c.off = false;
}

function contacts() {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], ds = b.s - a.s, dd = b.d - a.d; if (Math.abs(ds) >= CAR_L || Math.abs(dd) >= CAR_W) continue;
    const ps = CAR_L - Math.abs(ds), pd = CAR_W - Math.abs(dd), mine = a === me || b === me;
    if (pd < ps * .8) {
      const e = Math.sign(dd || 1), rel = (lateral(a) - lateral(b)) * e; a.d -= e * pd / 2; b.d += e * pd / 2;
      if (rel > 0) { push(a, -e * rel * .6); push(b, e * rel * .6); if (mine && rel > .8) { bump(rel / 12, me, a === me ? e : -e); sparks(me, a === me ? e : -e); } }
    } else {
      const e = Math.sign(ds || 1), rel = (a.v - b.v) * e; a.s -= e * ps / 2; b.s += e * ps / 2;
      if (rel > 0) { a.v -= e * rel * .56; b.v += e * rel * .56; a.v = Math.max(a.v, 0); b.v = Math.max(b.v, 0); if (mine && rel > 1) bump(rel / 14, me, 0); }
    }
  }
}
const lateral = c => c.auto ? c.vl : c.v * Math.sin(c.psi) + c.vl;
const push = (c, x) => { c.vl += x; };
function bump(x, c) { if (c !== me) return; x = Math.min(1, x); shake = Math.max(shake, x); if (clock - (bump.t || -1) > .16) { bump.t = clock; A.thump(.25 + x * .7); if (navigator.vibrate && C.isTouch) try { navigator.vibrate(20 + x * 60); } catch { } } }

function simulate(dt) {
  for (const c of cars) {
    c.tow = 0; if (c.v > 25) for (const o of cars) { const g = o.s - c.s; if (o !== c && g > 4 && g < 26 && Math.abs(o.d - c.d) < 1.5) c.tow = Math.max(c.tow, 1 - (g - 4) / 22); }
    c.auto ? robot(c, dt) : drive(c, input, dt);
    if (!c.done && c.s >= T.FINISH) { c.done = 1 + cars.filter(o => o.done).length; c.time = race; if (c === me) finish(); }
    c.spin += c.v / .345 * dt;
  }
  contacts();
}

/* ---------- marks, dust and sparks ---------- */
let pts, pa, pi = 0, marks, mi = 0; const PN = 260, MN = 520, last = [null, null], w1 = V(), w2 = V();
function fx() {
  const g = new THREE.BufferGeometry(); pa = Array.from({ length: PN }, () => ({ t: 9, l: 1, p: V(0, -99), v: V(), c: [1, 1, 1], a: 0, z: 1 }));
  for (const [k, n] of [['position', 3], ['tone', 4], ['size', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(PN * n), n).setUsage(THREE.DynamicDrawUsage));
  pts = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 500 } },
    vertexShader: 'attribute vec4 tone; attribute float size; uniform float h; varying vec4 c; void main(){ c=tone; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(size*h/max(.5,-p.z),h*.5); }',
    fragmentShader: 'varying vec4 c; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=c.a*pow(max(0.,1.-r),1.3); if(a<.004) discard; gl_FragColor=vec4(c.rgb,a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
  pts.frustumCulled = false; scene.add(pts);
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MN * 18), 3).setUsage(THREE.DynamicDrawUsage));
  marks = new THREE.Mesh(m, new THREE.MeshBasicMaterial({ color: 0x0a0a0b, transparent: true, opacity: .42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide })); marks.frustumCulled = false; scene.add(marks);
}
function puff(p, v, c, a, z, l) { const q = pa[pi = (pi + 1) % PN]; q.p.copy(p); q.v.copy(v); q.c = c; q.a = a; q.z = z; q.l = l; q.t = 0; }
function sparks(c, e) { if (c !== me || Math.random() > .5) return; T.world(c.s, c.d + e, .45, w1); const h = sample(T.H, c.s); for (let i = 0; i < 3; i++) puff(w1, w2.set(Math.sin(h) * c.v * .7 + (Math.random() - .5) * 7, Math.random() * 4, Math.cos(h) * c.v * .7 + (Math.random() - .5) * 7), [6, 3, .8], 1, .10, .35); }
function effects(dt) {
  if (state === 'race') for (const c of cars) {
    if (Math.abs(c.s - me.s) > 70 || c.v < 8) continue;
    const dust = c.off, a = dust ? .8 : c.slip; if (a > .3 && Math.random() < dt * 70) { T.world(c.s - 1.4, c.d + (Math.random() < .5 ? -.8 : .8), .25, w1); const h = sample(T.H, c.s); puff(w1, w2.set(Math.sin(h) * c.v * .35, .8, Math.cos(h) * c.v * .35), dust ? [.42, .35, .24] : [.72, .73, .75], a * .4, dust ? 1.5 : 1.2, .9); }
  }
  const mp = marks.geometry.attributes.position, on = state === 'race' && me.slip > .2 && !me.off;
  [-.8, .8].forEach((o, i) => {
    if (!on) { last[i] = null; return; } const cs = Math.cos(me.psi), sn = Math.sin(me.psi), s = me.s - 1.28 * cs - o * sn, d = me.d - 1.28 * sn + o * cs;
    const a = T.world(s, d - .12, .035, V()), b = T.world(s, d + .12, .035, V()), l = last[i]; if (!l) { last[i] = [a, b]; return; } if (l[0].distanceToSquared(a) < .5) return;
    if (l[0].distanceToSquared(a) < 60) { [l[0], l[1], a, a, l[1], b].forEach((p, n) => mp.setXYZ(mi * 6 + n, p.x, p.y, p.z)); mi = (mi + 1) % MN; mp.needsUpdate = true; } last[i] = [a, b];
  });
  const g = pts.geometry.attributes;
  pa.forEach((q, i) => { q.t += dt; const t = q.t / q.l; if (t < 1) { q.p.addScaledVector(q.v, dt); q.v.multiplyScalar(1 - dt * 1.5); } g.position.setXYZ(i, q.p.x, q.p.y, q.p.z); g.tone.setXYZW(i, ...q.c, t < 1 ? q.a * (1 - t) : 0); g.size.setX(i, q.z * (1 + t * 2.2)); });
  g.position.needsUpdate = g.tone.needsUpdate = g.size.needsUpdate = true;
}

/* ---------- picture ---------- */
function pose(c) {
  T.world(c.s, c.d, 0, c.pos); const h = sample(T.H, c.s), g = Math.atan(sample(T.G, c.s)), b = sample(T.BANK, c.s), r = c.m.root;
  c.pos.y += Math.abs(c.d) < 7 ? .03 * (1 - Math.abs(c.d) / 7) : -.02; if (c.off && c.v > 5 && !calm) c.pos.y += Math.random() * .022;
  r.position.copy(c.pos); r.rotation.order = 'YXZ'; r.rotation.set(-g * Math.cos(c.psi), h - c.psi, b);
  c.m.body.rotation.set(clamp(-c.ax * .0024, -.03, .05), 0, clamp(c.lat * .0028, -.05, .05)); c.m.body.position.y = -Math.abs(c.ax) * .0006;
  c.m.roll(c.spin, -c.steer * lerp(.5, .12, clamp(c.v / 45, 0, 1))); c.m.brake(c.braking); c.yaw = h - c.psi;
}
const eye = V(), look = V(), focus = V(); let camYaw = null, fov = 62;
function shoot(dt) {
  const tall = innerHeight > innerWidth;
  if (state === 'menu') {
    orbit += calm ? 0 : dt * .16; const a = camYaw = me.yaw + 2.55 + Math.sin(orbit) * .55, r = tall ? 7.4 : 6.2;
    eye.set(me.pos.x + Math.sin(a + Math.PI) * -r, me.pos.y + 1.45, me.pos.z + Math.cos(a + Math.PI) * -r); look.copy(me.pos); look.y += .62; fov = tall ? 50 : 40; camYaw = null;
  } else if (state === 'done' && me.done) {
    orbit += calm ? 0 : dt * .25; const a = me.yaw + Math.PI + orbit, q = Math.min(1, dt * 1.8); w1.set(me.pos.x + Math.sin(a) * 8, me.pos.y + 2, me.pos.z + Math.cos(a) * 8);
    eye.lerp(w1, Math.min(1, dt * 1.2 + (me.v > 5 ? .1 : 0))); look.lerp(w2.copy(me.pos).setY(me.pos.y + .7), Math.min(1, q * 6)); fov += (52 - fov) * q;
  } else {
    const slide = clamp(me.vl / Math.max(12, Math.abs(me.v)), -.4, .4), want = me.yaw - slide * .8; if (camYaw === null) camYaw = want;
    camYaw += Math.atan2(Math.sin(want - camYaw), Math.cos(want - camYaw)) * Math.min(1, 7.5 * dt); const v = clamp(Math.abs(me.v) / TOP, 0, 1), sx = Math.sin(camYaw), cz = Math.cos(camYaw);
    const [back, up, ahead, ly] = view === 1 ? [-.35, 1.12, 20, .9] : view === 2 ? [8.6, 3.3, 12, 1.1] : [5.5 + v * .7 - clamp(me.ax, -12, 10) * .02, 1.95, 10, 1.05];
    eye.set(me.pos.x - sx * back, me.pos.y + up, me.pos.z - cz * back); T.world(me.s + ahead * .8, me.d, 0, w1);
    look.set(me.pos.x + sx * ahead, lerp(me.pos.y, w1.y, .85) + ly, me.pos.z + cz * ahead);
    if (!calm) { const j = (v ** 3 * .012 + shake * .16 + (me.off && me.v > 8 ? .03 : 0)); eye.x += (Math.random() - .5) * j; eye.y += (Math.random() - .5) * j; }
    fov += ((tall ? 72 : 58) + v * v * (tall ? 10 : 19) - fov) * Math.min(1, 4 * dt);
  }
  me.m.body.visible = !(state === 'race' && view === 1); shake *= Math.exp(-dt * 6);
  camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look); if (state === 'race' && !calm) camera.rotateZ(-me.steer * .018 * clamp(me.v / 30, 0, 1));
  if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  focus.copy(me.pos); if (state !== 'menu') { focus.x += Math.sin(me.yaw) * (high ? 38 : 24); focus.z += Math.cos(me.yaw) * (high ? 38 : 24); }
  world3d.follow(focus, eye, clock); pts.material.uniforms.h.value = renderer.domElement.height * .9;
}

/* ---------- race flow ---------- */
let input = { steer: 0, gas: 0, brake: 0, hand: false };
function frame(dt) {
  clock += dt; input = C.read(dt);
  if (state === 'grid') {
    const c0 = Math.floor(count); count += dt; const c1 = Math.floor(count); me.steer += (input.steer - me.steer) * .2; me.gas = input.gas;
    if (c1 !== c0 && c1 >= 1 && c1 <= 3) { lights(c1); A.beep(440); say(String(4 - c1)); }
    if (count >= 4) { state = 'race'; lights(0, true); A.beep(880, .5); say('Go'); setTimeout(() => state === 'race' && say(''), 900); }
  }
  if (state === 'race' || state === 'done') { const n = Math.max(1, Math.ceil(dt / .0085)); for (let i = 0; i < n; i++) { race += dt / n; simulate(dt / n); } order.sort((a, b) => a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.s - a.s); }
  if (window.game.fast) return;
  for (const c of cars) { pose(c); gears(c, dt); }
  if (state !== 'pause') effects(dt); shoot(dt); hud(dt); sound();
  renderer.render(scene, camera);
}
const RATIO = [0, 14, 24, 35, 46, 58, 70, 86];
function gears(c, dt) {
  const v = Math.abs(c.v); if (c.gear < 7 && v > RATIO[c.gear] * .97) c.gear++; else if (c.gear > 1 && v < RATIO[c.gear - 1] * .80) c.gear--;
  const idle = state === 'grid' ? .12 + c.gas * .6 : .12, r = Math.max(idle, v / RATIO[c.gear]); c.rpm += (r - c.rpm) * Math.min(1, 14 * dt);
}
function sound() {
  let n = 1e9, o = me; for (const c of cars) if (c !== me) { const q = Math.hypot(c.s - me.s, c.d - me.d); if (q < n) { n = q; o = c; } }
  A.engine(me.rpm, me.gas, Math.abs(me.v), me.off ? 0 : me.slip, clamp(1 - n / 45, 0, 1), o.rpm, state === 'grid' || state === 'race' || state === 'done');
}
function lights(n, go) { world3d.lamps.forEach((l, i) => go ? l.material.color.setRGB(.2, 6, .9) : l.material.color.setRGB(i < n ? 7 : .13, i < n ? .2 : .01, i < n ? .1 : .01)); }
let sayT; const say = t => { const e = $('say'); clearTimeout(sayT); e.textContent = t; e.classList.remove('pop'); void e.offsetWidth; if (t) e.classList.add('pop'); };
const note = t => { const e = $('note'); e.textContent = t; e.hidden = false; clearTimeout(note.t); note.t = setTimeout(() => { e.hidden = true; }, 4200); };

async function start() {
  A.startAudio(); $('go').disabled = true;
  if (C.isTouch) {
    let ok = false; if (opt.mode === 'tilt') { $('go').textContent = 'Checking tilt…'; ok = await C.enableTilt(); }
    // Nice to have, so never waited for: some browsers leave these requests unanswered.
    (async () => { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); })().catch(() => { });
    C.cfg.mode = ok ? 'tilt' : 'buttons'; if (opt.mode === 'tilt' && !ok) note('No tilt signal here, so you have steering buttons. To use tilt, allow motion access for this site.');
    else if (ok) { C.tilt.zero = 0; note('Turn your phone like a steering wheel.'); }
  } else note('Arrow keys or WASD to drive. Space: handbrake. C: camera. Esc: pause.');
  $('go').disabled = false; $('go').textContent = 'Start race'; begin();
}
function begin() {
  C.release(); document.body.classList.toggle('buttons', C.cfg.mode === 'buttons'); grid(); for (const c of cars) pose(c); lights(0); say(''); camYaw = null; $('result').hidden = true; fov = 62; state = 'grid'; show('race'); shift(); A.sleep(false);
}
function finish() {
  const p = me.done, t = me.time, key = 'best.' + opt.level, best = store.get(key, null), record = best === null || t < best; if (record) store.set(key, t);
  me.auto = true; me.dodge = 0; me.vl = 0; state = 'done'; orbit = 0; say(p === 1 ? 'You win' : ord(p)); C.release();
  setTimeout(() => { if (state !== 'done') return; say(''); $('rTitle').textContent = p === 1 ? 'You won the race' : `You finished ${ord(p)}`; $('rTime').textContent = fmt(t); $('rBest').textContent = record ? (best === null ? 'First time on the board' : `New best, ${(best - t).toFixed(2)} s faster`) : `Best ${fmt(best)}`; table(); $('result').hidden = false; show('result'); shift(); $('again').focus({ preventScroll: true }); }, 2600);
}
function table() {
  const first = order[0].time; $('rRows').replaceChildren(...order.map((c, i) => { const r = document.createElement('li'); if (c === me) r.className = 'me'; const f = (t, k) => { const e = document.createElement('span'); e.className = k; e.textContent = t; if (k === 'n') e.style.setProperty('--c', c === me ? PAINTS[opt.paint][1] : c.color); r.append(e); }; f(i + 1, 'p'); f(c.name, 'n'); f(c.done ? (i ? '+' + (c.time - first).toFixed(2) : fmt(c.time)) : 'racing', 't'); return r; }));
}
function pause(on) {
  if (on && (state === 'race' || state === 'grid')) { pause.from = state; state = 'pause'; show('pause'); document.querySelectorAll('#pause [data-set="mode"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === C.cfg.mode)); A.sleep(true); C.release(); $('resume').focus({ preventScroll: true }); }
  else if (!on && state === 'pause') { state = pause.from; show('race'); A.sleep(false); }
}
function home() { state = 'menu'; grid(); lights(0); say(''); $('result').hidden = true; show('menu'); shift(); showBest(); }

/* ---------- instruments ---------- */
let hudT = 0; const mapPts = [];
function hud(dt) {
  if (state === 'menu' || state === 'load') return;
  $('rev').style.transform = `scaleX(${clamp(me.rpm, 0, 1).toFixed(3)})`; $('rev').classList.toggle('hot', me.rpm > .9); $('wheel').style.transform = `translateX(${(me.steer * 50).toFixed(1)}%)`;
  if ((hudT += dt) < .08) return; hudT = 0;
  $('kmh').textContent = Math.round(Math.abs(me.v) * 3.6); $('gear').textContent = me.v < -.5 ? 'R' : me.gear; $('pos').textContent = order.indexOf(me) + 1;
  $('time').textContent = fmt(me.done ? me.time : state === 'grid' ? 0 : race);
  const left = Math.max(0, T.FINISH - me.s); $('left').textContent = left > 1000 ? (left / 1000).toFixed(1) + ' km to go' : Math.ceil(left / 10) * 10 + ' m to go';
  const i = order.indexOf(me), o = order[i ? i - 1 : 1], g = Math.abs(o.s - me.s) / Math.max(15, i ? me.v : o.v); $('gap').textContent = state === 'race' ? `${o.name} ${i ? '+' : '−'}${Math.min(99, g).toFixed(1)}` : '';
  $('wrong').hidden = !(state === 'race' && Math.abs(me.psi) > 1.9);
  if (state === 'done' && !$('result').hidden) table(); map();
}
function map() {
  const c = $('map'), r = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight; if (!w) return; if (c.width !== Math.round(w * r)) { c.width = w * r; c.height = h * r; mapPts.length = 0; }
  if (!mapPts.length) { let a = 1e9, b = -1e9, l = 1e9, m = -1e9; for (let i = 0; i * 4 <= T.FINISH; i++) { a = Math.min(a, T.Z[i]); b = Math.max(b, T.Z[i]); l = Math.min(l, T.X[i]); m = Math.max(m, T.X[i]); } const kz = (w - 16) / (b - a), kx = (h - 16) / (m - l); for (let i = 0; i < T.N; i++) mapPts.push([8 + (T.Z[i] - a) * kz, 8 + (T.X[i] - l) * kx]); }
  const g = c.getContext('2d'), F = Math.round(T.FINISH / 4), S = Math.round(T.START / 4); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); g.lineJoin = g.lineCap = 'round';
  const path = (a, b, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); for (let i = a; i < b; i += 5) g.lineTo(...mapPts[i]); g.lineTo(...mapPts[b]); g.stroke(); }, at = s => mapPts[clamp(Math.round(s / 4), 0, F)];
  path(S, F, 'rgba(10,12,14,.55)', 5); path(S, F, 'rgba(255,255,255,.55)', 2.5); path(S, clamp(Math.round(me.s / 4), S + 1, F), '#fff', 2.5);
  for (const o of [...cars].filter(o => o !== me).concat(me)) { const [x, y] = at(o.s); g.fillStyle = o === me ? '#e8321f' : '#f0c419'; g.strokeStyle = o === me ? '#fff' : '#15181b'; g.lineWidth = o === me ? 2 : 1; g.beginPath(); g.arc(x, y, o === me ? 5 : 3, 0, 7); g.fill(); g.stroke(); }
}

/* ---------- menu ---------- */
const showBest = () => { const b = store.get('best.' + opt.level, null); $('best').textContent = b === null ? '9 km, eight cars, one finish line' : `Your best on ${opt.level}: ${fmt(b)}`; };
function menu() {
  $('paints').replaceChildren(...PAINTS.map(([n, c], i) => { const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', c); b.setAttribute('aria-label', n + ' paint'); b.setAttribute('aria-pressed', i === opt.paint); b.onclick = () => { opt.paint = i; store.set('paint', i); me.m.setColor(PAINTS[i][1], PAINTS[i][2]); [...$('paints').children].forEach((x, j) => x.setAttribute('aria-pressed', j === i)); }; return b; }));
  const seg = (name, key, fn) => document.querySelectorAll(`[data-set="${name}"]`).forEach(b => { const paint = () => document.querySelectorAll(`[data-set="${name}"]`).forEach(x => x.setAttribute('aria-pressed', String(opt[key]) === x.dataset.v)); b.onclick = () => { opt[key] = b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : b.dataset.v; store.set(key, opt[key]); paint(); fn?.(); }; paint(); });
  seg('level', 'level', () => { showBest(); grid(); }); seg('assist', 'assist'); seg('muted', 'muted', () => A.mute(opt.muted));
  seg('mode', 'mode', async () => { if (state !== 'pause') return; const ok = opt.mode === 'tilt' && await C.enableTilt(); C.cfg.mode = ok ? 'tilt' : 'buttons'; document.body.classList.toggle('buttons', !ok); if (opt.mode === 'tilt' && !ok) note('Tilt isn’t available here, so you have steering buttons instead.'); });
  $('sense').value = C.cfg.sense = opt.sense; $('sense').oninput = e => { C.cfg.sense = opt.sense = +e.target.value; store.set('sense', opt.sense); };
  $('centre').onclick = () => { C.centre(); note('Straight ahead is now how you’re holding the phone.'); };
  $('go').onclick = start; $('resume').onclick = () => pause(false); $('restart').onclick = $('again').onclick = begin; $('quit').onclick = $('back').onclick = home; $('pauseBtn').onclick = () => pause(true); $('camBtn').onclick = () => { view = (view + 1) % 3; };
  addEventListener('keydown', e => { if (e.repeat) return; if (e.code === 'Escape' || e.code === 'KeyP') pause(state !== 'pause'); else if (state !== 'race') return; else if (e.code === 'KeyC') view = (view + 1) % 3; else if (e.code === 'KeyR') respawn(me); else if (e.code === 'KeyM') { opt.muted = !opt.muted; store.set('muted', opt.muted); A.mute(opt.muted); document.querySelectorAll('[data-set="muted"]').forEach(x => x.setAttribute('aria-pressed', String(opt.muted) === x.dataset.v)); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); }); showBest();
}
// For testing from the console.
window.game = { get me() { return me; }, get cars() { return cars; }, get state() { return state; }, get order() { return order.map(c => c.name); }, get race() { return race; }, get info() { return renderer.info.render; }, get ratio() { return ratio; }, begin, home, frame, T, C, view: n => { view = n; }, pilot: on => { me.auto = on; }, jump: s => { me.s = s; me.d = 0; me.psi = 0; camYaw = null; } };
init().catch(e => { console.error(e); $('loadText').textContent = 'The game couldn’t start: ' + e.message; });
