// Shadows for the hand-written shaders: find what blocks the light, then blur more the further it stands from the ground
// Clouds drifting between the sun and the land: wide soft pools of shade. The same sum everywhere, so road and hillside always agree
export const CLOUDSHADE = `uniform vec3 uCloudK;
float cloudShade(vec2 w){if(uCloudK.z<.01)return 1.;vec2 p=w*.0085+uCloudK.xy;float a=sin(p.x+1.7*sin(p.y*.8+.4))*sin(p.y*1.13+1.4*sin(p.x*.71+2.)),b=sin(p.x*2.7+1.1*sin(p.y*2.1))*sin(p.y*2.9+sin(p.x*1.9+1.));return 1.-uCloudK.z*smoothstep(.12,.52,a*.8+b*.28);}
`;
export const SHADOW = CLOUDSHADE + `
#include <packing>
uniform sampler2D uShT;uniform mat4 uShM;uniform vec4 uShS;uniform vec3 uSunD,uSunC,uSkyA;uniform float uLamp,uBeam,uFogK,uAsph,uDayK;
float shadeAt(vec3 w,float jit){vec4 q=uShM*vec4(w,1.);vec3 p=q.xyz/q.w;vec2 e=min(p.xy,1.-p.xy);float in_=smoothstep(0.,.04,min(e.x,e.y))*step(p.z,1.);if(in_<=0.||uShS.w<.5)return 1.;p.z-=uShS.y;
 float a0=jit*6.2832,bl=0.,bn=0.;for(int i=0;i<7;i++){float f=(float(i)+.5)/7.,r=sqrt(f)*uShS.z*uShS.x*22.,a=a0+float(i)*2.39996;float z=unpackRGBAToDepth(texture2D(uShT,p.xy+vec2(cos(a),sin(a))*r));if(z<p.z){bl+=z;bn+=1.;}}
 if(bn<.5)return 1.;float gap=(p.z-bl/bn)*320.,rad=clamp(gap*.012*uShS.z/(150.*uShS.x)*uShS.x*1.,uShS.x*.9,uShS.x*26.);float s=0.;
 for(int i=0;i<12;i++){float f=(float(i)+.5)/12.,r=sqrt(f)*rad,a=a0*1.7+float(i)*2.39996;vec2 u=p.xy+vec2(cos(a),sin(a))*r;s+=step(p.z,unpackRGBAToDepth(texture2D(uShT,u)));}return mix(1.,s/12.,in_);}
`;
