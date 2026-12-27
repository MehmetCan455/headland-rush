// Engine, wind, tyres and bumps, all synthesised.
let ac, master, eng, wind, skid, rival, noiseBuf, muted = false;
export function startAudio() {
  if (ac) { ac.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  try {
    ac = new C(); master = ac.createGain(); master.gain.value = muted ? 0 : .55;
    const comp = ac.createDynamicsCompressor(); master.connect(comp).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const motor = () => {
      const g = ac.createGain(), f = ac.createBiquadFilter(), sh = ac.createWaveShaper(), c = new Float32Array(257);
      for (let i = 0; i < 257; i++) c[i] = Math.tanh((i / 128 - 1) * 2.6); sh.curve = c; f.type = 'lowpass'; f.Q.value = 1.2; g.gain.value = 0;
      const o = [['sawtooth', 1, .5], ['sawtooth', 1.007, .35], ['square', .5, .42], ['triangle', 2, .22]].map(([type, r, v]) => { const n = ac.createOscillator(), a = ac.createGain(); n.type = type; a.gain.value = v; n.connect(a).connect(sh); n.start(); return [n, r]; });
      sh.connect(f).connect(g).connect(master); return { g, f, o };
    };
    const hiss = (type, freq, q) => { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noiseBuf; n.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; n.connect(f).connect(g).connect(master); n.start(); return { f, g }; };
    eng = motor(); rival = motor(); wind = hiss('bandpass', 500, .5); skid = hiss('bandpass', 1150, 5);
  } catch { ac = null; }
}
const set = (p, v, t = .05) => p.setTargetAtTime(v, ac.currentTime, t);
export function engine(rpm, load, speed, slip, near, nearRpm, live) {
  if (!ac) return;
  const f = 48 + rpm * 175;
  for (const [o, r] of eng.o) set(o.frequency, f * r, .02);
  set(eng.f.frequency, 380 + rpm * 1500 + load * 1900); set(eng.g.gain, live ? .10 + load * .10 + rpm * .05 : 0);
  for (const [o, r] of rival.o) set(o.frequency, (44 + nearRpm * 160) * r, .05);
  set(rival.f.frequency, 900); set(rival.g.gain, live ? near * .10 : 0, .1);
  set(wind.f.frequency, 300 + speed * 12); set(wind.g.gain, live ? (speed / 80) ** 2 * .16 : 0);
  set(skid.g.gain, live ? Math.min(.22, slip * .22) : 0, .03); set(skid.f.frequency, 950 + speed * 6);
}
export function thump(v) {
  if (!ac) return; const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
  n.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(90, t + .25);
  g.gain.setValueAtTime(Math.min(.9, v), t); g.gain.exponentialRampToValueAtTime(.001, t + .32); n.connect(f).connect(g).connect(master); n.start(t, Math.random()); n.stop(t + .35);
}
export function beep(freq, len = .16) {
  if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(.14, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(master); o.start(t); o.stop(t + len);
}
export function mute(m) { muted = m; if (ac) set(master.gain, m ? 0 : .55); }
export const sleep = on => { if (ac) on ? ac.suspend() : ac.resume(); };
