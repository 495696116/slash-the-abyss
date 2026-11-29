import * as T from 'three'

// Separate advected density layers intersect the piers at different elevations.
// The bottom receives a broad, low radiance scatter from the distant abyss fire.
export class Rift {
  readonly root = new T.Group()
  private clock = { value: 0 }
  constructor() {
    const geo = new T.PlaneGeometry(145, 40, 32, 12)
    geo.rotateX(-Math.PI * 0.5)
    for (const [level, y] of [-10.6, -7.1, -4.0, -1.45, 1.1].entries()) {
      const mat = new T.ShaderMaterial({
        transparent: level > 0,
        depthWrite: level === 0,
        side: T.DoubleSide,
        uniforms: { clock: this.clock, level: { value: level } },
        vertexShader: `varying vec3 field;uniform float clock,level;void main(){vec3 p=position;p.y+=.30*sin(p.x*.108+p.z*.085+clock*.12+level)+.16*cos(p.z*.24-p.x*.053);field=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
        fragmentShader: `varying vec3 field;uniform float clock,level;
        float hash(vec2 p){return fract(sin(dot(p,vec2(128.31,59.87)))*41871.21);}
        float n(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);}
        void main(){vec2 p=field.xz*.13+vec2(clock*.047,-clock*.018)+level*11.;
        p+=vec2(n(p*.58),n(p*.67+9.))*1.9;float d=.61*n(p)+.27*n(p*2.12)+.12*n(p*4.1);
        float scatter=1.-exp(-(.6+level*.11)*d);
        vec3 ink=mix(vec3(.005,.008,.018),vec3(.067,.089,.145),scatter*(.57+level*.10));
        float fire=exp(-dot((field.xz-vec2(-9.,1.))*vec2(.068,.12),(field.xz-vec2(-9.,1.))*vec2(.068,.12)));
        ink+=vec3(.084,.010,.014)*fire*(1.-smoothstep(0.,2.2,level))*(.4+.6*d);
        float edge=1.-smoothstep(13.,19.6,abs(field.z));float a=level<.5?1.:edge*smoothstep(.15,.79,d)*(.62-.062*level);
        gl_FragColor=vec4(ink,a);}`
      })
      const bank = new T.Mesh(geo, mat)
      bank.position.set(0, y, 0.6)
      bank.renderOrder = -6 + level
      this.root.add(bank)
    }
  }
  update(t: number) {
    this.clock.value = t
  }
}
