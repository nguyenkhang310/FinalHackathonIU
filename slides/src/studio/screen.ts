/** Màn hình của máy: dán video hoặc ảnh, mờ dần sang hình mới, phóng vào một vùng của hình. */
import { LinearFilter, Mesh, ShaderMaterial, Texture, Vector4, VideoTexture, type BufferGeometry } from "three";

const VERT = "varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";
// Lấy bốn điểm cho mỗi điểm ảnh để chữ trong video không lăn tăn khi thu nhỏ. Hình đã ở hệ sRGB nên ghi thẳng ra.
const FRAG = `
uniform sampler2D a, b; uniform vec4 boxA, boxB; uniform float k, top, light, glare; varying vec2 p;
vec3 tap(sampler2D t, vec2 q) {
  vec2 x = dFdx(q) * .25, y = dFdy(q) * .25;
  return (texture2D(t, q + x + y * .5).rgb + texture2D(t, q - x * .5 + y).rgb + texture2D(t, q - x - y * .5).rgb + texture2D(t, q + x * .5 - y).rgb) * .25;
}
/** box: góc trên trái và bề rộng, cao, tính từ trên xuống. top: dải chừa cho thanh trạng thái, kéo dài màu mép trên của hình. */
vec2 at(vec4 box) { float v = max(0., (1. - p.y - top) / (1. - top)); return vec2(box.x + p.x * box.z, 1. - (box.y + v * box.w)); }
void main() {
  vec3 c = mix(tap(a, at(boxA)), tap(b, at(boxB)), k) * light;
  c += glare * smoothstep(.0, .5, p.x + p.y * .55 - .95) * (1. - smoothstep(.5, .9, p.x + p.y * .55 - .95));
  gl_FragColor = vec4(c, 1.);
}`;

export type Box = [number, number, number, number];
export type Pic = HTMLVideoElement | HTMLImageElement;
const blank = () => { const c = document.createElement("canvas"); c.width = c.height = 2; const g = c.getContext("2d")!; g.fillStyle = "#eef2f8"; g.fillRect(0, 0, 2, 2); const t = new Texture(c); t.needsUpdate = true; return t; };

export function createScreen(shape: BufferGeometry, top = 0, glare = 0.05) {
  const shelf = new Map<Pic, Texture>(), none = blank();
  const u = { a: { value: none as Texture }, b: { value: none as Texture }, boxA: { value: new Vector4(0, 0, 1, 1) }, boxB: { value: new Vector4(0, 0, 1, 1) }, k: { value: 0 }, top: { value: top }, light: { value: 1 }, glare: { value: glare } };
  const mesh = new Mesh(shape, new ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, toneMapped: false }));
  const texture = (pic: Pic) => {
    let t = shelf.get(pic);
    if (!t) {
      t = pic instanceof HTMLVideoElement ? new VideoTexture(pic) : new Texture(pic);
      t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; if (!(pic instanceof HTMLVideoElement)) t.needsUpdate = true;
      shelf.set(pic, t);
    }
    return t;
  };
  let pic: Pic | null = null;
  return {
    mesh, u,
    get pic() { return pic; },
    /** Đổi sang hình mới. Trả về false nếu đang chiếu đúng hình đó. */
    show(next: Pic, box: Box = [0, 0, 1, 1]) {
      if (next === pic) return false;
      const half = u.k.value >= 0.5;
      u.a.value = half ? u.b.value : u.a.value; if (half) u.boxA.value.copy(u.boxB.value);
      u.b.value = texture(next); u.boxB.value.set(...box); u.k.value = 0; pic = next;
      return true;
    },
    look(box: Box) { u.boxB.value.set(...box); },
    forget() { for (const t of shelf.values()) t.dispose(); shelf.clear(); none.dispose(); },
  };
}
export type Screen = ReturnType<typeof createScreen>;
