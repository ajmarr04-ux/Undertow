// The prototype's shaders. What is new: only a part of the coast is drawn, cut off at `cut`, and
// the moon's cubes move by `at`. Colours stay here, next to the light they are mixed with.

const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform mat4 view;
uniform vec3 moon;
uniform float time,glow,flash,offset;
// Columns and rows in the textures, and the column of the coast that the first one holds.
uniform int wide,rows,first,pass;
// Where the block is cut off, left and right.
uniform vec2 cut;
// A: rock, sand, water surface, foam. B: cap bottom, cap top, gold. C: floor, ore, health.
uniform sampler2D A,B,C;
float h3(vec3 p){p=fract(p*vec3(.1031,.1130,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
`;

/** Columns. One box for each, drawn as rock and sand (pass 0), hanging caps (1) and water (2). */
export const COLUMN_VERTEX = `${HEAD}
layout(location=0) in vec3 P;layout(location=1) in vec3 Q;
out vec3 pos;flat out vec3 nor;flat out ivec2 cel;flat out vec4 a,bb,cc;flat out vec4 near4;flat out float hi;
invariant gl_Position;
bool gone(int x){float l=float(x+first);return l+1.<=cut.x||l>=cut.y;}
float tall(ivec2 c){if(c.x<0||c.y<0||c.x>=wide||c.y>=rows||gone(c.x))return -9.;vec4 t=texelFetch(A,c,0),s=texelFetch(B,c,0);return max(t.x+t.y,s.y);}
void main(){
  ivec2 c=ivec2(gl_InstanceID%wide,gl_InstanceID/wide);cel=ivec2(c.x+first,c.y);a=texelFetch(A,c,0);bb=texelFetch(B,c,0);cc=texelFetch(C,c,0);
  float lo=-8.;hi=a.x+a.y;
  if(pass==1){lo=bb.x;hi=bb.y;}
  if(pass==2){lo=a.x+a.y-.3;hi=a.z;if(bb.y>0.)hi=min(hi,bb.x);}
  near4=vec4(tall(c+ivec2(-1,0)),tall(c+ivec2(1,0)),tall(c+ivec2(0,-1)),tall(c+ivec2(0,1)));
  pos=vec3(clamp(float(cel.x)+P.x,cut.x,cut.y),mix(lo,hi,P.y),-float(c.y)-1.+P.z);nor=Q;
  gl_Position=(gone(c.x)||hi-lo<(pass==2?.42:.05))?vec4(0,0,-9,1):view*vec4(pos,1);
}`;

export const COLUMN_FRAGMENT = `${HEAD}
in vec3 pos;flat in vec3 nor;flat in ivec2 cel;flat in vec4 a,bb,cc;flat in vec4 near4;flat in float hi;out vec4 o;
void main(){
  vec2 f=vec2(pos.x-float(cel.x),pos.z+float(cel.y)+1.);float zw=float(cel.y)+offset,y=floor(pos.y-nor.y*.02-.001);
  vec3 L=moon-pos;float dl=length(L.xz),fall=1./(1.+dl*dl/420.);
  float sh=nor.y>.5?1.:nor.z>.5?.74:.55;
  vec3 light=vec3(.66,.62,.86)*sh+vec3(1.05,.88,.62)*fall*(.25+.9*max(0.,dot(nor,normalize(L))));
  float r=h3(vec3(float(cel.x),y,zw));
  if(pass==2){
    float dep=a.z-a.x-a.y,up=a.z-18.;
    vec3 col=mix(vec3(.33,.68,.70),vec3(.10,.25,.46),clamp(dep/17.-up*.03,0.,1.));
    col+=vec3(.10,.17,.16)*clamp(up/7.,-.8,1.);
    vec2 g=floor(f*2.);float k=h3(vec3(float(cel.x)*2.+g.x,floor(time*5.),float(cel.y)*2.+g.y)),k2=h3(vec3(float(cel.x)*2.+g.x,7.,float(cel.y)*2.+g.y));
    if(nor.y<.5){k=h3(vec3(float(cel.x)*2.+floor(f.x*2.),floor((hi-pos.y)*2.),floor(time*5.)));}
    float crest=smoothstep(.5,6.,up);
    vec3 lit=col*(light*.8+.28);if(nor.y<.5)lit*=1.+.7*exp(-(hi-pos.y)*.22);
    lit+=vec3(.10,.80,.70)*(nor.y>.5?1.:.25)*glow*(crest*(.75+.5*flash)+.12)*(.7+.6*k2);
    if(nor.y>.5&&k>1.-fall*fall*.42)lit=mix(lit,vec3(1.,.93,.72),.75);
    float fo=a.w*(nor.y>.5?1.:max(0.,1.-(hi-pos.y)*.35));
    if(k*.6+k2*.4<fo*.95)lit=mix(vec3(.93,.97,.95),vec3(.62,1.,.90),glow)*(.72+.4*fall);
    o=vec4(lit,clamp(.62+dep*.025+fo*.3,0.,.94));return;
  }
  vec3 col;float solidTop=pass==1?bb.y:a.x;
  if(pass==0&&pos.y>a.x+.01&&a.y>.05){col=vec3(.91,.76,.53)*(.92+.14*r);if(h3(vec3(float(cel.x)*3.1,y*1.7,zw*2.3))<bb.z*1.6)col=vec3(1.,.77,.22);}
  else if(pass==0&&y<cc.x){col=mix(vec3(.17,.17,.32),vec3(.22,.21,.38),r);if(mod(y+floor(2.*sin(float(cel.x)*.13)),4.)<1.)col*=.82;}
  else{
    float v=y+3.*sin(float(cel.x)/11.)+2.*sin(zw/9.);
    col=vec3(.82,.76,.77)*(.93+.12*r);if(mod(v,7.)<1.7)col=vec3(.56,.46,.57)*(.92+.16*r);
    vec3 q=floor(vec3(float(cel.x),y,zw)*.5);if(h3(q+vec3(9.,3.,5.))<cc.y)col=vec3(1.,.74,.24)*(.9+.2*r);
    if(solidTop>24.&&solidTop-y<2.4&&bb.w<1.5&&a.y<.05)col=mix(vec3(.30,.45,.40),vec3(.38,.55,.44),r);
    if(pass==0&&y<23.&&y>11.&&a.x>21.)col*=mix(.55,1.,clamp(cc.z,0.,1.))*(y<19.?.86:1.);
  }
  // soft corner shading from taller neighbours
  float ao=1.,sideLift=0.;
  if(nor.y>.5){vec4 t=clamp((near4-hi)/5.,0.,1.)*.42;ao*=1.-t.x*(1.-f.x)*.9;ao*=1.-t.y*f.x*.9;ao*=1.-t.z*f.y*.9;ao*=1.-t.w*(1.-f.y)*.9;ao*=1.-.16*(t.x+t.y+t.w);if(pass==0&&bb.y>0.)ao*=.45;}
  else{float n=nor.z>.5?near4.z:nor.x>.5?near4.y:near4.x;ao*=mix(.8,1.,smoothstep(0.,5.,pos.y-n));if(pass==0&&a.y>.05&&pos.y>a.x)sideLift=.16;}
  o=vec4(col*(light+sideLift)*ao*1.06,1);
}`;

/** Loose cubes: the moon, spray and falling grains. They have no light on them. */
export const CUBE_VERTEX = `#version 300 es
precision highp float;uniform mat4 view;uniform vec3 at;
layout(location=0) in vec3 P;layout(location=1) in vec3 Q;layout(location=2) in vec4 I;layout(location=3) in vec3 K;out vec3 c;
void main(){c=K*(Q.y>.5?1.:Q.z>.5?.88:.72);gl_Position=view*vec4(at+I.xyz+(P-.5)*I.w,1);}`;

export const CUBE_FRAGMENT = `#version 300 es
precision highp float;in vec3 c;out vec4 o;void main(){o=vec4(c,1);}`;
