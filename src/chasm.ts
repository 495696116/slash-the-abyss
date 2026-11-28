import * as T from 'three'
import { box, group, ring, rod, shell } from './art'

const tau = Math.PI * 2
// Prismatic basalt fractures across its crown, with a bevel between the six long faces.
function basaltFields(parent: T.Group, random: () => number, noise: string) {
  const positions: number[] = [],
    uv: number[] = [],
    colors: number[] = []
  const tri = (a: number[], b: number[], c: number[], coords: number[], shade: number) => {
    positions.push(...a, ...b, ...c)
    uv.push(...coords)
    for (let j = 0; j < 3; j++) colors.push(shade, shade, shade)
  }
  function column(x: number, z: number, r: number, top: number, depth: number) {
    const turn = Math.PI / 6 + (random() - 0.5) * 0.2,
      lean = (random() - 0.5) * r * 0.66,
      tilt = (random() - 0.5) * r * 0.55
    const crown = Array.from(
      { length: 6 },
      (_, j) => top + r * (0.38 * Math.cos((j * Math.PI) / 3 + turn) + (random() - 0.5) * 0.54)
    )
    const sizes = Array.from({ length: 6 }, () => 0.94 + random() * 0.095)
    const upper = Math.max(-4, top - r * (1.1 + random() * 1.85))
    const ring = (j: number, y: number, scale: number, shift: number) => {
      const a = (j * Math.PI) / 3 + turn,
        n = j % 6,
        rad = r * sizes[n] * scale
      return [x + Math.cos(a) * rad + lean * shift, y, z + Math.sin(a) * rad + tilt * shift]
    }
    for (let j = 0; j < 6; j++) {
      const face = 0.76 + random() * 0.46
      const rows = (n: number) => [
        ring(n, depth, 0.9, 0),
        ring(n, upper - r * 0.23, 1, 0.43),
        ring(n, upper, 0.984, 0.55),
        ring(n, crown[n % 6] - r * 0.25, 1, 0.89),
        ring(n, crown[n % 6], 0.82, 1)
      ]
      const left = rows(j),
        right = rows(j + 1)
      for (let k = 0; k < 4; k++) {
        const a = left[k],
          b = right[k],
          c = right[k + 1],
          d = left[k + 1]
        const shade = face * (k === 1 ? 0.82 : k === 3 ? 1.21 : 1)
        tri(a, d, b, [0, 0, 0, 1, 1, 0], shade)
        tri(b, d, c, [1, 0, 0, 1, 1, 1], shade)
      }
      tri(left[4], [x + lean, top - r * 0.11, z + tilt], right[4], [0, 1, 0.5, 1, 1, 1], 1.12)
    }
  }
  const clusters = (count: number, near: number, far: number) => {
    for (let n = 0; n < count; n++) {
      const a = ((n + random() * 0.32) / count) * tau,
        dist = near + (far - near) * random(),
        x = Math.cos(a) * dist,
        z = Math.sin(a) * dist
      if (Math.abs(x) < 8 && z < 0) continue
      const radius = (near < 30 ? 0.96 : 1.85) * (1 + random() * 0.67),
        base = near < 30 ? -6.5 + random() * 7.4 : -1 + random() * 11
      for (let q = -2; q <= 2; q++)
        for (let h = -2; h <= 2; h++) {
          if (Math.abs(q + h) > 2 || random() < 0.29) continue
          const xx = x + Math.sqrt(3) * radius * (q + h / 2),
            zz = z + 1.5 * radius * h
          if (Math.hypot(xx, zz) < 13.5 || (Math.abs(xx) < 5 && zz < 0)) continue
          const top =
            base +
            (2 - Math.max(Math.abs(q), Math.abs(h), Math.abs(q + h))) * (near < 30 ? 1.28 : 2.75) +
            random() * 3.3
          column(xx, zz, radius * (0.935 + random() * 0.049), top, -29 - random() * 12)
        }
    }
  }
  clusters(10, 18, 32)
  clusters(14, 39, 72)
  clusters(15, 79, 118)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const rock = new T.MeshStandardMaterial({
    color: 0x0d1017,
    roughness: 0.42,
    metalness: 0.65,
    envMapIntensity: 0.57,
    vertexColors: true
  })
  rock.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 slab;varying vec2 cut;varying float crownFace;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n slab=position;cut=uv;crownFace=abs(normal.y);'
      )
    shader.fragmentShader =
      'varying vec3 slab;varying vec2 cut;varying float crownFace;\n' +
      noise +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec2 section=vec2((slab.x*.63+slab.z*.81),slab.y);
      float mineral=fb(section*vec2(1.65,.23));
      float joint=abs(fract(section.y*.64+mineral*.61+section.x*.16)-.5);
      float fault=1.-smoothstep(.012,.068,joint);
      float flute=fb(section*vec2(5.8,.53)+mineral*1.7);
      float rim=pow(1.-min(1.,min(cut.x,1.-cut.x)*14.),2.);
      diffuseColor.rgb+=vec3(.010,.016,.024)*(.29+mineral)+vec3(.028,.037,.045)*flute*flute;
      diffuseColor.rgb*=.88+.24*mineral-.35*fault;
      diffuseColor.rgb+=vec3(.052,.042,.026)*rim*(.36+.64*mineral);
      diffuseColor.rgb+=vec3(.063,.033,.009)*fault*smoothstep(.49,.67,flute);`
      )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+(mineral-.5)*.24+fault*.13+crownFace*.30,.33,.78);`
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
       float air=.41*(1.-exp(-.021*max(0.,length(slab.xz)-15.)));
       outgoingLight=mix(outgoingLight,vec3(.025,.039,.059)*(1.+.27*mineral),air);
       #include <opaque_fragment>`
    )
  }
  parent.add(new T.Mesh(geo, rock))
}
export function chasm(parent: T.Group, random: () => number, noise: string) {
  basaltFields(parent, random, noise)
  // Separate translucent shelves disappear into the void at different depths and drift rates.
  const time = { value: 0 }
  for (const [index, y] of [-3.7, -10.9, -23.4].entries()) {
    const mat = new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      side: T.DoubleSide,
      uniforms: { t: time, layer: { value: index } },
      vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 w;uniform float t,layer;${noise}
      void main(){vec2 q=w.xz*(.048+layer*.006)+vec2(t*(.012+layer*.003),-t*.008)+layer*19.;
      float cloud=fb(q+fb(q*.38)*2.9);float veil=smoothstep(.27,.75,cloud)*(.10+.21*fb(q*1.9));
      float local=smoothstep(6.,15.,length(w.xz));vec3 c=mix(vec3(.016,.020,.040),vec3(.049,.061,.086),cloud);
      gl_FragColor=vec4(c,veil*local);}`
    })
    const mist = new T.Mesh(new T.PlaneGeometry(260, 260), mat)
    mist.rotation.x = -Math.PI / 2
    mist.position.y = y
    mist.renderOrder = -2 - index
    parent.add(mist)
  }
  // Fissures are individual broken strips at different depths. Nothing bright spans the chasm.
  const pos: number[] = [],
    uv: number[] = []
  for (let j = 0; j < 21; j++) {
    const theta = j * 2.399,
      dist = 14 + random() * 76
    let x = Math.cos(theta) * dist,
      z = Math.sin(theta) * dist,
      y = -34 - random() * 15
    const count = 5 + Math.floor(random() * 9),
      bearing = theta + random() * 1.4
    for (let k = 0; k < count; k++) {
      const a = bearing + (random() - 0.5) * 1.45,
        len = 2 + random() * 5,
        w = 0.1 + random() * 0.18
      const nx = x + Math.cos(a) * len,
        nz = z + Math.sin(a) * len,
        dx = -Math.sin(a) * w,
        dz = Math.cos(a) * w
      if (random() > 0.13) {
        pos.push(
          x - dx,
          y,
          z - dz,
          x + dx,
          y,
          z + dz,
          nx - dx,
          y,
          nz - dz,
          x + dx,
          y,
          z + dz,
          nx + dx,
          y,
          nz + dz,
          nx - dx,
          y,
          nz - dz
        )
        uv.push(0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0)
      }
      x = nx
      z = nz
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  const cracks = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: { t: time },
      vertexShader: `varying vec2 u;varying float depth;void main(){u=uv;vec4 p=modelViewMatrix*vec4(position,1.);depth=-p.z;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying vec2 u;varying float depth;uniform float t;void main(){float edge=pow(max(0.,1.-abs(u.y*2.-1.)),1.7);float ember=.74+.20*sin(u.x*7.+t*.57);gl_FragColor=vec4(vec3(.24,.028,.011)*ember,edge*exp(-depth*.012));}`
    })
  )
  cracks.renderOrder = -7
  parent.add(cracks)
  const voidBed = new T.Mesh(
    new T.PlaneGeometry(380, 380),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { t: time },
      vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 w;uniform float t;${noise}void main(){float n=fb(w.xz*.049+vec2(t*.004,0.));gl_FragColor=vec4(mix(vec3(.0015,.00182,.00335),vec3(.00605,.00212,.00368),n),1.);}`
    })
  )
  voidBed.position.y = -57
  voidBed.rotation.x = -Math.PI / 2
  parent.add(voidBed)
  return time
}
export function anchorMonuments(
  fixed: T.Group,
  chain: (g: T.Group, a: T.Vector3, b: T.Vector3, sag: number, n: number) => void
) {
  for (const [x, z, h, tilt] of [
    [-15, -7, 6.3, -0.12],
    [16, -13, 9.0, 0.1],
    [-21, -29, 13, -0.09],
    [20, 6, 3.7, 0.08],
    [-18, 15, 5.2, -0.14]
  ]) {
    const stone = group(fixed)
    stone.position.set(x, -4, z)
    stone.rotation.z = tilt
    stone.rotation.y = x * 0.049
    shell(
      stone,
      [
        [-12, 0.88, 0.66],
        [-1, 1.04, 0.81],
        [0, 1.03, 0.8],
        [h - 0.36, 0.96, 0.69],
        [h, 0.7, 0.52]
      ],
      4,
      0x151b24,
      0,
      0,
      0,
      false,
      Math.PI / 4
    )
    const metal = 0x675235,
      front = 0.57
    box(stone, 0, h * 0.54, front, 0.76, h * 0.65, 0.071, 0x202124)
    for (const sign of [-1, 1]) {
      rod(
        stone,
        [sign * 0.34, h * 0.22, front + 0.053],
        [sign * 0.34, h * 0.84, front + 0.053],
        0.021,
        metal
      )
      rod(
        stone,
        [0, h * 0.69, front + 0.08],
        [sign * 0.2, h * 0.62, front + 0.08],
        0.028,
        0x9c7040,
        true
      )
      rod(
        stone,
        [sign * 0.2, h * 0.62, front + 0.08],
        [0, h * 0.48, front + 0.08],
        0.028,
        0x9c7040,
        true
      )
    }
    const socket = group(fixed)
    socket.position.set(x, -2 + h * 0.55, z + 1.08)
    socket.rotation.z = tilt * 0.7
    socket.rotation.y = x * 0.04
    ring(socket, 0, 0, 0, 0.76, 0.145, 0x292e34, 'xy', false, 30)
    ring(socket, 0, 0, 0.073, 0.79, 0.045, 0x907447, 'xy', false, 32)
    rod(socket, [-1.03, 0, -0.05], [1.03, 0, -0.05], 0.098, metal)
    const end = new T.Vector3(x, -2 + h * 0.55 - 0.64, z + 1.1),
      start = new T.Vector3(Math.sign(x) * 7.3, -0.36, z > 0 ? 5.0 : -3.8)
    chain(fixed, start, end, 1.8 + Math.abs(z) * 0.065, Math.round(start.distanceTo(end) * 2.25))
  }
}
