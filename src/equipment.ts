import * as T from 'three'
import type { Kind } from './types'

const noiseGLSL = `float hash(vec2 p){return fract(sin(dot(p,vec2(71.67,153.62)))*43271.81);}
float n(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);}`
export const spiritClock = { value: 0 }
function ribbons(count: number, length: number, width: number, fire = false) {
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (let j = 0; j < count; j++) {
    const start = points.length / 3
    for (let k = 0; k <= 18; k++) {
      const t = k / 18,
        a = j * 2.399 + t * (fire ? 0.9 : 3.04),
        spread = width * (0.3 + 0.7 * Math.sin(t * Math.PI) ** 0.68)
      const radius = fire ? 0.077 * (1 - 0.53 * t) : width * (0.34 + 0.64 * t)
      for (const sign of [-1, 1]) {
        points.push(
          Math.cos(a) * radius + sign * spread * Math.sin(a),
          fire ? 0.23 + t * length : Math.sin(a) * radius + sign * spread * Math.cos(a),
          fire ? Math.sin(a) * radius + sign * spread * Math.cos(a) : t * length
        )
        uv.push((sign + 1) / 2, t)
      }
      if (k < 18) {
        const q = start + 2 * k
        indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  return g
}
export function bladeFlame() {
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: { clock: { value: 0 }, intensity: { value: 1 } },
    vertexShader: `varying vec2 u;uniform float clock;void main(){u=uv;vec3 p=position;p.x+=sin(u.y*13.-clock*7.+position.z*21.)*.020*u.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader:
      noiseGLSL +
      `varying vec2 u;uniform float clock,intensity;void main(){float f=n(vec2(u.x*3.+u.y*2.,u.y*5.-clock*2.));float rim=sin(u.x*3.14159)*sin(u.y*3.14159);float glow=smoothstep(.28,.87,f)*rim;gl_FragColor=vec4(mix(vec3(.83,.14,.019),vec3(1.38,.74,.20),f),glow*intensity*.55);}`
  })
  return new T.Mesh(ribbons(4, 0.77, 0.052, true), m)
}
const spiritTemplates = new Map<string, T.Group>()
export function revenantWisp(type: 'claw' | 'caster' | 'bolt') {
  const existing = spiritTemplates.get(type)
  if (existing) return existing.clone(true)
  const g = new T.Group(),
    length = type === 'bolt' ? 0.72 : type === 'caster' ? 0.49 : 0.35
  const smoke = new T.ShaderMaterial({
    uniforms: { clock: spiritClock },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `varying vec2 u;varying vec3 pos;uniform float clock;void main(){u=uv;vec3 p=position;p.x+=sin(uv.y*8.-clock*3.+p.y*12.)*.025*uv.y;p.y+=cos(uv.y*6.-clock*2.7)*.023*uv.y;pos=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader:
      noiseGLSL +
      `varying vec2 u;varying vec3 pos;uniform float clock;void main(){vec2 p=vec2(u.x*2.+pos.y*4.,u.y*3.7-clock*1.5);float f=.65*n(p)+.35*n(p*2.73);float a=pow(max(0.,sin(u.x*3.14159)),.64)*pow(max(0.,sin(u.y*3.14159)),.5)*smoothstep(.15,.81,f);float edge=exp(-abs(u.x-.39-.16*sin(u.y*12.-clock*3.))*20.);vec3 ink=mix(vec3(.067,.006,.013),vec3(.34,.018,.022),f)+vec3(.32,.057,.013)*edge;gl_FragColor=vec4(ink,a*(.76+.19*edge));}`
  })
  const blade = new T.Mesh(
    ribbons(type === 'bolt' ? 2 : type === 'claw' ? 3 : 5, length, type === 'bolt' ? 0.043 : 0.067),
    smoke
  )
  if (type === 'caster') blade.rotation.x = -0.87
  g.add(blade)
  const coords: number[] = []
  for (let i = 0; i < 26; i++) {
    const f = (n: number) => {
      const v = Math.sin(i * 107.61 + n * 17.4) * 73812.14
      return v - Math.floor(v)
    }
    coords.push((f(1) - 0.5) * 0.36, (f(2) - 0.5) * 0.3, f(3) * length)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  const embers = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms: { clock: spiritClock },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float clock;varying float a;void main(){float h=fract(position.x*107.+position.z*65.);float life=fract(h+clock*(.52+.33*h));vec3 p=position;p.y+=life*.28;p.x+=.04*sin(life*8.+h*13.);a=sin(life*3.14159);vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=clamp(10./max(1.,-m.z),1.,3.);}`,
      fragmentShader: `varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(1.30,.16,.035,a*(1.-smoothstep(.04,1.,d)));}`
    })
  )
  blade.add(embers)
  const vapor = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms: { clock: spiritClock },
      transparent: true,
      depthWrite: false,
      vertexShader: `uniform float clock;varying float seed,life;void main(){seed=fract(position.x*59.+position.z*34.);life=fract(seed+clock*(.33+seed*.17));vec3 p=position;p.z+=life*.18;p.x+=sin(life*5.+seed*6.)*.045;vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((29.+55.*seed)*(1.+life*.5)/max(1.,-mv.z),2.,29.);}`,
      fragmentShader:
        noiseGLSL +
        `varying float seed,life;uniform float clock;void main(){vec2 p=gl_PointCoord-.5;float billow=n(p*5.+seed*19.+vec2(clock*.31,life));float a=(1.-smoothstep(.06,.40+.11*billow,length(p)+.13*(.5-billow)))*sin(life*3.14159)*(.13+.23*billow);gl_FragColor=vec4(mix(vec3(.061,.005,.013),vec3(.30,.009,.021),billow),a);}`
    })
  )
  blade.add(vapor)
  spiritTemplates.set(type, g)
  return g.clone(true)
}
export function offHand(kind: Kind) {
  const g = new T.Group()
  if (kind === 'shield_guard') {
    const frame = new T.Shape()
    frame.moveTo(0, 0.63)
    frame.lineTo(0.34, 0.46)
    frame.lineTo(0.31, -0.13)
    frame.quadraticCurveTo(0.23, -0.39, 0, -0.56)
    frame.quadraticCurveTo(-0.23, -0.39, -0.31, -0.13)
    frame.lineTo(-0.34, 0.46)
    frame.closePath()
    const cast = (color: number, scale: number, z: number) => {
      const m = new T.Mesh(
        new T.ExtrudeGeometry(frame, {
          depth: 0.048,
          bevelEnabled: true,
          bevelSize: 0.019,
          bevelThickness: 0.018,
          bevelSegments: 1,
          curveSegments: 6
        }),
        new T.MeshStandardMaterial({ color, metalness: 0.73, roughness: 0.39 })
      )
      m.scale.setScalar(scale)
      m.position.z = z
      g.add(m)
    }
    cast(0xa9874c, 1, 0)
    cast(0x293344, 0.89, 0.045)
    const boss = new T.Mesh(
      new T.OctahedronGeometry(0.15),
      new T.MeshStandardMaterial({ color: 0xc9a15b, metalness: 0.8, roughness: 0.27 })
    )
    boss.scale.z = 0.54
    boss.position.z = 0.12
    g.add(boss)
  } else if (kind === 'caster') {
    g.add(revenantWisp('caster'))
  } else if (kind === 'claw' || kind === 'storm_brute') {
    g.add(revenantWisp('claw'))
    if (kind === 'storm_brute') g.scale.setScalar(1.35)
  }
  return g
}
