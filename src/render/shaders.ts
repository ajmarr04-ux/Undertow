// The prototype's shaders. What is new: the moon's cubes move by `at`. Colours stay here, next to the
// light they are mixed with. Those of the rock, the mud and the sky come from the sea the coast is in.

/** Added to the number of the layer where a boulder lies. */
export const BOULDER = 16;
/** Added where one of the player's own lies. */
export const PLACED = 32;
/** Added where a reef lies. */
export const REEF = 48;
/** Added where a building of stone has sunk. */
export const RUIN = 64;
/** Added where a post of a jetty stands. */
export const POST = 80;
/** Most patches of kelp that give light. */
export const LAMPS = 6;
/** Most layers in one sea. */
export const LAYERS = 4;

const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform mat4 view;
uniform vec3 moon;
uniform float time,glow,flash,offset;
// Columns and rows in the textures.
uniform int wide,rows,pass;
// A: rock, sand, water surface, foam. B: cap bottom, cap top, gold, mud in the water.
// C: floor, ore, health, layer, and ${BOULDER} more where a boulder lies, or ${PLACED} more for one of the player's,
// or ${REEF} more for a reef, or ${RUIN} more for a ruin, or ${POST} more for a post.
// Up to .4 more says how rich in stones rock is.
uniform sampler2D A,B,C;
float h3(vec3 p){p=fract(p*vec3(.1031,.1130,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
`;

/** Columns. One box for each, drawn as rock and sand (pass 0), hanging caps (1) and water (2). */
export const COLUMN_VERTEX = `${HEAD}
layout(location=0) in vec3 P;layout(location=1) in vec3 Q;
out vec3 pos;flat out vec3 nor;flat out ivec2 cel;flat out vec4 a,bb,cc;flat out vec4 near4;flat out float hi;
invariant gl_Position;
float tall(ivec2 c){if(c.x<0||c.y<0||c.x>=wide||c.y>=rows)return -9.;vec4 t=texelFetch(A,c,0),s=texelFetch(B,c,0);return max(t.x+t.y,s.y);}
void main(){
  ivec2 c=ivec2(gl_InstanceID%wide,gl_InstanceID/wide);cel=c;
a=texelFetch(A,c,0);bb=texelFetch(B,c,0);cc=texelFetch(C,c,0);
  float lo=-8.;hi=a.x+a.y;
  if(pass==1){lo=bb.x;hi=bb.y;}
  if(pass==2){lo=a.x+a.y-.3;hi=a.z;if(bb.y>0.)hi=min(hi,bb.x);}
  near4=vec4(tall(c+ivec2(-1,0)),tall(c+ivec2(1,0)),tall(c+ivec2(0,-1)),tall(c+ivec2(0,1)));
  pos=vec3(float(c.x)+P.x,mix(lo,hi,P.y),-float(c.y)-1.+P.z);nor=Q;
  gl_Position=hi-lo<(pass==2?.42:.05)?vec4(0,0,-9,1):view*vec4(pos,1);
}`;

export const COLUMN_FRAGMENT = `${HEAD}
uniform vec3 rockColour[${LAYERS}],bandColour[${LAYERS}],boulderColour,placedColour,reefColour,ruinColour,postColour,mud,sky;
// The light of kelp: column, row, how far it reaches and how strong it is, for each patch.
uniform vec4 lamps[${LAMPS}];uniform vec3 lampColour;uniform int lampCount;
// How strongly the cliff, the sand, the boulders and the reefs are pointed out, from 0 to 1.
uniform float pointRock,pointSand,pointBoulder,pointReef;
// The wall: its first row, how many it has, and how brightly it shines through its cracks, from 0 to 1.
uniform vec3 wall,wallLight,wallStone,wallSeam;
// How much light the moon gives.
uniform float bright;
// The second moon: where she is, and how much light she gives, which is 0 without her.
uniform vec4 second;uniform vec3 secondLight;
// How brightly the seams of each layer glow, and less than 0 where it has none.
uniform float seams[${LAYERS}];
// The richest rock shows stones in this share of it, in this colour.
uniform float nodules;uniform vec3 nodule;
in vec3 pos;flat in vec3 nor;flat in ivec2 cel;flat in vec4 a,bb,cc;flat in vec4 near4;flat in float hi;out vec4 o;
float h2(vec2 p){return h3(vec3(p,4.7));}
// How far a voxel is from the nearest crack, 0 in the middle of one. The cracks part the wall into pieces of uneven size.
float crack(vec2 at){
  vec2 p=at/vec2(8.,9.),c=floor(p);float one=9.,two=9.;
  for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){
    vec2 g=c+vec2(float(i),float(j));vec2 d=g+.15+.7*vec2(h2(g),h2(g+31.7))-p;float far=dot(d,d);
    if(far<one){two=one;one=far;}else two=min(two,far);
  }
  return sqrt(two)-sqrt(one);
}
// It has no edge, so that it is never seen as a ring.
float lamp(vec2 at){
  float s=0.;
  for(int k=0;k<lampCount;k++){vec2 d=(at-lamps[k].xy)/max(1.,lamps[k].z);s+=lamps[k].w*exp(-dot(d,d)*1.4);}
  return min(1.,s);
}
void main(){
  vec2 f=vec2(pos.x-float(cel.x),pos.z+float(cel.y)+1.);float zw=float(cel.y)+offset,y=floor(pos.y-nor.y*.02-.001);
  vec3 L=moon-pos;float dl=length(L.xz),fall=1./(1.+dl*dl/420.);
  float sh=nor.y>.5?1.:nor.z>.5?.74:.55;
  vec3 light=sky*sh+vec3(1.05,.88,.62)*bright*fall*(.25+.9*max(0.,dot(nor,normalize(L))));
  if(second.w>0.){vec3 S=second.xyz-pos;light+=secondLight*second.w/(1.+dot(S.xz,S.xz)/260.)*(.25+.9*max(0.,dot(nor,normalize(S))));}
  // What shines out of the wall falls on the sea before it and behind it.
  float before=wall.x-float(cel.y),behind=float(cel.y)-wall.x-wall.y+1.;
  if(before>0.||behind>0.)light+=wallLight*wall.z*wall.z*.75*exp(-max(before,behind)/5.);
  if(lampCount>0&&pass!=2)light+=lampColour*lamp(vec2(pos.x,-pos.z))*1.1;
  float r=h3(vec3(float(cel.x),y,zw));
  float hidden=fract(cc.w)*2.5;
  if(pass==2){
    float dep=a.z-a.x-a.y,up=a.z-18.;
    vec3 col=mix(vec3(.33,.68,.70),vec3(.10,.25,.46),clamp(dep/17.-up*.03,0.,1.));
    // Mud under the light on the water, so that crests stand out as they do in clear water.
    col=mix(col,mud*(1.-.3*clamp(dep/17.,0.,1.)),bb.w*.9);
    col+=vec3(.10,.17,.16)*clamp(up/7.,-.8,1.);
    vec2 g=floor(f*2.);float k=h3(vec3(float(cel.x)*2.+g.x,floor(time*5.),float(cel.y)*2.+g.y)),k2=h3(vec3(float(cel.x)*2.+g.x,7.,float(cel.y)*2.+g.y));
    if(nor.y<.5){k=h3(vec3(float(cel.x)*2.+floor(f.x*2.),floor((hi-pos.y)*2.),floor(time*5.)));}
    float crest=smoothstep(.5,6.,up);
    vec3 lit=col*(light*.8+.28);if(nor.y<.5)lit*=1.+.7*exp(-(hi-pos.y)*.22);
    lit+=vec3(.10,.80,.70)*(nor.y>.5?1.:.25)*glow*(crest*(.75+.5*flash)+.12)*(.7+.6*k2);
    if(nor.y>.5&&k>1.-fall*fall*.42)lit=mix(lit,vec3(1.,.93,.72),.75);
    float fo=a.w*(nor.y>.5?1.:max(0.,1.-(hi-pos.y)*.35));
    if(k*.6+k2*.4<fo*.95)lit=mix(vec3(.93,.97,.95),vec3(.62,1.,.90),glow)*(.72+.4*fall);
    float cover=clamp(.62+dep*.025+fo*.3+bb.w*.25,0.,.94);
    if(lampCount>0){float s=lamp(vec2(pos.x,-pos.z));lit=mix(lit,lampColour*(.8+.3*k2),s*.8);}
    // Sand under the water shows through it.
    if(a.y>.05)lit=mix(lit,vec3(1.,.84,.36),pointSand*.75);
    // A boulder or a reef shows through the water over it.
    if(cc.w>${BOULDER - 1}.5){cover*=cc.w>${RUIN - 1}.5?.5:.78;if(cc.w<${RUIN - 1}.5)lit=mix(lit,vec3(.62,1.,.90),(cc.w>${REEF - 1}.5?pointReef:pointBoulder)*.75);}
    o=vec4(lit,cover);return;
  }
  vec3 col;float solidTop=pass==1?bb.y:a.x,lit=0.;
  bool loose=pass==0&&pos.y>a.x+.01&&a.y>.05;
  if(loose){col=vec3(.91,.76,.53)*(.92+.14*r);if(h3(vec3(float(cel.x)*3.1,y*1.7,zw*2.3))<bb.z*1.6)col=vec3(1.,.77,.22);}
  else if(pass==0&&y<cc.x){col=mix(vec3(.17,.17,.32),vec3(.22,.21,.38),r);if(mod(y+floor(2.*sin(float(cel.x)*.13)),4.)<1.)col*=.82;}
  else{
    bool boulder=cc.w>${BOULDER - 1}.5,post=cc.w>${POST - 1}.5,ruin=cc.w>${RUIN - 1}.5,reef=cc.w>${REEF - 1}.5&&!ruin,own=cc.w>${PLACED - 1}.5;int layer=int(cc.w+.5)-(post?${POST}:ruin?${RUIN}:reef?${REEF}:own?${PLACED}:boulder?${BOULDER}:0);
    float v=y+3.*sin(float(cel.x)/11.)+2.*sin(zw/9.);
    col=rockColour[layer]*(.93+.12*r);if(mod(v,7.)<1.7)col=bandColour[layer]*(.92+.16*r);
    if(seams[layer]>=0.){
      // It stands in pillars, four voxels wide and uneven in height, with a seam between each two.
      float row=floor(zw/4.),across=float(cel.x)+2.*mod(row,2.),pillar=floor(across/4.),shift=floor(h3(vec3(pillar,row,8.))*9.);
      bool seam=mod(across,4.)<1.||mod(zw,4.)<1.&&nor.y>.5||mod(y+shift,11.)<1.;
      col=rockColour[layer]*(.8+.35*h3(vec3(pillar,row,3.))+.1*r);
      if(seam){
        col=bandColour[layer]*(.55+.1*r);
        // They shine from the foot up, where the water strikes.
        lit=seams[layer]*(.5+.5*h3(vec3(pillar,floor((y+shift)/11.),row)))*mix(1.,.3,clamp((y-16.)/16.,0.,1.));
      }
    }
    vec3 q=floor(vec3(float(cel.x),y,zw)*.5);if(h3(q+vec3(9.,3.,5.))<cc.y)col=vec3(1.,.74,.24)*(.9+.2*r);
    if(hidden>0.&&h3(q+vec3(2.,7.,1.))<hidden*hidden*nodules)col=nodule*(.8+.6*r);
    bool walled=before<=0.&&behind<=0.;
    if(walled){
      // Laid in courses, half a stone apart.
      float course=floor(y/5.),stone=mod(float(cel.x)+course*4.,9.);
      col=mix(wallStone,wallSeam,(mod(y,5.)<1.||stone<1.)?1.:0.)*(.88+.2*r);
    }
    if(boulder&&y>=cc.x||solidTop>24.&&solidTop-y<2.4)lit=0.;
    if(boulder&&y>=cc.x)col=(post?postColour*(mod(y,3.)<1.?.86:1.):ruin?ruinColour:reef?reefColour:own?placedColour:boulderColour)*(.85+.4*r);
    if(!walled&&solidTop>24.&&solidTop-y<2.4&&a.y<.05)col=mix(vec3(.30,.45,.40),vec3(.38,.55,.44),r);
    if(!walled&&pass==0&&y<23.&&y>11.&&a.x>21.)col*=mix(.55,1.,clamp(cc.z,0.,1.))*(y<19.?.86:1.);
  }
  // soft corner shading from taller neighbours
  float ao=1.,sideLift=0.;
  if(nor.y>.5){vec4 t=clamp((near4-hi)/5.,0.,1.)*.42;ao*=1.-t.x*(1.-f.x)*.9;ao*=1.-t.y*f.x*.9;ao*=1.-t.z*f.y*.9;ao*=1.-t.w*(1.-f.y)*.9;ao*=1.-.16*(t.x+t.y+t.w);if(pass==0&&bb.y>0.)ao*=.45;}
  else{float n=nor.z>.5?near4.z:nor.x>.5?near4.y:near4.x;ao*=mix(.8,1.,smoothstep(0.,5.,pos.y-n));if(pass==0&&a.y>.05&&pos.y>a.x)sideLift=.16;}
  vec3 done=col*(light+sideLift)*ao*1.06;
  if(lit>0.)done=mix(done,vec3(.45,1.,.88)*(.8+.4*flash),lit*.85);
  // Sand is what lies loose. The cliff is the rock that stands clear of the bed.
  if(loose)done=mix(done,vec3(1.,.84,.36),pointSand*.75);
  else if(cc.w>${BOULDER - 1}.5&&cc.w<${RUIN - 1}.5&&y>=cc.x)done=mix(done,vec3(.62,1.,.90),(cc.w>${REEF - 1}.5?pointReef:pointBoulder)*.75);
  else if(y>=cc.x&&solidTop>24.)done=mix(done,vec3(.62,1.,.90),pointRock*.65);
  if(before<=0.&&behind<=0.&&!loose&&y>=cc.x){
    // The same voxels at the top and in front, so that a crack goes on over the edge. They open as the wall is hurt.
    float gap=crack(vec2(float(cel.x),y+before)),open=.06+.26*wall.z*wall.z;
    float shine=wall.z*(1.-smoothstep(open*.55,open,gap));
    done=mix(done,mix(wallLight,vec3(1.),.45*wall.z),min(1.,shine*1.5));
    done+=wallLight*wall.z*wall.z*.35*exp(-gap*4.);
  }
  o=vec4(done,1);
}`;

/** Loose cubes: the moon, spray and falling grains. They have no light on them. */
export const CUBE_VERTEX = `#version 300 es
precision highp float;uniform mat4 view;uniform vec3 at;
// The moon pointed out: larger by \`swell\`, and turned toward the glow by \`tint\`.
uniform float swell,tint;
// How much of the way to white the moon has gone.
uniform float pale;
layout(location=0) in vec3 P;layout(location=1) in vec3 Q;layout(location=2) in vec4 I;layout(location=3) in vec3 K;out vec3 c;
invariant gl_Position;
void main(){c=mix(mix(K,vec3(1.),pale),vec3(.62,1.,.90),tint*.85)*(Q.y>.5?1.:Q.z>.5?.88:.72);gl_Position=view*vec4(at+(I.xyz+(P-.5)*I.w)*(1.+swell),1);}`;

export const CUBE_FRAGMENT = `#version 300 es
precision highp float;in vec3 c;out vec4 o;void main(){o=vec4(c,1);}`;

/**
 * Boxes of any size at any angle: buildings, their smoke and the wood that floats. The light on them is that on the
 * columns, and like those they are marked off in voxels.
 */
export const BOX_VERTEX = `#version 300 es
precision highp float;uniform mat4 view;
layout(location=0) in vec3 P;layout(location=1) in vec3 Q;
layout(location=2) in vec3 I;layout(location=3) in vec3 S;layout(location=4) in vec4 K;layout(location=5) in vec4 R;
out vec3 pos,on;flat out vec3 nor;flat out vec4 col;flat out float id;
vec3 turned(vec3 v){return v+2.*cross(R.xyz,cross(R.xyz,v)+R.w*v);}
void main(){on=(P-.5)*S;pos=I+turned(on);nor=turned(Q);col=K;id=dot(S,vec3(3.1,1.7,2.3));gl_Position=view*vec4(pos,1);}`;

export const BOX_FRAGMENT = `#version 300 es
precision highp float;uniform vec3 moon,sky;uniform float bright;
in vec3 pos,on;flat in vec3 nor;flat in vec4 col;flat in float id;out vec4 o;
float h3(vec3 p){p=fract(p*vec3(.1031,.1130,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
void main(){
  vec3 L=moon-pos;float dl=length(L.xz),fall=1./(1.+dl*dl/420.);
  float sh=.55+.45*max(0.,nor.y)+.19*max(0.,nor.z);
  vec3 light=sky*sh+vec3(1.05,.88,.62)*bright*fall*(.25+.9*max(0.,dot(nor,normalize(L))));
  float r=h3(floor(on+vec3(40.01))+id);
  vec3 done=col.rgb*(.9+.16*r)*light*1.06;
  o=vec4(mix(done,col.rgb,col.a),1);
}`;
