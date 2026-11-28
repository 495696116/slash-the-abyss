import * as T from 'three'
import { throughGate, lavaLake, lightningWall } from './abyss'
import { Reflector } from 'three/addons/objects/Reflector.js'
import {
  bake,
  box,
  ebony,
  gold,
  group,
  iron,
  pale,
  piece,
  plate,
  ring,
  rng,
  rod,
  shell,
  slate,
  steel
} from './art'
import { pillars, shoreline } from './arena'
import type { World } from './types'

const noise = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
float fb(vec2 p){return .53*noise2(p)+.27*noise2(p*2.04+9.)+.135*noise2(p*4.13+16.)+.065*noise2(p*8.3);}
`
const skyMat = new T.ShaderMaterial({
  side: T.BackSide,
  depthWrite: false,
  uniforms: { t: { value: 0 }, act: { value: 1 } },
  vertexShader: `varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec3 dir;uniform float t,act;${noise}
void main(){
 vec3 d=normalize(dir);float h=max(d.y,0.);vec2 uv=d.xz/(.32+h)*1.65;
 float clouds=fb(uv*1.8+vec2(t*.012,0.));float finer=fb(uv*4.+clouds*2.);
 float billow=smoothstep(.24,.76,clouds*.64+finer*.36);
 vec3 low=mix(vec3(.105,.163,.217),vec3(.235,.098,.105),smoothstep(1.4,3.,act));
 vec3 zen=vec3(.019,.045,.086);
 vec3 col=mix(low,zen,smoothstep(-.04,.65,d.y))*(.40+.84*billow);
 float wisps=pow(max(0.,1.-abs(finer-.57)*3.5),4.);col+=vec3(.030,.044,.054)*wisps;
 vec3 sun=normalize(vec3(.44,.345,-1.));float sep=length(d-sun);
 float halo=.19*exp(-8.*sep)+.15*exp(-39.*sep);
 col+=vec3(1.,.56,.26)*halo*(.52+billow);
 float disc=1.-smoothstep(.055,.057,sep);col=mix(col,vec3(.77,.55,.34)*(.68+finer*.32),disc);
 float moon=1.-smoothstep(.051,.054,length(d-normalize(sun+vec3(-.014,.013,0.))));
 col=mix(col,vec3(.071,.093,.118)*(.7+finer*.3),moon*disc);
 vec2 sp=floor(vec2(atan(d.x,d.z),asin(d.y))*490.);col+=vec3(.32,.40,.50)*step(.9976,hash(sp))*smoothstep(.16,.58,d.y);
 gl_FragColor=vec4(col,1.);
}`
})
const floorShader = {
  name: 'Rain-polished obsidian',
  uniforms: {
    color: { value: new T.Color() },
    tDiffuse: { value: null },
    textureMatrix: { value: new T.Matrix4() },
    clock: { value: 0 },
    phase: { value: 1 },
    ripples: { value: Array.from({ length: 10 }, () => new T.Vector4(100, 100, 2, 0)) }
  },
  vertexShader: `uniform mat4 textureMatrix;varying vec4 ref;varying vec3 wp;void main(){ref=textureMatrix*vec4(position,1.);wp=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float clock,phase;uniform vec4 ripples[10];varying vec4 ref;varying vec3 wp;${noise}
 void main(){
  vec2 p=wp.xz;float n=fb(p*.76);float veins=abs(sin(p.x*1.13+p.y*.64+fb(p*.8)*9.));float pits=smoothstep(.18,.79,n);
  vec2 tex=ref.xy/ref.w;float small=noise2(p*11.+clock*.45)-.5;
  vec2 jitter=vec2(small,sin(p.y*8.+n*18.+clock*1.9))*(.0006+.0014*(1.-pits));
  vec3 reflection=texture2D(tDiffuse,clamp(tex+jitter,.002,.998)).rgb;
  float rad=length(p);vec3 base=mix(vec3(.017,.028,.046),vec3(.068,.091,.112),n);
  base+=vec3(.030,.031,.033)*(1.-smoothstep(.025,.09,veins))*(.4+n);
  float tiles=abs(fract(rad*.68+.04)-.5);float cut=1.-smoothstep(.003,.015,tiles);
  base*=1.-cut*.44;
  float theta=atan(p.y,p.x);float seams=abs(sin((theta+floor(rad*.68+.54)*.073)*max(4.,floor(rad)*2.)));
  base*=1.-(1.-smoothstep(.006,.019,seams))*.34;
  float fres=1.-max(0.,normalize(cameraPosition-wp).y);
  vec3 col=base+reflection*(.19+pits*.32+fres*.13);
  float glint=pow(max(0.,sin(p.x*2.9+n*17.)*sin(p.y*11.+n*7.)),12.);
  col+=vec3(.043,.070,.088)*glint;
  for(int i=0;i<10;i++){vec4 r=ripples[i];float d=distance(p,r.xy);float k=(1.-smoothstep(.017,.067,abs(d-r.z)))*r.w;col+=vec3(.135,.23,.29)*k;}
  gl_FragColor=vec4(min(col,vec3(2.2)),1.);
 }`
}
const basalt = [0x252f41, 0x39475a, 0x2e3c50, 0x475567, 0x283647, 0x586173]
function rune(
  g: T.Group,
  x: number,
  y: number,
  z: number,
  size: number,
  pattern: number,
  color: number,
  bright = false
) {
  const lines = [
    [-0.32, 0.76, 0, 0.97],
    [0, 0.97, 0.31, 0.71],
    [0, 0.92, 0, -0.86],
    [-0.33, 0.35, 0.27, 0.61],
    [-0.32, -0.1, 0.28, 0.2],
    [-0.3, -0.49, 0, -0.77],
    [0, -0.38, 0.31, -0.17]
  ]
  lines.forEach(([a, b, c, d], i) => {
    if (i < 3 || (pattern >> (i - 3)) & 1)
      rod(
        g,
        [x + a * size, y + b * size, z],
        [x + c * size, y + d * size, z],
        0.021 * size,
        color,
        bright,
        4
      )
  })
}
function archBlade(
  g: T.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: number,
  skew = 0
) {
  const o = plate(
    g,
    [
      [-w * 0.5, 0],
      [w * 0.5, 0],
      [w * 0.46, h * 0.63],
      [w * 0.24 + skew, h * 0.87],
      [skew, h],
      [skew - w * 0.23, h * 0.91],
      [-w * 0.48, h * 0.76]
    ],
    d,
    c,
    x,
    y,
    z
  )
  return o
}
function gateHalf(sign: number) {
  const root = group(),
    g = group(root)
  g.scale.x = sign
  plate(
    g,
    [
      [0.05, 0],
      [4.38, 0],
      [4.38, 9.5],
      [3.85, 11.5],
      [1.95, 13.5],
      [0.06, 14.7]
    ],
    0.53,
    iron,
    0,
    0,
    -0.52
  )
  plate(
    g,
    [
      [0.24, 0.35],
      [4.1, 0.35],
      [4.1, 9.5],
      [3.6, 11.24],
      [1.72, 13.16],
      [0.24, 14.1]
    ],
    0.14,
    slate,
    0,
    0,
    0.03
  )
  plate(
    g,
    [
      [0.55, 0.78],
      [3.7, 0.78],
      [3.72, 9.32],
      [3.24, 10.95],
      [1.49, 12.75],
      [0.54, 13.33]
    ],
    0.13,
    ebony,
    0,
    0,
    0.19
  )
  const traces = [
    [
      [0.12, 0.12],
      [0.12, 14.17]
    ],
    [
      [0.32, 0.38],
      [0.32, 13.96]
    ],
    [
      [0.42, 0.44],
      [3.98, 0.44],
      [3.98, 9.56],
      [3.51, 11.2],
      [1.74, 13.02],
      [0.45, 13.85]
    ],
    [
      [0.68, 0.94],
      [3.56, 0.94],
      [3.56, 9.32],
      [3.14, 10.9],
      [1.38, 12.64],
      [0.69, 13.02]
    ]
  ]
  for (const [j, line] of traces.entries())
    for (let i = 0; i < line.length - 1; i++)
      rod(
        g,
        [...line[i], 0.35],
        [...line[i + 1], 0.35],
        j === 1 ? 0.016 : 0.04,
        j === 0 ? 0xf0a85d : gold,
        j === 0
      )
  for (let j = 0; j < 6; j++) {
    const x = 0.76 + j * 0.44
    plate(
      g,
      [
        [0, 0],
        [0.17, 0.18],
        [0.17, 4.18 - j * 0.28],
        [0.04, 4.45 - j * 0.28]
      ],
      0.09,
      0x374650,
      x,
      1.11,
      0.32
    )
    rod(g, [x + 0.19, 1.32, 0.43], [x + 0.19, 3.0 + j * 0.26, 0.43], 0.014, 0x977043)
    rod(g, [x, 8.1 + j * 0.32, 0.42], [x, 12.49 - j * 0.48, 0.42], 0.026, 0x866c4a)
  }
  // Each seal arc belongs to its own moving leaf.
  const cy = 6.32
  for (const [j, r] of [1.45, 1.64, 1.85, 2.15, 2.23, 2.72, 2.81, 3.02].entries()) {
    const n = 44
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (Math.PI * k) / n,
        b = a + Math.PI / n
      rod(
        g,
        [Math.max(0.1, r * Math.cos(a)), cy + r * Math.sin(a), 0.51],
        [Math.max(0.1, r * Math.cos(b)), cy + r * Math.sin(b), 0.51],
        j === 4 ? 0.058 : 0.023,
        j % 3 === 0 ? 0xf4bc6e : gold,
        j % 3 === 0,
        5
      )
    }
  }
  for (let j = 0; j < 31; j++) {
    const a = ((j + 0.5) / 31) * Math.PI - Math.PI / 2,
      r = j % 3 === 0 ? 2.29 : 2.46
    rod(
      g,
      [Math.cos(a) * r, cy + Math.sin(a) * r, 0.54],
      [Math.cos(a) * 2.66, cy + Math.sin(a) * 2.66, 0.54],
      j % 3 === 0 ? 0.028 : 0.015,
      j % 3 === 0 ? pale : gold,
      j % 3 === 0
    )
  }
  for (let j = 0; j < 7; j++) {
    const a = ((j + 0.5) * Math.PI) / 7 - Math.PI / 2
    rune(g, Math.cos(a) * 1.99, cy + Math.sin(a) * 1.99, 0.58, 0.12, 11 + j, gold, true)
  }
  const symbol = [
    [0.1, cy + 1.41],
    [1.19, cy],
    [0.1, cy - 1.42]
  ]
  for (let k = 0; k < 2; k++)
    rod(g, [...symbol[k], 0.57], [...symbol[k + 1], 0.57], 0.039, pale, true, 5)
  for (const y of [2, 2.71, 3.42, 9.18, 9.91, 10.64, 11.34])
    rune(g, 1.02, y, 0.52, 0.23, Math.floor(y * 19), gold)
  for (let i = 0; i < 4; i++) {
    const y = 1.32 + i * 2.56
    box(g, 3.62, y, 0.39, 0.75, 0.1, 0.2, iron)
    box(g, 3.64, y, 0.51, 0.55, 0.031, 0.09, gold)
  }
  bake(root)
  return root
}
function buttress(g: T.Group, side: number, x: number, z: number, height: number, w: number) {
  const p = group(g)
  p.position.set(side * x, -0.25, z)
  p.scale.set(w, height / 13, w)
  shell(
    p,
    [
      [0, 1.06, 1.04],
      [0.38, 1.12, 1.12],
      [0.71, 0.85, 0.9],
      [1.15, 0.8, 0.76],
      [8.6, 0.57, 0.62],
      [10.2, 0.38, 0.45],
      [12.2, 0.09, 0.15],
      [13, 0.01, 0.01]
    ],
    6,
    slate
  )
  for (let k = 0; k < 3; k++)
    shell(
      p,
      [
        [0.35 + k * 0.34, 0.99 - k * 0.08, 0.97 - k * 0.07],
        [0.46 + k * 0.34, 0.99 - k * 0.08, 0.97 - k * 0.07]
      ],
      6,
      k === 1 ? gold : iron
    )
  archBlade(p, -0.23, 1, 0.55, 0.38, 10.3, 0.16, iron, -side * 0.16)
  archBlade(p, 0.23, 1, 0.55, 0.36, 9.7, 0.16, ebony, -side * 0.17)
  rod(p, [0, 0.75, 0.87], [0, 8.48, 0.73], 0.035, gold)
  for (let k = 0; k < 5; k++) rune(p, 0, 2.1 + k * 0.93, 0.78, 0.22, 11 + k, gold, k === 2)
}
function chain(g: T.Group, a: T.Vector3, b: T.Vector3, sag: number, n: number) {
  const q = new T.Quaternion(),
    axis = new T.Vector3(0, 1, 0)
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1),
      p = a.clone().lerp(b, t)
    p.y -= Math.sin(t * Math.PI) * sag
    const tangent = b.clone().sub(a)
    tangent.y -= Math.PI * Math.cos(t * Math.PI) * sag
    q.setFromUnitVectors(axis, tangent.normalize())
    const link = ring(g, p.x, p.y, p.z, 0.18, 0.044, i % 4 === 0 ? gold : slate, 'xy', false, 10)
    link.quaternion.copy(q)
    link.rotateY(i % 2 ? 1.3 : 0.12)
    link.scale.set(0.86, 1.6, 1)
  }
}
function mountain(
  g: T.Group,
  x: number,
  z: number,
  y: number,
  w: number,
  h: number,
  random: () => number,
  far = false
) {
  const facets = 10,
    layer = [0, 0.22, 0.45, 0.64, 0.78, 0.9, 1],
    coords: number[][][] = []
  const jitter = Array.from({ length: facets }, () => 0.73 + random() * 0.44)
  const top = Array.from({ length: facets }, () => random()),
    drift = (random() - 0.5) * w * 1.12,
    compact = 0.21 + random() * 0.39
  for (let k = 0; k < layer.length; k++) {
    const p = layer[k],
      rad = (1 - p) * (1 - compact) + compact
    coords[k] = jitter.map((j, n) => {
      const a = (n / facets) * Math.PI * 2 + 0.036 * k,
        edge = rad * (0.83 + 0.28 * random()),
        peak = 0.76 + top[n] * 0.24
      return [
        x + Math.cos(a) * w * j * edge + drift * p,
        y + h * p * peak + (random() - 0.5) * h * 0.049,
        z + Math.sin(a) * w * j * edge + w * 0.17 * p
      ]
    })
  }
  const positions: number[] = []
  const colors: number[] = []
  for (let k = 0; k < layer.length - 1; k++)
    for (let n = 0; n < facets; n++) {
      const m = (n + 1) % facets,
        a = coords[k][n],
        b = coords[k][m],
        c = coords[k + 1][m],
        d = coords[k + 1][n]
      positions.push(...a, ...d, ...b, ...b, ...d, ...c)
      const color = new T.Color(far ? 0x455165 : basalt[(n + k) % basalt.length]).multiplyScalar(
        0.46 + random() * 0.43
      )
      for (let t = 0; t < 6; t++) colors.push(color.r, color.g, color.b)
    }
  for (let n = 0; n < facets; n++) {
    positions.push(
      ...coords.at(-1)![n],
      x + drift,
      y + h * (0.86 + top[0] * 0.14),
      z + w * 0.17,
      ...coords.at(-1)![(n + 1) % facets]
    )
    const color = new T.Color(far ? 0x465363 : 0x384553).multiplyScalar(0.7 + top[n] * 0.3)
    for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.86,
      flatShading: true
    })
  )
  g.add(mesh)
  return mesh
}
export class Landscape {
  root = group()
  gate = group()
  left = gateHalf(-1)
  right = gateHalf(1)
  floor: Reflector
  occluders: { mesh: T.Mesh; normal: T.Material }[] = []
  wall: T.Mesh
  rift: T.Mesh
  torches: T.Points
  climate: T.LineSegments
  dust: T.Points
  sky: T.Mesh
  private climatePos: Float32Array
  private seeds: Float32Array
  private dustSeeds: Float32Array
  private dustPos: Float32Array
  private frame = 0
  constructor(scene: T.Scene) {
    scene.add(this.root)
    const s = this.root,
      random = rng(1658)
    this.sky = new T.Mesh(new T.SphereGeometry(225, 44, 24), skyMat)
    this.sky.renderOrder = -10
    s.add(this.sky)
    const fixed = group(s)
    const rockRoot = group(s)
    for (let j = 0; j < 47; j++) {
      const a = (j / 47) * Math.PI * 2,
        r = 49 + random() * 66,
        wide = 6 + random() * 13
      mountain(
        rockRoot,
        Math.cos(a) * r,
        Math.sin(a) * r,
        -22 - random() * 5,
        wide,
        18 + random() * 43,
        random,
        true
      )
    }
    for (let j = 0; j < 33; j++) {
      const a = j * 2.399,
        r = 16 + random() * 26,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r
      if (Math.abs(x) < 6 && z < 0) continue
      mountain(rockRoot, x, z, -16 - random() * 6, 1.3 + random() * 4.8, 13 + random() * 12, random)
    }
    // Merge the distant strata without losing their per-facet stone colors.
    const geom = new T.BufferGeometry(),
      attributes = { position: [] as number[], normal: [] as number[], color: [] as number[] }
    for (const child of [...rockRoot.children]) {
      const mesh = child as T.Mesh
      for (const k of ['position', 'normal', 'color'] as const)
        attributes[k].push(...Array.from(mesh.geometry.getAttribute(k).array))
      mesh.geometry.dispose()
      ;(mesh.material as T.Material).dispose()
      child.removeFromParent()
    }
    for (const k of ['position', 'normal', 'color'] as const)
      geom.setAttribute(k, new T.Float32BufferAttribute(attributes[k], 3))
    const cragMat = new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.85,
      flatShading: true
    })
    cragMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 strataP;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nstrataP=position;'
        )
      shader.fragmentShader =
        'varying vec3 strataP;\n' +
        noise +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        vec3 q=strataP;float f=fb(q.xz*.81+q.y*.22);float veins=abs(sin(q.y*1.38-q.x*.25+f*7.));
        diffuseColor.rgb*=.62+.49*f+.23*smoothstep(.05,.93,veins);
        diffuseColor.rgb+=vec3(.051,.052,.050)*(1.-smoothstep(.025,.072,veins))*f;
        diffuseColor.rgb+=vec3(.11,.022,.011)*max(0.,1.-abs(q.y+7.)*.20)*pow(f,2.);
      `
        )
    }
    rockRoot.add(new T.Mesh(geom, cragMat))
    const contour = Array.from({ length: 128 }, (_, i) => shoreline((i * Math.PI) / 64))
    const shape = new T.Shape(contour.map((p) => new T.Vector2(p.x, -p.z)))
    this.floor = new Reflector(new T.ShapeGeometry(shape), {
      textureWidth: 640,
      textureHeight: 384,
      clipBias: 0.003,
      multisample: 0,
      color: 0x808080,
      shader: floorShader
    })
    this.floor.rotation.x = -Math.PI / 2
    s.add(this.floor)
    const reflect = this.floor.onBeforeRender.bind(this.floor)
    this.floor.onBeforeRender = (...args) => {
      if (this.frame % 2 === 0 || this.floor.forceUpdate) reflect(...args)
    }
    for (let i = 0; i < contour.length; i++) {
      const p = contour[i],
        q = contour[(i + 1) % 128],
        a = (i * Math.PI) / 64,
        len = 2 + random() * 4.8
      const ledge = group(fixed)
      ledge.position.set(p.x, -0.16, p.z)
      ledge.rotation.y = -a
      box(ledge, 0, 0, 0, 0.44, 0.24, 0.5, basalt[i % 6])
      box(ledge, 0.008, 0.108, 0, 0.075, 0.04, 0.49, i % 6 === 0 ? gold : steel)
      if (i % 3 === 0) {
        const shard = shell(
          ledge,
          [
            [-len, 0.13, 0.17],
            [-len * 0.78, 0.54, 0.58],
            [-0.94, 0.53, 0.65],
            [-0.22, 0.46, 0.65],
            [0.0, 0.4, 0.61]
          ],
          6,
          basalt[(i + 2) % 6],
          -0.28,
          -0.02,
          0
        )
        shard.rotation.z = (random() - 0.5) * 0.22
      }
      if (i % 8 === 0) {
        rod(fixed, [p.x - 0.02, -0.3, p.z], [q.x, -1.89, q.z], 0.027, 0xeb8453, true)
      }
    }
    const sideV: number[] = [],
      sideC: number[] = []
    const cliff = contour.map((p, i) => {
      const n = random(),
        root = 0.74 + random() * 0.16,
        depth = 3.7 + random() * 2.7
      return [
        [p.x, -0.19, p.z],
        [p.x * (0.97 + n * 0.025), -0.65 - n * 0.45, p.z * 0.98],
        [p.x * (0.9 + n * 0.055), -2.02 - n * 0.74, p.z * 0.93],
        [p.x * root, -depth, p.z * root]
      ]
    })
    for (let i = 0; i < cliff.length; i++)
      for (let k = 0; k < 3; k++) {
        const a = cliff[i],
          b = cliff[(i + 1) % cliff.length]
        sideV.push(...a[k], ...b[k], ...a[k + 1], ...b[k], ...b[k + 1], ...a[k + 1])
        const c = new T.Color(basalt[(Math.floor(i / 3) + k) % 6]).multiplyScalar(0.55 + random() * 0.45)
        for (let j = 0; j < 6; j++) sideC.push(c.r, c.g, c.b)
      }
    const sides = new T.BufferGeometry()
    sides.setAttribute('position', new T.Float32BufferAttribute(sideV, 3))
    sides.setAttribute('color', new T.Float32BufferAttribute(sideC, 3))
    sides.computeVertexNormals()
    s.add(new T.Mesh(sides, cragMat))
    for (const [rad, w, c] of [
      [5.8, 0.014, 0x9a815b],
      [5.89, 0.009, 0x7e725c],
      [3.28, 0.008, 0x8e8770],
      [0.94, 0.016, gold],
      [1.12, 0.009, steel]
    ])
      ring(fixed, 0, 0.015, 0, rad, w, c, 'xz', false, 120)
    for (let k = 0; k < 84; k++) {
      const a = (k / 84) * Math.PI * 2,
        major = k % 7 === 0
      rod(
        fixed,
        [Math.sin(a) * 5.72, 0.023, Math.cos(a) * 5.72],
        [Math.sin(a) * (major ? 5.45 : 5.63), 0.023, Math.cos(a) * (major ? 5.45 : 5.63)],
        major ? 0.016 : 0.009,
        major ? gold : steel
      )
    }
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4,
        g = group(fixed)
      g.rotation.y = a
      plate(
        g,
        [
          [-0.045, 0.0],
          [0, 0.48],
          [0.045, 0],
          [0, 0.11]
        ],
        0.011,
        gold,
        0,
        0.023,
        4.65
      ).rotation.x = Math.PI / 2
    }
    // North-facing causeway and the master's separate raised platform.
    for (let j = 0; j < 31; j++) {
      const z = -8.6 - j * 1.84,
        y = 0.16 + j * 0.061,
        w = j < 3 ? 5.2 : 4.0
      box(fixed, 0, y - 0.38, z, w, 0.74, 1.83, basalt[j % 6])
      box(fixed, 0, y + 0.005, z + 0.78, w, 0.028, 0.07, j % 5 === 0 ? gold : steel)
      for (const side of [-1, 1])
        box(fixed, side * (w * 0.5 - 0.09), y + 0.1, z, 0.16, 0.23, 1.76, slate)
    }
    for (let j = 0; j < 4; j++)
      box(fixed, 0, 0.09 + j * 0.13, -7.6 - j * 0.4, 3.7 - j * 0.14, 0.18, 0.8, basalt[2 + j])
    shell(
      fixed,
      [
        [0.21, 1.78, 1.29],
        [0.54, 1.58, 1.22],
        [0.62, 1.67, 1.3]
      ],
      8,
      slate,
      0,
      0,
      -8.85
    )
    ring(fixed, 0, 0.634, -8.85, 1.18, 0.022, gold, 'xz', false, 48)
    const hardware = group(this.gate)
    this.gate.add(this.left, this.right)
    this.gate.position.set(0, 1.8, -67)
    this.gate.scale.setScalar(5)
    s.add(this.gate)
    box(hardware, 0, -1.68, -0.35, 19, 3.4, 2.25, 0x252d39)
    for (let k = 0; k < 4; k++)
      box(hardware, 0, -0.15 - k * 0.17, 0.65 + k * 0.13, 11 + k * 0.27, 0.22, 0.95, basalt[k])
    for (let j = 1; j <= 8; j++) {
      const z = -10 - j * 6.3
      for (const side of [-1, 1]) {
        archBlade(fixed, side * 1.55, -9, z, 0.95, 10.3 + j * 0.06, 0.9, basalt[(j + 1) % 6])
        rod(fixed, [side * 1.54, -5.1, z], [side * 1.53, 0.11, z + 2.5], 0.26, iron)
      }
    }
    for (const side of [-1, 1]) {
      buttress(hardware, side, 4.92, -0.1, 14.9, 1.03)
      buttress(hardware, side, 6.37, -0.97, 12.2, 1.1)
      buttress(hardware, side, 7.89, -2.0, 10.2, 0.96)
      plate(
        hardware,
        [
          [0, 0],
          [3.1, 0],
          [2.61, 11.0],
          [1.92, 11.4],
          [0.98, 13.33],
          [0, 14.75]
        ],
        0.7,
        slate,
        side * 5.37,
        -0.12,
        -0.9
      ).scale.x = side
      for (let k = 0; k < 5; k++)
        archBlade(
          hardware,
          side * (4.4 + k * 0.94),
          -0.05,
          -1.55 - k * 0.31,
          0.42,
          15.3 - k * 0.96,
          0.54,
          k % 2 ? iron : slate,
          -side * 0.28
        )
    }
    archBlade(hardware, 0, 14.59, -0.64, 0.94, 5.4, 0.6, slate)
    rod(hardware, [0, 14.76, 0.11], [0, 19.86, -0.06], 0.035, gold)
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const x = side * (3.3 + k * 0.62),
          y = 14.35 - k * 1.1
        rod(hardware, [side * 0.15, 15.18 + k * 0.065, -0.14], [x, y - 1.9, -0.14], 0.13, slate)
      }
    }
    bake(hardware)
    const riftMat = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { t: { value: 0 }, act: { value: 1 } },
      vertexShader: `varying vec2 coord;void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: throughGate(noise)
    })
    this.rift = new T.Mesh(new T.PlaneGeometry(48, 87), riftMat)
    this.rift.position.set(0, 43, -74)
    s.add(this.rift)
    for (const side of [-1, 1]) {
      buttress(fixed, side, 8.2, -8, 11.6, 0.67)
      buttress(fixed, side, 9.2, -13.6, 14, 0.76)
      buttress(fixed, side, 11.6, -22, 18, 0.87)
      chain(fixed, new T.Vector3(side * 8.17, 8.4, -8), new T.Vector3(side * 11.6, 13.7, -22), 3.5, 39)
      chain(
        fixed,
        new T.Vector3(side * 9.1, 10.5, -13.5),
        new T.Vector3(side * 21.8, 27.8, -65),
        10.0,
        80
      )
      for (let j = 0; j < 3; j++) {
        const x = side * (7.93 + j * 1.53),
          z = -8.1 - j * 6.6,
          y = 6.49 + j * 2.63
        rod(fixed, [x - side * 0.35, y, z], [x + side * 1.39, y, z], 0.058, gold)
        const cloth = group(fixed)
        cloth.position.set(x + side * 0.61, y - 0.065, z)
        plate(
          cloth,
          [
            [-0.51, 0],
            [0.52, 0],
            [0.5, -2.75],
            [0.35, -2.42],
            [0.09, -3.47],
            [-0.07, -3.22],
            [-0.32, -3.73],
            [-0.45, -2.64]
          ],
          0.035,
          0x672f3c
        )
        for (const dx of [-0.36, 0.36])
          rod(cloth, [dx, -0.11, 0.062], [dx, -2.4, 0.062], 0.015, 0xb69564)
        rune(cloth, 0, -1.05, 0.075, 0.35, 13, gold)
        cloth.rotation.x = 0.095
        cloth.rotation.z = side * 0.12
      }
      for (let j = 0; j < 8; j++) {
        const z = -10 - j * 5.8
        box(fixed, side * 2.74, 0.6 + j * 0.16, z, 0.66, 1.33, 0.73, iron)
        shell(
          fixed,
          [
            [0, 0.44, 0.44],
            [0.19, 0.38, 0.4],
            [0.26, 0.3, 0.32]
          ],
          4,
          gold,
          side * 2.74,
          1.28 + j * 0.16,
          z
        )
      }
    }
    for (const p of pillars) {
      const col = group()
      col.position.set(p.x, 0, p.z)
      shell(
        col,
        [
          [0, p.r * 1.23, p.r * 1.23],
          [0.18, p.r * 1.26, p.r * 1.26],
          [0.34, p.r, p.r],
          [p.h * 0.72, p.r * 0.88, p.r * 0.88],
          [p.h * 0.91, p.r * 0.62, p.r * 0.68],
          [p.h, p.r * 0.31, p.r * 0.37]
        ],
        7,
        slate
      )
      for (let j = 0; j < 3; j++)
        ring(
          col,
          0,
          0.19 + j * 0.37,
          0,
          p.r * (1.05 - j * 0.04),
          0.033,
          j === 1 ? gold : iron,
          'xz',
          false,
          7
        )
      for (let j = 0; j < 3; j++) {
        const a = j * 2.09
        rod(
          col,
          [Math.cos(a) * p.r, 0.4, Math.sin(a) * p.r],
          [Math.cos(a) * p.r * 0.83, p.h * 0.79, Math.sin(a) * p.r * 0.83],
          0.027,
          gold
        )
      }
      s.add(col)
      const meshes = bake(col)
      for (const mesh of meshes)
        if (mesh) {
          mesh.material = mesh.material.clone()
          mesh.material.transparent = true
          this.occluders.push({ mesh, normal: mesh.material })
        }
    }
    bake(fixed)
    const floorFire = new T.Mesh(
      new T.PlaneGeometry(220, 220),
      new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { t: riftMat.uniforms.t },
        vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: lavaLake(noise)
      })
    )
    floorFire.rotation.x = -Math.PI / 2
    floorFire.position.y = -9.5
    s.add(floorFire)
    this.wall = new T.Mesh(
      new T.CylinderGeometry(1, 1, 1, 112, 1, true),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
        uniforms: { t: { value: 0 } },
        vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: lightningWall(noise)
      })
    )
    s.add(this.wall)
    const flames: number[] = []
    for (const side of [-1, 1])
      for (let j = 0; j < 8; j++)
        for (let k = 0; k < 21; k++)
          flames.push(
            side * 2.74 + (random() - 0.5) * 0.5,
            1.56 + j * 0.16 + random() * 0.96,
            -10 - j * 5.8 + (random() - 0.5) * 0.44
          )
    const flameGeom = new T.BufferGeometry()
    flameGeom.setAttribute('position', new T.Float32BufferAttribute(flames, 3))
    this.torches = new T.Points(
      flameGeom,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { t: { value: 0 } },
        vertexShader: `uniform float t;void main(){vec3 p=position;float f=fract(t*.88+position.y*3.4+position.x);p.y+=f*.46;p.x+=.065*sin(t*4.+p.y*11.);vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((1.-f*.61)*96./-mv.z,1.,25.);}`,
        fragmentShader: `void main(){float d=length(gl_PointCoord-.5)*2.;float k=max(0.,1.-d);gl_FragColor=vec4(1.9,.52,.075,k*k*.89);}`
      })
    )
    s.add(this.torches)
    const count = 430
    this.seeds = new Float32Array(count * 3)
    this.climatePos = new Float32Array(count * 6)
    for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = random()
    const weather = new T.BufferGeometry()
    weather.setAttribute(
      'position',
      new T.BufferAttribute(this.climatePos, 3).setUsage(T.DynamicDrawUsage)
    )
    this.climate = new T.LineSegments(
      weather,
      new T.LineBasicMaterial({ color: 0x9cbfdd, transparent: true, opacity: 0.28, depthWrite: false })
    )
    this.climate.frustumCulled = false
    s.add(this.climate)
    this.dustSeeds = Float32Array.from({ length: 540 }, () => random())
    this.dustPos = new Float32Array(540)
    const dg = new T.BufferGeometry()
    dg.setAttribute('position', new T.BufferAttribute(this.dustPos, 3).setUsage(T.DynamicDrawUsage))
    this.dust = new T.Points(
      dg,
      new T.PointsMaterial({
        color: 0xf6b958,
        size: 0.045,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: T.AdditiveBlending
      })
    )
    this.dust.frustumCulled = false
    s.add(this.dust)
  }
  update(s: World, t: number, camera: T.Camera) {
    this.frame++
    const stage = s.stage
    skyMat.uniforms.t.value = t
    skyMat.uniforms.act.value = stage
    const u = (this.floor.material as T.ShaderMaterial).uniforms
    u.clock.value = t
    u.phase.value = stage
    const rip = s.effects
      .filter((e) => ['ripple', 'staff', 'parry', 'dodge', 'recoil'].includes(e.type))
      .slice(-10)
    for (let i = 0; i < 10; i++) {
      const e = rip[i]
      if (e) u.ripples.value[i].set(e.x, e.z, (e.age / e.life) * e.size, (1 - e.age / e.life) * 1.2)
      else u.ripples.value[i].set(100, 100, 0, 0)
    }
    const gap = 0.025 + (stage - 1) * 0.047 + s.gateOpen * 4.65
    this.left.position.x = -gap
    this.right.position.x = gap
    this.gate.rotation.z =
      Math.sin(t * 9.2) * (0.00036 * stage) +
      (s.phase === 'ending' ? 0.0018 * Math.sin(s.gateOpen * Math.PI) : 0)
    ;(this.rift.material as T.ShaderMaterial).uniforms.t.value = t
    ;(this.rift.material as T.ShaderMaterial).uniforms.act.value = stage
    ;(this.torches.material as T.ShaderMaterial).uniforms.t.value = t
    this.wall.visible = s.stage === 2 && s.phase !== 'draw'
    const height = 1.84 * Math.min(1, 0.1 + s.stageTick / 83)
    this.wall.position.y = height * 0.5
    this.wall.scale.set(Math.min(9.6, s.arenaLimit), height, Math.min(9.6, s.arenaLimit))
    ;(this.wall.material as T.ShaderMaterial).uniforms.t.value = t
    const rain = stage !== 3,
      cr = this.climatePos,
      sd = this.seeds
    ;(this.climate.material as T.LineBasicMaterial).color.setHex(
      rain ? (stage === 1 ? 0x9ab8d0 : 0xb9a2e2) : 0xecad55
    )
    ;(this.climate.material as T.LineBasicMaterial).opacity = rain ? 0.25 : 0.54
    for (let j = 0; j < sd.length / 3; j++) {
      const i = j * 3,
        k = j * 6,
        rate = rain ? 10 : 1.3 + sd[i] * 2
      const cy = (((sd[i + 1] * 16 + (rain ? -1 : 1) * t * rate) % 16) + 16) % 16
      const x = (sd[i] - 0.5) * 27 + (rain ? cy * 0.14 : Math.sin(t + sd[i] * 9) * 0.33),
        z = (sd[i + 2] - 0.5) * 28 - 2
      cr[k] = x
      cr[k + 1] = cy - 0.18
      cr[k + 2] = z
      cr[k + 3] = x + (rain ? 0.073 : 0.021)
      cr[k + 4] = cy + (rain ? 0.33 : 0.095)
      cr[k + 5] = z - 0.037
    }
    this.climate.geometry.attributes.position.needsUpdate = true
    for (let k = 0; k < this.dustPos.length; k += 3) {
      const d = this.dustSeeds
      this.dustPos[k] = (d[k] - 0.5) * 27 + Math.sin(t * 0.45 + d[k] * 13) * 0.21
      this.dustPos[k + 1] = ((d[k + 1] * 8 + t * (stage === 3 ? 0.69 : 0.14)) % 8) - 0.1
      this.dustPos[k + 2] = (d[k + 2] - 0.5) * 29 - 3
    }
    this.dust.geometry.attributes.position.needsUpdate = true
    const cam = camera.position,
      p = s.player,
      dx = p.x - cam.x,
      dz = p.z - cam.z,
      den = dx * dx + dz * dz || 1
    for (const { mesh, normal } of this.occluders) {
      const q = mesh.parent!.position,
        frac = ((q.x - cam.x) * dx + (q.z - cam.z) * dz) / den
      const blocks =
        frac > 0 &&
        frac < 1 &&
        Math.hypot(cam.x + dx * frac - q.x, cam.z + dz * frac - q.z) < 1.0 &&
        cam.y + (1 - cam.y) * frac < 3.4
      normal.opacity += ((blocks ? 0.22 : 1) - normal.opacity) * 0.22
    }
  }
}
