import * as T from 'three'
import { gateCrown } from './gate-crown'
import { abyssClouds, lightningPulse } from './abyss-clouds'
import { groundY } from './route'
import { texture, type AssetMap } from './library'

export const gateX = -12.4,
  gateZ = -56.3
const height = 20.6,
  half = 5.6,
  rise = 2.05
function centered(source: T.Object3D) {
  const model = source.clone(true)
  const group = new T.Group()
  group.add(model)
  model.updateMatrixWorld(true)
  let b = new T.Box3().setFromObject(group)
  const s = b.getSize(new T.Vector3())
  if (s.z > s.x * 1.22) model.rotation.y += Math.PI / 2
  group.updateMatrixWorld(true)
  b = new T.Box3().setFromObject(group)
  const center = b.getCenter(new T.Vector3())
  model.position.sub(new T.Vector3(center.x, b.min.y, center.z))
  model.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  return { group, size: b.getSize(new T.Vector3()) }
}

export class AbyssGate {
  readonly root = new T.Group()
  private doors: T.Group[] = []
  private open = { value: 0 }
  private crown: T.Group | null = null
  private clouds: T.Mesh[] = []
  readonly spill = new T.PointLight(0xbd3845, 0, 17, 1.6)
  private clock = { value: 0 }
  private noise = { value: null as T.Texture | null }
  constructor() {
    this.root.position.set(gateX, groundY(0, gateZ) + rise, gateZ)
    this.spill.position.set(gateX - .45, this.root.position.y + 2.1, gateZ + 1.7)
    this.root.visible = false
  }
  async install(leaf: T.Object3D, post: T.Object3D, arch: T.Object3D, maps: AssetMap) {
    const [stone, erosion] = await Promise.all([texture(maps.floor_diff, true), texture(maps.noise_erosion)])
    this.noise.value = erosion
    for (const side of [-1, 1]) {
      const door = centered(leaf),
        shaft = centered(post)
      door.group.scale.set(
        (-side * half) / door.size.x,
        height / door.size.y,
        Math.min(1.65 / door.size.z, height / door.size.y)
      )
      door.group.position.x = (-side * half) / 2
      const hinge = new T.Group()
      hinge.name = side < 0 ? 'P07-left-hinge' : 'P07-right-hinge'
      hinge.position.x = side * half
      hinge.add(door.group)
      this.root.add(hinge)
      this.doors.push(hinge)
      const pillarHeight = 22.2
      shaft.group.scale.set(2.75 / shaft.size.x, pillarHeight / shaft.size.y, 3.0 / shaft.size.z)
      shaft.group.position.set(side * (half + 1.28), -0.15, -0.07)
      this.root.add(shaft.group)
    }
    const rock = new T.MeshStandardMaterial({ map: stone, color: 0x696a6c, roughness: 0.74, metalness: 0.13 })
    const geom = new T.BoxGeometry(1, 1, 1)
    for (let i = 0; i < 12; i++) {
      const k = i / 11
      const step = new T.Mesh(geom, rock)
      step.scale.set(13.5 + k * 2.9, 2.5 + k * rise, 1.25)
      step.position.set((1 - k) * 4.3, -rise - 1.3 + k * rise * 0.5, 11.2 - i * 0.98)
      step.receiveShadow = true
      step.castShadow = true
      this.root.add(step)
    }
    const landing = new T.Mesh(geom, rock)
    landing.scale.set(16.8, 3.4, 5.4)
    landing.position.set(0, -1.73, -2.45)
    landing.receiveShadow = true
    this.root.add(landing)
    const uniforms = {
      clock: this.clock,
      opening: this.open,
      ink: this.noise,
      eye: { value: new T.Vector3() }
    }
    this.crown = gateCrown(arch, stone, 18.1, height)
    this.root.add(this.crown)
    this.clouds = [-8, -18, -35].map((depth, i) => abyssClouds(depth, i, this.clock, this.open, this.noise))
    this.root.add(...this.clouds)
    const material = new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: T.FrontSide,
      vertexShader:
        'varying vec3 lp;void main(){lp=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 lp;uniform float opening,clock;uniform vec3 eye;uniform sampler2D ink;
        void main(){vec3 ray=normalize(lp-eye),inv=1./(ray+vec3(.000001));
        vec3 extent=vec3(6.8,10.65,4.),a=(-extent-eye)*inv,b=(extent-eye)*inv;
        vec3 lo=min(a,b),hi=max(a,b);float nearT=max(0.,max(lo.x,max(lo.y,lo.z))),farT=min(hi.x,min(hi.y,hi.z));
        if(farT<=nearT)discard;float ds=(farT-nearT)/16.,tr=1.;vec3 scatter=vec3(0.);
        for(int i=0;i<16;i++){
          vec3 p=eye+ray*(nearT+(float(i)+.5)*ds);
          vec2 uv=p.xy*vec2(.125,.076)+vec2(p.z*.066,-clock*.075);
          float n=texture2D(ink,uv).r,swirl=texture2D(ink,uv*2.31+vec2(n*.56,p.z*.091)).r;
          float center=p.x+.15*p.y+.19*p.z+.73*(n-.5);
          float beam=exp(-pow((center+.87)*1.57,2.))+.49*exp(-pow((center-1.33)*2.45,2.));
          float soft=(1.-smoothstep(4.9,6.75,abs(p.x)))*(1.-smoothstep(9.0,10.64,abs(p.y)));
          float density=soft*(.013+.086*smoothstep(.34,.72,swirl)+.22*beam);
          float alpha=1.-exp(-ds*density);
          vec3 light=vec3(.060,.009,.039)+vec3(.17,.018,.047)*n+beam*vec3(.37,.053,.040)*(.16+.84*swirl);
          scatter+=tr*alpha*light;tr*=1.-alpha;
        }
        gl_FragColor=vec4(scatter/max(.001,1.-tr),(1.-tr)*.55*smoothstep(0.,.36,opening));}`
    })
    const volume = new T.Mesh(new T.BoxGeometry(13.6, 21.3, 8), material)
    volume.position.set(0, 10.42, -4.5)
    volume.renderOrder = 2
    volume.onBeforeRender = (_r, _s, cam) => volume.worldToLocal(cam.getWorldPosition(uniforms.eye.value))
    this.root.add(volume)
    const moteGeo = new T.BufferGeometry(),
      motes = []
    for (let i = 0; i < 226; i++)
      motes.push(Math.sin(i * 23.47) * 5.8, (((i * 83) % 223) / 223) * 19.8, Math.cos(i * 16.91) * 2.9)
    moteGeo.setAttribute('position', new T.Float32BufferAttribute(motes, 3))
    const motesInLight = new T.Points(
      moteGeo,
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `uniform float clock,opening;varying float a;void main(){vec3 p=position;float seed=fract(p.y*.71+p.x*.15);
        p.y=mod(p.y+clock*(.55+seed),20.);p.x+=sin(clock*.7+seed*11.+p.y*.22)*.53;
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((32.+seed*41.)/-mv.z,1.,4.);
        a=opening*sin(p.y/20.*3.14159)*(.27+seed*.55);}`,
        fragmentShader:
          'varying float a;void main(){gl_FragColor=vec4(1.37,.55,.11,a*(1.-smoothstep(.03,.48,length(gl_PointCoord-.5))));}'
      })
    )
    motesInLight.position.z = -0.65
    this.root.add(motesInLight)
  }

  update(stage: number, frac: number, t: number) {
    this.root.visible = stage === 3 && this.doors.length === 2
    this.clock.value = t
    this.open.value = frac
    this.spill.intensity = this.root.visible ? frac * (11.8 + 2.1 * Math.sin(t * 1.5)) : 0
    const radians = T.MathUtils.degToRad(55) * T.MathUtils.smoothstep(frac, 0, 1)
    this.doors.forEach((hinge, i) => {
      hinge.rotation.y = i ? -radians : radians
    })
  }
  evidence() {
    return {
      heightMeters: height,
      pillarHeightMeters: 22.2,
      position: this.root.position.toArray(),
      leaves: this.doors.length,
      hingeAngles: this.doors.map((h) => T.MathUtils.radToDeg(h.rotation.y)),
      crownModel: this.crown ? 'P02' : null,
      crownTopMeters: this.crown ? 26.14 : 0,
      cloudDepths: this.clouds.map((c) => c.position.z),
      lightning: this.clouds.map((_, i) => lightningPulse(this.clock.value, i)),
      models: this.doors.length ? ['P07', 'P08'] : []
    }
  }
}
