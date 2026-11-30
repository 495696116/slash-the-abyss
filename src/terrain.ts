import * as T from 'three'
import { centerX, groundY, randomStream, roadWidth, placements, grassClearance } from './route'
import { findAsset, texture, type AssetMap } from './library'

const smooth = (lo: number, hi: number, x: number) => {
  const f = Math.max(0, Math.min(1, (x - lo) / (hi - lo)))
  return f * f * (3 - 2 * f)
}
export function terrainY(x: number, z: number) {
  const side = Math.abs(x - centerX(z)),
    w = roadWidth(z)
  const detail =
    Math.sin(x * 0.61 + z * 0.29) * 0.48 +
    Math.sin(x * 0.23 - z * 0.18) * 0.91 +
    Math.sin(x * 1.13 + z * 0.72) * 0.14
  const ridge = groundY(x, z) + smooth(w - 0.28, w + 5.5, side) * (1.05 + detail)
  if (z > -16 && z < 18) {
    const gorge = smooth(-16, -10, z) * (1 - smooth(11, 18, z))
    return ridge - gorge * (19 + 6 * Math.sin(x * 0.15 + z * 0.13)) - smooth(15, 32, side) * 5
  }
  return ridge - smooth(w + 9, w + 24, side) * (10 + detail * 3)
}
const noise = `
float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float n2(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash2(i),hash2(i+vec2(1,0)),u.x),mix(hash2(i+vec2(0,1)),hash2(i+1.),u.x),u.y);}
float fb(vec2 p){return n2(p)*.55+n2(p*2.08+19.)*.28+n2(p*4.23)*.17;}
`
function solid(r: number, g: number, b: number) {
  const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  t.needsUpdate = true
  return t
}
export class Terrain {
  root = new T.Group()
  private vars: Record<string, T.IUniform> = {}
  private ground: T.MeshStandardMaterial
  readonly reflection = new T.WebGLRenderTarget(384, 216, { type: T.HalfFloatType })
  private mirror = new T.PerspectiveCamera()
  private reflectionFrame = 0
  private reflectionAim = new T.Vector3()
  constructor() {
    const v = this.vars
    for (const id of ['floor', 'trail', 'rock']) {
      v[id + 'D'] = { value: solid(110, 112, 116) }
      v[id + 'N'] = { value: solid(128, 128, 255) }
      v[id + 'R'] = { value: solid(170, 170, 170) }
    }
    v.erosion = { value: solid(128, 128, 128) }
    v.hasMaps = { value: 0 }
    v.mirrorMap = { value: this.reflection.texture }
    v.mirrorVP = { value: new T.Matrix4() }
    v.waterVisible = { value: 0 }
    v.bladeLight = { value: new T.Vector4() }
    v.bladeTint = { value: new T.Color() }
    const m = new T.MeshPhysicalMaterial({
      roughness: 0.79, metalness: 0.025, ior: 1.46, anisotropy: 0.56, anisotropyRotation: Math.PI / 2
    })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, v)
      s.vertexShader =
        'attribute vec3 groundMask, roadProfile; varying vec3 worldP, maskV, roadV; varying vec4 reflected; uniform mat4 mirrorVP;\n' +
        s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv=position.xz;').replace(
          '#include <project_vertex>',
          `#include <project_vertex>
        worldP=(modelMatrix*vec4(transformed,1.)).xyz;maskV=groundMask;roadV=roadProfile;reflected=mirrorVP*vec4(worldP,1.);`
        )
      s.fragmentShader =
        `varying vec3 worldP,maskV,roadV;varying vec4 reflected;
        uniform sampler2D floorD,floorN,floorR,trailD,trailN,trailR,rockD,rockN,rockR,erosion,mirrorMap;uniform float hasMaps,waterVisible;
        uniform vec4 bladeLight;uniform vec3 bladeTint;
        ` +
        noise +
        s.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
        vec2 guv=worldP.xz;float grain=fb(guv*.65),small=n2(guv*14.);
        float plaza=maskV.x,slope=maskV.y,edge=maskV.z;
        float road=roadV.y*(1.-smoothstep(.18,.43,slope));
        float remnant=smoothstep(.43,.68,fb(guv*.22+14.)+.09*sin(guv.y*.58))*(1.-edge)*smoothstep(17.,22.,guv.y);
        plaza=max(plaza,max(remnant*.82,road*(.40+.54*smoothstep(.30,.65,grain+.12*roadV.z))));
        vec2 stoneUV=vec2(guv.x*.30,guv.y*.30),trailUV=guv*.38,rockUV=vec2(guv.x*.75+guv.y*.68,worldP.y+.12*guv.y)*.30;
        vec3 slabs=texture2D(floorD,stoneUV).rgb,mud=texture2D(trailD,trailUV).rgb,rock=texture2D(rockD,rockUV).rgb;
        vec2 tile=guv*vec2(.88,1.42);tile.x+=mod(floor(tile.y),2.)*.5;vec2 mortar=min(fract(tile),1.-fract(tile));
        float joint=smoothstep(.003,.034,min(mortar.x,mortar.y));
        vec3 bare=mix(vec3(.068,.092,.118)*(.48+.61*grain+.4*small),mix(vec3(dot(mud,vec3(.22,.65,.13))),mud,.29)*vec3(.74,.88,1.03)+vec3(.012,.021,.034),hasMaps);
        vec3 paved=mix(vec3(.125,.169,.198)*(.42+.61*joint)*(.68+grain*.6),slabs*vec3(.32,.43,.49),hasMaps);
        vec3 stone=mix(vec3(.092,.12,.145)*(.61+grain),rock*.78,hasMaps);
        float crust=texture2D(erosion,guv*.10).r, powder=texture2D(erosion,guv*.67).r;
        float frostN=.46*crust+.31*grain+.20*powder+.03*small;
        float slabR=texture2D(floorR,stoneUV).r;
        float seam=mix(1.-joint,smoothstep(.54,.77,slabR),hasMaps);
        float downwind=fract(-tile.x);
        float lee=mix(smoothstep(.04,.15,downwind)*(1.-smoothstep(.15,.28,downwind)),
                      smoothstep(.025,.17,texture2D(floorR,stoneUV+vec2(.009,-.006)).r-slabR),hasMaps);
        float track=abs(abs(roadV.x+.17*sin(guv.y*.47)+.44*(grain-.5))-1.32);
        float rut=1.-smoothstep(.16,.81,track);
        float basin=.46*crust+.35*grain+.19*powder;
        float wet=road*smoothstep(.39,.72,basin+.22*rut+.28*roadV.z+.19*seam);
        float snow=smoothstep(.43,.76,frostN+edge*.17+lee*.14-road*.075)
                  *(1.-smoothstep(.17,.48,slope))*(1.-smoothstep(.13,.73,wet));
        vec3 pigment=mix(mix(bare,paved,plaza),stone*vec3(.63,.72,.84),smoothstep(.15,.55,slope));
        diffuseColor.rgb=mix(pigment,vec3(.25,.32,.41)*(.56+.32*grain+.22*texture2D(trailD,trailUV*2.36).r),snow*.64);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.49,.57,.60),wet);
        if(reflected.w>0.&&wet>.001&&waterVisible>.5){
          vec2 uv=reflected.xy/reflected.w*.5+.5+(texture2D(floorN,stoneUV).xy-.5)*.010;
          vec3 reflection=texture2D(mirrorMap,clamp(uv,.002,.998)).rgb;
          reflection/=1.+max(reflection.r,max(reflection.g,reflection.b))*.82;
          float grazing=1.-abs(normalize(cameraPosition-worldP).y);
          diffuseColor.rgb+=reflection*wet*(.055+.39*pow(grazing,3.));
        }`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
        vec3 nm=mix(texture2D(trailN,trailUV).xyz,texture2D(floorN,stoneUV).xyz,plaza)*2.-1.;
        nm=mix(nm,texture2D(rockN,rockUV).xyz*2.-1.,slope);
        normal=normalize(normal+mix(.34,.115,wet)*(nm.x*tbn[0]+nm.y*tbn[1]));`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
        float dryR=mix(texture2D(trailR,trailUV).r,slabR,plaza)*.40+.47;
        roughnessFactor=mix(mix(dryR,.86,snow),mix(.18,.26,powder),wet);`
          )
          .replace(
            '#include <lights_physical_fragment>',
            `#include <lights_physical_fragment>
        // The shallow water coat follows the stone grain. Every scene light shares this BRDF.
        material.alphaT=mix(pow2(material.roughness),material.alphaT,wet);
        material.specularColor=mix(material.specularColor,vec3(.025),wet);
        material.specularColorBlended=mix(material.specularColor,diffuseColor.rgb,metalnessFactor);`
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
        // The wet coat already reflects the outdoor scene. Keep the studio fill
        // used for the characters from printing its white panels on the flagstones.
        vec3 fill=reflectedLight.indirectSpecular;
        float fillPeak=max(fill.r,max(fill.g,fill.b));
        reflectedLight.indirectSpecular*=mix(1.,.42/(1.+4.*fillPeak),wet);`
          )
          .replace(
            '#include <opaque_fragment>',
            `vec3 bladeRay=bladeLight.xyz-worldP;float proximity=dot(bladeRay,bladeRay);
          vec3 halfway=mat3(viewMatrix)*normalize(normalize(cameraPosition-worldP)+normalize(bladeRay+vec3(.0001)));
          vec2 grainAngle=vec2(dot(halfway,material.anisotropyT),dot(halfway,material.anisotropyB))*vec2(3.8,12.);
          float steel=exp(-dot(grainAngle,grainAngle))*smoothstep(.4,.85,dot(halfway,normal));
          outgoingLight+=bladeTint*wet*bladeLight.w*(.065+steel*3.6)/(1.+proximity);
          float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
          float warm=smoothstep(.06,.46,outgoingLight.r-outgoingLight.b);
          float shoulder=mix(.83,1.38,wet*warm);outgoingLight*=shoulder*(1.-exp(-peak/shoulder))/max(.0001,peak);
          #include <opaque_fragment>`
          )
    }
    this.ground = m
    this.surface(-57, 58, 70, 136, false)
    this.surface(-16.4, 18.15, 16, 96, true)
  }
  get rockUniforms() {
    return { rockMap: this.vars.rockD, rockNormals: this.vars.rockN }
  }
  private surface(minZ: number, maxZ: number, nx: number, nz: number, bridge: boolean) {
    const verts: number[] = [],
      mask: number[] = [],
      profile: number[] = [],
      ix: number[] = []
    const lanterns = placements.filter(p => p.id === 'P01')
    for (let j = 0; j <= nz; j++) {
      const z = minZ + ((maxZ - minZ) * j) / nz
      for (let i = 0; i <= nx; i++) {
        const x = centerX(z) + (i / nx - 0.5) * (bridge ? roadWidth(z) * 2 : 66),
          y = bridge ? groundY(x, z) + 0.045 : terrainY(x, z)
        const slope = bridge
          ? 0
          : Math.min(
              1,
              (Math.hypot(
                terrainY(x + 0.14, z) - terrainY(x - 0.14, z),
                terrainY(x, z + 0.14) - terrainY(x, z - 0.14)
              ) /
                0.32) *
                0.6
            )
        const side = Math.abs(x - centerX(z)) / roadWidth(z)
        let lampDistanceSq = Infinity
        for (const lamp of lanterns)
          lampDistanceSq = Math.min(lampDistanceSq, (x - lamp.x) ** 2 + (z - lamp.z) ** 2)
        profile.push(x - centerX(z), 1 - smooth(.89, 1.09, side), Math.exp(-lampDistanceSq / 11))
        verts.push(x, y, z)
        mask.push(
          bridge ? 1 : smooth(-18, -26, z) * (1 - smooth(0.9, 1.19, side)),
          slope,
          smooth(0.37, 1.0, side)
        )
        if (i < nx && j < nz) {
          const a = j * (nx + 1) + i,
            b = a + nx + 1
          ix.push(a, b, a + 1, a + 1, b, b + 1)
        }
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
    geo.setAttribute('groundMask', new T.Float32BufferAttribute(mask, 3))
    geo.setAttribute('roadProfile', new T.Float32BufferAttribute(profile, 3))
    geo.setIndex(ix)
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, this.ground)
    mesh.receiveShadow = true
    this.root.add(mesh)
  }
  async load(map: AssetMap) {
    const jobs: Promise<void>[] = []
    for (const id of ['floor', 'trail', 'rock'])
      for (const [slot, re] of [
        ['D', 'diff|albedo|color'],
        ['N', 'nor|normal'],
        ['R', 'rough']
      ] as const) {
        const url = findAsset(map, new RegExp(id + '.*(' + re + ')', 'i'))
        if (url)
          jobs.push(
            texture(url, slot === 'D').then((t) => {
              this.vars[id + slot].value = t
            })
          )
      }
    const mask = findAsset(map, /noise.*erosion/)
    if (mask)
      jobs.push(
        texture(mask).then((t) => {
          this.vars.erosion.value = t
        })
      )
    await Promise.all(jobs)
    this.vars.hasMaps.value = Object.keys(map).some((k) => /^trail.*diff/i.test(k)) ? 1 : 0
  }
  bladeReflection(x: number, y: number, z: number, flame: boolean, energy: number) {
    this.vars.bladeLight.value.set(x, y, z, energy)
    this.vars.bladeTint.value.setHex(flame ? 0xff8834 : 0xa9ddff)
  }
  reflect(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, ground: number, snap: boolean) {
    if (++this.reflectionFrame % 8 !== 1 && !snap) return
    const y = ground,
      m = this.mirror,
      at = camera.getWorldDirection(this.reflectionAim).add(camera.position)
    m.copy(camera)
    // Only architecture, lamp flames and fighters contribute to this small planar reflection.
    m.layers.set(1)
    m.position.y = 2 * y - camera.position.y
    at.y = 2 * y - at.y
    m.up.set(0, -1, 0)
    m.lookAt(at)
    m.updateMatrixWorld(true)
    this.vars.mirrorVP.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse)
    this.root.visible = false
    const previous = renderer.getRenderTarget(),
      shadows = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(this.reflection)
    renderer.render(scene, m)
    renderer.setRenderTarget(previous)
    renderer.shadowMap.autoUpdate = shadows
    this.root.visible = true
    this.vars.waterVisible.value = 1
  }
}

// Deterministic two-dimensional gradient noise controls the spacing as well as the height.
const gradients = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.707, 0.707],
  [-0.707, 0.707],
  [0.707, -0.707],
  [-0.707, -0.707]
]
function meadowNoise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = x - i,
    v = z - j
  const fade = (n: number) => n * n * n * (n * (n * 6 - 15) + 10)
  const corner = (dx: number, dz: number) => {
    const hash = Math.imul(i + dx, 374761393) ^ Math.imul(j + dz, 668265263)
    const g = gradients[(Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 16) & 7]
    return g[0] * (u - dx) + g[1] * (v - dz)
  }
  return T.MathUtils.lerp(
    T.MathUtils.lerp(corner(0, 0), corner(1, 0), fade(u)),
    T.MathUtils.lerp(corner(0, 1), corner(1, 1), fade(u)),
    fade(v)
  )
}
export class FrostGrass {
  root = new T.Group()
  readonly count = 60000
  readonly placement = {
    checked: 0,
    violations: 0,
    minimumMargin: Infinity,
    minimumScale: Infinity,
    maximumScale: 0
  }
  private time = { value: 0 }
  constructor() {
    const geo = new T.BufferGeometry(),
      v: number[] = [],
      c: number[] = [],
      indices: number[] = []
    const leaf = (x: number, z: number, lean: number, h: number, w: number) => {
      const start = v.length / 3
      for (let k = 0; k < 4; k++) {
        const u = k / 3,
          spread = w * (k === 3 ? 0.035 : k === 2 ? 0.61 : 1),
          cx = x + lean * u * u
        v.push(cx - spread, h * u, z + u * u * 0.065, cx + spread, h * u, z + u * u * 0.065)
        c.push(u, 0, 0, u, 0, 0)
        if (k < 3) {
          const a = start + 2 * k
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
        }
      }
    }
    leaf(0, 0, 0.12, 0.72, 0.021)
    leaf(-0.04, 0.036, -0.24, 0.55, 0.036)
    leaf(0.03, -0.032, 0.23, 0.43, 0.028)
    const a = v.length / 3
    v.push(0.08, 0.55, 0.055, 0.088, 0.72, 0.07, 0.125, 0.91, 0.077, 0.153, 0.736, 0.073)
    c.push(0.67, 1, 0, 0.84, 1, 0, 1, 1, 0, 0.85, 1, 0)
    indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
    geo.setAttribute('position', new T.Float32BufferAttribute(v, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(c, 3))
    geo.setIndex(indices)
    const mat = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      uniforms: { clock: this.time },
      vertexShader: `
      varying vec3 ink;varying float depthV;uniform float clock;void main(){
      vec3 p=position;vec3 anchor=instanceMatrix[3].xyz;float scaleX=length(instanceMatrix[0].xyz),scaleZ=length(instanceMatrix[2].xyz);
      float w=.14*sin(anchor.x*.39+anchor.z*.23+clock*1.8)+.055*sin(anchor.z*.84-anchor.x*.25+clock*3.32);
      float variation=fract(sin(dot(anchor.xz,vec2(4.41,67.3)))*4235.);
      vec2 wind=vec2(w,w*.33)*p.y*p.y;
      p.x+=dot(wind,instanceMatrix[0].xz/max(.001,scaleX))/max(.001,scaleX);
      p.z+=dot(wind,instanceMatrix[2].xz/max(.001,scaleZ))/max(.001,scaleZ);
      vec4 mv=modelViewMatrix*instanceMatrix*vec4(p,1.);depthV=-mv.z;gl_Position=projectionMatrix*mv;
      float h=color.r, frost=smoothstep(.83,1.,h)*(.24+.71*variation);
      vec3 root=vec3(.00212,.00335,.007),mid=vec3(.008,.016,.028);
      ink=mix(root,mid,smoothstep(.03,.70,h))*(.74+.64*variation);
      ink+=vec3(.008,.014,.020)*h*(1.-color.g);
      ink=mix(ink,vec3(.29,.39,.50),frost*.82);
      vec2 lightDir=normalize(instanceColor.gb*2.-1.+vec2(.00001));
      float rim=instanceColor.r*pow(h,1.7)*(.23+.77*abs(dot(normalize(instanceMatrix[2].xz),lightDir)));
      ink+=vec3(.37,.123,.020)*rim;
      }`,
      fragmentShader: `varying vec3 ink;varying float depthV;void main(){float f=1.-exp(-depthV*depthV*.00027);gl_FragColor=vec4(mix(ink,vec3(.052,.074,.113),f*.70),1.);}`
    })
    const rd = randomStream(419621),
      o = new T.Object3D()
    const bands = [
      [-57, -40],
      [-40, -29],
      [-29, -21.8],
      [19.8, 27],
      [27, 34],
      [34, 41],
      [41, 48],
      [48, 57]
    ]
    const lights = placements.filter((p) => p.id === 'P01'),
      tint = new T.Color()
    for (const [lo, hi] of bands)
      for (const side of [-1, 1]) {
        const n = this.count / (bands.length * 2),
          mesh = new T.InstancedMesh(geo, mat, n)
        let i = 0
        while (i < n) {
          const z = lo + rd() * (hi - lo),
            offset = roadWidth(z) + 0.6 + Math.pow(rd(), 1.16) * 12.8
          const x = centerX(z) + side * offset,
            margin = grassClearance(x, z)
          if (margin < 0.6) continue
          const patch = T.MathUtils.clamp(
            0.5 + 1.18 * meadowNoise(x * 0.23, z * 0.22) + 0.5 * meadowNoise(x * 0.51 + 7, z * 0.49),
            0,
            1
          )
          const verge = smooth(0.2, 2.12 + meadowNoise(z * 0.19, side * 9.4), margin)
          if (rd() > (0.018 + 0.982 * smooth(0.17, 0.86, patch) ** 2.15) * (0.2 + 0.8 * verge)) continue
          const h = 0.45 + 0.9 * T.MathUtils.clamp(0.73 * patch + 0.27 * rd(), 0, 1) * (0.15 + 0.85 * verge)
          o.position.set(x, terrainY(x, z) - 0.022, z)
          o.rotation.y = rd() * Math.PI * 2
          o.scale.set(0.59 + rd() * 0.68, h, 0.59 + rd() * 0.68)
          o.updateMatrix()
          mesh.setMatrixAt(i, o.matrix)
          let lamp = 0,
            lx = 0,
            lz = 1
          for (const l of lights) {
            const dx = l.x - x,
              dz = l.z - z,
              d2 = dx * dx + dz * dz,
              b = Math.exp(-d2 / 11)
            if (b > lamp) {
              const dist = Math.max(0.001, Math.sqrt(d2))
              lamp = b
              lx = dx / dist
              lz = dz / dist
            }
          }
          mesh.setColorAt(i, tint.setRGB(lamp, lx * 0.5 + 0.5, lz * 0.5 + 0.5))
          this.placement.checked++
          if (margin < 0) this.placement.violations++
          this.placement.minimumMargin = Math.min(this.placement.minimumMargin, margin)
          this.placement.minimumScale = Math.min(this.placement.minimumScale, h)
          this.placement.maximumScale = Math.max(this.placement.maximumScale, h)
          i++
        }
        mesh.computeBoundingSphere()
        this.root.add(mesh)
      }
  }
  update(time: number) {
    this.time.value = time
  }
}

export function skyAndRanges(scene: T.Scene, rockUniforms: Record<string, T.IUniform>) {
  const sky = new T.Mesh(
    new T.SphereGeometry(215, 42, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { moonAxis: { value: new T.Vector3(.61,.30,-1) } },
      vertexShader: `varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:
        noise +
        `varying vec3 dir;uniform vec3 moonAxis;void main(){
      vec3 d=normalize(dir);float e=max(0.,d.y), horizon=exp(-e*4.2);
      vec3 col=mix(vec3(.009,.014,.043),vec3(.076,.119,.184),horizon);
      float breach=exp(-pow((d.x+.33)*2.9,2.))*(1.-smoothstep(-.06,.31,d.y))*max(0.,-d.z);
      col=mix(col,vec3(.36,.061,.055),breach*.89);
      vec3 moon=normalize(moonAxis);float m=distance(d,moon);
      col+=vec3(.47,.55,.57)*exp(-m*11.6)+vec3(1.1,1.06,.90)*(1.-smoothstep(.038,.040,m))*(.86+.14*fb(d.xz*95.));
      vec2 uv=d.xz/max(.12,d.y+.16);
      float cloud=fb(uv*vec2(2.7,6.8)+vec2(7.,19.));
      col=mix(col,vec3(.059,.094,.163)+horizon*.08,smoothstep(.42,.84,cloud)*.56);
      float star=step(.9993,hash2(floor(d.xy*910.)))*smoothstep(.15,.47,e);
      gl_FragColor=vec4(col+star*.48,1.);}`
    })
  )
  sky.renderOrder = -10
  scene.add(sky)
  const rd = randomStream(8713)
  for (let layer = 0; layer < 3; layer++) {
    const pos: number[] = [],
      colors: number[] = [],
      idx: number[] = [],
      r = 118 + layer * 26,
      segments = 576,
      rows = 23,
      phase = rd() * 8
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2,
          u = j / rows
        const ca = Math.cos(a),
          sa = Math.sin(a)
        const shoulder = T.MathUtils.clamp(
          0.52 +
            0.76 * meadowNoise(ca * 4.3 + phase, sa * 4.3) +
            0.36 * meadowNoise(ca * 11.8 + 3, sa * 11.8),
          0,
          1
        )
        const peak =
          10 +
          layer * 5 +
          (30 + layer * 6) * Math.pow(shoulder, 1.35) +
          6.4 * meadowNoise(ca * 25 + phase, sa * 25) +
          3.7 * meadowNoise(ca * 61, sa * 61 + phase)
        const y =
            -13 +
            u * (peak + 13) +
            4.9 * Math.sin(Math.PI * u) * meadowNoise(ca * 21 + u * 4, sa * 21 - u * 6),
          dist =
            r -
            30 * (1 - u ** 1.35) +
            9 * meadowNoise(Math.cos(a) * 14 + u * 2, Math.sin(a) * 14 + u * 3) +
            2.3 * Math.sin(a * 11 + u * 7)
        pos.push(Math.sin(a) * dist, y, Math.cos(a) * dist - 9)
        const ridge = 0.52 + 0.34 * Math.sin(a * 24 + phase + u * 3) + 0.1 * Math.cos(a * 145 + u)
        const snowy = smooth(0.51, 0.95, u + ridge * 0.28 - 0.16)
        const col = new T.Color()
          .setRGB(0.05 + layer * 0.039, 0.088 + layer * 0.047, 0.132 + layer * 0.052)
          .multiplyScalar(0.63 + ridge * 0.55)
          .lerp(new T.Color(0.46, 0.55, 0.6), snowy * (0.31 + 0.45 * ridge))
        colors.push(col.r, col.g, col.b)
        if (j < rows && i < segments) {
          const a = j * (segments + 1) + i,
            b = a + segments + 1
          idx.push(a, b, a + 1, a + 1, b, b + 1)
        }
      }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    scene.add(
      new T.Mesh(
        geo,
        new T.ShaderMaterial({
          vertexColors: true,
          side: T.DoubleSide,
          uniforms: { layer: { value: layer }, ...rockUniforms },
          vertexShader:
            'varying vec3 mountain,base,ridgeN;void main(){mountain=position;base=color;ridgeN=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
          fragmentShader:
            noise +
            `varying vec3 mountain,base,ridgeN;uniform float layer;uniform sampler2D rockMap,rockNormals;void main(){
        vec3 n=normalize(ridgeN),w=pow(abs(n),vec3(3.));w/=max(.001,w.x+w.y+w.z);
        vec3 p=mountain*.19;vec3 stone=texture2D(rockMap,p.zy).rgb*w.x+texture2D(rockMap,p.xz).rgb*w.y+texture2D(rockMap,p.xy).rgb*w.z;
        vec3 bump=texture2D(rockNormals,p.zy).rgb*w.x+texture2D(rockNormals,p.xz).rgb*w.y+texture2D(rockNormals,p.xy).rgb*w.z;
        float ledge=smoothstep(.26,.70,abs(n.y)+fb(mountain.xz*.13)*.38-.22);
        float snow=ledge*smoothstep(0.,26.,mountain.y+fb(p.xz)*11.);
        float light=.37+.46*max(0.,dot(n,normalize(vec3(.52,.79,-.32))))+.16*(bump.g-.34);
        stone=mix(vec3(dot(stone,vec3(.2126,.7152,.0722))),stone,.45);float talus=fb(mountain.xz*.19+mountain.y*.24);snow*=smoothstep(.24,.76,talus+.21*bump.r);
        vec3 c=mix(stone*vec3(.58,.67,.82),vec3(.26,.34,.43)*(.37+.63*talus),snow)*light;
        float haze=clamp(.20+layer*.17+exp(-max(0.,mountain.y)*.12)*.31,0.,.82);
        c=mix(c,vec3(.058,.083,.137)+base*.07,haze);
        float red=exp(-pow((normalize(mountain).x+.33)*3.5,2.))*max(0.,-normalize(mountain).z);c+=vec3(.044,.005,.005)*red;
        gl_FragColor=vec4(c,1.);}`
        })
      )
    )
  }
  return sky
}
