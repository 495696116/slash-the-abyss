import * as T from 'three'
import { perilous } from './beats'
import { metalBurst, skinContact, hitText } from './impact'
import { BladeArts } from './blade-arts'
import { Footfalls } from './footfalls'
import { MistDash } from './mist-dash'
import type { Figure } from './figures'
import { revenantWisp, spiritClock } from './equipment'
import { groundY, randomStream } from './route'
import { findAsset, texture, type AssetMap } from './library'
import type { World, Effect } from './types'

const TAU = Math.PI * 2
const vertex =
  'varying vec2 u;varying vec3 localP,viewN,viewRay;void main(){u=uv;localP=position;viewN=normalMatrix*normal;vec4 mv=modelViewMatrix*vec4(position,1.);viewRay=-mv.xyz;gl_Position=projectionMatrix*mv;}'
const white = new T.DataTexture(new Uint8Array([139, 139, 139, 255]), 1, 1)
white.needsUpdate = true
const noise = { value: white },
  inkTex = { value: white }
const common =
  'varying vec2 u;varying vec3 localP,viewN,viewRay;uniform float age,clock;uniform vec3 tint;uniform sampler2D noiseMap,inkMap;'
function shader(color: T.Color, frag: string, add = true) {
  return new T.ShaderMaterial({
    uniforms: {
      age: { value: 0 },
      clock: { value: 0 },
      tint: { value: color },
      noiseMap: noise,
      inkMap: inkTex
    },
    side: T.DoubleSide,
    depthWrite: false,
    transparent: true,
    blending: add ? T.AdditiveBlending : T.NormalBlending,
    vertexShader: vertex,
    fragmentShader: common + 'void main(){' + frag +
      'float peak=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b));gl_FragColor.rgb*=min(1.,2.6/max(.001,peak));}'
  })
}
function plane<M extends T.Material>(size: number, mat: M) {
  const m = new T.Mesh(new T.PlaneGeometry(size, size), mat)
  m.rotation.x = -Math.PI * 0.5
  m.renderOrder = 3
  return m
}
const palette = (h: number) => new T.Color().setHSL((h % 360) / 360, 0.68, 0.61, T.SRGBColorSpace)
function fan(span: number, width = 0.28) {
  const pos: number[] = [],
    uv: number[] = [],
    ix: number[] = []
  for (let i = 0; i <= 68; i++) {
    const u = i / 68,
      a = (u - 0.5) * span,
      w = Math.sin(Math.PI * u) ** 0.63
    for (let j = 0; j < 4; j++) {
      const v = j / 3,
        r = 0.74 + v * width * w,
        y = 0.21 + 0.27 * Math.sin(a + 0.52) + 0.05 * Math.sin(v * Math.PI) * w
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r)
      uv.push(u, v)
      if (i < 68 && j < 3) {
        const n = i * 4 + j
        ix.push(n, n + 1, n + 4, n + 1, n + 5, n + 4)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  return g
}
const arcGeo = fan(3.95),
  fineArc = fan(3.65, 0.145)
const crescent = `float lead=min(1.,age*3.6+.69);float band=(1.-smoothstep(lead-.05,lead+.02,u.x))*smoothstep(max(-.1,lead-.93),lead-.40,u.x);
float er=texture2D(noiseMap,vec2(u.x*2.7-clock*.55,u.y*.79)).r;
float ridges=texture2D(inkMap,vec2(u.x*1.6-clock*.45,u.y)).r;
float grain=.5+.5*sin(u.y*70.+u.x*19.-clock*20.+er*5.);
float edge=exp(-abs(u.y-.89)*16.);float body=.17+.36*grain+.48*ridges;
float dissolve=smoothstep(age*.84-.16,age*.84+.13,er*.59+.21+.32*u.y);
gl_FragColor=vec4(mix(tint*(body+.45),vec3(2.05,1.72,1.22),max(edge,.68*smoothstep(lead-.31,lead,u.x))),band*dissolve*(1.-smoothstep(.50,1.,age))*(.17+.67*u.y));`
const inkArc = `float e=texture2D(noiseMap,vec2(u.x*2.3,u.y)).r;float sweep=smoothstep(u.x-.07,u.x+.11,age*3.2+.63);
gl_FragColor=vec4(.071,.009,.023,sweep*(1.-age)*(.23+e*.62)*sin(3.14159*u.y));`
const glyph = `vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);float spin=clock*.56;
float rings=exp(-abs(r-.88)*105.)+.63*exp(-abs(r-.81)*144.)+.72*exp(-abs(r-.56)*112.);
float runeA=mod(a+spin+3.14159,.523599)-.2618;vec2 g=vec2(runeA*2.1,(r-.69)*5.);
float stem=exp(-abs(g.x+.12)*39.)*step(abs(g.y),.43);
float prism=exp(-abs(abs(g.x)+abs(g.y*.62)-.205)*49.);
float arm=exp(-abs(g.y+g.x*.58-.20)*33.)*step(abs(g.x),.19);
float teeth=pow(max(0.,cos((a-spin*.64)*40.)),12.)*smoothstep(.88,.91,r)*(1.-smoothstep(.94,.98,r));
float star=exp(-abs(r-(.41+.11*cos((a-spin)*6.)))*86.);
float shock=exp(-abs(r-fract(age*1.9))*(36.+64.*age))*(1.-age);
float q=(rings+teeth+star+stem+prism+arm+shock*.7)*smoothstep(0.,.09,age)*(1.-smoothstep(.65,1.,age))*step(r,1.);
gl_FragColor=vec4(mix(tint,vec3(1.92,1.60,.96),clamp(q-.38,0.,1.)),clamp(q,0.,1.));`
const beamFrag = `float az=.40+.6*pow(abs(sin(u.x*12.566+clock*.26)),4.);
float face=abs(dot(normalize(viewN),normalize(viewRay)));float f=pow(1.-u.y,1.58)*az*pow(smoothstep(0.,.96,face),1.8);gl_FragColor=vec4(tint*(.8+f*.84),f*(1.-age)*.55);`
const lootColumn = `
  float face=max(0.,dot(normalize(viewN),normalize(viewRay)));
  float grain=texture2D(noiseMap,fract(vec2(u.x*2.+u.y*.32,u.y*.94-clock*.24))).r;
  float silk=pow(.5+.5*cos(u.x*37.7+grain*3.4-u.y*7.+clock*2.),3.);
  float veil=pow(face,1.7)*pow(1.-u.y,.78)*smoothstep(.01,.13,u.y);
  gl_FragColor=vec4(tint*(.67+.37*grain+.48*silk),age*veil);`
const lootCircles = `
  vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);
  float pulse=fract(clock*.67),breathe=.77+.20*cos(clock*3.2);
  float inner=exp(-abs(r-.39)*88.)*breathe;
  float outer=exp(-abs(r-.65)*100.)*(.53+.24*cos(4.*a-clock));
  float ripple=exp(-abs(r-.45-.49*pulse)*65.)*(1.-pulse);
  float pool=exp(-r*r*5.)*.22;
  gl_FragColor=vec4(tint,age*(inner*.91+outer+ripple*.59+pool));`
const lootStar = `
  vec2 p=(u-.5)*2.;float r=length(p);
  float rays=exp(-abs(p.x)*61.-abs(p.y)*3.4)+exp(-abs(p.y)*72.-abs(p.x)*4.2);
  float core=exp(-r*23.),glow=exp(-r*r*9.);
  gl_FragColor=vec4(mix(tint,vec3(2.1,1.9,1.45),core),age*min(1.,core+rays*.70+glow*.19)*(1.-smoothstep(.66,1.,r)));`
const lootWake = `
  float edge=abs(u.x-.5)*2., silk=exp(-edge*edge*2.8);
  float spine=exp(-abs(u.x-.49-.06*sin(u.y*8.))*25.);
  gl_FragColor=vec4(mix(tint,vec3(2.2,1.83,1.12),spine*.84),
    pow(u.y,.80)*(1.-smoothstep(.50,1.,edge))*(.70*silk+.30*spine));`
function alignToStone(mark: T.Object3D, x: number, z: number) {
  const normal = new T.Vector3(groundY(x - .25, z) - groundY(x + .25, z), .5,
    groundY(x, z - .25) - groundY(x, z + .25)).normalize()
  mark.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), normal)
}
function beam(radius: number, h: number, mat: T.Material) {
  const mesh = new T.Mesh(new T.CylinderGeometry(radius * 0.65, radius, h, 14, 1, true), mat)
  mesh.position.y = h * 0.5
  mesh.renderOrder = 4
  return mesh
}
function flyingBlade() {
  const geo = new T.BufferGeometry(),
    v = [0, -1, 0, -0.095, 0.34, 0, 0, 0.34, 0.044, 0.095, 0.34, 0, 0, 0.34, -0.044, 0, 0.45, 0],
    ix = [0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4, 1, 2, 5, 2, 3, 5, 3, 4, 5, 4, 1, 5]
  function diamond(x: number, y: number, rx: number, ry: number, rz: number) {
    const n = v.length / 3
    v.push(x - rx, y, 0, x, y - ry, 0, x + rx, y, 0, x, y + ry, 0, x, y, rz, x, y, -rz)
    for (let i = 0; i < 4; i++) ix.push(n + i, n + ((i + 1) % 4), n + 4, n + ((i + 1) % 4), n + i, n + 5)
  }
  diamond(0, 0.4, 0.21, 0.055, 0.052)
  diamond(0, 0.57, 0.029, 0.17, 0.031)
  diamond(0, 0.744, 0.048, 0.057, 0.038)
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3))
  geo.setIndex(ix)
  geo.computeVertexNormals()
  return geo
}
const swordGeo = flyingBlade()
const slashes = new Set(['slash', 'heavySlash', 'execute', 'enemySlash'])
interface Visual {
  root: T.Group
  mist?: MistDash
  air?: T.Mesh
  label?: T.Sprite
  ghosts?: T.MeshBasicMaterial[]
  contact?: { skinned: boolean; point: number[]; tangent: number[]; sparks: number }
  mats: T.ShaderMaterial[]
  swords?: T.InstancedMesh
  tails?: T.InstancedMesh
  seeds?: number[]
  trail?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
}
interface DropVisual extends Visual {
  item: T.Group
  modelScale: number
  beacon: T.Group
  glint: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
}
export class Effects {
  root = new T.Group()
  readonly arts = new BladeArts(swordGeo, arcGeo)
  private footfalls = new Footfalls()
  private used = new Set<number>()
  private active = new Map<number, Visual>()
  private drops = new Map<number, DropVisual>()
  private warnings = new Map<string, ReturnType<Effects['warning']>>()
  readonly airPulse = new T.Vector4(0, 0, 0, 0)
  private projected = new T.Vector3()
  private projectiles = new Map<number, T.Group>()
  private models: Map<string, T.Object3D> = new Map()
  private object = new T.Object3D()
  private readonly flightCurve = new T.QuadraticBezierCurve3()
  private readonly ribbonPoint = new T.Vector3()
  private readonly ribbonSide = new T.Vector3()
  private readonly ribbonEye = new T.Vector3()
  private puffGeo = new T.BufferGeometry()
  constructor() {
    this.root.add(this.arts.root, this.footfalls.root)
    const rd = randomStream(4791),
      xyz: number[] = []
    for (let i = 0; i < 22; i++) xyz.push((rd() - 0.5) * 0.7, rd() * 0.65, (rd() - 0.5) * 0.7)
    this.puffGeo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  }
  async load(map: AssetMap, models: Map<string, T.Object3D>) {
    this.models = models
    await Promise.all(
      [
        [noise, /noise.*erosion/],
        [inkTex, /ink.*streak/]
      ].map(async (pair) => {
        const [uniform, re] = pair as [{ value: T.Texture }, RegExp],
          url = findAsset(map, re)
        if (url) uniform.value = await texture(url)
      })
    )
  }
  clear() {
    this.arts.clear()
    for (const pool of [this.active, this.drops]) {
      for (const x of pool.values()) this.release(x)
      pool.clear()
    }
  }
  impactEvidence(id: number) {
    return this.active.get(id)?.contact
  }
  private mistFor(e: Effect) {
    const existing = this.active.get(e.id)?.mist
    if (existing) return existing
    const mist = new MistDash(e, noise, this.puffGeo)
    this.root.add(mist.root)
    this.active.set(e.id, { root: mist.root, mist, mats: [] })
    return mist
  }
  captureTakeoff(s: World, hero?: Figure) {
    if (!hero?.external || s.ruleset !== '2.0' || s.player.mode !== 'dodge') return
    const age = s.roll ? s.frame - s.roll.frame : s.player.age
    const e = s.effects.find(fx => fx.type === 'dodge' && fx.age === age && !this.active.has(fx.id))
    if (e && Math.hypot(hero.root.position.x - e.x, hero.root.position.z - e.z) < .8)
      this.mistFor(e).captureOrigin(e, hero)
  }
  private release(v: Visual) {
    if (v.mist) { v.mist.dispose(); return }
    v.label?.material.dispose()
    v.ghosts?.forEach((m) => m.dispose())
    if (v.trail) {
      v.trail.removeFromParent()
      v.trail.geometry.dispose()
      v.trail.material.dispose()
    }
    v.root.removeFromParent()
    for (const m of v.mats) m.dispose()
    v.root.traverse((o) => {
      if (v.ghosts && o instanceof T.SkinnedMesh) o.skeleton.dispose()
      if (
        o instanceof T.Mesh &&
        !o.userData.sharedGeometry &&
        o.geometry !== arcGeo &&
        o.geometry !== fineArc &&
        o.geometry !== swordGeo
      )
        o.geometry.dispose()
      if (o instanceof T.InstancedMesh) o.dispose()
    })
  }
  private create(e: Effect, figures: Map<string, Figure>): Visual {
    const v: Visual = { root: new T.Group(), mats: [] },
      g = v.root,
      c = palette(e.hue)
    const mat = (code: string, add = true) => {
      const m = shader(c, code, add)
      v.mats.push(m)
      return m
    }
    if (e.type === 'lootLanded') {
      const ring = plane(e.hue === 43 ? 3.05 : 1.86, mat(`
        vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);
        float radius=.07+.85*(1.-pow(1.-age,2.4));
        float ring=exp(-abs(r-radius)*64.)+.41*exp(-abs(r-radius*.81)*85.);
        float flecks=pow(.5+.5*cos(12.*a),16.)*exp(-abs(r-radius*1.07)*29.);
        gl_FragColor=vec4(tint*1.6,(ring+.68*flecks)*(1.-age));`))
      alignToStone(ring, e.x, e.z)
      g.add(ring)
    } else if (e.type === 'pickup') {
      const halo = new T.Mesh(new T.PlaneGeometry(1.55, 1.55), mat(`
        vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);
        float rim=exp(-abs(r-.08-.75*age)*49.);
        float motes=pow(.5+.5*cos(7.*a),17.)*exp(-abs(r-.13-.86*age)*29.);
        gl_FragColor=vec4(mix(tint*1.5,vec3(1.92,1.73,1.23),exp(-r*13.)),
          (rim+.65*motes+.46*exp(-r*7.))*(1.-age));`))
      halo.renderOrder = 6
      g.add(halo)
    } else if (e.type === 'executionSeal') {
      g.add(plane(e.size * 2, mat(glyph)))
    } else if (e.type === 'bladeImpact' || e.type === 'clash' || (e.type === 'parry' && e.emphasis)) {
      const burst = metalBurst(e)
      const side = e.cut === 2 ? -1 : 1
      const tangent = new T.Vector3(Math.cos(e.angle) * side, e.emphasis === 'heavy' ? -0.86 : 0.12, -Math.sin(e.angle) * side)
      const travel = figures.get(e.source || '')?.bladeTravel
      if (travel && travel.lengthSq() > 0.0001) tangent.copy(travel)
      tangent.normalize()
      const local = tangent.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, -e.angle)
      const turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(side, 0, 0), local)
      const velocities = burst.mesh.geometry.getAttribute('velocity')
      const velocity = new T.Vector3()
      for (let i = 0; i < velocities.count; i++) {
        velocity.fromBufferAttribute(velocities, i).applyQuaternion(turn)
        velocities.setXYZ(i, velocity.x, velocity.y, velocity.z)
      }
      g.add(burst.mesh)
      v.mats.push(burst.mesh.material)
      const ring = new T.Mesh(
        new T.PlaneGeometry(2.75, 2.75),
        mat(`vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);
        float n=texture2D(noiseMap,vec2(a*.31+clock*.2,r)).r;
        float ring=exp(-abs(r-.035-min(.91,age*2.35)-.023*(n-.5))*85.);
        float cross=exp(-abs(p.x+p.y*.82)*64.)+exp(-abs(p.y-p.x*.82)*91.);
        gl_FragColor=vec4(mix(vec3(.90,.48,.18),vec3(2.05,1.76,1.30),ring),(.13*ring+.62*cross*(1.-smoothstep(.014,.45,r))*(1.-smoothstep(.06,.29,age)))*(1.-smoothstep(.22,.58,age))*(.57+.43*n));`)
      )
      ring.renderOrder = 6
      g.add(ring)
      v.air = ring
      if (e.type !== 'clash') {
        v.label = hitText(e)
        g.add(v.label)
      }
      const ink = mat('', false)
      ink.vertexShader = `uniform float age;void main(){vec3 p=position*vec3(4.9,2.9,3.2)*age;
        p.x+=age*.72;p.y-=age*age*1.8;vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp((25.+32.*fract(position.y*91.))*(1.-age)/max(1.,-mv.z),1.,14.);gl_Position=projectionMatrix*mv;}`
      ink.fragmentShader =
        'uniform float age;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(.071,.012,.018,(1.-smoothstep(.07,.5,d))*(1.-age)*.67);}'
      g.add(new T.Points(this.puffGeo, ink))
      const skin = e.type === 'clash' ? null : skinContact(e, figures)
      const point = skin?.point || new T.Vector3(e.x, groundY(e.x, e.z) + 1, e.z)
      if (e.type === 'clash') {
        const grip = figures.get(e.owner)?.gripMeasurement()
        if (grip) point.fromArray(grip.grip).lerp(this.projected.fromArray(grip.tip), .53)
      }
      v.contact = { point: point.toArray(), tangent: tangent.toArray(), skinned: !!skin?.skinned, sparks: burst.count }
    } else if (e.type === 'thrust') {
      const range = Math.min(e.size, 2.65), lift = 0.21
      for (let strand = 0; strand < 2; strand++) {
        const knots = Array.from({ length: 7 }, (_, i) => {
          const k = i / 6,
            arch = Math.sin(k * Math.PI)
          return new T.Vector3(
            arch * 0.064 * Math.sin(i * 1.7 + strand * 2),
            1.04 + k * lift + arch * 0.047 * Math.cos(i * 1.8 + strand),
            k * range
          )
        })
        const curve = new T.CatmullRomCurve3(knots)
        const gold =
          mat(`float taper=sin(u.x*3.14159);float fibre=texture2D(inkMap,vec2(u.x*2.-age*.67,u.y)).r;
          float spark=exp(-abs(u.x-age*1.45)*11.);float f=taper*(.34+.45*fibre+.21*spark)*(1.-smoothstep(.18,.80,age));
          gl_FragColor=vec4(mix(vec3(.53,.25,.10),vec3(1.65,1.12,.63),fibre+spark*.23),f*.88);`)
        g.add(new T.Mesh(new T.TubeGeometry(curve, 24, strand ? 0.01 : 0.022, 5, false), gold))
      }
    } else if (slashes.has(e.type) || e.type === 'bladeWave') {
      if (e.cut !== undefined && e.type !== 'bladeWave') {
        const wind = mat('')
        wind.uniforms.tint.value = new T.Color(e.type === 'heavySlash' ? 0xefb57c : 0xa4d6ed)
        wind.vertexShader =
          'uniform float age;void main(){float a=position.x*5.9+age*1.65;float r=.71+position.z+.72*age;vec3 p=vec3(sin(a)*r,.76+position.y*.65+age*(.52+position.z),cos(a)*r);vec4 mv=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp(22./max(.8,-mv.z),1.,5.);gl_Position=projectionMatrix*mv;}'
        wind.fragmentShader =
          'uniform float age;uniform vec3 tint;void main(){gl_FragColor=vec4(tint,(1.-smoothstep(.05,.5,length(gl_PointCoord-.5)))*(1.-age)*.69);}'
        g.add(new T.Points(this.puffGeo, wind))
      }
      const cut = e.cut ?? 1,
        rich = e.cut !== undefined || e.type === 'bladeWave'
      const grip = rich ? figures.get(e.owner)?.gripMeasurement() : null
      const slope = grip ? T.MathUtils.clamp((grip.tip[1] - grip.grip[1]) * 0.45, -0.45, 0.45) : 0
      for (const layer of rich ? ['ink', 'outer', 'inner'] : ['ink', 'outer']) {
        const under = layer === 'ink',
          inner = layer === 'inner',
          material = mat(under ? inkArc : crescent, !under)
        material.userData.seconds = under ? 0.55 : 0.28
        if (rich && !under)
          material.uniforms.tint.value = new T.Color(
            inner ? 0xe0e7d8 : cut === 0 || cut === 3 ? 0xffbc65 : 0xe5aa62
          )
        else if (e.type === 'enemySlash' && !under)
          material.uniforms.tint.value = new T.Color(e.owner === 'swift' ? 0xbcbab0 : 0xae845e)
        const mesh = new T.Mesh(rich ? fineArc : arcGeo, material)
        mesh.renderOrder = under ? 4 : 6
        mesh.scale.setScalar(
          e.size * (rich && e.type !== 'bladeWave' ? 0.79 : 1) * (under ? 1.045 : inner ? 0.82 : 1)
        )
        mesh.position.y =
          (grip ? T.MathUtils.clamp(grip.grip[1] - groundY(e.x, e.z), 0.65, 1.2) - 0.38 : 0.44) +
          (inner ? 0.14 : 0)
        mesh.rotation.set(
          -0.08 - slope * 0.42,
          inner ? 0.1 : 0,
          (cut === 2 ? -0.38 : cut === 0 ? -0.55 : 0.28) + slope * 0.42
        )
        if (e.type === 'bladeWave') {
          mesh.scale.y *= 0.22
          mesh.position.y = 0.16
        }
        g.add(mesh)
      }
    } else if (e.type === 'blink') {
      const dx = e.x2 === undefined ? 0 : e.x2 - e.x,
        dz = e.z2 === undefined ? 0 : e.z2 - e.z
      v.ghosts = []
      const figure = figures.get(e.owner)
      for (let i = 0; i < 3; i++) {
        const ghost = figure?.afterimage()
        if (!ghost) continue
        const at = i * 0.33
        ghost.image.position.set(
          0,
          groundY(e.x + dx * at, e.z + dz * at) - groundY(e.x, e.z) - 0.077,
          Math.hypot(dx, dz) * at
        )
        g.add(ghost.image)
        v.ghosts.push(ghost.mat)
      }
    } else if (e.type === 'releaseSeal' || e.type === 'judgmentBlades') {
      const radius = Math.min(e.size, 5.5)
      if (e.type === 'judgmentBlades') g.add(plane(radius * 2, mat(glyph)))
      for (const [w, h] of [
        [0.13, 5],
        [0.46, 4.3],
        [1.1, 3.75]
      ])
        g.add(beam(w, h, mat(beamFrag)))
      const n = e.type === 'judgmentBlades' ? 3 : 12,
        material = mat(
          `float er=texture2D(noiseMap,localP.xz*3.+localP.y*.74).r;if(age>.71&&localP.y+1.<(age-.71)*7.+er*.26)discard;float face=.45+.55*abs(dot(normalize(viewN),normalize(vec3(.6,.7,.35))));vec3 blade=mix(tint*.5,vec3(1.73,1.37,.72),face);if(localP.y>.46)blade*=.65;gl_FragColor=vec4(blade,.98);`,
          false
        )
      material.vertexShader = vertex.replace('modelViewMatrix*vec4', 'modelViewMatrix*instanceMatrix*vec4')
      const swords = new T.InstancedMesh(swordGeo, material, n)
      swords.frustumCulled = false
      g.add(swords)
      v.swords = swords
      const tailMat = mat(
        `float f=pow(1.-u.y,1.48);gl_FragColor=vec4(tint*1.9,f*(1.-smoothstep(.38,.72,age))*.67);`
      )
      tailMat.vertexShader = material.vertexShader
      const tails = new T.InstancedMesh(new T.ConeGeometry(0.105, 2.8, 6, 1, true), tailMat, n)
      tails.frustumCulled = false
      g.add(tails)
      v.tails = tails
      v.seeds = Array.from({ length: n }, (_, i) => 0.4 + ((i * 7) % 13) / 19)
    } else if (e.type === 'ignition' || e.type === 'swordWave') {
      const disc = plane(
        e.size * 2,
        mat(`vec2 p=(u-.5)*2.;float r=length(p),a=atan(p.y,p.x);
        float heat=exp(-abs(r-(.23+.71*age))*54.)+.62*exp(-abs(r-(.16+.69*age))*97.);
        float cracks=pow(max(0.,cos(a*12.+sin(r*16.)*.64)),20.)*(1.-smoothstep(.15,.9,r));
        gl_FragColor=vec4(mix(vec3(.80,.074,.012),vec3(1.87,1.12,.34),heat),(.18*cracks+heat)*(1.-age));`)
      )
      g.add(disc)
      if (e.type === 'ignition') {
        const mist =
          mat(`float s=sin(u.x*18.85-u.y*11.+clock*4.8);float a=pow(max(0.,s),6.)*(1.-u.y)*sin(age*3.14159);
          gl_FragColor=vec4(mix(vec3(.96,.081,.018),vec3(1.7,.78,.14),u.y),a*.44);`)
        const fire = new T.Mesh(new T.CylinderGeometry(0.52, 1.05, 2.6, 32, 1, true), mist)
        fire.position.y = 1.3
        g.add(fire)
      }
    } else {
      // Snow scuffed by feet and short ink streaks mark contact on the stone.
      const scuff = plane(
        Math.min(3.2, Math.max(1, e.size * 1.36)),
        mat(
          `vec2 p=(u-.5)*2.;float n=texture2D(inkMap,vec2(u.x*.8,u.y*1.5)).r;
        float lines=exp(-abs(p.y+.25*p.x*p.x+.13)*38.)+.49*exp(-abs(p.y-.17*p.x-.17)*61.);
        float a=(1.-smoothstep(.08,.95,abs(p.x)))*lines*n*(1.-age);
        gl_FragColor=vec4(.57,.54,.47,a*.49);`,
          false
        )
      )
      g.add(scuff)
      if (e.type === 'hit' || e.type === 'parry' || e.type === 'wound') {
        const m = mat('')
        m.vertexShader =
          'uniform float age;void main(){vec3 p=position*vec3(3.,2.1,3.)*age;p.y+=.86-age*age*.61;vec4 mv=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp(19./max(1.,-mv.z),1.,5.);gl_Position=projectionMatrix*mv;}'
        m.fragmentShader =
          'uniform float age;uniform vec3 tint;void main(){gl_FragColor=vec4(tint*1.9,(1.-age)*(1.-smoothstep(.06,.5,length(gl_PointCoord-.5))));}'
        g.add(new T.Points(this.puffGeo, m))
      }
    }
    if (e.secondaryHue !== undefined) {
      const sparks = mat('')
      sparks.uniforms.tint.value.setHSL(e.secondaryHue / 360, 0.63, 0.61)
      sparks.vertexShader =
        'uniform float age;void main(){vec3 p=position*vec3(3.1,1.4,3.1)*age;p.y+=.6+.45*sin(age*3.14);vec4 v=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp(22./max(1.,-v.z),1.,6.);gl_Position=projectionMatrix*v;}'
      sparks.fragmentShader =
        'uniform float age;uniform vec3 tint;void main(){gl_FragColor=vec4(tint*1.7,(1.-age)*(1.-smoothstep(.05,.5,length(gl_PointCoord-.5))));}'
      g.add(new T.Points(this.puffGeo, sparks))
    }
    g.position.set(e.x, groundY(e.x, e.z) + 0.077, e.z)
    if (v.contact) g.position.fromArray(v.contact.point)
    g.rotateY(e.angle)
    this.root.add(g)
    return v
  }
  private makeDrop(d: World['drops'][number]): DropVisual {
    const rare = d.item === 'L02'
    const root = new T.Group(), item = new T.Group(), beacon = new T.Group()
    root.name = d.item + '-loot-' + d.id
    beacon.name = 'loot-beacon'
    const mats: T.ShaderMaterial[] = []
    const material = (hex: number, fragment: string, strength = 1) => {
      const m = shader(new T.Color(hex).multiplyScalar(strength), fragment)
      mats.push(m)
      return m
    }
    const color = rare ? 0xffa946 : 0x64edba
    const src = this.models.get(d.item)
    const obj = src?.clone(true) ?? new T.Mesh(new T.OctahedronGeometry(.2),
      material(color, 'gl_FragColor=vec4(tint*(.4+abs(normalize(viewN).y)),1.);'))
    if (src) obj.traverse(n => { if (n instanceof T.Mesh) n.userData.sharedGeometry = true })
    const b = new T.Box3().setFromObject(obj),
      k = (d.item === 'L01' ? 0.55 : 0.6) / Math.max(0.001, b.getSize(new T.Vector3()).y),
      center = b.getCenter(new T.Vector3())
    obj.position.sub(center)
    item.add(obj)
    item.scale.setScalar(k)
    const layers = rare
      ? [[.054, 5.1, 0xffe7aa, 2.35], [.22, 4.45, 0xff9b3b, 1.22], [.56, 3.75, 0xff7434, .36]]
      : [[.043, 2.9, 0xb9ffdf, 1.55], [.15, 2.48, 0x4fd8a4, .96], [.37, 2.1, 0x49cda4, .36]]
    for (const [radius, height, hex, strength] of layers) {
      const m = material(hex, lootColumn, strength)
      m.side = T.FrontSide
      beacon.add(beam(radius, height, m))
    }
    const circles = plane(rare ? 2.36 : 1.78, material(color, lootCircles, 1.2))
    alignToStone(circles, d.x + d.dx, d.z + d.dz)
    beacon.add(circles)
    const glint = new T.Mesh(new T.PlaneGeometry(1, 1), material(color, lootStar, 1.35))
    glint.renderOrder = 6
    root.add(item, beacon, glint)
    this.root.add(root)
    return { root, item, modelScale: k, beacon, glint, mats }
  }
  private updateDrop(v: DropVisual, d: World['drops'][number], player: World['player'], cam: T.Camera) {
    const rare = d.item === 'L02', toss = Math.min(1, d.age / 37)
    const x = d.x + d.dx * toss, z = d.z + d.dz * toss, y = groundY(x, z) + .085
    const resting = Math.max(0, d.age - 37) / 60, clock = resting + d.id * .13
    const bob = .036 * Math.sin(clock * 2.7) * Math.min(1, resting * 7)
    const lift = 4 * toss * (1 - toss) * (rare ? 2.12 : 1.76)
    v.root.position.set(x, y, z)
    v.item.position.set(0, .34 + lift + bob, 0)
    v.item.rotation.set(toss * TAU, d.id + toss * 4.3 + resting * .82, .48 * Math.sin(toss * Math.PI))
    v.item.scale.setScalar(v.modelScale)
    v.beacon.visible = toss === 1 && d.flight < 0
    v.glint.quaternion.copy(cam.quaternion)
    const reveal = .23 + .77 * T.MathUtils.smoothstep(resting, 0, .14)
    for (const mat of v.mats) {
      mat.uniforms.clock.value = clock
      mat.uniforms.age.value = reveal
    }
    const pulse = (clock * .71) % 1
    v.glint.visible = v.beacon.visible || d.flight >= 0
    v.glint.position.set(0, rare ? .78 + 2.12 * pulse : .63 + bob, 0)
    v.glint.scale.setScalar(rare ? .94 : .42)
    v.glint.material.uniforms.age.value = reveal * (.18 + .80 * Math.sin(Math.PI * pulse) ** 6)
    if (v.trail) v.trail.visible = d.flight >= 0
    if (d.flight < 0) return

    const curve = this.flightCurve, k = Math.min(1, d.flight / 32)
    const progress = k * (.55 + .45 * k)
    curve.v0.set(x, y + .34, z)
    curve.v2.set(player.x, groundY(player.x, player.z) + player.y + 1.13, player.z)
    curve.v1.lerpVectors(curve.v0, curve.v2, .43)
    // A sideways bow keeps the ribbon readable even when the hero runs straight toward the drop.
    const dx = player.x - x, dz = player.z - z, distance = Math.hypot(dx, dz)
    const bend = (rare ? .57 : -.47) / Math.max(.5, distance)
    curve.v1.x += dz * bend
    curve.v1.z -= dx * bend
    curve.v1.y += 1.64 + .22 * Math.min(3, distance)
    curve.getPoint(progress, v.root.position)
    v.item.position.set(0, 0, 0)
    v.item.scale.setScalar(v.modelScale * (1 - T.MathUtils.smoothstep(k, .01, .62)))
    v.glint.position.set(0, 0, 0)
    v.glint.scale.setScalar((rare ? .85 : .68) * (.68 + .32 * Math.sin(Math.PI * k)))
    v.glint.material.uniforms.age.value = .94
    if (!v.trail) {
      const geo = new T.PlaneGeometry(1, 1, 1, 20)
      const positions = geo.getAttribute('position') as T.BufferAttribute
      positions.setUsage(T.DynamicDrawUsage)
      const m = shader(new T.Color(rare ? 0xffa44f : 0x5be6b4).multiplyScalar(1.55), lootWake)
      v.trail = new T.Mesh(geo, m)
      v.trail.name = d.item + '-ribbon-' + d.id
      v.trail.frustumCulled = false
      v.trail.renderOrder = 5
      this.root.add(v.trail)
    }
    const buffer = v.trail.geometry.getAttribute('position')
    for (let n = 0; n <= 20; n++) {
      const tail = n / 20, f = Math.max(0, progress - tail * .52)
      const center = curve.getPoint(f, this.ribbonPoint)
      const side = this.ribbonSide.lerpVectors(curve.v1, curve.v2, f)
      side.sub(this.ribbonEye.lerpVectors(curve.v0, curve.v1, f))
      side.cross(this.ribbonEye.subVectors(cam.position, center)).normalize()
        .multiplyScalar((rare ? .13 : .105) * (1 - tail * .94))
      buffer.setXYZ(n * 2, center.x - side.x, center.y - side.y, center.z - side.z)
      buffer.setXYZ(n * 2 + 1, center.x + side.x, center.y + side.y, center.z + side.z)
    }
    buffer.needsUpdate = true
  }
  private warning() {
    const arc = plane(
      5,
      shader(
        new T.Color(0x772e27),
        `vec2 p=(u-.5)*2.;float a=atan(p.x,-p.y),r=length(p);
      float n=texture2D(noiseMap,vec2(a*2.1,.19)).r;float taper=1.-smoothstep(.29,.72,abs(a));
      float mark=exp(-abs(r-.79-.046*n)*106.)*taper*smoothstep(.17,.59,n);
      gl_FragColor=vec4(tint,mark*(.48+.24*age));`,
        false
      )
    )
    const glint = new T.Mesh(
      new T.PlaneGeometry(1.66, 1.66),
      shader(
        new T.Color(0xb11217),
        `vec2 p=(u-.5)*2.;float r=length(p);float rays=exp(-abs(p.x)*76.)*exp(-abs(p.y)*4.)+exp(-abs(p.y)*56.)*exp(-abs(p.x)*3.6);
      float a=(rays+exp(-r*16.)*.6)*(1.-smoothstep(.40,1.,r))*age;
      gl_FragColor=vec4(mix(vec3(1.52,.028,.016),vec3(2.3,1.15,.68),exp(-r*21.)),a);`
      )
    )
    glint.renderOrder = 8
    this.root.add(arc, glint)
    return { arc, glint }
  }
  update(s: World, t: number, cam: T.PerspectiveCamera, figures: Map<string, Figure>) {
    const used = this.used
    used.clear()
    this.arts.begin(s)
    this.footfalls.begin()
    const hero = figures.get(s.player.id)
    if (hero) hero.dashMist.value = s.ruleset === '2.0' && s.player.mode === 'dodge'
      ? T.MathUtils.smoothstep(s.player.age, 1, 3) * (1 - T.MathUtils.smoothstep(s.player.age, 8, 10)) : 0
    const showDamage = !document.getElementById('interface')?.classList.contains('review-hidden')
    this.airPulse.w = 0
    for (const e of s.effects) {
      if (e.type === 'footprint' || e.type === 'dodge') {
        this.footfalls.add(e, s.stage === 3)
        if (e.type === 'dodge' && s.ruleset === '2.0') {
          this.mistFor(e).update(e, s, hero)
          used.add(e.id)
        }
        continue
      }
      if (this.arts.draw(e, s)) continue
      if (
        (e.type === 'releaseSeal' && s.chapterRevision === 3) ||
        e.type === 'abyssGateOpen' ||
        e.type === 'earthStrike' ||
        /^b[12]_/.test(e.type) ||
        e.type === 'ripple'
      )
        continue
      let v = this.active.get(e.id)
      if (!v) {
        v = this.create(e, figures)
        this.active.set(e.id, v)
      }
      used.add(e.id)
      const age = e.age / e.life
      if (e.type === 'pickup') {
        v.root.position.set(s.player.x, groundY(s.player.x, s.player.z) + s.player.y + 1.13, s.player.z)
        // Place the flash on the near surface of the armor so the torso does not swallow its first ring.
        v.root.position.addScaledVector(this.projected.subVectors(cam.position, v.root.position).normalize(), .24)
        v.root.quaternion.copy(cam.quaternion)
      }
      for (const m of v.mats) {
        m.uniforms.age.value = m.userData.seconds ? Math.min(1, e.age / 60 / m.userData.seconds) : age
        m.uniforms.clock.value = t
      }
      v.ghosts?.forEach((m, i) => (m.opacity = (1 - age) * (0.105 + i * 0.055)))
      if (v.air) {
        v.air.quaternion.copy(v.root.quaternion).invert().multiply(cam.quaternion)
        if (age < 0.52) {
          const distance = this.projected.copy(v.root.position).applyMatrix4(cam.matrixWorldInverse).z
          const uv = this.projected.copy(v.root.position).project(cam)
          const r = ((0.03 + age * 2.35) * 0.66 * cam.projectionMatrix.elements[5]) / Math.max(0.5, -distance)
          this.airPulse.set(uv.x * 0.5 + 0.5, uv.y * 0.5 + 0.5, r, 1 - age / 0.52)
        }
      }
      if (v.label) {
        v.label.visible = showDamage
        v.label.position.set(0.26, 0.4 + age * 0.83, 0)
        v.label.material.opacity = 1 - T.MathUtils.smoothstep(age, 0.56, 1)
      }
      if (e.type === 'bladeWave') {
        const d = age * 5.4
        const x = e.x + Math.sin(e.angle) * d,
          z = e.z + Math.cos(e.angle) * d
        v.root.position.set(x, groundY(x, z) + 0.075, z)
        if (age < .44 && this.airPulse.w < .18) {
          const depth = -this.projected.copy(v.root.position).applyMatrix4(cam.matrixWorldInverse).z
          const uv = this.projected.copy(v.root.position).project(cam)
          this.airPulse.set(uv.x * .5 + .5, uv.y * .5 + .5, .57 / Math.max(1, depth), .18 * (1 - age / .44))
        }
      }
      if (v.swords && v.tails) {
        for (let i = 0; i < v.swords.count; i++) {
          const a = (i * TAU) / 12 + 0.27,
            r = Math.min(4.65, e.size) * v.seeds![i] * 0.76
          const p = Math.min(1, Math.max(0, (age - 0.08 - (i % 4) * 0.049) * 3.9)),
            q = p * p
          const o = this.object
          o.position.set(
            Math.sin(a) * (r + (1 - q) * 2),
            0.69 + (1 - q) * 6.1,
            Math.cos(a) * (r + (1 - q) * 2)
          )
          o.rotation.set(0.26 * Math.cos(a), a, -0.32 * Math.sin(a))
          o.scale.setScalar(e.type === 'judgmentBlades' ? 1.85 + i * 0.23 : 0.76 + (i % 3) * 0.16)
          o.updateMatrix()
          v.swords.setMatrixAt(i, o.matrix)
          o.translateY(1.41)
          o.updateMatrix()
          v.tails.setMatrixAt(i, o.matrix)
        }
        v.swords.instanceMatrix.needsUpdate = v.tails.instanceMatrix.needsUpdate = true
      }
    }
    this.arts.end()
    this.footfalls.end()
    for (const [id, v] of this.active)
      if (!used.has(id)) {
        this.release(v)
        this.active.delete(id)
      }
    const validDrops = new Set(s.drops.map(d => d.id))
    for (const d of s.drops) {
      let v = this.drops.get(d.id)
      if (!v) {
        v = this.makeDrop(d)
        this.drops.set(d.id, v)
      }
      this.updateDrop(v, d, s.player, cam)
    }
    for (const [id, v] of this.drops)
      if (!validDrops.has(id)) {
        this.release(v)
        this.drops.delete(id)
      }
    const warns = new Set<string>()
    for (const a of s.enemies) {
      if (!perilous(a)) continue
      let w = this.warnings.get(a.id)
      if (!w) {
        w = this.warning()
        this.warnings.set(a.id, w)
      }
      w.arc.position.set(a.x, groundY(a.x, a.z) + 0.082, a.z)
      w.arc.rotation.set(-Math.PI / 2, 0, -a.facing + Math.PI)
      const fraction = a.age / Math.max(1, a.duration)
      w.arc.material.uniforms.age.value = fraction
      const grip = figures.get(a.id)?.gripMeasurement()
      if (grip) w.glint.position.fromArray(grip.tip)
      else w.glint.position.set(a.x, groundY(a.x, a.z) + 1.38, a.z)
      w.glint.quaternion.copy(cam.quaternion)
      w.glint.rotateZ(0.39)
      w.glint.material.uniforms.age.value = Math.exp(-Math.pow((fraction - 0.55) / 0.2, 2))
      warns.add(a.id)
    }
    for (const [id, w] of this.warnings)
      if (!warns.has(id)) {
        for (const m of [w.arc, w.glint]) {
          m.removeFromParent()
          m.geometry.dispose()
          m.material.dispose()
        }
        this.warnings.delete(id)
      }
    spiritClock.value = t
    const orbs = new Set<number>()
    for (const orb of s.orbs) {
      orbs.add(orb.id)
      let o = this.projectiles.get(orb.id)
      if (!o) {
        o = revenantWisp('bolt')
        this.projectiles.set(orb.id, o)
        this.root.add(o)
      }
      o.position.set(orb.x, groundY(orb.x, orb.z) + 0.86, orb.z)
      o.rotation.y = Math.atan2(orb.dx, orb.dz)
    }
    for (const [id, o] of this.projectiles)
      if (!orbs.has(id)) {
        o.removeFromParent()
        this.projectiles.delete(id)
      }
  }
}
