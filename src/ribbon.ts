import * as T from 'three'
import type { Figure } from './figures'
import type { Actor } from './types'
import { cutMotion } from './choreography'
const vec = () => new T.Vector3()
type Edge = { age: number; root: T.Vector3; tip: T.Vector3 }
const shader = `
varying vec2 st;varying vec3 pigment;uniform float t;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 float u=st.x,v=st.y;
 float n=grain(vec2(u*10.-t*2.3,v*17.))*.62+grain(vec2(u*27.-t*6.1,v*39.))*.38;
 float w=smoothstep(.015,.34,u+(n-.5)*.30)*smoothstep(0.,.38,v);
 float taper=mix(.97,.21,pow(u,.82));
 float tissue=smoothstep(taper-.06,taper+.16,v+(n-.5)*(.22-.13*u));
 float tear=smoothstep(.29,.64,n+u*.32);
 float edge=exp(-pow((v-.943-(n-.5)*.018)/.036,2.));
 float hair=pow(.5+.5*sin(v*97.+grain(vec2(u*11.-t*2.,v*6.))*5.0),5.);
 float head=smoothstep(.86,1.,u)*.33;
 vec3 white=mix(vec3(1.75,2.08,2.1),pigment,.24);
 vec3 body=pigment*(.57+.65*n+.21*hair);
 vec3 c=mix(body,white,clamp(edge*.89+head+.09*hair,0.,1.));
 float a=w*tissue*tear*(.105+.28*u+.45*edge+.081*hair)*(1.-smoothstep(.974,1.,v));
 gl_FragColor=vec4(min(vec3(2.2),c),a);
}`
export class CrescentRibbons {
  root = new T.Group()
  private geo = new T.BufferGeometry()
  private pos = new Float32Array(6 * 60 * 5 * 3)
  private tint = new Float32Array(this.pos.length)
  private uv = new Float32Array((this.pos.length / 3) * 2)
  private history = new Map<string, { key: string; samples: Edge[] }>()
  private count = 0
  private clock = { value: 0 }
  constructor() {
    for (const [name, arr, size] of [
      ['position', this.pos, 3],
      ['color', this.tint, 3],
      ['uv', this.uv, 2]
    ] as const)
      this.geo.setAttribute(name, new T.BufferAttribute(arr, size).setUsage(T.DynamicDrawUsage))
    const mat = new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { t: this.clock },
      vertexShader: `varying vec2 st;varying vec3 pigment;void main(){st=uv;pigment=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: shader
    })
    const mesh = new T.Mesh(this.geo, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    this.root.add(mesh)
  }
  clear() {
    this.history.clear()
  }
  begin(t: number) {
    this.count = 0
    this.clock.value = t
  }
  draw(a: Actor, f: Figure) {
    if (!['light', 'heavy', 'execute', 'strike'].includes(a.mode) || !f.currentWeapon || f.sheathed) {
      this.history.delete(a.id)
      return
    }
    const motion = cutMotion(a),
      last = Math.min(a.age, (motion.end + 0.16) * a.duration)
    const life = a.mode === 'heavy' || a.mode === 'execute' ? 13 : 8.2
    const first = Math.max(motion.start * a.duration, last - life)
    if (last - first < 0.65 || a.age - last > 5) return
    const length = f.currentWeapon === 'W03' ? 0.91 : 1.07
    f.blade.updateWorldMatrix(true, false)
    const live: Edge = {
      age: a.age,
      root: f.blade.localToWorld(vec().set(0, 0.085, 0)),
      tip: f.blade.localToWorld(vec().set(0, length, 0))
    }
    const key = a.mode + '/' + a.combo
    let entry = this.history.get(a.id)
    if (!entry || entry.key !== key || entry.samples.at(-1)!.age > a.age) {
      entry = { key, samples: [live] }
      this.history.set(a.id, entry)
    } else if (entry.samples.at(-1)!.age !== a.age) {
      entry.samples.push(live)
      if (entry.samples.length > 19) entry.samples.shift()
    }
    // Match both tracks to the measured weapon sockets. Missing ticks (debug stepping or a slow
    // render frame) follow the identical authored stroke, between the two measured wrist offsets.
    const analytic = (age: number): Edge => {
      const c = cutMotion(a, age),
        h = c.grip.clone()
      h.y += 0.96 - f.stance.drop + 0.395
      return {
        age,
        root: f.root.localToWorld(h.clone().addScaledVector(c.bearing, 0.085)),
        tip: f.root.localToWorld(h.addScaledVector(c.bearing, length))
      }
    }
    const corrections = entry.samples.map((s) => {
      const p = analytic(s.age)
      return { age: s.age, root: s.root.clone().sub(p.root), tip: s.tip.clone().sub(p.tip) }
    })
    const sample = (age: number) => {
      const e = analytic(age)
      let b = corrections.find((p) => p.age >= age) || corrections.at(-1)!,
        ix = corrections.indexOf(b),
        a = corrections[Math.max(0, ix - 1)]
      const k = T.MathUtils.clamp((age - a.age) / (b.age - a.age || 1), 0, 1)
      e.root.addScaledVector(a.root, 1 - k).addScaledVector(b.root, k)
      e.tip.addScaledVector(a.tip, 1 - k).addScaledVector(b.tip, k)
      return e
    }
    const pigment =
      a.kind === 'master' || a.mode === 'heavy' || a.mode === 'execute'
        ? [1.94, 0.65, 0.095]
        : a.combo === 3
          ? [1.86, 0.1, 0.22]
          : [0.16, 1.17, 1.72]
    const vert = (p: T.Vector3, u: number, v: number) => {
      const i = this.count++
      this.pos.set([p.x, p.y, p.z], 3 * i)
      this.tint.set(pigment, 3 * i)
      this.uv.set([u, v], 2 * i)
    }
    const n = 35
    if ((this.count + 6 * n) * 3 > this.pos.length) return
    let prev = sample(first)
    for (let i = 1; i <= n; i++) {
      const u = i / n,
        old = (i - 1) / n,
        e = sample(first + (last - first) * u)
      vert(prev.root, old, 0)
      vert(prev.tip, old, 1)
      vert(e.root, u, 0)
      vert(prev.tip, old, 1)
      vert(e.tip, u, 1)
      vert(e.root, u, 0)
      prev = e
    }
  }
  finish() {
    this.geo.setDrawRange(0, this.count)
    for (const a of Object.values(this.geo.attributes) as T.BufferAttribute[]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
}
