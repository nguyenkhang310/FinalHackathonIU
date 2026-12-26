// Threads between the parts of a garment and their places on the marker.
import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  BufferAttribute,
  Mesh,
  ShaderMaterial,
  type Vector3,
} from "three";

const steps = 32;
export type Thread = { from: Vector3; to: Vector3; show: number; hot: boolean };
export class Threads {
  readonly mesh: Mesh;
  private shape = new InstancedBufferGeometry();
  private from: InstancedBufferAttribute;
  private to: InstancedBufferAttribute;
  private show: InstancedBufferAttribute;
  private paint = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uInk: { value: new Color("#ff7a0a") },
      uPixel: { value: 0.001 },
      uWide: { value: 1 },
    },
    vertexShader: `
attribute vec3 aFrom, aTo;
attribute vec2 aShow;
uniform float uPixel, uWide;
varying float vAlong, vSide, vShow, vHot;
vec3 bow(float t) {
  vec3 p = mix(aFrom, aTo, t);
  p.y += (.10 + .13 * distance(aFrom, aTo)) * 4. * t * (1. - t);
  return p;
}
void main() {
  float t = position.x;
  vec4 p = modelViewMatrix * vec4(bow(t), 1.);
  vec4 q = modelViewMatrix * vec4(bow(t + .01), 1.);
  vec2 way = normalize(q.xy / -q.z - p.xy / -p.z + 1e-7);
  float wide = (1.5 + 1.6 * aShow.y) * uWide;
  p.xy += vec2(-way.y, way.x) * position.y * wide * uPixel * -p.z;
  vAlong = t;
  vSide = position.y;
  vShow = aShow.x;
  vHot = aShow.y;
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: `
uniform vec3 uInk;
varying float vAlong, vSide, vShow, vHot;
void main() {
  float edge = 1. - smoothstep(.5, 1., abs(vSide));
  float ends = smoothstep(0., .04, vAlong) * smoothstep(1., .96, vAlong);
  gl_FragColor = vec4(uInk, edge * mix(.45, 1., ends) * vShow * mix(.62, 1., vHot));
  #include <colorspace_fragment>
}`,
  });
  constructor(private most: number) {
    this.from = this.list("aFrom", 3);
    this.to = this.list("aTo", 3);
    this.show = this.list("aShow", 2);
    const p: number[] = [],
      index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      p.push(i / steps, 1, 0, i / steps, -1, 0);
      const k = i * 2;
      if (i) index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    this.shape.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(p), 3),
    );
    this.shape.setIndex(index);
    this.mesh = new Mesh(this.shape, this.paint);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }
  private list(name: string, n: number) {
    const a = new InstancedBufferAttribute(new Float32Array(this.most * n), n);
    a.setUsage(DynamicDrawUsage);
    this.shape.setAttribute(name, a);
    return a;
  }
  set(all: Thread[], pixel: number) {
    const seen = all.filter((t) => t.show > 0.01).slice(0, this.most);
    this.mesh.visible = seen.length > 0;
    this.shape.instanceCount = seen.length;
    seen.forEach((t, i) => {
      this.from.setXYZ(i, t.from.x, t.from.y, t.from.z);
      this.to.setXYZ(i, t.to.x, t.to.y, t.to.z);
      this.show.setXY(i, t.show, t.hot ? 1 : 0);
    });
    for (const a of [this.from, this.to, this.show]) a.needsUpdate = true;
    this.paint.uniforms.uPixel.value = pixel;
  }
  dispose() {
    this.shape.dispose();
    this.paint.dispose();
  }
}
