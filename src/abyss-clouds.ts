import * as T from 'three'

export function lightningPulse(time: number, layer: number) {
  return Math.max(0, Math.cos(2 * Math.PI * (time * 0.37 + layer * 0.31))) ** 16
}
// Each cloud bank has its own depth, moving erosion field and cliff horizon.
// Feather both the projected passage and the layers so the sky remains continuous around the gate.
export function abyssClouds(
  depth: number,
  index: number,
  clock: { value: number },
  opening: { value: number },
  ink: { value: T.Texture | null }
) {
  const width = [39, 62, 102][index],
    height = [42, 65, 96][index]
  const uniforms = {
    clock,
    opening,
    ink,
    flash: { value: 0 },
    layer: { value: index },
    apertureEye: { value: new T.Vector3() }
  }
  const mesh = new T.Mesh(
    new T.PlaneGeometry(width, height),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 st;varying vec3 wp;
      void main(){st=uv;wp=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
      fragmentShader: `uniform float clock,opening,layer,flash;uniform sampler2D ink;uniform vec3 apertureEye;
      varying vec2 st;varying vec3 wp;
      float field(vec2 p){
        float a=texture2D(ink,p).r,b=texture2D(ink,p*2.37+vec2(a*.42,.3)).r;
        return .60*a+.29*b+.11*texture2D(ink,p*6.1+vec2(b*.36,a)).r;
      }
      void main(){
        vec2 uv=st-.5;float feather=1.-smoothstep(.59,.99,length(uv*2.));
        vec3 ray=wp-cameraPosition;
        float t=(apertureEye.z-cameraPosition.z)/ray.z;
        vec2 slot=(cameraPosition+t*ray-apertureEye).xy;
        float pass=(1.-smoothstep(5.1,6.55,abs(slot.x)))*(1.-smoothstep(9.45,10.55,abs(slot.y)));
        if(t<=0. || t>=1. || pass*feather<.002) discard;
        vec2 p=uv*vec2(2.8,2.0)+vec2(layer*.37,-clock*(.011+.002*layer));
        p+=.22*vec2(sin(uv.y*6.+layer)+cos(clock*.075+layer),sin(uv.x*5.+clock*.055));
        float n=field(p), curl=field(p*1.71+vec2(n*.94,layer+.27));
        float fold=smoothstep(.33,.82,.61*n+.39*curl);
        float ember=pow(smoothstep(.46,.78,curl+.11*n),2.);
        vec3 col=mix(vec3(.018,.009,.036),vec3(.22,.021,.069),fold*fold);
        col+=vec3(.24,.046,.016)*ember;
        // Lithic silhouettes live at the cloud banks' own depths; camera motion changes their overlap.
        float ridgeX=wp.x-apertureEye.x+layer*1.65, altitude=wp.y-apertureEye.y+10.25;
        float teeth=abs(fract(ridgeX*(.18+.031*layer)+layer*.39)-.5)*2.;
        float rockNoise=field(vec2(ridgeX*.12+layer,layer*.27));
        float gorge=smoothstep(1.1,8.8,abs(ridgeX+1.2*sin(layer*3.2)));
        float crest=3.2+layer*3.25+gorge*(3.0+3.9*teeth)+1.55*teeth+3.8*(rockNoise-.46);
        float cliff=1.-smoothstep(crest-.060,crest+.075,altitude);
        float strata=.55*rockNoise+.45*field(vec2(ridgeX*.38,altitude*.21+layer*.63));
        vec3 rock=mix(vec3(.009,.009,.018),vec3(.070,.034,.061),.24+.24*layer+.17*strata);
        float rim=exp(-abs(altitude-crest)*8.)*gorge;
        col=mix(col,rock+vec3(.097,.032,.038)*rim,cliff);
        float beat=clock*.37+layer*.31;
        float strike=.48-.009*layer+.12*(st.y-.52)+.085*(field(vec2(st.y*4.2,floor(beat)+layer))-.5);
        float mainBolt=exp(-abs(st.x-strike)*535.);
        float fork=exp(-abs(st.x-strike-.62*(st.y-.53))*850.)*(1.-smoothstep(.07,.135,abs(st.y-.53)));
        fork+=.61*exp(-abs(st.x-strike+.42*(st.y-.46))*780.)*(1.-smoothstep(.05,.107,abs(st.y-.46)));
        float discharge=(mainBolt+fork*.67)*(.025+flash*1.68)*(1.-cliff);
        col+=discharge*vec3(1.72,.62,.17);
        float density=max(mix(layer>1.5 ? .96 : .15+.42*fold,.91,cliff),1.-exp(-2.5*discharge));
        float alpha=density*pass*feather*smoothstep(0.,.31,opening);
        gl_FragColor=vec4(col,alpha);
      }`
    })
  )
  mesh.position.set(0, 10.25 + index * 1.6, depth)
  mesh.name = '渊云 ' + depth + 'm'
  mesh.renderOrder = -3 + (2 - index)
  mesh.onBeforeRender = () => {
    uniforms.flash.value = lightningPulse(clock.value, index)
    mesh.parent!.localToWorld(uniforms.apertureEye.value.set(0, 10.25, -0.45))
  }
  return mesh
}
