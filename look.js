// Shared realism helpers: street-lamp lighting for every material, and textures painted in code.
import * as THREE from 'three';
import {NOISE} from './shaders.js';
import {ROAD_GLSL, roadPixels} from './road.js';
import {CLOUDSHADE} from './shade.js';
import {LIGHT} from './sky.js';
export const ROAD = (() => { const {data, width, height} = roadPixels(), t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return {tRoad: {value: t}}; })();

// Lamps repeat every 30 m, so any surface can work out its own lamp light from its road position.
export const LAMPS = `
${ROAD_GLSL}vec3 turn(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c+v.z*s,v.y,v.x*s-v.z*c);}
const vec3 LAMP=vec3(1.,.60,.30),TUBE=vec3(1.,.95,.86);
// How much of the outdoors reaches a point: all of it outside, a last trace just inside the mouths, nothing in the bore
float outdoors(vec3 r){float g=mod(r.z,LAP);if(g<838.||g>1322.||abs(r.x)>10.6||r.y>8.95)return 1.;return .85*exp(-max(min(g-838.,1322.-g),0.)/7.);}
// The tunnel: 480 m of every lap
float tunS(float s){float g=mod(s,LAP);return smoothstep(838.,846.,g)*(1.-smoothstep(1314.,1322.,g));}
float portal(float s){float g=mod(s,LAP);return exp(-max(g-840.,0.)/38.)+exp(-max(1320.-g,0.)/38.);}
bool inTun(vec3 r){float g=mod(r.z,LAP);return g>840.&&g<1320.&&abs(r.x)<10.5&&r.y<8.9;}
float tubeOn(float s){float m=mod(s,6.);return smoothstep(.55,.85,m)*smoothstep(5.45,5.15,m);}
float tubeDiff(vec3 p,vec3 N,float wrap){float e=0.;for(int i=0;i<2;i++){vec2 d=vec2(float(i)*8.4-4.2-p.x,7.25-p.y);float r=length(d);d/=max(r,.05);e+=max((dot(N.xy,d)+wrap+.12)/(1.12+wrap),0.)*4.2/(r+.9);}return e*(1.+.75*portal(p.z));}
float tubeSpec(vec3 p,vec3 R,float sharp){float e=0.;for(int i=0;i<2;i++){vec2 d=vec2(float(i)*8.4-4.2-p.x,7.25-p.y);float t=dot(d,R.xy)/max(dot(R.xy,R.xy),1e-4);if(t<=0.)continue;float miss=length(d-R.xy*t)/max(t,.2),w=max(miss-.018,0.);
  e+=(exp(-w*w*sharp*.5)*mix(.18,1.,tubeOn(p.z+R.z*t))+.05*exp(-w*w*sharp*.02))/(1.+t*.03);}return e;}
float lampDiff(vec3 p,vec3 N,float wrap){if(inTun(p))return tubeDiff(p,N,wrap);float e=0.,k=floor(p.z/30.+.5);
 for(int i=-2;i<=2;i++){float n=k+float(i);float sd=mod(n,2.)<.5?-1.:1.;vec3 L=vec3(sd*6.6,8.4,n*30.)-p;float d=dot(L,L);L/=sqrt(d);
  e+=max((dot(N,L)+wrap)/(1.+wrap),0.)*70./(d+2.)*smoothstep(-.02,.4,L.y);}return e;}
float lampSpec(vec3 p,vec3 R,float sharp){if(inTun(p))return tubeSpec(p,R,sharp)*.55;float e=0.,k=floor(p.z/30.+.5);
 for(int i=-2;i<=3;i++){float n=k+float(i);float sd=mod(n,2.)<.5?-1.:1.;vec3 L=vec3(sd*6.6,8.6,n*30.)-p;float d=length(L);L/=d;float g=dot(R,L)-1.;
  e+=(exp(g*sharp)+.035*exp(g*sharp*.045))*smoothstep(0.,.12,L.y)/(1.+d*.02);}return e;}
`;
// One weather state that every surface reads
export const WX = {uRain: {value: 0}, uSnow: {value: 0}, uWet: {value: .7}, uCover: {value: 0}, uFlash: {value: 0}, uWind: {value: new THREE.Vector2(4, 0)}, uBolt: {value: new THREE.Vector2()}, ...LIGHT};
const TIME = {uTw: {value: 0}}; export const weatherClock = t => { TIME.uTw.value = t; };
// Snow settles on what faces up and into the wind; water darkens and smooths. Cars use their own coordinates so nothing slides over them
const weathered = o => o.dry ? '' : `{vec3 Nq=inverseTransformDirection(normal,viewMatrix);${o.leafy ? 'Nq.y=abs(Nq.y);' : ''}vec3 rq=vec3(vRd.x,vWp.y,vRd.y);
  float open_=${o.car ? '1.' : '1.-tunS(rq.z)*step(-10.6,rq.x)*step(rq.x,10.9)*step(rq.y,8.95)'};
  
  vec3 pq=${o.car ? 'vLp*1.6' : 'vec3(vWp.xy,mod(vWp.z,1024.))'};float nq=fbm(pq.xz*1.4+pq.y*.9),fq=gn(pq.xz*21.+pq.y*13.);
  ${o.snow === 0 ? 'float cq=0.;' : `float cq=smoothstep(.72-.60*uCover,.90-.56*uCover,Nq.y+(nq-.5)*.55+(fq-.5)*.12+Nq.x*-.12)*smoothstep(.02,.35,uCover)*open_*${(o.snow ?? 1).toFixed(2)}${o.snowMask ? '*' + o.snowMask : ''};`}
  ${o.car && o.snow !== 0 ? 'cq=max(cq,uCover*.62*smoothstep(.62,.18,vLp.y+(nq-.5)*.5)*smoothstep(.38,.62,fbm(vLp.zy*vec2(3.1,5.3)+vLp.x*2.)));' : ''}
  float wq=uRain*open_*(1.-cq);diffuseColor.rgb*=mix(1.,.70,wq);roughnessFactor=mix(roughnessFactor,roughnessFactor*${o.leafy ? '.88' : '.55'},wq);
  ${o.bead ? `{vec3 an=abs(vLn);vec2 uq=an.y>max(an.x,an.z)?vLp.xz:an.x>an.z?vLp.zy:vLp.xy;float up=smoothstep(.45,.8,an.y),hb=0.;
   for(int i=0;i<2;i++){float sc=i==0?34.:61.;vec2 g=uq*sc+float(i)*7.3,c=floor(g),f=fract(g)-.5;float r1=hash(c),r2=hash(c+19.);vec2 d=f-(vec2(r1,r2)-.5)*.5;float rad=.14+.26*r2;hb+=sqrt(max(rad*rad-dot(d,d),0.))*step(r1,i==0?.30:.42)*step(.42,noise(uq*3.1+float(i)*5.)+.15)/sc;}
   float col=floor(uq.x*17.),sp=hash(vec2(col,3.)),yy=fract(uq.y*.8+uTw*(.10+.22*sp)+sp*7.),xx=(fract(uq.x*17.)-.5-(sp-.5)*.4+sin(uq.y*31.+sp*20.)*.07);float tr=smoothstep(.16,.05,abs(xx))*smoothstep(0.,.05,yy)*smoothstep(.55,.1,yy)*step(sp,.5);
   hb+=tr*.006*(1.-up);normal=bump(normal,hb*.55*uRain*(1.-cq)*exp(-length(vViewPosition)*.06));}` : ''}
  vec3 sq_=vec3(.375,.382,.394)*(.80+.34*nq)*(.93+.14*fq);diffuseColor.rgb=mix(diffuseColor.rgb,sq_,cq);roughnessFactor=mix(roughnessFactor,.92,cq);metalnessFactor*=1.-cq;
  if(cq>.01)normal=bump(normal,cq*(.018*nq+.004*fq)*exp(-length(vViewPosition)*.03));gSnow=${o.isSnow ? '1.' : 'cq'};}`;
// Things rushing past smear along the direction of travel for the length of one shutter; the car, road ahead and horizon stay sharp
export const STREAK = {uStreak: {value: new THREE.Vector3(0, 0, -.001)}};
const smear = `{vec3 c_=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;float l_=length(uStreak);vWp+=uStreak*.5*clamp(dot(vWp-c_,uStreak)/l_*30.,-1.,1.);
      mvPosition=viewMatrix*vec4(vWp,1.);gl_Position=projectionMatrix*mvPosition;}`;
const BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );directLight.color*=sun_;'); // sun and moon stay out of the tunnel
export function patch(m, o = {}) {
  const {uniforms, ...code} = o, key = JSON.stringify(code); // cars that differ only in color share one program
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, ROAD, o.streak && STREAK, m.isMeshStandardMaterial && WX, TIME);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp,vLp,vLn,vRd;varying vec2 vRuv;' + ROAD_GLSL + (o.streak ? 'uniform vec3 uStreak;' : ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp_=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      wp_=instanceMatrix*wp_;
      #endif
      vWp=(modelMatrix*wp_).xyz;vLp=position;vLn=normal;vRuv=uv;${o.streak ? smear.replaceAll('uStreak', o.streak === 1 ? 'uStreak' : `(uStreak*${o.streak})`) : ''}{float a_;vec3 q_=toRoad(vWp,a_);vRd=vec3(q_.x,q_.z,a_);}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp,vLp,vLn,vRd;varying vec2 vRuv;' + NOISE + LAMPS + (o.streak ? 'uniform vec3 uStreak;' : '') + `
      float gDim=1.,gSnow=0.; // gDim darkens everything in a groove, reflections included
      ${m.isMeshStandardMaterial ? 'uniform float uRain,uSnow,uWet,uCover,uFlash,uTw,uLamp,uDayK,uGreen;' + CLOUDSHADE : ''}
      float seam(float d,float w){float f=fwidth(d)+1e-5;return (1.-smoothstep(w,w+f*1.3,abs(d)))*min(1.,w*2.5/f);}
      ${m.isMeshStandardMaterial ? 'vec3 bump(vec3 n,float h){vec3 p=-vViewPosition,dx=dFdx(p),dy=dFdy(p);vec3 a=cross(dy,n),b=cross(n,dx);float det=dot(dx,a);vec3 g=sign(det)*(dFdx(h)*a+dFdy(h)*b);return normalize(max(abs(det),1e-9)*n-g);}' : ''}
      ` + (o.head || ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (o.color || '') + (o.leafy && m.isMeshStandardMaterial ? 'diffuseColor.rgb*=uGreen;' : ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (o.normal || '') + (m.isMeshStandardMaterial ? weathered(o) : ''))
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n' + (o.bead ? '#ifdef USE_CLEARCOAT\nclearcoatNormal=normalize(mix(clearcoatNormal,normal,uRain*.6));\n#endif\n' : ''))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-gSnow;\n#endif')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=1.-gSnow;')
      .replace('#include <opaque_fragment>', 'outgoingLight*=gDim;\n#include <opaque_fragment>')
      .replace('#include <lights_fragment_begin>', 'float sun_=outdoors(vec3(vRd.x,vWp.y,vRd.y));' + (m.isMeshStandardMaterial ? 'sun_*=cloudShade(vWp.xz);' : '') + '\n' + BEGIN)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {float a_=vRd.z;vec3 rp=vec3(vRd.x,vWp.y,vRd.y);vec3 Nw=inverseTransformDirection(normal,viewMatrix);
       float in_=inTun(rp)?1.:0.,sk_=outdoors(rp);reflectedLight.indirectDiffuse=reflectedLight.indirectDiffuse*sk_+material.diffuseColor*vec3(.0175,.0178,.0175)*in_;reflectedLight.indirectSpecular*=sk_;
       #ifdef USE_CLEARCOAT
       clearcoatSpecularIndirect=clearcoatSpecularIndirect*sk_+vec3(.0042,.0041,.0038)*in_;
       #endif
       ${m.isMeshStandardMaterial ? 'float lp_=mix(uLamp,1.,in_);' : 'float lp_=1.;'}vec3 lc_=mix(mix(LAMP,vec3(.80,.56,.37),gSnow),TUBE,in_);
       reflectedLight.directDiffuse+=material.diffuseColor*lc_*lp_*lampDiff(rp,turn(Nw,a_),${(o.wrap || 0).toFixed(2)})*${(o.lit ?? 3.4).toFixed(2)};
       ${o.spec ? `vec3 Vw=normalize(cameraPosition-vWp);float nv=clamp(dot(Nw,Vw),0.,1.);float F_=.045+.955*pow(1.-nv,5.);
       reflectedLight.directSpecular+=mix(LAMP,TUBE,in_)*lp_*lampSpec(rp,turn(reflect(-Vw,Nw),a_),${(o.sharp || 900).toFixed(1)})*F_*${o.spec.toFixed(1)}*(1.-gSnow)${m.isMeshStandardMaterial ? '*(1.+uRain*.8)' : ''};` : ''}}`);
  };
  return m;
}

export function canvas(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const R = Math.random;
// One palm frond: a stem with leaflets that sweep towards the tip
export const frondTex = () => canvas(512, 192, (c, w, h) => {
  const m = h / 2; c.lineCap = 'round';
  for (let i = 0; i < 84; i++) { const t = i / 84, x = 8 + t * (w - 70), len = (m - 6) * Math.sin(Math.PI * Math.min(1, t * .9 + .16)) ** .7;
    for (const s of [-1, 1]) { const g = 38 + R() * 46; c.strokeStyle = `rgb(${g * .72 | 0},${g + 14 | 0},${g * .5 | 0})`; c.lineWidth = 2.4 + R() * 1.8; c.beginPath(); c.moveTo(x, m); c.quadraticCurveTo(x + 22, m + s * len * .5, x + 34 + R() * 22, m + s * len * (.82 + R() * .18)); c.stroke(); } }
  c.strokeStyle = '#6b6a40'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, m); c.lineTo(w - 24, m); c.stroke();
});
// Scrub: thousands of small leaves in a rounded clump, darker towards the base
export const scrubTex = () => canvas(256, 256, (c, w, h) => {
  for (let i = 0; i < 1500; i++) { const a = R() * Math.PI, r = Math.sqrt(R()) * (92 + 26 * Math.sin(a * 5 + 1) + R() * 10), x = w / 2 + Math.cos(a) * r, y = h - 4 - Math.sin(a) * r * 1.65, k = .35 + .65 * (h - y) / h, g = (44 + R() * 52) * k;
    c.fillStyle = `rgb(${g * .82 | 0},${g * 1.02 | 0},${g * .55 | 0})`; c.save(); c.translate(x, y); c.rotate(R() * 6.3); c.beginPath(); c.ellipse(0, 0, 3 + R() * 4, 1.4 + R() * 1.6, 0, 0, 7); c.fill(); c.restore(); }
});
export const grassTex = () => canvas(256, 128, (c, w, h) => {
  for (let i = 0; i < 230; i++) { const x = 10 + R() * (w - 20), t = (.35 + R() * .6) * h * Math.sin(Math.PI * x / w) ** .5, b = (R() - .5) * 46, g = 50 + R() * 60; c.strokeStyle = `rgb(${g * .95 | 0},${g | 0},${g * .55 | 0})`; c.lineWidth = 1.2 + R() * 1.3; c.beginPath(); c.moveTo(x, h); c.quadraticCurveTo(x + b * .2, h - t * .6, x + b, h - t); c.stroke(); }
});
export const plateTex = () => canvas(256, 64, (c, w, h) => { c.fillStyle = '#d9dcd6'; c.fillRect(0, 0, w, h); c.strokeStyle = '#22262a'; c.lineWidth = 3; c.strokeRect(4, 4, w - 8, h - 8); c.fillStyle = '#1b1f24'; c.font = '700 44px Saira, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('TW ' + (1000 + R() * 8999 | 0), w / 2, h / 2 + 3); });
// Tail lights: dim red lens, bright LED elements. style picks the signature.
export const tailTex = style => canvas(1024, 128, (c, w, h) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h); const mir = f => { f(); c.save(); c.translate(w, 0); c.scale(-1, 1); f(); c.restore(); };
  const glow = (x, y, ww, hh, v, b) => { c.shadowColor = `rgba(255,255,255,${v})`; c.shadowBlur = b; c.fillStyle = `rgba(255,255,255,${v})`; c.beginPath(); c.roundRect(x, y, ww, hh, Math.min(ww, hh) / 2); c.fill(); c.shadowBlur = 0; };
  if (style === 0) { // full-width bar with stepped ends
    c.fillStyle = '#1c1c1c'; c.fillRect(20, 26, w - 40, 60); glow(26, 34, w - 52, 9, .95, 16);
    mir(() => { glow(28, 34, 11, 60, .9, 14); glow(28, 86, 150, 9, .9, 14); for (let i = 0; i < 9; i++) { c.fillStyle = 'rgba(255,255,255,.34)'; c.fillRect(58 + i * 14, 54, 9, 22); } });
  } else mir(() => {
    const W = style === 1 ? 300 : 210; c.fillStyle = '#262626'; c.beginPath(); c.roundRect(8, 14, W, 98, 22); c.fill();
    if (style === 1) { glow(26, 28, W - 44, 10, .95, 12); glow(26, 28, 10, 64, .95, 12); c.fillStyle = '#4a4a4a'; for (let i = 0; i < 12; i++) c.fillRect(56 + i * 19, 58, 12, 34); }
    else { glow(28, 30, 60, 66, .75, 18); glow(108, 40, 80, 12, .8, 12); glow(108, 66, 80, 12, .8, 12); } });
}, false);

// Lamps of everyday cars. Red carries the tail light, green the brake light (only lit when braking), so one picture does both
export const lampTex = style => canvas(1024, 192, (c, w, h) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h); const mir = f => { f(); c.save(); c.translate(w, 0); c.scale(-1, 1); f(); c.restore(); }; c.globalCompositeOperation = 'lighter';
  const R = (x, y, ww, hh, r, v, blur = 0) => { c.shadowColor = `rgb(${v * 255 | 0},0,0)`; c.shadowBlur = blur; c.fillStyle = `rgb(${v * 255 | 0},0,0)`; c.beginPath(); c.roundRect(x, y, ww, hh, r); c.fill(); c.shadowBlur = 0; }, B = (x, y, ww, hh, r, v, blur = 14) => { c.shadowColor = `rgb(0,${v * 255 | 0},0)`; c.shadowBlur = blur; c.fillStyle = `rgb(0,${v * 255 | 0},0)`; c.beginPath(); c.roundRect(x, y, ww, hh, r); c.fill(); c.shadowBlur = 0; };
  const cells = (x, y, n, m, s, v) => { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) R(x + i * s, y + j * s, s - 3, s - 3, 2, v * (.6 + .4 * ((i * 7 + j * 3) % 5) / 4)); };
  if (style === 0) { R(14, 74, w - 28, 12, 6, .95, 14); mir(() => { R(14, 40, 250, 108, 16, .10); R(14, 40, 12, 108, 6, .9, 14); R(14, 136, 210, 11, 5, .9, 14); cells(44, 96, 9, 2, 19, .20); B(40, 94, 178, 36, 6, .95); }); } // one line right across, hooked at the ends
  if (style === 1) mir(() => { R(10, 26, 268, 142, 26, .09); for (const [x, ww] of [[20, 232], [20, 232]]) R(x, 36, ww, 12, 6, .9, 14); R(20, 36, 12, 120, 6, .9, 14); R(20, 144, 232, 12, 6, .9, 14); cells(52, 66, 10, 3, 20, .18); B(56, 84, 170, 22, 10, 1); }); // C shapes
  if (style === 2) mir(() => { R(10, 12, 128, 168, 20, .10); R(20, 24, 108, 11, 5, .85, 12); R(20, 156, 108, 11, 5, .85, 12); R(20, 24, 12, 143, 6, .85, 12); cells(46, 48, 4, 5, 20, .22); B(44, 70, 74, 52, 8, 1); }); // upright blocks
  if (style === 3) mir(() => { R(10, 34, 300, 120, 34, .08); for (let i = 0; i < 3; i++) { R(24 + i * 92, 52, 14, 84, 7, .92, 14); R(24 + i * 92, 52, 62, 12, 6, .92, 14); } cells(56, 82, 10, 2, 22, .14); B(48, 84, 44, 40, 6, 1); B(140, 84, 44, 40, 6, 1); }); // three claws
  if (style === 4) mir(() => { for (const x of [84, 220]) { c.lineWidth = 11; c.strokeStyle = 'rgb(235,0,0)'; c.shadowColor = 'rgb(255,0,0)'; c.shadowBlur = 14; c.beginPath(); c.arc(x, 96, 46, 0, 7); c.stroke(); c.shadowBlur = 0; R(x - 40, 56, 80, 80, 40, .13); } B(56, 68, 56, 56, 28, 1); B(196, 72, 48, 48, 24, .7); }); // twin rings
  if (style === 5) { R(20, 20, w - 40, h - 40, 24, .16); R(60, 40, 260, 112, 20, .75, 20); R(700, 40, 260, 112, 20, .75, 20); cells(360, 36, 14, 5, 23, .2); B(370, 44, 290, 104, 20, 1, 30); } // truck cluster
}, false);
// ---------- Tunnel signs
const TX = 'Saira, sans-serif';
export const exitTex = () => canvas(512, 256, (c, w, h) => { c.fillStyle = '#067a45'; c.fillRect(0, 0, w, h); c.strokeStyle = c.fillStyle = '#f2fff7'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20); c.lineCap = c.lineJoin = 'round';
  c.beginPath(); c.arc(128, 62, 19, 0, 7); c.fill(); c.lineWidth = 24; const L = (...p) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); }; L(118, 100, 104, 148); c.lineWidth = 17; L(122, 100, 158, 116, 178, 100); L(114, 102, 84, 116, 74, 142); L(104, 148, 142, 172, 134, 214); L(104, 148, 88, 186, 50, 196);
  c.font = `700 58px ${TX}`; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText('← 60 m', 352, 84); c.fillText('180 m →', 352, 172); });
export const sosTex = () => canvas(256, 384, (c, w, h) => { c.fillStyle = '#d65a08'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = `800 92px ${TX}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SOS', w / 2, 78); c.lineWidth = 6; c.strokeStyle = '#5b2503'; c.strokeRect(26, 140, w - 52, h - 166); c.fillStyle = '#e9772b'; c.fillRect(30, 144, w - 60, h - 174); c.fillStyle = '#3a1a05'; c.fillRect(w - 62, 236, 14, 44); });
export const laneTex = () => canvas(128, 128, (c, w, h) => { c.fillStyle = '#040605'; c.fillRect(0, 0, w, h); c.strokeStyle = '#35ff86'; c.lineWidth = 15; c.lineCap = 'round'; c.beginPath(); c.moveTo(64, 24); c.lineTo(64, 100); c.moveTo(34, 72); c.lineTo(64, 102); c.lineTo(94, 72); c.stroke(); });
export const nameTex = () => canvas(1024, 192, (c, w, h) => { c.fillStyle = '#0b3f8a'; c.fillRect(0, 0, w, h); c.strokeStyle = c.fillStyle = '#eef4ff'; c.lineWidth = 7; c.strokeRect(12, 12, w - 24, h - 24); c.font = `600 88px ${TX}`; c.textBaseline = 'middle'; c.fillText('Lantern Tunnel', 48, h / 2 + 4); c.textAlign = 'right'; c.fillText('480 m', w - 48, h / 2 + 4); });
