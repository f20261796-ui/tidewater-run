// The shape of the road: one lap that repeats for ever. A fast coast road, a tunnel, three wide linked corners and one long flat-out S.
// s is the distance along the middle of the road, lat the metres to the right of it, h the heading (0 = away from the start, positive = right), k the curvature.
const {sin, cos, abs, min, max, floor, sqrt, exp, PI, sign} = Math, DEG = PI / 180;
export const LAP = 3840, TUN = [840, 1320];
// A bend winds on, holds and winds off, the way real highways are laid out, so the wheel is never snatched. ease: metres of winding at each end
const turn = (deg, R, ease = 80) => ['turn', abs(deg) * DEG * R - ease, sign(deg) / R, ease], go = m => ['go', m];
const PLAN = [go(150), turn(13, 900, 90), go(60), turn(-13, 900, 90), // an easy run along the coast
  ['to', 820], go(130), turn(8, 1100, 70), ['to', 1330], turn(-8, 1100, 70), // the tunnel, bending gently
  ['to', 1610], turn(48, 210, 85), go(30), turn(-92, 185, 90), go(30), turn(44, 220, 85), // the Sweepers: three wide linked corners
  ['to', 2720], turn(-24, 460, 100), go(40), turn(24, 460, 100)]; // one long left and right, flat out
export const ZONES = [{name: 'The Sweepers', from: 1600, to: 2520}];
const K = new Float64Array(LAP + 1), H = new Float64Array(LAP + 1), X = new Float64Array(LAP + 1), Z = new Float64Array(LAP + 1);
{ let s = 0; const put = (a, k) => { K[((Math.round(a) % LAP) + LAP) % LAP] += k; };
  for (const [what, a, k, e] of PLAN) { if (what === 'to') { if (a < s - .5) throw Error(`road plan overruns ${a} by ${s - a}`); s = a; } else if (what === 'go') s += a; else { if (a < 0) throw Error('bend too short for its easing'); const all = a + 2 * e; for (let i = 0; i < all; i++) { const t = min(i, all - i) / e, w = t >= 1 ? 1 : t * t * (3 - 2 * t); put(s + i, k * w); } s += all; } }
  let sum = 0; for (let i = 0; i < LAP; i++) sum += K[i]; for (let i = 3500; i < 3800; i++) K[i] -= sum / 300; K[LAP] = K[0]; // end the lap pointing the way it began
  for (let i = 0; i < LAP; i++) { const k = (K[i] + K[i + 1]) / 2; H[i + 1] = H[i] + k; const m = H[i] + k / 2; X[i + 1] = X[i] + sin(m); Z[i + 1] = Z[i] + cos(m); } }
export const XLAP = X[LAP], ZLAP = Z[LAP];
const read = (T, s, add = 0) => { const l = floor(s / LAP), u = s - l * LAP, i = min(floor(u), LAP - 1), f = u - i; return T[i] + (T[i + 1] - T[i]) * f + l * add; };
export const heading = s => read(H, s), bend = s => read(K, s), cx = s => read(X, s, XLAP), cz = s => -read(Z, s, ZLAP), lapOf = s => ((s % LAP) + LAP) % LAP;
export const zoneAt = s => { const g = lapOf(s); return ZONES.find(z => g > z.from && g < z.to) || null; };
// How far the ground may reach to each side before it meets another part of the road or the centre of a bend
const ROOM = [-1, 1].map(sd => { const T = new Float32Array(LAP / 4 + 1); for (let i = 0; i <= LAP / 4; i++) { const s = i * 4, x = cx(s), z = cz(s), h = heading(s), nx = cos(h) * sd, nz = sin(h) * sd; let r = 400; for (let d = -520; d <= 520; d += 4) { if (!d) continue; const dx = cx(s + d) - x, dz = cz(s + d) - z, q = dx * nx + dz * nz; if (q > .02) r = min(r, (dx * dx + dz * dz) / (2 * q)); } T[i] = r; }
  const S = T.slice(); for (let i = 0; i <= LAP / 4; i++) { let m = 1e9; for (let j = -4; j <= 4; j++) m = min(m, T[(i + j + LAP / 4) % (LAP / 4)]); S[i] = m; } const Q = S.slice(); for (let i = 0; i <= LAP / 4; i++) { let t = 0; for (let j = -4; j <= 4; j++) t += S[(i + j + LAP / 4) % (LAP / 4)]; Q[i] = t / 9; } return Q; });
export const room = (s, sd) => { const u = lapOf(s) / 4, i = floor(u), T = ROOM[sd < 0 ? 0 : 1]; return T[i] + (T[min(i + 1, LAP / 4)] - T[i]) * (u - i); };
// Sideways places beyond the kerb are drawn in, so land never folds over itself on the inside of a bend
export const squeeze = (s, lat) => { const a = abs(lat); if (a <= 11) return lat; const r = max(room(s, lat) * .95, 13) - 11; return sign(lat) * (11 + r * (1 - exp(-(a - 11) / r))); };
export const tight = s => min(1, max(0, (abs(bend(s)) - .0022) / .003));
// Speeds that suit the road: for traffic, for the car on the title screen, and to work out fair times
const pace = (side, slow, top) => { const V = new Float32Array(LAP + 1); for (let i = 0; i <= LAP; i++) V[i] = min(top, sqrt(side / max(abs(K[i]), 1e-5))); for (let n = 0; n < 2; n++) for (let i = LAP - 1; i >= 0; i--) V[i] = min(V[i], sqrt(V[i + 1] ** 2 + 2 * slow)); for (let i = 0; i < 1; i++) V[LAP] = V[0]; return V; };
const EASY = pace(4.6, 2.2, 60), DEMO = pace(9, 5, 48), RACE = pace(15, 13, 68);
export const easy = s => read(EASY, s), demo = s => read(DEMO, s), race = s => read(RACE, s);
export const fair = (a, b) => { let t = 0; for (let s = a; s < b; s += 4) t += 4 / race(s); return t; };
// The same curve for the shaders: row 0 every 2 m along the road (x, z, heading, curvature), row 1 finds s from z
export function roadPixels() { const n = LAP / 2 + 1, D = new Float32Array(n * 2 * 4); for (let i = 0; i < n; i++) { const j = i * 2; D.set([X[j], Z[j], H[j], K[j]], i * 4); }
  let j = 0; for (let i = 0; i < n; i++) { const z = ZLAP * i / (n - 1); while (j < LAP - 1 && Z[j + 1] < z) j++; D.set([min(j + (z - Z[j]) / max(Z[j + 1] - Z[j], 1e-6), LAP), 0, 0, 0], (n + i) * 4); } return {data: D, width: n, height: 2}; }
export const ROAD_GLSL = `
const float LAP=${LAP.toFixed(1)},XLAP=${XLAP.toFixed(5)},ZLAP=${ZLAP.toFixed(5)};uniform highp sampler2D tRoad;
vec4 roadP(float s){float l=floor(s/LAP),u=(s-l*LAP)*.5,i=min(floor(u),LAP*.5-1.);vec4 p=mix(texelFetch(tRoad,ivec2(int(i),0),0),texelFetch(tRoad,ivec2(int(i)+1,0),0),u-i);return vec4(p.x+l*XLAP,-(p.y+l*ZLAP),p.z,p.w);}
float roadS(float z){float t=-z/ZLAP,l=floor(t),u=(t-l)*LAP*.5,i=min(floor(u),LAP*.5-1.);return l*LAP+mix(texelFetch(tRoad,ivec2(int(i),1),0).x,texelFetch(tRoad,ivec2(int(i)+1,1),0).x,u-i);}
float roadX(float s){return roadP(s).x;}
float roadA(float s){return roadP(s).z;}
vec3 toRoad(vec3 w,out float a){float s=roadS(w.z),la=0.;vec4 p;for(int i=0;i<5;i++){p=roadP(s);vec2 d=w.xz-p.xy;float c=cos(p.z),n=sin(p.z);la=d.x*c+d.y*n;float al=d.x*n-d.y*c;s+=clamp(al/max(1.-p.w*la,.4),-24.,24.);}a=p.z;return vec3(la,w.y,s);}
vec3 onRoad(float s,float lat,float y){vec4 p=roadP(s);return vec3(p.x+lat*cos(p.z),y,p.y+lat*sin(p.z));}
`;
