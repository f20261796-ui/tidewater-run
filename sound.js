// The car: engine, passes and crashes, all synthesised. Weather and tunnel sound live in ambience.js, songs in music.js.
import {makeAmbience} from './ambience.js';
let ac, out, ear, eng, amb, muted = false, level = .6;
export function startSound() {
  if (ac) return void ac.resume();
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  ac = new C(); out = ac.createGain(); out.gain.value = muted ? 0 : .5;
  const lim = ac.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 10; lim.ratio.value = 8; lim.attack.value = .006; lim.release.value = .25; lim.connect(ac.destination);
  ear = ac.createBiquadFilter(); ear.type = 'lowpass'; ear.frequency.value = 9000; ear.Q.value = .3; out.connect(ear).connect(lim); // ears close for a moment as the air pressure changes
  amb = makeAmbience(ac, lim, out); amb.setLevel(level);
  const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const lp = ac.createBiquadFilter(), g = ac.createGain(); lp.type = 'lowpass'; lp.Q.value = 2; g.gain.value = 0; lp.connect(g).connect(out);
  const osc = [['sawtooth', 1, .5], ['sawtooth', 1.007, .4], ['square', .5, .35], ['triangle', 2, .3]].map(([t, m, v]) => { const o = ac.createOscillator(), q = ac.createGain(); o.type = t; q.gain.value = v; o.connect(q).connect(lp); o.start(); return {o, m}; });
  eng = {osc, lp, g, nb};
}
export function engineSound(v, throttle, boost, on, music = false, hush = 0, cave = 0) {
  if (!eng) return; const t = ac.currentTime, top = [0, 14, 26, 39, 53, 68, 200]; let k = 1; while (v > top[k]) k++;
  const r = Math.min((v - top[k - 1] * .72) / ((k > 5 ? 95 : top[k]) - top[k - 1] * .72), 1.1), f = 48 + r * 92;
  for (const {o, m} of eng.osc) o.frequency.setTargetAtTime(f * m, t, .05);
  eng.lp.frequency.setTargetAtTime((260 + r * 700 + throttle * 700 + boost * 900) * (1 - .30 * hush) * (1 + .45 * cave), t, .08); // snow swallows the high notes
  eng.g.gain.setTargetAtTime(on ? (.09 + throttle * .07 + boost * .04) * (music ? .4 : 1) * (1 - .12 * hush) * (1 + .35 * cave) : 0, t, .1); // sits under the music
}
function burst(f0, f1, len, vol, type = 'bandpass') {
  if (!eng) return; const t = ac.currentTime, s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = eng.nb; b.type = type; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(b).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + len);
}
export const whoosh = () => burst(1600, 300, .45, .7);
// A crash is many events, not one bang: the body thump, sheet metal folding, then glass and plastic coming down. k: how hard, 0 to 1
export function crashSound(k, pan = 0, glass = true) {
  if (!eng) return; const t = ac.currentTime, P = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); if (P.pan) P.pan.value = pan; P.connect(out);
  const hit = (when, type, f0, f1, q, len, vol) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = eng.nb; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t + when); b.frequency.exponentialRampToValueAtTime(f1, t + when + len); g.gain.setValueAtTime(0, t + when); g.gain.linearRampToValueAtTime(vol, t + when + .004); g.gain.exponentialRampToValueAtTime(.0008, t + when + len); s.connect(b).connect(g).connect(P); s.start(t + when, Math.random()); s.stop(t + when + len + .02); };
  const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(118, t); o.frequency.exponentialRampToValueAtTime(48, t + .16); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.75 * k + .10, t + .006); g.gain.exponentialRampToValueAtTime(.001, t + .22 + k * .15); o.connect(g).connect(P); o.start(t); o.stop(t + .45);
  hit(0, 'lowpass', 2200 + 1800 * k, 170, .6, .16 + .22 * k, .5 + 1.5 * k); // panels
  for (let i = 0, n = 3 + k * 9 | 0; i < n; i++) hit(.012 + Math.random() * (.09 + .16 * k), 'bandpass', 380 + Math.random() * 1500, 240 + Math.random() * 500, 3 + Math.random() * 6, .05 + Math.random() * .11, (.35 + Math.random() * .8) * (.25 + k)); // folding metal
  if (glass) for (let i = 0, n = 4 + k * 16 | 0; i < n; i++) hit(.07 + Math.pow(Math.random(), 1.6) * (.35 + .75 * k), 'bandpass', 2300 + Math.random() * 2600, 2000 + Math.random() * 1500, 11, .025 + Math.random() * .06, (.10 + Math.random() * .22) * (.3 + k * .7)); // pieces landing
}
// Metal dragging on concrete or another car, and tyres sliding. Both are loops that are silent unless something is really rubbing
export function scrapeSound(rub = 0, tyre = 0) {
  if (!eng) return; if (!eng.rub) { if (!rub && !tyre) return; const mk = (type, f, q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = eng.nb; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return {b, g}; }; eng.rub = mk('bandpass', 620, 1.4); eng.skid = mk('bandpass', 760, 9); }
  const t = ac.currentTime; eng.rub.g.gain.setTargetAtTime(rub * .55 * (.6 + Math.random() * .8), t, .02); eng.rub.b.frequency.setTargetAtTime(420 + Math.random() * 520, t, .03); eng.skid.g.gain.setTargetAtTime(tyre * .8, t, .05); eng.skid.b.frequency.setTargetAtTime(700 + 160 * Math.sin(t * 31) + Math.random() * 60, t, .03);
}
export function chime() { if (!eng) return; [660, 880, 1320].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .09; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + .5); o.connect(g).connect(out); o.start(t); o.stop(t + .5); }); }
let was = false;
export function ambience(o) { if (!amb) return; const t = ac.currentTime; amb.update(o); if (o.inside !== was) { was = o.inside; if (o.v > 4 && o.playing) { ear.frequency.cancelScheduledValues(t); ear.frequency.setTargetAtTime(o.inside ? 620 : 1300, t, .05); ear.frequency.setTargetAtTime(9000, t + .22, o.inside ? .55 : .35); } } }
export const thunder = () => amb?.thunder(), ambienceLevel = v => { level = v; amb?.setLevel(v); }, debugAmbience = () => ({amb, ac, out});
export function sleepSound(on) { if (ac) on ? ac.suspend() : ac.resume(); }
export function toggleMute() { muted = !muted; if (out) out.gain.value = muted ? 0 : .5; return muted; }
