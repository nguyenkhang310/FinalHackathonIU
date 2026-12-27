/**
 * Xưởng 3D dùng chung cho cả bài: máy tính, điện thoại và giá 96 cuộn chỉ.
 * Mỗi trang chỉ nói vật nào đứng ở đâu, xoay bao nhiêu; phần ở giữa tự lượn sang.
 * Tọa độ tính theo khung 1920 x 1080, góc tính bằng radian.
 * Mỗi vật là một lớp vẽ riêng, chồng theo thứ tự LAYERS, nên hai vật không bao giờ đâm xuyên qua nhau.
 */
import gsap from "gsap";
import { DirectionalLight, Group, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace, ACESFilmicToneMapping, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { pace } from "../pace.ts";
import { STAGE, clamp, still } from "../ui.ts";
import { createLaptop } from "./laptop.ts";
import { createPhone } from "./phone.ts";
import type { Box, Pic, Screen } from "./screen.ts";
import { createSpools } from "./spools.ts";

export type Pose = { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number; sway: number };
export type PropName = "laptop" | "phone" | "spools";
const HIDE: Record<PropName, Partial<Pose>> = { laptop: { x: 3100, y: 760, ry: -0.9 }, phone: { x: 2300, y: 1500, rz: 0.4 }, spools: { x: 2700, y: 600, ry: -0.8 } };
/** Lớp dưới vẽ trước. */
const LAYERS: PropName[] = ["spools", "laptop", "phone"];
/** Vật cũ rời đi hết trong chừng này giây rồi vật mới mới vào. */
const OUT = 0.42;
const REST: Pose = { x: 960, y: 540, z: 0, rx: 0, ry: 0, rz: 0, s: 1, sway: 1 };
const FOV = 24, FAR = 5.4 / Math.tan((FOV * Math.PI) / 360);

function build(host: HTMLElement) {
  let renderer: WebGLRenderer | null = null;
  try { const probe = document.createElement("canvas"); if (probe.getContext("webgl2")) renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); } catch { renderer = null; }
  if (!renderer) return null;
  const canvas = renderer.domElement; canvas.className = "world"; canvas.setAttribute("aria-hidden", "true"); host.append(canvas);
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, STAGE.w / STAGE.h, 1, 120); camera.position.z = FAR;
  const pm = new PMREMGenerator(renderer), room = new RoomEnvironment(); scene.environment = pm.fromScene(room, 0.03).texture; scene.environmentIntensity = 0.85; pm.dispose();
  const key = new DirectionalLight("#ffffff", 2.4); key.position.set(-5, 9, 12); scene.add(key);
  const warm = new DirectionalLight("#ffcf8a", 1.3); warm.position.set(9, 3, 7); scene.add(warm);

  const laptop = createLaptop(), phone = createPhone(renderer), spools = createSpools();
  const groups: Record<PropName, Group> = { laptop: laptop.group, phone: phone.group, spools: spools.group };
  const pose = {} as Record<PropName, Pose>, seen = {} as Record<PropName, boolean>, since = {} as Record<PropName, number>;
  for (const k of Object.keys(groups) as PropName[]) { pose[k] = { ...REST, ...HIDE[k] }; seen[k] = false; since[k] = -1; const g = groups[k]; g.rotation.order = "YXZ"; scene.add(g); }
  renderer.autoClear = false; renderer.debug.checkShaderErrors = false;
  // Dịch chương trình đồ họa ở nền để chữ của trang đầu không bị đứng. Vật nào được gọi trước lúc xong thì xếp hàng chờ.
  let hot = false; const queue: (() => void)[] = [];
  const start = () => {
    if (hot) return;
    // Vẽ thử từng vật một lần để hình khối và ảnh dán lên card đồ họa ngay lúc này, không phải lúc vật đang lượn vào.
    for (const n of LAYERS) groups[n].visible = false;
    for (const n of LAYERS) { groups[n].visible = true; renderer!.render(scene, camera); groups[n].visible = false; }
    renderer!.clear(); hot = true; for (const f of queue.splice(0)) f();
  };
  const ready = renderer.compileAsync(scene, camera).then(start, start);

  const hand = { x: 0, y: 0, tx: 0, ty: 0 }, live = { t: 0 };
  let dirty = true, before = 0, mark = "", clear = 0;
  const time = () => gsap.globalTimeline.time();
  const screens: Screen[] = [laptop.screen, phone.screen];
  const tick = (now: number) => {
    const dt = Math.min(0.08, now - before); before = now;
    if (document.hidden || !hot) return;
    const move = !still(), k = 1 - Math.exp(-dt * 4);
    if (move) { hand.x += (hand.tx - hand.x) * k; hand.y += (hand.ty - hand.y) * k; }
    let sign = `${hand.x.toFixed(3)},${hand.y.toFixed(3)}`, busy = false;
    for (const n of Object.keys(groups) as PropName[]) {
      const p = pose[n], g = groups[n]; g.visible = seen[n] && time() > since[n] && p.s > 0.004;
      if (!g.visible) continue;
      g.position.set((p.x - 960) / 100, (540 - p.y) / 100, p.z); g.scale.setScalar(p.s);
      g.rotation.set(p.rx + hand.y * 0.05 * p.sway, p.ry + hand.x * 0.09 * p.sway, p.rz);
      sign += `|${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(3)},${p.rx.toFixed(4)},${p.ry.toFixed(4)},${p.rz.toFixed(4)},${p.s.toFixed(4)}`;
      if (n === "spools" && move) busy = true;
    }
    if (groups.spools.visible) { if (move) live.t += dt; spools.turn(live.t); }
    for (const s of screens) { sign += `/${s.u.k.value.toFixed(3)},${s.u.light.value.toFixed(3)},${s.u.boxB.value.toArray().map((v) => v.toFixed(4))}`; const v = s.pic; if (v instanceof HTMLVideoElement && !v.paused) busy = true; }
    if (!busy && !dirty && sign === mark) return;
    mark = sign; dirty = false;
    const shown = LAYERS.filter((n) => groups[n].visible); canvas.dataset.on = shown.join(" ");
    renderer!.clear();
    for (const n of LAYERS) groups[n].visible = false;
    for (const n of shown) { groups[n].visible = true; renderer!.clearDepth(); renderer!.render(scene, camera); groups[n].visible = false; }
  };
  gsap.ticker.add(tick);

  const api = {
    canvas, laptop, phone, spools, live, pose, ready,
    resize(k: number) { renderer!.setPixelRatio(1); const z = clamp(k * devicePixelRatio, 0.5, 1.34) * pace.k; renderer!.setSize(Math.round(STAGE.w * z), Math.round(STAGE.h * z), false); dirty = true; },
    /** Đưa một vật tới tư thế mới. Số nào không nhắc tới thì về mặc định. */
    to(name: PropName, to: Partial<Pose>, duration = 1.5, ease = "expo.inOut"): void {
      if (!hot) return void queue.push(() => api.to(name, to, duration, ease));
      const fresh = !seen[name]; if (fresh) { Object.assign(pose[name], { ...REST, ...to, ...HIDE[name] }); seen[name] = true; since[name] = clear; }
      gsap.to(pose[name], { ...REST, ...to, duration: still() ? 0.01 : duration, delay: fresh ? Math.max(0, clear - time()) : 0, ease, overwrite: true });
    },
    set(name: PropName, to: Partial<Pose>): void { if (!hot) return void queue.push(() => api.set(name, to)); gsap.killTweensOf(pose[name]); Object.assign(pose[name], REST, to); seen[name] = true; dirty = true; },
    /** Cất những vật trang này không dùng. Trả về số giây phải chờ cho tới khi chỗ đã trống. */
    only(keep: PropName[]) {
      queue.length = 0;
      const d = still() ? 0.01 : OUT;
      for (const n of LAYERS) if (seen[n] && !keep.includes(n)) {
        gsap.to(pose[n], { y: 540 + 1250, duration: d, ease: "power2.in", overwrite: true, onComplete: () => { seen[n] = false; dirty = true; } });
        clear = Math.max(clear, time() + d);
      }
      return Math.max(0, clear - time());
    },
    /** Chiếu hình lên màn hình của máy, mờ dần từ hình cũ sang. */
    show(screen: Screen, pic: Pic, box?: Box, duration = 0.6) { if (screen.show(pic, box)) gsap.fromTo(screen.u.k, { value: 0 }, { value: 1, duration: still() ? 0.01 : duration, ease: "power1.inOut", overwrite: true }); else if (box) screen.look(box); dirty = true; },
    point(x: number, y: number) { hand.tx = clamp(x / STAGE.w) - 0.5; hand.ty = clamp(y / STAGE.h) - 0.5; },
    draw() { dirty = true; },
    dispose() { gsap.ticker.remove(tick); for (const p of Object.values(pose)) gsap.killTweensOf(p); for (const s of screens) { gsap.killTweensOf(s.u.k); s.forget(); } phone.dispose(); renderer!.dispose(); renderer!.forceContextLoss(); canvas.remove(); },
  };
  return api;
}
export type Studio = NonNullable<ReturnType<typeof build>>;
/** Không có WebGL 2 thì là null, các trang tự dùng hình phẳng thay thế. */
export let studio: Studio | null = null;
export const mountStudio = (host: HTMLElement) => (studio = build(host));
