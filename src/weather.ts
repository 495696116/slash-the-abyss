import * as T from 'three'
import { centerX, groundY, inBridge, randomStream, roadWidth } from './route'
import { terrainY } from './terrain'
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
  private readonly mistSeeds: T.Vector3[]
  private readonly mistOffsets = new T.InstancedBufferAttribute(new Float32Array(36 * 3), 3).setUsage(T.DynamicDrawUsage)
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
    const moving = `vec3 span=vec3(36.,17.,36.);
      vec3 drift=vec3(-1.54,-.93-sz*5.,.86);
      vec3 b=position+clock*drift;b.x+=.28*sin(b.y*.86+b.z+clock);
      vec3 pos=eye+mod(b-eye+span*.5,span)-span*.5;`
    const flakes = new T.Points(
      geo,
      new T.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader:
          `attribute float sz;uniform float clock,cover,rain,maxFlake;uniform vec3 eye;
          varying float a,streak,defocus;varying vec2 windDir;void main(){` +
          moving +
          `
      if(rain>.5){pos.y=eye.y+mod(b.y-eye.y+8.5-clock*9.,17.)-8.5;}
      vec4 mv=viewMatrix*vec4(pos,1.);gl_Position=projectionMatrix*mv;
      defocus=(1.-smoothstep(.4,3.0,-mv.z))*smoothstep(.034,.075,sz)*(1.-rain);
      gl_PointSize=clamp(sz*(250.+230.*defocus+rain*320.)/max(.35,-mv.z),1.,mix(6.,maxFlake,defocus)+rain*10.);
      vec2 screenWind=(mat3(viewMatrix)*mix(drift,vec3(-3.,-13.,.65),rain)).xy;
      windDir=screenWind/max(.001,length(screenWind));
      streak=mix(.32*(1.-defocus),1.,rain);
      float center=1.-smoothstep(.12,.80,length(gl_Position.xy/max(.1,gl_Position.w)));
      a=smoothstep(.24,.88,-mv.z)*(.29+.38*(1.-smoothstep(2.,18.,-mv.z)))
        *(1.-defocus*(.38+.32*center))*(1.-cover*.14);}`,
        fragmentShader: `uniform sampler2D flake;varying float a,streak,defocus;varying vec2 windDir;
        void main(){vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.);
          vec2 line=vec2(dot(p,vec2(-windDir.y,windDir.x))*(1.+6.*streak),dot(p,windDir));
          float d=length(p);
          float crystal=mix(texture2D(flake,gl_PointCoord).a,1.-smoothstep(.03,1.,length(line)),streak);
          float disc=(1.-smoothstep(.28,1.,d))*.46;
          gl_FragColor=vec4(.73,.83,.91,a*mix(crystal,disc,defocus));}`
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
        vertexShader: `attribute vec3 offset;uniform float clock,cover;uniform vec3 eye;varying vec2 u;varying float opacity;void main(){u=uv;vec3 span=vec3(36.,17.,36.);vec3 p=eye+mod(offset+vec3(-3.4,-1.08,1.90)*clock-eye+span*.5,span)-span*.5;
      p+=vec3(position.x*.94,position.x*.30+position.y*.021,-position.x*.52);vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
      opacity=smoothstep(2.,5.,-mv.z)*(1.-smoothstep(13.,21.,-mv.z))*mix(.17,.066,cover);}`,
        fragmentShader: `varying vec2 u;varying float opacity;void main(){float edge=1.-smoothstep(.05,.5,abs(u.y-.5));gl_FragColor=vec4(.57,.72,.83,sin(u.x*3.14159)*edge*opacity);}`
      })
    )
    wind.frustumCulled = false
    this.root.add(wind)
    const mistGeo = new T.InstancedBufferGeometry()
    mistGeo.index = tri.index
    mistGeo.setAttribute('position', tri.getAttribute('position'))
    mistGeo.setAttribute('uv', tri.getAttribute('uv'))
    mistGeo.setAttribute('offset', this.mistOffsets)
    mistGeo.instanceCount = this.mistOffsets.count
    this.mistSeeds = Array.from({ length: mistGeo.instanceCount }, () => new T.Vector3(rd() * 46, rd(), rd() * 46))
    mistGeo.setAttribute('seed', new T.InstancedBufferAttribute(new Float32Array(this.mistSeeds.map(p => p.y)), 1))
    const mist = new T.Mesh(mistGeo, new T.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 offset;attribute float seed;uniform vec3 eye;
        varying vec2 veil;varying float fade,phase;void main(){
          vec4 mv=viewMatrix*vec4(offset,1.);veil=uv*2.-1.;phase=seed*17.;
          mv.xy+=position.xy*vec2(5.2+6.4*seed,.48+seed*1.2);
          gl_Position=projectionMatrix*mv;
          vec2 span=abs(offset.xz-eye.xz);
          fade=smoothstep(2.,6.,-mv.z)*(1.-smoothstep(17.,23.,max(span.x,span.y)));
        }`,
      fragmentShader: `uniform float clock;varying vec2 veil;varying float fade,phase;
        void main(){float curl=.19*sin(veil.x*5.+phase+clock*.44)+.11*sin(veil.x*9.-phase);
          vec2 p=vec2(veil.x,veil.y+curl);
          float body=max(0.,1.-dot(p,p));
          float folds=.64+.36*sin(veil.x*8.+phase+1.9*sin(p.y*4.+clock*.27));
          gl_FragColor=vec4(.16,.235,.31,.14*fade*body*body*folds);
        }`
    }))
    mist.frustumCulled = false
    mist.renderOrder = 5
    this.root.add(mist)
  }
  update(t: number, cam: T.Camera, cover: boolean, rain: boolean) {
    this.cover.value = Number(cover)
    this.rain.value = Number(rain)
    this.downpour.visible = rain
    this.clock.value = t
    this.eye.value.copy(cam.position)
    this.mistSeeds.forEach((seed, i) => {
      const x = cam.position.x + T.MathUtils.euclideanModulo(seed.x - t * .76 - cam.position.x + 23, 46) - 23
      const z = cam.position.z + T.MathUtils.euclideanModulo(seed.z + t * .42 - cam.position.z + 23, 46) - 23
      let y = terrainY(x, z)
      if (inBridge(z)) {
        const deck = i % 3 === 0 && Math.abs(x - centerX(z)) < roadWidth(z)
        y = Math.max(y, groundY(x, z) - (deck ? 0 : 4.8 + seed.y * 3.5))
      }
      this.mistOffsets.setXYZ(i, x, y + .25 + .44 * seed.y, z)
    })
    this.mistOffsets.needsUpdate = true
  }
}
