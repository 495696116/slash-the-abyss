import * as T from 'three'
import { AssetRegistry } from './assets'
import { Figure } from './figures'
import type { FigurePose } from './animator'
import { strikes } from './beats'
import { Film } from './film'
import { Effects } from './effects'
import { assetLoadRatio, catalog, waitForTitleGate } from './library'
import { centerX, groundY, placements, archColumns, inBridge, roadWidth } from './route'
import { Scenery } from './scenery'
import { Terrain, FrostGrass, skyAndRanges, terrainY } from './terrain'
import { Weather } from './weather'
import { gateCrownBounds, gateWalk, gateX, gateZ } from './abyss-gate'
import { Rift } from './rift'
import { direction, type World, type Actor, type Effect, type Kind } from './types'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const clamp = T.MathUtils.clamp
const moonOffset = v(12, 21, -10)
const shadowRight = v(moonOffset.z, 0, -moonOffset.x).normalize()
const shadowUp = v().crossVectors(moonOffset, shadowRight).normalize()
const moonRim = new T.Color(0xc2e3f1), dawnRim = new T.Color(0xffce91)
const soulShapes = new Set(['wave_triple', 'meteor_cleave', 'frost_nova', 'thunder_chain', 'vortex_pull', 'phantom_clone'])
const smooth = (n: number) => {
  const k = clamp(n, 0, 1)
  return k * k * (3 - 2 * k)
}
const gateCenter = { x: gateX, z: gateZ }
const sendoff = [
  { kind: 'elder', x: gateX - 1.15, z: gateZ + 18.1 },
  { kind: 'master', x: gateX + 1.15, z: gateZ + 18.5 },
  { kind: 'swift', x: gateX + 7.75, z: gateZ + 18.0 }
] as const

function departingStudent(s: World): FigurePose {
  const progress = s.phase === 'victory' ? 1 : clamp((s.sceneTick - 132) / 260, 0, 1)
  // Ease the first and last few footfalls while keeping the middle of the climb at walking pace.
  const edge = .08
  const travel = progress < edge ? progress ** 2 / (2 * edge * (1 - edge))
    : progress > 1 - edge ? 1 - (1 - progress) ** 2 / (2 * edge * (1 - edge))
    : (progress - edge / 2) / (1 - edge)
  const point = gateWalk(travel)
  return { ...s.player, ...point, facing: direction(point, gateCenter), mode: 'idle', stop: 0, struckFrame: undefined, frostUntil: undefined,
    stride: .046 * smooth(progress / edge) * smooth((1 - progress) / edge) }
}
function cameraFloor(x: number, z: number) {
  const floor = terrainY(x, z) + 0.32
  if (!inBridge(z)) return floor
  const shoulder = Math.abs(x - centerX(z)) - roadWidth(z)
  if (shoulder > 0.43) return floor
  return Math.max(floor, groundY(x, z) + (Math.abs(shoulder + 0.05) < 0.48 ? 1.46 : 0.32))
}
const ids = ['overview', 'student', 'master', 'gate', 'combat', 'duel', 'bridge', 'loot', 'spell'] as const
export const cameraPresets = ids.map((id, i) => ({
  id,
  label: ['古道远眺', '关门弟子', '独腿宗师', '殿门', '出刀', '拔拐', '石桥', '灵宝', '落剑'][i]
}))

function buildMountainPassEnvironment(renderer: T.WebGLRenderer) {
  const envScene = new T.Scene()
  const dome = new T.Mesh(new T.SphereGeometry(12, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec3 direction;
      void main() {
        vec3 d = normalize(direction);
        vec3 zenith = vec3(.045, .082, .165), horizon = vec3(.11, .17, .26);
        vec3 snow = vec3(.035, .052, .082), silver = vec3(.55, .72, .98), amber = vec3(.42, .21, .07);
        vec3 sky = mix(snow, horizon, smoothstep(-.48, -.02, d.y));
        sky = mix(sky, zenith, smoothstep(.0, .82, d.y));
        float moon = max(dot(d, normalize(vec3(.42, .66, -.88))), 0.);
        sky = mix(sky, silver, .86 * pow(moon, 13.)) + silver * (1.05 * pow(moon, 145.));
        float left = max(dot(d, normalize(vec3(-.85, -.32, .38))), 0.);
        float right = max(dot(d, normalize(vec3(.9, -.29, -.2))), 0.);
        float fire = pow(left, 21.) + .96 * pow(right, 13.);
        sky = mix(sky, amber, fire) + amber * (.82 * pow(left, 75.) + .78 * pow(right, 60.));
        gl_FragColor = vec4(sky, 1.);
      }`
  }))
  envScene.add(dome)
  const generator = new T.PMREMGenerator(renderer)
  try {
    const env = generator.fromScene(envScene, .035)
    env.texture.name = '断刃关 · 冷月与双炉'
    return env.texture
  } finally {
    dome.geometry.dispose()
    dome.material.dispose()
    generator.dispose()
  }
}

function prepareLanternMaterials(...roots: T.Object3D[]) {
  // A flagstone can see sixteen lamp uniforms, but usually only one or two
  // spheres reach it. Skip the anisotropic BRDF when Three reports zero irradiance.
  const lightChunk = T.ShaderChunk.lights_fragment_begin.replace(
    /(getPointLightInfo\( pointLight,[\s\S]*?)(RE_Direct\( directLight,)/,
    '$1if ( directLight.visible ) $2'
  )
  const materials = new Set<T.MeshStandardMaterial>()
  for (const root of roots) root.traverse(node => {
    if (!(node instanceof T.Mesh)) return
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      if (mat instanceof T.MeshStandardMaterial) materials.add(mat)
    }
  })
  for (const mat of materials) {
    const compile = mat.onBeforeCompile
    const key = mat.customProgramCacheKey === T.Material.prototype.customProgramCacheKey
      ? () => compile.toString() : mat.customProgramCacheKey.bind(mat)
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', lightChunk)
    }
    mat.customProgramCacheKey = () => key() + '|finite-lanterns'
    mat.needsUpdate = true
  }
}

// Presentation beats keep running through local hitstop. A replay frame can be drawn
// repeatedly or sought directly, so its simulation timestamp remains authoritative.
class CombatLens {
  execution = 0
  parry = 0
  flash = 0
  kick = 0
  finalCut = false
  lowHp = 0
  readonly impact = new T.Vector4(.5, .5, 0, 0)
  private point = v()
  private clock = 0
  private displayTime = 0
  private executing = false
  private executionStart = -Infinity
  private cue?: World['highlight']
  private cueStart = -Infinity
  private shockFrame = -Infinity
  private shockStart = -Infinity

  update(s: World, t: number, delta: number, snap: boolean, reset: boolean) {
    const display = Number(document.timeline.currentTime) / 1000
    const replay = snap || t === s.frame / 60
    const elapsed = delta <= 0 ? 0 : replay ? delta : Math.max(delta, clamp(display - this.displayTime, 0, .1))
    this.displayTime = display
    if (reset) {
      this.clock = t
      this.executing = false
      this.finalCut = false
      this.cue = undefined
      this.executionStart = this.cueStart = this.shockFrame = this.shockStart = -Infinity
    } else this.clock += elapsed

    const p = s.player, cue = s.highlight
    if (p.mode === 'execute' && !this.executing) this.executionStart = this.clock - p.age / 60
    this.executing = p.mode === 'execute'
    if (cue && (cue.frame !== this.cue?.frame || cue.kind !== this.cue.kind)) {
      this.cueStart = this.clock - Math.max(0, s.frame - cue.frame) / 60
      this.finalCut = this.executing && cue.kind === 'final'
    }
    this.cue = cue
    const age = this.clock - this.executionStart, contact = strikes.judgment.impact / 60
    const cueAge = this.clock - this.cueStart
    this.execution = smooth(age / contact) * (1 - smooth((age - contact) / (.32 - contact)))
    this.parry = cue?.kind === 'parry' ? smooth(cueAge / .032) * (1 - smooth((cueAge - .032) / .088)) : 0
    const hit = cue?.kind === 'execute' || (this.finalCut && cue?.kind === 'final') ? cueAge
      : this.executing && p.age >= strikes.judgment.impact ? age - contact : Infinity
    this.flash = hit >= 0 ? 1 - smooth(hit / .115) : 0
    this.kick = this.flash > 0 ? .055 * this.flash * Math.cos(hit * 91) : 0
    const hp = p.maxHp > 0 ? p.hp / p.maxHp : 1
    const target = clamp((.35 - hp) / .30, 0, 1)
    this.lowHp = reset || snap || hp >= 1 ? target : T.MathUtils.damp(this.lowHp, target, 9, elapsed)
  }

  projectImpact(s: World, camera: T.PerspectiveCamera, effects: Effects) {
    const cue = s.highlight, air = effects.airPulse
    let frame = -Infinity, energy = 0, fromAir = false
    if (cue && s.frame >= cue.frame && s.frame - cue.frame <= 11) {
      frame = cue.frame
      energy = cue.kind === 'dodge' ? .38 : 1
      this.point.set(cue.x, groundY(cue.x, cue.z) + 1.05, cue.z)
    }
    for (const e of s.effects) {
      const landing = e.type === 'sword_judgment'
      const metal = e.type === 'bladeImpact' || e.type === 'clash' || (e.type === 'parry' && e.emphasis)
      if (!landing && !(air.w > 0 && (metal || e.type === 'bladeWave'))) continue
      // The judgment spell emits its earth strike on frame 38.
      const age = e.age - (landing ? 38 : 0), born = s.frame - age
      if (age < 0 || age > 11 || born < frame) continue
      const contact = metal ? effects.impactEvidence(e.id) : undefined
      if (born === frame && !contact) continue
      const power = landing || e.emphasis ? 1 : e.type === 'bladeWave' ? .18 : .55
      energy = Math.max(born === frame ? energy : 0, power)
      frame = born
      fromAir = !landing && !contact
      if (contact) this.point.fromArray(contact.point)
      else this.point.set(e.x, groundY(e.x, e.z) + (landing ? .18 : 1.05), e.z)
    }
    this.impact.w = 0
    if (!energy || frame < this.shockFrame) return
    if (frame !== this.shockFrame) {
      this.shockFrame = frame
      this.shockStart = this.clock - (s.frame - frame) / 60
    }
    const u = clamp((this.clock - this.shockStart) / .18, 0, 1)
    if (u >= 1) return
    this.point.project(camera)
    if (this.point.z < -1 || this.point.z > 1) return
    this.impact.set(fromAir ? air.x : this.point.x * .5 + .5, fromAir ? air.y : this.point.y * .5 + .5,
      .045 + .49 * (1 - (1 - u) ** 2), energy * (1 - smooth(u)))
  }
}

export class View {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(49, 1, 0.09, 320)
  registry = new AssetRegistry()
  effects = new Effects()
  private terrain = new Terrain()
  readonly grass = new FrostGrass()
  private sky: T.Mesh
  private scenery: Scenery
  private hallCourt: { position: T.Vector3; battle: T.Vector3; farewell: T.Vector3 }[]
  private hallStaged = false
  private weather = new Weather()
  private rift = new Rift()
  private film = new Film()
  private moon = new T.DirectionalLight(0xa5c4f7, 1.55)
  private rimLight = new T.DirectionalLight(moonRim, .85)
  private lanternKey = new T.PointLight(0xffa25d, 0, 5.5, 2)
  private judgmentLight = new T.PointLight(0xffbb69, 0, 11, 2)
  private figures = new Map<string, Figure>()
  private parked = new Map<string, Figure[]>()
  private staff = new T.Group()
  private staffSet = false
  private ratio = Math.min(devicePixelRatio || 1, 1.68)
  private maxRatio = this.ratio
  private lastPresentation = 0
  private presentedMs = 0
  private presentedFrames = 0
  private slowWindows = 0
  private stableWindows = 0
  private renderedFrame = 0
  private cameraShake = v()
  private cameraPush = v()
  private at = v()
  private readonly chest = v()
  private readonly focusOffset = v()
  private handoff = 0.45
  private readonly returnRotation = new T.Quaternion()
  private preset = 'auto'
  private lastCamera = ''
  private lastTime = 0
  private pointerLook = 0
  private yaw = 0
  private highlight = 0
  private speedFov = 0
  private spellFov = 0
  private executionFov = 0
  private readonly combatLens = new CombatLens()
  private spellShake = v()
  private readonly boom = v()
  private readonly safeEye = v()
  private readonly lockMark = new T.Sprite(new T.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }))
  private ray = new T.Raycaster()
  private loaded = 0
  loadError = ''
  ready = false
  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance'
    })
    const r = this.renderer
    r.setClearColor(0x5c7486)
    r.toneMapping = T.ACESFilmicToneMapping
    r.toneMappingExposure = 0.91
    r.outputColorSpace = T.SRGBColorSpace
    r.shadowMap.enabled = true
    // r187 implements soft, radius-controlled PCF here. PCFSoftShadowMap was retired.
    r.shadowMap.type = T.PCFShadowMap
    this.scene.environment = buildMountainPassEnvironment(r)
    this.scene.environmentIntensity = .78
    this.scene.fog = new T.FogExp2(0x0b121c, .0068)
    this.scene.add(new T.HemisphereLight(0xa2b9d8, 0x48586d, .76))
    this.moon.castShadow = true
    this.moon.shadow.mapSize.set(2048, 2048)
    const sh = this.moon.shadow.camera
    Object.assign(sh, { left: -22, right: 22, top: 22, bottom: -22, near: .5, far: 62 })
    sh.updateProjectionMatrix()
    this.moon.shadow.radius = 1.6
    this.moon.shadow.bias = -.00016
    this.moon.shadow.normalBias = .014
    this.scene.add(this.moon, this.moon.target, this.rimLight, this.rimLight.target, this.lanternKey, this.judgmentLight)
    const mark = document.createElement('canvas')
    mark.width = mark.height = 64
    const pen = mark.getContext('2d')!
    pen.translate(32, 32)
    pen.rotate(Math.PI / 4)
    pen.shadowBlur = 5
    pen.shadowColor = '#251907'
    pen.strokeStyle = '#917042'
    pen.lineWidth = 4
    pen.strokeRect(-14, -14, 28, 28)
    pen.strokeStyle = '#f3d49b'
    pen.lineWidth = 2
    pen.strokeRect(-10, -10, 20, 20)
    pen.fillStyle = '#f3d49b'
    pen.fillRect(-2, -2, 4, 4)
    const map = new T.CanvasTexture(mark)
    map.colorSpace = T.SRGBColorSpace
    this.lockMark.material.map = map
    this.lockMark.material.depthTest = false
    this.lockMark.renderOrder = 12
    this.lockMark.visible = false
    this.scene.add(this.lockMark)
    this.sky = skyAndRanges(this.scene, this.terrain.rockUniforms)
    this.scenery = new Scenery(this.scene)
    // On the farewell set the lantern hall occupies the eastern terrace. Move
    // its stairs, lanterns, physical lights and screen-space halos together.
    const hall = this.scenery.root.getObjectByName('P03')!
    const fittings = this.scenery.root.children.filter(o => o === hall || o.name === 'P01')
    const lights = this.scene.children.filter(o => o instanceof T.PointLight)
    const terraceOffset = v(20, terrainY(hall.position.x + 20, hall.position.z) - terrainY(hall.position.x, hall.position.z), 0)
    this.hallCourt = [...fittings.map(o => o.position), ...lights.map(o => o.position), ...this.scenery.lamps]
      .filter(p => Math.hypot(p.x - hall.position.x, p.z - hall.position.z) < 9)
      .map(position => ({ position, battle: position.clone(), farewell: position.clone().add(terraceOffset) }))
    this.sky.layers.enable(1)
    this.scene.traverse((o) => { if (o instanceof T.Light) o.layers.enable(1) })
    this.scene.add(
      this.terrain.root,
      this.grass.root,
      this.weather.root,
      this.rift.root,
      this.effects.root,
      this.staff
    )
    this.resize()
    void this.load().catch((error) => {
      this.loadError = String(error)
      console.error('山门素材加载失败', error)
    })
  }
  private async load() {
    await waitForTitleGate()
    const lib = await catalog
    const group = async (p: Promise<unknown>) => {
      await p
      this.loaded++
    }
    await Promise.all([
      group(this.registry.discover()),
      group(this.terrain.load(lib.textures)),
      group(this.scenery.load(lib.props, lib.textures)),
      group(this.effects.load(lib.textures, this.scenery.models))
    ])
    // Decode and bind the first patrol before the player can cross the start seal.
    const firstPatrol: Kind[] = ['sentinel', 'sentinel', 'sentinel', 'elder', 'swift']
    for (const kind of firstPatrol) {
      const figure = new Figure(kind)
      this.registry.register(figure)
      this.parked.set(kind, [...(this.parked.get(kind) || []), figure])
    }
    this.effects.arts.prepareEchoes(this.figures.get('student'))
    prepareLanternMaterials(this.terrain.root, this.scenery.root)
    await this.film.warmScene(this.renderer, this.scene, this.camera, this.effects.arts.root, this.scenery)
    this.ready = true
    performance.mark('zhanyuan:pass-ready')
  }
  progress() {
    if (this.ready) return 1
    const fine = assetLoadRatio()
    const coarse = (this.loaded + this.registry.loaded / Math.max(1, this.registry.total)) * 0.235
    return Math.min(0.97, Math.max(fine * 0.94, coarse))
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth,
      h = this.canvas.clientHeight || innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    this.film.size(Math.max(1, Math.floor(w * this.ratio)), Math.max(1, Math.floor(h * this.ratio)))
  }
  setCaptureResolution() {
    this.maxRatio = this.ratio = 1
    this.resize()
  }
  tune(ms: number) {
    // Alternating 16/33 ms frames can still report a 16 ms median on a 60 Hz panel.
    const cost = this.presentedFrames >= 15 ? this.presentedMs / this.presentedFrames : ms
    this.presentedMs = this.presentedFrames = 0
    if (!this.ready || Number(document.timeline.currentTime) - this.lastPresentation > 100) return
    // Give shader and texture warm-up longer before sacrificing a native 1080p frame.
    const supersampled = this.canvas.width * this.canvas.height > 1920 * 1080
    this.slowWindows = cost > (supersampled ? 24.5 : 21.5) ? this.slowWindows + 1 : 0
    this.stableWindows = cost < 17 && this.ratio < this.maxRatio ? this.stableWindows + 1 : 0
    if (this.slowWindows >= (supersampled ? 6 : 5) && this.ratio > .68) {
      // CPU submission and presentation do not shrink with the number of shaded pixels.
      const scale = clamp(Math.sqrt((15 - 4) / (cost - 4)), .72, .95)
      const floor = this.ratio > 1 ? 1 : .68
      this.ratio = Math.max(floor, Math.round(this.ratio * scale * 100) / 100)
      this.slowWindows = 0
      this.resize()
    } else if (this.stableWindows >= 40) {
      this.ratio = Math.min(this.maxRatio, this.ratio + .06)
      this.stableWindows = 0
      this.resize()
    }
  }
  look(value: number) {
    this.pointerLook = clamp(value, -1, 1)
  }
  movement(x: number, z: number) {
    const c = Math.cos(this.yaw), n = Math.sin(this.yaw)
    return { x: x * c + z * n, z: z * c - x * n }
  }
  cameraEvidence() {
    return { fov: this.camera.fov, yaw: this.yaw, lockVisible: this.lockMark.visible, highlight: this.highlight,
      spellFov: this.spellFov, spellShake: this.spellShake.toArray(), judgmentLight: this.judgmentLight.intensity,
      focusDistance: this.at.distanceTo(this.chest), eye: this.camera.position.toArray(), handoff: this.handoff,
      geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length, arts: this.effects.arts.evidence() }
  }
  private protectBoom(at: T.Vector3, eye: T.Vector3) {
    const ray = this.boom.subVectors(eye, at)
    const steps = Math.max(1, Math.ceil(ray.length() / 0.27))
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, x = at.x + ray.x * u, z = at.z + ray.z * u, y = at.y + ray.y * u
      if (y < cameraFloor(x, z)) {
        eye.copy(at).addScaledVector(ray, Math.max(0.08, (i - 1) / steps))
        break
      }
    }
  }
  aim(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect(),
      p = v()
    this.ray.setFromCamera(
      new T.Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2),
      this.camera
    )
    const ray = this.ray.ray
    const plane = new T.Plane(v(0, 1, 0), -this.at.y + 0.85)
    // Above the horizon there is no ground point to pick, but the cursor still has an azimuth.
    if (!ray.intersectPlane(plane, p)) return { aimDX: ray.direction.x, aimDZ: ray.direction.z }
    for (let i = 0; i < 3; i++) {
      plane.constant = -groundY(p.x, p.z)
      if (!ray.intersectPlane(plane, p)) return { aimDX: ray.direction.x, aimDZ: ray.direction.z }
    }
    return { aimX: p.x, aimZ: p.z }
  }
  cameraPreset(id: string | number) {
    const k = typeof id === 'number' ? ids[Math.max(0, id - 1)] : id
    this.preset = ids.includes(k as (typeof ids)[number]) ? k : 'auto'
    this.lastCamera = ''
    this.handoff = 0.45
    return this.preset
  }
  private leash(at: T.Vector3) {
    this.focusOffset.subVectors(at, this.chest).clampLength(0, 3.5)
    at.copy(this.chest).add(this.focusOffset)
  }
  private followPose(s: World, focused: Actor | undefined, eye: T.Vector3, at: T.Vector3, t: number, dt: number, snap: boolean) {
    const p = s.player, py = groundY(p.x, p.z) + p.y, portrait = this.camera.aspect < 0.92
    const lead = focused || s.enemies.find((e) => e.id === s.token && e.hp > 0) || s.enemies.find((e) => e.hp > 0)
    const d = lead ? Math.hypot(lead.x - p.x, lead.z - p.z) : Infinity
    const near = 1 - smooth((d - 3) / 4)
    const angle = focused ? direction(focused, p) : this.pointerLook * Math.PI / 10
    const delta = Math.atan2(Math.sin(angle - this.yaw), Math.cos(angle - this.yaw))
    this.yaw += delta * (snap ? 1 : 1 - Math.exp(-dt * (focused ? 7.5 : 4.9)))
    const co = Math.cos(this.yaw), si = Math.sin(this.yaw)
    const monument = Math.max(1 - smooth(Math.abs(p.z - 21) / 9), 1 - smooth(Math.abs(p.z + 39) / 17))
    const lift = monument * (1 - near * 0.8)
    const breathe = Math.sin(t * (p.stride > 0.075 ? 6.8 : 1.7)) * 0.027
    const reach = portrait ? 8.2 : 6.8 + near * 0.95
    const eyeHeight = Math.max(4.35 + .75 * near, reach * .59)
    const share = lead ? near * 0.31 + (focused ? 0.09 : 0) : 0
    at.set(p.x + (lead ? (lead.x - p.x) * share : 0) + 0.43 * co - 1.1 * si,
      py + 1.25 + lift * 0.94, p.z + (lead ? (lead.z - p.z) * share : 0) - 1.1 * co - 0.43 * si)
    eye.set(p.x + reach * si + .42 * co, py + eyeHeight + breathe, p.z + reach * co - .42 * si)
    this.speedFov = T.MathUtils.damp(this.speedFov, p.stride > 0.078 || p.mode === 'counter' ? 3.5 : 0, 5.5, dt)
    return (portrait ? 54 : 60 - 7 * near) + this.speedFov
  }
  private spellCamera(s: World, at: T.Vector3, combatView: boolean) {
    let judgment: Effect | undefined, soul: Effect | undefined
    for (const e of s.effects) {
      if (e.owner !== s.player.id) continue
      if (e.type === 'sword_judgment' && e.age < 54) judgment = e
      else if (e.age < 14 && soulShapes.has(e.type)) soul = e
    }
    this.spellShake.set(0, 0, 0)
    this.judgmentLight.intensity = 0
    let lens = 0
    if (judgment) {
      const { x, z, age } = judgment
      const charge = smooth(age / 11) * (1 - smooth((age - 11) / 9))
      const flash = smooth((age - 11) / 5) * (1 - smooth((age - 16) / 38))
      this.judgmentLight.position.set(x, groundY(x, z) + 2.2, z)
      const landing = smooth((age - 35) / 3) * (1 - smooth((age - 38) / 12))
      this.judgmentLight.intensity = 5 * charge + 34 * flash * flash + 19 * landing
      if (combatView) {
        at.x += (x - at.x) * .095 * charge
        at.z += (z - at.z) * .095 * charge
        // The low kick carries the weight. A shorter, higher vibration dies out behind it.
        const hit = Math.max(0, age - 13)
        const damp = smooth((age - 12) / 2) * Math.exp(-hit / 9) * (1 - smooth((age - 27) / 6))
        this.spellShake.set(.029 * Math.sin(hit * .91), .091 * Math.cos(hit * .64) +
          .033 * Math.cos(hit * 1.76) * Math.exp(-hit / 6), .018 * Math.sin(hit * .67)).multiplyScalar(damp)
        lens = 1.8 * charge
      }
    }
    if (soul && combatView) {
      const age = soul.age, kick = .35 * Math.exp(-age / 4.7) * (1 - smooth((age - 8) / 6))
      this.spellShake.x += .029 * Math.sin(age * .94) * kick
      this.spellShake.y += .103 * Math.cos(age * .88) * kick
      this.spellShake.z += .017 * Math.cos(age) * kick
      lens = Math.max(lens, .43 * (1 - smooth(age / 14)))
    }
    return lens
  }
  private positionCamera(s: World, t: number, snap: boolean, dt: number, p = s.player) {
    const b = s.enemies.find((a) => a.kind === 'master') || s.master,
      py = groundY(p.x, p.z)
    this.chest.set(p.x, py + p.y + 1.12, p.z)
    const mode =
      this.preset !== 'auto'
        ? this.preset
        : s.phase === 'title'
          ? 'title'
          : this.highlight > 0 && s.highlight?.kind === 'final'
            ? 'play'
          : s.phase === 'bridgeIntro' ||
              s.phase === 'bridgeYield' ||
              (s.phase === 'interlude' && !!s.brothers)
            ? 'brothers'
            : s.phase === 'draw'
              ? 'draw'
              : s.phase === 'ending' && s.sceneTick < 135
                ? 'farewell'
                : s.phase === 'ending' || s.phase === 'victory'
                  ? 'gate'
                  : s.phase === 'interlude'
                    ? 'forge'
                    : b.mode === 'awaken' && s.stage === 3
                      ? 'duel'
                      : 'play'
    const portrait = this.camera.aspect < 0.92
    let eye = v(),
      at = v(),
      fov = 47,
      horizontalShift = 0
    const focused = s.focusId ? s.enemies.find((a) => a.id === s.focusId && a.hp > 0) : undefined
    this.lockMark.visible = !!focused && mode === 'play'
    const framesToPlay = this.preset !== 'auto' ? Infinity
      : mode === 'brothers' && s.phase === 'bridgeIntro' ? 218 - s.sceneTick
      : mode === 'draw' ? (s.ruleset === '2.0' ? 913 : 138) - s.sceneTick
      : mode === 'duel' && b.mode === 'awaken' ? b.duration - b.age
      : Infinity
    if (mode !== 'play' && framesToPlay > 32) this.yaw = this.speedFov = 0
    if (mode === 'title') {
      const drift = 0.055 * Math.sin(t * 0.18)
      eye = v(p.x + 0.32 + drift, py + 1.13, p.z + (portrait ? 3.65 : 2.63))
      at = v(p.x + (portrait ? 0.12 : 0.64), py + (portrait ? 1.57 : 1.14), p.z)
      fov = portrait ? 47 : 35
    } else if (mode === 'play') {
      fov = this.followPose(s, focused, eye, at, t, dt, snap)
    } else if (mode === 'overview' && s.stage === 1 && s.enemies.some((e) => e.kind === 'sentinel')) {
      const foe = s.enemies.find((e) => e.hp > 0) || p
      at = v((p.x + foe.x) / 2, groundY(foe.x, foe.z) + 1.12, (p.z + foe.z) / 2 - 0.8)
      eye = at.clone().add(v(-2.36, 1.03, 4.63))
      fov = 44
    } else if (mode === 'overview' || mode === 'bridge') {
      const z = mode === 'bridge' ? Math.min(11, p.z + 2) : p.z
      at = v(centerX(z - 9), groundY(0, z - 9) + 1.38, z - 9)
      eye = v(centerX(z) + 4.0, groundY(0, z) + 3.25, z + 5.65)
      fov = 52
      if (mode === 'bridge' && s.brothers && s.enemies.length === 2) {
        const [a, b] = s.enemies
        const z = (a.z + b.z + p.z) / 3,
          x = (a.x + b.x + p.x) / 3
        at = v(x, groundY(x, z) + 0.94, z)
        eye = at.clone().add(v(3.67, 1.21, 4.21))
        fov = 41
      } else if (mode === 'bridge') {
        at = v(centerX(z) - 0.8, groundY(0, z) - 0.65, z - 3)
        eye = v(centerX(z) + 12.6, groundY(0, z) + 3.75, z + 8.2)
        fov = 55
      }
    } else if (mode === 'brothers') {
      const [a, b] = s.enemies
      const mid = v(
        (a.x + b.x) * 0.5,
        (groundY(a.x, a.z) + groundY(b.x, b.z)) * 0.5 + 0.98,
        (a.z + b.z) * 0.5
      )
      const pan = smooth(s.sceneTick / 150)
      if (s.phase === 'bridgeIntro') {
        at = mid
        eye = at.clone().add(v(1.5 - pan * 0.55, 0.65, 5.9 - pan * 0.75))
        fov = 41
      } else {
        // Film diagonally down the rail so both silhouettes fit beside the forged scroll.
        const sideways = v(b.x - a.x, 0, b.z - a.z).normalize()
        const normal = v(-sideways.z, 0, sideways.x)
        if (normal.z < 0) normal.negate()
        const forward = sideways.clone().multiplyScalar(-0.86).addScaledVector(normal, 0.51).normalize()
        const right = v(forward.z, 0, -forward.x)
        const panel = s.phase === 'interlude' && !portrait
        at = mid.clone().addScaledVector(right, panel ? 0 : -0.27 * (1 - pan))
        eye = at.clone().addScaledVector(forward, panel ? 8.7 : 7.3 - pan * 0.6)
        eye.y += panel ? 1.92 : 1.52 - pan * 0.22
        fov = panel ? 43 : 40
      }
    } else if (mode === 'forge') {
      const a = s.master,
        y = groundY(a.x, a.z)
      at = v(a.x + 1.48, y + 0.99, a.z - 0.18)
      eye = v(a.x + 0.96, y + 1.51, a.z + 4.6)
      fov = 42
    } else if (mode === 'farewell' || mode === 'gate') {
      const settled = s.phase === 'victory', travel = settled ? 1 : smooth((s.sceneTick - 82) / 294)
      const scroll = portrait ? 0 : settled ? 1 : smooth((s.sceneTick - 453) / 121)
      eye.set(gateX + 4.95 + .55 * travel + .68 * scroll, 0, gateZ + 34.4 - 1.15 * travel)
      eye.y = 13.12 + .24 * travel
      const axis = v(gateX - eye.x, 0, gateZ - eye.z), distance = axis.length()
      axis.normalize()
      // Fit the nearest possible eave and the nearest soles inside the *visible*
      // letterbox. Averaging their sight angles keeps headroom as the dolly moves.
      const nearEave = distance - .5 * (Math.abs(axis.x) * gateCrownBounds.width + Math.abs(axis.z) * gateCrownBounds.depth)
      const high = Math.atan2(this.scenery.gate.root.position.y + gateCrownBounds.height - eye.y, nearEave)
      const low = Math.min(...sendoff.map(({ x, z }) =>
        Math.atan2(groundY(x, z) - .06 - eye.y, (x - eye.x) * axis.x + (z - eye.z) * axis.z - .35)))
      const pitch = (high + low) * .5
      at.set(gateX, eye.y + distance * Math.tan(pitch), gateZ)
      const safeHeight = Math.min(.71, .905 * this.camera.aspect / 2.35)
      fov = 2 * T.MathUtils.radToDeg(Math.atan(Math.tan((high - low) * .5) / safeHeight))
      horizontalShift = portrait ? 0 : -.08 + .42 * scroll
    } else if (mode === 'draw' || mode === 'master' || mode === 'duel') {
      const a = s.phase === 'draw' ? s.master : b,
        y = groundY(a.x, a.z) + a.y
      at = v(a.x, y + 1.14, a.z)
      eye = v(
        a.x - 2.68 + (s.phase === 'draw' ? Math.sin(s.sceneTick / 240) * 0.84 : 0),
        y + 1.23,
        a.z + 4.52
      )
      fov = mode === 'master' ? 35 : 39
      if (mode === 'duel' && (b.mode === 'awaken' || Math.hypot(p.x - a.x, p.z - a.z) < 3.1)) {
        const between = v(p.x - a.x, 0, p.z - a.z).normalize(),
          side = v(between.z, 0, -between.x)
        at = v(a.x, y + 1.02, a.z).addScaledVector(
          between,
          Math.min(0.75, Math.hypot(p.x - a.x, p.z - a.z) * 0.48)
        )
        eye = at
          .clone()
          .addScaledVector(side, b.mode === 'awaken' ? 4.63 : 3.64)
          .addScaledVector(between, 1.1)
          .add(v(0, 0.45, 0))
        fov = 43
      }
      if (s.phase === 'draw' && s.sceneTick > 845) {
        eye.add(v(-0.55, 0.51, 1.6))
        fov = 46
      }
    } else if (mode === 'loot') {
      const flight = s.drops.find(d => d.flight >= 0)
      const receipt = !flight ? s.effects.find(e => e.type === 'pickup' && e.x2 !== undefined) : undefined
      const d = flight || s.drops.find(d => d.item === 'L02') || s.drops[0]
      const x = receipt?.x2 ?? (d ? d.x + d.dx : p.x), z = receipt?.z2 ?? (d ? d.z + d.dz : p.z)
      const rare = receipt ? receipt.hue === 43 : d?.item === 'L02'
      at = v(x, groundY(x, z) + (rare ? 2.42 : 1.29), z)
      if (flight || receipt) {
        at.y = groundY(x, z) + 1.45
        at.lerp(this.chest, .56)
        eye = at.clone().add(v(3.25, 1.01, 3.08))
      } else eye = at.clone().add(v(3.02, 1.48, 6.73))
      fov = 46
    } else if (mode === 'spell') {
      const event = [...s.effects]
        .reverse()
        .find((e) =>
          [
            'wave_triple',
            'sword_judgment',
            'meteor_cleave',
            'thunder_chain',
            'vortex_pull',
            'frost_nova',
            'phantom_clone',
            'ignition'
          ].includes(e.type)
        )
      const a = event || p
      at = v(a.x, groundY(a.x, a.z) + 1.12, a.z)
      eye = at.clone().add(v(4.8, 4.9, 6.3))
      fov = 48
      if (event?.type === 'sword_judgment') {
        at.y += .85
        eye = at.clone().add(v(-5.0, 4.0, 8.2))
      } else if (event?.type === 'wave_triple') {
        const front = v(Math.sin(event.angle), 0, Math.cos(event.angle))
        const side = v(front.z, 0, -front.x)
        at.addScaledVector(front, event.size * .31)
        at.y -= .22
        eye = at.clone().addScaledVector(side, 5.9).addScaledVector(front, -3.75)
        eye.y += 2.17
      }
    } else if (mode === 'student') {
      const front = v(Math.sin(p.facing), 0, Math.cos(p.facing)), side = v(front.z, 0, -front.x)
      at = v(p.x, py + .96, p.z).addScaledVector(front, .16)
      const running = p.stride > .075
      eye = at.clone().addScaledVector(side, running ? -2.75 : 1.36).addScaledVector(front, running ? 1.8 : 3.04)
      eye.y += .34
      fov = 39
    } else {
      const fwd = v(Math.sin(p.facing), 0, Math.cos(p.facing)),
        side = v(Math.cos(p.facing), 0, -Math.sin(p.facing))
      at = v(p.x, py + 1.13, p.z).addScaledVector(fwd, 0.65)
      eye = at
        .clone()
        .addScaledVector(side, -3.46)
        .addScaledVector(fwd, 0.36)
        .add(v(0, 0.48, 0.44))
      fov = 47
    }
    if (mode === 'combat') {
      const id = [...s.effects].reverse().find((e) => e.type === 'bladeImpact' && e.source === p.id)?.owner
      const other = s.enemies.find((e) => e.id === id) || s.enemies.find((e) => e.hp > 0)
      if (other) {
        const bearing = v(other.x - p.x, 0, other.z - p.z).normalize()
        const side = v(bearing.z, 0, -bearing.x)
        at = v((p.x + other.x) * 0.5, (py + groundY(other.x, other.z)) * 0.5 + 1.02, (p.z + other.z) * 0.5)
        eye = at
          .clone()
          .addScaledVector(side, -3.38)
          .addScaledVector(bearing, -0.42)
          .add(v(0, 0.51, 0))
        fov = 42
      }
    }
    if (['combat', 'execution', 'duel', 'bridge', 'overview', 'spell'].includes(mode)) {
      const offset = eye.clone().sub(at)
      const blocked = (pos: T.Vector3) => {
        const from = pos.clone().sub(at),
          len = from.x * from.x + from.z * from.z
        const crosses = (x: number, z: number, r: number, h: number) => {
          const u = T.MathUtils.clamp(
            ((x - at.x) * from.x + (z - at.z) * from.z) / Math.max(0.001, len),
            0.1,
            1.04
          )
          const y = at.y + u * from.y - groundY(x, z)
          return (
            y > -0.22 && y < h + 0.32 && Math.hypot(at.x + u * from.x - x, at.z + u * from.z - z) < r + 0.29
          )
        }
        return (
          archColumns.some((p) => crosses(p.x, p.z, 0.62, 7)) ||
          placements.some(
            (p) =>
              p.id !== 'P02' &&
              crosses(
                p.x,
                p.z,
                p.id === 'P04' ? p.height * 0.32 : p.id === 'P03' ? 6.2 : p.id === 'P06' ? 1.6 : 1.0,
                p.height
              )
          )
        )
      }
      if (blocked(eye)) {
        for (const rad of [
          Math.PI,
          0.32,
          -0.32,
          Math.PI - 0.32,
          Math.PI + 0.32,
          0.7,
          -0.7,
          2.4,
          -2.4,
          1.36,
          -1.36
        ]) {
          const alt = offset
            .clone()
            .applyAxisAngle(v(0, 1, 0), rad)
            .add(at)
          if (!blocked(alt)) {
            eye = alt
            break
          }
        }
      }
    }
    if (portrait && !['title', 'play', 'farewell', 'gate'].includes(mode)) fov += 13
    if (framesToPlay <= 32) {
      const endEye = v(), endAt = v(), mix = smooth(1 - framesToPlay / 32)
      const endFov = this.followPose(s, focused, endEye, endAt, t, dt, snap)
      this.leash(endAt)
      this.protectBoom(endAt, endEye)
      eye.lerp(endEye, mix)
      at.lerp(endAt, mix)
      fov = T.MathUtils.lerp(fov, endFov, mix)
    }
    if (this.preset === 'auto' && this.highlight && s.highlight) {
      const cue = s.highlight, k = this.highlight
      at.x += (cue.x - at.x) * 0.18 * k
      at.z += (cue.z - at.z) * 0.18 * k
    }
    const actionView = mode === 'play' || mode === 'execution' || mode === 'combat'
    const cut = actionView ? this.combatLens.execution : 0
    const parry = actionView ? this.combatLens.parry : 0
    at.y += .15 * cut
    const lens = this.spellCamera(s, at, mode === 'play' || mode === 'combat' || mode === 'spell')
    const enteringPlay = mode === 'play' && !!this.lastCamera && this.lastCamera !== mode
    if (enteringPlay) this.handoff = 0
    const returning = mode === 'play' && this.handoff < 0.45
    if (mode === 'play') {
      this.leash(at)
      this.protectBoom(at, eye)
    }
    const rate = returning ? 1.5 + 8.3 * smooth(this.handoff / 0.45) : 9.8
    const blend = !returning && (snap || mode !== this.lastCamera) ? 1 : 1 - Math.exp(-dt * rate)
    if (returning) this.returnRotation.copy(this.camera.quaternion)
    this.camera.position.sub(this.cameraShake).sub(this.cameraPush).lerp(eye, blend)
    this.cameraPush.set(0, 0, 0)
    this.cameraShake.set(0, 0, 0)
    if (actionView) {
      const hit = [...s.effects].reverse().find((e) => !!e.emphasis && e.age < 16)
      if (hit) {
        const k = (1 - hit.age / 16) ** 2 * (hit.emphasis === 'heavy' ? 0.088 : 0.125)
        this.cameraShake.set(
          Math.sin(hit.age * 2.5 + 0.9) * k,
          Math.cos(hit.age * 2.1) * k * 0.63,
          Math.sin(hit.age * 1.3) * k * 0.32
        )
      }
    }
    if (mode === 'duel' && b.mode === 'awaken') {
      const kick = Math.exp(-b.age / 8) * .16 + Math.exp(-Math.abs(b.age - 31) / 5) * .085
      this.cameraShake.set(Math.sin(b.age * 1.7) * kick, Math.cos(b.age * 1.4) * kick * .72, 0)
    }
    this.cameraShake.add(this.spellShake)
    this.at.lerp(at, blend)
    if (mode === 'play') {
      this.leash(this.at)
      this.safeEye.copy(this.camera.position)
      this.protectBoom(this.at, this.safeEye)
      this.camera.position.lerp(this.safeEye, returning ? smooth(this.handoff / 0.45) : 1)
    }
    const cue = s.highlight?.kind
    const genericPush = this.preset === 'auto' && cue !== 'execute' && cue !== 'parry' && !(cue === 'final' && this.combatLens.finalCut)
      ? .85 * this.highlight : 0
    const push = Math.max(.55 * cut, .17 * parry, genericPush)
    if (push > 0) this.cameraPush.subVectors(this.at, this.camera.position).setLength(push)
    if (actionView) this.cameraShake.y += this.combatLens.kick
    this.camera.position.add(this.cameraPush).add(this.cameraShake)
    const eyePos = this.camera.position
    eyePos.y = Math.max(eyePos.y, cameraFloor(eyePos.x, eyePos.z))
    // Remove the previous optical impulse before following the base lens, even on a repeated replay frame.
    const baseFov = this.camera.fov + this.spellFov + this.executionFov
    this.executionFov = 3.4 * cut
    this.camera.fov = T.MathUtils.lerp(baseFov, fov, blend) - lens - this.executionFov
    this.spellFov = lens
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.at)
    if (returning) {
      this.handoff = Math.min(0.45, this.handoff + dt)
      // The camera may return from a distant subject (or a skipped film). Ease the
      // optical axis as well as the dolly, even though the gameplay focus is leashed.
      this.camera.quaternion.slerp(this.returnRotation, (1 - blend) * (1 - smooth(this.handoff / 0.45)))
    }
    this.camera.updateMatrixWorld()
    if (horizontalShift) {
      this.camera.projectionMatrix.elements[8] += horizontalShift
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    }
    if (focused && this.lockMark.visible) {
      this.lockMark.position.set(focused.x, groundY(focused.x, focused.z) + 1.23 + focused.y, focused.z)
      this.lockMark.scale.setScalar(this.camera.position.distanceTo(this.lockMark.position) * 0.039)
    }
    if (mode === 'brothers' && s.phase === 'interlude' && !portrait) {
      const xs = s.enemies.map((a) => v(a.x, groundY(a.x, a.z) + 0.93, a.z).project(this.camera).x)
      const shift = (Math.min(...xs) + Math.max(...xs)) * 0.5 + 0.49
      this.camera.projectionMatrix.elements[8] += shift
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    }
    this.lastCamera = mode
  }
  private actor(
    a: FigurePose,
    t: number,
    observer = false,
    forceBack = false,
    leaping = false,
    nearFoe = false,
    guardHeld = false
  ) {
    let f = this.figures.get(a.id)
    if (f && f.kind !== a.kind) {
      this.release(a.id)
      f = undefined
    }
    if (!f) {
      f = this.parked.get(a.kind)?.pop() || new Figure(a.kind)
      this.registry.register(f)
      this.figures.set(a.id, f)
      this.scene.add(f.root)
    }
    f.pose(a, t, observer, forceBack, leaping, this.renderedFrame, nearFoe, guardHeld)
  }
  private release(id: string) {
    const f = this.figures.get(id)!
    f.root.removeFromParent()
    this.figures.delete(id)
    this.parked.set(f.kind, [...(this.parked.get(f.kind) || []), f])
  }
  draw(s: World, t: number, snap = false, highlight = 0) {
    const ending = s.phase === 'ending' || s.phase === 'victory'
    this.highlight = ending ? 0 : highlight
    this.combatLens.update(s, t, t - this.lastTime, snap,
      !this.lastCamera || s.frame < this.renderedFrame || t < this.lastTime)
    // Freeze the displayed skin and weapon before a sidestep pivots the live rig.
    if (s.frame > this.renderedFrame) this.effects.captureTakeoff(s, this.figures.get(s.player.id))
    if (s.frame < this.renderedFrame) this.figures.get(s.player.id)?.animator?.resetHero()
    this.renderedFrame = s.frame
    const present = Number(document.timeline.currentTime), elapsed = present - this.lastPresentation
    if (snap || elapsed > 100) {
      this.presentedMs = this.presentedFrames = this.slowWindows = this.stableWindows = 0
    } else if (elapsed > 0) {
      this.presentedMs += Math.min(elapsed, 50)
      this.presentedFrames++
    }
    this.lastPresentation = present
    const dt = clamp(t - this.lastTime, 1 / 120, 0.12)
    this.lastTime = t
    const title = s.phase === 'title',
      draw = s.phase === 'draw',
      p = ending ? departingStudent(s) : s.player
    if (this.hallStaged !== ending) {
      this.hallStaged = ending
      for (const mark of this.hallCourt) mark.position.copy(ending ? mark.farewell : mark.battle)
    }
    this.positionCamera(s, t, snap, dt, p)
    this.sky.position.copy(this.camera.position)
    const phantom = p.mode === 'idle' && s.effects.find((fx) => fx.type === 'phantom_clone' && fx.age < 34)
    this.actor(
      title
        ? { ...p, facing: 1.08 + 0.025 * Math.sin(t * 0.61) }
        : phantom && !ending && !draw
          ? { ...p, mode: 'light', combo: 1, age: phantom.age, duration: 34, facing: phantom.angle }
          : p,
      t,
      false,
      title || ending || s.phase === 'bridgeYield',
      false,
      !title && !ending && s.phase === 'battle' && s.enemies.some(e =>
        e.hp > 0 && e.mode !== 'yield' && (e.x - p.x) ** 2 + (e.z - p.z) ** 2 <= 6.5 ** 2),
      s.guardHeld
    )
    this.lanternKey.intensity = title ? 8.2 + 0.24 * Math.sin(t * 4.6) : ending ? 24 : 11 * this.combatLens.flash
    if (ending) {
      const master = sendoff[1]
      this.lanternKey.position.set(master.x - 1.8, groundY(master.x, master.z) + 3.3, master.z + 2.15)
    }
    if (title) this.lanternKey.position.set(p.x + 1.35, groundY(p.x, p.z) + 1.93, p.z + 1.25)
    if (!title && !ending && this.combatLens.flash) {
      const contact = s.highlight || p
      this.lanternKey.position.set((contact.x + p.x) * .5, groundY(contact.x, contact.z) + 2.04, (contact.z + p.z) * .5)
        .lerp(this.camera.position, .20)
    }
    if (s.phase === 'interlude') this.figures.get(p.id)!.root.visible = false
    ;(this.sky.material as T.ShaderMaterial).uniforms.moonAxis.value.set(
      title ? 0.36 : ending ? 1.9 : 0.61,
      title ? 0.222 : 0.3,
      -1
    )
    const filmTick = s.sceneTick - (s.ruleset === '2.0' ? 775 : 0)
    const seen = new Set([p.id])
    const watching = !ending && (s.stage < 3 || draw || (!s.bossEntered && s.stage === 3))
    if (watching) {
      this.actor(
        {
          ...s.master,
          mode: draw && filmTick > 32 ? 'heavy' : 'idle',
          age: Math.max(0, filmTick - 32),
          duration: 101,
          facing: s.phase === 'interlude' ? 0.18 : direction(s.master, p)
        },
        t,
        !draw || filmTick < 32,
        false,
        draw && filmTick > 52 && filmTick < 118
      )
      seen.add('master')
    }
    for (const a of s.enemies) {
      if (ending || (a.kind === 'master' && watching)) continue
      this.actor(a, t)
      if (this.preset === 'combat' && document.querySelector('.review-hidden'))
        this.figures.get(a.id)?.hideNameplate()
      seen.add(a.id)
    }
    if (ending) {
      for (const mark of sendoff) {
        this.actor({ ...s.master, ...mark, id: mark.kind, y: 0, mode: 'idle', age: 0, stride: 0,
          stop: 0, struckFrame: undefined, frostUntil: undefined, facing: direction(mark, gateCenter), farewell: true }, t, true)
        seen.add(mark.kind)
      }
    }
    for (const id of this.figures.keys()) if (!seen.has(id)) this.release(id)
    if (!this.staffSet) {
      const model = this.registry.looseStaff()
      if (model) {
        this.staff.add(model)
        this.staffSet = true
      }
    }
    this.staff.visible = !ending && s.stage === 3 && s.bossEntered && (!draw || filmTick >= 32)
    if (this.staff.visible) {
      const q = draw ? smooth((filmTick - 32) / 48) : 1,
        z = -46 + 6.5 * q,
        x = centerX(-46) - 1.4 * q
      this.staff.position.set(x, groundY(x, z) + 1.21 + Math.sin(q * Math.PI) * 2.8, z)
      this.staff.rotation.set(q * 0.25, q * 3.8, -0.18 + q * (Math.PI * 2 - 0.12))
    }
    const focus = this.moon.target.position.set(p.x, groundY(p.x, p.z), p.z)
    // Keep the shadow lattice stationary as the player crosses a flagstone.
    const texel = (this.moon.shadow.camera.right - this.moon.shadow.camera.left) / this.moon.shadow.mapSize.x
    const sx = focus.dot(shadowRight), sy = focus.dot(shadowUp)
    focus.addScaledVector(shadowRight, Math.round(sx / texel) * texel - sx)
    focus.addScaledVector(shadowUp, Math.round(sy / texel) * texel - sy)
    this.moon.position.copy(focus).add(moonOffset)
    const rimTarget = this.rimLight.target.position.set(p.x, this.chest.y, p.z)
    const dx = p.x - this.camera.position.x, dz = p.z - this.camera.position.z
    const reach = 8 / Math.max(.01, Math.hypot(dx, dz))
    this.rimLight.position.set(p.x + (dx + 1.1 * dz) * reach, rimTarget.y + 6.6, p.z + (dz - 1.1 * dx) * reach)
    const morning = s.phase === 'victory' ? 1 : ending ? smooth((s.sceneTick - 20) / 240) : 0
    this.rimLight.color.copy(moonRim).lerp(dawnRim, morning)
    this.rift.update(t)
    this.grass.update(t)
    this.weather.update(t, this.camera, title, s.stage === 3 && !ending)
    this.scenery.update(s, t, this.camera, this.chest, dt)
    this.effects.update(s, t, this.camera, this.figures)
    const flame = s.stage === 3 && s.bossPhase === 2 && !ending
    const fire = s.effects.find(e => e.type === 'meteor_cleave' || e.type === 'ignition')
    if (fire) {
      const heat = smooth(fire.age / 8) * (1 - smooth(fire.age / fire.life))
      this.terrain.bladeReflection(fire.x, groundY(fire.x, fire.z) + .85, fire.z, true, 5.6 * heat)
    } else {
      const blade = flame ? s.enemies.find(a => a.kind === 'master') || s.master : p
      this.terrain.bladeReflection(blade.x + .48 * Math.sin(blade.facing), groundY(blade.x, blade.z) + 1.05,
        blade.z + .48 * Math.cos(blade.facing), flame, flame ? 2.3 : p.mode === 'idle' ? .15 : 1.1)
    }
    this.terrain.reflect(this.renderer, this.scene, this.camera, groundY(p.x, p.z), snap)
    if (ending) this.combatLens.impact.w = 0
    else this.combatLens.projectImpact(s, this.camera, this.effects)
    this.film.render(
      this.renderer,
      this.scene,
      this.camera,
      this.scenery.lamps,
      t,
      this.combatLens.impact,
      title,
      this.highlight,
      ending ? 0 : this.combatLens.lowHp
    )
  }
  frameSubjects() {
    return Object.fromEntries(
      [...this.figures].map(([id, f]) => {
        const sample = (p: T.Vector3) => {
          const q = p.project(this.camera)
          return [(q.x + 1) * 0.5, (1 - q.y) * 0.5]
        }
        const root = f.root.getWorldPosition(v()),
          head = f.external?.getObjectByName('Head')?.getWorldPosition(v())
        return [
          id,
          {
            root: sample(root.clone()),
            head: head ? sample(head) : null,
            world: root.toArray(),
            visible: f.root.visible
          }
        ]
      })
    )
  }
  gateEvidence() {
    return {
      ...this.scenery.gate.evidence(),
      landscapeMaterials: this.scenery.materialEvidence(),
      snow: {
        size: this.weather.snow.image.width,
        linear: this.weather.snow.magFilter === T.LinearFilter,
        maximumPixels: this.weather.snow.userData.maxPixels
      }
    }
  }
  measureBridgeStances() {
    return Object.fromEntries(
      [...this.figures]
        .filter(([id]) => id === 'elder' || id === 'swift')
        .map(([id, f]) => [id, f.measureStance()])
    )
  }
  measureHands() {
    return Object.fromEntries([...this.figures].map(([id, f]) => [id, f.measureHandSurface()]))
  }
  measureHeroCarry() { return this.figures.get('student')?.measureCarry() }
  assetDetails() {
    return Object.fromEntries(
      [...this.figures].map(([id, f]) => [
        id,
        {
          body: f.external ? 'glb' : 'loading',
          bodyId: f.bodyId,
          weapon: f.currentWeapon,
          socket: f.blade.parent?.parent?.name || (f.sheathed ? f.backBone?.name : f.externalMount?.name),
          grip: f.gripMeasurement(),
          firstPose: f.animator?.firstPose,
          clips: [...(f.animator?.actions.keys() || [])],
          activeClip: f.animator?.current,
          sheathed: f.sheathed,
          root: f.root.position.toArray()
        }
      ])
    )
  }
}
