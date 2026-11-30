import * as T from 'three'

// Each face carries its own finish, including the silver bevels and gold inlay.
const steel = 0,
  edge = 1,
  fuller = 2,
  bronze = 3,
  gold = 4,
  leather = 5,
  inscription = 6,
  aura = 7
type Vertex = [number, number, number]
type Outline = [number, number][]

export function judgmentSword() {
  const positions: number[] = [],
    finishes: number[] = []
  function triangle(a: Vertex, b: Vertex, c: Vertex, finish: number) {
    positions.push(...a, ...b, ...c)
    finishes.push(finish, finish, finish)
  }
  function quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, finish: number) {
    triangle(a, b, c, finish)
    triangle(a, c, d, finish)
  }
  // The hollow ground and the polished cutting planes follow the entire blade to a reinforced point.
  const sections = [
    [-1.0, 0.002, 0.002],
    [-0.82, 0.06, 0.03],
    [-0.65, 0.089, 0.04],
    [0.12, 0.112, 0.049],
    [0.27, 0.127, 0.053],
    [0.35, 0.128, 0.055],
    [0.42, 0.105, 0.055]
  ]
  const profile = [
    [-1, 0],
    [-0.7, 0.66],
    [-0.27, 1],
    [-0.16, 0.53],
    [0, 0.48],
    [0.16, 0.53],
    [0.27, 1],
    [0.7, 0.66],
    [1, 0]
  ]
  const finishesAcrossBlade = [edge, steel, bronze, fuller, fuller, bronze, steel, edge]
  for (const side of [-1, 1]) {
    const vertex = (i: number, j: number): Vertex => [
      sections[i][1] * profile[j][0],
      sections[i][0],
      side * sections[i][2] * profile[j][1]
    ]
    for (let i = 1; i < sections.length; i++)
      for (let j = 1; j < profile.length; j++)
        quad(
          vertex(i - 1, j - 1),
          vertex(i - 1, j),
          vertex(i, j),
          vertex(i, j - 1),
          finishesAcrossBlade[j - 1]
        )
    for (let i = 1; i < sections.length; i++) {
      const [y, w] = sections[i],
        [py, pw] = sections[i - 1]
      quad(
        [side * pw, py, 0],
        [side * w, y, 0],
        [side * (w + 0.012), y, 0],
        [side * (pw + 0.007), py, 0],
        aura
      )
    }
  }
  function relief(points: Outline, halfDepth: number, face: number, bevel: number) {
    const contour = points.map(([x, y]) => new T.Vector2(x, y))
    const center = contour.reduce((a, v) => a.add(v), new T.Vector2()).multiplyScalar(1 / contour.length)
    const triangles = T.ShapeUtils.triangulateShape(contour, [])
    const rim = (i: number, side: number, inset: number): Vertex => [
      center.x + (points[i][0] - center.x) * (1 - inset),
      center.y + (points[i][1] - center.y) * (1 - inset),
      side * halfDepth * (inset ? 1 : 0.65)
    ]
    for (const side of [-1, 1]) {
      for (const [a, b, c] of triangles)
        triangle(rim(a, side, 0.12), rim(b, side, 0.12), rim(c, side, 0.12), face)
      for (let i = 0; i < points.length; i++) {
        const j = (i + 1) % points.length
        quad(rim(i, side, 0), rim(j, side, 0), rim(j, side, 0.12), rim(i, side, 0.12), bevel)
        if (side === 1) quad(rim(i, 1, 0), rim(j, 1, 0), rim(j, -1, 0), rim(i, -1, 0), bronze)
      }
    }
  }
  // Upswept quillons, recessed scrollwork and a stepped swallow-mouth collar.
  const wing: Outline = [
    [0.018, 0.408],
    [0.09, 0.448],
    [0.16, 0.459],
    [0.223, 0.5],
    [0.29, 0.574],
    [0.282, 0.497],
    [0.257, 0.445],
    [0.19, 0.401],
    [0.128, 0.389],
    [0.085, 0.352],
    [0.045, 0.315]
  ]
  for (const side of [-1, 1]) {
    relief(
      wing.map(([x, y]) => [side * x, y]),
      0.056,
      bronze,
      gold
    )
    const scroll: Outline = [
      [0.085, 0.403],
      [0.15, 0.425],
      [0.2, 0.442],
      [0.245, 0.485],
      [0.213, 0.461],
      [0.228, 0.482],
      [0.198, 0.461],
      [0.172, 0.453],
      [0.179, 0.461],
      [0.147, 0.444],
      [0.104, 0.431]
    ]
    relief(
      scroll.map(([x, y]) => [side * x, y]),
      0.061,
      gold,
      bronze
    )
  }
  relief(
    [
      [-0.111, 0.42],
      [-0.083, 0.457],
      [0, 0.494],
      [0.083, 0.457],
      [0.111, 0.42],
      [0.074, 0.369],
      [0, 0.283],
      [-0.074, 0.369]
    ],
    0.067,
    bronze,
    gold
  )
  relief(
    [
      [-0.052, 0.406],
      [0, 0.459],
      [0.052, 0.406],
      [0, 0.324]
    ],
    0.078,
    fuller,
    gold
  )
  relief(
    [
      [-0.023, 0.406],
      [0, 0.432],
      [0.023, 0.406],
      [0, 0.355]
    ],
    0.085,
    inscription,
    gold
  )

  function grip(y: number, top: number, r: number, topR: number, finish: number) {
    const v = (i: number, h: number, radius: number): Vertex => [
      Math.cos((i * Math.PI) / 8) * radius,
      h,
      Math.sin((i * Math.PI) / 8) * radius * 0.83
    ]
    for (let i = 0; i < 16; i++)
      quad(v(i, y, r), v(i + 1, y, r), v(i + 1, top, topR), v(i, top, topR), finish)
  }
  grip(0.453, 0.71, 0.042, 0.032, leather)
  for (let i = 0; i < 8; i++)
    grip(0.458 + i * 0.032, 0.469 + i * 0.032, 0.044 - i * 0.001, 0.042 - i * 0.001, i % 3 ? bronze : gold)
  grip(0.704, 0.738, 0.041, 0.053, gold)
  function torus(radius: number, tube: number, y: number, tilt: number, finish: number) {
    const ring = new T.TorusGeometry(radius, tube, 6, 40).rotateX(tilt).translate(0, y, 0)
    const attr = ring.getAttribute('position'),
      index = ring.getIndex()!
    const pt = (i: number): Vertex => [attr.getX(i), attr.getY(i), attr.getZ(i)]
    for (let i = 0; i < index.count; i += 3)
      triangle(pt(index.getX(i)), pt(index.getX(i + 1)), pt(index.getX(i + 2)), finish)
    ring.dispose()
  }
  torus(0.051, 0.012, 0.782, 0, gold)
  torus(0.151, 0.004, 0.242, 1.35, inscription)
  torus(0.137, 0.003, 0.21, 1.76, bronze)
  // Inlaid seal marks alternate down both faces of the dark fuller.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const y = 0.201 - i * 0.113,
        z = side * (0.029 - i * 0.0008),
        w = 0.014 - i * 0.00055
      quad([-w, y, z], [0, y - 0.014, z], [0, y - 0.022, z], [-w, y - 0.008, z], inscription)
      quad([0, y - 0.024, z], [w, y - 0.011, z], [w, y - 0.019, z], [0, y - 0.032, z], inscription)
      quad([-0.002, y - 0.014, z], [0.002, y - 0.014, z], [0.002, y - 0.046, z], [-0.002, y - 0.046, z], gold)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('finish', new T.Float32BufferAttribute(finishes, 1))
  geo.computeVertexNormals()
  return geo
}

// Preserve linear scene colours below 1, then roll off toward 2.32 without shifting hue.
export const bladeRadiance = `
  vec3 bladeRadiance(vec3 light) {
    float peak=max(light.r,max(light.g,light.b));
    float excess=max(peak-1.,0.);
    float shoulder=1.+1.32*excess/(1.32+excess);
    return light*(min(peak,shoulder)/max(.00001,peak));
  }
`

export function judgmentSwordMaterial(
  age: T.IUniform<number>,
  tint = new T.Color(0xee922e),
  accent = new T.Color(0xffdc89)
) {
  const m = new T.MeshStandardMaterial({
    metalness: 0.85,
    roughness: 0.3,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: true
  })
  m.forceSinglePass = true
  m.onBeforeCompile = (shader) => {
    shader.uniforms.artAge = age
    shader.uniforms.temperTint = { value: tint }
    shader.uniforms.temperAccent = { value: accent }
    shader.vertexShader =
      'attribute float finish; varying float temper; varying vec3 bladeP;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntemper=finish;bladeP=position;'
      )
    shader.fragmentShader =
      bladeRadiance +
      'uniform float artAge; uniform vec3 temperTint,temperAccent; varying float temper; varying vec3 bladeP;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        float grain=.5+.5*sin(118.*bladeP.y+46.*bladeP.x+3.*sin(14.*bladeP.y));
        float fold=.5+.5*cos(88.*bladeP.x+bladeP.y*12.+2.7*sin(bladeP.y*15.));
        float patina=.5+.5*sin(113.*bladeP.x+21.*bladeP.y)*cos(34.*bladeP.x-69.*bladeP.y);
        vec3 pigment=vec3(.105,.172,.207)*(.66+.30*fold+.14*grain);
        if(temper>.5) pigment=vec3(.50,.64,.70)*(.83+.17*grain);
        if(temper>1.5) pigment=vec3(.030,.051,.054);
        if(temper>2.5) pigment=mix(vec3(.078,.066,.046),vec3(.29,.140,.053),patina);
        if(temper>3.5) pigment=vec3(.62,.335,.095)*(.69+.31*patina);
        if(temper>4.5) pigment=vec3(.037,.023,.022)*(.75+.25*grain);
        if(temper>5.5) pigment=vec3(.72,.33,.066);
        if(temper>6.5) pigment=vec3(.43,.64,.77);
        diffuseColor.rgb*=pigment;
        float height=clamp((bladeP.y+1.)/1.81,0.,1.);
        float etch=.5+.5*sin(bladeP.y*103.+bladeP.x*71.+2.4*sin(bladeP.z*81.+bladeP.y*37.));
        float front=1.25*smoothstep(.70,1.,artAge)-.12;
        float remain=smoothstep(front-.045,front+.035,height+.11*(etch-.5));
        float ember=remain*(1.-smoothstep(.015,.095,height+.11*(etch-.5)-front));
        diffuseColor.a*=(temper>6.5?.44:.985)*remain;
        if(diffuseColor.a<.015) discard;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        roughnessFactor=temper<.5 ? .25+.15*fold : temper<1.5 ? .15+.06*grain :
          temper<2.5 ? .52 : temper<3.5 ? .37+.12*patina : temper<4.5 ? .25 : temper<5.5 ? .72 : .23;`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
        metalnessFactor=temper>4.5 && temper<5.5 ? .04 : temper>5.5 ? .38 : .86;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        float current=pow(.5+.5*cos(bladeP.y*19.-artAge*25.+fold*.65),4.);
        float spine=exp(-abs(bladeP.x)*56.)*step(bladeP.y,.40);
        totalEmissiveRadiance+=temperAccent*(.14+.86*current)*spine+ember*(temperTint*2.+vec3(.21,.13,.03));
        if(temper>6.5) totalEmissiveRadiance+=vec3(.63,.91,1.09)*(.74+.26*current);
        else if(temper>5.5) totalEmissiveRadiance+=mix(temperTint*1.60,temperAccent*2.8,current);
        else if(temper>2.5 && temper<4.5) totalEmissiveRadiance+=temperTint*(.16+.28*current)*(.48+.52*patina);
        else if(temper<1.5) totalEmissiveRadiance+=vec3(.060,.116,.152)*(.60+.35*fold);`
        )
        .replace(
          '#include <opaque_fragment>',
          'outgoingLight=bladeRadiance(outgoingLight);\n#include <opaque_fragment>'
        )
  }
  return m
}
