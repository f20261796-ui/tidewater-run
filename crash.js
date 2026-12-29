// Crash physics, seen from above. x is metres to the right, y metres along the road, psi the heading (positive turns right).
// Cars are rigid bodies whose ends crumple: the metal gives way at a nearly constant force, keeps its new shape, and only gets hard once the soft parts are used up.
const {sin, cos, abs, min, max, exp, tanh, atan2, hypot, sign, PI} = Math, G9 = 9.81;
export const STEP = 1 / 720;

export function body(o) { // hl, hw: half length and width; m: mass in kg
  const L = o.hl * 2, W = o.hw * 2; return {x: 0, y: 0, vx: 0, vy: 0, psi: 0, r: 0, steer: 0, gas: 0, brake: 0, help: 0, ax: 0, ay: 0, slip: 0, age: 0, quiet: 0, stiff: 1, ...o, I: o.m * (L * L + W * W) / 12 * 1.06, a: o.hl * .60, b: o.hl * .62};
}
// Velocity of a point fixed to the body, given as an offset from its centre
const vel = (b, rx, ry) => [b.vx + b.r * ry, b.vy - b.r * rx];
function push(b, fx, fy, rx, ry, dt) { b.vx += fx / b.m * dt; b.vy += fy / b.m * dt; b.r += (ry * fx - rx * fy) / b.I * dt; b.ax += fx / b.m * dt; b.ay += fy / b.m * dt; }
const axes = b => { const s = sin(b.psi), c = cos(b.psi); return {f: [s, c], r: [c, -s]}; };
const reach = (b, A, nx, ny) => abs(A.f[0] * nx + A.f[1] * ny) * b.hl + abs(A.r[0] * nx + A.r[1] * ny) * b.hw;
const corners = (b, A) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => [b.x + A.f[0] * b.hl * i + A.r[0] * b.hw * j, b.y + A.f[1] * b.hl * i + A.r[1] * b.hw * j]);
const inside = (b, A, p, e = .02) => { const dx = p[0] - b.x, dy = p[1] - b.y; return abs(dx * A.f[0] + dy * A.f[1]) < b.hl + e && abs(dx * A.r[0] + dy * A.r[1]) < b.hw + e; };

// How two boxes overlap: the shallowest direction, or one chosen earlier so a deep crush keeps pushing the right way
export function overlap(p, q, keep) {
  const P = axes(p), Q = axes(q), dx = q.x - p.x, dy = q.y - p.y; let best = null;
  const list = [P.f, P.r, Q.f, Q.r]; for (let i = 0; i < 4; i++) { const [nx, ny] = list[i], d = dx * nx + dy * ny, gap = reach(p, P, nx, ny) + reach(q, Q, nx, ny) - abs(d); if (gap <= 0) return null; if (keep == null ? !best || gap < best.depth - .001 : i === keep) best = {i, depth: gap, nx: nx * (sign(d) || 1), ny: ny * (sign(d) || 1)}; }
  const pts = [...corners(p, P).filter(c => inside(q, Q, c)), ...corners(q, Q).filter(c => inside(p, P, c))], tx = -best.ny, ty = best.nx;
  // the shared stretch of the two faces: where the force acts, and how much structure carries it
  const a = p.x * tx + p.y * ty, b = q.x * tx + q.y * ty, ra = reach(p, P, tx, ty), rb = reach(q, Q, tx, ty), lo = max(a - ra, b - rb), hi = min(a + ra, b + rb);
  const nd = (p.x * best.nx + p.y * best.ny + reach(p, P, best.nx, best.ny)) - best.depth / 2; let mid = (lo + hi) / 2; if (pts.length) { const m = pts.reduce((s, c) => s + c[0] * tx + c[1] * ty, 0) / pts.length; mid = mid * .5 + m * .5; }
  best.x = best.nx * nd + tx * mid; best.y = best.ny * nd + ty * mid; best.width = max(hi - lo, .05); best.share = min(best.width / (2 * min(p.hw, q.hw)), 1); return best;
}
// Force of crumpling metal at depth x. soft: how far both cars together can fold before solid structure meets
const yieldAt = (x, plateau, soft) => plateau * (1 - exp(-x / .11)) + 2.6e6 * max(0, x - soft) ** 1.35;
const SPRING = 3.0e7; // what springs back when the cars part: a few centimetres at most

export class Contact {
  constructor(p, q) { this.p = p; this.q = q; this.axis = null; this.max = 0; this.force = 0; this.impulse = 0; this.lost = 0; this.touching = false; this.idle = 0; this.rub = 0; }
  step(dt) {
    const {p, q} = this, o = overlap(p, q, this.axis); this.force = 0; this.rub *= .98; if (!o) { this.touching = false; this.idle += dt; if (this.idle > .5) this.axis = null; return; }
    if (this.axis == null) this.axis = o.i; this.idle = 0; this.at = o;
    const face = b => abs(axes(b).f[0] * o.nx + axes(b).f[1] * o.ny) > .7 ? 1 : .62; // doors are softer than bumpers
    const plateau = 4.3e5 * (.42 + .58 * o.share) * min(p.stiff * face(p), q.stiff * face(q)), soft = .92; let F;
    if (o.depth >= this.max) { this.max = o.depth; F = yieldAt(o.depth, plateau, soft); this.peak = F; } else { const k = min(max((this.peak || 0) / 4.3e5, 1) ** 2, 8); F = max(0, (this.peak || 0) - SPRING * k * (this.max - o.depth)); } // the harder the hit, the less comes back
    // what the eye sees as folded metal is limited; ease the bodies apart by the rest, without adding any speed
    const seen = 1.12, over = min(this.max, o.depth) - seen; if (over > 0 && F < this.peak * .5) { const m = min(over, 1.6 * dt), k = q.m / (p.m + q.m); p.x -= o.nx * m * k; p.y -= o.ny * m * k; q.x += o.nx * m * (1 - k); q.y += o.ny * m * (1 - k); this.max -= m; }
    if (F <= 0) { this.touching = false; return; }
    const px = o.x - p.x, py = o.y - p.y, qx = o.x - q.x, qy = o.y - q.y, a = vel(p, px, py), b = vel(q, qx, qy), rx = b[0] - a[0], ry = b[1] - a[1], tx = -o.ny, ty = o.nx, vt = rx * tx + ry * ty, Ft = -.45 * F * tanh(vt / .5);
    const fx = o.nx * F + tx * Ft, fy = o.ny * F + ty * Ft; push(q, fx, fy, qx, qy, dt); push(p, -fx, -fy, px, py, dt);
    if (!this.touching) { this.touching = true; this.hit = max(0, -(rx * o.nx + ry * o.ny)); } this.force = F; this.impulse += F * dt; this.rub = max(this.rub, abs(Ft * vt)); p.quiet = q.quiet = 0;
  }
}
// Concrete does not give: each corner that reaches it is crushed and scraped along
export function wall(b, edge, dt) {
  let worst = 0; const A = axes(b); b.wall = null; for (const c of corners(b, A)) { const d = abs(c[0]) - edge; if (d <= 0) continue; const s = sign(c[0]), rx = c[0] - b.x, ry = c[1] - b.y, v = vel(b, rx, ry), into = v[0] * s;
    const F = min(1.35e6 * d * (into > 0 ? 1 : .10), 9e5) + (into > 0 ? 9e3 * into : 0), T = -.34 * F * tanh(v[1] / .6); push(b, -s * F, T, rx, ry, dt); if (into > worst) worst = into; b.wall = {x: c[0], y: c[1], side: s, depth: d, into, rub: abs(T * v[1])}; b.quiet = 0; }
  return worst;
}
// Tyres: each axle can only pull as hard as its grip allows, sideways and lengthways together
export function tyres(b, mu, dt) {
  const A = axes(b), v = hypot(b.vx, b.vy); if (v < .25 && abs(b.r) < .05 && !b.gas) { b.vx *= .9; b.vy *= .9; b.r *= .9; return; }
  const load = b.m * G9, Lw = b.a + b.b; let slide = 0; for (const front of [1, 0]) {
    const d = front ? b.a : -b.b, N = load * (front ? b.b : b.a) / Lw, rx = A.f[0] * d, ry = A.f[1] * d, w = vel(b, rx, ry), h = b.psi + (front ? b.steer : 0), fx = sin(h), fy = cos(h), u = w[0] * fx + w[1] * fy, s = w[0] * fy - w[1] * fx;
    const cap = mu * N, ang = atan2(s, abs(u) + .6); let side = -cap * tanh(ang * 9 / max(mu, .3) * .8), along = -sign(u) * min(cap * b.brake, abs(u) * b.m / dt * .2) - u * 6 - sign(u) * min(abs(u), 1) * N * .013 + (front ? 0 : min(b.gas * b.m, cap));
    const k = hypot(side, along) / cap; if (k > 1) { side /= k; along /= k; } slide = max(slide, abs(s) + (b.brake > .9 ? abs(u) * .5 : 0)); push(b, fx * along + fy * side, fy * along - fx * side, rx, ry, dt); }
  b.slip = slide; b.vx -= b.vx * v * .00035 * dt; b.vy -= b.vy * v * .00035 * dt; if (b.help) b.r *= exp(-b.help * dt); // stability control
}
export function move(b, dt) { b.x += b.vx * dt; b.y += b.vy * dt; b.psi += b.r * dt; if (b.psi > PI) b.psi -= 2 * PI; if (b.psi < -PI) b.psi += 2 * PI; b.age += dt; b.quiet += dt; }
export const drift = b => { const v = hypot(b.vx, b.vy); return v < 1 ? 0 : atan2(sin(atan2(b.vx, b.vy) - b.psi), cos(atan2(b.vx, b.vy) - b.psi)); };
