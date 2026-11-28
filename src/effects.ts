import * as T from 'three'
import type { Figure } from './figures'
import type { Actor, Effect, World } from './types'
const TAU = Math.PI * 2,
  V = T.Vector3
const v = (x: number, y: number, z: number) => new V(x, y, z)
type Palette = { r: number; g: number; b: number }
const hash = (n: number) => {
  const x = Math.sin(n * 127.3 + 31.4) * 43758.5
  return x - Math.floor(x)
}
function tone(h: number, k = 1) {
  const c = new T.Color().setHSL((((h % 360) + 360) % 360) / 360, 0.82, 0.58, T.SRGBColorSpace)
  return { r: c.r * k, g: c.g * k, b: c.b * k }
}
export class Effects {
  root = new T.Group()
  private geo = new T.BufferGeometry()
  private max = 36000
  private positions = new Float32Array(this.max * 3)
  private colors = new Float32Array(this.max * 3)
  private uv = new Float32Array(this.max * 2)
  private count = 0
  private material: T.ShaderMaterial
  private trails = new Map<string, { base: T.Vector3; tip: T.Vector3 }[]>()
  private lastFrame = -1
  private lastStage = 0
  constructor() {
    for (const [name, arr, size] of [
      ['position', this.positions, 3],
      ['color', this.colors, 3],
      ['uv', this.uv, 2]
    ] as const)
      this.geo.setAttribute(name, new T.BufferAttribute(arr, size).setUsage(T.DynamicDrawUsage))
    this.material = new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexColors: true,
      uniforms: { t: { value: 0 } },
      vertexShader: `varying vec2 st;varying vec3 ink;void main(){st=uv;ink=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;varying vec3 ink;uniform float t;void main(){float edge=1.-abs(st.y*2.-1.);float scroll=.72+.28*sin(st.x*36.-t*23.+sin(st.x*19.-t*7.)*1.7);float a=(.19+.81*pow(max(0.,edge),.65))*scroll;gl_FragColor=vec4(min(ink,vec3(2.2)),a);}`
    })
    const mesh = new T.Mesh(this.geo, this.material)
    mesh.frustumCulled = false
    mesh.renderOrder = 5
    this.root.add(mesh)
  }
  clear() {
    this.trails.clear()
    this.lastFrame = -1
  }
  private vertex(p: T.Vector3, c: Palette, u: number, w: number) {
    if (this.count >= this.max) return
    const i = this.count++
    this.positions.set([p.x, p.y, p.z], i * 3)
    this.colors.set([c.r, c.g, c.b], i * 3)
    this.uv.set([u, w], i * 2)
  }
  private quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, col: Palette, u = 0, u2 = 1) {
    this.vertex(a, col, u, 0)
    this.vertex(b, col, u, 1)
    this.vertex(d, col, u2, 0)
    this.vertex(b, col, u, 1)
    this.vertex(c, col, u2, 1)
    this.vertex(d, col, u2, 0)
  }
  private stroke(a: T.Vector3, b: T.Vector3, width: number, col: Palette) {
    const delta = b.clone().sub(a),
      side = delta
        .clone()
        .cross(Math.abs(delta.y) > Math.abs(delta.z) ? v(0, 0, 1) : v(0, 1, 0))
        .normalize()
        .multiplyScalar(width)
    this.quad(a.clone().sub(side), a.clone().add(side), b.clone().add(side), b.clone().sub(side), col)
  }
  private circle(
    x: number,
    z: number,
    y: number,
    r: number,
    width: number,
    col: Palette,
    start = 0,
    span = TAU,
    tilt = 0
  ) {
    const n = Math.ceil((40 * Math.abs(span)) / TAU) + 2
    const at = (a: number, rad: number) =>
      v(x + Math.sin(a) * rad, y + Math.sin(a - start) * tilt, z + Math.cos(a) * rad)
    for (let k = 0; k < n; k++) {
      const a = start + (k / n) * span,
        b = start + ((k + 1) / n) * span
      this.quad(
        at(a, r - width),
        at(a, r + width),
        at(b, r + width),
        at(b, r - width),
        col,
        k / n,
        (k + 1) / n
      )
    }
  }
  private slash(e: Effect, life: number, energy: number) {
    const heavy = e.type !== 'slash' && e.type !== 'enemySlash',
      span = heavy ? 3.98 : 2.91
    const c = tone(e.hue, energy * 1.95),
      ice = tone(e.hue + 12, energy * 0.76)
    for (let j = 0; j < 3; j++) {
      const n = 29,
        outer = e.size * (1 - j * 0.074),
        thickness = j === 0 ? (heavy ? 0.2 : 0.105) : 0.026
      for (let k = 0; k < n; k++) {
        const point = (k: number, rad: number) => {
          const f = k / n,
            a = e.angle - span * 0.51 + (f * 0.85 + life * 0.15) * span
          return v(
            e.x + Math.sin(a) * rad,
            0.84 + f * 0.52 + Math.sin(f * Math.PI) * 0.19 + j * 0.034,
            e.z + Math.cos(a) * rad
          )
        }
        const width = Math.max(0.002, thickness * Math.sin(((k + 0.5) / n) * Math.PI) ** 0.65)
        this.quad(
          point(k, outer - width),
          point(k, outer),
          point(k + 1, outer),
          point(k + 1, outer - width),
          j === 0 ? c : ice,
          k / n,
          (k + 1) / n
        )
      }
    }
  }
  private sparks(e: Effect, p: number, energy: number) {
    const n = e.type === 'parry' ? 36 : e.type === 'hit' ? 19 : 13
    for (let j = 0; j < n; j++) {
      const b = hash(e.id * 13 + j * 5),
        a = e.angle + (hash(e.id + j * 11) - 0.5) * (e.type === 'hit' ? 2.8 : TAU)
      const d = (0.12 + (1 - (1 - p) ** 2) * (1.1 + b * 1.8)) * e.size
      const y = 0.79 + (1 + b * 2.5) * p - 2.2 * p * p
      const x = e.x + Math.sin(a) * d,
        z = e.z + Math.cos(a) * d
      this.stroke(
        v(x, y, z),
        v(x - Math.sin(a) * (0.07 + 0.14 * b), y - 0.056, z - Math.cos(a) * (0.07 + 0.14 * b)),
        0.012 + 0.012 * b,
        tone(e.hue + b * 16, energy * (0.8 + b))
      )
    }
  }
  private renderEffect(e: Effect) {
    const p = e.age / e.life,
      k = (1 - p) ** 0.76,
      c = tone(e.hue, k * 1.55)
    if (['slash', 'heavySlash', 'enemySlash', 'execute'].includes(e.type)) {
      this.slash(e, p, k)
      if (e.type === 'execute') this.sparks(e, p, k)
    } else if (['hit', 'parry', 'wound', 'vanish', 'shield', 'orbCast', 'feint'].includes(e.type)) {
      this.sparks(e, p, k)
      if (e.type === 'parry' || e.type === 'shield') {
        this.circle(e.x, e.z, 0.048, 0.27 + p * e.size, 0.023, c)
        this.circle(e.x, e.z, 0.7, 0.28 + p * e.size * 0.54, 0.022, c, 0, TAU, 0.34)
      }
    } else if (['ripple', 'dodge', 'staff', 'perfectDodge', 'recoil', 'frost_nova'].includes(e.type)) {
      const radius = e.size * (0.14 + 0.86 * p)
      this.circle(e.x, e.z, 0.035, radius, e.type === 'ripple' ? 0.012 : 0.037, c)
      if (e.type !== 'ripple') this.circle(e.x, e.z, 0.045, radius * 0.84, 0.014, c)
      if (e.type === 'frost_nova' || e.type === 'recoil') {
        for (let j = 0; j < 16; j++) {
          const a = (j / 16) * TAU
          const x = e.x + Math.sin(a) * radius,
            z = e.z + Math.cos(a) * radius
          this.stroke(
            v(x, 0.02, z),
            v(
              x + Math.sin(a) * 0.24,
              Math.sin(p * Math.PI) * (0.34 + hash(j) * 0.63),
              z + Math.cos(a) * 0.24
            ),
            0.042,
            c
          )
        }
      }
    } else if (e.type === 'wave_triple') {
      for (let j = 0; j < 3; j++) {
        const a = e.angle + (j - 1) * 0.37,
          r = 0.36 + p * e.size
        const cx = e.x + Math.sin(a) * r,
          cz = e.z + Math.cos(a) * r
        this.circle(cx, cz, 0.67 + j * 0.12, 0.74 + p * 0.49, 0.073, c, a - 1.18, 2.36, 0.23)
      }
    } else if (e.type === 'vortex_pull') {
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 28; k++) {
          const pos = (k: number) => {
            const f = k / 28,
              a = e.angle + (j * Math.PI) / 2 + p * 7 + f * 4.7,
              r = e.size * (1 - f) * (0.52 + 0.3 * Math.sin(p * Math.PI)) + 0.11
            return v(e.x + Math.sin(a) * r, 0.08 + f * 0.91, e.z + Math.cos(a) * r)
          }
          this.stroke(pos(k), pos(k + 1), 0.035 + Math.sin((k / 28) * Math.PI) * 0.04, c)
        }
    } else if (e.type === 'phantom_clone') {
      const x = e.x,
        z = e.z
      this.circle(x, z, 0.05, 0.56, 0.039, c)
      const body = [
        v(x - 0.3, 0.86, z),
        v(x - 0.24, 1.39, z),
        v(x, 1.62, z),
        v(x + 0.24, 1.39, z),
        v(x + 0.28, 0.86, z)
      ]
      for (let j = 0; j < body.length - 1; j++) this.stroke(body[j], body[j + 1], 0.062, c)
      this.stroke(v(x - 0.18, 0.9, z), v(x - 0.25, 0.08, z + 0.15), 0.076, c)
      this.stroke(v(x + 0.13, 0.89, z), v(x + 0.2, 0.08, z - 0.16), 0.075, c)
      this.circle(x, z, 1.67, 0.15, 0.041, c, 0, TAU, 0.11)
      this.stroke(v(x - 0.31, 0.97, z), v(x - 0.63, 1.94, z + 0.43), 0.026, c)
    } else if (e.type === 'arc' || e.type === 'thunder_chain') {
      const start = v(e.x, 0.93, e.z),
        end =
          e.x2 !== undefined
            ? v(e.x2, 1.08, e.z2!)
            : v(e.x + Math.sin(e.angle) * e.size, 1.2, e.z + Math.cos(e.angle) * e.size)
      let last = start
      for (let j = 1; j <= 12; j++) {
        const pos = start.clone().lerp(end, j / 12)
        if (j < 12) {
          pos.x += (hash(j * 3 + Math.floor(e.age / 4)) - 0.5) * 0.65
          pos.y += (hash(j * 5 + e.id) - 0.5) * 0.56
        }
        this.stroke(last, pos, 0.027, c)
        last = pos
      }
    } else if (e.type === 'meteor_cleave') {
      const cx = e.x + Math.sin(e.angle) * 1.17,
        cz = e.z + Math.cos(e.angle) * 1.17
      this.stroke(v(cx - 0.89, 5.4 * (1 - p) + 0.12, cz - 0.61), v(cx, 0.08, cz), 0.18 * k, c)
      this.circle(cx, cz, 0.06, e.size * p, 0.07, c)
      this.sparks(e, p, k)
    }
  }
  update(s: World, figures: Map<string, Figure>, time: number) {
    if (this.lastStage !== s.stage || s.frame < this.lastFrame || s.frame - this.lastFrame > 10)
      this.trails.clear()
    this.lastStage = s.stage
    this.count = 0
    this.material.uniforms.t.value = time
    for (const e of s.effects) this.renderEffect(e)
    const actors = [s.player, ...s.enemies]
    for (const a of actors) {
      if (a.hp <= 0) continue
      if (a.mode === 'windup') {
        const p = a.age / a.duration,
          c = tone(a.feint ? 35 : 350, 0.52 + p * 0.72)
        this.circle(a.x, a.z, 0.037, 0.6 + 0.17 * p, 0.021, c, a.facing - 0.9, 1.8)
        for (const d of [-0.57, 0.57]) {
          const ang = a.facing + d
          this.stroke(
            v(a.x + Math.sin(ang) * 0.83, 0.041, a.z + Math.cos(ang) * 0.83),
            v(a.x + Math.sin(ang) * 1.94, 0.041, a.z + Math.cos(ang) * 1.94),
            0.015,
            c
          )
        }
      }
      if (a.parryWindow > 0 && a.kind !== 'student') {
        this.circle(a.x, a.z, 0.052, 0.75 + 0.06 * Math.sin(time * 14), 0.044, tone(43, 2.0))
        this.circle(a.x, a.z, 0.053, 0.91, 0.013, tone(43, 1.3))
      }
      if (
        a.burst > 0 &&
        a.kind !== 'student' &&
        (a.kind === 'storm_brute' || (s.stage === 2 && s.ai.law.thornsCounterAura))
      ) {
        for (let n = 0; n < a.burst; n++)
          this.circle(a.x, a.z, 0.62, 0.58, 0.023, tone(264, 1.23), time * 1.8 + n * Math.PI, 1.75, 0.14)
      }
      const f = figures.get(a.id)
      if (!f) continue
      const attacking =
        a.mode === 'light' || a.mode === 'heavy' || a.mode === 'execute' || a.mode === 'strike'
      const trail = this.trails.get(a.id) || []
      if (this.lastFrame !== s.frame) {
        if (attacking && f.blade.children.length) {
          f.blade.updateWorldMatrix(true, false)
          trail.push({
            base: f.blade.localToWorld(v(0, 0.35, 0)),
            tip: f.blade.localToWorld(v(0, a.kind === 'master' ? 1.15 : 1.55, 0))
          })
          if (trail.length > 8) trail.shift()
        } else if (trail.length) trail.shift()
        this.trails.set(a.id, trail)
      }
      for (let j = 1; j < trail.length; j++) {
        const a0 = trail[j - 1],
          a1 = trail[j],
          alpha = j / trail.length
        this.quad(
          a0.base,
          a0.tip,
          a1.tip,
          a1.base,
          tone(a.kind === 'master' ? 33 : a.mode === 'heavy' ? 40 : 201, alpha * 0.87),
          alpha - 0.13,
          alpha
        )
      }
      if (
        a.kind === 'master' &&
        s.stage === 3 &&
        (s.phase === 'battle' || (s.phase === 'draw' && s.sceneTick > 34))
      )
        this.bladeFire(f, time)
    }
    for (const orb of s.orbs) {
      const c = tone(270, 1.63)
      this.circle(orb.x, orb.z, 0.86, 0.17, 0.041, c, 0, TAU, 0.12)
      this.stroke(v(orb.x, 0.86, orb.z), v(orb.x - orb.dx * 6, 0.89, orb.z - orb.dz * 6), 0.053, c)
    }
    this.lastFrame = s.frame
    this.geo.setDrawRange(0, this.count)
    for (const a of Object.values(this.geo.attributes) as T.BufferAttribute[]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
  private bladeFire(f: Figure, time: number) {
    f.blade.updateWorldMatrix(true, false)
    for (let n = 0; n < 3; n++)
      for (let j = 0; j < 10; j++) {
        const point = (k: number) => {
          const u = k / 10,
            a = u * 6.9 + time * 5.1 + n * 2.09,
            r = 0.061 + 0.049 * Math.sin(u * Math.PI)
          return f.blade.localToWorld(v(Math.sin(a) * r, 0.1 + u * 0.91, Math.cos(a) * r))
        }
        this.stroke(
          point(j),
          point(j + 1),
          0.022 + 0.013 * Math.sin((j / 10) * Math.PI),
          tone(24 + n * 7, 1.65)
        )
      }
    for (let i = 0; i < 19; i++) {
      const k = (time * 1.41 + hash(i)) % 1,
        p = f.blade.localToWorld(v((hash(i + 4) - 0.5) * 0.13, 0.16 + hash(i + 9) * 1.03, 0.03))
      p.y += k * 0.31
      p.x += Math.sin(k * 9 + i) * 0.046
      this.stroke(
        p,
        p.clone().add(v(0.016, 0.055 + k * 0.08, 0)),
        0.013 + (1 - k) * 0.019,
        tone(20 + hash(i) * 21, 1.75 * (1 - k))
      )
    }
  }
}
export function paintedShadow() {
  const g = new T.PlaneGeometry(1, 1)
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 p;void main(){float a=1.-smoothstep(.04,.5,length(p-.5));gl_FragColor=vec4(.004,.009,.015,a*.69);}`
  })
  const shadow = new T.Mesh(g, m)
  shadow.rotation.x = -Math.PI / 2
  shadow.scale.set(1.42, 1.14, 1)
  return shadow
}
