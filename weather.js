// Rain and snow: lit air, falling drops and flakes, splashes, lightning. Surfaces react in look.js and shaders.js, all from the same WX state.
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {NOISE} from './shaders.js';
import {LAMPS, WX, ROAD} from './look.js';
import {LAP, TUN, lapOf} from './road.js';
import {TIMES} from './sky.js';

const DEPTH = `uniform sampler2D tD;uniform vec2 uRes,uNF;float eyeZ(vec2 uv){float d=texture2D(tD,uv).x;return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));}`;
const COMMON = NOISE + LAMPS + `
uniform vec3 uCam,uCar,uDir,uVel;uniform float uSc,uT,uRain,uSnow,uFlash,uBrake,uLamp,uBeam,uDayK;uniform vec3 uSkyA,uSunC;uniform vec2 uWind;
bool roofed(vec3 w){float s=roadS(w.z),g=mod(s,LAP);if(g<=839.||g>=1321.||w.y>=8.9)return false;vec4 p=roadP(s);return abs(w.x-p.x)*cos(p.z)<10.9;}
bool lampOn(float n){float g=mod(n*30.,LAP);return g<835.||g>1325.;}
vec3 lampPos(float n){return onRoad(n*30.,(mod(n,2.)<.5?-1.:1.)*6.6,8.7);}
float beamAt(vec3 p){vec3 q=p-uCar-vec3(0.,.62,0.);float f=dot(q,uDir);vec3 r=q-uDir*f;r.y+=f*.012;float b=.35+max(f,0.)*.13;return smoothstep(1.6,3.,f)*exp(-dot(r,r)/(b*b))/(1.+f*f*.0035);}
`;
// ---------- Air: extinction, lamp glow, headlight cones and tyre plumes, solved per pixel from the depth of the scene
const NC = 8;
const airFrag = COMMON + DEPTH + `
uniform highp sampler3D tV;uniform mat4 uIP,uCW;uniform float uSig;uniform vec3 uHaze;uniform vec2 uBolt;uniform vec4 uCars[${NC}],uCarD[${NC}];uniform vec3 uFog,uGlow,uSunD;uniform float uAir;varying vec2 vUv;
float n3(vec3 p){return texture(tV,p/32.).r;}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return (1.-g*g)/(k*sqrt(k));}
vec3 lampE(vec3 p){vec3 e=vec3(0.);float k=floor(-p.z/30.+.5);for(int i=-1;i<=1;i++){float n=k+float(i);if(!lampOn(n))continue;vec3 d=lampPos(n)-p;float r=dot(d,d);e+=vec3(1.,.60,.30)*step(0.,d.y)*(70.*d.y/sqrt(r))/(r+4.);}return e;}
void main(){
 float amt=max(uRain,uSnow);
 vec4 v=uIP*vec4(vUv*2.-1.,1.,1.);vec3 vd=v.xyz/v.w;float z=eyeZ(vUv);float t=z*length(vd)/-vd.z;vec3 d=normalize(mat3(uCW)*vd);
 bool isSky=z>3000.;t=min(t,isSky||d.y>.02?320./max(d.y,.06):1e5);t=min(t,3400.);
 float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); // a fixed pattern: only the weather moves, never the sampling
 // curtains: the density of the falling weather changes along the ray, drifting with the wind
 float od=0.,seg=7.,a=0.;vec3 wnd=vec3(uWind.x,0.,uWind.y)*uT;
 if(amt>.004)for(int i=0;i<6;i++){float b=min(seg,t);vec3 p=uCam+d*mix(a,b,.5);p-=wnd*1.3;float yy=p.y*mix(1.,3.6,uSnow);float g=n3(vec3(p.x*.035,yy*.010,p.z*.020))*.65+n3(vec3(p.x*.11,yy*.022,p.z*.06)+7.)*.35;od+=(b-a)*mix(.35,1.75,smoothstep(.28,.72,g));a=b;seg*=2.9;if(b>=t)break;}
 // under the roof there is no weather, only a trace of haze that the light lines pick up
 float gs=mod(uSc,LAP),dz=max(-d.z,.05),ins=0.;if(roofed(uCam))ins=min(t,(1320.-gs)/dz);else if(!isSky&&roofed(uCam+d*(t-.4)))ins=max(0.,t-mod(840.-gs,LAP)/dz);od*=1.-clamp(ins/t,0.,1.);
 float hz=1.-exp(-ins*.0013);
 float T=exp(-uSig*od);
 float az=atan(d.x,-d.z);vec3 city=vec3(1.,.55,.28)*exp(-(az-.62)*(az-.62)*2.2)*exp(-abs(d.y)*5.);
 vec3 haze=uHaze*(1.+.35*n3(vec3(d.xy*5.,uT*.05)))+city*mix(.010,.022,uSnow)+vec3(.50,.60,.95)*uFlash*(.030+.16*exp(-(az-uBolt.x)*(az-uBolt.x)*5.)*exp(-max(d.y-.1,0.)*2.));
 vec3 col=haze*(1.-T);col=mix(col,TUBE*.034,hz*.8);T*=1.-hz*.8;
 vec3 add=vec3(0.);
 // street lamps: exact light gathered along the ray from a point source
 float k=floor(uSc/30.);float str=mix(.044,.060,uSnow)*amt*uLamp*(1.-.18*min(uFlash,1.));
 if(amt*uLamp>.004)for(int i=-1;i<9;i++){float n=k+float(i);if(!lampOn(n))continue;vec3 q=uCam-lampPos(n);float b=dot(d,q),c2=max(dot(q,q)-b*b,.10),c=inversesqrt(c2);float g=c*(atan((t+b)*c)-atan(b*c));g*=mix(.62,1.25,smoothstep(14.,2.5,sqrt(c2)));
  float tc=clamp(-b,0.,t);vec3 p=uCam+d*tc;float dl=length(q);float cone=mix(.10,1.,smoothstep(1.1,-2.2,p.y-8.7));
  float w=n3(vec3((p-wnd*1.7)*vec3(.55,mix(.20,.50,uSnow),.55)))*.6+n3(vec3((p-wnd*2.6-vec3(0.,-uT*mix(6.,1.2,uSnow),0.))*vec3(1.9,mix(.55,1.7,uSnow),1.9)))*.4;
  float ph=.45+.55*min(hg(dot(d,-q/dl),mix(.72,.55,uSnow)),9.);
  add+=mix(vec3(1.,.60,.30),vec3(1.,.66,.40),uSnow)*g*ph*cone*mix(.45,1.45,w)*exp(-uSig*dl*1.3)*str;}
 // headlights: sixteen steps through the two merged beams
 if(amt*uBeam>.004){float far=min(t,75.);float dt=far/24.;float s=0.;for(int i=0;i<24;i++){float x=(float(i)+ign)*dt;vec3 p=uCam+d*x;float b=beamAt(p);if(b>.002){float w=n3((p-wnd*2.)*vec3(1.1,.5,1.1));s+=b*mix(.35,1.6,w)*exp(-uSig*x*2.);}}
  add+=vec3(.86,.94,1.)*s*dt*mix(.0170,.0230,uSnow)*amt*uBeam;}
 // plumes behind the player and the traffic
 for(int c=0;c<${NC};c++){vec4 C=uCars[c],D=uCarD[c];if(C.w<.01)continue;vec3 F=vec3(D.x,0.,D.y),S=vec3(-D.y,0.,D.x),o=uCam-vec3(C.x,0.,C.y);
  vec3 lo=vec3(dot(o,S),o.y,-dot(o,F)-C.z),ld=vec3(dot(d,S),d.y,-dot(d,F));float big=D.w,Ln=mix(15.,34.,big)*mix(.8,1.,uSnow),W=mix(2.2,3.1,big),H=mix(1.7,3.8,big);
  vec3 inv=1./(ld+sign(ld+1e-6)*1e-5);vec3 ta=(vec3(-W,0.,0.)-lo)*inv,tb=(vec3(W,H,Ln)-lo)*inv;vec3 mn=min(ta,tb),mx=max(ta,tb);float t0=max(max(mn.x,mn.y),max(mn.z,.6)),t1=min(min(mx.x,mx.y),min(mx.z,t));if(t1<=t0)continue;
  float dt=(t1-t0)/16.;float tr=1.;vec3 L=vec3(0.);vec3 mid=uCam+d*(t0+t1)*.5;vec3 le=(roofed(mid)?TUBE*.95:lampE(mid)*uLamp)*mix(.175,.200,uSnow)+(uSkyA*1.5+uSunC*.07)*uDayK+uHaze*mix(2.4,.35,uDayK)+vec3(.5,.6,.85)*uFlash*.20;
  for(int i=0;i<16;i++){float x=t0+(float(i)+ign)*dt;vec3 p=lo+ld*x,w=uCam+d*x;float q=max(p.z,0.)/Ln;float ww=mix(mix(.85,1.15,big),W*.62,sqrt(q)),hh=mix(.22,.62,smoothstep(0.,.4,q))*mix(1.,2.1,big);
   vec3 wp=w-wnd*.8+F*uT*D.z*.22;float n=n3(wp*vec3(1.25,1.5,1.25))*.55+n3(wp*3.1+5.)*.30+n3(wp*7.3)*.15;
   float jets=exp(-pow((abs(p.x)-mix(.78,1.05,big))/.30,2.))*exp(-p.y/.30)*exp(-p.z*.22)*2.2;
   float dn=(exp(-pow(p.x/ww,2.)*1.4)*exp(-p.y/hh)+jets)*smoothstep(0.,.7,p.z)*exp(-q*2.6)*(1.-smoothstep(.75,1.,q))*smoothstep(.26,.74,n)*3.1;
   if(c==0)dn*=smoothstep(.5,2.8,x)*.75;
   dn*=C.w;float o_=1.-exp(-dn*dt*mix(1.15,1.05,uSnow));
   vec3 li=le*(c==0?1.25:1.)+vec3(1.,.07,.04)*(c==0?.24+.75*uBrake:.50)*exp(-p.z*.50)*exp(-pow((p.y-.75)*1.3,2.));if(c>0)li+=vec3(.86,.94,1.)*beamAt(w)*.75*uBeam;
   L+=tr*o_*li;tr*=1.-o_;}
  col=col*tr+L;T*=tr;}
 // clear air: far things take on the colour of the sky behind them, warmer towards the sun
 if(uAir>0.&&!isSky){float Ta=exp(-uAir*t*(1.-clamp(ins/t,0.,1.))*(1.-amt));vec3 inA=uFog*(.86+.14*d.y)+uGlow*exp(-acos(clamp(dot(d,uSunD),-1.,1.))*2.4);col=col*Ta+inA*(1.-Ta);T*=Ta;}
 gl_FragColor=vec4(col+add,T);}`;
// The air is worked out on a coarser grid, then fitted to the full-size picture along the edges of things, so every edge stays sharp
const mixFrag = DEPTH + `uniform sampler2D tS,tA;uniform vec2 uLow;uniform float uAny;varying vec2 vUv;
void main(){vec3 c=texture2D(tS,vUv).rgb;if(uAny<.004){gl_FragColor=vec4(c,1.);return;}float z=eyeZ(vUv);vec2 g=vUv*uLow-.5,b=floor(g),f=g-b;vec4 a=vec4(0.);float w=0.;
 for(int i=0;i<4;i++){vec2 o=vec2(float(i&1),float(i>>1)),uv=(b+o+.5)/uLow;float k=mix(1.-f.x,f.x,o.x)*mix(1.-f.y,f.y,o.y)+.02;k/=.02+abs(eyeZ(uv)-z)/z;a+=texture2D(tA,uv)*k;w+=k;}
 a/=w;gl_FragColor=vec4(c*a.a+a.rgb,1.);}`;

// What the wet road mirrors: the reflected scene seen through the same glowing haze. Alpha keeps how far the light travelled, so blur can grow with it
const echoFrag = COMMON + DEPTH + `
uniform sampler2D tS;uniform mat4 uIP,uCW;uniform float uSig;uniform vec3 uHaze;varying vec2 vUv;
float hg(float c,float g){float k=1.+g*g-2.*g*c;return (1.-g*g)/(k*sqrt(k));}
void main(){vec3 c=texture2D(tS,vUv).rgb;float amt=max(uRain,uSnow);vec4 v=uIP*vec4(vUv*2.-1.,1.,1.);vec3 vd=v.xyz/v.w;float z=eyeZ(vUv),t=z*length(vd)/-vd.z;vec3 d=normalize(mat3(uCW)*vd);
 float up=max(d.y,.004),t0=-uCam.y/up;vec3 o=uCam+d*t0;bool sky=z>3000.;t=max(t-t0,.01);if(amt<.004||roofed(uCam+vec3(0.,2.,0.))){gl_FragColor=vec4(c,min(t,900.));return;}
 float far=min(t,sky?320./max(d.y,.06):1e5);far=min(far,3400.);float T=exp(-uSig*far*1.05);float az=atan(d.x,-d.z);
 vec3 haze=uHaze*1.2+vec3(1.,.55,.28)*exp(-(az-.62)*(az-.62)*2.2)*exp(-abs(d.y)*5.)*mix(.010,.022,uSnow)+vec3(.50,.60,.95)*uFlash*.09;c=c*T+haze*(1.-T);
 float k=floor(uSc/30.),str=mix(.044,.060,uSnow)*amt*uLamp;
 for(int i=-1;i<9;i++){float n=k+float(i);if(!lampOn(n))continue;vec3 q=o-lampPos(n);float b=dot(d,q),c2=max(dot(q,q)-b*b,.10),e=inversesqrt(c2),g=e*(atan((far+b)*e)-atan(b*e));g*=mix(.62,1.25,smoothstep(14.,2.5,sqrt(c2)));
  float y=o.y+d.y*clamp(-b,0.,far),dl=length(q);c+=mix(vec3(1.,.60,.30),vec3(1.,.66,.40),uSnow)*g*(.45+.55*min(hg(dot(d,-q/dl),mix(.72,.55,uSnow)),9.))*mix(.10,1.,smoothstep(1.1,-2.2,y-8.7))*.86*exp(-uSig*dl*1.3)*str;}
 gl_FragColor=vec4(c,min(t,900.));}`;

// ---------- Falling drops and flakes: every particle is a small capsule, as long as the distance it moves while the shutter is open
const LIT = `
vec3 lightAt(vec3 w,float fwd){vec3 e=vec3(0.);float k=floor(roadS(w.z)/30.+.5);vec3 V=normalize(w-uCam);for(int i=-1;i<=1;i++){float n=k+float(i);if(!lampOn(n))continue;vec3 d=lampPos(n)-w;float r=dot(d,d);vec3 l=d/sqrt(r);
  e+=vec3(1.,.60,.30)*smoothstep(-.4,.6,d.y)*mix(.25,1.,smoothstep(.35,.85,l.y))*(1.+fwd*pow(max(dot(V,l),0.),6.))*46./(r+7.)*uLamp;}
 e+=vec3(.86,.94,1.)*beamAt(w)*7.*uBeam;vec3 q=w-uCar;float f=dot(q,uDir);e+=vec3(1.,.05,.03)*(1.+uBrake)*exp(-pow(f+3.2,2.)*.5)*exp(-dot(q-uDir*f,q-uDir*f)*.5)*.9;
 return e+vec3(.6,.7,1.)*uFlash*2.2;}`;
const fallVert = COMMON + LIT + `
attribute vec4 seed;uniform vec3 uBox,uFwd;uniform float uKind,uShut,uSize;uniform vec2 uRes;varying vec3 vL;varying vec4 vS;varying float vA,vZ;
void main(){float big=seed.w;vec3 C=uCam+uFwd*uBox.z*.34;
 vec3 vel=uKind<.5?vec3(uWind.x*.9,-(4.5+4.8*big),uWind.y):vec3(uWind.x*(.5+.3*seed.y),-(.9+.9*big),uWind.y*.6);
 vec3 p=seed.xyz*uBox+vel*uT;
 if(uKind>.5){float a=uT*(1.1+seed.x)+seed.z*40.;vel.xz+=(vec2(fract(seed.x*17.3),fract(seed.y*23.9))-.5)*vec2(3.4,2.4);p+=vec3((fract(seed.x*17.3)-.5)*3.4,0.,(fract(seed.y*23.9)-.5)*2.4)*uT;p+=vec3(sin(a)+.6*sin(a*2.3+seed.y*9.),.35*sin(a*1.7+3.),cos(a*.9+seed.x*20.))*.28;vel+=vec3(cos(a),0.,-sin(a))*.35;}
 p=mod(p-mod(C,uBox),uBox)-uBox*.5;vec3 w=p+C;
 // air parts around the car and lifts what it carries
 vec3 q=w-uCar;float f=dot(q,uDir);vec3 r=q-uDir*f;float near=exp(-f*f*.10)*exp(-dot(r,r)*.32);w+=(vec3(0.,.55,0.)+normalize(r+vec3(0.,.4,0.))*.45)*near*(uKind>.5?1.:.35)*clamp(length(uVel)/25.,0.,1.);
 float own=fract(seed.z*61.7+seed.x*13.1),shut=uShut*(uKind<.5?mix(.35,1.5,own*own):mix(.18,1.,own*own*own));vec3 rel=vel-uVel;vec4 a=projectionMatrix*viewMatrix*vec4(w,1.),b=projectionMatrix*viewMatrix*vec4(w-rel*shut,1.);
 vec3 e=abs(p)/(uBox*.5);float edge=(1.-smoothstep(.62,1.,e.x))*(1.-smoothstep(.66,1.,e.y))*(1.-smoothstep(.66,1.,e.z));float amt=uKind<.5?uRain:uSnow;vec2 gp=(w.xz-uWind*uT*1.6)*vec2(.085,.05);amt*=mix(mix(.30,.55,uKind),1.,smoothstep(.30,.68,noise(gp)*.65+noise(gp*2.7+vec2(w.y*.12,4.))*.35));
 if(a.w<.35||b.w<.35||roofed(w)||w.y<.02||fract(seed.x*91.7+seed.y*37.3)>amt||edge<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec2 pa=a.xy/a.w*uRes*.5,pb=b.xy/b.w*uRes*.5,dv=pb-pa;float len=length(dv);vec2 dir=len>.01?dv/len:vec2(0.,1.),nr=vec2(-dir.y,dir.x);
 float px=projectionMatrix[1][1]*uRes.y*.5/a.w,sz=uSize*(.55+big*big*big*1.7)*px;float mn=mix(.62,.80,uKind);float hw=max(sz,mn);float cover=min(sz/mn,1.);if(uKind>.5)cover=mix(cover,sqrt(cover),.6);
 vec2 at=mix(pa-dir*hw,pb+dir*hw,position.y)+nr*position.x*hw;vS=vec4(position.x*hw,mix(-hw,len+hw,position.y),len,hw);
 gl_Position=vec4(at/(uRes*.5)*a.w,0.,a.w);vZ=a.w;
 float smear=len/max(hw*2.,1.);vA=edge*cover*smoothstep(mix(.45,1.6,uKind),mix(2.2,5.,uKind),a.w);vA*=uKind<.5?1./(1.+smear*.018):1./(1.+smear*.10);
 vL=lightAt(w,uKind<.5?7.:2.2);vL*=mix(.55,1.35,fract(seed.y*41.3));vL+=uKind<.5?vec3(.016,.020,.025)*(1.-uDayK)+uSkyA*.75*uDayK:vec3(.150,.165,.188)*(1.-uDayK*.5)+uSkyA*2.6*uDayK;}`;
const fallFrag = NOISE + DEPTH + `uniform float uKind;varying vec3 vL;varying vec4 vS;varying float vA,vZ;
void main(){float z=eyeZ(gl_FragCoord.xy/uRes);if(vZ>z)discard;vec2 q=vec2(vS.x,vS.y-clamp(vS.y,0.,vS.z));float r=length(q)/vS.w;float a;
 if(uKind<.5){float x=abs(vS.x)/vS.w;float body=1.-smoothstep(.55,1.,r);float rim=mix(1.,.45+.9*smoothstep(.2,.8,x),smoothstep(1.4,3.,vS.w));float along=clamp(vS.y/max(vS.z,1.),0.,1.);a=body*rim*(.35+.65*sin(along*3.1416))*.42;}
 else{float k=smoothstep(2.2,6.,vS.w);float rag=1.+(noise(q*.55+vS.z)-.5)*.9*k;a=(1.-smoothstep(mix(.25,.62,k),1.,r*rag))*.85;}
 a*=vA*clamp((z-vZ)*3.,0.,1.);gl_FragColor=vec4(vL*a*mix(1.,.85,uKind),a*mix(.25,.75,uKind));}`;
// Crowns where drops land. At speed they blur into the wet road, so they fade
const splashVert = COMMON + LIT + `
attribute vec4 seed;uniform vec2 uRes;uniform float uS,uFlow;varying vec2 vP;varying vec3 vL;varying float vA,vZ,vK;
void main(){float life=.20+.12*seed.w,ph=uT/life+seed.z*9.,k=floor(ph);vK=fract(ph);vec2 h=vec2(hash(vec2(k,seed.x*91.)),hash(vec2(k+31.,seed.y*77.)));
 float lat=mix(-9.,9.3,h.x),s=uS-3.+44.*h.y*h.y;vec3 w=onRoad(s,lat,0.);
 if(roofed(w)||fract(seed.x*51.)>uRain){gl_Position=vec4(2.,2.,2.,1.);return;}
 float sz=.05+.09*seed.w*seed.w;vP=position.xy;vec4 c=viewMatrix*vec4(w,1.);c.xy+=vec2(position.x*sz*(.6+vK),position.y*sz*1.5);vZ=-c.z;gl_Position=projectionMatrix*c;vL=lightAt(w+vec3(0.,.1,0.),4.)+.02+uSkyA*1.2*uDayK;vA=(1.-uFlow*.9)*(1.-vK)*uRain*smoothstep(44.,20.,vZ);}`;
const splashFrag = NOISE + DEPTH + `varying vec2 vP;varying vec3 vL;varying float vA,vZ,vK;
void main(){if(vZ>eyeZ(gl_FragCoord.xy/uRes)+.3)discard;float a=0.,s=floor(vL.x*4e3);for(int i=0;i<5;i++){float f=float(i);vec2 r=vec2(hash(vec2(f,s)),hash(vec2(f+9.,s)));vec2 c=vec2((r.x-.5)*1.7*vK,(.35+.65*r.y)*4.*vK*(1.-vK)*.85);a+=exp(-pow(length((vP-c)*vec2(1.,.75))*mix(11.,19.,r.y),2.))*(.4+.6*r.x);}
 a+=.16*exp(-pow(vP.x*2.4,2.))*exp(-vP.y*6.)*(1.-vK);a*=vA;gl_FragColor=vec4(vL*a*.55,a*.12);}`;

// Soft 3D noise with several sizes of detail, wrapped so it can repeat for ever
export function cloud() {
  const n = 64, cell = 2, m = n / cell, L = new Float32Array(m ** 3).map(Math.random), d = new Uint8Array(n ** 3), at = (x, y, z) => L[(x % m) + (y % m) * m + (z % m) * m * m], sm = t => t * t * (3 - 2 * t);
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const X = x / cell, Y = y / cell, Z = z / cell, a = X | 0, b = Y | 0, c = Z | 0, u = sm(X - a), v = sm(Y - b), w = sm(Z - c), l = (p, q, t) => p + (q - p) * t;
    d[i] = 255 * l(l(l(at(a, b, c), at(a + 1, b, c), u), l(at(a, b + 1, c), at(a + 1, b + 1, c), u), v), l(l(at(a, b, c + 1), at(a + 1, b, c + 1), u), l(at(a, b + 1, c + 1), at(a + 1, b + 1, c + 1), u), v), w); }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
const quad = (() => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; });
function swarm(n, vert, frag, uniforms) {
  const g = quad(), S = new Float32Array(n * 4); for (let i = 0; i < S.length; i++) S[i] = Math.random(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(S, 4)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor})); m.frustumCulled = false; return m;
}

const dry = s => { const g = lapOf(s); const k = Math.min(Math.max((g - 850) / 90, 0), 1) * Math.min(Math.max((1324 - g) / 12, 0), 1); return 1 - .9 * k; }; // little spray on the sheltered road
export const MODES = {clear: {name: 'Clear', rain: 0, snow: 0, wet: .7, cover: 0}, rain: {name: 'Rain', rain: 1, snow: 0, wet: 1, cover: 0}, snow: {name: 'Snow', rain: 0, snow: 1, wet: .8, cover: 1}};
export function makeWeather({renderer, cam, U, shotRT, sky, calm}) {
  shotRT.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const low = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false}), out = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false}), scene = new THREE.Scene();
  const D = {tD: {value: shotRT.depthTexture}, uRes: {value: new THREE.Vector2()}, uNF: {value: new THREE.Vector2(cam.near, cam.far)}};
  const cars = Array.from({length: NC}, () => new THREE.Vector4()), dirs = Array.from({length: NC}, () => new THREE.Vector4());
  const air = new FullScreenQuad(new THREE.ShaderMaterial({depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: airFrag,
    uniforms: {...ROAD, ...U, ...D, tV: {value: cloud()}, uIP: {value: cam.projectionMatrixInverse}, uCW: {value: cam.matrixWorld}, uSig: {value: 0}, uHaze: {value: new THREE.Color()}, uGlow: {value: new THREE.Color()}, uAir: {value: 0}, uCars: {value: cars}, uCarD: {value: dirs}}}));
  const fit = new FullScreenQuad(new THREE.ShaderMaterial({depthTest: false, depthWrite: false, vertexShader: air.material.vertexShader, fragmentShader: mixFrag, uniforms: {...D, tS: {value: shotRT.texture}, tA: {value: low.texture}, uLow: {value: new THREE.Vector2()}, uAny: {value: 0}}}));
  const seen = {tS: {value: null}, tD: {value: null}, uCam: {value: null}, uIP: {value: null}, uCW: {value: null}}, echo = new FullScreenQuad(new THREE.ShaderMaterial({depthTest: false, depthWrite: false, vertexShader: air.material.vertexShader, fragmentShader: echoFrag, uniforms: {...ROAD, ...U, ...D, ...seen, uSig: air.material.uniforms.uSig, uHaze: air.material.uniforms.uHaze}}));
  const fwd = {value: new THREE.Vector3()}, uS = {value: 0};
  const fall = (n, kind, box, shut, size) => { const m = swarm(n, fallVert, fallFrag, {...ROAD, ...U, ...D, uFwd: fwd, uKind: {value: kind}, uBox: {value: new THREE.Vector3(...box)}, uShut: {value: shut}, uSize: {value: size}}); scene.add(m); return m; };
  const rain = [fall(11000, 0, [22, 13, 34], 1 / 105, .0015), fall(14000, 0, [52, 20, 90], 1 / 80, .0028)];
  const snow = [fall(9000, 1, [18, 10, 26], 1 / 170, .0062), fall(20000, 1, [42, 18, 70], 1 / 170, .0092), fall(20000, 1, [100, 30, 160], 1 / 170, .017)];
  const splash = swarm(900, splashVert, splashFrag, {...ROAD, ...U, ...D, uS}); scene.add(splash);
  const now = {rain: 0, snow: 0, wet: .7, cover: 0}, look = new THREE.Color(); let mode = 'clear', next = 5, bolt = [], time = TIMES.night;
  return {scene, out, D, get mode() { return mode; }, now, setTime(t) { time = t; },
    set(m, snap) { mode = m; if (snap) Object.assign(now, {rain: MODES[m].rain, snow: MODES[m].snow, wet: MODES[m].wet, cover: MODES[m].cover}); },
    size(w, h) { out.setSize(w, h); D.uRes.value.set(w, h); const k = h > 760 ? .5 : .66, lw = Math.ceil(w * k), lh = Math.ceil(h * k); low.setSize(lw, lh); fit.material.uniforms.uLow.value.set(lw, lh); },
    strike(az = -.5 + Math.random() * 1.3) { WX.uBolt.value.set(az, Math.random() * 99); bolt = [[0, 1], [.16 + Math.random() * .1, .55]].slice(0, 1 + (Math.random() * 1.7 | 0)).map(([t, k]) => ({t, k: k * (.7 + Math.random() * .4)})); },
    update(dt, G, me, traffic, quick) {
      const M = {...MODES[mode], wet: mode === 'clear' ? time.wet : MODES[mode].wet}, go = (a, b, r) => a + (b - a) * (1 - Math.exp(-r * dt)); now.rain = go(now.rain, M.rain, quick ? 2.5 : .55); now.snow = go(now.snow, M.snow, quick ? 2.5 : .5);
      now.wet = go(now.wet, M.wet, quick ? 2.5 : .4); now.cover = go(now.cover, M.cover, quick ? 2.2 : M.cover ? .13 : .16); for (const k in now) if (Math.abs(now[k] - M[k]) < .003) now[k] = M[k];
      WX.uRain.value = now.rain; WX.uSnow.value = now.snow; WX.uWet.value = now.wet; WX.uCover.value = now.cover; const t = U.uT.value, gust = 1 + .45 * Math.sin(t * .31) * Math.sin(t * .83 + 1); WX.uWind.value.set(4.2 * gust, 1.4 * Math.sin(t * .19));
      if ((next -= dt) < 0) { next = 9 + Math.random() * 11; if (now.rain > .7 && !calm) { this.strike(); this.onStrike?.(); } }
      let f = 0; for (const b of bolt) { b.t -= dt; if (b.t <= 0) f += b.k * 1.3 * Math.exp(b.t * 9); } bolt = bolt.filter(b => b.t > -.7); WX.uFlash.value = Math.min(f, 1.35);
      air.material.uniforms.uSig.value = now.rain * .0030 + now.snow * .0072; look.copy(time.cloud).multiplyScalar(1 + now.snow * (time.lamp === 1 ? .75 : .15)); air.material.uniforms.uAir.value = time.air; air.material.uniforms.uGlow.value.copy(time.glow); air.material.uniforms.uHaze.value.copy(look);
      cam.getWorldDirection(fwd.value); uS.value = G.s - G.back; const amt = Math.max(now.rain, now.snow * .85);
      const list = traffic.filter(o => o.s > G.s - 14 && o.s < G.s + 190).sort((a, b) => Math.abs(a.s - G.s) - Math.abs(b.s - G.s)).slice(0, NC - 1);
      for (let i = 0; i < NC; i++) { const o = i ? list[i - 1] : null, g = i ? o?.group : me.group; if (!g) { cars[i].w = 0; continue; } const v = i ? o.cv ?? o.v : G.v, y = g.rotation.y, h = i ? o.half : me.half;
        cars[i].set(g.position.x, g.position.z, h - .35, amt * .32 * Math.min(1, Math.max(0, (v - 8) / 40)) * (i ? 1 : .8) * dry(i ? o.s : G.s) * (i ? 1 : 1 + Math.min(Math.abs(G.lv) * .035, .4) + G.brake * .35 + now.snow * .7 * Math.max(0, Math.min(1, (Math.abs(G.lat) - 7) / .9)))); dirs[i].set(-Math.sin(y), -Math.cos(y), v, i && o.kind === 'truck' ? 1 : 0); }
      for (const m of rain) m.visible = now.rain > .01; for (const m of snow) m.visible = now.snow > .01; splash.visible = now.rain > .01;
    },
    echo(raw, eye, to) { seen.tS.value = raw.texture; seen.tD.value = raw.depthTexture; seen.uCam.value = eye.position; seen.uIP.value = eye.projectionMatrixInverse; seen.uCW.value = eye.matrixWorld; renderer.setRenderTarget(to); echo.render(renderer); },
    draw(near = 0) { const auto = renderer.autoClear; renderer.autoClear = false; const any = Math.max(time.air ? 1 : 0, now.rain, now.snow, WX.uFlash.value, near); fit.material.uniforms.uAny.value = any; if (any >= .004) { renderer.setRenderTarget(low); air.render(renderer); } renderer.setRenderTarget(out); fit.render(renderer); renderer.render(scene, cam); renderer.autoClear = auto; renderer.setRenderTarget(null); }};
}
