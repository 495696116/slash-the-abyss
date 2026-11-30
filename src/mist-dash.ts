import * as T from 'three'
import type { Figure } from './figures'
import { groundY } from './route'
import type { Effect, World } from './types'

const up = new T.Vector3(0, 1, 0)
type Noise = { value: T.Texture }

function veil(uniforms: T.ShaderMaterialParameters['uniforms'], vertexShader: string, fragmentShader: string) {
  return new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false })
}

function echoInk(noiseMap: Noise, origin: T.Vector3, angle: number, strength: number) {
  return veil({
    noiseMap, age: { value: 0 }, density: { value: strength }, origin: { value: origin },
    heading: { value: new T.Vector2(Math.sin(angle), Math.cos(angle)) }
  }, `
    #include <common>
    #include <morphtarget_pars_vertex>
    #include <skinning_pars_vertex>
    uniform vec3 origin;
    uniform vec2 heading;
    uniform float age;
    varying vec3 eye,face;
    varying vec2 weave;
    varying float height;
    void main(){
      #include <morphinstance_vertex>
      #include <beginnormal_vertex>
      #include <morphnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <morphtarget_vertex>
      #include <skinning_vertex>
      vec3 p=(modelMatrix*vec4(transformed,1.)).xyz;
      vec3 local=p-origin;
      height=local.y/1.78;
      weave=vec2(dot(local.xz,vec2(heading.y,-heading.x))+.43*dot(local.xz,heading),local.y);
      float lift=smoothstep(-.16,.28,age*1.3-height)*age;
      p.y+=lift*(.13+.045*sin(weave.x*27.));
      p.xz-=heading*lift*(.09+.07*sin(weave.y*17.+weave.x*11.));
      vec4 mv=viewMatrix*vec4(p,1.);
      eye=-mv.xyz;
      face=normalMatrix*objectNormal;
      gl_Position=projectionMatrix*mv;
    }`, `
    uniform sampler2D noiseMap;
    uniform float age,density;
    varying vec3 eye,face;
    varying vec2 weave;
    varying float height;
    void main(){
      float n=texture2D(noiseMap,weave*vec2(1.8,.79)+vec2(.32,-age*.14)).r;
      float fibre=texture2D(noiseMap,weave*vec2(7.5,1.12)-vec2(.06,age*.35)).r;
      float cut=height+.34*(n-.5)+.18*(fibre-.5)-(age*1.42-.29);
      float survive=smoothstep(-.14,.17,cut)*(1.-smoothstep(.12,1.,age));
      if(survive<.015) discard;
      vec3 normal=normalize(face);
      float rim=pow(1.-abs(dot(normal,normalize(eye))),2.04);
      float frost=exp(-abs(cut)*11.)*fibre;
      vec3 ink=mix(vec3(.012,.030,.042),vec3(.068,.150,.16),n*.54+.38*max(0.,normal.y));
      vec3 jade=mix(vec3(.48,.78,.86),vec3(.85,1.33,1.39),fibre);
      vec3 edge=mix(jade,vec3(1.62,1.27,.74),smoothstep(.76,.97,fibre+.14*normal.y));
      gl_FragColor=vec4(mix(ink,edge,min(1.,.84*rim+.44*frost)),
        survive*density*(.49+.44*rim+.07*fibre));
    }`)
}

// Seven camera-facing ribbons in one draw. Their roots track the moving silhouette.
function windRibbons(noiseMap: Noise) {
  const positions = [], indices = [], segments = 12
  for (let lane = 0; lane < 7; lane++) {
    const start = positions.length / 3
    for (let i = 0; i <= segments; i++) {
      positions.push(i / segments, -1, lane, i / segments, 1, lane)
      const k = start + i * 2
      if (i < segments) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  const material = veil({ noiseMap, age: { value: 0 }, lengthM: { value: 0 } }, `
    uniform float age,lengthM;
    varying vec3 st;
    vec3 strand(float u,float i){
      float k=i/6., phase=i*2.39996, bow=sin(3.14159*u);
      return vec3(cos(phase)*(.19+.14*u)+bow*.14*sin(phase+age*2.),
        .24+k*.97+.09*sin(phase)-.19*u+bow*.14*cos(phase),
        -.04-.15*k-lengthM*u*(.59+.41*fract(.38+i*.618)));
    }
    void main(){
      float u=position.x,i=position.z;
      st=position;
      vec4 mv=modelViewMatrix*vec4(strand(u,i),1.);
      vec2 tangent=(mat3(modelViewMatrix)*(strand(u+.012,i)-strand(u,i))).xy;
      vec2 across=normalize(vec2(-tangent.y,tangent.x)+.00001);
      float tip=pow(max(0.,sin(3.14159*u)),.68);
      mv.xy+=across*position.y*(.007+.008*fract(i*.618+.3))*tip;
      gl_Position=projectionMatrix*mv;
    }`, `
    uniform sampler2D noiseMap;
    uniform float age;
    varying vec3 st;
    void main(){
      float n=texture2D(noiseMap,vec2(st.x*1.48-age*.73,st.z*.137)).r;
      float taper=sin(st.x*3.14159), core=1.-smoothstep(.1,1.,abs(st.y));
      float flow=.78+.22*cos(17.*st.x-13.*age+st.z);
      float alpha=core*taper*flow*(.52+.48*n)*(1.-smoothstep(.51,.90,age));
      vec3 silver=mix(vec3(.46,.82,.85),vec3(1.48,1.73,1.76),core*n);
      gl_FragColor=vec4(silver,alpha);
    }`)
  material.side = T.DoubleSide
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'wind-streaks'
  mesh.renderOrder = 5
  mesh.frustumCulled = false
  return mesh
}

function frostRing(noiseMap: Noise) {
  const material = veil({ noiseMap, age: { value: 0 } },
    'varying vec2 st; void main(){st=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', `
    uniform sampler2D noiseMap;
    uniform float age;
    varying vec2 st;
    void main(){
      float r=length(st), a=atan(st.y,st.x);
      float n=texture2D(noiseMap,st*1.47-vec2(age*.13,0.)).r;
      float fibre=texture2D(noiseMap,st*3.6+vec2(.17,age*.11)).r;
      float radius=.16+.76*(1.-pow(1.-age,2.6));
      float d=r-radius-.048*(n-.5)-.014*sin(7.*a);
      float crest=exp(-abs(d)*(79.+36.*age));
      float eddy=exp(-abs(d+.065+.024*sin(3.*a))*43.)*(.39+.30*cos(2.*a));
      float gaps=smoothstep(.12+.49*age,.56+.31*age,n*.70+fibre*.30);
      float alpha=(crest+.56*eddy)*gaps*(1.-smoothstep(.24,.94,age));
      gl_FragColor=vec4(mix(vec3(.39,.63,.67),vec3(1.02,1.47,1.52),crest),alpha*.88);
    }`)
  const mesh = new T.Mesh(new T.PlaneGeometry(2.65, 2.65).rotateX(-Math.PI / 2), material)
  mesh.name = 'frost-ring'
  mesh.renderOrder = 3
  return mesh
}

function snowSpray(geometry: T.BufferGeometry) {
  const material = veil({ age: { value: 0 }, travel: { value: 0 }, planted: { value: 0 }, landing: { value: new T.Vector3() } }, `
    uniform float age,travel,planted;
    uniform vec3 landing;
    varying float alpha;
    void main(){
      float plant=step(.32,position.y);
      float t=clamp((age-plant*10.)/(plant>.5?9.:12.),0.,1.);
      float arc=4.*t*(1.-t);
      vec3 p=vec3(position.x*(.36+1.3*t),.08+arc*(.14+position.y*.46),
        (1.-plant)*travel*(.25+.7*fract(position.x*32.))-(.19+position.y*.87)*t+position.z*.6*t);
      p+=plant*landing;
      vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp((13.+18.*fract(position.z*49.))/max(1.,-mv.z),1.,7.);
      alpha=sin(t*3.14159)*(.48+.50*fract(position.z*53.))*mix(1.,planted,plant);
    }`, `
    varying float alpha;
    void main(){gl_FragColor=vec4(.78,1.04,1.10,alpha*(1.-smoothstep(.08,.50,length(gl_PointCoord-.5))));}`)
  const points = new T.Points(geometry, material)
  points.name = 'snow-spray'
  points.frustumCulled = false
  points.renderOrder = 5
  return points
}

const trailFrames = [2, 5, 9]
export class MistDash {
  readonly root = new T.Group()
  private ring
  private wind
  private snow
  private echoes: { material: T.ShaderMaterial; birth: number }[] = []
  private nextTrail = 0
  private originCaptured = false
  private planted = false
  private point = new T.Vector3()
  private last = new T.Vector3()
  private lastAge = -1

  constructor(e: Effect, private noiseMap: Noise, powder: T.BufferGeometry) {
    this.root.name = 'mist-dash'
    this.root.position.set(e.x, groundY(e.x, e.z), e.z)
    this.ring = frostRing(noiseMap)
    this.ring.position.y = .067
    this.ring.quaternion.setFromUnitVectors(up, new T.Vector3(
      groundY(e.x-.12,e.z)-groundY(e.x+.12,e.z), .24, groundY(e.x,e.z-.12)-groundY(e.x,e.z+.12)).normalize())
    this.wind = windRibbons(noiseMap)
    this.snow = snowSpray(powder)
    this.snow.rotation.y = this.wind.rotation.y = e.angle
    this.root.add(this.ring, this.wind, this.snow)
    this.last.copy(this.root.position)
  }

  private capture(figure: Figure, at: T.Vector3, e: Effect, birth: number, density: number) {
    const material = echoInk(this.noiseMap, at.clone(), e.angle, density)
    const copy = figure.afterimage(material)
    if (!copy) { material.dispose(); return }
    copy.image.name = birth ? 'trail-echo' : 'origin-echo'
    copy.image.rotateOnWorldAxis(up, figure.root.rotation.y)
    copy.image.position.add(at).sub(this.root.position)
    copy.image.traverse(o => { if (o instanceof T.Mesh) o.renderOrder = 4 })
    this.root.add(copy.image)
    this.echoes.push({ material, birth })
  }

  captureOrigin(e: Effect, figure: Figure) {
    if (this.originCaptured || !figure.external) return
    this.capture(figure, this.root.position, e, 0, .92)
    this.originCaptured = true
  }

  update(e: Effect, world: World, figure?: Figure) {
    const player = world.player
    const traveling = player.mode === 'dodge' && (world.roll
      ? world.roll.frame === world.frame - e.age : player.age === e.age)
    const age = e.age / e.life
    this.ring.material.uniforms.age.value = this.wind.material.uniforms.age.value = age
    this.snow.material.uniforms.age.value = e.age
    if (figure) this.captureOrigin(e, figure)
    if (traveling) {
      const live = figure?.root.position ?? this.point.set(player.x, groundY(player.x, player.z) + player.y, player.z)
      const distance = Math.hypot(live.x - e.x, live.z - e.z)
      this.wind.position.copy(live).sub(this.root.position)
      this.wind.material.uniforms.lengthM.value = Math.min(2.25, distance)
      if (!this.planted) this.snow.material.uniforms.travel.value = distance
      // Interpolate between observed positions if a display refresh spans two or more simulation ticks.
      while (figure?.external && this.nextTrail < trailFrames.length && e.age >= trailFrames[this.nextTrail]) {
        const birth = trailFrames[this.nextTrail++]
        const fraction = (birth - .5 - this.lastAge) / Math.max(1, e.age - this.lastAge)
        this.point.lerpVectors(this.last, live, fraction)
        this.capture(figure, this.point, e, birth, .42 + this.nextTrail * .14)
      }
      this.last.copy(live)
      this.lastAge = e.age
      if (!this.planted && e.age >= 10) {
        const boot = figure?.external?.getObjectByName('LeftFoot')
        if (boot) boot.getWorldPosition(this.point)
        else this.point.copy(live)
        this.point.y = groundY(this.point.x, this.point.z)
        this.snow.material.uniforms.landing.value.copy(this.point).sub(this.root.position).applyAxisAngle(up, -e.angle)
        this.snow.material.uniforms.planted.value = 1
        this.planted = true
      }
    }
    this.wind.visible = traveling && age < .90
    for (const { material, birth } of this.echoes)
      material.uniforms.age.value = (e.age - birth) / (e.life - birth)
  }

  dispose() {
    this.root.removeFromParent()
    this.root.traverse(o => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose() })
    for (const echo of this.echoes) echo.material.dispose()
    for (const mesh of [this.wind, this.ring]) { mesh.geometry.dispose(); mesh.material.dispose() }
    this.snow.material.dispose()
    this.root.clear()
  }
}
