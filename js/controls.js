// Keyboard, pedals, steering buttons and phone tilt, reduced to { steer, gas, brake, hand }.
import { clamp } from './track.js';
const $ = id => document.getElementById(id);
export const isTouch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && innerWidth < 1100);
export const cfg = { mode: 'tilt', sense: 5, assist: true };
export const tilt = { live: false, raw: 0, zero: 0 };

const keys = new Set(), held = { gas: 0, brake: 0, left: 0, right: 0 };
const NAMES = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand' };
addEventListener('keydown', e => { const n = NAMES[e.code]; if (!n || /INPUT|SELECT/.test(e.target.tagName) || document.body.dataset.view !== 'race') return; keys.add(n); e.preventDefault(); });
addEventListener('keyup', e => keys.delete(NAMES[e.code]));
export const release = () => { keys.clear(); for (const k in held) held[k] = 0; document.querySelectorAll('.pad').forEach(p => p.classList.remove('down')); };
addEventListener('blur', release);

export function bindPads() {
  document.querySelectorAll('.pad').forEach(p => {
    const ids = new Set(), k = p.dataset.k, sync = () => { held[k] = ids.size ? 1 : 0; p.classList.toggle('down', ids.size > 0); };
    p.addEventListener('pointerdown', e => { e.preventDefault(); ids.add(e.pointerId); try { p.setPointerCapture(e.pointerId); } catch { } sync(); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) p.addEventListener(n, e => { ids.delete(e.pointerId); sync(); });
    p.addEventListener('contextmenu', e => e.preventDefault());
  });
  addEventListener('blur', release);
}

// How far the screen is turned like a steering wheel, in degrees, whichever way up the phone is held.
export function wheelAngle(beta, gamma, screenAngle) {
  const r = Math.PI / 180, b = beta * r, g = gamma * r, a = screenAngle * r;
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);          // "up" in the phone's own axes
  return -Math.asin(clamp(ux * Math.cos(a) - uy * Math.sin(a), -1, 1)) / r;
}
const angle = () => screen.orientation?.angle ?? window.orientation ?? 0;
function onTilt(e) {
  if (e.beta == null || e.gamma == null) return;
  const a = wheelAngle(e.beta, e.gamma, angle());
  tilt.raw = tilt.live ? tilt.raw + (a - tilt.raw) * .45 : a; tilt.live = true;
}

let perms = null, motion = '';
export async function prepare() {                                  // only where a host page gates the sensors
  try { perms = await window.claude?.use?.('permissions'); motion = perms ? await perms.state('motion') : ''; } catch { perms = null; }
}
// Must be called from a tap. Resolves true once the sensor is delivering.
export async function enableTilt() {
  if (tilt.live) return true;
  const D = window.DeviceOrientationEvent; if (!D) return false;
  try {
    if (perms && motion !== 'granted' && motion !== 'unavailable') await perms.request(['motion']);
    if (D.requestPermission) await D.requestPermission();
  } catch { }                                                      // whatever the answer, trust only real readings
  removeEventListener('deviceorientation', onTilt); addEventListener('deviceorientation', onTilt);
  for (let i = 0; i < 12 && !tilt.live; i++) await new Promise(r => setTimeout(r, 100));
  return tilt.live;
}
export const centre = () => { tilt.zero = clamp(tilt.raw, -25, 25); };

let kb = 0;
export function read(dt) {
  const want = (keys.has('right') || held.right ? 1 : 0) - (keys.has('left') || held.left ? 1 : 0);
  const rate = want === 0 ? 7 : Math.sign(want) !== Math.sign(kb) ? 8 : 3.4;
  kb += clamp(want - kb, -rate * dt, rate * dt);
  let steer = kb;
  if (isTouch && cfg.mode === 'tilt' && tilt.live && !want) {
    const full = 44 - cfg.sense * 3.4, a = tilt.raw - tilt.zero, m = clamp((Math.abs(a) - 1.2) / full, 0, 1);
    steer = Math.sign(a) * Math.pow(m, 1.25);
  }
  return { steer, gas: keys.has('gas') || held.gas ? 1 : 0, brake: keys.has('brake') || held.brake ? 1 : 0, hand: keys.has('hand') };
}
