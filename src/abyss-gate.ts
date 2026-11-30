import * as T from 'three'
import { gateCrown } from './gate-crown'
import { abyssClouds, lightningPulse } from './abyss-clouds'
import { groundY } from './route'
import { texture, type AssetMap } from './library'

export const gateX = -12.4,
  gateZ = -56.3
const height = 20.6,
  half = 7.65,
  rise = 2.05,
  treads = 12,
  firstTread = 11.2,
  treadSpacing = .98,
  treadDepth = 1.25
const stairX = (z: number) => gateX + .38 * Math.max(0, z - gateZ)
export const gateCrownBounds = { height: height + 1.14 + 4.4, width: 2 * half + 6.9, depth: 5.1 }

export function gateWalk(travel: number) {
  const z = gateZ + T.MathUtils.lerp(17.6, .34, travel), x = stairX(z)
  const tread = (gateZ + firstTread + treadDepth / 2 - z) / treadSpacing
  const step = Math.floor(tread)
  const lift = T.MathUtils.clamp(step + T.MathUtils.smoothstep(tread - step, .65, 1), 0, treads - 1)
  const surface = groundY(0, gateZ) - .05 + rise * lift / (treads - 1)
  return { x, z, y: Math.max(0, surface - groundY(x, z)) * T.MathUtils.smoothstep(tread, -.35, 0) }
}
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
  readonly spill = new T.PointLight(0xffcc84, 0, 21, 1.6)
  private clock = { value: 0 }
  private noise = { value: null as T.Texture | null }
  constructor() {
    this.root.position.set(gateX, groundY(0, gateZ) + rise, gateZ)
    this.spill.position.set(gateX - 1.25, this.root.position.y + 3.8, gateZ + 2.2)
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
    const rock = new T.MeshPhysicalMaterial({ map: stone, color: 0x8b9296, roughness: .55, clearcoat: .32, clearcoatRoughness: .27 })
    rock.onBeforeCompile = shader => {
      shader.uniforms.snowField = this.noise
      const position = 'varying vec3 stonePosition; varying float topFace;\n'
      shader.vertexShader = position + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nstonePosition=(modelMatrix*vec4(transformed,1.)).xyz;topFace=normal.y;')
      shader.fragmentShader = position + 'uniform sampler2D snowField;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `vec2 apron=stonePosition.xz-vec2(${gateX},${gateZ});
          vec2 stoneUV=vec2(stonePosition.x*.33,mix(stonePosition.y*.48,stonePosition.z*.33,step(.5,topFace)));
          diffuseColor*=texture2D(map,stoneUV);
          float drift=texture2D(snowField,stonePosition.xz*.105).r,grain=texture2D(snowField,stonePosition.xz*.83).r;
          float verge=abs(apron.x-.38*max(0.,apron.y));
          float powder=smoothstep(1.6,6.6,verge+(drift-.47)*8.)*smoothstep(.21,.57,grain*.30+drift*.70)*max(0.,topFace);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.35,.42)*(.66+.46*grain),powder);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(.45,.88,powder);')
    }
    const geom = new T.BoxGeometry(1, 1, 1)
    for (let i = 0; i < treads; i++) {
      const k = i / (treads - 1)
      const step = new T.Mesh(geom, rock)
      step.name = '镇渊石阶'
      step.scale.set(14.5 + k * 5.1, 2.5 + k * rise, treadDepth)
      const z = firstTread - i * treadSpacing
      step.position.set(stairX(gateZ + z) - gateX, -rise - 1.3 + k * rise * .5, z)
      step.receiveShadow = true
      step.castShadow = true
      this.root.add(step)
    }
    const landing = new T.Mesh(geom, rock)
    landing.scale.set(2 * half + 5.6, 3.4, 5.4)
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
    this.crown.scale.x = gateCrownBounds.width / 18.1
    this.root.add(this.crown)
    this.clouds = [-8, -18, -35].map((depth, i) => abyssClouds(depth, i, this.clock, this.open, this.noise, half))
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
        vec3 extent=vec3(5.6,10.2,6.5),a=(-extent-eye)*inv,b=(extent-eye)*inv;
        vec3 lo=min(a,b),hi=max(a,b);float nearT=max(0.,max(lo.x,max(lo.y,lo.z))),farT=min(hi.x,min(hi.y,hi.z));
        if(farT<=nearT)discard;float ds=(farT-nearT)/16.,tr=1.;vec3 scatter=vec3(0.);
        for(int i=0;i<16;i++){
          vec3 p=eye+ray*(nearT+(float(i)+.5)*ds);
          // Trace back toward the opening. A leaf masks the shaft until its edge clears the ray.
          vec2 entry=p.xy+vec2(-.30,.70)*(p.z+1.5);
          float width=${half}*(1.-cos(.960*smoothstep(0.,1.,opening)));
          float window=(1.-smoothstep(width*.72,width+.02,abs(entry.x)))
                      *(1.-smoothstep(8.6,10.1,abs(entry.y)));
          vec2 uv=entry*vec2(.12,.085)+vec2(-clock*.009,p.z*.038);
          float grain=texture2D(ink,uv).r;
          float across=entry.x+.39*entry.y+.24*(grain-.5);
          float shaft=exp(-across*across*.92)+.41*exp(-pow(abs(across-2.45)*1.36,2.));
          float soft=(1.-smoothstep(3.9,5.55,abs(p.x)))*(1.-smoothstep(8.6,10.18,abs(p.y)))
                    *(1.-smoothstep(3.6,6.48,abs(p.z)));
          float alpha=1.-exp(-ds*window*soft*(.006+.060*shaft)*(.52+.76*grain));
          scatter+=tr*alpha*mix(vec3(.95,.64,.32),vec3(1.65,1.26,.75),grain);
          tr*=1.-alpha;
        }
        gl_FragColor=vec4(min(scatter/max(.001,1.-tr),vec3(2.2)),1.-tr);}`
    })
    const volume = new T.Mesh(new T.BoxGeometry(11.2, 20.4, 13), material)
    volume.position.set(0, 10.2, 1.5)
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
        vertexShader: `uniform float clock,opening;varying float a;void main(){vec3 p=position;float seed=fract(p.y*.71+p.x*.15);
        p.y=mod(p.y-clock*(.09+.13*seed),20.);p.x+=sin(clock*.23+seed*11.+p.y*.22)*.42;
        p.z+=sin(clock*.16+seed*27.)*.56;
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((38.+seed*46.)/-mv.z,1.,3.);
        float shaft=exp(-.18*pow(abs(p.x+.39*(p.y-10.)-.30*p.z),2.));
        a=opening*sin(p.y/20.*3.14159)*(.09+.61*shaft)*(.32+.63*seed);}`,
        fragmentShader:
          'varying float a;void main(){gl_FragColor=vec4(1.77,1.41,.84,a*(1.-smoothstep(.02,.50,length(gl_PointCoord-.5))));}'
      })
    )
    motesInLight.position.z = 1.7
    motesInLight.renderOrder = 3
    this.root.add(motesInLight)
  }

  update(stage: number, frac: number, t: number) {
    this.root.visible = stage === 3 && this.doors.length === 2
    this.clock.value = t
    this.open.value = frac
    this.spill.intensity = this.root.visible ? frac * (48 + 3 * lightningPulse(t, 0)) : 0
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
      crownTopMeters: this.crown ? gateCrownBounds.height : 0,
      cloudDepths: this.clouds.map((c) => c.position.z),
      lightning: this.clouds.map((_, i) => lightningPulse(this.clock.value, i)),
      models: this.doors.length ? ['P07', 'P08'] : []
    }
  }
}
