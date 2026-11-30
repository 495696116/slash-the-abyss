import * as T from 'three'
import type { Figure } from './figures'
import type { Effect } from './types'
import { randomStream } from './route'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const clamp = T.MathUtils.clamp

// Resolve only when the simulation publishes a contact. Raycast against posed skin,
// from the nearest point on the cutting edge through the defender's torso.
export function skinContact(effect: Effect, figures: Map<string, Figure>) {
  const target = figures.get(effect.owner),
    source = figures.get(effect.source || '')
  if (!target?.external) return null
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
  if (hit) return { point: hit.point, skinned: true }
  // A bent or turning mocap torso can leave its capsule centre outside the skin.
  // Sample the actual deformed silhouette on the attacking side in that case.
  const expected = center.clone().addScaledVector(outward, 0.24),
    sample = v(),
    point = v()
  let best = Infinity
  for (const mesh of skin) {
    const count = mesh.geometry.getAttribute('position').count,
      stride = Math.max(1, Math.floor(count / 360))
    for (let i = 0; i < count; i += stride) {
      mesh.localToWorld(mesh.getVertexPosition(i, sample))
      const dist = sample.distanceToSquared(expected)
      if (dist < best) {
        best = dist
        point.copy(sample)
      }
    }
  }
  return { point: Number.isFinite(best) ? point : expected, skinned: Number.isFinite(best) }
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
        `float rim=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),3.4);
      float litSide=max(dot(normalize(normal),normalize(mat3(viewMatrix)*strikeSide)),0.);
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(.65,.89,1.05)+vec3(.11,.43,.69)*(.10+rim),frostSheen);
      outgoingLight+=strikeFlash*(vec3(1.5,.76,.24)*rim*(.27+.73*litSide)
        +vec3(.40,.17,.035)*pow(litSide,5.)*(.16+.84*diffuseColor.rgb));
      ${dashMist ? `if(dashMist>0.){
        float silk=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),2.8);
        vec3 ink=outgoingLight*vec3(.83,.95,.98)+vec3(.003,.010,.014);
        vec3 jade=mix(vec3(.17,.39,.46),vec3(.63,1.04,1.12),silk);
        outgoingLight=mix(outgoingLight,ink+.64*jade*silk,dashMist);
        outgoingLight*=min(1.,2.3/max(.001,max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b))));
      }` : ''}
      #include <opaque_fragment>`
      )
  }
  copy.customProgramCacheKey = () => dashMist ? 'zy-rim-impact-mist' : 'zy-rim-impact-v3'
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
    uniforms: { clock: { value: 0 }, tint: { value: new T.Color() }, power: { value: 0 } },
    vertexShader: `uniform float clock,power;varying float alpha;void main(){
    float u=fract(position.x+clock*(.72+position.z*.5));
    vec4 world=modelMatrix*vec4((position.y-.5)*.034,.18+position.z*.76,0.,1.);
    world.xyz+=vec3((position.x-.5)*.13*u,u*u*.47,(position.y-.5)*.12*u);
    vec4 mv=viewMatrix*world;gl_Position=projectionMatrix*mv;gl_PointSize=clamp(17./-mv.z,1.,3.5);
    alpha=(1.-u)*power;}`,
    fragmentShader: `uniform vec3 tint;varying float alpha;void main(){gl_FragColor=vec4(tint*1.8,(1.-smoothstep(.08,.49,length(gl_PointCoord-.5)))*alpha);}`
  })
  const points = new T.Points(geo, m)
  points.frustumCulled = false
  return points
}

export function metalBurst(effect: Effect) {
  const count = effect.emphasis ? 36 : 29,
    rnd = randomStream(effect.id * 739 + 19)
  const velocities: number[] = [],
    vertices: number[] = [],
    seeds: number[] = []
  for (let i = 0; i < count; i++) {
    const angle = rnd() * Math.PI * 2,
      rise = (rnd() - 0.36) * 2
    const tangent = effect.cut === 2 ? -1 : 1
    const velocity = v(tangent * (0.58 + Math.cos(angle) * 0.86), rise * 0.7 + 0.24, Math.sin(angle) * 0.62)
      .normalize()
      .multiplyScalar(3.8 + rnd() * 9.1)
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
    varying float lum,alpha;void main(){float t=age*.63+.019;float end=min(t,.48);float tail=max(0.,end-(.019+.066*seed));
    float u=mix(tail,end,position.x);vec3 pt=velocity*u*(1.-.62*u);pt.y-=4.9*u*u;
    vec4 mv=modelViewMatrix*vec4(pt,1.);vec2 d=(mat3(modelViewMatrix)*(velocity*(1.-1.24*u)-vec3(0.,9.8*u,0.))).xy;
    mv.xy+=normalize(vec2(-d.y,d.x)+vec2(.0001))*(.003+.012*seed*seed)*(1.-age)*position.y;
    gl_Position=projectionMatrix*mv;lum=position.x+.15*seed;alpha=(1.-smoothstep(.23+seed*.24,.67+seed*.28,age));}`,
    fragmentShader: `varying float lum,alpha;void main(){gl_FragColor=vec4(mix(vec3(.94,.15,.013),vec3(1.96,1.29,.49),lum),alpha);}`
  })
  const mesh = new T.Mesh(geo, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 8
  mesh.name = 'metalSparks'
  return { mesh, count }
}
const glyphs = '0123456789一闪破势弹反！ '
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
      ? '一闪！'
      : e.emphasis === 'break'
        ? '破势！'
        : e.emphasis === 'parry'
          ? '弹反！'
          : ''
  const label = (text + (e.damage ? String(e.damage) : '')).slice(0, 10)
  const cells = new Float32Array(10)
  for (let i = 0; i < label.length; i++) cells[i] = glyphs.indexOf(label[i])
  const m = new T.SpriteMaterial({ map: numbersAndSeals, transparent: true, depthWrite: false, toneMapped: false })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.cells = { value: cells }
    sh.uniforms.letters = { value: label.length }
    sh.fragmentShader = 'uniform float cells[10],letters;\n' + sh.fragmentShader.replace('#include <map_fragment>',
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
