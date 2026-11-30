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
const bankGrid = { minZ: -57, maxZ: 58, width: 66, nx: 70, nz: 136 }

// Barycentric height on the same two triangles that the camera sees. Near a
// convex shoulder the continuous height field can sit above the rendered snow.
function bankHeight(x: number, z: number) {
  const { minZ, maxZ, width, nx, nz } = bankGrid
  const v = (z - minZ) * nz / (maxZ - minZ), j = Math.floor(v), t = v - j
  const z0 = minZ + j * (maxZ - minZ) / nz, z1 = z0 + (maxZ - minZ) / nz
  const left0 = centerX(z0) - width / 2, left1 = centerX(z1) - width / 2
  const u = (x - T.MathUtils.lerp(left0, left1, t)) * nx / width, i = Math.floor(u), s = u - i
  const x0 = left0 + i * width / nx, x1 = left1 + i * width / nx
  const b = terrainY(x0 + width / nx, z0), c = terrainY(x1, z1)
  return s + t <= 1
    ? (1 - s - t) * terrainY(x0, z0) + s * b + t * c
    : (s + t - 1) * terrainY(x1 + width / nx, z1) + (1 - t) * b + (1 - s) * c
}
function solid(r: number, g: number, b: number) {
  const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  t.needsUpdate = true
  return t
}
export class Terrain {
  root = new T.Group()
  private vars: Record<string, T.IUniform> = {}
  private ground: T.MeshStandardMaterial
  readonly reflection = new T.WebGLRenderTarget(256, 144, { type: T.HalfFloatType })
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
    this.surface(bankGrid.minZ, bankGrid.maxZ, bankGrid.nx, bankGrid.nz, false)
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
        const x = centerX(z) + (i / nx - 0.5) * (bridge ? roadWidth(z) * 2 : bankGrid.width),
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
    if (++this.reflectionFrame % 18 !== 1 && !snap) return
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
// The path edge can move laterally by 1.19 m per metre along the steepest bend.
// Its clearance (and the protected prop distances) thus changes by less than 1.7 m/m.
function footprintMargin(x: number, z: number, radius: number) {
  if (z - radius < 19.75 && z + radius > -21.7) return -1
  let clearance = grassClearance(x, z)
  if (Math.abs(z + 32) <= radius) clearance = Math.min(clearance, grassClearance(x, -32.00001))
  return clearance - 1.7 * radius
}

const reedHeight = .44
function sedgeBlade() {
  const position: number[] = [], uv: number[] = [], indices: number[] = []
  // The flag twists as the arch turns downwind. Keep the crest round in a close shot.
  for (let row = 0; row <= 11; row++) {
    const t = row / 11, width = (.35 + .65 * smooth(0, .26, t)) * (1 - .989 * t ** 1.42)
    const twist = .24 + t * 1.02
    for (const rib of [-1, 1]) {
      position.push(.29*t + .71*t*t + rib*width*.012*Math.sin(twist),
        reedHeight * (t*(3.18 - 2.54*t) + rib*width*.018*Math.sin(twist)),
        rib*width*Math.cos(twist) + .23*Math.sin(Math.PI*t))
      uv.push((rib + 1) * .5, t)
    }
    if (row > 0) {
      const a = 2 * (row - 1)
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  return g
}

function sedgeMaterial(clock: T.IUniform<number>) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    uniforms: { clock },
    vertexShader: `
      uniform float clock;
      varying vec2 leaf;
      varying float variation, lampSide, depthV, summitFrost;
      void main(){
        leaf=uv;
        vec3 anchor=instanceMatrix[3].xyz;
        summitFrost=smoothstep(-16.,-36.,anchor.z);
        vec3 bent=(instanceMatrix*vec4(position,1.)).xyz;
        float phase=dot(anchor.xz,vec2(.39,.26));
        float gust=.061*sin(phase-clock*1.48)+.024*sin(phase*2.17-clock*2.05);
        float s=uv.y*uv.y;
        bent+=s*vec3(gust,-.26*gust,.36*gust+.014*sin(anchor.z*2.4-clock*2.6));
        variation=instanceColor.g;
        lampSide=instanceColor.r*(.24+.76*instanceColor.b);
        vec4 eye=modelViewMatrix*vec4(bent,1.);
        depthV=-eye.z;
        if(depthV>42.){gl_Position=vec4(2.,2.,2.,1.);return;}
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 leaf;
      varying float variation, lampSide, depthV, summitFrost;
      void main(){
        vec3 root=vec3(.0034,.0052,.0086), sedge=vec3(.0102,.0158,.0225)*(1.+.75*summitFrost);
        vec3 straw=mix(sedge,vec3(.0175,.0140,.0110)*(1.+.55*summitFrost),smoothstep(.44,.98,variation));
        float fold=1.-abs(leaf.x*2.-1.);
        vec3 ink=mix(root,straw,smoothstep(.08,.70,leaf.y))*(.48+.24*fold+.16*variation);
        float frost=smoothstep(.76,.98,leaf.y)*smoothstep(.26,.92,leaf.x)*(.36+.58*variation);
        ink+=vec3(.0035,.0058,.0075)*fold*smoothstep(.16,.66,leaf.y);
        ink+=vec3(.026,.033,.041)*(1.+.85*summitFrost)*frost+vec3(.008,.005,.0022)*lampSide*leaf.x*leaf.y;
        float mist=(1.-exp(-depthV*depthV*.00020))*(.18+.10*summitFrost);
        float pixels=1./max(.001,fwidth(leaf.x));
        float edge=(.5-abs(leaf.x-.5))*pixels;
        float coverage=clamp(min(1.,pixels*1.22)*smoothstep(-.28,.28,edge),0.,1.);
        gl_FragColor=vec4(mix(ink,vec3(.017,.026,.038)*(1.+.45*summitFrost),mist),coverage);
      }`
  })
}

// Fracture an irregular ellipsoid along oblique planes. Shared positions get
// the same cut, while each triangle keeps its own rock normal beneath the snow.
function schistGeometry(rd: () => number) {
  const g = new T.IcosahedronGeometry(1, 2)
  const points = g.getAttribute('position'), drape: number[] = []
  const seed = rd() * 24, tilt = rd() * .34 - .17, chippedEnd = .69 + .21 * rd()
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i)
    const bed = meadowNoise(x * 1.7 + seed + y * .62, z * 2.1 - y * .34)
    const chip = meadowNoise(x * 4.7 + y * 1.6, z * 4.5 + seed)
    const size = .86 + .19 * bed + .09 * chip
    const end = Math.min(x * size, chippedEnd - .20 * z + .07 * y)
    const flank = Math.max(z * size, -.78 + .21 * x + .05 * y)
    const crown = .79 + tilt * x + .16 * z + bed * .12
    points.setXYZ(i, end + .105 * y, Math.min(y * (1.06 + .23 * bed), crown) + chip * .054, flank - .072 * y)
    drape.push(x, y + .17, z)
  }
  g.setAttribute('drapeNormal', new T.Float32BufferAttribute(drape, 3))
  g.computeVertexNormals()
  return g
}

function schistMaterial() {
  const material = new T.ShaderMaterial({
    uniforms: { rockMap: { value: null }, rockNormals: { value: null } },
    vertexShader: `
      attribute vec3 drapeNormal;
      varying vec3 worldP, facet, driftN;
      varying float heightV, seed, depthV;
      void main(){
        mat3 basis=mat3(instanceMatrix);
        vec3 metric=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
        facet=normalize(basis*(normal/metric));
        driftN=normalize(basis*(drapeNormal/metric));
        worldP=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        heightV=position.y;seed=dot(instanceMatrix[3].xz,vec2(.43,.72));
        vec4 eye=viewMatrix*vec4(worldP,1.);depthV=-eye.z;gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: noise + `
      varying vec3 worldP, facet, driftN;
      varying float heightV, seed, depthV;
      uniform sampler2D rockMap,rockNormals;
      void main(){
        vec3 n=normalize(facet), drift=normalize(driftN), w=pow(abs(drift),vec3(2.));
        w/=max(.001,w.x+w.y+w.z);
        vec3 p=worldP*1.18+seed;
        vec3 ore=texture2D(rockMap,p.zy).rgb*w.x+texture2D(rockMap,p.xz).rgb*w.y+texture2D(rockMap,p.xy).rgb*w.z;
        vec3 relief=texture2D(rockNormals,p.zy).rgb*w.x+texture2D(rockNormals,p.xz).rgb*w.y+texture2D(rockNormals,p.xy).rgb*w.z;
        float grain=clamp((sqrt(dot(ore,vec3(.25,.62,.13)))-.20)*2.6,0.,1.);
        float grit=relief.g-relief.r, fracture=fb(p.xz*3.+p.y*.78);
        float powderField=fb(worldP.xz*3.4+seed);
        float exposure=.29*n.y+.71*drift.y+.82*(grain-.46)+.67*(fracture-.5)+grit*.64;
        float snow=smoothstep(.51,.82,exposure)*smoothstep(.07,.64,heightV+.29*powderField);
        vec3 l=normalize(vec3(.48,.65,-.62));
        float moon=max(dot(n,l)+.60*grit,0.), skylight=max(dot(drift,l)*.8+.2+grit*.42,0.);
        vec3 slate=mix(vec3(.011,.019,.027),vec3(.074,.096,.102),grain)*(.58+moon*.56);
        float ice=clamp(.47+.73*(powderField-.5)+grit*.47+.29*(grain-.5),0.,1.);
        vec3 powder=mix(vec3(.046,.063,.078),vec3(.094,.115,.132),ice)*(.65+.30*skylight);
        float bedding=1.-smoothstep(.035,.16,abs(fract(worldP.y*7.3+worldP.z*.9+fracture*.72)-.5));
        vec3 c=mix(slate*(1.-.21*bedding),powder,snow);
        c*=mix(.50,.94,smoothstep(-.13,.57,heightV));
        gl_FragColor=vec4(mix(c,vec3(.032,.049,.072),(1.-exp(-depthV*depthV*.00016))*.46),1.);
      }`
  })
  // Bind the terrain's already-loaded survey textures when this batch enters a scene.
  material.onBeforeRender = (_renderer, scene) => {
    const rock = sceneRocks.get(scene)
    if (rock?.rockMap) material.uniforms.rockMap = rock.rockMap
    if (rock?.rockNormals) material.uniforms.rockNormals = rock.rockNormals
  }
  return material
}

type ShoulderStone = { x: number; z: number; length: number; width: number; height: number; yaw: number }
type ReedClump = { x: number; z: number; yaw: number; vigor: number; count: number; margin: number }
const vergeBands = [[-56.5, -40], [-40, -21.75], [19.8, 33], [33, 45], [45, 56.5]]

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
    const rd = randomStream(419621), pose = new T.Object3D()
    const stones: ShoulderStone[][] = [[], [], [], []]
    const stoneBands: ShoulderStone[][] = vergeBands.flatMap(() => [[], []])
    const check = (margin: number) => {
      if (margin < .6) this.placement.violations++
      this.placement.minimumMargin = Math.min(this.placement.minimumMargin, margin)
    }
    for (const [band, [lo, hi]] of vergeBands.entries()) for (const side of [-1, 1]) {
      const local = stoneBands[2 * band + Number(side > 0)]
      for (let spine = lo + rd() * 2; spine < hi; spine += 2.6 + rd() * 4.2) {
        const drift = 1.45 + 3.0 * rd(), strike = -.47 + .97 * rd()
        const fragments = 4 + Math.floor(rd() * 6)
        for (let i = 0; i < fragments; i++) {
          const z = spine + (i ? (rd() - .5) * 4.5 : 0)
          const offset = drift + (i ? (rd() - .5) * 2.9 : 0)
          if (z < lo || z > hi || offset < .85 || offset > 6.5) continue
          const x = centerX(z) + side * (roadWidth(z) + offset)
          const length = i === 0 ? .83 + .73 * rd() : .16 + .83 * rd() ** 1.7
          const width = length * (.44 + .34 * rd()), height = length * (.34 + .37 * rd())
          const margin = footprintMargin(x, z, 1.14 * length)
          if (margin < .6) continue
          const stone = { x, z, length, width, height, yaw: strike + .6 * (rd() - .5) }
          stones[Math.floor(rd() * stones.length)].push(stone)
          local.push(stone)
          check(margin)
        }
      }
    }
    const stoneMaterial = schistMaterial()
    for (const pieces of stones) {
      const mesh = new T.InstancedMesh(schistGeometry(rd), stoneMaterial, pieces.length)
      mesh.name = '路肩覆雪青岩'
      pieces.forEach((s, i) => {
        const dx = .73 * s.length * Math.cos(s.yaw), dz = -.73 * s.length * Math.sin(s.yaw)
        const bed = Math.min(bankHeight(s.x, s.z), bankHeight(s.x + dx, s.z + dz), bankHeight(s.x - dx, s.z - dz))
        pose.position.set(s.x, bed - s.height * .12, s.z)
        pose.rotation.y = s.yaw
        pose.scale.set(s.length, s.height, s.width)
        pose.updateMatrix()
        mesh.setMatrixAt(i, pose.matrix)
      })
      mesh.computeBoundingSphere()
      this.root.add(mesh)
    }

    const clumps: ReedClump[][] = vergeBands.flatMap(() => [[], []])
    // Paired fans have 12 leaves between them, keeping the public blade count exact.
    let previous = 6
    for (let i = 0; i < this.count / 6;) {
      const band = Math.floor(rd() * vergeBands.length), [lo, hi] = vergeBands[band]
      const side = rd() < .5 ? -1 : 1, bucket = band * 2 + Number(side > 0)
      const z = lo + rd() * (hi - lo), x = centerX(z) + side * (roadWidth(z) + .85 + rd() * 14)
      const patch = meadowNoise(x * .24, z * .16) + .44 * meadowNoise(x * .65 + 8, z * .43)
      if (rd() > .06 + .84 * smooth(-.23, .50, patch)) continue
      const margin = footprintMargin(x, z, .95)
      if (margin < .6 || stoneBands[bucket].some(s => (x - s.x) ** 2 + (z - s.z) ** 2 < (s.length + .11) ** 2)) continue
      const count = i % 2 ? 12 - previous : 5 + Math.floor(rd() * 3)
      previous = count
      const yaw = -.34 + .64 * meadowNoise(x * .17, z * .13) + (rd() - .5) * 1.16
      const vigor = .25 * smooth(-.3, .6, patch) + .75 * rd()
      clumps[bucket].push({ x, z, count, margin, yaw, vigor })
      i++
    }
    const blade = sedgeBlade(), material = sedgeMaterial(this.time), tint = new T.Color()
    const lamps = placements.filter(p => p.id === 'P01')
    for (const tufts of clumps) {
      const mesh = new T.InstancedMesh(blade, material, tufts.reduce((sum, tuft) => sum + tuft.count, 0))
      mesh.name = '卧雪寒苇'
      let index = 0
      for (const tuft of tufts) {
        check(tuft.margin)
        const { x, z, vigor } = tuft
        const distanceSq = (l: typeof lamps[number]) => (x - l.x) ** 2 + (z - l.z) ** 2
        const nearest = lamps.reduce((a, b) => distanceSq(a) < distanceSq(b) ? a : b)
        const dx = nearest.x - x, dz = nearest.z - z, distance = Math.hypot(dx, dz)
        const lamp = Math.exp(-distance * distance / 12)
        for (let j = 0; j < tuft.count; j++) {
          const fan = (j + rd() * .48) / (tuft.count - .52) - .5
          const yaw = tuft.yaw + fan * 2.9
          const size = .44 * vigor + .56 * rd()
          const lean = .42 + .33 * (.27 * vigor + .73 * rd())
          const height = .22 + .36 * size * (1 - .66 * Math.abs(fan))
          pose.rotation.y = yaw
          const root = .025 + .050 * rd()
          const rx = x + root * Math.cos(yaw), rz = z - root * Math.sin(yaw), scale = height / reedHeight
          pose.position.set(rx, bankHeight(rx, rz) - .032, rz)
          pose.scale.set(lean, scale, .007 + .008 * rd())
          pose.updateMatrix()
          mesh.setMatrixAt(index, pose.matrix)
          const incidence = Math.abs(Math.sin(yaw) * dx + Math.cos(yaw) * dz) / Math.max(.01, distance)
          mesh.setColorAt(index++, tint.setRGB(lamp, rd(), incidence))
          this.placement.checked++
          this.placement.minimumScale = Math.min(this.placement.minimumScale, scale)
          this.placement.maximumScale = Math.max(this.placement.maximumScale, scale)
        }
      }
      mesh.computeBoundingSphere()
      mesh.boundingSphere!.radius += .10
      this.root.add(mesh)
    }
  }
  update(time: number) {
    this.time.value = time
  }
}

const sceneClocks = new WeakMap<T.Scene, T.IUniform<number>>()
const sceneRocks = new WeakMap<T.Scene, Record<string, T.IUniform>>()
export function environmentClock(scene: T.Scene) {
  let clock = sceneClocks.get(scene)
  if (!clock) {
    clock = { value: 0 }
    sceneClocks.set(scene, clock)
  }
  return clock
}

export function skyAndRanges(scene: T.Scene, rockUniforms: Record<string, T.IUniform>) {
  sceneRocks.set(scene, rockUniforms)
  const moonAxis = { value: new T.Vector3(.61, .30, -1) }
  const sky = new T.Mesh(
    new T.SphereGeometry(215, 42, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { moonAxis, clock: environmentClock(scene) },
      vertexShader: `varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: noise + `
        varying vec3 dir;
        uniform vec3 moonAxis;
        uniform float clock;

        float basin(vec2 p,vec2 center,vec2 axes){
          return 1.-smoothstep(.58,1.1,length((p-center)/axes));
        }
        void main(){
          vec3 d=normalize(dir), moon=normalize(moonAxis);
          float horizon=exp(-4.4*max(d.y,0.)), angle=length(d-moon);
          vec3 skyColor=mix(vec3(.010,.018,.041),vec3(.078,.112,.151),horizon);
          vec3 east=normalize(cross(moon,vec3(0.,1.,0.))), up=cross(east,moon);
          vec2 face=vec2(dot(d,east),dot(d,up))/.022;
          float radius=angle/.022;
          float ice=exp(-angle*angle/.017)+.18*exp(-pow((angle-.103)/.039,2.));
          float silver=exp(-angle*angle/.00165);
          skyColor+=vec3(.046,.081,.119)*ice+vec3(.17,.15,.122)*silver;

          float disc=1.-smoothstep(.76,1.12,radius);
          if(disc>0.){
            vec2 p=face+(vec2(n2(face*3.+11.),n2(face*3.-5.))-.5)*.21;
            float maria=basin(p,vec2(-.30,.23),vec2(.53,.42))
              +.65*basin(p,vec2(.32,.15),vec2(.33,.29))
              +.49*basin(p,vec2(-.40,-.27),vec2(.24,.37));
            float relief=.88-.30*min(1.,maria)+.14*(fb(face*9.)-.5);
            float limb=.66+.34*sqrt(max(0.,1.-dot(face,face)));
            skyColor+=vec3(.59,.56,.47)*disc*relief*limb;
          }
          vec2 uv=d.xz/max(.14,d.y+.23);
          vec2 drift=vec2(clock*.012,-clock*.0028);
          vec2 high=uv*vec2(3.5,9.4)+drift+vec2(7.,-14.);
          high.y+=1.32*n2(high*.52)+.34*sin(high.x*1.7);
          float threads=fb(high)+.15*(n2(high*vec2(1.44,3.8))-.5);
          float cirrus=smoothstep(.32,.70,threads);
          vec2 low=uv*vec2(1.85,4.8)-drift*.57+vec2(4.1,18.7);
          low.y+=.84*n2(low*.68);
          float bank=smoothstep(.45,.79,fb(low));
          vec2 silk=vec2((d.x-.24*d.z)*15.1,(d.y+.15*d.x)*57.)+vec2(clock*.019,clock*.007);
          silk.y+=4.9*n2(vec2(silk.x*.44,d.z*1.7))+.83*sin(silk.x*1.22);
          float fibers=fb(silk)+.12*(n2(silk*vec2(2.2,3.8))-.5);
          float veil=smoothstep(.36,.70,fibers)*(.65+.35*cirrus);
          float trans=exp(-.48*cirrus-1.26*bank-1.08*veil);
          float nearMoon=exp(-angle*angle/.020);
          vec3 vapor=mix(vec3(.018,.030,.056),vec3(.061,.087,.126),horizon);
          vapor+=vec3(.059,.074,.092)*nearMoon;
          vapor+=vec3(.049,.062,.075)*nearMoon*(1.-veil)*cirrus;
          float star=step(.9995,hash2(floor(d.xy*920.)))*smoothstep(.16,.48,d.y)*.29;
          gl_FragColor=vec4(mix(vapor,skyColor+star,trans),1.);
        }`
    })
  )
  sky.name = '层云晕月'
  sky.renderOrder = -10
  scene.add(sky)
  const rd = randomStream(8713)
  for (let layer = 0; layer < 3; layer++) {
    const pos: number[] = [], ridgeData: number[] = [], idx: number[] = []
    const r = 112 + layer * 29, segments = 1024, rows = 25, phase = rd() * 19
    for (let i = 0; i <= segments; i++) {
      const a = (i % segments) / segments * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a)
      const fold = meadowNoise(ca * 5.4 + phase, sa * 5.4)
      const saddle = 1 - Math.abs(meadowNoise(ca * 7.8, sa * 7.8 + phase)) * 1.85
      const crest = T.MathUtils.clamp(.37 + fold * .91 + saddle * .40, .06, 1.22)
      const peak = 6 + layer * 7 + (23 + layer * 4.5) * crest ** 1.8
        + 5.8 * meadowNoise(ca * 24 + phase, sa * 24) + 3.25 * meadowNoise(ca * 67, sa * 67 + phase)
        + 1.48 * meadowNoise(ca * 124 - phase, sa * 124)
      for (let j = 0; j <= rows; j++) {
        const u = j / rows, buttress = meadowNoise(ca * 18 + u * 2.9 + phase, sa * 18 - u * 2.2)
        const dist = r - 31 * (1 - u ** 1.45) + 9 * fold + 10 * buttress + 3.1 * saddle
        const y = -15 + u * (peak + 15) + 3.8 * Math.sin(Math.PI * u) * buttress
        pos.push(sa * dist, y, ca * dist - 9)
        ridgeData.push(u, saddle * .5 + .5, buttress * .5 + .5)
        if (j < rows && i < segments) {
          const n = i * (rows + 1) + j, east = n + rows + 1
          idx.push(n, n + 1, east, east, n + 1, east + 1)
        }
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(ridgeData, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const ridge = new T.Mesh(geo, new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: { layer: { value: layer }, moonAxis, ...rockUniforms },
      vertexShader: `varying vec3 mountain,profile,ridgeN;
        void main(){mountain=position;profile=color;ridgeN=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: noise + `
        varying vec3 mountain,profile,ridgeN;
        uniform float layer;
        uniform vec3 moonAxis;
        uniform sampler2D rockMap,rockNormals;
        void main(){
          vec3 n=normalize(ridgeN), w=pow(abs(n),vec3(3.));w/=max(.001,w.x+w.y+w.z);
          vec3 p=mountain*.095;
          vec3 stone=texture2D(rockMap,p.zy).rgb*w.x+texture2D(rockMap,p.xz).rgb*w.y+texture2D(rockMap,p.xy).rgb*w.z;
          vec3 bump=texture2D(rockNormals,p.zy).rgb*w.x+texture2D(rockNormals,p.xz).rgb*w.y+texture2D(rockNormals,p.xy).rgb*w.z;
          float grain=clamp((sqrt(dot(stone,vec3(.24,.61,.15)))-.18)*2.7,0.,1.);
          float cleft=fb(vec2(mountain.x*.31+mountain.z*.18+mountain.y*.11,mountain.y*.12));
          float grit=bump.g-bump.r;
          float lit=clamp(.23+.77*dot(n,normalize(moonAxis+vec3(.35,.67,0.)))+.72*grit,0.,1.);
          float altitude=profile.x+.36*(cleft-.5)+.16*(profile.y-.5);
          float shelf=smoothstep(.29,.81,n.y+.86*(grain-.43)+.75*(cleft-.5)+grit*.61);
          float snow=smoothstep(.37,.88,altitude)*shelf;
          float rim=smoothstep(.90,1.,profile.x)*(.12+.88*lit);
          vec3 rock=mix(vec3(.014,.024,.040),vec3(.088,.114,.14),grain)*(.53+.69*lit);
          vec3 c=mix(rock,vec3(.134,.175,.205)*(.47+.45*lit+.37*cleft),snow);
          c+=vec3(.031,.047,.051)*rim;
          float valley=1.-smoothstep(.13,.82,profile.x+.16*(cleft-.5));
          float haze=.11+.18*layer+valley*.35;
          vec3 mist=mix(vec3(.040,.062,.093),vec3(.075,.102,.133),layer*.32+valley*.24);
          gl_FragColor=vec4(mix(c,mist,haze),1.);
        }`
    }))
    ridge.name = '幽谷山脊' + layer
    scene.add(ridge)
  }
  return sky
}
