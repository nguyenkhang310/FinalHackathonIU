/** Sơ đồ khối 3D tự chạy. Mỗi khối như một miếng vải dày có đường chỉ may; chỉ cam chạy từ khối này sang khối kia. */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { pace } from "../pace.ts";
import { still } from "../ui.ts";
import { EDGES, GATE_D, HALF_D, HALF_W, MATE, NODES, ROW, TOUR, type Edge, type Node, type Pt, type Shape } from "./nodes.ts";

const WHITE = new THREE.Color("#ffffff"), DENIM = new THREE.Color("#25477f"), RUN = new THREE.Color("#ef7d12"), GRAY = new THREE.Color("#8e97a8");
const HEIGHT = 0.5, PIPE = 0.26, TILT = THREE.MathUtils.degToRad(58), FONT = '"Be Vietnam Pro", sans-serif', PX = 190;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

const corners = (kind: Shape, w: number, d: number): Pt[] => kind === "gate" ? [[0, d], [w, 0], [0, -d], [-w, 0]] : kind === "data" ? [[-w + 0.3, d], [w, d], [w - 0.3, -d], [-w, -d]] : [[-w, d], [w, d], [w, -d], [-w, -d]];
/** Đường viền lùi vào trong đều một khoảng m ở mọi cạnh, để chỉ may luôn song song với mép khối. */
function inset(kind: Shape, w: number, d: number, m: number): Pt[] {
  const pts = corners(kind, w, d), n = pts.length, line = pts.map((p, i) => { const q = pts[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = (q[1] - p[1]) / l, ny = -(q[0] - p[0]) / l; return [nx, ny, nx * p[0] + ny * p[1] + m]; });
  // Các đỉnh đi theo chiều kim đồng hồ nên pháp tuyến ở trên hướng vào trong; giao của hai cạnh kề là đỉnh mới.
  return pts.map((_, i) => { const [a, b, c] = line[(i + n - 1) % n], [e, f, g] = line[i], k = a * f - e * b; return [(c * f - g * b) / k, (a * g - e * c) / k]; });
}
type Pen = { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; quadraticCurveTo(a: number, b: number, x: number, y: number): void };
/** Đường viền bo góc, dùng cho cả khối 3D lẫn nét chỉ trên mặt. */
function trace(pen: Pen, pts: Pt[], r: number, k = 1, ox = 0, oy = 0) {
  pts.forEach((p, i) => {
    const near = (q: Pt): Pt => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + ((q[0] - p[0]) * r) / l, p[1] + ((q[1] - p[1]) * r) / l]; };
    const a = near(pts[(i + pts.length - 1) % pts.length]), b = near(pts[(i + 1) % pts.length]), f = (q: Pt): Pt => [ox + q[0] * k, oy + q[1] * k];
    i ? pen.lineTo(...f(a)) : pen.moveTo(...f(a)); pen.quadraticCurveTo(...f(p), ...f(b));
  });
}
const solids = new Map<Shape, THREE.ExtrudeGeometry>();
function solid(kind: Shape) {
  let g = solids.get(kind); if (g) return g;
  const b = 0.05, s = new THREE.Shape(); trace(s, corners(kind, HALF_W - b, (kind === "gate" ? GATE_D : HALF_D) - b), kind === "block" ? 0.17 : 0.1); s.closePath();
  g = new THREE.ExtrudeGeometry(s, { depth: HEIGHT - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 5, curveSegments: 14 }).translate(0, 0, b).rotateX(-Math.PI / 2);
  solids.set(kind, g); return g;
}
/** Mặt khối: chữ và đường chỉ may. */
function face(n: Node, stitch: string, color: string) {
  const d = n.kind === "gate" ? GATE_D : HALF_D, c = document.createElement("canvas"); c.width = HALF_W * 2 * PX; c.height = d * 2 * PX;
  const g = c.getContext("2d")!; g.strokeStyle = stitch; g.lineWidth = 6; g.lineCap = "round"; g.setLineDash([17, 13]); g.beginPath();
  // Trục dọc của ảnh đi xuống còn của khối đi lên, nên lật lại; không lật thì chỉ của khối nghiêng sẽ nghiêng ngược.
  trace(g, inset(n.kind, HALF_W, d, 0.13).map(([x, y]): Pt => [x, -y]), n.kind === "block" ? 0.1 : 0.07, PX, c.width / 2, c.height / 2); g.closePath(); g.stroke(); g.setLineDash([]);
  const words = n.name.split(" "), max = c.width * (n.kind === "gate" ? 0.56 : n.kind === "data" ? 0.66 : 0.78); let size = 62;
  const font = () => { g.font = `700 ${size}px ${FONT}`; }; font();
  let rows = [n.name];
  if (g.measureText(n.name).width > max) { let least = Infinity; for (let i = 1; i < words.length; i++) { const r = [words.slice(0, i).join(" "), words.slice(i).join(" ")], w = Math.max(...r.map((x) => g.measureText(x).width)); if (w < least) { least = w; rows = r; } } }
  while (Math.max(...rows.map((r) => g.measureText(r).width)) > max) { size -= 2; font(); }
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; rows.forEach((r, i) => g.fillText(r, c.width / 2, c.height / 2 + (i - (rows.length - 1) / 2) * size * 1.14 + 3));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function curveOf(pts: Pt[]) {
  const path = new THREE.CurvePath<THREE.Vector3>(), v = (p: Pt) => new THREE.Vector3(p[0], PIPE, p[1]); let from = v(pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const corner = v(pts[i]); if (i === pts.length - 1) { path.add(new THREE.LineCurve3(from, corner)); break; }
    const next = v(pts[i + 1]), r = Math.min(0.35, corner.distanceTo(from) / 2, corner.distanceTo(next) / 2), a = corner.clone().lerp(from, r / corner.distanceTo(from)), b = corner.clone().lerp(next, r / corner.distanceTo(next));
    path.add(new THREE.LineCurve3(from, a)); path.add(new THREE.QuadraticBezierCurve3(a, corner, b)); from = b;
  }
  return path;
}
type Block = { node: Node; group: THREE.Group; body: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshPhysicalMaterial>; halo: THREE.MeshBasicMaterial; hot: number };
type Line = { edge: Edge; ink: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>; tip: THREE.Mesh<THREE.ConeGeometry, THREE.MeshStandardMaterial>; length: number; inked: number; rings: number };
export type Beat = { id: string; index: number; t: number };

export function createFlow(host: HTMLElement) {
  if (!document.createElement("canvas").getContext("webgl2")) return null;
  let gl: THREE.WebGLRenderer; try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; }
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.VSMShadowMap; gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; gl.toneMapping = THREE.NoToneMapping; host.append(gl.domElement); gl.domElement.setAttribute("aria-hidden", "true");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(13, 1, 1, 300), pm = new THREE.PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5; pm.dispose();
  const sun = new THREE.DirectionalLight("#ffffff", 2); sun.position.set(-9, 17, -3); sun.target.position.set(0, 0, 4.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 7; sun.shadow.blurSamples = 16; sun.shadow.bias = -0.0006; Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 4, far: 34 }); scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.22 })); floor.receiveShadow = true; scene.add(floor);
  const glow = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d")!, g = x.createRadialGradient(64, 64, 8, 64, 64, 64); g.addColorStop(0, "#fff"); g.addColorStop(0.45, "rgba(255,255,255,.5)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();

  const blocks = new Map<string, Block>();
  for (const n of NODES) {
    const group = new THREE.Group(), d = n.kind === "gate" ? GATE_D : HALF_D; group.position.set(n.x, 0, n.z);
    const body = new THREE.Mesh(solid(n.kind), new THREE.MeshPhysicalMaterial({ color: n.key ? DENIM : WHITE, roughness: 0.55, specularIntensity: 0.4, clearcoat: 0.1 })); body.castShadow = body.receiveShadow = true; body.userData.id = n.id;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, d * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: face(n, n.key ? "#ffb45e" : "#e08a3c", n.key ? "#ffffff" : "#0d1a33"), transparent: true, depthWrite: false, toneMapped: false })); label.position.y = HEIGHT + 0.008; label.renderOrder = 3;
    const halo = new THREE.MeshBasicMaterial({ map: glow, color: RUN, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), ring = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 3.3, d * 4.4).rotateX(-Math.PI / 2), halo); ring.position.y = 0.012; ring.renderOrder = 1;
    group.add(body, label, ring); scene.add(group); blocks.set(n.id, { node: n, group, body, halo, hot: 0 });
  }
  const tagOf = (text: string, at: Pt) => { const c = document.createElement("canvas"); c.width = 220; c.height = 84; const g = c.getContext("2d")!; g.font = `italic 600 52px ${FONT}`; g.fillStyle = "#5a6478"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 110, 42); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.42).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); m.position.set(at[0], PIPE, at[1]); scene.add(m); };
  const lines = EDGES.map((edge): Line => {
    const curve = curveOf(edge.pts), length = curve.getLength(), seg = Math.ceil(length * 14), tube = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, 0.04, 10), new THREE.MeshStandardMaterial({ color: GRAY, roughness: 0.6 })); tube.castShadow = true; tube.position.y = -0.02;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 20), new THREE.MeshStandardMaterial({ color: GRAY, roughness: 0.6 })), dir = curve.getTangentAt(1); tip.position.copy(curve.getPointAt(1)).addScaledVector(dir, -0.14); tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); tip.castShadow = true;
    const ink = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, 0.068, 10), new THREE.MeshBasicMaterial({ color: RUN, toneMapped: false })); ink.visible = false; scene.add(tube, tip, ink); if (edge.label) tagOf(edge.label.text, edge.label.at);
    return { edge, ink, tip, length, inked: 0, rings: ink.geometry.index!.count / 60 };
  });
  const lineOf = (a: string, b: string) => lines.find((l) => l.edge.from === a && l.edge.to === b);

  let index = 0, clock = 0, moving = false, rest = 0.6, playing = true, on = false, frame = 0, last = 0, laps = 0; const sway = new THREE.Vector2(), goal = new THREE.Vector2(), ray = new THREE.Raycaster();
  let onBeat: (b: Beat) => void = () => {}, onEnd = () => {};
  const clear = () => lines.forEach((l) => { l.inked = 0; });
  const advance = (dt: number) => {
    if (rest > 0) { rest -= dt; if (rest <= 0 && index === TOUR.length - 1) { index = 0; clock = 0; clear(); } return; }
    clock += dt * 1.22; const [id, hold] = TOUR[index];
    if (moving) {
      const next = TOUR[index + 1][0], line = lineOf(id, next)!, mate = MATE[next] ? lineOf(MATE[next], next) : undefined, time = THREE.MathUtils.clamp(line.length / 7, 0.45, 1);
      line.inked = clamp(clock / time); if (mate) mate.inked = line.inked; if (clock < time) return;
      index++; clock = 0; moving = false; return;
    }
    const t = clamp(clock / hold); onBeat({ id, index, t }); if (t < 1) return;
    clock = 0; if (index === TOUR.length - 1) { rest = 2.2; if (!laps++) onEnd(); } else moving = true;
  };
  const place = () => {
    const x0 = -6.55, x1 = 6.55, z0 = -0.75, z1 = 5 * ROW + 0.95, tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), cz = (z0 + z1) / 2 + 0.12;
    const far = Math.max((x1 - x0) / 2 / (tan * camera.aspect) + 2, ((z1 - z0) / 2) * Math.sin(TILT) / tan + ((z1 - z0) / 2) * Math.cos(TILT)), tilt = TILT - sway.y * 0.05, turn = sway.x * 0.08;
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far, cz + Math.cos(turn) * Math.cos(tilt) * far); camera.lookAt(0, 0, cz);
  };
  const tick = (now: number) => {
    if (!on) return; frame = requestAnimationFrame(tick); const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    if (playing) advance(dt);
    const live = moving ? "" : TOUR[index][0];
    for (const b of blocks.values()) { const want = b.node.id === live || MATE[live] === b.node.id ? 1 : 0; if (Math.abs(want - b.hot) > 0.002) gl.shadowMap.needsUpdate = true; b.hot += (want - b.hot) * Math.min(1, dt * 7); b.group.position.y = b.hot * 0.26; b.halo.opacity = b.hot * 0.9; }
    for (const l of lines) { l.ink.visible = l.inked > 0; l.ink.geometry.setDrawRange(0, Math.round(l.rings * l.inked) * 60); l.tip.material.color.copy(l.inked >= 1 ? RUN : GRAY); l.tip.material.emissive.copy(RUN).multiplyScalar(l.inked >= 1 ? 0.45 : 0); }
    sway.lerp(goal, Math.min(1, dt * 3)); place(); gl.render(scene, camera);
  };
  const aim = (e: PointerEvent) => { const b = gl.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); };
  const pick = (p: THREE.Vector2) => { ray.setFromCamera(p, camera); return ray.intersectObjects([...blocks.values()].map((b) => b.body), false)[0]?.object.userData.id as string | undefined; };
  gl.domElement.addEventListener("pointermove", (e) => { const p = aim(e); if (!still() && e.pointerType === "mouse") goal.copy(p); gl.domElement.style.cursor = pick(p) ? "pointer" : ""; });
  gl.domElement.addEventListener("pointerleave", () => goal.set(0, 0));
  const jump = (i: number) => { index = clamp01(i); clock = 0; moving = false; rest = 0; clear(); for (let k = 0; k < index; k++) { const l = lineOf(TOUR[k][0], TOUR[k + 1][0]); if (l) l.inked = 1; const m = MATE[TOUR[k + 1][0]]; if (m) lineOf(m, TOUR[k + 1][0])!.inked = 1; } };
  const clamp01 = (i: number) => Math.min(TOUR.length - 1, Math.max(0, i));
  gl.domElement.addEventListener("click", (e) => { const id = pick(aim(e)); if (id) { const i = TOUR.findIndex(([x]) => x === id || MATE[x] === id); if (i >= 0) jump(i); } });
  let sized = "";
  return {
    /** Dịch chương trình đồ họa và vẽ thử một lần lúc mở bài, để khi sang trang không bị đứng hình. */
    async warm() { await gl.compileAsync(scene, camera).catch(() => {}); for (const l of lines) l.ink.visible = true; gl.shadowMap.needsUpdate = true; place(); gl.render(scene, camera); gl.shadowMap.needsUpdate = true; },
    set onBeat(f: (b: Beat) => void) { onBeat = f; }, set onEnd(f: () => void) { onEnd = f; },
    get playing() { return playing; }, set playing(v: boolean) { playing = v; }, get index() { return index; }, jump,
    resize(w: number, h: number, k: number) { const z = Math.min(2, Math.max(0.6, k * devicePixelRatio)) * pace.k, now = `${w},${h},${z}`; if (now === sized) return; sized = now; gl.shadowMap.needsUpdate = true; gl.setPixelRatio(z); gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); place(); gl.render(scene, camera); },
    start() { on = true; index = 0; clock = 0; moving = false; rest = 0.6; laps = 0; playing = true; clear(); last = performance.now(); cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); },
    stop() { on = false; cancelAnimationFrame(frame); },
  };
}
