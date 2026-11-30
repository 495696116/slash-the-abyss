import * as T from 'three'
import type { Figure } from './figures'
import { groundY, randomStream } from './route'
import type { Effect, World } from './types'
import { bladeRadiance, judgmentSword, judgmentSwordMaterial } from './judgment-sword'

const tau = Math.PI * 2
const clamp = (n: number) => T.MathUtils.clamp(n, 0, 1)
const smooth = (t: number) => T.MathUtils.smoothstep(t, 0, 1)
const capacities = {
  frost_nova: 2,
  thunder_chain: 2,
  arc: 8,
  wave_triple: 2,
  phantom_clone: 2,
  vortex_pull: 2,
  meteor_cleave: 2,
  sword_judgment: 1,
  perfectDodge: 1
}
type Art = keyof typeof capacities
const groundDisc = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
const orb = new T.IcosahedronGeometry(1, 2)
const bronzeSword = judgmentSword()
const rng = randomStream(9407)
const cloud = new T.BufferGeometry()
cloud.setAttribute(
  'position',
  new T.Float32BufferAttribute(
    Array.from({ length: 144 * 3 }, () => rng()),
    3
  )
)

function geometry(position: number[], uv: number[], indices: number[]) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function iceShard() {
  const vertices: number[] = []
  for (let i = 0; i < 5; i++) {
    const a = (i * tau) / 5,
      b = ((i + 1) * tau) / 5
    const foot = (n: number) => [Math.cos(n) * 0.1, 0, Math.sin(n) * 0.1]
    const facet = (n: number) => [Math.cos(n) * 0.205, 0.66 + 0.12 * Math.cos(n), Math.sin(n) * 0.17]
    vertices.push(
      ...foot(a),
      ...facet(a),
      ...foot(b),
      ...foot(b),
      ...facet(a),
      ...facet(b),
      ...facet(a),
      0.09,
      1.36,
      -0.045,
      ...facet(b)
    )
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.computeVertexNormals()
  return geo
}

// A folded crescent has a cutting plane, a raised spine and an ink-catching underside.
function waveBlade() {
  const p: number[] = [],
    uv: number[] = [],
    ix: number[] = []
  for (let i = 0; i <= 48; i++) {
    const u = i / 48,
      arc = Math.sin(Math.PI * u),
      taper = arc ** 0.65
    for (const [v, height] of [
      [0, -0.05],
      [0.38, 0.31],
      [0.83, 0.12],
      [1, 0]
    ]) {
      const sweep = (u - 0.5) * 2.91
      p.push(Math.sin(sweep), height * taper + 0.39 * (1 - arc), 1.42 * Math.cos(sweep) - (1 - v) * 0.82 * taper)
      uv.push(u, v)
    }
    if (i < 48)
      for (let j = 0; j < 3; j++) {
        const k = i * 4 + j
        ix.push(k, k + 4, k + 1, k + 1, k + 4, k + 5)
      }
  }
  return geometry(p, uv, ix)
}

// Three swept sectors climb and overlap at their tips. The interior folds over in height.
function windRibbon() {
  const p: number[] = [],
    uv: number[] = [],
    ix: number[] = []
  for (let arm = 0; arm < 3; arm++) {
    for (let j = 0; j <= 48; j++) {
      const u = j / 48,
        spread = Math.sin(Math.PI * u) ** 0.56
      const a = (arm * tau) / 3 + u * 2.55
      for (let k = 0; k <= 4; k++) {
        const v = k / 4,
          r = 0.92 + 0.055 * u - 0.15 * (1 - v) * spread
        p.push(
          Math.sin(a) * r,
          0.12 + u * 0.46 + spread * (v * 0.68 + 0.14 * Math.sin(v * Math.PI)),
          Math.cos(a) * r
        )
        uv.push(u, v)
      }
      if (j < 48)
        for (let k = 0; k < 4; k++) {
          const n = p.length / 3 - 5 + k
          ix.push(n, n + 5, n + 1, n + 1, n + 5, n + 6)
        }
    }
  }
  return geometry(p, uv, ix)
}

// Crossed axial sheets keep the plume volumetric even when the camera looks along one sheet.
function plume(widths: number[], height: number, tapered: boolean) {
  const p: number[] = [],
    uv: number[] = [],
    ix: number[] = [],
    layers: number[] = []
  for (const [layer, width] of widths.entries()) {
    const sheets = tapered ? 2 : 3
    for (let cross = 0; cross < sheets; cross++) {
      const a = (cross * Math.PI) / sheets
      for (let j = 0; j <= 8; j++) {
        const t = j / 8
        const w = width * 0.5 * (tapered ? 0.025 + 0.975 * (1 - t) ** 0.8 : 1 + 0.16 * Math.sin(t * Math.PI))
        const n = p.length / 3
        for (const side of [-1, 1]) {
          p.push(Math.cos(a) * side * w, t * height, Math.sin(a) * side * w)
          uv.push((side + 1) * 0.5, t)
          layers.push(layer)
        }
        if (j < 8) ix.push(n, n + 2, n + 1, n + 1, n + 2, n + 3)
      }
    }
  }
  const geo = geometry(p, uv, ix)
  geo.setAttribute('layer', new T.Float32BufferAttribute(layers, 1))
  return geo
}

function boltStrip() {
  const p: number[] = [],
    indices: number[] = []
  for (let branch = 0; branch < 6; branch++) {
    for (let k = 0; k <= 16; k++) {
      const n = p.length / 3
      p.push(k / 16, -1, branch, k / 16, 1, branch)
      if (k < 16) indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geo.setIndex(indices)
  return geo
}

const crystal = iceShard(),
  waveFront = waveBlade(),
  wind = windRibbon(),
  bolt = boltStrip()
const pillarGeo = plume([0.22, 0.85, 2.1], 9.5, false),
  cometGeo = plume([0.68], 3.2, true)
const sealCanvas = document.createElement('canvas')
sealCanvas.width = sealCanvas.height = 768
const brush = sealCanvas.getContext('2d')!
brush.fillStyle = 'white'
brush.textAlign = 'center'
brush.textBaseline = 'middle'
brush.font = '700 200px "Kaiti SC", STKaiti, "Songti SC", serif'
Array.from('乾兑离震巽坎艮坤鎮').forEach((letter, i) =>
  brush.fillText(letter, ((i % 3) + 0.5) * 256, (Math.floor(i / 3) + 0.52) * 256)
)
const seals = new T.CanvasTexture(sealCanvas)

const vary = 'varying vec2 st; varying vec3 face, local; varying float phase, veil;'
const vertex =
  vary +
  `
  #ifdef PILLAR
    attribute float layer;
  #endif
  void main() {
    st=uv; local=position; veil=0.; phase=0.; vec4 p=vec4(position,1.); vec3 n=normal;
    #ifdef PILLAR
      veil=layer;
    #endif
    #ifdef USE_INSTANCING
      p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
    #endif
    #ifdef USE_INSTANCING_COLOR
      phase=instanceColor.r;
    #endif
    face=normalMatrix*n; gl_Position=projectionMatrix*modelViewMatrix*p;
  }`
const common =
  vary +
  bladeRadiance +
  `
  uniform float age;
  uniform vec3 tint, accent;
  uniform sampler2D inscriptions;
  const float PI=3.14159265, TAU=6.28318531, OCT=.78539816;
  mat2 turn(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
  float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+1.),f.x),f.y);}
  float stroke(float d,float w){float aa=max(.0008,.65*fwidth(d));return 1.-smoothstep(w,w+aa,abs(d));}
  float boxDist(vec2 p){return max(abs(p.x),abs(p.y));}
  float ring(vec2 p,float r,float w){return stroke(length(p)-r,w);}
  float glyph(float id,vec2 q){vec2 cell=vec2(mod(id,3.),2.-floor(id/3.));
    return texture2D(inscriptions,(cell+clamp(q+.5,.01,.99))/3.).a*float(boxDist(q)<.5);}
  float erosion(vec2 p,float u){if(u<=0.)return 1.;float n=.64*noise2(p*17.)+.36*noise2(p*61.);
    return smoothstep(u-.13,u+.10,.19+.75*n);}
  float trigrams(vec2 p,float start,float spacing){
    float k=floor(atan(p.y,p.x)/OCT+.5),id=mod(k+8.,8.);
    vec2 q=turn(k*OCT)*p;float b=(q.x-start)/spacing;
    float trigram=7.-(4.*mod(id,2.)+2.*mod(floor(id*.5),2.)+floor(id*.25));
    float solid=mod(floor(trigram/exp2(clamp(floor(b),0.,2.))),2.);
    return float(b>=0. && b<3.)*stroke(fract(b)-.5,.19)*
      (1.-smoothstep(.137,.146,abs(q.y)/start))*max(solid,smoothstep(.024,.038,abs(q.y)/start));
  }
  float cracks(vec2 p,float arms,float bend){
    float r=length(p),a=atan(p.y,p.x)*arms/TAU,k=mod(floor(a+.5)+arms,arms);
    float interval=r*12.,j=floor(interval),jag=mix(hash2(vec2(k,j)),hash2(vec2(k,j+1.)),fract(interval))-.5;
    float fissure=fract(a+.5)-.5-bend*(jag+.55*sin(k*3.3+r*4.));
    float branch=r-(.18+.24*hash2(vec2(k,13.)));
    float fork=fissure-sign(sin(k+1.))*(branch*.96+.06*jag);
    return max(stroke(fissure*max(.15,r),.0035+.006*(1.-r)),
      .69*stroke(fork*max(.15,r),.0035)*smoothstep(0.,.08,branch));
  }
  vec3 silver(){return mix(vec3(1.95,2.18,2.36),accent,.21);}
`
const judgmentField = `
  vec2 p=st*2.-1.;float r=length(p);float opened=smoothstep(0.,.22,age);
  if(r>min(.988,1.10*opened+.05)) discard;
  float reveal=1.-smoothstep(-.05,.05,r-1.10*opened);
  float fade=erosion(p,smoothstep(.73,1.,age));
  float angle=atan(p.y,p.x),a=angle-age*.38;
  float line=0.,braid=0.,red=0.,seal=0.;
  if(r>.845){
    float tooth=mod(a+PI/64.,TAU/64.)-PI/64.,wide=step(.93,cos(a*8.));
    float ticks=stroke(tooth*r,.0022+wide*.001)*smoothstep(.89-wide*.035,.897-wide*.035,r)*(1.-smoothstep(.939,.946,r));
    line=max(ticks,max(stroke(r-.953,.003),stroke(r-.894,.0018)));
  }
  if(r>.61 && r<.866){
    vec2 q=turn(-age*.29)*p;float sector=floor((angle+age*.29)/OCT+.5);
    vec2 cell=turn(sector*OCT)*q;
    float gem=stroke(abs(cell.y)+abs(cell.x-.637)-.018,.003);
    float yao=trigrams(q,.724,.013);
    float ink=glyph(mod(sector+8.,8.),vec2(cell.y,.801-cell.x)/.109);
    line=max(line,max(max(yao,ink),max(gem,max(stroke(r-.684,.0024),stroke(r-.712,.0014)))));
  }
  if(r<.674){
    // Four square perimeters form two counter-rotating, interlaced eight-point stars.
    vec2 inner=turn(-age*.84+.16)*p,other=turn(age*.96-.32)*p;
    float star=max(stroke(boxDist(inner)-.468,.0029),stroke(boxDist(turn(OCT)*inner)-.468,.0029));
    braid=max(stroke(boxDist(other)-.327,.0023),stroke(boxDist(turn(OCT)*other)-.327,.0023));
    line=max(line,max(star,max(stroke(r-.272,.0022),stroke(r-.202,.0028))));
  }
  if(r<.182){
    vec2 stamp=turn(.10)*p;float box=boxDist(stamp);
    red=(1.-smoothstep(.111,.116,box))*(.69+.24*noise2(stamp*99.));
    seal=max(stroke(box-.117,.0026),max(stroke(box-.105,.0015),glyph(8.,-stamp/.194)));
  }
  float flash=.52+.48*pow(.5+.5*cos(a*3.-age*14.+r*8.),4.);
  float wash=.11*(1.-smoothstep(.83,.96,r))+.16*smoothstep(.69,.72,r)*(1.-smoothstep(.87,.91,r));
  float front=exp(-42.*abs(r-1.07*opened))*(1.-smoothstep(.15,.25,age));
  vec3 c=mix(vec3(.032,.018,.025),vec3(.36,.039,.013),red);
  c=mix(c,mix(vec3(.95,.38,.055),vec3(2.85,1.58,.38),flash),max(braid*.89,line));
  c=mix(c,vec3(2.6,1.67,.57),seal);
  gl_FragColor=vec4(c+front*vec3(.9,.39,.09),reveal*fade*max(max(wash,red*.88),
    max(front*.73,max(seal,max(line,.84*braid)))));`
const pillarLight = `
  float x=abs(st.x*2.-1.), h=st.y;
  float noise=noise2(vec2(st.x*9.+h*2.,h*12.-age*19.));
  float thread=pow(.5+.5*sin(st.x*53.+noise*6.+h*9.-age*32.),5.);
  float profile; vec3 c;
  if(veil<.5){profile=exp(-x*x*5.)*.48;c=vec3(3.1,2.65,1.85);}
  else if(veil<1.5){profile=(1.-smoothstep(.62,1.,x))*(.095+.24*thread+.10*noise);c=mix(vec3(1.83,.50,.088),vec3(2.6,1.65,.43),thread);}
  else{profile=exp(-x*x*4.)*(.066+.048*noise);c=vec3(1.36,.49,.095);}
  float gate=smoothstep(.075,.235,age)*(1.-smoothstep(.50,.86,age));
  gl_FragColor=vec4(c,profile*gate*(1.-.53*h)*(1.-smoothstep(.86,1.,h)));`
const comet = `
  float x=st.x*2.-1.,h=st.y;
  float noise=noise2(vec2(x*4.+h*2.,h*12.-age*18.));
  float shaft=exp(-x*x*(18.+h*18.));
  float feathers=pow(.5+.5*sin((abs(x)+.28*h)*32.+noise*5.-age*16.),3.);
  float alpha=(shaft*.76+.45*feathers*(1.-abs(x))+.14*(1.-x*x))*(1.-h)*smoothstep(0.,.12,h+.065);
  vec3 gold=mix(accent*1.48,vec3(2.55,.39,.047),.74);
  gl_FragColor=vec4(mix(gold,silver(),shaft*(1.-smoothstep(.10,.85,h))),alpha);`
const gale = `
  float u=st.x,v=st.y,tip=pow(max(0.,sin(PI*u)),.37);
  float flow=noise2(vec2(u*9.-age*9.,v*5.+u*2.));
  float grain=noise2(vec2(u*27.-age*14.,v*21.));
  float hairs=pow(.5+.5*sin(v*79.+flow*12.+u*27.-age*39.),5.)*(.29+.71*grain);
  float rim=exp(-abs(v-.93)*25.), split=stroke(v-.69-.04*sin(u*21.+age*11.),.014);
  float w=clamp(rim+.58*hairs*v+.24*split,0.,1.);
  vec3 pigment=mix(vec3(.019,.013,.026),tint*(.44+.79*flow),smoothstep(.18,.77,v));
  pigment=mix(pigment,accent*2.8+vec3(.32,.22,.12),w);
  float torn=smoothstep(.08,.54,v+.57*grain+.21*sin(u*20.+flow*4.)-.18);
  gl_FragColor=vec4(pigment,tip*torn*(.25+.41*v+.31*w)*erosion(vec2(u,v*.19),smoothstep(.78,1.,age)));`
const impact = `
  float t=(age-phase)/.22;if(t<0. || t>1.) discard;
  vec2 p=st*2.-1.;float r=length(p),ang=atan(p.y,p.x); if(r>1.) discard;
  float rays=pow(abs(cos(ang*4.)),13.)*exp(-r*(4.+2.*t));
  float ringlet=stroke(r-(.09+.77*sqrt(t)),.014+.013*(1.-t));
  float scar=cracks(p,6.,.20)*(1.-smoothstep(.20,.83,r));
  gl_FragColor=vec4(mix(vec3(1.75,.55,.07),silver(),clamp(rays+ringlet,0.,1.)),
    max(.51*scar,max(ringlet*.74,rays+exp(-r*14.)))*(1.-t));`

const castSeal = `
  vec2 p=st*2.-1.;float r=length(p), a=atan(p.y,p.x);
  float f=1.-smoothstep(.16,.47,age),expand=.55+.36*smoothstep(0.,.15,age);
  float arc=stroke(r-expand,.017)*(.39+.61*smoothstep(-.4,.1,cos(a*4.-age*12.)));
  float signs=trigrams(turn(age*.55)*p,.48,.053);
  float spokes=stroke(mod(a+OCT*.5,OCT)-OCT*.5,.016)*smoothstep(.69,.74,r)*(1.-smoothstep(.84,.87,r));
  float line=max(max(arc,.86*signs),max(spokes,ring(p,.374,.009)));
  gl_FragColor=vec4(mix(tint*1.35,silver(),line*.73),line*f);`
const frostField = `
  vec2 p=st*2.-1.;float r=length(p);if(r>1.) discard;
  float reach=.10+.93*smoothstep(0.,.35,age), frost=1.-smoothstep(reach-.06,reach+.025,r);
  float n=noise2(p*14.), fissure=cracks(p,12.,.28);
  float oct=max(trigrams(p,.71,.041),max(ring(p,.858,.0037),ring(p,.65,.003)));
  float rim=exp(-abs(r-reach)*31.);float lines=max(fissure*.80,max(oct,rim));
  vec3 c=mix(tint*.27+vec3(.025,.068,.092),mix(accent*2.,silver(),oct*.47),lines);
  gl_FragColor=vec4(c,frost*erosion(p,smoothstep(.62,1.,age))*(.09+.16*n+.65*lines));`
const thunderField = `
  vec2 p=st*2.-1.;float r=length(p);if(r>1.) discard;
  float charred=(1.-smoothstep(.12,.72,r))*(.58+.42*noise2(p*13.));
  float lightning=cracks(p,9.,.40)*(1.-smoothstep(.53,.93,r));
  float size=.10+.76*smoothstep(.045,.32,age), hot=stroke(r-size,.012)*(.5+.5*abs(sin(atan(p.y,p.x)*6.)));
  float flick=.74+.26*cos(floor(age*30.)*4.3);
  float glow=max(hot,lightning*flick*(1.-.62*age));
  gl_FragColor=vec4(mix(vec3(.018,.012,.025),mix(tint*2.1,silver(),hot*.65),glow),
    smoothstep(.02,.10,age)*erosion(p,smoothstep(.63,1.,age))*max(charred*.81,glow));`
const waveField = `
  vec2 p=st*2.-1.;float reach=smoothstep(-.21,.02,age*2.+p.y-.74);
  float width=.25+.17*(1.-p.y);
  float n=noise2(vec2(p.y*21.,sign(p.x)*5.));
  float filament=abs(abs(p.x)-width-.034*sin(p.y*14.+sign(p.x)*2.)-.067*n);
  float fracture=noise2(vec2(p.y*33.,p.x*7.));
  float score=stroke(filament,.006)*smoothstep(.15,.66,fracture);
  float brush=(1.-smoothstep(.012,.085,filament))*(.23+.46*noise2(p*24.));
  float ends=1.-smoothstep(.56,.97,abs(p.y));
  gl_FragColor=vec4(mix(tint*.075,accent*1.21,score),max(score*.64,brush)*ends*reach*
    erosion(p,smoothstep(.63,1.,age)));`
const phantomField = `
  vec2 p=turn(.37)*(st*2.-1.);float r=length(p);float cut=abs(abs(p.y)-abs(p.x)*.70);
  float n=noise2(p*23.);float score=max(stroke(cut,.007),.48*stroke(cut-.041-.038*n,.004))*smoothstep(.13,.56,n);
  gl_FragColor=vec4(mix(tint*.08,accent*1.85,score),
    smoothstep(.32,.51,age)*erosion(p,smoothstep(.66,1.,age))*(1.-smoothstep(.34,.92,r))*
    max(score,.62*(1.-smoothstep(.02,.10,cut))));`
const vortexField = `
  vec2 p=st*2.-1.;float r=length(p);if(r>1.) discard;
  float a=atan(p.y,p.x),pull=smoothstep(.08,.68,age);
  float fibre=noise2(vec2(r*19.,sin(a+age*3.)*6.+r*5.));
  float spiral=pow(.5+.5*cos(a*3.+r*(15.+11.*pull)+age*16.+fibre*.9),15.)*(.33+.52*fibre);
  float wake=spiral*(1.-smoothstep(.63,.99,r))*smoothstep(.06,.36,r);
  float throat=1.-smoothstep(.10,.63,r);float burst=smoothstep(.65,.96,age);
  float nova=stroke(r-(.11+.85*burst),.015)*(1.-burst)*step(.65,age);
  gl_FragColor=vec4(mix(vec3(.006,.005,.014),mix(tint*1.13,accent*2.1,nova),max(wake,nova)),
    erosion(p,smoothstep(.75,1.,age))*max(throat*.90,max(wake*.75,nova)));`
const meteorField = `
  vec2 p=st*2.-1.;float r=length(p);if(r>1.) discard;
  float blast=smoothstep(.38,.64,age), hot=cracks(p,11.,.35);
  float slag=(1.-smoothstep(.38,.85,r))*(.44+.56*noise2(p*21.));
  float rim=stroke(r-(.15+.82*blast),.016)*(1.-blast);
  float fire=max(rim,hot*(1.-smoothstep(.57,.95,r)));
  float coal=pow(.5+.5*cos(r*52.+noise2(p*15.)*8.),8.)*slag;
  vec3 magma=pow(tint,vec3(2.15))*2.5;
  float reveal=1.-smoothstep(blast,blast+.05,r);
  gl_FragColor=vec4(mix(vec3(.038,.013,.012)+magma*coal*.43,mix(magma,accent*2.1,fire*.42),fire),
    reveal*erosion(p,smoothstep(.70,1.,age))*max(slag*.90,fire));`
const facets = `
  vec3 n=normalize(face+vec3(.00001));float plane=abs(dot(n,normalize(vec3(-.4,.68,1.))));
  float glint=pow(plane,18.),rim=pow(1.-abs(n.z),3.);
  float fleck=noise2(local.xy*18.+local.z*5.);
  float seam=pow(.5+.5*sin(local.y*42.+local.x*67.+local.z*14.+fleck*2.),20.);
  vec3 c=mix(tint*.22,accent*1.45,plane*plane)+silver()*(glint*.71+seam*.17+rim*.35);
  gl_FragColor=vec4(c,.73+.22*plane);`
const crescent = `
  float v=st.y,u=st.x;float profile=pow(max(0.,sin(PI*u)),.30);
  float n=noise2(vec2(u*7.-age*5.,v*4.));
  float dry=noise2(vec2(u*31.-age*9.,v*15.));
  float strand=pow(.5+.5*sin(v*69.+u*19.+n*9.-age*28.),5.)*(.32+.68*dry);
  float edge=smoothstep(.84,.95,v), ridge=exp(-abs(v-.41-.045*n)*55.);
  vec3 body=mix(tint*.64,accent*(1.05+.59*strand),.24+.57*strand);
  gl_FragColor=vec4(mix(body+ridge*tint*.56,silver()*1.35,edge),
    profile*(.18+.49*v+.28*strand+.13*ridge)*(1.-smoothstep(.83,1.,age)));`
const inkWake = `
  float n=noise2(vec2(st.x*11.-age*3.5,st.y*8.));
  float brush=pow(max(0.,sin(st.x*PI)),.37)*smoothstep(.18,.56,n+.4*st.y);
  gl_FragColor=vec4(mix(vec3(.012,.014,.025),tint*.18,n),brush*(.41+.31*st.y));`
const singularity = `
  vec3 n=normalize(face);float rim=pow(1.-abs(n.z),3.4);
  float lens=pow(.5+.5*sin(local.y*28.+local.x*7.+age*20.),5.);
  gl_FragColor=vec4(mix(vec3(.003,.002,.009),mix(tint*1.4,accent*2.1,lens),rim),.99);`
const fireball = `
  vec2 p=local.xy*3.+local.z*1.37;
  float n=noise2(p+vec2(0.,age*7.)), pores=noise2(p*4.+n*3.);
  float crust=smoothstep(.27,.78,n*.63+pores*.37);
  float lava=pow(1.-abs(sin(n*8.+pores*3.)),3.);
  float rim=pow(1.-abs(normalize(face).z),2.7);
  vec3 coal=pow(tint,vec3(2.3))*2.4;
  gl_FragColor=vec4(coal*(.14+crust)+mix(coal,accent*2.8,lava*.66)*(lava+rim),.97);`
const flame = `
  float x=st.x*2.-1.,h=st.y;
  float roll=noise2(vec2(x*4.+h*2.,h*5.-age*17.));
  float strands=noise2(vec2(x*14.+roll*3.,h*8.-age*23.));
  float edge=1.-abs(x+.20*sin(h*8.-age*18.));
  float tongue=smoothstep(.28,.66,edge*.42+roll*.45+strands*.32-h*.18);
  vec3 coal=pow(tint,vec3(2.3))*2.7;
  gl_FragColor=vec4(mix(coal,accent*2.9,smoothstep(.38,.84,roll)*(.75-.45*h)),
    tongue*max(0.,edge)*(1.-h)*(.38+.48*strands));`
const flameRing = `
  float n=noise2(vec2(st.x*16.-age*9.,st.y*4.+age*3.));
  float tongue=noise2(vec2(st.x*39.+n*3.,st.y*8.-age*16.));
  float height=.12+.44*n+.48*tongue;
  float fire=1.-smoothstep(height-.11,height+.04,st.y);
  gl_FragColor=vec4(mix(pow(tint,vec3(2.1))*2.7,accent*2.5,(1.-st.y)*(.22+.50*n)),
    fire*pow(max(0.,sin(PI*st.x)),.42)*(.80-.48*st.y));`

function boltVertex(sky: boolean) {
  return (
    vary +
    `
    uniform float age;uniform vec3 endpoint;
    float h(float i){return fract(sin(i*17.17)*4371.137);}
    vec3 kink(float t,float b){
      float key=floor(t*16.+.5)+floor(age*23.)*41.;
      return (vec3(h(key+b*23.),h(key+5.+b*11.),h(key+7.+b*37.))-.5)*sin(3.14159*t)*${sky ? '.84' : '.46'};
    }
    vec3 knot(float t,float b){
      if(b<.5) return endpoint*t+kink(t,0.);
      float start=(2.+2.*b)/16.,clock=floor(age*23.);
      vec3 base=endpoint*start+kink(start,0.);
      vec3 span=vec3(cos(b*2.34),${sky ? '-.12' : '.64'},sin(b*2.34))*${sky ? '1.88' : '.67'};
      return mix(base,endpoint*(.79+.21*h(b))+span*(.72+.25*h(b+clock)),t)+kink(t,b)*.76;
    }
    void main(){st=position.xy;local=position;phase=0.;veil=position.z;face=vec3(0.);
      float t=position.x,b=position.z,delta=t<1.?1./16.:-1./16.;
      vec4 q=modelViewMatrix*vec4(knot(t,b),1.);
      vec4 next=modelViewMatrix*vec4(knot(t+delta,b),1.);
      vec2 tangent=(next.xy-q.xy)*sign(delta);
      float width=b<.5?${sky ? '.225' : '.094'}:${sky ? '.061' : '.043'};
      q.xy+=normalize(vec2(-tangent.y,tangent.x)+.00001)*position.y*width*(1.-.38*t*step(.5,b));
      gl_Position=projectionMatrix*q;}`
  )
}
const lightning = `
  float x=abs(st.y),core=exp(-x*x*23.),flick=.70+.30*cos(floor(age*27.+veil*.8)*3.71);
  vec3 c=mix(tint*1.78,silver()*1.30,core);
  gl_FragColor=vec4(c,(core*.75+.43*(1.-x))*flick*(1.-.62*st.x*step(.5,veil))*(1.-smoothstep(.54,.91,age)));`

const flights = {
  pillar: `float t=fract(z+age*1.7);float a=x*TAU+t*4.;
    p=vec3(cos(a)*(.35+y*.80+t*.30),t*8.9,sin(a)*(.35+y*.80+t*.30));fade=sin(PI*t)*smoothstep(.10,.21,age)*(1.-smoothstep(.69,.82,age));`,
  goldDust: `float t=smoothstep(.63,1.,age);float a=x*TAU+t*(.18+y*.26);
    p=vec3(sin(a)*(.17+.83*sqrt(z)),.08+t*(.18+y*2.3),cos(a)*(.17+.83*sqrt(z)));fade=sin(t*PI);`,
  snow: `float side=x>.5?1.:-1.;float t=fract(z+age*1.8);
    p=vec3(side*(.34+.69*y+t*.21),.15+sin(t*PI)*(.15+z*.53),1.-y*.8-t*.90);
    fade=sin(PI*t);`,
  frost: `float t=clamp((age-.48-z*.16)/.34,0.,1.);float a=x*TAU;
    float r=.26+.59*y+.20*t;p=vec3(sin(a)*r,.35+sin(t*PI)*(.35+z*1.26),cos(a)*r);fade=sin(PI*t);`,
  vortex: `float t=fract(z+age*1.70);float a=x*TAU-t*4.7;float r=1.-.88*t;
    p=vec3(sin(a)*r,t*(.34+y*.83),cos(a)*r);fade=sin(PI*t)*(1.-smoothstep(.65,.87,age));`,
  embers: `float t=clamp((age-.405-z*.075)/(.34+y*.12),0.,1.);float r=(.13+.82*y)*t;
    p=vec3(sin(x*TAU)*r,.13+(2.0+z*2.)*4.*t*(1.-t),cos(x*TAU)*r);fade=sin(PI*sqrt(t));`,
  cinders: `float t=fract(z+age*2.6);float r=.34+y*.56+t*.58;
    p=vec3(sin(x*TAU+t)*r,t*4.5,cos(x*TAU+t)*r);fade=sin(PI*t)*(1.-smoothstep(.39,.54,age));`,
  sparks: `float t=clamp((age-.32-y*.15)/.36,0.,1.);float r=(.39+1.55*z)*t;
    p=vec3(sin(x*TAU)*r,.85+(y-.20)*2.8*t-t*t,cos(x*TAU)*r);fade=sin(PI*sqrt(t));`
}
function particleVertex(motion: keyof typeof flights) {
  return (
    vary +
    `uniform float age;const float PI=3.14159265, TAU=6.28318531;
    void main(){float x=position.x,y=position.y,z=position.z,fade;vec3 p;
      ${flights[motion]}
      vec4 q=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;
      gl_PointSize=clamp((36.+58.*y)/max(1.,-q.z),1.15,8.);
      st=position.xy;local=position;face=vec3(0.);phase=fade;veil=z;}`
  )
}
const glitter = `
  vec2 q=abs(gl_PointCoord*2.-1.);
  float bit=max(exp(-dot(q,q)*6.),.50*exp(-min(q.x,q.y)*12.)*(1.-max(q.x,q.y)));
  gl_FragColor=vec4(mix(tint*1.40,silver(),veil*.79),bit*phase*.91);`

type Ghost = {
  image: T.Object3D
  material: T.MeshStandardMaterial
  bones: [T.Object3D, T.Object3D][]
  action?: T.AnimationAction
  mixer?: T.AnimationMixer
}
type Ground = T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
interface Slot {
  root: T.Group
  age: T.IUniform<number>
  tint: T.Color
  accent: T.Color
  id: number
  seen: boolean
  parts: T.Object3D[]
  end: T.Vector3
  instances?: T.InstancedMesh
  outerSwords?: T.InstancedMesh
  cometTails?: T.InstancedMesh
  impacts?: T.InstancedMesh
  pillar?: T.Mesh
  frostBlades?: T.InstancedMesh
  field?: Ground
  castSeal?: T.Mesh
  castPoint: T.Vector2
  ghost?: Ghost
}

// The tip travels down the negative local Y axis. The same beat drives the flash at its landing.
function departure(i: number) {
  const rank = (((i % 8) * 5) % 8) * 2 + Math.floor(i / 8)
  return 0.05 + (0.37 * rank) / 15
}
const flightTime = 0.22
const up = new T.Vector3(0, 1, 0)
const point = new T.Vector3()
const normal = new T.Vector3()

// Bend the decal once per placement, retaining the grid and its GPU buffer on reuse.
function fitField(field: Ground, root: T.Group, rx: number, rz = rx, offset = 0) {
  const memo = field.userData
  if (
    memo.x === root.position.x &&
    memo.z === root.position.z &&
    memo.angle === root.rotation.y &&
    memo.rx === rx &&
    memo.rz === rz &&
    memo.offset === offset
  )
    return false
  const si = Math.sin(root.rotation.y),
    co = Math.cos(root.rotation.y)
  const attr = field.geometry.getAttribute('position') as T.BufferAttribute
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i) * rx,
      z = attr.getZ(i) * rz + offset
    attr.setY(
      i,
      groundY(root.position.x + co * x + si * z, root.position.z - si * x + co * z) - root.position.y + 0.087
    )
  }
  attr.needsUpdate = true
  field.scale.set(rx, 1, rz)
  field.position.z = offset
  Object.assign(memo, { x: root.position.x, z: root.position.z, angle: root.rotation.y, rx, rz, offset })
  return true
}

export class BladeArts {
  readonly root = new T.Group()
  private readonly pools = new Map<string, Slot[]>()
  private readonly object = new T.Object3D()
  private rollFrame = -1

  constructor(sword: T.BufferGeometry, fan: T.BufferGeometry) {
    this.root.name = 'BladeArts'
    for (const [type, count] of Object.entries(capacities)) {
      this.pools.set(
        type,
        Array.from({ length: count }, () => this.make(type as Art, sword, fan))
      )
    }
  }

  private make(type: Art, sword: T.BufferGeometry, fan: T.BufferGeometry) {
    const g = new T.Group()
    g.name = type
    const slot: Slot = {
      root: g,
      age: { value: 0 },
      tint: new T.Color(),
      accent: new T.Color(),
      end: new T.Vector3(),
      castPoint: new T.Vector2(),
      id: -1,
      seen: false,
      parts: []
    }
    const uniforms = {
      age: slot.age,
      tint: { value: slot.tint },
      accent: { value: slot.accent },
      endpoint: { value: slot.end },
      inscriptions: { value: seals }
    }
    const material = (body: string, add = false, vert = vertex) =>
      new T.ShaderMaterial({
        uniforms,
        vertexShader: vert,
        fragmentShader:
          common +
          'void main(){' +
          body +
          'gl_FragColor.rgb=bladeRadiance(gl_FragColor.rgb);gl_FragColor.a=clamp(gl_FragColor.a,0.,1.);}',
        side: T.DoubleSide,
        forceSinglePass: true,
        transparent: true,
        depthWrite: false,
        blending: add ? T.AdditiveBlending : T.NormalBlending
      })
    const attach = <O extends T.Object3D>(obj: O, name: string, order: number) => {
      obj.name = name
      obj.frustumCulled = false
      obj.renderOrder = order
      g.add(obj)
      return obj
    }
    const mesh = (geo: T.BufferGeometry, shader: T.Material, name: string, order = 5) =>
      attach(new T.Mesh(geo, shader), name, order)
    const instanced = (geo: T.BufferGeometry, mat: T.Material, count: number, name: string, order = 6) => {
      const pack = attach(new T.InstancedMesh(geo, mat, count), name, order)
      pack.instanceMatrix.setUsage(T.DynamicDrawUsage)
      return pack
    }
    const motes = (motion: keyof typeof flights) =>
      attach(new T.Points(cloud, material(glitter, true, particleVertex(motion))), motion, 8)
    const field = (body: string, steps = 16) => {
      const geo = new T.PlaneGeometry(2, 2, steps, steps).rotateX(-Math.PI / 2)
      ;(geo.getAttribute('position') as T.BufferAttribute).setUsage(T.DynamicDrawUsage)
      slot.field = attach(new T.Mesh(geo, material(body)), 'ground-engraving', 3)
    }

    if (type === 'sword_judgment') {
      const metal = judgmentSwordMaterial(slot.age, slot.tint, slot.accent)
      slot.instances = instanced(bronzeSword, metal, 8, 'inner-swords')
      slot.outerSwords = instanced(bronzeSword, metal, 8, 'outer-swords')
      slot.cometTails = instanced(cometGeo, material(comet, true), 16, 'comet-tails', 7)
      slot.impacts = instanced(groundDisc, material(impact, true), 16, 'sword-strikes', 4)
      const beat = new T.Color()
      for (let i = 0; i < 16; i++) slot.impacts.setColorAt(i, beat.setRGB(departure(i) + flightTime, 0, 0))
      field(judgmentField, 32)
      const shaft = material(pillarLight, true)
      shaft.defines.PILLAR = 1
      slot.pillar = mesh(pillarGeo, shaft, 'heaven-pillar', 7)
      slot.parts.push(mesh(wind, material(gale), 'compass-gale'), motes('pillar'), motes('goldDust'))
    } else if (type === 'frost_nova') {
      const mat = material(facets)
      slot.frostBlades = instanced(sword, mat, 10, 'ice-swords')
      slot.instances = instanced(crystal, mat, 32, 'ice-shards')
      field(frostField, 24)
      slot.parts.push(mesh(wind, material(gale), 'cold-front'), motes('frost'))
    } else if (type === 'arc' || type === 'thunder_chain') {
      const sky = type === 'thunder_chain'
      slot.parts.push(mesh(bolt, material(lightning, true, boltVertex(sky)), sky ? 'sky-bolt' : 'chest-arc', 7))
      if (sky) {
        field(thunderField)
        slot.parts.push(motes('sparks'))
      }
    } else if (type === 'wave_triple' || type === 'phantom_clone') {
      const waves = type === 'wave_triple',
        ink = material(inkWake),
        light = material(crescent, true)
      for (let i = 0; i < (waves ? 3 : 2); i++) {
        const track = new T.Group()
        const geo = waves ? waveFront : fan
        const under = mesh(geo, ink, 'ink-wake', 4)
        under.position.set(0, -0.068, -0.16)
        under.scale.set(1.035, 1.13, 1.1)
        track.add(under, mesh(geo, light, 'cutting-edge', 6))
        if (waves) track.add(motes('snow'))
        slot.parts.push(track)
        g.add(track)
      }
      field(waves ? waveField : phantomField)
      if (!waves) {
        slot.parts.push(
          motes('sparks'),
          mesh(bolt, material(lightning, true, boltVertex(false)), 'echo-discharge', 7)
        )
        slot.end.set(1.65, 1.03, 0.62)
      }
    } else if (type === 'vortex_pull') {
      field(vortexField)
      slot.parts.push(mesh(orb, material(singularity), 'obsidian'), motes('vortex'))
      const blade = material(gale)
      for (let i = 0; i < 3; i++) slot.parts.push(mesh(wind, blade, 'infall'))
      slot.parts.push(mesh(wind, material(gale, true), 'outburst', 7))
    } else if (type === 'meteor_cleave') {
      field(meteorField, 24)
      const moltenVertex = vertex.replace(
        'vec4 p=vec4(position,1.);',
        'vec4 p=vec4(position*(1.+.08*sin(position.y*11.+position.x*7.)+.05*sin(position.z*17.)),1.);'
      )
      slot.parts.push(
        mesh(bronzeSword, judgmentSwordMaterial(slot.age, slot.tint, slot.accent), 'meteor-sword', 6),
        mesh(orb, material(fireball, false, moltenVertex), 'molten-crown'),
        mesh(cometGeo, material(comet, true), 'fire-tail', 7),
        mesh(wind, material(flameRing), 'fire-front'),
        motes('embers'),
        mesh(cometGeo, material(flame, true), 'mantle', 7),
        motes('cinders')
      )
    }
    if (type !== 'sword_judgment' && type !== 'perfectDodge' && type !== 'arc') {
      slot.castSeal = mesh(groundDisc, material(castSeal, true), 'cast-seal', 4)
    }
    g.visible = false
    this.root.add(g)
    return slot
  }

  prepareEchoes(figure?: Figure) {
    if (!figure?.external) return
    for (const type of ['phantom_clone', 'perfectDodge'])
      for (const slot of this.pools.get(type)!) {
        if (slot.ghost) continue
        const copy = figure.afterimage()
        if (!copy) continue
        const dodge = type === 'perfectDodge'
        const mat = new T.MeshStandardMaterial({
          color: 0x24222c,
          emissive: dodge ? 0x49331f : 0x000000,
          transparent: true,
          opacity: dodge ? 0.58 : 0.6,
          roughness: dodge ? 0.8 : 0.69,
          depthWrite: false
        })
        if (dodge) mat.defines = { ...mat.defines, DODGE_ECHO: 1 }
        mat.onBeforeCompile = (s) => {
          s.uniforms.echoInk = { value: slot.tint }
          s.uniforms.echoEdge = { value: slot.accent }
          s.uniforms.echoAge = slot.age
          s.fragmentShader =
            bladeRadiance +
            'uniform vec3 echoInk,echoEdge;uniform float echoAge;\n' +
            s.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
              float edge=1.-abs(dot(normalize(normal),normalize(vViewPosition)));
              #ifdef DODGE_ECHO
                outgoingLight+=vec3(.93,.57,.20)*pow(edge,2.2);
              #else
                float rim=pow(edge,2.65);
                float charge=pow(.5+.5*sin(vViewPosition.y*35.+vViewPosition.x*13.-echoAge*30.),6.);
                outgoingLight=outgoingLight*.40+echoInk*(.16+.34*rim)+(echoEdge*1.9+vec3(.26,.31,.46))*rim*(1.+charge);
              #endif
              outgoingLight=bladeRadiance(outgoingLight);
              #include <opaque_fragment>`
            )
        }
        const bones: Ghost['bones'] = []
        copy.image.traverse((node) => {
          if (node instanceof T.Mesh) {
            node.material = mat
            if (!dodge) node.renderOrder = 5
          }
          if (node instanceof T.Points || node instanceof T.Sprite) node.visible = false
          if (node instanceof T.Bone) {
            const source = figure.external!.getObjectByName(node.name)
            if (source) bones.push([source, node])
          }
        })
        copy.mat.dispose()
        const ghost: Ghost = { image: copy.image, bones, material: mat }
        if (type === 'phantom_clone') {
          const clip = figure.animator?.actions.get('slash_left')?.getClip()
          if (clip) {
            ghost.mixer = new T.AnimationMixer(copy.image)
            ghost.action = ghost.mixer.clipAction(clip).play()
            ghost.action.paused = true
          }
        }
        slot.ghost = ghost
        slot.root.add(copy.image)
      }
  }
  clear() {
    this.rollFrame = -1
    for (const slots of this.pools.values())
      for (const s of slots) {
        s.id = -1
        s.seen = s.root.visible = false
      }
  }
  begin(s: World) {
    for (const slots of this.pools.values()) for (const slot of slots) slot.seen = false
    if (s.roll && s.roll.frame !== this.rollFrame) {
      this.rollFrame = s.roll.frame
      const ghost = this.pools.get('perfectDodge')![0].ghost
      if (ghost)
        for (const [source, dest] of ghost.bones) {
          dest.position.copy(source.position)
          dest.quaternion.copy(source.quaternion)
        }
    }
  }
  end() {
    for (const slots of this.pools.values())
      for (const s of slots) {
        s.root.visible = s.seen
        if (!s.seen) s.id = -1
      }
  }
  evidence() {
    return {
      slots: this.root.children.length,
      active: this.root.children.filter((p) => p.visible).length,
      swords: this.pools.get('sword_judgment')![0].instances!.count
    }
  }

  private judgment(slot: Slot, e: Effect, u: number) {
    const visualRadius = Math.max(7.6, e.size * 1.86)
    const g = slot.root,
      [storm, stars, dust] = slot.parts
    const placed = fitField(slot.field!, g, visualRadius)
    const expand = 0.12 + 0.88 * smooth(u / 0.22)
    storm.scale.set(visualRadius * expand, 0.86 + 0.32 * Math.sin(u * Math.PI), visualRadius * expand)
    storm.rotation.y = -u * 4.8
    storm.position.y = 0.1
    slot.pillar!.scale.y = smooth((u - 0.07) / 0.16)
    slot.pillar!.visible = u > 0.07 && u < 0.87
    stars.visible = u > 0.1 && u < 0.82
    dust.visible = u > 0.63
    dust.scale.set(visualRadius, 1, visualRadius)

    const obj = this.object
    for (let i = 0; i < 16; i++) {
      const outer = i >= 8,
        pack = outer ? slot.outerSwords! : slot.instances!
      const index = i % 8,
        theta = ((index + (outer ? 0.5 : 0)) * tau) / 8
      const r = (outer ? 0.88 : 0.56) * visualRadius,
        x = Math.sin(theta) * r,
        z = Math.cos(theta) * r
      const yaw = theta + 0.33,
        tilt = T.MathUtils.degToRad(24 + ((i * 7) % 13) * 0.5)
      const dx = Math.sin(yaw) * Math.sin(tilt),
        dy = Math.cos(tilt),
        dz = Math.cos(yaw) * Math.sin(tilt)
      const wx = e.x + Math.sin(theta + e.angle) * r,
        wz = e.z + Math.cos(theta + e.angle) * r
      const surface = groundY(wx, wz) - g.position.y
      const beat = u - departure(i),
        fall = clamp(beat / flightTime),
        landed = Math.max(0, beat - flightTime)
      const h = (7.0 * (1 - fall * fall)) / dy
      const size = (outer ? 1.59 : 1.88) + 0.13 * Math.sin(i * 5.4)
      const quake = 0.06 * Math.sin(landed * 200) * Math.exp(-landed * 30)
      obj.rotation.set(tilt, yaw, 0, 'YXZ')
      obj.rotateY(0.42 + i * 1.7)
      point.set(x, surface - 0.13 + quake, z).addScaledVector(normal.set(dx, dy, dz), h + size)
      obj.position.copy(point)
      if (beat < 0) obj.scale.setScalar(0)
      else obj.scale.set(size * 1.36, size, size * 1.32)
      obj.updateMatrix()
      pack.setMatrixAt(index, obj.matrix)

      const trail = smooth(beat / 0.042) * (1 - smooth(landed / 0.095))
      obj.position.addScaledVector(normal, size * 0.46)
      obj.scale.set(trail, trail, trail)
      obj.updateMatrix()
      slot.cometTails!.setMatrixAt(i, obj.matrix)

      // The impact patch lies on the local tangent plane of the same actual terrain as the tip.
      if (placed) {
        obj.position.set(x, surface + 0.095, z)
        this.tangent(obj, wx, wz, e.angle)
        obj.scale.setScalar(1.05 + 0.17 * Math.cos(i))
        obj.updateMatrix()
        slot.impacts!.setMatrixAt(i, obj.matrix)
      }
    }
    slot.instances!.instanceMatrix.needsUpdate = true
    slot.outerSwords!.instanceMatrix.needsUpdate = true
    slot.cometTails!.instanceMatrix.needsUpdate = true
    if (placed) slot.impacts!.instanceMatrix.needsUpdate = true
  }

  private tangent(obj: T.Object3D, x: number, z: number, yaw: number) {
    const nx = (groundY(x - 0.14, z) - groundY(x + 0.14, z)) / 0.28
    const nz = (groundY(x, z - 0.14) - groundY(x, z + 0.14)) / 0.28
    normal.set(nx * Math.cos(yaw) - nz * Math.sin(yaw), 1, nx * Math.sin(yaw) + nz * Math.cos(yaw)).normalize()
    obj.quaternion.setFromUnitVectors(up, normal)
  }

  private frost(slot: Slot, e: Effect, u: number, radius: number) {
    const obj = this.object,
      g = slot.root
    fitField(slot.field!, g, radius)
    for (let i = 0; i < 42; i++) {
      const ring = i < 10 ? 0 : i < 24 ? 1 : 2
      const number = ring === 0 ? 10 : ring === 1 ? 14 : 18
      const seed = ((i * 37 + 11) % 53) / 53
      const theta = ((i + 0.31 * ring + seed * 0.19) * tau) / number
      const r = radius * (0.3 + 0.275 * ring + (seed - 0.5) * 0.095)
      const x = r * Math.sin(theta),
        z = r * Math.cos(theta)
      const grow = smooth((u - 0.018 - ring * 0.052 - seed * 0.053) / 0.21)
      const shatter = smooth((u - 0.59 - seed * 0.15) / 0.23)
      const size = (0.85 + 0.75 * seed) * (1 - 0.2 * ring)
      const y = groundY(e.x + r * Math.sin(theta + e.angle), e.z + r * Math.cos(theta + e.angle)) - g.position.y
      const scale = grow * (1 - shatter) * size
      obj.position.set(x, y - 0.06 + shatter * (0.26 + 0.62 * seed), z)
      obj.rotation.set(0.13 + 0.14 * ring + 0.23 * seed + 0.3 * shatter, theta, 0, 'YXZ')
      if (!ring) {
        obj.rotateX(Math.PI)
        obj.scale.set(2.6 * scale, 1.35 * scale, 1.8 * scale)
        obj.translateY(-0.65 * scale)
      } else obj.scale.set(0.98 * scale, (1.19 + 0.35 * seed) * scale, scale)
      obj.updateMatrix()
      const pack = ring ? slot.instances! : slot.frostBlades!
      pack.setMatrixAt(ring ? i - 10 : i, obj.matrix)
    }
    slot.instances!.instanceMatrix.needsUpdate = true
    slot.frostBlades!.instanceMatrix.needsUpdate = true
    const r = radius * (0.18 + 0.84 * smooth(u / 0.44))
    slot.parts[0].scale.set(r, 0.38 * (1 - smooth((u - 0.32) / 0.34)), r)
    slot.parts[0].rotation.y = -u * 2.8
    slot.parts[0].visible = u < 0.67
    slot.parts[1].scale.set(radius, 1, radius)
    slot.parts[1].visible = u > 0.46
  }

  draw(e: Effect, s: World) {
    const slots = this.pools.get(e.type)
    if (!slots) return false
    let slot: Slot | undefined
    for (const item of slots) {
      if (item.id === e.id) {
        slot = item
        break
      }
      if (!slot && item.id < 0) slot = item
    }
    if (!slot) return true
    if (slot.id !== e.id) {
      slot.id = e.id
      slot.castPoint.set(s.player.x, s.player.z)
      // Chain links in older replays only carry hue. Recover the secondary ink from their parent cast.
      const parent =
        e.type === 'arc' && e.secondaryHue === undefined
          ? s.effects.find((fx) => fx.type === 'thunder_chain' && fx.owner === e.owner && fx.hue === e.hue)
          : undefined
      if (e.type === 'sword_judgment') {
        slot.tint.setHex(0xee922e)
        slot.accent.setHex(0xffdc89)
      } else {
        slot.tint.setHSL(e.hue / 360, 0.78, 0.62, T.SRGBColorSpace)
        slot.accent.setHSL(
          (e.secondaryHue ?? parent?.secondaryHue ?? e.hue + 20) / 360,
          0.76,
          0.76,
          T.SRGBColorSpace
        )
      }
    }
    slot.seen = true
    const u = clamp(e.age / e.life),
      radius = Math.max(0.1, e.size)
    const g = slot.root,
      parts = slot.parts
    slot.age.value = u
    g.position.set(e.x, groundY(e.x, e.z) + 0.083, e.z)
    g.rotation.set(0, e.angle, 0)
    if (e.type === 'sword_judgment') {
      this.judgment(slot, e, u)
    } else if (e.type === 'frost_nova') {
      this.frost(slot, e, u, radius)
    } else if (e.type === 'arc' || e.type === 'thunder_chain') {
      g.rotation.y = 0
      const to = s.enemies.find((a) => a.id === e.target)
      if (e.type === 'arc') {
        const from = e.source === s.player.id ? s.player : s.enemies.find((a) => a.id === e.source)
        const x = from?.x ?? e.x,
          z = from?.z ?? e.z
        const ex = to?.x ?? e.x2 ?? e.x,
          ez = to?.z ?? e.z2 ?? e.z
        g.position.set(x, groundY(x, z) + (from?.y ?? 0) + 1.12, z)
        slot.end.set(ex - x, groundY(ex, ez) + (to?.y ?? 0) + 1.12 - g.position.y, ez - z)
      } else {
        const x = to?.x ?? e.x,
          z = to?.z ?? e.z
        g.position.set(x, groundY(x, z) + 0.085, z)
        parts[0].position.set(-0.55, 8.8, 0.26)
        slot.end.set(0.55, -8.66, -0.26)
        parts[0].visible = u < 0.92
        fitField(slot.field!, g, Math.min(radius, 0.9 + radius * 0.49))
      }
    } else if (e.type === 'wave_triple') {
      fitField(slot.field!, g, 2.1, radius * 0.55, radius * 0.5)
      for (let i = 0; i < 3; i++) {
        const k = (u - i * 0.18) / 0.64,
          wave = parts[i]
        wave.visible = k >= 0 && k < 1
        if (!wave.visible) continue
        const distance = 0.12 + k * radius,
          size = 1.8 + 0.6 * k
        const lift = groundY(e.x + Math.sin(e.angle) * distance, e.z + Math.cos(e.angle) * distance) - g.position.y
        wave.position.set(0, lift + 0.54 + 0.44 * Math.sin(k * Math.PI) + 0.15 * i, distance)
        wave.rotation.set(-0.15 + 0.09 * i, 0.06 * (i - 1), i === 1 ? 0.29 : -0.26 + 0.075 * i)
        wave.scale.set(size, 0.91 + 0.22 * Math.sin(k * Math.PI), 1.04)
      }
    } else if (e.type === 'phantom_clone' || e.type === 'perfectDodge') {
      const phantom = e.type === 'phantom_clone'
      if (slot.ghost) {
        const ghost = slot.ghost
        ghost.image.position.set(phantom ? -1.02 - 0.33 * smooth(u / 0.44) : 0, -0.08, phantom ? 0.31 * u : 0)
        ghost.material.opacity = phantom ? 0.82 * (1 - smooth((u - 0.46) / 0.54)) : 0.54 * (1 - smooth((u - 0.4) / 0.6))
        if (ghost.action && ghost.mixer) {
          ghost.action.time = smooth(Math.min(1, u * 1.25)) * ghost.action.getClip().duration
          ghost.mixer.update(0)
        }
      }
      if (phantom) {
        fitField(slot.field!, g, 2.45)
        parts[3].position.set(-1.47, 0.88, 0.18)
        parts[3].visible = u > 0.35 && u < 0.7
        for (let i = 0; i < 2; i++) {
          const k = smooth((u - 0.1 - i * 0.12) / 0.42),
            edge = parts[i]
          edge.visible = k > 0 && u < 0.94
          edge.position.set(-0.65 + 0.35 * i, 1.02, 0.44)
          edge.rotation.set(0.12, (k - 0.55) * (i ? -1.65 : 1.65), i ? -0.86 : 0.86, 'YXZ')
          edge.scale.setScalar((1.25 + 0.91 * k) * smooth(k / 0.32) * (1 - smooth((u - 0.72) / 0.24)))
        }
      }
    } else if (e.type === 'vortex_pull') {
      fitField(slot.field!, g, radius)
      const pull = smooth((u - 0.12) / 0.56),
        collapse = 1 - 0.82 * pull
      parts[0].position.y = 0.9
      parts[0].scale.setScalar((0.87 + 0.12 * Math.sin(u * 12)) * (1 - smooth((u - 0.64) / 0.14)))
      parts[1].scale.set(radius, 1.35, radius)
      for (let i = 0; i < 3; i++) {
        const ribbon = parts[i + 2],
          r = radius * (0.42 + 0.24 * i) * collapse
        ribbon.position.y = 0.13 + 0.22 * i
        ribbon.rotation.set(0.14 + i * 0.055, -u * (5.3 + i * 0.85) + i * 1.5, 0.1 - i * 0.11, 'YXZ')
        ribbon.scale.set(r, 0.72 + 0.27 * i, r)
        ribbon.visible = u < 0.78
      }
      const burst = smooth((u - 0.65) / 0.32),
        out = parts[5]
      out.visible = u > 0.65 && u < 0.99
      out.scale.set(radius * burst, (1 - burst) * 1.3, radius * burst)
      out.rotation.y = 1.4 - u * 3
    } else if (e.type === 'meteor_cleave') {
      fitField(slot.field!, g, radius)
      const fall = clamp(u / 0.42) ** 1.65,
        r = 7.6 * (1 - fall)
      const dx = -0.46,
        dz = -0.31,
        dy = Math.sqrt(1 - dx * dx - dz * dz)
      const blade = parts[0],
        ball = parts[1],
        tail = parts[2]
      normal.set(dx, dy, dz)
      blade.quaternion.setFromUnitVectors(up, normal)
      blade.rotateY(0.57)
      blade.scale.set(2.87, 2.12, 2.45)
      blade.position.set(0, -0.23, 0).addScaledVector(normal, r + 2.12)
      ball.position.copy(blade.position).addScaledVector(normal, -1.17)
      ball.scale.setScalar((0.7 + 0.08 * Math.cos(u * 27)) * (1 - smooth((u - 0.41) / 0.18)))
      ball.rotation.set(u * 4, u * 5, u * 3)
      tail.position.copy(blade.position).addScaledVector(normal, 0.78)
      tail.quaternion.copy(blade.quaternion)
      const glow = 1 - smooth((u - 0.39) / 0.18)
      tail.scale.set(2.5 * glow, 1.55 * glow, 2.5 * glow)
      parts[5].position.copy(ball.position).addScaledVector(normal, -0.26)
      parts[5].quaternion.copy(blade.quaternion)
      parts[5].scale.set(3.0 * glow, 1.26 * glow, 3.0 * glow)
      parts[6].position.copy(ball.position)
      parts[6].quaternion.copy(blade.quaternion)
      parts[6].visible = u < 0.54
      const blast = smooth((u - 0.39) / 0.42),
        front = parts[3]
      front.visible = u > 0.39 && u < 0.9
      front.scale.set(radius * blast, (1 - blast) * 1.64, radius * blast)
      front.rotation.y = -u * 3.5
      parts[4].scale.set(radius, 1, radius)
      parts[4].visible = u > 0.39
    }
    if (slot.castSeal) {
      const seal = slot.castSeal,
        x = slot.castPoint.x,
        z = slot.castPoint.y
      const dx = x - g.position.x,
        dz = z - g.position.z,
        yaw = g.rotation.y
      seal.position.set(
        dx * Math.cos(yaw) - dz * Math.sin(yaw),
        groundY(x, z) - g.position.y + 0.107,
        dx * Math.sin(yaw) + dz * Math.cos(yaw)
      )
      this.tangent(seal, x, z, yaw)
      seal.scale.setScalar(1.32)
      seal.visible = u < 0.47
    }
    return true
  }
}
