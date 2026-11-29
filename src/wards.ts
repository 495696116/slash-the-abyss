import * as T from 'three'
import { centerX, groundY, randomStream, roadWidth } from './route'
import { texture } from './library'

const vertex =
  'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}'
const relic = new T.Shape()
relic.moveTo(-0.075, 0)
relic.lineTo(0.065, 0.07)
relic.lineTo(0.077, 0.79)
relic.lineTo(0.19, 0.84)
relic.lineTo(0.17, 0.91)
relic.lineTo(0.032, 0.88)
relic.lineTo(0.028, 1.16)
relic.lineTo(0.052, 1.21)
relic.lineTo(-0.05, 1.2)
relic.lineTo(-0.034, 1.15)
relic.lineTo(-0.032, 0.88)
relic.lineTo(-0.17, 0.91)
relic.lineTo(-0.19, 0.84)
relic.lineTo(-0.074, 0.79)
relic.closePath()
const steel = new T.ExtrudeGeometry(relic, {
  depth: 0.024,
  bevelEnabled: true,
  bevelThickness: 0.009,
  bevelSize: 0.009,
  bevelSegments: 1
})
const sigils = new Map<string, T.CanvasTexture>()
function stamp(word: string) {
  let map = sigils.get(word)
  if (map) return map
  const c = document.createElement('canvas')
  c.width = c.height = 192
  const pen = c.getContext('2d')!
  pen.fillStyle = '#eed09a'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.font = '142px "Kaiti SC", STKaiti, KaiTi, serif'
  pen.fillText(word, 96, 104)
  map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  sigils.set(word, map)
  return map
}

export class SwordWard {
  readonly root = new T.Group()
  private clock = { value: 0 }
  private fade = { value: 1 }
  private released = { value: 0 }
  private erosion = { value: null as T.Texture | null }
  private seals: T.Sprite[] = []
  private blades = new T.MeshStandardMaterial({
    color: 0x97764b,
    emissive: 0x5a3616,
    emissiveIntensity: 0.63,
    metalness: 0.62,
    roughness: 0.42,
    transparent: true,
    depthWrite: false
  })
  private dust: T.Points
  constructor(z: number, narrow = false) {
    const width = roadWidth(z) * (narrow ? 1.72 : 1.9)
    const rnd = randomStream(Math.round((60 + z) * 49))
    this.root.position.set(centerX(z), groundY(centerX(z), z) + 0.055, z)
    const base = new T.InstancedMesh(steel, this.blades, 6)
    const pose = new T.Object3D()
    const origins: number[] = [],
      motes: number[] = []
    for (let i = 0; i < base.count; i++) {
      const x = ((i - 2.5) * width) / 6.5
      pose.position.set(x, 0, (rnd() - 0.5) * 0.52)
      pose.rotation.set((rnd() - 0.5) * 0.31, (rnd() - 0.5) * 0.91, (i % 2 ? 1 : -1) * (0.13 + rnd() * 0.27))
      pose.scale.setScalar((narrow ? 0.7 : 0.97) + rnd() * 0.39)
      pose.updateMatrix()
      base.setMatrixAt(i, pose.matrix)
      for (let j = 0; j < 34; j++) {
        origins.push(x + (rnd() - 0.5) * 0.26, rnd() * pose.scale.y, pose.position.z)
        motes.push(rnd(), rnd(), rnd())
      }
    }
    this.root.add(base)
    const uniforms = { clock: this.clock, fade: this.fade, erosion: this.erosion }
    for (const [height, depth, floor] of [
      [2.95, -0.18, 0],
      [1.85, 0.22, 0],
      [1.9, 0, 1]
    ]) {
      const m = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: vertex,
        uniforms: { ...uniforms, salt: { value: height * 2.71 }, floorLayer: { value: floor } },
        fragmentShader: `varying vec2 st;uniform sampler2D erosion;uniform float clock,fade,salt,floorLayer;
        void main(){vec2 uv=st*vec2(2.85,1.32)+salt;
          float warp=texture2D(erosion,uv*.62+vec2(clock*.026,-clock*.039)).r;
          float a=texture2D(erosion,uv+vec2(warp*.69+clock*.047,-clock*.097)).r;
          float b=texture2D(erosion,uv*2.14+vec2(a*.72,-clock*.13)).r;
          float d=.62*a+.38*b;vec2 edge=smoothstep(vec2(0.),vec2(.145,.13),st)*smoothstep(vec2(0.),vec2(.145,.25),1.-st);
          float plume=mix(pow(1.-st.y,1.27),exp(-pow((st.y-.49)*2.65,2.)),floorLayer);
          vec3 ink=mix(vec3(.025,.012,.013),vec3(.14,.058,.032),smoothstep(.25,.65,d));
          ink=mix(ink,vec3(.52,.33,.143),smoothstep(.52,.86,d)*(.57+floorLayer*.29));
          gl_FragColor=vec4(ink,fade*edge.x*edge.y*plume*smoothstep(.16,.69,d)*.89);}`
      })
      const fog = new T.Mesh(new T.PlaneGeometry(width * 1.21, height), m)
      fog.position.set(0, floor ? 0.065 : height * 0.5, depth)
      if (floor) fog.rotation.x = -Math.PI / 2
      this.root.add(fog)
    }
    for (const [i, char] of [...'止封镇'].entries()) {
      const symbol = new T.Sprite(
        new T.SpriteMaterial({ map: stamp(char), transparent: true, depthWrite: false, color: 0xb79662 })
      )
      symbol.position.set((i - 1) * width * 0.285, 1, 0.3)
      symbol.scale.setScalar(narrow ? 0.56 : 0.82)
      this.root.add(symbol)
      this.seals.push(symbol)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(origins, 3))
    g.setAttribute('seed', new T.Float32BufferAttribute(motes, 3))
    this.dust = new T.Points(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { released: this.released },
        vertexShader: `attribute vec3 seed;uniform float released;varying float a;void main(){float q=max(0.,released-seed.z*.17);
        vec3 p=position+vec3((seed.x-.5)*q*(1.+q)*3.,q*(1.8+seed.y*4.3),(seed.z-.5)*q*3.);
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((19.+seed.x*16.)/max(1.,-mv.z),1.,4.);
        a=smoothstep(0.,.06,q)*(1.-smoothstep(.56,1.,q));}`,
        fragmentShader:
          'varying float a;void main(){gl_FragColor=vec4(1.45,.73,.24,a*(1.-smoothstep(.06,.49,length(gl_PointCoord-.5))));}'
      })
    )
    this.dust.frustumCulled = false
    this.root.add(this.dust)
  }
  async load(url: string) {
    this.erosion.value = await texture(url)
  }
  update(t: number, strength: number, release = 0) {
    this.root.visible = strength > 0.005 || (release > 0 && release < 1)
    if (!this.root.visible) return
    this.clock.value = t
    this.fade.value = strength
    this.blades.opacity = strength * 0.81
    this.released.value = release
    this.dust.visible = release > 0 && release < 1
    this.seals.forEach((s, i) => {
      s.position.y = 0.96 + 0.22 * Math.sin(t * 0.64 + i * 2.3)
      s.material.opacity = strength * (0.46 + 0.28 * Math.sin(t * 1.15 + i * 4.2))
    })
  }
}
