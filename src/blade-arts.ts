import * as T from 'three'
import type { Figure } from './figures'
import { groundY, randomStream } from './route'
import type { Effect, World } from './types'

const tau = Math.PI * 2
const clamp = T.MathUtils.clamp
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
const inkGold = new T.Color(0xd1a264),
  ice = new T.Color(0x90daed),
  plum = new T.Color(0xaf89ff)
const lava = new T.Color(0xfc824d)
const groundDisc = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
const orb = new T.IcosahedronGeometry(1, 1)
const cloud = new T.BufferGeometry()
const rand = randomStream(9407)
const seeds = new Float32Array(96 * 3)
for (let i = 0; i < seeds.length; i++) seeds[i] = rand()
cloud.setAttribute('position', new T.BufferAttribute(seeds, 3))

// A ridged prism has a long clear face and an off-centre fractured tip.
function iceShard() {
  const xyz: number[] = []
  for (let i = 0; i < 5; i++) {
    const a = (i * tau) / 5,
      b = ((i + 1) * tau) / 5
    const ax = Math.cos(a) * 0.16,
      az = Math.sin(a) * 0.16
    const bx = Math.cos(b) * 0.16,
      bz = Math.sin(b) * 0.16
    xyz.push(
      ax,
      0,
      az,
      ax * 1.25,
      0.74,
      az * 1.25,
      bx,
      0,
      bz,
      bx,
      0,
      bz,
      ax * 1.25,
      0.74,
      az * 1.25,
      bx * 1.25,
      0.74,
      bz * 1.25,
      ax * 1.25,
      0.74,
      az * 1.25,
      0.12,
      1.18,
      -0.06,
      bx * 1.25,
      0.74,
      bz * 1.25
    )
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.computeVertexNormals()
  return g
}
const crystal = iceShard()
function waveBlade() {
  const xyz: number[] = [],
    uv: number[] = [],
    index: number[] = []
  for (let i = 0; i <= 40; i++) {
    const u = i / 40,
      span = Math.sin(u * Math.PI),
      x = (u - 0.5) * 2.6
    const front = 0.1 + 0.94 * span,
      height = 0.09 + 0.31 * (1 - span)
    for (const [z, y, v] of [
      [-0.36, 0.02, 0],
      [-0.16, 0.35, 0.55],
      [0, 0.09, 1],
      [-0.12, -0.015, 0.62]
    ]) {
      xyz.push(x, height + y * span, front + z * span)
      uv.push(u, v)
    }
    if (i < 40)
      for (let j = 0; j < 4; j++) {
        const a = i * 4 + j,
          b = i * 4 + ((j + 1) % 4)
        index.push(a, b, a + 4, b, b + 4, a + 4)
      }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
const waveFront = waveBlade()

function boltStrip() {
  const positions: number[] = [],
    indices: number[] = []
  for (let branch = 0; branch < 4; branch++) {
    for (let j = 0; j <= 12; j++) {
      const start = positions.length / 3
      positions.push(j / 12, -1, branch, j / 12, 1, branch)
      if (j < 12) indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  return g
}
const bolt = boltStrip()
const vary = 'varying vec2 st; varying vec3 face, local; uniform float age; uniform vec3 tint, accent;'
const basicVertex = `varying vec2 st;varying vec3 face,local;
  void main(){st=uv;local=position;face=normalMatrix*normal;
  #ifdef USE_INSTANCING
    face=normalMatrix*mat3(instanceMatrix)*normal;
    gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
  #else
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  #endif
  }`

function brushSeals() {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const pen = c.getContext('2d')!
  pen.translate(256, 256)
  pen.fillStyle = '#fff'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.font = '600 27px "Kaiti SC", STKaiti, serif'
  for (const [i, character] of Array.from('乾兑离震巽坎艮坤').entries()) {
    pen.save()
    pen.rotate((i * tau) / 8)
    pen.fillText(character, 0, -174)
    pen.restore()
  }
  pen.font = '700 77px "Kaiti SC", STKaiti, serif'
  pen.fillText('鎮', 0, 0)
  const map = new T.CanvasTexture(c)
  return map
}
const seals = brushSeals()
const ring = `vec2 p=st*2.-1.;float r=length(p),theta=atan(p.y,p.x);
  float edge=exp(-abs(r-(.14+.78*smoothstep(0.,.81,age)))*37.);
  float mist=exp(-pow((r-(.11+.68*sqrt(age)))/.18,2.))*(.64+.31*cos(theta*8.+r*27.-age*9.));
  gl_FragColor=vec4(mix(tint,accent,edge*.53),(.88*edge+.33*mist)*(1.-smoothstep(.47,1.,age)));`
const facets = `float bevel=abs(dot(normalize(face),normalize(vec3(.48,.74,1.))));
  float vein=pow(.5+.5*sin(local.y*37.+local.x*64.+sin(local.z*32.)*2.),10.);
  vec3 c=mix(tint*.25,accent*1.55,bevel*bevel);c+=vein*tint*.30;
  gl_FragColor=vec4(c,(.48+.42*bevel)*(1.-smoothstep(.69,1.,age)));`
const crescent = `float edge=exp(-abs(st.y-.94)*16.);float fibre=.5+.5*sin(st.y*46.+st.x*19.-age*21.);
  float tip=pow(max(0.,sin(st.x*3.14159)),.38);gl_FragColor=vec4(mix(tint*(.53+.48*fibre),accent*2.,edge),
  tip*(.26+.72*st.y)*(1.-smoothstep(.72,1.,age)));`
const vortex = `vec2 p=(st-.5)*2.;float r=length(p);float theta=atan(p.y,p.x);
  float pull=smoothstep(0.,.68,age);float radius=1.-.65*pull;
  float coil=.5+.5*cos(theta*4.+r*(18.+6.*pull)+age*16.);
  float wake=pow(coil,5.)*(1.-smoothstep(radius-.20,radius+.12,r))*smoothstep(.05,.32,r);
  float throat=exp(-r*r/(.13+radius*.10));float flare=exp(-abs(r-(age-.66)*2.8)*28.)*step(.66,age);
  gl_FragColor=vec4(mix(vec3(.013,.012,.023),mix(tint,accent,.36),clamp(wake+flare,0.,1.)),
  clamp((wake*.89+throat+flare)*(1.-smoothstep(.76,1.,age)),0.,.94));`
const trigram = `vec2 p=st*2.-1.;float r=length(p),a=atan(p.y,p.x)+3.14159;
  float sector=floor(a/.785398+.5);float angle=mod(a+.392699,.785398)-.392699;
  float band=floor((r-.748)/.044);float stripe=1.-smoothstep(.22,.43,abs(fract((r-.748)/.044)-.5));
  float bit=mod(floor(mod(sector,8.)/exp2(clamp(band,0.,2.))),2.);
  float lines=step(0.,band)*step(band,2.)*stripe*(1.-smoothstep(.16,.185,abs(angle)))*max(bit,smoothstep(.022,.042,abs(angle)));
  float rings=exp(-abs(r-.91)*155.)+.65*exp(-abs(r-.935)*220.)+.76*exp(-abs(r-.64)*143.)+.43*exp(-abs(r-.32)*99.);
  float ticks=pow(max(0.,cos(a*64.)),12.)*step(.914,r)*step(r,.93);
  float text=texture2D(inscriptions,st).a;
  float f=(rings*.85+lines*.73+text*.99+ticks)*smoothstep(0.,.095,age)*(1.-smoothstep(.71,1.,age));
  gl_FragColor=vec4(mix(tint*.65,accent*.92,clamp(f*.65,0.,1.)),f);`

type Ghost = {
  image: T.Object3D
  material: T.MeshStandardMaterial
  bones: [T.Object3D, T.Object3D][]
  action?: T.AnimationAction
  mixer?: T.AnimationMixer
}
interface Slot {
  root: T.Group
  age: T.IUniform<number>
  tint: T.Color
  accent: T.Color
  id: number
  seen: boolean
  parts: T.Object3D[]
  instances?: T.InstancedMesh
  end: T.Vector3
  ghost?: Ghost
}
export class BladeArts {
  readonly root = new T.Group()
  private readonly pools = new Map<string, Slot[]>()
  private readonly object = new T.Object3D()
  private readonly rgb = new T.Color()
  private rollFrame = -1
  constructor(
    private sword: T.BufferGeometry,
    private fan: T.BufferGeometry
  ) {
    this.root.name = 'BladeArts'
    for (const [type, count] of Object.entries(capacities)) {
      const slots: Slot[] = []
      for (let i = 0; i < count; i++) slots.push(this.make(type as Art))
      this.pools.set(type, slots)
    }
  }
  private make(type: Art) {
    const g = new T.Group()
    g.name = type
    const slot: Slot = {
      root: g,
      age: { value: 0 },
      tint: new T.Color(),
      accent: new T.Color(),
      id: -1,
      seen: false,
      parts: [],
      end: new T.Vector3()
    }
    const material = (body: string, additive = false, vert = basicVertex) =>
      new T.ShaderMaterial({
        uniforms: {
          age: slot.age,
          tint: { value: slot.tint },
          accent: { value: slot.accent },
          endpoint: { value: slot.end },
          inscriptions: { value: seals }
        },
        vertexShader: vert,
        fragmentShader: vary + 'uniform sampler2D inscriptions; void main(){' + body + '}',
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        blending: additive ? T.AdditiveBlending : T.NormalBlending
      })
    const mesh = (geo: T.BufferGeometry, code: string, add = false) => {
      const obj = new T.Mesh(geo, material(code, add))
      obj.frustumCulled = false
      obj.renderOrder = 5
      g.add(obj)
      return obj
    }
    const disc = (code: string, add = true) => mesh(groundDisc, code, add)
    const particles = (snow: boolean) => {
      const code = `uniform float age; varying vec2 st; varying vec3 face,local;
        void main(){st=position.xy; local=position;face=vec3(0.,1.,0.);
        float a=position.x*6.283185;vec3 p;
        ${
          snow
            ? 'float side=position.x>.5?1.:-1.;p=vec3(side*(.55+position.z*.68),position.y*.58,-position.z*.99);'
            : 'p=vec3(sin(a),0.,cos(a))*(.3+position.z*.72);p.y=position.y*.75;'
        }
        p.y*=sin(3.14159*fract(age*2.+position.z*.47));vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp((13.+position.z*14.)/max(1.,-mv.z),1.,5.);gl_Position=projectionMatrix*mv;}`
      const points = new T.Points(
        cloud,
        material(
          'float f=1.-smoothstep(.04,.51,length(gl_PointCoord-.5));gl_FragColor=vec4(mix(tint,accent,.69),f*(1.-smoothstep(.65,1.,age))*.67);',
          true,
          code
        )
      )
      points.frustumCulled = false
      return points
    }
    if (type === 'frost_nova' || type === 'sword_judgment') {
      const iceRing = type === 'frost_nova'
      const count = iceRing ? 42 : 8
      const pack = new T.InstancedMesh(
        iceRing ? crystal : this.sword,
        material(
          iceRing
            ? facets
            : `float side=abs(dot(normalize(face),normalize(vec3(.71,.22,.8))));float spine=exp(-abs(local.x)*55.);
        float guard=step(.37,local.y);vec3 iron=mix(vec3(.035,.065,.09),vec3(.23,.35,.40),side);
        vec3 c=mix(iron,tint,guard*.78+spine*.20)+spine*accent*.48;
        gl_FragColor=vec4(c,(.69+.21*spine)*(1.-smoothstep(.70,1.,age)));`
        ),
        count
      )
      pack.instanceMatrix.setUsage(T.DynamicDrawUsage)
      pack.frustumCulled = false
      pack.renderOrder = 6
      slot.instances = pack
      g.add(pack)
      slot.parts.push(disc(iceRing ? ring : trigram))
      if (!iceRing) slot.parts.push(disc(trigram), disc(ring))
    } else if (type === 'arc' || type === 'thunder_chain') {
      const sky = type === 'thunder_chain'
      const ribbon = new T.Mesh(
        bolt,
        material(
          `float core=exp(-abs(st.y)*5.);float flicker=.77+.23*cos(floor(age*17.)*3.7);
        gl_FragColor=vec4(mix(tint*.69,accent*2.3,core),(.26+.71*core)*flicker*(1.-smoothstep(.34,.96,age)));`,
          true,
          `uniform float age;uniform vec3 endpoint;varying vec2 st;varying vec3 face,local;
        float h(float n){return fract(sin(n*17.17)*4371.137);}
        vec3 knot(float t,float b){float fork=step(.5,b);float start=fork*(.17+.15*b);
          float u=mix(start,1.,t);vec3 tip=endpoint;
          tip+=vec3(cos(b*2.12),${sky ? '-.58' : '.60'},sin(b*2.12))*fork*${sky ? '1.45' : '.44'};
          vec3 p=mix(endpoint*start,tip,t);float jag=sin(3.14159*t)*${sky ? '.59' : '.32'};
          float key=floor(t*12.+.5)+b*18.+floor(age*14.)*53.;
          p+=vec3(h(key)-.5,h(key+5.)-.5,h(key+7.)-.5)*jag;return p;}
        void main(){st=position.xy;local=position;face=vec3(0.,1.,0.);
          vec4 a=modelViewMatrix*vec4(knot(position.x,position.z),1.);
          vec4 b=modelViewMatrix*vec4(knot(position.x<1.?position.x+1./12.:position.x-1./12.,position.z),1.);
          vec2 d=(b.xy-a.xy)*(position.x<1.?1.:-1.);
          a.xy+=normalize(vec2(-d.y,d.x)+.00001)*position.y*(position.z<.5?${sky ? '.085' : '.055'}:.028);
          gl_Position=projectionMatrix*a;}`
        )
      )
      ribbon.frustumCulled = false
      ribbon.renderOrder = 7
      g.add(ribbon)
    } else if (type === 'wave_triple' || type === 'phantom_clone') {
      const waves = type === 'wave_triple'
      for (let i = 0; i < (waves ? 3 : 2); i++) {
        const track = new T.Group()
        const edge = mesh(waves ? waveFront : this.fan, crescent, true)
        track.add(edge)
        edge.rotation.set(waves ? -0.22 : 0, 0, waves ? (i - 1) * 0.08 : i ? -0.78 : 0.78)
        if (waves) track.add(particles(true))
        slot.parts.push(track)
        g.add(track)
      }
    } else if (type === 'vortex_pull') {
      slot.parts.push(disc(vortex, false), mesh(orb, facets), disc(ring))
      for (let i = 0; i < 3; i++) slot.parts.push(mesh(this.fan, crescent, true))
    } else if (type === 'meteor_cleave') {
      slot.parts.push(
        mesh(
          orb,
          `float seam=pow(1.-abs(sin(local.x*14.+local.z*5.+sin(local.y*12.))),4.);
        float side=.18+.45*abs(normalize(face).y);gl_FragColor=vec4(mix(tint*.23*side,accent*2.,seam),1.-smoothstep(.43,.62,age));`
        ),
        mesh(this.sword, facets),
        disc(ring)
      )
      const debris = particles(false)
      slot.parts.push(debris)
      g.add(debris)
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
        const material = new T.MeshStandardMaterial({
          color: 0x24222c,
          emissive: 0x49331f,
          transparent: true,
          opacity: 0.58,
          roughness: 0.8,
          depthWrite: false
        })
        material.onBeforeCompile = (s) => {
          s.fragmentShader = s.fragmentShader.replace(
            '#include <opaque_fragment>',
            'outgoingLight+=vec3(.93,.57,.20)*pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),2.2);\n#include <opaque_fragment>'
          )
        }
        const bones: Ghost['bones'] = []
        copy.image.traverse((node) => {
          if (node instanceof T.Mesh) node.material = material
          if (node instanceof T.Points || node instanceof T.Sprite) node.visible = false
          if (node instanceof T.Bone) {
            const source = figure.external!.getObjectByName(node.name)
            if (source) bones.push([source, node])
          }
        })
        copy.mat.dispose()
        const ghost: Ghost = { image: copy.image, bones, material }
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
        s.root.visible = false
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
  draw(e: Effect, s: World) {
    const slots = this.pools.get(e.type)
    if (!slots) return false
    let slot: Slot | undefined
    for (const item of slots) {
      if (item.id === e.id) {
        slot = item
        break
      }
      if (item.id < 0 && !slot) slot = item
    }
    if (!slot) return true
    if (slot.id !== e.id) {
      slot.id = e.id
      const base =
        e.type === 'frost_nova'
          ? ice
          : e.type === 'thunder_chain' || e.type === 'arc'
            ? plum
            : e.type === 'meteor_cleave'
              ? lava
              : inkGold
      this.rgb.setHSL(e.hue / 360, 0.75, 0.66, T.SRGBColorSpace)
      slot.tint.copy(base).lerp(this.rgb, e.type === 'wave_triple' ? 0.81 : 0.3)
      this.rgb.setHSL((e.secondaryHue ?? 42) / 360, 0.68, 0.75, T.SRGBColorSpace)
      slot.accent.setHex(e.type === 'frost_nova' ? 0xdffbff : 0xffdd9e).lerp(this.rgb, 0.26)
    }
    slot.seen = true
    const u = e.age / e.life,
      g = slot.root,
      parts = slot.parts,
      radius = Math.min(6.5, e.size)
    slot.age.value = u
    g.position.set(e.x, groundY(e.x, e.z) + 0.082, e.z)
    g.rotation.set(0, e.angle, 0)
    if (e.type === 'frost_nova' || e.type === 'sword_judgment') {
      const frost = e.type === 'frost_nova',
        instances = slot.instances!
      parts[0].scale.setScalar(radius)
      parts[0].rotation.y = u * (frost ? 0.1 : 0.53)
      if (!frost) {
        parts[1].scale.setScalar(radius * 0.61)
        parts[1].rotation.y = -0.82 * u + 0.39
        parts[1].position.y = 0.012
        parts[2].scale.setScalar(radius * 1.1)
        parts[2].position.y = 0.025
      }
      for (let i = 0; i < instances.count; i++) {
        const seed = ((i * 37 + 11) % 53) / 53
        const theta = frost ? (Math.floor(i / 3) * tau) / 14 + ((i % 3) - 1) * 0.1 : (i * tau) / 8
        const r = radius * (frost ? 0.65 + seed * 0.24 : 0.73)
        const obj = this.object,
          x = Math.sin(theta) * r,
          z = Math.cos(theta) * r
        // Heights follow the actual sloping bridge, including the eight individual blade tips.
        const angle = theta + e.angle
        const rise = groundY(e.x + Math.sin(angle) * r, e.z + Math.cos(angle) * r) - g.position.y
        if (frost) {
          const grow = smooth((u - seed * 0.16) / 0.25) * (1 - smooth((u - 0.67) / 0.34))
          const size = (0.65 + seed * 0.87) * grow
          obj.scale.set(size, size * (i % 3 === 1 ? 1.22 : 0.78), size)
          obj.position.set(x, rise, z)
          obj.rotation.set(Math.cos(theta) * 0.33, theta, -Math.sin(theta) * 0.33)
        } else {
          const fall = clamp((u - 0.06 - (i % 4) * 0.045) / 0.32, 0, 1)
          const size = 2.1 + seed * 0.7
          obj.scale.set(size * 1.45, size, size * 1.4)
          obj.position.set(x, rise + size * 0.9 + (1 - fall * fall) * 6.9, z)
          obj.rotation.set(Math.cos(theta) * 0.16, theta + 0.26, -Math.sin(theta) * 0.16)
        }
        obj.updateMatrix()
        instances.setMatrixAt(i, obj.matrix)
      }
      instances.instanceMatrix.needsUpdate = true
    } else if (e.type === 'arc' || e.type === 'thunder_chain') {
      g.rotation.y = 0
      if (e.type === 'arc') {
        const from = e.source === s.player.id ? s.player : s.enemies.find((a) => a.id === e.source)
        const to = s.enemies.find((a) => a.id === e.target)
        const x = from?.x ?? e.x,
          z = from?.z ?? e.z,
          endX = to?.x ?? e.x2 ?? x,
          endZ = to?.z ?? e.z2 ?? z
        g.position.set(x, groundY(x, z) + 1.12, z)
        slot.end.set(endX - x, groundY(endX, endZ) + 1.12 - g.position.y, endZ - z)
      } else {
        const target = s.enemies.find((a) => a.id === e.target)
        const x = target?.x ?? e.x,
          z = target?.z ?? e.z
        g.position.set(x, groundY(x, z) + 8.4, z)
        slot.end.set(0.04, -7.44, 0.1)
      }
    } else if (e.type === 'wave_triple') {
      for (let i = 0; i < 3; i++) {
        const k = (u - i * 0.18) / 0.64,
          wave = parts[i]
        wave.visible = k >= 0 && k < 1
        if (!wave.visible) continue
        const dist = 0.22 + k * radius
        wave.position.set(
          0,
          groundY(e.x + Math.sin(e.angle) * dist, e.z + Math.cos(e.angle) * dist) - g.position.y + 0.17,
          dist
        )
        wave.scale.set(1.13 + 0.97 * k, 0.83 + 0.72 * Math.sin(k * Math.PI), 0.96)
      }
    } else if (e.type === 'phantom_clone' || e.type === 'perfectDodge') {
      if (slot.ghost) {
        const ghost = slot.ghost,
          phantom = e.type === 'phantom_clone'
        ghost.image.position.x = phantom ? -1.02 : 0
        ghost.image.position.y = -0.08
        ghost.material.opacity = (phantom ? 0.69 : 0.54) * (1 - smooth((u - 0.4) / 0.6))
        if (ghost.action && ghost.mixer) {
          ghost.action.time = smooth(Math.min(1, u * 1.24)) * ghost.action.getClip().duration
          ghost.mixer.update(0)
        }
      }
      for (let i = 0; i < parts.length; i++) {
        const k = smooth((u - 0.14 - i * 0.11) / 0.44)
        parts[i].visible = k > 0
        parts[i].position.set(i ? -0.52 : 0.29, 0.77, 0.41)
        parts[i].rotation.y = (k - 0.5) * (i ? -2.4 : 2.4)
        parts[i].scale.setScalar(1.7 * k)
      }
    } else if (e.type === 'vortex_pull') {
      const collapse = 1 - 0.88 * smooth((u - 0.19) / 0.51)
      parts[0].scale.setScalar(radius)
      parts[0].rotation.y = -u * 2.2
      parts[1].scale.setScalar(0.6 * collapse)
      parts[1].position.y = 0.62
      parts[1].rotation.y = -u * 6
      parts[2].scale.setScalar(radius * smooth((u - 0.66) / 0.3))
      parts[2].position.y = 0.025
      for (let i = 3; i < 6; i++) {
        parts[i].scale.setScalar((i - 1) * 0.79 * collapse)
        parts[i].rotation.set(0.19 * i, i * 2 - u * 8, 0.21 * i)
        parts[i].position.y = 0.43 + 0.31 * (i - 3)
      }
    } else if (e.type === 'meteor_cleave') {
      const fall = clamp(u / 0.43, 0, 1) ** 2
      parts[0].scale.setScalar((1 - smooth((u - 0.41) / 0.18)) * 1.03)
      parts[0].position.set(0, 1.0 + 6.9 * (1 - fall), -(1 - fall) * 2.7)
      parts[0].rotation.set(u * 4, u * 5, u * 3)
      parts[1].position.copy(parts[0].position)
      parts[1].rotation.x = -0.42
      parts[1].scale.setScalar(1.84)
      parts[2].scale.setScalar(radius * smooth((u - 0.38) / 0.47))
      parts[3].visible = u >= 0.4
      parts[3].scale.setScalar(radius * smooth((u - 0.4) / 0.32))
    }
    return true
  }
}
