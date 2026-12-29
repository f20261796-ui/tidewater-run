// Calm weather and tunnel sound, all made in code. Rain is thousands of single soft drops, never noise: nothing here hisses.
const RATE = 24000, SEC = 24, R = Math.random, TAU = Math.PI * 2;
const pause = () => new Promise(r => setTimeout(r, 0));

// ---------- One drop: a tiny splash of filtered noise, no ringing tone. Real drops are heard as texture, so most are faint and far more numerous
function drop(f, len, q, soft) {
  const n = RATE * len * 6 | 0, d = new Float32Array(n), w = TAU * f / RATE, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0, up = RATE * soft, k = Math.exp(-1 / (RATE * len)); let x1 = 0, x2 = 0, y1 = 0, y2 = 0, e = 1, p = 0;
  for (let i = 0; i < n; i++) { const x = (R() * 2 - 1) * e * Math.min(1, i / up); e *= k; const y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y * Math.min(1, (n - i) / 60); p += y * y; }
  const g = .1 / Math.sqrt(p / n + 1e-9) * Math.sqrt(.02 / (n / RATE)); for (let i = 0; i < n; i++) d[i] *= g; return d;
}
// Smooth random curve that joins up at the ends of the loop
const drift = (parts, depth) => { const p = Array.from({length: parts}, (_, i) => [(1 + i) / SEC, R() * TAU, R() / (1 + i * .6)]); const s = p.reduce((a, x) => a + x[2], 0); return t => 1 + depth * p.reduce((a, [f, ph, g]) => a + Math.sin(TAU * f * t + ph) * g, 0) / s; };
async function loop(ac, scatter, bed) {
  const n = RATE * SEC, L = new Float32Array(n), Q = new Float32Array(n);
  for (const {grains, rate, gain, spread, power, swell} of scatter) { const total = rate * SEC; let made = 0, t0 = performance.now();
    while (made < total) { const at = R() * n | 0; if (swell && R() > swell(at / RATE) * .75) continue; made++; const g = grains[R() * grains.length | 0], v = gain * Math.pow(R(), power), p = (R() * 2 - 1) * spread, l = v * Math.sqrt(.5 - p * .5), r = v * Math.sqrt(.5 + p * .5), late = (p * 14) | 0;
      for (let i = 0, a = at, b = (at + n + late) % n; i < g.length; i++) { L[a] += g[i] * l; Q[b] += g[i] * r; if (++a >= n) a = 0; if (++b >= n) b = 0; }
      if (performance.now() - t0 > 9) { await pause(); t0 = performance.now(); } } }
  if (bed) for (const D of [L, Q]) { // a dark, slow murmur underneath, crossfaded into itself so the loop has no seam
    const x = RATE * 2, w = new Float32Array(n + x), c = 1 - Math.exp(-TAU * bed.f / RATE), h = Math.exp(-TAU * bed.low / RATE); let a = 0, b = 0, e = 0, y = 0, z = 0; for (let i = 0; i < n + x; i++) { a += ((R() * 2 - 1) - a) * c; b += (a - b) * c; e += (b - e) * c; y = h * (y + e - z); z = e; w[i] = y; }
    let s = 0; for (let i = 0; i < n; i += 7) s += w[i] * w[i]; const g = bed.gain / Math.sqrt(s / (n / 7)), m = drift(3, .22); for (let i = 0; i < n; i++) { const k = i < x ? i / x : 1; D[i] += (w[i] * Math.sqrt(k) + (i < x ? w[n + i] * Math.sqrt(1 - k) : 0)) * g * m(i / RATE); } await pause(); }
  const buf = ac.createBuffer(2, n, RATE); buf.copyToChannel(L, 0); buf.copyToChannel(Q, 1); return buf;
}
const many = (n, f) => Array.from({length: n}, f), between = (a, b) => a + (b - a) * R(), logBetween = (a, b) => a * Math.pow(b / a, R());

// ---------- Tunnel echo: hard walls 20 m apart, high notes dying first
function echo(ac, len = 2.7) {
  const sr = ac.sampleRate, n = sr * len | 0, b = ac.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let a = 0, z = 0; for (let i = 0; i < n; i++) { const t = i / sr, k = 1 - Math.exp(-TAU * (620 + 5200 * Math.exp(-t * 2.6)) / sr); a += ((R() * 2 - 1) - a) * k; z += (a - z) * k; d[i] = z * Math.exp(-t * 3.05) * Math.min(1, t / .045) * 1.35; }
    [[.029, .5], [.058, .42], [.071, .3], [.092, .26], [.117, .2], [.146, .15]].forEach(([t, g], j) => { const s = (t + c * .0031 + j * c * .0007) * sr | 0; for (let i = 0; i < 90; i++) d[s + i] += Math.sin(Math.PI * i / 45) * g * .30; }); }
  return b;
}
const ramp = (p, v, t, k) => p.setTargetAtTime(v, t, k);

export function makeAmbience(ac, master, car) {
  const bus = ac.createGain(), G = v => { const g = ac.createGain(); g.gain.value = v; return g; }, F = (type, f, q = .7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }; bus.gain.value = 0; bus.connect(master);
  const vol = G(1); vol.connect(bus);
  // rain: close (roof and glass) and far (the world outside)
  const roof = G(0), far = G(0), farLp = F('lowpass', 3600, .4), snow = G(0), crunch = G(0), hum = G(0), roll = G(0); roof.connect(vol); far.connect(farLp); // the outside narrows to a point behind you in the tunnel and widens again towards the exit
  const sp = ac.createChannelSplitter(2), mg = ac.createChannelMerger(2), own = [G(1), G(1)], cross = [G(0), G(0)]; farLp.connect(sp); for (const c of [0, 1]) { sp.connect(own[c], c).connect(mg, 0, c); sp.connect(cross[c], c).connect(mg, 0, 1 - c); } mg.connect(vol); snow.connect(vol); crunch.connect(vol); hum.connect(vol); roll.connect(vol);
  // tunnel: the car's own sound goes through the echo; the tail rings on when the send closes
  const send = G(0), conv = ac.createConvolver(), tail = F('lowpass', 2600, .5), body = F('highpass', 170, .5), wet = G(.80); conv.normalize = true; car.connect(send); send.connect(conv); conv.buffer = echo(ac); conv.connect(tail).connect(body).connect(wet).connect(master); roll.connect(send);
  const play = (buf, to, rate = 1) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, R() * buf.duration); return s; };
  let ready = false; const buffers = {}, roarLp = F('lowpass', 900, .5), roarHi = F('peaking', 760, .9), lampF = F('bandpass', 420, 1.1), lampG = G(0); lampF.connect(lampG).connect(vol); lampG.connect(send);
  (async () => {
    const swell = drift(3, .30);
    // A shower as you hear it from inside a car: a steady soft wash made of thousands of tiny drops, a duller drumming on the roof, and now and then one fat drop
    buffers.near = await loop(ac, [
      {grains: many(120, () => drop(logBetween(420, 1500), between(.0035, .008), between(.5, .9), .0012)), rate: 950, gain: .115, spread: .8, power: 3.2, swell},   // roof drumming
      {grains: many(60, () => drop(logBetween(240, 620), between(.008, .016), between(.6, 1.1), .0025)), rate: 9, gain: .200, spread: .7, power: 2.0, swell}], null);      // single fat drops
    play(buffers.near, roof);
    buffers.far = await loop(ac, [{grains: many(160, () => drop(logBetween(500, 3000), between(.002, .006), between(.4, .7), .0008)), rate: 2600, gain: .040, spread: 1, power: 1.7}], {f: 620, low: 240, gain: .022}); play(buffers.far, far);
    // snow: a low breath of wind, and a hush of tiny crystals under the tyres
    buffers.wind = await loop(ac, [], {f: 330, low: 150, gain: .11}); const w1 = F('peaking', 185, 1.1), w2 = F('peaking', 300, 1.3), wl = F('lowpass', 460, .3); w1.gain.value = 7; w2.gain.value = 4; const lfo = (hz, amt, p) => { const o = ac.createOscillator(), g = G(amt); o.frequency.value = hz; o.connect(g).connect(p); o.start(); }; lfo(1 / 11, 38, w1.frequency); lfo(1 / 14.5, 60, w2.frequency); play(buffers.wind, w1); w1.connect(w2).connect(wl).connect(snow);
    buffers.crunch = await loop(ac, [{grains: many(80, () => drop(logBetween(320, 1100), between(.004, .010), .8, .002)), rate: 260, gain: .050, spread: .35, power: 2.8}], null); play(buffers.crunch, crunch);
    buffers.tyre = await loop(ac, [], {f: 130, low: 45, gain: .16});
    // tyres on dry asphalt between hard walls: a broad, warm roar with two gentle humps, higher the faster you go
    buffers.roar = await loop(ac, [], {f: 900, low: 210, gain: .12}); roarHi.type = 'peaking'; roarHi.frequency.value = 760; roarHi.Q.value = .9; roarHi.gain.value = 5; play(buffers.roar, roarLp); roarLp.connect(roarHi).connect(roll); const fan = F('bandpass', 215, 1.6), slow = ac.createOscillator(), sg = G(16); slow.frequency.value = .09; slow.connect(sg).connect(fan.frequency); slow.start(); play(buffers.roar, fan, .8); play(buffers.roar, lampF, 1.07); fan.connect(hum); ready = true;
  })();
  const st = {in: 0, joint: 60, last: 0, level: .6};
  // soft low shapes: air pressure at the portals, joints in the road, distant thunder
  function swellNote(f0, f1, len, peak, gain, to = vol) { const t = ac.currentTime, o = ac.createOscillator(), g = G(0); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + peak); g.gain.setTargetAtTime(0, t + peak, (len - peak) / 3.5); o.connect(g).connect(to); o.start(t); o.stop(t + len + .3); }
  function thunder() { if (!buffers.tyre) return; const t = ac.currentTime + 2.2 + R() * 3, s = ac.createBufferSource(), l = F('lowpass', 150, .4), g = G(0); s.buffer = buffers.tyre; s.loop = true; s.playbackRate.value = .72; l.frequency.setValueAtTime(190, t); l.frequency.exponentialRampToValueAtTime(65, t + 8); g.gain.setValueAtTime(0, t); let x = t; for (let i = 0; i < 6; i++) { const d = .5 + R() * 1.1; g.gain.linearRampToValueAtTime((.55 - i * .07) * (.45 + R() * .55), x + d * .5); g.gain.linearRampToValueAtTime((.55 - i * .08) * .22, x + d); x += d; } g.gain.linearRampToValueAtTime(0, x + 2.5); s.connect(l).connect(g).connect(st.in > .5 ? farLp : vol); s.start(t, R() * 10); s.stop(x + 3); }
  return {bus, buffers, state: st, get ready() { return ready; }, nodes: {roof, far, snow, crunch, hum, roll, send, wet}, thunder, setLevel(v) { st.level = v; },
    // rain, snow: how hard it falls. ahead, past: metres to the exit and from the entrance. v: speed
    update({rain, snow: s, inside, ahead, v, playing, music}) {
      const t = ac.currentTime, dt = Math.min(t - st.last, .2); st.last = t; const now = inside ? 1 : 0;
      ramp(bus.gain, st.level * st.level * 1.25 * (music ? .55 : 1) * (playing ? 1 : .6), t, .35);
      if (now !== st.in) { st.in = now; if (v > 4 && playing) { const k = Math.min(v / 45, 1); if (now) { swellNote(132, 104, .60, .14, .085 * k); swellNote(66, 60, .55, .16, .05 * k); } else { swellNote(110, 128, .60, .20, .045 * k); } } st.joint = 45; }
      // entering: the patter stops as the roof slides under the rock; the outside lingers behind for a moment. Leaving: it is heard ahead first, then opens up
      const near = inside ? Math.max(0, 1 - ahead / Math.max(v * 1.5, 25)) : 1;
      ramp(roof.gain, inside ? 0 : rain * .60, t, inside ? .055 : .34); ramp(far.gain, rain * (inside ? .10 + .55 * near * near : 1), t, inside ? .38 : .5); { const w = inside ? .12 + .88 * near * near : 1; for (const c of [0, 1]) { ramp(own[c].gain, .5 + w * .5, t, .3); ramp(cross[c].gain, .5 - w * .5, t, .3); } } ramp(farLp.frequency, inside ? 380 + 1900 * near * near : 3600, t, .3);
      ramp(snow.gain, s * (inside ? .012 + .10 * near * near : .080), t, inside ? .35 : .7); ramp(crunch.gain, inside || !playing ? 0 : s * Math.min(v / 14, 1) * (.34 - .16 * Math.min(v / 70, 1)), t, inside ? .10 : .30);
      ramp(hum.gain, inside && playing ? .17 : 0, t, inside ? .9 : .35); ramp(roll.gain, playing ? (inside ? .10 + Math.pow(Math.min(v / 75, 1.2), 1.4) * .26 : 0) : 0, t, inside ? .42 : .14); ramp(roarLp.frequency, 420 + v * 13, t, .2);
      if (inside && playing) { const fanAt = Math.min(...[40, 100].map(f => { const d = (((480 - ahead) - f) % 120 + 120) % 120; return Math.min(d, 120 - d); })); ramp(lampG.gain, .30 * Math.exp(-(fanAt * fanAt) / 90) * Math.min(v / 40, 1), t, .05); } else ramp(lampG.gain, 0, t, .1); // each pair of fans goes by with a soft whoomp
      ramp(send.gain, inside && playing ? .60 : 0, t, inside ? .28 : .07); ramp(tail.frequency, inside ? 2600 : 900, t, inside ? .4 : .7);
      if (inside && playing && v > 8 && (st.joint -= v * dt) < 0) { st.joint = 70 + R() * 90; const k = .055 + R() * .03; swellNote(168, 118, .11, .008, k * 1.3, roll); setTimeout(() => swellNote(160, 112, .11, .008, k, roll), Math.min(2700 / v, 260)); }
    }};
}
