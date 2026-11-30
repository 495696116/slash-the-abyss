import * as T from 'three'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'
import { sentinelName, type Effect, type Kind } from './types'
import { CharacterAnimator, type FigurePose, type HeroBladeState } from './animator'
import { HeroClothSpring, reachBackGrip } from './hero-motion'
import { bladeFlame, offHand } from './equipment'
import { YieldStance } from './brothers'
import { bladeRadianceLimit, edgeEmbers } from './impact'
import { groundY } from './route'
import { WeaponSocket, thumbAxis, type Weapon } from './sockets'

// Closed-form displacement from one angular-velocity impulse, normalized to a
// unit first peak. Muscle recovery takes up the tail as the spine crosses neutral.
const decay = 24 * .42, frequency = 24 * Math.sqrt(1 - .42 ** 2)
const peakTime = Math.atan2(frequency, decay) / frequency
const peak = Math.exp(-decay * peakTime) * Math.sin(frequency * peakTime)
const headLag = .012, settleTime = .22, springEnd = settleTime - headLag
function hitSpring(seconds: number) {
  if (seconds <= 0 || seconds >= springEnd) return 0
  return Math.exp(-decay * seconds) * Math.sin(frequency * seconds) / peak *
    (1 - T.MathUtils.smoothstep(seconds, .15, springEnd))
}

type HitImpulse = { frame: number; toLocal: T.Quaternion; bend: T.Vector3 }
class EnemyHitReaction {
  private torso = new T.Vector3()
  private head = new T.Vector3()
  private arm = new T.Vector3()
  private joints: { bone: T.Object3D; base: T.Quaternion; bend: T.Vector3; share: number }[] = []
  private axis = new T.Vector3()
  private parent = new T.Quaternion()
  private rotation = new T.Quaternion()
  private actorRotation = new T.Quaternion()
  private hits: HitImpulse[] = []
  private applied = false
  private owner = ''
  private frame = -1
  private struck?: number
  private window = 0
  private opened?: number
  private guardStart = -Infinity
  private guardClosed = Infinity
  private guardFromHit = false
  constructor(rig: T.Group) {
    // C01–C06 all number their spine from the shoulders down: Spine is the chest.
    for (const [name, bend, share] of [
      ['Spine02', this.torso, .16], ['Spine01', this.torso, .19], ['Spine', this.torso, .45],
      ['neck', this.head, .12], ['Head', this.head, .08],
      ['RightShoulder', this.arm, .45], ['RightArm', this.arm, .55]
    ] as const) {
      const bone = rig.getObjectByName(name)
      if (bone?.parent) this.joints.push({ bone, base: new T.Quaternion(), bend, share })
    }
  }
  restore() {
    if (!this.applied) return
    for (const j of this.joints) j.bone.quaternion.copy(j.base)
    this.applied = false
  }
  reset(owner: string, frame: number, muted?: FigurePose) {
    this.owner = owner
    this.frame = frame
    this.struck = muted?.struckFrame
    this.window = muted?.parryWindow ?? 0
    this.opened = muted?.executionOpenedFrame
    this.guardStart = -Infinity
    this.guardClosed = Infinity
    this.hits.length = 0
  }
  private direct(hit: HitImpulse, x: number, z: number, degrees: number) {
    // UP cross travel is the bend axis. Store it in the victim's facing at contact.
    hit.bend.set(z, 0, -x).applyQuaternion(hit.toLocal).setLength(T.MathUtils.degToRad(degrees))
  }
  contact(e: Effect, travel?: T.Vector3) {
    const hit = this.hits.find(h => h.frame === this.frame - e.age)
    if (!hit) return false
    let x = Math.sin(e.angle), z = Math.cos(e.angle)
    if (e.age <= 2 && travel && travel.lengthSq() > 1e-6) {
      // A horizontal cut follows the measured blade. A vertical chop carries the
      // attacker's thrust through the chest even when its tip moves straight down.
      const vertical = Math.abs(travel.y)
      const dx = travel.x + vertical * x, dz = travel.z + vertical * z
      if (Math.hypot(dx, dz) > .001) { x = dx; z = dz }
    }
    this.direct(hit, x, z, e.emphasis === 'execute' ? 18 : e.emphasis === 'break' ? 17.5 : e.emphasis === 'heavy' ? 16 : 10.5)
    return e.age > 0
  }
  pose(a: FigurePose, frame: number, root: T.Group, strikeSide: T.Vector3) {
    if (this.owner !== a.id || frame < this.frame || (this.struck !== undefined && a.struckFrame === undefined))
      this.reset(a.id, frame)
    this.frame = frame
    // A readback, hitstop, or two renders of one simulation tick must sample the same spring.
    while (this.hits.length && (frame - this.hits[0].frame) / 60 >= settleTime) this.hits.shift()
    if (a.struckFrame !== this.struck && a.struckFrame !== undefined && a.struckFrame <= frame) {
      this.struck = a.struckFrame
      if ((frame - this.struck) / 60 < settleTime) {
        const hit = { frame: this.struck, toLocal: root.getWorldQuaternion(new T.Quaternion()).invert(), bend: new T.Vector3() }
        const recoil = (a.recoil?.remaining ?? 0) / (a.kind === 'master' ? .26 : 1)
        const strong = recoil > .38 || (!a.recoil && a.stop > .085) || a.executionOpenedFrame === this.struck
        this.direct(hit, -strikeSide.x, -strikeSide.z, recoil > .95 ? 18 : strong ? 16 : 10.5)
        this.hits.push(hit)
      }
    }
    if (a.parryWindow > 0 && (this.window === 0 || a.parryWindow > this.window || this.opened !== a.executionOpenedFrame)) {
      this.guardStart = a.executionOpenedFrame ?? frame
      this.guardClosed = Infinity
      this.guardFromHit = this.guardStart === a.struckFrame
    } else if (this.window > 0 && a.parryWindow === 0) this.guardClosed = frame
    this.window = a.parryWindow
    this.opened = a.executionOpenedFrame
    this.apply(root)
  }
  apply(root: T.Group) {
    const frame = this.frame
    const guardAge = (frame - this.guardStart) / 60
    if (!this.hits.length && guardAge >= .34) return

    this.torso.set(0, 0, 0)
    this.head.set(0, 0, 0)
    this.arm.set(0, 0, 0)
    for (const hit of this.hits) {
      const age = (frame - hit.frame) / 60
      this.torso.addScaledVector(hit.bend, hitSpring(age))
      this.head.addScaledVector(hit.bend, hitSpring(age - headLag))
      this.arm.addScaledVector(hit.bend, .23 * hitSpring(age * 1.28))
    }
    if (guardAge >= 0 && guardAge < .34) {
      const release = 1 - T.MathUtils.smoothstep((frame - this.guardClosed) / 60, 0, .06)
      const open = T.MathUtils.smoothstep(guardAge, 0, .075) * (1 - T.MathUtils.smoothstep(guardAge, .14, .34))
      const jolt = hitSpring(guardAge)
      // An armor break already carries a full directional hit; send the extra recoil into the guard arm.
      const arch = (.12 * open + .18 * jolt) * release * (this.guardFromHit ? .12 : 1)
      this.torso.x -= arch
      this.head.x -= .78 * arch
      this.arm.x += (.18 * open + .24 * jolt) * release
      this.arm.y -= .16 * open * release
      this.arm.z -= (.48 * open + .21 * jolt + .09 * open * Math.sin(guardAge * 75)) * release
    }
    const limit = Math.PI / 10
    this.torso.clampLength(0, limit)
    this.head.clampLength(0, limit)
    if (this.torso.lengthSq() + this.head.lengthSq() + this.arm.lengthSq() < 1e-12) return
    root.getWorldQuaternion(this.actorRotation)
    for (const { bone, base, bend, share } of this.joints) {
      base.copy(bone.quaternion)
      const angle = bend.length()
      if (!angle) continue
      this.axis.copy(bend).divideScalar(angle).applyQuaternion(this.actorRotation)
        .applyQuaternion(bone.parent!.getWorldQuaternion(this.parent).invert())
      bone.quaternion.premultiply(this.rotation.setFromAxisAngle(this.axis, angle * share))
    }
    this.applied = true
  }
}

export class Figure {
  root = new T.Group()
  private shadow = new T.Mesh(
    new T.PlaneGeometry(1.12, 0.82),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 u;void main(){float a=1.-smoothstep(.05,.51,length(u-.5));gl_FragColor=vec4(.004,.009,.017,a*.48);}'
    })
  )
  blade = new T.Group()
  bodyId = ''
  private nameplate?: T.Sprite
  external: T.Group | null = null
  externalMount: T.Object3D | null = null
  backBone: T.Object3D | null = null
  leftHand: T.Object3D | null = null
  private accessory: T.Group
  private flame = bladeFlame()
  animator: CharacterAnimator | null = null
  equipment: Partial<Record<Weapon, T.Object3D>> = {}
  currentWeapon: Weapon | null = null
  sheathed = false
  socket: WeaponSocket | null = null
  graspMeshes: T.SkinnedMesh[] = []
  flash = { value: 0 }
  frost = { value: 0 }
  dashMist = { value: 0 }
  strikeSide = { value: new T.Vector3(0, 0.25, 1) }
  edgeMaterials: Partial<Record<Weapon, T.MeshStandardMaterial[]>> = {}
  private edgeSparks = edgeEmbers()
  private stance = new YieldStance()
  private hitReaction?: EnemyHitReaction
  private leftCrutch?: T.Group
  private crutchLength = 0
  private farewellArms = new Map<T.Object3D, T.Quaternion>()
  private lastPoseTime?: number
  private clothSpring?: HeroClothSpring
  private lastBladeLocal = new T.Matrix4()
  private handoffMatrix = new T.Matrix4()
  private handoffPosition = new T.Vector3()
  private handoffRotation = new T.Quaternion()
  private handoffScale = new T.Vector3()
  private heroSocketPose = (state: HeroBladeState, reach: number) => {
    if (!this.socket || !this.external) return
    if (reach > 0) {
      this.socket.pose(this.blade, 'W01', true)
      reachBackGrip(this.external, this.socket.spineSocket, reach)
    }
    // Fit the grip to the target wrist before inertialization. Its bone-local
    // socket then follows the final displayed wrist, including on frozen hits.
    this.socket.pose(this.blade, 'W01', state.sheathed, undefined, true)
  }
  private yieldLabel: T.Sprite | null = null
  private pivot = new T.Vector3()
  readonly bladeTravel = new T.Vector3()
  private previousTip = new T.Vector3()
  private tipFrame = -1
  private continuousTip = false
  private bladeSweep = { value: -2 }
  private sweepTint = { value: new T.Color() }
  private prepareBladeSweep(weapon: T.Object3D) {
    weapon.traverse(mesh => {
      if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial)) return
      const m = mesh.material
      if (m.userData.hasBladeSweep) return
      m.userData.hasBladeSweep = true
      mesh.geometry.computeBoundingBox()
      const bounds = mesh.geometry.boundingBox!
      const span = { value: new T.Vector2(bounds.min.y, Math.max(.001, bounds.max.y - bounds.min.y)) }
      const base = m.onBeforeCompile.bind(m)
      m.onBeforeCompile = (shader, renderer) => {
        base(shader, renderer)
        shader.uniforms.edgeSpan = span
        shader.uniforms.sweep = this.bladeSweep
        shader.uniforms.sweepTint = this.sweepTint
        shader.vertexShader = 'uniform vec2 edgeSpan; varying float bladeHeight;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nbladeHeight=(position.y-edgeSpan.x)/edgeSpan.y;')
        shader.fragmentShader = 'uniform float sweep; uniform vec3 sweepTint; varying float bladeHeight;\n' + shader.fragmentShader.replace(
          '#include <opaque_fragment>', `float d=abs(bladeHeight-sweep);
          float line=exp(-d*63.)+.32*exp(-d*10.)+.21*exp(-abs(bladeHeight-sweep+.12)*77.);
          outgoingLight+=sweepTint*line*edgeHeat*1.72;
          ${bladeRadianceLimit('outgoingLight')}
          #include <opaque_fragment>`)
      }
      m.customProgramCacheKey = () => 'zy-edge-heat-sweep'
      m.needsUpdate = true
    })
  }
  constructor(public kind: Kind) {
    this.sheathed = kind === 'student'
    this.accessory = offHand(kind)
    this.root.add(this.blade, this.accessory, this.shadow)
    this.shadow.rotation.x = -Math.PI * 0.5
    this.shadow.renderOrder = 1
  }
  resolveBladeImpact(effect: Effect, travel?: T.Vector3) {
    if (this.hitReaction?.contact(effect, travel)) {
      // At 30 Hz the first visible sample may already be a tick past contact.
      // Resolve its measured blade direction before this frame's skin raycast and draw.
      this.hitReaction.restore()
      this.hitReaction.apply(this.root)
      this.poseOffHand(this.lastPoseTime ?? 0)
      if (this.currentWeapon) this.socket?.pose(this.blade, this.currentWeapon, this.sheathed)
      const tip = !this.sheathed && this.blade.getObjectByName('tipPoint')
      if (tip) {
        tip.getWorldPosition(this.pivot).sub(this.root.position)
        if (this.continuousTip) {
          this.bladeTravel.sub(this.previousTip).add(this.pivot)
          this.edgeSparks.material.uniforms.travel.value.copy(this.bladeTravel).clampLength(0, .32)
        }
        this.previousTip.copy(this.pivot)
      }
    }
  }
  private poseOffHand(t: number) {
    if (!this.leftHand || !this.accessory.children.length) return
    this.leftHand.getWorldPosition(this.pivot)
    this.accessory.position.copy(this.root.worldToLocal(this.pivot))
    this.accessory.position.z += 0.09
    this.accessory.rotation.y = this.kind === 'caster' ? t * 1.3 : 0
  }
  pose(
    a: FigurePose,
    t: number,
    observer = false,
    forceBack = false,
    leaping = false,
    frame = 0,
    nearFoe = false,
    guardHeld = false
  ) {
    if (forceBack && this.kind === 'student' && (a.mode !== 'idle' || a.stop))
      a = { ...a, mode: 'idle', stop: 0 }
    const elapsed = this.lastPoseTime === undefined ? 1 / 60 : Math.max(0, t - this.lastPoseTime)
    this.lastPoseTime = t
    const wasSheathed = this.sheathed
    this.root.position.set(a.x, groundY(a.x, a.z) + a.y, a.z)
    this.frost.value = Math.max(0, Math.min(1, ((a.frostUntil ?? 0) - frame) / 21))
    const impactAge = (frame - (a.struckFrame ?? -1000)) / 60
    this.flash.value = impactAge >= 0 && impactAge < 0.065 ? 1 - (impactAge / 0.065) ** 1.8 : 0
    if (impactAge >= 0 && impactAge < settleTime) {
      const angle = a.recoil?.angle ?? a.facing + Math.PI
      this.strikeSide.value.set(-Math.sin(angle), 0.26, -Math.cos(angle))
    }
    if (a.stop > 0 && a.struckFrame === a.freezeFrame && impactAge >= 0 && impactAge < 0.15) {
      const shake = 0.053 * Math.sin(impactAge * 158 + 1.1) * a.stop / (impactAge + a.stop)
      this.root.position.x += Math.cos(a.facing) * shake
      this.root.position.z -= Math.sin(a.facing) * shake
    }
    let heading = a.facing
    if (this.kind === 'student' && a.mode === 'dodge' && Math.hypot(a.dx, a.dz) > .01) {
      const dashYaw = Math.atan2(a.dx, a.dz)
      const turn = Math.atan2(Math.sin(a.facing - dashYaw), Math.cos(a.facing - dashYaw))
      // Pivot on the takeoff foot. Resolve the last ten degrees over a 28 ms half-life.
      const entry = T.MathUtils.clamp(turn, -Math.PI / 18, Math.PI / 18) * .5 ** (a.age / (60 * .028))
      heading = dashYaw + T.MathUtils.lerp(entry, turn, T.MathUtils.smoothstep(a.age, 14, 21))
    }
    this.root.rotation.y = heading
    this.shadow.position.y = 0.056 - (forceBack ? 0 : a.y)
    this.root.visible = a.hp > 0 || a.age < 68 || observer || a.mode === 'yield'
    if (a.kind === 'sentinel' && this.nameplate?.name !== a.id) {
      if (this.nameplate) {
        this.nameplate.material.map?.dispose()
        this.nameplate.material.dispose()
        this.nameplate.removeFromParent()
      }
      const c = document.createElement('canvas')
      c.width = 430
      c.height = 60
      const pen = c.getContext('2d')!
      pen.font = '34px "Kaiti SC",STKaiti,serif'
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      pen.shadowBlur = 4
      pen.shadowColor = '#101314'
      pen.strokeStyle = '#25231e'
      pen.lineWidth = 4
      const name = sentinelName(a.id)
      pen.strokeText(name, 215, 30)
      pen.fillStyle = '#e6ca96'
      pen.fillText(name, 215, 30)
      const map = new T.CanvasTexture(c)
      map.colorSpace = T.SRGBColorSpace
      this.nameplate = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false }))
      this.nameplate.name = a.id
      this.nameplate.position.y = 2.19
      this.nameplate.scale.set(1.83, 0.255, 1)
      this.root.add(this.nameplate)
    }
    if (this.nameplate) this.nameplate.visible = a.hp > 0
    const override = a.farewell && observer
      ? this.kind === 'master' ? 'rest' : this.kind === 'swift' ? 'sheathed_idle_alt' : 'sheathed_idle'
      : leaping
      ? 'jump_attack'
      : ['sentinel', 'elder', 'swift'].includes(this.kind) && (a.mode === 'windup' || a.mode === 'strike')
        ? this.kind === 'swift'
          ? 'combo_triple'
          : this.kind === 'elder' || a.tactic === 2
            ? 'heavy_slash'
            : a.follow
              ? 'slash_left'
              : 'slash_right'
        : a.mode === 'strike' || (a.mode === 'windup' && this.kind === 'master')
            ? this.kind === 'master'
              ? a.feint
                ? 'overhead_crush'
                : 'thrust_slash'
              : a.follow
                ? 'double_combo'
                : 'attack'
            : undefined
    if (this.kind !== 'student') this.socket?.restoreCarry()
    this.hitReaction?.restore()
    this.stance.restore()
    for (const [joint, rotation] of this.farewellArms) joint.quaternion.copy(rotation)
    if (!a.farewell && this.farewellArms.size) this.farewellArms.clear()
    this.animator?.update(a, t, observer, override, {
      forceBack, nearFoe, guardHeld, ground: groundY, socketPose: this.heroSocketPose
    })
    if (this.kind !== 'student' && !observer && a.mode !== 'yield' && this.external) {
      this.hitReaction ??= new EnemyHitReaction(this.external)
      this.hitReaction.pose(a, frame, this.root, this.strikeSide.value)
    } else this.hitReaction?.reset(a.id, frame, a)
    const motion = this.animator?.hero
    const sheathed = this.sheathed = motion?.sheathed ?? (this.kind === 'student' || forceBack)
    if (a.mode === 'yield' && this.external) {
      this.stance.apply(this.external, this.root, a)
      if (!this.yieldLabel) {
        const c = document.createElement('canvas')
        c.width = 320
        c.height = 56
        const ctx = c.getContext('2d')!
        ctx.font = '28px "Kaiti SC",serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.strokeStyle = '#191d20'
        ctx.lineWidth = 4
        ctx.strokeText(this.kind === 'elder' ? '沈重山' : '陆惊鸿', 160, 28)
        ctx.fillStyle = '#dac59c'
        ctx.fillText(this.kind === 'elder' ? '沈重山' : '陆惊鸿', 160, 28)
        const tex = new T.CanvasTexture(c)
        tex.colorSpace = T.SRGBColorSpace
        this.yieldLabel = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false }))
        this.yieldLabel.scale.set(1.13, 0.2, 1)
        this.yieldLabel.position.y = this.kind === 'elder' ? 1.58 : 1.47
        this.root.add(this.yieldLabel)
      }
    }
    if (this.yieldLabel) this.yieldLabel.visible = a.mode === 'yield'
    this.poseOffHand(t)
    const wid: Weapon | null =
      this.kind === 'master'
        ? observer
          ? 'W02'
          : 'W03'
        : this.kind === 'elder'
          ? 'W04'
          : this.kind === 'swift'
            ? 'W05'
            : this.kind === 'sentinel'
              ? 'W06'
              : this.kind === 'student' || this.kind === 'shield_guard'
                ? 'W01'
                : null
    if (wid !== this.currentWeapon || (wid && this.blade.children[0] !== this.equipment[wid])) {
      this.blade.clear()
      this.currentWeapon = wid
      if (wid && this.equipment[wid]) {
        const weapon = this.equipment[wid]!
        if (wid !== 'W02') this.prepareBladeSweep(weapon)
        this.blade.add(weapon)
      }
      if (wid === 'W03' || (wid === 'W01' && this.kind === 'student')) this.blade.add(this.flame)
      if (wid && wid !== 'W02') this.blade.add(this.edgeSparks)
    }
    const attacking = ['light', 'heavy', 'counter', 'execute', 'strike', 'windup', 'rush', 'awaken'].includes(a.mode)
    const phase = a.age / Math.max(1, a.duration)
    const drawAge = motion?.drawAge ?? Infinity, flourish = motion?.resheathePhase ?? -1
    const drawing = drawAge < .18, seating = flourish >= .12 && flourish < .24
    this.bladeSweep.value = drawing ? -.12 + 1.3 * drawAge / .18 : seating ? 1.1 - 1.25 * (flourish - .12) / .12 :
      attacking && !sheathed ? (a.combo === 2 ? 1 - phase : phase) * 1.4 - .2 : -2
    const glint = a.kind === 'student' && a.mode === 'heavy' ? Math.max(0, 1 - a.age / 9) : 0
    const shimmer = drawing ? 1 - drawAge / .18 : seating ? 1 - (flourish - .12) / .12 : 0
    const power = attacking
      ? 0.62 + 0.38 * Math.sin(Math.min(1, a.age / Math.max(1, a.duration)) * Math.PI)
      : 0.06
    const hue =
      a.mode === 'execute' || a.mode === 'heavy'
        ? 0xffb342
        : this.kind === 'student' ? (a.combo === 3 ? 0x79cfff : 0xc0e9f3)
        : this.kind === 'elder'
          ? 0x96724b
          : this.kind === 'swift'
            ? 0xafbabc
            : wid === 'W06'
              ? 0x977344
              : wid === 'W03'
                ? 0xdb5031
                : 0x93afb1
    const tint = drawing ? 0xe0f4ff : seating ? 0xf4c678 : hue
    this.sweepTint.value.setHex(tint)
    this.edgeSparks.visible = (attacking && !sheathed) || shimmer > 0
    this.edgeSparks.material.uniforms.clock.value = t
    this.edgeSparks.material.uniforms.power.value = power + shimmer * .22
    this.edgeSparks.material.uniforms.tint.value.setHex(tint)
    if (wid && wid !== 'W02')
      for (const m of this.edgeMaterials[wid] || []) {
        m.emissive.setHex(tint)
        m.emissiveIntensity = Math.min(2.3, glint * 1.8 + shimmer * .33 + power * (.36 + .23 * Math.sin(t * 18) ** 2))
      }
    this.flame.visible = wid === 'W03' || (!sheathed && (a.mode === 'heavy' || a.mode === 'execute'))
    this.flame.material.uniforms.clock.value = t
    this.flame.material.uniforms.intensity.value = wid === 'W01'
      ? .22 + .88 * Math.sin(Math.PI * Math.min(1, phase)) ** 2 : a.mode === 'awaken' ? 1.42 : 0.83
    const guardWeight = motion && !sheathed && a.mode === 'idle' ? 1 - motion.weights.run : 0
    const blend = 1 - .5 ** (elapsed / .045)
    for (const mesh of this.graspMeshes) {
      const morph = mesh.morphTargetInfluences!, slots = mesh.morphTargetDictionary!
      morph[slots.graspRight] = T.MathUtils.lerp(morph[slots.graspRight], sheathed ? .28 : 1, blend)
      if (slots.relaxLeft !== undefined) morph[slots.relaxLeft] = T.MathUtils.lerp(morph[slots.relaxLeft],
        (a.mode === 'idle' ? 1 : .35) * (1 - guardWeight), blend)
      if (slots.guardLeft !== undefined) morph[slots.guardLeft] = T.MathUtils.lerp(morph[slots.guardLeft], guardWeight, blend)
    }
    if (motion && this.socket) {
      if (sheathed) this.socket.pose(this.blade, 'W01', true)
      if (!wasSheathed && sheathed && seating) {
        const socket = this.socket.spineSocket
        this.handoffMatrix.copy(socket.matrixWorld).invert().multiply(this.root.matrixWorld).multiply(this.lastBladeLocal)
        this.handoffMatrix.decompose(this.handoffPosition, this.handoffRotation, this.handoffScale)
      }
      this.blade.position.set(0, 0, 0)
      this.blade.quaternion.identity()
      if (seating) {
        const remaining = 1 - T.MathUtils.smoothstep(flourish, .12, .24)
        this.blade.position.addScaledVector(this.handoffPosition, remaining)
        this.blade.quaternion.slerp(this.handoffRotation, remaining)
      }
      if (!sheathed) {
        this.socket.handSocket.matrixWorldNeedsUpdate = true
        this.socket.handSocket.updateWorldMatrix(true, true)
        this.lastBladeLocal.copy(this.root.matrixWorld).invert().multiply(this.blade.matrixWorld)
      }
    } else if (a.farewell && wid === 'W02' && this.external && this.leftHand) {
      this.plantCrutch(this.external, this.leftHand)
    } else if (wid && this.socket)
      this.socket.pose(this.blade, wid, sheathed, a.mode === 'yield' || a.farewell ? this.root.position.y : undefined)
    const tip = !sheathed && this.blade.getObjectByName('tipPoint')
    if (tip && frame !== this.tipFrame) {
      tip.getWorldPosition(this.pivot)
      this.blade.worldToLocal(this.edgeSparks.material.uniforms.tipAnchor.value.copy(this.pivot))
      this.pivot.sub(this.root.position)
      // Measure the cutting motion without counting the attacker's forward slide.
      this.continuousTip = this.tipFrame >= 0 && frame > this.tipFrame && frame - this.tipFrame <= 4
      if (this.continuousTip) this.bladeTravel.subVectors(this.pivot, this.previousTip)
      else this.bladeTravel.set(0, 0, 0)
      this.edgeSparks.material.uniforms.travel.value.copy(this.bladeTravel).clampLength(0, .32)
      this.previousTip.copy(this.pivot)
      this.tipFrame = frame
    } else if (!tip) {
      this.tipFrame = -1
      this.bladeTravel.set(0, 0, 0)
      this.edgeSparks.material.uniforms.travel.value.set(0, 0, 0)
    }
    if (this.kind === 'student' && this.external) {
      this.clothSpring ??= new HeroClothSpring(this.external)
      this.clothSpring.update(a.x, a.z, heading, frame, t)
    }
  }
  // C02 lost his left leg. Plant the ferrule once in character space and bring
  // his supporting wrist to the handle, while the free arm hangs at his side.
  private plantCrutch(rig: T.Group, leftHand: T.Object3D) {
    if (!this.leftCrutch) {
      const tip = this.blade.getObjectByName('tipPoint')
      if (!tip) return
      this.crutchLength = -this.blade.worldToLocal(tip.getWorldPosition(new T.Vector3())).y
      this.leftCrutch = new T.Group()
      this.leftCrutch.name = 'leftCrutchSocket'
      this.leftCrutch.matrixAutoUpdate = false
      leftHand.add(this.leftCrutch)
    }
    const aim = (joint: T.Object3D, end: T.Object3D, target: T.Vector3) => {
      const origin = joint.getWorldPosition(new T.Vector3())
      const from = end.getWorldPosition(new T.Vector3()).sub(origin).normalize()
      const turn = new T.Quaternion().setFromUnitVectors(from, target.clone().sub(origin).normalize())
      const posed = joint.getWorldQuaternion(new T.Quaternion()).premultiply(turn)
      if (!this.farewellArms.has(joint)) this.farewellArms.set(joint, new T.Quaternion())
      this.farewellArms.get(joint)!.copy(joint.quaternion)
      joint.quaternion.copy(joint.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(posed))
    }
    for (const side of ['Left', 'Right']) {
      const supporting = side === 'Left', sign = supporting ? 1 : -1
      const upper = rig.getObjectByName(side + 'Arm')!, elbow = rig.getObjectByName(side + 'ForeArm')!
      const hand = rig.getObjectByName(side + 'Hand')!, shoulder = upper.getWorldPosition(new T.Vector3())
      const bend = elbow.getWorldPosition(new T.Vector3()), wrist = hand.getWorldPosition(new T.Vector3())
      const upperLength = shoulder.distanceTo(bend), foreLength = wrist.distanceTo(bend)
      const target = this.root.localToWorld(new T.Vector3(sign * .35, supporting ? this.crutchLength + .048 : .89,
        supporting ? .16 : .04))
      const axis = target.clone().sub(shoulder)
      const d = T.MathUtils.clamp(axis.length(), Math.abs(upperLength - foreLength) + .001, upperLength + foreLength - .001)
      axis.normalize()
      const along = (upperLength ** 2 - foreLength ** 2 + d ** 2) / (2 * d)
      const pole = this.root.localToWorld(new T.Vector3(sign * .48, 1.12, -.26)).sub(shoulder).projectOnPlane(axis).normalize()
      aim(upper, elbow, bend.copy(shoulder).addScaledVector(axis, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2))))
      aim(elbow, hand, target)
    }
    if (this.blade.parent !== this.leftCrutch) this.leftCrutch.add(this.blade)
    leftHand.updateWorldMatrix(true, false)
    this.leftCrutch.matrix.copy(leftHand.matrixWorld).invert().multiply(this.root.matrixWorld)
      .multiply(new T.Matrix4().makeTranslation(.35, this.crutchLength, .16))
    this.leftCrutch.matrixWorldNeedsUpdate = true
  }
  hideNameplate() {
    if (this.nameplate) this.nameplate.visible = false
  }
  afterimage(): { image: T.Group; mat: T.MeshBasicMaterial } | null
  afterimage<M extends T.Material>(material: M): { image: T.Group; mat: M } | null
  afterimage(material?: T.Material) {
    if (!this.external) return null
    const image = skeletonClone(this.external)
    const mat = material ?? new T.MeshBasicMaterial({
      color: 0xd9a564,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
    image.traverse((o) => {
      if (material && (o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line)) o.visible = false
      if (o instanceof T.Mesh) {
        o.material = mat
        o.castShadow = o.receiveShadow = false
        o.userData.sharedGeometry = true
        o.frustumCulled = false
      }
    })
    return { image, mat }
  }
  measureStance() {
    if (!this.external || !this.yieldLabel?.visible) return null
    this.root.updateMatrixWorld(true)
    const above = (joint: string) =>
      this.external!.getObjectByName(joint)!.getWorldPosition(new T.Vector3()).y - this.root.position.y
    const tip = this.blade.getObjectByName('tipPoint')
    return {
      support: this.kind === 'swift' ? 'left' : 'right',
      knee: above(this.kind === 'swift' ? 'LeftLeg' : 'RightLeg'),
      otherKnee: above(this.kind === 'swift' ? 'RightLeg' : 'LeftLeg'),
      boot: above(this.kind === 'swift' ? 'RightFoot' : 'LeftFoot'),
      head: above('Head'),
      weapon: this.currentWeapon,
      bladeTip: tip ? tip.getWorldPosition(new T.Vector3()).y - this.root.position.y : null,
      gripMeters: this.gripMeasurement()?.distance,
      label: this.yieldLabel.visible
    }
  }
  measureHandSurface() {
    const bone = this.leftCrutch && this.blade.parent === this.leftCrutch ? this.leftHand : this.externalMount,
      grip = this.blade.getObjectByName('gripPoint')
    if (!bone || !grip || !this.graspMeshes.length) return null
    this.root.updateMatrixWorld(true)
    const wrist = bone.getWorldPosition(new T.Vector3()),
      handle = grip.getWorldPosition(new T.Vector3()),
      vertex = new T.Vector3()
    let nearest = Infinity,
      furthest = 0,
      count = 0
    for (const mesh of this.graspMeshes) {
      const g = mesh.geometry,
        w = g.getAttribute('skinWeight'),
        idx = g.getAttribute('skinIndex'),
        handIndex = mesh.skeleton.bones.indexOf(bone as T.Bone)
      for (let i = 0; i < w.count; i++) {
        let weight = 0
        for (let j = 0; j < 4; j++) if (idx.getComponent(i, j) === handIndex) weight += w.getComponent(i, j)
        if (weight < 0.8) continue
        mesh.localToWorld(mesh.getVertexPosition(i, vertex))
        nearest = Math.min(nearest, vertex.distanceTo(handle))
        furthest = Math.max(furthest, vertex.distanceTo(wrist))
        count++
      }
    }
    return { nearestHandSurface: nearest, maxHandReach: furthest, weightedVertices: count }
  }
  measureCarry() {
    if (this.kind !== 'student' || !this.external || !this.currentWeapon) return null
    this.root.updateWorldMatrix(true, true)
    const rig = this.external
    const at = (name: string) => this.root.worldToLocal(rig.getObjectByName(name)!.getWorldPosition(new T.Vector3()))
    const left = at('LeftFoot'), right = at('RightFoot'), wrist = at('RightHand')
    const hips = at('Hips'), head = at('Head')
    const back = at('neck').sub(hips), across = at('LeftArm').sub(at('RightArm')), gaze = at('headfront').sub(head)
    const brow = at('head_end').sub(head).cross(gaze)
    const grip = at('gripPoint'), blade = at('tipPoint').sub(grip).normalize()
    const soles = { Left: Infinity, Right: Infinity }, p = new T.Vector3()
    for (const mesh of this.graspMeshes) {
      const weights = mesh.geometry.getAttribute('skinWeight'), indices = mesh.geometry.getAttribute('skinIndex')
      for (const side of ['Left','Right'] as const) {
        const foot = mesh.skeleton.bones.findIndex(b => b.name === side + 'Foot')
        const toe = mesh.skeleton.bones.findIndex(b => b.name === side + 'ToeBase')
        for (let i = 0; i < weights.count; i++) {
          let weight = 0
          for (let j = 0; j < 4; j++) {
            const id = indices.getComponent(i, j)
            if (id === foot || id === toe) weight += weights.getComponent(i, j)
          }
          if (weight < .6) continue
          mesh.localToWorld(mesh.getVertexPosition(i, p))
          soles[side] = Math.min(soles[side], p.y - groundY(p.x, p.z))
        }
      }
    }
    return {
      clip: this.animator?.current, phase: this.animator?.clipPhase, rightElbow: at('RightForeArm').toArray(), ankles: Math.hypot(left.x - right.x, left.z - right.z), soles,
      feet: [left.toArray(), right.toArray()], hips: hips.toArray(), leftHand: at('LeftHand').toArray(),
      wrist: wrist.toArray(), head: head.toArray(), blade: blade.toArray(),
      torsoLeanDegrees: T.MathUtils.radToDeg(Math.atan2(back.z, back.y)),
      headRollDegrees: T.MathUtils.radToDeg(Math.atan2(brow.y, Math.hypot(brow.x, brow.z))),
      gazeYawDegrees: T.MathUtils.radToDeg(Math.atan2(gaze.x, gaze.z)),
      shoulderYawDegrees: T.MathUtils.radToDeg(Math.atan2(-across.z, across.x)),
      gazePitchDegrees: T.MathUtils.radToDeg(Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z))),
      forearmDot: blade.dot(wrist.clone().sub(at('RightForeArm')).normalize()),
      gripDistance: grip.distanceTo(wrist), handUnitMeters: rig.getObjectByName('RightHand')!.getWorldScale(p).y
    }
  }
  gripMeasurement() {
    const grip = this.currentWeapon ? this.socket?.measure(this.blade, this.currentWeapon) : null
    if (!grip || !this.leftHand || !this.leftCrutch || this.blade.parent !== this.leftCrutch) return grip
    const wrist = this.leftHand.getWorldPosition(new T.Vector3())
    const forearm = wrist.clone().sub(this.leftHand.parent!.getWorldPosition(new T.Vector3())).normalize()
    const handle = new T.Vector3().fromArray(grip.grip), tip = new T.Vector3().fromArray(grip.tip)
    const axis = tip.clone().sub(handle).normalize()
    const thumb = thumbAxis(true)
    thumb.x *= -1
    thumb.transformDirection(this.leftHand.matrixWorld).projectOnPlane(forearm).normalize()
    const edge = this.blade.getObjectByName('cuttingEdge'), center = this.blade.getObjectByName('bladeCenter')
    const edgeAxis = edge && center
      ? edge.getWorldPosition(new T.Vector3()).sub(center.getWorldPosition(new T.Vector3())).projectOnPlane(axis).normalize()
      : undefined
    return {
      ...grip, wrist: wrist.toArray(), distance: wrist.distanceTo(handle), tipHeightAboveWrist: tip.y - wrist.y,
      axisForearmDot: axis.dot(forearm), tipThumbDot: axis.dot(thumb), edgeForearmDot: edgeAxis?.dot(forearm)
    }
  }
}
