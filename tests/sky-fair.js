// Development only: the painter of game/sky-*.webp. Calm, hazy, broken skies: much open air, small torn clouds with flat dull bases, gold only on the edges that face the light
import {NOISE} from '../shaders.js';
export const fairFrag = NOISE + `
uniform highp sampler3D tV;uniform vec3 uL,uLC,uSeed;uniform vec4 uLay,uMid,uTune;uniform int uKind,uAA,uSteps;uniform vec4 uView;uniform float uSat;uniform vec2 uPx;uniform vec3 uSize;varying vec2 vUv;
vec2 cv(vec3 p){return texture(tV,p).rg;}
float hg(float c,float g){float k=1.+g*g-2.*g*c;return (1.-g*g)/(k*sqrt(k));}
float rm(float x,float a,float b){return clamp((x-a)/(b-a),0.,1.);}
// colour of the open sky at 0, 3, 8, 15, 30, 60 and 90 degrees up: looking towards the light, and away from it
const vec3 LAD[42]=vec3[42](
 vec3(.80,.85,.90),vec3(.73,.81,.90),vec3(.53,.66,.83),vec3(.35,.50,.73),vec3(.185,.33,.57),vec3(.10,.21,.42),vec3(.08,.17,.35), vec3(.70,.77,.84),vec3(.63,.72,.83),vec3(.46,.59,.77),vec3(.31,.46,.69),vec3(.165,.30,.54),vec3(.095,.20,.40),vec3(.08,.17,.35),
 vec3(2.05,.98,.42),vec3(2.10,1.04,.47),vec3(1.72,.86,.47),vec3(1.18,.56,.45),vec3(.70,.38,.43),vec3(.33,.235,.335),vec3(.20,.175,.27), vec3(.86,.50,.44),vec3(.92,.52,.46),vec3(.86,.48,.46),vec3(.66,.37,.44),vec3(.42,.285,.40),vec3(.24,.22,.31),vec3(.19,.175,.26),
 vec3(.022,.034,.062),vec3(.021,.033,.062),vec3(.016,.027,.055),vec3(.011,.020,.046),vec3(.0068,.0135,.035),vec3(.0042,.0085,.024),vec3(.003,.006,.018), vec3(.014,.023,.044),vec3(.0135,.0225,.044),vec3(.0115,.020,.042),vec3(.009,.0165,.038),vec3(.0062,.012,.032),vec3(.004,.008,.023),vec3(.003,.006,.018));
vec3 ladder(int o,float e){float K[7]=float[7](0.,3.,8.,15.,30.,60.,90.);vec3 c=LAD[o];for(int i=0;i<6;i++){float f=clamp((e-K[i])/(K[i+1]-K[i]),0.,1.);c=mix(c,LAD[o+i+1],f*mix(1.,f*(3.-2.*f),.35));}return c;}
vec3 openSky(vec3 d,float md){float e=degrees(asin(clamp(d.y,0.,1.))),w=.5+.5*dot(normalize(d.xz+1e-5),normalize(uL.xz));w=mix(w*w*(3.-2.*w),w,.4);int o=uKind*14;vec3 c=mix(ladder(o+7,e),ladder(o,e),w);
 if(uKind==0)c+=vec3(1.,.95,.85)*(exp(-md*2.6)*.20+exp(-md*9.)*.45);
 else if(uKind==1)c+=vec3(1.,.60,.27)*exp(-md*3.)*.42+vec3(1.,.72,.38)*exp(-md*8.)*.95+vec3(1.,.82,.52)*exp(-md*24.)*2.4;
 else c+=vec3(.50,.66,.95)*(exp(-md*2.6)*.026+exp(-md*9.)*.045)+vec3(.75,.82,.92)*exp(-md*38.)*.16;
 return c;}
// ---- low broken cloud
float planet(vec3 p){return p.y;}
float cover(vec2 q){float c=(fbm(q*.055+uSeed.xy)-.5)*1.25+(fbm(q*.21+uSeed.yx+4.)-.5)*.75;float a=atan(q.x,-q.y),sa=atan(uL.x,-uL.z),r=length(q);
 return c+uLay.z-.5-uTune.x*exp(-sq((a-sa)/.15))*smoothstep(1.,4.,r);}
// one number says how deep inside the cloud a point is. Heaps grow where cover and lumps agree, the base is cut flat, and curled fibres eat into the edge
float dens(vec3 p,float lod){float h=(p.y-uLay.x)/uLay.y;if(h<0.||h>1.)return 0.;float c=cover(p.xz*uSize.y);if(c<-.42)return 0.;
 vec2 dr=vec2(gn(p.xz*.42+uSeed.xy),gn(p.xz*.42+uSeed.yx+5.))-.5;vec3 q=p;q.xz=mat2(.90,-.44,.44,.90)*(q.xz+dr*.40+vec2(h*.16,h*.07));q.x*=.80;q=q*uSize.x+uSeed.z; // the wind draws them out and leans the tops over
 float big=smoothstep(.34,.66,gn(p.xz*.13+uSeed.zy+2.));float b=mix(cv(q*vec3(.25,.28,.25)).r,cv(q*vec3(.155,.20,.155)).r,big)-.5,b2=cv(q*vec3(.47,.56,.47)+.3).r-.5;float s=c+b*1.10*smoothstep(-.30,.03,c+b*.30)-uSize.z*(1.-smoothstep(-.16,.12,c))+b2*mix(.30,.46,big)-.95*h*h*mix(1.25,.55,clamp(c*2.+.5,0.,1.))-.55*(1.-smoothstep(0.,.10,h));if(s<-.02)return 0.;
 vec3 cu=vec3(cv(q*.71).g,0.,cv(q*.71+.31).g)-vec3(.5,0.,.5);vec3 w=q+cu*.22+vec3(p.y*.35,0.,0.);
 float e=cv(w*.95).g*.36+cv(w*2.3+.2).g*.30+cv(w*5.9+.6).g*mix(.10,.24,lod)+cv(w*14.3+.1).g*.18*lod;e=mix(e,1.-e,smoothstep(.02,.40,h)*.8);
 s-=e*uTune.y*exp(-max(s,0.)*3.5);return smoothstep(0.,.085,s)*mix(.45,1.,smoothstep(0.,.45,s));}
float tau(vec3 p,vec3 l,float st,float gr,int n){float o=0.;for(int i=0;i<n;i++){p+=l*st*.5;o+=dens(p,i<5?.8:.0)*st;p+=l*st*.5;st*=gr;}return o*uLay.w;}
float scat(float t,float co){float s=0.,a=1.,b=1.,g=.78;for(int i=0;i<6;i++){s+=a*exp(-t*b)*(hg(co,g)*.72+hg(co,-g*.35)*.28);a*=.50;b*=.40;g*=.58;}return s*.5;}
// ---- high rippled cloud, flat enough to be lit by its own slope
float ripple(vec2 q){float area=fbm(q*.048+uSeed.zx+9.);float c=smoothstep(uMid.x,uMid.x+.22,area+(gn(q*.21+3.)-.5)*.20);if(c<.01)return 0.;vec2 w=vec2(gn(q*.33+1.),gn(q*.33+8.))*1.1;mat2 m=mat2(.86,-.5,.5,.86);vec2 r=m*(q+w);
 float b=cv(vec3(r*vec2(.105,.17),.4)).r*.62+cv(vec3(r*vec2(.36,.52),.1)).g*.26+cv(vec3(r*1.35,.8)).g*.12;return rm(b,1.-.72*c,1.05-.25*c)*c;}
float comb(vec2 q){vec2 w=vec2(fbm(q*.055+2.),fbm(q*.055+8.))*7.;vec2 r=mat2(.77,-.64,.64,.77)*q+w;float a=smoothstep(.46,.72,fbm(q*.035+uSeed.yz+1.5));float s=fbm(vec2(r.x*.060,r.y*.34))*.55+fbm(vec2(r.x*.20,r.y*1.3)+4.)*.30+fbm(vec2(r.x*.7,r.y*4.6)+9.)*.15;return smoothstep(.44,.80,s)*a;}
float reach(float y,float H){float R=6371.,b=R*y;return -b+sqrt(b*b+2.*R*H+H*H);}
float ridge(float a,float f,float s){vec2 q=vec2(cos(a),sin(a))*f*1.3+s;float r=fbm(q)*.62+(1.-abs(fbm(q*3.1+5.)*2.-1.))*.22+fbm(q*9.)*.10+fbm(q*30.)*.03;return r;}
// ---- the Milky Way: a dusty band with a warm heart, dark lanes and countless faint stars
vec3 galaxy(vec3 d){vec3 n=normalize(vec3(.80,-.36,-.42)),u=normalize(vec3(-.16,.40,-.90));u=normalize(u-n*dot(u,n));vec3 v=cross(n,u);float b=dot(d,n),l=atan(dot(d,v),dot(d,u));
 vec2 q=vec2(l*2.4,b*4.4),w=vec2(fbm(q*1.1+3.),fbm(q*1.1+13.))-.5;b+=w.x*.055;float heart=exp(-sq(l/.34)),wd=.072+.050*heart,band=exp(-sq(b/wd)),wide=exp(-sq(b/(wd*2.3)));
 vec2 k=vec2(l*3.1,b*13.)+w*2.2;float lane=smoothstep(.44,.62,fbm(k+vec2(7.,2.))*.68+fbm(k*2.7+4.)*.32)*exp(-sq((b-.006)/(wd*.62)));float cl=smoothstep(.25,.75,fbm(vec2(l*7.,b*16.)+w*3.)*.6+fbm(vec2(l*19.,b*36.))*.4);
 vec3 c=vec3(.016,.021,.036)*wide*.55+vec3(.034,.034,.042)*band*(.35+.9*cl)+vec3(.150,.090,.034)*heart*exp(-sq(b/(wd*.85)))*(.30+.95*cl);c*=1.-.90*lane;c+=vec3(.040,.016,.012)*lane*heart*(1.-lane)*1.4;
 float s=0.;for(int i=0;i<3;i++){float f=i==0?230.:i==1?360.:520.;vec3 g=d*f,o=floor(g);float r=hash(o.xy+o.z*37.+float(i)*9.),z=hash(o.yz+o.x*17.+3.);s+=step(1.-.012-.13*band*(1.-.85*lane)-.03*wide,r)*pow(z,3.)*exp(-dot(fract(g)-.5,fract(g)-.5)*9.);}
 return c+vec3(.84,.90,1.)*s*(.045+.12*band);}
vec4 skyAt(vec3 d,float jit){float y=max(d.y,0.),md=acos(clamp(dot(d,uL),-1.,1.)),az=atan(d.x,-d.z),co=dot(d,uL);vec3 c=openSky(d,md),air=c;float T=1.;
 if(uKind==2)c+=galaxy(d)*smoothstep(.02,.26,d.y)*(1.-.55*exp(-md*3.2));
 float hz=smoothstep(.004,.07,d.y),clear=uKind==1?smoothstep(.030,.075,md+(fbm(d.xy*60.)-.5)*.02):1.; // nothing crosses the face of the evening sun
 if(d.y>.004){ // ice, 9 km up
  vec2 q=d.xz*reach(d.y,9.);float t=length(q),k=comb(q)*uMid.w*hz*exp(-t*.010);vec3 lit=uKind==0?vec3(.98,1.,1.03)*(1.+1.2*exp(-md*2.)):uKind==1?mix(vec3(.86,.50,.46),vec3(1.9,1.06,.60),exp(-md*1.6)):vec3(.050,.064,.090)*(1.+5.*exp(-md*4.));c=mix(c,lit,k);T*=1.-k*.6;}
 if(d.y>.006&&uMid.y>0.){ // ripples, 4.6 km up
  vec2 q=d.xz*reach(d.y,4.6),s=normalize(uL.xz);float t=length(q),a=ripple(q);if(a>.003){float a1=ripple(q+s*.22),a2=ripple(q+s*.60);float shade=exp(-(a1*1.3+a2*1.0)*2.2),op=(1.-exp(-a*uMid.z))*hz*clear;
   vec3 lit,sh;if(uKind==0){lit=vec3(1.18,1.13,1.06);sh=vec3(.56,.62,.71);}else if(uKind==1){float g=exp(-md*1.7);lit=mix(vec3(1.05,.56,.47),vec3(2.7,1.45,.72),g);sh=mix(vec3(.42,.30,.36),vec3(.85,.48,.38),g);}else{float g=exp(-md*4.);lit=vec3(.050,.066,.095)*(1.+7.*g);sh=vec3(.016,.023,.040)*(1.+3.*g);}
   vec3 k=mix(sh,lit,clamp(shade*1.05,0.,1.));float f=exp(-t*.016);k=mix(air,k,f);c=mix(c,k,op*uMid.y);T*=1.-op*uMid.y*.92;}}
 if(d.y>.006){ // low broken cloud
  float t0=reach(d.y,uLay.x),t1=min(reach(d.y,uLay.x+uLay.y),t0+26.);if(t0<70.){int N=uSteps;float dt=max((t1-t0)/float(N),.006),t=t0+dt*jit,tr=1.,dep=0.,dw=0.;vec3 L=vec3(0.);vec3 lo,hi;
   if(uKind==0){hi=vec3(.27,.34,.47);lo=vec3(.120,.140,.175);}else if(uKind==1){hi=vec3(.215,.175,.265);lo=vec3(.120,.080,.095);}else{hi=vec3(.012,.019,.035);lo=vec3(.0065,.0095,.0165);}
   float away=1.-exp(-md*md*1.5);vec3 sunc=uLC;if(uKind==1)sunc=mix(uLC,uLC*vec3(.66,.60,1.05),away);
   for(int i=0;i<N;i++){vec3 p=d*t;p.y+=t*t/12742.;float lod=clamp(1.3-t*.045,0.,1.),dn=dens(p,lod);if(dn>.003){float ts=tau(p,uL,.030,1.45,13),tu=tau(p,vec3(0.,1.,0.),.05,1.7,4),h=clamp((p.y-uLay.x)/uLay.y,0.,1.);
     vec3 amb=hi*(exp(-tu*.55)*.65+exp(-tu*.10)*.35)*mix(.35,1.,h)+lo*exp(-h*2.2);if(uKind==1)amb+=vec3(.55,.24,.12)*exp(-md*2.6)*.30*exp(-tu*.05);
     vec3 s=sunc*scat(ts,co)+amb;float a=1.-exp(-dn*uLay.w*dt);L+=tr*a*s;dep+=tr*a*t;dw+=tr*a;tr*=1.-a;if(tr<.008)break;}t+=dt;}
   if(dw>0.){dep/=dw;float f=exp(-max(dep-2.,0.)*uTune.z);L=mix(air*(1.-tr),L,f);float e=smoothstep(.006,.045,d.y)*clear;c=mix(c,c*tr+L,e);T*=mix(1.,tr,e);}}}
 // the air itself: a pale layer along the horizon that swallows the feet of everything
 float ha=exp(-y*uTune.w);c=mix(c,air,ha*.75);
 // far ranges, each one paler than the one before it
 float sd=min(smoothstep(.22,-.30,az)*smoothstep(-3.14,-2.6,az)+smoothstep(2.0,2.6,az),1.);vec3 near_=uKind==0?vec3(.20,.29,.36):uKind==1?vec3(.36,.20,.20):vec3(.0085,.0145,.026);
 for(int i=0;i<4;i++){float f=float(i),H=(mix(.125,.050,f/3.)*(.25+1.35*ridge(az,1.7+f*.9,4.+f*7.3))-.020-f*.002)*sd;float m=smoothstep(H+.0009,H-.0009,d.y)*step(.002,H);if(m>0.){float far=mix(.86,.34,f/3.);vec3 k=mix(near_,air,far+.10*exp(-y*38.));c=mix(c,k,m);T*=1.-m;}}
 return vec4(max(c,0.),T);}
vec3 dirOf(vec2 uv){float az=(uv.x*2.-1.)*3.14159265,el=-.05+1.62*pow(uv.y,1.6);return vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));}
vec3 lens(vec2 uv){vec2 q=(uv*2.-1.)*vec2(uPx.y/uPx.x,1.)*tan(radians(uView.z*.5));float a=radians(uView.x),e=radians(uView.y);vec3 f=vec3(sin(a)*cos(e),sin(e),-cos(a)*cos(e)),r=vec3(cos(a),0.,sin(a)),u=cross(r,f);return normalize(f+r*q.x+u*q.y);}
void main(){vec4 s=vec4(0.);for(int i=0;i<uAA;i++){vec2 o=(vec2(fract(float(i)*.7549+.25),fract(float(i)*.5698+.25))-.5)*uPx;vec2 uv=vUv+o;s+=skyAt(uView.z>0.?lens(uv):dirOf(clamp(uv,0.,1.)),fract(hash(gl_FragCoord.xy)+float(i)*.618));}s/=float(uAA);gl_FragColor=s;
 if(uView.z>0.){vec3 d=lens(vUv);float md=acos(clamp(dot(d,uL),-1.,1.));if(uKind==1)gl_FragColor.rgb+=vec3(34.,19.,8.5)*smoothstep(.0146,.0124,md)*s.a;if(uKind==2)gl_FragColor.rgb+=vec3(.95,.92,.85)*smoothstep(.0365,.0355,md)*s.a;gl_FragColor.rgb*=uView.w;
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 float lu=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));gl_FragColor.rgb=mix(vec3(lu),gl_FragColor.rgb,uSat);
 }}`;
// what each time of day looks like. lay: base km, depth km, share of sky, thickness per km. mid: ripple threshold, strength, thickness, ice strength. tune: opening round the sun, torn edges, haze per km, horizon haze
export const LOOK = {
  day: {light: [6.0, 5.6, 4.9], seed: [3.1, 7.7, 1.3], lay: [1.35, .90, .475, 34], size: [1.35, 1.2, .42], mid: [.56, .5, 2.4, .7], tune: [.0, .54, .022, 17]},
  evening: {light: [6.2, 2.7, .90], seed: [11.3, 4.1, 5.2], lay: [1.45, .62, .555, 40], size: [1.6, 1.35, .22], mid: [.42, .85, 2.6, .5], tune: [.18, .54, .024, 15]},
  night: {light: [.074, .098, .142], seed: [7.9, 21.7, 6.6], lay: [1.5, .50, .585, 17], size: [1.45, 1.1, .40], mid: [.43, .95, 1.6, .5], tune: [.12, .58, .026, 20]}};
