import * as T from 'three'
import type { Scenery } from './scenery'
const vertex = 'varying vec2 st;void main(){st=position.xy*.5+.5;gl_Position=vec4(position,1.);}'
const target = (depth = false) =>
  new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: depth,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter
  })
export class Film {
  private scene = new T.Scene()
  private camera = new T.Camera()
  private quad: T.Mesh
  private source = target(true)
  private bloom = [target(), target(), target()]
  private down: T.ShaderMaterial
  private finish: T.ShaderMaterial
  private halos = Array.from({ length: 8 }, () => new T.Vector4())
  private hiddenLabels: T.Sprite[] = []
  private cameraSpace = new T.Vector3()
  constructor() {
    this.source.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType)
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.down = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: vertex,
      uniforms: { src: { value: null }, delta: { value: new T.Vector2() }, cut: { value: 0 } },
      fragmentShader: `uniform sampler2D src;uniform vec2 delta;uniform float cut;varying vec2 st;
      void main(){vec3 c=texture2D(src,st).rgb*.25;
      c+=(texture2D(src,st+delta).rgb+texture2D(src,st-delta).rgb+texture2D(src,st+vec2(delta.x,-delta.y)).rgb+texture2D(src,st+vec2(-delta.x,delta.y)).rgb)*.1875;
      c=min(c,vec3(2.24));c*=mix(1.,smoothstep(.52,1.30,max(c.r,max(c.g,c.b))),cut);gl_FragColor=vec4(c,1.);}`
    })
    this.finish = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
      vertexShader: vertex,
      uniforms: {
        src: { value: this.source.texture },
        depths: { value: this.source.depthTexture },
        b1: { value: this.bloom[0].texture },
        b2: { value: this.bloom[1].texture },
        b3: { value: this.bloom[2].texture },
        px: { value: new T.Vector2() },
        invVP: { value: new T.Matrix4() },
        lamps: { value: this.halos },
        nearFar: { value: new T.Vector2() },
        pixelAngle: { value: 0 },
        clock: { value: 0 },
        aspect: { value: 1 },
        impact: { value: new T.Vector4() },
        highlight: { value: 0 },
        lowHp: { value: 0 },
        cover: { value: 0 }
      },
      fragmentShader: `varying vec2 st;
      uniform sampler2D src,depths,b1,b2,b3;uniform vec2 px,nearFar;
      uniform float aspect,clock,highlight,lowHp,cover,pixelAngle;uniform mat4 invVP;uniform vec4 lamps[8],impact;
      float linearZ(float d){return nearFar.x*nearFar.y/(nearFar.y-d*(nearFar.y-nearFar.x));}
      float lumin(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      float edgeLuma(vec3 c){return sqrt(max(0.,lumin(c)));}
      float edgeAt(vec2 uv){return edgeLuma(texture2D(src,uv).rgb);}

      vec3 edgeSpan(vec2 uv, float m, vec4 l, float range) {
        float nw=edgeAt(uv+vec2(-px.x,px.y)), ne=edgeAt(uv+px);
        float sw=edgeAt(uv-px), se=edgeAt(uv+vec2(px.x,-px.y));
        float horizontal=2.*abs(l.x+l.y-2.*m)+abs(nw+sw-2.*l.w)+abs(ne+se-2.*l.z);
        float vertical=2.*abs(l.z+l.w-2.*m)+abs(nw+ne-2.*l.x)+abs(sw+se-2.*l.y);
        bool alongX=horizontal>=vertical;
        vec2 sides=alongX?l.xy:l.zw;
        bool positive=abs(sides.x-m)>=abs(sides.y-m);
        float neighbor=positive?sides.x:sides.y;
        vec2 normal=(alongX?vec2(0.,px.y):vec2(px.x,0.))*(positive?1.:-1.);
        vec2 tangent=alongX?vec2(px.x,0.):vec2(0.,px.y);
        vec2 boundary=uv+.5*normal;
        float mid=.5*(m+neighbor), threshold=.25*abs(m-neighbor);
        // Search both ways along the contour, up to eleven physical pixels.
        vec2 ends=vec2(16.), change=vec2(0.);
        float reach=1.;
        for(int i=0;i<5;i++) {
          if(ends.x==16.) {
            change.x=edgeAt(boundary-tangent*reach)-mid;
            if(abs(change.x)>=threshold) ends.x=reach;
          }
          if(ends.y==16.) {
            change.y=edgeAt(boundary+tangent*reach)-mid;
            if(abs(change.y)>=threshold) ends.y=reach;
          }
          if(max(ends.x,ends.y)<16.) break;
          reach+=float(i+1);
        }
        float nearest=ends.x<=ends.y?change.x:change.y;
        float shift=nearest*(m-mid)<0. ? .5-min(ends.x,ends.y)/(ends.x+ends.y) : 0.;
        float mean=(2.*(l.x+l.y+l.z+l.w)+nw+ne+sw+se)/12.;
        float subpixel=smoothstep(0.,1.,abs(mean-m)/range);
        return texture2D(src,uv+normal*max(shift,.55*subpixel*subpixel)).rgb;
      }

      vec3 resolveEdges(vec2 uv) {
        vec3 c=texture2D(src,uv).rgb;
        vec3 n=texture2D(src,uv+vec2(0.,px.y)).rgb, s=texture2D(src,uv-vec2(0.,px.y)).rgb;
        vec3 e=texture2D(src,uv+vec2(px.x,0.)).rgb, w=texture2D(src,uv-vec2(px.x,0.)).rgb;
        vec4 l=vec4(edgeLuma(n),edgeLuma(s),edgeLuma(e),edgeLuma(w));
        float m=edgeLuma(c), lo=min(m,min(min(l.x,l.y),min(l.z,l.w)));
        float hi=max(m,max(max(l.x,l.y),max(l.z,l.w))), range=hi-lo;
        if(range>max(.038,.14*hi)) c=edgeSpan(uv,m,l,range);
        // CAS shares the four linear HDR taps. Fade out on silhouettes and hot emissives.
        float band=smoothstep(.006,.031,range)*(1.-smoothstep(.11,.27,range));
        float peak=max(c.r,max(c.g,c.b));
        float gain=.16*band*(1.-smoothstep(.45,.98,peak))*clamp(lo/max(hi,.001),0.,1.);
        return max(vec3(0.),c+gain*(c-.25*(n+s+e+w)));
      }

      float pairedHorizon(vec2 uv, vec2 axis, float radius, float center, float depthScale, float footprint) {
        vec2 pixels=floor(axis*radius+.5), offset=px*pixels;
        float a=(center-texture2D(depths,uv+offset).r)*depthScale;
        float b=(center-texture2D(depths,uv-offset).r)*depthScale;
        // Window depth is affine on a plane, including a receding floor. The opposing
        // first derivatives cancel before conversion to metres at the receiving surface.
        float span=max(length(pixels)*footprint,.0001);
        float bend=smoothstep(.055,.85,(a+b)/span);
        return bend*(1.-smoothstep(3.5,8.,max(abs(a),abs(b))/span));
      }

      float contactShadow(vec2 uv, float raw, float dist) {
        float footprint=pixelAngle*dist;
        float nearRadius=clamp(.033/footprint,1.5,4.), farRadius=clamp(.115/footprint,5.,13.);
        float depthScale=dist*dist*(1./nearFar.x-1./nearFar.y);
        // Rotate the wider cross into the gaps of the inner cross. Fixed axes stay still on replay.
        float nearH=max(pairedHorizon(uv,vec2(.924,.383),nearRadius,raw,depthScale,footprint),
                        pairedHorizon(uv,vec2(-.383,.924),nearRadius,raw,depthScale,footprint));
        float farH=max(pairedHorizon(uv,vec2(.383,.924),farRadius,raw,depthScale,footprint),
                       pairedHorizon(uv,vec2(-.924,.383),farRadius,raw,depthScale,footprint));
        vec2 border=min(uv,1.-uv)/px;
        return (.61*nearH+.39*farH)*smoothstep(1.,farRadius,min(border.x,border.y))*(1.-smoothstep(36.,70.,dist));
      }
      void main(){
        vec2 oval=(st-.5)*vec2(1.03,1.20);
        float edge=length(oval);
        vec2 uv=st,split=vec2(0.);
        if(impact.w>0.){
          vec2 delta=st-impact.xy;
          float radius=length(delta*vec2(aspect,1.));
          vec2 axis=delta/max(length(delta),.0001);
          float pulse=clamp(impact.w,0.,1.)*smoothstep(.060,.125,radius);
          float shell=(radius-impact.z)/(.019+.018*impact.z),wake=shell+1.6;
          float bend=(exp(-shell*shell)-.42*exp(-wake*wake))*.00345;
          uv+=axis*(bend*pulse);
          split=axis*(.00092*pulse*smoothstep(.30,.66,edge)*smoothstep(.16,.36,radius));
        }
        float raw=texture2D(depths,uv).r, dist=linearZ(raw);
        vec4 w=invVP*vec4(uv*2.-1.,raw*2.-1.,1.);vec3 world=w.xyz/w.w;
        vec3 c=resolveEdges(uv);
        if(dot(split,split)>1.e-10){
          c.r=texture2D(src,uv+split).r;
          c.b=texture2D(src,uv-split).b;
        }
        float coc=cover*smoothstep(4.6,22.,dist)*2.8;
        if(coc>.03){vec2 d=coc*px;c=(c*2.+texture2D(src,st+d).rgb+texture2D(src,st-d).rgb+
          texture2D(src,st+vec2(d.x,-d.y)).rgb+texture2D(src,st+vec2(-d.x,d.y)).rgb)/6.;}
        // Open the midtones on upward-facing stone near the route's elevation.
        float ground=clamp((49.-world.z)*.113,0.,12.);
        vec3 face=cross(dFdx(world),dFdy(world));
        float up=abs(face.y)*inversesqrt(max(dot(face,face),1.e-12));
        float path=smoothstep(.72,.95,up)*(1.-smoothstep(2.4,4.2,abs(world.y-ground)))*
                   (1.-smoothstep(21.,44.,dist))*(1.-smoothstep(.12,.32,lumin(c)));
        c*=1.+path*vec3(.65,.50,.30);
        float shadeWeight=1.-smoothstep(.34,.98,max(c.r,max(c.g,c.b)));
        if(dist<70. && shadeWeight>0.) c*=1.-vec3(.36,.345,.30)*shadeWeight*contactShadow(uv,raw,dist);
        float low=exp(-max(0.,world.y-ground-.28)*.92);
        float ribbons=.5+.5*sin(world.x*.49+world.z*.18+clock*.52+1.8*sin(world.z*.095-clock*.25));
        float mist=low*ribbons*(1.-exp(-dist*.026))*.185*step(dist,130.);
        c=mix(c,vec3(.115,.176,.252),mist);
        // Recede distant masonry, pines and ridges while preserving bright sky and dawn.
        float valley=smoothstep(20.,76.,dist)*(1.-step(.99999,raw))*(1.-smoothstep(.19,.65,max(c.r,c.b)));
        c*=1.-valley*vec3(.58,.54,.48);
        for(int i=0;i<8;i++){vec4 l=lamps[i];
          if(l.w==0.) break;
          if(dist<l.z-.8) continue;
          vec2 q=(st-l.xy)*vec2(aspect,1.);float radius=clamp(.68/max(l.z,1.),.008,.103);
          float d2=dot(q,q)/(radius*radius);
          if(d2>64.) continue;
          float visible=smoothstep(-.8,.16,dist-l.z)*l.w;
          float air=.86+.14*sin(q.y*58.+clock*.56+l.z*.21);
          c+=vec3(1.35,.57,.16)*visible*(exp(-sqrt(d2)*1.62)*.55+exp(-d2*14.)*.52);
          c+=vec3(.77,.29,.078)*visible*air*exp(-d2*.24)*.20;}
        c+=texture2D(b1,st).rgb*.075+texture2D(b2,st).rgb*.105+texture2D(b3,st).rgb*.17;
        float l=lumin(c),shade=1.-smoothstep(.027,.34,l);
        float amber=smoothstep(.10,.68,l)*smoothstep(.015,.22,c.r-c.b);
        c*=mix(vec3(1.),vec3(.83,.965,1.04),shade);
        c+=vec3(.0006,.0015,.0034)*shade;
        c*=mix(vec3(1.),vec3(1.085,1.008,.914),amber);
        c*=1.-(.235+.012*sin(clock*.94))*smoothstep(.24,.78,edge);
        float inkEdge=length((st-.5)*vec2(1.05,1.30))+.012*sin(st.x*49.+sin(st.y*63.));
        c*=1.-highlight*.60*smoothstep(.22,.70,inkEdge);
        if(lowHp>0.){
          float beat=pow(.5+.5*cos(clock*8.168),4.);
          float rim=smoothstep(.39,.77,edge);
          float frost=sin(oval.x*66.+oval.y*39.+2.2*sin(oval.y*19.));
          float vein=smoothstep(.76,.99,frost)*smoothstep(.53,.78,edge);
          float blood=lowHp*rim*(.61+.39*beat);
          c*=1.-blood*vec3(.29,.74,.63);
          c+=blood*(vec3(.056,.0025,.010)+vein*vec3(.014,.022,.034));
        }
        gl_FragColor=vec4(min(c,vec3(2.24)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
    })
    this.quad = new T.Mesh(geo, this.down)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }
  size(w: number, h: number) {
    this.source.setSize(w, h)
    this.bloom.forEach((b, i) => b.setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))))
    this.finish.uniforms.px.value.set(1 / w, 1 / h)
    this.finish.uniforms.aspect.value = w / h
  }
  async warmScene(r: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, art: T.Group, scenery: Scenery) {
    const previous = r.getRenderTarget()
    // Live frames go through a linear HDR target. Prime that variant and the ghosts' bone textures
    // before the first fight. The loading screen never presents this offscreen draw.
    r.setRenderTarget(this.source)
    let compiled
    try {
      compiled = Promise.all([r.compileAsync(scene, camera), scenery.warmSightlines(r, scene, camera)])
    } finally {
      r.setRenderTarget(previous)
    }
    await compiled
    r.setRenderTarget(this.source)
    for (const slot of art.children) slot.visible = true
    try {
      r.render(scene, camera)
    } finally {
      for (const slot of art.children) slot.visible = false
      r.setRenderTarget(previous)
    }
  }
  render(r: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, lamps: T.Vector3[], t: number, impact: T.Vector4, cover: boolean, highlight: number, lowHp = 0) {
    const u = this.finish.uniforms
    u.invVP.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    u.nearFar.value.set(camera.near, camera.far)
    u.pixelAngle.value = 2 / (camera.projectionMatrix.elements[5] * this.source.height)
    u.clock.value = t
    u.impact.value.copy(impact)
    u.cover.value = Number(cover)
    u.highlight.value = highlight
    u.lowHp.value = lowHp
    const sorted = lamps
      .map((l) => ({ p: l, d: l.distanceToSquared(camera.position) }))
      .sort((a, b) => a.d - b.d)
    let n = 0
    for (const { p } of sorted) {
      const v = this.cameraSpace.copy(p).applyMatrix4(camera.matrixWorldInverse),
        z = -v.z
      if (z < 0.15) continue
      v.applyMatrix4(camera.projectionMatrix)
      if (Math.abs(v.x) > 1.14 || Math.abs(v.y) > 1.13) continue
      this.halos[n++].set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, z, 1)
      if (n === this.halos.length) break
    }
    for (; n < this.halos.length; n++) this.halos[n].set(0, 0, 1, 0)
    r.setRenderTarget(this.source)
    if (scene.userData.hideCombatHUD) {
      // Names and hit text use wide canvas atlases. The lock reticle ignores
      // depth. Square, depth-tested ward seals remain part of the scenery.
      scene.traverseVisible((object) => {
        if (!(object instanceof T.Sprite)) return
        const atlas = object.material.map?.image
        if (object.material.depthTest && !(atlas instanceof HTMLCanvasElement && atlas.width > atlas.height)) return
        object.visible = false
        this.hiddenLabels.push(object)
      })
    }
    try {
      r.render(scene, camera)
    } finally {
      for (const label of this.hiddenLabels) label.visible = true
      this.hiddenLabels.length = 0
    }
    let last = this.source
    this.quad.material = this.down
    for (const [i, b] of this.bloom.entries()) {
      this.down.uniforms.src.value = last.texture
      this.down.uniforms.delta.value.set(1.7 / last.width, 1.7 / last.height)
      this.down.uniforms.cut.value = i === 0 ? 1 : 0
      r.setRenderTarget(b)
      r.render(this.scene, this.camera)
      last = b
    }
    this.quad.material = this.finish
    r.setRenderTarget(null)
    r.render(this.scene, this.camera)
  }
}
