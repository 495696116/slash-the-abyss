import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { AssetRegistry } from './assets'
import { Landscape } from './landscape'
import { Effects, paintedShadow } from './effects'
import { Figure, weapon } from './figures'
import { direction, type Actor, type World } from './types'

const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const cameraIds = ['overview', 'student', 'master', 'gate', 'combat', 'duel'] as const
export const cameraPresets = cameraIds.map((id, i) => ({
  id,
  label: ['全景俯视', '主角近景', '师父拄拐', '巨门仰拍', '战斗挥刀', '拔拐对决'][i]
}))
const ease = (n: number) => {
  n = T.MathUtils.clamp(n, 0, 1)
  return n * n * (3 - 2 * n)
}
class Film {
  private large = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: true })
  private bright = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  private scene = new T.Scene()
  private camera = new T.Camera()
  private mesh: T.Mesh
  private pre: T.ShaderMaterial
  private finish: T.ShaderMaterial
  constructor() {
    const triangle = new T.BufferGeometry()
    triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    const vert = `varying vec2 st;void main(){st=position.xy*.5+.5;gl_Position=vec4(position,1.);}`
    this.pre = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { src: { value: this.large.texture } },
      vertexShader: vert,
      fragmentShader: `uniform sampler2D src;varying vec2 st;void main(){vec3 c=min(texture2D(src,st).rgb,vec3(2.2));float l=max(max(c.r,c.g),c.b);gl_FragColor=vec4(c*smoothstep(.55,1.35,l),1.);}`
    })
    this.finish = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
      uniforms: {
        src: { value: this.large.texture },
        glow: { value: this.bright.texture },
        px: { value: new T.Vector2() }
      },
      vertexShader: vert,
      fragmentShader: `uniform sampler2D src,glow;uniform vec2 px;varying vec2 st;void main(){
        vec3 c=texture2D(src,st).rgb,b=texture2D(glow,st).rgb*.16;
        for(int i=0;i<8;i++){float a=float(i)*.785398;vec2 v=vec2(cos(a),sin(a))*px;b+=texture2D(glow,st+v*2.4).rgb*.070+texture2D(glow,st+v*5.2).rgb*.035;}
        float vignette=1.-.155*pow(length((st-.5)*1.39),2.);gl_FragColor=vec4(min(vec3(2.2),(c+b*.22)*vignette),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
    })
    this.mesh = new T.Mesh(triangle, this.pre)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }
  size(w: number, h: number) {
    this.large.setSize(w, h)
    this.bright.setSize(Math.max(1, Math.floor(w / 5)), Math.max(1, Math.floor(h / 5)))
    this.finish.uniforms.px.value.set(5 / w, 5 / h)
  }
  render(r: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    r.setRenderTarget(this.large)
    r.render(scene, camera)
    this.mesh.material = this.pre
    r.setRenderTarget(this.bright)
    r.render(this.scene, this.camera)
    this.mesh.material = this.finish
    r.setRenderTarget(null)
    r.render(this.scene, this.camera)
  }
}
export class View {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(47, 1, 0.075, 245)
  registry = new AssetRegistry()
  land: Landscape
  effects = new Effects()
  figures = new Map<string, Figure>()
  shadows = new Map<string, T.Mesh>()
  private parked = new Map<string, Figure[]>()
  private film = new Film()
  private staff = weapon('W02')
  private staffLoaded = false
  private poseTime = new Map<string, number>()
  private follow = V(0, 0.75, 0)
  private preset = 'auto'
  private lastCamera = ''
  private ray = new T.Raycaster()
  private ground = new T.Plane(V(0, 1, 0), 0)
  private ratio = 1
  private width = 0
  private height = 0
  private keyLight: T.DirectionalLight
  private fill: T.HemisphereLight
  ready = false
  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false
    })
    const r = this.renderer
    r.setClearColor(0x080a12)
    r.toneMapping = T.ACESFilmicToneMapping
    r.toneMappingExposure = 1.12
    r.outputColorSpace = T.SRGBColorSpace
    const generator = new T.PMREMGenerator(r),
      room = new RoomEnvironment()
    const env = generator.fromScene(room, 0.035)
    this.scene.environment = env.texture
    this.scene.environmentIntensity = 0.5
    room.dispose()
    generator.dispose()
    this.scene.fog = new T.FogExp2(0x192331, 0.0126)
    this.fill = new T.HemisphereLight(0xc9e3f5, 0x82705d, 1.82)
    this.scene.add(this.fill)
    this.keyLight = new T.DirectionalLight(0xffdfac, 2.7)
    this.keyLight.position.set(-9, 15, 8)
    this.scene.add(this.keyLight)
    const rim = new T.DirectionalLight(0x97c8ed, 2.95)
    rim.position.set(4, 8, -12)
    this.scene.add(rim)
    const gateLamp = new T.DirectionalLight(0xc59174, 1.02)
    gateLamp.position.set(5, 7, 14)
    this.scene.add(gateLamp)
    this.land = new Landscape(this.scene)
    this.scene.add(this.effects.root, this.staff)
    this.ratio = Math.min(window.devicePixelRatio || 1, 1.26)
    this.resize()
    this.registry.discover()
    this.ready = true
  }
  resize() {
    this.width = this.canvas.clientWidth || window.innerWidth
    this.height = this.canvas.clientHeight || window.innerHeight
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(this.width, this.height, false)
    this.film.size(
      Math.max(1, Math.floor(this.width * this.ratio)),
      Math.max(1, Math.floor(this.height * this.ratio))
    )
  }
  tune(frameMs: number) {
    const max = Math.min(devicePixelRatio || 1, 1.26),
      next =
        frameMs > 21
          ? Math.max(0.68, this.ratio - 0.09)
          : frameMs < 14
            ? Math.min(max, this.ratio + 0.035)
            : this.ratio
    if (Math.abs(next - this.ratio) > 0.01) {
      this.ratio = next
      this.resize()
    }
  }
  aim(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(
      new T.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2
      ),
      this.camera
    )
    const p = this.ray.ray.intersectPlane(this.ground, new T.Vector3())
    return p ? { aimX: p.x, aimZ: p.z } : {}
  }
  cameraPreset(id: string | number) {
    const i = typeof id === 'number' ? cameraIds[id === 0 ? 0 : id - 1] : id
    this.preset = i === 'auto' || cameraIds.includes(i as (typeof cameraIds)[number]) ? i : 'auto'
    this.lastCamera = ''
    this.land.floor.forceUpdate = true
    return this.preset
  }
  private positionCamera(s: World, t: number, snap: boolean) {
    const p = s.player,
      boss = s.enemies.find((e) => e.kind === 'master') || s.master
    const portrait = this.camera.aspect < 0.92,
      wide = this.camera.aspect > 1.5
    const mode =
      this.preset === 'auto'
        ? s.phase === 'title'
          ? 'title'
          : s.phase === 'draw' || s.phase === 'ending'
            ? 'cinematic'
            : s.phase === 'victory'
              ? 'gate'
              : s.phase === 'interlude'
                ? 'master'
                : 'play'
        : this.preset
    let at = V(0, 0, 0),
      eye = V(0, 0, 0),
      fov = 44
    if (mode === 'title') {
      eye = V(1.67 + Math.sin(t * 0.12) * 0.13, 2.01, 8.5)
      at = V(wide ? -3.75 : -0.88, 3.22, -10.4)
      fov = portrait ? 62 : 53
    } else if (mode === 'play') {
      const near = s.enemies
        .filter((a) => a.hp > 0)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
      const lead = near.find((a) => a.id === s.token) || near[0]
      const dx = lead ? T.MathUtils.clamp(lead.x - p.x, -3.6, 3.6) : 0,
        dz = lead ? T.MathUtils.clamp(lead.z - p.z, -3.6, 3.6) : 0
      at = V(p.x + dx * 0.28, 0.82, p.z + dz * 0.28 - 0.42)
      eye = at.clone().add(V(0.62, 4.26, 5.74))
      fov = portrait ? 65 : 49
      if (s.stage === 3 && boss.mode === 'awaken') {
        const k = ease(boss.age / 17) * (1 - ease((boss.age - 55) / 28))
        const focus = V(boss.x, 1.04, boss.z)
        at.lerp(focus, k * 0.74)
        eye.lerp(focus.clone().add(V(2.6, 1.52, 4.28)), k * 0.73)
        fov -= k * 3.1
      }
      if (s.stage === 1 && s.stageTick < 84) {
        const u = 1 - ease(s.stageTick / 84)
        eye.lerp(V(1.56, 2.65, 7.95), u)
        at.lerp(V(-0.65, 2.28, -9.6), u)
        fov += 4 * u
      }
    } else if (mode === 'overview') {
      at = V(0, 0.35, -2.55)
      eye = V(9.65, 15.65, 17.35)
      fov = 47
    } else if (mode === 'student') {
      const f = V(Math.sin(p.facing), 0, Math.cos(p.facing)),
        side = V(Math.cos(p.facing), 0, -Math.sin(p.facing))
      at = V(p.x, 1.02, p.z).addScaledVector(f, 0.38)
      eye = at
        .clone()
        .addScaledVector(side, -3.87)
        .addScaledVector(f, 0.83)
        .add(V(0, 0.57, 0))
      fov = 39
    } else if (mode === 'master') {
      const observing = s.stage < 3 || s.phase === 'title',
        a = observing ? s.master : boss,
        y = observing ? 0.63 : 0
      at = V(a.x, y + 1.04, a.z)
      eye = V(a.x - 2.53, y + 1.34, a.z + 3.65)
      fov = 37
      if (s.phase === 'interlude' && !portrait) at.add(V(0.57, 0, 0.38))
    } else if (mode === 'gate') {
      at = V(0, 22, -59)
      eye = V(-4.95, 2.1, 3.45)
      fov = 55
    } else if (mode === 'combat') {
      at = V(p.x, 1.0, p.z - 0.16)
      eye = V(p.x + 3.37, 1.91, p.z + 3.6)
      fov = 45
    } else {
      const draw = s.phase === 'draw',
        end = s.phase === 'ending'
      const q = draw ? ease((s.sceneTick - 52) / 65) : 1
      const mz = draw ? -8.85 + (-2.4 + 8.85) * q : boss.z
      at = V((p.x + boss.x) * 0.5, 1.07 + (draw ? Math.sin(q * Math.PI) * 0.62 : 0), (p.z + mz) * 0.5)
      if (end && s.sceneTick > 98) {
        const k = ease((s.sceneTick - 98) / 99)
        at.lerp(V(0, 15, -48), k)
        eye = V(p.x + 3.65, 1.5, p.z + 3.15).lerp(V(-4.2, 2.15, 8), k)
        fov = 44 + k * 10
      } else {
        eye = draw ? V(at.x - 4.85, at.y + 0.65, at.z + 5.1) : V(at.x - 5.0, at.y + 0.91, at.z + 3.95)
        fov = draw ? 48 : 44
      }
    }
    if (portrait && !['play', 'title'].includes(mode)) fov += 14
    const cut = snap || this.lastCamera !== mode || this.preset !== 'auto'
    this.camera.position.lerp(eye, cut ? 1 : 0.115)
    this.follow.lerp(at, cut ? 1 : 0.115)
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.follow)
    this.camera.updateMatrixWorld(true)
    this.lastCamera = mode
  }
  private figure(id: string, kind: Actor['kind']) {
    let g = this.figures.get(id)
    if (g && g.kind !== kind) {
      this.release(id)
      g = undefined
    }
    if (!g) {
      g = this.parked.get(kind)?.pop()
      if (!g) {
        g = new Figure(kind)
        this.registry.register(g)
      }
      this.figures.set(id, g)
      this.scene.add(g.root)
      const shadow = paintedShadow()
      this.shadows.set(id, shadow)
      this.scene.add(shadow)
    }
    return g
  }
  private release(id: string) {
    const f = this.figures.get(id)
    if (f) {
      f.root.removeFromParent()
      this.parked.set(f.kind, [...(this.parked.get(f.kind) || []), f])
      this.figures.delete(id)
    }
    const shadow = this.shadows.get(id)
    if (shadow) {
      shadow.removeFromParent()
      shadow.geometry.dispose()
      ;(shadow.material as T.Material).dispose()
      this.shadows.delete(id)
    }
  }
  draw(s: World, time: number, snap = false) {
    this.positionCamera(s, time, snap)
    const present = new Set<string>(),
      draw = s.phase === 'draw',
      end = s.phase === 'ending' || s.phase === 'victory'
    const cinematic = draw ? s.sceneTick / 138 : 0,
      closing = end ? (s.phase === 'victory' ? 1 : s.sceneTick / 198) : 0
    const show = (a: Actor, observer = false) => {
      present.add(a.id)
      const f = this.figure(a.id, a.kind)
      let sample = a
      if (end && a.kind === 'master') sample = { ...a, mode: 'idle', facing: direction(a, s.player) }
      if (end && a.kind === 'student') sample = { ...a, mode: 'idle' }
      if (draw && a.kind === 'master' && cinematic > 0.25)
        sample = {
          ...a,
          mode: 'heavy',
          duration: 80,
          age: Math.max(0, (cinematic - 0.27) * 98),
          facing: direction(a, s.player)
        }
      if (draw && a.kind === 'student') sample = { ...a, mode: 'guard', facing: direction(a, s.master) }
      if (s.phase === 'title' && a.kind === 'student') sample = { ...a, facing: 2.98 }
      if (!this.poseTime.has(a.id) || a.stop <= 0) this.poseTime.set(a.id, time)
      f.pose(
        sample,
        this.poseTime.get(a.id)!,
        observer,
        cinematic,
        closing,
        s.phase === 'title' || (s.phase === 'victory' && a.kind === 'student')
      )
      if (observer) f.root.position.y = 0.633
      if (draw && a.kind === 'master') {
        const q = ease((s.sceneTick - 52) / 65)
        f.root.position.set(0.15 * q, 0.633 * (1 - q) + Math.sin(q * Math.PI) * 2.04, -8.85 + 6.45 * q)
      }
      const sh = this.shadows.get(a.id)!
      sh.visible = f.root.visible
      sh.position.set(f.root.position.x, observer ? 0.641 : 0.032, f.root.position.z)
    }
    show(s.player)
    if (s.stage < 3 || s.phase === 'title') show(s.master, true)
    for (const e of s.enemies) show(e, draw && s.sceneTick < 35)
    for (const id of this.figures.keys()) if (!present.has(id)) this.release(id)
    if (!this.staffLoaded && this.registry.status.W02 === 'glb') {
      const model = this.registry.looseStaff()
      if (model) {
        this.staff.clear()
        this.staff.add(model)
        this.staffLoaded = true
      }
    }
    this.staff.visible = s.stage === 3 && (!draw || s.sceneTick > 31) && (!end || closing < 0.5)
    if (this.staff.visible) {
      const q = draw ? ease((s.sceneTick - 32) / 48) : 1
      this.staff.position.set(
        -0.43 - 1.48 * q,
        1.69 * (1 - q) + Math.sin(q * Math.PI) * 2.8 + 0.91 * q,
        -8.83 + 6.85 * q
      )
      this.staff.rotation.set(q * 0.28, q * 3.6, -0.15 + q * (Math.PI * 2 - 0.17))
      if (end) {
        const f = this.figures.get('master'),
          grip = f?.blade.getWorldPosition(new T.Vector3())
        if (grip) this.staff.position.lerp(grip, ease((closing - 0.33) / 0.17))
      }
    }
    this.keyLight.color.setHex(s.stage === 3 ? 0xffc88e : 0xffdfb9)
    this.fill.color.setHex(s.stage === 2 ? 0xd1c7ef : 0xc7dff2)
    this.land.update(s, time, this.camera)
    this.effects.update(s, this.figures, time)
    if (snap) this.land.floor.forceUpdate = true
    this.film.render(this.renderer, this.scene, this.camera)
  }
  assetDetails() {
    return Object.fromEntries(
      [...this.figures.entries()].map(([id, f]) => {
        let skinnedMeshes = 0,
          trimmedTriangles = 0,
          joints = 0
        f.external?.traverse((o) => {
          if (o instanceof T.SkinnedMesh) {
            skinnedMeshes++
            joints = Math.max(joints, o.skeleton.bones.length)
            trimmedTriangles += o.userData.trimmedTriangles || 0
          }
        })
        return [
          id,
          {
            body: f.external ? 'glb' : 'procedural',
            weapon: f.currentWeapon,
            joints,
            skinnedMeshes,
            trimmedTriangles,
            clips: Object.keys(f.motionActions),
            socket: f.sheathed ? f.backSocket.parent?.name || 'Spine' : f.externalMount?.name || 'IK',
            stance: { ...f.stance },
            articulation: f.measureRig?.(),
            hand: f.externalMount?.name || 'IK'
          }
        ]
      })
    )
  }
}
