import * as T from 'three'
import { randomStream } from './route'
const flakeResolution = 128,
  maxFlakePixels = 13
function snowTexture() {
  const data = new Uint8Array(flakeResolution * flakeResolution * 4)
  for (let y = 0; y < flakeResolution; y++)
    for (let x = 0; x < flakeResolution; x++) {
      const dx = (2 * x + 1) / flakeResolution - 1,
        dy = (2 * y + 1) / flakeResolution - 1
      const r = Math.hypot(dx, dy),
        branches = Math.cos(6 * Math.atan2(dy, dx))
      const gaussian = Math.exp(-4.6 * r * r) * (1 - T.MathUtils.smoothstep(r, 0.72, 0.98))
      const a = 255 * gaussian * (0.91 + 0.09 * branches * branches)
      data.set([255, 255, 255, Math.round(a)], 4 * (y * flakeResolution + x))
    }
  const map = new T.DataTexture(data, flakeResolution, flakeResolution)
  map.minFilter = map.magFilter = T.LinearFilter
  map.userData.maxPixels = maxFlakePixels
  map.needsUpdate = true
  return map
}
export class Weather {
  root = new T.Group()
  readonly snow = snowTexture()
  private clock = { value: 0 }
  private cover = { value: 0 }
  private rain = { value: 0 }
  private eye = { value: new T.Vector3() }
  private downpour: T.LineSegments
  constructor() {
    const rd = randomStream(1147),
      p: number[] = [],
      sz: number[] = []
    for (let i = 0; i < 3100; i++) {
      p.push(rd() * 36, rd() * 17, rd() * 36)
      sz.push(0.022 + rd() ** 3 * 0.065)
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
    geo.setAttribute('sz', new T.Float32BufferAttribute(sz, 1))
    const u = {
      clock: this.clock,
      eye: this.eye,
      cover: this.cover,
      rain: this.rain,
      flake: { value: this.snow },
      maxFlake: { value: maxFlakePixels }
    }
    const moving = `vec3 span=vec3(36.,17.,36.);vec3 b=position+vec3(-clock*1.62,-clock*(.88+sz*6.),clock*.37);b.x+=.34*sin(b.y*.86+b.z+clock);vec3 pos=eye+mod(b-eye+span*.5,span)-span*.5;`
    const flakes = new T.Points(
      geo,
      new T.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader:
          `attribute float sz;uniform float clock,cover,rain,maxFlake;uniform vec3 eye;varying float a,streak;void main(){` +
          moving +
          `
      if(rain>.5){pos.y=eye.y+mod(b.y-eye.y+8.5-clock*9.,17.)-8.5;}
      vec4 mv=viewMatrix*vec4(pos,1.);gl_Position=projectionMatrix*mv;
      float nearLens=cover*(1.-smoothstep(.25,2.5,-mv.z));
      gl_PointSize=clamp(sz*(235.+190.*nearLens+rain*320.)/max(.35,-mv.z),1.,mix(6.,maxFlake,nearLens)+rain*10.);
      streak=rain;a=smoothstep(.19,.7,-mv.z)*(.30+.52*(1.-smoothstep(2.,18.,-mv.z)))*(1.-nearLens*.72);}`,
        fragmentShader: `uniform sampler2D flake;varying float a,streak;void main(){vec2 p=gl_PointCoord-.5;p.x=(p.x+p.y*.28*streak)*(1.+streak*7.);float d=length(p)*2.;gl_FragColor=vec4(.84,.91,.98,a*mix(texture2D(flake,gl_PointCoord).a,(1.-smoothstep(.0,1.,d))*.7,streak));}`
      })
    )
    flakes.frustumCulled = false
    flakes.renderOrder = 7
    this.root.add(flakes)
    const drops: number[] = [],
      ends: number[] = []
    for (let i = 0; i < 960; i++) {
      const x = rd() * 24,
        y = rd() * 13,
        z = rd() * 24
      drops.push(x, y, z, x, y, z)
      ends.push(0, 1)
    }
    const rainGeo = new T.BufferGeometry()
    rainGeo.setAttribute('position', new T.Float32BufferAttribute(drops, 3))
    rainGeo.setAttribute('end', new T.Float32BufferAttribute(ends, 1))
    this.downpour = new T.LineSegments(
      rainGeo,
      new T.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute float end;uniform vec3 eye;uniform float clock;varying float alpha;
        void main(){float seed=fract(position.x*3.71+position.z*.53);vec3 span=vec3(24.,13.,24.);
        vec3 p=eye+mod(position+clock*vec3(-3.0,-13.2-seed*2.8,.46)-eye+span*.5,span)-span*.5;
        p+=end*vec3(.078+.073*seed,.24+.25*seed,-.026);
        vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
        alpha=(.10+.25*seed)*(1.-smoothstep(2.,16.,-mv.z))*mix(.28,1.,end);}`,
        fragmentShader: 'varying float alpha;void main(){gl_FragColor=vec4(.64,.71,.76,alpha);}'
      })
    )
    this.downpour.frustumCulled = false
    this.downpour.visible = false
    this.root.add(this.downpour)
    const windGeo = new T.InstancedBufferGeometry(),
      tri = new T.PlaneGeometry(1, 1)
    windGeo.index = tri.index
    windGeo.setAttribute('position', tri.getAttribute('position'))
    windGeo.setAttribute('uv', tri.getAttribute('uv'))
    windGeo.setAttribute('offset', new T.InstancedBufferAttribute(new Float32Array(p.slice(0, 168)), 3))
    windGeo.instanceCount = 56
    const wind = new T.Mesh(
      windGeo,
      new T.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: `attribute vec3 offset;uniform float clock,cover;uniform vec3 eye;varying vec2 u;varying float opacity;void main(){u=uv;vec3 span=vec3(36.,17.,36.);vec3 p=eye+mod(offset+vec3(-clock*4.,-clock*.72,clock*.2)-eye+span*.5,span)-span*.5;
      p+=vec3(position.x*.91,position.x*.14+position.y*.016,position.x*.15);vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;opacity=smoothstep(.25+cover,1.5+cover,-mv.z)*mix(.13,.052,cover);}`,
        fragmentShader: `varying vec2 u;varying float opacity;void main(){float edge=1.-smoothstep(.05,.5,abs(u.y-.5));gl_FragColor=vec4(.57,.72,.83,sin(u.x*3.14159)*edge*opacity);}`
      })
    )
    wind.frustumCulled = false
    this.root.add(wind)
  }
  update(t: number, cam: T.Camera, cover: boolean, rain: boolean) {
    this.cover.value = Number(cover)
    this.rain.value = Number(rain)
    this.downpour.visible = rain
    this.clock.value = t
    this.eye.value.copy(cam.position)
  }
}
