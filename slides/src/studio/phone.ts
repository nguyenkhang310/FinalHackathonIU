/** Điện thoại: khung kim loại bo góc, mặt kính, dải thanh trạng thái và màn hình chiếu video. */
import { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from "three";
import { painted, plate, shade, slab } from "./forms.ts";
import { createScreen } from "./screen.ts";

const W = 3.06, H = 6.42, SW = 2.86, SH = 6.19;
/** Phần trên màn hình chừa cho thanh trạng thái: video quay ở 390 x 790, máy cao 844. */
export const TOP = 54 / 844;

export function createPhone() {
  const group = new Group(), frame = new MeshStandardMaterial({ color: "#b9793f", metalness: 0.95, roughness: 0.28 });
  group.add(new Mesh(slab(W, H, 0.56, 0.34, 0.075), frame));
  const glass = new Mesh(plate(W - 0.09, H - 0.09, 0.52), new MeshStandardMaterial({ color: "#08080b", metalness: 0.4, roughness: 0.3 })); glass.position.z = 0.003; group.add(glass);
  const screen = createScreen(plate(SW, SH, 0.44), TOP, 0.035); screen.mesh.position.z = 0.008; group.add(screen.mesh);
  const bar = painted(858, 1857, (c) => {
    c.fillStyle = "#1b1d24"; c.beginPath(); c.roundRect(429 - 138, 26, 276, 80, 40); c.fill();
    c.fillStyle = "#fff"; c.font = '600 43px "Be Vietnam Pro", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("9:41", 148, 68);
    for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(646 + i * 15, 78 - (12 + i * 7), 10, 12 + i * 7, 3); c.fill(); }
    c.lineWidth = 4; c.strokeStyle = "#fff"; c.beginPath(); c.roundRect(722, 52, 60, 29, 9); c.stroke(); c.beginPath(); c.roundRect(728, 58, 40, 17, 4); c.fill(); c.beginPath(); c.roundRect(786, 61, 5, 11, 2); c.fill();
  });
  const top = new Mesh(plate(SW, SH, 0.44), new MeshBasicMaterial({ map: bar, transparent: true, depthWrite: false, toneMapped: false })); top.position.z = 0.012; group.add(top);
  for (const [x, y, h] of [[W / 2 + 0.012, 1.1, 0.95], [-W / 2 - 0.012, 1.35, 0.55], [-W / 2 - 0.012, 0.6, 0.55], [-W / 2 - 0.012, 2.05, 0.3]]) { const b = new Mesh(slab(0.06, h, 0.03, 0.12, 0.012), frame); b.position.set(x, y, -0.11); group.add(b); }
  const floor = shade(W * 1.55, H * 1.22, 0.3); floor.position.set(0.25, -0.35, -0.75); floor.renderOrder = -2; group.add(floor);
  return { group, screen, floor };
}
