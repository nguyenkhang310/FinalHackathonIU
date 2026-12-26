// The hall behind the table is out of focus, as in a photograph of the cloth.
import {
  Color,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { FAR } from "./hall";

export class Backdrop {
  private a = this.target();
  private b = this.target();
  private eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private pass = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uFrom: { value: null },
      uStep: { value: new Vector2() },
      uMist: { value: new Color() },
      uHaze: { value: 0 },
    },
    vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0., 1.);
}`,
    fragmentShader: `
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform vec3 uMist;
uniform float uHaze;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.);
  float all = 0.;
  for (int i = -6; i <= 6; i++) {
    float w = exp(-float(i * i) / 14.);
    c += texture2D(uFrom, vUv + uStep * float(i)).rgb * w;
    all += w;
  }
  gl_FragColor = vec4(mix(c / all, uMist, uHaze), 1.);
}`,
  });
  private screen = new Scene();
  private plane = new PlaneGeometry(2, 2);
  constructor(
    mist: Color,
    private haze: number,
  ) {
    this.pass.uniforms.uMist.value.copy(mist);
    const m = new Mesh(this.plane, this.pass);
    m.frustumCulled = false;
    this.screen.add(m);
  }
  private target() {
    const t = new WebGLRenderTarget(4, 4, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
    t.texture.colorSpace = SRGBColorSpace;
    return t;
  }
  get picture() {
    return this.a.texture;
  }
  resize(w: number, h: number) {
    // The same softness on every screen: always about 270 rows.
    const k = 270 / h;
    for (const t of [this.a, this.b])
      t.setSize(Math.round(w * k), Math.round(h * k));
  }
  private seen = "";
  draw(
    r: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    high: boolean,
  ) {
    // The hall stands still, so only a new view needs a new picture of it.
    const now = [
      ...camera.matrixWorld.elements.map((x) => x.toFixed(4)),
      camera.projectionMatrix.elements[0].toFixed(4),
      this.a.width,
      this.a.height,
      high,
    ].join();
    if (now === this.seen) return;
    this.seen = now;
    const old = scene.background,
      u = this.pass.uniforms,
      auto = r.shadowMap.autoUpdate;
    scene.background = u.uMist.value;
    camera.layers.set(FAR);
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.a);
    r.render(scene, camera);
    camera.layers.set(0);
    r.shadowMap.autoUpdate = auto;
    scene.background = old;
    const { width: w, height: h } = this.a;
    for (const [from, to, x, y, haze] of [
      [this.a, this.b, 0.8 / w, 0, 0],
      [this.b, this.a, 0, 0.8 / h, this.haze],
    ] as const) {
      u.uFrom.value = from.texture;
      u.uStep.value.set(x, y);
      u.uHaze.value = haze;
      r.setRenderTarget(to);
      r.render(this.screen, this.eye);
    }
    r.setRenderTarget(null);
  }
  dispose() {
    this.a.dispose();
    this.b.dispose();
    this.pass.dispose();
    this.plane.dispose();
  }
}
