import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as S from './shaders.js';
import {playerCar, trafficCar, GARAGE, COLORS, crumple, mend} from './cars.js';
import {body, Contact, wall, tyres, move, drift, overlap, STEP} from './crash.js';
import {patch, ROAD, STREAK, WX, weatherClock, exitTex, sosTex, laneTex, nameTex, frondTex, scrubTex, grassTex} from './look.js';
import {makeWeather, MODES} from './weather.js';
import {TIMES, SPAN, skyVert, skyLook, skyMaker} from './sky.js';
import {makeTracks, CLOCK} from './tracks.js';
import {FEEL, rig, drive} from './drive.js';
import * as road from './road.js';
import {heading, bend, cx, cz, LAP, TUN, lapOf, squeeze} from './road.js';
import * as music from './music.js';
import {startSound, engineSound, whoosh, crashSound, scrapeSound, chime, toggleMute, ambience, thunder, ambienceLevel, sleepSound, debugAmbience} from './sound.js';

const $ = id => document.getElementById(id), {sin, cos, abs, min, max, exp, floor, random, PI} = Math;
const clamp = (v, a, b) => min(max(v, a), b), ease = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- The road: a curve measured by distance travelled (s) and sideways offset (lat)
const LANES = [-5.4, -1.8, 1.8, 5.4], CHUNK = 120, CHUNKS = 9, CHECK = 1600;
function at(s, lat, y, v = new THREE.Vector3()) { const a = heading(s); lat = squeeze(s, lat); return v.set(cx(s) + lat * cos(a), y, cz(s) + lat * sin(a)); }
const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const rnd = n => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };

// ---------- Renderer
const renderer = new THREE.WebGLRenderer({antialias: false, powerPreference: 'high-performance'});
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.75;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), FOG = new THREE.Color(.022, .031, .040);
scene.fog = new THREE.FogExp2(FOG, .0019);
const cam = new THREE.PerspectiveCamera(58, 1, .3, 5000); cam.layers.enable(1);
const eye = new THREE.PerspectiveCamera(58, 1, .3, 5000); // the mirrored camera sees layer 0 only
const mirrorRaw = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)}), mirror = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter});
const U = {tM: {value: mirror.texture}, uCar: {value: new THREE.Vector3()}, uDir: {value: new THREE.Vector3()}, uFog: {value: FOG}, uCam: {value: new THREE.Vector3()}, uT: {value: 0}, uBrake: {value: 0}, uFlow: {value: 0}, uSmear: {value: 0}, uVel: {value: new THREE.Vector3()}, uSc: {value: 0}, ...ROAD, ...WX};

// Only the 3D scene gets multisampling; doing it for every effect as well would double the cost of a frame
const shotRT = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, samples: 4});
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false}));
const speed = new ShaderPass(S.speedPass); { const r = speed.render.bind(speed); speed.render = (a, w, b, d, m) => r(a, w, wx.out, d, m); } composer.addPass(speed); // reads the scene after the weather is drawn into it
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .3, .8, 1.1); composer.addPass(bloom); composer.addPass(new OutputPass());
for (const m of bloom.separableBlurMaterials) { // the stock blur stops short and leaves square glows; use a full bell curve
  const c = m.uniforms.gaussianCoefficients.value, n = c.length, g = c.map((_, i) => Math.exp(-.5 * (i / (n / 2.7)) ** 2)), sum = g.reduce((t, x, i) => t + (i ? 2 * x : x), 0); g.forEach((x, i) => c[i] = x / sum); }
const crisp = new ShaderPass(S.crispPass); composer.addPass(crisp); // sharpens and scales up to the full resolution of the screen
// share of the screen's pixels per side, edge smoothing samples, mirror sharpness
const LEVELS = {auto: [.8, 4, .58], low: [.4, 2, .35], medium: [.65, 4, .5], high: [.82, 4, .62], ultra: [1, 4, .75]};
let level = 'auto', quality = LEVELS.auto[0];
function resize() {
  const w = innerWidth || 1, h = innerHeight || 1, dpr = devicePixelRatio, full = min(dpr, 2), [, smooth, wet] = LEVELS[level];
  const pr = quality * (dpr >= 1.5 ? full : dpr * 1.4), W = max(2, w * pr | 0), H = max(2, h * pr | 0); // ordinary screens need a larger share to look clean
  renderer.setPixelRatio(level === 'low' ? min(full, pr * 1.4) : full); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h); bloom.setSize(W / 2, H / 2); // glows are soft, half detail is plenty
  if (shotRT.samples !== smooth) { shotRT.samples = smooth; shotRT.dispose(); } shotRT.setSize(W, H); wx.size(W, H);
  for (const m of [mirrorRaw, mirror]) m.setSize(max(2, W * wet | 0), max(2, H * wet | 0)); crisp.uniforms.uPx.value.set(1 / W, 1 / H); crisp.uniforms.uAsp.value = w / h; cam.aspect = w / h;
}
addEventListener('resize', resize);
const wx = makeWeather({renderer, cam, U, shotRT, calm});

// ---------- Light
const hemi = new THREE.HemisphereLight(0x7f93a6, 0x1a1510, .75); scene.add(hemi); const SKYLIT = new THREE.Color(0x7f93a6), OVERCAST = new THREE.Color(0x9aa0a8), DIRT = new THREE.Color(0x1a1510), SNOWY = new THREE.Color(0x59616b);
const moon = new THREE.DirectionalLight(0xffffff, .8); scene.add(moon, moon.target); // the sun by day
const SHADE = 2048, REACH = 75; { moon.castShadow = true; moon.shadow.mapSize.set(SHADE, SHADE); const c = moon.shadow.camera; c.left = c.bottom = -REACH; c.right = c.top = REACH; c.near = 1; c.far = 321; c.layers.enable(1); moon.shadow.bias = -.0004; moon.shadow.normalBias = .035; moon.shadow.radius = 2.2; U.uShM.value = moon.shadow.matrix; }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const beam = new THREE.SpotLight(0xe8f2ff, 420, 130, .34, .7, 1.7); scene.add(beam, beam.target);

// ---------- Sky, city, sea
const maker = skyMaker(renderer); let skies = null, T = TIMES.evening;
const sky = new THREE.Mesh(new THREE.SphereGeometry(3500, 48, 32), new THREE.ShaderMaterial({vertexShader: skyVert, fragmentShader: skyLook, uniforms: {...WX, tSky: {value: null}, tRain: {value: null}, tSnow: {value: null}, tMoon: {value: await maker.moon}, uSpan: {value: 1}, uTw: U.uT, uStars: {value: 0}, uKind: {value: 1}, uDisc: {value: new THREE.Color()}}, side: THREE.BackSide, depthWrite: false}));
sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
const cityGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
const city = new THREE.InstancedMesh(cityGeo, new THREE.ShaderMaterial({vertexShader: S.cityVert, fragmentShader: S.cityFrag, uniforms: U}), 620);
const beacons = new THREE.InstancedMesh(new THREE.SphereGeometry(1.7, 8, 6), new THREE.MeshBasicMaterial({color: new THREE.Color(2.2, .12, .06), fog: false}), 26);
{ const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); let b = 0, c = 0; const put = (w, h, d, x, y, z, r) => c < 620 && city.setMatrixAt(c++, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(Y, r), new THREE.Vector3(w, h, d)));
  for (let i = 0; i < 330; i++) { const a = .12 + rnd(i) * 1.15, r = 1750 + rnd(i + 400) * 1100, core = exp(-(((a - .56) / .17) ** 2)) + .55 * exp(-(((a - .95) / .1) ** 2));
    const h = 16 + rnd(i + 900) * 48 + core * 330 * rnd(i + 70) ** 2.1, w = 24 + rnd(i + 55) * 30, d = 22 + rnd(i + 56) * 26, x = sin(a) * r, z = -cos(a) * r, t = rnd(i + 5) * .9; let top = h;
    put(w, h, d, x, -9, z, t);
    if (h > 95) { const s = .55 + rnd(i + 8) * .28, h2 = h * (.12 + rnd(i + 11) * .2); put(w * s, h2, d * s, x, h - 9, z, t); top = h + h2; if (rnd(i + 13) > .5) { put(1.6, h * .16, 1.6, x, top - 9, z, t); top += h * .16; } }
    if (top > 190 && b < 26) beacons.setMatrixAt(b++, m.makeTranslation(x, top - 8, z)); }
  beacons.count = b; city.count = c; }
city.frustumCulled = beacons.frustumCulled = false; const far = new THREE.Group(); far.add(city, beacons); scene.add(far);
const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-PI / 2), new THREE.ShaderMaterial({vertexShader: S.roadVert, fragmentShader: S.seaFrag, uniforms: U}));
sea.position.y = -9; sea.layers.set(1); sea.frustumCulled = false; scene.add(sea);

// Reflections for paint and glass: storm sky, a bright horizon and the city off to one side. Lamps are added per pixel.
const env = (() => {
  const e = new THREE.Scene();
  e.add(new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), new THREE.ShaderMaterial({side: THREE.BackSide, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: S.NOISE + `varying vec3 p;void main(){vec3 d=normalize(p);float y=d.y,az=atan(d.x,-d.z);
    vec3 c=mix(vec3(.085,.105,.125),vec3(.012,.018,.027),smoothstep(0.,.5,y))*(.6+.8*fbm(d.xz*3.+4.));
    c+=vec3(.55,.30,.14)*exp(-(az-.7)*(az-.7)*3.)*exp(-abs(y-.03)*26.)*(.4+1.2*step(.5,hash(floor(vec2(az*40.,y*60.)))));
    c+=vec3(.7,.8,.9)*pow(max(dot(d,normalize(vec3(.2,.25,-1.))),0.),80.)*1.6;
    float g=smoothstep(.0,-.05,y);c=mix(c,vec3(.020,.017,.015)+vec3(.05,.03,.018)*exp(y*5.),g);gl_FragColor=vec4(c,1.);}`})));
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(e, 0).texture; p.dispose(); return t;
})();
const envs = new Map([['night', env]]), pmrem = new THREE.PMREMGenerator(renderer);
function skyEnv(kind, tex) { // by day and at dusk, paint and glass mirror the real sky
  if (envs.has(kind)) return envs.get(kind); const t = TIMES[kind], e = new THREE.Scene(), m = new THREE.ShaderMaterial({side: THREE.BackSide, uniforms: {t: {value: tex}, g: {value: t.down}, f: {value: t.fog}, d: {value: t.dir}, c: {value: t.sun}, k: {value: SPAN[kind]}}, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D t;uniform vec3 g,f,d,c;uniform float k;varying vec3 p;void main(){vec3 q=normalize(p);float el=asin(clamp(q.y,-1.,1.));vec3 s=textureLod(t,vec2(atan(q.x,-q.z)/6.2831853+.5,pow(clamp((el+.05)/1.62,.0005,.998),.625)*.5+.5),0.).rgb;s=pow(s,vec3(3.))*k;s+=c*9.*smoothstep(.9985,.9995,dot(q,d));vec3 b=mix(g*.42,f*.6,exp(q.y*7.));gl_FragColor=vec4(mix(s,b,smoothstep(.0,-.04,q.y)),1.);}'});
  e.add(new THREE.Mesh(new THREE.SphereGeometry(60, 64, 48), m)); const x = pmrem.fromScene(e, 0).texture; envs.set(kind, x); return x; }

// ---------- Roadside, built in chunks that are recycled as you drive
const std = (c, r = .9, m = 0, o = {}) => new THREE.MeshStandardMaterial({color: c, roughness: r, metalness: m, ...o});
const grit = new THREE.WebGLRenderTarget(2048, 2048, {type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping});
{ const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({vertexShader: S.bakeVert, fragmentShader: S.noiseFrag, depthTest: false})), s = new THREE.Scene(); q.frustumCulled = false; s.add(q); renderer.setRenderTarget(grit); renderer.render(s, new THREE.Camera()); renderer.setRenderTarget(null); q.geometry.dispose(); q.material.dispose(); }
// Crushed stone in tar: 1.6 m of road baked once, with proper sharpness levels for the distance. xy slope, z height, w shade of the stone
const stone = new THREE.WebGLRenderTarget(1024, 1024, {depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 16});
{ const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({vertexShader: S.bakeVert, fragmentShader: S.stoneFrag, depthTest: false, blending: THREE.NoBlending})), s = new THREE.Scene(); q.frustumCulled = false; s.add(q); renderer.setRenderTarget(stone); renderer.render(s, new THREE.Camera()); renderer.setRenderTarget(null); q.geometry.dispose(); q.material.dispose(); }
const tracks = makeTracks(renderer), roadMat = new THREE.ShaderMaterial({vertexShader: S.roadVert, fragmentShader: S.roadFrag, uniforms: {...U, tN: {value: grit.texture}, tK: {value: tracks.texture}, tA: {value: stone.texture}, uKT: {value: 0}}});
const wallMat = patch(std(0x77736b, .82, 0, {side: 2}), {leafy: 1, spec: .25, sharp: 30, lit: 1.5, color: `{float y_=vLp.y,s_=vRuv.y;float st_=fbm(vec2(s_*1.7,y_*.5+vRuv.x));float run_=smoothstep(.45,.75,noise(vec2(s_*5.,1.)))*smoothstep(0.,.9,y_);
  diffuseColor.rgb*=(.55+.6*st_)*(1.-.35*run_)*(.8+.4*gn(vec2(s_*13.+y_*5.,y_*15.-s_*4.)));diffuseColor.rgb*=mix(.45,1.,smoothstep(0.,.28,y_));float j_=mod(s_,6.)-3.;diffuseColor.rgb*=1.-.75*seam(j_,.014);}`,
  normal: 'normal=bump(normal,fbm(vec2(vRuv.y*3.,vLp.y*4.))*.02*exp(-length(vViewPosition)*.04));'});
const railMat = patch(std(0x83888a, .42, .85, {side: 2, envMap: env, envMapIntensity: 1}), {leafy: 1, spec: 1.6, sharp: 90, lit: 2, color: '{float r_=fbm(vec2(vRuv.y*1.3,vLp.y*7.));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.055,.03),smoothstep(.55,.75,r_)*.6)*(.75+.4*r_);diffuseColor.rgb*=1.-.7*seam(mod(vRuv.y,4.)-2.,.012);}'});
const rockMat = patch(std(0xffffff, .96, 0, {side: 2}), {leafy: 1, spec: .12, sharp: 25, wrap: .1, lit: 1.15, head: `float rockH(vec3 w){return fbm(vec2(w.x*.35+w.y*.9,w.z*.35-w.y*.3))*1.6+fbm(vec2(w.x*1.3-w.y*2.1,w.z*1.3+w.y))*.6+fbm(vec2(w.z*4.+w.y*3.,w.x*4.-w.y*5.))*.22;}`,
  color: `vec3 w_=vec3(vWp.x,vWp.y,mod(vWp.z,1024.));vec3 gn_=normalize(cross(dFdx(vWp),dFdy(vWp)));float up_=abs(gn_.y);float n_=fbm(w_.xz*.12),h_=rockH(w_);
  vec3 rock_=mix(vec3(.105,.090,.074),vec3(.20,.18,.155),smoothstep(.7,1.5,h_))*(.75+.4*sin(w_.y*2.4+n_*9.)*.4+.1);vec3 scrub_=mix(vec3(.028,.036,.018),vec3(.07,.068,.034),fbm(w_.xz*1.4))*(.6+.8*noise(w_.xz*5.));scrub_=mix(scrub_,mix(vec3(.080,.066,.027),vec3(.125,.098,.044),fbm(w_.xz*.9+4.))*(.6+.8*noise(w_.xz*5.)),uDayK*smoothstep(.36,.60,n_)*.85);rock_*=1.+.35*uDayK;
  float veg_=smoothstep(.52,.80,up_+(n_-.45)*.7+(h_-1.1)*-.12);diffuseColor.rgb=mix(rock_,scrub_,veg_);`,
  normal: `normal=bump(normal,h_*mix(.62,.28,veg_)*mix(1.,.42,uDayK)*exp(-length(vViewPosition)*.006));`});
const poleMat = patch(std(0x3a4043, .5, .6), {spec: 1, sharp: 60, lit: 2}), barkMat = patch(std(0x4a3d30, .95), {color: 'diffuseColor.rgb*=.55+.6*smoothstep(.1,.5,abs(fract(vLp.y*3.2+noise(vLp.xz*9.)*.3)-.5))+.2*noise(vLp.xy*30.);', spec: .1, sharp: 20, lit: 1.8});
const leaf = (map, wrap, lit) => patch(std(0xffffff, .62, 0, {map, side: 2, alphaTest: .42, alphaToCoverage: true}), {leafy: 1, snow: .8, wrap, lit, spec: .25, sharp: 18});
const smearing = (r, g, b, w, k = 1) => patch(new THREE.MeshBasicMaterial({color: new THREE.Color(r, g, b), transparent: true, depthWrite: false}), {streak: k, color: `diffuseColor.a*=mix(1.,.5,clamp(length(uStreak)/${w}.,0.,1.));`});
const postMat = patch(std(0x3a4043, .5, .6, {transparent: true, depthWrite: false}), {spec: 1, sharp: 60, lit: 2, streak: 1, color: 'diffuseColor.a*=mix(1.,.3,smoothstep(0.,.7,length(uStreak)));'});
const frondMat = leaf(frondTex(), .55, 1.3), scrubMat = leaf(scrubTex(), .7, 1.5), grassMat = patch(leaf(grassTex(), .8, 1.5), {leafy: 1, snow: .85, wrap: .8, lit: 1.5, spec: .25, sharp: 18, streak: 1});
// Marker posts on both barriers, right at the height of the eye: they whip past the edges of the view
const flagMat = patch(std(0xb9b5aa, .6, 0, {transparent: true, depthWrite: false}), {spec: .4, sharp: 40, lit: 2.0, streak: .3, color: 'diffuseColor.rgb*=mix(1.,.05,smoothstep(.465,.47,vLp.y)*smoothstep(.67,.665,vLp.y));diffuseColor.a*=mix(1.,.72,smoothstep(0.,1.,length(uStreak)));'});
const glow = (r, g, b) => new THREE.MeshBasicMaterial({color: new THREE.Color(r, g, b)});
const poleGeo = mergeGeometries([new THREE.CylinderGeometry(.07, .12, 8.6, 8).translate(0, 4.3, 0), new THREE.CylinderGeometry(.05, .07, 3.4, 6).rotateZ(PI / 2 - .12).translate(1.65, 8.75, 0), new THREE.BoxGeometry(1, .1, .34).translate(3.3, 8.93, 0)]);
const headGeo = new THREE.BoxGeometry(.8, .05, .26).translate(3.3, 8.86, 0), postGeo = new THREE.BoxGeometry(.09, .8, .12).translate(0, .4, 0), dotGeo = new THREE.BoxGeometry(.03, .06, .09), flagGeo = new THREE.BoxGeometry(.07, .74, .03).translate(0, .37, 0), bandGeo = new THREE.BoxGeometry(.05, .13, .012).translate(0, .57, .022);
const trunkGeo = (() => { const c = new THREE.CatmullRomCurve3([[0, -1, 0], [.1, 2.5, 0], [.45, 6, 0], [1.1, 9.6, 0]].map(p => new THREE.Vector3(...p))), g = new THREE.TubeGeometry(c, 16, .17, 10); return g; })();
const frondGeo = (() => { // arching fronds, each folded along its stem, plus a skirt of dead ones
  const P = [], N = [], T = [], I = [], n = 34;
  for (let f = 0; f < n; f++) { const dead = f > 26, a = f * 2.39996 + rnd(f) * .3, L = (dead ? 2.1 : 3.3) + rnd(f + 9) * .8, up = dead ? -.9 : 1.15 - f / 26 * 1.35 + rnd(f + 20) * .25, d = [cos(a), sin(a)], seg = 9, tw = (rnd(f + 3) - .5) * .7;
    let r = 0, y = 9.6, el = up; const o = P.length / 3;
    for (let i = 0; i <= seg; i++) { const t = i / seg, W = .62 * (dead ? .7 : 1); for (const s of [-1, 0, 1]) { const sag = abs(s) * W * (.42 + t * .35), side = s * W; P.push(1.1 + d[0] * r - d[1] * side, y - sag + side * tw * t, d[1] * r + d[0] * side); N.push(d[0] * .25 - d[1] * s * .45, .85, d[1] * .25 + d[0] * s * .45); T.push(t, .5 + s * .5); }
      r += cos(el) * L / seg; y += sin(el) * L / seg; el -= (dead ? .12 : .17 + rnd(f + 40) * .05); }
    for (let i = 0; i < seg; i++) for (const c of [0, 1]) { const q = o + i * 3 + c; I.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g; })();
const cards = (w, h, n) => { const g = mergeGeometries(Array.from({length: n}, (_, i) => new THREE.PlaneGeometry(w, h).translate(0, h / 2 - .08, 0).rotateY(i * PI / n + .3))), q = g.attributes.normal; for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) * .4, .9, q.getZ(i) * .4); return g; };
const scrubGeo = cards(1.9, 1.5, 3), grassGeo = cards(1.3, .6, 2), coneGeo = new THREE.CylinderGeometry(.25, 5.2, 8.7, 28, 1, true).translate(3.3, 4.45, 0);
const headMat = glow(30, 19, 10), coneMat = new THREE.ShaderMaterial({vertexShader: S.coneVert, fragmentShader: S.coneFrag, uniforms: WX, transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending});

const vn = (x, y) => { const i = floor(x), j = floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (p, q) => rnd(p + q * 57.31); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
const fb = (x, y) => vn(x, y) * .55 + vn(x * 2.1 + 9, y * 2.1) * .28 + vn(x * 4.3 + 3, y * 4.3) * .17;
// Cut rock face beside the road, then scrubby slopes climbing to ridges
const hill = (lat, s) => { const edge = 1 - smooth01((-lat - 80) / 90); lat = squeeze(s, lat); const d = max(0, -lat - 12.4); return (.12 + min(d * 1.15, 3.2 + d * .42) * (.25 + 1.25 * fb(s / 85, d / 70 + 4)) + min(d * .35, 2.6) * (fb(s / 13, d / 9 + 20) - .4)) * edge - 11 * (1 - edge); };
function strip(rows, prof, mat, height) { // prof: s => [[lat, y], ...]
  const n = prof(0).length, g = new THREE.BufferGeometry(), I = [], N = (rows + 1) * n;
  for (const [k, c] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(N * c), c));
  for (let r = 0; r < rows; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c, b = a + n; I.push(a, a + 1, b, a + 1, b + 1, b); }
  g.setIndex(I); const m = new THREE.Mesh(g, mat), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), {position: P, normal: Q, uv: T} = g.attributes;
  m.userData.fill = (s0, o) => { let k = 0;
    for (let r = 0; r <= rows; r++) { const s = s0 + r * CHUNK / rows, pr = prof(s); for (let c = 0; c < n; c++) { const [lat, y0] = pr[c], y = m.userData.top ? height(lat, s) : y0; at(s, lat, y, v); P.setXYZ(k, v.x - o.x, v.y - o.y, v.z - o.z); T.setXY(k, lat, lapOf(s0) + r * CHUNK / rows);
      if (height) { at(s + 1, lat, height(lat, s + 1), a).sub(v); at(s, lat - 1, height(lat - 1, s), b).sub(v); a.cross(b).normalize(); if (a.y < 0) a.negate(); Q.setXYZ(k, a.x, a.y, a.z); } // normals from the formula, so chunks join without seams
      k++; } }
    if (!height) g.computeVertexNormals(); P.needsUpdate = Q.needsUpdate = T.needsUpdate = true; g.computeBoundingSphere(); };
  return m;
}
const HL = [-9.7, -11.2, -12.4, -13.2, -14.2, -15.6, -17.4, -20, -23.5, -28, -34, -42, -53, -68, -90, -125, -175];
const shore = (lat, s) => lat < 11.5 ? -.02 : -.05 - min((lat - 11.5) * .75, 12) + (fb(s / 6, lat / 5) - .5) * min(lat - 11.5, 2);
// Ploughed snow piled against both barriers; it rises as snow builds up
const bermMat = patch(std(new THREE.Color(.34, .352, .372), .95, 0, {side: 2}), {lit: 2.0, wrap: .15, snow: 0, isSnow: 1, color: 'diffuseColor.rgb*=.70+.5*fbm(vRuv*vec2(2.6,1.1));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.112,.10),smoothstep(.52,.72,fbm(vRuv*vec2(1.7,.5)+9.))*smoothstep(.22,.02,vLp.y)*.8);', normal: 'normal=bump(normal,(fbm(vec2(vRuv.y*2.2,vRuv.x*5.))*.16+gn(vec2(vRuv.y*13.,vRuv.x*17.))*.02)*exp(-length(vViewPosition)*.025));'});
const bermAt = (sd, s) => { const wall = sd < 0 ? 9.12 : 9.3, h = .18 + .36 * fb(s / 5, sd * 3 + 9), b = .55 + .65 * fb(s / 9, sd * 5 + 2), P = [[0, h * .92], [.16, h], [.42, h * .80], [.72, h * .36], [1, 0]].map(([t, y]) => [sd * (wall - t * b), y]); return sd < 0 ? P : P.reverse(); };
const dotMat = smearing(2.6, 1.0, .2, 1), bandMat = smearing(1.7, .32, .10, 2, .3);
// The tunnel: a closed, vaulted bore through a rocky headland. TUN is its first and last metre in every LAP of road
const inGallery = n => { const g = lapOf(n * CHUNK + 1); return g > TUN[0] && g < TUN[1]; };
const headland = s => { const g = lapOf(s); return smooth01((g - TUN[0] + 58) / 56) * smooth01((TUN[1] + 58 - g) / 56); };
// Rock over and around the bore; it climbs beside the road before the portal and falls into the sea on the right
const ridge = (lat, s) => (13.4 + 6.5 * fb(s / 34 + 3, lat / 21 + 7) + max(0, -lat - 4) * .30 + 1.7 * (fb(s / 7, lat / 6) - .5)) * (1 - smooth01((lat - 12.5) / 15.5)) - 10.5 * smooth01((lat - 13) / 15);
const cut = lat => smooth01((abs(lat) - 10.9) / 3.4), hillX = (lat, s) => { const h = hill(lat, s), k = headland(s) * cut(lat); return k > 0 ? h + (max(h, ridge(lat, s)) - h) * k : h; }, shoreX = (lat, s) => { const h = shore(lat, s), k = headland(s) * cut(lat); return k > 0 ? h + (max(h, ridge(lat, s)) - h) * k : h; };
const arch = (n, r = 0) => Array.from({length: n + 1}, (_, i) => { const a = PI * (1 - i / n); return [cos(a) * (10.22 + r), 3 + sin(a) * (5.75 + r)]; });
const panelMat = patch(std(0xc4c9c5, .30, 0, {side: 2}), {dry: 1, spec: 2.6, sharp: 260, lit: .95, color: `{float s_=vRuv.y,y_=vLp.y;float gr_=fbm(vec2(s_*.55,y_*1.7)),fi_=fbm(vec2(s_*4.,y_*9.));
  diffuseColor.rgb*=.74+.26*hash(floor(vec2(s_/1.5,y_/1.02)));float st_=smoothstep(2.50,2.52,y_)*smoothstep(2.74,2.72,y_);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.20,.035),st_);
  float low_=smoothstep(1.55,.15,y_);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.098,.085),clamp(low_*(.25+1.1*gr_)+.30*smoothstep(.5,.8,gr_)*.7,0.,.88));
  diffuseColor.rgb*=1.-.55*smoothstep(.72,.34,y_+.12*gr_);float edge_=min(abs(mod(s_,1.5)-.75),.5)*3.;diffuseColor.rgb*=1.-.22*exp(-edge_*5.)*gr_*1.6;float run_=smoothstep(.55,.80,noise(vec2(s_*3.1,2.)))*smoothstep(.2,.9,noise(vec2(s_*9.,y_*.6)));diffuseColor.rgb*=1.-.48*run_*step(.45,hash(vec2(floor(s_/4.5),7.)));diffuseColor.rgb*=.92+.16*fi_;
  diffuseColor.rgb*=1.-.80*seam(mod(s_,1.5)-.75,.007);diffuseColor.rgb*=1.-.70*seam(mod(y_,1.02)-.51,.006);gDim*=mix(.55,1.,smoothstep(.25,.75,y_))*(1.-.45*smoothstep(2.86,3.,y_));}`, rough: 'roughnessFactor=mix(.26,.85,smoothstep(1.4,.2,vLp.y));'});
const vaultMat = patch(std(0x6a665e, .9, 0, {side: 2}), {dry: 1, spec: .25, sharp: 22, wrap: .10, lit: .80, color: `{float s_=vRuv.y,x_=vRuv.x;float a_=fbm(vec2(s_*.16,x_*.5)),b_=fbm(vec2(s_*1.4,x_*1.9)),k_=floor(s_/10.);
  diffuseColor.rgb*=(.55+.75*a_)*(.80+.40*b_)*(.80+.34*hash(vec2(k_,3.)));float soot_=smoothstep(7.2,8.7,vLp.y);diffuseColor.rgb*=1.-.55*soot_*(.55+.6*a_);
  float jt_=mod(s_+5.,10.)-5.;diffuseColor.rgb*=1.-.80*seam(jt_,.022);float leak_=step(.55,hash(vec2(k_,8.)))*exp(-abs(jt_)*2.6)*smoothstep(.35,.75,noise(vec2(s_*7.,x_*.9+k_)));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.29,.265),leak_*.55);
  float drip_=step(.62,hash(vec2(k_,5.)))*smoothstep(.50,.72,noise(vec2(s_*2.3+k_,x_*.35)))*exp(-abs(jt_+1.2)*.8);diffuseColor.rgb*=1.-.45*drip_;diffuseColor.rgb*=1.-.35*seam(mod(x_,2.6)-1.3,.012);gDim*=mix(.60,1.,smoothstep(3.,3.6,vLp.y));}`,
  normal: 'normal=bump(normal,(fbm(vec2(vRuv.y*1.4,vRuv.x*1.9))*.035+gn(vec2(vRuv.y*9.,vRuv.x*9.))*.004)*exp(-length(vViewPosition)*.10));'});
const curbMat = patch(std(0x7d7a72, .86, 0, {side: 2}), {dry: 1, spec: .3, sharp: 30, lit: .95, color: '{float s_=vRuv.y;diffuseColor.rgb*=.5+.7*fbm(vec2(s_*.8,vLp.y*3.+vRuv.x*2.));diffuseColor.rgb*=1.-.75*seam(mod(s_,2.)-1.,.012);float e_=step(.5,fract(s_/2.4))*smoothstep(.10,.13,vLp.y)*step(vLp.y,.262)*step(abs(vRuv.x),9.12);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.40,.34),e_*.55);}'});
const trayMat = patch(std(0x4c5154, .5, .7, {side: 2}), {dry: 1, spec: 1.2, sharp: 60, lit: 1.1}), fanMat = patch(std(0x8b9196, .45, .6), {dry: 1, spec: 1.6, sharp: 90, lit: 1.0, color: 'diffuseColor.rgb*=.55+.6*fbm(vec2(vLp.z*2.,atan(vLp.y,vLp.x)*1.5));'}), doorMat = patch(std(0x1c6b43, .5, .1), {dry: 1, spec: .8, sharp: 60, lit: 1.0});
const tubeMat = smearing(6.0, 5.75, 5.2, 3), tubeGeo = new THREE.BoxGeometry(.20, .07, 4.6), caseGeo = new THREE.BoxGeometry(.34, .12, 5.2).translate(0, .08, 0);
const fanGeo = mergeGeometries([new THREE.CylinderGeometry(.56, .56, 3.4, 26, 1, true).rotateX(PI / 2), new THREE.TorusGeometry(.56, .06, 8, 26).translate(0, 0, 1.7), new THREE.TorusGeometry(.56, .06, 8, 26).translate(0, 0, -1.7), new THREE.CylinderGeometry(.20, .20, 2.6, 12).rotateX(PI / 2), ...[-1, 1].flatMap(z => [-.32, .32].map(x => new THREE.BoxGeometry(.06, .55, .10).translate(x, .74, z)))].map(x => x.index ? x.toNonIndexed() : x));
const bladeGeo = mergeGeometries(Array.from({length: 7}, (_, i) => new THREE.BoxGeometry(.10, .52, .03).translate(0, .30, 1.1).rotateZ(i * PI * 2 / 7)));
const lit = (map, k) => new THREE.MeshBasicMaterial({map, color: new THREE.Color(k, k, k), side: 2});
const exitMat = lit(exitTex(), 1.5), sosMat = lit(sosTex(), .75), laneMat = lit(laneTex(), 2.6), greenMat = glow(.25, 2.6, 1.1);
const face = (w, h) => new THREE.PlaneGeometry(w, h);
function makeTunnel(g, inst) {
  const V = arch(28), S = {left: strip(40, () => [[-9.98, .28], [-10.02, 1.2], [-10.12, 2.2], [-10.22, 3]], panelMat), right: strip(40, () => [[9.98, .28], [10.02, 1.2], [10.12, 2.2], [10.22, 3]], panelMat), vault: strip(40, () => V, vaultMat),
    curbL: strip(40, () => [[-9, 0], [-9.03, .26], [-9.10, .28], [-9.99, .30]], curbMat), curbR: strip(40, () => [[9, 0], [9.03, .26], [9.10, .28], [9.99, .30]], curbMat),
    trayL: strip(40, () => [[-9.55, 5.05], [-9.05, 5.05], [-9.05, 5.22]], trayMat), duct: strip(40, () => [[-.16, 8.72], [-.16, 8.56], [.16, 8.56], [.16, 8.72]], trayMat), trayR: strip(40, () => [[9.55, 5.05], [9.05, 5.05], [9.05, 5.22]], trayMat),
    over: strip(40, () => [...HL.slice(2).reverse(), -11.2, -9, -5.5, -2, 2, 5.5, 9, 11.2, 13, 15, 17.5, 20.5, 24, 28].map(l => [l, 0]), rockMat, (l, s) => max(hill(min(l, -10), s) * (l < -12 ? 1 : 0), ridge(l, s)))};
  S.over.userData.top = 1; g.add(...Object.values(S));
  const I = {tubes: inst(tubeGeo, tubeMat, 40), cases: inst(caseGeo, trayMat, 40), fans: inst(fanGeo, fanMat, 4), blades: inst(bladeGeo, trayMat, 4), exits: inst(face(1.5, .75), exitMat, 4), sos: inst(face(.62, .93), sosMat, 2), lanes: inst(face(.62, .62), laneMat, 8), boxes: inst(new THREE.BoxGeometry(.78, .78, .22), trayMat, 8), rods: inst(new THREE.BoxGeometry(.05, 2.1, .05).translate(0, 1.05, 0), trayMat, 8), doors: inst(new THREE.BoxGeometry(.10, 2.15, 1.25).translate(0, 1.075, 0), doorMat, 1), frames: inst(new THREE.BoxGeometry(.06, .10, 1.7), greenMat, 1), jambs: inst(new THREE.BoxGeometry(.06, 2.35, .08).translate(0, 1.17, 0), greenMat, 2)};
  return {all: [...Object.values(S), ...Object.values(I)], strips: Object.values(S), I};
}
const hillL = (l, s) => l > -10.9 ? .1 : l > -12.4 ? .1 + (hillX(l, s) - .1) * headland(s) : hillX(l, s);
const piles = [];
function makeChunk() {
  const g = new THREE.Group(), strips = [strip(40, () => [[-9.3, 0], [-4, 0], [0, 0], [4, 0], [9.6, 0]], roadMat), strip(40, () => [[-9, 0], [-9.18, .32], [-9.3, .92], [-9.5, .92], [-9.75, 0]], wallMat),
    strip(40, () => [[9.2, .42], [9.14, .5], [9.2, .59], [9.14, .68], [9.2, .78]], railMat), strip(40, s => HL.map(l => [l, l > -10.9 ? .1 : hillL(l, s)]), rockMat, hillL), strip(40, s => [9.55, 11.5, 12.5, 14, 16, 19, 23, 28].map(l => [l, shoreX(l, s)]), rockMat, shoreX)];
  strips[0].layers.set(1); strips[4].layers.set(1); g.add(...strips); const berms = [strip(40, s => bermAt(-1, s), bermMat), strip(40, s => bermAt(1, s), bermMat)]; g.add(...berms); piles.push(...berms);
  const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); g.add(m); return m; };
  const cones = inst(coneGeo, coneMat, 4), scrub = inst(scrubGeo, scrubMat, 120), grass = inst(grassGeo, grassMat, 110); cones.layers.set(1); grass.layers.set(1);
  const poles = inst(poleGeo, poleMat, 4), heads = inst(headGeo, headMat, 4), posts = inst(postGeo, postMat, 30), dots = inst(dotGeo, dotMat, 24), flags = inst(flagGeo, flagMat, 16), bands = inst(bandGeo, bandMat, 16), trunks = inst(trunkGeo, barkMat, 7), fronds = inst(frondGeo, frondMat, 7);
  const o = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Quaternion(), k = new THREE.Vector3(), m = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0);
  const set = (im, i, s, lat, y, rot, sc = 1, sy = sc) => im.setMatrixAt(i, m.compose(at(s, lat, y, p).sub(o), q.setFromAxisAngle(Y, rot - heading(s)), k.set(sc, sy, sc)));
  const gal = makeTunnel(g, inst); for (const x of gal.all) x.visible = false;
  return {g, n: null, near: [grass, posts, dots, flags, bands], mid: [scrub, cones], build(n) {
    this.n = n; const s0 = n * CHUNK; at(s0, 0, 0, o); g.position.copy(o); strips.forEach(x => x.userData.fill(s0, o)); berms.forEach(x => { x.userData.fill(s0, o); x.userData.roofed = inGallery(n); });
    const roofed = inGallery(n); for (const x of gal.all) x.visible = roofed;
    strips.forEach((x, i) => { if (i) x.visible = !roofed; });
    if (roofed) { for (const x of gal.strips) x.userData.fill(s0, o); const T = gal.I, first = lapOf(s0) < TUN[0] + 1, half = lapOf(s0) === TUN[0] + 240;
      for (let i = 0; i < 40; i++) for (const im of [T.tubes, T.cases]) set(im, i, s0 + (i >> 1) * 6 + 3, i % 2 ? 4.2 : -4.2, 7.25, 0);
      for (let i = 0; i < 4; i++) for (const im of [T.fans, T.blades]) set(im, i, s0 + (i >> 1 ? 100 : 40), i % 2 ? 1.5 : -1.5, 7.74, 0);
      for (let i = 0; i < 4; i++) set(T.exits, i, s0 + (i >> 1) * 60 + 22, i % 2 ? 9.93 : -9.93, 2.05, i % 2 ? -PI / 2 : PI / 2);
      for (let i = 0; i < 2; i++) set(T.sos, i, s0 + 52 + i * 60, 9.92, 1.25, -PI / 2);
      for (let i = 0; i < 8; i++) { const on = (i < 4 && first) || (i > 3 && half), s = s0 + (i < 4 ? 46 : 20), l = LANES[i % 4]; set(T.lanes, i, s, l, 6.05, 0, on ? 1 : .001); set(T.boxes, i, s + .13, l, 6.05, 0, on ? 1 : .001); set(T.rods, i, s + .13, l, 6.4, 0, on ? 1 : .001); }
      const ds = s0 + 82; set(T.doors, 0, ds, 9.94, .3, 0); set(T.frames, 0, ds, 9.90, 2.62, 0); set(T.jambs, 0, ds - .8, 9.90, .3, 0); set(T.jambs, 1, ds + .8, 9.90, .3, 0);
      for (const x of Object.values(T)) { x.instanceMatrix.needsUpdate = true; x.computeBoundingSphere(); } }
    for (let i = 0; i < 4; i++) { const s = s0 + i * 30, left = (n * 4 + i) % 2 === 0; for (const im of [poles, heads, cones]) set(im, i, s, left ? -9.9 : 9.9, 0, left ? 0 : PI, roofed ? .001 : 1); }
    for (let i = 0; i < 30; i++) set(posts, i, s0 + i * 4, 9.3, 0, 0, roofed ? .001 : 1);
    for (let i = 0; i < 16; i++) { const r = rnd(n * 97 + i * 5.3), r2 = rnd(n * 41 + i * 2.9), left = i < 8, s = s0 + (i % 8) * 15 + r * 5 + (left ? 1 : 7); for (const im of [flags, bands]) set(im, i, s, left ? -9.36 : 9.24, left ? .90 : .76, 0, roofed ? .001 : 1, roofed ? .001 : .92 + r2 * .16); }
    for (let i = 0; i < 24; i++) set(dots, i, s0 + (i >> 1) * 10 + 5, i % 2 ? (roofed ? 9.0 : 9.1) : (roofed ? -9.0 : -9.14), roofed ? .34 : .72, 0);
    for (let i = 0; i < 7; i++) { const r = rnd(n * 31 + i), s = s0 + i * 17 + r * 9 + 4, right = i % 3 < 2, lat = right ? 11.4 + r * 1.2 : -11.6; const sc = .85 + r * .5; for (const im of [trunks, fronds]) set(im, i, s, lat, -.2, r * 6.3, roofed || headland(s) > .04 ? .001 : sc); }
    for (let i = 0; i < 120; i++) { const r = rnd(n * 53 + i * 1.7), r2 = rnd(n * 17 + i * 3.1), s = s0 + r * CHUNK, right = i < 34, lat = right ? 11.6 + r2 * 5 : -13 - r2 * r2 * 70; set(scrub, i, s, lat, (roofed ? max(ridge(lat, s), hill(min(lat, -10), s) * (lat < -12 ? 1 : 0)) : right ? shoreX(lat, s) : hillX(lat, s)) - .1, r * 60, (right ? .45 : .7) + rnd(i + n) * (right ? .5 : 1.1), (right ? .4 : .55) + r2 * .9); }
    for (let i = 0; i < 110; i++) { const r = rnd(n * 71 + i * 2.3), r2 = rnd(n * 29 + i * 1.9), s = s0 + r * CHUNK, right = i < 60, lat = right ? 9.8 + r2 * 2 : -9.95 - r2 * 2.6; set(grass, i, s, lat, right ? -.02 : .08, r * 50, roofed || headland(s) > .5 ? .001 : .6 + r2 * .7); }
    for (const im of [poles, heads, cones, posts, dots, flags, bands, trunks, fronds, scrub, grass]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); } }};
}
const chunks = Array.from({length: CHUNKS}, () => { const c = makeChunk(); scene.add(c.g); return c; });
function layRoad(s) { const a = floor(s / CHUNK) - 1; let built = 0;
  for (let n = a; n < a + CHUNKS; n++) { const c = chunks[((n % CHUNKS) + CHUNKS) % CHUNKS]; if (c.n !== n) { c.build(n); built++; } const d = n * CHUNK - s; for (const m of c.near) m.visible = d < 230; for (const m of c.mid) m.visible = d < 520; } return built; }

// Checkpoint arch
const gate = new THREE.Group();
{ const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96; const c = cv.getContext('2d'); c.fillStyle = '#062a2b'; c.fillRect(0, 0, 1024, 96); c.fillStyle = '#c9fff5'; c.font = 'italic 800 66px Saira, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Checkpoint', 512, 52);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const frame = mergeGeometries([new THREE.BoxGeometry(.4, 7.6, .4).translate(-10, 3.8, 0), new THREE.BoxGeometry(.4, 7.6, .4).translate(10, 3.8, 0), new THREE.BoxGeometry(20.4, 1.7, .4).translate(0, 7, 0)]);
  const lights = mergeGeometries([new THREE.BoxGeometry(19, .07, .1).translate(0, 6.05, .25), new THREE.BoxGeometry(.1, 6, .1).translate(-9.75, 3, .25), new THREE.BoxGeometry(.1, 6, .1).translate(9.75, 3, .25)]);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.4), new THREE.MeshBasicMaterial({map: t})); sign.position.set(0, 7.05, .22);
  gate.add(new THREE.Mesh(frame, poleMat), new THREE.Mesh(lights, glow(.5, 3.4, 3)), sign); scene.add(gate); }

// Corner boards: black and white arrows on the outside of each real bend, reused as you drive on
const boardTex = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const c = cv.getContext('2d'); c.fillStyle = '#cfcbbd'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#c8180c'; for (const x of [18, 138]) { c.beginPath(); c.moveTo(x, 12); c.lineTo(x + 44, 12); c.lineTo(x + 92, 64); c.lineTo(x + 44, 116); c.lineTo(x, 116); c.lineTo(x + 48, 64); c.closePath(); c.fill(); } c.strokeStyle = '#1b1b1b'; c.lineWidth = 6; c.strokeRect(3, 3, 250, 122); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
const BOARDS = (() => { const L = []; for (let s = 0; s < LAP; s += 26) { const k = bend(s + 4); if (abs(k) > .0036) L.push([s, k > 0 ? -1 : 1]); } return L; })(), NB = 40;
const boardGeo = new THREE.PlaneGeometry(1.75, .875), boardMat = patch(std(0xffffff, .55, 0, {map: boardTex, side: 2, emissive: 0xffffff, emissiveMap: boardTex, emissiveIntensity: .05}), {dry: 1, lit: 3.2, wrap: .3}), boards = [1, -1].map(m => { const g = boardGeo.clone(); if (m < 0) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, 1 - u.getX(i)); } const b = new THREE.InstancedMesh(g, boardMat, NB); b.frustumCulled = false; scene.add(b); return b; }), boardLegs = new THREE.InstancedMesh(new THREE.BoxGeometry(.07, 1.5, .07).translate(0, .75, 0), poleMat, NB * 2); boardLegs.frustumCulled = false; scene.add(boardLegs);
let boardAt = null; function placeBoards(s) { const key = floor(s / 18); if (key === boardAt) return; boardAt = key; const n = [0, 0], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(); let legs = 0;
  for (let l = floor((s - 60) / LAP); l <= floor((s + 420) / LAP); l++) for (const [b, sd] of BOARDS) { const q = b + l * LAP; if (q < s - 60 || q > s + 420) continue; const w = sd < 0 ? 0 : 1; if (n[w] >= NB) continue; // the outside of a right-hand bend is the left wall: arrows point right
      at(q, sd * 10.2, 1.55, p); M.compose(p, Q.setFromAxisAngle(Y, -heading(q) - sd * .62), one); boards[w].setMatrixAt(n[w]++, M); at(q, sd * 10.2, .2, p); M.compose(p, Q, one); boardLegs.setMatrixAt(legs++, M); }
  boards.forEach((b, i) => { b.count = n[i]; b.instanceMatrix.needsUpdate = true; }); boardLegs.count = legs; boardLegs.instanceMatrix.needsUpdate = true; }

// Sign gantries over the road, reused as you pass them
const gantries = [0, 1].map(j => {
  const names = [['Pelican Bay', '4'], ['Lantern Point', '9'], ['Saltmarsh', '16'], ['Harbor Lights', '21']].slice(j * 2, j * 2 + 2), g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(.32, 8.2, .32).translate(-9.95, 4.1, 0), new THREE.BoxGeometry(.32, 8.2, .32).translate(10, 4.1, 0), ...[7.05, 8.05].flatMap(y => [-.4, .4].map(z => new THREE.BoxGeometry(20.2, .13, .13).translate(0, y, z))), ...Array.from({length: 13}, (_, i) => new THREE.BoxGeometry(.07, 1.35, .07).rotateZ(i % 2 ? .75 : -.75).translate(-9 + i * 1.5, 7.55, .4))]), poleMat));
  names.forEach(([a, b], i) => { const cv = document.createElement('canvas'); cv.width = 768; cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = '#0a4a2c'; c.fillRect(0, 0, 768, 256); c.strokeStyle = c.fillStyle = '#e8f4ea'; c.lineWidth = 7; c.strokeRect(12, 12, 744, 232); c.font = '600 88px Saira, sans-serif'; c.textBaseline = 'middle'; c.fillText(a, 48, 132, 520); c.textAlign = 'right'; c.fillText(b, 716, 132);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; g.add(new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.2).translate(i ? 4.6 : -4.6, 7.5, .52), new THREE.MeshBasicMaterial({map: t, color: 0x9a9a9a}))); });
  scene.add(g); return {g, s: 0}; });
const portalMat = patch(std(0x7f7b72, .88, 0, {side: 2}), {spec: .22, sharp: 26, lit: 1.35, color: `{vec2 q_=vLp.xy;float n_=fbm(q_*vec2(.55,.35)+vLp.z),m_=fbm(q_*vec2(2.7,1.1));diffuseColor.rgb*=(.50+.70*n_)*(.82+.36*m_);float r_=smoothstep(.50,.78,noise(vec2(q_.x*2.1,3.+vLp.z)))*smoothstep(-1.,8.,q_.y);diffuseColor.rgb*=1.-.60*r_;float w_=smoothstep(3.5,.0,abs(length(q_*vec2(1.,1.2)-vec2(0.,1.5))-10.2));diffuseColor.rgb*=1.-.30*w_*n_*1.6;diffuseColor.rgb*=1.-.55*seam(mod(q_.x+1.5,3.)-1.5,.014);diffuseColor.rgb*=1.-.55*seam(mod(q_.y+.4,2.4)-1.2,.014);}`, normal: 'normal=bump(normal,fbm(vLp.xy*3.+vLp.z)*.02*exp(-length(vViewPosition)*.03));'});
// Portals: a concrete headwall with a collar round the opening, wing walls and lamps
const portals = [0, 1].map(k => {
  const g = new THREE.Group(), O = arch(40), hole = () => { const p = new THREE.Path(); p.moveTo(-9.98, -.2); for (const [x, y] of O) p.lineTo(x, y); p.lineTo(9.98, -.2); p.closePath(); return p; };
  const wall = new THREE.Shape(); wall.moveTo(-15.5, -.3); wall.lineTo(-15.5, 10.6); wall.quadraticCurveTo(-13.5, 12.6, -10, 12.6); wall.lineTo(10, 12.6); wall.quadraticCurveTo(13.5, 12.6, 15.5, 10.6); wall.lineTo(15.5, -6); wall.lineTo(10.6, -6); wall.lineTo(10.6, -.3); wall.closePath(); wall.holes.push(hole());
  const ring = new THREE.Shape(); ring.moveTo(-11.1, -.3); for (const [x, y] of arch(40, .88)) ring.lineTo(x, y); ring.lineTo(11.1, -.3); ring.closePath(); ring.holes.push(hole());
  const E = (s, depth, z) => new THREE.ExtrudeGeometry(s, {depth, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 2, curveSegments: 12}).translate(0, 0, z);
  const cap = new THREE.BoxGeometry(21.5, .45, 1.9).translate(0, 12.8, -.1).toNonIndexed(), wings = [-1, 1].map(d => { const w = new THREE.Shape(); w.moveTo(0, -5); w.lineTo(0, 10.4); w.lineTo(4, 8.6); w.lineTo(15, 2.0); w.lineTo(15, -5); w.closePath(); return new THREE.ExtrudeGeometry(w, {depth: .5, bevelEnabled: false}).rotateY(-PI / 2 + d * -.16).translate(d * 13.1 + (d > 0 ? 0 : .5), 0, 0); });
  const strip2 = x => { const q = x.clone(); for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); return q.index ? q.toNonIndexed() : q; };
  g.add(new THREE.Mesh(mergeGeometries([E(wall, 1.1, -1.2), E(ring, 1.5, -.2), cap, ...wings].map(strip2)), portalMat));
  if (!k) { const sign = new THREE.Mesh(face(8.2, 1.54), new THREE.MeshBasicMaterial({map: nameTex(), color: 0xb8b8b8})); sign.position.set(0, 10.75, .16); g.add(sign);
    g.add(new THREE.Mesh(mergeGeometries([-7.5, -2.6, 2.6, 7.5].map(x => new THREE.BoxGeometry(.9, .10, .22).translate(x, 12.25, .75))), glow(9, 6.6, 4.2))); }
  scene.add(g); return g; });
const placePortals = s => { const a = floor((s - TUN[1] - 60) / LAP) + 1; portals.forEach((g, k) => { const p = a * LAP + TUN[k] + (k ? .6 : -.1); if (g.userData.s !== p) { g.userData.s = p; at(p, 0, 0, g.position); g.rotation.y = -heading(p) + (k ? PI : 0); } }); };
const placeGantries = s => { const k = floor((s - 245) / 480); for (const j of [0, 1]) { const a = k + j, q = gantries[((a % 2) + 2) % 2], at0 = a * 480 + 255; if (q.s !== at0) { q.s = at0; at(at0, 0, 0, q.g.position); q.g.rotation.y = -heading(at0); q.g.visible = !inGallery(floor(at0 / CHUNK)); } } };

// ---------- Rain and particles
const NP = 620, parts = Array.from({length: NP}, () => ({life: 0, t: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), spark: false})), pg = new THREE.BufferGeometry(); let pi = 0;
pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3)); pg.setAttribute('data', new THREE.BufferAttribute(new Float32Array(NP * 2), 2));
const pm = new THREE.Points(pg, new THREE.ShaderMaterial({transparent: true, depthWrite: false, depthTest: false, uniforms: {...wx.D, ...WX}, vertexShader: 'attribute vec2 data;varying vec2 d;varying float r,vZ;void main(){d=data;r=fract(position.x*7.3+float(gl_VertexID)*.37);vec4 m=modelViewMatrix*vec4(position,1.);vZ=-m.z;gl_Position=projectionMatrix*m;gl_PointSize=(data.y>.5?16.:760.*(1.25-data.x))/max(-m.z,1.)*(data.x>0.?1.:0.);}', fragmentShader: S.NOISE + 'uniform sampler2D tD;uniform vec2 uRes,uNF;uniform float uRain,uSnow;varying vec2 d;varying float r,vZ;void main(){float dz=texture2D(tD,gl_FragCoord.xy/uRes).x;if(vZ>uNF.x*uNF.y/(uNF.y-dz*(uNF.y-uNF.x)))discard;vec2 p=gl_PointCoord-.5;float a=smoothstep(1.,0.,length(p)*2.);if(d.y>.5){gl_FragColor=vec4(vec3(6.,2.6,.7)*d.x,a);return;}a*=a*(.35+1.1*fbm(p*3.4+r*40.));gl_FragColor=vec4(mix(vec3(.13,.13,.14),vec3(.30,.09,.075),.35),a*d.x*.085*(1.-.75*uSnow));}'}));
pm.frustumCulled = false; wx.scene.add(pm);
function emit(s, lat, y, v, spark, life) { const q = parts[pi++ % NP]; at(s, lat, y, q.p); q.v.copy(v); q.spark = spark; q.t = q.life = life; }

// ---------- Cars
const pick = {car: 'coupe', color: 'Red'}; try { const p = JSON.parse(localStorage.getItem('tidewater-car')); if (Object.hasOwn(GARAGE, p?.car)) pick.car = p.car; if (Object.hasOwn(COLORS, p?.color)) pick.color = p.color; } catch {}
let me = playerCar(pick.car, COLORS[pick.color], env); scene.add(me.group);
const traffic = Array.from({length: 21}, (_, i) => { const t = trafficCar(['sedan', 'suv', 'hatch', 'sedan', 'truck', 'estate', 'suv', 'van', 'sedan', 'hatch', 'truck', 'suv', 'estate', 'hatch', 'sedan', 'sedan', 'hatch', 'suv', 'estate', 'sedan', 'hatch'][i], env); scene.add(t.group); return Object.assign(t, {s: -999, lat: 0, v: 25, lane: 0, passed: true, hazard: 0, tip: [0, 0, 0, 0], off: (random() - .5) * .8}); });
const G = {mode: 'menu', s: 60, v: 42, lat: 1.8, lv: 0, st: 0, boost: .3, time: 40, next: CHECK, checks: 0, close: 0, combo: 0, comboT: 0, top: 0, hit: 0, safe: 0, spin: 0, roll: 0, pitch: 0, cl: 1.8, shake: 0, fov: 58, brake: 0, start: 60, boosting: false, rig: rig(), yaw: 0};
if (/^(localhost|127\.)/.test(location.hostname)) window.G = Object.assign(G, {shot(n, o = {}) { // staged frame for checking the look
  begin(); G.mode = 'play'; $('card').hidden = true; document.body.classList.add('play'); G.hold = true; if (o.s) G.s = o.s; G.off = 0; G.v = o.v ?? 55; G.safe = 99; K.u = 1; K.d = 0; K.b = 0; K.l = K.r = 0;
  traffic.forEach((t, i) => Object.assign(t, {s: G.s + (o.gap ?? 100) + i * 20, lane: [1, 3, 0, 2, 3, 0][i % 6], v: 30, cv: 30, change: 99, hazard: 0})); traffic.forEach(t => t.lat = LANES[t.lane]);
  for (let i = 0; i < n; i++) update(.016); if (o.brake) { K.d = 1; for (let i = 0; i < 6; i++) update(.016); } if (o.boost) { G.boost = 1; K.b = 1; for (let i = 0; i < 40; i++) update(.016); } hud(); draw(); K.u = K.d = K.b = 0; return G.s; }, traffic, scene, car: () => me, choose: (c, k) => choose(c, k), cam, composer, bloom, speed, crisp, shotRT, mirror, chunks, U, step: d => update(d), setQ: q => { quality = q; resize(); }, getQ: () => quality, setLevel: l => setLevel(l), getLevel: () => level, draw: () => draw(), renderer, wx, setWeather: (m, snap) => { setWeather(m, true); if (snap) wx.set(m, true); }, WX, tracks, times: async k => { setTime(k, true); useSky(await maker.get(k)); }, TIMES, light, moon, renderScene: () => draw(), sounds: () => debugAmbience()}); // handy while developing
const contacts = new Map(); // who is touching whom
// Traffic is dealt out evenly: each car goes where it has the most room, so there is always someone to pass and never a wall of them. The Sweepers get about half as many, to leave room to drift
const FLOW = {gap: 1, bends: 1.7, abreast: 38, from: 470, to: 960};
const lanesNear = (s, but, span = FLOW.abreast) => { const L = new Set(); for (const o of traffic) if (o !== but && abs(o.s - s) < span) L.add(o.lane); return L; };
function place(t, near) {
  if (t.dents) { mend(t); t.dents = null; } t.dyn = null; t.wreck = false; t.metAt = -99; t.cv = undefined; t.nudge = 0; t.tip.fill(0); for (const [k, c] of contacts) if (c.p.ref === t || c.q.ref === t) contacts.delete(k);
  const slow = !near && G.v < 21 && random() < .75, truck = t.kind === 'truck'; let best = null, score = 0; // crawling along? Then some come up from behind and pass you
  for (let k = 0; k < 30; k++) {
    const s = near ? G.s + 80 + random() * 860 : slow ? G.s - 90 - random() * 90 : G.s + FLOW.from + random() * (FLOW.to - FLOW.from), lane = truck ? 2 + (random() * 2 | 0) : random() * 4 | 0, v = truck ? 19.5 + random() : 26 - lane * 1.4 + random() * 1.6;
    const meet = s + (slow ? 0 : v * (s - G.s) / max(G.v - v, 20)), want = clamp(28 + (G.v - 30) * .45, 32, 47) * (road.zoneAt(meet) ? FLOW.bends : FLOW.gap); let room = 1e9, same = 1e9; for (const o of traffic) if (o !== t) { const d = abs(o.s - s) - o.half - t.half; room = min(room, d); if (o.lane === lane) same = min(same, d); }
    if (same < 45 || lanesNear(s, t).size > 1) continue; const q = min(room / want, 1.4) + min(same / 400, .4) + random() * .15; if (room > want * .62 && q > score) { score = q; best = {s, lane, v}; } }
  if (!best) { t.s = G.s - 2000; t.wait = .3 + random() * .5; t.lane = 3; t.lat = LANES[3]; t.v = 23; return; } // no room yet: hold it back rather than squeeze it in
  Object.assign(t, best, {wait: 0, lat: LANES[best.lane], passed: slow ? undefined : false, hazard: 0, change: 4 + random() * 9}); if (slow) t.passed = false;
}
// Keep a way through: where cars drift side by side across three lanes, the front one moves on and the last one drops back
let flowT = 0;
function makeRoom(dt) {
  if ((flowT -= dt) > 0) return; flowT = .2; const L = traffic.filter(t => !t.dyn && !t.wait && t.s > G.s - 20 && t.s < G.s + 900).sort((a, b) => a.s - b.s); for (const t of L) t.nudge = 0;
  L.forEach((a, i) => { const g = [a]; for (let j = i + 1; j < L.length && L[j].s - a.s < 46; j++) g.push(L[j]); if (g.length < 3 && new Set(g.map(o => o.lane)).size < 3) return; g[0].nudge = min(g[0].nudge, -5); g.at(-1).nudge = max(g.at(-1).nudge, 5); });
}

// ---------- Input
const K = {}, MAP = {ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', Space: 'h', ShiftLeft: 'b', ShiftRight: 'b'}, touch = matchMedia('(pointer: coarse)').matches;
addEventListener('keydown', e => {
  if (e.target.matches?.('input')) return; if (e.code === 'KeyN' && !e.repeat) return music.next(); if (e.code === 'KeyT' && !e.repeat) return nextWeather(); if (e.code === 'KeyV' && !e.repeat) return nextTime();
  if (e.code === 'KeyM' && !e.repeat) return sound(); if (e.code === 'KeyC' && !e.repeat) { nextCar(1); if (G.mode === 'play') say(me.name); return; }
  if (G.mode !== 'play' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !e.repeat) { e.preventDefault(); return nextCar(e.code === 'ArrowLeft' ? -1 : 1); }
  if (e.code === 'KeyQ' && !e.repeat) { const all = Object.keys(LEVELS); menu(true); return setLevel(all[(all.indexOf(level) + 1) % all.length]); } if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) pause(); return; }
  const k = MAP[e.code]; if (!k || G.mode !== 'play') return; if (!K[k]) press(k); e.preventDefault(); });
let newest = 0; function press(k) { K[k] = 1; if (k === 'l') newest = -1; if (k === 'r') newest = 1; } // with both held, the newer direction wins
addEventListener('keyup', e => { const k = MAP[e.code]; if (k) K[k] = 0; });
for (const [id, k] of [['tb', 'b'], ['tk', 'd'], ['th', 'h']]) { const b = $(id); b.onpointerdown = e => { press(k); try { b.setPointerCapture(e.pointerId); } catch {} }; b.onpointerup = b.onpointercancel = () => K[k] = 0; }
for (const id of ['tl', 'tr']) { // a thumb can slide from Left to Right without lifting
  const b = $(id), side = e => { const mid = ($('tl').getBoundingClientRect().right + $('tr').getBoundingClientRect().left) / 2, k = e.clientX < mid ? 'l' : 'r'; if (!K[k]) { K.l = K.r = 0; press(k); } };
  b.onpointerdown = e => { side(e); try { b.setPointerCapture(e.pointerId); } catch {} }; b.onpointermove = e => { if (e.buttons) side(e); }; b.onpointerup = b.onpointercancel = () => K.l = K.r = 0; }
addEventListener('contextmenu', e => touch && e.preventDefault());
addEventListener('blur', () => { for (const k in K) K[k] = 0; if (G.mode === 'play') pause(); });
function sound() { $('mute').textContent = toggleMute() ? 'Car sounds off' : 'Car sounds on'; } $('mute').onclick = e => { sound(); e.currentTarget.blur(); };

// ---------- Game flow
let best = 0; try { best = +localStorage.getItem('tidewater-best') || 0; } catch {}
function card(title, text, btn) { $('ttl').textContent = title; $('txt').textContent = text; $('go').textContent = btn; $('card').hidden = false; document.body.classList.remove('play'); $('go').focus({preventScroll: true}); }
let jukebox = false; // songs start with the first drive; after that Play and Pause decide
function begin() {
  startSound(); if (!jukebox) { jukebox = true; music.ready.then(() => music.play()); } tab('mpanel', false); tab('panel', false); $('card').hidden = true; document.body.classList.add('play'); $('go').blur();
  if (G.mode === 'pause') { G.mode = 'play'; return; }
  Object.assign(G, {mode: 'play', v: 22, boost: .35, time: 40, start: G.s, next: G.s + CHECK, checks: 0, close: 0, combo: 0, top: 0, hit: 0, safe: 1.5, spin: 0, slide: 0, yaw: 0, lv: 0, dyn: null, rig: rig(), drift: null, drifts: 0, fined: 0, crashes: 0, lurch: [0, 0]});
  contacts.clear(); if (me.dents) { mend(me); me.dents = null; } if (me.tip) me.tip.fill(0);
  traffic.forEach(t => t.s = -999); traffic.forEach(t => place(t, true)); say('Go');
}
function pause() { if (window.G?.hold) return; if (G.mode === 'play') { G.mode = 'pause'; card('Paused', 'Take a breath. The rain will wait.', 'Keep driving'); } else if (G.mode === 'pause') begin(); }
function finish() {
  G.mode = 'over'; const km = (G.s - G.start) / 1000, rec = km > best; if (rec) { best = km; try { localStorage.setItem('tidewater-best', km); } catch {} }
  card(rec ? 'New best run' : 'Out of time', `You drove ${km.toFixed(2)} km through ${G.checks} checkpoint${G.checks === 1 ? '' : 's'}, with ${G.close} close pass${G.close === 1 ? '' : 'es'} and a top speed of ${Math.round(G.top * 3.6)} km/h.` + (G.drifts > 300 ? ` Best drift: ${Math.round(G.drifts / 10) * 10} points.` : '') + (rec ? '' : ` Your best is ${best.toFixed(2)} km.`), 'Drive again');
}
// ---------- Garage
const CARS = Object.keys(GARAGE), share = (k, v) => (v / max(...CARS.map(c => GARAGE[c][k])) - .55) / .45; // bars exaggerate the differences so they can be seen
function choose(car, color = pick.color) {
  Object.assign(pick, {car, color}); try { localStorage.setItem('tidewater-car', JSON.stringify(pick)); } catch {}
  const old = me; me = playerCar(car, COLORS[color], env); if (old !== me) { scene.remove(old.group); scene.add(me.group); me.group.traverse(solid); if (skies) { const e = envs.get(hour); me.group.traverse(o => { const m = o.material; if (m?.envMap && e && m.envMap !== e) { m.envMap = e; m.userData.shine ??= m.envMapIntensity; m.envMapIntensity = m.userData.shine * T.env; } }); } }
  $('carname').textContent = me.name; $('carnote').textContent = me.note; $('kmh').textContent = `${Math.round(me.top * 3.6 / 5) * 5} km/h`;
  for (const [id, k] of [['b1', 'top'], ['b2', 'pull'], ['b3', 'grip']]) $(id).style.width = 100 * clamp(share(k, me[k]), .08, 1) + '%';
  for (const b of $('colors').children) b.setAttribute('aria-pressed', b.dataset.c === color);
}
const nextCar = d => choose(CARS[(CARS.indexOf(pick.car) + d + CARS.length) % CARS.length]);
for (const c in COLORS) { const b = document.createElement('button'); b.dataset.c = c; b.title = b.ariaLabel = c; b.style.setProperty('--c', '#' + new THREE.Color(COLORS[c]).multiplyScalar(c === 'White' || c === 'Black' ? 1 : 1.7).getHexString()); b.onclick = () => choose(pick.car, c); $('colors').append(b); }
$('prev').onclick = () => nextCar(-1); $('nextcar').onclick = () => nextCar(1); choose(pick.car);
function setWeather(m, quiet) { wx.set(m); for (const b of $('weather').children) b.setAttribute('aria-pressed', b.dataset.w === m); $('wbtn').textContent = MODES[m].name; try { localStorage.setItem('tidewater-weather', m); } catch {} if (!quiet && G.mode === 'play') say(MODES[m].name); }
const nextWeather = () => { const k = Object.keys(MODES); setWeather(k[(k.indexOf(wx.mode) + 1) % k.length]); };
for (const m in MODES) { const b = document.createElement('button'); b.dataset.w = m; b.textContent = MODES[m].name; b.onclick = e => { startSound(); setWeather(m); if (e.detail) b.blur(); }; $('weather').append(b); }
for (const k in TIMES) { const b = document.createElement('button'); b.dataset.t = k; b.textContent = TIMES[k].name; b.onclick = e => { startSound(); setTime(k); if (e.detail) b.blur(); }; $('times').append(b); }
$('tbtn').onclick = e => { nextTime(); if (e.detail) e.currentTarget.blur(); };
$('wbtn').onclick = e => { nextWeather(); if (e.detail) e.currentTarget.blur(); };
{ let m; try { m = localStorage.getItem('tidewater-weather'); } catch {} setWeather(Object.hasOwn(MODES, m ?? '') ? m : 'clear', true); wx.set(wx.mode, true); }
let msgT = 0; function say(t) { $('msg').textContent = t; $('msg').style.opacity = 1; msgT = 1.3; }
$('go').onclick = begin;
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'play') pause(); sleepSound(document.hidden); });
{ let v = .6; try { v = parseFloat(localStorage.getItem('tidewater-weather-volume')); } catch {} if (!(v >= 0 && v <= 1)) v = .6; $('wvol').value = v; ambienceLevel(v); $('wvol').oninput = e => { startSound(); ambienceLevel(+e.target.value); try { localStorage.setItem('tidewater-weather-volume', e.target.value); } catch {} }; }

// ---------- Simulation
const tmp = new THREE.Vector3();
const KG = {coupe: 1480, super: 1420, sedan: 1540, suv: 2050, van: 2280, hatch: 1240, estate: 1620, truck: 11800};
const ramp = (x, a, b) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const grip = () => { const wet = 1 - (G.inside || 0); return .92 - .30 * WX.uRain.value * wet - .60 * WX.uCover.value * wet; };
// Hand a car over to the physics, moving exactly as it was
function free(o, extra = {}) { const mine = o === me, kind = o.kind; return body({ref: o, hl: o.half, hw: o.w, m: KG[kind] || 1500, stiff: kind === 'truck' ? 1.7 : kind === 'van' || kind === 'suv' ? 1.12 : 1, x: mine ? G.lat : o.lat, y: mine ? G.s : o.s, vx: mine ? G.lv : 0, vy: mine ? G.v : o.cv ?? o.v, psi: mine ? G.yaw || 0 : 0, r: mine ? G.rig.r : 0, ...extra}); }
const near2 = (a, b) => abs(a.y - b.y) < a.hl + b.hl + 1.2 && abs(a.x - b.x) < max(a.hl, a.hw) + max(b.hl, b.hw) + .6;
// Drifting earns points for angle and speed. Link corners without straightening for long and it multiplies; every 1000 points buys a second. A crash loses the lot
function drifted(dt, play) {
  const D = G.drift ||= {pts: 0, idle: 9, chain: 1, dir: 0}, b = G.rig.beta, on = play && !G.dyn && abs(b) > .17 && G.v > 12; D.idle = on ? 0 : D.idle + dt;
  if (G.dyn && D.pts) { D.pts = 0; D.chain = 1; $('drift').classList.remove('on'); return; }
  if (on) { const d = Math.sign(b); if (D.dir && d !== D.dir && D.pts > 150) D.chain = min(5, D.chain + 1); D.dir = d; D.pts += min(abs(b) * 57.3, 55) * G.v * .62 * dt * D.chain; G.boost = min(1, G.boost + dt * .14); }
  if (D.pts > 40) { $('drift').classList.add('on'); $('dpts').textContent = Math.round(D.pts / 10) * 10; $('dx').textContent = D.chain > 1 ? `×${D.chain}` : ''; }
  if (D.pts && D.idle > 1.3) { const won = floor(D.pts / 1000); if (won && play) { G.time += won; say(`Drift ${Math.round(D.pts / 10) * 10}, +${won} second${won > 1 ? 's' : ''}`); chime(); } G.drifts = max(G.drifts || 0, D.pts); D.pts = 0; D.chain = 1; D.dir = 0; $('drift').classList.remove('on'); }
}
function penalty(text = 'Crash') { if (G.fined > 0 || G.mode !== 'play') return; G.fined = 1.6; G.time = max(0, G.time - 2); G.combo = 0; G.crashes = (G.crashes || 0) + 1; say(`${text}, −2 seconds`); const e = $('fine'); e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); }
function collide(dt, steer, gas, brake) {
  G.fined -= dt; let left = dt; const mu = grip();
  if (!G.dyn && G.safe <= 0) { // find the exact moment of first contact inside this frame, however fast the cars are closing
    let first = 2, who = null; for (const t of traffic) { if (abs(t.s - G.s) > 16 || abs(t.lat - G.lat) > 5) continue; const now = free(me), it = t.dyn || free(t), rx = (now.vx - it.vx) * dt, ry = (now.vy - it.vy) * dt, n = Math.ceil(Math.hypot(rx, ry) / .07) + 1;
      for (let k = 0; k <= n; k++) { const f = k / n; if (f >= first) break; const p = {...now, x: now.x - rx * (1 - f), y: now.y - ry * (1 - f)}; if (near2(p, it) && overlap(p, it)) { first = f; who = t; break; } } }
    if (who) { left = dt * (1 - first); G.dyn = free(me); G.dyn.x -= G.dyn.vx * left; G.dyn.y -= G.dyn.vy * left; if (!who.dyn) { who.dyn = free(who); who.dyn.y -= who.dyn.vy * left; } } }
  const list = traffic.filter(t => t.dyn).map(t => t.dyn); if (G.dyn) list.unshift(G.dyn); if (!list.length) { scrapeSound(0); return; }
  const others = traffic.filter(t => !t.dyn && list.some(b => abs(b.y - t.s) < 22)), was = list.map(b => [b, b.vx, b.vy]);
  for (const b of list) { const mine = b.ref === me, d = drift(b), v = Math.hypot(b.vx, b.vy);
    if (mine) { b.steer = clamp(steer * .42 * min(1, 13 / (v + 3)) + (b.age > .12 ? clamp(d * .75, -.5, .5) : 0), -.55, .55); b.gas = gas && abs(b.psi) < .9 && b.age > .25 ? me.pull : 0; b.brake = brake ? 1 : abs(d) > .5 ? .30 : 0; b.help = b.age > .15 ? .8 : .3; if (b.quiet > .28 && v > 6) { const want = clamp(d * 3.2, -2.3, 2.3); b.r += (want - b.r) * min(1, dt * 5.5 * (mu > .5 ? 1 : .6)); } } // stability control: brakes single wheels to swing the car back in line
    else { b.steer = b.age > .45 ? clamp(d * .5, -.45, .45) : 0; b.brake = b.ref.wreck || b.hurt > 4 || abs(b.psi) > .4 ? (b.age > .6 ? .60 : 0) : .20; b.help = b.age > .5 ? 1.0 : 0; } }
  let rub = 0; const steps = max(1, Math.round(left / STEP)), h = left / steps;
  for (let n = 0; n < steps; n++) {
    if (n % 6 === 0) for (const t of others) if (!t.dyn && !t.taken) { const it = free(t); it.y -= it.vy * (steps - n) * h; if (list.some(b => near2(b, it) && overlap(b, it))) { t.dyn = it; list.push(it); was.push([it, 0, it.vy]); } }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const p = list[i], q = list[j]; if (!near2(p, q)) continue; const ids = [p, q].map(b => b.ref === me ? 'me' : traffic.indexOf(b.ref)), key = ids.join('-'); let c = contacts.get(key); if (!c || c.p !== p || c.q !== q) { if (!overlap(p, q)) continue; contacts.set(key, c = new Contact(p, q)); } const before = c.touching; c.step(h); if (c.touching && !before) landed(c); rub = max(rub, c.rub * .4); }
    for (const b of list) { const into = wall(b, 9, h); if (into > 1.2 && !(b.bang > 0)) { b.bang = .5; bangWall(b, into); } b.bang -= h; if (b.wall) { rub = max(rub, b.wall.rub * .5); b.scar = b.scar || {}; bendWall(b); } tyres(b, mu, h); move(b, h); const kb = bend(b.y), wide = max(1 - kb * b.x, .3), rb = kb * b.vy / wide, vb = b.vx; b.vx -= rb * b.vy * h; b.vy += rb * vb * h; b.psi -= rb * h; b.y += b.vy * h * (1 / wide - 1); } }
  for (const c of contacts.values()) if (c.max > (c.shown || 0) + .025) { c.shown = c.max; foldBoth(c); }
  for (const [b, vx, vy] of was) feel(b, b.vx - vx, b.vy - vy, dt);
  if (rub > 2e3) { const c = [...contacts.values()].find(c => c.touching && c.at), w = G.dyn?.wall, at0 = w ? [w.y, w.x] : c ? [c.at.y, c.at.x] : null; if (at0) for (let i = 0; i < min(6, rub / 2.5e4 + 1); i++) emit(at0[0] + random() * .6, at0[1], .35 + random() * .4, roadVel((random() - .5) * 5, (G.dyn || list[0]).vy * (.75 + random() * .3), 1 + random() * 3.5), true, .25 + random() * .45); }
  scrapeSound(G.dyn ? min(rub / 1.6e5, 1) : 0, G.dyn && G.dyn.slip > 2.5 && !WX.uCover.value ? min(G.dyn.slip / 14, 1) * (1 - .6 * WX.uRain.value) : 0);
  // give control back once a car is truly under control: not spinning, not sliding sideways, pointing down the road
  for (const b of list) { const o = b.ref, mine = o === me, v = Math.hypot(b.vx, b.vy), d = drift(b); if (b.slip > 2.2 && v > 3) skid(b);
    if (v < 7 && abs(b.psi) > .3 && b.quiet > .35 && (mine || !o.wreck)) { b.r = clamp(-b.psi * 2.2, -2.0, 2.0); b.vx *= 1 - 2 * dt; }
    const calmed = b.quiet > .22 && abs(b.r) < .45 && abs(d) < .13 && abs(b.psi) < .20; b.ok = calmed ? (b.ok || 0) + dt : 0;
    if (mine) { G.s = b.y; G.lat = b.x; G.v = max(0, b.vy); G.lv = b.vx; G.hurt = b.hurt; const pinned = b.age > 3.8 && v < 9; if (pinned) { G.safe = 1.5; G.lat = clamp(G.lat, -7.5, 7.5); G.lv = 0; } if (b.ok > .10 || b.quiet > 3.2 || pinned) { G.yaw = b.psi; G.spin = 0; G.dyn = null; Object.assign(G.rig, {r: b.r, st: 0, hb: 0, hands: 1, trim: 0, Ff: 0, Fr: 0}); for (const [k, c] of contacts) if (c.p === b || c.q === b) { c.touching = false; contacts.delete(k); } } }
    else { o.s = b.y; o.lat = b.x; o.cv = b.vy; o.hazard = 9; if (v < .5 && b.age > 1 && !o.wreck) { o.wreck = true; } if (b.ok > .5 && b.hurt < 4 && v > 6 && !o.wreck) { o.dyn = null; o.v = max(13, b.vy * .85); o.lane = LANES.reduce((a, L, i) => abs(L - o.lat) < abs(LANES[a] - o.lat) ? i : a, 0); o.hazard = 6; o.change = 12; } } }
}
// What a hit does to everything around it
const roadVel = (x, y, up, v = new THREE.Vector3()) => { const h = heading(G.s); return v.set(sin(h) * y + cos(h) * x, up, -cos(h) * y + sin(h) * x); };
function landed(c) {
  const hit = c.hit || 0, mine = c.p.ref === me || c.q.ref === me, loud = clamp(hit / 26, .10, 1) * (mine ? 1 : clamp(1 - abs(c.p.y - G.s) / 90, 0, .7)); if (loud > .02) crashSound(loud, clamp((c.at.x - G.lat) / 4, -.7, .7), hit > 5); if (mine) { for (const b of [c.p, c.q]) if (b.ref !== me) b.ref.passed = true; const o = c.p.ref === me ? c.q.ref : c.p.ref, now = U.uT.value; if (hit > .4 && !(now - o.metAt < 6)) penalty('Crash'); o.metAt = now; if (G.dyn) G.dyn.fined = true; }
  const n = min(46, 3 + hit * 1.5 | 0), y = (c.p.vy + c.q.vy) / 2, x = (c.p.vx + c.q.vx) / 2; if (hit > 2.5) for (let i = 0; i < n; i++) shard(c.at.y, c.at.x + (random() - .5) * c.at.width, .35 + random() * .5, roadVel(x + (random() - .5) * (3 + hit * .22), y + (random() - .35) * hit * .45, 1.5 + random() * (2 + hit * .10)), i % 5 < 2 ? 0 : i % 5 === 2 ? 1 : i % 5 === 3 ? 2 : 3, (random() < .5 ? c.p : c.q).ref);
  if (hit > 6) for (let i = 0; i < min(18, hit); i++) emit(c.at.y, c.at.x + (random() - .5) * 1.4, .4 + random() * .4, roadVel((random() - .5) * 5, y * (.8 + random() * .3), .6 + random() * 2), false, .5 + random() * .8);
}
// Sliding into the wall after a crash is part of the same accident, so it is fined once
function bangWall(b, into) { const mine = b.ref === me; if (mine || abs(b.y - G.s) < 60) crashSound(clamp(into / 14, .08, .9) * (mine ? 1 : .4), b.wall.side * .6, into > 5); if (mine && into > 2.5 && !b.fined) { b.fined = true; penalty('Hit the wall'); } for (let i = 0; i < min(16, into * 2); i++) shard(b.wall.y, b.wall.x, .4 + random() * .4, roadVel(-b.wall.side * random() * into * .6, b.vy * (.7 + random() * .4), 1 + random() * 3), i % 3 ? 3 : 0, b.ref); }
function dentOf(b, id, wx0, wy0, nx, ny, depth, wide) { const s = sin(b.psi), c = cos(b.psi), rx = wx0 - b.x, ry = wy0 - b.y, side = nx * c - ny * s, along = nx * s + ny * c, end = abs(along) > .7; const o = b.ref, D = o.dents ||= new Map(), was = D.get(id); if (depth < (was?.depth || 0) + .02) return;
  let x = rx * c - ry * s, z = -(rx * s + ry * c); if (end) z = along > 0 ? o.half : -o.half; else x = -sign1(side) * o.w; D.set(id, {x: was?.x ?? x, z: was?.z ?? z, dx: end ? 0 : sign1(side), dz: end ? -sign1(along) : 0, depth: min(depth, end ? .70 : .42), wide: clamp(wide, .22, 1.1)}); o.fresh = true; }
const sign1 = x => x < 0 ? -1 : 1;
function foldBoth(c) { const o = c.at; if (!o) return; const T = c.p.stiff + c.q.stiff; dentOf(c.p, c, o.x, o.y, -o.nx, -o.ny, c.max * c.q.stiff / T, o.width / 2); dentOf(c.q, c, o.x, o.y, o.nx, o.ny, c.max * c.p.stiff / T, o.width / 2); }
function bendWall(b) { const w = b.wall; if (w.into < 1.5 && w.depth < .05) return; const front = (w.y - b.y) * cos(b.psi) + (w.x - b.x) * sin(b.psi) > 0; dentOf(b, 'wall' + w.side + front, w.x, w.y, -w.side, 0, min(w.depth + w.into * .012, .4), .5); }
// People feel the change of speed: the nose dives, the body rolls on its springs, the view lurches forward
function feel(b, dvx, dvy, dt) { const s = sin(b.psi), c = cos(b.psi), long = dvx * s + dvy * c, side = dvx * c - dvy * s, k = Math.hypot(dvx, dvy); b.hurt = max(0, (b.hurt || 0) + max(0, k - 14 * dt)); const T = b.ref.tip ||= [0, 0, 0, 0]; if (k > 14 * dt) { T[1] += -long * .036; T[3] += side * .050; if (b.ref === me) { G.shake = max(G.shake, clamp(k * .11, 0, 1)); G.hit = max(G.hit, clamp(k * .09, 0, 1)); G.lurch = G.lurch || [0, 0]; G.lurch[1] += -long * .30; } } }
const settleTip = (T, dt) => { for (const i of [0, 2]) { T[i + 1] += (-T[i] * 95 - T[i + 1] * 5.5) * dt; T[i] = clamp(T[i] + T[i + 1] * dt, -.15, .15); } };
// Glass, lamp and plastic pieces that bounce and stay on the road; dark tyre marks where wheels slide
const NS = 260, bits = Array.from({length: NS}, () => ({on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(), w: new THREE.Vector3(), k: 1})), bitGeo = new THREE.BufferGeometry(); bitGeo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.4, .5, .05, -.2, .1, 0, .55, -.5, 0, -.4, .1, 0, .55, -.2, .16, .1, .5, .05, -.2, -.2, .16, .1, .1, 0, .55, -.5, 0, -.4, -.2, .16, .1, .5, .05, -.2], 3)); bitGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(24), 2)); bitGeo.computeVertexNormals();
const bitMesh = new THREE.InstancedMesh(bitGeo, patch(std(0xffffff, .35, .1, {side: 2}), {dry: 1, spec: 5, sharp: 120, lit: 2.2}), NS); bitMesh.frustumCulled = false; bitMesh.layers.set(1); scene.add(bitMesh); let bitN = 0; const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), be = new THREE.Euler(), bs = new THREE.Vector3(), TINT = [new THREE.Color(.55, .02, .015), new THREE.Color(.55, .62, .66), new THREE.Color(.012, .012, .013)], tintOf = new THREE.Color();
for (let i = 0; i < NS; i++) { bitMesh.setMatrixAt(i, bm.makeScale(0, 0, 0)); bitMesh.setColorAt(i, TINT[2]); }
function shard(s, lat, y, v, kind, from) { const i = bitN++ % NS, b = bits[i]; at(s, lat, y, b.p); b.v.copy(v); b.on = true; b.k = kind === 1 ? .02 + random() * .035 : .03 + random() * random() * .12; b.w.set(random() * 20 - 10, random() * 20 - 10, random() * 20 - 10); b.a.set(random() * 6, random() * 6, random() * 6); bitMesh.setColorAt(i, kind === 3 ? tintOf.copy(from?.paint?.[0]?.color || TINT[2]) : TINT[kind]); bitMesh.instanceColor.needsUpdate = true; }
function flyBits(dt) { let any = false; bits.forEach((b, i) => { if (!b.on) return; any = true; b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt); if (b.p.y < .02) { b.p.y = .02; if (abs(b.v.y) < .7) b.v.y = 0; else b.v.y *= -.32; b.v.x *= 1 - min(1, 5 * dt); b.v.z *= 1 - min(1, 5 * dt); b.w.multiplyScalar(1 - min(1, 7 * dt)); } b.a.addScaledVector(b.w, dt); bitMesh.setMatrixAt(i, bm.compose(b.p, bq.setFromEuler(be.set(b.a.x, b.a.y, b.a.z)), bs.setScalar(b.k))); if (b.v.lengthSq() < .02) b.on = false; }); if (any) bitMesh.instanceMatrix.needsUpdate = true; }
const NK = 420, marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(.21, 1).rotateX(-PI / 2), new THREE.MeshBasicMaterial({color: 0x020202, transparent: true, opacity: .42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2}), NK); marks.frustumCulled = false; marks.layers.set(1); marks.renderOrder = 1; scene.add(marks); let markN = 0; for (let i = 0; i < NK; i++) marks.setMatrixAt(i, bm.makeScale(0, 0, 0));
function skid(b) { const v = Math.hypot(b.vx, b.vy); if (abs(b.y - (b.markY ?? -99)) + abs(b.x - (b.markX ?? -99)) < .55) return; const len = Math.hypot(b.y - (b.markY ?? b.y - .6), b.x - (b.markX ?? b.x)); b.markY = b.y; b.markX = b.x; const s = sin(b.psi), c = cos(b.psi), dir = Math.atan2(b.vx, b.vy); if (len < 4) for (const f of [b.a, -b.b]) for (const w of [-1, 1]) { const x = b.x + s * f + c * w * b.hw * .85, y = b.y + c * f - s * w * b.hw * .85; at(y - cos(dir) * len * .5, x - sin(dir) * len * .5, .012, tmp); marks.setMatrixAt(markN++ % NK, bm.compose(tmp, bq.setFromEuler(be.set(0, -heading(y) - dir, 0)), bs.set(1, 1, len * 1.01))); } marks.instanceMatrix.needsUpdate = true; if (random() < .5 && WX.uRain.value < .5) emit(b.y - c * b.b, b.x - s * b.b, .2, roadVel(0, b.vy * .4, .8), false, .7); }
function update(dt) {
  const play = G.mode === 'play', auto = !play; U.uT.value += dt;
  let steer = K.l && K.r ? newest : (K.r ? 1 : 0) - (K.l ? 1 : 0), gas = K.u || (touch && !K.d) ? 1 : 0, brake = K.d ? 1 : 0, want = !!K.b && play;
  if (auto) { // demo driver for the title screen: aim for the emptiest lane
    const room = LANES.map(L => min(260, ...traffic.filter(t => t.s > G.s - 7 && abs(t.lat - L) < 2.4).map(t => t.s - G.s)) - abs(L - G.lat) * 5 - abs(L - 1.8) * 2 - (traffic.some(t => t.s > G.s - 11 && t.s < G.s + 11 && (t.lat - G.lat) * (L - G.lat) > 0 && abs(t.lat - G.lat) > 1.9 && abs(t.lat - G.lat) < abs(L - G.lat) + 2.2) ? 900 : 0)); // never across a car that is alongside
    let hold = false; for (const t of traffic) { const gap = t.s - t.half - G.s - me.half, tv = t.cv ?? t.v; if (gap > -2 && abs(t.lat - G.lat) < t.w + me.w + .35 && G.v > tv && gap < (G.v - tv) ** 2 / 14 + 5) hold = true; }
    const d = LANES[room.indexOf(max(...room))] - G.lat; steer = clamp(clamp(d * .95, -3.4, 3.4) / 4.6, -.75, .75); { const v = min(46, road.demo(G.s + 6)); gas = G.v < v && !hold ? 1 : 0; brake = hold ? 1 : G.v > v + 3 ? min(1, (G.v - v) / 12) : 0; } want = false; }
  G.boosting = want && G.boost > 0 && (G.boosting || G.boost > .08); if (G.boosting) G.boost = max(0, G.boost - dt * .3); if (G.boosting && !G.lit) { G.kick = 1; } G.lit = G.boosting;
  const top = me.top + (G.boosting ? 19 : 0);
  // The driving itself lives in drive.js; a crash takes over until the car is back under control
  const F = FEEL[me.kind], hand = K.h && play ? 1 : 0, acc = gas || G.boosting ? (me.pull + (G.boosting ? me.kick : 0)) * max(0, 1 - (G.v / top) ** 2.2) - (G.v > top ? 7 : 0) : -3 - G.v * .035, was = G.v;
  if (!G.dyn) { const c = G.rig, inside = G.inside || 0; Object.assign(c, {x: G.lat, y: G.s, vx: G.lv, vy: G.v, psi: G.yaw || 0});
    drive(c, F, steer, {gas: gas || G.boosting ? 1 : 0, brake, hand, push: acc, mu: 1 - (1 - inside) * (.14 * WX.uRain.value + .32 * WX.uCover.value), bend, follow: auto ? 1 : 0}, dt);
    G.lat = c.x; G.s = max(c.y, G.s - 2); G.lv = c.vx; G.v = max(0, c.vy); G.yaw = c.psi; G.spin = 0; }
  G.st = G.dyn ? ease(G.st, steer, 9, dt) : G.rig.st; G.acc = (G.v - was) / max(dt, .001); G.brake = brake; G.top = max(G.top, G.v);
  const slipping = G.dyn ? 0 : G.v > 6 ? ramp(max(G.rig.rear, G.rig.hb * .3), .17, .42) : 0; G.slide = slipping * (Math.sign(-G.rig.beta) || 1); drifted(dt, play);
  const edge = 9 - me.w; if (!G.dyn && abs(G.lat) > edge) { const sd = Math.sign(G.lat); const hard = max(0, G.lv * sd); if (play && hard > (abs(bend(G.s)) > .0025 ? 10 : 5) && G.safe <= 0) { G.lat = sd * (edge - .02); G.dyn = free(me); } G.lat = sd * edge; if (hard) { G.lv = -sd * min(hard * .25, 2); if (G.yaw * sd > 0) { G.yaw *= .6; G.rig.r = -sd * .12; } } if (!auto) { G.v *= 1 - .4 * dt - min(max(0, hard - 3) * .006, .04); G.shake = max(G.shake, .25); for (let i = 0; i < 2; i++) emit(G.s - random() * 2, sd * 9, .45, tmp.set(-sd * random() * 4, random() * 4, -G.v * .7), true, .4); } }
  if (G.dyn) { G.roll = ease(G.roll, 0, 4, dt); G.pitch = ease(G.pitch, 0, 4, dt); G.rig.roll = G.roll; G.rig.pitch = G.pitch; G.rig.rollV = G.rig.pitchV = 0; } else { G.roll = G.rig.roll; G.pitch = G.rig.pitch; }
  G.kick = ease(G.kick || 0, 0, 5.5, dt); G.spin = ease(G.spin, 0, 3, dt); G.shake = ease(G.shake, 0, 4, dt); G.hit = ease(G.hit, 0, 3, dt); G.safe -= dt;
  if ((G.comboT -= dt) < 0) G.combo = 0;

  makeRoom(dt); const pace = clamp(G.v / 36, .74, 1); let lead = null; for (const t of traffic) if (!t.wait && !t.dyn && t.s > G.s && (!lead || t.s < lead.s)) lead = t; // take it easy and traffic does too; with an empty road ahead, the nearest car lets you catch up
  for (const t of traffic) {
    if (t.wait > 0) { t.wait -= dt; if (t.wait > 0) { t.s = G.s - 2000; continue; } place(t, false); if (t.wait > 0) continue; } else if (t.s < G.s - ((t.cv ?? 0) > G.v + 1 ? 230 : 60) || t.s > G.s + 1250) { place(t, false); if (t.wait > 0) continue; }
    if (t.dyn) { t.hazard = 9; continue; }
    let v = min(t.v * pace + (t.nudge || 0), road.easy(t.s + 4) + 2); if (t === lead && t.s > G.s + 120) v = min(v, max(13, G.v * .72)); const see = (os, ol, ov, oh) => { if (abs(ol - t.lat) < 2.1 && os > t.s) v = min(v, Math.sqrt(max(0, ov * abs(ov) + 2 * 5.2 * max(os - t.s - oh - t.half - 5, 0)))); }; for (const o of traffic) if (o !== t) see(o.s, o.lat, o.cv ?? o.v, o.half); if (play) see(G.s, G.lat, G.v, me.half + .6);
    const stuck = v < t.v - 3 && (t.cv ?? v) < t.v - 2; if ((t.change -= dt * (stuck ? 4 : 1)) < 0) { t.change = 6 + random() * 9; const go = stuck ? [t.lane - 1, t.lane + 1].filter(l => l >= 0 && l < 4 && !traffic.some(o => o !== t && o.lane === l && abs(o.s - t.s) < 28 + o.half)).sort(() => random() - .5)[0] : clamp(t.lane + (random() < .5 ? -1 : 1), t.kind === 'truck' ? 2 : 0, 3), gap = t.s - G.s; // never across your nose, never into a gap that would shut the road
      if (go !== undefined && (gap > 85 || (gap < -15 && (gap < -160 || abs(LANES[go] - G.lat) > 2.6))) && !traffic.some(o => o !== t && o.lane === go && abs(o.s - t.s) < 28 + o.half)) { const L = lanesNear(t.s, t); L.add(go); if (L.size < 3 || stuck) t.lane = go; } }
    t.cv ??= v; { const a = clamp((v - t.cv) * 2.5, -9.4 * grip(), 2.4); t.cv = max(0, t.cv + a * dt); t.brakes = ease(t.brakes || 0, a < -1.2 ? 1 : 0, 14, dt); } t.s += t.cv * dt / (1 - bend(t.s) * t.lat); const x = t.lat; t.lat += clamp(LANES[t.lane] + t.off + .10 * sin(t.s * .021 + t.off * 40) - t.lat, -1.5 * dt, 1.5 * dt);
    const ds = t.s - G.s, dl = abs(t.lat - G.lat), reach = t.half + me.half - .05;
    if (play) {
      if (!t.passed && ds < -reach + 1.5) { t.passed = true; if (dl < t.w + me.w + .95 && G.v - t.cv > 9 && G.safe <= 0 && !G.dyn) { G.close++; G.combo = min(G.combo + 1, 5); G.comboT = 5; G.boost = min(1, G.boost + .1 + G.combo * .03); whoosh(); say(G.combo > 1 ? `Close pass ×${G.combo}` : 'Close pass'); } }
    }
    at(t.s, t.lat, 0, t.group.position); t.group.rotation.y = -heading(t.s) - (t.lat - x) / max(dt, .001) / 28; t.wheels.forEach(w => w.rotation.x -= t.cv * dt / .35);
  }
  collide(dt, steer, gas, brake); flyBits(dt);
  for (const o of [me, ...traffic]) if (o.fresh) { o.fresh = false; crumple(o, [...o.dents.values()]); }
  for (const t of traffic) { settleTip(t.tip, dt); if (t.dyn) { at(t.s, t.lat, 0, t.group.position); t.group.rotation.set(t.tip[0], -heading(t.s) - t.dyn.psi, t.tip[2], 'YXZ'); t.wheels.forEach((w, i) => { w.rotation.order = 'YXZ'; if (t.dyn.brake < .5) w.rotation.x -= t.cv * dt / .35; w.rotation.y = (i < 2 ? -t.dyn.steer : 0) + (w.userData.toe || 0); }); if (t.wreck && t.dents?.size && random() < .25 && abs(t.s - G.s) < 120) emit(t.s + cos(t.dyn.psi) * t.half * .7, t.lat + sin(t.dyn.psi) * t.half * .7, .9, roadVel((random() - .5) * .6, .2, 1.1 + random()), false, 1 + random()); } else t.group.rotation.order = 'YXZ'; t.hazard = max(0, t.hazard - dt); t.lights?.(t.brakes || (t.dyn?.brake > .3 ? 1 : 0), t.hazard > 0 && U.uT.value * 1.5 % 1 < .5, dt); }
  if (play) { const z = road.zoneAt(G.s + 70); if (z && z !== G.zone) say(`${z.name} ahead: Space to drift`); G.zone = z; }
  if (play) {
    G.time -= dt;
    if (G.s > G.next) { G.checks++; G.next += CHECK; const add = Math.round(road.fair(G.next - CHECK, G.next) * max(.86, 1.12 - G.checks * .02)); G.time += add; G.boost = min(1, G.boost + .25); say(`Checkpoint, +${add} seconds`); chime(); }
    if (G.time <= 0) finish();
  }
  // a small nudge from the air of each car you overtake
  if (play) for (const t of traffic) { const d = t.s - G.s + G.back, side = abs(t.lat - G.lat); if ((t.ear ?? 1) > 0 && d <= 0 && G.v - t.cv > 8 && side < 4) { const near = 1 / (1 + max(0, side - 1.9) * .55); G.shake = max(G.shake, .10 * near); if (G.lens && !calm) G.lens.veerV += Math.sign(G.lat - t.lat) * near * min((G.v - t.cv) / 22, 1.6) * 7; } t.ear = d; } // you lean away from what you nearly hit
  // tyre spray
  const yaw0 = G.yaw || 0;
  if (G.v > 14) for (const sd of [-1, 1]) if (random() < .4) emit(G.s - 1.9 - random() * G.v * dt, G.lat + sd * .85 + (random() - .5) * .3, .12, tmp.set((random() - .5) * 2 + sd * .5, .7 + random() * 1.5, -G.v * .62), false, .35 + random() * .35);
  if (abs(G.slide) > .3 && !G.dyn) skid(Object.assign(G.skid ||= {}, {x: G.lat, y: G.s, vx: G.lv, vy: G.v, psi: G.yaw, a: me.half * .6, b: me.half * .62, hw: me.w})); if (abs(G.slide) > .3) for (const sd of [-1, 1]) for (let i = 0; i < 2; i++) emit(G.s - 1.8 - random() * G.v * dt, G.lat + sd * .85 - sin(yaw0) * 1.8, .15, tmp.set((random() - .5) * 3 + G.lv * .3, .8 + random() * 2, -G.v * .5), false, .5 + random() * .6);
  for (const t of traffic) if (abs(t.s - G.s - 40) < 70 && random() < .16) emit(t.s - t.half + random(), t.lat + (random() - .5) * t.w * 2, .15, tmp.set((random() - .5) * 2, .6 + random() * 1.6, -t.cv * .6), false, .5 + random() * .6);
  const pp = pg.attributes.position, pd = pg.attributes.data;
  parts.forEach((q, i) => { q.life -= dt; if (q.life > 0) { q.v.y -= (q.spark ? 12 : 1) * dt; q.p.addScaledVector(q.v, dt); if (q.p.y < .03) { q.p.y = .03; q.v.y *= -.4; } } pp.setXYZ(i, q.p.x, q.p.y, q.p.z); pd.setXY(i, max(0, q.life / q.t), q.spark ? 1 : 0); }); pp.needsUpdate = pd.needsUpdate = true;
  pressSnow();
  layRoad(G.s); wx.update(dt, G, me, traffic, G.mode === 'menu'); weatherClock(U.uT.value); const cover = WX.uCover.value; for (const p of piles) { p.visible = cover > .03 && !p.userData.roofed; p.scale.y = max(cover, .01); }
  light(cover);
  { const l = lapOf(G.s - G.back), d = smooth01((l - TUN[0] + 6) / 26) * smooth01((TUN[1] + 4 - l) / 22); G.inside = d; WX.uFlash.value *= 1 - .92 * d; if (d > .5) U.uBeam.value = max(U.uBeam.value, .8); beam.intensity = 420 * U.uBeam.value; }
  { const d = G.inside, u = crisp.uniforms, go = (a, b) => a + (b - a) * d; u.uSat.value = go(T.sat, 1.02); u.uCon.value = go(T.con, .12); u.uTint.value.fromArray(T.tint).multiplyScalar(1 - d); bloom.strength = go(T.bloom, .26); } // the bore has its own lamps and its own mood, whatever the hour
  renderer.toneMappingExposure = (T.exp * (1 - .17 * cover * (T.lamp === 1 ? 1 : .8)) * (1 - G.inside) + 1.5 * G.inside) * (G.adapt = 1 + ((G.adapt ?? 1) - 1) * exp(-dt * 1.5)); if (!calm && G.mode !== 'pause' && (G.under ?? false) !== (G.inside > .5)) { G.under = G.inside > .5; G.adapt = T.lamp === 1 ? (G.under ? 1.30 : .74) : G.under ? .66 : 1.32; } // eyes need a moment crisp.uniforms.uLens.value = max(WX.uRain.value, 0) * (WX.uRain.value > .3 ? 1 : 0); crisp.uniforms.uTime.value = U.uT.value;
  if ((msgT -= dt) < 0) $('msg').style.opacity = 0;
  engineSound(G.v, gas, G.boosting ? 1 : 0, play, music.playing(), WX.uCover.value * (1 - (G.inside || 0)), G.inside || 0); weatherSound();
  view(dt);
}
// Tyres mark the snow wherever they roll, slide or spin
const feet = o => o.feet ||= o.wheels.map(w => [w.position.x, w.position.z]);
function pressSnow() {
  roadMat.uniforms.uKT.value = U.uT.value % CLOCK; marks.material.opacity = .42 * (1 - WX.uCover.value); if (WX.uCover.value < .02) { tracks.reset(); return; }
  const mine = G.dyn, cars = [{id: 'me', s: G.s, lat: G.lat, yaw: mine ? mine.psi : (G.yaw || 0) + (G.spin || 0), wheels: feet(me), half: .125, heavy: me.kind === 'suv' || me.kind === 'van' ? .5 : 0, slip: clamp(mine ? mine.slip / 5 : max(abs(G.slide || 0), G.brake && G.v > 8 ? .45 : 0), 0, 1)}];
  traffic.forEach((t, i) => cars.push({id: i, s: t.s, lat: t.lat, yaw: t.dyn ? t.dyn.psi : 0, wheels: feet(t), half: t.kind === 'truck' ? .17 : .12, heavy: t.kind === 'truck' ? 1 : t.kind === 'van' || t.kind === 'suv' ? .4 : 0, slip: clamp(t.dyn ? t.dyn.slip / 5 : 0, 0, 1)})); tracks.update(U.uT.value, G.s, cars);
}
// Everything that shines takes its strength from the time of day, dimmed by cloud
const DARK = new THREE.Color(0, 0, 0), grey = new THREE.Color();
function light(cover) {
  const rain = WX.uRain.value, snow = WX.uSnow.value, storm = max(rain, snow), dim = T.lamp === 1 ? (1 - .75 * snow) * (1 - .55 * rain) : 1 - .93 * storm, fl = WX.uFlash.value, bright = T.lamp === 1 ? 1 + cover * 3.4 - rain * .15 : 1 - .30 * rain + cover * .35;
  hemi.intensity = T.hemi * bright + fl * 1.6; hemi.color.copy(T.up).lerp(grey.setScalar((T.up.r + T.up.g + T.up.b) / 3), storm * .75); hemi.groundColor.copy(T.down).lerp(T.lamp === 1 ? SNOWY : grey.multiplyScalar(.9), cover);
  moon.color.copy(T.sun); moon.intensity = T.power * dim + fl * 3.2; U.uSunD.value.copy(T.dir); U.uSunC.value.copy(T.sun).multiplyScalar(T.power * dim); U.uSkyA.value.copy(T.amb).lerp(grey.setScalar((T.amb.r + T.amb.g + T.amb.b) / 3), T.lamp === 1 ? 0 : storm * .7).multiplyScalar(T.lamp === 1 ? 1 : 1 - .22 * rain + .25 * snow);
  U.uLamp.value = T.lamp === 1 ? 1 : max(T.lamp, storm * (T.lamp ? .8 : .22)); U.uBeam.value = T.beam === 1 ? 1 : max(T.beam, storm * .6); beam.intensity = 420 * U.uBeam.value; headMat.color.setRGB(30, 19, 10).multiplyScalar(U.uLamp.value).addScalar(.12 * (1 - T.stars)); U.uDayK.value = 1 - T.stars; U.uAsph.value = T.asphalt; U.uGreen.value = T.stars ? 1 : 2.7; U.uCloudK.value.set(U.uT.value * .021, U.uT.value * .008, T.shade * max(0, 1 - storm * 1.6)); U.uFogK.value = T.fogK + storm * (1 - T.fogK) * .35;
  U.uShS.value.set(1 / SHADE, .00016, T.soft, moon.shadow.map ? 1 : 0); FOG.copy(T.fog).lerp(T.cloud, T.lamp === 1 ? 0 : storm); scene.fog.density = T.lamp === 1 ? .0019 : .00022 + storm * .0009; bloom.strength = T.bloom;
}
// Aim the shadow map at the road just ahead, moving it in whole texels so shadows never crawl
const sunSide = new THREE.Vector3(), sunUp = new THREE.Vector3(), focus = new THREE.Vector3();
function aimShadow(h) { const D = T.dir, px = 2 * REACH / SHADE; at(G.s + 40, 0, 0, focus); focus.lerp(me.group.position, .25); sunSide.set(0, 1, 0).cross(D).normalize(); sunUp.copy(D).cross(sunSide); const a = Math.round(focus.dot(sunSide) / px) * px - focus.dot(sunSide), b = Math.round(focus.dot(sunUp) / px) * px - focus.dot(sunUp); focus.addScaledVector(sunSide, a).addScaledVector(sunUp, b); moon.target.position.copy(focus); moon.position.copy(focus).addScaledVector(D, 160); U.uShT.value = moon.shadow.map?.texture || null; renderer.shadowMap.needsUpdate = true; }
let hour = 'evening', wanted = '';
function useSky(done) { skies = done.set; T = TIMES[done.kind]; hour = done.kind; const u = sky.material.uniforms; [u.tSky.value, u.tRain.value, u.tSnow.value] = skies; u.uSpan.value = SPAN[hour] * T.sky; u.uKind.value = {day: 0, evening: 1, night: 2}[hour]; u.uStars.value = T.stars; u.uDisc.value.setRGB(...{day: [60, 56, 48], evening: [34, 19, 8.5], night: [0, 0, 0]}[hour]); wx.setTime(T); wx.set(wx.mode, true);
  const e = hour === 'night' ? env : skyEnv(hour, skies[0]); scene.traverse(o => { const m = o.material; if (m?.envMap && m.envMap !== e) { m.envMap = e; m.userData.shine ??= m.envMapIntensity; m.envMapIntensity = m.userData.shine * T.env; } }); G.adapt = 1; }
function setTime(k, quiet) { for (const b of $('times').children) b.setAttribute('aria-pressed', b.dataset.t === k); try { localStorage.setItem('tidewater-time', k); } catch {} $('tbtn').textContent = TIMES[k].name; if (k === hour && skies) return; if (!quiet && G.mode === 'play') say(TIMES[k].name); wanted = k; maker.get(k).then(d => { if (wanted === k) useSky(d); }); }
const nextTime = () => { const k = Object.keys(TIMES), now = [...$('times').children].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.t; setTime(k[(k.indexOf(now) + 1) % k.length]); };
function weatherSound() { const l = lapOf(G.s), inside = l > TUN[0] + 2 && l < TUN[1] - 1; ambience({rain: wx.now.rain, snow: wx.now.snow, inside, ahead: TUN[1] - l, v: G.mode === 'pause' ? 0 : G.v, playing: G.mode === 'play', music: music.playing()}); }
wx.onStrike = thunder;
// Wind: thin lines of light hanging over the road that you fly through. None in town, a few at 170, many flat out and on boost
const WIND = 84, windMat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {color: {value: new THREE.Color()}}, vertexShader: 'varying float z,d;void main(){z=position.z;vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);d=-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform vec3 color;varying float z,d;void main(){float e=1.-4.*z*z;gl_FragColor=vec4(color*e*e*smoothstep(1.5,5.,d)*smoothstep(75.,30.,d),1.);}'}), wind = new THREE.InstancedMesh(new THREE.BoxGeometry(.012, .012, 1, 1, 1, 8), windMat, WIND), gusts = Array.from({length: WIND}, () => ({s: -1e9, lat: 0, y: 0, l: 1})); wind.frustumCulled = false; wind.visible = false; scene.add(wind);
const windM = new THREE.Matrix4(), windQ = new THREE.Quaternion(), windP = new THREE.Vector3(), windS = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function blow(dt, S, B) {
  const k = calm || G.mode === 'over' ? 0 : clamp((S - .62) / .38, 0, 1) * .55 + max(0, B) * .75; wind.visible = k > .01; if (!wind.visible) return; const n = Math.round(WIND * min(1, k)), c = T.stars ? .16 : .24; windMat.uniforms.color.value.setRGB(c * .92, c, c * 1.12).multiplyScalar(min(1.25, k + .25));
  gusts.forEach((g, i) => { g.s -= (18 + B * 40) * dt; if (g.s < G.s - G.back - 1 || g.s > G.s + 130) { const a = random() * PI * 2, q = 2.7 + random() * 6; g.s = G.s + 28 + random() * 80; g.lat = clamp(G.cl + cos(a) * q, -8.6, 8.6); g.y = clamp(2.2 + sin(a) * q * .8, 1.15, 7); g.l = 1.3 + random() * 2; if (abs(g.lat - G.cl) < 2 && g.y < 3) g.y += 2.6; }
    if (i >= n) { wind.setMatrixAt(i, windM.makeScale(0, 0, 0)); return; } at(g.s, g.lat, g.y, windP); wind.setMatrixAt(i, windM.compose(windP, windQ.setFromAxisAngle(UP, -heading(g.s)), windS.set(1, 1, g.l * (1 + S + B * 1.6)))); });
  wind.instanceMatrix.needsUpdate = true;
}
const look = new THREE.Vector3();
// How strongly each trick is played. rest: view when crawling, degrees. wide, boost: degrees added by speed and boost. keep: 1 would hold the car's size, less lets it shrink away from you as you go faster. low, lower: metres the eye drops
// pull, close: metres of lag for each m/s2 of push or braking. launch: how far boost leaves the camera behind. gear: the jolt of each shift. swing: how freely the car slides across the picture when you steer. lean: degrees of tilt for each m/s sideways
const LENS = {rest: 51, wide: 31, wideTall: 17, boost: 13, keep: .47, low: .95, lower: .12, pull: .085, close: .075, launch: 2.0, gear: 3.5, swing: 3.9, lean: .50, shake: 1.15, bank: 1.6, dive: 1.8}, SHIFTS = [.17, .31, .46, .63, .81]; if (window.G) G.LENS = LENS;
function view(dt) {
  const h = heading(G.s), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, yaw = G.yaw || 0, turned = G.dyn ? G.dyn.psi : yaw;
  at(G.s, G.lat, 0, me.group.position); me.group.rotation.y = -h - turned; { const T = me.tip ||= [0, 0, 0, 0]; settleTip(T, dt); me.body.rotation.set(G.pitch + T[0], 0, G.roll + T[2]); } me.body.position.y = sin(U.uT.value * 31) * .002 * min(G.v / 30, 1);
  me.wheels.forEach((w, i) => { w.rotation.order = 'YXZ'; if (i < 2 || !K.h) w.rotation.x -= G.v * dt / .35; if (i < 2) w.rotation.y = G.dyn ? -G.dyn.steer : -clamp(G.rig.steer * 1.4, -.58, .58); w.rotation.y += w.userData.toe || 0; });
  if (me.tail.uniforms) me.tail.uniforms.brake.value = G.brake; else me.tail.color.setRGB(G.brake ? 6 : 2.6, 0, 0); me.stop.color.setRGB(G.brake ? 4 : .03, 0, 0); me.halo.uniforms.k.value = G.brake ? .36 : .16; me.flame.visible = G.boosting; me.flame.scale.z = .8 + random() * .4;
  // The camera sells the speed. As the car nears its own top speed the view opens wide, the eye drops and moves in just enough that the car keeps its size on screen: the road and everything beside it then streams past faster than the wheels alone would make it
  if (!(cam.aspect > 0)) cam.aspect = (innerWidth || 1) / (innerHeight || 1); // a hidden window has no shape: never let that reach the camera
  const portrait = cam.aspect < .85, rad = PI / 360, shape = clamp((cam.aspect - .6) / .75, 0, 1), f0 = 66 - (66 - LENS.rest) * shape, d0 = 8.6 - .3 * shape + max(0, .7 - cam.aspect) * 9, E = G.lens ||= {S: 0, B: 0, Bv: 0, lag: 0, dive: 0, gear: 0, gx: 0, gv: 0, veer: 0, veerV: 0, bank: 0};
  const going = calm ? 0 : clamp(G.v / (me.top * .5 + 36.8), 0, 1), full = going * going * (3 - 2 * going); E.S = ease(E.S, full, full < E.S ? (G.brake ? 3.4 : 2) : 2.2, dt); const S = E.S, on = G.boosting && !calm ? 1 : 0;
  for (let i = 0, n = Math.ceil(dt * 120), q = dt / n; i < n; i++) { const w = on ? 8.5 : 3.2; E.Bv += ((on - E.B) * w * w - 2 * (on ? .64 : 1) * w * E.Bv) * q; E.B += E.Bv * q; E.gv += (-E.gx * 52 - E.gv * 10) * q; E.gx += E.gv * q; E.veerV += (-E.veer * 110 - E.veerV * 21) * q; E.veer += E.veerV * q; } // boost: the view springs open a little too far, settles, and closes slowly
  { let g = 0; for (const f of SHIFTS) if (G.v > me.top * f) g++; if (g > E.gear && (G.acc || 0) > 2 && !calm && G.mode === 'play') E.gv -= LENS.gear * (1 - g * .07); E.gear = g; } // every gear: the car checks for a blink, then surges on
  G.fov = clamp(f0 + S * (portrait ? LENS.wideTall : LENS.wide) + E.B * (portrait ? 7 : LENS.boost) + E.gx * 6 - E.dive * 4, 40, 100); cam.fov = G.fov;
  const acc = calm ? 0 : clamp(G.acc || 0, -18, 22); E.lag = ease(E.lag, acc * (acc > 0 ? LENS.pull : LENS.close) + (G.kick || 0) * LENS.launch * (calm ? 0 : 1), acc < 0 ? 7 : G.kick > .1 ? 11 : 4.2, dt); E.dive = ease(E.dive, acc < -4 ? clamp(-acc / 14, 0, 1) : 0, 6, dt); // the car pulls away under power and comes back at you on the brakes
  const rear = me.half + E.gx + (d0 - 2.2 + me.back) * (Math.tan(f0 * rad) / Math.tan(G.fov * rad)) ** LENS.keep + E.lag + max(E.B, 0) * .42;
  const J = G.lurch ||= [0, 0]; J[1] += (-J[0] * 42 - J[1] * 9) * dt; J[0] = clamp(J[0] + J[1] * dt, -1.2, calm ? .3 : 1.5); if (!Number.isFinite(G.back)) G.back = undefined; G.back = max(me.half + 2, ease(G.back ?? rear, rear - J[0], 14, dt)); G.cl = ease(G.cl, G.lat, calm ? 8 : 9 - (9 - LENS.swing) * S, dt); G.up = ease(G.up ?? me.up, me.up, 4, dt); const tall = (portrait ? 2.9 : 2.45) - S * (portrait ? .7 : LENS.low) - max(E.B, 0) * LENS.lower + G.up * (1 + .65 * S); // tall cars need the eye kept high, or they hide the lane in front of them
  const go = G.v > 4 ? Math.atan2(G.lv, G.v) : 0, face = G.dyn ? 0 : clamp(go * .72 + clamp(yaw, -1.2, 1.2) * .28, -.55, .55); G.aim = ease(G.aim || 0, face, G.dyn ? 2.5 : 3.2, dt); const cy = calm ? G.aim * .6 : G.aim, ahead = calm ? 16 : 18 + S * 14; // looks a little into the slide, and further up the road the faster you go, so the view turns into a bend early
  at(G.s - G.back * cos(cy), clamp(G.cl - G.back * sin(cy) + E.veer * .16, -8.3, 8.3), tall, cam.position); at(G.s + ahead * cos(cy), G.cl * .8 + G.lat * .2 + ahead * sin(cy), tall - (.052 - .010 * S) * (ahead + G.back) + (portrait ? -.5 : 0), look);
  const T = U.uT.value * 6.283, M = S * S * LENS.shake * (1 + max(E.B, 0) * .3), nod = (sin(T * 1.4) + .7 * sin(T * 2.3 + 1) + .5 * sin(T * 3.7 + 2)) / 2.2, sway = (sin(T * 1.1 + 4) + .6 * sin(T * 1.8) + .5 * sin(T * 3.1 + 5)) / 2.1, tilt = (sin(T * 1.7 + 3) + .7 * sin(T * 2.9 + .5)) / 1.7; // slow enough to read as a shaking car, not as noise, at any frame rate
  if (!calm) { cam.position.x += sin(T * 5.6) * G.shake * .12; cam.position.y += nod * .012 * M + sin(T * 7 + 1) * G.shake * .08; }
  cam.lookAt(look); if (!calm) { const D = PI / 180; E.bank = ease(E.bank, clamp(bend(G.s + 10) * G.v * G.v / 9.81, -1.8, 1.8) * LENS.bank * D, 2.4, dt); cam.rotateY(sway * .11 * M * D); cam.rotateX(nod * .17 * M * D - E.dive * LENS.dive * D - (G.kick || 0) * .012); cam.rotateZ(tilt * .20 * M * D - G.roll * .20 - E.bank - E.veer * 1.1 * D - (E.tilt = ease(E.tilt || 0, G.dyn ? 0 : clamp(G.lv, -5, 5) * S * LENS.lean, 6, dt)) * D); }
  blow(dt, S, E.B);
  G.off = ease(G.off ?? 1, G.mode === 'play' ? 0 : 1, 3, dt); const W = innerWidth || 1, H = innerHeight || 1; // slide the car clear of the title
  if (G.off > .002) cam.setViewOffset(W, H, portrait ? 0 : -W * (cam.aspect < 1.6 ? .27 : .2) * G.off, portrait ? H * .27 * G.off : 0, W, H); else cam.clearViewOffset(); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  speed.uniforms.uB.value = 0; crisp.uniforms.uHit.value = G.hit; crisp.uniforms.uSeed.value = calm ? 0 : random() * 97;
  const L = calm ? 0 : G.v / 75; U.uSmear.value = L; U.uFlow.value = calm ? 0 : smooth(18, 72, G.v); STREAK.uStreak.value.set(sin(h), 0, -cos(h)).multiplyScalar(max(L, .001)); placeGantries(G.s); placePortals(G.s); placeBoards(G.s);
  // things that travel with the camera
  sky.position.copy(cam.position); far.position.set(cam.position.x, 0, cam.position.z); sea.position.x = cam.position.x; sea.position.z = cam.position.z;
  aimShadow(h);
  at(G.s, G.lat, .75, beam.position); beam.target.position.set(beam.position.x + 40 * sin(h + turned), .3, beam.position.z - 40 * cos(h + turned)); beam.position.addScaledVector(tmp.set(sin(h + turned), 0, -cos(h + turned)), 1.5);
  for (const t of traffic) { t.fine ||= t.group.children.filter(o => !t.main.includes(o)); const show = abs(t.s - G.s) < 190; for (const o of t.fine) o.visible = show; const by = abs(t.s - G.s) < 75; if (t.by !== by) { t.by = by; for (const w of t.wheels) for (const c of w.children) c.layers.set(by ? 0 : 1); } } // wheels show in the wet road when near
  for (const t of traffic) t.group.visible = !t.wait && !(abs(G.s - G.back - t.s) < t.half + .8 && abs(G.cl * .94 - t.lat) < t.w + .45); // never look out from inside another car
  const gs = G.mode === 'menu' || G.mode === 'over' ? G.s - 500 : G.next; at(gs, 0, 0, gate.position); gate.rotation.y = -heading(gs); { const t = inGallery(floor(gs / CHUNK)); gate.scale.set(t ? .87 : 1, t ? .74 : 1, 1); }
  U.uCar.value.copy(me.group.position); U.uDir.value.set(sin(h + turned), 0, -cos(h + turned)); U.uBrake.value = G.brake; U.uCam.value.copy(cam.position); U.uSc.value = G.s - G.back; U.uVel.value.set(sin(h) * G.v, 0, -cos(h) * G.v);
}
function draw() {
  // mirror the camera through the road surface
  const e = cam.matrixWorld.elements, m = eye.matrixWorld; m.makeBasis(tmp.set(-e[0], e[1], -e[2]), new THREE.Vector3(e[4], -e[5], e[6]), look.set(e[8], -e[9], e[10])); m.setPosition(e[12], -e[13], e[14]); m.decompose(eye.position, eye.quaternion, eye.scale);
  eye.projectionMatrix.copy(cam.projectionMatrix); eye.projectionMatrix.elements[8] *= -1; eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  renderer.setRenderTarget(mirrorRaw); renderer.clear(); renderer.render(scene, eye); wx.echo(mirrorRaw, eye, mirror); renderer.setRenderTarget(shotRT); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); { const l = lapOf(G.s); wx.draw(l > TUN[0] - 420 && l < TUN[1] ? .02 : 0); } composer.render();
}
let hud;
{ const t = $('time').querySelector('b'), d = $('dist').querySelector('b'), sp = $('spd').querySelector('b'), bar = document.querySelector('#bar i');
  hud = () => { sp.textContent = Math.round(G.v * 3.6); d.textContent = (max(0, G.s - G.start) / 1000).toFixed(2) + ' km'; $('next').textContent = `${max(0, Math.round((G.next - G.s) / 10) * 10)} m to checkpoint`; t.textContent = Math.ceil(max(0, G.time)); $('time').classList.toggle('low', G.time < 8); bar.style.width = G.boost * 100 + '%'; }; }

// ---------- Quality menu
let last = 0, good = 0, ceiling = 1, spent = 0, shown = 0, warm = performance.now() + 2500; const times = [];
const NAMES = {auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra'};
function showFps() { const f = G.fps ? Math.round(G.fps) : '--'; $('qual').textContent = `${NAMES[level]}, ${f} fps`; $('fps').textContent = f; $('res').textContent = `${shotRT.width} × ${shotRT.height} pixels`; }
function setLevel(l) {
  level = l; quality = LEVELS[l][0]; good = 0; ceiling = 1; times.length = spent = shown = 0; G.fps = 0; warm = performance.now() + 800; resize();
  try { localStorage.setItem('tidewater-quality', l); } catch {}
  for (const b of $('levels').children) b.setAttribute('aria-pressed', b.dataset.l === l); showFps();
}
function tab(id, open) { $(id).hidden = !open; $(id === 'panel' ? 'qual' : 'music').setAttribute('aria-expanded', open); }
function menu(open) { if (open) tab('mpanel', false); tab('panel', open); }
$('music').onclick = e => { const open = $('mpanel').hidden; tab('panel', false); tab('mpanel', open); if (e.detail) e.currentTarget.blur(); };
$('mpanel').addEventListener('click', e => { if (e.detail && G.mode === 'play') document.activeElement?.blur(); });
for (const l in LEVELS) { const b = document.createElement('button'); b.dataset.l = l; b.textContent = NAMES[l]; b.onclick = e => { setLevel(l); if (e.detail) b.blur(); }; $('levels').append(b); }
$('qual').onclick = e => { menu($('panel').hidden); if (e.detail) e.currentTarget.blur(); };
{ let l; try { l = localStorage.getItem('tidewater-quality'); } catch {} setLevel(Object.hasOwn(LEVELS, l ?? '') ? l : 'auto'); }

function loop(now) {
  requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; if (window.G?.hold) return;
  if (G.mode !== 'pause') { let d = min(raw, .1); while (d > 0) { update(min(d, .025)); d -= .025; } hud(); } else { engineSound(0, 0, 0, false); weatherSound(); }
  draw();
  if (raw >= .5 || document.hidden) { spent = shown = 0; return; }
  spent += raw; if (++shown && spent >= .5) { G.fps = shown / spent; spent = shown = 0; showFps(); }
  // On Auto, hold a smooth frame rate: judge by the typical frame, drop detail if it is slow, win it back once things settle
  if (level !== 'auto' || now < warm) return;
  times.push(raw * 1000); if (times.length === 60) { const ms = times.sort((a, b) => a - b)[30]; times.length = 0;
    if (ms > 36 && quality > .6) { if (good < 0) ceiling = quality * .95; quality = max(.6, quality * .87); good = 0; resize(); }
    else if (ms < 25 && ++good >= 4 && quality < ceiling - .02) { quality = min(ceiling, quality * 1.12); good = -3; resize(); } }
}
{ let k; try { k = localStorage.getItem('tidewater-time'); } catch {} setTime(Object.hasOwn(TIMES, k ?? '') ? k : 'evening', true); }
// everything solid throws and catches shadows
const solid = o => { const m = o.material; if (!o.isMesh || !m || m.transparent || m.blending === THREE.AdditiveBlending) return; if (m.isMeshStandardMaterial) { o.receiveShadow = true; o.castShadow = m !== rockMat; } };
scene.traverse(solid); useSky(await maker.get(wanted));
traffic.forEach(t => place(t, true)); resize(); layRoad(G.s); update(.016); renderer.compile(scene, cam);
{ const put = []; scene.traverse(o => { put.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; }); draw(); for (const [o, v, c] of put) { o.visible = v; o.frustumCulled = c; } } // draw everything once while loading, so nothing stutters on first sight
$('go').disabled = false; $('go').textContent = 'Start driving'; $('go').focus({preventScroll: true}); requestAnimationFrame(t => { last = t; loop(t); });
