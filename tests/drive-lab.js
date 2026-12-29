globalThis.console ??= {}; console.log ||= print;
import {FEEL, rig, drive} from '../drive.js';
const CAR = {coupe: [73, 15], super: [81, 18.5], sedan: [68, 13], suv: [65, 12], van: [58, 10]}, D = 57.3, straight = () => 0, H = 1 / 60;
const go = (k, c, key, o, dt = H) => { const [top, pull] = CAR[k], v = Math.hypot(c.vx, c.vy), gas = o.gas ?? 1; return drive(c, FEEL[k], key, {gas, brake: 0, hand: 0, mu: 1, bend: straight, ...o, push: gas && !o.brake ? pull * Math.max(0, 1 - (v / top) ** 2.2) : -3 - v * .035}, dt); };
const f = (x, n = 1) => x.toFixed(n);
for (const k in CAR) for (const kmh of [100, 180, 250]) { if (kmh / 3.6 > CAR[k][0]) continue;
  // step steer half a second, then let go
  let c = rig({vy: kmh / 3.6}), rs = [], ay = 0, be = 0; for (let t = 0; t < .9; t += H) { go(k, c, 1, {}); rs.push(c.r); ay = Math.max(ay, c.side); be = Math.max(be, Math.abs(c.beta)); } const pk = Math.max(...rs), t90 = rs.findIndex(r => r > pk * .9) * H;
  // lane change: hold right until halfway, then left, then let go. how long until 3.6 m over and straight
  let best = null; for (let hold = .12; hold < .9; hold += .02) for (let back = .5; back < 1.5; back += .1) { c = rig({vy: kmh / 3.6}); let T = 0, over = 0, settled = 0; for (let t = 0; t < 3; t += H) { go(k, c, t < hold ? 1 : t < hold * (1 + back) ? -1 : 0, {}); over = Math.max(over, c.x); if (Math.abs(c.x - 3.6) > .45 || Math.abs(c.vx) > 1.2) settled = t; } if (Math.abs(c.x - 3.6) < .45 && (!best || settled < best[0])) best = [settled, hold, back, over]; }
  // tap: 0.1 s
  c = rig({vy: kmh / 3.6}); for (let t = 0; t < 2.5; t += H) go(k, c, t < .1 ? 1 : 0, {}); const tap = c.x;
  console.log(`${k.padEnd(6)}${kmh} yaw90 ${f(t90, 2)}s peak ${f(pk * D, 0)}deg/s ${f(ay / 9.81, 2)}g slip ${f(be * D, 0)}deg roll ${f(c.roll * D)} | lane ${best ? `${f(best[0], 2)}s hold ${f(best[1], 2)}+${f(best[1] * best[2], 2)} over ${f(best[3])}` : 'none'} | tap ${f(tap, 2)}m`); }
for (const k in CAR) { // handbrake turn, braking, braking while turning, power out of a corner, settle
  let out = k.padEnd(7); for (const [kmh, H1] of [[90, .7], [150, .7], [150, .35]]) { const c = rig({vy: kmh / 3.6}); let m = 0, back = 0; for (let t = 0; t < 4; t += H) { go(k, c, t < H1 ? 1 : 0, {hand: t > .1 && t < H1, gas: t > H1 ? 1 : 0}); m = Math.max(m, Math.abs(c.beta)); if (Math.abs(c.beta) > .1) back = t; } out += ` hand${kmh} slip ${f(m * D, 0)} calm at ${f(back)}s x${f(c.x)} v${f(Math.hypot(c.vx, c.vy) * 3.6, 0)};`; }
  { const c = rig({vy: 55}); let t = 0; while (c.vy > 1 && t < 12) { go(k, c, 0, {gas: 0, brake: 1}); t += H; } out += ` stop200 ${f(c.y, 0)}m ${f(t)}s`; }
  { const c = rig({vy: 55}), e = rig({vy: 55}); for (let t = 0; t < 1; t += H) { go(k, c, 1, {gas: 0, brake: 1}); go(k, e, 1, {gas: 0}); } out += ` turn1s: coast ${f(e.x)}m brake ${f(c.x)}m`; }
  { const c = rig({vy: 20}); let m = 0; for (let t = 0; t < 1.6; t += H) { go(k, c, 1, {}); m = Math.max(m, Math.abs(c.beta)); } out += ` power72 slip ${f(m * D, 0)}`; } console.log(out); }
{ const r = [25, 30, 45, 60].map(q => { const c = rig({vy: 60}); for (let i = 0; i < 2 * q; i++) go('coupe', c, i / q < .4 ? 1 : i / q < .8 ? -1 : 0, {}, 1 / q); return f(c.x, 2); }); console.log('same moves at 25/30/45/60 fps end at', r.join(' ')); }
{ const bend = s => -60 / 96100 * Math.sin(s / 310) - 26 / 19321 * Math.sin(s / 139 + 1); for (const k in CAR) { const c = rig({vy: 60}); let m = 0; for (let t = 0; t < 20; t += H) { go(k, c, 0, {bend}); m = Math.max(m, Math.abs(c.x)); } console.log(k, 'hands off 20 s on the real road, wanders', f(m), 'm'); } }
