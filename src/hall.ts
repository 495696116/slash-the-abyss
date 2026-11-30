import * as T from 'three'
type Vertex = { p: T.Vector3; n: T.Vector3; uv: T.Vector2 }
type Patch = { p: number[]; n: number[]; uv: number[] }
const patch = (): Patch => ({ p: [], n: [], uv: [] })
const interpolate = (a: Vertex, b: Vertex, t: number): Vertex => ({
  p: a.p.clone().lerp(b.p, t),
  n: a.n.clone().lerp(b.n, t).normalize(),
  uv: a.uv.clone().lerp(b.uv, t)
})
function split(vertices: Vertex[], axis: 'x' | 'y' | 'z', edge: number, sign: number) {
  const inside: Vertex[] = [],
    outside: Vertex[] = []
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length],
      da = sign * (a.p[axis] - edge),
      db = sign * (b.p[axis] - edge)
    ;(da >= 0 ? inside : outside).push(a)
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const cut = interpolate(a, b, da / (da - db))
      inside.push(cut)
      outside.push(cut)
    }
  }
  return { inside, outside }
}
function add(p: Patch, poly: Vertex[]) {
  for (let j = 1; j + 1 < poly.length; j++)
    for (const v of [poly[0], poly[j], poly[j + 1]]) {
      p.p.push(v.p.x, v.p.y, v.p.z)
      p.n.push(v.n.x, v.n.y, v.n.z)
      p.uv.push(v.uv.x, v.uv.y)
    }
}
function geometry(p: Patch) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p.p, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(p.n, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(p.uv, 2))
  g.computeBoundingSphere()
  return g
}

function latticeWindows(clock: T.IUniform<number>) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = []
  // The scan's paper recesses are at z ≈ .36. The carved posts project to .40–.43.
  for (const side of [-1, 1]) for (const [inner, outer] of [[.317, .468], [.536, .69]]) {
    const left = Math.min(side * inner, side * outer), right = Math.max(side * inner, side * outer)
    const base = positions.length / 3
    positions.push(left,-.429,.389, right,-.429,.389, right,-.191,.389, left,-.191,.389)
    uv.push(0,0, 1,0, 1,1, 0,1)
    indices.push(base,base+1,base+2, base,base+2,base+3)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const material = new T.ShaderMaterial({
    uniforms: { clock },
    vertexShader: `varying vec2 st;varying float bay;
      void main(){st=uv;bay=position.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 st;varying float bay;uniform float clock;
      float opening(float p,float width){
        float edge=abs(fract(p+.5)-.5), aa=min(.20,max(.012,fwidth(p)));
        return smoothstep(width-aa,width+aa,edge);
      }
      float hash(vec2 p){return fract(sin(dot(p,vec2(47.31,89.17)))*19361.71);}
      float fiber(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        float border=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
        float upper=smoothstep(.65,.69,st.y);
        float pane=opening(st.x*3.,.065)*opening(st.y*3.,.050);
        pane*=mix(1.,opening(st.x*6.,.083)*opening(st.y*6.,.077),upper);
        float rebate=smoothstep(.012,.034,border);
        float pulp=.63*fiber(st*vec2(22.,57.)+bay)+.37*fiber(st*vec2(93.,36.));
        float wick=exp(-length((st-vec2(.40+.14*sin(bay*13.),.30))*vec2(3.5,2.6)));
        float shade=smoothstep(0.,.20,border)*(.82+.18*opening(st.x*3.+.09,.17));
        float flame=.97+.020*sin(clock*2.3+bay*14.)+.010*sin(clock*5.2);
        vec3 paper=(vec3(.172,.114,.062)+vec3(.40,.265,.127)*wick)
          *(.64+.25*shade+.24*pulp)*flame;
        float bevel=opening(st.x*3.-.052,.063)*opening(st.y*3.+.042,.052);
        vec3 wood=vec3(.035,.023,.016)*(.74+.35*pulp+.72*wick)+vec3(.023,.013,.006)*bevel;
        gl_FragColor=vec4(mix(wood,paper,pane*rebate),1.);
      }`
  })
  const windows = new T.Mesh(geometry, material)
  windows.name = '镇渊殿木格纸窗'
  return windows
}

// Model-space frame of the painted red leaves in P03. Cut crossing triangles and interpolate
// their UVs so both working hinges retain the relief and paint from the delivered hall.
export function rigHall(model: T.Object3D, clock: T.IUniform<number>) {
  const leaves = [new T.Group(), new T.Group()],
    body = patch(),
    doors = [patch(), patch()]
  const bounds: [axis: 'x' | 'y' | 'z', edge: number, sign: number][] = [
    ['x', -0.222, 1],
    ['x', 0.224, -1],
    ['y', -0.527, 1],
    ['y', -0.168, -1],
    ['z', 0.302, 1],
    ['z', 0.403, -1]
  ]
  const mesh = model.getObjectByProperty('isMesh', true) as
    | T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
    | undefined
  if (!mesh) return leaves
  const geo = mesh.geometry,
    pa = geo.getAttribute('position'),
    no = geo.getAttribute('normal'),
    uv = geo.getAttribute('uv'),
    ix = geo.index
  const opening: typeof bounds = [
    ['x', -0.216, 1],
    ['x', 0.216, -1],
    ['y', -0.522, 1],
    ['y', -0.171, -1],
    ['z', -0.48, 1],
    ['z', 0.3021, -1]
  ]
  function keepShell(polygon: Vertex[]) {
    if (opening.some(([axis, e, side]) => polygon.every((v) => side * (v.p[axis] - e) < 0))) {
      add(body, polygon)
      return
    }
    let part = polygon
    for (const [axis, e, side] of opening) {
      const cut = split(part, axis, e, side)
      add(body, cut.outside)
      part = cut.inside
      if (!part.length) break
    }
  }
  for (let i = 0; i < (ix?.count ?? pa.count); i += 3) {
    const poly: Vertex[] = []
    for (let k = 0; k < 3; k++) {
      const n = ix?.getX(i + k) ?? i + k
      poly.push({
        p: new T.Vector3().fromBufferAttribute(pa, n),
        n: new T.Vector3().fromBufferAttribute(no, n),
        uv: new T.Vector2(uv.getX(n), uv.getY(n))
      })
    }
    if (bounds.some(([axis, edge, sign]) => poly.every((v) => sign * (v.p[axis] - edge) < 0))) {
      keepShell(poly)
      continue
    }
    let remaining = poly
    for (const [axis, edge, sign] of bounds) {
      const cut = split(remaining, axis, edge, sign)
      keepShell(cut.outside)
      remaining = cut.inside
      if (!remaining.length) break
    }
    if (remaining.length) {
      const halves = split(remaining, 'x', -0.001, 1)
      add(doors[0], halves.outside)
      add(doors[1], halves.inside)
    }
  }
  mesh.geometry = geometry(body)
  mesh.add(latticeWindows(clock))
  for (let i = 0; i < 2; i++) {
    const hinge = leaves[i],
      x = i === 0 ? -0.222 : 0.224
    hinge.position.set(x, 0, 0.362)
    const g = geometry(doors[i])
    g.translate(-x, 0, -0.362)
    const leaf = new T.Mesh(g, mesh.material.clone())
    leaf.material.side = T.DoubleSide
    hinge.add(leaf)
    mesh.add(hinge)
  }
  const wall = new T.MeshStandardMaterial({
    color: 0x393332,
    emissive: 0x59422b,
    emissiveIntensity: 0.19,
    roughness: 0.84,
    metalness: 0.06
  })
  function jamb(x: number, y: number, w: number, h: number) {
    const side = new T.Mesh(new T.BoxGeometry(w, h, 0.87), wall)
    side.position.set(x, y, -0.11)
    mesh!.add(side)
  }
  jamb(-0.227, -0.347, 0.02, 0.362)
  jamb(0.227, -0.347, 0.02, 0.362)
  jamb(0, -0.531, 0.457, 0.018)
  jamb(0, -0.162, 0.457, 0.018)
  const ribs = new T.MeshStandardMaterial({
    color: 0x3a2c27,
    emissive: 0x503b29,
    emissiveIntensity: 0.17,
    roughness: 0.85
  })
  for (const [i, z] of [-0.115, -0.34, -0.48].entries()) {
    const w = 0.193 - i * 0.012,
      h = 0.145 - i * 0.009
    for (const sign of [-1, 1]) {
      const post = new T.Mesh(new T.BoxGeometry(0.016, 0.334, 0.029), ribs)
      post.position.set(w * sign, -0.35, z)
      mesh.add(post)
    }
    const lintel = new T.Mesh(new T.BoxGeometry(w * 2 + 0.025, 0.015, 0.029), ribs)
    lintel.position.set(0, -0.347 + h, z)
    mesh.add(lintel)
    const sill = new T.Mesh(new T.BoxGeometry(w * 2, 0.011, 0.036), ribs)
    sill.position.set(0, -0.347 - h, z)
    mesh.add(sill)
  }
  const rear = new T.Mesh(
    new T.PlaneGeometry(0.44, 0.35),
    new T.ShaderMaterial({
      vertexShader:
        'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 st;void main(){vec2 d=(st-vec2(.43,.51))*vec2(1.65,1.);float halo=exp(-dot(d,d)*22.);gl_FragColor=vec4(vec3(.029,.024,.023)+vec3(.26,.132,.052)*halo,1.);}'
    })
  )
  rear.position.set(0, -0.347, -0.52)
  mesh.add(rear)
  const haze = new T.ShaderMaterial({
    uniforms: { clock, eye: { value: new T.Vector3() } },
    side: T.FrontSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 surface;void main(){surface=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 surface;uniform vec3 eye;uniform float clock;
    float hash(vec3 p){return fract(sin(dot(p,vec3(91.77,153.81,52.11)))*41975.19);}
    float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z);}
    void main(){vec3 ray=normalize(surface-eye);vec3 inv=1./(ray+vec3(.000001));vec3 a=(-vec3(.219,.179,.405)-eye)*inv,b=(vec3(.219,.179,.405)-eye)*inv;
      float nearT=max(0.,max(max(min(a.x,b.x),min(a.y,b.y)),min(a.z,b.z))),farT=min(min(max(a.x,b.x),max(a.y,b.y)),max(a.z,b.z));
      if(nearT>=farT)discard;float stepSize=(farT-nearT)/20.,trans=1.;vec3 scatter=vec3(0.);
      for(int i=0;i<20;i++){vec3 p=eye+ray*(nearT+(float(i)+.5)*stepSize);float deep=clamp(.5-p.z/.81,0.,1.);
        vec3 drift=p*vec3(10.,15.,7.)+vec3(clock*.09,-clock*.13,clock*.027);
        float d=.17+.70*noise(drift)+.28*noise(drift*2.33);float slant=p.x+.57*p.y-.105*p.z;
        float shafts=exp(-pow((slant-.025)*30.,2.))+.64*exp(-pow((slant+.079)*49.,2.))+.32*exp(-pow((slant-.133)*39.,2.));
        float glow=exp(-length((p.xy-vec2(.053,.054))*vec2(7.,5.)))*(.32+.83*deep);
        vec3 light=vec3(.023,.022,.021)+vec3(.072,.045,.026)*deep+vec3(.26,.142,.058)*glow+vec3(.58,.34,.16)*shafts*(.34+.66*deep);
        float alpha=1.-exp(-stepSize*d*(1.52+1.32*deep));scatter+=trans*alpha*light;trans*=1.-alpha;}
      float op=1.-trans;gl_FragColor=vec4(scatter/max(.001,op),op);}`
  })
  const volume = new T.Mesh(new T.BoxGeometry(0.438, 0.358, 0.81), haze)
  volume.position.set(0, -0.347, -0.107)
  volume.renderOrder = 2
  const eye = haze.uniforms.eye.value as T.Vector3
  volume.onBeforeRender = (_r, _scene, camera) => {
    volume.worldToLocal(camera.getWorldPosition(eye))
  }
  mesh.add(volume)
  const points: number[] = []
  for (let i = 0; i < 124; i++) {
    const f = (n: number) => {
      const h = Math.sin(i * 93.75 + n * 31.3) * 74538.12
      return h - Math.floor(h)
    }
    points.push((f(1) - 0.5) * 0.388, f(2) * 0.32, (f(3) - 0.5) * 0.68)
  }
  const dust = new T.BufferGeometry()
  dust.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const sparks = new T.Points(
    dust,
    new T.ShaderMaterial({
      uniforms: { clock },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform float clock;varying float glow;void main(){vec3 p=position;float f=fract(position.y*17.+position.x*63.);p.y=mod(p.y+clock*(.012+.012*f),.32)-.16;p.x+=sin(clock*.7+f*23.)*.008;glow=sin((p.y+.16)/.32*3.14159)*(.35+.65*f);vec4 m=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp(44./max(1.,-m.z),1.,3.3);gl_Position=projectionMatrix*m;}`,
      fragmentShader: `varying float glow;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.63,.39,.17,glow*(1.-smoothstep(.05,1.,d)));}`
    })
  )
  sparks.position.copy(volume.position)
  sparks.renderOrder = 3
  mesh.add(sparks)
  return leaves
}
