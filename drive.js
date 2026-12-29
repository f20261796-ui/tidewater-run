// How the player's car drives. One front and one rear axle, each with real slip angles, weight that shifts as you brake and turn,
// and one pool of grip per axle shared by braking, power and cornering. Everything is per kilogram, in the frame of the road:
// x metres to the right, y metres along, psi the heading against the road (positive points right), r the turning rate.
const {sin, cos, abs, min, max, exp, sqrt, atan, atan2, hypot, sign, PI, tanh} = Math, G9 = 9.81, RAD = PI / 180;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1), ramp = (x, a, b) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// mu: grip in g. tail: rear grip against the front. front: share of the power on the front wheels. spin: how far the power may eat into cornering grip.
// lazy: resistance to turning. bite: delay before a tyre pushes back, s. lean, dive: degrees per g. hz, calm: springs. hand: grip left under the handbrake. help: countersteer
export const AID = {across: 4.6, soft: 2.6, line: 5, cap: .7, hands: 7, grip: 1.55, settle: 3, slow: .62, lead: .55, base: .25, alone: .6, corner: .4, grab: .62, hold: .5, unwind: 1.4, angle: .38, firm: .22, damp: 3, planted: 9, calm: 3.2, late: .42, silk: .035}, GLIDE = {town: 5.6, fast: 4.5, take: .25, stop: .20, soft: .055, wide: .08, nose: .0016}, DRIFT = {pull: .60, gas: .47, coast: .12, more: .13, less: .25, build: .20, track: 5.5, turn: 10, steer: 6.5}; // how much the car helps on a narrow road
export const FEEL = {
  coupe: {mu: 1.60, tail: 1.02, front: 0, spin: .80, L: 2.72, a: .49, h: .50, lazy: 1.26, bite: .045, lean: 2.0, dive: 1.6, hz: 1.5, calm: .50, hand: .50, help: .46, brake: 17, turn: 1, loose: .78},
  super: {mu: 1.98, tail: 1.10, front: .30, spin: .62, L: 2.66, a: .56, h: .42, lazy: 1.05, bite: .030, lean: 1.0, dive: 1.0, hz: 1.9, calm: .62, hand: .66, help: .50, brake: 20, turn: 1.12, loose: .92},
  sedan: {mu: 1.50, tail: 1.05, front: 1, spin: .66, L: 2.80, a: .43, h: .54, lazy: 1.60, bite: .055, lean: 2.5, dive: 1.9, hz: 1.35, calm: .46, hand: .52, help: .46, brake: 16, turn: .95},
  suv: {mu: 1.32, tail: 1.05, front: .5, spin: .66, L: 2.85, a: .48, h: .74, lazy: 1.85, bite: .070, lean: 3.6, dive: 2.3, hz: 1.12, calm: .42, hand: .56, help: .50, brake: 14.5, turn: .9},
  van: {mu: 1.20, tail: 1.13, front: 1, spin: .78, L: 3.05, a: .42, h: .78, lazy: 2.10, bite: .085, lean: 3.4, dive: 2.2, hz: 1.02, calm: .42, hand: .60, help: .52, brake: 13.5, turn: .85}};
const PF = 7.5 * RAD, PR = 8.0 * RAD;
// Sideways push of a tyre: grows to its best at the peak slip angle, then lets go gently, never all at once
const curve = (al, peak) => { const x = abs(al) / peak; return sign(al) * (x < 1 ? sin(x * PI / 2) : 1 - .20 * (1 - exp(-(x - 1) * .8))); };

export const rig = (o = {}) => ({x: 0, y: 0, vx: 0, vy: 0, psi: 0, r: 0, st: 0, steer: 0, hb: 0, hands: 0, trim: 0, free: 0, drift: 0, dir: 0, lean: 0, held: 0, glide: 0, keep: 0, Ff: 0, Fr: 0, ax: 0, load: 0, side: 0, roll: 0, rollV: 0, pitch: 0, pitchV: 0, beta: 0, rear: 0, lock: 0, ...o});
// key: -1..1 steering, gas 0..1, brake 0..1, hand: handbrake. push: engine acceleration wanted. mu: weather. bend: curvature of the road
export function drive(c, f, key, {gas, brake, hand, push, mu, bend, follow = 0}, dt) {
  const n = max(1, Math.ceil(dt * 240)), h = dt / n; for (let i = 0; i < n; i++) step(c, f, key, gas, brake, hand, push, mu, bend(c.y), h, follow); return c;
}
function step(c, f, key, gas, brake, hand, push, mu, k, h, follow) {
  const v = hypot(c.vx, c.vy), S = sin(c.psi), C = cos(c.psi), u = c.vx * S + c.vy * C, w = c.vx * C - c.vy * S, a = f.a * f.L, b = f.L - a, way = u < -.5 ? -1 : 1, G = f.mu * mu * G9 * AID.grip * (1 + AID.corner * ramp(abs(k), .0022, .0052));
  const beta = c.beta = v > 2 ? atan2(w, abs(u) + .3) : 0, along = c.vy / max(1 - k * c.x, .3), road = k * along, ease = clamp(k, -.0035, .0035), lead = (follow ? k : ease + (k - ease) * AID.lead) * along, sharp = ramp(abs(k), .0022, .0052); // gentle bends follow themselves; real corners are yours to steer
  // Grip first: the car only lets go of the road when you pull the handbrake, and stays loose until the slide is over
  c.free = hand ? 1 : abs(beta) < .13 && !c.dir ? c.free * exp(-h / .30) : c.free; const planted = 1 - ramp(c.free, .15, .6);
  // A drift has a side, and an angle that is asked for. The angle grows with the handbrake and by steering in, shrinks by steering out, and fades by itself where the road runs straight
  if (hand && v > 9 && !c.dir) { c.dir = sign(key || (abs(k) > .0015 ? k : c.r - road) || 1); c.held = max(0, -beta * c.dir); }
  c.keep = hand ? 1 : max(0, c.keep - h / 1.3);
  if (c.dir) { const inn = key * c.dir, calls = max(inn, min(1, c.keep * 1.6),  ramp(k * c.dir, .0012, .0036)); let T = hand ? DRIFT.pull : mix(DRIFT.coast, gas ? DRIFT.gas : DRIFT.coast * 1.6, calls); T += inn > 0 ? DRIFT.more : inn < 0 ? -DRIFT.less : 0; T = clamp(T * mix(1, .80, ramp(v, 38, 70)), -.02, .72);
    c.lean += (T - c.lean) * min(1, h / DRIFT.build); c.held += (c.lean - c.held) * min(1, h / DRIFT.build);
    if (!hand && c.held < .13 && k * c.dir < -.0016 && gas) { c.dir = -c.dir; c.held = -beta * c.dir; c.lean = 0; } // the next bend goes the other way: swing across and carry on
    else if (!hand && c.held < .125 && T < .14 || v < 7) c.dir = 0; } else { c.held = c.lean = 0; }
  const D = c.drift += ((c.dir ? 1 : 0) - c.drift) * min(1, h / (c.dir ? .07 : .26));
  // Hands: keys are all or nothing, so the wheel is wound on over time, slower the faster you go; letting go or turning back is quicker
  const fast = ramp(v, 17, 78), wind = 1 / (mix(.17, .34, fast) * AID.slow), back = 1 / (mix(.11, .19, fast) * AID.slow), rate = key * c.st < 0 || abs(key) < abs(c.st) ? back : wind; c.st += clamp(key - c.st, -rate * h, rate * h) * (key * c.st > 0 && rate === wind ? 1 - (1 - AID.late) * planted * fast * ramp(abs(c.st), .35, .6) : 1); // the last half of the lock comes in slowly at speed
  c.hb += clamp((hand ? 1 : 0) - c.hb, -h / .42, h / .09); c.hands = key || hand ? max(0, c.hands - h * 9) : min(1, c.hands + h * AID.hands);
  const lock = min(.60, atan(f.L * G / max(v, 5) ** 2) + PF * 1.02) * f.turn; const across = c.vx * sign(c.st), room = 1 - ramp(across, AID.across - AID.soft, AID.across + AID.soft) * ramp(v, 14, 30) * (1 - c.hb); const swung = -beta * sign(c.st), ease2 = 1 - AID.unwind * ramp(swung, AID.angle - .18, AID.angle + .22); let aim = c.st * lock * room * ease2; // once the car is sideways enough, the wheel is let back, as a drifter would // pointing far across a narrow road at speed: the wheel goes light
  aim += f.help * (beta - clamp(beta, -.035, .035)); // the driver catches a slide on their own, up to a point
  const want = lead + c.trim + clamp(-c.vx / max(v, 8) * AID.line * (follow ? 1 : 1 - AID.alone * sharp), -AID.cap, AID.cap) * max(c.hands, (1 - room) * .6) * (1 - ramp(abs(beta), .15, .5)); // hands off: the car slowly lines up with the road. It never goes back to a lane by itself
  c.trim = c.hands > .9 && abs(beta) < .1 && (follow || sharp < .3) ? clamp(c.trim - c.vx / max(v, 8) * 1.6 * h, -.08, .08) : c.trim * exp(-h * 3);
  aim += (f.L * want / max(v, 8) + (want - c.r) * .085 * c.hands) * mix(.8, 1, c.hands);
  c.steer += (clamp(aim, -.62, .62) - c.steer) * min(1, h / (AID.silk * planted + .004)); const d = c.steer;
  // Weight on each axle, out of 1
  c.load += (c.ax - c.load) * min(1, h / .11); const nf = clamp(1 - f.a - c.load * f.h / (G9 * f.L), .18, .82), capF = G * nf * 1.0, capR = G * (1 - nf) * f.tail * (1 + (AID.firm * fast + AID.base * (1 - fast)) * (1 - c.hb)); // fast cars press their tails down: loose in town, steady at speed
  // Along: brakes 66:34, power by drivetrain
  const slow = brake * min(f.brake, G * 1.12), pull = gas ? push : 0; let xF = -way * slow * .66, xR = -way * slow * .34 * (1 - c.hb); const pF = max(0, pull) * f.front, pR = max(0, pull) * (1 - f.front) * (1 - c.hb);
  xF += min(pF, capF * f.spin); xR += min(pR, capR * f.spin); xR -= way * capR * .55 * c.hb * min(1, abs(u) / 3);
  const left = (x, cap, low) => sqrt(max(low * low, 1 - (x / (cap * 1.13)) ** 2)), lF = left(xF, capF, .40), lR = mix(left(xR * (1 - c.hb), capR, .42), 1, planted * .85) * mix(1, mix(f.hand, max(f.hand, AID.grab), sharp), c.hb) * mix(1, f.loose || 1, (1 - planted) * gas * (push > 0 ? 1 : 0) * abs(c.st) * (1 - ramp(v, 24, 44))); // full power out of a turn: the rear steps out, more in some cars than others
  xF = clamp(xF, -capF * 1.13, capF * 1.13); xR = clamp(xR, -capR * 1.13, capR * 1.13);
  // Across
  const aF = atan2(w + a * c.r, abs(u) + .6) - d * way, aR = atan2(w - b * c.r, abs(u) + .6), lag = min(1, h / (f.bite + .5 / max(v, 4)));
  c.Ff += (-capF * lF * curve(aF, PF) - c.Ff) * lag; c.Fr += (-capR * lR * curve(aR, PR) - c.Fr) * lag; c.rear = abs(aR); c.lock = c.hb;
  const cd = cos(d), sd = sin(d), free = push < 0 || !gas ? min(0, push) : push > 0 ? 0 : push, ax0 = xF * cd - c.Ff * sd + xR + free * (abs(u) > .5 ? way : 0), ay0 = c.Fr + c.Ff * cd + xF * sd; let ax = ax0, ay = ay0;
  if (D > .002 && v > 3) { // while drifting the tyres carry the car round the bend; the keys pull the line in or let it out
    const edge = ramp(abs(c.x), 4.6, 7.6) * sign(c.x), across = clamp(v * road * clamp(C, .4, 1) + key * DRIFT.steer * (hand ? .5 : 1) - c.vx * 1.1 - edge * 5, -G * .95, G * .95), A = abs(beta), drive_ = brake ? -slow * .8 : hand ? -7 : gas ? max(0, push) * .62 - A * 5 : -2 - A * 7;
    ax = mix(ax0, drive_ * u / v + across * w / -v, D); ay = mix(ay0, drive_ * w / v + across * u / v, D); }
  // Gripping: a key asks for a smooth move across the road, letting go asks for none, and the tyres do exactly that as long as they can. In real corners the car leans wide a little, so you still steer them
  const P = way > 0 ? planted * (1 - D) * ramp(v, 9, 19) : 0;
  if (P > .002) { const wide = follow ? 0 : clamp(max(0, abs(k) - .0022) * v * v * GLIDE.wide, 0, .9) * sign(k), goal = c.st * mix(GLIDE.town, GLIDE.fast, fast) * f.turn - wide, soon = (abs(goal) > abs(c.vx) && goal * c.vx >= 0 ? GLIDE.take : GLIDE.stop) * (.45 + .55 * f.lazy / 1.26), along2 = xF + xR + free;
    c.glide += (clamp((goal - c.vx) / soon, -20, 20) - c.glide) * min(1, h / GLIDE.soft); const cap = G * .88 * sqrt(max(.25, 1 - (along2 / (G * 1.2)) ** 2)), over = clamp(v * road * C + c.glide, -cap, cap); c.over = over;
    ax = mix(ax, along2 * u / v - over * w / v, P); ay = mix(ay, along2 * w / v + over * u / v, P); } else c.glide = 0;
  c.ax = ax; c.side = ay;
  const back2 = (c.hands + (key * c.vx < 0 ? 1 : 0)) * (1 - c.hb) * ramp(v, 10, 25) * mu * (1 - .8 * sharp) * (1 - P); if (back2) c.vx -= c.vx * AID.settle * min(back2, 1) * h; // letting go or steering back: sideways travel dies a little sooner than tyres alone would manage
  // Turning. A long slide is helped back, more and more from 40 degrees on, unless you hold the handbrake
  let t = (a * (c.Ff * cd + xF * sd) - b * c.Fr) / (a * b * f.lazy); t -= (c.r - road) * mix(.6, AID.damp, fast) * (1 - .6 * c.hb);
  if (planted > 0) { const e = planted * (1 - D) * ramp(abs(beta), .045, .14); t += (beta * AID.planted - (c.r - road) * AID.calm) * e; }
  const far = ramp(abs(beta), mix(.50, AID.hold, sharp), mix(1.05, AID.hold + .42, sharp)) * (1 - .5 * c.hb); if (far) t += (beta * 7 - (c.r - road) * 3.2) * far; const off = abs(c.psi) - 1.35; if (off > 0) t -= (sign(c.psi) * off * 14 + (c.r - road) * 3) * min(1, v / 6);
  if (P > .002) { const path = (ay * u - ax * w) / (v * v); t = mix(t, (path + (beta + c.over * GLIDE.nose) * 7 - c.r) * 14, P); }
  if (D > .002 && v > 3) { const path = (ay * u - ax * w) / (v * v), side = c.dir || sign(-beta), aimed = path + side * (c.held + beta * side) * DRIFT.track; t = mix(t, (aimed - c.r) * DRIFT.turn, D); } // the nose follows the angle asked for, never snapping
  c.r += t * h; c.vx += (ax * S + ay * C - road * c.vy) * h; c.vy += (ax * C - ay * S + road * c.vx) * h; c.psi += (c.r - road) * h; c.x += c.vx * h; c.y += along * h;
  if (v < 4) { const m = exp(-h * 6 * (1 - v / 4)); c.vx *= m; c.r *= m; if (abs(c.psi) > .25) c.psi *= exp(-h * 1.2); if (v < .6 && !gas) c.vx = c.vy = 0; }
  // The body leans out and dives on springs with one small overshoot: this is what makes it feel heavy
  const o = 2 * PI * f.hz; c.rollV += ((ay / G9 * f.lean * RAD - c.roll) * o * o - 2 * f.calm * o * c.rollV) * h; c.roll += c.rollV * h;
  c.pitchV += ((clamp(ax, -22, 16) / G9 * f.dive * RAD - c.pitch) * o * o * 1.3 - 2 * f.calm * o * 1.14 * c.pitchV) * h; c.pitch += c.pitchV * h;
}
