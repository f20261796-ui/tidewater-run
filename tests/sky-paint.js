// Development only: the shaders that painted the sky and moon pictures
import {NOISE} from '../shaders.js';
const V3 = `uniform highp sampler3D tV;vec2 cv(vec3 p){return texture(tV,p).rg;}`;
// The whole sky, once per time and weather. uKind 0 day, 1 evening, 2 night. uOv 0 fair, 1 storm, 2 snow
export const skyFrag = NOISE + V3 + `uniform vec3 uL,uLC,uFog;uniform int uKind;uniform float uOv;varying vec2 vUv;
float hg(float c,float g){float k=1.+g*g-2.*g*c;return (1.-g*g)/(k*sqrt(k));}
float ridge(float a,float f,float s){vec2 q=vec2(cos(a),sin(a))*f*1.3+s;return fbm(q)*.7+fbm(q*4.)*.14+fbm(q*17.)*.035;}
vec3 clearSky(vec3 d,float md){float y=max(d.y,0.),day=float(uKind==0);
 if(uKind==0){vec3 c=mix(vec3(.60,.74,.90),vec3(.20,.40,.78),smoothstep(0.,.30,y));c=mix(c,vec3(.055,.17,.50),smoothstep(.15,1.,y));c+=vec3(1.,.93,.80)*(exp(-md*3.2)*.20+exp(-md*13.)*.55);return c*.92;}
 if(uKind==1){float az=length(d.xz)>1e-4?dot(normalize(d.xz),normalize(uL.xz)):0.,w=.5+.5*az;w=w*w*(3.-2.*w); // towards the sun: gold, peach, rose, lavender, blue-violet. Away from it: rose over blue
  vec3 a=mix(vec3(1.95,.86,.28),vec3(1.62,.74,.36),smoothstep(0.,.07,y));a=mix(a,vec3(1.10,.47,.40),smoothstep(.05,.21,y));a=mix(a,vec3(.52,.29,.47),smoothstep(.16,.45,y));a=mix(a,vec3(.13,.125,.34),smoothstep(.38,1.,y));
  vec3 b=mix(vec3(.30,.25,.38),vec3(.66,.34,.42),smoothstep(.0,.12,y));b=mix(b,vec3(.24,.20,.38),smoothstep(.10,.34,y));b=mix(b,vec3(.075,.09,.24),smoothstep(.28,.95,y));
  vec3 c=mix(b,a,w);c+=vec3(1.,.55,.20)*(exp(-md*2.6)*.42+exp(-md*7.)*.75)+vec3(1.,.78,.45)*exp(-md*22.)*2.1;return c*.86;}
 vec3 c=mix(vec3(.022,.036,.056),vec3(.0045,.010,.022),smoothstep(0.,.55,y));return c+vec3(.55,.68,.86)*(exp(-md*4.)*.030+exp(-md*14.)*.055+exp(-md*50.)*.16);}
// Cloud: heaps with flat bases. A map from above says where they stand and how tall; billows carve the shape, finer billows eat the edges
float vn(vec2 p){return gn(p);}
const float LO=1.05;float HI(){return uKind==1?5.2:uKind==0?3.3:3.6;}
vec2 plan(vec2 q){float a=atan(q.x,-q.y),sa=atan(uL.x,-uL.z),da=abs(a-sa),r=length(q);
 float n=gn(q*.150+3.7)*.62+gn(q*.40+8.1)*.38,big=gn(q*.075+21.);float c=n;
 if(uKind==1){c+=-.30*exp(-sq(da/.17))+.16*exp(-sq((da-.54)/.26))+.05*smoothstep(12.,30.,r)-.04;} // open sky round the sun, towers standing on both sides of it
 else if(uKind==2)c+=-.13*exp(-sq(da/.10))+.06*exp(-sq((da-.36)/.2))+.01;else c+=-.06*exp(-sq(da/.3))+.045;
 float cov=smoothstep(.46,.74,c);return vec2(cov,cov*(uKind==1?mix(.30,1.,smoothstep(.40,.72,big)):mix(.35,.9,big)));}
float field(vec3 p,float lod){if(p.y<LO||p.y>HI())return 0.;vec2 w=plan(p.xz);if(w.x<.02)return 0.;float h=(p.y-LO)/(HI()-LO)/max(w.y,.12);if(h>1.)return 0.;
 float prof=smoothstep(0.,.10,h)*(1.-smoothstep(.35,1.,h)),base=cv(vec3(p.x,p.y*1.05,p.z)*.155+.13).r;float dn=clamp((base-(1.-w.x*prof*1.02))/max(w.x*prof*1.02,.02),0.,1.);if(dn<=0.)return 0.;
 float fine=cv(p*.62).g*.50+cv(p*1.55+.4).g*.32+cv(p*3.9+.2).g*.18;fine=mix(fine,1.-fine,clamp(h*3.-.2,0.,1.)*.0);dn-=(1.-dn)*(1.-fine)*.76*lod;return clamp(dn,0.,1.)*mix(.55,1.4,h);}
float shadeC(vec3 p){float o=0.,st=.055;vec3 l=normalize(vec3(uL.x,max(uL.y,.10),uL.z));for(int i=0;i<9;i++){p+=l*st;o+=field(p,i<4?1.:.6)*st;st*=1.5;}return o;}
void main(){float az=(vUv.x*2.-1.)*3.14159265,el=-.05+1.62*pow(vUv.y,1.6);vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));float y=max(d.y,0.),md=acos(clamp(dot(d,uL),-1.,1.));
 vec3 c=clearSky(d,md);float T=1.;
 // light shafts fanning out from the sun
 vec3 u=normalize(cross(uL,vec3(0.,1.,0.))),v=cross(u,uL);float th=atan(dot(d,v),dot(d,u)),fan=0.;if(uKind==1){float q=fbm(vec2(th*3.2+4.,1.))*.65+fbm(vec2(th*9.,5.))*.35;fan=smoothstep(.40,.74,q)*exp(-md*1.5)*smoothstep(.05,.20,md)*smoothstep(-.01,.05,d.y);}
 // high thin ice cloud, combed by the wind
 if(d.y>.008){vec2 p=d.xz/(d.y+.055);vec2 w=vec2(fbm(p*.35+2.),fbm(p*.35+8.))*1.6;float s=fbm(vec2(p.x*.42+p.y*.16,p.y*1.5-p.x*.5)+w)*.62+fbm(vec2(p.x*1.4,p.y*5.2)+w*2.)*.38;float ci=smoothstep(.50,.80,s)*smoothstep(.008,.09,d.y)*(uKind==1?.80:uKind==0?.42:.35)*(1.-min(uOv,1.));
  vec3 cc=uKind==0?vec3(1.02,1.03,1.05):uKind==1?mix(vec3(1.25,.52,.40),vec3(1.75,.95,.46),exp(-md*1.7))*mix(.62,1.,exp(-y*1.4)):vec3(.050,.062,.080)*(1.+7.*exp(-md*5.));c=mix(c,cc,ci*.75);T*=1.-ci*.55;}
 // a rippled middle layer, like fish scales, that catches the last light from below
 if(d.y>.02&&uOv<.5){vec2 p=d.xz/(d.y+.045)*(uKind==1?1.:1.2);float area=gn(p*.23+vec2(4.1,9.3))*.65+gn(p*.62+2.)*.35;float cov=smoothstep(uKind==1?.44:uKind==2?.46:.52,uKind==1?.70:.76,area)*smoothstep(.02,.11,d.y);if(cov>.01){vec2 w=vec2(gn(p*.9),gn(p*.9+7.))*.35;float cell=cv(vec3((p+w)*vec2(.30,.42),.37)).g*.62+cv(vec3((p+w)*.95,.71)).g*.38;float m=smoothstep(.52-.30*cov,.80,cell)*cov;float thick=smoothstep(.55,.95,cell);
  vec3 lit=uKind==1?mix(vec3(.98,.36,.36),vec3(2.35,1.18,.50),exp(-md*1.55)):uKind==0?vec3(1.05,1.05,1.06):vec3(.040,.050,.066)*(1.+9.*exp(-md*4.2)),core=uKind==1?mix(vec3(.36,.20,.34),vec3(1.05,.46,.30),exp(-md*1.8)):uKind==0?vec3(.72,.78,.88):vec3(.016,.022,.031)*(1.+3.*exp(-md*4.));
  c=mix(c,mix(lit,core,thick*.75),m*(uKind==1?.88:uKind==0?.55:.62));T*=1.-m*(uKind==0?.55:.8);}}
 if(uOv<.5&&d.y>.012){ // the heaps
  float R=6371.,b=R*d.y,hi=HI();float t0=-b+sqrt(b*b+2.*R*LO+LO*LO),t1=-b+sqrt(b*b+2.*R*hi+hi*hi);t1=min(t1,t0+34.);float far=exp(-max(t0-6.,0.)*(uKind==0?.016:.0145))*smoothstep(.95,.80,d.y);int N=int(mix(90.,150.,clamp((t1-t0)/30.,0.,1.)));float dt=(t1-t0)/float(N),t=t0+dt*hash(gl_FragCoord.xy);float tr=1.;vec3 L=vec3(0.);
  float co=dot(d,uL),ph=hg(co,.70)*.30+hg(co,.28)*.45+hg(co,-.18)*.35;
  if(far>.02)for(int i=0;i<N;i++){vec3 p=d*t;p.y+=t*t/(2.*R);float lod=1./(1.+t*.035),dn=field(p,lod);if(dn>.004){float o=shadeC(p),h=clamp((p.y-LO)/(hi-LO),0.,1.);
    float k=uKind==1?9.:11.;float lit=exp(-o*k)+.42*exp(-o*k*.28)+.16*exp(-o*k*.07),pow_=1.-exp(-dn*9.);
    vec3 warm=uLC;if(uKind==1)warm=mix(uLC*vec3(1.05,.66,.52),uLC*vec3(1.,.98,1.02),smoothstep(.0,.55,h)); // low cloud glows rose and orange, the high tops stay golden white
    vec3 sun=warm*lit*mix(.45,1.,pow_)*ph*1.25,amb;if(uKind==0)amb=mix(vec3(.27,.33,.43),vec3(.62,.74,.92),smoothstep(0.,.7,h));else if(uKind==1)amb=mix(vec3(.235,.150,.255),vec3(.30,.255,.47),smoothstep(0.,.6,h))+vec3(.62,.20,.12)*exp(-md*1.9)*.42*(1.-h);else amb=mix(vec3(.006,.009,.014),vec3(.012,.018,.029),h)+vec3(.05,.028,.015)*exp(-sq(az-.62)*2.)*(1.-h)*.35;
    float a=1.-exp(-dn*dt*(uKind==1?13.:15.));L+=tr*a*(sun*(uKind==2?.55:1.)+amb);tr*=1.-a;if(tr<.01)break;}t+=dt;}
  vec3 haze=clearSky(normalize(vec3(d.x,.03,d.z)),md);L=mix(haze*(1.-tr),L,mix(1.,.45,clamp(t0/34.,0.,1.)));
  c=mix(c,c*tr+L,far);T*=mix(1.,tr,far);}
 c+=vec3(1.,.62,.32)*fan*mix(.34,.70,1.-T)*1.25;
 if(uOv>.5){vec2 cp=d.xz/(d.y+.10);vec2 q=vec2(fbm(cp*.55),fbm(cp*.55+5.2));float deep=fbm(cp*1.4+q*3.1+3.),soft=fbm(cp*.38+q*.6),sn=float(uOv>1.5);vec3 lo,up;
  if(uKind==0){lo=mix(vec3(.15,.17,.20),vec3(.46,.48,.51),sn);up=mix(vec3(.40,.44,.49),vec3(.66,.69,.73),sn);}else if(uKind==1){float g=exp(-md*1.5);lo=mix(vec3(.105,.085,.125),vec3(.27,.22,.27),sn)+vec3(.50,.20,.07)*g*.7;up=mix(vec3(.27,.20,.26),vec3(.46,.37,.42),sn)+vec3(1.05,.46,.17)*g;}
  else{lo=mix(vec3(.006,.009,.013),vec3(.026,.030,.036),sn);up=mix(vec3(.026,.034,.046),vec3(.046,.051,.060),sn)+vec3(.62,.72,.8)*exp(-md*4.)*.05;lo+=vec3(.17,.095,.05)*exp(-sq(az-.62)*2.)*exp(-y*3.)*.5;}
  vec3 o=mix(lo,up,soft*.55+.75*smoothstep(.25,.85,deep)*mix(1.,.45,sn));o=mix(o,mix(lo,up,.55),exp(-y*7.));c=mix(c,o,smoothstep(-.02,.05,d.y+.03));T=0.;}
 if(uKind==2)c+=vec3(.12,.075,.045)*exp(-sq(az-.62)*4.)*exp(-y*15.)*.7*(1.-min(uOv,1.)*.4);
 // two far mountain ranges behind the hills
 float sd=smoothstep(.28,-.35,az)*smoothstep(-3.14,-2.5,az)+smoothstep(2.0,2.6,az);sd=min(sd,1.);float h1=(.018+.17*ridge(az,2.2,4.))*sd,h2=(.006+.12*ridge(az,3.1,11.))*sd;vec3 hz=uFog;
 float m1=smoothstep(h1+.0012,h1-.0012,d.y)*step(.004,h1),m2=smoothstep(h2+.0012,h2-.0012,d.y)*step(.004,h2);vec3 k1=uKind==0?vec3(.34,.44,.57):uKind==1?mix(vec3(.26,.18,.29),hz,.35):vec3(.018,.026,.036),k2=uKind==0?vec3(.20,.29,.36):uKind==1?mix(vec3(.13,.085,.15),hz,.18):vec3(.010,.017,.023);
 if(uOv>.5){k1=mix(k1,hz,.55);k2=mix(k2,hz,.35);}if(uOv>1.5){float dr=fbm(vec2(az*40.,d.y*70.));k1=mix(k1,hz*1.25,.5*dr);k2=mix(k2,hz*1.5,.7*smoothstep(.35,.65,dr));}c=mix(c,k1,m1);T*=1.-m1;c=mix(c,k2,m2);T*=1.-m2;
 c=mix(c,hz,exp(-y*mix(26.,16.,min(uOv,1.)))*(uKind==2?.6:uKind==0?.55:.30*(1.-exp(-md*1.8))+.25*min(uOv,1.)));gl_FragColor=vec4(max(c,0.),T);}`;

// Billowing noise that repeats: r soft heaps with round lumps, g finer round lumps
export function billows(T, n = 96) { const D = new Uint8Array(n ** 3 * 2), rnd = k => { let s = k * 7919 + 13; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
  const cells = [4, 8, 16, 6, 12, 24].map((c, k) => { const R = rnd(k + 1), P = new Float32Array(c ** 3 * 3).map(R); return {c, P}; }), soft = [3, 6, 12].map((c, k) => { const R = rnd(k + 40); return {c, L: new Float32Array(c ** 3).map(R)}; });
  const worley = ({c, P}, x, y, z) => { x *= c; y *= c; z *= c; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const a = X + i, b = Y + j, d = Z + k, q = (((a + c) % c) + ((b + c) % c) * c + ((d + c) % c) * c * c) * 3, u = a + P[q] - x, v = b + P[q + 1] - y, w = d + P[q + 2] - z; m = Math.min(m, u * u + v * v + w * w); } return 1 - Math.min(Math.sqrt(m), 1); };
  const sm = t => t * t * t * (t * (t * 6 - 15) + 10), val = ({c, L}, x, y, z) => { x *= c; y *= c; z *= c; const a = Math.floor(x), b = Math.floor(y), d = Math.floor(z), u = sm(x - a), v = sm(y - b), w = sm(z - d), g = (i, j, k) => L[(i % c) + (j % c) * c + (k % c) * c * c], l = (p, q, t) => p + (q - p) * t; return l(l(l(g(a, b, d), g(a + 1, b, d), u), l(g(a, b + 1, d), g(a + 1, b + 1, d), u), v), l(l(g(a, b, d + 1), g(a + 1, b, d + 1), u), l(g(a, b + 1, d + 1), g(a + 1, b + 1, d + 1), u), v), w); };
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i += 2) { const p = [x / n, y / n, z / n], w = worley(cells[0], ...p) * .6 + worley(cells[1], ...p) * .27 + worley(cells[2], ...p) * .13, s = val(soft[0], ...p) * .55 + val(soft[1], ...p) * .3 + val(soft[2], ...p) * .15, f = worley(cells[3], ...p) * .55 + worley(cells[4], ...p) * .29 + worley(cells[5], ...p) * .16; D[i] = 255 * Math.min(1, Math.max(0, (w * .72 + s * .42 - .16) * 1.12)); D[i + 1] = 255 * Math.min(1, Math.max(0, f * 1.25 - .08)); }
  const t = new T.Data3DTexture(D, n, n, n); t.format = T.RGFormat; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t; }

// The real face of the full moon: the dark seas in their true places, bright young craters with rays, then thousands of small ones
export const moonFrag = NOISE + `varying vec2 vUv;
float sea(vec2 p,vec2 c,vec2 r,float a){vec2 d=p-c;float s=sin(a),k=cos(a);d=vec2(d.x*k+d.y*s,d.y*k-d.x*s)/r;float n=(fbm(p*7.+3.)-.5)*.55+(fbm(p*21.+9.)-.5)*.30;return smoothstep(1.22,.58,length(d)+n);}
float ray(vec2 p,vec2 c,float R,float k){vec2 d=p-c;float r=length(d),a=atan(d.y,d.x);float s=.35+.65*pow(fbm(vec2(a*k,r*1.5+c.x*9.)),1.6)*2.2;return exp(-r/R)*s*smoothstep(0.,.02,r);}
void main(){vec2 p0=(vUv*2.-1.)*1.04;float rr=dot(p0,p0);vec2 p=p0+(vec2(fbm(p0*3.1+2.),fbm(p0*3.1+12.))-.5)*.16+(vec2(fbm(p0*9.+5.),fbm(p0*9.+25.))-.5)*.05;float z=sqrt(max(0.,1.-rr));
 float m=0.;m=max(m,sea(p,vec2(-.27,.53),vec2(.31,.27),.1));m=max(m,sea(p,vec2(.27,.46),vec2(.18,.16),0.));m=max(m,sea(p,vec2(.47,.15),vec2(.23,.17),-.3));m=max(m,sea(p,vec2(.80,.29),vec2(.075,.11),0.)*1.05);m=max(m,sea(p,vec2(.73,-.07),vec2(.10,.18),.1)*.9);m=max(m,sea(p,vec2(.54,-.27),vec2(.09,.09),0.)*.85);
 m=max(m,sea(p,vec2(-.66,.27),vec2(.23,.42),.25));m=max(m,sea(p,vec2(-.52,-.04),vec2(.22,.18),0.)*.95);m=max(m,sea(p,vec2(-.58,-.40),vec2(.105,.10),0.));m=max(m,sea(p,vec2(-.24,-.34),vec2(.19,.15),.3)*.9);m=max(m,sea(p,vec2(.05,.83),vec2(.42,.055),-.08)*.75);m=max(m,sea(p,vec2(.07,.22),vec2(.09,.08),0.)*.8);
 float n=fbm(p*9.)*.6+fbm(p*27.+4.)*.4;vec3 high=vec3(.93,.915,.88),low=mix(vec3(.40,.405,.42),vec3(.47,.45,.42),fbm(p*3.+7.));vec3 c=mix(high*(.80+.34*n),low*(.82+.34*n),m*(.62+.38*fbm(p*4.+31.))*1.12);
 float rays=ray(p,vec2(-.14,-.68),.42,7.)*1.9+ray(p,vec2(-.33,.17),.13,6.)*1.1+ray(p,vec2(-.60,.14),.09,6.)*.9+ray(p,vec2(-.68,.40),.06,5.)+ray(p,vec2(.86,.02),.10,5.)*.7;c+=vec3(.30,.295,.28)*min(rays,1.)*(.55+.5*m);
 for(int o=0;o<4;o++){float f=o==0?6.:o==1?13.:o==2?27.:52.;vec2 g=p*f+float(o)*3.7,i=floor(g);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 k=i+vec2(x,y);float h=hash(k+float(o)*11.);if(h>mix(.55,.16,m))continue;vec2 q=g-k-vec2(hash(k+3.),hash(k+7.));float R=.10+.26*hash(k+13.)*hash(k+17.),r=length(q)/R;c*=1.-.060*smoothstep(1.,.45,r)*(1.-m*.5);c+=.045*exp(-sq((r-1.)*3.4))*(.4+hash(k+29.));}}
 c*=mix(.86,1.,pow(z,.35));float a=smoothstep(1.,.985,sqrt(rr));gl_FragColor=vec4(max(c,0.),a);}`;
