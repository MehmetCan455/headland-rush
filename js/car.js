// A sports car built from curves: the body is a skin stretched over cross-sections.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth, lerp } from './track.js';

const AXF = 1.32, AXR = -1.28, ARCH = 0.405, WR = 0.345;

function curve(keys) {                       // smooth curve through [position, value] keys
  const n = keys.length, m = keys.map((k, i) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return x => {
    let i = 0; while (i < n - 2 && x > keys[i + 1][0]) i++;
    const [x0, y0] = keys[i], [x1, y1] = keys[i + 1], h = x1 - x0, t = Math.min(1, Math.max(0, (x - x0) / h)), u = t * t, w = u * t;
    return (2 * w - 3 * u + 1) * y0 + (w - 2 * u + t) * h * m[i] + (3 * u - 2 * w) * y1 + (w - u) * h * m[i + 1];
  };
}
const width = curve([[-2.2, .90], [-1.6, .955], [-1.28, .975], [-.7, .945], [0, .915], [.7, .93], [1.32, .955], [1.8, .915], [2.2, .80]]);
const shoulder = curve([[-2.2, .86], [-1.75, .905], [-1.28, .925], [-.7, .87], [0, .80], [.7, .80], [1.32, .815], [1.8, .70], [2.2, .53]]);
const spine = curve([[-2.2, .87], [-1.5, .90], [-.5, .90], [.5, .84], [.95, .79], [1.5, .69], [2.2, .53]]);
const roofY = curve([[-1.9, .885], [-1.5, .975], [-1.0, 1.10], [-.55, 1.19], [-.15, 1.215], [.15, 1.19], [.55, 1.02], [1.0, .775]]);
const cabinW = curve([[-1.9, .50], [-1.3, .68], [-.7, .78], [0, .80], [.5, .75], [1.0, .60]]);

const catmull = (p, seg, t) => {
  const g = i => i < 0 ? [2 * p[0][0] - p[1][0], 2 * p[0][1] - p[1][1]] : i >= p.length ? [-p[2 * p.length - 2 - i][0], p[2 * p.length - 2 - i][1]] : p[i];
  const a = g(seg - 1), b = g(seg), c = g(seg + 1), d = g(seg + 2), f = q =>
    .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
  return [f(0), f(1)];
};
const bendZ = (x, z) => z - .26 * (x / .9) ** 2 * smooth(1.2, 2.25, z) + .12 * (x / .9) ** 2 * smooth(-1.7, -2.2, z);

function sill(z) {
  for (const c of [AXF, AXR]) { const q = z - c; if (Math.abs(q) < ARCH) return WR + Math.sqrt(ARCH * ARCH - q * q); }
  return lerp(.19, .27, smooth(-1.7, -2.2, z));
}
function bodyPoint(z, t) {                   // t: 0 = sill, 1 = centre of the bonnet
  const w = width(z), s = shoulder(z), c = spine(z), y = sill(z), seg = Math.min(4, Math.floor(t * 5));
  return catmull([[w * .95, y], [w, lerp(y, s, .38)], [w * .985, lerp(y, s, .74)], [w * .89, s - .012], [w * .52, lerp(s, c, .6) + .012], [0, c]], seg, t * 5 - seg);
}
function cabinPoint(z, t) {
  const b = cabinW(z), h = roofY(z), lo = .72, seg = Math.min(3, Math.floor(t * 4));
  return catmull([[b, lo], [b * .94, lerp(lo, h, .5)], [b * .76, h - .045], [b * .4, h - .006], [0, h]], seg, t * 4 - seg);
}

// Skin over rows of points; pick(row, col) chooses which list each cell joins.
function skin(rows, pick = () => 0, lists = 1) {
  const cols = rows[0].length, pos = [], idx = Array.from({ length: lists }, () => []);
  rows.forEach(r => r.forEach(p => pos.push(...p)));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = a + cols;
    idx[pick(i, j)].push(a, b, a + 1, b, b + 1, a + 1);
  }
  const whole = new THREE.BufferGeometry();
  whole.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  whole.setIndex(idx.flat()); whole.computeVertexNormals();
  return idx.map(ix => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', whole.attributes.position); g.setAttribute('normal', whole.attributes.normal);
    g.setIndex(ix); return g.toNonIndexed();
  });
}
const mirrorRow = half => [...half.map(([x, y, z]) => [-x, y, z]), ...half.slice(0, -1).reverse()];

function bodyShell() {
  const zs = new Set();
  for (let z = -2.2; z <= 2.201; z += .1) zs.add(+z.toFixed(3));
  for (const c of [AXF, AXR]) {
    for (let a = 0; a <= 180; a += 9) zs.add(+(c + Math.cos(a * Math.PI / 180) * (ARCH - .0005)).toFixed(4));
    zs.add(+(c - ARCH - .001).toFixed(4)); zs.add(+(c + ARCH + .001).toFixed(4));
  }
  const n = 25, ring = (z, f, dz) => mirrorRow(Array.from({ length: n + 1 }, (_, j) => {
    const [x, y] = bodyPoint(z, j / n), my = z > 0 ? .36 : .56;
    return [x * lerp(1, f, .55), my + (y - my) * f, bendZ(x, z) + dz];
  }));
  const rows = [];
  for (const [f, dz] of [[0, -.1], [.80, -.1], [.92, -.08], [.98, -.045]]) rows.push(ring(-2.2, f, dz));
  for (const z of [...zs].sort((a, b) => a - b)) rows.push(ring(z, 1, 0));
  for (const [f, dz] of [[.98, .04], [.92, .075], [.80, .10], [0, .10]]) rows.push(ring(2.2, f, dz));
  return skin(rows)[0];
}
function cabinShell() {
  const zs = []; for (let z = -1.9; z <= 1.001; z += .05) zs.push(+z.toFixed(3));
  const n = 20, rows = zs.map(z => mirrorRow(Array.from({ length: n + 1 }, (_, j) => [...cabinPoint(z, j / n), z])));
  return skin(rows, (i, j) => {
    const z = zs[i] + .025, t = Math.min(j + .5, 2 * n - j - .5) / n;
    if (z < -1.28) return 1;                                  // engine cover
    if (t > .5 && z < .1 && z > -.72) return 1;               // roof panel
    if (t > .42 && t < .53) return 1;                         // pillars along the roof edge
    if (t < .5 && z < -.62) return 1;                         // rear quarter
    return 0;
  }, 2);
}
// A panel that hugs the body, for lights, vents and numbers.
function patch(z0, z1, t0, t1, side, lift = .006, point = bodyPoint) {
  const nz = 10, nt = 8, pos = [], uv = [], idx = [];
  for (let i = 0; i <= nz; i++) for (let j = 0; j <= nt; j++) {
    const z = lerp(z0, z1, i / nz), t = lerp(t0, t1, j / nt), [x, y] = point(z, t), [x2, y2] = point(z, t + .01), l = Math.hypot(x2 - x, y2 - y) || 1;
    pos.push(side * (x + (y2 - y) / l * lift), y - (x2 - x) / l * lift, point === bodyPoint ? bendZ(x, z) : z);
    uv.push(side > 0 ? 1 - i / nz : i / nz, j / nt);
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + nt + 1;
    side > 0 ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
}
// A bar across the nose (dir 1) or tail (dir -1), following the bumper's curve.
function bar(dir, y, h, x0, x1, out) {
  const n = 14, pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n), z = bendZ(x, dir * 2.2) + dir * (.1 + out);
    pos.push(x, y - h / 2, z, x, y + h / 2, z);
    if (i < n) { const a = i * 2; dir > 0 ? idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
}
const plain = g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
const merge = list => mergeGeometries(list.map(plain));
const box = (w, h, l, x, y, z, rx = 0, rz = 0) => new THREE.BoxGeometry(w, h, l).rotateX(rx).rotateZ(rz).translate(x, y, z);

function wheelGeometry() {
  const parts = [], paint = (g, r, gr = r, b = r) => {
    g = plain(g); const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gr; c[i + 2] = b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g);
  };
  const tyre = [[.235, -.135], [.30, -.145], [.33, -.135], [WR, -.11], [WR, .11], [.33, .135], [.30, .145], [.235, .135]].map(p => new THREE.Vector2(...p));
  paint(new THREE.LatheGeometry(tyre, 30).rotateZ(-Math.PI / 2), .018);
  const rim = [[.215, .10], [.238, .138], [.246, .138], [.24, -.13], [.225, -.13], [.215, .10]].map(p => new THREE.Vector2(...p));
  paint(new THREE.LatheGeometry(rim, 30).rotateZ(-Math.PI / 2), .5);
  for (let i = 0; i < 10; i++) {
    const a = (Math.floor(i / 2) + (i % 2 ? .16 : -.16)) * Math.PI * 2 / 5;
    paint(new THREE.BoxGeometry(.03, .2, .03).rotateX(0).translate(.105, .13, 0).rotateX(a), .55);
  }
  paint(new THREE.CylinderGeometry(.052, .06, .05, 14).rotateZ(Math.PI / 2).translate(.105, 0, 0), .3);
  paint(new THREE.CylinderGeometry(.17, .17, .025, 26).rotateZ(Math.PI / 2).translate(.03, 0, 0), .22);
  paint(new THREE.CylinderGeometry(.226, .226, .01, 20).rotateZ(Math.PI / 2).translate(-.05, 0, 0), .012);
  return mergeGeometries(parts);
}

let shared;
function parts() {
  if (shared) return shared;
  const [glass, roof] = cabinShell();
  const arches = [];
  for (const c of [AXF, AXR]) for (const s of [-1, 1])
    arches.push(new THREE.CylinderGeometry(ARCH, ARCH, .36, 24, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(s * .76, WR, c));
  const black = [
    box(1.26, .42, 4.1, 0, .40, 0), box(1.7, .3, 1.7, 0, .33, .02), box(1.76, .035, .5, 0, .15, 2.08), box(1.9, .07, 1.7, 0, .17, .02), ...arches,
    bar(1, .33, .17, -.36, .36, .004), bar(1, .31, .2, -.74, -.46, .006), bar(1, .31, .2, .46, .74, .006),
    bar(-1, .36, .2, -.80, .80, .006), bar(-1, .70, .13, -.80, .80, .003),
    ...[-.5, -.25, 0, .25, .5].map(x => box(.02, .16, .3, x, .25, -2.2)),
    patch(-.86, -.5, .16, .42, 1), patch(-.86, -.5, .16, .42, -1),
    ...[0, 1, 2, 3].map(i => box(.8 - i * .06, .012, .07, 0, roofY(-1.38 - i * .12) + .006, -1.38 - i * .12, -.35))
  ];
  const wing = [box(1.72, .03, .3, 0, 1.13, -2.02, .10), box(.025, .2, .36, .86, 1.09, -2.02), box(.025, .2, .36, -.86, 1.09, -2.02),
    box(.03, .28, .14, .5, .99, -1.98, .25), box(.03, .28, .14, -.5, .99, -1.98, .25)];
  const mirrors = [-1, 1].map(s => new THREE.SphereGeometry(1, 14, 10).scale(.12, .07, .09).translate(s * .97, .93, .5));
  const stalks = [-1, 1].map(s => box(.2, .025, .05, s * .85, .88, .5));
  const pipes = [-.16, .16].map(x => new THREE.CylinderGeometry(.055, .055, .14, 16).rotateX(Math.PI / 2).translate(x, .40, -2.31));
  shared = {
    paint: merge([bodyShell(), roof, ...mirrors]), glass: plain(glass), black: merge([...black, ...stalks]), wing: merge(wing),
    lampCase: merge([patch(1.66, 2.12, .46, .70, 1, .004), patch(1.66, 2.12, .46, .70, -1, .004)]),
    head: merge([patch(1.78, 2.1, .485, .52, 1, .012), patch(1.78, 2.1, .485, .52, -1, .012), patch(2.0, 2.07, .56, .66, 1, .012), patch(2.0, 2.07, .56, .66, -1, .012)]),
    tail: merge([bar(-1, .715, .035, -.78, .78, .012), bar(-1, .69, .075, -.78, -.52, .013), bar(-1, .69, .075, .52, .78, .013)]),
    chrome: merge(pipes), wheel: wheelGeometry(),
    decals: [patch(-.36, .3, .13, .47, 1, .007), patch(-.36, .3, .13, .47, -1, .007)],
    stripes: merge([-1, 1].flatMap(s => [patch(.98, 2.18, .86, .95, s, .004), patch(-.7, .1, .82, .93, s, .004, cabinPoint)])),
    mats: {
      glass: new THREE.MeshPhysicalMaterial({ color: 0x05080a, roughness: .04, metalness: 0, clearcoat: 1, envMapIntensity: 1.2 }),
      black: new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: .62, metalness: .2, side: THREE.DoubleSide }),
      lamp: new THREE.MeshPhysicalMaterial({ color: 0x0c0e10, roughness: .08, clearcoat: 1 }),
      head: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.2, 5.6) }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: .22, metalness: 1 }),
      wheel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .35 }),
      shade: new THREE.MeshBasicMaterial({ map: softBox(), transparent: true, depthWrite: false, color: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    }
  };
  return shared;
}
function softBox() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const a = smooth(0, .42, 1 - Math.abs(x / 31.5 - 1)) * smooth(0, .26, 1 - Math.abs(y / 63.5 - 1)), i = (y * 64 + x) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = a * 205;
  }
  g.putImageData(im, 0, 0); return new THREE.CanvasTexture(c);
}
function numberTexture(n, accent) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.roundRect(28, 8, 200, 144, 20); g.fill();
  g.fillStyle = '#111'; g.font = 'italic 800 132px "Saira Condensed","Arial Narrow",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(n, 124, 86); g.fillStyle = accent; g.fillRect(48, 140, 160, 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildCar({ color, stripe, number, wing }) {
  const P = parts(), M = P.mats, root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const add = (g, m, cast = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; body.add(o); return o; };
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: .38, metalness: .45, clearcoat: 1, clearcoatRoughness: .035 });
  const stripeMat = new THREE.MeshPhysicalMaterial({ color: stripe, roughness: .4, clearcoat: 1, clearcoatRoughness: .05 });
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, .03, .02) });
  add(P.paint, paint, true); add(P.glass, M.glass, true); add(P.black, M.black, true);
  add(P.lampCase, M.lamp); add(P.head, M.head); add(P.tail, tail); add(P.chrome, M.chrome); add(P.stripes, stripeMat);
  if (wing) add(P.wing, M.black, true);
  const num = new THREE.MeshStandardMaterial({ map: numberTexture(number, '#' + new THREE.Color(color).getHexString()), transparent: true, roughness: .5 });
  P.decals.forEach(g => add(g, num));
  const wheels = [[-.80, AXF], [.80, AXF], [-.80, AXR], [.80, AXR]].map(([x, z]) => {
    const pivot = new THREE.Group(), w = new THREE.Mesh(P.wheel, M.wheel);
    if (x < 0) pivot.scale.x = -1;
    pivot.position.set(x, WR, z); pivot.add(w); w.castShadow = true; root.add(pivot);
    return { pivot, w, front: z > 0 };
  });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.5).rotateX(-Math.PI / 2), M.shade);
  shade.position.y = .02; shade.renderOrder = 1; root.add(shade);
  return {
    root, body, paint, stripeMat, wheels,
    setColor(c, s) { paint.color.set(c); stripeMat.color.set(s); num.map.dispose(); num.map = numberTexture(number, c); },
    brake(on) { tail.color.setRGB(on ? 2.6 : .55, on ? .05 : .012, on ? .03 : .01); },
    roll(angle, steer) { for (const q of wheels) { q.w.rotation.x = angle; if (q.front) q.pivot.rotation.y = steer; } }
  };
}
