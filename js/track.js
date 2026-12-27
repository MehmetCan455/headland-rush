// The course, as pure data. Everything on it is addressed by
//   s = metres along the centre line, d = metres to the right of it.
// h = heading (radians, 0 = +z), k = curvature (positive = right-hand bend).

export const DS = 4;            // spacing of the centre-line samples
export const ROAD = 7;          // half width of the asphalt
export const START = 90;        // start line
export const SEA_SIDE = 1;      // the sea is on the right along the coast

// [length in metres, turn in degrees (right is positive)]
const LAYOUT = [
  [430, 0], [270, 48], [110, 0], [300, -88], [130, 0], [250, 74], [220, -30], [240, 0],
  [200, -62], [90, 0], [230, 86], [260, 0], [210, -44], [160, 28],          // pine hills
  [120, 0], [560, -22], [140, 0],                                            // bridge
  [260, 56], [120, 0], [320, -80], [200, 0], [240, 62], [180, -30], [330, 0],// coast
  [240, -70], [110, 0], [260, 84], [220, -36], [200, 0], [210, 58],
  [230, -80], [120, 0], [280, 60], [240, -34], [190, 40], [260, -52], [300, 14],
  [1500, 0]                                                                  // home straight and run-off
];
const RUNOFF = 850;

// [s, height above the sea]
const HILLS = [[0, 20], [420, 20], [900, 38], [1350, 28], [1900, 52], [2400, 38], [2900, 30], [3300, 30],
  [3900, 26], [4500, 17], [5000, 18], [5500, 34], [6000, 22], [6600, 36], [7200, 26], [7900, 18], [12000, 18]];

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;

const total = LAYOUT.reduce((n, l) => n + l[0], 0);
export const N = Math.floor(total / DS);
export const LEN = (N - 1) * DS;
export const FINISH = Math.round(total - RUNOFF);

export const X = new Float64Array(N), Y = new Float64Array(N), Z = new Float64Array(N),
  H = new Float64Array(N), K = new Float64Array(N), G = new Float64Array(N), BANK = new Float64Array(N);

{
  let i = 0, from = 0;
  for (const [len, deg] of LAYOUT) {
    const peak = deg * Math.PI / 180 / (len * 0.7);
    for (; i < N && i * DS < from + len; i++) {
      const t = (i * DS - from) / len;
      K[i] = peak * smooth(0, 0.3, t) * smooth(1, 0.7, t);
    }
    from += len;
  }
  const y = s => {
    let j = 0; while (j < HILLS.length - 2 && HILLS[j + 1][0] <= s) j++;
    const [a, ya] = HILLS[j], [b, yb] = HILLS[j + 1];
    return lerp(ya, yb, smooth(a, b, s));
  };
  for (i = 0; i < N; i++) {
    Y[i] = y(i * DS);
    BANK[i] = clamp(K[i] * 9, -0.05, 0.05);
    if (!i) continue;
    H[i] = H[i - 1] - (K[i] + K[i - 1]) / 2 * DS;
    const m = (H[i] + H[i - 1]) / 2;
    X[i] = X[i - 1] + Math.sin(m) * DS;
    Z[i] = Z[i - 1] + Math.cos(m) * DS;
    G[i - 1] = (Y[i] - Y[i - 1]) / DS;
  }
  G[N - 1] = G[N - 2];
}

export const sample = (arr, s) => {
  const f = clamp(s / DS, 0, N - 1.001), i = f | 0;
  return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
};

// World position of (s, d); up is added vertically.
export function world(s, d, up, out) {
  const h = sample(H, s);
  out.x = sample(X, s) - Math.cos(h) * d;
  out.z = sample(Z, s) + Math.sin(h) * d;
  out.y = sample(Y, s) - clamp(d, -12, 12) * sample(BANK, s) + up;
  return out;
}

// Stretches of the course. Each returns 0..1.
export const BRIDGE = [3110, 3690], GALLERY = [4680, 4960], COAST = [3690, 5650], TOWN = [7250, 99999];
export const onBridge = s => smooth(BRIDGE[0], BRIDGE[0] + 50, s) * smooth(BRIDGE[1], BRIDGE[1] - 50, s);
export const onCoast = s => smooth(COAST[0] - 60, COAST[0] + 160, s) * smooth(COAST[1] + 200, COAST[1] - 100, s);
// Distance of the crash barrier from the centre line.
export const wall = s => lerp(10.6, 8.7, Math.max(
  smooth(BRIDGE[0] - 60, BRIDGE[0], s) * smooth(BRIDGE[1] + 60, BRIDGE[1], s),
  smooth(GALLERY[0] - 60, GALLERY[0], s) * smooth(GALLERY[1] + 60, GALLERY[1], s)));

// Nearest point of the centre line to a world position.
export function nearest(x, z) {
  let best = 1e18, bi = 0;
  const d2 = i => (X[i] - x) ** 2 + (Z[i] - z) ** 2;
  for (let i = 0; i < N; i += 12) { const q = d2(i); if (q < best) { best = q; bi = i; } }
  const c = bi;
  for (let i = Math.max(0, c - 12); i <= Math.min(N - 1, c + 12); i++) { const q = d2(i); if (q < best) { best = q; bi = i; } }
  const h = H[bi];
  const side = -(x - X[bi]) * Math.cos(h) + (z - Z[bi]) * Math.sin(h);
  return { s: bi * DS, dist: Math.sqrt(best), side: side < 0 ? -1 : 1 };
}

// Racing line: relax a string between the kerbs, then work out how fast each metre can be taken.
export const LINE = new Float64Array(N), VMAX = new Float64Array(N);
{
  const st = 2, M = Math.floor(N / st), o = new Float64Array(M), lim = ROAD - 1.7;
  const px = j => X[j * st] - Math.cos(H[j * st]) * o[j], pz = j => Z[j * st] + Math.sin(H[j * st]) * o[j];
  for (let it = 0; it < 900; it++) for (let j = 1; j < M - 1; j++) {
    const mx = (px(j - 1) + px(j + 1)) / 2 - px(j), mz = (pz(j - 1) + pz(j + 1)) / 2 - pz(j), h = H[j * st];
    o[j] = clamp(o[j] + (-mx * Math.cos(h) + mz * Math.sin(h)), -lim, lim);
  }
  for (let i = 0; i < N; i++) { const f = Math.min(i / st, M - 1.001), j = f | 0; LINE[i] = lerp(o[j], o[j + 1], f - j); }
  const kl = new Float64Array(M);
  for (let j = 1; j < M - 1; j++) {
    const a = Math.atan2(px(j) - px(j - 1), pz(j) - pz(j - 1)), b = Math.atan2(px(j + 1) - px(j), pz(j + 1) - pz(j));
    kl[j] = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) / (DS * st);
  }
  const v = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    let m = 0, n = 0; for (let q = Math.max(0, j - 3); q <= Math.min(M - 1, j + 3); q++) { m += kl[q]; n++; }
    v[j] = Math.min(84, Math.sqrt(15.5 / Math.max(1e-4, m / n)));
  }
  for (let j = M - 2; j >= 0; j--) v[j] = Math.min(v[j], Math.sqrt(v[j + 1] ** 2 + 2 * 12 * DS * st));
  for (let i = 0; i < N; i++) { const f = Math.min(i / st, M - 1.001), j = f | 0; VMAX[i] = lerp(v[j], v[j + 1], f - j); }
}
