import * as T from 'three'

// The replay evidence retains this channel. Its slow crest now follows sunlight
// emerging from a cloud, with only a small change in the actual sky radiance.
export function lightningPulse(time: number, layer: number) {
  return .86 + .14 * Math.cos(time * 1.78 + layer * 2.1)
}

export function abyssClouds(
  depth: number,
  index: number,
  clock: { value: number },
  opening: { value: number },
  ink: { value: T.Texture | null },
  halfWidth: number
) {
  const uniforms = {
    clock, opening, ink,
    layer: { value: index },
    depthRatio: { value: -depth / 30 },
    daylight: { value: 1 },
    bankOffset: { value: new T.Vector3(0, 10.25 + index * 1.6, depth) },
    eye: { value: new T.Vector3() }
  }
  const mesh = new T.Mesh(
    new T.PlaneGeometry([44, 68, 106][index], [54, 76, 116][index]),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `uniform vec3 bankOffset; varying vec3 localPoint;
        void main() {
          localPoint=position+bankOffset;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `uniform float clock,opening,layer,depthRatio,daylight;
        uniform vec3 eye;
        uniform sampler2D ink;
        varying vec3 localPoint;

        float erosion(vec2 p) {
          float a=texture2D(ink,p).r;
          return .66*a+.23*texture2D(ink,p*2.19+vec2(.37,a*.23)).r
                      +.11*texture2D(ink,p*5.03+vec2(a*.36,.61)).r;
        }
        float peak(float x, float center, float width) {
          return max(0.,1.-abs(x-center)/width);
        }
        float ridgeline(float x) {
          float n=erosion(vec2(x*.42+layer*.27,.18+layer*.31));
          float spurs=.031*sin(x*13.+layer*2.7)+.014*sin(x*33.+n*4.)+.072*(n-.5)
                     +.007*sin(x*69.+9.*n+layer);
          if(layer>1.5)
            return .468+.105*peak(x,-.52,.46)+.075*peak(x,.13,.36)+.12*peak(x,.66,.49)+spurs*.59;
          if(layer>.5)
            return .32+.16*peak(x,-.27,.48)+.09*peak(x,.42,.34)+.14*peak(x,.79,.42)+spurs;
          return .16+.19*peak(x,-.68,.59)+.12*peak(x,-.21,.31)+.18*peak(x,.51,.49)+spurs*.92;
        }
        // A few sunlit plaster walls and dark tiled eaves give the mountains a human scale.
        vec4 roofline(vec2 p,float size) {
          vec2 q=p/size;
          float side=abs(q.x), aa=max(fwidth(q.y),.035);
          float wall=(1.-smoothstep(.57,.65,side))*smoothstep(-aa,aa,q.y)*(1.-smoothstep(.48,.54,q.y));
          float roofY=.52+.35*max(0.,1.-side*.98)+.09*smoothstep(.68,1.,side);
          float tile=(1.-smoothstep(.92,1.,side))*smoothstep(.44-aa,.44+aa,q.y)*(1.-smoothstep(roofY-aa,roofY+aa,q.y));
          float bay=step(.66,fract((q.x+.57)*2.5))*step(q.y,.34);
          return vec4(mix(vec3(.80,.61,.39)*mix(1.,.39,bay),vec3(.076,.132,.132),tile),max(wall,tile));
        }

        void main() {
          const vec3 aperture=vec3(0.,10.25,-.45);
          vec3 ray=localPoint-eye;
          float through=(aperture.z-eye.z)/ray.z;
          vec2 slot=(eye+through*ray-aperture).xy;
          float pass=(1.-smoothstep(${halfWidth}-.10,${halfWidth}+.08,abs(slot.x)))*(1.-smoothstep(10.18,10.34,abs(slot.y)));
          if(through<=0. || through>=1. || pass*opening<.001) discard;

          // Author the three ridges against the same sightline. Their coordinates
          // stay on their own world planes as the camera trucks past the steps.
          vec2 p=(localPoint.xy-aperture.xy+vec2(5.,-10.)*depthRatio)
                 /((1.+depthRatio)*vec2(7.8,20.5))+vec2(0.,.5);
          float x=p.x, y=p.y;
          vec2 sun=vec2((x+.08)*.38,y-.611);
          float radius=length(sun);
          vec3 gold=vec3(.96,.52,.215), upper=vec3(.078,.29,.53);
          vec3 sky=mix(gold,upper,smoothstep(.44,.84,y));
          float cirrus=erosion(vec2(x*.19-clock*.0015,y*4.6+x*.33));
          sky=mix(sky,vec3(.78,.76,.64),.60*smoothstep(.37,.72,cirrus)*smoothstep(.6,.92,y));
          sky+=vec3(.39,.19,.051)*exp(-radius*10.5)*daylight;
          sky=mix(sky,vec3(1.96,1.50,.81),(1.-smoothstep(.014,.017,radius))*(.94+.06*cirrus));

          float crest=ridgeline(x), below=crest-y;
          float rock=smoothstep(-fwidth(y),fwidth(y),below);
          float strata=erosion(vec2(x*1.5+y*1.3,y*1.6-x*.38)+layer*.37);
          float spur=ridgeline(x-.65*max(0.,below))-crest;
          float lit=smoothstep(-.035,.075,spur+.07*(strata-.5));
          vec3 shade=mix(vec3(.023,.092,.099),vec3(.24,.36,.37),layer*.5);
          vec3 face=mix(shade,shade*1.38+vec3(.09,.054,.015),lit)*(.74+.43*strata);
          float rim=(1.-smoothstep(0.,.009,below))*smoothstep(-.01,.025,ridgeline(x-.018)-crest);
          face+=vec3(.56,.335,.116)*rim;
          vec3 col=mix(sky,face,rock);
          if(layer<.5 && x>-.28 && x<.03) {
            float center=x<-.16 ? -.205 : x<-.075 ? -.115 : -.042;
            float size=x<-.16 ? .048 : x<-.075 ? .041 : .032;
            vec4 house=roofline(vec2(x-center,(y-ridgeline(center)+.004)*2.63),size);
            col=mix(col,house.rgb,house.a);
            rock=max(rock,house.a);
          }

          // Curl the lit tops of the cloud banks around the spurs. The lower,
          // shaded lobes read blue-green through a second veil of valley mist.
          vec2 drift=vec2(x*.43-clock*(.006-.0016*layer),y*4.2+layer*.41);
          float billow=erosion(drift+vec2(.22*strata,.11*sin(x*4.+layer)));
          float bank=.136+.146*layer+.046*sin(x*4.7+layer*2.)+.102*(billow-.45);
          float fog=1.-smoothstep(bank-.056,bank+.022,y);
          float curls=erosion(drift*1.7+vec2(.32*billow,.24*strata));
          float light=smoothstep(.21,.73,.61*billow+.39*curls+.15*sin((y-bank)*79.+billow*5.));
          vec3 mist=mix(vec3(.12,.30,.35),vec3(1.12,.88,.53),light);
          mist+=vec3(.27,.16,.058)*exp(-abs(y-bank+.009)*38.)*daylight;
          float substrate=layer>1.5 ? 1. : rock;
          float opacity=fog+(1.-fog)*substrate;
          col=(fog*mist+(1.-fog)*substrate*col)/max(.001,opacity);
          gl_FragColor=vec4(min(col,vec3(2.2)),opacity*pass*smoothstep(0.,.19,opening));
        }`
    })
  )
  mesh.position.copy(uniforms.bankOffset.value)
  mesh.name = '关外晨岚 ' + depth + 'm'
  mesh.renderOrder = -1 - index
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    uniforms.daylight.value = lightningPulse(clock.value, index)
    mesh.parent!.worldToLocal(camera.getWorldPosition(uniforms.eye.value))
  }
  return mesh
}
