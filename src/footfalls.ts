import * as T from 'three'
import { groundY, randomStream } from './route'
import type { Effect } from './types'

const count = 64
const up = new T.Vector3(0, 1, 0)
// All lingering soles and all the kicked-up powder take two draws together.
export class Footfalls {
  readonly root = new T.Group()
  private data = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage)
  private sole: T.InstancedMesh
  private powder: T.InstancedMesh
  private transform = new T.Object3D()
  private normal = new T.Vector3()
  private used = 0
  constructor() {
    const plane = new T.PlaneGeometry(0.4, 0.55).rotateX(-Math.PI / 2)
    plane.setAttribute('stepData', this.data)
    const soleMat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec3 stepData;varying vec3 info;varying vec2 st;
        void main(){info=stepData;st=uv;vec3 p=position;p.z*=1.+.65*info.z;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);}`,
      fragmentShader: `varying vec3 info;varying vec2 st;
        void main(){vec2 p=st-.5;
        float toe=length((p-vec2(.018,-.13))*vec2(3.6,2.9));
        float heel=length((p-vec2(-.011,.19))*vec2(4.7,4.9));
        float outline=min(toe,heel)+.034*sin(p.y*83.);
        float shade=1.-smoothstep(.66,.95,outline);
        float ridge=exp(-abs(outline-.84)*13.)*(.5+.5*p.y);
        float melt=1.-smoothstep(.14,1.,info.x);
        gl_FragColor=vec4(mix(vec3(.034,.052,.075),vec3(.42,.54,.64),ridge),shade*melt*mix(.67,.27,info.y));}`
    })
    this.sole = new T.InstancedMesh(plane, soleMat, count)
    const spray = new T.BufferGeometry(),
      positions = [],
      corners = [],
      random = randomStream(197)
    for (let i = 0; i < 18; i++) {
      const x = random() - 0.5,
        y = random(),
        z = random() - 0.5
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, -1],
        [1, 1],
        [-1, 1]
      ]) {
        positions.push(x, y, z)
        corners.push(u, v)
      }
    }
    spray.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    spray.setAttribute('corner', new T.Float32BufferAttribute(corners, 2))
    spray.setAttribute('stepData', this.data)
    const powderMat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec2 corner;attribute vec3 stepData;varying vec2 st;varying float alpha;
      void main(){float u=min(1.,stepData.x*6.);vec3 p=position;
        p.xz*=u*(.68+stepData.z*.52);p.z-=u*.38;
        p.y=(position.y*.39+.10)*4.*u*(1.-u);
        vec4 mv=modelViewMatrix*instanceMatrix*vec4(p,1.);
        mv.xy+=corner*(.009+.021*position.y)*(1.-.45*u);
        st=corner;alpha=(1.-u)*mix(.72,.41,stepData.y);
        gl_Position=projectionMatrix*mv;}`,
      fragmentShader: `varying vec2 st;varying float alpha;void main(){
        gl_FragColor=vec4(.66,.78,.87,(1.-smoothstep(.08,1.,dot(st,st)))*alpha);}`
    })
    this.powder = new T.InstancedMesh(spray, powderMat, count)
    this.sole.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.powder.instanceMatrix = this.sole.instanceMatrix
    this.sole.frustumCulled = this.powder.frustumCulled = false
    this.sole.renderOrder = 2
    this.powder.renderOrder = 4
    this.root.add(this.sole, this.powder)
    this.end()
  }
  begin() {
    this.used = 0
  }
  add(e: Effect, rain: boolean) {
    if (this.used >= count) return
    const slide = e.type === 'dodge' || (e.force ?? 0) > 0.15,
      side = e.type === 'dodge' ? 0 : Math.sign(e.size) * 0.118
    const x = e.x + Math.cos(e.angle) * side,
      z = e.z - Math.sin(e.angle) * side
    const o = this.transform
    o.position.set(x, groundY(x, z) + 0.059, z)
    this.normal
      .set(groundY(x - 0.12, z) - groundY(x + 0.12, z), 0.24, groundY(x, z - 0.12) - groundY(x, z + 0.12))
      .normalize()
    o.quaternion.setFromUnitVectors(up, this.normal)
    o.rotateY(e.angle)
    o.updateMatrix()
    this.sole.setMatrixAt(this.used, o.matrix)
    this.data.setXYZ(this.used++, e.age / e.life, Number(rain), Number(slide))
  }
  end() {
    this.sole.count = this.powder.count = this.used
    this.root.visible = this.used > 0
    if (this.used) this.data.needsUpdate = this.sole.instanceMatrix.needsUpdate = true
  }
}
