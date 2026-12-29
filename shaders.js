import {Vector2, Vector3} from 'three';
import {ROAD_GLSL} from './road.js';
import {SHADOW} from './shade.js';
// GLSL used by the road, sea, sky, city and rain.
export const NOISE = `
float sq(float x){return x*x;} // pow() of a negative number is undefined in GLSL
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
// Gradient noise has no visible grid, so fine surface detail uses it
vec2 gdir(vec2 i){float a=hash(i)*6.2832;return vec2(cos(a),sin(a));}
float gn(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
 return .5+.72*mix(mix(dot(gdir(i),f),dot(gdir(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(gdir(i+vec2(0,1)),f-vec2(0,1)),dot(gdir(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=mat2(1.62,1.22,-1.22,1.62)*p+17.;a*=.5;}return s;}
`;
// The mirror camera renders flipped left to right, hence 1.-x.
const MIRROR = `
vec3 mirror(sampler2D t,vec2 uv,float spread,float j){
 vec3 c=vec3(0);float w=0.;
 for(int i=0;i<9;i++){float k=(float(i)+j-4.5)/4.5;float g=exp(-k*k*2.5);
  c+=min(texture2D(t,clamp(vec2(1.-uv.x,uv.y+k*spread),.002,.998)).rgb,vec3(34.))*g;w+=g;}
 return c/w;}
`;
// Streaks on rough wet stone, near-perfect pictures on standing water. Blur grows with how far the reflected thing is from the road, so tyres and kerbs stay crisp where they touch
const GLOSS = `
vec3 gloss(sampler2D t,vec2 uv,float spread,float j,float lod){vec3 c=vec3(0.);float w=0.;for(int i=0;i<11;i++){float k=(float(i)+j-5.5)/5.5,g=exp(-k*k*2.2);c+=min(textureLod(t,clamp(vec2(1.-uv.x,uv.y+k*spread),.002,.998),lod).rgb,vec3(40.))*g;w+=g;}return c/w;}
`;
export const stoneFrag = NOISE + `varying vec2 vUv;const float N=112.;
vec4 cell(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y),c=mod(i+o,N);vec2 q=o+.5+(vec2(hash(c),hash(c+57.))-.5)*.86-f;float m=length(q*vec2(1.,.92+.3*hash(c+11.)))+(hash(c+91.)-.5)*.22;if(m<a){b=a;a=m;id=hash(c+23.);}else b=min(b,m);}return vec4(a,b,id,0.);}
float up(vec2 p,out float id){vec4 c=cell(p);id=c.z;float bed=step(.10,fract(id*7.31));return bed*smoothstep(.02,.34,c.y-c.x)*(.55+.45*fract(id*3.7))*(1.-.35*c.x);}
void main(){vec2 p=vUv*N;float id,z,e=.12;float h=up(p,id),hx=up(p+vec2(e,0.),z),hy=up(p+vec2(0.,e),z);vec2 g=vec2(h-hx,h-hy)/e;gl_FragColor=vec4(clamp(g*.22+.5,0.,1.),h,id);}`;
export const roadVert = `
varying vec2 vP;varying vec4 vC;varying vec3 vW;
void main(){vP=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);vC=gl_Position;}`;
// The road samples its gradient noise from a texture painted with the very same formula: same look, a fraction of the work
const GN = NOISE.slice(NOISE.indexOf('// Gradient noise'), NOISE.indexOf('float fbm'));
export const noiseFrag = NOISE.replace('float a=hash(i)*6.2832', 'float a=hash(mod(i,256.))*6.2832') + 'varying vec2 vUv;void main(){gl_FragColor=vec4(gn(vUv*256.),0.,0.,1.);}';
export const roadFrag = NOISE.replace(GN, 'uniform sampler2D tN;float gn(vec2 p){return texture2D(tN,p/256.).r;}\n') + GLOSS + ROAD_GLSL + SHADOW + `
uniform sampler2D tA;uniform sampler2D tM;uniform vec3 uCar,uDir,uFog,uCam,uVel;uniform float uT,uBrake,uFlow,uSmear,uRain,uSnow,uWet,uCover,uFlash;
varying vec2 vP;varying vec4 vC;varying vec3 vW;
// Driven snow: bare wet ruts, slush pushed out beside them, packed snow between, fresh snow on the shoulders. x height, y bare, z slush, w fresh
vec4 snowAt(vec2 p){float x=p.x+(gn(vec2(p.y*.013,3.))-.5)*.5,L=clamp(floor((x+7.2)/3.6),0.,3.),q=x+5.4-3.6*L,d=abs(abs(q)-.80);
 float e=.27+(gn(vec2(p.y*.16,q*1.3+L*7.))-.5)*.34+(gn(vec2(p.y*.75,q*3.1+L*3.))-.5)*.16+(gn(p*vec2(9.,3.2)+L)-.5)*.12+(gn(p*vec2(23.,9.))-.5)*.07;
 e+=(gn(vec2(p.y*1.35,q*1.1+L*11.))-.5)*.26;float open=smoothstep(.50,.74,gn(vec2(p.y*.031+L*13.,L*5.+.5))*.55+gn(vec2(p.y*.13,L*9.+2.5+sign(q)*.7))*.45);
 float bare=smoothstep(e+.07,e-.16,d)*open,sl=smoothstep(e+.42,e-.02,d)*(1.-bare),fresh=max(smoothstep(6.7,7.9,abs(p.x)+(gn(p*vec2(.4,.12))-.5)*1.1),smoothstep(1.35,1.75,abs(q))*.55);
 float lump=gn(p*vec2(5.,2.6)),fine=gn(p*vec2(19.,12.)),big=gn(p*vec2(.8,.22));
 float h=.050+.010*lump+.006*fine;h=mix(h,.075+.05*big+.006*lump,fresh);h=mix(h,.026+.036*lump*lump+.010*fine,sl*.6);sl*=.55;float cr=p.x-(gn(vec2(p.y*.0065,21.))-.5)*17.,cd=abs(abs(cr)-.78),cb=smoothstep(.24,.05,cd+(gn(p*vec2(3.,1.1))-.5)*.30)*smoothstep(.40,.62,gn(vec2(p.y*.021,33.)))*(1.-bare);h=mix(h,.010+.022*lump,cb*.85);sl=max(sl,cb*.75);
 float thin=smoothstep(.60,.80,gn(p*vec2(.55,.11)+41.)*.7+gn(p*vec2(2.3,.8)+5.)*.3)*(1.-fresh);h=mix(h,.004+.012*lump,thin*.9);sl=max(sl,thin*.7);return vec4(mix(h,0.,bare),bare,sl,fresh);}
uniform sampler2D tK;uniform float uKT;
// What the tyres left. x: height change in m, y: place across the tyre, z: how fresh, w: how tightly pressed. New snow fills shallow marks first
float gFar=0.;vec2 gDx,gDy;vec4 trackAt(vec2 p){vec2 w=vec2(gn(p*vec2(9.,5.))-.5,0.)*.045+vec2(gn(p*vec2(27.,11.))-.5,0.)*.014;vec4 k=textureGrad(tK,vec2((p.x+w.x+9.6)/19.2,p.y/480.),gDx,gDy);float g=k.r*.1,age=max(mod(uKT-k.b+242.,240.)-2.,0.);
 float pack=smoothstep(mix(.0012,.0006,gFar),mix(.009,.0055,gFar),-g);if(g<0.)g=min(0.,g+age*.00032*(.45+1.1*gn(p*vec2(2.6,.9)+8.)));else g*=exp(-age*.030)*(.55+1.1*smoothstep(.30,.72,gn(p*vec2(13.,5.5)+3.)*.80+gn(p*vec2(29.,19.))*.20));return vec4(g,k.g,exp(-max(age-4.,0.)*.055),pack*smoothstep(0.,mix(.006,.0016,gFar),-g));}
// Winter tread: ribs cut by slanted grooves, 1 where a block pressed the snow down, 0 where snow stood up between blocks
float treadAt(vec2 p,vec4 k){float u=abs(k.y);if(u>1.)return .5;float rib=smoothstep(.05,.14,abs(u-.34))*smoothstep(1.02,.90,u),cut=abs(fract(p.y/.115+k.y*.42+step(.34,u)*.5)-.5)*2.;return rib*smoothstep(.20,.46,cut);}
// The surface you see: snow plus what was pressed into it. Depth is drawn deeper than life so it can be read from a moving car
float reliefAt(vec2 p,vec4 k,float keep,float tr){return k.x*1.9*keep+(.45-treadAt(p,k))*.016*tr;}
float lampsN(vec2 p,vec3 N){float s=0.,k=floor(p.y/30.+.5);for(int i=-2;i<=2;i++){float n=k+float(i);float side=mod(n,2.)<.5?-1.:1.;vec3 d=vec3(side*6.6-p.x,8.4,n*30.-p.y);float r=length(d);s+=590./(r*r*r)*max(dot(N,d)/8.4,0.);}return s;}
// One layer of rings from landing drops: slope in xy, splash in z
vec3 rings(vec2 p,float sc,float rate,float seed){vec2 g=p*sc,c=floor(g);float beat=uT*rate+hash(c+seed);c+=floor(beat)*17.;float t=fract(beat),h=hash(c+seed);vec2 d=fract(g)-.5-(vec2(hash(c+7.),hash(c+11.))-.5)*.45;float r=length(d),R=t*.48;
 float w=sin((r-R)*58.)*smoothstep(.10,0.,abs(r-R))*(1.-t)*(1.-t)*step(h,.75);return vec3(d/max(r,.01)*w,step(h,.75)*smoothstep(.09,.0,r)*smoothstep(.14,0.,t));}
float lamps(vec2 p){float s=0.,k=floor(p.y/30.+.5);
 for(int i=-2;i<=2;i++){float n=k+float(i);float side=mod(n,2.)<.5?-1.:1.;
  vec3 d=vec3(p.x-side*6.6,8.4,p.y-n*30.);float r=length(d);s+=590./(r*r*r);}return s;}
// Two sheets of the same stone at different angles, traded in patches so nothing repeats
vec4 stoneAt(vec2 p){vec4 a=texture2D(tA,p/1.18),b=texture2D(tA,mat2(.79,.61,-.61,.79)*p/1.41+.37);b.xy=mat2(.79,-.61,.61,.79)*(b.xy-.5)+.5;return mix(a,b,smoothstep(.42,.58,gn(p*.83+5.)));}
// Street lamps glinting off rough stone: exact highlight per lamp, which stretches into a streak by itself at low angles
float glint(vec2 p,vec3 V,vec3 N,float a){float s=0.,k=floor(p.y/30.),nv=max(dot(N,V),.03),a2=a*a;for(int i=0;i<6;i++){float n=k+float(i),side=mod(n,2.)<.5?-1.:1.;vec3 d=vec3(side*6.6-p.x,8.4,n*30.-p.y);float q=length(d);vec3 l=d/q,h=normalize(l+V);float nl=max(dot(N,l),0.),nh=max(dot(N,h),0.),e=nh*nh*(a2-1.)+1.,w=1.-max(dot(l,h),0.),F=.03+.97*w*w*w*w*w;s+=min(a2/(3.1416*e*e),60.)*F*.5/mix(2.*nl*nv,nl+nv,a)*nl*590.*8.4/(q*q*q);}return s;}
float line(float x,float c,float w){float a=fwidth(x)+.001;return smoothstep(w+a,w-a*.3,abs(x-c));}
void main(){
 vec2 vQ=vP;vec4 rdP=roadP(vP.y);
 vec3 V=uCam-vW;float dist=length(V);V/=dist;
 float near=exp(-dist*.02);
 vec2 g=mat2(.8,.6,-.6,.8)*vQ;vec2 g2=mat2(.28,.96,-.96,.28)*vQ;float px=max(length(dFdx(vQ)),length(dFdy(vQ)));vec2 wob=vec2(gn(vQ*3.1),gn(vQ*3.1+17.))*.12;g+=wob;g2+=wob.yx; // bend the noise grid out of sight
 #define FINE(k) (1.-smoothstep(.18,.5,px*k)) // drop texture finer than a pixel, it only makes patterns
 float grain=.5+(gn(g*19.)-.5)*.6*FINE(19.)+(gn(g2*43.)-.5)*.4*FINE(43.);
 // at speed the grain smears into fine streaks along the road (a crossfade between two fixed patterns, so nothing slides)
 vec2 st=vec2(vQ.x+gn(vQ*vec2(.5,.06))*.05,vQ.y*.05);float px2=length(vec2(dFdx(vQ.x),dFdy(vQ.x)));float run=.5+(gn(st*vec2(23.,9.))-.5)*.42*(1.-smoothstep(.2,.55,px2*23.))+(gn(st*vec2(61.,17.)+7.)-.5)*.5*(1.-smoothstep(.2,.55,px2*61.));grain=mix(grain,run,uFlow*.85);
 float pud=smoothstep(.40,.70,fbm(vQ*vec2(.32,.075)));
 float track=0.;for(int i=0;i<4;i++){float c=-5.4+3.6*float(i);track+=exp(-sq((abs(vQ.x-c)-.85)*3.2));}
 float film=gn(vQ*vec2(1.5,.8)+13.)*.55+gn(vQ*vec2(4.6,2.3))*.45;float road_=vP.y,gs=road_,roof=smoothstep(838.,850.,gs)*(1.-smoothstep(1308.,1322.,gs)),carry=exp(-max(gs-846.,0.)/85.),rain=uRain*(1.-roof),cov=uCover*(1.-roof*.97);
 pud=clamp(mix(pud,smoothstep(.27,.58,fbm(vQ*vec2(.32,.075))),rain)+track*mix(.22,.52,rain),0.,1.);
 // inside: dry asphalt, wet wheel tracks carried in from the weather that fade out, and water in the gutters
 float gut=smoothstep(8.35,8.75,abs(vQ.x));float inw=clamp(track*carry*uWet*1.1*smoothstep(.2,.55,film+carry*.4),0.,1.);pud=mix(pud,max(max(inw,.10*uWet),gut*(.35+.5*uWet)),roof);
 vec4 sn=vec4(0.,1.,0.,0.);float mask=0.;vec3 N=vec3(0.,1.,0.);
 gDx=dFdx(vQ)/vec2(19.2,480.);gDy=dFdy(vQ)/vec2(19.2,480.); // sharpness is chosen before the depth trace, or edges sparkle
 vec4 tk=vec4(0.);float ao=1.,treadK=0.,keep=1.,rel=0.;
 if(cov>.01){gFar=smoothstep(18.,70.,dist);float ra=rdP.z,rc=cos(ra),rs=sin(ra);vec2 slope=vec2(V.x*rc+V.z*rs,V.x*rs-V.z*rc)/max(V.y,.10);vec2 q=vQ;
  bool any=textureLod(tK,vec2((vQ.x+9.6)/19.2,vQ.y/480.),4.).b>.002; // most of the road has no track near: skip the work there
  if(any&&dist<34.){vec2 wv=vec2((gn(vQ*vec2(9.,5.))-.5)*.045,0.);float st_=.038,e0=-.02;for(int i=0;i<10;i++){vec2 p_=vQ+slope*st_;float e1=textureGrad(tK,vec2((p_.x+wv.x+9.6)/19.2,p_.y/480.),gDx,gDy).r*.19-st_;if(e1>=0.){st_+=.011*clamp(e1/(e1-e0),0.,1.);break;}e0=e1;st_-=.011;}q=vQ+slope*st_;q=mix(q,vQ,smoothstep(20.,34.,dist));} // look into the groove, not just at it
  vQ=q;sn=snowAt(vQ);float g0=sn.x;if(any){tk=trackAt(vQ);keep=1.-.7*smoothstep(0.,.03,sn.y);tk.w*=keep;treadK=tk.z*tk.w*(1.-uFlow*.95)*(1.-smoothstep(.022,.050,px));rel=reliefAt(vQ,tk,keep,treadK);sn.x=max(sn.x+tk.x*keep*.8,0.);g0+=rel;
  float k_=floor(vQ.y/30.+.5),lx=(mod(k_,2.)<.5?-6.6:6.6)-vQ.x,ld=max(abs(lx),1.),sd=sign(lx);float hL=trackAt(vQ+vec2(.07,0.)).x*1.9*keep,hR=trackAt(vQ-vec2(.07,0.)).x*1.9*keep; // walls of the groove hide the sky, and the ridge throws a shadow away from the street lamp
  ao=1.-clamp((max(hL-rel,0.)+max(hR-rel,0.))*9.5,0.,.66)*exp(-dist*.008);float hs=trackAt(vQ+vec2(sd*.035,0.)).x*1.9*keep;ao*=1.-.55*smoothstep(-.004,.014,hs-rel-.035*8.4/ld*.8)*exp(-dist*.012)*(1.-smoothstep(8.,14.5,abs(vQ.y-k_*30.)));}
  float thr=.13*(1.-cov);mask=smoothstep(thr,thr+mix(.030,.012,sn.w),sn.x+(gn(vQ*vec2(7.,3.))-.5)*.02*(1.-cov))*smoothstep(0.,.12,cov);
  float ep=max(.025,px*.8);vec4 sx=snowAt(vQ+vec2(ep,0.)),sy=snowAt(vQ+vec2(0.,ep));if(any){vec2 pa=vQ+vec2(ep,0.),pb=vQ+vec2(0.,ep);sx.x+=reliefAt(pa,trackAt(pa),keep,treadK);sy.x+=reliefAt(pb,trackAt(pb),keep,treadK);}vec2 gr=vec2(sx.x-g0,sy.x-g0)/ep;gr=clamp(gr,-1.2,1.2)*mask*exp(-dist*.016)*mix(1.,.55,uFlow);N=normalize(vec3(-gr.x,1.,-gr.y));pud=mix(pud,max(pud,.82),cov*sn.y);}
 pud=clamp(pud+(film-.5)*mix(.25,.95,rain)*(1.-abs(pud*2.-1.)*.4),0.,1.);
 float fine=.5+(gn(g2*88.)-.5)*FINE(88.),nearF=exp(-dist*.09);grain=mix(.5,grain*.7+mix(fine,run,uFlow)*.45,.25+.75*nearF);
 vec4 ag=stoneAt(vQ);ag.xy=(ag.xy-.5)*2.*(1.-uFlow*.75);float sh_=mix(ag.z,.42,uFlow*.6);
 // three states of the same road: bare stone, wet stone, and water standing over it. Stones poke through where the water is thin
 float wetA=clamp(max(rain,max(uWet*.30,pud*.85))*(1.-roof)+roof*max(pud*.9,.42),0.,1.),lo=mix(mix(mix(mix(1.02,.76,smoothstep(.08,.65,uWet)),.31,rain),.60,cov),.50,roof);
 float pool=smoothstep(lo-.09,lo+.13,pud+(.42-sh_)*.42+((gn(vQ*vec2(5.,2.4)+3.)-.5)*.34+(gn(vQ*vec2(14.,8.))-.5)*.16)*(.35+.65*nearF))*mix(.75,1.,max(rain,cov));
 vec3 alb=mix(vec3(.0150,.0152,.0160),mix(vec3(.038,.039,.042),vec3(.082,.081,.079),ag.w*ag.w),smoothstep(.18,.55,sh_))*mix(1.,.70+.60*grain,1.-.5*roof)*(.78+.45*fbm(vQ*vec2(.5,.11)+40.))*(1.-.22*track*(1.-rain));
 alb*=mix(1.,.38,wetA)*mix(1.,.55,pool)*(1.-.42*roof);
 float patchy=step(.90,hash(floor(vec2((vQ.x+7.2)/3.6,vQ.y/16.))))*step(abs(vQ.x),7.2);alb*=1.-.17*patchy; // repaired sections
 float ck=abs(fbm(vQ*vec2(1.9,1.1)+70.)-.47);float crack=(1.-smoothstep(.0,.0035+.01*(1.-nearF),ck))*smoothstep(.62,.72,noise(vQ*vec2(.35,.09)+3.));alb*=1.-.4*crack*nearF;
 alb*=1.-.35*(1.-smoothstep(.01,.035,abs(abs(vQ.x)-3.78)))*nearF; // tar seams
 float m=line(vQ.x,-7.45,.075)+line(vQ.x,7.45,.075);
 float ph=mod(vQ.y,12.),sm=.15+uSmear;float da=smoothstep(-sm*.5,sm*.5+.08,ph>10.?ph-12.:ph)*smoothstep(4.+sm*.5,3.92-sm*.5,ph);
 float lanes=line(vQ.x,-3.6,.065)+line(vQ.x,0.,.065)+line(vQ.x,3.6,.065);
 m=clamp(m+lanes*da,0.,1.)*clamp(.35+.9*grain-.55*smoothstep(.52,.75,fbm(vQ*vec2(3.,1.3)+20.)),.12,1.);
 alb=mix(alb,vec3(.40,.40,.37),m);
 // red and white kerbs through the real corners
 float kerb=smoothstep(.0030,.0042,abs(rdP.w))*smoothstep(7.86,7.90,abs(vQ.x))*(1.-smoothstep(8.90,8.96,abs(vQ.x)));{float q_=fract(vQ.y/3.),e_=fwidth(vQ.y/3.)+.004;float red=smoothstep(.5-e_,.5+e_,q_)*(1.-smoothstep(1.-e_,1.,q_));alb=mix(alb,mix(vec3(.50,.49,.46),vec3(.36,.020,.016),red)*(.62+.6*grain),kerb*.94);}
 alb*=1.-.30*rain;alb*=mix(uAsph,1.,max(roof,wetA*.8));vec3 amb=uSkyA*(1.+.6*uSnow)+vec3(.55,.68,1.)*uFlash*1.5;float jit=hash(gl_FragCoord.xy+fract(uT)*7.),raR=rdP.z;vec3 sR=vec3(uSunD.x*cos(raR)+uSunD.z*sin(raR),uSunD.y,uSunD.x*sin(raR)-uSunD.z*cos(raR));float sh=roof<.99?shadeAt(vW,jit)*(1.-roof)*cloudShade(vW.xz):0.;amb*=mix(1.,.80+.20*sh,uDayK);
 float tl=(4.2/(length(vec2(vQ.x-4.2,7.25))+.9)+4.2/(length(vec2(vQ.x+4.2,7.25))+.9))*.92*(1.+.75*(exp(-max(gs-840.,0.)/38.)+exp(-max(1320.-gs,0.)/38.)));vec3 Na=normalize(vec3(-ag.x*1.1,1.,-ag.y*1.1)*vec3(-1.,1.,-1.));vec3 lit=mix(vec3(1.,.70,.44)*mix(lamps(vQ),lampsN(vQ,Na),.8)*1.75*uLamp,vec3(1.,.95,.86)*tl,roof);amb=mix(amb,vec3(.0185,.0190,.0190),roof);vec3 L=lit+amb;alb*=1.+roof*(.20+.75*smoothstep(.30,.70,gn(vQ*vec2(.30,.15)+77.)))*(1.-.35*track);alb*=1.-.45*roof*smoothstep(8.2,8.7,abs(vQ.x))*(1.-smoothstep(8.9,9.0,abs(vQ.x)));
 vec2 d=vW.xz-uCar.xz;float f=dot(d,uDir.xz),r=dot(d,vec2(-uDir.z,uDir.x));
 float b=(1.+max(f,0.)*.13);float beam=smoothstep(2.,9.,f)*exp(-f/42.)*(exp(-sq((r-.6)/b))+exp(-sq((r+.6)/b)));
 L+=uSunC*.3183*max(dot(Na,sR),0.)*sh;L+=vec3(.9,.97,1.)*beam*uBeam*3.4*(1.-.55*wetA)*clamp(1.-ag.y*1.3,.25,2.2);vec3 Ls=vec3(1.,.69,.45)*mix(lamps(vQ),lampsN(vQ,N),.85)*1.75*uLamp+amb*vec3(1.05,1.10,1.22)*mix(1.9,3.1,uDayK)*(.55+.45*N.y)+uSunC*.3183*max(dot(N,sR),0.)*sh*2.1+vec3(.9,.97,1.)*beam*uBeam*2.6*clamp(.75-N.z*2.6,.15,2.4);
 L+=vec3(1.,.07,.03)*(1.+uBrake*1.6)*.9*exp(-sq(r/1.1))*smoothstep(-1.6,-2.6,f)*exp(min(f+2.2,0.)*.7);Ls+=vec3(1.,.07,.03)*(1.+uBrake*1.6)*.38*exp(-sq(r/1.3))*smoothstep(-1.6,-2.6,f)*exp(min(f+2.2,0.)*.6);
 vec3 col=alb*L;
 float eye=smoothstep(.055,.03,abs(abs(vQ.x)-3.6))+smoothstep(.055,.03,abs(vQ.x));
 col+=vec3(1.,.95,.8)*eye*smoothstep(.07+uSmear*.6,.03+uSmear*.4,abs(ph-8.))*(.05*uLamp+beam*uBeam*5.)*(1.+uFlow*.8)*(1.-mask);
 vec2 n=vec2(gn(g*5.+3.)-.5,gn(g2*6.3+9.)-.5)*.6+vec2(gn(g2*23.)-.5,gn(g*29.+5.)-.5)*.6*FINE(26.);
 n=mix(n,vec2(run-.5,(gn(st*vec2(6.,5.)+3.)-.5)*.5)*1.1,uFlow*.7);
 n+=rain*(1.-uFlow*.5)*.55*vec2(gn(vec2(vQ.x*2.6-uT*1.7,vQ.y*.8+uT*.5))-.5,gn(vec2(vQ.x*1.1-uT*1.1,vQ.y*2.1-uT*.7)+9.)-.5); // wind pushing the film of water
 vec3 rg=vec3(0.);if(rain>.01){rg=(rings(g,2.3,1.5,3.)+rings(g2,3.9,2.1,23.)*.8+rings(g+5.,6.5,2.9,51.)*.6)*rain*(1.-uFlow*.88)*exp(-dist*.085);}
 // ---- reflections. The angle decides the strength; water is smooth, wet stone breaks the picture into streaks, dry stone only shines far ahead
 vec2 uv0=vC.xy/vC.w*.5+.5;float cosV=1.-clamp(V.y,0.,1.),reach=textureLod(tM,vec2(1.-uv0.x,uv0.y),2.).a;reach/=reach+dist;float unused_=0.;
 vec2 calmN=(n*.24+vec2(gn(vQ*vec2(1.7,.9)+uT*.25)-.5,gn(vQ*vec2(1.3,.7)-uT*.2+4.)-.5)*.34+rain*.34*vec2(gn(vQ*vec2(3.4,1.5)+uT*vec2(.9,.6))-.5,gn(vQ*vec2(2.6,2.1)-uT*vec2(.7,1.1)+8.)-.5))*(1.-uFlow*.35);
 {float wk=exp(-sq((abs(r)-.80)*4.2))*smoothstep(-1.2,-2.4,f)*exp(min(f+2.4,0.)*.12)*smoothstep(4.,25.,length(uVel));calmN+=wk*(1.1*vec2(gn(vec2(r*7.,f*2.2+uT*3.))-.5,gn(vec2(r*6.+9.,f*3.1-uT*4.))-.5));} // water churned by your own tyres
 vec3 Rw=vec3(0.),Rs=vec3(0.);if(pool>.004)Rw=gloss(tM,uv0+(calmN*vec2(.016,.040)+rg.xy*vec2(.016,.030))*(.30+near)*(.25+.75*reach),(.010+.034*uFlow)*reach+.0015,jit,.6*reach);
 if(pool<.996)Rs=gloss(tM,uv0+(n*vec2(.022,.045)+ag.xy*vec2(.016,.030)*nearF)*(.35+near)*(.3+.7*reach),mix(.16,.115,wetA)*(.25+.75*reach)*(1.+.3*uFlow),jit,1.+2.2*reach);
 float Fw=.05+.95*pow(cosV,2.7),Fs=mix(.30*pow(cosV,7.),.05+.70*pow(cosV,3.4),wetA)*(.72+.56*smoothstep(.2,.7,sh_));
 vec3 shine=mix(Rs*Fs,Rw*Fw,pool);col=mix(col,col*(1.-Fw*.85),pool);
 {float ra=rdP.z,rc=cos(ra),rs=sin(ra);vec3 Vr=vec3(V.x*rc+V.z*rs,max(V.y,.004),V.x*rs-V.z*rc);
  if(roof<.99&&pool<.99)shine+=vec3(1.,.66,.36)*glint(vQ,normalize(Vr),normalize(vec3(ag.x*.22*nearF+n.x*.05,1.,-ag.y*.22*nearF+n.y*.05)),mix(.28,.10,wetA))*mix(.26,.46,wetA)*uLamp*(1.-pool)*(1.-roof)*(.35+1.2*smoothstep(.15,.7,sh_));
  if(roof<.99&&pool>.01)shine+=vec3(1.,.70,.42)*glint(vQ,normalize(Vr),normalize(vec3(calmN.x*.10+rg.x*.03,1.,calmN.y*.10+rg.y*.03)),.050+.02*uFlow)*.16*uLamp*pool*(1.-roof)*max(rain,.45);} // on water: a thin wobbling streak
 {vec3 Vn=normalize(vec3(V.x*cos(raR)+V.z*sin(raR),max(V.y,.004),V.x*sin(raR)-V.z*cos(raR)));vec3 Nn=normalize(vec3(ag.x*.34*nearF+n.x*.10,1.,-ag.y*.34*nearF+n.y*.10)),Nw_=normalize(vec3(calmN.x*.09,1.,calmN.y*.09)),hv=normalize(sR+Vn);float nv=max(dot(Nn,Vn),.03),nl=max(dot(Nn,sR),0.),a_=mix(.46,.17,wetA),a2=a_*a_,nh=max(dot(Nn,hv),0.),e_=nh*nh*(a2-1.)+1.,f_=1.-max(dot(hv,sR),0.),F_=.03+.97*f_*f_*f_*f_*f_;
  shine+=uSunC*sh*min(a2/(3.1416*e_*e_),30.)*F_*.5/mix(2.*nl*nv,nl+nv,a_)*nl*(1.-pool)*(.4+.9*smoothstep(.15,.7,sh_));float n2=max(dot(Nw_,hv),0.),b2=.0018,g2=n2*n2*(b2-1.)+1.;shine+=uSunC*sh*min(b2/(3.1416*g2*g2),60.)*F_*.12*pool;} // the sun or moon itself on wet stone and water
 col+=shine*(1.-m*.35*(1.-pool))*mix(1.,.80,roof)*(1.-mask*mix(1.,.72,sn.z));vec3 R=Rs;float fr=pow(cosV,4.);
 col+=rg.z*(L*.12+.015);
 if(mask>.001){float tone=gn(vQ*vec2(2.2,.35)+31.);vec3 as=mix(vec3(.262,.266,.272)*(.72+.44*tone),vec3(.375,.385,.402),sn.w);as=mix(as,vec3(.150,.147,.143)*(.50+.95*gn(vQ*vec2(7.,2.2)+8.)),sn.z*.80);as*=mix(1.,.80+.40*run,uFlow*.55*(1.-sn.w*.4)*(1.-tk.w*.6))*(.90+.20*grain);
  as=mix(as,as*vec3(.60,.645,.715),tk.w*(.5+.5*tk.z)*mix(1.,1.25,gFar));as*=mix(1.,1.14-.30*treadAt(vQ,tk),treadK);as=mix(as,vec3(.40,.41,.425),smoothstep(.002,.012,tk.x)*tk.z*.8); // pressed snow is denser and greyer, the crumbs beside it are fresh and bright
  vec3 cs=as*Ls*ao;cs+=R*tk.w*(.03+.55*fr)*.5;vec2 gc=floor(vQ*70.);float gl=hash(gc),tw=hash(gc+floor(V.xz*9.)); // the odd crystal catches the headlights
  cs+=vec3(.95,.98,1.)*step(.9965,gl)*step(.6,tw)*beam*3.*smoothstep(26.,8.,dist)*(1.-sn.z)*(1.-uFlow*.7);col=mix(col,cs,mask);}
 if(uSnow>.01){vec2 p=vQ+vec2(V.x,-V.z)/max(V.y,.08)*.09;float wx=p.x-uT*6.2,ac=p.y+p.x*.42;float wp=(gn(vec2(wx*.21,ac*.20+3.))-.5)*2.6;float rib=gn(vec2(ac*.40+wp,wx*.085)),tex=gn(vec2(ac*1.9+wp*2.,wx*.42-uT*.5)),gate=smoothstep(.40,.62,gn(vec2(p.y*.035,uT*.13)));
  float sk=pow(smoothstep(.50,.80,rib),1.3)*(.35+.9*tex)*(.30+.70*gate)*uSnow*(1.-roof)*smoothstep(90.,30.,dist);vec3 ls=vec3(1.,.69,.45)*lamps(vQ)*1.75*uLamp+amb*2.2+uSunC*.12*sh+vec3(.9,.97,1.)*beam*uBeam*2.6;col=mix(col,ls*.34,clamp(sk*.62,0.,.8));}
 float fog=(1.-exp(-dist*dist*3.4e-6*uFogK))*(1.-roof);
 gl_FragColor=vec4(mix(col,uFog,fog),1.);
}`;
export const seaFrag = NOISE + MIRROR + `
uniform sampler2D tM;uniform vec3 uCam,uFog,uSunD,uSunC,uSkyA;uniform float uT,uRain,uSnow,uDayK;
varying vec4 vC;varying vec3 vW;varying vec2 vP;
void main(){vec3 V=uCam-vW;float d=length(V);
 vec2 q=vW.xz*.09;vec2 n=vec2(noise(q+uT*.35)-.5,noise(q*2.3-uT*.5+7.)-.5);n+=.5*(vec2(noise(vW.xz*.6+uT),noise(vW.xz*.7-uT))-.5);
 float a=1./(1.+d*.004);float chop=max(uRain,uSnow*.7);n*=1.+chop*.9;float cap=smoothstep(.74,.92,noise(vW.xz*vec2(.16,.34)+uT*vec2(.5,.1))*.6+noise(vW.xz*1.1-uT*.6)*.4)*chop*smoothstep(420.,60.,d);
 vec2 uv=vC.xy/vC.w*.5+.5;uv+=n*vec2(.03,.12)*(a+.22);
 vec3 R=mirror(tM,uv,.05,hash(gl_FragCoord.xy));
 float fr=.12+.75*pow(clamp(1.-V.y/d,0.,1.),3.);
 vec3 Vd=V/d,body=vec3(.0015,.004,.006)+uDayK*vec3(.012,.070,.082)*(uSunC*.10*max(uSunD.y,0.)+uSkyA*.55)*(.8+.5*n.x);
 // sun or moon on the waves: thousands of small mirrors, each flashing when it tips the right way
 float soft=clamp(d/900.,0.,1.);vec2 w1=vec2(noise(vW.xz*.55+uT*vec2(.9,.5)),noise(vW.xz*.55+31.-uT*vec2(.4,.8)))-.5,w2=vec2(noise(vW.xz*1.9+uT*vec2(-1.1,1.3)),noise(vW.xz*1.9+17.+uT*vec2(1.2,.7)))-.5,w3=vec2(noise(vW.xz*.12+uT*.2),noise(vW.xz*.12+9.-uT*.22))-.5;
 vec3 Ns=normalize(vec3((w1.x*.26+w2.x*.20*(1.-soft)+w3.x*.22),1.,(w1.y*.26+w2.y*.20*(1.-soft)+w3.y*.22))),h=normalize(uSunD+Vd);float nh=max(dot(Ns,h),0.),a2=mix(.0016,.010,soft),e=nh*nh*(a2-1.)+1.,hv=1.-max(dot(h,Vd),0.),F=.02+.98*hv*hv*hv*hv*hv;
 vec3 glit=uSunC*min(a2/(3.1416*e*e),70.)*F*.25/max(Vd.y+uSunD.y,.12)*(1.-.92*max(uRain,uSnow));
 gl_FragColor=vec4(body+R*fr*(.75+n.y*.9)+glit+(vec3(.045,.050,.055)+uSkyA*.5*uDayK)*cap,1.);}`;
// The storm sky is costly, so it is painted once into a texture covering the view ahead, then just looked up
export const bakeVert = `varying vec3 vD;varying vec2 vUv;void main(){vUv=uv;vD=vec3(0.);gl_Position=vec4(position.xy*2.,0.,1.);}`;
export const cityVert = `
varying vec3 vL,vN;varying float vI;
void main(){vec3 s=vec3(length(instanceMatrix[0]),length(instanceMatrix[1]),length(instanceMatrix[2]));vL=position*s;vN=normal;vI=instanceMatrix[3][0]*.37+instanceMatrix[3][2]*.11;
gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`;
export const cityFrag = NOISE + `
varying vec3 vL,vN;varying float vI;uniform vec3 uFog,uSunD,uSunC,uSkyA;uniform float uLamp,uDayK;
void main(){vec2 p=abs(vN.x)>.5?vL.zy:vL.xy;float k=floor(vI),style=hash(vec2(k,4.));vec2 g=vec2(style>.55?3.2:4.6,3.9);
 vec2 fw=fwidth(p/g);float far=smoothstep(.45,1.5,max(fw.x,fw.y));
 vec2 id=floor(p/g),f=fract(p/g);float h=hash(id+k*3.1),fl=hash(vec2(id.y,k)),block=hash(floor(id/vec2(3.,2.))+k);
 float occ=.10+.22*hash(vec2(k,9.))+.45*step(.93,fl);float on=step(1.-occ,h*.6+block*.4);
 on*=smoothstep(.08,.2,f.x)*smoothstep(.92,.8,f.x)*smoothstep(.2,.32,f.y)*smoothstep(.86,.74,f.y);
 on=mix(on,occ*.42,far)*step(abs(vN.y),.5);
 float tint=hash(id*1.7+k);vec3 w=style>.55?mix(vec3(.78,.9,1.),vec3(1.,.86,.66),step(.75,tint)):mix(vec3(1.,.66,.36),vec3(1.,.83,.62),tint);
 vec3 c=vec3(.0065,.010,.0145)*(1.+.8*smoothstep(-.2,1.,-vN.x))+w*on*(.16+1.4*pow(hash(id.yx+k*5.3),3.))*2.1;
 c+=vec3(.16,.085,.038)*exp(-max(vL.y,0.)/17.)*.8; // street light spilling up the lower floors
 vec2 gf=fract(p/g);float glass=step(.12,gf.x)*step(gf.x,.88)*step(.22,gf.y)*step(gf.y,.84)*step(abs(vN.y),.5);glass=mix(glass,.55,far);
 vec3 wall=mix(vec3(.42,.40,.37),vec3(.26,.30,.35),step(.5,style))*(.42+.40*hash(vec2(k,2.)));float nl=max(dot(normalize(vN),uSunD),0.);vec3 face=wall*(uSunC*.3183*nl+uSkyA*2.2),pane=mix(vec3(.05,.07,.09)*(uSkyA*3.+uSunC*.04),uSunC*.55,pow(max(dot(normalize(vN*vec3(1.,0.,1.)+vec3(0.,.05,0.)),normalize(uSunD+vec3(0.,0.,.6))),0.),18.)*.8)+uSkyA*.9*hash(id+k);
 vec3 day=mix(face,pane,glass*.75);c=mix(c*uLamp,day+c*uLamp*(1.-uDayK)*1.6,smoothstep(0.,.5,uDayK));
 c=mix(c,mix(vec3(.030,.034,.040),uFog,smoothstep(0.,.5,uDayK)),mix(.20,.10,uDayK)+.36*exp(-max(vL.y,0.)/60.));
 gl_FragColor=vec4(c,1.);}`;
// Light hanging in the wet air under each lamp
export const coneVert = `varying vec3 vN,vV;varying float vH;void main(){vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);vN=mat3(modelMatrix)*mat3(instanceMatrix)*normal;vV=cameraPosition-w.xyz;vH=uv.y;gl_Position=projectionMatrix*viewMatrix*w;}`;
export const coneFrag = `uniform float uRain,uSnow,uLamp;varying vec3 vN,vV;varying float vH;void main(){float d=length(vV);float e=abs(dot(normalize(vN),vV/d));float a=pow(clamp(e,0.,1.),2.2)*pow(clamp(vH,0.,1.),2.1)*.085*(1.-.8*max(uRain,uSnow))*smoothstep(3.,14.,d)*exp(-d*.006);gl_FragColor=vec4(vec3(1.,.62,.33)*a*uLamp,1.);}`;
const PASS = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const H = `float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}`;
// A slight rush at the edges at high speed, then contrast
export const speedPass = {
 uniforms:{tDiffuse:{value:null},uB:{value:0}},vertexShader:PASS,
 fragmentShader:`uniform sampler2D tDiffuse;uniform float uB;varying vec2 vUv;${H}
 void main(){vec2 d=vUv-vec2(.5,.52);float e=smoothstep(.28,.8,length(d))*uB;vec3 s=texture2D(tDiffuse,vUv).rgb;
 if(e>.0008){float j=h(gl_FragCoord.xy);s=vec3(0);for(int i=0;i<6;i++)s+=texture2D(tDiffuse,vUv-d*e*(float(i)+j)/6.).rgb;s/=6.;}
 gl_FragColor=vec4(min(pow(max(s,0.)/.18,vec3(1.2))*.18,vec3(7.)),1.); // capped, or lamps bleed into square glows
 }`};
// Contrast-adaptive sharpening at full screen resolution, plus lens falloff and fine grain
export const crispPass = {
 uniforms:{tDiffuse:{value:null},uPx:{value:new Vector2(1,1)},uHit:{value:0},uSeed:{value:0},uSharp:{value:.13},uLens:{value:0},uSat:{value:1},uCon:{value:0},uTint:{value:new Vector3()},uTime:{value:0},uAsp:{value:1}},vertexShader:PASS,
 fragmentShader:`uniform sampler2D tDiffuse;uniform vec2 uPx;uniform vec3 uTint;uniform float uHit,uSeed,uSharp,uSat,uCon,uLens,uTime,uAsp;varying vec2 vUv;${H}
 void main(){vec2 vUv0=vUv;float rim=0.;vec2 vUv=vUv0;
 if(uLens>.01){for(int i=0;i<5;i++){float id=float(i),life=5.+6.*h(vec2(id,2.)),t=uTime/life+h(vec2(id,5.)),k=floor(t),a=fract(t);vec2 r=vec2(h(vec2(id,k)),h(vec2(id+40.,k)));float ang=r.x*6.2832,rad=.40+.16*r.y;vec2 o=vec2(.5)+vec2(cos(ang)*1.05,sin(ang))*rad;o.y-=a*a*.05;
   float R=(.004+.008*pow(h(vec2(id+9.,k)),2.))*smoothstep(0.,.02,a)*smoothstep(1.,.8,a)*uLens;vec2 d=(vUv0-o)*vec2(uAsp,1.);d.y*=d.y>0.?.80:1.;float q=length(d)/max(R,1e-4);if(q<1.){vUv=clamp(vUv0+(o-vUv0)*(1.2+2.4*q*q)*1.4,.002,.998);rim=smoothstep(.62,1.,q);}}}
 vec3 c=texture2D(tDiffuse,vUv).rgb,n=texture2D(tDiffuse,vUv+vec2(0.,uPx.y)).rgb,s=texture2D(tDiffuse,vUv-vec2(0.,uPx.y)).rgb,e=texture2D(tDiffuse,vUv+vec2(uPx.x,0.)).rgb,w=texture2D(tDiffuse,vUv-vec2(uPx.x,0.)).rgb;
 vec3 lo=min(c,min(min(n,s),min(e,w))),hi=max(c,max(max(n,s),max(e,w)));
 vec3 k=-sqrt(clamp(min(lo,1.-hi)/max(hi,.001),0.,1.))*uSharp;vec3 o=clamp((c+(n+s+e+w)*k)/(1.+4.*k),lo*.92,hi*1.06);
 float r=length(vUv-vec2(.5,.52));o*=1.-.34*smoothstep(.3,.9,r);o*=1.+.10*rim;o=mix(o,o*vec3(1.2,.75,.7),uHit*smoothstep(.12,.75,r));
 o=clamp(o,0.,1.);float lu=dot(o,vec3(.2126,.7152,.0722));o=mix(o,o*o*(3.-2.*o),uCon);o+=uTint*(.5-lu)*(.35+lu)*(1.-lu*.6);o=max(mix(vec3(dot(o,vec3(.2126,.7152,.0722))),o,uSat),0.);o+=(h(gl_FragCoord.xy+uSeed)-.5)*.014;gl_FragColor=vec4(o,1.);}`};
