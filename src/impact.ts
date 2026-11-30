import * as T from 'three'
import type { Figure } from './figures'
import type { Effect } from './types'
import { randomStream } from './route'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const clamp = T.MathUtils.clamp

// Preserve hue through the HDR shoulder, with a 2.3 linear peak for blades.
export const bladeRadianceLimit = (rgb: string, shoulder = .8) => `
  float bladePeak=max(${rgb}.r,max(${rgb}.g,${rgb}.b));
  if(bladePeak>1.5) ${rgb}*=(1.5+${shoulder}*(1.-exp(-(bladePeak-1.5)/${shoulder})))/bladePeak;`

// Nearest contact on two finite cutting edges, including strikes near the pommel.
export function clashPoint(attacker?: Figure, defender?: Figure) {
  const b = defender?.gripMeasurement()
  if (!b) return null
  const start = v().fromArray(b.grip), edge = v().fromArray(b.tip).sub(start)
  const a = attacker?.gripMeasurement()
  if (!a) return start.addScaledVector(edge, .53)
  const from = v().fromArray(a.grip), cut = v().fromArray(a.tip).sub(from)
  const delta = from.clone().sub(start)
  const aa = cut.lengthSq(), bb = edge.lengthSq(), ab = cut.dot(edge)
  const da = delta.dot(cut), db = delta.dot(edge), det = aa * bb - ab * ab
  const along = det > 1e-8 ? clamp((ab * db - bb * da) / det, 0, 1) : 0
  const hit = clamp((db + ab * along) / Math.max(1e-8, bb), 0, 1)
  const other = clamp((ab * hit - da) / Math.max(1e-8, aa), 0, 1)
  return start.addScaledVector(edge, hit).lerp(from.addScaledVector(cut, other), .5)
}

function skinAnchor(mesh: T.SkinnedMesh, indices: number[], weights: number[]) {
  const vertex = v()
  return (out: T.Vector3) => {
    out.set(0, 0, 0)
    for (let i = 0; i < indices.length; i++)
      out.addScaledVector(mesh.getVertexPosition(indices[i], vertex), weights[i])
    return mesh.localToWorld(out)
  }
}

// Resolve only when the simulation publishes a contact. Raycast against posed skin,
// from the nearest point on the cutting edge through the defender's torso.
export function skinContact(effect: Effect, figures: Map<string, Figure>) {
  const target = figures.get(effect.owner),
    source = figures.get(effect.source || '')
  if (!target?.external) return null
  if (effect.type === 'bladeImpact') target.resolveBladeImpact(effect, source?.bladeTravel)
  target.root.updateMatrixWorld(true)
  const center = target.root.getWorldPosition(v()).add(v(0, 1.07, 0))
  const grip = source?.gripMeasurement()
  const from = grip
    ? new T.Line3(v().fromArray(grip.grip), v().fromArray(grip.tip)).closestPointToPoint(center, true, v())
    : center.clone().add(v(-Math.sin(effect.angle), 0.08, -Math.cos(effect.angle)))
  center.y = clamp(from.y, center.y - 0.32, center.y + 0.35)
  const outward = from.clone().sub(center)
  outward.y *= 0.27
  if (outward.lengthSq() < 0.001) outward.set(-Math.sin(effect.angle), 0, -Math.cos(effect.angle))
  outward.normalize()
  const ray = new T.Raycaster(center.clone().addScaledVector(outward, 1.8), outward.clone().negate(), 0, 2.3)
  const skin: T.SkinnedMesh[] = []
  target.external.traverse((n) => {
    if (n instanceof T.SkinnedMesh) {
      n.skeleton.update()
      skin.push(n)
    }
  })
  const hit = ray.intersectObjects(skin, false)[0]
  if (hit?.face && hit.barycoord) {
    const { a, b, c } = hit.face
    return { point: hit.point, skinned: true,
      follow: skinAnchor(hit.object as T.SkinnedMesh, [a, b, c], hit.barycoord.toArray()) }
  }
  // A bent or turning mocap torso can leave its capsule centre outside the skin.
  // Sample the actual deformed silhouette on the attacking side in that case.
  const expected = center.clone().addScaledVector(outward, 0.24),
    sample = v(),
    point = v()
  let best = Infinity
  let nearestMesh: T.SkinnedMesh | undefined, nearestVertex = 0
  for (const mesh of skin) {
    const count = mesh.geometry.getAttribute('position').count,
      stride = Math.max(1, Math.floor(count / 360))
    for (let i = 0; i < count; i += stride) {
      mesh.localToWorld(mesh.getVertexPosition(i, sample))
      const dist = sample.distanceToSquared(expected)
      if (dist < best) {
        best = dist
        nearestMesh = mesh
        nearestVertex = i
        point.copy(sample)
      }
    }
  }
  return nearestMesh ? { point, skinned: true, follow: skinAnchor(nearestMesh, [nearestVertex], [1]) }
    : { point: expected, skinned: false }
}

export function coatMaterial(mat: T.Material, flash: { value: number }, side: { value: T.Vector3 },
  frost: { value: number }, dashMist?: { value: number }) {
  if (!(mat instanceof T.MeshStandardMaterial)) return mat
  const copy = mat.clone()
  copy.onBeforeCompile = (sh) => {
    sh.uniforms.strikeFlash = flash
    sh.uniforms.strikeSide = side
    sh.uniforms.frostSheen = frost
    if (dashMist) sh.uniforms.dashMist = dashMist
    sh.fragmentShader =
      (dashMist ? 'uniform float dashMist;\n' : '') + 'uniform float strikeFlash,frostSheen; uniform vec3 strikeSide;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `vec3 coatNormal = transformNormalByInverseViewMatrix(normal, viewMatrix);
      float grazing = 1. - clamp(abs(dot(normal, geometryViewDir)), 0., 1.);
      float rim = pow(grazing, 2.9);
      float moon = smoothstep(-.14, .88, dot(coatNormal, normalize(vec3(.62, .70, -.47))));
      float lantern = smoothstep(-.08, .89, dot(coatNormal, normalize(vec3(-.83, -.48, .28))));
      outgoingLight *= mix(1.72, 2.62, smoothstep(-.8, .86, coatNormal.y));
      outgoingLight += rim * (vec3(.265, .415, .505) * moon + vec3(.248, .116, .047) * lantern);
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(.65,.89,1.05)+vec3(.11,.43,.69)*(.10+rim),frostSheen);
      float litSide = max(dot(coatNormal, normalize(strikeSide)), 0.);
      float glint = rim * smoothstep(.08, .80, litSide) * mix(.76, 1.15, metalnessFactor);
      outgoingLight += strikeFlash * strikeFlash * (vec3(3.7, 2.68, 1.53) * glint
        + vec3(.32, .135, .035) * pow(litSide, 6.) * (.22 + .78 * grazing));
      ${dashMist ? `if(dashMist>0.){
        float silk=pow(grazing,2.8);
        vec3 ink=outgoingLight*vec3(.83,.95,.98)+vec3(.003,.010,.014);
        vec3 jade=mix(vec3(.17,.39,.46),vec3(.63,1.04,1.12),silk);
        outgoingLight=mix(outgoingLight,ink+.64*jade*silk,dashMist);
      }` : ''}
      ${bladeRadianceLimit('outgoingLight', .75)}
      #include <opaque_fragment>`
      )
  }
  copy.customProgramCacheKey = () => dashMist ? 'zy-dual-rim-mist' : 'zy-dual-rim'
  return copy
}

export function edgeEmbers() {
  const rnd = randomStream(417),
    geo = new T.BufferGeometry(),
    xyz = []
  for (let i = 0; i < 24; i++) xyz.push(rnd(), rnd(), rnd())
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { clock: { value: 0 }, tint: { value: new T.Color() }, power: { value: 0 },
      tipAnchor: { value: v(0, 1, 0) }, travel: { value: v() } },
    vertexShader: `uniform float clock,power;uniform vec3 tipAnchor,travel;varying float alpha;void main(){
    float u=fract(position.x+clock*(2.4+position.z*2.));
    vec4 world=modelMatrix*vec4(tipAnchor*(.73+.27*position.y),1.);
    world.xyz-=travel*u*(1.1+position.x);
    world.xyz+=vec3((position.x-.5)*.16*u,u*(.17+.18*position.z)-.14*u*u,(position.y-.5)*.15*u);
    vec4 mv=viewMatrix*world;gl_Position=projectionMatrix*mv;gl_PointSize=clamp((15.+12.*position.x)/-mv.z,1.,4.);
    alpha=(1.-u)*power;}`,
    fragmentShader: `uniform vec3 tint;varying float alpha;void main(){vec2 p=abs(gl_PointCoord-.5);
    float star=1.-smoothstep(.04,.5,p.x+p.y);gl_FragColor=vec4(tint*2.1,star*alpha);}`
  })
  const points = new T.Points(geo, m)
  points.frustumCulled = false
  return points
}

export function metalBurst(effect: Effect, localTangent: T.Vector3) {
  const count = effect.emphasis ? 36 : 29,
    rnd = randomStream(effect.id * 739 + 19)
  const velocities: number[] = [],
    vertices: number[] = [],
    seeds: number[] = []
  const rotate = new T.Quaternion().setFromUnitVectors(v(1, 0, 0), localTangent)
  for (let i = 0; i < count; i++) {
    const angle = rnd() * Math.PI * 2
    // A narrow spray follows the measured blade tip. Shorter splinters open the cone.
    const spread = (i % 4 === 0 ? .64 : .24) * Math.sqrt(rnd())
    const velocity = v(1, spread * Math.cos(angle), spread * Math.sin(angle))
      .normalize().applyQuaternion(rotate).multiplyScalar(5.4 + rnd() * 8.7)
    const seed = rnd()
    for (const [x, y] of [
      [0, 0],
      [0.78, -1],
      [1, 0],
      [0, 0],
      [1, 0],
      [0.78, 1]
    ]) {
      vertices.push(x, y, 0)
      velocities.push(...velocity.toArray())
      seeds.push(seed)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('velocity', new T.Float32BufferAttribute(velocities, 3))
  geo.setAttribute('seed', new T.Float32BufferAttribute(seeds, 1))
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: { clock: { value: 0 }, age: { value: 0 } },
    vertexShader: `attribute vec3 velocity;attribute float seed;uniform float age;
    varying float lum,alpha;void main(){float end=min(age*.53+.007,.46);float tail=max(0.,end-(.034+.083*seed));
    float u=mix(tail,end,position.x);vec3 pt=velocity*u*(1.-.62*u);pt.y-=4.9*u*u;
    vec4 mv=modelViewMatrix*vec4(pt,1.);vec2 d=(mat3(modelViewMatrix)*(velocity*(1.-1.24*u)-vec3(0.,9.8*u,0.))).xy;
    mv.xy+=normalize(vec2(-d.y,d.x)+vec2(.0001))*(.003+.012*seed*seed)*(1.-age)*position.y;
    gl_Position=projectionMatrix*mv;lum=position.x+.15*seed;alpha=(1.-smoothstep(.23+seed*.24,.67+seed*.28,age));}`,
    fragmentShader: `varying float lum,alpha;void main(){gl_FragColor=vec4(mix(vec3(.87,.19,.019),vec3(2.16,1.51,.53),min(1.,lum)),alpha);}`
  })
  const mesh = new T.Mesh(geo, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 8
  mesh.name = 'metalSparks'
  return { mesh, count }
}
const glyphs = '0123456789一闪断金破势弹反！ '
function glyphAtlas() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 192
  const c = cv.getContext('2d')!
  c.font = 'italic 700 49px "Kaiti SC","STKaiti",Georgia,serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.strokeStyle = '#32201a'
  c.fillStyle = '#ffe6ba'
  c.lineWidth = 3
  for (let i = 0; i < glyphs.length; i++) {
    const x = (i % 8) * 64 + 30, y = Math.floor(i / 8) * 64 + 32
    c.strokeText(glyphs[i], x, y)
    c.fillText(glyphs[i], x, y)
  }
  const map = new T.CanvasTexture(cv)
  map.colorSpace = T.SRGBColorSpace
  return map
}
const numbersAndSeals = glyphAtlas()
export function hitText(e: Effect) {
  const text =
    e.emphasis === 'execute'
      ? '一闪断金！'
      : e.emphasis === 'break'
        ? '破势！'
        : e.emphasis === 'parry'
          ? '弹反！'
          : ''
  const label = (text + (e.damage ? String(e.damage) : '')).slice(0, 12)
  const cells = new Float32Array(12)
  for (let i = 0; i < label.length; i++) cells[i] = glyphs.indexOf(label[i])
  const m = new T.SpriteMaterial({ map: numbersAndSeals, transparent: true, depthWrite: false, toneMapped: false })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.cells = { value: cells }
    sh.uniforms.letters = { value: label.length }
    sh.fragmentShader = 'uniform float cells[12],letters;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `float cursor=clamp(vMapUv.x,0.,.99999)*letters;float cell=cells[int(floor(cursor))];
       vec2 atlasUV=(vec2(mod(cell,8.),2.-floor(cell/8.))+vec2(fract(cursor),vMapUv.y))/vec2(8.,3.);
       diffuseColor*=texture2D(map,atlasUV);`)
  }
  m.customProgramCacheKey = () => 'duel-glyph-atlas'
  const sprite = new T.Sprite(m)
  sprite.scale.set(label.length * (text ? .235 : .16), text ? .35 : .26, 1)
  sprite.renderOrder = 10
  return sprite
}

export function bladeMaterial(source: T.MeshStandardMaterial, blade: boolean) {
  const m = source.clone()
  if (blade) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader =
        'varying float edgeHeat;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nedgeHeat=smoothstep(-.18,-.06,position.y);'
        )
      sh.fragmentShader =
        'varying float edgeHeat;\n' +
        sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=.04+.96*edgeHeat;'
        )
    }
    m.customProgramCacheKey = () => 'zy-edge-heat'
  }
  return m
}
