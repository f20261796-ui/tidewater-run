// Day, evening and night: where the sun or moon stands, how strong and what colour its light is, and the sky itself.
// Clouds are real volumes: light is marched through them once per time of day into a picture of the whole sky, then sun, moon and stars are drawn live behind it.
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {NOISE, bakeVert} from './shaders.js';
const dir = (az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); }, C = (r, g, b) => new THREE.Color(r, g, b);
// sun: colour and strength of direct light. up, down: light from sky and ground. amb: sky light on the road. fog, air: far haze and how thick. lamp, beam: street lamps and headlights. exp: exposure
export const TIMES = {
  day: {name: 'Day', dir: dir(60, 35), sun: C(1, .89, .71), power: 6.6, up: C(.50, .66, .92), down: C(.36, .31, .24), hemi: 1.25, amb: C(.165, .215, .295), fog: C(.47, .56, .66), air: .00024, glow: C(.22, .20, .15), fogK: .03, lamp: 0, beam: 0, exp: 1.0, sky: .72, sat: 1.12, wet: .03, env: 1.0, cloud: C(.42, .46, .52), stars: 0, asphalt: 3.2, bloom: .13, soft: 1, con: .20, tint: [-.05, 0, .06], shade: .62},
  evening: {name: 'Evening', dir: dir(20, 6.2), sun: C(1, .58, .28), power: 4.2, up: C(.66, .50, .70), down: C(.34, .20, .17), hemi: .74, amb: C(.170, .130, .185), fog: C(.50, .30, .235), air: .00032, glow: C(.50, .24, .09), fogK: .05, lamp: .42, beam: .45, exp: .80, sky: .46, sat: 1.16, wet: .42, env: .95, cloud: C(.30, .235, .27), stars: 0, asphalt: 1.6, bloom: .24, soft: 1.7, con: .34, tint: [-.03, -.01, .07], shade: 0},
  night: {name: 'Night', dir: dir(13, 17), sun: C(.70, .82, 1), power: .62, up: C(.21, .29, .38), down: C(.010, .0075, .005), hemi: .75, amb: C(.070, .098, .126), fog: C(.017, .025, .041), air: 0, glow: C(0, 0, 0), fogK: 1, lamp: 1, beam: 1, exp: 1.75, sky: .85, sat: 1.04, wet: .7, env: 1, cloud: C(.017, .023, .030), stars: 1, asphalt: 1, bloom: .30, soft: 2.2, con: .10, tint: [-.02, 0, .04], shade: 0}};
export const LIGHT = {uSunD: {value: new THREE.Vector3(0, 1, 0)}, uSunC: {value: C(0, 0, 0)}, uSkyA: {value: C(.07, .098, .126)}, uLamp: {value: 1}, uBeam: {value: 1}, uFogK: {value: 1}, uAsph: {value: 1}, uShT: {value: null}, uShM: {value: new THREE.Matrix4()}, uShS: {value: new THREE.Vector4(1 / 2048, 0, 1, 0)}, uDayK: {value: 0}, uGreen: {value: 1}, uCloudK: {value: new THREE.Vector3()}};
// Overcast skies are simple enough to paint while the game loads. uKind 0 day, 1 evening, 2 night. uOv 1 storm, 2 snow
const skyFrag = NOISE + `uniform vec3 uL,uFog;uniform int uKind;uniform float uOv;varying vec2 vUv;
float ridge(float a,float f,float s){vec2 q=vec2(cos(a),sin(a))*f*1.3+s;return fbm(q)*.7+fbm(q*4.)*.14+fbm(q*17.)*.035;}
void main(){float az=(vUv.x*2.-1.)*3.14159265,el=-.05+1.62*pow(vUv.y,1.6);vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));float y=max(d.y,0.),md=acos(clamp(dot(d,uL),-1.,1.));vec3 c=uFog;float T=0.;
 {vec2 cp=d.xz/(d.y+.10);vec2 q=vec2(fbm(cp*.55),fbm(cp*.55+5.2));float deep=fbm(cp*1.4+q*3.1+3.),soft=fbm(cp*.38+q*.6),sn=float(uOv>1.5);vec3 lo,up;
  if(uKind==0){lo=mix(vec3(.15,.17,.20),vec3(.46,.48,.51),sn);up=mix(vec3(.40,.44,.49),vec3(.66,.69,.73),sn);}else if(uKind==1){float g=exp(-md*1.5);lo=mix(vec3(.105,.085,.125),vec3(.27,.22,.27),sn)+vec3(.50,.20,.07)*g*.7;up=mix(vec3(.27,.20,.26),vec3(.46,.37,.42),sn)+vec3(1.05,.46,.17)*g;}
  else{lo=mix(vec3(.006,.009,.013),vec3(.026,.030,.036),sn);up=mix(vec3(.026,.034,.046),vec3(.046,.051,.060),sn)+vec3(.62,.72,.8)*exp(-md*4.)*.05;lo+=vec3(.17,.095,.05)*exp(-sq(az-.62)*2.)*exp(-y*3.)*.5;}
  vec3 o=mix(lo,up,soft*.55+.75*smoothstep(.25,.85,deep)*mix(1.,.45,sn));o=mix(o,mix(lo,up,.55),exp(-y*7.));c=mix(c,o,smoothstep(-.02,.05,d.y+.03));T=0.;}
 if(uKind==2)c+=vec3(.12,.075,.045)*exp(-sq(az-.62)*4.)*exp(-y*15.)*.7*(1.-min(uOv,1.)*.4);
 // two far mountain ranges behind the hills
 float sd=smoothstep(.28,-.35,az)*smoothstep(-3.14,-2.5,az)+smoothstep(2.0,2.6,az);sd=min(sd,1.);float h1=(.018+.17*ridge(az,2.2,4.))*sd,h2=(.006+.12*ridge(az,3.1,11.))*sd;vec3 hz=uFog;
 float m1=smoothstep(h1+.0012,h1-.0012,d.y)*step(.004,h1),m2=smoothstep(h2+.0012,h2-.0012,d.y)*step(.004,h2);vec3 k1=uKind==0?vec3(.34,.44,.57):uKind==1?mix(vec3(.26,.18,.29),hz,.35):vec3(.018,.026,.036),k2=uKind==0?vec3(.20,.29,.36):uKind==1?mix(vec3(.13,.085,.15),hz,.18):vec3(.010,.017,.023);
 if(uOv>.5){k1=mix(k1,hz,.55);k2=mix(k2,hz,.35);}if(uOv>1.5){float dr=fbm(vec2(az*40.,d.y*70.));k1=mix(k1,hz*1.25,.5*dr);k2=mix(k2,hz*1.5,.7*smoothstep(.35,.65,dr));}c=mix(c,k1,m1);T*=1.-m1;c=mix(c,k2,m2);T*=1.-m2;
 c=mix(c,hz,exp(-y*16.)*.55);gl_FragColor=vec4(max(c,0.),0.);}`;
export const skyVert = `varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const skyLook = NOISE + `uniform sampler2D tSky,tRain,tSnow,tMoon;uniform float uRain,uSnow,uFlash,uStars,uTw,uSpan;uniform vec2 uBolt;uniform vec3 uSunD,uDisc;uniform int uKind;varying vec3 vD;
float jag(float y,float s){float x=0.,a=.055,f=9.;for(int i=0;i<5;i++){x+=(noise(vec2(y*f+s,s*3.+float(i)))-.5)*a;a*=.52;f*=2.1;}return x;}
vec4 look(sampler2D t,vec2 u){return textureLod(t,u,0.);}
void main(){vec3 d=normalize(vD);float az=atan(d.x,-d.z),el=asin(clamp(d.y,-1.,1.));vec2 u=vec2(az/6.2831853+.5,pow(clamp((el+.05)/1.62,.0005,.9995),.625));
 vec4 s=vec4(pow(look(tSky,vec2(u.x,clamp(u.y,.001,.999)*.5+.5)).rgb,vec3(3.))*uSpan,look(tSky,vec2(u.x,clamp(u.y,.001,.999)*.5)).r);if(uRain>.001)s=mix(s,look(tRain,u),uRain);if(uSnow>.001)s=mix(s,look(tSnow,u),uSnow);vec3 c=s.rgb;{float lu=dot(c,vec3(.333));c/=1.+max(lu-(uKind==0?1.05:.75),0.)*(uKind==0?.35:.45);}float md=acos(clamp(dot(d,uSunD),-1.,1.));
 if(uKind==2){if(uStars>.01&&s.a>.02){vec2 g=vec2(az*cos(el),el)*230.,i=floor(g),f=fract(g)-.5;float h=hash(i),b=pow(hash(i+5.),9.);vec2 o=(vec2(hash(i+1.),hash(i+2.))-.5)*.7;float r=length(f-o),w=fwidth(g.y);float st=step(.90,h)*smoothstep(max(w*.9,.05),0.,r)*(.10+1.9*b)*(.75+.25*sin(uTw*3.+h*600.));vec3 sc=mix(vec3(1.,.82,.66),vec3(.72,.84,1.),hash(i+9.));c+=sc*st*s.a*smoothstep(.02,.35,el)*smoothstep(.08,.35,md);}
  float R=.0365;if(md<R*1.1){vec3 a=normalize(cross(uSunD,vec3(0.,1.,0.))),b=cross(a,uSunD);vec2 p=vec2(dot(d,a),dot(d,b))/R;float t=.33;p=mat2(cos(t),sin(t),-sin(t),cos(t))*p;vec4 m=texture2D(tMoon,p/2.08+.5);m.a=smoothstep(1.,.97,length(p));c=mix(c,c*.2+pow(m.rgb,vec3(1.35))*vec3(1.,.955,.87)*.92,m.a*s.a);}}
 else{float R=uKind==1?.0135:.0070;float disc=smoothstep(R*1.08,R*.92,md);float limb=uKind==1?mix(.72,1.,sqrt(max(0.,1.-sq(md/R)))):1.;c+=uDisc*disc*limb*s.a*s.a;}
 if(uFlash>.004&&el>-.02){float da=az-uBolt.x,lum=dot(c,vec3(.33))*26.;c+=vec3(.50,.58,.95)*uFlash*(.05+.60*exp(-da*da*7.)*exp(-pow(el-.24,2.)*9.))*(.25+min(lum,2.)*.55);
  float top=.34,fade=smoothstep(top,top-.12,el)*smoothstep(-.005,.0,el);float x=da-jag(el,uBolt.y)-el*.10;float w=min(fwidth(da),.02);c+=vec3(.82,.88,1.)*fade*uFlash*(26.*smoothstep(w*1.5,w*.2,abs(x))+.5*exp(-abs(x)*150.));
  float b=.13+.08*fract(uBolt.y*.37);if(el<b+.02){float x2=da-jag(el,uBolt.y)-el*.10-(b-el)*(.7+.5*fract(uBolt.y))-jag(el*1.7,uBolt.y+9.)*.7;c+=vec3(.75,.84,1.)*fade*uFlash*9.*smoothstep(w*1.2,0.,abs(x2))*step(el,b)*smoothstep(.02,.07,el);}}
 gl_FragColor=vec4(c,1.);}`;
export const SPAN = {day: 3, evening: 9, night: .5}; // brightest value stored in each painting
const load = (url, srgb) => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const t = new THREE.Texture(i); t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = false; t.needsUpdate = true; ok(t); }; i.onerror = () => no(Error('could not load ' + url)); i.src = url; });
// Fair skies are loaded, overcast ones painted. Finished sets are kept, so changing the time again is instant
export function skyMaker(renderer) {
  const mat = new THREE.ShaderMaterial({vertexShader: bakeVert.replace('position.xy*2.', 'position.xy'), fragmentShader: skyFrag, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: {uL: {value: new THREE.Vector3()}, uFog: {value: new THREE.Color()}, uKind: {value: 0}, uOv: {value: 0}}}), quad = new FullScreenQuad(mat), sets = new Map();
  const moon = load(new URL('moon.webp', import.meta.url).href).then(t => { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t; });
  const paint = (kind, ov) => { const T = TIMES[kind], u = mat.uniforms, t = new THREE.WebGLRenderTarget(1536, 384, {type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping}); u.uL.value.copy(T.dir); u.uFog.value.copy(T.cloud); u.uKind.value = {day: 0, evening: 1, night: 2}[kind]; u.uOv.value = ov; const old = renderer.getRenderTarget(); renderer.setRenderTarget(t); quad.render(renderer); renderer.setRenderTarget(old); return t.texture; };
  return {moon, get(kind) { if (!sets.has(kind)) sets.set(kind, load(new URL(`sky-${kind}.webp`, import.meta.url).href).then(t => { t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; return {kind, set: [t, paint(kind, 1), paint(kind, 2)]}; })); return sets.get(kind); }};
}
