/** Tấm vải 3D xếp mảnh. Các sơ đồ là bản có thật của một lượt chạy (data/vai.json); đường bay giữa hai bản là hình vẽ. */
import * as THREE from "three";
import raw from "../data/vai.json";
import { SIZE, denim } from "../cloth.ts";
import { pace } from "../pace.ts";
import { clamp, still } from "../ui.ts";

type Raw = { W: number; types: { id: string; size: string; v: number[][] }[]; frames: { t: number; len: number; eff: number; p: number[][] }[] };
const data = raw as unknown as Raw, MM = 0.001, UP = new THREE.Vector3(0, 1, 0), W = data.W * MM;
export const FRAMES = data.frames;
const HOT = new THREE.Color("#ef5a12"), WHITE = new THREE.Color("#ffffff"), smooth = (t: number) => t * t * (3 - 2 * t);
const middle = data.types.map(({ v }) => { const xs = v.map((p) => p[0]), ys = v.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; });
const areaOf = (v: number[][]) => Math.abs(v.reduce((a, p, i) => { const q = v[(i + 1) % v.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const area = data.types.map((t) => areaOf(t.v)), LARGE = area.map((a) => a > 45000);

/** Tâm và góc của từng mảnh trong mọi bản, mảnh thứ i luôn là cùng một mảnh. */
type Spot = { type: number; x: number; y: number; a: number };
const spots: Spot[][] = [];
FRAMES.forEach((f, k) => {
  const now = f.p.map(([type, half, x, y]): Spot => ({ type, x: x + (half ? -1 : 1) * middle[type][0], y: y + (half ? -1 : 1) * middle[type][1], a: half }));
  if (!k) { spots.push(now.sort((a, b) => a.x - b.x)); return; }
  const free = [...now], old = spots[k - 1];
  spots.push(old.map((o) => { let best = -1, d = Infinity; free.forEach((s, i) => { if (s.type !== o.type) return; const e = Math.hypot(s.x - o.x, s.y - o.y) + (s.a !== o.a ? 200 : 0); if (e < d) { d = e; best = i; } }); return free.splice(best, 1)[0]; }));
});
const COUNT = spots[0].length;

export type State = {
  /** Đang đi từ bản nào sang bản nào, 0..1. */
  from: number; to: number; go: number;
  /** 0..1: các mảnh rơi xuống lần lượt. */ fill: number;
  /** 0..1: mảnh nhỏ bay lên khỏi tấm vải. */ bare: number;
  /** 0..1: tấm vải co lại, mảnh chồng tạm lên nhau. */ squeeze: number;
  /** 0..1: vài mảnh chồng được nhấc lên. */ lift: number;
  /** Vạch kiểm tra, dưới 0 là ẩn. */ scan: number; flash: number;
  /** 0..1: trải nhiều lớp. */ layers: number; /** 0..1: nhấc các xấp mảnh ra. */ out: number;
};
export const CALM: State = { from: 0, to: 0, go: 1, fill: 1, bare: 0, squeeze: 0, lift: 0, scan: -1, flash: 0, layers: 0, out: 0 };

export function createCloth(host: HTMLElement) {
  if (!document.createElement("canvas").getContext("webgl2")) return null;
  let gl: THREE.WebGLRenderer; try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; }
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.toneMapping = THREE.NoToneMapping; host.append(gl.domElement); gl.domElement.setAttribute("aria-hidden", "true");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(17, 1, 0.5, 200);
  scene.add(new THREE.HemisphereLight("#ffffff", "#c3cbdb", 1.9)); const sun = new THREE.DirectionalLight("#ffffff", 1.9), mid = 2.25; sun.position.set(mid - 3, 8, -W / 2 - 4); sun.target.position.set(mid, 0, -W / 2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; sun.shadow.normalBias = 0.004; Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 2.4, bottom: -2.4, near: 1, far: 18 }); scene.add(sun, sun.target);
  const weave = new THREE.CanvasTexture(denim("#d9dee8", "rgba(255,255,255,.9)", "rgba(60,80,120,.3)")); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.colorSpace = THREE.SRGBColorSpace; weave.anisotropy = 8; weave.repeat.set(2.2, 2.2);
  const jean = new THREE.CanvasTexture(denim()); jean.wrapS = jean.wrapT = THREE.RepeatWrapping; jean.colorSpace = THREE.SRGBColorSpace; jean.anisotropy = 8; jean.repeat.set(9, 3);
  const plies = (() => { const c = document.createElement("canvas"); c.width = 4; c.height = 16; const g = c.getContext("2d")!; g.fillStyle = "#3b64a6"; g.fillRect(0, 0, 4, 16); g.fillStyle = "#16294d"; g.fillRect(0, 11, 4, 5); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const edge = new THREE.MeshLambertMaterial({ map: plies }), face = new THREE.MeshLambertMaterial({ map: jean }), cloth = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [edge, edge, face, face, edge, edge]); cloth.receiveShadow = cloth.castShadow = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.2 })); floor.position.y = -0.07; floor.receiveShadow = true;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, W + 0.14), new THREE.MeshBasicMaterial({ color: "#ffb52e" })); scene.add(cloth, floor, bar);
  const many = data.types.map((_, t) => spots[0].filter((s) => s.type === t).length);
  const meshes = data.types.map((t, i) => {
    const s = new THREE.Shape(t.v.map(([x, y]) => new THREE.Vector2((x - middle[i][0]) * MM, (y - middle[i][1]) * MM))), g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ map: weave }), Math.max(1, many[i])); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m;
  });
  const tint = data.types.map((t) => new THREE.Color(SIZE[t.size])), mat = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), color = new THREE.Color();
  /** Mảnh nào chồng khi rút ngắn, và mảnh nào được nhấc: chọn cố định để hình không nhấp nháy. */
  const clash = spots[0].map((_, i) => (i * 7919) % 11 < 3);
  const sway = new THREE.Vector2(), goal = new THREE.Vector2(); let state: State = { ...CALM }, dirty = true, on = false, frame = 0, aspect = 1;
  const look = () => {
    const long = 4.65, tilt = THREE.MathUtils.degToRad(50 - state.layers * 9) - sway.y * 0.06, spin = -0.16 + sway.x * 0.14 - state.layers * 0.12, tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), far = Math.max((long + 0.7) / 2 / (tan * aspect), 1.25 / tan) + 0.7;
    camera.position.set(long / 2 + Math.sin(spin) * Math.cos(tilt) * far, Math.sin(tilt) * far, -W / 2 + Math.cos(spin) * Math.cos(tilt) * far); camera.lookAt(long / 2, 0, -W / 2);
  };
  const lengthNow = () => { const a = FRAMES[state.from].len, b = FRAMES[state.to].len; return (a + (b - a) * smooth(state.go)) * (1 - 0.02 * state.squeeze); };
  const draw = () => {
    dirty = false; const s = state, A = spots[s.from], B = spots[s.to], e = smooth(s.go), long = lengthNow() * MM, high = 0.03 + 0.26 * smooth(s.layers), out = smooth(s.out), low = high * (1 - 0.86 * out);
    cloth.scale.set(long, low, W); cloth.position.set(long / 2, low / 2 - 0.03, -W / 2); plies.repeat.set(1, Math.max(1, Math.round(1 + 18 * s.layers))); face.transparent = out > 0; face.opacity = 1 - 0.35 * out;
    const used = data.types.map(() => 0);
    for (let i = 0; i < COUNT; i++) {
      const a = A[i], b = B[i], large = LARGE[a.type], fall = clamp((s.fill * 1.1 - i / COUNT) / 0.1), up = large ? 0 : clamp(s.bare * 1.5 - ((i * 37) % 50) / 100);
      if (fall <= 0 || up >= 1) continue;
      let x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e, h = low - 0.03 + (1 - (1 - (1 - fall)) ** 3) * 0 + (1 - fall) ** 2 * 0.7 + smooth(up) * 0.75;
      const angle = Math.PI * (a.a + (b.a - a.a) * e), jumpy = Math.hypot(b.x - a.x, b.y - a.y) > 90 || a.a !== b.a; if (jumpy) h += Math.sin(Math.PI * e) * (0.08 + ((i * 13) % 10) * 0.012);
      x *= 1 - 0.02 * s.squeeze; const bad = clash[i] && large; if (bad) { h += Math.sin(Math.PI * clamp(s.lift)) * 0.34 + s.squeeze * 0.012; x += Math.sin(i) * 40 * s.squeeze; }
      color.copy(tint[a.type]); if (fall < 1) color.lerp(WHITE, (1 - fall) * 0.6); if (bad) color.lerp(HOT, clamp(s.squeeze * 1.2)); if (s.flash) color.lerp(WHITE, s.flash * 0.5);
      if (out) { x = lengthNow() / 2 + (x - lengthNow() / 2) * (1 + 0.07 * out); y = data.W / 2 + (y - data.W / 2) * (1 + 0.14 * out); h += 0.14 * out; }
      const m = meshes[a.type], k = used[a.type]++, scale = 1 - up; at.set(x * MM, h + 0.002, -y * MM); turn.setFromAxisAngle(UP, angle); mat.compose(at, turn, size.set(scale, (0.034 + out * (high - 0.03)) * Math.max(0.05, scale), scale)); m.setMatrixAt(k, mat); m.setColorAt(k, color);
    }
    meshes.forEach((m, i) => { m.count = used[i]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    bar.visible = s.scan >= 0; bar.position.set(s.scan * long, low + 0.09, -W / 2); look(); gl.render(scene, camera);
  };
  const tick = () => { if (!on) return; frame = requestAnimationFrame(tick); if (goal.distanceTo(sway) > 0.002) { sway.lerp(goal, 0.06); dirty = true; } if (dirty) draw(); };
  host.addEventListener("pointermove", (e) => { if (still() || e.pointerType === "touch") return; const r = host.getBoundingClientRect(); goal.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); }); host.addEventListener("pointerleave", () => goal.set(0, 0));
  let sized = "";
  return {
    /** Dịch chương trình đồ họa và vẽ thử một lần lúc mở bài, để khi sang trang không bị đứng hình. */
    async warm() { await gl.compileAsync(scene, camera).catch(() => {}); draw(); },
    set(s: Partial<State>) { state = { ...CALM, ...s }; dirty = true; }, get length() { return lengthNow(); },
    resize(w: number, h: number, k: number) { const z = Math.min(2, Math.max(0.6, k * devicePixelRatio)) * pace.k, now = `${w},${h},${z}`; if (now === sized) return; sized = now; gl.setPixelRatio(z); gl.setSize(w, h, false); aspect = camera.aspect = w / h; camera.updateProjectionMatrix(); draw(); },
    start() { on = true; dirty = true; cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); }, stop() { on = false; cancelAnimationFrame(frame); },
  };
}
