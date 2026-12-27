/** Máy tính xách tay dựng bằng hình khối: thân nhôm, từng phím rời, màn hình chiếu video. */
import { CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, TextureLoader, Vector3, SRGBColorSpace } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { url } from "../ui.ts";
import { painted, plate, shade, slab } from "./forms.ts";
import { createScreen } from "./screen.ts";

const W = 10, D = 7, LID = 6.7, OPEN = 1.9;
/** Các hàng phím: chữ và bề rộng tính theo phím thường. */
const ROWS: [string, number][][] = [
  [["esc", 1.5], ..."F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12".split(" ").map((k): [string, number] => [k, 1]), ["", 1]],
  [..."` 1 2 3 4 5 6 7 8 9 0 - =".split(" ").map((k): [string, number] => [k, 1]), ["delete", 1.5]],
  [["tab", 1.5], ..."Q W E R T Y U I O P [ ] \\".split(" ").map((k): [string, number] => [k, 1])],
  [["caps", 1.75], ..."A S D F G H J K L ; '".split(" ").map((k): [string, number] => [k, 1]), ["return", 1.75]],
  [["shift", 2.25], ..."Z X C V B N M , . /".split(" ").map((k): [string, number] => [k, 1]), ["shift", 2.25]],
  [["fn", 1], ["ctrl", 1], ["alt", 1], ["cmd", 1.25], ["", 5], ["cmd", 1.25], ["alt", 1], ["◂", 1], ["▴", 1], ["▸", 1]],
];

export function createLaptop() {
  const group = new Group(), alu = new MeshStandardMaterial({ color: "#d9dbe0", metalness: 0.92, roughness: 0.34 }), dark = new MeshStandardMaterial({ color: "#0c0d11", metalness: 0.3, roughness: 0.55, envMapIntensity: 0.3 });
  const add = (mesh: Mesh, host: Group = group) => { host.add(mesh); return mesh; };

  const base = add(new Mesh(slab(W, D, 0.5, 0.24, 0.05), alu)); base.rotation.x = -Math.PI / 2;
  const floor = shade(W * 1.42, D * 1.6, 0.27); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.26, 0.25); floor.renderOrder = -2; group.add(floor);

  /* bàn phím */
  const well = add(new Mesh(plate(8.75, 3.42, 0.14), new MeshStandardMaterial({ color: "#15161b", metalness: 0.4, roughness: 0.6 }))); well.rotation.x = -Math.PI / 2; well.position.set(0, 0.004, -1.27);
  const unit = 8.62 / 14.5, tall = 3.3 / 5.7, keys: { x: number; z: number; w: number; h: number; name: string }[] = [];
  let z = -1.27 - 3.3 / 2;
  ROWS.forEach((row, r) => { const h = r === 0 ? tall * 0.7 : tall; let x = -8.62 / 2; for (const [name, w] of row) { keys.push({ name, x: x + (w * unit) / 2, z: z + h / 2, w: w * unit - 0.055, h: h - 0.055 }); x += w * unit; } z += h; });
  const caps = new InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 3, 0.09), new MeshStandardMaterial({ color: "#1b1c22", metalness: 0.1, roughness: 0.62 }), keys.length), m = new Matrix4(), q = new Quaternion();
  keys.forEach((k, i) => caps.setMatrixAt(i, m.compose(new Vector3(k.x, 0.03, k.z), q, new Vector3(k.w, 0.075, k.h)))); group.add(caps);
  const PX = 200, print = painted(8.75 * PX, 3.42 * PX, (c) => {
    c.fillStyle = "rgba(236,238,244,.92)"; c.textAlign = "center"; c.textBaseline = "middle";
    for (const k of keys) { c.font = `500 ${k.name.length > 1 ? 21 : 34}px "Be Vietnam Pro", sans-serif`; c.fillText(k.name, (k.x + 8.75 / 2) * PX, (k.z + 1.27 + 3.42 / 2) * PX); }
  });
  const letters = add(new Mesh(new PlaneGeometry(8.75, 3.42), new MeshBasicMaterial({ map: print, transparent: true, depthWrite: false, toneMapped: false }))); letters.rotation.x = -Math.PI / 2; letters.position.set(0, 0.0705, -1.27);

  const pad = add(new Mesh(plate(3.9, 2.42, 0.13), new MeshStandardMaterial({ color: "#cfd2d8", metalness: 0.9, roughness: 0.28 }))); pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.004, 2.02);
  const rim = add(new Mesh(plate(3.94, 2.46, 0.15), new MeshBasicMaterial({ color: "#9a9ea8" }))); rim.rotation.x = -Math.PI / 2; rim.position.set(0, 0.002, 2.02);
  const notch = add(new Mesh(slab(1.5, 0.09, 0.044, 0.05, 0.01), new MeshStandardMaterial({ color: "#8d9099", metalness: 0.9, roughness: 0.4 }))); notch.position.set(0, -0.045, D / 2 + 0.012);

  /** Nhãn dán logo ShipCODE bên trái bàn di. */
  const mark = new TextureLoader().load(url("img/logo.webp")); mark.colorSpace = SRGBColorSpace; mark.anisotropy = 8;
  const sticker = add(new Mesh(new PlaneGeometry(1.62, 1.245), new MeshBasicMaterial({ map: mark, transparent: true, toneMapped: false }))); sticker.rotation.x = -Math.PI / 2; sticker.position.set(-3.35, 0.006, 2.1);

  /* nắp máy */
  const lid = new Group(); lid.position.set(0, 0.02, -D / 2 + 0.05); lid.rotation.x = -(OPEN - Math.PI / 2); group.add(lid);
  const shell = add(new Mesh(slab(W, LID, 0.42, 0.13, 0.04), alu), lid); shell.position.set(0, LID / 2 + 0.05, 0);
  const glass = add(new Mesh(plate(W - 0.09, LID - 0.09, 0.38), new MeshBasicMaterial({ color: "#0b0c10", toneMapped: false })), lid); glass.position.set(0, LID / 2 + 0.05, 0.003);
  const eye = add(new Mesh(plate(0.09, 0.09, 0.045), new MeshBasicMaterial({ color: "#23262f" })), lid); eye.position.set(0, LID - 0.1, 0.006);
  const screen = createScreen(plate(9.56, 5.975, 0.12)); screen.mesh.position.set(0, LID / 2 + 0.17, 0.008); lid.add(screen.mesh);
  const hinge = add(new Mesh(new CylinderGeometry(0.1, 0.1, 8.4, 20), dark)); hinge.rotation.z = Math.PI / 2; hinge.position.set(0, 0.0, -D / 2 + 0.06);
  return { group, lid, screen, floor };
}
