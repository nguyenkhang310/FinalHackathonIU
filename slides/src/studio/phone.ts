/** iPhone dựng theo kích thước máy thật: 71,5 × 149,6 × 8,25 mm, khung titan, bo góc liên tục, viền kính đen, đảo camera, nút bấm và vạch anten. */
import { AdditiveBlending, BackSide, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PMREMGenerator, PlaneGeometry, Scene, type Texture, type WebGLRenderer } from "three";
import { painted, plate, shade, slab, smooth } from "./forms.ts";
import { createScreen } from "./screen.ts";

/** Một đơn vị hình bằng 23,4 mm. */
const W = 3.06, H = 6.4, D = 0.352, R = 0.6, EDGE = 0.1;
const SW = W - EDGE * 2, SH = (SW * 1300) / 600, SR = R - EDGE;

/** Phòng chụp sản phẩm: phòng tối, vài tấm đèn dài. Đèn dài cho vệt sáng gọn chạy dọc cạnh máy, là thứ làm kim loại ra kim loại. */
function lights(gl: WebGLRenderer): Texture {
  const room = new Scene(), box = new Mesh(new BoxGeometry(30, 30, 30), new MeshBasicMaterial({ color: "#6a6e78", side: BackSide })); room.add(box);
  const lamp = (w: number, h: number, x: number, y: number, z: number, power: number, tint = "#ffffff") => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power) })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  lamp(6, 22, -13, 2, 3, 8); lamp(5, 22, 13, 1, 1.5, 7, "#fff4e6"); lamp(1.4, 24, 12, 0, 7, 12); lamp(18, 5, 0, 13, 2, 7); lamp(12, 4, 2, -13, 3, 3, "#dfe9ff"); lamp(2.6, 9, -9, 7, 11, 5, "#eaf1ff");
  const pm = new PMREMGenerator(gl), map = pm.fromScene(room, 0.012).texture; pm.dispose();
  room.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose(); } });
  return map;
}

export function createPhone(gl: WebGLRenderer) {
  const group = new Group(), envMap = lights(gl);
  const metal = new MeshPhysicalMaterial({ color: "#c4bdb2", metalness: 1, roughness: 0.27, envMap, envMapIntensity: 1.25, clearcoat: 0.25, clearcoatRoughness: 0.35 });
  const add = (m: Mesh, x = 0, y = 0, z = 0) => { m.position.set(x, y, z); group.add(m); return m; };

  add(new Mesh(slab(W, H, R, D, 0.03, smooth), metal));
  /* vạch anten: tấm mỏng xuyên qua khung, chỉ ló ra ở mặt bên */
  const band = new MeshStandardMaterial({ color: "#8d877e", roughness: 0.55, metalness: 0.15, envMap, envMapIntensity: 0.8 });
  for (const y of [H / 2 - 0.74, -H / 2 + 0.74]) add(new Mesh(new BoxGeometry(W + 0.003, 0.024, D - 0.066), band), 0, y, -D / 2);
  for (const x of [-W / 2 + 0.78, W / 2 - 0.78]) add(new Mesh(new BoxGeometry(0.024, H + 0.003, D - 0.066), band), x, 0, -D / 2);

  /* nút: [bên, tâm, dài, nhô ra] */
  for (const [side, y, long, out] of [[-1, 1.79, 0.33, 0.02], [-1, 1.2, 0.5, 0.02], [-1, 0.6, 0.5, 0.02], [1, 1.06, 0.8, 0.02], [1, -0.98, 0.58, 0.003]] as const) {
    const gap = new Mesh(slab(0.137, long + 0.022, 0.068, 0.02, 0.002), new MeshBasicMaterial({ color: "#1a1918" })), key = new Mesh(slab(0.115, long, 0.057, 0.05, 0.008), metal);
    for (const [m, lift] of [[gap, 0.0015], [key, out]] as const) { m.rotation.y = (side * Math.PI) / 2; add(m, side * (W / 2 + lift), y, -D / 2); }
  }

  /* mặt kính: viền đen hơi vát, rồi tới màn hình */
  add(new Mesh(plate(W - 0.036, H - 0.036, R - 0.018, smooth), new MeshBasicMaterial({ color: "#050506" })), 0, 0, 0.0008);
  add(new Mesh(slab(W - 0.056, H - 0.056, R - 0.028, 0.02, 0.009, smooth), new MeshPhysicalMaterial({ color: "#020203", roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMap, envMapIntensity: 0.16 })), 0, 0, 0.009);
  const screen = createScreen(plate(SW, SH, SR, smooth), 0, 0); screen.mesh.position.z = 0.0105; group.add(screen.mesh);

  /* đảo camera và khe loa thoại */
  const PW = 0.905, PH = 0.268, island = painted(724, 214, (c) => {
    c.fillStyle = "#000"; c.beginPath(); c.roundRect(0, 0, 724, 214, 107); c.fill();
    const x = 617, y = 107, g = c.createRadialGradient(x - 8, y - 10, 4, x, y, 46);
    g.addColorStop(0, "#2b3f74"); g.addColorStop(0.35, "#141c3a"); g.addColorStop(0.75, "#07090f"); g.addColorStop(1, "#000"); c.fillStyle = g; c.beginPath(); c.arc(x, y, 46, 0, 7); c.fill();
    c.fillStyle = "rgba(190,214,255,.5)"; c.beginPath(); c.ellipse(x - 13, y - 15, 7, 4.5, -0.6, 0, 7); c.fill();
  });
  const pill = add(new Mesh(plate(PW, PH, PH / 2), new MeshBasicMaterial({ map: island, transparent: true, depthWrite: false, toneMapped: false })), 0, SH / 2 - 0.082 - PH / 2, 0.012); pill.renderOrder = 1;
  add(new Mesh(plate(0.5, 0.02, 0.01), new MeshBasicMaterial({ color: "#16171a" })), 0, H / 2 - 0.052, 0.0094);

  /* lớp phản chiếu trên cùng: kính đen cộng thêm ánh đèn, nên vệt sáng trượt theo góc xoay của máy */
  const sheen = add(new Mesh(plate(W - 0.07, H - 0.07, R - 0.035, smooth), new MeshPhysicalMaterial({ color: "#000", roughness: 0.04, metalness: 0, envMap, envMapIntensity: 0.14, transparent: true, blending: AdditiveBlending, depthWrite: false })), 0, 0, 0.0135); sheen.renderOrder = 2;

  const soft = shade(W * 1.75, H * 1.3, 0.34, "8,12,30", 0.56); soft.position.set(0.34, -0.42, -0.95); soft.renderOrder = -3; group.add(soft);
  const floor = shade(W * 1.22, H * 1.1, 0.3, "4,8,22", 0.3); floor.position.set(0.1, -0.12, -0.5); floor.renderOrder = -2; group.add(floor);
  return { group, screen, floor, dispose: () => envMap.dispose() };
}
