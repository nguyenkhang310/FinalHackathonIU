/** Giá 96 cuộn chỉ, mỗi cuộn là một nhân CPU. Cuộn đang làm việc thì có màu và xoay, cuộn nghỉ thì xám. */
import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3 } from "three";
import { shade } from "./forms.ts";

export const COLS = 12, ROWS = 8;
const N = COLS * ROWS, GAP_X = 0.78, GAP_Y = 0.94, REST = new Color("#53678f");
const THREADS = ["#ef7d12", "#ffc04a", "#a9d3f5", "#e9e2d2", "#d9620a", "#5fa3d8"].map((c) => new Color(c));
/** Thứ tự sáng lên: từ giữa giá lan ra ngoài. */
export const ORDER = Array.from({ length: N }, (_, i) => i).sort((a, b) => { const d = (i: number) => Math.hypot(((i % COLS) - 5.5) * GAP_X, (Math.floor(i / COLS) - 3.5) * GAP_Y); return d(a) - d(b); });

function wound() {
  const c = document.createElement("canvas"); c.width = 32; c.height = 128; const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, 32, 128);
  for (let y = 0; y < 128; y += 8) { g.fillStyle = "rgba(0,0,20,.3)"; g.beginPath(); g.moveTo(0, y); g.lineTo(32, y + 5); g.lineTo(32, y + 8); g.lineTo(0, y + 3); g.fill(); }
  g.fillStyle = "rgba(255,255,255,.9)"; g.fillRect(3, 0, 3, 128);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(2, 1); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function createSpools() {
  const group = new Group(), wood = new MeshStandardMaterial({ color: "#c98f57", roughness: 0.55, metalness: 0.05 });
  const back = new Mesh(new BoxGeometry(COLS * GAP_X + 0.5, ROWS * GAP_Y + 0.4, 0.16), new MeshStandardMaterial({ color: "#1b2f57", roughness: 0.75 })); back.position.z = -0.42; group.add(back);
  for (let r = 0; r <= ROWS; r++) { const bar = new Mesh(new BoxGeometry(COLS * GAP_X + 0.5, 0.05, 0.7), new MeshStandardMaterial({ color: "#8d5f35", roughness: 0.6 })); bar.position.set(0, (r - ROWS / 2) * GAP_Y - 0.0, -0.06); group.add(bar); }
  const thread = new InstancedMesh(new CylinderGeometry(0.235, 0.235, 0.5, 28), new MeshStandardMaterial({ map: wound(), roughness: 0.5 }), N);
  const caps = new InstancedMesh(new CylinderGeometry(0.275, 0.3, 0.1, 28), wood, N * 2);
  const m = new Matrix4(), q = new Quaternion(), one = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0), tint = new Color();
  /** Mức sáng 0..1 của từng cuộn. */
  const power = new Float32Array(N), want = new Float32Array(N), angle = new Float32Array(N);
  const at = (i: number): [number, number] => [((i % COLS) - (COLS - 1) / 2) * GAP_X, ((ROWS - 1) / 2 - Math.floor(i / COLS)) * GAP_Y];
  for (let i = 0; i < N; i++) for (const s of [0, 1]) { const [x, y] = at(i); caps.setMatrixAt(i * 2 + s, m.compose(new Vector3(x, y + (s ? 0.29 : -0.3), 0), q.identity(), one)); }
  group.add(thread, caps);
  const floor = shade(COLS * GAP_X * 1.3, ROWS * GAP_Y * 1.25, 0.5, "2,6,20"); floor.position.set(0.3, -0.45, -0.9); floor.renderOrder = -2; group.add(floor);
  let last = 0;
  return {
    group,
    /** n cuộn đầu tiên theo ORDER được bật. */
    light(n: number) { ORDER.forEach((id, k) => { want[id] = k < n ? 1 : 0; }); },
    turn(t: number) {
      const dt = Math.min(0.1, Math.max(0, t - last)) || 0.016; last = t;
      for (let i = 0; i < N; i++) {
        power[i] += (want[i] - power[i]) * (1 - Math.exp(-dt * 6)); angle[i] += dt * power[i] * (2.2 + (i % 5) * 0.5);
        const [x, y] = at(i);
        thread.setMatrixAt(i, m.compose(new Vector3(x, y, power[i] * 0.07), q.setFromAxisAngle(up, angle[i]), one));
        thread.setColorAt(i, tint.copy(REST).lerp(THREADS[(i * 7 + Math.floor(i / COLS)) % THREADS.length], power[i]));
      }
      thread.instanceMatrix.needsUpdate = true; if (thread.instanceColor) thread.instanceColor.needsUpdate = true;
    },
  };
}
