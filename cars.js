import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {patch as hook, plateTex, tailTex, lampTex} from './look.js';
const patch = (m, o = {}) => hook(m, {car: 1, snow: .85, ...o}); // weather sticks to the car, not to the road
const {BoxGeometry: Box, CylinderGeometry: Cyl} = THREE, PI = Math.PI;
const M4 = new THREE.Matrix4(), E = new THREE.Euler(), sm = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };
const cr = (a, b, c, d, f) => .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3);
const spline = (P, t) => { const x = t * (P.length - 1), i = Math.min(Math.floor(x), P.length - 2), f = x - i, a = P[Math.max(i - 1, 0)], d = P[Math.min(i + 2, P.length - 1)]; return P[i].map((v, k) => cr(a[k], v, P[i + 1][k], d[k], f)); };

// Seen from above, real cars curve inwards at both ends
function bow(g, rear = .17, front = .3) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setZ(i, z - rear * x * x * sm(1, 2, z) + front * x * x * sm(-1, -2, z)); } return g; }
// Smooth body shell through cross sections: [z, half width, bottom, top, shoulder, flat top half width]
export function loft(st, steps = 48, crown = .035, cap = true) {
  const P = [], I = [], K = 21, n = K * 2 + 1;
  for (let r = 0; r <= steps; r++) {
    const [z, w, b, t, s, fl] = spline(st, r / steps);
    const half = [[0, t + crown], [fl * .55, t + crown * .8], [fl, t], [(fl + w) / 2 + .02, t * .72 + s * .28], [w * .975, s], [w, s - (s - b) * .22], [w * .975, s - (s - b) * .6], [w * .9, b]];
    for (let c = -K; c <= K; c++) { const q = spline(half, Math.abs(c) / K); P.push(q[0] * Math.sign(c), q[1], z); }
  }
  for (let r = 0; r < steps; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c, b = a + n; I.push(a, b, a + 1, b, b + 1, a + 1); }
  if (cap) for (const [r, f] of [[0, 1], [steps, 0]]) { // end panels as a fine grid, so they curve smoothly with the body
    const o = P.length / 3, C = 16; for (let k = 0; k <= K; k++) { const q = (r * n + K + k) * 3, x = P[q], y = P[q + 1], z = P[q + 2]; for (let c = 0; c <= C; c++) P.push(x * (c / C * 2 - 1), y, z); }
    for (let k = 0; k < K; k++) for (let c = 0; c < C; c++) { const a = o + k * (C + 1) + c, b = a + C + 1; f ? I.push(a, a + 1, b, a + 1, b + 1, b) : I.push(a, b, a + 1, a + 1, b, b + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); bow(g); g.computeVertexNormals();
  if (g.attributes.normal.getY((steps >> 1) * n + K) < 0) { for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; g.setIndex(I); g.computeVertexNormals(); }
  return g;
}
// A soft-edged bar running across the car, for bumpers, lips and trim
function bar(w, h, d, y, z, tilt = 0, sq = 4) {
  const P = [], I = [], N = 30, M = 20;
  for (let i = 0; i <= N; i++) { const u = i / N * 2 - 1, e = u, k = Math.sqrt(1 - .94 * Math.abs(u) ** 26);
    for (let j = 0; j < M; j++) { const a = j / M * 2 * PI, c = Math.cos(a), s = Math.sin(a), q = (Math.abs(c) ** sq + Math.abs(s) ** sq) ** (-1 / sq), yy = s * q * h / 2 * k, zz = c * q * d / 2 * k; P.push(e * w / 2, y + yy * Math.cos(tilt) - zz * Math.sin(tilt), z + zz * Math.cos(tilt) + yy * Math.sin(tilt)); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; I.push(a, b, a + M, b, b + M, a + M); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); bow(g); g.computeVertexNormals(); return g;
}
// a lamp glass with rounded corners
const pad = (w, h, d, r, x, y, z) => { const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return bow(new THREE.ExtrudeGeometry(s, {depth: d, bevelEnabled: true, bevelSize: .010, bevelThickness: .010, bevelSegments: 3, curveSegments: 6}).translate(x, y, z)); };
// joined planes that keep their picture coordinates; sheetUV shows only the left or right end of a lamp picture
const join2 = a => mergeGeometries(a.map(g => g.index ? g.toNonIndexed() : g));
const sheetUV = (w, h, y, z, x, side) => { const g = new THREE.PlaneGeometry(w, h).translate(x, y, z), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, side < 0 ? u.getX(i) * .145 : 1 - (1 - u.getX(i)) * .145); return g; };
const sheet = (w, h, y, z, x = 0) => bow(new THREE.PlaneGeometry(w, h, 24, 1).translate(x, y, z));
const put = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(M4.makeRotationFromEuler(E.set(rx, ry, rz)).setPosition(x, y, z));
const box = (w, h, d, x, y, z, rx, ry, rz) => put(new Box(w, h, d), x, y, z, rx, ry, rz);
const both = f => [f(-1), f(1)];
const join = a => mergeGeometries(a.map(g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; }));

// ---- Materials
const std = (c, r, m = 0, o = {}) => new THREE.MeshStandardMaterial({color: c, roughness: r, metalness: m, ...o});
const dark = patch(std(0x070808, .7, .1), {snow: .25, spec: .35, sharp: 40, lit: 2}), gloss = patch(std(0x050607, .12, .2), {spec: 14, sharp: 700});
const rubber = patch(std(0x070708, .9), {snow: 0, spec: .2, sharp: 20, lit: 2}), alloy = patch(std(0x70757a, .28, .95), {snow: 0, spec: 5, sharp: 160}), chrome = patch(std(0xaab0b4, .14, 1, {side: 2}), {snow: 0, spec: 9, sharp: 260, lit: 1}), disc = std(0x55585a, .4, .9);
const lensMat = patch(std(0x160303, .10, .0), {snow: .3, spec: 12, sharp: 500, lit: 1.6});
const headMat = new THREE.MeshBasicMaterial({color: new THREE.Color(3, 3.2, 3.4)});
const wells = (z1, z2, y, r) => `{float w1=length(vLp.zy-vec2(${z1.toFixed(3)},${y.toFixed(3)})),w2=length(vLp.zy-vec2(${z2.toFixed(3)},${y.toFixed(3)}));float w=min(w1,w2);if(w<${r.toFixed(3)}&&abs(vLp.x)>.5)discard;gDim*=smoothstep(${(r - .01).toFixed(3)},${(r + .02).toFixed(3)},w)*.8+.2;}`;
// Road film: grime builds up low on the body and behind the wheels
const grime = k => `{float g_=smoothstep(.85,.15,vLp.y)*(.45+.55*fbm(vLp.zy*vec2(3.,9.)+vLp.x));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.04,.034),g_*${k.toFixed(2)});gDim*=mix(.5,1.,smoothstep(.15,.85,vLp.y));}`;
// Paint. Where metal has folded it is scraped through to dark primer and bare edges
const scars = `{float hurt_=0.;for(int i=0;i<3;i++){vec4 d_=uDent[i];if(d_.w>.03)hurt_=max(hurt_,smoothstep(d_.z*1.25,d_.z*.35,length(vLp.xz-d_.xy))*min(d_.w*3.2,1.));}
  if(hurt_>.01){float a_=fbm(vec2(vLp.x*17.+vLp.y*9.,vLp.z*17.-vLp.y*13.)),b_=noise(vec2(vLp.y*95.+a_*4.,(vLp.x+vLp.z)*4.)),c_=noise(vec2((vLp.x+vLp.z)*11.,vLp.y*11.));float raw_=smoothstep(.66,.72,a_+max(hurt_-.55,0.)*.30)*smoothstep(.35,.6,c_)*hurt_,line_=smoothstep(.80,.90,b_+hurt_*.06)*smoothstep(.40,.65,c_)*hurt_;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.030,.028,.027),raw_*.80);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.24),line_*.45);gDim*=1.-.45*raw_-.20*hurt_;}}`;
const paintMat = (color, env, code, o = {}) => { const dent = {value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()]}, m = patch(new THREE.MeshPhysicalMaterial({color, metalness: .45, roughness: .42, clearcoat: 1, clearcoatRoughness: .05, envMap: env, envMapIntensity: 1.25, side: 2, ...o}), {color: code + scars, head: 'uniform vec4 uDent[3];', uniforms: {uDent: dent}, spec: 34, sharp: 1500, lit: 3, bead: 1}); m.userData.dent = dent.value; return m; };
// Cabin: dark glass with painted roof and rear pillars, all on one smooth shell
const cabinMat = (paint, env, z0, z1, pz, px, seen = '') => { const f = x => x.toFixed(4), body = {value: new THREE.Color(paint)}; const m = patch(new THREE.MeshPhysicalMaterial({color: 0x040506, metalness: .1, roughness: .08, clearcoat: 1, clearcoatRoughness: .04, envMap: env, envMapIntensity: 1.5, side: 2}), {
  color: `float e_=fwidth(vLp.x)+fwidth(vLp.z);float roof_=smoothstep(${f(z0)}-e_,${f(z0)}+e_,vLp.z+vLp.x*vLp.x*.25)*(1.-smoothstep(${f(z1)}-e_,${f(z1)}+e_,vLp.z+vLp.x*vLp.x*.12))*smoothstep(.62,.66,vLn.y);
  float pil_=smoothstep(${f(pz)}-e_,${f(pz)}+e_,vLp.z-(vLp.y-1.)*.5)*smoothstep(${f(px)}-e_,${f(px)}+e_,abs(vLp.x)+(vLp.y-1.)*.12);float body_=max(roof_,pil_);
  float rub_=max(seam(roof_-.5,.12),seam(pil_-.5,.12));diffuseColor.rgb=mix(diffuseColor.rgb,uBody,body_);gDim*=1.-rub_*.8;${seen}`, head: 'uniform vec3 uBody;', uniforms: {uBody: body}, spec: 34, sharp: 1500, snowMask: '(.10+.90*body_)'}); m.userData.body = body.value; return m; };
const repaint = (mats, c) => { for (const m of mats) (m.userData.body || m.color).set(c); };

const blobMat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;void main(){float a=smoothstep(1.,.35,abs(u.x))*smoothstep(1.,.62,abs(u.y));gl_FragColor=vec4(0.,0.,0.,a*.9);}'});
function blob(w, l) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.45, l * 1.2), blobMat); m.rotation.x = -PI / 2; m.position.y = .015; m.layers.set(1); return m; }
// Light scattering in the wet air around tail lights
const haloMat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {k: {value: .3}}, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float k;varying vec2 u;void main(){float r=max(0.,1.-length(u));gl_FragColor=vec4(vec3(1.,.02,.012)*k*(r*r*r*.6+pow(r,9.)*.5),1.);}'});
const halo = (w, h, y, z, xs) => new THREE.Mesh(mergeGeometries(xs.map(x => new THREE.PlaneGeometry(w, h).translate(x, y, z))), haloMat.clone());
const tyreCache = {};
function wheels(group, x, zs, r, w, spokes = 10) {
  const c = tyreCache[r + '-' + spokes] ||= (() => {
    const prof = [[.66, -.5], [.9, -.5], [.975, -.42], [1, -.26], [1, .26], [.975, .42], [.9, .5], [.66, .5]].map(p => new THREE.Vector2(p[0] * r, p[1] * w));
    const rr = r * .68, ring = o => put(new THREE.TorusGeometry(rr * .97, .012, 8, 40), o, 0, 0, 0, PI / 2);
    return {tyre: put(new THREE.LatheGeometry(prof, 40), 0, 0, 0, 0, 0, PI / 2), disc: put(new Cyl(r * .46, r * .46, w * .5, 28), 0, 0, 0, 0, 0, PI / 2),
      rim: join([ring(-w * .47), ring(w * .47), put(new Cyl(r * .13, r * .13, w * .9, 16), 0, 0, 0, 0, 0, PI / 2), ...Array.from({length: spokes}, (_, i) => both(s => put(box(.022, rr * .95, spokes > 6 ? .026 : .06, 0, rr * .5, 0, 0, 0, s * .1), 0, 0, 0).translate(s * w * .4, 0, 0).applyMatrix4(new THREE.Matrix4().makeRotationX(i / spokes * 2 * PI)))).flat()])};
  })();
  const out = [];
  for (const z of zs) for (const s of [-1, 1]) { const g = new THREE.Group(); g.add(new THREE.Mesh(c.tyre, rubber), new THREE.Mesh(c.rim, alloy), new THREE.Mesh(c.disc, disc)); g.position.set(s * x, r, z); group.add(g); out.push(g); }
  return out;
}
const wellBox = (x, zs, r) => zs.flatMap(z => both(s => put(new Cyl(r, r, .05, 28), s * (x - .3), r * .92, z, 0, 0, PI / 2)));
const plates = []; const plate = () => plates[Math.random() * 4 | 0] || (plates.push(patch(std(0xffffff, .5, 0, {map: plateTex(), emissive: 0xffffff, emissiveIntensity: .05}), {})), plates.at(-1));

// Behind the front panels: bumper beam, radiator and crossmember, seen only once the nose is crushed
const gutsMat = patch(std(0x5c6063, .45, .7), {snow: 0, spec: 1.5, sharp: 60, lit: 1.6, color: 'diffuseColor.rgb*=.30+.70*step(.35,fract(vLp.y*34.))*step(.2,fract(vLp.x*9.));diffuseColor.rgb*=.5+.6*fbm(vLp.xy*9.);'});
const guts = (half, w, y) => { const m = new THREE.Mesh(join([box(w * 1.25, .10, .06, 0, y, -half + .30), box(w * .80, .34, .05, 0, y + .06, -half + .40), box(w * 1.1, .06, .08, 0, y + .27, -half + .44), ...both(s => box(.07, .09, .62, s * w * .52, y, -half + .62))]), gutsMat); m.userData.firm = .74; return m; };
// Boost flames behind the exhausts
function flames(xs, y, z) {
  const m = new THREE.Mesh(join(xs.map(x => put(new THREE.ConeGeometry(.05, .5, 14, 1, true), 0, 0, 0, PI / 2).translate(x, 0, 0))), new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending, vertexShader: 'varying float z;void main(){z=position.z;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float z;void main(){float t=clamp((z+.25)/.5,0.,1.);gl_FragColor=vec4(mix(vec3(1.2,2.4,5.),vec3(3.,1.1,.35),t)*pow(1.-t,1.6),1.);}'}));
  m.position.set(0, y, z); m.visible = false; return m;
}
const SPORT = {
  coupe: {hull: [[-2.24, .66, .27, .42, .37, .42], [-2.08, .86, .19, .53, .44, .56], [-1.7, .95, .17, .64, .54, .6], [-1.34, .975, .17, .72, .62, .62], [-.8, .915, .16, .775, .64, .64], [0, .885, .16, .8, .65, .66], [.7, .93, .16, .85, .69, .68], [1.32, 1.005, .18, .915, .755, .7], [1.75, .985, .24, .935, .78, .73], [2.12, .93, .36, .915, .78, .76]],
    cab: [[-1.0, .6, .68, .75, .72, .48], [-.35, .67, .7, 1.03, .8, .49], [.2, .675, .7, 1.185, .85, .46], [.75, .65, .7, 1.165, .87, .43], [1.3, .59, .7, 1.03, .88, .41], [1.85, .52, .7, .9, .86, .39]], roof: [.02, .82, .9, .43], pipes: .56, tail: .13, stop: [1.13, 1.0], mirror: -.42},
  super: {hull: [[-2.3, .7, .2, .34, .3, .46], [-2.1, .9, .15, .46, .38, .6], [-1.7, .985, .14, .61, .5, .64], [-1.34, 1.0, .14, .71, .6, .64], [-.8, .93, .13, .74, .6, .62], [0, .9, .13, .8, .62, .62], [.7, .965, .13, .88, .7, .64], [1.32, 1.045, .15, .93, .78, .68], [1.75, 1.03, .22, .93, .8, .74], [2.12, .97, .36, .9, .78, .8]],
    cab: [[-1.35, .58, .6, .69, .67, .46], [-.65, .67, .64, .95, .76, .46], [-.05, .675, .68, 1.11, .82, .42], [.45, .64, .7, 1.11, .86, .38], [1.1, .56, .72, 1.01, .88, .35], [1.9, .46, .74, .9, .86, .32]], roof: [-.2, .5, .62, .37], pipes: .17, tail: .075, stop: [1.075, .62], mirror: -.72, wing: true}};
function sportCar(shape, env) {
  const S = SPORT[shape];
  const car = new THREE.Group(), body = new THREE.Group(), add = (g, m) => { const q = new THREE.Mesh(g, m); body.add(q); return q; }; car.add(body);
  const RED = 0x86090d, side = 'step(.72,abs(vLp.x))';
  const lines = wells(-1.36, 1.36, .345, .4) + `{float s_=${side}*step(.24,vLp.y)*step(vLp.y,.8);float l_=s_*max(seam(vLp.z+.62-vLp.y*.12,.0035),seam(vLp.z-.62+(vLp.y-.5)*.25,.0035));
   l_=max(l_,seam(abs(vLp.x)-.74+vLp.z*.03,.0035)*step(1.25,vLp.z)*step(.8,vLp.y));l_=max(l_,seam(vLp.z-1.22-vLp.x*vLp.x*.1,.0035)*step(.8,vLp.y)*step(abs(vLp.x),.7));l_=max(l_,seam(vLp.y-.66,.0035)*step(1.75,vLp.z));l_=max(l_,seam(vLp.y-.27,.005)*${side});gDim*=1.-.85*l_;}` + grime(.55);
  const paint = paintMat(RED, env, lines), plain = paintMat(RED, env, grime(.4));
  const cabin = cabinMat(RED, env, ...S.roof); add(loft(S.hull, 72), paint); add(loft(S.cab, 40, .03, false), cabin);
  add(join([S.wing ? bar(1.86, .035, .34, 1.2, 1.98, -.1) : bar(1.7, .034, .2, .972, 2.03, -.14), bar(1.86, .3, .2, .545, 2.1, .05, 5), ...both(s => put(new THREE.SphereGeometry(1, 18, 12).scale(.1, .058, .075), s * .955, .87, S.mirror))]), plain);
  add(bar(1.72, .15, .1, .78, 2.12, 0, 6), gloss);
  add(join([bar(1.62, .19, .24, .325, 2.06, -.2, 5), box(1.8, .05, 3.7, 0, .16, 0), ...[-.42, -.21, 0, .21, .42].map(x => box(.016, .1, .2, x, .285, 2.1)), ...wellBox(.95, [-1.36, 1.36], .43), box(1.1, .5, 3.4, 0, .45, 0), ...(S.wing ? both(s => box(.03, .3, .16, s * .56, 1.05, 1.95, -.15)) : []), ...both(s => box(.12, .02, .04, s * .88, .835, S.mirror + .02)), ...both(s => box(.05, .06, 1.9, s * .905, .2, 0))]), dark);
  add(join(both(s => box(.56, .125, .008, 0, 0, 0).translate(0, .57, 2.2)).slice(0, 1)), dark);
  add(new THREE.PlaneGeometry(.46, .1).translate(0, .57, 2.208), plate());
  add(join(both(s => put(new Cyl(.068, .072, .2, 32, 1, true), s * S.pipes, .33, 2.12, PI / 2))), chrome);
  add(join(both(s => put(new THREE.CircleGeometry(.064, 24), s * S.pipes, .33, 2.13))), new THREE.MeshBasicMaterial({color: 0x010101}));
  const tail = new THREE.MeshBasicMaterial({map: tailTex(0), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false}); add(sheet(1.66, S.tail, .78, 2.176), tail);
  const stop = new THREE.MeshBasicMaterial({color: 0x180000}); add(box(.36, .012, .02, 0, ...S.stop), stop);
  add(join(both(s => box(.3, .03, .06, s * .55, .46, -2.12, 0, s * -.3))), headMat);
  add(sheet(.2, .025, .43, 2.215, -.68), new THREE.MeshBasicMaterial({color: 0x2a0303})); add(sheet(.2, .025, .43, 2.215, .68), new THREE.MeshBasicMaterial({color: 0x2a0303}));
  body.add(guts(2.2, .9, .44)); const flame = flames([-S.pipes, S.pipes], .33, 2.42); body.add(flame);
  const hal = halo(1.9, 1.1, .78, 2.3, [-.7, .7]); body.add(hal);
  const w = wheels(car, .85, [-1.36, 1.36], .345, .27); car.add(blob(1.95, 4.4));
  return {group: car, body, halo: hal.material, tail, stop, flame, wheels: w, half: 2.2, w: 1, paint: [paint, plain, cabin]};
}

// Everyday cars from the traffic, set up for the player: the body leans on its wheels and the lights respond
function streetCar(kind, env) {
  const t = trafficCar(kind, env, 0xffffff), car = new THREE.Group(), body = new THREE.Group(), s = SPEC[kind]; car.add(body);
  for (const o of [...t.group.children]) (t.wheels.includes(o) || o.material === blobMat ? car : body).add(o);
  t.wheels.forEach(w => w.children.forEach(c => c.layers.set(0)));
  const x = s.hull.at(-1)[1] * .56, y = s.by - s.bh / 2 + .005, z = s.hull.at(-1)[0];
  const flame = flames([-x, x], y, z + .34); body.add(flame);
  return {group: car, body, halo: t.halo, tail: t.red, stop: t.stop, flame, wheels: t.wheels, half: s.half, w: s.w, paint: t.paint};
}
// top speed m/s, pull m/s2, grip, share of speed kept in a crash; back and up move the camera for bigger cars
// hold: how well it resists bends. snap / bite: how fast it turns in and settles. swing: slide angle. kick: boost pull. shove: how much a side bump throws it
export const GARAGE = {
  coupe: {name: 'Coupe', note: 'Quick, with a loose tail', top: 73, pull: 15, grip: 1.02, kick: 15, shove: 1, lean: 1, tough: .55, back: 0, up: 0},
  super: {name: 'Supercar', note: 'Fastest and sharpest', top: 81, pull: 18.5, grip: 1.24, kick: 17, shove: 1.15, lean: 0.75, tough: .4, back: .1, up: -.05},
  sedan: {name: 'Sedan', note: 'Steady, runs wide if you brake late', top: 68, pull: 13, grip: .96, kick: 14, shove: .9, lean: 1.2, tough: .65, back: .3, up: .15},
  suv: {name: 'SUV', note: 'Heavy, leans, shrugs off a crash', top: 65, pull: 12, grip: .86, kick: 14, shove: .5, lean: 1.6, tough: .85, back: .8, up: .45},
  van: {name: 'Van', note: 'Slow to turn, for a challenge', top: 58, pull: 10, grip: .78, kick: 18, shove: .35, lean: 1.8, tough: .8, back: 1.6, up: .8}};
export const COLORS = {Red: 0x86090d, Orange: 0xa83a06, Yellow: 0xb88a08, Green: 0x0c3a24, Blue: 0x0b2f7a, White: 0xd6d8d6, Silver: 0x7d8488, Black: 0x0b0c0e};
const built = {};
export function playerCar(kind, color, env) {
  const c = built[kind] ||= Object.assign(SPORT[kind] ? sportCar(kind, env) : streetCar(kind, env), {kind, ...GARAGE[kind]}); repaint(c.paint, color); return c;
}

// ---------- Everyday traffic. hull and cab are cross sections from nose to tail; the rest places lamps, glass and trim
const PAINTS = [0xc9ccce, 0xc9ccce, 0x8a9094, 0x6d7276, 0x2c3034, 0x101214, 0x101214, 0x16243a, 0x5a0f16, 0xe4e4df, 0xe4e4df, 0x26352c, 0x57493a];
const SPEC = {
  sedan: {half: 2.37, w: .935, wx: .805, zs: [-1.42, 1.43], r: .335, y: .335, ty: .855, tw: 1.55, th: .17, tz: 2.335, lamp: [0, 1, 3], roof: [-.18, 1.02, 1.12, .485], glass: [1.02, 1.86],
    hull: [[-2.37, .60, .32, .56, .49, .42], [-2.24, .80, .23, .68, .58, .57], [-1.95, .90, .20, .765, .665, .62], [-1.42, .930, .2, .845, .745, .66], [-.95, .918, .2, .905, .80, .69], [0, .912, .2, .95, .84, .71], [.9, .920, .2, .985, .875, .72], [1.43, .935, .22, 1.015, .90, .72], [1.9, .920, .25, 1.035, .915, .71], [2.2, .895, .31, 1.03, .905, .69], [2.33, .87, .39, 1.0, .885, .67]],
    cab: [[-1.22, .64, .80, .905, .875, .55], [-.55, .715, .82, 1.28, .985, .55], [.12, .735, .84, 1.445, 1.015, .56], [.78, .725, .86, 1.43, 1.015, .55], [1.35, .675, .88, 1.275, 1.01, .53], [1.98, .60, .9, 1.04, .985, .5]], by: .52, bh: .34, py: .795, third: [1.20, 1.62], handle: [.10, 1.02], handleY: .80},
  hatch: {half: 2.04, w: .885, wx: .765, zs: [-1.28, 1.30], r: .315, y: .315, ty: .90, tw: 1.53, th: .20, tz: 2.02, lamp: [1, 4, 3], roof: [-.12, 1.50, 1.42, .52], glass: [1.52, 1.93], lip: [1.06, 1.415, 1.60],
    hull: [[-2.04, .60, .33, .60, .52, .42], [-1.92, .77, .24, .715, .61, .56], [-1.6, .855, .21, .80, .70, .60], [-1.28, .885, .2, .855, .755, .63], [-.8, .872, .2, .91, .81, .66], [.1, .866, .2, .955, .85, .68], [.9, .875, .21, .985, .88, .69], [1.30, .890, .23, 1.0, .90, .69], [1.7, .875, .27, 1.005, .905, .68], [1.95, .850, .34, .985, .89, .67], [2.02, .83, .40, .96, .88, .66]],
    cab: [[-1.12, .62, .80, .90, .87, .53], [-.5, .70, .82, 1.27, .985, .55], [.1, .715, .84, 1.455, 1.02, .57], [.9, .71, .86, 1.45, 1.02, .565], [1.5, .685, .88, 1.38, 1.01, .55], [1.82, .655, .90, 1.16, 1.0, .53], [1.97, .63, .90, .985, .965, .52]], by: .54, bh: .36, py: .56, third: [1.415, 1.70], handle: [.12, .98], handleY: .79},
  estate: {half: 2.40, w: .925, wx: .80, zs: [-1.42, 1.43], r: .335, y: .335, ty: .90, tw: 1.58, th: .19, tz: 2.375, lamp: [0, 3], roof: [-.18, 1.86, 1.80, .53], glass: [1.90, 2.28], lip: [1.12, 1.405, 1.96], rails: [-.15, 1.65, 1.455, .575],
    hull: [[-2.40, .60, .32, .56, .49, .42], [-2.26, .80, .23, .68, .58, .57], [-1.95, .89, .20, .765, .665, .62], [-1.42, .920, .2, .845, .745, .66], [-.95, .908, .2, .905, .80, .69], [0, .905, .2, .95, .84, .71], [.9, .912, .2, .98, .87, .72], [1.43, .925, .22, 1.0, .89, .72], [1.95, .912, .25, 1.01, .90, .71], [2.27, .885, .32, .995, .89, .69], [2.37, .865, .40, .965, .875, .68]],
    cab: [[-1.22, .64, .80, .905, .875, .55], [-.55, .715, .82, 1.28, .985, .55], [.12, .735, .84, 1.45, 1.015, .57], [.95, .73, .86, 1.455, 1.02, .57], [1.75, .71, .88, 1.415, 1.02, .56], [2.10, .685, .90, 1.24, 1.0, .545], [2.31, .655, .90, .985, .965, .53]], by: .54, bh: .36, py: .57, third: [1.42, 2.09], handle: [.10, 1.04], handleY: .80},
  suv: {half: 2.35, w: .965, wx: .83, zs: [-1.42, 1.42], r: .385, y: .385, ty: 1.075, tw: 1.65, th: .19, tz: 2.31, lamp: [0, 1, 3], roof: [-.05, 1.72, 1.60, .56], glass: [1.76, 2.17], clad: true, lip: [1.20, 1.640, 1.80], rails: [-.1, 1.55, 1.715, .62],
    hull: [[-2.35, .66, .40, .76, .64, .48], [-2.2, .85, .33, .90, .74, .62], [-1.85, .935, .29, .985, .83, .68], [-1.42, .960, .28, 1.035, .885, .71], [-.8, .948, .28, 1.075, .93, .73], [.3, .945, .28, 1.115, .97, .755], [1.0, .950, .28, 1.145, 1.0, .76], [1.42, .965, .29, 1.165, 1.02, .76], [1.95, .945, .33, 1.17, 1.02, .75], [2.22, .920, .40, 1.15, 1.005, .73], [2.31, .90, .47, 1.12, .985, .72]],
    cab: [[-1.12, .67, .96, 1.065, 1.03, .56], [-.45, .755, .98, 1.50, 1.17, .59], [.3, .775, 1.0, 1.70, 1.20, .625], [1.1, .77, 1.02, 1.70, 1.20, .62], [1.72, .74, 1.04, 1.61, 1.19, .60], [2.04, .705, 1.06, 1.36, 1.17, .58], [2.25, .675, 1.06, 1.145, 1.12, .565]], by: .66, bh: .40, py: .74, third: [1.665, 1.95], handle: [.12, 1.02], handleY: .92},
  van: {half: 2.60, w: .985, wx: .85, zs: [-1.68, 1.62], r: .35, y: .35, ty: 1.02, tw: 1.93, th: .50, tz: 2.585, lamp: [2],
    hull: [[-2.56, .74, .34, .84, .70, .58], [-2.42, .89, .27, 1.02, .80, .68], [-2.05, .95, .25, 1.17, .96, .72], [-1.62, .972, .24, 1.70, 1.10, .74], [-1.05, .982, .24, 2.06, 1.42, .80], [-.3, .985, .24, 2.16, 1.70, .83], [1.2, .985, .24, 2.18, 1.74, .84], [2.35, .975, .27, 2.17, 1.74, .84], [2.55, .96, .31, 2.13, 1.70, .83]], by: .47, bh: .28, py: .64, third: [2.105, 2.52], handle: [-.85, -.85], handleY: 1.02}};
let geo, tails; const amber = () => new THREE.MeshBasicMaterial({color: new THREE.Color(0, 0, 0), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false});
// Lamps: red channel glows all the time, green channel only under braking
const lampMat = style => { const m = new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: 2, uniforms: {map: {value: tails[style] ||= lampTex(style)}, on: {value: 1}, brake: {value: 0}, dead: {value: 0}}, vertexShader: 'varying vec2 u;varying float d;void main(){u=uv;vec4 p=modelViewMatrix*vec4(position,1.);d=-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform sampler2D map;uniform float on,brake,dead;varying vec2 u;varying float d;void main(){vec2 t=texture2D(map,u).rg;vec2 c=floor(u*vec2(34.,3.));if(dead>0.&&fract(sin(dot(c,vec2(127.1,311.7)))*43758.5)<dead)t*=.04;float far=1.+smoothstep(20.,120.,d)*1.6;gl_FragColor=vec4((vec3(1.,.020,.010)*t.r*t.r*(2.3+1.2*brake)+vec3(1.,.035,.018)*t.g*t.g*brake*7.)*on*far,1.);}'}); return m; };
// What you see through dark glass from behind: headrests, the driver, light from the road ahead, and heater wires
const people = (top, n) => `{float pane_=(1.-body_)*smoothstep(.12,.45,vLn.z);if(pane_>.01){vec2 q_=vec2(vLp.x,vLp.y-${top.toFixed(3)});float s_=0.;for(int i=0;i<3;i++){float x_=float(i)*.46-.46;if(i==1)x_=0.;vec2 a_=abs(q_-vec2(x_,-.02))-vec2(.085,.055);s_=max(s_,1.-smoothstep(.0,.035,length(max(a_,0.))-.02));}
  s_=max(s_,1.-smoothstep(.098,.112,length((q_-vec2(-.37,.115))*vec2(1.,.82))));s_=max(s_,1.-smoothstep(.02,.05,length(max(abs(q_-vec2(-.37,-.08))-vec2(.20,.07),0.))));${n ? 's_=max(s_,1.-smoothstep(.092,.106,length((q_-vec2(.38,.095))*vec2(1.,.82))));' : ''}s_=max(s_,1.-smoothstep(-.17,-.13,q_.y));
  totalEmissiveRadiance+=vec3(.017,.019,.024)*pane_*(1.-s_)*smoothstep(.34,.05,q_.y);diffuseColor.rgb+=vec3(.020,.012,.006)*pane_*seam(mod(q_.y,.048)-.024,.0022)*step(abs(vLp.x),.50);}}`;
const poolMat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {k: {value: 1}}, vertexShader: 'varying vec2 u;void main(){u=vec2(uv.x*2.-1.,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;void main(){float y=1.-u.y,w=.20+.55*y;float a=(exp(-pow((u.x-.16)/w,2.)*3.)+exp(-pow((u.x+.16)/w,2.)*3.))*smoothstep(0.,.10,y)*pow(max(1.-y,0.),1.7);gl_FragColor=vec4(vec3(.92,.96,1.)*a*.055,1.);}'});
export function trafficCar(kind, env, tint) {
  tails ||= {}; geo ||= {}; tails[5] ||= lampTex(5); const pickOne = a => a[Math.random() * a.length | 0];
  const g = new THREE.Group(), add = (a, m) => { const q = new THREE.Mesh(a, m); g.add(q); return q; }, blink = amber();
  // lights(brake 0 to 1, blinker on, dt): shared by every kind
  const lights = (red, stop, hal, base) => function (b, on, dt) { const D = this.dents, broken = D && [...D.values()].some(d => d.dz < 0 && d.depth > .13); this.sick = broken ? (this.sick || 0) + dt : 0; const k = !broken ? 1 : this.sick < .8 ? (Math.random() < .45 ? 1 : .08) : .62; red.uniforms.dead.value = broken ? .36 : 0; red.uniforms.on.value = k; red.uniforms.brake.value = b; stop.color.setRGB((.10 + b * 5) * k, 0, 0); hal.uniforms.k.value = (base + b * .20) * k; const a = on ? 1 : 0, c = blink.color.r + (a * 6 - blink.color.r) * Math.min(1, dt * 22); blink.color.setRGB(c, c * .36, 0); };
  if (kind === 'truck') {
    const G = geo.truck ||= {box: box(2.46, 2.76, 7.4, 0, 2.30, .5), cab: loft([[-5.45, 1.0, .5, 1.5, 1.2, .9], [-5.36, 1.12, .46, 2.3, 1.7, .98], [-5.15, 1.18, .46, 2.85, 2.2, 1.04], [-4.4, 1.2, .5, 3.1, 2.55, 1.06], [-3.5, 1.2, .5, 3.25, 2.6, 1.06]], 24),
      dark: join([box(1.05, .26, 9, 0, .80, -.5), box(2.30, .13, .10, 0, .52, 4.10), ...both(s => box(.09, .42, .08, s * .78, .72, 4.02)), ...both(s => box(.52, .62, .025, s * .95, .50, 3.92)), ...both(s => box(.03, .46, 3.3, s * 1.17, .74, -.7)), box(2.46, .16, .10, 0, .99, 4.17), ...both(s => box(.42, .30, .10, s * .98, .77, 4.12)), box(.60, .16, .03, 0, .77, 4.12), ...both(s => put(new THREE.SphereGeometry(1, 12, 8).scale(.07, .24, .13), s * 1.36, 2.3, -5.1))]),
      metal: join([...[-.66, -.22, .22, .66].map(x => put(new Cyl(.017, .017, 2.5, 10), x, 2.28, 4.255)), ...[-.66, -.22, .22, .66].flatMap(x => [1.25, 1.75, 3.35].map(y => box(.13, .045, .04, x, y, 4.245))), ...[-.66, .22].flatMap(x => [box(.30, .035, .035, x + .14, 1.52, 4.275)]), ...both(s => box(.055, 2.76, .05, s * 1.205, 2.30, 4.215)), box(2.46, .07, .05, 0, 3.65, 4.215), ...both(s => [1.35, 2.3, 3.25].map(y => box(.05, .16, .09, s * 1.215, y, 4.20))).flat()]),
      tail: join2([-1, 1].map(s => new THREE.PlaneGeometry(.40, .26).translate(s * .98, .77, 4.178))), amber: join([-1, 1].map(s => box(.07, .20, .01, s * 1.13, .77, 4.186))), marks: join([-1.1, -.18, 0, .18, 1.1].map(x => box(.08, .035, .03, x, 3.63, 4.25))), side: join(both(s => [-2.6, -.9, .8, 2.5, 3.9].map(z => box(.02, .05, .10, s * 1.24, .98, z))).flat()), tape: new THREE.PlaneGeometry(2.3, .09).translate(0, 1.0, 4.228)};
    const col = pickOne([0xd8d8d4, 0xc7c5bb, 0x35506e, 0x8c2a22, 0xe6e4dc]), band = pickOne(['.05,.16,.38', '.42,.06,.04', '.03,.22,.14', '.50,.26,.02']);
    add(G.box, patch(std(col, .55, .15, {envMap: env, envMapIntensity: .5}), {color: `{float bk_=step(4.15,vLp.z);float d_=max(seam(mod(vLp.z+.3,.62)-.31,.006)*step(1.2,abs(vLp.x)),seam(vLp.x,.010)*bk_);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(${band}),(1.-bk_)*smoothstep(.02,0.,abs(vLp.y-1.75-vLp.z*.10)-.30)*.9);diffuseColor.rgb*=1.-.75*d_;diffuseColor.rgb*=1.-.35*bk_*seam(abs(vLp.x)-1.10,.02);
      float g_=fbm(vec2(vLp.x*2.+vLp.z,vLp.y*1.1))*.55+smoothstep(2.5,.9,vLp.y)*.50+.35*fbm(vec2((vLp.x+vLp.z)*9.,vLp.y*.6));float hand_=bk_*exp(-pow((vLp.y-1.55)*2.2,2.))*exp(-pow((abs(vLp.x)-.25)*3.,2.));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.052,.043),clamp(g_*.58-hand_*.3,0.,.8));}`, spec: 3, sharp: 40}));
    add(G.cab, paintMat(col, env, grime(.6))); add(G.dark, dark); add(G.metal, disc); const red = add(G.tail, lampMat(5)).material; const stop = add(G.marks, new THREE.MeshBasicMaterial({color: new THREE.Color(1.6, .03, .02)})).material; add(G.side, new THREE.MeshBasicMaterial({color: new THREE.Color(1.5, .55, .04)})); add(G.amber, blink);
    add(G.tape, patch(std(0xffffff, .4), {spec: 6, sharp: 60, lit: 3, color: 'diffuseColor.rgb=mix(vec3(.60,.012,.01),vec3(.62),step(.5,fract(vLp.x*2.1739+.25)));'})); add(new THREE.PlaneGeometry(.50, .11).translate(0, .77, 4.142), plate());
    const hal = halo(1.0, .8, .78, 4.3, [-.98, .98]); g.add(hal); const wh = wheels(g, 1, [-4.3, 2.1, 3.25], .5, .34, 6); wh.forEach(q => q.children.forEach(c => c.layers.set(1))); g.add(blob(2.5, 9.6)); const pool = add(geo.poolT ||= new THREE.PlaneGeometry(7, 20).rotateX(-PI / 2).translate(0, .025, -15.6), poolMat); pool.layers.set(1); pool.userData.stay = 1;
    return {group: g, main: g.children.filter(o => [G.box, G.cab, G.dark, G.tail].includes(o.geometry)), half: 5.0, w: 1.23, wheels: wh, red, kind, stop, lights: lights(red, stop, hal.material, .13)};
  }
  const s = SPEC[kind], end = s.hull.at(-1)[0], W = s.hull.at(-1)[1] * 2, van = kind === 'van', suv = kind === 'suv', back0 = s.tz;
  const G = geo[kind] ||= (() => { const lampW = van ? .27 : s.tw * .30, side = s.tw / 2;
    return {hull: loft(s.hull, 56), cab: s.cab && loft(s.cab, 40, .03, false), bump: bar(W + .07, s.bh, .20, s.by, end - .03, .04, 5),
      low: join([bar(W - .12, .15, .20, s.by - s.bh / 2 - .015, end - .03, -.12, 4), box(1.6, .06, s.half * 1.7, 0, .24, 0), ...wellBox(s.w, s.zs, s.r + .07), box(1.05, .5, s.half * 1.5, 0, .5, 0), box(.60, .17, .03, 0, s.py, back0 + (s.py > s.by + .1 ? .012 : .085)), ...[-.30, -.10, .10, .30].map(x => box(.012, .07, .10, x, s.by - s.bh / 2 + .005, end + .015)), ...(s.clad ? both(q => box(.03, .15, 2.0, q * (s.w - .012), .36, 0)) : []), ...(s.clad ? [bar(W + .09, .17, .22, s.by - s.bh / 2 + .05, end - .02, 0, 5)] : []), ...both(q => box(.10, .025, .05, q * (s.w - .10), s.handleY + .18, -.72 + (van ? -.75 : 0)))]),
      trim: join([...both(q => [...new Set(s.handle)].map(z => box(.022, .026, .19, q * (s.w - .012), s.handleY, z))).flat(), box(.13, .035, .012, 0, van ? 1.30 : s.ty + (kind === 'sedan' ? .055 : .11), back0 + .022), box(.17, .014, .010, -side * .62, s.ty - s.th / 2 - .045, back0 + .016), ...(van ? [box(.05, .16, .04, .06, 1.12, end + .02)] : [bar(.52, .018, .03, s.py + .098, back0 + (s.py > s.by + .1 ? .02 : .09), 0, 6)]), ...(s.rails ? both(q => { const [a, b, y, x] = s.rails; return join([box(.032, .024, b - a, q * x, y, (a + b) / 2), box(.032, .06, .07, q * x, y - .03, a + .05), box(.032, .06, .07, q * x, y - .03, b - .05)]); }) : [])]),
      mirror: join(both(q => put(new THREE.SphereGeometry(1, 16, 10).scale(van ? .09 : .11, van ? .15 : .075, .085), q * (s.w + .055), s.handleY + .20, -.76 + (van ? -.75 : 0)))), fin: van ? null : put(new THREE.ConeGeometry(.032, .085, 8).scale(1, 1, 2.6), 0, (kind === 'suv' ? 1.755 : 1.475), s.roof[1] - .22, -.35),
      lip: s.lip && bar(s.lip[0], .035, .20, s.lip[1], s.lip[2], -.10, 5), lens: van ? join(both(q => pad(lampW, s.th + .02, .05, .03, q * (side - lampW / 2), s.ty, s.tz - .052))) : join(both(q => pad(s.tw * .315, s.th + .012, .06, .035, q * (side - s.tw * .152), s.ty, s.tz - .052))), lensAll: van ? null : join([...both(q => pad(s.tw * .275, s.th + .012, .06, .035, q * (side - s.tw * .132), s.ty, s.tz - .052)), pad(s.tw * .55, s.th * .42, .05, .02, 0, s.ty + s.th * .06, s.tz - .048)]), tail: van ? join2(both(q => sheetUV(lampW, s.th, s.ty, s.tz + .024, q * (side - lampW / 2), q))) : sheet(s.tw, s.th, s.ty, s.tz + .024),
      amber: join(both(q => box(van ? .16 : s.tw * .085, van ? .05 : .030, .012, q * (van ? side - lampW / 2 : side - s.tw * .075), s.ty - (van ? s.th / 2 - .06 : s.th * .30), s.tz + (van ? .026 : .016)))), refl: join(both(q => pad(.19, .034, .012, .008, q * (W / 2 - .26), s.by - s.bh / 2 + .085, end + .058))), plate: new THREE.PlaneGeometry(.50, .11).translate(0, s.py, back0 + (s.py > s.by + .1 ? .030 : .104)), glowP: new THREE.PlaneGeometry(.50, .14).translate(0, s.py + .01, back0 + (s.py > s.by + .1 ? .034 : .108)),
      head: join(both(q => box(.32, .075, .05, q * (s.w - .32), suv ? .80 : van ? .82 : .635, -s.half + .14, 0, q * -.25))), wiper: van || kind === 'sedan' ? null : box(.42, .012, .018, .10, s.glass[0] > 0 ? (suv ? 1.21 : 1.045) : 1, s.tz - (suv ? .045 : .035), 0, 0, .10), pipes: join(both(q => put(new Cyl(.034, .036, .12, 16, 1, true), q * W * .28, s.by - s.bh / 2 + .005, end + .015, PI / 2))),
      win: van && join(both(q => box(.70, .56, .02, q * .40, 1.62, end + .002)).concat(both(q => box(.02, .44, .70, q * .966, 1.50, -1.08)))), third: box(kind === 'van' ? .30 : .24, .018, .02, 0, ...s.third)}; })();
  const col = tint ?? (van ? pickOne([0xe4e4df, 0xe4e4df, 0xc9ccce, 0x2b3a4a, 0x8a1c14]) : pickOne(PAINTS)), style = pickOne(s.lamp);
  const back = van ? 'max(seam(vLp.x,.006)*step(2.35,vLp.z)*step(.55,vLp.y),max(seam(abs(vLp.x)-.80,.005)*step(2.35,vLp.z),seam(vLp.y-.60,.004)*step(2.35,vLp.z)))' : kind === 'sedan' ? 'max(seam(vLp.y-.665,.004)*step(2.0,vLp.z),max(seam(abs(vLp.x)-.70,.004)*step(1.95,vLp.z)*step(.665,vLp.y),seam(vLp.z-1.99-vLp.x*vLp.x*.06,.004)*step(.95,vLp.y)*step(abs(vLp.x),.70)))' : `max(seam(abs(vLp.x)-.755,.0045)*step(${(end - .32).toFixed(2)},vLp.z)*step(${(s.by + .12).toFixed(2)},vLp.y),seam(vLp.y-${(s.by + .14).toFixed(2)},.0045)*step(${(end - .32).toFixed(2)},vLp.z)*step(abs(vLp.x),.755))`;
  const [d1, d2] = van ? [-1.65, -.62] : [-.92, 1.04 + (kind === 'hatch' ? -.12 : 0)];
  const code = wells(s.zs[0], s.zs[1], s.y, s.r + .058) + `{float sd_=step(.7,abs(vLp.x))*step(.3,vLp.y);float l_=sd_*max(max(seam(vLp.z-(${d1.toFixed(2)})-(vLp.y-.6)*.10,.0055),seam(vLp.z-.13,.0055)*${van ? '0.' : '1.'}),seam(vLp.z-(${d2.toFixed(2)})+max(0.,.62-vLp.y)*.55,.0055));l_=max(l_,sd_*seam(vLp.y-.335,.006)*step(abs(vLp.z),1.0));l_=max(l_,sd_*seam(length((vLp.zy-vec2(${(s.zs[1] - .02).toFixed(2)},${(s.handleY + .02).toFixed(2)}))*vec2(1.,1.15))-.085,.0035)*step(0.,vLp.x));l_=max(l_,${back});gDim*=1.-.85*l_;gDim*=mix(.22,1.,smoothstep(.29,.31,vLp.y));
    float cr_=abs(vLp.y-${(s.handleY - .035).toFixed(3)}-vLp.z*.018);diffuseColor.rgb*=1.+.10*sd_*exp(-cr_*cr_*900.);${s.clad ? 'float cw_=min(length(vLp.zy-vec2(' + s.zs[0] + ',' + s.y + ')),length(vLp.zy-vec2(' + s.zs[1] + ',' + s.y + ')));float cl_=max(smoothstep(.53,.52,cw_)*step(.6,abs(vLp.x)),smoothstep(.46,.45,vLp.y));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.010),cl_);' : ''}}` + grime(.75);
  const dull = {clearcoat: .72, clearcoatRoughness: .11, roughness: .5}, paint = [add(G.hull, paintMat(col, env, code, dull)).material]; if (G.cab) { const m = cabinMat(col, env, ...s.roof, people(s.glass[0] > 1.5 && !suv ? 1.13 : suv ? 1.34 : 1.10, Math.random() < .4)); paint.push(add(G.cab, m).material); } if (G.win) add(G.win, gloss);
  paint.push(add(G.bump, paintMat(col, env, grime(.75), dull)).material); const mir = paintMat(Math.random() < .3 ? 0x050506 : col, env, ''); add(G.mirror, mir); if (mir.color.getHex() !== 0x050506) paint.push(mir); if (G.lip) paint.push(add(G.lip, paintMat(col, env, '')).material); if (G.fin) add(G.fin, dark); if (G.wiper) add(G.wiper, dark);
  g.add(guts(s.half, s.w, van ? .55 : suv ? .62 : .48)); add(G.low, dark); add(style === 0 && G.lensAll ? G.lensAll : G.lens, lensMat); add(G.trim, chrome); add(G.pipes, chrome); add(G.refl, new THREE.MeshBasicMaterial({color: 0x3a0504})); const red = add(G.tail, lampMat(style)).material; add(G.amber, blink); add(G.plate, plate()); add(G.glowP, new THREE.MeshBasicMaterial({color: 0x14130f, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false})); add(G.head, headMat); const stop = add(G.third, new THREE.MeshBasicMaterial({color: 0x300303})).material;
  const hal = halo(1.5, .9, s.ty, s.tz + .08, [-s.tw * .4, s.tw * .4]); g.add(hal); const wh = wheels(g, s.wx, s.zs, s.r, .225, pickOne([5, 7, 10])); wh.forEach(q => q.children.forEach(c => c.layers.set(1))); g.add(blob(s.w * 2, s.half * 2)); if (tint == null) { const pool = add(geo.pool ||= new THREE.PlaneGeometry(6, 17).rotateX(-PI / 2).translate(0, .025, -10.6), poolMat); pool.layers.set(1); pool.userData.stay = 1; }
  return {group: g, main: g.children.filter(o => [G.hull, G.cab, G.bump, G.low, G.tail].includes(o.geometry)), half: s.half, w: s.w, wheels: wh, red, kind, paint, stop, halo: hal.material, lights: lights(red, stop, hal.material, .15)};
}

// ---------- Bent metal. A dent is where (x, z), which way it was pushed (dx, dz), how deep and how wide; the panels fold up over the crumple zone behind it
const keep = o => o.isMesh && o.geometry?.attributes.position && !o.userData.stay;
const still = car => { const out = [], skip = new Set(car.wheels); (function walk(o) { if (skip.has(o)) return; if (keep(o) && o.material !== blobMat && !(o.material.uniforms?.k) && !o.material.uniforms?.keepShape && o !== car.flame) out.push(o); o.children.forEach(walk); })(car.group); return out; };
const h2 = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const rough = (a, b) => { const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j; return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v; };
export function crumple(car, dents) {
  car.whole ||= new Map(); const worst = [...dents].sort((a, b) => b.depth - a.depth).slice(0, 3);
  for (const m of still(car)) {
    m.material.userData.dent?.forEach((v, i) => { const d = worst[i]; d ? v.set(d.x + d.dx * d.depth, d.z + d.dz * d.depth, d.wide + .35 + d.depth, d.depth) : v.set(0, 0, 0, 0); });
    if (!car.whole.has(m)) { car.whole.set(m, m.geometry); m.geometry = m.geometry.clone(); }
    const from = car.whole.get(m).attributes.position, to = m.geometry.attributes.position; let moved = false;
    for (let i = 0; i < from.count; i++) { let x = from.getX(i), y = from.getY(i), z = from.getZ(i); const x0 = x, z0 = z;
      for (const d of dents) { const L = Math.max(.55, d.depth * 2.4), q = (x0 - d.x) * d.dx + (z0 - d.z) * d.dz; if (q > L) continue; const t = Math.abs((x0 - d.x) * -d.dz + (z0 - d.z) * d.dx), f = 1 - sm(d.wide, d.wide + .38, t); if (f <= 0) continue;
        const k = Math.min(1 - Math.max(q, 0) / L, 1), hi = (1 - .55 * sm(.95, 1.45, y)) * (m.userData.firm || 1), n = rough(x0 * 7.3 + y * 5.1, z0 * 7.3 - y * 6.7) - .5, a = d.depth * f * hi * (Math.pow(k, 1.15) + n * .62 * Math.sin(Math.PI * Math.min(k * 1.02, 1)));
        x += d.dx * a; z += d.dz * a; if (y > .5) y += d.depth * f * hi * .24 * Math.sin(Math.PI * k) * (.6 + n); else y -= d.depth * f * .10 * k; moved = true; }
      to.setXYZ(i, x, y, z); }
    if (moved) { to.needsUpdate = true; if (m.geometry.index) m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere(); } }
  car.wheels.forEach(w => { w.userData.home ||= w.position.clone(); let a = 0, b = 0, turn = 0; for (const d of dents) { const near = Math.hypot(w.userData.home.x - d.x, w.userData.home.z - d.z), k = d.depth * (1 - sm(.3, 1.5, near)); a += d.dx * k * .55; b += d.dz * k * .55; turn += k * .5 * Math.sign(w.userData.home.x - d.x || 1); } w.position.set(w.userData.home.x + a, w.userData.home.y, w.userData.home.z + b); w.userData.toe = turn; });
}
export function mend(car) { if (!car.whole) return; for (const [m, g] of car.whole) { m.geometry.dispose(); m.geometry = g; m.material.userData.dent?.forEach(v => v.set(0, 0, 0, 0)); } car.whole = null; car.wheels.forEach(w => { if (w.userData.home) w.position.copy(w.userData.home); w.userData.toe = 0; w.rotation.y = 0; }); }
